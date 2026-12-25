import type {
  OffscreenEvent,
  OffscreenEventSource,
  OffscreenEventVisibility,
  OffscreenFactInput,
  SecretFact,
  State,
} from "../state/state.ts";

import { Temporal } from "@js-temporal/polyfill";

import { publicTexts, pushFact } from "../secrets/secret-facts.ts";
import {
  OFFSCREEN_EVENT_SOURCES,
  OFFSCREEN_EVENT_VISIBILITIES,
} from "../state/state-enum-schemas.ts";
import { createId } from "../utils/ids.ts";
import { assertOneOfString } from "../utils/string-enum.ts";
import { assertIsoDateString, assertNonEmptyString } from "../utils/typebox-validation.ts";

export type { OffscreenEventSource, OffscreenEventVisibility } from "../state/state.ts";

export type RecordOffscreenEventInput = Omit<OffscreenEvent, "id" | "pressureSlotId"> & {
  facts: OffscreenFactInput[];
  pressureSlotId?: string | null;
};

export interface RecordOffscreenEventResult {
  eventId: string;
  facts: SecretFact[];
  /** 早已公开、因此不再拦截的短语。 */
  publicMarkers: string[];
}

export function recordOffscreenEvent(
  draft: State,
  input: RecordOffscreenEventInput,
): RecordOffscreenEventResult {
  const eventId = createId(draft, "offscreen-event");
  const visibility = assertOffscreenEventVisibility(input.visibility);
  if (visibility === "player-known") {
    throw new Error(
      "record_offscreen_event 不能直接写入 player-known；请改用 commit_turn 的记忆事件。",
    );
  }
  const lineId = assertNonEmptyString(input.lineId, "lineId");
  const actorIds = input.actorIds.map((actorId) => assertNonEmptyString(actorId, "actorIds[]"));
  const timeRange = {
    start: assertIsoDateString(input.timeRange.start, "timeRange.start"),
    end: assertIsoDateString(input.timeRange.end, "timeRange.end"),
  };
  assertClosedTimeRange(draft, timeRange);
  const summary = assertNonEmptyString(input.summary, "summary");
  const futureHooks = input.futureHooks.map((futureHook) =>
    assertNonEmptyString(futureHook, "futureHooks[]"),
  );
  const createdFrom = assertOffscreenEventSource(input.createdFrom);
  const pressureType = assertNonEmptyString(input.pressureType, "pressureType");
  const pressureSlotId =
    input.pressureSlotId === undefined || input.pressureSlotId === null
      ? null
      : assertNonEmptyString(input.pressureSlotId, "pressureSlotId");

  const visibleTexts = publicTexts(draft);
  const isPublic = (marker: string): boolean => visibleTexts.some((text) => text.includes(marker));
  draft.secrets.offscreenEventLog.push({
    id: eventId,
    lineId,
    actorIds,
    timeRange,
    visibility,
    summary,
    hiddenNames: input.hiddenNames.filter((name) => !isPublic(name)),
    futureHooks,
    createdFrom,
    pressureType,
    pressureSlotId,
  });

  const facts = input.facts.map((fact) => {
    if (fact.knownBy.includes(draft.public.protagonistActorId)) {
      throw new Error(
        `幕后事实的 knownBy 不能包含主角：${fact.text}。主角已知的事请改用 commit_turn 的记忆事件。`,
      );
    }
    return pushFact(draft, {
      id: createId(draft, "offscreen-fact"),
      text: assertNonEmptyString(fact.text, "facts[].text"),
      knownBy: [...fact.knownBy],
      markers: fact.markers.filter((marker) => !isPublic(marker)),
      sourceEventId: eventId,
    });
  });

  const publicMarkers = [
    ...input.facts.flatMap((fact) => fact.markers),
    ...input.hiddenNames,
  ].filter(isPublic);
  return { eventId, facts, publicMarkers };
}

/**
 * 幕后事件覆盖的时段由游戏时钟推出，不由模型填写：从这条线上次推进到现在。
 * 没有历史的线最多回看一天，且不早于开局。
 */
export function offscreenTimeRange(state: State, lineId: string): OffscreenEvent["timeRange"] {
  const { startedAt, currentAt } = state.public.clock;
  const previous = state.secrets.offscreenEventLog.findLast((event) => event.lineId === lineId);
  if (previous !== undefined) {
    return { start: previous.timeRange.end, end: currentAt };
  }
  const dayAgo = Temporal.Instant.from(currentAt).subtract({ hours: 24 });
  const start = Temporal.Instant.compare(dayAgo, startedAt) > 0 ? dayAgo.toString() : startedAt;
  return { start, end: currentAt };
}

function assertClosedTimeRange(draft: State, timeRange: OffscreenEvent["timeRange"]): void {
  if (Temporal.Instant.compare(timeRange.end, timeRange.start) < 0) {
    throw new Error("record_offscreen_event timeRange.end 不能早于 timeRange.start。");
  }
  const currentAt = draft.public.clock.currentAt;
  if (Temporal.Instant.compare(timeRange.end, currentAt) > 0) {
    throw new Error(
      `record_offscreen_event 只能记录已完成的幕后事件；timeRange.end ${timeRange.end} 晚于当前时间 ${currentAt}。未来候选请保留为 futureHooks，不要写入 offscreenEventLog。`,
    );
  }
}

function assertOffscreenEventVisibility(value: unknown): OffscreenEventVisibility {
  return assertOneOfString(value, OFFSCREEN_EVENT_VISIBILITIES, "visibility", {
    style: "must-be",
  });
}

function assertOffscreenEventSource(value: unknown): OffscreenEventSource {
  return assertOneOfString(value, OFFSCREEN_EVENT_SOURCES, "createdFrom", {
    style: "must-be",
  });
}
