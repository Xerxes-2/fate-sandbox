import type { Static } from "typebox";

import type { FateRank, FateRankOrUnknown, FateRankRange } from "./actor-state.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import {
  ISO_INSTANT_SCHEMA,
  NON_EMPTY_STRING_ARRAY_SCHEMA,
  NON_EMPTY_STRING_SCHEMA,
  nullable,
  PERCENT_SCHEMA,
} from "../state/schema-primitives.ts";
import {
  ACTOR_KIND_SCHEMA,
  ACTOR_STANCE_SCHEMA,
  CIRCUIT_STATUS_SCHEMA,
  CONTRACT_STATUS_SCHEMA,
  REVEAL_STATUS_SCHEMA,
  SERVANT_CLASS_SCHEMA,
  stringEnumSchema,
  TRACKED_ITEM_CONDITION_SCHEMA,
  TRACKED_ITEM_KIND_SCHEMA,
  TRACKED_ITEM_VISIBILITY_SCHEMA,
  WOUND_SEVERITY_SCHEMA,
} from "../state/state-enum-schemas.ts";
import { LOCATION_STATE_SCHEMA } from "../turn/turn-time-schema.ts";
import { parseTypeBoxValue, trimStringsDeep } from "../utils/typebox-validation.ts";

/**
 * Actor 领域工具边界 schema：单一事实来源。
 * 对应输入类型由此派生（actor.ts re-export 原名）。
 */
export const SCENE_PRESENCE_INPUT_SCHEMA = Type.Object({
  presentActorIds: Type.Array(Type.String({ minLength: 1 })),
  allyActorIds: Type.Array(Type.String({ minLength: 1 })),
  reason: Type.String({ minLength: 1 }),
});

export type ScenePresenceInput = Static<typeof SCENE_PRESENCE_INPUT_SCHEMA>;

const SCENE_PRESENCE_INPUT_VALIDATOR = Compile(SCENE_PRESENCE_INPUT_SCHEMA);

export function parseScenePresenceInput(value: unknown, fieldName: string): ScenePresenceInput {
  return parseTypeBoxValue(trimStringsDeep(value), fieldName, SCENE_PRESENCE_INPUT_VALIDATOR);
}

export const RETIRE_ACTOR_INPUT_SCHEMA = Type.Object({
  actorId: Type.String({ minLength: 1 }),
  reason: Type.String({ minLength: 1 }),
});

export type RetireActorInput = Static<typeof RETIRE_ACTOR_INPUT_SCHEMA>;

const RETIRE_ACTOR_INPUT_VALIDATOR = Compile(RETIRE_ACTOR_INPUT_SCHEMA);

export function parseRetireActorInput(value: unknown, fieldName: string): RetireActorInput {
  return parseTypeBoxValue(trimStringsDeep(value), fieldName, RETIRE_ACTOR_INPUT_VALIDATOR);
}

/** Fate rank 文法与 engine/core/fate-rank.ts 保持一致。 */
const FATE_RANK_PATTERN_FRAGMENT = "(?:E|D|C|B|A|EX)(?:\\+{1,3}|-)?";

export const FATE_RANK_OR_NONE_SCHEMA = Type.Unsafe<FateRank | "none">({
  type: "string",
  pattern: `^(?:${FATE_RANK_PATTERN_FRAGMENT}|none)$`,
});

/** 宝具评级：单值、可变范围（如 E~A++）或 none（无宝具）。 */
export const NOBLE_PHANTASM_RANK_SCHEMA = Type.Unsafe<FateRank | FateRankRange | "none">({
  type: "string",
  pattern: `^(?:${FATE_RANK_PATTERN_FRAGMENT}(?:~${FATE_RANK_PATTERN_FRAGMENT})?|none)$`,
});

export const NOBLE_PHANTASM_SCHEMA = Type.Object({
  name: Type.String({ minLength: 1 }),
  rank: NOBLE_PHANTASM_RANK_SCHEMA,
  kind: Type.String({ minLength: 1 }),
  status: REVEAL_STATUS_SCHEMA,
  summary: Type.String({ minLength: 1 }),
});

export type NoblePhantasm = Static<typeof NOBLE_PHANTASM_SCHEMA>;

export const OUTFIT_STATE_SCHEMA = Type.Object({
  label: Type.String({ minLength: 1 }),
  details: Type.String({ minLength: 1 }),
});

