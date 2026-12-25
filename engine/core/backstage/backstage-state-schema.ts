import { Type } from "typebox";

import {
  ISO_INSTANT_SCHEMA,
  NON_EMPTY_STRING_ARRAY_SCHEMA,
  NON_EMPTY_STRING_SCHEMA,
} from "../state/schema-primitives.ts";
import { stringEnumSchema } from "../state/state-enum-schemas.ts";

/**
 * Backstage 状态树 schema（自 state-schema.ts 分拆而来）：
 * offscreen 事件账本、定时事件、导演运行。
 * 状态类型在 backstage-state.ts 从这里派生，schema 是唯一事实源。
 */

export const OFFSCREEN_EVENT_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  lineId: NON_EMPTY_STRING_SCHEMA,
  actorIds: NON_EMPTY_STRING_ARRAY_SCHEMA,
  timeRange: Type.Object({ start: ISO_INSTANT_SCHEMA, end: ISO_INSTANT_SCHEMA }),
  summary: NON_EMPTY_STRING_SCHEMA,
  hiddenNames: NON_EMPTY_STRING_ARRAY_SCHEMA,
  futureHooks: NON_EMPTY_STRING_ARRAY_SCHEMA,
});

export const SCHEDULED_EVENT_SCHEMA = Type.Object({
  id: NON_EMPTY_STRING_SCHEMA,
  dueAt: ISO_INSTANT_SCHEMA,
  summary: NON_EMPTY_STRING_SCHEMA,
});

/** 后台导演的运行与留给它的线索，见 backstage-run.ts。 */
export const BACKSTAGE_SCHEMA = Type.Object({
  /** 最近一次运行；还没启动过时为 null。结果不在 state 里，由宿主按 runId 提供。 */
  run: Type.Union([
    Type.Object({
      runId: NON_EMPTY_STRING_SCHEMA,
      startedAt: ISO_INSTANT_SCHEMA,
      /** open=结算器未必看过；offered=已完整展示过一个回合；settled=已采用 */
      status: stringEnumSchema(["open", "offered", "settled"]),
    }),
    Type.Null(),
  ]),
  /** 上次启动之后，眼前的目标曾经全部了结。 */
  objectivesCleared: Type.Boolean(),
  /** GM 留给下一次推演的一句话。 */
  note: Type.Union([NON_EMPTY_STRING_SCHEMA, Type.Null()]),
});
