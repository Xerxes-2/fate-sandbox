import { isRecord } from "../core/utils/typebox-validation.ts";

/**
 * 去掉结算器在工具调用旁边漏写的正文。玩家看到的是渲染器的版本；这段草稿留在当前
 * 回合的工作集里，结算器后续的调用会把它当成既定事实，与正文分叉。
 *
 * 只处理带工具调用的 assistant 消息；没有东西要去掉时返回 undefined。
 */
export function stripLeakedSettlementProse<T>(message: T): T | undefined {
  if (!isRecord(message) || message["role"] !== "assistant") {
    return undefined;
  }
  const content = message["content"];
  if (!Array.isArray(content)) {
    return undefined;
  }
  const hasToolCall = content.some((part) => isPartOfType(part, "toolCall"));
  if (!hasToolCall) {
    return undefined;
  }
  const hasText = content.some((part) => isPartOfType(part, "text"));
  if (!hasText) {
    return undefined;
  }
  const kept = content.filter((part) => !isPartOfType(part, "text"));
  return { ...message, content: kept };
}

function isPartOfType(part: unknown, type: string): boolean {
  return isRecord(part) && part["type"] === type;
}
