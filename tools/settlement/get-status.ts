import type { FateToolDefinition } from "../runtime/tool-definition.ts";

import { Type } from "typebox";

import { buildGmBrief } from "../../engine/core/state/public-projection.ts";
import { currentStateSlot, getState } from "../../engine/core/state/state-store.ts";
import { textResult, type ToolResult } from "../runtime/tool-result.ts";

const lastStatusRevisionBySlot = new WeakMap<object, string>();

export function getStatusTool(): ToolResult {
  const state = getState();
  const slot = currentStateSlot();
  const revision = statusRevision(state);
  if (lastStatusRevisionBySlot.get(slot) === revision) {
    throw new Error(
      "get_status 已读取当前状态；状态未变化。继续使用上一份简报，或先提交会改变状态的领域事件。",
    );
  }
  lastStatusRevisionBySlot.set(slot, revision);
  return textResult(buildGmBrief(state.public));
}

function statusRevision(state: ReturnType<typeof getState>): string {
  return JSON.stringify({ meta: state.meta, public: state.public });
}

export const getStatusToolDefinition: FateToolDefinition = {
  name: "get_status",
  description:
    "查看玩家可见状态摘要；返回 GM brief 风格读模型，不展示完整 JSON。\n\n" +
    "使用边界：当前回合缺少可用 GM brief/工具结果、玩家询问状态/同行者/资源/剧情账本，或工具失败后一次性同步玩家可见状态。\n" +
    "禁区：状态未变化时重复刷新、凭记忆叙述机械事实，或要求/输出 canonical state JSON。",
  parameters: Type.Object({}),
  execute: async () => getStatusTool(),
};
