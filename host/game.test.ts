import type { JsonObject, Storage } from "@earendil-works/pi-durable";

import type { GameView } from "./game-view.ts";
import type { Game } from "./game.ts";

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import { createRegistry, defineDoc, Harness } from "@earendil-works/pi-durable";
import { MemoryStorage } from "@earendil-works/pi-durable/storage/memory";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout } from "node:timers/promises";

import { auditSession } from "../engine/audit/session-audit.ts";
import { backstageCandidate } from "../engine/core/backstage/backstage.test-helper.ts";
import { parseStateSchema } from "../engine/core/state/state-schema.ts";
import {
  buildRenderHistory,
  deliveredNarrativeTurns,
} from "../engine/session-chronology/session-chronology.ts";
import { createOfflineWiki } from "../tools/runtime/tool-context.test-helper.ts";
import { settledTurns } from "./branch.ts";
import {
  callTool,
  createFauxModels,
  FAUX_MODEL,
  FAUX_PROSE_MODEL,
  type FauxModels,
  initializeServant,
  LONG_PROSE,
  openFauxGame,
  SECRET_TRUE_NAME,
  spendTime,
  submitPacket,
} from "./faux-game.test-helper.ts";
import { buildRenderRequest } from "./prose-renderer.ts";
import { readSave } from "./save-reader.ts";

async function play(game: Game, text: string): Promise<GameView> {
  await game.submit(text);
  await game.waitForIdle();
  return game.view();
}

async function playOpening(game: Game): Promise<GameView> {
  await game.saveOpening({ presetId: "fsf_2008_snowfield", roleId: "servant" });
  await game.start();
  await game.waitForIdle();
  return game.view();
}

function statusPanel(view: GameView): string {
  return view.panels.find((panel) => panel.id === "status")?.markdown ?? "";
}

function lastSettlement(faux: FauxModels): string {
  const last = faux.requests.findLast((request) => request.pass === "settlement");
  return JSON.stringify(last?.messages);
}

function directorRequests(faux: FauxModels): number {
  return faux.requests.filter((request) => request.pass === "director").length;
}

function minuteOfDay(statusMarkdown: string): number {
  const [, hours, minutes] = /(\d+):(\d+)/u.exec(statusMarkdown) ?? [];
  return Number(hours) * 60 + Number(minutes);
}

void test("a turn settles through tools, renders prose, and exposes only player-safe data", async () => {
  const faux = createFauxModels();
  const { game, warnings } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket());

  const view = await playOpening(game);

  assert.deepEqual(warnings, []);
  assert.equal(view.status.kind, "idle");
  assert.equal(view.turns.length, 1);
  assert.match(view.turns[0]?.playerInput ?? "", /^世界线：[^]*身份：从者$/u);
  assert.equal(view.turns[0]?.delivery?.kind, "rendered");
  assert.equal(view.turns[0]?.delivery?.text, LONG_PROSE);
  assert.deepEqual(view.turns[0]?.delivery?.resolvedChanges, ["你停在街灯下"]);
  assert.deepEqual(view.turns[0]?.delivery?.suggestedActions, ["回头"]);
  assert.notEqual(statusPanel(view), "");
  assert.ok(!JSON.stringify(view).includes(SECRET_TRUE_NAME));
  const rendered = faux.requests.find((request) => request.pass === "render");
  assert.match(JSON.stringify(rendered?.messages), /- Saber \(主角；玩家没有说明性别/u);
  await game.close();
});

void test("the opening rules reach only the settlement of the opening turn", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket(), submitPacket());
  const opened = await playOpening(game);
  const rules = "主角的初始化：从者";
  assert.match(lastSettlement(faux), new RegExp(rules, "u"));
  assert.ok(!JSON.stringify(opened).includes(rules));

  await play(game, "回头看一眼");
  assert.doesNotMatch(lastSettlement(faux), new RegExp(rules, "u"));
  assert.doesNotMatch(await game.book({ format: "md", includePlayer: true }), /世界线：/u);
  assert.match(await game.book({ format: "md", includePlayer: true }), /回头看一眼/u);
  await game.close();
});

