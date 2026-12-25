import type { ConversationId, EntryId } from "@earendil-works/pi-durable";
import type { IncomingMessage, Server, ServerResponse } from "node:http";

import type { BookFormat } from "./book.ts";
import type { GameLibrary, GameSummary } from "./game-library.ts";
import type { Game } from "./game.ts";

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

import { openingValues } from "../engine/core/campaign/opening-edits.ts";
import { isRecord } from "../engine/core/utils/typebox-validation.ts";
import { openingOptions, type OpeningOptions } from "../engine/prompt-assembly/opening-request.ts";
import { CHAT_IMAGE_TYPE } from "./chat-image.ts";
import { GameActionError } from "./game-action-error.ts";
import { isStandalone } from "./standalone.ts";

const WEB_DIRECTORY = join(import.meta.dirname, "..", "web");
const MAX_BODY_BYTES = 256 * 1024;
/** 发给开局助手的话可以带几张图。 */
const MAX_CHAT_BODY_BYTES = 12 * 1024 * 1024;
/** 流式预览的推送间隔；更密只会让浏览器重排。 */
const PUSH_INTERVAL_MS = 100;
const HEARTBEAT_MS = 25_000;

/** 只服务这几个文件；`.ts` 由 `browserSource` 去掉类型。 */
const ASSETS: Readonly<Record<string, { file: string; type: string }>> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
  "/app.ts": { file: "app.ts", type: "text/javascript; charset=utf-8" },
  "/dom.ts": { file: "dom.ts", type: "text/javascript; charset=utf-8" },
  "/opening-form.ts": { file: "opening-form.ts", type: "text/javascript; charset=utf-8" },
  "/opening-chat.ts": { file: "opening-chat.ts", type: "text/javascript; charset=utf-8" },
  "/image-tray.ts": { file: "image-tray.ts", type: "text/javascript; charset=utf-8" },
  "/markdown.ts": { file: "markdown.ts", type: "text/javascript; charset=utf-8" },
};

export interface LobbyView {
  games: GameSummary[];
  /** 开局预设的名字。 */
  templates: string[];
  models: string[];
  opening: OpeningOptions;
}

export interface WebServerOptions {
  library: GameLibrary;
  listModels: () => Promise<string[]>;
  warn: (message: string) => void;
}

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * 本机单人服务。没有登录，所以边界是：只监听 127.0.0.1，且拒绝 Host 不是本机的
 * 请求（DNS rebinding）和来自其他站点页面的写请求（CSRF）。
 */
export function createWebServer(options: WebServerOptions): Server {
  return createServer((request, response) => {
    route(options, request, response).catch((error: unknown) => {
      const status = errorStatus(error);
      const message = error instanceof Error ? error.message : String(error);
      if (status === 500) {
        options.warn(`${request.method} ${request.url}: ${message}`);
      }
      if (response.headersSent) {
        response.end();
        return;
      }
      sendJson(response, status, { error: message });
    });
  });
}

function errorStatus(error: unknown): number {
  if (error instanceof HttpError) return error.status;
  return error instanceof GameActionError ? 409 : 500;
}

async function route(
  options: WebServerOptions,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const host = assertLocalHost(request);
  const { pathname, searchParams } = new URL(request.url ?? "/", `http://${host}`);
  if (request.method === "GET") {
    const asset = ASSETS[pathname];
    if (asset !== undefined) {
      await sendAsset(response, asset);
      return;
    }
    if (pathname === "/api/lobby") {
      const view: LobbyView = {
        games: await options.library.list(),
        templates: await options.library.templates.names(),
        models: await options.listModels(),
        opening: openingOptions(),
      };
      sendJson(response, 200, view);
      return;
    }
    const events = /^\/api\/games\/([a-z0-9-]+)\/events$/u.exec(pathname)?.[1];
    if (events !== undefined) {
      await streamGame(options, await options.library.get(events), response);
      return;
    }
    const [, imageGame, image] =
      /^\/api\/games\/([a-z0-9-]+)\/chat-images\/([a-f0-9-]+)$/u.exec(pathname) ?? [];
    if (imageGame !== undefined && image !== undefined) {
      await sendChatImage(response, await options.library.get(imageGame), image);
      return;
    }
    const book = /^\/api\/games\/([a-z0-9-]+)\/book$/u.exec(pathname)?.[1];
    if (book !== undefined) {
      await sendBook(response, await options.library.get(book), searchParams);
      return;
    }
  }
  if (request.method === "POST") {
    assertSameOrigin(request, host);
    const body = await readBody(
      request,
      pathname.endsWith("/chat") ? MAX_CHAT_BODY_BYTES : MAX_BODY_BYTES,
    );
    if (pathname === "/api/games") {
      sendJson(response, 201, { id: await createGame(options.library, body) });
      return;
    }
    if (pathname === "/api/templates/rename") {
      await options.library.templates.rename(stringField(body, "name"), stringField(body, "title"));
      sendJson(response, 200, {});
      return;
    }
    if (pathname === "/api/templates/delete") {
      await options.library.templates.remove(stringField(body, "name"));
      sendJson(response, 200, {});
      return;
    }
    const [, id, action] = /^\/api\/games\/([a-z0-9-]+)\/([a-z-]+)$/u.exec(pathname) ?? [];
    if (id !== undefined && action !== undefined) {
      await runSaveAction(options.library, id, action, body);
      sendJson(response, 200, {});
      return;
    }
  }
  throw new HttpError(404, "没有这个地址。");
}

