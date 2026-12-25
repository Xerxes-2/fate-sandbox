import type { ConversationId, EntryId, EntryRecord, LiveState } from "@earendil-works/pi-durable";

import type { PublicGameState } from "../engine/core/state/state.ts";
import type { BranchRecord } from "./documents.ts";
import type { OpeningView } from "./opening-desk.ts";
import type { ProseDeliveryDetails } from "./prose-delivery.ts";
import type { RenderProgress } from "./prose-renderer.ts";
import type { RenderChoice } from "./render-settings.ts";

import { formatCombatExchange } from "../engine/core/combat/combat-exchange.ts";
import {
  buildHooksMarkdown,
  buildJournalMarkdown,
  buildRecapMarkdown,
  buildRelationsMarkdown,
} from "../engine/core/state/player-widgets.ts";
import { buildStatusMarkdown } from "../engine/core/state/public-projection.ts";
import { type PlayerTurn, readTurns } from "./branch.ts";

export interface TurnView {
  inputId: EntryId;
  playerInput: string;
  delivery: DeliveryView | null;
}

export interface DeliveryView {
  kind: ProseDeliveryDetails["kind"];
  text: string;
  /** 本轮已结算事实；提交时已过知情边界。 */
  resolvedChanges: readonly string[];
  suggestedActions: readonly string[];
  /** 本轮掷过骰的交锋，每场一行：胜算档位和结果。 */
  exchanges: readonly string[];
}

export type GameStatus =
  | { kind: "idle" }
  /** `startedAt` 是玩家提交的时刻（epoch ms）。 */
  | { kind: "settling"; label: string; startedAt: number }
  | { kind: "rendering"; label: string; preview: string }
  /** 结算没有走完，本轮没有可交付的内容。 */
  | { kind: "failed"; message: string }
  /** 已结算但正文尚未交付（渲染被中止）。 */
  | { kind: "undelivered" };

export interface PanelView {
  id: string;
  title: string;
  markdown: string;
}

/** 一条分支走到了哪里，用来在列表里辨认它。 */
export interface BranchProgress {
  turnCount: number;
  /** 最后一次玩家输入的开头；还没有行动时为空。 */
  lastInput: string;
}

export interface BranchView extends BranchRecord, BranchProgress {
  active: boolean;
}

export interface RenderView {
  /** 本局的选择。 */
  choice: RenderChoice;
  /** 没有选择时实际使用的值；model 为 null 表示跟随结算模型。 */
  defaults: RenderChoice;
}

/** 浏览器能看到的全部内容；`secrets` 与结算过程不在其中。 */
export interface GameView {
  id: string;
  title: string;
  model: string;
  render: RenderView;
  branches: readonly BranchView[];
  turns: readonly TurnView[];
  status: GameStatus;
  /** 当前分支还没有行动时的开局表单和助手；开局后为 null。 */
  opening: OpeningView | null;
  panels: readonly PanelView[];
}

export interface GameSnapshot {
  id: string;
  title: string;
  model: string;
  render: RenderView;
  activeBranch: ConversationId;
  branches: readonly BranchRecord[];
  /** 当前分支以外各分支的进度。 */
  branchProgress: ReadonlyMap<ConversationId, BranchProgress>;
  entries: readonly EntryRecord[];
  live: LiveState | undefined;
  renderActive: boolean;
  progress: RenderProgress | undefined;
  opening: OpeningView;
  /** 尚未开局时缺省。 */
  publicState: PublicGameState | undefined;
}

export function buildGameView(snapshot: GameSnapshot): GameView {
  const turns = readTurns(snapshot.entries);
  return {
    id: snapshot.id,
    title: snapshot.title,
    model: snapshot.model,
    render: snapshot.render,
    branches: snapshot.branches.map((branch) => ({
      ...branch,
      ...(snapshot.branchProgress.get(branch.id) ?? measureBranch(turns)),
      active: branch.id === snapshot.activeBranch,
    })),
    turns: turns.map(turnView),
    status: buildStatus(snapshot, turns.at(-1)),
    opening: turns.length === 0 ? snapshot.opening : null,
    panels: snapshot.publicState === undefined ? [] : buildPanels(snapshot.publicState),
  };
}

