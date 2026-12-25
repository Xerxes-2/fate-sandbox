import type { FateToolDefinition } from "../runtime/tool-definition.ts";

import { Type } from "typebox";

import { collectUnrevealedSecretStrings } from "../../engine/audit/lint-rules.ts";
import {
  describeOffscreenLeaks,
  findOffscreenLeaks,
  guardedPhrases,
} from "../../engine/core/backstage/offscreen-knowledge.ts";
import {
  stringEnumSchema,
  stringEnumSchema as omissionReasonSchema,
} from "../../engine/core/state/state-enum-schemas.ts";
import { getState } from "../../engine/core/state/state-store.ts";
import { packetStrings, scanDirectionPacket } from "../../engine/render/packet-firewall.ts";
import {
  type DirectionPacket,
  EVENT_WEIGHTS,
  NPC_OMISSION_REASON_CODES,
  parseDirectionPacket,
} from "../../engine/render/packet-schema.ts";
import {
  buildPacketValidationContext,
  validateRenderDirectionPacket,
} from "../../engine/render/packet-validation.ts";
import { SUBMIT_DIRECTION_PACKET_TOOL } from "../../engine/session-chronology/session-chronology.ts";
import { textResult, type ToolResult } from "../runtime/tool-result.ts";

/**
 * 双 pass 收尾工具：验证 direction packet、过 secret 防火墙，terminate 结束
 * 结算循环；渲染由宿主的 RenderTask 接手。本工具不改 state。
 */
export function submitDirectionPacketTool(params: unknown): ToolResult & { terminate: true } {
  const packet = parseDirectionPacket(params, "direction packet");
  const state = getState();
  if (packet.needsRender) {
    validateRenderDirectionPacket(packet, buildPacketValidationContext(state));
  }
  const verdict = scanDirectionPacket(packet, collectUnrevealedSecretStrings(state.secrets));
  if (verdict.kind === "blocked") {
    const paths = verdict.findings
      .map((finding) => `${finding.path}（泄漏「${finding.secret}」）`)
      .join("、");
    throw new Error(
      `direction packet 被 secret 防火墙拦截：${paths}。` +
        "渲染器不得接触未揭示秘密；请改写这些字段，只描述玩家可感知的表象，或先用 reveal_secret 正式揭示。",
    );
  }
  const guarded = guardedPhrases(state);
  const leaks = [...packetStrings(packet)].flatMap(([path, text]) =>
    findOffscreenLeaks([text], guarded).map((leak) => ({
      path,
      leak,
    })),
  );
  if (leaks.length > 0) {
    throw new Error(
      `direction packet 被知情边界拦截，字段 ${leaks.map(({ path }) => path).join("、")}：` +
        describeOffscreenLeaks(leaks.map(({ leak }) => leak)),
    );
  }
  return { ...textResult(formatAccepted(packet), { packet }), terminate: true };
}

function formatAccepted(packet: DirectionPacket): string {
  if (!packet.needsRender) {
    return "direction packet 已接收（直答轮）：directReply 将原样回复玩家。";
  }
  const suggestedActionCount = packet.suggestedActions?.length ?? 0;
  return [
    "direction packet 已接收并通过 secret 防火墙，本轮结算结束。",
    `binding 事实 ${packet.resolvedChanges.length} 条 / NPC 立场 ${packet.npcStances.length} 条 / UI 候选 ${suggestedActionCount} 条 / 篇幅 ${packet.eventWeight}。`,
    "渲染器将接手产出玩家可见正文。",
  ].join("\n");
}