export const FATE_RANK_SCHEMA = Type.Unsafe<FateRank>({
  type: "string",
  pattern: `^${FATE_RANK_PATTERN_FRAGMENT}$`,
});

/** 参数允许 unknown：未被观测/拍板的对手参数走中性比较路径。 */
export const FATE_RANK_OR_UNKNOWN_SCHEMA = Type.Unsafe<FateRankOrUnknown>({
  type: "string",
  pattern: `^(?:${FATE_RANK_PATTERN_FRAGMENT}|unknown)$`,
});

export const FATE_PARAMS_SCHEMA = Type.Object({
  strength: FATE_RANK_OR_UNKNOWN_SCHEMA,
  endurance: FATE_RANK_OR_UNKNOWN_SCHEMA,
  agility: FATE_RANK_OR_UNKNOWN_SCHEMA,
  mana: FATE_RANK_OR_UNKNOWN_SCHEMA,
  luck: FATE_RANK_OR_UNKNOWN_SCHEMA,
  noblePhantasm: FATE_RANK_OR_UNKNOWN_SCHEMA,
});

export const SERVANT_SKILL_SCHEMA = Type.Object({
  name: Type.String({ minLength: 1 }),
  rank: FATE_RANK_OR_NONE_SCHEMA,
  summary: Type.String({ minLength: 1 }),
});

export const RELATIONSHIP_STATE_SCHEMA = Type.Object({
  stance: ACTOR_STANCE_SCHEMA,
  summary: Type.String({ minLength: 1 }),
});

export const COMMAND_SPELL_STATE_SCHEMA = Type.Object({
  total: Type.Integer({ minimum: 0 }),
  remaining: Type.Integer({ minimum: 0 }),
});

export const MAGECRAFT_CIRCUIT_STATE_SCHEMA = Type.Object({
  count: NON_EMPTY_STRING_SCHEMA,
  quality: FATE_RANK_OR_NONE_SCHEMA,
  od: PERCENT_SCHEMA,
  status: CIRCUIT_STATUS_SCHEMA,
});

export const MAGECRAFT_DISCIPLINE_SCHEMA = Type.Object({
  name: NON_EMPTY_STRING_SCHEMA,
  rank: FATE_RANK_OR_NONE_SCHEMA,
  notes: NON_EMPTY_STRING_SCHEMA,
});

export const MAGECRAFT_CAPABILITY_SCHEMA = Type.Object({
  circuits: MAGECRAFT_CIRCUIT_STATE_SCHEMA,
  disciplines: Type.Array(MAGECRAFT_DISCIPLINE_SCHEMA),
  affiliation: nullable(NON_EMPTY_STRING_SCHEMA),
});

/** 从者的灵基；第一次登记必须有 className 和 parameters，之后只写变化的字段。 */
const SERVANT_INPUT_SCHEMA = Type.Object({
  className: Type.Optional(SERVANT_CLASS_SCHEMA),
  trueNameDisplay: Type.Optional(
    Type.String({ minLength: 1, description: "玩家看到的真名；真名未公开时写职阶名，可省略" }),
  ),
  trueNameStatus: Type.Optional(REVEAL_STATUS_SCHEMA),
  parameters: Type.Optional(FATE_PARAMS_SCHEMA),
  classSkills: Type.Optional(Type.Array(SERVANT_SKILL_SCHEMA)),
  personalSkills: Type.Optional(Type.Array(SERVANT_SKILL_SCHEMA)),
  noblePhantasms: Type.Optional(Type.Array(NOBLE_PHANTASM_SCHEMA)),
  masterActorId: Type.Optional(
    Type.String({ minLength: 1, description: "登场时已有契约才写；之后用 change-contract" }),
  ),
  spiritualCore: Type.Optional(
    Type.Integer({ minimum: 0, maximum: 100, description: "登场时的灵核完整度，省略为 100" }),
  ),
  mana: Type.Optional(
    Type.Integer({ minimum: 0, maximum: 100, description: "登场时的魔力余量，省略为 100" }),
  ),
});
export type ServantInput = Static<typeof SERVANT_INPUT_SCHEMA>;

