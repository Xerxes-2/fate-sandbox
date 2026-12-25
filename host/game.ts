import type { Context } from "@earendil-works/chord/context";
import type { ModelThinkingLevel, Models } from "@earendil-works/pi-ai";
import type {
  Conversation,
  ConversationId,
  EntryId,
  EntryRecord,
  Harness,
  JsonObject,
  ModelRef,
  Storage,
  Tx,
  UserInput,
} from "@earendil-works/pi-durable";

import type { CanonWiki } from "../engine/world-data/wiki-page.ts";
import type { BranchOrigin } from "./documents.ts";
import type { RenderProgress } from "./prose-renderer.ts";
import type { RenderTask } from "./render-task.ts";
import type { StateSlots } from "./state-slots.ts";

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  createRegistry,
  Harness as DurableHarness,
  LiveDoc,
  UserEntry,
} from "@earendil-works/pi-durable";

import { type OpeningDraft, sealOpeningSheet } from "../engine/core/campaign/opening-sheet.ts";
import { beginTurnTrace } from "../engine/debug/api-trace.ts";
import { openingBriefing, openingInvocation } from "../engine/prompt-assembly/opening-request.ts";
import { parseSkillInvocation } from "../engine/prompt-assembly/skill-invocation.ts";
import { expandSkillInvocation } from "../engine/prompt-assembly/skill-library.ts";
import { type BookOptions, buildBook } from "./book.ts";
import { readBranch, readTurns } from "./branch.ts";
import {
  GameDoc,
  GameStateDoc,
  OpeningSheetDoc,
  ProseEntry,
  RenderChoiceDoc,
} from "./documents.ts";
import { createFateExtension } from "./fate-extension.ts";
import { GameActionError, playerFacing } from "./game-action-error.ts";
import { type BranchProgress, buildGameView, type GameView, measureBranch } from "./game-view.ts";
import { toJsonObject } from "./json.ts";
import { requireModel } from "./model-text.ts";
import { OpeningDesk } from "./opening-desk.ts";
import {
  findModel,
  isTemperature,
  readRenderDefaults,
  type RenderChoice,
} from "./render-settings.ts";
import { RENDER_TASK_NAME } from "./render-task.ts";
import { guardSettlementModels } from "./settlement-request.ts";

export interface GameOptions {
  id: string;
  storage: Storage;
  models: Models;
  wiki: CanonWiki;
  /** 新存档使用的结算模型；已有存档沿用自己记录的模型。 */
  model: ModelRef;
  thinking: ThinkingPlan;
  title: string;
  debugTools: boolean;
  warn: (message: string) => void;
}

/** 开局要一次定下人物与关系，想得更久；之后的回合以响应速度为先。 */
export interface ThinkingPlan {
  opening: ModelThinkingLevel;
  play: ModelThinkingLevel;
}

export const DEFAULT_THINKING: ThinkingPlan = { opening: "high", play: "low" };

/**
 * 一份存档：一个 durable Harness，分支即 conversation。回退、重写都只分叉，
 * 从不改写历史，所以旧分支连同它的 Game State 始终完整。
 */
export class Game {
  readonly id: string;
  readonly #harness: Harness;
  readonly #options: GameOptions;
  readonly #slots: StateSlots;
  readonly #renderTask: RenderTask;
  readonly #progress: Map<ConversationId, RenderProgress>;
  readonly #listeners: Set<() => void>;
  readonly #renderDefaults: RenderChoice;
  readonly #desk: OpeningDesk;
  readonly #closing = new AbortController();
  #title: string;
  #active: Conversation;
  /** 非当前分支不会再变，进度只算一次；否则流式推送时每次都要重读所有分支。 */
  readonly #branchProgress = new Map<ConversationId, Promise<BranchProgress>>();
  #queue: Promise<unknown> = Promise.resolve();

