import type { Context } from "@earendil-works/chord/context";
import type { Models } from "@earendil-works/pi-ai";
import type { ConversationId, Task, TaskRuntime } from "@earendil-works/pi-durable";

import type { RenderDirectionPacket } from "../engine/render/packet-schema.ts";
import type { ApiTrace } from "./api-trace.ts";
import type { ProseDelivery } from "./prose-delivery.ts";
import type { RenderProgress } from "./prose-renderer.ts";
import type { StateSlots } from "./state-slots.ts";

import { defineTask } from "@earendil-works/pi-durable";

import { concealedIdentityNames } from "../engine/core/secrets/secret-facts.ts";
import { redactSecrets } from "../engine/render/render-turn.ts";
import {
  buildRenderHistory,
  type SettledTurn,
} from "../engine/session-chronology/session-chronology.ts";
import { type PlayerTurn, readBranch, readTurns, type Settlement, settledTurns } from "./branch.ts";
import { ProseDigestDoc, ProseEntry, RenderChoiceDoc } from "./documents.ts";
import { assistantText, requireModel, textMessage } from "./model-text.ts";
import { directReplyDelivery, fallbackDelivery, renderedDelivery } from "./prose-delivery.ts";
import { renderProse } from "./prose-renderer.ts";
import { type RenderChoice, resolveRenderModel } from "./render-settings.ts";

const DIGEST_MAX_TOKENS = 512;
const NO_CHOICE: RenderChoice = { model: null, temperature: null };
const DIGEST_SYSTEM_PROMPT = "你是叙事存档员，只输出一行自然叙述的前情提要。";

export const RENDER_TASK_NAME = "fate.render";

export type RenderInput = { variantKey: string | null };
type RenderCheckpoint = { phase: "render" };
export type RenderTask = Task<RenderInput, RenderCheckpoint, null, object>;

type DigestInput = { turnId: string; packet: RenderDirectionPacket; prose: string };
type DigestCheckpoint = { phase: "write" };
export type DigestTask = Task<DigestInput, DigestCheckpoint, null, object>;

export interface RenderTaskHost {
  /** 未加结算闸门的原始模型集合。 */
  models: Models;
  slots: StateSlots;
  trace: ApiTrace;
  onProgress: (conversationId: ConversationId, progress: RenderProgress | undefined) => void;
  warn: (message: string) => void;
}

/**
 * 交付当前分支上尚未落地的 direction packet。作为 durable 任务运行：进程在渲染
 * 中途退出时，下次打开存档会重新渲染，不会重新结算。
 */
export function createRenderTask(host: RenderTaskHost, digestTask: DigestTask): RenderTask {
  return defineTask<RenderInput, RenderCheckpoint, null>({
    name: RENDER_TASK_NAME,
    version: 1,
    initial: () => ({ phase: "render" }),
    phases: {
      render: async (task, runtime, context) => {
        host.onProgress(runtime.conversationId, { label: "渲染正文", preview: "" });
        try {
          const turns = readTurns(await readBranch(runtime, context));
          const awaiting = awaitingDelivery(turns);
          const delivery =
            awaiting === undefined
              ? undefined
              : await deliver(
                  host,
                  runtime,
                  context,
                  settledTurns(turns.slice(0, -1)),
                  awaiting,
                  task.input.variantKey,
                );
          await runtime.commit(async (tx) => {
            if (delivery !== undefined) {
              await tx.appendEntry(ProseEntry, runtime.conversationId, { data: delivery });
            }
            if (awaiting?.turn.kind === "narrative" && delivery?.details.kind === "rendered") {
              const { turnId, packet } = awaiting.turn;
              await tx.createTask(
                digestTask,
                { turnId, packet, prose: delivery.text },
                { ownership: { kind: "conversation" }, background: true },
              );
            }
            return { status: "terminal", outcome: { status: "completed", result: null } };
          }, context);
        } finally {
          host.onProgress(runtime.conversationId, undefined);
        }
      },
    },
    abort: (_task, runtime, context) =>
      runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
  });
}

/**
 * 渲染完成后把本轮压成一行前情提要，供更早回合的摘要层使用。失败不重试：
 * 渲染装配查不到摘要时会回退到 packet 的机械摘要。
 */
