import { Type } from "typebox";

import { TURN_EVENT_INPUT_SCHEMA } from "../../engine/core/turn/turn-event-schema.ts";

/** Model-facing event list backed by the engine's authoritative discriminated union. */
export function commitTurnEventsToolSchema(): ReturnType<typeof Type.Array> {
  return Type.Array(TURN_EVENT_INPUT_SCHEMA);
}