void test("the opening sheet survives a failed start and stays off the renderer", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  await game.saveOpening({ roleId: "servant", "servant.trueName": "半" });
  assert.equal((await game.view()).opening?.values["servant.trueName"], "半");
  await assert.rejects(game.saveOpening({ "servant.nickname": "半" }), /servant\.nickname/u);
  await game.saveOpening({ "world.startsAt": "明天" });
  await assert.rejects(game.start(), /开局时间/u);

  // 模型停下却没提交，催一次后仍不提交：这一轮失败。
  faux.script.settlement.push(fauxAssistantMessage("……"), fauxAssistantMessage("……"));
  await game.saveOpening({
    presetId: "fsf_2008_snowfield",
    "world.startsAt": "",
    "protagonist.name": "黑衣的剑士",
    "protagonist.secret": "记得上一场战争",
    "servant.trueName": SECRET_TRUE_NAME,
  });
  await game.start();
  await game.waitForIdle();
  assert.equal((await game.view()).status.kind, "failed");
  assert.equal((await game.view()).opening, null);
  await game.saveOpening({ "protagonist.name": "后来改的名字" });

  faux.script.settlement.push(initializeServant(), submitPacket());
  await game.retry();
  await game.waitForIdle();
  const view = await game.view();
  assert.match(statusPanel(view), /黑衣的剑士/u);
  assert.doesNotMatch(JSON.stringify(view), new RegExp(`${SECRET_TRUE_NAME}|上一场战争`, "u"));
  const rendered = JSON.stringify(faux.requests.find((request) => request.pass === "render"));
  assert.doesNotMatch(rendered, new RegExp(`${SECRET_TRUE_NAME}|上一场战争`, "u"));

  const first = view.turns[0];
  assert.ok(first);
  await game.rewind(first.inputId);
  assert.equal((await game.view()).opening?.values["protagonist.name"], "后来改的名字");
  await game.close();
});

void test("the GM can search prose the player has read, but not prose from a rewound turn", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  const filler = "雨一直下。".repeat(120);
  const search = callTool("search_prose", { keywords: ["左眼", "怀表"] });

  faux.script.settlement.push(initializeServant(), submitPacket());
  faux.script.render.push(fauxAssistantMessage(`老板娘的左眼是灰色的。${filler}`));
  await playOpening(game);
  faux.script.settlement.push(submitPacket());
  faux.script.render.push(fauxAssistantMessage(`柜台上放着一只怀表。${filler}`));
  const second = (await play(game, "看柜台")).turns[1];
  assert.ok(second);

  faux.script.settlement.push(search, submitPacket());
  await play(game, "回想刚才看到的");
  assert.match(
    lastSettlement(faux),
    /【第 1 轮】\\n老板娘的左眼是灰色的。[\s\S]*柜台上放着一只怀表/u,
  );

  await game.rewind(second.inputId);
  faux.script.settlement.push(search, submitPacket());
  await play(game, "回想老板娘");
  assert.match(lastSettlement(faux), /已搜索 1 轮正文/u);
  assert.match(lastSettlement(faux), /老板娘的左眼是灰色的/u);
  assert.doesNotMatch(lastSettlement(faux), /柜台上放着一只怀表/u);
  await game.close();
});

void test("the GM can read a reference wiki, and the page never reaches the browser", async () => {
  const faux = createFauxModels();
  const wiki = createOfflineWiki({
    read: async (_source, title) => ({
      title,
      url: "https://example.test/rin",
      sections: [{ number: "0", title: "导言", level: 1, text: "左右两侧扎着黑色缎带。" }],
    }),
  });
  const { game } = await openFauxGame(faux, new MemoryStorage(), { wiki });
  faux.script.settlement.push(
    callTool("read_canon_wiki", { source: "typemoon", title: "Rin Tohsaka" }),
    callTool("search_canon_wiki", { source: "typemoon", query: "Rin" }),
    initializeServant(),
    submitPacket(),
  );
  const view = await playOpening(game);
  assert.equal(view.status.kind, "idle");
  assert.match(lastSettlement(faux), /左右两侧扎着黑色缎带/u);
  assert.match(lastSettlement(faux), /测试没有提供资料站/u);
  assert.doesNotMatch(JSON.stringify(view), /黑色缎带/u);
  await game.close();
});

