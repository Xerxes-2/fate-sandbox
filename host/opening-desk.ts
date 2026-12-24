import type { Context } from "@earendil-works/chord/context";
import type { Model, Models, ThinkingLevel } from "@earendil-works/pi-ai";
import type { Harness, ModelRef, Tx } from "@earendil-works/pi-durable";

import type { OpeningChange, OpeningValues } from "../engine/core/campaign/opening-edits.ts";
import type { OpeningDraft } from "../engine/core/campaign/opening-sheet.ts";
import type { CanonWiki } from "../engine/world-data/wiki-page.ts";
import type { ChatMessage } from "./documents.ts";
import type { SpokenMessage } from "./opening-assistant.ts";

import { randomUUID } from "node:crypto";

import {
  acceptOpeningChange,
  applyOpeningEdits,
  assistedPaths,
  assistOpening,
  openingValues,
  undoOpeningChange,
} from "../engine/core/campaign/opening-edits.ts";
import { parseOpeningDraft } from "../engine/core/campaign/opening-sheet.ts";
import {
  openingAssistantRequest,
  openingEditReport,
} from "../engine/prompt-assembly/opening-assistant.ts";
import { imageContent, parseChatImages } from "./chat-image.ts";
import { OpeningChatDoc, OpeningDraftDoc, OpeningImageDoc } from "./documents.ts";
import { GameActionError, playerFacing } from "./game-action-error.ts";
import { toJsonObject } from "./json.ts";
import { requireModel } from "./model-text.ts";
import { answerOpening } from "./opening-assistant.ts";
import { findModel } from "./render-settings.ts";

/** 更早的对话不再发给模型；谈定的事都已经在表里。 */
const HISTORY_MESSAGES = 40;
const MAX_MESSAGE_CHARS = 8000;
/** 每次请求最多带几张图，从最近的算起；更早的已经写成文字进了表。 */
const MAX_REQUEST_IMAGES = 4;
const IMAGE_ONLY = "（没有说话，只发了图片）";
const INTERRUPTED = "回答到一半中断了。";

type AssistantChatMessage = Extract<ChatMessage, { role: "assistant" }>;

export type ChatMessageView =
  | Extract<ChatMessage, { role: "player" }>
  | {
      role: "assistant";
      text: string;
      failure: string | null;
      changes: Array<Pick<OpeningChange, "path" | "label" | "beforeText" | "afterText" | "status">>;
    };

/** 还没开局时，表单和旁边的助手。 */
export interface OpeningView {
  values: OpeningValues;
  /** 仍是助手写的那个值的字段。 */
  assisted: string[];
  chat: {
    /** `provider/model-id`；null 表示跟随结算模型。 */
    model: string | null;
    running: boolean;
    messages: ChatMessageView[];
  };
}

export interface OpeningDeskOptions {
  harness: Harness;
  models: Models;
  wiki: CanonWiki;
  gameId: string;
  reasoning: ThinkingLevel | undefined;
  settlementModel: (context: Context) => Promise<ModelRef | undefined>;
  notify: () => void;
}

interface Run {
  controller: AbortController;
  preview: string;
  done: Promise<void>;
}

/**
 * 开局表和陪玩家填表的助手。网页和助手都只提交逐字段的改动，由这里合并进同一份
 * 草稿，所以两边同时在写也不会互相覆盖。
 *
 * 回答只在本进程里跑：每次改表随时落盘，进程中途退出只丢这一句话，玩家可以重试。
 */
export class OpeningDesk {
  readonly #options: OpeningDeskOptions;
  #run: Run | undefined;

  constructor(options: OpeningDeskOptions) {
    this.#options = options;
  }

  async view(context: Context): Promise<OpeningView> {
    const { harness } = this.#options;
    const run = this.#run;
    const [stored, chat] = await Promise.all([
      harness.snapshot(OpeningDraftDoc, context),
      harness.snapshot(OpeningChatDoc, context),
    ]);
    const draft = parseOpeningDraft(stored?.sheet ?? {});
    const messages = chat?.messages ?? [];
    return {
      values: openingValues(draft),
      assisted: [...assistedPaths(draft, changesOf(messages))],
      chat: {
        model: chat?.model ?? null,
        running: run !== undefined,
        messages: messages.map((message, index) =>
          messageView(message, index === messages.length - 1 ? run : undefined),
        ),
      },
    };
  }

  async draft(context: Context): Promise<OpeningDraft> {
    const stored = await this.#options.harness.snapshot(OpeningDraftDoc, context);
    return parseOpeningDraft(stored?.sheet ?? {});
  }

