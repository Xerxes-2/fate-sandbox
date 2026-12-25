import type { RecallMemoryResult } from "../../engine/core/memory/memory-recall.ts";
import type { TimeZoneId } from "../../engine/core/state/state.ts";
import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { recallMemory } from "../../engine/core/memory/memory-recall.ts";
import { getState } from "../../engine/core/state/state-store.ts";
import { formatHumanTime } from "../../engine/core/utils/date-time.ts";
import { parseTypeBoxValue, trimStringsDeep } from "../../engine/core/utils/typebox-validation.ts";
import { textResult } from "../runtime/tool-result.ts";

const DEFAULT_LIMIT = 8;

const RECALL_MEMORY_SCHEMA = Type.Object({
  keywords: Type.Optional(
    Type.Array(Type.String({ minLength: 1 }), { description: "命中任何一个即可" }),
  ),
  actorId: Type.Optional(Type.String({ minLength: 1, description: "只看提到这个人的" })),
  limit: Type.Optional(
    Type.Integer({
      minimum: 1,
      maximum: 20,
      description: `每一类最多几条，默认 ${DEFAULT_LIMIT}，取最近的`,
    }),
  ),
});
const RECALL_MEMORY_VALIDATOR = Compile(RECALL_MEMORY_SCHEMA);

export function recallMemoryTool(params: unknown): ToolResult {
  const input = parseTypeBoxValue(
    trimStringsDeep(params),
    "recall_memory 参数",
    RECALL_MEMORY_VALIDATOR,
  );
  const state = getState();
  const result = recallMemory(state, {
    keywords: input.keywords ?? [],
    actorId: input.actorId,
    limit: input.limit ?? DEFAULT_LIMIT,
  });
  return textResult(formatRecallResult(result, state.public.clock.timezone));
}

function formatRecallResult(
  { facts, events, turns, totalMatches }: RecallMemoryResult,
  timezone: TimeZoneId,
): string {
  if (totalMatches === 0) {
    return "未找到匹配的记忆。";
  }
  const at = (instant: string): string => formatHumanTime(instant, timezone).display;
  return [
    `共 ${totalMatches} 条匹配。`,
    ...section(
      "长期事实",
      facts.map(({ scope, subject, text }) => `[${scope}] ${subject}：${text}`),
    ),
    ...section(
      "事件",
      events.map(({ time, title, summary }) => `${at(time)}｜${title}：${summary}`),
    ),
    ...section(
      "回合摘要",
      turns.map(({ endedAt, summary }) => `${at(endedAt)}｜${summary}`),
    ),
  ].join("\n");
}

function section(title: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : [`【${title}】`, ...lines.map((line) => `- ${line}`)];
}

export const recallMemoryToolDefinition: FateToolDefinition = {
  name: "recall_memory",
  description:
    "查已经记账的旧事：长期事实、事件和每回合摘要。不改状态。\n\n" +
    "- 玩家提到过去的人、地、事，或写某人之前要确认已记录的事实时用\n" +
    "- GM 简报和最近几回合里已有的不用查",
  parameters: RECALL_MEMORY_SCHEMA,
  execute: async (params) => recallMemoryTool(params),
};
