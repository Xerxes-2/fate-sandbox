import type { PublicGameState } from "../state/state.ts";

import { type Static, Type } from "typebox";

import { stringEnumSchema } from "../state/state-enum-schemas.ts";

export const PROTAGONIST_GENDERS = ["女", "男"] as const;
export const PROTAGONIST_GENDER_SCHEMA = stringEnumSchema(PROTAGONIST_GENDERS);
/** 缺省表示玩家没有说明；这是有意义的取值，不能由模型替玩家补上。 */
export const OPTIONAL_PROTAGONIST_GENDER_SCHEMA = Type.Optional(PROTAGONIST_GENDER_SCHEMA);

export type ProtagonistGender = Static<typeof PROTAGONIST_GENDER_SCHEMA>;

const PRONOUNS: Record<ProtagonistGender, string> = { 女: "她", 男: "他" };

export function isProtagonistGender(value: unknown): value is ProtagonistGender {
  return typeof value === "string" && Object.hasOwn(PRONOUNS, value);
}

/** 结算器与渲染器共用的主角称呼规则。 */
export function protagonistPronounRule(state: Pick<PublicGameState, "protagonistGender">): string {
  const gender = state.protagonistGender;
  return gender === undefined
    ? "玩家没有说明性别：第三人称时用名字或省略主语，避免「他」「她」以及「小姐」「先生」这类称呼；玩家自己用过的称呼照旧"
    : `性别${gender}，第三人称用「${PRONOUNS[gender]}」`;
}
