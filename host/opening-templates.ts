import { type OpeningDraft, parseOpeningDraft } from "../engine/core/campaign/opening-sheet.ts";
import { isRecord } from "../engine/core/utils/typebox-validation.ts";
import { GameActionError } from "./game-action-error.ts";
import { readJsonFile, writeJsonFile } from "./json-file.ts";

const MAX_NAME_CHARS = 60;

interface StoredTemplate {
  name: string;
  /** 用到时才解析：某一份读不了，不该连累其他几份。 */
  sheet: unknown;
}

/** 玩家存下的开局表，网页上叫「预设」。只有表单内容，不含和助手的对话；名字就是编号。 */
export class OpeningTemplates {
  readonly #path: string;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(path: string) {
    this.#path = path;
  }

  async names(): Promise<string[]> {
    return (await this.#read()).map(({ name }) => name);
  }

  async get(name: string): Promise<OpeningDraft> {
    return parseOpeningDraft(findTemplate(await this.#read(), name).sheet);
  }

  /** 同名时只有玩家确认过（`replace`）才覆盖。 */
  save(name: string, sheet: OpeningDraft, replace: boolean): Promise<void> {
    return this.#update((templates) => {
      const title = templateName(name);
      const existing = templates.find((template) => template.name === title);
      if (existing === undefined) {
        return [...templates, { name: title, sheet }];
      }
      if (!replace) {
        throw new GameActionError(`已经有叫「${title}」的预设了。`);
      }
      return templates.map((template) =>
        template === existing ? { name: title, sheet } : template,
      );
    });
  }

  rename(name: string, to: string): Promise<void> {
    return this.#update((templates) => {
      const title = templateName(to);
      const renamed = findTemplate(templates, name);
      if (templates.some((template) => template !== renamed && template.name === title)) {
        throw new GameActionError(`已经有叫「${title}」的预设了。`);
      }
      return templates.map((template) =>
        template === renamed ? { ...template, name: title } : template,
      );
    });
  }

  remove(name: string): Promise<void> {
    return this.#update((templates) => {
      const removed = findTemplate(templates, name);
      return templates.filter((template) => template !== removed);
    });
  }

  /** 改动逐个执行，避免互相覆盖。 */
  #update(change: (templates: readonly StoredTemplate[]) => StoredTemplate[]): Promise<void> {
    const result = this.#queue.then(async () =>
      writeJsonFile(this.#path, change(await this.#read())),
    );
    this.#queue = result.catch(() => undefined);
    return result;
  }

  async #read(): Promise<StoredTemplate[]> {
    const raw = (await readJsonFile(this.#path)) ?? [];
    if (!Array.isArray(raw)) {
      throw new Error(`${this.#path} 必须是数组。`);
    }
    return raw.map((entry: unknown) => {
      if (!isRecord(entry) || typeof entry["name"] !== "string") {
        throw new Error(`${this.#path} 里有一份预设没有名字。`);
      }
      return { name: entry["name"], sheet: entry["sheet"] };
    });
  }
}

function findTemplate(templates: readonly StoredTemplate[], name: string): StoredTemplate {
  const found = templates.find((template) => template.name === name);
  if (found === undefined) {
    throw new GameActionError(`预设不存在：${name}`);
  }
  return found;
}

function templateName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === "") {
    throw new GameActionError("预设名不能为空。");
  }
  if (trimmed.length > MAX_NAME_CHARS) {
    throw new GameActionError(`预设名最多 ${MAX_NAME_CHARS} 字。`);
  }
  return trimmed;
}
