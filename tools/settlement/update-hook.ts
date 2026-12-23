import type { HookState, State } from "../../engine/core/state/state.ts";
import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import {
  formatScheduledEvent,
  postponeScheduledEvent,
  resolveScheduledEvent,
  scheduleEvent,
} from "../../engine/core/backstage/scheduled-event.ts";
import {
  MAX_ACTIVE_HOOKS,
  escalateHook,
  openHook,
  parkHook,
  payHook,
  retireHook,
  surfaceHook,
} from "../../engine/core/memory/hooks.ts";
import {
  assertNonEmptyString,
  isRecord,
  parseTypeBoxValue,
} from "../../engine/core/utils/typebox-validation.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

const UPDATE_HOOK_KINDS = [
  "open",
  "surface",
  "park",
  "escalate",
  "pay",
  "retire",
  "schedule",
  "resolve-due",
  "postpone-due",
] as const;

export function updateHookTool(params: unknown): ToolResult {
  return runDomainEventTool({
    execute: (draft) => executeUpdateHook(draft, params),
    details: (message) => ({ message }),
    message: (message) => message,
  });
}

function executeUpdateHook(draft: State, params: unknown): string {
  if (!isRecord(params)) {
    throw new Error("update_hook 参数必须是对象。");
  }
  const kind = assertNonEmptyString(params["kind"], "kind");
  switch (kind) {
    case "open": {
      const input = parseTypeBoxValue(params, "open 参数", OPEN_VALIDATOR);
      const hook = openHook(draft, input.label);
      return `已登记：${formatHookLine(hook)}`;
    }
    case "surface": {
      const input = parseTypeBoxValue(params, "surface 参数", SURFACE_VALIDATOR);
      const hook = surfaceHook(draft, input.hookId, input.novelty);
      return `有了进展（正文里要体现）：${formatHookLine(hook)}`;
    }
    case "park": {
      const input = parseTypeBoxValue(params, "park 参数", PARK_VALIDATOR);
      const hook = parkHook(draft, input.hookId, input.reason);
      return `已搁置：${formatHookLine(hook)}。有实际变化时再提。`;
    }
    case "escalate": {
      const input = parseTypeBoxValue(params, "escalate 参数", ESCALATE_VALIDATOR);
      const hook = escalateHook(draft, input.hookId, input.novelty);
      return `变得更要紧：${formatHookLine(hook)}。正文与状态里要看得出来。`;
    }
    case "pay": {
      const input = parseTypeBoxValue(params, "pay 参数", PAY_VALIDATOR);
      const hook = payHook(draft, input.hookId, input.payoff);
      return `已了结（终态）：${formatHookLine(hook)}`;
    }
    case "retire": {
      const input = parseTypeBoxValue(params, "retire 参数", RETIRE_VALIDATOR);
      const hook = retireHook(draft, input.hookId, input.reason);
      return `不再跟踪（终态）：${formatHookLine(hook)}`;
    }
    case "schedule": {
      const input = parseTypeBoxValue(params, "schedule 参数", SCHEDULE_VALIDATOR);
      const event = scheduleEvent(draft, input.dueInMinutes, input.summary);
      return `幕后定时事件已登记，到期会提醒：${formatScheduledEvent(draft, event)}`;
    }
    case "resolve-due": {
      const input = parseTypeBoxValue(params, "resolve-due 参数", RESOLVE_DUE_VALIDATOR);
      const event = resolveScheduledEvent(draft, input.eventId, input.outcome);
      return `幕后定时事件已处理并移除：${event.id}。结果已记入幕后日志。`;
    }
    case "postpone-due": {
      const input = parseTypeBoxValue(params, "postpone-due 参数", POSTPONE_DUE_VALIDATOR);
      const event = postponeScheduledEvent(draft, input.eventId, input.dueInMinutes, input.reason);
      return `幕后定时事件已延后：${formatScheduledEvent(draft, event)}`;
    }
    default:
      throw new Error(`不支持的 kind: ${kind}。允许: ${UPDATE_HOOK_KINDS.join(" / ")}。`);
  }
}

function formatHookLine(hook: HookState): string {
  return `${hook.id}｜${hook.label}（${hook.status}，出现 ${hook.surfaceCount} 次）`;
}

