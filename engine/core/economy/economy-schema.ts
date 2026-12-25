import type { Static } from "typebox";

import type { TypeBoxValidator } from "../utils/typebox-validation.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import {
  NON_EMPTY_STRING_SCHEMA,
  NON_NEGATIVE_INTEGER_SCHEMA,
} from "../state/schema-primitives.ts";
import {
  CURRENCY_CODE_SCHEMA,
  PURSE_ACCESS_SCHEMA,
  stringEnumSchema,
} from "../state/state-enum-schemas.ts";
import { parseTaggedTypeBoxUnion, trimStringsDeep } from "../utils/typebox-validation.ts";

/**
 * Economy 领域事件的工具边界 schema：单一事实来源。
 * EconomyEvent / MoneyGainSource 类型由此派生（economy.ts re-export 原名）。
 */
export const MONEY_GAIN_SOURCES = [
  "earned",
  "refund",
  "found",
  "gift",
  "withdrawal",
  "sale",
  "quest-reward",
] as const;
export const MONEY_GAIN_SOURCE_SCHEMA = stringEnumSchema(MONEY_GAIN_SOURCES);
export type MoneyGainSource = Static<typeof MONEY_GAIN_SOURCE_SCHEMA>;

export const ECONOMY_EVENT_KINDS = [
  "spend-money",
  "gain-money",
  "add-purse",
  "rename-purse",
  "add-debt",
  "repay-debt",
] as const;
const ECONOMY_EVENT_KIND_SCHEMA = stringEnumSchema(ECONOMY_EVENT_KINDS);

const NON_NEGATIVE_AMOUNT_SCHEMA = Type.Integer({ minimum: 0 });
const OWNER_ACTOR_ID_SCHEMA = Type.String({
  minLength: 1,
  description: "不写 purseId 时，用此人唯一的随身账户",
});

export const SPEND_MONEY_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("spend-money"),
  purseId: Type.Optional(Type.String({ minLength: 1 })),
  ownerActorId: Type.Optional(OWNER_ACTOR_ID_SCHEMA),
  amount: NON_NEGATIVE_AMOUNT_SCHEMA,
  reason: Type.String({ minLength: 1 }),
});

export const GAIN_MONEY_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("gain-money"),
  purseId: Type.Optional(Type.String({ minLength: 1 })),
  ownerActorId: Type.Optional(OWNER_ACTOR_ID_SCHEMA),
  amount: NON_NEGATIVE_AMOUNT_SCHEMA,
  source: MONEY_GAIN_SOURCE_SCHEMA,
  counterparty: Type.String({ minLength: 1 }),
  reason: Type.String({ minLength: 1 }),
});

export const ADD_PURSE_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("add-purse"),
  ownerActorId: Type.String({ minLength: 1 }),
  label: Type.String({ minLength: 1 }),
  amount: NON_NEGATIVE_AMOUNT_SCHEMA,
  access: PURSE_ACCESS_SCHEMA,
  reason: Type.String({ minLength: 1 }),
});

export const RENAME_PURSE_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("rename-purse"),
  purseId: Type.String({ minLength: 1 }),
  label: Type.String({ minLength: 1 }),
  reason: Type.String({ minLength: 1 }),
});

export const ADD_DEBT_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("add-debt"),
  debtorActorId: Type.String({ minLength: 1 }),
  creditor: Type.String({ minLength: 1 }),
  amount: NON_NEGATIVE_AMOUNT_SCHEMA,
  reason: Type.String({ minLength: 1 }),
});

/** 给出 purseId 就从该账户付款；省略表示用别的方式抵掉或对方免除。 */
export const REPAY_DEBT_EVENT_SCHEMA = Type.Object({
  kind: Type.Literal("repay-debt"),
  debtId: Type.String({ minLength: 1 }),
  amount: NON_NEGATIVE_AMOUNT_SCHEMA,
  purseId: Type.Optional(
    Type.String({ minLength: 1, description: "用钱还才写；抵债或对方免除就省略" }),
  ),
  reason: Type.String({ minLength: 1 }),
});

