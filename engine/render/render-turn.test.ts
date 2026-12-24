import type { SettledTurn } from "../session-chronology/session-chronology.ts";
import type { RenderDirectionPacket } from "./packet-schema.ts";
import type { ProseDigestOverrides, RendererMessage, RendererNameEntry } from "./render-turn.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { buildRenderHistory, settledTurn } from "../session-chronology/session-chronology.ts";
import { parseDirectionPacket } from "./packet-schema.ts";
import {
  buildLintRetryMessages,
  buildRendererMessages as formatRendererMessages,
  lintRenderedProse,
  redactSecrets,
} from "./render-turn.ts";

const PACKET_ARGS = {
  needsRender: true,
  playerAction: "下达突进指令",
  resolvedChanges: ["Saber 突进受阻"],
  npcStances: [],
  sensoryAnchors: ["灼热气浪"],
  endWindow: "玩家必须创造破绽",
  eventWeight: "normal",
  canonFacts: [],
};

function parseRenderPacket(args: Record<string, unknown>): RenderDirectionPacket {
  const packet = parseDirectionPacket(args, "packet");
  assert.ok(packet.needsRender);
  return packet;
}

const PACKET = parseRenderPacket(PACKET_ARGS);

function narrative(
  turnId: string,
  playerInput: string,
  prose: string,
  playerAction = PACKET_ARGS.playerAction,
): SettledTurn {
  const packet = parseDirectionPacket({ ...PACKET_ARGS, playerAction }, "packet");
  return settledTurn({ turnId, playerInput }, packet, prose);
}

function direct(turnId: string, playerInput: string, directReply: string): SettledTurn {
  const packet = parseDirectionPacket({ needsRender: false, directReply }, "packet");
  return settledTurn({ turnId, playerInput }, packet, undefined);
}

function buildRendererMessages(
  previous: readonly SettledTurn[],
  currentInput: string,
  digestOverrides?: ProseDigestOverrides,
  nameEntries: readonly RendererNameEntry[] = [],
  npcRenderCards?: string,
): RendererMessage[] {
  return formatRendererMessages(
    buildRenderHistory(previous, currentInput),
    PACKET,
    nameEntries,
    digestOverrides,
    npcRenderCards,
  );
}