/** 一个人的公开资料；第一次登记必须有 internalName 和 publicIdentity，之后只写变化的字段。 */
export const ACTOR_INPUT_SCHEMA = Type.Object({
  id: Type.String({ minLength: 1 }),
  internalName: Type.Optional(
    Type.String({ minLength: 1, description: "内部用名，可以是玩家还不知道的真名；正文不使用" }),
  ),
  renderName: Type.Optional(
    Type.String({ minLength: 1, description: "正文固定用名，即玩家现在知道的称呼" }),
  ),
  publicIdentity: Type.Optional(
    Type.String({ minLength: 1, description: "玩家现在知道的身份摘要" }),
  ),
  kind: Type.Optional(ACTOR_KIND_SCHEMA),
  apparentAge: Type.Optional(Type.String({ minLength: 1 })),
  outfit: Type.Optional(OUTFIT_STATE_SCHEMA),
  demeanor: Type.Optional(Type.String({ minLength: 1, description: "玩家可见的举止" })),
  relationshipToProtagonist: Type.Optional(RELATIONSHIP_STATE_SCHEMA),
  ordinaryItems: Type.Optional(NON_EMPTY_STRING_ARRAY_SCHEMA),
  abilities: Type.Optional(
    Type.Array(Type.String({ minLength: 1 }), {
      description: "魔术以外的特长，如剑道三段；写就是整份替换",
    }),
  ),
  magecraft: Type.Optional(MAGECRAFT_CAPABILITY_SCHEMA),
  commandSpells: Type.Optional(
    Type.Integer({ minimum: 1, description: "登场时手背上已有的令咒划数" }),
  ),
  servant: Type.Optional(SERVANT_INPUT_SCHEMA),
});
export type ActorInput = Static<typeof ACTOR_INPUT_SCHEMA>;

const ACTOR_INPUT_VALIDATOR = Compile(ACTOR_INPUT_SCHEMA);

export function parseActorInput(value: unknown, fieldName: string): ActorInput {
  return parseTypeBoxValue(trimStringsDeep(value), fieldName, ACTOR_INPUT_VALIDATOR);
}

/**
 * ---- Actor 状态树 schema（自 state-schema.ts 分拆而来） ----
 * 状态类型在 actor-state.ts 从这里派生，schema 是唯一事实源。
 */

export const IDENTITY_STATE_SCHEMA = Type.Object({
  publicIdentity: NON_EMPTY_STRING_SCHEMA,
  background: NON_EMPTY_STRING_SCHEMA,
});

export const PRESENTATION_STATE_SCHEMA = Type.Object({
  internalName: NON_EMPTY_STRING_SCHEMA,
  renderName: NON_EMPTY_STRING_SCHEMA,
  apparentAge: NON_EMPTY_STRING_SCHEMA,
  outfit: OUTFIT_STATE_SCHEMA,
  demeanor: NON_EMPTY_STRING_SCHEMA,
});

export const WOUND_STATE_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  severity: WOUND_SEVERITY_SCHEMA,
  text: NON_EMPTY_STRING_SCHEMA,
});

export const AFFLICTION_STATE_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  source: NON_EMPTY_STRING_SCHEMA,
  text: NON_EMPTY_STRING_SCHEMA,
});

export const PERMANENT_EFFECT_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  source: NON_EMPTY_STRING_SCHEMA,
  text: NON_EMPTY_STRING_SCHEMA,
});

export const CONDITION_STATE_SCHEMA = Type.Object({
  wounds: Type.Array(WOUND_STATE_SCHEMA),
  afflictions: Type.Array(AFFLICTION_STATE_SCHEMA),
  permanentEffects: Type.Array(PERMANENT_EFFECT_SCHEMA),
});

export const INVENTORY_STATE_SCHEMA = Type.Object({
  ordinaryItems: NON_EMPTY_STRING_ARRAY_SCHEMA,
});

export const TRUE_NAME_STATE_SCHEMA = Type.Object({
  status: REVEAL_STATUS_SCHEMA,
  display: NON_EMPTY_STRING_SCHEMA,
});

export const SERVANT_IDENTITY_STATE_SCHEMA = Type.Object({
  className: SERVANT_CLASS_SCHEMA,
  trueName: TRUE_NAME_STATE_SCHEMA,
});

export const RESOURCE_TRACK_SCHEMA = Type.Object({ value: PERCENT_SCHEMA });

export const SERVANT_CONDITION_STATE_SCHEMA = Type.Object({
  spiritualCore: RESOURCE_TRACK_SCHEMA,
  mana: RESOURCE_TRACK_SCHEMA,
  permanentDefects: Type.Array(PERMANENT_EFFECT_SCHEMA),
});

export const SERVANT_CONTRACT_STATE_SCHEMA = Type.Object({
  masterActorId: nullable(NON_EMPTY_STRING_SCHEMA),
  status: CONTRACT_STATUS_SCHEMA,
});

