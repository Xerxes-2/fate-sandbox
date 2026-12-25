import assert from "node:assert/strict";
import test from "node:test";

import { recordActorKnowledgeFact, upsertActorAgenda } from "../engine/core/actor/actor-agenda.ts";
import { recordRelationshipSignal } from "../engine/core/actor/relationship-signal.ts";
import { configureCampaign } from "../engine/core/campaign/campaign.ts";
import { pushFact } from "../engine/core/secrets/secret-facts.ts";
import { buildTimelineStateContextFromRaw } from "../engine/core/state/state-file-projection.ts";
import { createInitialState } from "../engine/core/state/state-store.ts";
import { isRecord } from "../engine/core/utils/typebox-validation.ts";

void test("timeline subagent context renders campaign timezone local time", () => {
  const draft = createInitialState();
  const protagonistActorId = draft.public.protagonistActorId;
  configureCampaign(draft, {
    presetId: "fsf_2008_snowfield",
    reason: "测试 Denver 时区注入。",
  });
  upsertActorAgenda(draft, {
    actorId: protagonistActorId,
    goal: "leave the exposed street",
    fear: "being fixed by surveillance",
    currentOrder: "keep moving",
    lastIndependentActionAt: null,
  });
  recordActorKnowledgeFact(draft, protagonistActorId, "suspects", "the cordon is not random");
  recordRelationshipSignal(draft, {
    actorId: protagonistActorId,
    targetActorId: protagonistActorId,
    signal: "keeps moving instead of asking for help",
    interpretation: "self-protection is overriding trust",
    boundary: "do not frame this as resolved trust",
    sourceEventId: null,
    visibility: "player-known",
  });
  draft.secrets.offscreenEventLog.push({
    id: "offscreen-1",
    lineId: "orlando-police",
    actorIds: ["orlando"],
    timeRange: { start: "2008-06-03T02:30:00.000Z", end: "2008-06-03T03:00:00.000Z" },
    visibility: "secret",
    summary: "Police patrols expand their camera review around the player route.",
    hiddenNames: [],
    futureHooks: ["A camera gap can become an actionable trace"],
    createdFrom: "gm",
    pressureType: "servant-autonomy",
    pressureSlotId: null,
  });
  pushFact(draft, {
    id: "offscreen-fact-1",
    text: "Institutional search pressure increases",
    knownBy: ["orlando-reeve"],
    markers: ["search pressure"],
    sourceEventId: "offscreen-1",
  });

  const raw: unknown = JSON.parse(JSON.stringify(draft));
  if (!isRecord(raw)) {
    throw new Error("serialized state must be an object");
  }

  const context = buildTimelineStateContextFromRaw(raw);

  assert.equal(context.currentAt, "2008-06-03T03:00:00.000Z");
  assert.equal(context.currentAtUtc, "2008-06-03T03:00:00.000Z");
  assert.equal(context.timezone, "America/Denver");
  assert.equal(context.displayTime, "2008年06月02日 星期一 21:00");
  assert.equal(context.currentLocalTime, "2008年06月02日 星期一 21:00");
  assert.match(
    context.timeRangeRule,
    /当前 UTC 2008-06-03T03:00:00\.000Z = America\/Denver 本地 2008年06月02日 星期一 21:00/,
  );
  assert.match(context.timeRangeRule, /不得把本地时钟直接加 Z 输出/);

  const protagonist = context.actors.find((actor) => actor.actorId === protagonistActorId);
  assert.ok(protagonist);
  assert.equal(protagonist.agenda?.goal, "leave the exposed street");
  assert.deepEqual(protagonist.knowledgeLens?.suspects, ["the cordon is not random"]);
  assert.equal(context.relationshipSignals[0]?.signal, "keeps moving instead of asking for help");

  const institutional = context.pressurePalette.find(
    (slot) => slot.id === "fsf-institutional-line",
  );
  assert.ok(institutional);
  assert.equal(institutional.recentUses, 1);
  assert.equal(institutional.coolingDown, true);
  assert.ok(context.pressurePalette.some((slot) => slot.id === "fsf-land-myth-aftermath"));
});
