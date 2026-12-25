import type { RendererMode } from "../session-chronology/session-chronology.ts";

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { worldRules } from "../../world-data/world-rules.ts";
import { formatPresenceImpressionCards } from "../core/actor/actor-impression.ts";
import { buildBackstageGmBrief } from "../core/backstage/backstage-brief.ts";
import { buildGmBrief } from "../core/state/public-projection.ts";
import { getBackstageResults, getPublicState, getState } from "../core/state/state-store.ts";
import { isRecord } from "../core/utils/typebox-validation.ts";
import { isSettlementReminder } from "./settlement-reminder.ts";

export interface TextMessage {
  role: "user";
  content: Array<{ type: "text"; text: string }>;
  timestamp: number;
}

export interface SettlementPromptContext {
  hasInitializedState: boolean;
  lastRenderedProse?: string;
  /** 被折叠旧回合的事件索引，见 settlement-history.ts。 */
  foldedHistory?: string;
}

/** 一段固定规则：在 prompt 里以 `header` 为标签包起来。 */
interface RuleFile {
  header: string;
  path: string;
}

/** 数组顺序就是它们在 system prompt 里的顺序。 */
const SETTLEMENT_RULES: readonly RuleFile[] = [
  { header: "settlement_principles", path: "prompts/settlement/principles.md" },
  { header: "world_context", path: "prompts/settlement/world-context.md" },
  { header: "input_guide", path: "prompts/settlement/input-guide.md" },
  { header: "tool_policy", path: "prompts/settlement/tool-policy.md" },
  { header: "hard_rules", path: "prompts/settlement/hard-rules.md" },
  { header: "direction_contract", path: "prompts/settlement/direction-contract.md" },
];

const RENDER_RULES: readonly RuleFile[] = [
  { header: "style_rules", path: "prompts/render/style-rules.md" },
  { header: "render_protocol", path: "prompts/render/protocol.md" },
];
const OPENING_RULE: RuleFile = {
  header: "opening_protocol",
  path: "prompts/render/opening-protocol.md",
};
const OUTPUT_RULE: RuleFile = {
  header: "output_contract",
  path: "prompts/render/output-contract.md",
};

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, "..", "..");

/** 结算器（Pass A）的全部固定规则。随回合变化的材料由 `injectSettlementContext` 注入。 */
export function buildSettlementSystemPrompt(): string {
  return [
    readPromptFile("prompts/settlement/system.md").trim(),
    ...SETTLEMENT_RULES.map(formatRule),
  ].join("\n\n");
}

/** 给结算请求加上本轮的 state 投影与收尾提醒；固定规则不在这里，见 `buildSettlementSystemPrompt`。 */
export function injectSettlementContext<TMessage>(
  messages: ReadonlyArray<TMessage>,
  context: SettlementPromptContext,
): Array<TMessage | TextMessage> {
  // 开头的 system 消息声明了 prompt 与工具表，必须留在最前。
  const headLength = messages.findIndex((message) => !isMessageWithRole(message, "system"));
  const head = messages.slice(0, headLength);
  const conversation = messages.slice(headLength);
  if (!hasUserMessage(conversation)) {
    throw new Error("结算请求没有玩家输入，无法注入本轮材料。");
  }

  return [
    ...head,
    ...(context.foldedHistory === undefined ? [] : [buildTextMessage(context.foldedHistory)]),
    ...insertProseContinuityBeforeLastUserMessage(conversation, context.lastRenderedProse),
    ...(context.hasInitializedState ? buildStateMessages() : []),
    buildFinalCheckMessage(),
  ];
}

/**
 * 请求是否同时带着全部固定规则和本轮注入。宿主用它在模型出口处拒绝残缺的结算请求：
 * 规则渲染失败或注入失败时，durable 只报告错误并照样发送，而模型不能在没有规则与
 * 防火墙约束的上下文里结算。
 */
export function isCompleteSettlementRequest(messages: ReadonlyArray<unknown>): boolean {
  const systemText = JSON.stringify(
    messages.filter((message) => isMessageWithRole(message, "system")),
  );
  const last = messages.at(-1);
  return (
    SETTLEMENT_RULES.every(({ header }) => systemText.includes(`</${header}>`)) &&
    isRecord(last) &&
    JSON.stringify(last["content"]) === JSON.stringify(buildFinalCheckMessage().content)
  );
}

function buildStateMessages(): TextMessage[] {
  return [
    buildInjectedUserMessage("mechanical_state", buildStatePressureText()),
    buildInjectedUserMessage("backstage_ledger", buildBackstageLedgerText()),
    buildInjectedUserMessage("presence_impressions", buildPresenceImpressionsText()),
  ];
}

function buildFinalCheckMessage(): TextMessage {
  return buildInjectedUserMessage(
    "final_check",
    readPromptFile("prompts/settlement/final-check.md").trim(),
  );
}

/**
 * 渲染器（Pass B）最终正文回写：上一轮渲染器产出的叙事作为物理连续性锚
 * 注入结算器上下文。解决的问题：direction packet 只声明意图（"offer to carry"），
 * 渲染器可能将其渲染为已完成动作（"已经抱起来了"），但下一轮结算器
 * 看不到渲染结果，导致物理状态（空间位置、身体接触、队形）跨轮断裂。
 */