void test("the opening thinks longer than later turns, including after rewinding to it", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux, new MemoryStorage(), {
    thinking: { opening: "high", play: "low" },
  });
  const levels = (): Set<string | undefined> =>
    new Set(
      faux.requests
        .splice(0)
        .filter((request) => request.pass === "settlement")
        .map((request) => request.reasoning),
    );
  faux.script.settlement.push(initializeServant(), submitPacket());
  const opening = await playOpening(game);
  assert.deepEqual(levels(), new Set(["high"]));

  faux.script.settlement.push(submitPacket());
  await play(game, "停下");
  assert.deepEqual(levels(), new Set(["low"]));

  const inputId = opening.turns[0]?.inputId;
  assert.ok(inputId !== undefined);
  await game.rewind(inputId);
  faux.script.settlement.push(initializeServant(), submitPacket());
  await playOpening(game);
  assert.deepEqual(levels(), new Set(["high"]));
  await game.close();
});

const offered = async (debugTools: boolean): Promise<readonly string[]> => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux, new MemoryStorage(), { debugTools });
  faux.script.settlement.push(initializeServant(), submitPacket());
  await play(game, "开局");
  await game.close();
  return faux.requests.find((request) => request.pass === "settlement")?.tools ?? [];
};

void test("a contested turn shows its odds and verdict, and the pair may clash again next turn", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket());
  await play(game, "开局");
  const clash = callTool("resolve_combat_exchange", {
    actorId: "servant-saber",
    opponentId: "guard",
    intent: "用剑脊打落警卫的枪",
    goal: "defeat",
    actorParameter: "strength",
    opponentParameter: "strength",
    stakes: { onWin: "警卫失去武器", onLoss: "枪声惊动整条街" },
  });
  faux.script.settlement.push(
    callTool("upsert_actor", {
      kind: "ensure-public-npc",
      npc: { id: "guard", internalName: "警卫", publicIdentity: "巡夜的警卫" },
      reason: "登记",
    }),
    clash,
    clash,
    submitPacket(),
  );
  await play(game, "打落他的枪");
  faux.script.settlement.push(clash, submitPacket());
  await play(game, "再来一次");

  const { turns } = await game.view();
  const lines = turns.map((turn) => turn.delivery?.exchanges ?? []);
  assert.deepEqual(
    lines.map(({ length }) => length),
    [0, 1, 1],
  );
  assert.match(lines[1]?.[0] ?? "", /^Saber 对 警卫：压倒 · /u);
  await game.close();
});

void test("state-repair tools reach the model only when the player enables them", async () => {
  const [normal, debug] = await Promise.all([offered(false), offered(true)]);
  assert.ok(normal.includes("commit_turn"));
  assert.deepEqual(debug.filter((name) => !normal.includes(name)).toSorted(), [
    "configure_campaign",
    "override_locked_fact",
  ]);
});

void test("the next settlement sees the rendered prose and the updated state", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket());
  await play(game, "开局");
  faux.script.settlement.push(submitPacket({ playerAction: "回头" }));
  await play(game, "回头");

  const last = faux.requests.findLast((request) => request.pass === "settlement");
  const text = JSON.stringify(last?.messages);
  assert.ok(text.includes(LONG_PROSE));
  assert.ok(text.includes("servant-saber"));
  assert.equal(last?.messages[0]?.role, "system");
  await game.close();
});

