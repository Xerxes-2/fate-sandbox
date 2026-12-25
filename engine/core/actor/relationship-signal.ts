import type {
  ActorId,
  RelationshipSignal,
  RelationshipSignalVisibility,
  State,
} from "../state/state.ts";

import { createId } from "../utils/ids.ts";
import { assertNonEmptyString } from "../utils/typebox-validation.ts";

export interface RecordRelationshipSignalInput {
  actorId: ActorId;
  targetActorId: ActorId;
  signal: string;
  interpretation: string;
  boundary: string;
  sourceEventId: string | null;
  visibility: RelationshipSignalVisibility;
}

const RELATIONSHIP_SIGNAL_ID_PREFIX = "relationship-signal";

export function recordRelationshipSignal(
  draft: State,
  input: RecordRelationshipSignalInput,
): RelationshipSignal {
  const signal = buildRelationshipSignal(draft, input);
  if (signal.visibility === "player-known") {
    draft.public.relationshipSignals.push(signal);
  } else {
    draft.secrets.relationshipSignals.push(signal);
  }
  return structuredClone(signal);
}

export function recentPlayerKnownRelationshipSignals(
  publicState: { relationshipSignals: RelationshipSignal[] },
  limit: number,
): RelationshipSignal[] {
  return publicState.relationshipSignals.slice(-limit).map((signal) => structuredClone(signal));
}

function buildRelationshipSignal(
  draft: State,
  input: RecordRelationshipSignalInput,
): RelationshipSignal {
  assertActorExists(draft, input.actorId);
  assertActorExists(draft, input.targetActorId);
  return {
    id: createId(draft, RELATIONSHIP_SIGNAL_ID_PREFIX),
    actorId: input.actorId,
    targetActorId: input.targetActorId,
    signal: assertNonEmptyString(input.signal, "signal"),
    interpretation: assertNonEmptyString(input.interpretation, "interpretation"),
    boundary: assertNonEmptyString(input.boundary, "boundary"),
    sourceEventId:
      input.sourceEventId === null
        ? null
        : assertNonEmptyString(input.sourceEventId, "sourceEventId"),
    visibility: input.visibility,
  };
}

function assertActorExists(state: State, actorId: ActorId): void {
  if (state.public.actors[actorId] !== undefined) return;
  const available = Object.values(state.public.actors)
    .toSorted((left, right) => left.id.localeCompare(right.id))
    .map((actor) => `${actor.id}=${actor.presentation.renderName}`)
    .join("；");
  throw new Error(`actor ${actorId} 不存在。当前可用 actor id：${available}。`);
}
