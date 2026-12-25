import type { State, TurnTimePolicy } from "../state/state.ts";

import { Temporal } from "@js-temporal/polyfill";

import { pruneExpiredParamModifiers } from "../actor/servant.ts";
import { assertNonNegativeInteger } from "../utils/typebox-validation.ts";

export function advanceClock(draft: State, minutes: number, reason: string): void {
  if (reason.trim().length === 0) {
    throw new Error("advanceClock 必须提供 reason。");
  }
  const elapsedMinutes = assertNonNegativeInteger(minutes, "elapsedMinutes");
  const nextTime = Temporal.Instant.from(draft.public.clock.currentAt)
    .add({ minutes: elapsedMinutes })
    .toString({ fractionalSecondDigits: 3 });
  draft.public.clock.currentAt = nextTime;
  pruneExpiredParamModifiers(draft);
}

export function applyTurnTime(draft: State, time: TurnTimePolicy): void {
  assertPositiveElapsedMinutes(time.elapsedMinutes);
  advanceClock(draft, time.elapsedMinutes, time.reason);
  if (time.kind === "travel") {
    draft.public.scene.location = time.location;
  }
}

function assertPositiveElapsedMinutes(elapsedMinutes: number): void {
  if (assertNonNegativeInteger(elapsedMinutes, "elapsedMinutes") === 0) {
    throw new Error("elapsedMinutes 必须大于 0。");
  }
}