void test("an unrevealed secret that survives every retry is redacted, also while streaming", async () => {
  const faux = createFauxModels({ tokensPerSecond: 20_000 });
  const { game } = await openFauxGame(faux);
  const leaking = `${LONG_PROSE}她低声说出${SECRET_TRUE_NAME}这个名字。${LONG_PROSE}`;
  faux.script.settlement.push(initializeServant(), submitPacket());
  faux.script.render.push(...Array.from({ length: 4 }, () => fauxAssistantMessage(leaking)));
  const previews: string[] = [];
  const pending: Array<Promise<unknown>> = [];
  game.subscribe(() => {
    pending.push(
      game.view().then((view) => {
        if (view.status.kind === "rendering") previews.push(view.status.preview);
      }),
    );
  });

  const view = await play(game, "开局");
  await Promise.all(pending);

  assert.equal(faux.requests.filter((request) => request.pass === "render").length, 4);
  assert.equal(view.turns[0]?.delivery?.kind, "rendered");
  assert.ok(!view.turns[0]?.delivery?.text.includes(SECRET_TRUE_NAME));
  assert.ok(previews.some((preview) => preview.length > LONG_PROSE.length));
  for (const preview of previews) {
    assert.ok(!/阿尔|托莉/u.test(preview));
  }
  await game.close();
});

void test("a settlement packet carrying a secret is rejected and can be corrected", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(
    initializeServant(),
    submitPacket({ canonFacts: [`真名是${SECRET_TRUE_NAME}`] }),
    submitPacket(),
  );
  const view = await play(game, "开局");
  assert.equal(view.turns[0]?.delivery?.kind, "rendered");
  assert.equal(faux.requests.filter((request) => request.pass === "settlement").length, 3);
  await game.close();
});

void test("rewind restores the state of that moment and keeps the old branch", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket());
  const opening = await play(game, "开局");
  faux.script.settlement.push(spendTime(30), submitPacket());
  const moved = await play(game, "去中央区");
  assert.notEqual(statusPanel(moved), statusPanel(opening));

  const second = moved.turns[1];
  assert.ok(second);
  await game.rewind(second.inputId);
  const rewound = await game.view();
  assert.equal(rewound.turns.length, 1);
  assert.equal(statusPanel(rewound), statusPanel(opening));
  assert.equal(rewound.branches.length, 2);

  const original = rewound.branches.find((branch) => !branch.active);
  assert.ok(original);
  await game.switchBranch(original.id);
  assert.equal(statusPanel(await game.view()), statusPanel(moved));
  await game.close();
});

void test("branches show how far they got and can be named", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket());
  await play(game, "开局");
  faux.script.settlement.push(spendTime(30), submitPacket());
  const second = (await play(game, "去中央区")).turns[1];
  assert.ok(second);
  await game.rewind(second.inputId);
  const summary = async (): Promise<unknown> =>
    (await game.view()).branches.map(({ turnCount, lastInput, label, active }) => ({
      turnCount,
      lastInput,
      label,
      active,
    }));
  const original = { turnCount: 2, lastInput: "去中央区", label: null, active: false };
  assert.deepEqual(await summary(), [
    original,
    { turnCount: 1, lastInput: "开局", label: null, active: true },
  ]);

  // 回到旧分支再走一步；离开后显示的是新的进度，不是上次看到的。
  const [first, forked] = (await game.view()).branches;
  assert.ok(first && forked);
  await game.switchBranch(first.id);
  faux.script.settlement.push(spendTime(5), submitPacket());
  await game.submit("继续走");
  await game.waitForIdle();
  await game.switchBranch(forked.id);
  await game.renameBranch(first.id, " 中央区线 ");
  assert.deepEqual(await summary(), [
    { turnCount: 3, lastInput: "继续走", label: "中央区线", active: false },
    { turnCount: 1, lastInput: "开局", label: null, active: true },
  ]);
  await game.renameBranch(first.id, " ");
  assert.equal((await game.view()).branches[0]?.label, null);
  await game.close();
});