export const submitDirectionPacketToolDefinition: FateToolDefinition = {
  name: SUBMIT_DIRECTION_PACKET_TOOL,
  description:
    "提交本轮 direction packet 并结束结算；每轮最终只能有一次成功提交，校验失败后修正重试。\n\n" +
    "使用边界：全部领域工具结算完成后调用；meta/OOC 轮用 needsRender=false + directReply 直接作答。\n" +
    "禁区：调用前后输出叙事正文、泄露未揭示真名/隐藏宝具名、替代领域工具落账，或把 UI 候选行动写进 suggestedActions 以外的位置。",
  parameters: Type.Object({
    needsRender: Type.Boolean({
      description: "true=叙事轮（渲染器产出正文）；false=meta/OOC 直答轮",
    }),
    playerAction: Type.Optional(
      Type.String({ description: "binding：结算后认定并主动演出的玩家意图（叙事轮必填）" }),
    ),
    resolvedChanges: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "binding：本轮全部已结算机械事实，每条一句话；漏写=玩家看不到（叙事轮必填，至少 1 条）",
      }),
    ),
    npcStances: Type.Optional(
      Type.Array(
        Type.Object({
          actorId: Type.String({ description: "在场 NPC 的 actor id；必须已存在于 public actors" }),
          stance: Type.String({ description: "行为基调" }),
          wants: Type.String({ description: "本轮驱动其主动行为的欲望" }),
          move: Type.String({
            description:
              "binding：本轮该 NPC 为追求 wants 而主动说出/做出的一个具体行为（一句台词/一个要求/一个肢体动作），不是对玩家或环境的被动反应",
          }),
          refusesToSay: Type.Optional(
            Type.String({
              description: "仅当此人本轮确实在回避某个话题时才写；只描述拒说什么，严禁写入秘密本体",
            }),
          ),
        }),
        { description: "player-safe：本轮真正有所行动的在场 NPC；没有就省略" },
      ),
    ),
    npcOmissions: Type.Optional(
      Type.Array(
        Type.Object({
          actorId: Type.String({
            description: "被静置的在场 NPC 的 actor id；必须已存在且在 scene.presentActorIds",
          }),
          reasonCode: omissionReasonSchema(NPC_OMISSION_REASON_CODES),
          playerSafeNote: Type.String({
            description:
              "该 NPC 本轮不主动行动的玩家可感知表象（如『站在门口沉默旁观』）；严禁写入秘密本体",
          }),
        }),
        {
          description:
            "可选，binding：需要向渲染器点明某个在场 NPC 本轮不行动时才写（例如昏迷、被制住）",
        },
      ),
    ),
    leadDecision: Type.Optional(
      Type.Object(
        {
          actorId: Type.String({ description: "牵头人的 actor id，照抄 GM 简报" }),
          decision: Type.String({
            description: "此人定下并且主角看得到、听得到的决定，写成陈述句，不能是问句",
          }),
        },
        { description: "binding：GM 简报写明由 NPC 牵头时必填；由主角牵头时省略" },
      ),
    ),
    sensoryAnchors: Type.Optional(
      Type.Array(Type.String(), { description: "free：3-5 条建议落点意象，渲染器可取舍" }),
    ),
    endWindow: Type.Optional(
      Type.String({
        description:
          "binding：停笔处摆在主角面前的一件事（叙事轮必填），平静的场面可以停在平静处；不得写候选行动、二选一或编号菜单",
      }),
    ),
    eventWeight: Type.Optional(stringEnumSchema(EVENT_WEIGHTS)),
    suggestedActions: Type.Optional(
      Type.Array(
        Type.Object({
          submitText: Type.String({
            description:
              "作为真正 user message 发送并完整显示给玩家的自然玩家输入；不得压缩、不得写机械编号文本",
          }),
        }),
        {
          minItems: 1,
          maxItems: 4,
          description:
            "可选：玩家下一步候选行动。只给 UI 使用，不进入正文；候选显示 submitText 全文，禁止压缩",
        },
      ),
    ),
    canonFacts: Type.Optional(
      Type.Array(Type.String(), {
        description:
          "渲染所需的原作事实；渲染器不提供 lookup。叙事轮必填，可为空数组；缺少必要事实会产生未经核对的原作内容。",
      }),
    ),
    directReply: Type.Optional(
      Type.String({ description: "直答轮的回复内容（needsRender=false 时必填）" }),
    ),
  }),
  execute: async (params) => submitDirectionPacketTool(params),
};
