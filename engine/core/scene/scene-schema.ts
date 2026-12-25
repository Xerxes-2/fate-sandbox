import type { Static } from "typebox";

import type { TypeBoxValidator } from "../utils/typebox-validation.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import {
  NON_EMPTY_STRING_ARRAY_SCHEMA,
  NON_EMPTY_STRING_SCHEMA,
  nullable,
} from "../state/schema-primitives.ts";
import {
  SCENE_THREAT_SEVERITY_SCHEMA,
  SITUATION_KIND_SCHEMA,
  stringEnumSchema,
} from "../state/state-enum-schemas.ts";
import { LOCATION_STATE_SCHEMA } from "../turn/turn-time-schema.ts";
import { parseTaggedTypeBoxUnion, trimStringsDeep } from "../utils/typebox-validation.ts";

/**
 * Scene 领域事件的工具边界 schema：单一事实来源。
 */
export const SCENE_EVENT_KINDS = [
  "set-location",
  "set-situation",
  "set-scene-limits",
  "add-objective",
  "resolve-objective",
  "add-threat",
  "clear-threat",
  "pass-lead",
] as const;

const SET_LOCATION_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("set-location"),
  location: LOCATION_STATE_SCHEMA,
});

const SET_SITUATION_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("set-situation"),
  situation: SITUATION_KIND_SCHEMA,
});

const SET_SCENE_LIMITS_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("set-scene-limits"),
  limits: Type.Array(Type.String({ minLength: 1 }), {
    description: "这场戏里不许发生的事，幕后也要遵守；写完整名单，空数组就是解除",
  }),
});

const ADD_OBJECTIVE_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("add-objective"),
  summary: Type.String({ minLength: 1 }),
});

const RESOLVE_OBJECTIVE_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("resolve-objective"),
  objective: Type.String({ minLength: 1, description: "GM 简报「当前目标」里的编号或原文" }),
});

const ADD_THREAT_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("add-threat"),
  summary: Type.String({ minLength: 1 }),
  severity: SCENE_THREAT_SEVERITY_SCHEMA,
});

const CLEAR_THREAT_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("clear-threat"),
  threat: Type.String({ minLength: 1, description: "GM 简报「当前威胁」里的编号或原文" }),
});

/** 眼前的事改由另一个在场的人拍板。 */
const PASS_LEAD_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("pass-lead"),
  leadActorId: Type.String({ minLength: 1 }),
  reason: Type.String({ minLength: 1 }),
});

export const SCENE_EVENT_SCHEMA = Type.Union([
  SET_LOCATION_EVENT_SCHEMA,
  SET_SITUATION_EVENT_SCHEMA,
  SET_SCENE_LIMITS_EVENT_SCHEMA,
  ADD_OBJECTIVE_EVENT_SCHEMA,
  RESOLVE_OBJECTIVE_EVENT_SCHEMA,
  ADD_THREAT_EVENT_SCHEMA,
  CLEAR_THREAT_EVENT_SCHEMA,
  PASS_LEAD_EVENT_SCHEMA,
]);

export type SceneEvent = Static<typeof SCENE_EVENT_SCHEMA>;

const SCENE_EVENT_KIND_VALIDATOR = Compile(stringEnumSchema(SCENE_EVENT_KINDS));
const SET_LOCATION_EVENT_VALIDATOR = Compile(SET_LOCATION_EVENT_SCHEMA);
const SET_SITUATION_EVENT_VALIDATOR = Compile(SET_SITUATION_EVENT_SCHEMA);
const SET_SCENE_LIMITS_EVENT_VALIDATOR = Compile(SET_SCENE_LIMITS_EVENT_SCHEMA);
const ADD_OBJECTIVE_EVENT_VALIDATOR = Compile(ADD_OBJECTIVE_EVENT_SCHEMA);
const RESOLVE_OBJECTIVE_EVENT_VALIDATOR = Compile(RESOLVE_OBJECTIVE_EVENT_SCHEMA);
const ADD_THREAT_EVENT_VALIDATOR = Compile(ADD_THREAT_EVENT_SCHEMA);
const CLEAR_THREAT_EVENT_VALIDATOR = Compile(CLEAR_THREAT_EVENT_SCHEMA);
const PASS_LEAD_EVENT_VALIDATOR = Compile(PASS_LEAD_EVENT_SCHEMA);

// 注意：Compile 必须在独立常量上调用，不能内联在带 satisfies 的对象字面量里——
// 上下文类型会干扰泛型推导，把 Validator 退化成 unknown。
const SCENE_EVENT_VARIANT_VALIDATORS = {
  "set-location": SET_LOCATION_EVENT_VALIDATOR,
  "set-situation": SET_SITUATION_EVENT_VALIDATOR,
  "set-scene-limits": SET_SCENE_LIMITS_EVENT_VALIDATOR,
  "add-objective": ADD_OBJECTIVE_EVENT_VALIDATOR,
  "resolve-objective": RESOLVE_OBJECTIVE_EVENT_VALIDATOR,
  "add-threat": ADD_THREAT_EVENT_VALIDATOR,
  "clear-threat": CLEAR_THREAT_EVENT_VALIDATOR,
  "pass-lead": PASS_LEAD_EVENT_VALIDATOR,
} satisfies Record<SceneEvent["kind"], TypeBoxValidator<SceneEvent>>;

export function parseSceneEvent(value: unknown, fieldName: string): SceneEvent {
  return parseTaggedTypeBoxUnion<SceneEvent["kind"], SceneEvent>(
    trimStringsDeep(value),
    fieldName,
    "kind",
    SCENE_EVENT_KIND_VALIDATOR,
    SCENE_EVENT_VARIANT_VALIDATORS,
  );
}

/**
 * ---- Scene 状态树 schema ----
 * 状态类型在同域 *-state.ts 从这里派生，schema 是唯一事实源。
 */

const SCENE_OBJECTIVE_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  summary: NON_EMPTY_STRING_SCHEMA,
});

export const SCENE_THREAT_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  summary: NON_EMPTY_STRING_SCHEMA,
  severity: SCENE_THREAT_SEVERITY_SCHEMA,
});

export const SCENE_STATE_SCHEMA = Type.Object({
  location: LOCATION_STATE_SCHEMA,
  situation: SITUATION_KIND_SCHEMA,
  /** 这场戏里不许发生的事；后台导演也读。 */
  limits: NON_EMPTY_STRING_ARRAY_SCHEMA,
  presentActorIds: NON_EMPTY_STRING_ARRAY_SCHEMA,
  /** 临时接手牵头的人；null 表示按身份的默认，见 scene-lead.ts。 */
  lead: nullable(
    Type.Object({ actorId: NON_EMPTY_STRING_SCHEMA, reason: NON_EMPTY_STRING_SCHEMA }),
  ),
  objectives: Type.Array(SCENE_OBJECTIVE_SCHEMA),
  threats: Type.Array(SCENE_THREAT_SCHEMA),
});