export function createDigestTask(host: Pick<RenderTaskHost, "models" | "warn">): DigestTask {
  return defineTask<DigestInput, DigestCheckpoint, null>({
    name: "fate.prose-digest",
    version: 1,
    initial: () => ({ phase: "write" }),
    phases: {
      write: async (task, runtime, context) => {
        const digest = await writeDigest(host, runtime, context, task.input);
        await runtime.commit(async (tx) => {
          if (digest !== "") {
            (await tx.doc(ProseDigestDoc)).digests[task.input.turnId] = digest;
          }
          return { status: "terminal", outcome: { status: "completed", result: null } };
        }, context);
      },
    },
    abort: (_task, runtime, context) =>
      runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
  });
}

/** 只有最后一轮可能还欠着正文；更早的欠账已被新的输入取代。 */
function awaitingDelivery(turns: readonly PlayerTurn[]): Settlement | undefined {
  const last = turns.at(-1);
  return last?.delivery === undefined ? last?.settlement : undefined;
}

async function deliver(
  host: RenderTaskHost,
  runtime: TaskRuntime<RenderInput, RenderCheckpoint, null, object>,
  context: Context,
  previous: readonly SettledTurn[],
  { turnId, turn }: Settlement,
  variantKey: string | null,
): Promise<ProseDelivery> {
  if (turn.kind === "direct") {
    return directReplyDelivery(turnId, turn.packet.directReply);
  }
  const { packet } = turn;
  try {
    const agent = await runtime.agent(context);
    const slot = await host.slots.open(runtime, runtime.conversationId, context);
    // 玩家在开局设定或场外发言里可能写出真名；渲染器只该看到遮蔽后的输入。
    const secrets = concealedIdentityNames(slot.state);
    const history = buildRenderHistory(
      previous.map((past) => ({ ...past, playerInput: redactSecrets(past.playerInput, secrets) })),
      redactSecrets(turn.playerInput, secrets),
    );
    const digests = await runtime.snapshot(ProseDigestDoc, context);
    const choice = (await runtime.snapshot(RenderChoiceDoc, context)) ?? NO_CHOICE;
    const prose = await renderProse({
      models: host.models,
      model: resolveRenderModel(
        host.models,
        requireModel(host.models, agent.model),
        choice,
        host.warn,
      ),
      choice,
      history,
      packet,
      state: slot.state,
      digests: new Map(Object.entries(digests?.digests ?? {})),
      variantKey,
      sessionId: `fate-${runtime.conversationId}`,
      signal: runtime.signal,
      trace: host.trace,
      onProgress: (progress) => host.onProgress(runtime.conversationId, progress),
      warn: host.warn,
    });
    return renderedDelivery(packet, turnId, prose);
  } catch (error) {
    // 玩家中止或宿主关闭不是渲染失败，不能落一条 fallback 冒充正文。
    runtime.signal.throwIfAborted();
    const reason = error instanceof Error ? error.message : String(error);
    host.warn(`正文渲染失败，已交付结算摘要：${reason}`);
    return fallbackDelivery(packet, turnId, reason);
  }
}

async function writeDigest(
  host: Pick<RenderTaskHost, "models" | "warn">,
  runtime: TaskRuntime<DigestInput, DigestCheckpoint, null, object>,
  context: Context,
  { packet, prose }: DigestInput,
): Promise<string> {
  const prompt = [
    "用一行中文（≤80 字，不换行）写这一轮的前情提要，像小说卷首的上轮回顾：谁做了什么、关系/态度怎么变了、还有什么没了结。",
    "写成自然叙述的一句话，不用箭头、不用分号堆砌、不列术语清单；只要事实准确，不要报告腔，不要前缀标号。",
    "",
    `玩家行动：${packet.playerAction}`,
    `已结算事实：${packet.resolvedChanges.join("；")}`,
    "",
    "本轮正文：",
    prose,
  ].join("\n");
  try {
    const agent = await runtime.agent(context);
    const model = resolveRenderModel(
      host.models,
      requireModel(host.models, agent.model),
      (await runtime.snapshot(RenderChoiceDoc, context)) ?? NO_CHOICE,
      host.warn,
    );
    const answer = await host.models.completeSimple(
      model,
      { systemPrompt: DIGEST_SYSTEM_PROMPT, messages: [textMessage(prompt)] },
      {
        signal: runtime.signal,
        maxTokens: DIGEST_MAX_TOKENS,
        // 纯压缩活：推理模型降到最低档。
        reasoning: model.reasoning ? "minimal" : undefined,
        sessionId: `fate-${runtime.conversationId}:digest`,
      },
    );
    return assistantText(answer).trim().replaceAll("\n", " ");
  } catch (error) {
    runtime.signal.throwIfAborted();
    host.warn(`前情提要生成失败：${error instanceof Error ? error.message : String(error)}`);
    return "";
  }
}
