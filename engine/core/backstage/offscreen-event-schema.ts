import type { Static } from "typebox";

import type { TypeBoxValidator } from "../utils/typebox-validation.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { parseTypeBoxValue, trimStringsDeep } from "../utils/typebox-validation.ts";

const TEXT_SCHEMA = Type.String({ minLength: 1 });

export const OFFSCREEN_FACT_INPUT_SCHEMA = Type.Object({
  text: Type.String({ minLength: 1, description: "一条主角不知道的事实" }),
  knownBy: Type.Array(TEXT_SCHEMA, {
    minItems: 1,
    description: "知情的 actor id；不能包含主角",
  }),
  markers: Type.Array(Type.String({ minLength: 2, maxLength: 16 }), {
    minItems: 1,
    description:
      "1-3 个短语，取最短的核心名词，2-6 字，如「帆布包」而不是「烧焦一角的帆布包」；主角不知情时玩家看得到的文本里出现就会被拦截。不要用主角现场可能看到的常见词",
  }),
});

/** 一件幕后事件的内容；GM 自己登记的和导演的候选是同一份。 */
export const OFFSCREEN_EVENT_CONTENT = {
  actorIds: Type.Array(TEXT_SCHEMA, { minItems: 1 }),
  summary: TEXT_SCHEMA,
  facts: Type.Array(OFFSCREEN_FACT_INPUT_SCHEMA),
  hiddenNames: Type.Array(Type.String({ minLength: 2 }), {
    description: "本次事件里主角还不知道姓名的人物；没有就填空数组",
  }),
  futureHooks: Type.Array(TEXT_SCHEMA),
};

export const OFFSCREEN_EVENT_INPUT_SCHEMA = Type.Object({
  lineId: Type.String({ minLength: 1, description: "后台线标识；继续一条旧线就用原来的标识" }),
  ...OFFSCREEN_EVENT_CONTENT,
});

export type OffscreenEventInput = Static<typeof OFFSCREEN_EVENT_INPUT_SCHEMA>;

const COMPILED = Compile(OFFSCREEN_EVENT_INPUT_SCHEMA);
const VALIDATOR: TypeBoxValidator<OffscreenEventInput> = COMPILED;

export function parseOffscreenEventInput(value: unknown, fieldName: string): OffscreenEventInput {
  return parseTypeBoxValue(trimStringsDeep(value), fieldName, VALIDATOR);
}
