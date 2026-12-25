import type { Static } from "typebox";

import type {
  ACTOR_AGENDA_STATE_SCHEMA,
  ACTOR_KNOWLEDGE_LENS_SCHEMA,
  SECRET_ACTOR_STATE_SCHEMA,
  SECRET_EVENT_MEMORY_SCHEMA,
  SECRET_FACT_SCHEMA,
} from "./secrets-schema.ts";

/** Secrets 领域状态类型：自 secrets-schema.ts 派生，对外经 state.ts re-export。 */

/**
 * 单个 actor 的隐藏聚合：想要什么（agenda）、怎么看待局势（knowledgeLens）。
 * bundle.actorId 始终等于其在 actorStates 里的 key；访问一律走 secret-actor-state.ts。
 */
export type SecretActorState = Static<typeof SECRET_ACTOR_STATE_SCHEMA>;

export type SecretFact = Static<typeof SECRET_FACT_SCHEMA>;
export type ActorAgendaState = Static<typeof ACTOR_AGENDA_STATE_SCHEMA>;
export type ActorKnowledgeLens = Static<typeof ACTOR_KNOWLEDGE_LENS_SCHEMA>;
export type SecretEventMemory = Static<typeof SECRET_EVENT_MEMORY_SCHEMA>;
