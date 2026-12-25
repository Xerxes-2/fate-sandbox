import type { State } from "../state/state.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { timelineNotes } from "../../world-data/lookup.ts";
import { configureCampaign } from "../campaign/campaign.ts";
import { pushFact } from "../secrets/secret-facts.ts";
import { TIMELINE_IDS } from "../state/state-enum-schemas.ts";
import { createInitialState } from "../state/state-store.ts";
import { advanceClock } from "../turn/turn-time.ts";
import { buildBackstageDirectorPrompt } from "./backstage-director-prompt.ts";
import { recordTurnForDirector } from "./backstage-run.ts";
import { recordOffscreenEvent } from "./offscreen-event.ts";

function landEvent(draft: State, lineId: string, summary: string): void {
  recordOffscreenEvent(draft, {
    lineId,
    actorIds: ["lancer"],
    summary,
    facts: [{ text: `${summary}的内情`, knownBy: ["lancer"], markers: ["内情"] }],
    hiddenNames: [],
    futureHooks: [],
  });
}

void test("the director reads the note, the ledgers and who knows each secret", () => {
  const draft = createInitialState();
  advanceClock(draft, 60, "测试");
  pushFact(draft, { id: "secret-1", text: "Caster 在吸取镇民的魔力", knownBy: ["kuzuki"] });
  recordTurnForDirector(draft, { beatCompleted: false, note: "让葛木起疑" });
  const prompt = buildBackstageDirectorPrompt(draft);
  assert.match(prompt, /，共 60 分钟/u);
  assert.match(prompt, /GM 的要求：让葛木起疑/u);
  assert.match(prompt, /secret-1｜知情：kuzuki｜Caster 在吸取镇民的魔力/u);
  assert.ok(prompt.includes(draft.public.campaign.premise));
});

void test("times are written in the campaign's own time zone", () => {
  const draft = createInitialState();
  configureCampaign(draft, { presetId: "fsf_2008_snowfield", reason: "测试时区" });
  advanceClock(draft, 30, "测试");
  const prompt = buildBackstageDirectorPrompt(draft);
  assert.match(prompt, /21:00 到 .*21:30，共 30 分钟/u);
  assert.doesNotMatch(prompt, /\d{4}-\d{2}-\d{2}T/u);
});

void test("the time to fill starts where the last offscreen event ended", () => {
  const draft = createInitialState();
  advanceClock(draft, 60, "测试");
  landEvent(draft, "lancer-church", "枪兵向教会复命");
  advanceClock(draft, 40, "测试");
  const prompt = buildBackstageDirectorPrompt(draft);
  assert.match(prompt, /，共 40 分钟/u);
  assert.match(prompt, /- lancer-church｜.*枪兵向教会复命/u);
  assert.match(prompt, /知情：lancer｜枪兵向教会复命的内情/u);
});

void test("story window bans reach the director, and empty sections are left out", () => {
  const draft = createInitialState();
  assert.doesNotMatch(buildBackstageDirectorPrompt(draft), /# 不得发生/u);
  draft.public.scene.storyWindow = {
    currentArcId: "arc-1",
    currentBeatId: "beat-1",
    title: "试探",
    allowedActions: [],
    forbiddenEscalations: ["不得开战"],
    completionCriteria: [],
    nextBeatHints: [],
  };
  assert.match(buildBackstageDirectorPrompt(draft), /# 不得发生\n- 不得开战/u);
});

void test("every named timeline has notes for the director", () => {
  const missing = TIMELINE_IDS.filter((timeline) => timelineNotes(timeline) === undefined);
  assert.deepEqual(missing, ["custom"]);
});