void test("buildRendererMessages builds an append-only conversation shape", () => {
  const messages = buildRendererMessages(
    [narrative("t1", "第一轮输入", "第一轮正文。")],
    "贴上去！",
  );

  // user(第一轮输入) / assistant(第一轮正文) / user(本轮输入+packet)
  assert.equal(messages.length, 3);
  assert.deepEqual(
    messages.map((entry) => entry.role),
    ["user", "assistant", "user"],
  );
  assert.equal(messages[0]?.text, "第一轮输入");
  assert.equal(messages[1]?.text, "第一轮正文。");
  const final = messages[2]?.text ?? "";
  assert.match(final, /# Current Player Input/);
  assert.doesNotMatch(final, /# Render Mode/);
  assert.match(final, /贴上去！/);
  assert.match(final, /# Direction Packet/);
  assert.match(final, /Saber 突进受阻/);
  assert.doesNotMatch(final, /Length Floor/);
  assert.match(final, /Continue directly from the latest body prose/);
  assert.match(final, /do not preface it with renewed environment setup/);
  assert.match(final, /Output only Chinese body prose/);
});

void test("buildRendererMessages starts the first rendered scene without direct-reply history", () => {
  const messages = buildRendererMessages(
    [direct("t1", "开始游戏", "请选择开局。")],
    "FSF，新手模式。",
  );

  assert.equal(messages.length, 1);
  const openingPrompt = messages[0]?.text ?? "";
  assert.match(openingPrompt, /# Render Mode\n\nOpening Scene — Story Beginning/);
  assert.match(openingPrompt, /Follow the opening_protocol in the system prompt/);
  assert.match(openingPrompt, /Treat Current Player Input as premise and setup/);
  assert.doesNotMatch(
    openingPrompt,
    /the normal baseline before supernatural pressure distorts it/,
  );
  assert.match(openingPrompt, /FSF，新手模式。/);
  assert.doesNotMatch(openingPrompt, /请选择开局/);
  assert.doesNotMatch(openingPrompt, /开始游戏/);
});

void test("buildRendererMessages excludes direct replies between rendered turns", () => {
  const messages = buildRendererMessages(
    [narrative("t1", "第一轮输入", "第一轮正文。"), direct("t2", "规则问题", "规则回答。")],
    "继续行动",
  );

  assert.deepEqual(
    messages.map((message) => message.role),
    ["user", "assistant", "user"],
  );
  assert.equal(messages[0]?.text, "第一轮输入");
  assert.equal(messages[1]?.text, "第一轮正文。");
  assert.match(messages[2]?.text ?? "", /继续行动/);
  assert.doesNotMatch(messages[2]?.text ?? "", /规则问题|规则回答/);
});

void test("buildRendererMessages injects actor render names", () => {
  const messages = buildRendererMessages([], "继续。", undefined, [
    { actorId: "manaka_sajyou_labyrinth", renderName: "沙条爱歌" },
    { actorId: "saber", renderName: "Saber", note: "主角" },
  ]);

  const final = messages.at(-1)?.text ?? "";
  assert.match(final, /# Actor Render Names \(binding\)/);
  assert.match(final, /^- 沙条爱歌$/mu);
  assert.match(final, /^- Saber \(主角\)$/mu);
  assert.doesNotMatch(final, /manaka_sajyou_labyrinth/);
  assert.match(final, /Use each name below exactly for every appearance in Chinese prose/);
});

void test("actor ids never reach the renderer, because they may encode a hidden true name", () => {
  const packet = parseRenderPacket({
    ...PACKET_ARGS,
    npcStances: [{ actorId: "gilgamesh", stance: "傲慢", wants: "看戏", move: "抬手叫停" }],
    npcOmissions: [
      { actorId: "tohsaka-rin", reasonCode: "unconscious", playerSafeNote: "倒在墙边" },
    ],
  });
  const names = [
    { actorId: "gilgamesh", renderName: "Archer" },
    { actorId: "tohsaka-rin", renderName: "远坂凛" },
  ];
  const text = formatRendererMessages(buildRenderHistory([], "继续。"), packet, names)
    .map((message) => message.text)
    .join("\n");

  assert.doesNotMatch(text, /gilgamesh|tohsaka-rin|actorId/u);
  assert.match(text, /"renderName": "Archer"/u);
  assert.match(text, /"renderName": "远坂凛"/u);
  assert.throws(
    () => formatRendererMessages(buildRenderHistory([], "继续。"), packet, []),
    /没有固定译名/u,
  );
});

void test("buildRendererMessages injects player-safe NPC render cards", () => {
  const messages = buildRendererMessages(
    [],
    "继续。",
    undefined,
    [],
    "【绫香】\n  行动风格：迟疑时先后退半步\n  语癖/对话范例：『等、等一下。』",
  );

  const final = messages.at(-1)?.text ?? "";
  assert.match(final, /# NPC Render Cards/);
  assert.match(final, /【绫香】/);
  assert.match(final, /『等、等一下。』/);
  assert.match(final, /do not authorize new facts or actions beyond the Direction Packet/i);
});

function turnsFixture(total: number, padding = ""): SettledTurn[] {
  return Array.from({ length: total }, (_, index) => {
    const turn = index + 1;
    return narrative(`t${turn}`, `输入 ${turn}`, `正文 ${turn}。${padding}`, `行动 ${turn}`);
  });
}

void test("buildRendererMessages prefers writer digests and falls back to packet digests", () => {
  const overrides = new Map([
    ["t2", "凛面对质问退让，同盟出现裂痕"],
    ["t99", "不存在的轮次"],
  ]);
  const messages = buildRendererMessages(turnsFixture(17), "最新输入", overrides);
  const digest = messages[0]?.text ?? "";
  // 第 2 轮用 writer 摘要，其余轮回退机械 packet 摘要
  assert.match(digest, /Turn 2: 凛面对质问退让，同盟出现裂痕/);
  assert.doesNotMatch(digest, /Turn 2: 行动 2/);
  assert.match(digest, /Turn 1: 行动 1/);
  assert.match(digest, /Turn 6: 行动 6/);
});

void test("buildRendererMessages keeps all turns full below the high-water mark", () => {
  const messages = buildRendererMessages(turnsFixture(16), "最新输入");
  // 16 轮全文（每轮 user+assistant）+ 末尾 user，无摘要层
  assert.equal(messages.length, 33);
  assert.equal(messages[0]?.text, "输入 1");
});

void test("buildRendererMessages cuts to the low-water mark with a digest layer", () => {
  const messages = buildRendererMessages(turnsFixture(17), "最新输入");
  // 越过高水位：边界跳到 6，全文层 = 第 7-17 轮（11 轮），前 6 轮进摘要层
  const digest = messages[0]?.text ?? "";
  assert.equal(messages[0]?.role, "user");
  assert.match(digest, /# Early Turn Digest/);
  assert.match(digest, /Turn 1: 行动 1/);
  assert.match(digest, /Turn 6: 行动 6/);
  assert.doesNotMatch(digest, /Turn 7:/);
  // 摘要 1 + 全文 11×2 + 末尾 1
  assert.equal(messages.length, 24);
  assert.equal(messages[1]?.text, "输入 7");
  // 再涨到 22 轮：边界不动（滞回），全文层 16 轮
  const grown = buildRendererMessages(turnsFixture(22), "最新输入");
  assert.equal(grown[1]?.text, "输入 7");
  assert.equal(grown.length, 1 + 16 * 2 + 1);
});

void test("buildRendererMessages demotes turns to digest when prose exceeds the char budget", () => {
  const result = buildRendererMessages(turnsFixture(12, "字".repeat(5000)), "最新输入");
  // 12×5000 字超 45k 预算：前 2 轮降级进摘要，全文层保留 10 轮
  const digest = result[0]?.text ?? "";
  assert.match(digest, /Turn 2: 行动 2/);
  assert.equal(result[1]?.text, "输入 3");
});

void test("lintRenderedProse flags secret leaks as block findings", () => {
  const report = lintRenderedProse("她的真名是两仪式。", ["两仪式"]);
  assert.equal(report.leaks.length, 1);
  assert.ok(report.findings.length >= 1);
});

void test("redactSecrets masks unrevealed secret strings", () => {
  const redacted = redactSecrets("两仪式出刀，两仪式收刀。", ["两仪式"]);
  assert.doesNotMatch(redacted, /两仪式/);
  assert.match(redacted, /▮/);
});

void test("buildLintRetryMessages appends draft and violations after the base prefix", () => {
  const base = [{ role: "user" as const, text: "BASE" }];
  const retry = buildLintRetryMessages(base, "首稿正文", [
    { ruleId: "report-sentence", severity: "warn", match: "目标完成", excerpt: "x" },
  ]);
  assert.equal(retry.length, 3);
  assert.equal(retry[0]?.text, "BASE");
  assert.equal(retry[1]?.role, "assistant");
  assert.equal(retry[1]?.text, "首稿正文");
  const retryPrompt = retry[2]?.text ?? "";
  assert.match(retryPrompt, /report-sentence/);
  assert.match(retryPrompt, /篇幅不变/);
});

void test("the renderer is told the campaign premise", () => {
  const history = buildRenderHistory([], "点一杯咖啡");
  const [message] = formatRendererMessages(history, PACKET, [], undefined, undefined, "搞笑空间。");
  assert.match(message?.text ?? "", /# Story Premise\n\n搞笑空间。/);
});