void test("a save from before branches had names still opens", async () => {
  const directory = await mkdtemp(join(tmpdir(), "fate-game-"));
  try {
    const path = join(directory, "game.sqlite");
    const faux = createFauxModels();
    const OldGameDoc = defineDoc<{ activeBranch: number; branches: JsonObject[] }>({
      kind: "fate.game",
      version: 1,
      scope: "session",
      initial: () => ({ activeBranch: 0, branches: [] }),
      checkpointWhen: () => true,
    });
    const harness = await Harness.open(
      await openNodeSqliteStorage(path),
      { models: faux.models, registry: createRegistry() },
      BACKGROUND_CONTEXT,
    );
    const root = await harness.root(BACKGROUND_CONTEXT, { agent: { model: FAUX_MODEL } });
    await harness.commit(async (tx) => {
      const doc = await tx.doc(OldGameDoc);
      doc.activeBranch = root.id;
      doc.branches.push({ id: root.id, origin: "opening", createdAt: 1 });
    }, BACKGROUND_CONTEXT);
    await harness.close(BACKGROUND_CONTEXT);

    const { game } = await openFauxGame(faux, await openNodeSqliteStorage(path));
    assert.deepEqual((await game.view()).branches, [
      {
        id: root.id,
        origin: "opening",
        createdAt: 1,
        label: null,
        turnCount: 0,
        lastInput: "",
        active: true,
      },
    ]);
    await game.renameBranch(root.id, "主线");
    assert.equal((await game.view()).branches[0]?.label, "主线");
    await game.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

void test("rewinding the first input starts over with a blank state", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket());
  const view = await play(game, "开局");
  const first = view.turns[0];
  assert.ok(first);
  await game.rewind(first.inputId);
  const blank = await game.view();
  assert.equal(blank.turns.length, 0);
  assert.deepEqual(blank.panels, []);

  faux.script.settlement.push(initializeServant(), submitPacket());
  assert.equal((await play(game, "再来")).turns[0]?.delivery?.kind, "rendered");
  await game.close();
});

void test("reroll rewrites the prose on a new branch without settling again", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket());
  const before = await play(game, "开局");
  const variant = LONG_PROSE.replaceAll("雨水", "夜雨");
  faux.script.render.push(fauxAssistantMessage(variant));

  await game.reroll();
  await game.waitForIdle();
  const after = await game.view();

  assert.equal(after.turns.length, 1);
  assert.equal(after.turns[0]?.delivery?.text, variant);
  assert.equal(statusPanel(after), statusPanel(before));
  assert.equal(faux.requests.filter((request) => request.pass === "settlement").length, 2);
  await game.close();
});

void test("the player can pick another model and temperature for the prose", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  await assert.rejects(game.setRender({ model: "faux/nope", temperature: null }), /模型不可用/u);
  await assert.rejects(game.setRender({ model: null, temperature: 2.5 }), /温度/u);
  const model = `faux/${FAUX_PROSE_MODEL}`;
  await game.setRender({ model, temperature: 0.9 });

  faux.script.settlement.push(initializeServant(), submitPacket());
  const view = await play(game, "开局");
  assert.deepEqual(view.render.choice, { model, temperature: 0.9 });
  const used = (pass: string): unknown =>
    faux.requests
      .filter((request) => request.pass === pass)
      .map((request) => [request.model, request.temperature])
      .at(-1);
  assert.deepEqual(used("render"), [FAUX_PROSE_MODEL, 0.9]);
  assert.deepEqual(used("settlement"), [FAUX_MODEL.modelId, undefined]);

  await game.setRender({ model: null, temperature: null });
  await game.reroll();
  await game.waitForIdle();
  assert.deepEqual(used("render"), [FAUX_MODEL.modelId, undefined]);
  await game.close();
});

