import assert from "node:assert/strict";
import test from "node:test";

import { setActorAgenda, setActorKnowledgeLens } from "../secrets/secret-actor-state.ts";
import { createInitialState } from "../state/state-store.ts";
import { buildBackstageGmBrief } from "./backstage-brief.ts";
import { recordDirectorStart } from "./backstage-run.ts";
import { backstageCandidate } from "./backstage.test-helper.ts";

void test("a delivered candidate is shown in full; a running director is not mentioned", () => {
  const state = createInitialState();
  assert.equal(buildBackstageGmBrief(state, new Map()), "当前没有幕后事项。");
  recordDirectorStart(state, "a");
  assert.equal(buildBackstageGmBrief(state, new Map()), "当前没有幕后事项。");
  const brief = buildBackstageGmBrief(
    state,
    new Map([["a", { kind: "candidate", candidate: backstageCandidate("caster") }]]),
  );
  assert.match(brief, /lineId: caster-ryudou/);
  assert.match(brief, /抽取沉睡住户的魔力/);
  assert.match(brief, /居民异常疲惫/);
});

void test("scheduled events remain discoverable without tool receipts", () => {
  const state = createInitialState();
  state.secrets.scheduledEvents.push({
    id: "scheduled-contact",
    dueAt: state.public.clock.currentAt,
    summary: "联络人抵达",
  });

  const brief = buildBackstageGmBrief(state, new Map());

  assert.match(brief, /scheduled-contact｜.*｜联络人抵达/);
  assert.match(brief, /幕后定时事件已到期/);
  assert.match(brief, /resolve-due/);
});

void test("the GM sees what each NPC wants, does and knows, on scene or not", () => {
  const state = createInitialState();
  setActorAgenda(state.secrets, "elias-cooper", {
    actorId: "elias-cooper",
    goal: "把从者当成果交差",
    fear: "召出来的东西不听话",
    currentOrder: "确认召唤成功后现身",
    lastIndependentActionAt: null,
  });
  setActorKnowledgeLens(state.secrets, "elias-cooper", {
    actorId: "elias-cooper",
    knows: Array.from({ length: 8 }, (_, index) => `见闻${index + 1}`),
    suspects: [],
    falseBeliefs: ["照抄步骤就一定成功"],
    forbiddenKnowledge: [],
  });

  const brief = buildBackstageGmBrief(state, new Map());

  assert.match(brief, /elias-cooper，不在场）想要：把从者当成果交差｜最怕：.*｜正在做：确认召唤/);
  assert.match(brief, /知道：见闻3；.*见闻8（另有更早的 2 条）/);
  assert.match(brief, /误以为：照抄步骤就一定成功/);
  assert.doesNotMatch(brief, /怀疑：|不该知道：/);

  state.public.scene.presentActorIds.push("elias-cooper");
  assert.match(buildBackstageGmBrief(state, new Map()), /elias-cooper，在场）/);
});
