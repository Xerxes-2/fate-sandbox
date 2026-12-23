import assert from "node:assert/strict";
import test from "node:test";

import { getOffscreenEventsForDebug } from "../secrets/secrets.ts";
import { buildGmBrief } from "../state/public-projection.ts";
import { createInitialState } from "../state/state-store.ts";
import { advanceClock } from "../turn/turn-time.ts";
import { recordOffscreenEvent } from "./offscreen-event.ts";

const INITIAL_TIME = "2004-01-30T07:00:00.000Z";

void test("offscreen events records secret offscreen events outside the public GM brief", () => {
  const draft = createInitialState();
  advanceClock(draft, 60, "测试推进到幕后事件结束后");
  const result = recordOffscreenEvent(draft, {
    lineId: "lancer-church",
    actorIds: [draft.public.protagonistActorId],
    timeRange: { start: INITIAL_TIME, end: INITIAL_TIME },
    visibility: "secret",
    summary: "库丘林完成森林外缘侦察。",
    facts: [
      {
        text: "言峰命令库丘林明晚继续监视柳洞寺外围。",
        knownBy: ["offscreen-actor"],
        markers: ["言峰命令库丘林"],
      },
    ],
    hiddenNames: [],
    futureHooks: ["玩家靠近柳洞寺外围时可能被 Lancer 发现。"],
    createdFrom: "parallel-line-subagent",
    pressureType: "servant-autonomy",
    pressureSlotId: null,
  });

  assert.match(result.eventId, /^offscreen-event-/);
  assert.equal(getOffscreenEventsForDebug(draft).length, 1);
  assert.doesNotMatch(buildGmBrief(draft.public), /库丘林完成森林外缘侦察/);
});

void test("offscreen events rejects direct player-known writes", () => {
  const draft = createInitialState();
  advanceClock(draft, 60, "测试推进到幕后事件结束后");
  assert.throws(
    () =>
      recordOffscreenEvent(draft, {
        lineId: "lancer-church",
        actorIds: [draft.public.protagonistActorId],
        timeRange: { start: INITIAL_TIME, end: INITIAL_TIME },
        visibility: "player-known",
        summary: "这不应由幕后事件工具直接公开。",
        facts: [],
        hiddenNames: [],
        futureHooks: [],
        createdFrom: "parallel-line-subagent",
        pressureType: "servant-autonomy",
        pressureSlotId: null,
      }),
    /不能直接写入 player-known/,
  );
});

void test("offscreen events cannot end after the game clock", () => {
  const draft = createInitialState();
  assert.throws(
    () =>
      recordOffscreenEvent(draft, {
        lineId: "future-patrol",
        actorIds: ["orlando-reeve"],
        timeRange: { start: INITIAL_TIME, end: "2004-01-30T08:00:00.000Z" },
        visibility: "secret",
        summary: "未来巡逻不应提前落地。",
        facts: [],
        hiddenNames: [],
        futureHooks: [],
        createdFrom: "gm",
        pressureType: "servant-autonomy",
        pressureSlotId: null,
      }),
    /只能记录已完成的幕后事件/,
  );
});
