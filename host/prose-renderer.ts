import type { Model, Models } from "@earendil-works/pi-ai";

import type { State } from "../engine/core/state/state.ts";
import type { RenderDirectionPacket } from "../engine/render/packet-schema.ts";
import type { RenderHistory } from "../engine/session-chronology/session-chronology.ts";
import type { ApiTrace } from "./api-trace.ts";
import type { RenderedProse } from "./prose-delivery.ts";

import { formatNpcRenderCards } from "../engine/core/actor/actor-impression.ts";
import { protagonistPronounRule } from "../engine/core/actor/protagonist-gender.ts";
import { concealedIdentityNames } from "../engine/core/secrets/secret-facts.ts";
import { buildRendererSystemPrompt } from "../engine/prompt-assembly/injection.ts";
import {
  buildLintRetryMessages,
  buildRendererMessages,
  lintRenderedProse,
  redactSecrets,
  type RendererMessage,
  type RendererNameEntry,
} from "../engine/render/render-turn.ts";
import {
  hasUnclosedThinking,
  hideThinking,
  stripThinkingResidue,
  THINKING_PREFILL_TEXT,
} from "../engine/render/strip-thinking.ts";
import { modelMessage } from "./model-text.ts";
import { readRenderSettings, type RenderChoice, type RenderSettings } from "./render-settings.ts";

const RENDERER_MAX_TOKENS = 8192;

export interface RenderProgress {
  label: string;
  /** 已遮蔽未揭示秘密的安全预览。 */
  preview: string;
}

export interface RenderPassInput {
  models: Models;
  model: Model<string>;
  choice: RenderChoice;
  history: RenderHistory;
  packet: RenderDirectionPacket;
  state: State;
  digests: ReadonlyMap<string, string>;
  /** 重写时给出；要求模型只换写法、不改事实。 */
  variantKey: string | null;
  sessionId: string;
  signal: AbortSignal;
  trace: ApiTrace;
  onProgress: (progress: RenderProgress) => void;
  warn: (message: string) => void;
}

/** 渲染请求里除 system prompt 以外的全部内容；横评脚本用它复刻生产输入。 */
export function buildRenderRequest(
  input: Pick<RenderPassInput, "history" | "packet" | "state" | "digests">,
): RendererMessage[] {
  return buildRendererMessages(
    input.history,
    input.packet,
    rendererNameEntries(input.state),
    input.digests,
    formatNpcRenderCards(input.state) ?? undefined,
    input.state.public.campaign.premise,
  );
}

/**
 * 双 pass 第二段（Pass B）：把 direction packet 渲染成玩家可见正文。渲染器看不到
 * 结算过程和 secrets；草稿必须过 prose lint，未揭示秘密在返工后仍残留则遮蔽。
 */
export async function renderProse(input: RenderPassInput): Promise<RenderedProse> {
  const settings = readRenderSettings(input.choice, input.warn);
  const secrets = concealedIdentityNames(input.state);
  const systemPrompt = buildRendererSystemPrompt(input.history.mode);
  const baseMessages = buildRenderRequest(input);
  const messages =
    input.variantKey === null ? baseMessages : [...baseMessages, rerollRequest(input.variantKey)];

  const draftProse = (draftMessages: readonly RendererMessage[], label: string): Promise<string> =>
    streamProse(input, settings, systemPrompt, draftMessages, label, secrets);

  let draft = await draftProse(messages, "渲染正文");
  let report = lintRenderedProse(draft, secrets);
  for (let retry = 1; report.findings.length > 0 && retry <= settings.lintRetries; retry++) {
    // oxlint-disable-next-line no-await-in-loop -- 每次返工都依赖上一稿的 lint 结果。
    draft = await draftProse(
      buildLintRetryMessages(messages, draft, report.findings),
      `文风返工 ${retry}/${settings.lintRetries}`,
    );
    report = lintRenderedProse(draft, secrets);
  }

  if (hasUnclosedThinking(draft)) {
    throw new Error("渲染器在返工后仍把思考过程写进正文");
  }
  const lintRuleIds = report.findings.map((finding) => finding.ruleId);
  if (report.leaks.length > 0) {
    input.warn("正文在返工后仍含未揭示秘密，已遮蔽");
    return { text: redactSecrets(draft, secrets), lintRuleIds };
  }
  return { text: draft, lintRuleIds };
}

