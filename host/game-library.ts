import type { Models } from "@earendil-works/pi-ai";
import type { ModelRef } from "@earendil-works/pi-durable";

import type { CanonWiki } from "../engine/world-data/wiki-page.ts";

import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

import { isRecord } from "../engine/core/utils/typebox-validation.ts";
import { traceDirectory } from "./api-trace.ts";
import { GameActionError } from "./game-action-error.ts";
import { Game, type ThinkingPlan } from "./game.ts";
import { readJsonFile, writeJsonFile } from "./json-file.ts";
import { OpeningTemplates } from "./opening-templates.ts";

const SAVE_SUFFIX = ".sqlite";
/** SQLite 可能留在存档旁边的附属文件。 */
const SAVE_FILE_SUFFIXES = [SAVE_SUFFIX, `${SAVE_SUFFIX}-wal`, `${SAVE_SUFFIX}-shm`];
const TITLES_FILE = "titles.json";
const TEMPLATES_FILE = "opening-templates.json";
const SAVE_ID = /^[a-z0-9-]+$/u;

export interface GameSummary {
  id: string;
  title: string;
  updatedAt: number;
}

export interface GameLibraryOptions {
  directory: string;
  models: Models;
  wiki: CanonWiki;
  model: ModelRef;
  thinking: ThinkingPlan;
  debugTools: boolean;
  warn: (message: string) => void;
}

/** 存档目录：每局一个 SQLite 文件，标题单独存放，列目录时不必打开每份存档。 */
export class GameLibrary {
  readonly templates: OpeningTemplates;
  readonly #options: GameLibraryOptions;
  readonly #open = new Map<string, Promise<Game>>();
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: GameLibraryOptions) {
    this.#options = options;
    this.templates = new OpeningTemplates(join(options.directory, TEMPLATES_FILE));
  }

  async list(): Promise<GameSummary[]> {
    await mkdir(this.#options.directory, { recursive: true });
    const titles = await this.#titles();
    const files = (await readdir(this.#options.directory)).filter((name) =>
      name.endsWith(SAVE_SUFFIX),
    );
    const games = await Promise.all(
      files.map(async (name) => {
        const id = name.slice(0, -SAVE_SUFFIX.length);
        const { mtimeMs } = await stat(join(this.#options.directory, name));
        return { id, title: titles[id] ?? id, updatedAt: mtimeMs };
      }),
    );
    return games.toSorted((left, right) => right.updatedAt - left.updatedAt);
  }

  create(title: string): Promise<Game> {
    return this.#exclusive(async () => {
      await mkdir(this.#options.directory, { recursive: true });
      const id = `${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}`;
      const name = title.trim() === "" ? "未命名" : title.trim();
      await this.#writeTitles({ ...(await this.#titles()), [id]: name });
      return this.#load(id, name);
    });
  }

  async get(id: string): Promise<Game> {
    return (
      this.#open.get(id) ??
      this.#exclusive(async () => this.#load(id, (await this.#find(id)).title))
    );
  }

  rename(id: string, title: string): Promise<void> {
    return this.#exclusive(async () => {
      const name = title.trim();
      if (name === "") {
        throw new GameActionError("存档名不能为空。");
      }
      await this.#find(id);
      await this.#writeTitles({ ...(await this.#titles()), [id]: name });
      (await this.#opened(id))?.rename(name);
    });
  }

  /** 永久删除存档及其所有分支；正在进行的回合会被停下。 */
  remove(id: string): Promise<void> {
    return this.#exclusive(async () => {
      await this.#find(id);
      const game = await this.#opened(id);
      this.#open.delete(id);
      await game?.close();
      for (const suffix of SAVE_FILE_SUFFIXES) {
        await rm(join(this.#options.directory, `${id}${suffix}`), { force: true });
      }
      await rm(traceDirectory(id), { recursive: true, force: true });
      const { [id]: _removed, ...titles } = await this.#titles();
      await this.#writeTitles(titles);
    });
  }

  async close(): Promise<void> {
    const games = await Promise.allSettled(Array.from(this.#open.values()));
    await Promise.all(
      games.flatMap((game) => (game.status === "fulfilled" ? [game.value.close()] : [])),
    );
    this.#open.clear();
  }

  /** 改动目录和首次打开逐个执行，避免删除途中又打开同一份存档，或标题互相覆盖。 */
  #exclusive<T>(run: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(run);
    this.#queue = result.catch(() => undefined);
    return result;
  }

  async #find(id: string): Promise<GameSummary> {
    const summary = SAVE_ID.test(id)
      ? (await this.list()).find((game) => game.id === id)
      : undefined;
    if (summary === undefined) {
      throw new GameActionError(`存档不存在：${id}`);
    }
    return summary;
  }

  /** 已打开的存档；打不开的损坏存档按未打开处理，这样仍能改名和删除。 */
  async #opened(id: string): Promise<Game | undefined> {
    const [result] = await Promise.allSettled([this.#open.get(id)]);
    return result.status === "fulfilled" ? result.value : undefined;
  }

  #load(id: string, title: string): Promise<Game> {
    const existing = this.#open.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const { directory, models, wiki, model, thinking, debugTools, warn } = this.#options;
    const opening = openNodeSqliteStorage(join(directory, `${id}${SAVE_SUFFIX}`)).then((storage) =>
      Game.open({
        id,
        title,
        storage,
        models,
        wiki,
        model,
        thinking,
        debugTools,
        warn: (message) => warn(`[${id}] ${message}`),
      }),
    );
    this.#open.set(id, opening);
    // 打开失败不缓存，下次访问重新尝试。
    opening.catch(() => this.#open.delete(id));
    return opening;
  }

  async #writeTitles(titles: Record<string, string>): Promise<void> {
    await writeJsonFile(join(this.#options.directory, TITLES_FILE), titles);
  }

  async #titles(): Promise<Record<string, string>> {
    const raw = (await readJsonFile(join(this.#options.directory, TITLES_FILE))) ?? {};
    if (!isRecord(raw)) {
      throw new Error(`${TITLES_FILE} 必须是对象。`);
    }
    return Object.fromEntries(
      Object.entries(raw).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  }
}