void test("unfinished thinking is rewritten, and never delivered when it persists", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  const thinking = fauxAssistantMessage("<thought>\nThe user wants me to render the scene.");
  faux.script.settlement.push(initializeServant(), submitPacket(), submitPacket());
  faux.script.render.push(thinking);
  const rewritten = await play(game, "开局");
  assert.equal(rewritten.turns[0]?.delivery?.text, LONG_PROSE);

  faux.script.render.push(...Array.from({ length: 4 }, () => thinking));
  const persisted = await play(game, "停下");
  assert.equal(persisted.turns[1]?.delivery?.kind, "render-fallback");
  assert.ok(!JSON.stringify(persisted).includes("The user wants"));
  await game.close();
});

void test("a render failure still delivers the settled facts", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket());
  faux.script.render.push(fauxAssistantMessage("", { stopReason: "error", errorMessage: "503" }));
  const view = await play(game, "开局");
  assert.equal(view.turns[0]?.delivery?.kind, "render-fallback");
  assert.match(view.turns[0]?.delivery?.text ?? "", /你停在街灯下/u);
  await game.close();
});

void test("a run without a packet shows no model text and can be retried", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(
    initializeServant(),
    fauxAssistantMessage(`真名是${SECRET_TRUE_NAME}`),
    fauxAssistantMessage(`真名是${SECRET_TRUE_NAME}`),
  );
  const failed = await play(game, "开局");
  assert.equal(failed.status.kind, "failed");
  assert.ok(!JSON.stringify(failed).includes(SECRET_TRUE_NAME));

  faux.script.settlement.push(initializeServant(), submitPacket());
  await game.retry();
  await game.waitForIdle();
  const view = await game.view();
  assert.equal(view.turns.length, 1);
  assert.equal(view.turns[0]?.delivery?.kind, "rendered");
  await game.close();
});

void test("a settlement that stops without submitting is reminded once and stays one turn", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket());
  await play(game, "开局");
  faux.script.settlement.push(
    spendTime(5),
    fauxAssistantMessage("我想好了"),
    submitPacket({ playerAction: "回头" }),
  );
  const view = await play(game, "回头看一眼");

  assert.equal(view.status.kind, "idle");
  assert.deepEqual(
    view.turns.map((turn) => turn.playerInput),
    ["开局", "回头看一眼"],
  );
  assert.ok(!JSON.stringify(view).includes("settlement_reminder"));
  const messages = faux.requests.findLast((request) => request.pass === "settlement")?.messages;
  const texts = (messages ?? []).map((message) => JSON.stringify(message));
  const at = (needle: string): number => texts.findIndex((text) => text.includes(needle));
  // 上一轮正文紧贴真正的玩家输入；本轮已执行的工具与催促都排在它后面。
  assert.equal(at("<prose_continuity>") + 1, at("回头看一眼"));
  assert.ok(at("回头看一眼") < at("测试推进时间"));
  assert.ok(at("测试推进时间") < at("<settlement_reminder>"));

  faux.script.settlement.push(submitPacket());
  await play(game, "往前走");
  assert.ok(!lastSettlement(faux).includes("<settlement_reminder>"));
  await game.close();
});

void test("aborting the render keeps the settlement and allows rendering later", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket());
  const started = Promise.withResolvers<undefined>();
  faux.script.render.push(async (_messages, signal) => {
    started.resolve(undefined);
    await new Promise((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(new Error("aborted")));
    });
    return fauxAssistantMessage("不可达");
  });
  await game.submit("开局");
  await started.promise;
  await assert.rejects(game.submit("插话"), /还在进行/u);
  await game.abort();
  await game.waitForIdle();
  assert.equal((await game.view()).status.kind, "undelivered");

  await game.render();
  await game.waitForIdle();
  assert.equal((await game.view()).turns[0]?.delivery?.text, LONG_PROSE);
  await game.close();
});

