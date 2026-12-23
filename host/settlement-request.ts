import type {
  AssistantMessageEventStream,
  Message,
  Model,
  Models,
  ToolResultMessage,
} from "@earendil-works/pi-ai";

import type { StateSlot } from "../engine/core/state/state-store.ts";

import { runWithStateSlot } from "../engine/core/state/state-store.ts";
import { dumpPassA } from "../engine/debug/api-trace.ts";
import {
  buildSettlementSystemPrompt,
  endsWithSettlementContract,
  injectGmPromptMessages,
} from "../engine/prompt-assembly/injection.ts";
import {
  buildSettlementHistory,
  type PastTurn,
} from "../engine/prompt-assembly/settlement-history.ts";
import {
  formatCompletedSkillInvocation,
  parseSkillInvocation,
} from "../engine/prompt-assembly/skill-invocation.ts";
import { stripLeakedSettlementProse } from "../engine/render/settlement-prose-firewall.ts";
import { deliveredNarrativeTurns } from "../engine/session-chronology/session-chronology.ts";
import { RETAINED_RESULT_TOOLS } from "../tools/registry.ts";
import { type PlayerTurn, settledTurns } from "./branch.ts";
import { modelMessage } from "./model-text.ts";

export interface SettlementRequestInput {
  /** durable 物化的本次请求；只取 system 声明和当前回合。 */
  messages: readonly Message[];
  turns: readonly PlayerTurn[];
  model: Model<string>;
  slot: StateSlot;
  hasInitializedState: boolean;
  historyBudgetChars: number;
}

/**
 * 装配一次结算请求（Pass A）：旧回合来自回合记录，当前回合原样保留，GM prompt 与
 * state 投影按槽位注入，上一轮正文只作为物理连续性锚出现。
 */
export function buildSettlementRequest(input: SettlementRequestInput): Message[] {
  const currentStart = input.messages.findLastIndex((message) => message.role === "user");
  const previous = input.turns.slice(0, -1);
  const history = buildSettlementHistory(
    pastTurns(previous, input.hasInitializedState),
    input.historyBudgetChars,
  );
  const messages: Message[] = [
    // 工具表可能在会话中途变更，所以保留全部 system 声明而不只是第一条。
    ...input.messages.slice(0, currentStart).filter((message) => message.role === "system"),
    ...history.messages.map((message) => modelMessage(message, input.model)),
    ...input.messages
      .slice(currentStart)
      .map((message) => stripLeakedSettlementProse(message) ?? message),
  ];
  const injected = runWithStateSlot(input.slot, () =>
    injectGmPromptMessages<Message>(messages, {
      hasInitializedState: input.hasInitializedState,
      lastRenderedProse: deliveredNarrativeTurns(settledTurns(previous)).at(-1)?.prose,
      foldedHistory: history.summary,
    }),
  );
  dumpPassA(buildSettlementSystemPrompt(), injected);
  return injected;
}

function pastTurns(turns: readonly PlayerTurn[], hasInitializedState: boolean): PastTurn[] {
  const retained = latestRetainedResults(turns);
  return turns.map((turn) => {
    const skill = parseSkillInvocation(turn.inputText);
    return {
      // 开局还没落地时，开局规则全文必须继续可见。
      inputText:
        skill === undefined || !hasInitializedState
          ? turn.inputText
          : formatCompletedSkillInvocation(skill),
      ...(turn.settlement === undefined ? {} : { settled: turn.settlement.turn }),
      retainedResults: retained.get(turn) ?? [],
    };
  });
}

function latestRetainedResults(
  turns: readonly PlayerTurn[],
): ReadonlyMap<PlayerTurn, readonly string[]> {
  const latest = new Map<string, { turn: PlayerTurn; result: ToolResultMessage }>();
  for (const turn of turns) {
    for (const entry of turn.entries) {
      const message = entry.model?.[0];
      if (
        message?.role === "toolResult" &&
        !message.isError &&
        RETAINED_RESULT_TOOLS.has(message.toolName)
      ) {
        latest.set(message.toolName, { turn, result: message });
      }
    }
  }
  const byTurn = new Map<PlayerTurn, string[]>();
  for (const [toolName, { turn, result }] of latest) {
    const text = result.content.flatMap((part) => (part.type === "text" ? [part.text] : []));
    byTurn.set(turn, [
      ...(byTurn.get(turn) ?? []),
      [`[最近一次 ${toolName} 结果]`, ...text].join("\n"),
    ]);
  }
  return byTurn;
}

/**
 * durable 的 `beforeRequest` hook 抛错时只会被报告，原始请求照样发出——那等于让
 * 模型在没有铁则、没有 state 投影的上下文里改账。Harness 只能拿到这层包装，
 * 未经完整注入的请求在模型出口被拒绝。
 */
export function guardSettlementModels(models: Models): Models {
  const streamSimple: Models["streamSimple"] = (
    model,
    context,
    options,
  ): AssistantMessageEventStream => {
    if (!endsWithSettlementContract(context.messages)) {
      throw new Error("结算请求缺少 GM 规则注入，已在发送前拦截。");
    }
    return models.streamSimple(model, context, options);
  };
  return new Proxy(models, {
    get(target, key): unknown {
      if (key === "streamSimple") {
        return streamSimple;
      }
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}