/**
 * 流式草稿尚未过 lint。除了遮蔽完整命中，还要扣住末尾可能是某个秘密前缀的部分，
 * 否则真名会在补全的那一刻之前逐字露出来。
 */
export function safePreview(draft: string, secrets: readonly string[]): string {
  const redacted = redactSecrets(draft, secrets);
  let held = 0;
  for (const secret of secrets) {
    for (let length = Math.min(secret.length - 1, redacted.length); length > held; length--) {
      if (redacted.endsWith(secret.slice(0, length))) {
        held = length;
      }
    }
  }
  return redacted.slice(0, redacted.length - held);
}

/**
 * Anthropic/Claude 渠道拒绝以 assistant 消息结尾的 prefill。优先查模型名含 claude
 * （覆盖经 OpenRouter 等代理的情况），再用 provider 兜底。Claude 原生 thinking 走
 * 独立通道、不污染正文，本就不需要 prefill。
 */
export function supportsAssistantPrefill(model: { id: string; provider: string }): boolean {
  return !model.id.toLowerCase().includes("claude") && model.provider !== "anthropic";
}

async function streamProse(
  input: RenderPassInput,
  settings: RenderSettings,
  systemPrompt: string,
  messages: readonly RendererMessage[],
  label: string,
  secrets: readonly string[],
): Promise<string> {
  input.trace.render(systemPrompt, messages, label);
  const requestMessages = supportsAssistantPrefill(input.model)
    ? [...messages, { role: "assistant" as const, text: THINKING_PREFILL_TEXT }]
    : messages;
  const events = input.models.stream(
    input.model,
    {
      systemPrompt,
      messages: requestMessages.map((message) => modelMessage(message, input.model)),
    },
    {
      signal: input.signal,
      maxTokens: RENDERER_MAX_TOKENS,
      temperature: settings.temperature,
      sessionId: `${input.sessionId}:render`,
      cacheRetention: settings.cacheRetention,
    },
  );
  let draft = "";
  input.onProgress({ label, preview: "" });
  for await (const event of events) {
    if (event.type === "text_delta") {
      draft += event.delta;
      input.onProgress({ label, preview: safePreview(hideThinking(draft), secrets) });
    } else if (event.type === "error") {
      throw new Error(event.error.errorMessage ?? "渲染请求失败");
    }
  }
  const text = stripThinkingResidue(draft);
  if (text === "") {
    throw new Error("渲染器返回了空正文");
  }
  return text;
}

function rerollRequest(variantKey: string): RendererMessage {
  return {
    role: "user",
    text: [
      "# Reroll Request",
      "",
      "Rewrite this same turn from scratch. Preserve every binding fact in the Direction Packet exactly: no new outcomes, time jumps, secret reveals, injuries, items, money changes, or relationship changes.",
      "Change only the visible prose surface: pacing, sentence shape, sensory focus, blocking, and dialogue texture.",
      `Variant key: ${variantKey}`,
    ].join("\n"),
  };
}

/** 每个具名 actor 都绑定 renderName，防止渲染器重新音译。 */
function rendererNameEntries(state: State): RendererNameEntry[] {
  return Object.values(state.public.actors).map((actor) => ({
    actorId: actor.id,
    renderName: actor.presentation.renderName,
    ...(actor.id === state.public.protagonistActorId
      ? { note: `主角；${protagonistPronounRule(state.public)}` }
      : {}),
  }));
}
