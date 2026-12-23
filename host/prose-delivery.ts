import type { EntryId } from "@earendil-works/pi-durable";

import type { RenderDirectionPacket } from "../engine/render/packet-schema.ts";

export interface RenderedProse {
  text: string;
  /** 返工次数用尽后仍残留的 lint 规则。 */
  lintRuleIds: string[];
}

export type ProseDeliveryDetails =
  | { kind: "direct-reply"; turnId: EntryId }
  | { kind: "render-fallback"; turnId: EntryId; reason: string }
  | {
      kind: "rendered";
      turnId: EntryId;
      lintRuleIds: string[];
      suggestedActions: Array<{ submitText: string }>;
    };

/** 落进存档的一条玩家可见正文。 */
export type ProseDelivery = {
  text: string;
  details: ProseDeliveryDetails;
};

export function directReplyDelivery(turnId: EntryId, text: string): ProseDelivery {
  return { text, details: { kind: "direct-reply", turnId } };
}

export function renderedDelivery(
  packet: RenderDirectionPacket,
  turnId: EntryId,
  prose: RenderedProse,
): ProseDelivery {
  return {
    text: prose.text,
    details: {
      kind: "rendered",
      turnId,
      lintRuleIds: prose.lintRuleIds,
      suggestedActions: packet.suggestedActions ?? [],
    },
  };
}

/** 渲染失败时交付结算摘要：机械事实已经落账，玩家不能什么都看不到。 */
export function fallbackDelivery(
  packet: RenderDirectionPacket,
  turnId: EntryId,
  reason: string,
): ProseDelivery {
  return {
    text: [
      "（渲染器暂不可用，以下为本轮结算摘要）",
      "",
      ...packet.resolvedChanges.map((entry) => `- ${entry}`),
      "",
      `> ${packet.endWindow}`,
    ].join("\n"),
    details: { kind: "render-fallback", turnId, reason },
  };
}
