import type { Context } from "@earendil-works/chord/context";
import type { Models } from "@earendil-works/pi-ai";
import type { Task, TaskId, TaskRuntime, ToolExecutionApi, Tx } from "@earendil-works/pi-durable";

import type {
  BackstageDirector,
  BackstageRunResult,
} from "../engine/core/backstage/backstage-director.ts";

import { defineTask } from "@earendil-works/pi-durable";

import { judgeDirectorAnswer } from "../engine/core/backstage/backstage-director.ts";
import { BackstageResultDoc } from "./documents.ts";
import { toJsonObject } from "./json.ts";
import { agentReasoning, assistantText, requireModel, textMessage } from "./model-text.ts";

/** 超过这个时长视为失败，义务随之重新阻断。 */
const DIRECTOR_TIMEOUT_MS = 5 * 60_000;

type DirectorInput = { prompt: string; lineId: string };
type DirectorCheckpoint = { phase: "run" };
type DirectorTask = Task<DirectorInput, DirectorCheckpoint, null, object>;

/**
 * 后台导演：一次没有工具、没有对话历史的模型调用。它的输入含 hidden-canonical
 * 内容；输出在这里过结构验收，随任务结束一起落盘，下一次结算请求自动看到。
 */
export function createDirectorTask(models: Models): DirectorTask {
  return defineTask<DirectorInput, DirectorCheckpoint, null>({
    name: "fate.backstage-director",
    version: 1,
    initial: () => ({ phase: "run" }),
    phases: {
      run: async (task, runtime, context) => {
        const result = await direct(models, task.input.prompt, runtime, context);
        await runtime.commit(async (tx) => {
          await deliverResult(tx, task.input.lineId, runtime.taskId, result);
          return { status: "terminal", outcome: { status: "completed", result: null } };
        }, context);
      },
    },
    abort: (task, runtime, context) =>
      runtime.commit(async (tx) => {
        // 没有结果的运行会被当成“仍在运行”，所以中止也必须送达一份失败。
        const result: BackstageRunResult = { kind: "failed", reason: "运行被中止" };
        await deliverResult(tx, task.input.lineId, runtime.taskId, result);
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

async function deliverResult(
  tx: Tx,
  lineId: string,
  taskId: TaskId,
  result: BackstageRunResult,
): Promise<void> {
  (await tx.doc(BackstageResultDoc)).results[runIdOf(lineId, taskId)] = toJsonObject(result);
}

/** 把引擎的导演缝接到 durable 后台任务。 */
export function createBackstageDirector(
  task: DirectorTask,
  api: ToolExecutionApi,
  context: Context,
): BackstageDirector {
  return {
    async start(prompt, lineId) {
      const id = await api.createTask(
        task,
        { prompt, lineId },
        { ownership: { kind: "conversation" }, background: true },
        context,
      );
      return runIdOf(lineId, id);
    },
  };
}

function runIdOf(lineId: string, taskId: TaskId): string {
  return `bl-${slugify(lineId)}-${taskId}`;
}

function slugify(lineId: string): string {
  const slug = lineId
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "");
  return slug === "" ? "line" : slug;
}
