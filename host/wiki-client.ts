import type { CanonWiki, WikiPage } from "../engine/world-data/wiki-page.ts";
import type { CanonSourceId } from "../world-data/canon-sources.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { parseWikiHtml, plainText } from "../engine/world-data/wiki-page.ts";
import { CANON_SOURCES, canonPageUrl } from "../world-data/canon-sources.ts";

const TIMEOUT_MS = 20_000;
const SEARCH_LIMIT = 8;
/** 先看目录再读章节会连着读同一页，留住最近几页就不用重复下载。 */
const CACHED_PAGES = 16;
const USER_AGENT = "wiki-reader/1.0 (interactive, single user)";

const SEARCH_RESPONSE = Compile(
  Type.Object({
    query: Type.Object({
      search: Type.Array(Type.Object({ title: Type.String(), snippet: Type.String() })),
    }),
  }),
);
const PARSE_RESPONSE = Compile(
  Type.Object({ parse: Type.Object({ title: Type.String(), text: Type.String() }) }),
);
const ERROR_RESPONSE = Compile(
  Type.Object({ error: Type.Object({ code: Type.String(), info: Type.String() }) }),
);

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** 只读白名单资料站。请求里只有条目名或关键词，不带任何游戏内容。 */
export function createWikiClient(fetch: Fetch): CanonWiki {
  const pages = new Map<string, WikiPage>();
  return {
    search: async (source, query, signal) => {
      const { access, label } = CANON_SOURCES[source];
      const url = apiUrl(access.endpoint, {
        action: "query",
        list: "search",
        srsearch: query,
        srlimit: String(SEARCH_LIMIT),
      });
      const body = await requestJson(fetch, url, label, signal);
      if (!SEARCH_RESPONSE.Check(body)) {
        throw unexpected(label, body);
      }
      return body.query.search.map(({ title, snippet }) => ({
        title,
        url: canonPageUrl(source, title),
        snippet: plainText(snippet).replaceAll("\n", " "),
      }));
    },
    read: async (source, title, signal) => {
      const key = `${source}:${title}`;
      const page = pages.get(key) ?? (await download(fetch, source, title, signal));
      pages.delete(key);
      pages.set(key, page);
      const [oldest] = pages.keys();
      if (pages.size > CACHED_PAGES && oldest !== undefined) {
        pages.delete(oldest);
      }
      return page;
    },
  };
}

async function download(
  fetch: Fetch,
  source: CanonSourceId,
  title: string,
  signal: AbortSignal,
): Promise<WikiPage> {
  const { access, label } = CANON_SOURCES[source];
  if (access.kind === "page") {
    const url = canonPageUrl(source, title);
    const response = await request(fetch, url, label, signal);
    if (response.status === 404) {
      throw missing(label, title);
    }
    const html = await okText(response, label);
    const heading = /<h1[^>]*id="firstHeading"[^>]*>([\s\S]*?)<\/h1>/u.exec(html)?.[1];
    const found = heading === undefined ? title : plainText(heading);
    return { title: found, url: canonPageUrl(source, found), sections: parseWikiHtml(html) };
  }
  const url = apiUrl(access.endpoint, {
    action: "parse",
    page: title,
    prop: "text",
    redirects: "1",
  });
  const body = await requestJson(fetch, url, label, signal);
  if (ERROR_RESPONSE.Check(body) && body.error.code === "missingtitle") {
    throw missing(label, title);
  }
  if (!PARSE_RESPONSE.Check(body)) {
    throw unexpected(label, body);
  }
  return {
    title: body.parse.title,
    url: canonPageUrl(source, body.parse.title),
    sections: parseWikiHtml(body.parse.text),
  };
}

function apiUrl(endpoint: string, params: Record<string, string>): string {
  return `${endpoint}?${new URLSearchParams({ ...params, format: "json", formatversion: "2" }).toString()}`;
}

async function requestJson(
  fetch: Fetch,
  url: string,
  label: string,
  signal: AbortSignal,
): Promise<unknown> {
  const text = await okText(await request(fetch, url, label, signal), label);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} 返回的不是数据，可能暂时拒绝程序访问。`, { cause: error });
  }
}

async function request(
  fetch: Fetch,
  url: string,
  label: string,
  signal: AbortSignal,
): Promise<Response> {
  try {
    return await fetch(url, {
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });
  } catch (error) {
    signal.throwIfAborted();
    throw new Error(`连不上 ${label}。`, { cause: error });
  }
}

async function okText(response: Response, label: string): Promise<string> {
  if (!response.ok) {
    throw new Error(`${label} 返回 HTTP ${response.status}。`);
  }
  return response.text();
}

function missing(label: string, title: string): Error {
  return new Error(`${label} 没有名为「${title}」的条目。`);
}

function unexpected(label: string, body: unknown): Error {
  return new Error(
    ERROR_RESPONSE.Check(body)
      ? `${label} 拒绝了请求：${body.error.info.slice(0, 200)}`
      : `${label} 返回了无法识别的数据。`,
  );
}
