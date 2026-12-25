import type { Static } from "typebox";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { FATE_RANK_SCHEMA } from "../actor/actor-schema.ts";
import { FATE_PARAM_KEY_SCHEMA, stringEnumSchema } from "../state/state-enum-schemas.ts";
import { parseTypeBoxValue, trimStringsDeep } from "../utils/typebox-validation.ts";

/** 交锋裁决的工具边界 schema 与存档 schema；工具参数、类型和 state 都由这里派生。 */

const COMBAT_GOALS = [
  "defeat",
  "seize",
  "protect",
  "break-free",
  "escape",
  "stall",
  "probe",
] as const;
export type CombatGoal = (typeof COMBAT_GOALS)[number];

const COMBAT_SPENDS = ["none", "mana", "command-spell"] as const;
export type CombatSpend = (typeof COMBAT_SPENDS)[number];

/** 从最不利到最有利；下标差就是差几档。 */
export const COMBAT_POSITIONS = ["hopeless", "behind", "even", "ahead", "dominant"] as const;
export type CombatPosition = (typeof COMBAT_POSITIONS)[number];

const COMBAT_OUTCOMES = ["win", "win-at-cost", "shift", "loss"] as const;
export type CombatOutcome = (typeof COMBAT_OUTCOMES)[number];

const TEXT_SCHEMA = Type.String({ minLength: 1 });

const COMBAT_EDGE_SCHEMA = Type.Object({
  side: stringEnumSchema(["actor", "opponent"]),
  basis: Type.String({
    minLength: 1,
    description:
      "照抄一项已登记的东西的名字：双方的技能、能力、已公开的宝具、参数修正、异常、持有的物品，已公开的真名（写成「真名：X」），其他在场者的称呼，或长期事实的 subject",
  }),
  how: Type.String({ minLength: 1, description: "它在这次交锋里怎样起作用" }),
});
export type CombatEdge = Static<typeof COMBAT_EDGE_SCHEMA>;

export const COMBAT_EXCHANGE_INPUT_SCHEMA = Type.Object({
  actorId: Type.String({
    minLength: 1,
    description: "主角一方的当事人；主角亲自参与时必须是主角",
  }),
  opponentId: TEXT_SCHEMA,
  intent: Type.String({ minLength: 1, description: "actor 具体做什么" }),
  goal: stringEnumSchema(COMBAT_GOALS, {
    description:
      "actor 这次真正要达成的事：defeat 击破、seize 夺取或突破、protect 保护、break-free 挣脱、escape 逃脱、stall 拖延、probe 试探。后三种比较容易",
  }),
  actorParameter: FATE_PARAM_KEY_SCHEMA,
  opponentParameter: FATE_PARAM_KEY_SCHEMA,
  actorNoblePhantasmName: Type.Optional(
    Type.String({ minLength: 1, description: "只有一个公开宝具时可省略" }),
  ),
  opponentNoblePhantasmName: Type.Optional(TEXT_SCHEMA),
  actorNoblePhantasmRelease: Type.Optional(FATE_RANK_SCHEMA),
  opponentNoblePhantasmRelease: Type.Optional(FATE_RANK_SCHEMA),
  edges: Type.Optional(Type.Array(COMBAT_EDGE_SCHEMA, { maxItems: 2 })),
  spend: Type.Optional(
    stringEnumSchema(COMBAT_SPENDS, {
      description:
        "actor 额外拼上的资源，由引擎当场扣除：mana 是魔力或 Od，command-spell 是御主的一划令咒（命令内容即 intent）",
    }),
  ),
  stakes: Type.Object({
    onWin: Type.String({ minLength: 1, description: "得手时局面具体变成什么样" }),
    onLoss: Type.String({ minLength: 1, description: "吃亏时具体失去什么" }),
  }),
});
export type CombatExchangeInput = Static<typeof COMBAT_EXCHANGE_INPUT_SCHEMA>;

/** 本回合已经裁决的一场交锋；交付回合时转入回合记录。 */
export const COMBAT_EXCHANGE_RECORD_SCHEMA = Type.Object({
  actorId: TEXT_SCHEMA,
  opponentId: TEXT_SCHEMA,
  actorName: TEXT_SCHEMA,
  opponentName: TEXT_SCHEMA,
  position: stringEnumSchema(COMBAT_POSITIONS),
  outcome: stringEnumSchema(COMBAT_OUTCOMES),
});
export type CombatExchangeRecord = Static<typeof COMBAT_EXCHANGE_RECORD_SCHEMA>;

const COMBAT_EXCHANGE_INPUT_VALIDATOR = Compile(COMBAT_EXCHANGE_INPUT_SCHEMA);

export function parseCombatExchangeInput(value: unknown, fieldName: string): CombatExchangeInput {
  return parseTypeBoxValue(trimStringsDeep(value), fieldName, COMBAT_EXCHANGE_INPUT_VALIDATOR);
}