  /** 玩家在表单上的改动；取值到开始时才核对。 */
  async save(edits: unknown, context: Context): Promise<void> {
    await this.#options.harness.commit(async (tx) => {
      const draft = await readDraft(tx);
      await writeDraft(
        tx,
        playerFacing(() => applyOpeningEdits(draft, edits)),
      );
    }, context);
  }

  async setModel(model: string | null, context: Context): Promise<void> {
    if (model !== null && findModel(this.#options.models, model) === undefined) {
      throw new GameActionError(`模型不可用：${model}`);
    }
    await this.#options.harness.commit(async (tx) => {
      (await tx.doc(OpeningChatDoc)).model = model;
    }, context);
  }

  async send(
    { text, images: sent }: { text: string; images: unknown },
    context: Context,
  ): Promise<void> {
    const trimmed = text.trim();
    const images = parseChatImages(sent);
    if (trimmed === "" && images.length === 0) {
      throw new GameActionError("输入不能为空。");
    }
    if (trimmed.length > MAX_MESSAGE_CHARS) {
      throw new GameActionError(`一次最多说 ${MAX_MESSAGE_CHARS} 字。`);
    }
    this.#assertIdle();
    if (images.length > 0) {
      const chat = await this.#options.harness.snapshot(OpeningChatDoc, context);
      assertSeesImages(await this.#model(chat?.model ?? null, context));
    }
    await this.#options.harness.commit(async (tx) => {
      const { messages } = await tx.doc(OpeningChatDoc);
      const stored = images.map((data) => [randomUUID(), data] as const);
      if (stored.length > 0) {
        Object.assign((await tx.doc(OpeningImageDoc)).images, Object.fromEntries(stored));
      }
      messages.push(
        { role: "player", text: trimmed, images: stored.map(([id]) => id) },
        { role: "assistant", text: "", changes: [], failure: INTERRUPTED },
      );
    }, context);
    this.#start(context);
  }

  /** 玩家发过的一张图，base64 编码。 */
  async image(id: string, context: Context): Promise<string | undefined> {
    const stored = await this.#options.harness.snapshot(OpeningImageDoc, context);
    return stored !== undefined && Object.hasOwn(stored.images, id) ? stored.images[id] : undefined;
  }

  /** 重新回答最后一句话；已经写进表里的改动保留。 */
  async retry(context: Context): Promise<void> {
    this.#assertIdle();
    await this.#options.harness.commit(async (tx) => {
      const last = lastAnswer((await tx.doc(OpeningChatDoc)).messages);
      if (last === undefined || last.failure === null) {
        throw new GameActionError("没有需要重试的回答。");
      }
      last.text = "";
      last.failure = INTERRUPTED;
    }, context);
    this.#start(context);
  }

  /** 中止正在进行的回答，并等它不再改表。 */
  async stop(): Promise<void> {
    const run = this.#run;
    run?.controller.abort();
    await run?.done;
  }

  async waitForIdle(): Promise<void> {
    await this.#run?.done;
  }

  /** 玩家对某条改动的决定：采用建议，或撤销、不采用。 */
  async decide(
    target: { message: number; change: number; accept: boolean },
    context: Context,
  ): Promise<void> {
    await this.#options.harness.commit(async (tx) => {
      const message = (await tx.doc(OpeningChatDoc)).messages[target.message];
      const change = message?.role === "assistant" ? message.changes[target.change] : undefined;
      if (message?.role !== "assistant" || change === undefined) {
        throw new GameActionError("找不到这条改动。");
      }
      const draft = await readDraft(tx);
      if (!target.accept) {
        await writeDraft(
          tx,
          playerFacing(() => undoOpeningChange(draft, change)),
        );
        change.status = "undone";
        return;
      }
      const accepted = playerFacing(() => acceptOpeningChange(draft, change));
      await writeDraft(tx, accepted.draft);
      const own = accepted.changes.find(({ path }) => path === change.path);
      // 表里已经是这个值时没有改动可记，但建议照样算采用了。
      message.changes[target.change] = own ?? { ...change, status: "applied" };
      message.changes.push(...accepted.changes.filter((other) => other !== own));
    }, context);
  }

  #assertIdle(): void {
    if (this.#run !== undefined) {
      throw new GameActionError("助手还在回答，请等它说完或先中止。");
    }
  }

  #start(context: Context): void {
    const run: Run = { controller: new AbortController(), preview: "", done: Promise.resolve() };
    this.#run = run;
    run.done = this.#answer(run, context)
      .then(
        (text) => this.#finish({ text, failure: null }, context),
        (error: unknown) =>
          this.#finish(
            {
              text: run.preview,
              failure: run.controller.signal.aborted ? "已中止。" : describeFailure(error),
            },
            context,
          ),
      )
      .finally(() => {
        this.#run = undefined;
        this.#options.notify();
      });
  }

  async #answer(run: Run, context: Context): Promise<string> {
    const { harness, models, reasoning, gameId, notify } = this.#options;
    const [chat, stored] = await Promise.all([
      harness.snapshot(OpeningChatDoc, context),
      harness.snapshot(OpeningImageDoc, context),
    ]);
    const messages = chat?.messages ?? [];
    const asked = messages.findLastIndex(({ role }) => role === "player");
    const draft = await this.draft(context);
    const question = messages[asked];
    const model = await this.#model(chat?.model ?? null, context);
    if (question?.role === "player" && question.images.length > 0) {
      assertSeesImages(model);
    }
    const spoken = withImages(
      messages.slice(Math.max(0, asked - HISTORY_MESSAGES), asked + 1),
      stored?.images ?? {},
    );
    const latest = spoken.at(-1);
    return answerOpening({
      models,
      wiki: this.#options.wiki,
      model,
      reasoning,
      sessionId: gameId,
      history: spoken.slice(0, -1).filter(({ text }) => text !== ""),
      request: {
        role: "user",
        text: openingAssistantRequest(latest?.text ?? "", draft, changesOf(messages)),
        images: latest?.role === "user" ? latest.images : [],
      },
      edit: (edits) => this.#edit(run, edits, context),
      onText: (text) => {
        run.preview = text;
        notify();
      },
      signal: run.controller.signal,
    });
  }

  async #model(choice: string | null, context: Context): Promise<Model<string>> {
    const { models, settlementModel } = this.#options;
    const chosen = choice === null ? undefined : findModel(models, choice);
    return chosen ?? requireModel(models, await settlementModel(context));
  }

  async #edit(run: Run, edits: OpeningValues, context: Context): Promise<string> {
    return this.#options.harness.commit(async (tx) => {
      const { messages } = await tx.doc(OpeningChatDoc);
      const answer = lastAnswer(messages);
      if (answer === undefined) {
        throw new Error("没有正在进行的回答。");
      }
      const before = await readDraft(tx);
      const { draft, changes } = assistOpening(before, edits, changesOf(messages));
      // 中止之后不再改表：开始游戏前会先中止并等待。
      run.controller.signal.throwIfAborted();
      await writeDraft(tx, draft);
      answer.changes.push(...changes);
      return openingEditReport(before, draft, changes);
    }, context);
  }

  async #finish(
    outcome: Pick<AssistantChatMessage, "text" | "failure">,
    context: Context,
  ): Promise<void> {
    await this.#options.harness.commit(async (tx) => {
      const answer = lastAnswer((await tx.doc(OpeningChatDoc)).messages);
      if (answer !== undefined) {
        answer.text = outcome.text;
        answer.failure = outcome.failure;
      }
    }, context);
  }
}

