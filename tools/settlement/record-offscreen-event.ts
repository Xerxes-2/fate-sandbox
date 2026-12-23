import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";

import {
  resetBackstagePressure,
  settleOldestBackstageObligation,
} from "../../engine/core/backstage/backstage-obligation.ts";
import { clearBackstageLine } from "../../engine/core/backstage/backstage-runs.ts";
import { parseRecordOffscreenEventInput } from "../../engine/core/backstage/offscreen-event-schema.ts";
import {
  offscreenTimeRange,
  recordOffscreenEvent,
} from "../../engine/core/backstage/offscreen-event.ts";
import { isRecord } from "../../engine/core/utils/typebox-validation.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

export function recordOffscreenEventTool(params: unknown): ToolResult {
  return runDomainEventTool({
    execute: (draft) => {
      assertNotPlayerKnown(params);
      const event = parseRecordOffscreenEventInput(params, "record_offscreen_event 参数");
      const result = recordOffscreenEvent(draft, {
        ...event,
        timeRange: offscreenTimeRange(draft, event.lineId),
      });
      // 后台进展落地：完成最旧一条未处理义务（若有），并打断 no-cost 连击。
      settleOldestBackstageObligation(draft, {
        outcome: "landed",
        reasonCode: "candidate-landed",
        note: event.summary,
      });
      // 该 line 已有定论：对应的运行（含仍在跑的）不再需要审查。
      clearBackstageLine(draft, event.lineId);
      resetBackstagePressure(draft);
      return { result };
    },
    details: ({ result }) => ({ result }),
    message: ({ result }) =>
      [
        `幕后事件已记录：${result.eventId}`,
        ...result.facts.map(
          (fact) =>
            `- ${fact.id}｜知情：${fact.knownBy.join("、")}｜${fact.text}｜拦截短语：${fact.markers.join("、") || "(无)"}`,
        ),
        ...(result.publicMarkers.length === 0
          ? []
          : [`这些短语早已公开，不再拦截：${result.publicMarkers.join("、")}`]),
        "主角不知道以上内容。commit_turn 的威胁、目标、记忆和 packet 的每个字段都会给玩家看到，只写主角此刻能看到、听到或被告知的表象。主角或其他 NPC 得知时用 disclose_offscreen_fact。",
      ].join("\n"),
  });
}

/** player-known 有专属指引（改用 record_memory），必须先于 schema 枚举报错。 */
function assertNotPlayerKnown(params: unknown): void {
  if (isRecord(params) && params["visibility"] === "player-known") {
    throw new Error("record_offscreen_event 禁止写入 player-known；请改用 record_memory。");
  }
}

export const recordOffscreenEventToolDefinition: FateToolDefinition = {
  name: "record_offscreen_event",
  description:
    "写入玩家不可见或仅预示的幕后事件；用于平行线 subagent 候选落地。\n\n" +
    "【使用边界】\n" +
    "- 平行线 subagent 返回的 offscreen/secret 事件要成为 canonical secret state\n" +
    "- NPC 阵营在视野外侦察/准备/转移/调结界/传令\n" +
    "- 保存 future hooks 但暂不入 public memory\n\n" +
    "禁区：\n" +
    "- 写入 player-known（公开事实用 record_memory 或对应 update 工具）\n" +
    "- 把 privateSummary 原样展示给玩家\n" +
    "- 越过剧情窗口或违反 forbiddenEscalations",
  parameters: Type.Object({
    lineId: Type.String(),
    actorIds: Type.Array(Type.String()),
    hiddenNames: Type.Array(Type.String(), {
      description: "本次事件里主角还不知道姓名的人物；没有就填空数组",
    }),
    visibility: Type.String({ description: "允许: secret / foreshadowed" }),
    summary: Type.String(),
    facts: Type.Array(
      Type.Object({
        text: Type.String({ description: "一条主角不知道的事实" }),
        knownBy: Type.Array(Type.String(), { description: "知情的 actor id；不能包含主角" }),
        markers: Type.Array(Type.String(), {
          description:
            "1-3 个短语，取最短的核心名词，2-6 字，如「帆布包」而不是「烧焦一角的帆布包」；主角不知情时玩家看得到的文本里出现就会被拦截。不要用主角现场可能看到的常见词",
        }),
      }),
    ),
    futureHooks: Type.Array(Type.String()),
    createdFrom: Type.String({ description: "允许: parallel-line-subagent / gm / debug" }),
    pressureType: Type.String({
      description:
        "canonical 后台压力类型，取自 run_parallel_line 返回的 activePressurePalette 里某个 slot 的 pressureType（如 servant-autonomy / church-supervision）",
    }),
    pressureSlotId: Type.Optional(
      Type.String({
        description: "可选：对应 pressure palette slot 的 id（如 fsn-night-servant-scouting）",
      }),
    ),
  }),
  execute: async (params) => recordOffscreenEventTool(params),
};
