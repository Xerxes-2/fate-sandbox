/**
 * run_parallel_line 领域工具（ADR 0005 / 0009）。
 *
 * GM 只给 lineId + elapsedMinutes + 可选偏好；engine 装配隔离的 director prompt，
 * 宿主把它作为后台任务启动，不阻塞本回合。结果验收后自动出现在后台账本，
 * GM 审查后用 record_offscreen_event 落地，或用 resolve_backstage_line 不采用。
 */

import type { FateToolContext, FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";

import { buildBackstageDirectorPrompt } from "../../engine/core/backstage/backstage-director-prompt.ts";
import {
  assertBackstageLineIdle,
  recordBackstageRun,
} from "../../engine/core/backstage/backstage-runs.ts";
import { type AssembleParallelLineInput } from "../../engine/core/backstage/parallel-line-assembler.ts";
import { getBackstageResults, getState } from "../../engine/core/state/state-store.ts";
import { isRecord } from "../../engine/core/utils/typebox-validation.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

export async function runParallelLineTool(
  params: unknown,
  { backstage }: Pick<FateToolContext, "backstage">,
): Promise<ToolResult> {
  const input = parseToolInput(params);
  assertBackstageLineIdle(getState(), getBackstageResults(), input.lineId);
  const directorPrompt = buildBackstageDirectorPrompt(getState(), input);
  const runId = await backstage.start(directorPrompt, input.lineId);
  return runDomainEventTool({
    execute: (draft) => {
      recordBackstageRun(draft, { runId, lineId: input.lineId });
      return { runId, lineId: input.lineId };
    },
    details: (run) => run,
    message: () =>
      [
        `后台导演已启动（line ${input.lineId}），不阻塞本回合：照常完成本轮结算。`,
        "候选完成后会自动出现在后台账本，届时审查并落地或不采用。启动本身不算完成义务。",
      ].join("\n"),
  });
}

function parseToolInput(params: unknown): AssembleParallelLineInput {
  if (!isRecord(params)) {
    throw new Error("run_parallel_line 参数必须是对象。");
  }
  const lineId = requireString(params["lineId"], "lineId");
  return {
    lineId,
    elapsedMinutes: requireElapsedMinutes(params["elapsedMinutes"]),
    currentArc: optionalString(params["currentArc"]),
    currentBeat: optionalString(params["currentBeat"]),
    preferredPressureType: optionalString(params["preferredPressureType"]),
    excludedActorIds: optionalStringArray(params["excludedActorIds"]),
    excludedPressureTypes: optionalStringArray(params["excludedPressureTypes"]),
    majorBeatEnd: optionalBoolean(params["majorBeatEnd"]),
    arcTransition: optionalBoolean(params["arcTransition"]),
    additionalKnownFacts: optionalStringArray(params["additionalKnownFacts"]),
    additionalPrivateFacts: optionalStringArray(params["additionalPrivateFacts"]),
    allowedScope: optionalStringArray(params["allowedScope"]),
    forbiddenEscalations: optionalStringArray(params["forbiddenEscalations"]),
    previousLineState: optionalString(params["previousLineState"]),
    playerSideSummary: optionalString(params["playerSideSummary"]),
  };
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${field} 必须是非空字符串。`);
  }
  return value.trim();
}

function requireElapsedMinutes(value: unknown): number {
  const minutes = Number(value);
  if (value === null || value === "" || !Number.isInteger(minutes) || minutes < 0) {
    throw new Error("elapsedMinutes 必须是不小于 0 的整数。");
  }
  return minutes;
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function optionalStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter(
    (entry): entry is string => typeof entry === "string" && entry.trim().length > 0,
  );
}

function optionalBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  return undefined;
}

export const runParallelLineToolDefinition: FateToolDefinition = {
  name: "run_parallel_line",
  description:
    "启动一条异步后台线。GM 提供 lineId、elapsedMinutes 和可选偏好；引擎装配 director prompt 并启动后台导演，不阻塞当前回合。\n\n" +
    "使用边界：\n" +
    "- settlement/tool-policy.md 要求推进后台世界线时调用\n" +
    "- 启动后本轮照常结算；候选完成并通过验收后自动出现在后台账本\n" +
    "- 采用候选用 record_offscreen_event 落地；不采用用 resolve_backstage_line 说明原因\n" +
    "- 引擎负责启动，无需编写 ParallelLineInput\n\n" +
    "禁区：\n" +
    "- 绕过 engine 装配手写完整 ParallelLineInput / director prompt\n" +
    "- 把 privateFacts / privateSummary 原样写进玩家可见正文",
  parameters: Type.Object({
    lineId: Type.String({ description: "后台线标识，如 caster-ryudou、lancer-church" }),
    elapsedMinutes: Type.Integer({
      description: "本回合接下来还会推进多少分钟；commit_turn 已提交则填 0。绝对时刻由引擎计算",
    }),
    currentArc: Type.Optional(
      Type.String({ description: "可选覆盖当前 arc；省略则从 storyWindow 推断" }),
    ),
    currentBeat: Type.Optional(
      Type.String({ description: "可选覆盖当前 beat；省略则从 storyWindow 推断" }),
    ),
    preferredPressureType: Type.Optional(
      Type.String({ description: "偏好压力类型；省略则由子代理自选" }),
    ),
    excludedActorIds: Type.Optional(Type.Array(Type.String(), { description: "硬排除 actor ids" })),
    excludedPressureTypes: Type.Optional(
      Type.Array(Type.String(), { description: "硬排除压力类型" }),
    ),
    majorBeatEnd: Type.Optional(Type.Boolean({ description: "本轮是否 beat 结束" })),
    arcTransition: Type.Optional(Type.Boolean({ description: "本轮是否 arc 转换" })),
    additionalKnownFacts: Type.Optional(
      Type.Array(Type.String(), { description: "追加 knownFacts" }),
    ),
    additionalPrivateFacts: Type.Optional(
      Type.Array(Type.String(), { description: "追加 privateFacts" }),
    ),
    allowedScope: Type.Optional(Type.Array(Type.String(), { description: "允许范围" })),
    forbiddenEscalations: Type.Optional(
      Type.Array(Type.String(), { description: "追加禁区（叠加 storyWindow）" }),
    ),
    previousLineState: Type.Optional(
      Type.String({ description: "覆盖 engine 自动拼的上一次线状态" }),
    ),
    playerSideSummary: Type.Optional(
      Type.String({ description: "覆盖 engine 自动拼的玩家侧摘要" }),
    ),
  }),
  execute: runParallelLineTool,
};