/** 不拦的话，模型库会悄悄把图换成一句占位文字，玩家看不出模型没看到图。 */
function assertSeesImages(model: Model<string>): void {
  if (!model.input.includes("image")) {
    throw new GameActionError(`${model.name} 看不了图片。请在「设置」里给助手换一个能看图的模型。`);
  }
}

function withImages(
  messages: readonly ChatMessage[],
  stored: Readonly<Record<string, string>>,
): SpokenMessage[] {
  const kept = new Set(
    messages
      .flatMap((message) => (message.role === "player" ? message.images : []))
      .slice(-MAX_REQUEST_IMAGES),
  );
  return messages.map((message) =>
    message.role === "assistant"
      ? { role: "assistant", text: message.text }
      : {
          role: "user",
          text: message.text === "" ? IMAGE_ONLY : message.text,
          images: message.images.flatMap((id) => {
            const data = kept.has(id) ? stored[id] : undefined;
            return data === undefined ? [] : [imageContent(data)];
          }),
        },
  );
}

async function readDraft(tx: Tx): Promise<OpeningDraft> {
  return parseOpeningDraft((await tx.doc(OpeningDraftDoc)).sheet ?? {});
}

async function writeDraft(tx: Tx, draft: OpeningDraft): Promise<void> {
  (await tx.doc(OpeningDraftDoc)).sheet = toJsonObject(draft);
}

function lastAnswer(messages: ChatMessage[]): AssistantChatMessage | undefined {
  const last = messages.at(-1);
  return last?.role === "assistant" ? last : undefined;
}

function changesOf(messages: readonly ChatMessage[]): OpeningChange[] {
  return messages.flatMap((message) => (message.role === "assistant" ? message.changes : []));
}

function messageView(message: ChatMessage, run: Run | undefined): ChatMessageView {
  if (message.role === "player") {
    return message;
  }
  return {
    role: message.role,
    text: run === undefined ? message.text : run.preview,
    failure: run === undefined ? message.failure : null,
    changes: message.changes.map(({ path, label, beforeText, afterText, status }) => ({
      path,
      label,
      beforeText,
      afterText,
      status,
    })),
  };
}

function describeFailure(error: unknown): string {
  return `没能回答：${error instanceof Error ? error.message : String(error)}`;
}
