import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { Models } from "@earendil-works/pi-ai";
import type {
  ConversationId,
  DocumentReader,
  EntryId,
  Extension,
  ToolExecutionApi,
  ToolExecutionResult,
  ToolRegistration,
  Tx,
} from "@earendil-works/pi-durable";

import type { CanonWiki } from "../engine/world-data/wiki-page.ts";
import type { FateToolDefinition } from "../tools/runtime/tool-definition.ts";
import type { ToolResult } from "../tools/runtime/tool-result.ts";
import type { ApiTrace } from "./api-trace.ts";
import type { RenderProgress } from "./prose-renderer.ts";

import {
  defineDoc,
  defineExtension,
  defineTool,
  GenerationTask,
  hook,
  hookTask,
  section,
} from "@earendil-works/pi-durable";

import {
  type OpeningDraft,
  parseOpeningDraft,
  sealOpeningSheet,
} from "../engine/core/campaign/opening-sheet.ts";
import { runWithStateSlot } from "../engine/core/state/state-store.ts";
import { buildSettlementSystemPrompt } from "../engine/prompt-assembly/injection.ts";
import {
  isSettlementReminder,
  SETTLEMENT_REMINDER,
} from "../engine/prompt-assembly/settlement-reminder.ts";
import { parseDirectionPacket } from "../engine/render/packet-schema.ts";
import {
  deliveredNarrativeTurns,
  SUBMIT_DIRECTION_PACKET_TOOL,
} from "../engine/session-chronology/session-chronology.ts";
import { DEBUG_TOOL_DEFINITIONS, TOOL_DEFINITIONS } from "../tools/registry.ts";
import {
  type EntryReader,
  type PlayerTurn,
  readBranch,
  readTurns,
  settledTurns,
} from "./branch.ts";
import { advanceBackstage, createDirectorTask, type DirectorTask } from "./director-task.ts";
import { GameStateDoc, OpeningSheetDoc, TurnEntry, writeGameState } from "./documents.ts";
import { toJsonObject } from "./json.ts";
import { requireModel } from "./model-text.ts";
import { createDigestTask, createRenderTask, type RenderTask } from "./render-task.ts";
import { buildSettlementRequest } from "./settlement-request.ts";
import { StateSlots } from "./state-slots.ts";

/** 历史预算按字符算；中文正文约一字一 token，JSON 参数更省，取窗口的四成留足余量。 */
const HISTORY_WINDOW_SHARE = 0.4;
/** 再大的窗口也不值得每轮背更多旧回合：持久事实都在 state 里。 */
const MAX_HISTORY_CHARS = 200_000;

/**
 * 工具结果与 Game State 在同一次提交里落盘。进程在“状态已改、结果未回”之间退出时，
 * 重跑直接返回这份结果，领域事件不会被结算两次。
 */
const ToolOutcomeDoc = defineDoc<{ outcome: JsonValue }>({
  kind: "fate.tool-outcome",
  version: 1,
  scope: "task",
  initial: () => ({ outcome: null }),
  checkpointWhen: () => true,
});

export interface FateExtensionHost {
  /** 未加结算闸门的原始模型集合；渲染、导演与摘要使用。 */
  models: Models;
  wiki: CanonWiki;
  /** 注册能绕过领域规则的修档工具；默认关闭。 */
  debugTools: boolean;
  trace: ApiTrace;
  onProgress: (conversationId: ConversationId, progress: RenderProgress | undefined) => void;
  warn: (message: string) => void;
}

export interface FateExtension {
  extension: Extension;
  slots: StateSlots;
  renderTask: RenderTask;
}

export function createFateExtension(host: FateExtensionHost): FateExtension {
  const slots = new StateSlots();
  const definitions = host.debugTools
    ? [...TOOL_DEFINITIONS, ...DEBUG_TOOL_DEFINITIONS]
    : TOOL_DEFINITIONS;
  const digestTask = createDigestTask(host);
  const renderTask = createRenderTask({ ...host, slots }, digestTask);
  const directorTask = createDirectorTask(host);

  const toolRuntime = async (
    definition: FateToolDefinition,
    args: unknown,
    api: ToolExecutionApi,
    context: Context,
  ): Promise<ToolResult> => {
    const openingDraft = await readOpeningDraft(api, api.conversationId, context);
    return definition.execute(args, {
      signal: context.abortSignal ?? new AbortController().signal,
      wiki: host.wiki,
      openingDraft,
      deliveredTurns: async () =>
        api.commit(
          async (tx) =>
            deliveredNarrativeTurns(
              settledTurns(await turnsInTransaction(tx, api.conversationId, context)),
            ),
          context,
        ),
    });
  };

  const extension = defineExtension({
    name: "fate",
    tools: definitions.map((definition) =>
      bindTool(definition, { slots, directorTask }, (args, api, context) =>
        toolRuntime(definition, args, api, context),
      ),
    ),
    sections: [section("fate", () => buildSettlementSystemPrompt(), { tag: false })],
    tasks: [renderTask, digestTask, directorTask],
    hooks: [
      hook(GenerationTask, {
        beforeRequest: async ({ messages }, api, context) => {
          const agent = await api.agent(context);
          const model = requireModel(host.models, agent.model);
          const doc = await api.snapshot(GameStateDoc, api.conversationId, context);
          const opening = await readOpeningDraft(api, api.conversationId, context);
          const request = buildSettlementRequest({
            messages,
            turns: readTurns(await readBranch(api, context)),
            model,
            slot: await slots.open(api, api.conversationId, context),
            openingSheet: opening === undefined ? undefined : sealOpeningSheet(opening),
            hasInitializedState: (doc?.state ?? null) !== null,
            historyBudgetChars: Math.min(
              MAX_HISTORY_CHARS,
              model.contextWindow * HISTORY_WINDOW_SHARE,
            ),
          });
          host.trace.settlement(buildSettlementSystemPrompt(), request);
          return { messages: request };
        },
        // 每轮只催一次；再停下就按失败交给玩家重试。
        onYield: async (_answer, api, context) => {
          const turn = readTurns(await readBranch(api, context)).at(-1);
          const reminded = turn?.entries.some((entry) => entry.model?.some(isSettlementReminder));
          return turn === undefined || turn.settlement !== undefined || reminded === true
            ? undefined
            : { kind: "continue", continue: SETTLEMENT_REMINDER };
        },
        afterRun: () => ({ tasks: [hookTask(renderTask, { variantKey: null })] }),
      }),
    ],
  });
  return { extension, slots, renderTask };
}

