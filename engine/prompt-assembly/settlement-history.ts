import type { SettledTurn } from "../session-chronology/session-chronology.ts";

import {
  buildSettlementCompactionSummary,
  buildTurnCapsules,
} from "../render/settlement-compaction.ts";

const UNSETTLED_NOTE = "[本轮结算没有完成｜机械生成]\n已落账的变化以注入的 state 为准。";

/** 当前输入之前的一个玩家回合。 */
export interface PastTurn {
  /** 结算器应看到的输入文本。 */
  inputText: string;
  /** 缺省表示那一轮没有提交 direction packet。 */
  settled?: SettledTurn;
  /** 需要跨回合保留的工具结果原文。 */
  retainedResults: readonly string[];
}

export interface HistoryMessage {
  role: "user" | "assistant";
  text: string;
}

export interface SettlementHistory {
  /** 被折叠回合的事件索引；没有折叠时缺省。 */
  summary?: string;
  messages: HistoryMessage[];
}

/**
 * 结算侧的旧回合投影（ADR 0008）：每轮只剩玩家输入和一份机械胶囊，不调 LLM。
 *
 * 持久事实全在 state，旧回合的推理、工具参数和回执都不再进入上下文。超出预算时
 * 最旧的回合折进事件索引；截断点只由历史决定，并一次性退到预算的一半，绝大多数
 * 回合前缀逐字节不变。
 */
export function buildSettlementHistory(
  turns: readonly PastTurn[],
  budgetChars: number,
): SettlementHistory {
  const capsules = buildTurnCapsules(turns.flatMap((turn) => turn.settled ?? []));
  const messages = turns.map((turn): HistoryMessage[] => {
    const capsule =
      turn.settled === undefined ? UNSETTLED_NOTE : (capsules.get(turn.settled.turnId) ?? "");
    return [
      { role: "user", text: turn.inputText },
      { role: "assistant", text: [capsule, ...turn.retainedResults].join("\n\n") },
    ];
  });
  const firstKept = firstKeptTurn(
    messages.map((pair) => pair.reduce((size, message) => size + message.text.length, 0)),
    budgetChars,
  );
  const kept = messages.slice(firstKept).flat();
  return firstKept === 0
    ? { messages: kept }
    : {
        summary: buildSettlementCompactionSummary(
          turns.slice(0, firstKept).flatMap((turn) => turn.settled ?? []),
        ),
        messages: kept,
      };
}

function firstKeptTurn(sizes: readonly number[], budget: number): number {
  let first = 0;
  let total = 0;
  sizes.forEach((size, turn) => {
    total += size;
    if (total <= budget) {
      return;
    }
    while (first <= turn && total > budget / 2) {
      total -= sizes[first] ?? 0;
      first += 1;
    }
  });
  return first;
}
