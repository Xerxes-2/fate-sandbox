import type { Context } from "@earendil-works/chord/context";
import type { Models } from "@earendil-works/pi-ai";
import type { ConversationId, Task, TaskId, TaskRuntime, Tx } from "@earendil-works/pi-durable";

import type { BackstageRunResult } from "../engine/core/backstage/backstage-director.ts";
import type { StateSlot } from "../engine/core/state/state-store.ts";

import { defineTask } from "@earendil-works/pi-durable";

import { buildBackstageDirectorPrompt } from "../engine/core/backstage/backstage-director-prompt.ts";
import { judgeDirectorAnswer } from "../engine/core/backstage/backstage-director.ts";
import {
  nextBackstageStep,
  recordDirectorStart,
  setRunStatus,
} from "../engine/core/backstage/backstage-run.ts";
import { cloneState, commitState, runWithStateSlot } from "../engine/core/state/state-store.ts";
import { BackstageResultDoc } from "./documents.ts";
import { toJsonObject } from "./json.ts";
import { agentReasoning, assistantText, requireModel, textMessage } from "./model-text.ts";

/** 超过这个时长视为失败，下一回合重新启动。 */
const DIRECTOR_TIMEOUT_MS = 5 * 60_000;

type DirectorInput = { prompt: string };
type DirectorCheckpoint = { phase: "run" };
export type DirectorTask = Task<DirectorInput, DirectorCheckpoint, null, object>;

/**
 * 后台导演：一次没有工具、没有对话历史的模型调用。它的输入含 hidden-canonical
 * 内容；输出在这里过结构验收，随任务结束一起落盘，下一次结算请求自动看到。
 */
export function createDirectorTask({
  models,
  warn,
}: {
  models: Models;
  warn: (message: string) => void;
}): DirectorTask {
  return defineTask<DirectorInput, DirectorCheckpoint, null>({
    name: "fate.backstage-director",
    version: 2,
    initial: () => ({ phase: "run" }),
    phases: {
      run: async (task, runtime, context) => {
        const result = await direct(models, task.input.prompt, runtime, context);
        if (result.kind === "failed") {
          warn(`后台导演没有产出候选，下一回合重试：${result.reason}`);
        }
        await runtime.commit(async (tx) => {
          await deliverResult(tx, runtime.taskId, result);
          return { status: "terminal", outcome: { status: "completed", result: null } };
        }, context);
      },
    },
    abort: (_task, runtime, context) =>
      runtime.commit(async (tx) => {
        // 没有结果的运行会被当成“仍在运行”，所以中止也必须送达一份失败。
        const result: BackstageRunResult = { kind: "failed", reason: "运行被中止" };
        await deliverResult(tx, runtime.taskId, result);
        return { status: "terminal", outcome: { status: "aborted" } };
      }, context),
  });
}

async function direct(
  models: Models,
  prompt: string,
  runtime: TaskRuntime<DirectorInput, DirectorCheckpoint, null, object>,
  context: Context,
): Promise<BackstageRunResult> {
  try {
    const agent = await runtime.agent(context);
    const answer = await models.completeSimple(
      requireModel(models, agent.model),
      { messages: [textMessage(prompt)] },
      {
        signal: AbortSignal.any([runtime.signal, AbortSignal.timeout(DIRECTOR_TIMEOUT_MS)]),
        reasoning: agentReasoning(agent),
      },
    );
    return judgeDirectorAnswer(assistantText(answer));
  } catch (error) {
    runtime.signal.throwIfAborted();
    return { kind: "failed", reason: error instanceof Error ? error.message : String(error) };
  }
}

async function deliverResult(tx: Tx, taskId: TaskId, result: BackstageRunResult): Promise<void> {
  (await tx.doc(BackstageResultDoc)).results[runIdOf(taskId)] = toJsonObject(result);
}

/**
 * 回合结算完时推进幕后：该启动就创建后台任务，并把运行记进 state。与 packet 同一次提交，
 * 所以不会出现有任务没记账、或记了账没任务的情况。
 */
export async function advanceBackstage(
  tx: Tx,
  task: DirectorTask,
  slot: StateSlot,
  conversationId: ConversationId,
): Promise<void> {
  const step = nextBackstageStep(slot.state, slot.backstageResults);
  if (step === "wait") {
    return;
  }
  const draft = runWithStateSlot(slot, cloneState);
  if (step === "offer") {
    setRunStatus(draft, "offered");
  } else {
    const taskId = await tx.createTask(
      task,
      { prompt: buildBackstageDirectorPrompt(draft) },
      { ownership: { kind: "conversation" }, conversationId, background: true },
    );
    recordDirectorStart(draft, runIdOf(taskId));
  }
  runWithStateSlot(slot, () => commitState(draft));
}

function runIdOf(taskId: TaskId): string {
  return `director-${taskId}`;
}