void test("time passing starts the director, and its candidate reaches the GM but never the browser", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.director.push(fauxAssistantMessage(JSON.stringify(backstageCandidate("caster"))));
  faux.script.settlement.push(initializeServant(), submitPacket());
  await play(game, "开局");
  assert.equal(directorRequests(faux), 0);
  faux.script.settlement.push(spendTime(45), submitPacket());
  await play(game, "守夜");
  assert.equal(directorRequests(faux), 1);

  faux.script.settlement.push(submitPacket());
  const view = await play(game, "继续");
  assert.match(lastSettlement(faux), /后台候选.*lineId: caster-ryudou/u);
  assert.match(lastSettlement(faux), /抽取沉睡住户的魔力/u);
  assert.ok(!JSON.stringify(view).includes("沉睡住户"));

  // 回到候选送达之前再走一次：新分支同样能拿到结果，采用后不再展示。
  const third = view.turns[2];
  assert.ok(third);
  await game.rewind(third.inputId);
  faux.script.settlement.push(callTool("adopt_backstage_candidate", {}), submitPacket());
  await play(game, "换个做法");
  assert.doesNotMatch(lastSettlement(faux), /后台候选/u);
  assert.match(lastSettlement(faux), /结界外扩/u);
  assert.equal(directorRequests(faux), 1);
  await game.close();
});

void test("a director that answers garbage is reported and tried again on the next turn", async () => {
  const faux = createFauxModels();
  const { game, warnings } = await openFauxGame(faux);
  faux.script.director.push(
    fauxAssistantMessage("我先想一想"),
    fauxAssistantMessage(JSON.stringify(backstageCandidate("caster"))),
  );
  faux.script.settlement.push(initializeServant(), spendTime(45), submitPacket());
  await play(game, "开局");
  faux.script.settlement.push(submitPacket());
  await play(game, "继续");
  assert.match(warnings.join("\n"), /后台导演没有产出候选.*候选未通过结构验收/u);
  faux.script.settlement.push(submitPacket());
  await play(game, "再继续");
  assert.match(lastSettlement(faux), /后台候选/u);
  await game.close();
});

void test("settling shows a public step label and hides which secret tool ran", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  const seen: GameView["status"][] = [];
  const observe = async (): Promise<void> => {
    seen.push((await game.view()).status);
  };
  const before = Date.now();
  faux.script.settlement.push(
    initializeServant(),
    async () => {
      await observe();
      return callTool("disclose_fact", {});
    },
    async () => {
      await observe();
      return submitPacket();
    },
  );
  await play(game, "开局");
  assert.deepEqual(
    seen.map((status) => (status.kind === "settling" ? status.label : status.kind)),
    ["布置开局", "推演局势"],
  );
  const [first] = seen;
  assert.ok(first?.kind === "settling" && first.startedAt >= before);
  await game.close();
});

void test("one player turn accepts only one packet", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  const [first, second] = [submitPacket(), submitPacket({ playerAction: "第二份" })];
  faux.script.settlement.push(initializeServant(), {
    ...first,
    content: [...first.content, ...second.content],
  });
  // 第二份被拒后模型还有一次发言机会；它不再调用工具，回合正常收尾。
  faux.script.settlement.push(fauxAssistantMessage("完成。"));
  const view = await play(game, "开局");
  assert.equal(view.turns.length, 1);
  assert.equal(view.turns[0]?.delivery?.kind, "rendered");
  assert.match(lastSettlement(faux), /已被接受，不能再次提交/);
  await game.close();
});

void test("a true name the player typed never reaches the renderer", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.settlement.push(initializeServant(), submitPacket());
  await play(game, `我是${SECRET_TRUE_NAME}，真名保密`);
  faux.script.settlement.push(submitPacket());
  await play(game, "继续");
  const renders = faux.requests.filter((request) => request.pass === "render");
  assert.equal(renders.length, 2);
  assert.ok(!JSON.stringify(renders).includes(SECRET_TRUE_NAME));
  await game.close();
});

