import type { ActorId, State } from "../state/state.ts";

import { assertNonEmptyString } from "../utils/typebox-validation.ts";

/**
 * 场景跟随主角的视角，所以主角永远在场。模型写在场名单时常只列 NPC；这里补上，
 * 不为此退回整次提交。
 */
export function scenePresenceWithProtagonist(
  draft: State,
  actorIds: readonly ActorId[],
): ActorId[] {
  const present = actorIds.map((actorId) => assertNonEmptyString(actorId, "actorId"));
  return [...new Set([draft.public.protagonistActorId, ...present])];
}
