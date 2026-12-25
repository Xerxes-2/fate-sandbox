import type { ActorId, PublicGameState, State } from "../state/state.ts";

import { actorDisplayName } from "../actor/actor-display.ts";

/**
 * 牵头人：眼前的事由谁拍板。主角牵头时，剧情停在等玩家决定的地方；NPC 牵头时，
 * 这个人自己做决定并动手，剧情停在主角怎么接。
 *
 * `scene.lead` 只记偏离默认的情况，为 null 时按身份推出。
 */
export function sceneLead(publicState: PublicGameState): ActorId {
  return publicState.scene.lead?.actorId ?? defaultLead(publicState);
}

/** 主角是从者、契约还在、御主又在场时，由御主牵头；其余由主角牵头。 */
function defaultLead({ actors, protagonistActorId, scene }: PublicGameState): ActorId {
  const contract = actors[protagonistActorId]?.servantForm?.contract;
  const master = contract?.masterActorId ?? null;
  const bound = contract?.status === "stable" || contract?.status === "weak";
  return master !== null && bound && scene.presentActorIds.includes(master)
    ? master
    : protagonistActorId;
}

export function passSceneLead(
  draft: State,
  event: { leadActorId: ActorId; reason: string },
): string {
  const { public: pub } = draft;
  const { leadActorId, reason } = event;
  if (!pub.scene.presentActorIds.includes(leadActorId)) {
    throw new Error(
      `pass-lead 的 leadActorId 必须是在场人物：${leadActorId}。当前在场：${pub.scene.presentActorIds.join("、")}。`,
    );
  }
  pub.scene.lead = leadActorId === defaultLead(pub) ? null : { actorId: leadActorId, reason };
  return `现在由${actorDisplayName(pub, leadActorId)}牵头。`;
}

/**
 * 改在场名单的唯一入口。接手牵头的人离场，或平时牵头的人来了、走了，
 * 之前的换手就不再算数。
 */
export function setPresentActors(draft: State, actorIds: readonly ActorId[]): void {
  const { public: pub } = draft;
  const before = defaultLead(pub);
  pub.scene.presentActorIds = [...actorIds];
  const lead = pub.scene.lead;
  if (lead !== null && (!actorIds.includes(lead.actorId) || defaultLead(pub) !== before)) {
    pub.scene.lead = null;
  }
}

export function formatSceneLead(publicState: PublicGameState): string {
  const { lead } = publicState.scene;
  const actorId = sceneLead(publicState);
  const since = lead === null ? "" : `（临时接手：${lead.reason}）`;
  const rule =
    actorId === publicState.protagonistActorId
      ? "方向由玩家定；NPC 可以提议、反对、自己行动，但不替主角决定。"
      : "方向由此人定：按自己的目的和所知拿主意并动手，写进 leadDecision；不得反问主角该怎么办，也不得停下来等主角发话。主角的言行、秘密和听不听从仍归玩家。";
  return `${actorDisplayName(publicState, actorId)}（${actorId}）${since}。${rule}换人牵头用 pass-lead 事件。`;
}
