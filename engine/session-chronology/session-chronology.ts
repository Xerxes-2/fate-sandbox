import type {
  DirectionPacket,
  DirectReplyPacket,
  RenderDirectionPacket,
} from "../render/packet-schema.ts";

export const PROSE_CUSTOM_TYPE = "fsn-prose";
export const SUBMIT_DIRECTION_PACKET_TOOL = "submit_direction_packet";

interface SettledTurnBase {
  /** 回合记录的身份；跨分支稳定，摘要缓存以它为键。 */
  turnId: string;
  playerInput: string;
}

export interface NarrativeTurn extends SettledTurnBase {
  kind: "narrative";
  packet: RenderDirectionPacket;
  /** 尚未交付正文时缺省。 */
  prose?: string;
}

export interface DirectTurn extends SettledTurnBase {
  kind: "direct";
  packet: DirectReplyPacket;
}

/** 一个已结算的玩家回合。由宿主从显式的回合记录读出，不从工具调用反推。 */
export type SettledTurn = NarrativeTurn | DirectTurn;

export type DeliveredNarrativeTurn = NarrativeTurn & { prose: string };

export type RendererMode = "opening" | "continuation";

/** 渲染一个回合所需的全部前文。 */
export interface RenderHistory {
  mode: RendererMode;
  turns: readonly DeliveredNarrativeTurn[];
  currentInput: string;
}

export function settledTurn(
  base: SettledTurnBase,
  packet: DirectionPacket,
  prose: string | undefined,
): SettledTurn {
  if (!packet.needsRender) {
    return { ...base, kind: "direct", packet };
  }
  return { ...base, kind: "narrative", packet, ...(prose === undefined ? {} : { prose }) };
}

export function deliveredNarrativeTurns(turns: readonly SettledTurn[]): DeliveredNarrativeTurn[] {
  return turns.filter(
    (turn): turn is DeliveredNarrativeTurn => turn.kind === "narrative" && turn.prose !== undefined,
  );
}

export function buildRenderHistory(
  previous: readonly SettledTurn[],
  currentInput: string,
): RenderHistory {
  const turns = deliveredNarrativeTurns(previous);
  return { mode: turns.length === 0 ? "opening" : "continuation", turns, currentInput };
}
