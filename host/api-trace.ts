import type { RendererMessage } from "../engine/render/render-turn.ts";

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { isRecord } from "../engine/core/utils/typebox-validation.ts";

const TRACE_DISABLED_ENV_VALUE = "0";

/**
 * 调试用：把当前回合每次发给模型的完整输入写进 `runtime/debug/<存档>/`，
 * `settlement-N.md` 是结算，`render-N.md` 是首写、返工和重写。每份存档一个目录，
 * 同时开着的几局互不覆盖。内容含幕后信息，不得发给浏览器。
 */
export class ApiTrace {
  readonly #directory: string;
  readonly #warn: (message: string) => void;
  readonly #enabled = isApiTraceEnabled();
  #settlements = 0;
  #renders = 0;

  constructor(gameId: string, warn: (message: string) => void) {
    this.#directory = traceDirectory(gameId);
    this.#warn = warn;
  }

  /** 每次玩家输入前清掉上一轮的快照。 */
  beginTurn(): void {
    this.#settlements = 0;
    this.#renders = 0;
    this.#write(() => rmSync(this.#directory, { recursive: true, force: true }));
  }

  settlement(systemPrompt: string, messages: readonly unknown[]): void {
    this.#settlements += 1;
    this.#save(`settlement-${this.#settlements}`, "结算", systemPrompt, messages);
  }

  /** `label` 说明这一次是首写还是第几次返工。 */
  render(systemPrompt: string, messages: readonly RendererMessage[], label: string): void {
    this.#renders += 1;
    this.#save(
      `render-${this.#renders}`,
      label,
      systemPrompt,
      messages.map(({ role, text }) => ({ role, content: text })),
    );
  }

  #save(name: string, title: string, systemPrompt: string, messages: readonly unknown[]): void {
    this.#write(() => {
      mkdirSync(this.#directory, { recursive: true });
      const transcript = renderTranscript(`${name}：${title}`, systemPrompt, messages);
      writeFileSync(join(this.#directory, `${name}.md`), transcript);
    });
  }

  /** 快照写不成只提醒，不影响这一局。 */
  #write(run: () => void): void {
    if (!this.#enabled) {
      return;
    }
    try {
      run();
    } catch (error) {
      this.#warn(`调试快照写入失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

/** 设置 FATE_DEBUG_API=0 可关闭；测试环境始终禁用，避免测试写入 runtime。 */
export function isApiTraceEnabled(environment: NodeJS.ProcessEnv = process.env): boolean {
  return (
    environment["NODE_TEST_CONTEXT"] === undefined &&
    environment["FATE_DEBUG_API"]?.trim() !== TRACE_DISABLED_ENV_VALUE
  );
}

/** 一份存档的快照目录；删除存档时一并删掉。 */
export function traceDirectory(gameId: string): string {
  return join("runtime", "debug", gameId);
}

/** 把 system prompt + 消息序列渲染成可读 markdown transcript。 */
export function renderTranscript(
  title: string,
  systemPrompt: string,
  messages: readonly unknown[],
): string {
  const lines = [
    `# ${title}`,
    "",
    `消息数：${messages.length} · system 字符：${systemPrompt.length}`,
    "",
    "## SYSTEM",
    "```",
    systemPrompt,
    "```",
    "",
  ];
  messages.forEach((message, index) => {
    if (!isRecord(message)) {
      return;
    }
    const role = typeof message["role"] === "string" ? message["role"] : "?";
    lines.push(`## [${index + 1}] ${role}`, ...renderContent(message), "");
  });
  return lines.join("\n");
}

function renderContent(message: Record<string, unknown>): string[] {
  const out: string[] = [];
  const content = message["content"];
  if (typeof content === "string") {
    out.push(content);
    return out;
  }
  if (!Array.isArray(content)) {
    out.push("_(无 content)_");
    return out;
  }
  for (const part of content) {
    if (!isRecord(part)) {
      continue;
    }
    const type = part["type"];
    if (type === "text" && typeof part["text"] === "string") {
      out.push(part["text"]);
    } else if (type === "toolCall") {
      out.push(`→ tool: ${String(part["name"])}`, "```json", safeJson(part["arguments"]), "```");
    } else if (type === "thinking") {
      out.push("_[thinking]_");
    } else {
      out.push(`_[${String(type)}]_`);
    }
  }
  return out;
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
}
