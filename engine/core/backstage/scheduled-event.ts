/**
 * 幕后定时事件：约定在未来某个游戏内时刻发生的事。
 *
 * 入口是 update_hook，但内容属于秘密，存在 secrets.scheduledEvents 里，不进公开的
 * “未了的事”。到期后由 canonical commit 的返回值和幕后简报提醒，GM 无需自行记忆。
 */

import type { ScheduledEvent, State } from "../state/state.ts";

import { Temporal } from "@js-temporal/polyfill";

import { formatHumanTime } from "../utils/date-time.ts";
import { createId } from "../utils/ids.ts";
import { assertNonEmptyString, assertNonNegativeInteger } from "../utils/typebox-validation.ts";

export function scheduleEvent(draft: State, dueInMinutes: number, summary: string): ScheduledEvent {
  const event: ScheduledEvent = {
    id: createId(draft, "scheduled-event"),
    dueAt: dueInstant(draft, dueInMinutes),
    summary: assertNonEmptyString(summary, "summary"),
  };
  draft.secrets.scheduledEvents.push(event);
  return event;
}

/** 到期处理：结果记入 secretEventLog 后移除。 */
export function resolveScheduledEvent(
  draft: State,
  eventId: string,
  outcome: string,
): ScheduledEvent {
  const outcomeValue = assertNonEmptyString(outcome, "outcome");
  const event = requireScheduledEvent(draft, eventId);
  draft.secrets.secretEventLog.push({
    id: createId(draft, "secret-event"),
    time: draft.public.clock.currentAt,
    summary: `[scheduled:${event.summary}] ${outcomeValue}`,
    relatedActorIds: [],
  });
  draft.secrets.scheduledEvents = draft.secrets.scheduledEvents.filter(
    (entry) => entry.id !== event.id,
  );
  return event;
}

/** 从当前时刻起重新计时。 */
export function postponeScheduledEvent(
  draft: State,
  eventId: string,
  dueInMinutes: number,
  reason: string,
): ScheduledEvent {
  assertNonEmptyString(reason, "reason");
  const event = requireScheduledEvent(draft, eventId);
  event.dueAt = dueInstant(draft, dueInMinutes);
  return event;
}

export function formatScheduledEvent(state: State, event: ScheduledEvent): string {
  const due = formatHumanTime(event.dueAt, state.public.clock.timezone).display;
  return `${event.id}｜${due}｜${event.summary}`;
}

/** 只生成提醒文本，不改 state；处理必须走 update_hook 的显式动作。 */
export function collectDueNotices(state: State): string[] {
  const now = currentInstant(state);
  return state.secrets.scheduledEvents
    .filter((event) => Temporal.Instant.compare(Temporal.Instant.from(event.dueAt), now) <= 0)
    .map(
      (event) =>
        `⏰ 幕后定时事件已到期（${event.id}）：${event.summary}。用 update_hook 处理：已经发生用 resolve-due，有理由延后用 postpone-due。`,
    );
}

function dueInstant(state: State, dueInMinutes: number): string {
  const minutes = assertNonNegativeInteger(dueInMinutes, "dueInMinutes");
  if (minutes === 0) {
    throw new Error("dueInMinutes 必须大于 0；现在就发生的事直接结算。");
  }
  return currentInstant(state).add({ minutes }).toString({ fractionalSecondDigits: 3 });
}

function requireScheduledEvent(state: State, eventId: string): ScheduledEvent {
  const id = assertNonEmptyString(eventId, "eventId");
  const event = state.secrets.scheduledEvents.find((entry) => entry.id === id);
  if (event === undefined) {
    const known = state.secrets.scheduledEvents.map((entry) => entry.id).join(", ") || "（无）";
    throw new Error(`幕后定时事件不存在: ${id}。待办事件: ${known}。`);
  }
  return event;
}

function currentInstant(state: State): Temporal.Instant {
  return Temporal.Instant.from(state.public.clock.currentAt);
}
