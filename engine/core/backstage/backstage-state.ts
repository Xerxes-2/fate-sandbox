import type { Static } from "typebox";

import type {
  BACKSTAGE_OBLIGATION_SCHEMA,
  BACKSTAGE_RUN_SCHEMA,
  BACKSTAGE_REVIEW_ENTRY_SCHEMA,
  OFFSCREEN_EVENT_SCHEMA,
  SCHEDULED_EVENT_SCHEMA,
} from "./backstage-state-schema.ts";

/**
 * Backstage 领域状态类型：自 backstage-state-schema.ts 的 TypeBox schema 派生，
 * schema 是唯一事实源——改状态形状只改 schema，类型自动跟进。
 * 对外仍经 state.ts re-export 原名。（BackstageTrigger / BackstageResolutionOutcome
 * 随其枚举 tuple 住在 backstage-state-schema.ts。）
 */

export type { BackstageResolutionOutcome, BackstageTrigger } from "./backstage-state-schema.ts";

export type BackstageObligation = Static<typeof BACKSTAGE_OBLIGATION_SCHEMA>;
export type BackstageReviewEntry = Static<typeof BACKSTAGE_REVIEW_ENTRY_SCHEMA>;
export type BackstageRun = Static<typeof BACKSTAGE_RUN_SCHEMA>;
export type OffscreenEvent = Static<typeof OFFSCREEN_EVENT_SCHEMA>;
export type ScheduledEvent = Static<typeof SCHEDULED_EVENT_SCHEMA>;
