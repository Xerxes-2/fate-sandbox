import type { Models } from "@earendil-works/pi-ai";
import type { ModelRef } from "@earendil-works/pi-durable";

import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { isRecord } from "../engine/core/utils/typebox-validation.ts";
import { Game, GameActionError, type ThinkingPlan } from "./game.ts";

const SAVE_SUFFIX = ".sqlite";
const TITLES_FILE = "titles.json";
const SAVE_ID = /^[a-z0-9-]+$/u;

export interface GameSummary {
  id: string;
  title: string;
  updatedAt: number;
}

export interface GameLibraryOptions {
  directory: string;
  models: Models;
  model: ModelRef;
  thinking: ThinkingPlan;
  debugTools: boolean;
  warn: (message: string) => void;
}

/** 存档目录：每局一个 SQLite 文件，标题单独存放，列目录时不必打开每份存档。 */
export class GameLibrary {
  readonly #options: GameLibraryOptions;
  readonly #open = new Map<string, Promise<Game>>();

  constructor(options: GameLibraryOptions) {
    this.#options = options;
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

  async create(title: string): Promise<Game> {
    await mkdir(this.#options.directory, { recursive: true });
    const id = `${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}`;
    const titles = await this.#titles();
    titles[id] = title.trim() === "" ? "未命名" : title.trim();
    // 先写临时文件再改名：中途退出也不会留下半份标题表。
    const path = join(this.#options.directory, TITLES_FILE);
    await writeFile(`${path}.tmp`, `${JSON.stringify(titles, null, 2)}\n`, "utf-8");
    await rename(`${path}.tmp`, path);
    return this.#load(id, titles[id]);
  }

  async get(id: string): Promise<Game> {
    const opened = this.#open.get(id);
    if (opened !== undefined) {
      return opened;
    }
    const summary = SAVE_ID.test(id)
      ? (await this.list()).find((game) => game.id === id)
      : undefined;
    if (summary === undefined) {
      throw new GameActionError(`存档不存在：${id}`);
    }
    return this.#load(id, summary.title);
  }

  async close(): Promise<void> {
    const games = await Promise.allSettled(Array.from(this.#open.values()));
    await Promise.all(
      games.flatMap((game) => (game.status === "fulfilled" ? [game.value.close()] : [])),
    );
    this.#open.clear();
  }

  #load(id: string, title: string): Promise<Game> {
    const existing = this.#open.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const { directory, models, model, thinking, debugTools, warn } = this.#options;
    const opening = openNodeSqliteStorage(join(directory, `${id}${SAVE_SUFFIX}`)).then((storage) =>
      Game.open({
        id,
        title,
        storage,
        models,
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

  async #titles(): Promise<Record<string, string>> {
    let source: string;
    try {
      source = await readFile(join(this.#options.directory, TITLES_FILE), "utf-8");
    } catch (error) {
      if (isRecord(error) && error["code"] === "ENOENT") {
        return {};
      }
      throw error;
    }
    const raw: unknown = JSON.parse(source);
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
