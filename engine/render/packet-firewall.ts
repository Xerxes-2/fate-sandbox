import type { DirectionPacket } from "./packet-schema.ts";

import { findLeaks, type GuardedPhrase } from "../core/secrets/secret-facts.ts";

function* packetStrings(packet: DirectionPacket): Generator<[path: string, text: string]> {
  if (!packet.needsRender) {
    yield ["directReply", packet.directReply];
    return;
  }
  yield ["playerAction", packet.playerAction];
  yield ["endWindow", packet.endWindow];
  if (packet.leadDecision !== undefined) {
    yield ["leadDecision.decision", packet.leadDecision.decision];
  }
  for (const [i, text] of packet.resolvedChanges.entries()) {
    yield [`resolvedChanges[${i}]`, text];
  }
  for (const [i, text] of packet.sensoryAnchors.entries()) {
    yield [`sensoryAnchors[${i}]`, text];
  }
  for (const [i, text] of packet.canonFacts.entries()) {
    yield [`canonFacts[${i}]`, text];
  }
  for (const [i, action] of packet.suggestedActions?.entries() ?? []) {
    yield [`suggestedActions[${i}].submitText`, action.submitText];
  }
  for (const [i, stance] of packet.npcStances.entries()) {
    yield [`npcStances[${i}].stance`, stance.stance];
    yield [`npcStances[${i}].wants`, stance.wants];
    yield [`npcStances[${i}].move`, stance.move];
    if (stance.refusesToSay !== undefined) {
      yield [`npcStances[${i}].refusesToSay`, stance.refusesToSay];
    }
  }
  for (const [i, omission] of packet.npcOmissions?.entries() ?? []) {
    yield [`npcOmissions[${i}].playerSafeNote`, omission.playerSafeNote];
  }
}

/** packet 是渲染器唯一的信息通道：任何字段都不得携带此刻不能写给玩家的短语。 */
export function findPacketLeaks(
  packet: DirectionPacket,
  guarded: readonly GuardedPhrase[],
): Array<{ path: string; leak: GuardedPhrase }> {
  return [...packetStrings(packet)].flatMap(([path, text]) =>
    findLeaks([text], guarded).map((leak) => ({ path, leak })),
  );
}