const LAST_INPUT_CHARS = 80;

export function measureBranch(turns: readonly PlayerTurn[]): BranchProgress {
  return {
    turnCount: turns.length,
    lastInput: (turns.at(-1)?.playerInput ?? "").slice(0, LAST_INPUT_CHARS),
  };
}

function turnView({ inputId, playerInput, settlement, delivery }: PlayerTurn): TurnView {
  if (delivery === undefined) {
    return { inputId, playerInput, delivery: null };
  }
  const { text, details } = delivery;
  return {
    inputId,
    playerInput,
    delivery: {
      kind: details.kind,
      text,
      resolvedChanges:
        settlement?.turn.kind === "narrative" ? settlement.turn.packet.resolvedChanges : [],
      suggestedActions:
        details.kind === "rendered"
          ? details.suggestedActions.map((action) => action.submitText)
          : [],
      exchanges: (settlement?.exchanges ?? []).map(formatCombatExchange),
    },
  };
}

function buildStatus(snapshot: GameSnapshot, last: PlayerTurn | undefined): GameStatus {
  if (snapshot.progress !== undefined || snapshot.renderActive) {
    return {
      kind: "rendering",
      label: snapshot.progress?.label ?? "渲染正文",
      preview: snapshot.progress?.preview ?? "",
    };
  }
  if (snapshot.live?.run !== undefined) {
    return { kind: "settling", ...settlingProgress(last) };
  }
  if (last === undefined || last.delivery !== undefined) {
    return { kind: "idle" };
  }
  if (last.settlement !== undefined) {
    return { kind: "undelivered" };
  }
  return { kind: "failed", message: failureMessage(snapshot.live) };
}

/** 浏览器会看到这些文案，所以只列本来就公开的步骤；其余工具一律显示缺省文案。 */
const STEP_LABELS: ReadonlyMap<string, string> = new Map([
  ["lookup", "查阅设定"],
  ["search_canon_wiki", "查阅资料站"],
  ["read_canon_wiki", "查阅资料站"],
  ["search_prose", "翻阅前文"],
  ["initialize_new_game", "布置开局"],
  ["resolve_combat_exchange", "裁定行动"],
  ["commit_turn", "记录本轮结果"],
  ["submit_direction_packet", "整理场景"],
]);
const DEFAULT_STEP_LABEL = "推演局势";

function settlingProgress(last: PlayerTurn | undefined): { label: string; startedAt: number } {
  const messages = (last?.entries ?? []).flatMap((entry) => entry.model ?? []);
  const lastTool = messages
    .flatMap((message) => (message.role === "assistant" ? message.content : []))
    .findLast((part) => part.type === "toolCall");
  return {
    label: STEP_LABELS.get(lastTool?.name ?? "") ?? DEFAULT_STEP_LABEL,
    startedAt: messages.find((message) => message.role === "user")?.timestamp ?? Date.now(),
  };
}

function failureMessage(live: LiveState | undefined): string {
  const failure = live?.runFailure;
  switch (failure?.reason) {
    case undefined:
      return "结算器没有提交本轮结果。";
    case "aborted":
      return "本轮结算已中止。";
    case "no_model":
      return "当前模型不可用，请换一个模型后重试。";
    default:
      return `结算失败：${failure?.detail ?? failure?.reason}`;
  }
}

function buildPanels(state: PublicGameState): PanelView[] {
  return [
    { id: "status", title: "状态", markdown: buildStatusMarkdown(state) },
    { id: "relations", title: "关系", markdown: buildRelationsMarkdown(state) },
    { id: "hooks", title: "未了的事", markdown: buildHooksMarkdown(state) },
    { id: "journal", title: "日志", markdown: buildJournalMarkdown(state) },
    { id: "recap", title: "回顾", markdown: buildRecapMarkdown(state) },
  ];
}
