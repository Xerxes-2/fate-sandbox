import type { State } from "../../engine/core/state/state.ts";
import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";

import {
  formatScheduledEvent,
  postponeScheduledEvent,
  resolveScheduledEvent,
  scheduleEvent,
} from "../../engine/core/backstage/scheduled-event.ts";
import {
  closeHook,
  describeHook,
  MAX_OPEN_HOOKS,
  openHook,
  updateHook,
} from "../../engine/core/memory/hooks.ts";
import {
  assertNonEmptyString,
  assertNonNegativeInteger,
  isRecord,
} from "../../engine/core/utils/typebox-validation.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

const UPDATE_HOOK_KINDS = [
  "open",
  "update",
  "close",
  "schedule",
  "resolve-due",
  "postpone-due",
] as const;

export function updateHookTool(params: unknown): ToolResult {
  return runDomainEventTool({
    execute: (draft) => executeUpdateHook(draft, params),
    message: (message) => message,
  });
}

function executeUpdateHook(draft: State, params: unknown): string {
  if (!isRecord(params)) {
    throw new Error("update_hook 参数必须是对象。");
  }
  const text = (field: string): string => assertNonEmptyString(params[field], field);
  const minutes = (): number => assertNonNegativeInteger(params["dueInMinutes"], "dueInMinutes");
  const kind = text("kind");
  switch (kind) {
    case "open": {
      const hook = openHook(draft, text("label"));
      return `已登记：${hook.id}｜${hook.label}`;
    }
    case "update": {
      const hook = updateHook(draft, text("hookId"), text("progress"));
      return `已记下进展（正文里要体现）：${hook.id}｜${describeHook(hook)}`;
    }
    case "close": {
      const hook = closeHook(draft, text("hookId"), text("outcome"));
      return `已了结：${hook.id}｜${describeHook(hook)}`;
    }
    case "schedule": {
      const event = scheduleEvent(draft, minutes(), text("summary"));
      return `幕后定时事件已登记，到期会提醒：${formatScheduledEvent(draft, event)}`;
    }
    case "resolve-due": {
      const event = resolveScheduledEvent(draft, text("eventId"), text("outcome"));
      return `幕后定时事件已处理：${event.id}。结果已记入幕后事件账本。`;
    }
    case "postpone-due": {
      const event = postponeScheduledEvent(draft, text("eventId"), minutes());
      return `幕后定时事件已延后：${formatScheduledEvent(draft, event)}`;
    }
    default:
      throw new Error(`不支持的 kind: ${kind}。允许: ${UPDATE_HOOK_KINDS.join(" / ")}。`);
  }
}

export const updateHookToolDefinition: FateToolDefinition = {
  name: "update_hook",
  description:
    "未了的事：约好的见面、欠下的人情、没吵完的架、没弄清的问题，以及幕后约好稍后发生的事。登记后不会被忘掉。\n\n" +
    "【使用边界】\n" +
    `- open / update / close：玩家看得到，同时最多 ${MAX_OPEN_HOOKS} 件。有实际进展才 update，只是还没了结不用动；了结了或不会再有下文就 close\n` +
    "- schedule：幕后稍后会发生的事（增援抵达、仪式完成、期限届满），只有 GM 看得到，到期会提醒\n" +
    "- 收到到期提醒：已经发生用 resolve-due，延后用 postpone-due\n\n" +
    "禁区：\n" +
    "- 为了吊胃口而登记，或用空泛的进展维持存在感\n" +
    "- 把幕后的事写进 label、progress 或 close 的 outcome",
  parameters: Type.Object({
    kind: Type.String({ description: UPDATE_HOOK_KINDS.join(" / ") }),
    label: Type.Optional(Type.String({ description: "open 必填：是什么事，直接写明" })),
    hookId: Type.Optional(Type.String({ description: "update/close 必填" })),
    progress: Type.Optional(Type.String({ description: "update 必填：有了什么变化" })),
    outcome: Type.Optional(Type.String({ description: "close/resolve-due 必填：结果是什么" })),
    summary: Type.Optional(Type.String({ description: "schedule 必填：到时会发生什么" })),
    dueInMinutes: Type.Optional(
      Type.Integer({ description: "schedule/postpone-due 必填：从现在起多少分钟后，时刻由引擎算" }),
    ),
    eventId: Type.Optional(Type.String({ description: "resolve-due/postpone-due 必填" })),
  }),
  execute: async (params) => updateHookTool(params),
};
