import type { ActorId, MasterRole, PublicActorState, PublicGameState } from "../state/state.ts";

import { actorDisplayName } from "./actor-display.ts";

/**
 * 主从契约只记在从者一侧（servantForm.contract），御主有哪些从者由此推出。
 * 令咒划数记在御主身上，用令咒下过的命令记在从者身上。
 */

/** 契约仍然有效时的御主；断开或无主时为 null。 */
export function boundMaster(publicState: PublicGameState, servantId: ActorId): ActorId | null {
  const contract = publicState.actors[servantId]?.servantForm?.contract;
  return contract?.status === "stable" || contract?.status === "weak"
    ? contract.masterActorId
    : null;
}

export function masterRole(actor: PublicActorState | undefined): MasterRole | undefined {
  return actor?.roles.find((role): role is MasterRole => role.kind === "master");
}

/** 默认列出与主角或在场人物有关的契约。 */
export function formatContracts(
  publicState: PublicGameState,
  isRelevant = (servantId: ActorId, masterId: ActorId): boolean =>
    [publicState.protagonistActorId, ...publicState.scene.presentActorIds].some(
      (actorId) => actorId === servantId || actorId === masterId,
    ),
): string[] {
  return Object.values(publicState.actors).flatMap((servant) => {
    const master = boundMaster(publicState, servant.id);
    if (master === null || !isRelevant(servant.id, master)) return [];
    const spells = masterRole(publicState.actors[master])?.commandSpells;
    const commands = (servant.servantForm?.commandsReceived ?? []).map(({ command }) => command);
    const parts = [
      `${servant.presentation.renderName}的御主是${actorDisplayName(publicState, master)}`,
      spells === undefined ? "御主没有令咒" : `令咒剩 ${spells.remaining}/${spells.total} 划`,
      ...(commands.length === 0 ? [] : [`令咒下过的命令：${commands.join("；")}`]),
    ];
    return [parts.join("，")];
  });
}