export const ECONOMY_EVENT_SCHEMA = Type.Union([
  SPEND_MONEY_EVENT_SCHEMA,
  GAIN_MONEY_EVENT_SCHEMA,
  ADD_PURSE_EVENT_SCHEMA,
  RENAME_PURSE_EVENT_SCHEMA,
  ADD_DEBT_EVENT_SCHEMA,
  REPAY_DEBT_EVENT_SCHEMA,
]);

export type EconomyEvent = Static<typeof ECONOMY_EVENT_SCHEMA>;

const ECONOMY_EVENT_KIND_VALIDATOR = Compile(ECONOMY_EVENT_KIND_SCHEMA);
const SPEND_MONEY_EVENT_VALIDATOR = Compile(SPEND_MONEY_EVENT_SCHEMA);
const GAIN_MONEY_EVENT_VALIDATOR = Compile(GAIN_MONEY_EVENT_SCHEMA);
const ADD_PURSE_EVENT_VALIDATOR = Compile(ADD_PURSE_EVENT_SCHEMA);
const RENAME_PURSE_EVENT_VALIDATOR = Compile(RENAME_PURSE_EVENT_SCHEMA);
const ADD_DEBT_EVENT_VALIDATOR = Compile(ADD_DEBT_EVENT_SCHEMA);
const REPAY_DEBT_EVENT_VALIDATOR = Compile(REPAY_DEBT_EVENT_SCHEMA);

// 注意：Compile 必须在独立常量上调用，不能内联在带 satisfies 的对象字面量里——
// 上下文类型会干扰泛型推导，把 Validator 退化成 unknown。
const ECONOMY_EVENT_VARIANT_VALIDATORS = {
  "spend-money": SPEND_MONEY_EVENT_VALIDATOR,
  "gain-money": GAIN_MONEY_EVENT_VALIDATOR,
  "add-purse": ADD_PURSE_EVENT_VALIDATOR,
  "rename-purse": RENAME_PURSE_EVENT_VALIDATOR,
  "add-debt": ADD_DEBT_EVENT_VALIDATOR,
  "repay-debt": REPAY_DEBT_EVENT_VALIDATOR,
} satisfies Record<EconomyEvent["kind"], TypeBoxValidator<EconomyEvent>>;

export function parseEconomyEvent(value: unknown, fieldName: string): EconomyEvent {
  return parseTaggedTypeBoxUnion<EconomyEvent["kind"], EconomyEvent>(
    trimStringsDeep(value),
    fieldName,
    "kind",
    ECONOMY_EVENT_KIND_VALIDATOR,
    ECONOMY_EVENT_VARIANT_VALIDATORS,
  );
}

/**
 * ---- Economy 状态树 schema（自 state-schema.ts 分拆而来） ----
 * 状态类型在同域 *-state.ts 从这里派生，schema 是唯一事实源。
 */

export const MONEY_PURSE_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  ownerActorId: NON_EMPTY_STRING_SCHEMA,
  label: NON_EMPTY_STRING_SCHEMA,
  amount: NON_NEGATIVE_INTEGER_SCHEMA,
  access: PURSE_ACCESS_SCHEMA,
});

export const DEBT_STATE_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  debtorActorId: NON_EMPTY_STRING_SCHEMA,
  creditor: NON_EMPTY_STRING_SCHEMA,
  amount: NON_NEGATIVE_INTEGER_SCHEMA,
  reason: NON_EMPTY_STRING_SCHEMA,
});

export const ECONOMY_STATE_SCHEMA = Type.Object({
  currency: CURRENCY_CODE_SCHEMA,
  accessibleFunds: Type.Array(MONEY_PURSE_SCHEMA),
  debts: Type.Array(DEBT_STATE_SCHEMA),
});
