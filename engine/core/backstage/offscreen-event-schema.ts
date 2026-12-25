import type { Static } from "typebox";

import type { RecordOffscreenEventInput } from "./offscreen-event.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { OFFSCREEN_EVENT_SOURCE_SCHEMA, stringEnumSchema } from "../state/state-enum-schemas.ts";
import { parseTypeBoxValue, trimStringsDeep } from "../utils/typebox-validation.ts";

/**
 * record_offscreen_event 工具边界 schema。
 * visibility 在工具边界故意只放行 secret/foreshadowed——player-known 在
 * 工具层有指向 commit_turn 的领域报错，不进 schema。
 */
const TOOL_OFFSCREEN_EVENT_VISIBILITY_SCHEMA = stringEnumSchema(["secret", "foreshadowed"]);

/** 导演候选与 record_offscreen_event 共用，候选可以原样照抄。 */
export const OFFSCREEN_FACT_INPUT_SCHEMA = Type.Object({
  text: Type.String({ minLength: 1 }),
  knownBy: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
  markers: Type.Array(Type.String({ minLength: 2, maxLength: 16 }), { minItems: 1 }),
});

export type OffscreenFactInput = Static<typeof OFFSCREEN_FACT_INPUT_SCHEMA>;

export const RECORD_OFFSCREEN_EVENT_INPUT_SCHEMA = Type.Object({
  lineId: Type.String({ minLength: 1 }),
  actorIds: Type.Array(Type.String({ minLength: 1 })),
  visibility: TOOL_OFFSCREEN_EVENT_VISIBILITY_SCHEMA,
  summary: Type.String({ minLength: 1 }),
  facts: Type.Array(OFFSCREEN_FACT_INPUT_SCHEMA),
  hiddenNames: Type.Array(Type.String({ minLength: 2 })),
  futureHooks: Type.Array(Type.String({ minLength: 1 })),
  createdFrom: OFFSCREEN_EVENT_SOURCE_SCHEMA,
});

const RECORD_OFFSCREEN_EVENT_INPUT_VALIDATOR = Compile(RECORD_OFFSCREEN_EVENT_INPUT_SCHEMA);

export function parseRecordOffscreenEventInput(
  value: unknown,
  fieldName: string,
): Omit<RecordOffscreenEventInput, "timeRange"> {
  return parseTypeBoxValue(
    trimStringsDeep(value),
    fieldName,
    RECORD_OFFSCREEN_EVENT_INPUT_VALIDATOR,
  );
}
