import type { State } from "../state/state.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { timelineNotes } from "../../world-data/lookup.ts";
import { configureCampaign } from "../campaign/campaign.ts";
import { pushFact } from "../secrets/secret-facts.ts";
import { TIMELINE_IDS } from "../state/state-enum-schemas.ts";
import { createInitialState } from "../state/state-store.ts";
import { buildBackstageDirectorPrompt } from "./backstage-director-prompt.ts";
import { offscreenTimeRange, recordOffscreenEvent } from "./offscreen-event.ts";

function landEvent(draft: State, lineId: string, summary: string): void {
  recordOffscreenEvent(draft, {
    lineId,
    actorIds: ["lancer"],
    timeRange: offscreenTimeRange(draft, lineId),
    visibility: "secret",
    summary,
    facts: [{ text: `${summary}的内情`, knownBy: ["lancer"], markers: ["内情"] }],
    hiddenNames: [],
    futureHooks: [],
    createdFrom: "gm",
  });
}

void test("the director reads the line, the ledgers and who knows each secret", () => {
  const draft = createInitialState();
  pushFact(draft, { id: "secret-1", text: "Caster 在吸取镇民的魔力", knownBy: ["kuzuki"] });
  const prompt = buildBackstageDirectorPrompt(draft, {
    lineId: "caster-ryudou",
    elapsedMinutes: 60,
    note: "让葛木起疑",
  });
  assert.match(prompt, /line：caster-ryudou/u);
  assert.match(prompt, /，共 60 分钟/u);
  assert.match(prompt, /GM 的要求：让葛木起疑/u);
  assert.match(prompt, /secret-1｜知情：kuzuki｜Caster 在吸取镇民的魔力/u);
  assert.ok(prompt.includes(draft.public.campaign.premise));
});

void test("times are written in the campaign's own time zone", () => {
  const draft = createInitialState();
  configureCampaign(draft, { presetId: "fsf_2008_snowfield", reason: "测试时区" });
  const prompt = buildBackstageDirectorPrompt(draft, { lineId: "orlando", elapsedMinutes: 30 });
  assert.match(prompt, /21:00 到 .*21:30，共 30 分钟/u);
  assert.doesNotMatch(prompt, /\d{4}-\d{2}-\d{2}T/u);
});

void test("a line's own last event stays visible after newer ones push it out", () => {
  const draft = createInitialState();
  landEvent(draft, "lancer-church", "枪兵向教会复命");
  for (let index = 1; index <= 7; index += 1) {
    landEvent(draft, "other", `别处的事${index}号`);
  }
  const prompt = buildBackstageDirectorPrompt(draft, {
    lineId: "lancer-church",
    elapsedMinutes: 0,
  });
  assert.match(prompt, /枪兵向教会复命/u);
  assert.match(prompt, /知情：lancer｜别处的事7号的内情/u);
  assert.doesNotMatch(prompt, /别处的事1号/u);
});

void test("story window bans reach the director, and empty sections are left out", () => {
  const draft = createInitialState();
  const request = { lineId: "any", elapsedMinutes: 10 };
  assert.doesNotMatch(buildBackstageDirectorPrompt(draft, request), /# 不得发生/u);
  draft.public.scene.storyWindow = {
    currentArcId: "arc-1",
    currentBeatId: "beat-1",
    title: "试探",
    allowedActions: [],
    forbiddenEscalations: ["不得开战"],
    completionCriteria: [],
    nextBeatHints: [],
  };
  assert.match(buildBackstageDirectorPrompt(draft, request), /# 不得发生\n- 不得开战/u);
});

void test("every named timeline has notes for the director", () => {
  const missing = TIMELINE_IDS.filter((timeline) => timelineNotes(timeline) === undefined);
  assert.deepEqual(missing, ["custom"]);
});
