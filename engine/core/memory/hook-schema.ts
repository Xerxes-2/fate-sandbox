import type { Static } from "typebox";

import { Type } from "typebox";

import { ISO_INSTANT_SCHEMA, NON_EMPTY_STRING_SCHEMA } from "../state/schema-primitives.ts";

/** 未了的事：以后还会回来的约定、人情、争执、疑问。 */
export const HOOK_STATE_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  label: NON_EMPTY_STRING_SCHEMA,
  isOpen: Type.Boolean(),
  /** 从旧到新；了结时最后一条是结果。 */
  progress: Type.Array(Type.Object({ at: ISO_INSTANT_SCHEMA, text: NON_EMPTY_STRING_SCHEMA })),
});

export type HookState = Static<typeof HOOK_STATE_SCHEMA>;
