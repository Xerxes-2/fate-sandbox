import type { TurnCommitEvent, TurnCommitInput } from "../../engine/core/turn/turn-commit.ts";

import {
  ACTOR_CONDITION_EVENT_KINDS,
  parseActorConditionEvent,
} from "../../engine/core/actor/actor-condition-schema.ts";
import { parseScenePresenceInput } from "../../engine/core/actor/actor-schema.ts";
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

const DOMAIN_BY_KIND: ReadonlyMap<unknown, TurnCommitEvent["kind"]> = new Map([
  ...SCENE_EVENT_KINDS.map((kind) => [kind, "scene"] as const),
  ["scene-presence", "scene-presence"] as const,
  ...ACTOR_CONDITION_EVENT_KINDS.map((kind) => [kind, "actor-condition"] as const),
  ...SERVANT_FORM_EVENT_KINDS.map((kind) => [kind, "servant-form"] as const),
  ...ECONOMY_EVENT_KINDS.map((kind) => [kind, "economy"] as const),
  ...MEMORY_EVENT_KINDS.map((kind) => [kind, "memory"] as const),
]);

export function parseTurnCommitInput(
  params: unknown,
): TurnCommitInput & { backstageNote: string | undefined } {
  if (!isRecord(params) || !Array.isArray(params["events"])) {
    throw new Error("commit_turn 参数必须是对象，且 events 必须是数组。");
  }
  const time = parseTurnTimePolicySchema(params["time"], "time");
  const { summary, backstageNote } = params;
  return {
    summary: typeof summary === "string" && summary.trim().length > 0 ? summary : time.reason,
    time,
    events: params["events"].map((event, index) => parseTurnEvent(event, `events[${index}]`)),
    backstageNote:
      typeof backstageNote === "string" && backstageNote.trim() !== ""
        ? backstageNote.trim()
        : undefined,
  };
}

/** 模型写的一层事件按 kind 归到所属领域，由该领域的 schema 校验。 */
function parseTurnEvent(event: unknown, path: string): TurnCommitEvent {
  const kind = isRecord(event) ? event["kind"] : undefined;
  const domain = DOMAIN_BY_KIND.get(kind);
  switch (domain) {
    case "scene":
      return { kind: domain, event: parseSceneEvent(event, path) };
    case "scene-presence":
      return { kind: domain, event: parseScenePresenceInput(event, path) };
    case "actor-condition":
      return { kind: domain, event: parseActorConditionEvent(event, path) };
    case "servant-form":
      return { kind: domain, event: parseServantFormEvent(event, path) };
    case "economy":
      return { kind: domain, event: parseEconomyEvent(event, path) };
    case "memory":
      return { kind: domain, event: parseMemoryEvent(event, path) };
    case undefined:
      throw new Error(
        `非法 ${path}.kind: ${JSON.stringify(kind)}。每项只有一层，kind 直接写具体事件。允许: ${[...DOMAIN_BY_KIND.keys()].join(" / ")}。`,
      );
    default:
      return domain satisfies never;
  }
}
