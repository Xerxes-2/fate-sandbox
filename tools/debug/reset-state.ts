import type { FateToolDefinition } from "../runtime/tool-definition.ts";

import { Type } from "typebox";

import { resetState } from "../../engine/core/state/state-store.ts";
import { assertNonEmptyString, isRecord } from "../../engine/core/utils/typebox-validation.ts";
import { textResult, type ToolResult } from "../runtime/tool-result.ts";

export function resetStateTool(params: unknown): ToolResult {
  const reason = assertNonEmptyString(isRecord(params) ? params["reason"] : undefined, "reason");
  resetState();
  const details: Record<string, unknown> = { reason };
  return textResult(`状态已重置：${reason}`, details);
}

export const resetStateToolDefinition: FateToolDefinition = {
  name: "reset_state",
  description: "【调试工具】重置为初始状态。必须写明 reason。",
  parameters: Type.Object({ reason: Type.String() }),
  execute: async (params) => resetStateTool(params),
};
