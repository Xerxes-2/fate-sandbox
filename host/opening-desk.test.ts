import type { JsonObject } from "@earendil-works/pi-durable";

import type { OpeningView } from "./opening-desk.ts";

import { fauxAssistantMessage } from "@earendil-works/pi-ai";
import assert from "node:assert/strict";
import test from "node:test";

import {
  callTool,
  createFauxModels,
  FAUX_PROSE_MODEL,
  initializeServant,
  openFauxGame,
  submitPacket,
} from "./faux-game.test-helper.ts";
import { type Game } from "./game.ts";

function edit(values: JsonObject): ReturnType<typeof callTool> {
  return callTool("edit_opening", {
    edits: Object.entries(values).map(([path, value]) => ({ path, value })),
  });
}

async function openingOf(game: Game): Promise<OpeningView> {
  const { opening } = await game.view();
  assert.ok(opening);
  return opening;
}

void test("the assistant looks things up, fills the form and answers", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  await game.saveOpening({ "protagonist.name": "小满" });
  faux.script.setup.push(
    callTool("lookup", { query: "远坂凛" }),
    edit({ "protagonist.name": "满月", "human.background": "花店的女儿" }),
    fauxAssistantMessage("背景写好了，名字想改成满月。"),
  );
  await game.chat({ text: "我想当花店的女儿", images: [] });
  await game.waitForIdle();

  const { values, assisted, chat } = await openingOf(game);
  assert.equal(values["protagonist.name"], "小满");
  assert.equal(values["human.background"], "花店的女儿");
  assert.deepEqual(assisted, ["human.background"]);
  assert.equal(chat.running, false);
  const answer = chat.messages[1];
  assert.ok(answer?.role === "assistant");
  assert.equal(answer.text, "背景写好了，名字想改成满月。");
  assert.equal(answer.failure, null);
  assert.deepEqual(faux.requests[0]?.tools, [
    "lookup",
    "search_canon_wiki",
    "read_canon_wiki",
    "edit_opening",
  ]);
  assert.match(JSON.stringify(faux.requests[0]?.messages), /玩家写的）：小满/u);

  const suggested = answer.changes.findIndex(({ status }) => status === "proposed");
  const applied = answer.changes.findIndex(({ status }) => status === "applied");
  await game.decideOpeningChange({ message: 1, change: suggested, accept: true });
  await game.decideOpeningChange({ message: 1, change: applied, accept: false });
  const decided = (await openingOf(game)).values;
  assert.equal(decided["protagonist.name"], "满月");
  assert.equal(decided["human.background"], "");
  await assert.rejects(
    game.decideOpeningChange({ message: 1, change: applied, accept: false }),
    /不能再撤销/u,
  );

  faux.script.setup.push(fauxAssistantMessage("好。"));
  await game.chat({ text: "先不写背景", images: [] });
  await game.waitForIdle();
  const latest = JSON.stringify(faux.requests.at(-1)?.messages);
  assert.match(latest, /玩家撤销或没有采用的/u);
  assert.match(latest, /我想当花店的女儿/u);
  await game.close();
});

void test("a rejected edit goes back to the model and leaves the form alone", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.setup.push(
    edit({ "human.background": "花店的女儿", "servant.trueName": "半" }),
    edit({ "human.background": "花店的女儿" }),
    fauxAssistantMessage("写好了。"),
  );
  await game.chat({ text: "花店的女儿", images: [] });
  await game.waitForIdle();
  assert.match(JSON.stringify(faux.requests[1]?.messages.at(-1)), /没有 servant\.trueName/u);
  const { chat } = await openingOf(game);
  assert.ok(chat.messages[1]?.role === "assistant");
  assert.equal(chat.messages[1].changes.length, 1);
  await game.close();
});

void test("a failed answer keeps its edits and can be retried", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  // 第二步没有脚本，模型调用失败。
  faux.script.setup.push(edit({ "people.people": [{ name: "凛", relation: "同学" }] }));
  await game.chat({ text: "让凛出场", images: [] });
  await game.waitForIdle();
  const failed = (await openingOf(game)).chat.messages[1];
  assert.ok(failed?.role === "assistant");
  assert.match(failed.failure ?? "", /没能回答/u);
  assert.equal(failed.changes[0]?.afterText, "人物「凛」；与主角的关系：同学");

  faux.script.setup.push(fauxAssistantMessage("凛会登场。"));
  await game.retryChat();
  await game.waitForIdle();
  const answered = (await openingOf(game)).chat.messages[1];
  assert.ok(answered?.role === "assistant");
  assert.equal(answered.failure, null);
  assert.equal(answered.changes.length, 1);
  await game.decideOpeningChange({ message: 1, change: 0, accept: false });
  assert.deepEqual((await openingOf(game)).values["people.people"], []);
  await assert.rejects(game.retryChat(), /没有需要重试/u);
  await game.close();
});

