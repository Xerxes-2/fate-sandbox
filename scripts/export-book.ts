/**
 * 成书导出 CLI（backlog #10）。
 *
 * 从存档的当前分支提取渲染正文和玩家输入，拼装成连续叙事 Markdown / HTML。
 *
 * 用法：
 *   node scripts/export-book.ts [--html] [--no-player] [games/<id>.sqlite ...]
 *
 * 不传文件时取 games/ 下最近修改的存档。
 * --html 输出 HTML 而非 Markdown。
 * --no-player 不包含玩家输入段落。
 */

import type { PlayerTurn } from "../host/branch.ts";

import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { parseSkillInvocation } from "../engine/prompt-assembly/skill-invocation.ts";
import { newestSave, readSave } from "../host/save-reader.ts";

const OUTPUT_DIR = join(import.meta.dirname, "..", "runtime", "exports");

// ─── turns → segments ────────────────────────────────────────

interface BookSegment {
  kind: "prose" | "player";
  text: string;
}

function extractBookSegments(turns: readonly PlayerTurn[], includePlayer: boolean): BookSegment[] {
  return turns.flatMap(({ playerInput, inputText, delivery }): BookSegment[] => {
    // 技能调用是给 GM 的流程指令，不属于故事。
    const isStoryInput = includePlayer && parseSkillInvocation(inputText) === undefined;
    return [
      ...(isStoryInput ? [{ kind: "player" as const, text: playerInput.trim() }] : []),
      ...(delivery === undefined ? [] : [{ kind: "prose" as const, text: delivery.text.trim() }]),
    ].filter((segment) => segment.text !== "");
  });
}

// ─── Markdown output ─────────────────────────────────────────────

function buildMarkdown(segments: readonly BookSegment[], sessionName: string): string {
  const lines: string[] = [];
  lines.push(`# ${sessionName}`, "");
  lines.push(`> 导出自 Fate Sandbox · ${new Date().toISOString().slice(0, 10)}`, "");
  lines.push("---", "");

  for (const segment of segments) {
    if (segment.kind === "player") {
      lines.push(`> **玩家**：${segment.text}`, "");
    } else {
      lines.push(segment.text, "");
    }
    lines.push("---", "");
  }

  return lines.join("\n");
}

// ─── HTML output ─────────────────────────────────────────────────

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function markdownToSimpleHtml(text: string): string {
  return text
    .split("\n\n")
    .map((paragraph) => {
      const trimmed = paragraph.trim();
      if (trimmed.length === 0) return "";
      // Headings
      const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
      if (headingMatch !== null) {
        const level = headingMatch[1]!.length;
        return `<h${level + 1}>${escapeHtml(headingMatch[2]!)}</h${level + 1}>`;
      }
      // Bold
      const html = escapeHtml(trimmed).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
      return `<p>${html.replace(/\n/g, "<br>")}</p>`;
    })
    .filter((line) => line.length > 0)
    .join("\n");
}

function buildHtml(segments: readonly BookSegment[], sessionName: string): string {
  const body: string[] = [];

  for (const segment of segments) {
    if (segment.kind === "player") {
      body.push(
        `<blockquote class="player"><strong>玩家</strong>：${escapeHtml(segment.text)}</blockquote>`,
      );
    } else {
      body.push(`<section class="prose">${markdownToSimpleHtml(segment.text)}</section>`);
    }
    body.push('<hr class="separator">');
  }

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(sessionName)}</title>
<style>
  :root { --bg: #1a1a2e; --fg: #e0e0e0; --accent: #c9a959; --muted: #888; --card: #222244; }
  body { max-width: 720px; margin: 2em auto; padding: 0 1em; background: var(--bg); color: var(--fg); font-family: "Noto Serif SC", "Source Han Serif SC", Georgia, serif; line-height: 1.8; font-size: 17px; }
  h1, h2, h3 { color: var(--accent); margin: 1.5em 0 0.5em; }
  h1 { font-size: 1.6em; border-bottom: 1px solid var(--accent); padding-bottom: 0.3em; }
  .prose p { margin: 0.8em 0; text-indent: 2em; }
  .prose p:first-child { text-indent: 0; }
  blockquote.player { border-left: 3px solid var(--accent); margin: 1.5em 0; padding: 0.5em 1em; background: var(--card); border-radius: 4px; font-style: italic; }
  hr.separator { border: none; border-top: 1px solid #333; margin: 2em 0; }
  .meta { color: var(--muted); font-size: 0.85em; margin-bottom: 2em; }
</style>
</head>
<body>
<h1>${escapeHtml(sessionName)}</h1>
<p class="meta">导出自 Fate Sandbox · ${new Date().toISOString().slice(0, 10)}</p>
${body.join("\n")}
</body>
</html>`;
}

// ─── CLI ─────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const useHtml = args.includes("--html");
  const includePlayer = !args.includes("--no-player");
  const files = args.filter((arg) => !arg.startsWith("--"));
  const savePaths = files.length > 0 ? files : [await newestSave()];
  const saves = await Promise.all(
    savePaths.map(async (path) => ({ path, turns: (await readSave(path)).turns })),
  );

  mkdirSync(OUTPUT_DIR, { recursive: true });

  for (const { path, turns } of saves) {
    const segments = extractBookSegments(turns, includePlayer);

    if (segments.length === 0) {
      console.log(`⚠ ${path}: 没有找到正文，跳过。`);
      continue;
    }

    const sessionName = basename(path, ".sqlite");
    const ext = useHtml ? ".html" : ".md";
    const output = useHtml
      ? buildHtml(segments, sessionName)
      : buildMarkdown(segments, sessionName);

    const outputPath = join(OUTPUT_DIR, `${sessionName}${ext}`);
    writeFileSync(outputPath, output, "utf-8");

    const proseCount = segments.filter((s) => s.kind === "prose").length;
    const playerCount = segments.filter((s) => s.kind === "player").length;
    console.log(`✓ ${outputPath} (${proseCount} 段正文, ${playerCount} 段玩家输入)`);
  }
}

await main();
