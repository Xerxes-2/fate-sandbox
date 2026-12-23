import type { ActorConditionEvent } from "../actor/actor-condition-schema.ts";
import type { ScenePresenceInput } from "../actor/actor-schema.ts";
import type { ServantFormEvent } from "../actor/servant-schema.ts";
import type { EconomyEvent } from "../economy/economy-schema.ts";
import type { MemoryEvent } from "../memory/memory-schema.ts";
import type { SceneEvent } from "../scene/scene-schema.ts";

import { Type } from "typebox";

import { ACTOR_CONDITION_EVENT_SCHEMA } from "../actor/actor-condition-schema.ts";
import { SCENE_PRESENCE_INPUT_SCHEMA } from "../actor/actor-schema.ts";
import { SERVANT_FORM_EVENT_SCHEMA } from "../actor/servant-schema.ts";
import { ECONOMY_EVENT_SCHEMA } from "../economy/economy-schema.ts";
import { MEMORY_EVENT_SCHEMA } from "../memory/memory-schema.ts";
import { SCENE_EVENT_SCHEMA } from "../scene/scene-schema.ts";

/**
 * 模型提交的事件：每项一层，`kind` 在全部领域内唯一，不写所属领域。
 * 早先每项外面还包一层领域对象，真实模型在长参数里反复数错右括号，整份提交作废。
 */
export const TURN_EVENT_INPUT_SCHEMA = Type.Union([
  ...SCENE_EVENT_SCHEMA.anyOf,
  Type.Object({
    kind: Type.Literal("scene-presence"),
    ...SCENE_PRESENCE_INPUT_SCHEMA.properties,
  }),
  ...ACTOR_CONDITION_EVENT_SCHEMA.anyOf,
  ...SERVANT_FORM_EVENT_SCHEMA.anyOf,
  ...ECONOMY_EVENT_SCHEMA.anyOf,
  ...MEMORY_EVENT_SCHEMA.anyOf,
]);

/** 引擎内部的事件：按 kind 归好领域，由对应的领域函数执行。 */
export type TurnCommitEvent =
  | { kind: "scene"; event: SceneEvent }
  | { kind: "scene-presence"; event: ScenePresenceInput }
  | { kind: "actor-condition"; event: ActorConditionEvent }
  | { kind: "servant-form"; event: ServantFormEvent }
  | { kind: "economy"; event: EconomyEvent }
  | { kind: "memory"; event: MemoryEvent };
