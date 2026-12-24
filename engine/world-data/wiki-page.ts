import type { CanonSourceId, SearchableSourceId } from "../../world-data/canon-sources.ts";

import { Type } from "typebox";

export const SEARCHABLE_SOURCE_SCHEMA = Type.Union([
  Type.Literal("typemoon"),
  Type.Literal("mooncell"),
]);
export const CANON_SOURCE_SCHEMA = Type.Union([
  ...SEARCHABLE_SOURCE_SCHEMA.anyOf,
  Type.Literal("typemoon-ja"),
]);

/** 一次最多给模型多少字；更长的章节分段读。 */
const PART_CHARS = 8000;

export interface WikiSection {
  /** 目录编号，如 2.1；导言为 0。 */
  number: string;
  title: string;
  level: number;
  text: string;
}

export interface WikiPage {
  title: string;
  url: string;
  sections: WikiSection[];
}

export interface WikiHit {
  title: string;
  url: string;
  snippet: string;
}

/** 宿主提供的联网能力；只能访问白名单里的资料站。 */
export interface CanonWiki {
  search(source: SearchableSourceId, query: string, signal: AbortSignal): Promise<WikiHit[]>;
  read(source: CanonSourceId, title: string, signal: AbortSignal): Promise<WikiPage>;
}

const TOKEN_PATTERN =
  /<!--[\s\S]*?-->|<(?<close>\/?)(?<tag>[a-z][\w-]*)(?<attributes>(?:"[^"]*"|'[^']*'|[^'">])*)>|(?<text>[^<]+|<)/giu;
const ROOT_CLASS = "mw-parser-output";
const SKIPPED_TAGS = new Set(["style", "script", "svg", "audio", "video", "button", "rp", "del"]);
/** 注脚、目录、图库、导航和标签页按钮：对查设定没有用，却占掉大半篇幅。 */
const SKIPPED_CLASSES = new Set([
  "reference",
  "references",
  "reflist",
  "mw-references-wrap",
  "mw-editsection",
  "toc",
  "navbox",
  "noprint",
  "gallery",
  "wikia-gallery",
  "wikia-slideshow",
  "thumb",
  "pi-image",
  "wds-tabs__wrapper",
  "tabber__header",
]);
const BLOCK_TAGS = new Set("p div ul ol dl dt dd table tr br section blockquote".split(" "));
const NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
]);

interface OpenSection {
  level: number;
  title: string;
  text: string;
}

/** 把 MediaWiki 渲染好的 HTML（整页或正文片段）拆成纯文本章节。 */
export function parseWikiHtml(html: string): WikiSection[] {
  const lead: OpenSection = { level: 1, title: "导言", text: "" };
  const sections = [lead];
  let current = lead;
  let target: "text" | "title" = "text";
  let rootDepth = 0;
  let skipped: { tag: string; depth: number } | undefined;

  for (const { groups = {} } of html.matchAll(TOKEN_PATTERN)) {
    const tag = groups["tag"]?.toLowerCase();
    const closing = groups["close"] === "/";
    const attributes = groups["attributes"] ?? "";
    if (skipped !== undefined) {
      if (tag === skipped.tag) {
        skipped.depth += closing ? -1 : 1;
        skipped = skipped.depth === 0 ? undefined : skipped;
      }
      continue;
    }
    if (rootDepth === 0) {
      rootDepth = tag === "div" && !closing && classesOf(attributes).includes(ROOT_CLASS) ? 1 : 0;
      continue;
    }
    if (tag === undefined) {
      current[target] += (groups["text"] ?? "").replace(/\s+/gu, " ");
      continue;
    }
    if (tag === "div") {
      rootDepth += closing ? -1 : 1;
      if (rootDepth === 0) {
        break;
      }
    }
    if (!closing && isSkipped(tag, attributes)) {
      // 该 div 已在上面计入，跳过时不会再遇到它的结束标签。
      rootDepth -= tag === "div" ? 1 : 0;
      skipped = { tag, depth: 1 };
      continue;
    }
    if (/^h[2-6]$/u.test(tag)) {
      if (closing) {
        target = "text";
        // 信息框里的小标题也用 h2、h3，但不是章节。
      } else if (!classesOf(attributes).some((name) => name.startsWith("pi-"))) {
        current = { level: Number(tag.slice(1)), title: "", text: "" };
        sections.push(current);
        target = "title";
      }
      continue;
    }
    current[target] += target === "text" ? separator(tag, closing) : "";
  }
  if (rootDepth === 0 && sections.length === 1 && lead.text === "") {
    throw new Error("资料站返回的页面没有正文。");
  }
  return numbered(sections);
}