  private constructor(parts: {
    options: GameOptions;
    harness: Harness;
    slots: StateSlots;
    renderTask: RenderTask;
    progress: Map<ConversationId, RenderProgress>;
    listeners: Set<() => void>;
    active: Conversation;
  }) {
    this.id = parts.options.id;
    this.#options = parts.options;
    this.#title = parts.options.title;
    this.#renderDefaults = readRenderDefaults(parts.options.warn);
    this.#harness = parts.harness;
    this.#slots = parts.slots;
    this.#renderTask = parts.renderTask;
    this.#progress = parts.progress;
    this.#listeners = parts.listeners;
    this.#active = parts.active;
    const { play } = parts.options.thinking;
    this.#desk = new OpeningDesk({
      harness: parts.harness,
      models: parts.options.models,
      wiki: parts.options.wiki,
      gameId: parts.options.id,
      reasoning: play === "off" ? undefined : play,
      settlementModel: async (context) => (await this.#active.agent(context)).model,
      notify: () => this.#notify(),
    });
  }

  static async open(options: GameOptions, context: Context = BACKGROUND_CONTEXT): Promise<Game> {
    const progress = new Map<ConversationId, RenderProgress>();
    const listeners = new Set<() => void>();
    const notify = (): void => {
      for (const listener of listeners) {
        listener();
      }
    };
    const fate = createFateExtension({
      models: options.models,
      wiki: options.wiki,
      debugTools: options.debugTools,
      warn: options.warn,
      onProgress: (conversationId, value) => {
        if (value === undefined) {
          progress.delete(conversationId);
        } else {
          progress.set(conversationId, value);
        }
        notify();
      },
    });
    const registry = createRegistry();
    registry.install(fate.extension);
    const harness = await DurableHarness.open(
      options.storage,
      {
        models: guardSettlementModels(options.models),
        registry,
        settings: { toolExecution: "sequential", compaction: { enabled: false } },
        onReport: (report) => {
          const error = report.error;
          options.warn(`${report.kind}: ${error instanceof Error ? error.message : String(error)}`);
        },
      },
      context,
    );
    const root = await harness.root(context, {
      agent: { model: options.model, thinkingLevel: options.thinking.opening },
    });
    const activeId = await harness.commit(async (tx) => {
      const game = await tx.doc(GameDoc);
      if (game.activeBranch === null) {
        game.activeBranch = root.id;
        game.branches.push({
          id: root.id,
          origin: "opening",
          createdAt: Date.now(),
          label: null,
        });
      }
      return game.activeBranch;
    }, context);
    const active = await harness.conversation(activeId, context);
    if (active === undefined) {
      throw new Error(`存档 ${options.id} 的当前分支不存在：${activeId}`);
    }
    harness.observeCommits({
      advance: (publication) => {
        if (publication.changes.length > 0) {
          notify();
        }
      },
      end: () => undefined,
    });
    return new Game({ options, harness, ...fate, progress, listeners, active });
  }

  /** 存档关闭时触发；之后不会再有通知，也不能再读取。 */
  get closed(): AbortSignal {
    return this.#closing.signal;
  }

  get title(): string {
    return this.#title;
  }

  rename(title: string): void {
    this.#title = title;
    this.#notify();
  }

  /** 任何可见内容可能变化时回调；调用方自行合并频繁通知。 */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  async view(context: Context = BACKGROUND_CONTEXT): Promise<GameView> {
    const active = this.#active;
    const [game, render, opening, entries, live, state, agent, renderActive] = await Promise.all([
      this.#harness.snapshot(GameDoc, context),
      this.#harness.snapshot(RenderChoiceDoc, context),
      this.#desk.view(context),
      readBranch(active, context),
      this.#harness.snapshot(LiveDoc, active.id, context),
      this.#harness.snapshot(GameStateDoc, active.id, context),
      active.agent(context),
      this.#harness.commit((tx) => hasLiveRender(tx, active.id), context),
    ]);
    const branches = game?.branches ?? [];
    const slot =
      (state?.state ?? null) === null
        ? undefined
        : await this.#slots.open(this.#harness, active.id, context);
    return buildGameView({
      id: this.id,
      title: this.#title,
      model: agent.model === undefined ? "" : `${agent.model.provider}/${agent.model.modelId}`,
      render: {
        choice: render ?? { model: null, temperature: null },
        defaults: this.#renderDefaults,
      },
      activeBranch: active.id,
      branches,
      branchProgress: new Map(
        await Promise.all(
          branches
            .filter((branch) => branch.id !== active.id)
            .map(async ({ id }) => [id, await this.#progressOf(id, context)] as const),
        ),
      ),
      entries,
      live,
      renderActive,
      progress: this.#progress.get(active.id),
      publicState: slot?.state.public,
      opening,
    });
  }

  /** 当前分支的成书文本；只含玩家已经读到的正文和自己的输入。 */
  async book(
    options: Omit<BookOptions, "title">,
    context: Context = BACKGROUND_CONTEXT,
  ): Promise<string> {
    const turns = readTurns(await readBranch(this.#active, context));
    const book = buildBook(turns, { ...options, title: this.#title });
    if (book === undefined) {
      throw new GameActionError("当前分支还没有正文可以导出。");
    }
    return book;
  }

  /** 保存玩家在开局表单上的改动，按字段路径给出。 */
  saveOpening(edits: unknown): Promise<void> {
    return this.#exclusive((context) => this.#desk.save(edits, context));
  }

  /** 这份存档的开局表，开局之后也留着；只读表单，旧版本留下的存档也取得出来。 */
  openingDraft(): Promise<OpeningDraft> {
    return this.#desk.draft(BACKGROUND_CONTEXT);
  }

  /** 玩家发给开局助手的一张图。 */
  chatImage(id: string): Promise<string | undefined> {
    return this.#desk.image(id, BACKGROUND_CONTEXT);
  }

  /** 跟开局助手说一句话；回答在后台进行，不占用玩家操作的队列。 */
  chat(message: { text: string; images: unknown }): Promise<void> {
    return this.#exclusive(async (context) => {
      await this.#assertNotStarted(context);
      await this.#desk.send(message, context);
    });
  }

  retryChat(): Promise<void> {
    return this.#exclusive(async (context) => {
      await this.#assertNotStarted(context);
      await this.#desk.retry(context);
    });
  }

  /** 中止开局助手的回答。不排队：它就是用来打断的。 */
  abortChat(): Promise<void> {
    return this.#desk.stop();
  }

  setChatModel(model: string | null): Promise<void> {
    return this.#exclusive((context) => this.#desk.setModel(model, context));
  }

  /** 采用助手的建议，或撤销它的一条改动。 */
  decideOpeningChange(target: { message: number; change: number; accept: boolean }): Promise<void> {
    return this.#exclusive((context) => this.#desk.decide(target, context));
  }

  /** 用保存好的开局表开始这一局；只在当前分支还没有任何回合时可用。 */
  start(): Promise<void> {
    return this.#exclusive(async (context) => {
      await this.#assertIdle(context);
      await this.#assertNotStarted(context);
      const draft = await this.#desk.draft(context);
      playerFacing(() => sealOpeningSheet(draft));
      // 先核对再打断助手：表不合格时，聊到一半的话不该被切断。
      await this.#desk.stop();
      const final = await this.#desk.draft(context);
      const sheet = playerFacing(() => sealOpeningSheet(final));
      await this.#sealSheet(toJsonObject(final), context);
      await this.#send(
        expandSkillInvocation(openingInvocation(sheet), openingBriefing(sheet)),
        context,
      );
    });
  }

  submit(text: string): Promise<void> {
    return this.#exclusive(async (context) => {
      await this.#assertIdle(context);
      const content = expandPlayerInput(text);
      const state = await this.#harness.snapshot(GameStateDoc, this.#active.id, context);
      if ((state?.state ?? null) !== null && isOpeningInvocation(content)) {
        throw new GameActionError(
          "这一局已经开始了。想重新开局，请回到第一次行动之前，或新建一个存档。",
        );
      }
      if (isOpeningInvocation(content)) {
        // 手写的开局不经过表单，不能沿用这条分支上一次没开成的那份。
        await this.#sealSheet(null, context);
      }
      await this.#send(content, context);
    });
  }

  /** 中止当前分支上正在进行的结算或渲染。不排队：它就是用来打断的。 */
  async abort(context: Context = BACKGROUND_CONTEXT): Promise<void> {
    await this.#active.abort(context);
  }

  /** 回到某次玩家输入之前；原分支保留。 */
  rewind(inputId: EntryId): Promise<void> {
    return this.#exclusive(async (context) => {
      await this.#assertIdle(context);
      await this.#branchBefore(inputId, context);
    });
  }

  /** 从最后一次玩家输入重新结算；用于失败或被中止的回合。 */
  retry(): Promise<void> {
    return this.#exclusive(async (context) => {
      await this.#assertIdle(context);
      const last = readTurns(await readBranch(this.#active, context)).at(-1);
      if (last === undefined) {
        throw new GameActionError("当前分支还没有玩家输入。");
      }
      const opening = await this.#harness.snapshot(OpeningSheetDoc, this.#active.id, context);
      await this.#branchBefore(last.inputId, context);
      // 重试第一轮会开一条空白分支，定稿的开局表要跟过去。
      await this.#sealSheet(opening?.sheet ?? null, context);
      await this.#send(last.content, context);
    });
  }

  /** 事实不变，重写最近一轮正文；旧正文留在原分支。 */
  reroll(): Promise<void> {
    return this.#exclusive(async (context) => {
      await this.#assertIdle(context);
      const last = readTurns(await readBranch(this.#active, context)).at(-1);
      if (last?.delivery === undefined) {
        throw new GameActionError("最近一轮没有可以重写的正文。");
      }
      if (last.settlement?.turn.kind !== "narrative") {
        throw new GameActionError("场外回答不经过渲染，没有可以重写的正文。");
      }
      const at = last.entries[last.entries.findIndex((entry) => ProseEntry.is(entry)) - 1];
      if (at === undefined) {
        throw new Error(`找不到正文的前一条目：${last.inputId}`);
      }
      await this.#fork(at.id, "reroll", context, (tx, id) =>
        this.#startRender(tx, id, `reroll-${id}`),
      );
    });
  }

  /** 交付已结算但尚未渲染的回合（上次渲染被中止）。 */
  render(): Promise<void> {
    return this.#exclusive(async (context) => {
      await this.#assertIdle(context);
      await this.#harness.commit((tx) => this.#startRender(tx, this.#active.id, null), context);
    });
  }

  switchBranch(id: ConversationId): Promise<void> {
    return this.#exclusive(async (context) => {
      await this.#assertIdle(context);
      const target = await this.#harness.conversation(id, context);
      const game = await this.#harness.snapshot(GameDoc, context);
      if (target === undefined || game?.branches.some((branch) => branch.id === id) !== true) {
        throw new GameActionError("分支不存在。");
      }
      await this.#harness.commit(async (tx) => {
        (await tx.doc(GameDoc)).activeBranch = id;
      }, context);
      this.#activate(target);
    });
  }

  /** 给分支起名；空名字恢复成按进度显示。 */
  renameBranch(id: ConversationId, label: string): Promise<void> {
    return this.#exclusive(async (context) => {
      await this.#harness.commit(async (tx) => {
        const branch = (await tx.doc(GameDoc)).branches.find((candidate) => candidate.id === id);
        if (branch === undefined) {
          throw new GameActionError("分支不存在。");
        }
        branch.label = label.trim() === "" ? null : label.trim();
      }, context);
    });
  }

  setModel(model: ModelRef): Promise<void> {
    return this.#exclusive(async (context) => {
      requireModel(this.#options.models, model);
      await this.#active.configure({ model }, context);
    });
  }

  /** 本局的文笔模型与温度，对所有分支生效；进行中的渲染不受影响。 */
  setRender({ model, temperature }: RenderChoice): Promise<void> {
    return this.#exclusive(async (context) => {
      if (model !== null && findModel(this.#options.models, model) === undefined) {
        throw new GameActionError(`模型不可用：${model}`);
      }
      if (temperature !== null && !isTemperature(temperature)) {
        throw new GameActionError("温度必须在 0 到 2 之间。");
      }
      await this.#harness.commit(async (tx) => {
        const doc = await tx.doc(RenderChoiceDoc);
        doc.model = model;
        doc.temperature = temperature;
      }, context);
    });
  }

  /** 等到当前分支没有结算或渲染在进行，开局助手也说完了。 */
  async waitForIdle(context: Context = BACKGROUND_CONTEXT): Promise<void> {
    await this.#queue;
    await this.#desk.waitForIdle();
    await this.#active.waitForIdle(context);
  }

  async close(context: Context = BACKGROUND_CONTEXT): Promise<void> {
    this.#listeners.clear();
    this.#closing.abort();
    await this.#desk.stop();
    await this.#harness.close(context);
  }

  #notify(): void {
    for (const listener of this.#listeners) {
      listener();
    }
  }

  async #assertIdle(context: Context): Promise<void> {
    const live = await this.#harness.snapshot(LiveDoc, this.#active.id, context);
    const rendering = await this.#harness.commit(
      (tx) => hasLiveRender(tx, this.#active.id),
      context,
    );
    if (live?.run !== undefined || rendering) {
      throw new GameActionError("本轮还在进行，请等待完成或先中止。");
    }
  }

  async #assertNotStarted(context: Context): Promise<void> {
    if (readTurns(await readBranch(this.#active, context)).length > 0) {
      throw new GameActionError("这一局已经开始了。");
    }
  }

  async #sealSheet(sheet: JsonObject | null, context: Context): Promise<void> {
    const id = this.#active.id;
    await this.#harness.commit(async (tx) => {
      (await tx.doc(OpeningSheetDoc, id)).sheet = sheet;
    }, context);
  }

  async #send(content: UserInput, context: Context): Promise<void> {
    const state = await this.#harness.snapshot(GameStateDoc, this.#active.id, context);
    const { opening, play } = this.#options.thinking;
    const thinkingLevel = (state?.state ?? null) === null ? opening : play;
    if ((await this.#active.agent(context)).thinkingLevel !== thinkingLevel) {
      await this.#active.configure({ thinkingLevel }, context);
    }
    beginTurnTrace(new Date().toISOString());
    await this.#active.submit({ type: "input", content, whenBusy: "reject" }, context);
  }

  async #branchBefore(inputId: EntryId, context: Context): Promise<void> {
    const entries = await readBranch(this.#active, context);
    const index = entries.findIndex((entry) => entry.id === inputId && UserEntry.is(entry));
    if (index === -1) {
      throw new GameActionError("当前分支上没有这次输入。");
    }
    const previous: EntryRecord | undefined = entries[index - 1];
    if (previous !== undefined) {
      await this.#fork(previous.id, "rewind", context);
      return;
    }
    const agent = await this.#active.agent(context);
    const blank = await this.#harness.createConversation(
      {
        ownership: { kind: "ownerless" },
        agent: { model: agent.model ?? this.#options.model, thinkingLevel: agent.thinkingLevel },
        init: (tx, id) => activateBranch(tx, id, "rewind"),
      },
      context,
    );
    this.#activate(blank);
  }

  async #fork(
    at: EntryId,
    origin: BranchOrigin,
    context: Context,
    init?: (tx: Tx, id: ConversationId) => Promise<void>,
  ): Promise<void> {
    const forked = await this.#active.fork(
      at,
      {
        ownership: { kind: "ownerless" },
        init: async (tx, id) => {
          await activateBranch(tx, id, origin);
          await init?.(tx, id);
        },
      },
      context,
    );
    this.#activate(forked);
  }

  #activate(next: Conversation): void {
    this.#branchProgress.delete(this.#active.id);
    this.#branchProgress.delete(next.id);
    this.#active = next;
  }

  #progressOf(id: ConversationId, context: Context): Promise<BranchProgress> {
    const known = this.#branchProgress.get(id);
    if (known !== undefined) {
      return known;
    }
    const measuring = this.#harness.conversation(id, context).then(async (conversation) => {
      if (conversation === undefined) {
        throw new Error(`存档 ${this.id} 的分支不存在：${id}`);
      }
      return measureBranch(readTurns(await readBranch(conversation, context)));
    });
    this.#branchProgress.set(id, measuring);
    return measuring;
  }

  async #startRender(
    tx: Tx,
    conversationId: ConversationId,
    variantKey: string | null,
  ): Promise<void> {
    await tx.createTask(
      this.#renderTask,
      { variantKey },
      { ownership: { kind: "conversation" }, conversationId },
    );
  }

  /** 玩家操作逐个执行，避免双击在两个分支上各开一轮。 */
  #exclusive(run: (context: Context) => Promise<void>): Promise<void> {
    const result = this.#queue.then(() => run(BACKGROUND_CONTEXT));
    this.#queue = result.catch(() => undefined);
    return result;
  }
}

