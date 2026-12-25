import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../state/state-store.ts";
import { commitTurn } from "../turn/turn-commit.ts";
import { advanceClock } from "../turn/turn-time.ts";
import { buildBackstageDirectorPrompt } from "./backstage-director-prompt.ts";
import {
  collectDueNotices,
  postponeScheduledEvent,
  resolveScheduledEvent,
  scheduleEvent,
} from "./scheduled-event.ts";

void test("an event stays quiet until its time, then asks to be handled", () => {
  const draft = createInitialState();
  assert.throws(() => scheduleEvent(draft, 0, "立即到期"), /必须大于 0/);
  const event = scheduleEvent(draft, 30, "教会增援抵达冬木");
  advanceClock(draft, 29, "差一分钟");
  assert.deepEqual(collectDueNotices(draft), []);

  advanceClock(draft, 1, "刚好到期");
  const [notice] = collectDueNotices(draft);
  assert.match(notice ?? "", /已到期.*教会增援抵达冬木/);
  assert.match(notice ?? "", new RegExp(event.id));
});

void test("postponing counts from now; resolving logs the outcome and removes the event", () => {
  const draft = createInitialState();
  const { id } = scheduleEvent(draft, 10, "尸体被发现");
  advanceClock(draft, 20, "越过期限");
  postponeScheduledEvent(draft, id, 60);
  assert.deepEqual(collectDueNotices(draft), []);

  advanceClock(draft, 60, "再次到期");
  assert.equal(collectDueNotices(draft).length, 1);
  resolveScheduledEvent(draft, id, "尸体被晨跑者发现，警方封锁公园。");
  assert.deepEqual(draft.secrets.scheduledEvents, []);
  assert.match(draft.secrets.offscreenEventLog.at(-1)?.summary ?? "", /尸体被发现：.*警方封锁公园/);
  assert.match(buildBackstageDirectorPrompt(draft), /警方封锁公园/);
  assert.throws(() => resolveScheduledEvent(draft, id, "重复处理"), /不存在/);
});

void test("commitTurn warns when time crosses the due moment", () => {
  const draft = createInitialState();
  scheduleEvent(draft, 15, "增援抵达");
  const result = commitTurn(draft, {
    summary: "等待中时间流逝。",
    time: { kind: "elapsed", elapsedMinutes: 20, reason: "原地休整" },
    events: [],
  });
  assert.ok(result.warnings.some((entry) => entry.includes("幕后定时事件已到期")));
  assert.match(result.message, /幕后定时事件已到期/);
});