function insertProseContinuityBeforeLastUserMessage<TMessage>(
  messages: ReadonlyArray<TMessage>,
  lastRenderedProse: string | undefined,
): Array<TMessage | TextMessage> {
  const continuity = buildProseContinuityMessage(lastRenderedProse);
  if (continuity === undefined) {
    return [...messages];
  }
  const lastUserIndex = findLastUserMessageIndex(messages);
  if (lastUserIndex === -1) {
    return [...messages];
  }
  return [...messages.slice(0, lastUserIndex), continuity, ...messages.slice(lastUserIndex)];
}

function buildProseContinuityMessage(
  lastRenderedProse: string | undefined,
): TextMessage | undefined {
  if (lastRenderedProse === undefined || lastRenderedProse.length === 0) {
    return undefined;
  }
  const body = [
    "只读连续性上下文：本块不是本轮玩家输入，不得回应、确认或据此设置 needsRender=false。",
    "本轮真实玩家输入是 conversation history 中最后一个非注入 user 消息；本块只用于约束该输入的结算。",
    "以下是上一轮渲染器产出的最终正文（玩家实际看到的叙事）。本轮结算必须与这段正文保持物理连续性——人物空间位置、身体接触与搬运状态、队形、持有物姿态等不得在无玩家行动的前提下无故变化。",
    "如果玩家本轮行动导致物理配置变化，在 resolvedChanges 中显式写出变化过程。",
    "",
    lastRenderedProse,
  ].join("\n");
  return buildInjectedUserMessage("prose_continuity", body);
}

function findLastUserMessageIndex(messages: ReadonlyArray<unknown>): number {
  for (let index = messages.length - 1; index >= 0; index--) {
    if (isMessageWithRole(messages[index], "user") && !isSettlementReminder(messages[index])) {
      return index;
    }
  }
  return -1;
}

/**
 * 渲染器（Pass B）洁净室 system prompt：只含角色、渲染规则与输出格式，零工具 schema、
 * 零机械规则。首篇额外带开篇规则；continuation 不携带开篇语义。
 */
export function buildRendererSystemPrompt(mode: RendererMode): string {
  const rules = [...RENDER_RULES, ...(mode === "opening" ? [OPENING_RULE] : []), OUTPUT_RULE];
  return [readPromptFile("prompts/render/system.md").trim(), ...rules.map(formatRule)].join("\n\n");
}

export function readPromptFile(path: string): string {
  return readFileSync(join(PROJECT_ROOT, path), "utf-8");
}

function formatRule(rule: RuleFile): string {
  return wrapInTag(rule.header, readPromptFile(rule.path).trim());
}

function wrapInTag(tag: string, body: string): string {
  return `<${tag}>\n${body}\n</${tag}>`;
}

function hasUserMessage(messages: ReadonlyArray<unknown>): boolean {
  return messages.some((message) => isMessageWithRole(message, "user"));
}

function buildInjectedUserMessage(header: string, body: string): TextMessage {
  return buildTextMessage(wrapInTag(header, body));
}

function buildTextMessage(text: string): TextMessage {
  return { role: "user", content: [{ type: "text", text }], timestamp: 0 };
}

function buildPresenceImpressionsText(): string {
  const text = formatPresenceImpressionCards(getState());
  if (text === null) {
    return "当前场景没有在场 NPC 印象卡。重要 NPC 入场后用 update_npc 建立印象卡。";
  }
  return [
    "当前在场 NPC 印象卡（由 presence 自动路由）：",
    "",
    text,
    "",
    "NPC 台词、行动、情绪必须与印象卡一致。重大变化后用 update_npc 更新。",
    "台词必须复刻「语癖/对话范例」里的用词、断句与语气：一句换个角色说也成立的中性功能台词算失败。宁可说得片面、留白、跳跃，也要是这个角色会说的话。",
  ].join("\n");
}

/** GM-only 后台账本（secret 层）：只进结算请求，勿接入 public-projection 或渲染器。 */
function buildBackstageLedgerText(): string {
  return [
    "后台平行线账本（仅 GM 可见的决策参考；含隐藏信息，绝不得渲染给玩家、不得泄入正文）：",
    "",
    buildBackstageGmBrief(getState(), getBackstageResults()),
    "",
    "这是决策前的只读概览；具体账以工具返回值为准。有候选待审查时，先决定落地或不采用，再起新线。",
  ].join("\n");
}

function buildStatePressureText(): string {
  const publicState = getPublicState();
  const rules = worldRules(publicState.campaign.timeline);
  return [
    "当前机械状态简报由 public state 派生，只读参考，工具返回值优先。",
    "",
    buildGmBrief(publicState),
    ...(rules.length === 0 ? [] : [`这条世界线的规矩：${rules.join("")}`]),
    "",
    "这份简报只用于压住叙事倾向，不能替代工具调用；本轮任何工具返回值都覆盖简报。",
  ].join("\n");
}

function isMessageWithRole(message: unknown, role: string): boolean {
  if (!isRecord(message)) {
    return false;
  }
  return message["role"] === role;
}
