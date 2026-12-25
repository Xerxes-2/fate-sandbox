/**
 * 后台导演产出的结构验收。候选只带引擎自己不知道的内容：时段和世界线由引擎掌握，
 * 不让导演再报一遍。
 */

import type { Static } from "typebox";

import type { TypeBoxValidator } from "../utils/typebox-validation.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { stringEnumSchema } from "../state/state-enum-schemas.ts";
import { parseTaggedTypeBoxUnion, trimStringsDeep } from "../utils/typebox-validation.ts";
import { OFFSCREEN_EVENT_CONTENT, OFFSCREEN_FACT_INPUT_SCHEMA } from "./offscreen-event-schema.ts";

const EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("event"),
  lineId: Type.String({ minLength: 1 }),
  ...OFFSCREEN_EVENT_CONTENT,
  // 没有事实的候选等于没有内容可拦截，也没有内容可落地。
  facts: Type.Array(OFFSCREEN_FACT_INPUT_SCHEMA, { minItems: 1 }),
  visibleTraces: Type.Array(Type.String({ minLength: 1 })),
});

const NOTHING_SCHEMA = Type.Object({
  kind: Type.Literal("nothing"),
  reason: Type.String({ minLength: 1 }),
});

export type DirectorEvent = Static<typeof EVENT_SCHEMA>;
export type ParallelLineOutput = DirectorEvent | Static<typeof NOTHING_SCHEMA>;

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
