import type { Static } from "typebox";

import type { EVENT_MEMORY_SCHEMA, MEMORY_FACT_SCHEMA } from "./memory-schema.ts";

export type MemoryFact = Static<typeof MEMORY_FACT_SCHEMA>;
export type EventMemory = Static<typeof EVENT_MEMORY_SCHEMA>;