function classesOf(attributes: string): string[] {
  return (/\bclass="([^"]*)"/iu.exec(attributes)?.[1] ?? "").split(/\s+/u);
}

function isSkipped(tag: string, attributes: string): boolean {
  return (
    SKIPPED_TAGS.has(tag) ||
    /\bstyle="[^"]*display:\s*none/iu.test(attributes) ||
    classesOf(attributes).some((name) => SKIPPED_CLASSES.has(name))
  );
}

function separator(tag: string, closing: boolean): string {
  if (tag === "rt") {
    return closing ? "）" : "（";
  }
  if (tag === "li") {
    return closing ? "" : "\n- ";
  }
  if ((tag === "td" || tag === "th") && !closing) {
    return " ｜ ";
  }
  return BLOCK_TAGS.has(tag) ? "\n" : "";
}

function numbered(sections: readonly OpenSection[]): WikiSection[] {
  const counters: Array<{ level: number; count: number }> = [];
  return sections.map((section, index) => {
    if (index > 0) {
      while ((counters.at(-1)?.level ?? 0) > section.level) {
        counters.pop();
      }
      const last = counters.at(-1);
      if (last?.level === section.level) {
        last.count += 1;
      } else {
        counters.push({ level: section.level, count: 1 });
      }
    }
    return {
      number: index === 0 ? "0" : counters.map(({ count }) => count).join("."),
      title: plainText(section.title),
      level: section.level,
      text: plainText(section.text),
    };
  });
}

/** 去掉残余标签并整理空白；搜索摘要也用它。 */
export function plainText(markup: string): string {
  return decodeEntities(markup.replace(/<\/?[a-z][^>]*>/giu, ""))
    .split("\n")
    .map((line) =>
      line
        .replace(/[^\S\n]+/gu, " ")
        .replace(/^(?: ?｜ ?)+|(?: ?｜ ?)+$/gu, "")
        .trim(),
    )
    .filter((line) => line !== "" && line !== "-")
    .join("\n");
}

function decodeEntities(text: string): string {
  return text.replace(
    /&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]+));/giu,
    (whole, hex, decimal, name) => {
      if (typeof name === "string") {
        return NAMED_ENTITIES.get(name) ?? whole;
      }
      const code = typeof hex === "string" ? Number.parseInt(hex, 16) : Number(decimal);
      return code <= 0x10_ff_ff ? String.fromCodePoint(code) : whole;
    },
  );
}

/** 不指定章节时给导言和目录；指定章节时连同其下级章节一起给。 */
export function formatWikiPage(
  page: WikiPage,
  selection: { section: string | undefined; part: number },
): string {
  const picked = pickSections(page, selection.section);
  const body = picked
    .map(({ number, title, text }, index) =>
      index === 0 ? text : `【${number} ${title}】\n${text}`,
    )
    .filter((text) => text !== "")
    .join("\n\n");
  const parts = Math.max(1, Math.ceil(body.length / PART_CHARS));
  if (selection.part > parts) {
    throw new Error(`part 超出范围：这一节只有 ${parts} 段。`);
  }
  const start = (selection.part - 1) * PART_CHARS;
  const heading = picked[0];
  return [
    `《${page.title}》 ${page.url}`,
    `【${heading?.number} ${heading?.title}】${parts > 1 ? `第 ${selection.part}/${parts} 段` : ""}`,
    body.slice(start, start + PART_CHARS) || "（本节没有文字内容）",
    ...(selection.section === undefined ? ["", "【目录】", ...outline(page)] : []),
  ].join("\n");
}

function pickSections(page: WikiPage, wanted: string | undefined): WikiSection[] {
  if (wanted === undefined) {
    return page.sections.slice(0, 1);
  }
  const key = wanted.toLowerCase();
  const matches = page.sections.filter(
    ({ number, title }) =>
      number === key || title.toLowerCase() === key || `${number} ${title}`.toLowerCase() === key,
  );
  const [match] = matches;
  if (match === undefined || matches.length > 1) {
    const reason = match === undefined ? "没有这一节" : "有多节同名，请改用编号";
    throw new Error(`《${page.title}》${reason}：${wanted}。目录：\n${outline(page).join("\n")}`);
  }
  const start = page.sections.indexOf(match);
  const next = page.sections.findIndex(({ level }, index) => index > start && level <= match.level);
  return page.sections.slice(start, start === 0 ? 1 : next === -1 ? undefined : next);
}

function outline(page: WikiPage): string[] {
  return page.sections.map(({ number, title, text }) => `${number} ${title}（${text.length} 字）`);
}
