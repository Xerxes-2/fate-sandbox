import type { Static } from "typebox";

import type { TypeBoxValidator } from "../utils/typebox-validation.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { ISO_INSTANT_SCHEMA, NON_EMPTY_STRING_SCHEMA } from "../state/schema-primitives.ts";
import { MEMORY_SCOPE_SCHEMA, stringEnumSchema } from "../state/state-enum-schemas.ts";
import { parseTaggedTypeBoxUnion, trimStringsDeep } from "../utils/typebox-validation.ts";

export const MEMORY_EVENT_KINDS = ["pin-fact", "record-event"] as const;

const PIN_FACT_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("pin-fact"),
  scope: MEMORY_SCOPE_SCHEMA,
  subject: NON_EMPTY_STRING_SCHEMA,
  text: NON_EMPTY_STRING_SCHEMA,
});

const RECORD_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("record-event"),
  title: NON_EMPTY_STRING_SCHEMA,
  summary: Type.String({ minLength: 1, description: "发生了什么，留下什么后果" }),
});

export const MEMORY_EVENT_SCHEMA = Type.Union([PIN_FACT_EVENT_SCHEMA, RECORD_EVENT_SCHEMA]);

export type MemoryEvent = Static<typeof MEMORY_EVENT_SCHEMA>;

const MEMORY_EVENT_KIND_VALIDATOR = Compile(stringEnumSchema(MEMORY_EVENT_KINDS));
const PIN_FACT_EVENT_VALIDATOR = Compile(PIN_FACT_EVENT_SCHEMA);
const RECORD_EVENT_VALIDATOR = Compile(RECORD_EVENT_SCHEMA);

// Compile 必须在独立常量上调用（satisfies 上下文会干扰泛型推导）。
const MEMORY_EVENT_VARIANT_VALIDATORS = {
  "pin-fact": PIN_FACT_EVENT_VALIDATOR,
  "record-event": RECORD_EVENT_VALIDATOR,
} satisfies Record<MemoryEvent["kind"], TypeBoxValidator<MemoryEvent>>;

export function parseMemoryEvent(value: unknown, fieldName: string): MemoryEvent {
  return parseTaggedTypeBoxUnion<MemoryEvent["kind"], MemoryEvent>(
    trimStringsDeep(value),
    fieldName,
    "kind",
    MEMORY_EVENT_KIND_VALIDATOR,
    MEMORY_EVENT_VARIANT_VALIDATORS,
  );
}

/** 不随时间改变的事实。 */
export const MEMORY_FACT_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  scope: MEMORY_SCOPE_SCHEMA,
  subject: NON_EMPTY_STRING_SCHEMA,
  text: NON_EMPTY_STRING_SCHEMA,
  since: ISO_INSTANT_SCHEMA,
});

/** 值得以后想起的事；每个回合做了什么另有 turnLog。 */
export const EVENT_MEMORY_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  time: ISO_INSTANT_SCHEMA,
  title: NON_EMPTY_STRING_SCHEMA,
  summary: NON_EMPTY_STRING_SCHEMA,
});

export const CAMPAIGN_MEMORY_SCHEMA = Type.Object({
  pinnedFacts: Type.Array(MEMORY_FACT_SCHEMA),
  eventLog: Type.Array(EVENT_MEMORY_SCHEMA),
});