/** 在某次提交命中 `marker` 之后让存储失效，模拟进程恰好在那一刻退出。 */
function crashAfter(storage: Storage, marker: string): Storage {
  let crashed = false;
  return new Proxy(storage, {
    get(target, key): unknown {
      if (key === "commit") {
        const commit: Storage["commit"] = async (batches, receive, context) => {
          if (crashed) {
            throw new Error("进程已退出");
          }
          const result = await target.commit(batches, receive, context);
          crashed = JSON.stringify(batches).includes(marker);
          return result;
        };
        return commit;
      }
      if (key === "close") {
        return async () => undefined;
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

void test("a crash between a tool's state commit and its result never settles it twice", async () => {
  const storage = new MemoryStorage();
  const opening = createFauxModels();
  opening.script.settlement.push(initializeServant(), submitPacket());
  const first = await openFauxGame(opening, storage);
  const before = await play(first.game, "开局");

  // MemoryStorage 随 Harness 关闭而释放，所以不关闭 first；它已空闲。
  const crashing = createFauxModels();
  // 推进 30 分钟会产生后台义务，第二次结算本就会被拒；10 分钟才能测出重复结算。
  crashing.script.settlement.push(spendTime(10));
  const second = await openFauxGame(crashing, crashAfter(storage, "fate.tool-outcome"));
  await second.game.submit("去中央区").catch(() => undefined);
  await setTimeout(300);

  const recovered = createFauxModels();
  recovered.script.settlement.push(submitPacket());
  const third = await openFauxGame(recovered, storage);
  await third.game.waitForIdle();
  const view = await third.game.view();
  assert.equal(view.turns[1]?.delivery?.kind, "rendered");
  const elapsed = minuteOfDay(statusPanel(view)) - minuteOfDay(statusPanel(before));
  assert.equal(elapsed, 10);
  await third.game.close();
});

void test("offline tools read the active branch with its state", async () => {
  const directory = await mkdtemp(join(tmpdir(), "fate-game-"));
  try {
    const path = join(directory, "game.sqlite");
    const faux = createFauxModels();
    faux.script.settlement.push(initializeServant(), submitPacket());
    const { game } = await openFauxGame(faux, await openNodeSqliteStorage(path));
    await play(game, "开局");
    await game.close();

    const save = await readSave(path);
    const report = auditSession(save.audit);
    assert.equal(report.turnCount, 1);
    assert.equal(report.lint.blockFindings.length, 0);
    assert.ok(report.toolUsage.some((row) => row.name === "initialize_new_game"));

    const [turn] = deliveredNarrativeTurns(settledTurns(save.turns));
    assert.ok(turn !== undefined);
    const request = buildRenderRequest({
      history: buildRenderHistory([], turn.playerInput),
      packet: turn.packet,
      state: parseStateSchema(save.states.get(turn.turnId)),
      digests: save.digests,
    });
    assert.doesNotMatch(JSON.stringify(request), /servant-saber/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

void test("a save reopened mid-render resumes rendering without settling twice", async () => {
  const directory = await mkdtemp(join(tmpdir(), "fate-game-"));
  try {
    const path = join(directory, "game.sqlite");
    const first = createFauxModels();
    first.script.settlement.push(initializeServant(), submitPacket());
    const started = Promise.withResolvers<undefined>();
    first.script.render.push(async (_messages, signal) => {
      started.resolve(undefined);
      await new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("closed")));
      });
      return fauxAssistantMessage("不可达");
    });
    const { game } = await openFauxGame(first, await openNodeSqliteStorage(path));
    await game.submit("开局");
    await started.promise;
    await game.close();

    const second = createFauxModels();
    const reopened = await openFauxGame(second, await openNodeSqliteStorage(path));
    await reopened.game.waitForIdle();
    const view = await reopened.game.view();
    assert.equal(view.turns[0]?.delivery?.text, LONG_PROSE);
    assert.notEqual(statusPanel(view), "");
    assert.equal(second.requests.filter((request) => request.pass === "settlement").length, 0);
    await reopened.game.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

void test("a game in progress refuses a second opening", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux, new MemoryStorage());
  faux.script.settlement.push(initializeServant(), submitPacket());
  const opening = await playOpening(game);

  await assert.rejects(game.start(), /已经开始了/u);
  assert.equal((await game.view()).turns.length, opening.turns.length);
  await game.close();
});
