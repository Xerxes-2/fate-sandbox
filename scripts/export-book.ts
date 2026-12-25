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

import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { type BookFormat, buildBook } from "../host/book.ts";
import { newestSave, readSave } from "../host/save-reader.ts";

const OUTPUT_DIR = join(import.meta.dirname, "..", "runtime", "exports");

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const format: BookFormat = args.includes("--html") ? "html" : "md";
  const includePlayer = !args.includes("--no-player");
  const files = args.filter((arg) => !arg.startsWith("--"));
  const savePaths = files.length > 0 ? files : [await newestSave()];
  const saves = await Promise.all(
    savePaths.map(async (path) => ({ path, save: await readSave(path) })),
  );

  mkdirSync(OUTPUT_DIR, { recursive: true });

  for (const { path, save } of saves) {
    const title = basename(path, ".sqlite");
    const book = buildBook(save.turns, {
      title,
      format,
      includePlayer,
      openedFromSheet: save.openedFromSheet,
    });
    if (book === undefined) {
      console.log(`⚠ ${path}: 没有找到正文，跳过。`);
      continue;
    }
    const outputPath = join(OUTPUT_DIR, `${title}.${format}`);
    writeFileSync(outputPath, book, "utf-8");
    console.log(`✓ ${outputPath}`);
  }
}

await main();
