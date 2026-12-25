import type { State } from "../state/state.ts";
import type { MemoryEvent } from "./memory-schema.ts";

import { settleOldestObligation } from "../turn/obligations.ts";
import { createId } from "../utils/ids.ts";

export function recordMemory(draft: State, event: MemoryEvent): void {
  const { clock, memory } = draft.public;
  if (event.kind === "pin-fact") {
    const { scope, subject, text } = event;
    const id = createId(draft, "fact");
    memory.pinnedFacts.push({ id, scope, subject, text, since: clock.currentAt });
  } else {
    const { title, summary } = event;
    const id = createId(draft, "event");
    memory.eventLog.push({ id, time: clock.currentAt, title, summary });
  }
  settleOldestObligation(draft, ["memory"]);
}
