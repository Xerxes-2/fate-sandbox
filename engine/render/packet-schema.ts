import type { Static } from "typebox";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { stringEnumSchema } from "../core/state/state-enum-schemas.ts";
import { isRecord, parseTypeBoxValue, trimStringsDeep } from "../core/utils/typebox-validation.ts";

/**
 * Direction Packet：双 pass 架构（backlog #12）中结算器 → 渲染器的唯一通道。
 * 接缝契约已由 docs/spikes/two-pass/ 验证（GO）。
 *
 * 分层语义：
 * - binding（playerAction / resolvedChanges / endWindow / leadDecision / npcStances[].move）：事实、主动性、因果与结果必须落地，措辞由渲染器完成。
 * - free（sensoryAnchors / npcStances 的 stance·wants·refusesToSay）：质感建议，渲染器可自由取舍。
 * - needsRender=false 的轮（meta/OOC）跳过渲染，直接回复 directReply。
 */

export const EVENT_WEIGHTS = ["light", "normal", "heavy"] as const;

export const NPC_STANCE_SCHEMA = Type.Object({
  actorId: Type.String({ minLength: 1 }),
  stance: Type.String({ minLength: 1 }),
  wants: Type.String({ minLength: 1 }),
  /**
   * binding：本轮该 NPC 为追求 wants 而「主动」说出/做出的一个具体行为——一句台词、
   * 一个要求、一个肢体动作。渲染器必须把它演成该 NPC 自己的主动 beat，不得下变换成
   * 「观望/小心行走/沉默不语」等被动反应，也不得只让其对玩家或环境做出回应。
   */
  move: Type.String({ minLength: 1 }),
  /** 仅当该角色本轮确实在回避某个话题时才写。只描述「拒说什么」，禁止把秘密本体写进来。 */
  refusesToSay: Type.Optional(Type.String({ minLength: 1 })),
});

export const SUGGESTED_ACTION_SCHEMA = Type.Object({
  submitText: Type.String({ minLength: 1 }),
});

/** 重要在场 NPC 本轮不主动行动的结构化理由（枚举）。 */
export const NPC_OMISSION_REASON_CODES = [
  "unconscious",
  "watching-silently",
  "blocked-by-threat",
  "not-relevant",
] as const;

/**
 * 重要在场 NPC 的“本轮静置”声明（binding：渲染器不得把该 NPC 演成主动 beat）。
 * playerSafeNote 只描述玩家可感知的表象，禁止写入秘密本体（走 secret 防火墙）。
 */
export const NPC_OMISSION_SCHEMA = Type.Object({
  actorId: Type.String({ minLength: 1 }),
  reasonCode: stringEnumSchema(NPC_OMISSION_REASON_CODES),
  playerSafeNote: Type.String({ minLength: 1 }),
});

/**
 * binding：NPC 牵头时，这个人本轮对眼前的事做出的决定。由谁牵头见
 * engine/core/scene/scene-lead.ts，校验见 packet-validation.ts。
 */
export const LEAD_DECISION_SCHEMA = Type.Object({
  actorId: Type.String({ minLength: 1 }),
  decision: Type.String({ minLength: 1 }),
});

export const RENDER_DIRECTION_PACKET_SCHEMA = Type.Object({
  needsRender: Type.Literal(true),
  /** 结算后的玩家行动认定（binding） */
  playerAction: Type.String({ minLength: 1 }),
  /** 已结算机械事实，每条必须在正文落地（binding） */
  resolvedChanges: Type.Array(Type.String({ minLength: 1 }), { minItems: 1 }),
  npcStances: Type.Array(NPC_STANCE_SCHEMA),
  /**
   * binding：重要在场 NPC 本轮不主动行动时的静置声明。可选，只在需要点明
   * “此人本轮不行动”时使用（例如昏迷、被制住）。
   */
  npcOmissions: Type.Optional(Type.Array(NPC_OMISSION_SCHEMA)),
  /** NPC 牵头时必填；主角牵头时没有。 */
  leadDecision: Type.Optional(LEAD_DECISION_SCHEMA),
  /** 建议落点意象（free） */
  sensoryAnchors: Type.Array(Type.String({ minLength: 1 })),
  /** 结尾必须落在自然接续点（binding） */
  endWindow: Type.String({ minLength: 1 }),
  eventWeight: stringEnumSchema(EVENT_WEIGHTS),
  /** 渲染所需 canon 预填；渲染器不得超出它编造原作设定 */
  canonFacts: Type.Array(Type.String({ minLength: 1 })),
  /** UI 层候选行动，不进入正文；宿主可把 submitText 作为真正 user message 发出 */
  suggestedActions: Type.Optional(
    Type.Array(SUGGESTED_ACTION_SCHEMA, { minItems: 1, maxItems: 4 }),
  ),
});
export type RenderDirectionPacket = Static<typeof RENDER_DIRECTION_PACKET_SCHEMA>;

export const DIRECT_REPLY_PACKET_SCHEMA = Type.Object({
  needsRender: Type.Literal(false),
  /** meta/OOC 轮直接回复玩家的内容，不经渲染器 */
  directReply: Type.String({ minLength: 1 }),
});
export type DirectReplyPacket = Static<typeof DIRECT_REPLY_PACKET_SCHEMA>;

export type DirectionPacket = RenderDirectionPacket | DirectReplyPacket;

const RENDER_PACKET_VALIDATOR = Compile(RENDER_DIRECTION_PACKET_SCHEMA);
const DIRECT_REPLY_VALIDATOR = Compile(DIRECT_REPLY_PACKET_SCHEMA);

/** 模型常用空串表示“没有回避的话题”；与省略同义。 */
function dropBlankRefusals(stances: unknown): unknown {
  if (!Array.isArray(stances)) {
    return stances;
  }
  return stances.map((stance: unknown) => {
    if (!isRecord(stance) || stance["refusesToSay"] !== "") {
      return stance;
    }
    const { refusesToSay: _blank, ...rest } = stance;
    return rest;
  });
}

export function parseDirectionPacket(value: unknown, fieldName: string): DirectionPacket {
  const trimmed = trimStringsDeep(value);
  if (!isRecord(trimmed)) {
    throw new Error(`${fieldName} 必须是对象。`);
  }
  const needsRender = trimmed["needsRender"];
  if (typeof needsRender !== "boolean") {
    throw new Error(`非法 ${fieldName}.needsRender: 必须是布尔值（true=渲染轮，false=直答轮）。`);
  }
  return needsRender
    ? // 没有 NPC 主动行动的回合可以整个省略 npcStances。
      parseTypeBoxValue(
        { ...trimmed, npcStances: dropBlankRefusals(trimmed["npcStances"] ?? []) },
        fieldName,
        RENDER_PACKET_VALIDATOR,
      )
    : parseTypeBoxValue(trimmed, fieldName, DIRECT_REPLY_VALIDATOR);
}
