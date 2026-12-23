/**
 * 只支持正文与面板用到的 Markdown 子集。直接构造 DOM 节点，从不拼 HTML：
 * 模型输出里的标签永远只是文本。
 */
export function renderMarkdown(source: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const lines = source.replaceAll("\r\n", "\n").split("\n");
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.trim() === "") {
      index += 1;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/u.exec(line);
    if (heading !== null) {
      const level = Math.min((heading[1]?.length ?? 1) + 1, 6);
      fragment.append(inlineElement(`h${level}`, heading[2] ?? ""));
      index += 1;
      continue;
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/u.test(line)) {
      fragment.append(document.createElement("hr"));
      index += 1;
      continue;
    }
    const taken = takeWhile(lines, index, matcherFor(line));
    index += taken.length;
    fragment.append(renderBlock(taken));
  }
  return fragment;
}

const LIST_ITEM = /^(\s*)(?:[-*+]|(\d+)[.)、])\s+(.*)$/u;
const QUOTE = /^>\s?/u;

function matcherFor(first: string): (line: string) => boolean {
  if (LIST_ITEM.test(first)) {
    return (line) => LIST_ITEM.test(line);
  }
  if (QUOTE.test(first)) {
    return (line) => QUOTE.test(line);
  }
  return (line) =>
    line.trim() !== "" && !LIST_ITEM.test(line) && !QUOTE.test(line) && !/^#{1,6}\s/u.test(line);
}

function takeWhile(
  lines: readonly string[],
  start: number,
  matches: (line: string) => boolean,
): string[] {
  let end = start + 1;
  while (end < lines.length && matches(lines[end] ?? "")) {
    end += 1;
  }
  return lines.slice(start, end);
}

function renderBlock(lines: readonly string[]): HTMLElement {
  const first = lines[0] ?? "";
  if (LIST_ITEM.test(first)) {
    return renderList(lines);
  }
  if (QUOTE.test(first)) {
    const quote = document.createElement("blockquote");
    quote.append(renderMarkdown(lines.map((line) => line.replace(QUOTE, "")).join("\n")));
    return quote;
  }
  const paragraph = document.createElement("p");
  lines.forEach((line, position) => {
    if (position > 0) {
      paragraph.append(document.createElement("br"));
    }
    appendInline(paragraph, line);
  });
  return paragraph;
}

function renderList(lines: readonly string[]): HTMLElement {
  const [, indent = "", ordinal] = LIST_ITEM.exec(lines[0] ?? "") ?? [];
  const list = document.createElement(ordinal === undefined ? "ul" : "ol");
  let index = 0;
  while (index < lines.length) {
    const item = inlineElement("li", LIST_ITEM.exec(lines[index] ?? "")?.[3] ?? "");
    const children: string[] = [];
    index += 1;
    while (index < lines.length) {
      const line = lines[index] ?? "";
      if ((LIST_ITEM.exec(line)?.[1]?.length ?? 0) <= indent.length) {
        break;
      }
      children.push(line);
      index += 1;
    }
    if (children.length > 0) {
      item.append(renderList(children));
    }
    list.append(item);
  }
  return list;
}

function inlineElement(tag: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  appendInline(element, text);
  return element;
}

const INLINE = /\*\*(.+?)\*\*|`([^`]+)`|\*([^*\s][^*]*)\*/gu;

function appendInline(parent: HTMLElement, text: string): void {
  let cursor = 0;
  for (const match of text.matchAll(INLINE)) {
    parent.append(text.slice(cursor, match.index));
    const [whole, strong, code, emphasis] = match;
    if (code !== undefined) {
      const element = document.createElement("code");
      element.textContent = code;
      parent.append(element);
    } else {
      parent.append(
        inlineElement(strong === undefined ? "em" : "strong", strong ?? emphasis ?? ""),
      );
    }
    cursor = match.index + whole.length;
  }
  parent.append(text.slice(cursor));
}
