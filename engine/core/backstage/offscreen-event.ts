import type { OffscreenEvent, SecretFact, State } from "../state/state.ts";
import type { OffscreenEventInput } from "./offscreen-event-schema.ts";

import { Temporal } from "@js-temporal/polyfill";

import { publicTexts, pushFact } from "../secrets/secret-facts.ts";
import { createId } from "../utils/ids.ts";

export interface RecordOffscreenEventResult {
  eventId: string;
  facts: SecretFact[];
  /** 早已公开、因此不再拦截的短语。 */
  publicMarkers: string[];
}

/** 时段由引擎按游戏时钟给出，内容不分来源。 */
export function recordOffscreenEvent(
  draft: State,
  input: OffscreenEventInput,
): RecordOffscreenEventResult {
  const eventId = createId(draft, "offscreen-event");
  const visibleTexts = publicTexts(draft);
  const isPublic = (marker: string): boolean => visibleTexts.some((text) => text.includes(marker));
  draft.secrets.offscreenEventLog.push({
    id: eventId,
    lineId: input.lineId,
    actorIds: [...input.actorIds],
    timeRange: offscreenTimeRange(
      draft,
      draft.secrets.offscreenEventLog.findLast(({ lineId }) => lineId === input.lineId),
    ),
    summary: input.summary,
    hiddenNames: input.hiddenNames.filter((name) => !isPublic(name)),
    futureHooks: [...input.futureHooks],
  });

  const facts = input.facts.map((fact) => {
    if (fact.knownBy.includes(draft.public.protagonistActorId)) {
      throw new Error(
        `幕后事实的 knownBy 不能包含主角：${fact.text}。主角已知的事请改用 commit_turn 的记忆事件。`,
      );
    }
    return pushFact(draft, {
      id: createId(draft, "offscreen-fact"),
      text: fact.text,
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
 * 幕后事件覆盖的时段由游戏时钟推出，不由模型填写：从上一件事到现在。
 * 没有上一件事时最多回看一天，且不早于开局。
 */
export function offscreenTimeRange(
  state: State,
  previous: OffscreenEvent | undefined,
): OffscreenEvent["timeRange"] {
  const { startedAt, currentAt } = state.public.clock;
  if (previous !== undefined) {
    return { start: previous.timeRange.end, end: currentAt };
  }
  const dayAgo = Temporal.Instant.from(currentAt).subtract({ hours: 24 });
  const start = Temporal.Instant.compare(dayAgo, startedAt) > 0 ? dayAgo.toString() : startedAt;
  return { start, end: currentAt };
}