void test("starting stops the assistant, and the chat never reaches play", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  await game.setChatModel(`faux/${FAUX_PROSE_MODEL}`);
  await assert.rejects(game.setChatModel("faux/none"), /模型不可用/u);
  await game.saveOpening({ presetId: "fsf_2008_snowfield", roleId: "servant" });
  const asked = Promise.withResolvers<undefined>();
  faux.script.setup.push(async (_messages, signal) => {
    asked.resolve(undefined);
    await new Promise((resolve) => signal?.addEventListener("abort", resolve));
    return edit({ "scene.place": "不该出现的地点" });
  });
  await game.chat({ text: "只在聊天里说过的话", images: [] });
  await asked.promise;
  await assert.rejects(game.chat({ text: "再说一句", images: [] }), /还在回答/u);

  faux.script.settlement.push(initializeServant(), submitPacket());
  await game.start();
  await game.waitForIdle();
  assert.equal((await game.view()).opening, null);
  assert.equal(faux.requests[0]?.model, FAUX_PROSE_MODEL);
  const played = faux.requests.filter(({ pass }) => pass !== "setup");
  assert.ok(played.length > 0);
  assert.doesNotMatch(JSON.stringify(played), /只在聊天里说过的话|不该出现的地点/u);
  await assert.rejects(game.chat({ text: "开局后", images: [] }), /已经开始/u);
  await game.close();
});

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
const imagesIn = (messages: unknown): number => JSON.stringify(messages).split(JPEG).length - 1;

void test("pictures reach the assistant, follow-ups still see them, and play never does", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  faux.script.setup.push(
    edit({ "protagonist.appearance": "黑色短发" }),
    fauxAssistantMessage("外貌写好了。"),
    fauxAssistantMessage("再细一点。"),
  );
  await game.chat({ text: "", images: [JPEG] });
  await game.waitForIdle();
  const asked = (await openingOf(game)).chat.messages[0];
  assert.ok(asked?.role === "player");
  assert.equal(asked.images.length, 1);
  assert.equal(imagesIn(await game.view()), 0);
  assert.equal(await game.chatImage(asked.images[0] ?? ""), JPEG);
  assert.equal(await game.chatImage("toString"), undefined);
  assert.equal(imagesIn(faux.requests[0]?.messages), 1);

  await game.chat({ text: "衣服呢", images: [] });
  await game.waitForIdle();
  assert.equal(imagesIn(faux.requests.at(-1)?.messages), 1);

  faux.script.settlement.push(initializeServant(), submitPacket());
  await game.saveOpening({ presetId: "fsf_2008_snowfield", roleId: "servant" });
  await game.start();
  await game.waitForIdle();
  assert.equal(imagesIn(faux.requests.filter(({ pass }) => pass !== "setup")), 0);
  await game.close();
});

void test("pictures are refused when they are not JPEG, too many, or the model cannot see", async () => {
  const faux = createFauxModels();
  const { game } = await openFauxGame(faux);
  await assert.rejects(game.chat({ text: "看", images: ["PHN2Zz4="] }), /JPEG/u);
  await assert.rejects(game.chat({ text: "看", images: Array(5).fill(JPEG) }), /最多发 4 张/u);
  await assert.rejects(game.chat({ text: "看", images: JPEG }), /列表/u);
  // 第一次回答失败后换成看不了图的模型，重试也要说清楚原因。
  await game.chat({ text: "看", images: [JPEG] });
  await game.waitForIdle();
  await game.setChatModel(`faux/${FAUX_PROSE_MODEL}`);
  await game.retryChat();
  await game.waitForIdle();
  const answer = (await openingOf(game)).chat.messages[1];
  assert.ok(answer?.role === "assistant");
  assert.match(answer.failure ?? "", /看不了图片/u);
  await assert.rejects(game.chat({ text: "看", images: [JPEG] }), /看不了图片/u);
  assert.equal((await openingOf(game)).chat.messages.length, 2);
  await game.close();
});
