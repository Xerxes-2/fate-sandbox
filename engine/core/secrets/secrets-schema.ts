import type { Static } from "typebox";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { NOBLE_PHANTASM_SCHEMA } from "../actor/actor-schema.ts";
import {
  ISO_INSTANT_SCHEMA,
  NON_EMPTY_STRING_ARRAY_SCHEMA,
  NON_EMPTY_STRING_SCHEMA,
  nullable,
} from "../state/schema-primitives.ts";
import { parseTypeBoxValue, trimStringsDeep } from "../utils/typebox-validation.ts";

/** record_secret 的边界 schema；工具参数直接使用它。 */
const KNOWN_BY_SCHEMA = Type.Array(Type.String({ minLength: 1 }), {
  description: "知情的 actor id",
});
const ALIASES_SCHEMA = Type.Optional(
  Type.Array(Type.String({ minLength: 2 }), {
    description: "同样会泄底的别称，如称号、原文名；没有就省略",
  }),
);

export const SECRET_INPUT_SCHEMA = Type.Union([
  Type.Object({
    kind: Type.Literal("true-name"),
    actorId: Type.String({ minLength: 1, description: "从者 actor id" }),
    name: Type.String({ minLength: 1, description: "真名" }),
    aliases: ALIASES_SCHEMA,
    knownBy: Type.Optional(KNOWN_BY_SCHEMA),
  }),
  Type.Object({
    kind: Type.Literal("noble-phantasm"),
    actorId: Type.String({ minLength: 1, description: "从者 actor id" }),
    noblePhantasm: NOBLE_PHANTASM_SCHEMA,
    aliases: ALIASES_SCHEMA,
    knownBy: Type.Optional(KNOWN_BY_SCHEMA),
  }),
  Type.Object({
    kind: Type.Literal("plain"),
    text: Type.String({ minLength: 1, description: "一件事，写清是谁的什么" }),
    knownBy: KNOWN_BY_SCHEMA,
    markers: Type.Array(Type.String({ minLength: 2, maxLength: 16 }), {
      minItems: 1,
      description: "1-3 个只有知情者才说得出的短语，2-6 字；不知情时玩家看得到的文本里不能出现",
    }),
  }),
]);
export type SecretInput = Static<typeof SECRET_INPUT_SCHEMA>;

export const RECORD_SECRET_INPUT_SCHEMA = Type.Object({
  secrets: Type.Array(SECRET_INPUT_SCHEMA, { minItems: 1 }),
  reason: Type.String({ minLength: 1 }),
});
const RECORD_SECRET_INPUT_VALIDATOR = Compile(RECORD_SECRET_INPUT_SCHEMA);

export function parseRecordSecretInput(
  value: unknown,
  fieldName: string,
): Static<typeof RECORD_SECRET_INPUT_SCHEMA> {
  return parseTypeBoxValue(trimStringsDeep(value), fieldName, RECORD_SECRET_INPUT_VALIDATOR);
}

/** ---- 状态树 schema；状态类型在 secrets-state.ts 从这里派生 ---- */

export const SECRET_FACT_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  text: NON_EMPTY_STRING_SCHEMA,
  /** 幕后 actor 不必在 public actors 里。 */
  knownBy: NON_EMPTY_STRING_ARRAY_SCHEMA,
  /** 人人皆知；此后不再拦截。 */
  isPublic: Type.Boolean(),
  markers: NON_EMPTY_STRING_ARRAY_SCHEMA,
  /** 真名和宝具揭开时要更新从者面板。 */
  detail: Type.Union([
    Type.Object({ kind: Type.Literal("plain") }),
    Type.Object({
      kind: Type.Literal("true-name"),
      actorId: NON_EMPTY_STRING_SCHEMA,
      name: NON_EMPTY_STRING_SCHEMA,
    }),
    Type.Object({
      kind: Type.Literal("noble-phantasm"),
      actorId: NON_EMPTY_STRING_SCHEMA,
      noblePhantasm: NOBLE_PHANTASM_SCHEMA,
    }),
  ]),
  /** 出自哪个幕后事件；开局或 record_secret 登记的为 null。 */
  sourceEventId: nullable(NON_EMPTY_STRING_SCHEMA),
});

export const SECRET_EVENT_MEMORY_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  time: ISO_INSTANT_SCHEMA,
  summary: NON_EMPTY_STRING_SCHEMA,
  relatedActorIds: NON_EMPTY_STRING_ARRAY_SCHEMA,
});

export const ACTOR_AGENDA_STATE_SCHEMA = Type.Object({
  actorId: NON_EMPTY_STRING_SCHEMA,
  goal: NON_EMPTY_STRING_SCHEMA,
  fear: NON_EMPTY_STRING_SCHEMA,
  currentOrder: nullable(NON_EMPTY_STRING_SCHEMA),
  lastIndependentActionAt: nullable(ISO_INSTANT_SCHEMA),
});

export const ACTOR_KNOWLEDGE_LENS_SCHEMA = Type.Object({
  actorId: NON_EMPTY_STRING_SCHEMA,
  knows: Type.Array(NON_EMPTY_STRING_SCHEMA),
  suspects: Type.Array(NON_EMPTY_STRING_SCHEMA),
  falseBeliefs: Type.Array(NON_EMPTY_STRING_SCHEMA),
  forbiddenKnowledge: Type.Array(NON_EMPTY_STRING_SCHEMA),
});

export const SECRET_ACTOR_STATE_SCHEMA = Type.Object({
  actorId: NON_EMPTY_STRING_SCHEMA,
  agenda: Type.Optional(ACTOR_AGENDA_STATE_SCHEMA),
  knowledgeLens: Type.Optional(ACTOR_KNOWLEDGE_LENS_SCHEMA),
});
