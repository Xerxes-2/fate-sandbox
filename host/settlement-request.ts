import type { AssistantMessageEventStream, Message, Model, Models } from "@earendil-works/pi-ai";

import type { OpeningSheet } from "../engine/core/campaign/opening-sheet.ts";
import type { StateSlot } from "../engine/core/state/state-store.ts";

import { runWithStateSlot } from "../engine/core/state/state-store.ts";
import { dumpPassA } from "../engine/debug/api-trace.ts";
import {
  buildSettlementSystemPrompt,
  injectSettlementContext,
  isCompleteSettlementRequest,
} from "../engine/prompt-assembly/injection.ts";
import { openingRules } from "../engine/prompt-assembly/opening-request.ts";
import {
  buildSettlementHistory,
  type PastTurn,
} from "../engine/prompt-assembly/settlement-history.ts";
import { isSettlementReminder } from "../engine/prompt-assembly/settlement-reminder.ts";
import { stripLeakedSettlementProse } from "../engine/render/settlement-prose-firewall.ts";
import { deliveredNarrativeTurns } from "../engine/session-chronology/session-chronology.ts";
import { type PlayerTurn, settledTurns } from "./branch.ts";
import { modelMessage } from "./model-text.ts";

export interface SettlementRequestInput {
  /** durable 物化的本次请求；只取 system 声明和当前回合。 */
  messages: readonly Message[];
  turns: readonly PlayerTurn[];
  model: Model<string>;
  slot: StateSlot;
  hasInitializedState: boolean;
  /** 这条分支定稿的开局表；不是从表单开局时缺省。 */
  openingSheet: OpeningSheet | undefined;
  historyBudgetChars: number;
}

/**
 * 装配一次结算请求（Pass A）：旧回合来自回合记录，当前回合原样保留，state 投影
 * 与收尾提醒放在末尾，上一轮正文只作为物理连续性锚出现。
 */
export function buildSettlementRequest(input: SettlementRequestInput): Message[] {
  const currentStart = input.messages.findLastIndex(
    (message) => message.role === "user" && !isSettlementReminder(message),
  );
  const previous = input.turns.slice(0, -1);
  const history = buildSettlementHistory(previous.map(pastTurn), input.historyBudgetChars);
  const messages: Message[] = [
    // 工具表可能在会话中途变更，所以保留全部 system 声明而不只是第一条。
    ...input.messages.slice(0, currentStart).filter((message) => message.role === "system"),
    ...history.messages.map((message) => modelMessage(message, input.model)),
    ...input.messages
      .slice(currentStart)
      .map((message) => stripLeakedSettlementProse(message) ?? message),
  ];
  const injected = runWithStateSlot(input.slot, () =>
    injectSettlementContext<Message>(messages, {
      hasInitializedState: input.hasInitializedState,
      lastRenderedProse: deliveredNarrativeTurns(settledTurns(previous)).at(-1)?.prose,
      foldedHistory: history.summary,
      openingRules: pendingOpeningRules(input),
    }),
  );
  dumpPassA(buildSettlementSystemPrompt(), injected);
  return injected;
}

function pastTurn(turn: PlayerTurn): PastTurn {
  return {
    inputText: turn.playerInput,
    ...(turn.settlement === undefined ? {} : { settled: turn.settlement.turn }),
  };
}

/** 开局规则只在第一轮有用；第一轮没能建好 state 时，要一直带到建好为止。 */
function pendingOpeningRules(input: SettlementRequestInput): string | undefined {
  const pending = input.turns.length === 1 || !input.hasInitializedState;
  return input.openingSheet === undefined || !pending
    ? undefined
    : openingRules(input.openingSheet);
}

/**
 * durable 的 prompt section 和 `beforeRequest` hook 抛错时只会被报告，请求照样发出——那等于让
 * 模型在没有铁则、没有 state 投影的上下文里改账。Harness 只能拿到这层包装，
 * 未经完整注入的请求在模型出口被拒绝。
 */
export function guardSettlementModels(models: Models): Models {
  const streamSimple: Models["streamSimple"] = (
    model,
    context,
    options,
  ): AssistantMessageEventStream => {
    if (!isCompleteSettlementRequest(context.messages)) {
      throw new Error("结算请求缺少 GM 规则或本轮材料，已在发送前拦截。");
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
