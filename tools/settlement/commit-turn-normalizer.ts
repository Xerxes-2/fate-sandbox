import type { ScenePresenceInput } from "../../engine/core/actor/actor.ts";
import type { MemoryEvent } from "../../engine/core/memory/memory.ts";
import type { TurnCommitEvent, TurnCommitInput } from "../../engine/core/turn/turn-commit.ts";

import { ACTOR_CONDITION_EVENT_KINDS } from "../../engine/core/actor/actor-condition-schema.ts";
import {
  SERVANT_FORM_EVENT_KINDS,
  parseServantFormEvent,
} from "../../engine/core/actor/servant-schema.ts";
import {
  ECONOMY_EVENT_KINDS,
  parseEconomyEvent,
} from "../../engine/core/economy/economy-schema.ts";
import { MEMORY_EVENT_KINDS, parseMemoryEvent } from "../../engine/core/memory/memory-schema.ts";
import { SCENE_EVENT_KINDS, parseSceneEvent } from "../../engine/core/scene/scene-schema.ts";
import { parseTurnTimePolicySchema } from "../../engine/core/turn/turn-time-schema.ts";
import { isRecord } from "../../engine/core/utils/typebox-validation.ts";
import { normalizeActorConditionEvent } from "./actor-condition-normalizer.ts";

const DEFAULT_SUMMARY = "本轮状态变化。";
const PRESENCE_KIND = "scene-presence";
/** 换装的常见误写；归一化在 actor-condition-normalizer 里完成。 */
const OUTFIT_ALIASES = ["update-outfit", "change-clothes"];
const DOMAIN_BY_KIND: ReadonlyMap<string, TurnCommitEvent["kind"]> = new Map([
  ...SCENE_EVENT_KINDS.map((kind) => [kind, "scene"] as const),
  [PRESENCE_KIND, "scene-presence"] as const,
  ...[...ACTOR_CONDITION_EVENT_KINDS, ...OUTFIT_ALIASES].map(
    (kind) => [kind, "actor-condition"] as const,
  ),
  ...SERVANT_FORM_EVENT_KINDS.map((kind) => [kind, "servant-form"] as const),
  ...ECONOMY_EVENT_KINDS.map((kind) => [kind, "economy"] as const),
  ...MEMORY_EVENT_KINDS.map((kind) => [kind, "memory"] as const),
]);

export function normalizeTurnCommitInput(params: unknown): TurnCommitInput {
  const input = assertRecord(params, "commit_turn 参数");
  const rawEvents = assertArray(input["events"], "events");
  const time = parseTurnTimePolicySchema(input["time"], "time");
  const summary = normalizeSummary(input["summary"], rawEvents, time.reason);
  return {
    summary,
    time,
    events: rawEvents.map((event) => normalizeTurnCommitEvent(event, summary)),
  };
}

function normalizeTurnCommitEvent(value: unknown, summary: string): TurnCommitEvent {
  const input = assertRecord(value, "events[]");
  const kind = normalizeKindText(input["kind"]);
  const domain = DOMAIN_BY_KIND.get(kind);
  if (domain === undefined) {
    throw new Error(formatUnknownKindError(input["kind"]));
  }
  const event = withReason({ ...input, kind }, summary);
  switch (domain) {
    case "scene":
      return {
        kind: domain,
        event: parseSceneEvent(normalizeSceneEventPayload(event), "commit_turn events[]"),
      };
    case "scene-presence":
      return { kind: domain, event: normalizeScenePresenceInput(event, summary) };
    case "actor-condition":
      return { kind: domain, event: normalizeActorConditionEvent(event, summary) };
    case "servant-form":
      return { kind: domain, event: parseServantFormEvent(event, "commit_turn events[]") };
    case "economy":
      return { kind: domain, event: parseEconomyEvent(event, "commit_turn events[]") };
    case "memory":
      return { kind: domain, event: normalizeMemoryTurnEvent(event) };
    default:
      return domain satisfies never;
  }
}

function formatUnknownKindError(kind: unknown): string {
  return [
    `非法 commit_turn events[].kind: ${formatUnknown(kind)}。每项只有一层，kind 直接写具体事件，不要再包 event 对象。`,
    `允许: ${[...DOMAIN_BY_KIND.keys()].filter((name) => !OUTFIT_ALIASES.includes(name)).join(" / ")}。`,
  ].join("\n");
}

function normalizeKindText(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.trim().toLowerCase().replace(/_/g, "-");
}

function normalizeMemoryTurnEvent(payload: Record<string, unknown>): MemoryEvent {
  const normalized =
    payload["kind"] === "pin-fact"
      ? { ...payload, sourceEventId: payload["sourceEventId"] ?? null }
      : payload;
  return parseMemoryEvent(normalized, "commit_turn events[]");
}

/**
 * 进 TypeBox parser 之前的宽松预归一化：
 * resolve-objective 的空白选填字段降级为缺省。
 * 结构与字段校验交给 parseSceneEvent。
 */
function normalizeSceneEventPayload(
  payload: Record<string, unknown> & { reason: string },
): Record<string, unknown> & { reason: string } {
  if (payload["kind"] !== "resolve-objective") {
    return payload;
  }
  return {
    ...payload,
    objectiveId: normalizeOptionalString(payload["objectiveId"]) ?? undefined,
    objectiveSummary: normalizeOptionalString(payload["objectiveSummary"]) ?? undefined,
  };
}

function normalizeScenePresenceInput(
  input: Record<string, unknown>,
  summary: string,
): ScenePresenceInput {
  return {
    presentActorIds: normalizeStringArray(input["presentActorIds"], "presentActorIds", []),
    allyActorIds: normalizeStringArray(input["allyActorIds"], "allyActorIds", []),
    reason: normalizeReason(input["reason"], summary),
  };
}

function normalizeSummary(value: unknown, events: readonly unknown[], timeReason: string): string {
  const explicit = normalizeOptionalString(value);
  if (explicit !== null) {
    return explicit;
  }
  for (const event of events) {
    const reason = findReason(event);
    if (reason !== null) {
      return reason;
    }
  }
  if (timeReason.trim().length > 0) {
    return timeReason;
  }
  return DEFAULT_SUMMARY;
}

function findReason(event: unknown): string | null {
  return isRecord(event) ? normalizeOptionalString(event["reason"]) : null;
}

function withReason(
  event: Record<string, unknown>,
  summary: string,
): Record<string, unknown> & {
  reason: string;
} {
  return { ...event, reason: normalizeReason(event["reason"], summary) };
}

function normalizeReason(value: unknown, fallback: string): string {
  return normalizeOptionalString(value) ?? fallback;
}

function normalizeStringArray(
  value: unknown,
  fieldName: string,
  fallback: string[] | undefined,
): string[] {
  if (value === undefined && fallback !== undefined) {
    return fallback;
  }
  return assertArray(value, fieldName).map((entry) =>
    assertNonEmptyString(entry, `${fieldName}[]`),
  );
}

function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`非法${fieldName}: ${formatUnknown(value)}。必须是字符串。`);
  }
  return value.trim();
}

function normalizeOptionalString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function assertArray(value: unknown, fieldName: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`${fieldName} 必须是数组。`);
  }
  return value;
}

function assertRecord(value: unknown, fieldName: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`${fieldName} 必须是对象。`);
  }
  return value;
}

function formatUnknown(value: unknown): string {
  return value === undefined ? "undefined" : JSON.stringify(value);
}
