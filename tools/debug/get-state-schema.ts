import type { FateToolDefinition } from "../runtime/tool-definition.ts";

import { Type } from "typebox";

import { textResult, type ToolResult } from "../runtime/tool-result.ts";

export function getStateSchemaTool(): ToolResult {
  const schema = {
    root: "GameState { meta, public, secrets }",
    publicAggregates: [
      "campaign",
      "clock",
      "scene",
      "actors",
      "trackedItems",
      "economy",
      "memory",
      "turnLog",
    ],
    secretBoundary: "普通工具只读写 public；secrets 仅供 private/reveal/debug 路径使用。",
    regularTools: [
      "get_status",
      "commit_turn",
      "record_memory",
      "upsert_actor",
      "update_actor_condition",
      "update_economy",
      "update_servant_form",
      "reveal_secret",
      "private_resolve",
    ],
    debugOnly: ["get_state_schema", "override_locked_fact", "reset_state"],
    forbidden: "常规玩法禁止 raw JSON Patch；必须使用领域事件工具。",
  };
  return textResult(JSON.stringify(schema, null, 2));
}

export const getStateSchemaToolDefinition: FateToolDefinition = {
  name: "get_state_schema",
  description: "【调试工具】查看当前状态聚合根。",
  parameters: Type.Object({}),
  execute: async () => getStateSchemaTool(),
};