export const PARAM_MODIFIER_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  source: NON_EMPTY_STRING_SCHEMA,
  summary: NON_EMPTY_STRING_SCHEMA,
  expiresAt: nullable(ISO_INSTANT_SCHEMA),
});

export const SERVANT_PARAMETER_STATE_SCHEMA = Type.Object({
  base: FATE_PARAMS_SCHEMA,
  modifiers: Type.Array(PARAM_MODIFIER_SCHEMA),
});

export const SERVANT_SKILL_STATE_SCHEMA = Type.Object({
  classSkills: Type.Array(SERVANT_SKILL_SCHEMA),
  personalSkills: Type.Array(SERVANT_SKILL_SCHEMA),
});

/** 御主用令咒下过的命令；换了御主也留着。 */
const RECEIVED_COMMAND_SCHEMA = Type.Object({
  masterActorId: NON_EMPTY_STRING_SCHEMA,
  command: NON_EMPTY_STRING_SCHEMA,
  time: ISO_INSTANT_SCHEMA,
});

export const SERVANT_CORE_STATE_SCHEMA = Type.Object({
  identity: SERVANT_IDENTITY_STATE_SCHEMA,
  condition: SERVANT_CONDITION_STATE_SCHEMA,
  contract: SERVANT_CONTRACT_STATE_SCHEMA,
  commandsReceived: Type.Array(RECEIVED_COMMAND_SCHEMA),
  parameters: SERVANT_PARAMETER_STATE_SCHEMA,
  skills: SERVANT_SKILL_STATE_SCHEMA,
  noblePhantasms: Type.Array(NOBLE_PHANTASM_SCHEMA),
});

export const PUBLIC_ACTOR_STATE_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  kind: ACTOR_KIND_SCHEMA,
  /** 手背上的令咒；没有就是 null。 */
  commandSpells: nullable(COMMAND_SPELL_STATE_SCHEMA),
  magecraft: nullable(MAGECRAFT_CAPABILITY_SCHEMA),
  servantForm: nullable(SERVANT_CORE_STATE_SCHEMA),
  identity: IDENTITY_STATE_SCHEMA,
  presentation: PRESENTATION_STATE_SCHEMA,
  condition: CONDITION_STATE_SCHEMA,
  inventory: INVENTORY_STATE_SCHEMA,
  abilities: NON_EMPTY_STRING_ARRAY_SCHEMA,
  relationshipToProtagonist: RELATIONSHIP_STATE_SCHEMA,
});

export const ACTOR_IMPRESSION_SCHEMA = Type.Object({
  actorId: NON_EMPTY_STRING_SCHEMA,
  presence: NON_EMPTY_STRING_SCHEMA,
  actionStyle: NON_EMPTY_STRING_SCHEMA,
  relationshipPosture: NON_EMPTY_STRING_SCHEMA,
  voiceMaterial: Type.String(),
  updatedAt: ISO_INSTANT_SCHEMA,
});

export const RELATIONSHIP_SIGNAL_VISIBILITIES = ["player-known", "secret"] as const;
const RELATIONSHIP_SIGNAL_VISIBILITY_SCHEMA = stringEnumSchema(RELATIONSHIP_SIGNAL_VISIBILITIES);

export const RELATIONSHIP_SIGNAL_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  actorId: NON_EMPTY_STRING_SCHEMA,
  targetActorId: NON_EMPTY_STRING_SCHEMA,
  signal: NON_EMPTY_STRING_SCHEMA,
  interpretation: NON_EMPTY_STRING_SCHEMA,
  boundary: NON_EMPTY_STRING_SCHEMA,
  sourceEventId: nullable(NON_EMPTY_STRING_SCHEMA),
  visibility: RELATIONSHIP_SIGNAL_VISIBILITY_SCHEMA,
});

export const TRACKED_ITEM_STATE_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  label: NON_EMPTY_STRING_SCHEMA,
  kind: TRACKED_ITEM_KIND_SCHEMA,
  ownerActorId: nullable(NON_EMPTY_STRING_SCHEMA),
  holderActorId: nullable(NON_EMPTY_STRING_SCHEMA),
  location: nullable(LOCATION_STATE_SCHEMA),
  condition: TRACKED_ITEM_CONDITION_SCHEMA,
  visibility: TRACKED_ITEM_VISIBILITY_SCHEMA,
  notes: NON_EMPTY_STRING_ARRAY_SCHEMA,
});
