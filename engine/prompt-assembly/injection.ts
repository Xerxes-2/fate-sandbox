import type { RendererMode } from "../session-chronology/session-chronology.ts";

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { formatPresenceImpressionCards } from "../core/actor/actor-impression.ts";
import { buildBackstageGmBrief } from "../core/backstage/backstage-brief.ts";
import { buildGmBrief } from "../core/state/public-projection.ts";
import { getBackstageResults, getPublicState, getState } from "../core/state/state-store.ts";
import { isRecord } from "../core/utils/typebox-validation.ts";
import {
  loadPromptPreset,
  type PromptPass,
  type PromptPreset,
  type PromptPresetModule,
  type PromptSlot,
} from "./preset.ts";
import { isSettlementReminder } from "./settlement-reminder.ts";
import { formatSkillCatalog, loadSkills } from "./skill-library.ts";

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

function loadPassPreset(pass: PromptPass): PromptPreset {
  return loadPromptPreset(PROJECT_ROOT, pass);
}

interface PromptModule {
  id: string;
  slot: PromptSlot;
  priority: number;
  header: string;
  body: string;
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(__dirname, "..", "..");

export function buildSettlementSystemPrompt(): string {
  return [
    readPromptFile("prompts/settlement/system.md").trim(),
    `<skills>\n${formatSkillCatalog(loadSkills())}\n</skills>`,
  ].join("\n\n");
}

/** 结算器（Pass A）主循环注入：只装 settlement/both 模块，零 style/render 模块。 */
export function injectGmPromptMessages<TMessage>(
  messages: ReadonlyArray<TMessage>,
  context: SettlementPromptContext,
): Array<TMessage | TextMessage> {
  // 开头的 system 消息声明了 prompt 与工具表，必须留在最前。
  const headLength = messages.findIndex((message) => !isMessageWithRole(message, "system"));
  const head = messages.slice(0, headLength);
  const conversation = messages.slice(headLength);
  if (!hasUserMessage(conversation)) {
    throw new Error("结算请求没有玩家输入，无法注入 GM prompt。");
  }

  return [
    ...head,
    ...buildSlotMessages("pre-history", context.hasInitializedState),
    ...(context.foldedHistory === undefined ? [] : [buildTextMessage(context.foldedHistory)]),
    ...insertProseContinuityBeforeLastUserMessage(conversation, context.lastRenderedProse),
    ...buildSlotMessages("pre-response", context.hasInitializedState),
    ...buildSlotMessages("final-contract", context.hasInitializedState),
  ];
}

/**
 * 请求是否以完整的 final-contract 收尾。宿主用它在模型出口处拒绝任何未经注入的
 * 结算请求：注入失败时宁可不发，也不让模型在没有规则与防火墙约束的上下文里结算。
 */
export function endsWithSettlementContract(messages: ReadonlyArray<unknown>): boolean {
  const contract = buildSlotMessages("final-contract", true);
  const tail = messages.slice(-contract.length);
  return (
    contract.length > 0 &&
    contract.every((message, index) => {
      const actual = tail[index];
      return (
        isRecord(actual) && JSON.stringify(actual["content"]) === JSON.stringify(message.content)
      );
    })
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
 * 渲染器（Pass B）洁净室 system prompt：render/system.md（角色 + packet 契约）
 * + 全部 render/both 模块，按 slot 顺序与 priority 拼接。首篇额外注入 opening protocol；
 * continuation 不携带开篇语义。零工具 schema、零机械规则。
 */
export function buildRendererSystemPrompt(mode: RendererMode): string {
  const sections = [readPromptFile("prompts/render/system.md").trim()];
  for (const slot of ["pre-history", "pre-response", "final-contract"] as const) {
    if (slot === "final-contract" && mode === "opening") {
      const openingProtocol = readPromptFile("prompts/render/opening-protocol.md").trim();
      sections.push(`<opening_protocol>\n${openingProtocol}\n</opening_protocol>`);
    }
    for (const module of promptModulesForSlot(slot, "render", true)) {
      sections.push(`<${module.header}>\n${module.body.trim()}\n</${module.header}>`);
    }
  }
  return sections.join("\n\n");
}

function resolvePromptModule(module: PromptPresetModule): PromptModule {
  return {
    id: module.id,
    slot: module.slot,
    priority: module.priority,
    header: module.header,
    body: resolvePromptModuleBody(module),
  };
}

function resolvePromptModuleBody(module: PromptPresetModule): string {
  if (module.source.kind === "file") {
    return readPromptFile(module.source.path);
  }
  if (module.source.name === "presence-impressions") {
    return buildPresenceImpressionsText();
  }
  if (module.source.name === "backstage-ledger") {
    return buildBackstageLedgerText();
  }
  return buildStatePressureText();
}

/** 玩家在 `prompts/user/` 放了同名文件时用玩家的。 */
export function readPromptFile(path: string): string {
  return readFileSync(resolvePromptFilePath(path), "utf-8");
}

function resolvePromptFilePath(path: string): string {
  const userPath = path.replace(/^prompts\//u, "prompts/user/");
  const absoluteUserPath = join(PROJECT_ROOT, userPath);
  if (userPath !== path && existsSync(absoluteUserPath)) {
    return absoluteUserPath;
  }
  return join(PROJECT_ROOT, path);
}

function buildSlotMessages(slot: PromptSlot, hasInitializedState: boolean): TextMessage[] {
  return promptModulesForSlot(slot, "settlement", hasInitializedState).map(
    buildPromptModuleMessage,
  );
}

function promptModulesForSlot(
  slot: PromptSlot,
  pass: PromptPass,
  includeRuntimeSources: boolean,
): PromptModule[] {
  // 先按槽位筛再求值：runtime 模块要读 Game State，无关槽位不该触发它。
  return loadPassPreset(pass)
    .modules.filter(
      (module) =>
        module.enabled &&
        module.slot === slot &&
        (includeRuntimeSources || module.source.kind !== "runtime"),
    )
    .map(resolvePromptModule)
    .filter((module) => module.body.length > 0)
    .toSorted(comparePromptModules);
}

function comparePromptModules(left: PromptModule, right: PromptModule): number {
  if (left.priority !== right.priority) {
    return left.priority - right.priority;
  }
  return left.id.localeCompare(right.id);
}

function buildPromptModuleMessage(module: PromptModule): TextMessage {
  return buildInjectedUserMessage(module.header, module.body);
}

function hasUserMessage(messages: ReadonlyArray<unknown>): boolean {
  return messages.some((message) => isMessageWithRole(message, "user"));
}

function buildInjectedUserMessage(header: string, body: string): TextMessage {
  return buildTextMessage(`<${header}>\n${body}\n</${header}>`);
}

function buildTextMessage(text: string): TextMessage {
  return { role: "user", content: [{ type: "text", text }], timestamp: 0 };
}

function buildPresenceImpressionsText(): string {
  try {
    const state = getState();
    const text = formatPresenceImpressionCards(state);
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
  } catch {
    return "印象卡注入失败；可能尚未初始化状态。";
  }
}

/**
 * GM-only 后台账本常驻投影（secret 层，只走结算器 Pass A preset）。
 * 渲染器 preset 不含 runtime:backstage-ledger 模块，物理上不可达。勿接入 public-projection。
 */
function buildBackstageLedgerText(): string {
  try {
    return [
      "后台平行线账本（仅 GM 可见的决策参考；含隐藏信息，绝不得渲染给玩家、不得泄入正文）：",
      "",
      buildBackstageGmBrief(getState(), getBackstageResults()),
      "",
      "这是决策前的只读概览；具体账以工具返回值为准。有候选待审查时，先决定落地或不采用，再起新线。",
    ].join("\n");
  } catch {
    return "后台账本注入失败；可能尚未初始化状态。";
  }
}

function buildStatePressureText(): string {
  return [
    "当前机械状态简报由 public state 派生，只读参考，工具返回值优先。",
    "",
    buildGmBrief(getPublicState()),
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