async function createGame(library: GameLibrary, body: Record<string, unknown>): Promise<string> {
  const title = stringField(body, "title");
  if (body["template"] === undefined) {
    return (await library.create(title)).id;
  }
  // 先读预设再建存档：读不了时不留下空存档。
  const draft = await library.templates.get(stringField(body, "template"));
  const game = await library.create(title);
  await game.saveOpening(openingValues(draft));
  return game.id;
}

/** 改名和删除不打开存档，所以对打不开的存档也有效。 */
async function runSaveAction(
  library: GameLibrary,
  id: string,
  action: string,
  body: Record<string, unknown>,
): Promise<void> {
  switch (action) {
    case "rename":
      return library.rename(id, stringField(body, "title"));
    case "delete":
      return library.remove(id);
    case "save-template": {
      const draft = await (await library.get(id)).openingDraft();
      return library.templates.save(stringField(body, "name"), draft, body["replace"] === true);
    }
    default:
      return runAction(await library.get(id), action, body);
  }
}

async function runAction(game: Game, action: string, body: Record<string, unknown>): Promise<void> {
  switch (action) {
    case "start":
      return game.start();
    case "save-opening":
      return game.saveOpening(body);
    case "chat":
      return game.chat({ text: stringField(body, "text"), images: body["images"] ?? [] });
    case "chat-retry":
      return game.retryChat();
    case "chat-abort":
      return game.abortChat();
    case "chat-model":
      return game.setChatModel(body["model"] === null ? null : stringField(body, "model"));
    case "decide-change":
      return game.decideOpeningChange({
        message: numberField(body, "message"),
        change: numberField(body, "change"),
        accept: body["accept"] === true,
      });
    case "submit":
      return game.submit(stringField(body, "text"));
    case "abort":
      return game.abort();
    case "retry":
      return game.retry();
    case "reroll":
      return game.reroll();
    case "render":
      return game.render();
    case "rewind":
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 品牌化 id 来自网络；Game 会核对它在当前分支上。
      return game.rewind(idField(body, "inputId") as EntryId);
    case "branch":
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 同上；Game 会核对分支存在。
      return game.switchBranch(idField(body, "branchId") as ConversationId);
    case "rename-branch":
      return game.renameBranch(
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 同上；Game 会核对分支存在。
        idField(body, "branchId") as ConversationId,
        stringField(body, "label"),
      );
    case "render-settings":
      return game.setRender({
        model: body["model"] === null ? null : stringField(body, "model"),
        temperature: body["temperature"] === null ? null : numberField(body, "temperature"),
      });
    case "model": {
      const reference = stringField(body, "model");
      const slash = reference.indexOf("/");
      if (slash <= 0) {
        throw new HttpError(400, "model 必须是 provider/model-id。");
      }
      return game.setModel({
        provider: reference.slice(0, slash),
        modelId: reference.slice(slash + 1),
      });
    }
    default:
      throw new HttpError(404, "没有这个操作。");
  }
}

const BOOK_TYPES: Readonly<Record<BookFormat, string>> = {
  md: "text/markdown; charset=utf-8",
  html: "text/html; charset=utf-8",
};

