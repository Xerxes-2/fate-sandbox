import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../state/state-store.ts";
import {
  forgetActorKnowledge,
  recordActorKnowledgeFact,
  reviseActorAgenda,
  stopTrackingActor,
  upsertActorAgenda,
} from "./actor-agenda.ts";

void test("upsertActorAgenda creates and replaces an agenda for one actor", () => {
  const draft = createInitialState();

  const created = upsertActorAgenda(draft, {
    actorId: draft.public.protagonistActorId,
    goal: " leave the gate ",
    fear: "being watched",
    currentOrder: null,
    lastIndependentActionAt: null,
  });
  const replaced = upsertActorAgenda(draft, {
    actorId: draft.public.protagonistActorId,
    goal: "cross the street",
    fear: "losing time",
    currentOrder: "move now",
    lastIndependentActionAt: "2004-01-30T07:00:00.000Z",
  });

  assert.equal(created.goal, "leave the gate");
  assert.equal(replaced.currentOrder, "move now");
  assert.equal(Object.keys(draft.secrets.actorStates).length, 1);
  assert.equal(
    draft.secrets.actorStates[draft.public.protagonistActorId]?.agenda?.goal,
    "cross the street",
  );
});

void test("reviseActorAgenda keeps fields that were not given and stamps offscreen action", () => {
  const draft = createInitialState();
  const actorId = draft.public.protagonistActorId;
  assert.throws(() => reviseActorAgenda(draft, actorId, { goal: "watch" }), /goal 和 fear/);
  reviseActorAgenda(draft, actorId, { goal: "watch", fear: "ambush", currentOrder: "wait" });

  const acted = reviseActorAgenda(draft, actorId, { actedOffscreen: true });
  assert.equal(acted.currentOrder, "wait");
  assert.equal(acted.lastIndependentActionAt, draft.public.clock.currentAt);

  const freed = reviseActorAgenda(draft, actorId, { currentOrder: null });
  assert.equal(freed.goal, "watch");
  assert.equal(freed.currentOrder, null);
  assert.equal(freed.lastIndependentActionAt, draft.public.clock.currentAt);
  assert.throws(() => reviseActorAgenda(draft, "ghost", { goal: "a", fear: "b" }), /ghost 不存在/);
});

void test("knowledge is deduplicated on entry and forgotten by its exact text", () => {
  const draft = createInitialState();
  const actorId = draft.public.protagonistActorId;
  recordActorKnowledgeFact(draft, actorId, "suspects", "someone is watching");
  recordActorKnowledgeFact(draft, actorId, "suspects", " someone is watching ");
  recordActorKnowledgeFact(draft, actorId, "falseBeliefs", "the road is empty");
  assert.deepEqual(draft.secrets.actorStates[actorId]?.knowledgeLens?.suspects, [
    "someone is watching",
  ]);

  const lens = forgetActorKnowledge(draft, actorId, "the road is empty");
  assert.deepEqual(lens.falseBeliefs, []);
  assert.deepEqual(lens.suspects, ["someone is watching"]);
  assert.throws(() => forgetActorKnowledge(draft, actorId, "the road is empty"), /没有这一条/);
});

void test("stopTrackingActor clears agenda and knowledge", () => {
  const draft = createInitialState();
  const actorId = draft.public.protagonistActorId;
  recordActorKnowledgeFact(draft, actorId, "knows", "the gate is open");
  stopTrackingActor(draft, actorId);
  assert.deepEqual(draft.secrets.actorStates, {});
  assert.throws(() => stopTrackingActor(draft, actorId), /没有需要清除/);
});
