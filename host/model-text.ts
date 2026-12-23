import type {
  AssistantMessage,
  Message,
  Model,
  Models,
  ThinkingLevel,
  UserMessage,
} from "@earendil-works/pi-ai";
import type { Agent, ModelRef } from "@earendil-works/pi-durable";

/** 模型失败以 `stopReason` 返回而不是抛出；这里统一成异常。 */
export function assistantText(message: AssistantMessage): string {
  if (message.stopReason === "error" || message.stopReason === "aborted") {
    throw new Error(message.errorMessage ?? `模型请求 ${message.stopReason}`);
  }
  return message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
}

export function textMessage(text: string): UserMessage {
  return { role: "user", content: [{ type: "text", text }], timestamp: 0 };
}

export function requireModel(models: Models, reference: ModelRef | undefined): Model<string> {
  if (reference === undefined) {
    throw new Error("本局没有选择模型。");
  }
  const model = models.getModel(reference.provider, reference.modelId);
  if (model === undefined) {
    throw new Error(`模型不可用：${reference.provider}/${reference.modelId}`);
  }
  return model;
}

export function agentReasoning(agent: Pick<Agent, "thinkingLevel">): ThinkingLevel | undefined {
  return agent.thinkingLevel === "off" ? undefined : agent.thinkingLevel;
}

/** 历史伪装成模型旧产出，因此 assistant 位需要补齐元数据。 */
export function modelMessage(
  message: { role: "user" | "assistant"; text: string },
  model: Model<string>,
): Message {
  if (message.role === "user") {
    return textMessage(message.text);
  }
  const assistant: AssistantMessage = {
    role: "assistant",
    content: [{ type: "text", text: message.text }],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: 0,
  };
  return assistant;
}
