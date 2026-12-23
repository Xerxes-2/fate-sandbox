import type {
  Context as ModelContext,
  Message,
  Model,
  Models,
  ThinkingLevel,
  ToolCall,
  ToolResultMessage,
} from "@earendil-works/pi-ai";

import type { ShowrunnerAuditor } from "../engine/core/showrunner/showrunner-auditor.ts";

import { lookupTool, lookupToolDefinition } from "../tools/lookup/lookup.ts";
import { assistantText, textMessage } from "./model-text.ts";

const AUDIT_TIMEOUT_MS = 5 * 60_000;
const MAX_LOOKUP_ROUNDS = 8;

export interface ShowrunnerModel {
  models: Models;
  model: Model<string>;
  reasoning: ThinkingLevel | undefined;
}

/**
 * 一次性审计循环。上下文里只有 persona 与审计 prompt，唯一工具是 `lookup`：
 * 审计员没有任何路径可以读到对话或改动 canonical state。
 */
export function createShowrunnerAuditor(options: ShowrunnerModel): ShowrunnerAuditor {
  return async (prompt, persona, signal) => {
    const timeout = AbortSignal.timeout(AUDIT_TIMEOUT_MS);
    try {
      const raw = await audit(options, prompt, persona, AbortSignal.any([signal, timeout]));
      return { kind: "answered", raw };
    } catch (error) {
      // 玩家中止或宿主关闭：整个工具调用都该结束，而不是当成审计失败继续结算。
      signal.throwIfAborted();
      return timeout.aborted
        ? { kind: "timeout", timeoutMs: AUDIT_TIMEOUT_MS }
        : { kind: "failed", reason: error instanceof Error ? error.message : String(error) };
    }
  };
}

async function audit(
  { models, model, reasoning }: ShowrunnerModel,
  prompt: string,
  persona: string,
  signal: AbortSignal,
): Promise<string> {
  const messages: Message[] = [textMessage(prompt)];
  const { name, description, parameters } = lookupToolDefinition;
  const context: ModelContext = {
    systemPrompt: persona,
    messages,
    tools: [{ name, description, parameters }],
  };
  for (let round = 0; round < MAX_LOOKUP_ROUNDS; round++) {
    // oxlint-disable-next-line no-await-in-loop -- 每一轮都依赖上一轮的查询结果。
    const answer = await models.completeSimple(model, context, { signal, reasoning });
    const text = assistantText(answer);
    const calls = answer.content.filter((part) => part.type === "toolCall");
    if (calls.length === 0) {
      return text;
    }
    messages.push(answer, ...calls.map(answerLookup));
  }
  throw new Error(`审计员连续 ${MAX_LOOKUP_ROUNDS} 轮查询仍未给出结论。`);
}

function answerLookup(call: ToolCall): ToolResultMessage {
  const base = {
    role: "toolResult",
    toolCallId: call.id,
    toolName: call.name,
    timestamp: 0,
  } as const;
  try {
    if (call.name !== lookupToolDefinition.name) {
      throw new Error(`未知工具：${call.name}`);
    }
    return { ...base, content: lookupTool(call.arguments).content, isError: false };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    return { ...base, content: [{ type: "text", text }], isError: true };
  }
}
