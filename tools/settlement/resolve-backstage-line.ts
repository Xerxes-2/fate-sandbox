import type { BackstageResolutionInput } from "../../engine/core/backstage/backstage-obligation.ts";
import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";

import { settleOldestBackstageObligation } from "../../engine/core/backstage/backstage-obligation.ts";
import {
  clearBackstageLine,
  selectBackstageLineToDecline,
} from "../../engine/core/backstage/backstage-runs.ts";
import { getBackstageResults } from "../../engine/core/state/state-store.ts";
import { assertOneOfString } from "../../engine/core/utils/string-enum.ts";
import { assertNonEmptyString, isRecord } from "../../engine/core/utils/typebox-validation.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

const RESOLUTION_OUTCOMES = ["no-change", "blocked"] as const;
const RESOLUTION_REASON_CODES = [
  "advanced-recently",
  "no-line-in-window",
  "actors-on-scene",
  "beat-forbids-backstage",
  "blocked-by-canon",
] as const;

export function resolveBackstageLineTool(params: unknown): ToolResult {
  const input = parseInput(params);
  return runDomainEventTool({
    execute: (draft) => {
      const lineId = selectBackstageLineToDecline(draft, getBackstageResults(), input.lineId);
      if (lineId !== undefined) {
        clearBackstageLine(draft, lineId);
      }
      const settled = settleOldestBackstageObligation(draft, input);
      if (settled === undefined && lineId === undefined) {
        throw new Error("当前没有后台义务或待审查候选，无需 resolve_backstage_line。");
      }
      return { settled, lineId };
    },
    details: ({ settled, lineId }) => ({
      ...(settled === undefined ? {} : { obligationId: settled.id }),
      ...(lineId === undefined ? {} : { lineId }),
    }),
    message: ({ settled, lineId }) =>
      [
        ...(lineId === undefined ? [] : [`后台线 ${lineId} 的候选未采用。`]),
        ...(settled === undefined
          ? []
          : [`后台世界推进义务已完成（${input.outcome}）：${settled.summary}`]),
        `- ${input.reasonCode}：${input.note}`,
      ].join("\n"),
  });
}

function parseInput(params: unknown): BackstageResolutionInput & { lineId?: string } {
  if (!isRecord(params)) {
    throw new Error("resolve_backstage_line 参数必须是对象。");
  }
  const outcome = assertOneOfString(params["outcome"], RESOLUTION_OUTCOMES, "outcome", {
    style: "must-be",
  });
  const reasonCode = assertOneOfString(
    params["reasonCode"],
    RESOLUTION_REASON_CODES,
    "reasonCode",
    {
      style: "must-be",
    },
  );
  const note = assertNonEmptyString(params["note"], "note");
  const lineId = params["lineId"];
  return {
    outcome,
    reasonCode,
    note,
    ...(lineId === undefined ? {} : { lineId: assertNonEmptyString(lineId, "lineId") }),
  };
}

export const resolveBackstageLineToolDefinition: FateToolDefinition = {
  name: "resolve_backstage_line",
  description:
    "关闭一条后台义务，或不采用已送达的后台候选。仅用于经审查确认后台无可落地推进的情形。\n\n" +
    "【使用边界】\n" +
    "- 审查后台账本里的候选后判定 no-change（确无新进展）或 blocked（被设定/beat 阻断）；多条候选时用 lineId 指明\n" +
    "- 导演仍在运行且没有候选时会被拒绝；此时本轮可以照常结算\n" +
    "- 有真实后台进展时不要用本工具，用 adopt_backstage_candidate 或 record_offscreen_event\n\n" +
    "禁区：\n" +
    "- 导演失败或未启动时伪造处理结果\n" +
    "- 用它替代落地真实事件",
  parameters: Type.Object({
    outcome: Type.String({ description: "no-change / blocked" }),
    reasonCode: Type.String({
      description:
        "advanced-recently / no-line-in-window / actors-on-scene / beat-forbids-backstage / blocked-by-canon",
    }),
    note: Type.String({ description: "窄结构化理由说明，一句话" }),
    lineId: Type.Optional(Type.String({ description: "有多条候选待审查时，不采用的那条" })),
  }),
  execute: async (params) => resolveBackstageLineTool(params),
};
