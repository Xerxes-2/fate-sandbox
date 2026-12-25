import type { ConversationId, EntryId, JsonObject, Tx } from "@earendil-works/pi-durable";

import type { OpeningChange } from "../engine/core/campaign/opening-edits.ts";
import type { State } from "../engine/core/state/state.ts";
import type { ProseDelivery } from "./prose-delivery.ts";

import { defineDoc, defineEntry } from "@earendil-works/pi-durable";

import { PROSE_CUSTOM_TYPE } from "../engine/session-chronology/session-chronology.ts";
import { assignJson, toJsonObject } from "./json.ts";

/** 攒够这么多增量就存一份完整快照，避免打开存档时重放过长的链。 */
const DELTAS_PER_CHECKPOINT = 50;

type JsonObjectWithScene = JsonObject & { public: JsonObject & { scene: JsonObject } };

/**
 * 每条分支的 Game State。rewindable + asOf：从任一条目分叉，新分支拿到的就是
 * 那一刻的状态，两条分支此后互不影响。`state: null` 表示尚未开局。
 */
export const GameStateDoc = defineDoc<{ state: JsonObject | null }>({
  kind: "fate.game-state",
  version: 2,
  scope: "conversation",
  history: "rewindable",
  fork: "asOf",
  initial: () => ({ state: null }),
  migrate: (value) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 只有 v1 会走到这里，形状由当时的定义保证。
    const { state } = value as { state: JsonObjectWithScene | null };
    return {
      state:
        state === null
          ? null
          : {
              ...state,
              public: { ...state.public, scene: { ...state.public.scene, lead: null } },
            },
    };
  },
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= DELTAS_PER_CHECKPOINT,
});

/** 整局共享：摘要按回合记录的 id 索引，分支之间天然可复用。 */
export const ProseDigestDoc = defineDoc<{ digests: Record<string, string> }>({
  kind: "fate.prose-digests",
  version: 1,
  scope: "session",
  initial: () => ({ digests: {} }),
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= DELTAS_PER_CHECKPOINT,
});

/**
 * 整局共享：已结束的后台导演运行，按 run id 索引。分支只在 state 里记自己启动过
 * 哪些运行，所以回退或分叉后各分支仍能拿到同一份结果。
 */
export const BackstageResultDoc = defineDoc<{ results: Record<string, JsonObject> }>({
  kind: "fate.backstage-results",
  version: 1,
  scope: "session",
  initial: () => ({ results: {} }),
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= DELTAS_PER_CHECKPOINT,
});

/** 整局共享：开局表单填到一半的内容；null 表示还没填过。 */
export const OpeningDraftDoc = defineDoc<{ sheet: JsonObject | null }>({
  kind: "fate.opening-draft",
  version: 1,
  scope: "session",
  initial: () => ({ sheet: null }),
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= DELTAS_PER_CHECKPOINT,
});

/**
 * 玩家点「开始」那一刻的开局表，初始化工具据此写入。跟着分支走：草稿之后再改，
 * 或别的分支另开一局，都不影响这条分支重试开局。
 */
export const OpeningSheetDoc = defineDoc<{ sheet: JsonObject | null }>({
  kind: "fate.opening-sheet",
  version: 1,
  scope: "conversation",
  history: "rewindable",
  fork: "asOf",
  initial: () => ({ sheet: null }),
  checkpointWhen: () => true,
});

export type ChatMessage =
  | {
      role: "player";
      text: string;
      /** `OpeningImageDoc` 里的编号。 */
      images: string[];
    }
  | {
      role: "assistant";
      text: string;
      changes: OpeningChange[];
      /** 没有说完的原因，说完后为 null。开始回答时先写成中断，进程中途退出也不会留下悬空的回答。 */
      failure: string | null;
    };

/**
 * 开局助手的对话。只服务于填表：结算、渲染和后台导演都不读它，
 * 进入游戏的只有玩家点「开始」那一刻的表。
 */
export const OpeningChatDoc = defineDoc<{ model: string | null; messages: ChatMessage[] }>({
  kind: "fate.opening-chat",
  version: 2,
  scope: "session",
  initial: () => ({ model: null, messages: [] }),
  migrate: (value) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 只有 v1 会走到这里，形状由当时的定义保证。
    const previous = value as {
      model: string | null;
      messages: Array<
        { role: "player"; text: string } | Extract<ChatMessage, { role: "assistant" }>
      >;
    };
    return {
      model: previous.model,
      messages: previous.messages.map((message) =>
        message.role === "player" ? { ...message, images: [] } : message,
      ),
    };
  },
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= DELTAS_PER_CHECKPOINT,
});

/** 玩家发给开局助手的图片：编号 → base64 JPEG。与对话分开存，改一句话不必重写图片。 */
export const OpeningImageDoc = defineDoc<{ images: Record<string, string> }>({
  kind: "fate.opening-images",
  version: 1,
  scope: "session",
  initial: () => ({ images: {} }),
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= DELTAS_PER_CHECKPOINT,
});

/** 整局共享：玩家在界面上选的渲染模型与温度；null 表示用默认值。 */
export const RenderChoiceDoc = defineDoc<{ model: string | null; temperature: number | null }>({
  kind: "fate.render-choice",
  version: 1,
  scope: "session",
  initial: () => ({ model: null, temperature: null }),
  checkpointWhen: () => true,
});

export type BranchOrigin = "opening" | "rewind" | "reroll";

export interface BranchRecord {
  id: ConversationId;
  origin: BranchOrigin;
  createdAt: number;
  /** 玩家起的名字；没起时为 null。 */
  label: string | null;
}

type GameIndex = {
  activeBranch: ConversationId | null;
  branches: Array<{
    id: ConversationId;
    origin: BranchOrigin;
    createdAt: number;
    label: string | null;
  }>;
};

/** 分支指针。 */
export const GameDoc = defineDoc<GameIndex>({
  kind: "fate.game",
  version: 2,
  scope: "session",
  initial: () => ({ activeBranch: null, branches: [] }),
  migrate: (value) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 只有 v1 会走到这里，形状由当时的定义保证。
    const previous = value as {
      activeBranch: ConversationId | null;
      branches: Array<Omit<BranchRecord, "label">>;
    };
    return {
      activeBranch: previous.activeBranch,
      branches: previous.branches.map((branch) => ({ ...branch, label: null })),
    };
  },
  checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= DELTAS_PER_CHECKPOINT,
});

/**
 * 一个回合被接受的 direction packet，与接受它的工具结果同一次提交落盘。它是“这一轮
 * 结算了什么”的唯一来源；渲染、历史折叠、界面、审计和导出都从这里读。
 */
export const TurnEntry = defineEntry<{ inputId: EntryId; packet: JsonObject }>("fate.turn");

/** 玩家可见正文。没有 model 载荷，因此从不自动进入结算器上下文。 */
export const ProseEntry = defineEntry<ProseDelivery>(PROSE_CUSTOM_TYPE);

export async function writeGameState(
  tx: Tx,
  conversationId: ConversationId,
  state: State,
): Promise<void> {
  const doc = await tx.doc(GameStateDoc, conversationId);
  const next = toJsonObject(state);
  if (doc.state === null) {
    doc.state = next;
  } else {
    assignJson(doc.state, next);
  }
}
