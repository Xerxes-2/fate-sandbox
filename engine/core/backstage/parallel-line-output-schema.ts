/**
 * 后台导演产出的结构验收。候选只带引擎自己不知道的内容：线名、时段、世界线都由引擎掌握，
 * 不让导演再报一遍。
 */

import type { Static } from "typebox";

import type { TypeBoxValidator } from "../utils/typebox-validation.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { stringEnumSchema } from "../state/state-enum-schemas.ts";
import { parseTaggedTypeBoxUnion, trimStringsDeep } from "../utils/typebox-validation.ts";
import { OFFSCREEN_FACT_INPUT_SCHEMA } from "./offscreen-event-schema.ts";

const TEXT_LIST_SCHEMA = Type.Array(Type.String({ minLength: 1 }));

const EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("event"),
  actorIds: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
  summary: Type.String({ minLength: 1 }),
  facts: Type.Array(OFFSCREEN_FACT_INPUT_SCHEMA, { minItems: 1 }),
  hiddenNames: Type.Array(Type.String({ minLength: 2 })),
  visibleTraces: TEXT_LIST_SCHEMA,
  futureHooks: TEXT_LIST_SCHEMA,
});

const NOTHING_SCHEMA = Type.Object({
  kind: Type.Literal("nothing"),
  reason: Type.String({ minLength: 1 }),
});

export type ParallelLineOutput = Static<typeof EVENT_SCHEMA> | Static<typeof NOTHING_SCHEMA>;

const COMPILED_KIND = Compile(stringEnumSchema(["event", "nothing"]));
const COMPILED_EVENT = Compile(EVENT_SCHEMA);
const COMPILED_NOTHING = Compile(NOTHING_SCHEMA);

const VARIANT_VALIDATORS: Record<
  ParallelLineOutput["kind"],
  TypeBoxValidator<ParallelLineOutput>
> = { event: COMPILED_EVENT, nothing: COMPILED_NOTHING };

/** 解析失败抛出；由宿主缝转成一次失败的运行。 */
export function parseParallelLineOutput(raw: string): ParallelLineOutput {
  return parseTaggedTypeBoxUnion(
    trimStringsDeep(parseRawJson(raw)),
    "后台候选",
    "kind",
    COMPILED_KIND,
    VARIANT_VALIDATORS,
  );
}

function parseRawJson(raw: string): unknown {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end <= start) {
    throw new Error("后台导演没有返回 JSON 对象。");
  }
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch (cause) {
    throw new Error("后台导演返回的 JSON 无法解析。", { cause });
  }
}