async function sendBook(
  response: ServerResponse,
  game: Game,
  parameters: URLSearchParams,
): Promise<void> {
  const format = parameters.get("format");
  if (format !== "md" && format !== "html") {
    throw new HttpError(400, "format 必须是 md 或 html。");
  }
  const book = await game.book({ format, includePlayer: parameters.get("player") !== "0" });
  // 去掉各系统文件名都不接受的字符；其余按 RFC 5987 编码。
  const name = `${game.title.replaceAll(/[\\/:*?"<>|\p{Cc}]/gu, "_")}.${format}`;
  response.writeHead(200, {
    "content-type": BOOK_TYPES[format],
    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name).replaceAll("'", "%27")}`,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  response.end(book);
}

async function sendChatImage(response: ServerResponse, game: Game, id: string): Promise<void> {
  const image = await game.chatImage(id);
  if (image === undefined) {
    throw new HttpError(404, "没有这张图。");
  }
  response.writeHead(200, {
    "content-type": CHAT_IMAGE_TYPE,
    "cache-control": "private, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  });
  response.end(Buffer.from(image, "base64"));
}

/** 推送 `game`（正文与面板）、`opening`（开局表与助手）和 `status`（进度与预览）；各自只在变化时发送。 */
async function streamGame(
  options: WebServerOptions,
  game: Game,
  response: ServerResponse,
): Promise<void> {
  // 先读一次再回 200：读不了的旧存档要以错误告终，否则浏览器会对着空白页不停重连。
  await game.view();
  response.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
  });
  const sent = { game: "", opening: "", status: "" };
  let closed = false;
  const push = async (): Promise<void> => {
    const { status, opening, ...rest } = await game.view();
    if (closed) {
      return;
    }
    for (const [event, value] of [
      ["game", rest],
      ["opening", opening],
      ["status", status],
    ] as const) {
      const data = JSON.stringify(value);
      if (sent[event] !== data) {
        sent[event] = data;
        response.write(`event: ${event}\ndata: ${data}\n\n`);
      }
    }
  };

  let dirty = false;
  let timer: NodeJS.Timeout | undefined;
  const schedule = (): void => {
    dirty = true;
    if (timer !== undefined || closed) {
      return;
    }
    timer = setTimeout(() => {
      dirty = false;
      push()
        .catch((error: unknown) => {
          if (!closed) {
            options.warn(`推送失败：${error instanceof Error ? error.message : String(error)}`);
          }
        })
        .finally(() => {
          timer = undefined;
          if (dirty) {
            schedule();
          }
        });
    }, PUSH_INTERVAL_MS);
  };
  const unsubscribe = game.subscribe(schedule);
  const heartbeat = setInterval(() => response.write(": ping\n\n"), HEARTBEAT_MS);
  const stop = (): void => {
    closed = true;
    unsubscribe();
    clearInterval(heartbeat);
    clearTimeout(timer);
    game.closed.removeEventListener("abort", end);
  };
  const end = (): void => {
    stop();
    response.end();
  };
  response.on("close", stop);
  game.closed.addEventListener("abort", end);
  await push();
}

function assertLocalHost(request: IncomingMessage): string {
  const host = request.headers.host ?? "";
  if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/u.test(host)) {
    throw new HttpError(403, "只接受本机访问。");
  }
  return host;
}

function assertSameOrigin(request: IncomingMessage, host: string): void {
  const origin = request.headers.origin;
  if (origin !== undefined && origin !== `http://${host}`) {
    throw new HttpError(403, "拒绝跨站请求。");
  }
  if (request.headers["content-type"]?.startsWith("application/json") !== true) {
    throw new HttpError(415, "请求体必须是 JSON。");
  }
}

async function readBody(
  request: IncomingMessage,
  maxBytes: number,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size <= maxBytes) {
      chunks.push(bytes);
    }
  }
  // 读完才拒绝：提前断开的话，浏览器只会看到连接中断，看不到原因。
  if (size > maxBytes) {
    throw new HttpError(413, "输入太长。");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
  } catch {
    throw new HttpError(400, "请求体不是合法 JSON。");
  }
  if (!isRecord(parsed)) {
    throw new HttpError(400, "请求体必须是对象。");
  }
  return parsed;
}

function stringField(body: Record<string, unknown>, name: string): string {
  const value = body[name];
  if (typeof value !== "string") {
    throw new HttpError(400, `${name} 必须是字符串。`);
  }
  return value;
}

function numberField(body: Record<string, unknown>, name: string): number {
  const value = body[name];
  if (typeof value !== "number") {
    throw new HttpError(400, `${name} 必须是数字。`);
  }
  return value;
}

function idField(body: Record<string, unknown>, name: string): number {
  const value = body[name];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new HttpError(400, `${name} 必须是整数 id。`);
  }
  return value;
}

async function sendAsset(
  response: ServerResponse,
  asset: { file: string; type: string },
): Promise<void> {
  const source = await browserSource(asset.file);
  response.writeHead(200, {
    "content-type": asset.type,
    "cache-control": "no-cache",
    "content-security-policy":
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    "x-content-type-options": "nosniff",
  });
  response.end(source);
}

async function browserSource(file: string): Promise<string> {
  const source = await readFile(join(WEB_DIRECTORY, file), "utf-8");
  if (!file.endsWith(".ts") || isStandalone()) {
    return source;
  }
  // 单文件程序里的网页代码在编译前已去掉类型，而 Bun 没有这个接口，不能静态引入。
  const { stripTypeScriptTypes } = await import("node:module");
  return stripTypeScriptTypes(source);
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  response.end(JSON.stringify(value));
}