async function activateBranch(tx: Tx, id: ConversationId, origin: BranchOrigin): Promise<void> {
  const game = await tx.doc(GameDoc);
  game.branches.push({ id, origin, createdAt: Date.now(), label: null });
  game.activeBranch = id;
}

async function hasLiveRender(tx: Tx, conversationId: ConversationId): Promise<boolean> {
  const page = await tx.scanTasks(
    { conversationId, kind: RENDER_TASK_NAME, order: "descending" },
    1,
  );
  const latest = page.items[0];
  return latest !== undefined && latest.state.status !== "terminal";
}

/** 在旧剧情上再开一局会让新开场接着旧正文写。 */
function isOpeningInvocation(content: string): boolean {
  return parseSkillInvocation(content)?.name === "start-game";
}

const SKILL_COMMAND = /^\/skill:([a-z0-9-]+)(?:\s+([\s\S]+))?$/u;

function expandPlayerInput(text: string): string {
  const trimmed = text.trim();
  if (trimmed === "") {
    throw new GameActionError("输入不能为空。");
  }
  const command = SKILL_COMMAND.exec(trimmed);
  const name = command?.[1];
  if (name === undefined) {
    return trimmed;
  }
  const argumentsText = command?.[2]?.trim();
  return playerFacing(() =>
    expandSkillInvocation(argumentsText === undefined ? { name } : { name, argumentsText }),
  );
}
