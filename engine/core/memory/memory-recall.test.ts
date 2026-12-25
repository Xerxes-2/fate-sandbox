import type { State } from "../state/state.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../state/state-store.ts";
import { recallMemory } from "./memory-recall.ts";
import { recordMemory } from "./memory.ts";

function stateWithMemories(): State {
  const draft = createInitialState();
  const { protagonistActorId, actors, clock, turnLog } = draft.public;
  const seed = actors[protagonistActorId];
  assert.ok(seed);
  actors["zhou-liben"] = {
    ...structuredClone(seed),
    id: "zhou-liben",
    presentation: { ...seed.presentation, internalName: "周立本", renderName: "周老板" },
  };
  draft.public.memory.pinnedFacts = [];
  recordMemory(draft, { kind: "pin-fact", scope: "npc", subject: "周立本", text: "做过刑警" });
  recordMemory(draft, { kind: "record-event", title: "停电", summary: "商店街停电。" });
  recordMemory(draft, { kind: "record-event", title: "旧伤", summary: "周老板断了左臂。" });
  turnLog.push({
    id: "turn-1",
    summary: "在商店街买了雨衣。",
    startedAt: clock.currentAt,
    endedAt: clock.currentAt,
    time: { kind: "elapsed", elapsedMinutes: 5, reason: "采购" },
  });
  return draft;
}

const EVERYTHING = { keywords: [], actorId: undefined, limit: 8 };

void test("facts, events and turn summaries are searched together", () => {
  const state = stateWithMemories();
  const { facts, events, turns } = recallMemory(state, { ...EVERYTHING, keywords: ["商店街"] });
  assert.deepEqual(facts, []);
  assert.deepEqual(
    events.map(({ title }) => title),
    ["停电"],
  );
  assert.equal(turns[0]?.summary, "在商店街买了雨衣。");
  assert.equal(recallMemory(state, EVERYTHING).totalMatches, 4);
});

void test("any keyword matches; an actor id also finds memories that only use the name", () => {
  const state = stateWithMemories();
  assert.equal(recallMemory(state, { ...EVERYTHING, keywords: ["刑警", "雨衣"] }).totalMatches, 2);

  const byActor = recallMemory(state, { ...EVERYTHING, actorId: "zhou-liben" });
  assert.equal(byActor.facts.length, 1);
  assert.deepEqual(
    byActor.events.map(({ title }) => title),
    ["旧伤"],
  );
});

void test("the limit keeps the latest entries but still counts them all", () => {
  const { events, totalMatches } = recallMemory(stateWithMemories(), { ...EVERYTHING, limit: 1 });
  assert.deepEqual(
    events.map(({ title }) => title),
    ["旧伤"],
  );
  assert.equal(totalMatches, 4);
});