/** 玩家点「开始」时定稿的开局表。 */
async function readOpeningDraft(
  reader: DocumentReader,
  conversationId: ConversationId,
  context: Context,
): Promise<OpeningDraft | undefined> {
  const sheet = (await reader.snapshot(OpeningSheetDoc, conversationId, context))?.sheet ?? null;
  return sheet === null ? undefined : parseOpeningDraft(sheet);
}

type BoundExecute = (args: unknown, api: ToolExecutionApi, context: Context) => Promise<ToolResult>;

/** 把领域工具绑定到当前分支的状态槽，并让状态与结果原子落盘。 */
function bindTool(
  definition: FateToolDefinition,
  { slots, directorTask }: { slots: StateSlots; directorTask: DirectorTask },
  execute: BoundExecute,
): ToolRegistration {
  return defineTool<object>({
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
    replay: "safe",
    executionMode: "sequential",
    execute: async (args, api, context) => {
      const settled = await api.snapshot(ToolOutcomeDoc, api.taskId, context);
      if (settled !== undefined && settled.outcome !== null) {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 只由下方的提交写入，形状即 ToolResult。
        return toExecutionResult(settled.outcome as unknown as ToolResult);
      }
      const settlesTurn = definition.name === SUBMIT_DIRECTION_PACKET_TOOL;
      const slot = await slots.open(api, api.conversationId, context);
      const { revision } = slot;
      const { exchanges } = slot.state.public;
      try {
        const result = await runWithStateSlot(slot, () => execute(args, api, context));
        if (slot.revision !== revision || settlesTurn) {
          await api.commit(async (tx) => {
            const inputId = settlesTurn
              ? await unsettledInput(tx, api.conversationId, context)
              : undefined;
            if (settlesTurn) {
              await advanceBackstage(tx, directorTask, slot, api.conversationId);
            }
            if (slot.revision !== revision) {
              await writeGameState(tx, api.conversationId, slot.state);
            }
            (await tx.doc(ToolOutcomeDoc, api.taskId)).outcome = toJsonObject(result);
            if (inputId !== undefined) {
              // 执行到这里说明 args 已通过 packet 校验与知情边界。
              const data = {
                inputId,
                packet: toJsonObject(parseDirectionPacket(args, "direction packet")),
                exchanges,
              };
              await tx.appendEntry(TurnEntry, api.conversationId, { data });
            }
          }, context);
        }
        return toExecutionResult(result);
      } catch (error) {
        if (slot.revision !== revision) {
          slots.discard(api.conversationId);
        }
        throw error;
      }
    },
  });
}

/** 工具只能在事务里读历史；须在该事务的首次写入前调用。 */
async function turnsInTransaction(
  tx: Tx,
  conversationId: ConversationId,
  context: Context,
): Promise<PlayerTurn[]> {
  const reader: EntryReader = {
    entries: (query, limit, cursor) => tx.scanEntries({ ...query, conversationId }, limit, cursor),
  };
  return readTurns(await readBranch(reader, context));
}

/** 本轮玩家输入的 id；一轮只能有一份被接受的 packet。须在本次提交的首次写入前调用。 */
async function unsettledInput(
  tx: Tx,
  conversationId: ConversationId,
  context: Context,
): Promise<EntryId> {
  const current = (await turnsInTransaction(tx, conversationId, context)).at(-1);
  if (current === undefined) {
    throw new Error("没有玩家输入，不能提交 direction packet。");
  }
  if (current.settlement !== undefined) {
    throw new Error("本轮的 direction packet 已被接受，不能再次提交。");
  }
  return current.inputId;
}

function toExecutionResult(result: ToolResult): ToolExecutionResult {
  return {
    output: result.content,
    ...(result.terminate === true ? { control: { terminate: true } } : {}),
  };
}
