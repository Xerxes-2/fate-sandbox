import type { AssistantMessage, Message, Models } from "@earendil-works/pi-ai";
import type { JsonObject, Storage } from "@earendil-works/pi-durable";

import type { CanonWiki } from "../engine/world-data/wiki-page.ts";

import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import { MemoryStorage } from "@earendil-works/pi-durable/storage/memory";

import { BACKSTAGE_DIRECTOR_PERSONA } from "../engine/core/backstage/backstage-director-persona.ts";
import { endsWithSettlementContract } from "../engine/prompt-assembly/injection.ts";
import { SUBMIT_DIRECTION_PACKET_TOOL } from "../engine/session-chronology/session-chronology.ts";
import { createOfflineWiki } from "../tools/runtime/tool-context.test-helper.ts";
import { Game, type ThinkingPlan } from "./game.ts";

// 状态仓在 node --test 下会提供默认槽，让引擎单测不必绑定作用域。宿主测试要的正是
// 真实行为：作用域外访问 Game State 必须失败。
delete process.env["NODE_TEST_CONTEXT"];
// 上一行也会打开 API 追踪；测试不得改写玩家的 runtime/debug。
process.env["FATE_DEBUG_API"] = "0";

export type FauxPass = "settlement" | "render" | "digest" | "director" | "setup";

type FauxStep =
  | AssistantMessage
  | ((
      messages: readonly Message[],
      signal: AbortSignal | undefined,
    ) => AssistantMessage | Promise<AssistantMessage>);

export interface FauxModels {
  models: Models;
  /** 按 pass 排队的脚本化回答；队列空时渲染与摘要给默认文本，其余报错。 */
  script: Record<FauxPass, FauxStep[]>;
  requests: Array<{
    pass: FauxPass;
    messages: readonly Message[];
    tools: readonly string[];
    model: string;
    temperature: number | undefined;
    reasoning: string | undefined;
  }>;
}

export const FAUX_MODEL = { provider: "faux", modelId: "faux-1" };
export const FAUX_PROSE_MODEL = "faux-prose";
export const SECRET_TRUE_NAME = "阿尔托莉雅";
export const LONG_PROSE = "雨水沿着街灯往下淌，你握紧伞柄，听见身后的脚步声停在三步之外。".repeat(
  20,
);

export function createFauxModels(options: { tokensPerSecond?: number } = {}): FauxModels {
  const faux = fauxProvider({
    provider: FAUX_MODEL.provider,
    models: [FAUX_MODEL.modelId, FAUX_PROSE_MODEL].map((id) => ({
      id,
      contextWindow: 200_000,
      reasoning: true,
      input: id === FAUX_PROSE_MODEL ? ["text"] : ["text", "image"],
    })),
    ...options,
  });
  const script: FauxModels["script"] = {
    settlement: [],
    render: [],
    digest: [],
    director: [],
    setup: [],
  };
  const requests: FauxModels["requests"] = [];
  faux.setResponses(
    Array.from({ length: 500 }, () => (context, streamOptions, _state, model) => {
      const messages = context.messages;
      const pass = classify(messages);
      requests.push({
        pass,
        messages,
        model: model.id,
        temperature: streamOptions?.temperature,
        reasoning: streamOptions?.reasoning,
        tools: messages.flatMap((message) =>
          message.role === "system" ? (message.toolsAdded ?? []).map((tool) => tool.name) : [],
        ),
      });
      const step = script[pass].shift();
      if (step === undefined) {
        if (pass === "render") return fauxAssistantMessage(LONG_PROSE);
        if (pass === "digest") return fauxAssistantMessage("雨夜里，你停下了脚步。");
        throw new Error(`faux ${pass} 没有脚本化回答`);
      }
      return typeof step === "function" ? step(messages, streamOptions?.signal) : step;
    }),
  );
  const models = createModels();
  models.setProvider(faux.provider);
  return { models, script, requests };
}

export async function openFauxGame(
  faux: FauxModels,
  storage: Storage = new MemoryStorage(),
  options: { debugTools?: boolean; wiki?: CanonWiki; thinking?: ThinkingPlan } = {},
): Promise<{ game: Game; warnings: string[] }> {
  const warnings: string[] = [];
  const game = await Game.open({
    id: "test",
    title: "测试局",
    storage,
    models: faux.models,
    wiki: options.wiki ?? createOfflineWiki(),
    model: FAUX_MODEL,
    thinking: options.thinking ?? { opening: "off", play: "off" },
    debugTools: options.debugTools ?? false,
    warn: (message) => warnings.push(message),
  });
  return { game, warnings };
}

export function callTool(name: string, args: JsonObject): AssistantMessage {
  return fauxAssistantMessage([fauxToolCall(name, args)], { stopReason: "toolUse" });
}

export function submitPacket(overrides: JsonObject = {}): AssistantMessage {
  return callTool(SUBMIT_DIRECTION_PACKET_TOOL, {
    needsRender: true,
    playerAction: "停下脚步",
    resolvedChanges: ["你停在街灯下"],
    npcStances: [],
    sensoryAnchors: ["雨声"],
    endWindow: "身后的脚步声停在三步之外。",
    eventWeight: "light",
    canonFacts: [],
    suggestedActions: [{ submitText: "回头" }],
    ...overrides,
  });
}

/** 真名未公开的从者主角开局。 */
export function initializeServant(): AssistantMessage {
  return callTool("initialize_new_game", {
    kind: "servant-protagonist",
    campaign: { presetId: "fsf_2008_snowfield" },
    protagonist: {
      actorId: "servant-saber",
      internalName: "Saber",
      publicIdentity: "刚现界且真名未公开的 Saber",
      apparentAge: "青年",
      outfit: { label: "战斗礼装", details: "灵基投影出的轻甲。" },
      demeanor: "谨慎观察召唤现场。",
      className: "Saber",
      trueNameDisplay: "Saber",
      trueNameStatus: "hidden",
      parameters: {
        strength: "B",
        endurance: "C",
        agility: "B",
        mana: "C",
        luck: "C",
        noblePhantasm: "A",
      },
      classSkills: [{ name: "对魔力", rank: "C", summary: "抵抗低阶魔术。" }],
      personalSkills: [],
      noblePhantasms: [],
      contractStatus: "masterless",
      manaSupply: "starved",
      currentOrder: "确认召唤现场",
    },
    hiddenTrueName: { value: SECRET_TRUE_NAME, revealConditions: ["剧情内证据"] },
    presence: { presentActorIds: ["servant-saber"] },
    reason: "测试开局",
  });
}

export function spendTime(minutes: number): AssistantMessage {
  return callTool("commit_turn", {
    time: {
      kind: "travel",
      location: { region: "雪原市", site: "中央区", detail: "街角", boundary: "normal" },
      elapsedMinutes: minutes,
      reason: "测试推进时间",
    },
    events: [],
  });
}

function classify(messages: readonly Message[]): FauxPass {
  if (endsWithSettlementContract(messages)) return "settlement";
  const text = JSON.stringify(messages);
  const contains = (needle: string): boolean => text.includes(JSON.stringify(needle).slice(1, -1));
  if (contains(BACKSTAGE_DIRECTOR_PERSONA)) return "director";
  if (contains("# 开局助手")) return "setup";
  return contains("你是叙事存档员") ? "digest" : "render";
}