const OPEN_SCHEMA = Type.Object({
  kind: Type.Literal("open"),
  label: Type.String({ minLength: 1 }),
});
const SURFACE_SCHEMA = Type.Object({
  kind: Type.Literal("surface"),
  hookId: Type.String({ minLength: 1 }),
  novelty: Type.String({ minLength: 1 }),
});
const PARK_SCHEMA = Type.Object({
  kind: Type.Literal("park"),
  hookId: Type.String({ minLength: 1 }),
  reason: Type.String({ minLength: 1 }),
});
const ESCALATE_SCHEMA = Type.Object({
  kind: Type.Literal("escalate"),
  hookId: Type.String({ minLength: 1 }),
  novelty: Type.String({ minLength: 1 }),
});
const PAY_SCHEMA = Type.Object({
  kind: Type.Literal("pay"),
  hookId: Type.String({ minLength: 1 }),
  payoff: Type.String({ minLength: 1 }),
});
const RETIRE_SCHEMA = Type.Object({
  kind: Type.Literal("retire"),
  hookId: Type.String({ minLength: 1 }),
  reason: Type.String({ minLength: 1 }),
});
const SCHEDULE_SCHEMA = Type.Object({
  kind: Type.Literal("schedule"),
  dueInMinutes: Type.Integer({ minimum: 1 }),
  summary: Type.String({ minLength: 1 }),
});
const RESOLVE_DUE_SCHEMA = Type.Object({
  kind: Type.Literal("resolve-due"),
  eventId: Type.String({ minLength: 1 }),
  outcome: Type.String({ minLength: 1 }),
});
const POSTPONE_DUE_SCHEMA = Type.Object({
  kind: Type.Literal("postpone-due"),
  eventId: Type.String({ minLength: 1 }),
  dueInMinutes: Type.Integer({ minimum: 1 }),
  reason: Type.String({ minLength: 1 }),
});

const OPEN_VALIDATOR = Compile(OPEN_SCHEMA);
const SURFACE_VALIDATOR = Compile(SURFACE_SCHEMA);
const PARK_VALIDATOR = Compile(PARK_SCHEMA);
const ESCALATE_VALIDATOR = Compile(ESCALATE_SCHEMA);
const PAY_VALIDATOR = Compile(PAY_SCHEMA);
const RETIRE_VALIDATOR = Compile(RETIRE_SCHEMA);
const SCHEDULE_VALIDATOR = Compile(SCHEDULE_SCHEMA);
const RESOLVE_DUE_VALIDATOR = Compile(RESOLVE_DUE_SCHEMA);
const POSTPONE_DUE_VALIDATOR = Compile(POSTPONE_DUE_SCHEMA);

export const updateHookToolDefinition: FateToolDefinition = {
  name: "update_hook",
  description:
    `未了的事：约好的见面、欠下的人情、没吵完的架、没弄清的问题，都算。登记后不会被忘掉（active/parked/paid/escalated/retired）。active+escalated 同时最多 ${MAX_ACTIVE_HOOKS} 条。内容玩家看得到；定时事件只有 GM 看得到。\n\n` +
    "【使用边界】\n" +
    "- 出现了之后还会回来的事：open；没有就不用登记\n" +
    "- 这件事有了实际进展：surface，novelty 必填；只是还没了结不用动\n" +
    "- 玩家明确无视/绕开：park\n" +
    "- 事情变得更要紧：escalate，novelty 必填\n" +
    "- 了结了：pay\n" +
    "- 不会再有下文：retire\n" +
    "- 幕后约好了稍后会发生的事（增援抵达、仪式完成、期限届满）：schedule，到期会提醒\n" +
    "- 收到到期提醒：已经发生用 resolve-due，有理由延后用 postpone-due\n\n" +
    "禁区：\n" +
    "- 为了吊胃口而登记\n" +
    "- 用空泛 novelty 维持存在感\n" +
    "- 名额满时硬开新的\n" +
    "- 把幕后定时事件写进 label 或 novelty",
  parameters: Type.Object({
    kind: Type.String({ description: UPDATE_HOOK_KINDS.join(" / ") }),
    label: Type.Optional(Type.String({ description: "open 必填：是什么事，直接写明" })),
    hookId: Type.Optional(Type.String({ description: "surface/park/escalate/pay/retire 必填" })),
    novelty: Type.Optional(Type.String({ description: "surface/escalate 必填：新状态" })),
    payoff: Type.Optional(Type.String({ description: "pay 必填：兑现内容" })),
    reason: Type.Optional(Type.String({ description: "park/retire/postpone-due 必填" })),
    summary: Type.Optional(Type.String({ description: "schedule 必填：到时会发生什么" })),
    dueInMinutes: Type.Optional(
      Type.Integer({ description: "schedule/postpone-due 必填：从现在起多少分钟后，时刻由引擎算" }),
    ),
    eventId: Type.Optional(Type.String({ description: "resolve-due/postpone-due 必填" })),
    outcome: Type.Optional(Type.String({ description: "resolve-due 必填：实际结果" })),
  }),
  execute: async (params) => updateHookTool(params),
};
