import assert from "node:assert/strict";
import test from "node:test";

import { getState, resetState } from "../../engine/core/state/state-store.ts";
import { updateNpcTool } from "./update-npc.ts";

const IMPRESSION = {
  presence: "安静但警觉",
  actionStyle: "先观察出口再回答",
  relationshipPosture: "谨慎合作",
  voiceMaterial: "“先等等。”短句，避免立即承诺。",
};
const SIGNAL = {
  targetActorId: "actor-1",
  signal: "道歉前换了话题",
  interpretation: "有所保留的关心",
  boundary: "不是告白",
  visibility: "player-known",
};

void test("one call records everything that changed about an NPC", () => {
  resetState();
  const result = updateNpcTool({
    actorId: "actor-1",
    agenda: { goal: "守住校门", fear: "被包围", currentOrder: null },
    knowledge: { suspects: ["有人在监视校门"], forbiddenKnowledge: ["未揭示的真名"] },
    impression: IMPRESSION,
    relationships: [SIGNAL, { ...SIGNAL, sourceEventId: "event-1", visibility: "secret" }],
  });
  const { public: open, secrets } = getState();
  assert.equal(secrets.actorStates["actor-1"]?.agenda?.goal, "守住校门");
  assert.deepEqual(secrets.actorStates["actor-1"]?.knowledgeLens?.suspects, ["有人在监视校门"]);
  assert.equal(open.actorImpressions["actor-1"]?.presence, "安静但警觉");
  assert.equal(open.relationshipSignals.length, 1);
  assert.equal(secrets.relationshipSignals[0]?.sourceEventId, "event-1");
  assert.match(result.content[0]?.text ?? "", /印象卡已替换/);
});

void test("later calls touch only the parts they mention", () => {
  resetState();
  updateNpcTool({
    actorId: "actor-1",
    agenda: { goal: "守住校门", fear: "被包围" },
    knowledge: { falseBeliefs: ["学校没人"] },
  });
  updateNpcTool({
    actorId: "actor-1",
    agenda: { actedOffscreen: true },
    knowledge: { forget: ["学校没人"], knows: ["学校里有人"] },
  });
  const tracked = getState().secrets.actorStates["actor-1"];
  assert.equal(tracked?.agenda?.goal, "守住校门");
  assert.equal(tracked?.agenda?.lastIndependentActionAt, getState().public.clock.currentAt);
  assert.deepEqual(tracked?.knowledgeLens?.falseBeliefs, []);
  assert.deepEqual(tracked?.knowledgeLens?.knows, ["学校里有人"]);

  updateNpcTool({ actorId: "actor-1", stopTracking: "离开了冬木" });
  assert.deepEqual(getState().secrets.actorStates, {});
});

void test("a rejected part leaves the rest unwritten", () => {
  resetState();
  assert.throws(
    () =>
      updateNpcTool({
        actorId: "actor-1",
        impression: IMPRESSION,
        relationships: [{ ...SIGNAL, targetActorId: "ghost" }],
      }),
    /actor ghost 不存在/,
  );
  assert.deepEqual(getState().public.actorImpressions, {});
});

void test("update_npc rejects empty, contradictory and malformed updates", () => {
  resetState();
  assert.throws(() => updateNpcTool({ actorId: "actor-1" }), /至少要更新一项/);
  assert.throws(
    () => updateNpcTool({ actorId: "actor-1", stopTracking: "退场", agenda: { goal: "x" } }),
    /不能同时更新/,
  );
  assert.throws(
    () =>
      updateNpcTool({ actorId: "actor-1", relationships: [{ ...SIGNAL, visibility: "public" }] }),
    /visibility 必须是允许值之一/,
  );
});
