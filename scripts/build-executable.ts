/**
 * 用 Bun 把整个程序编译成一个可执行文件，输出到 `dist/`。只能为当前系统编译。
 *
 * 用法：pnpm build:executable。需要 Bun 1.5 或更高版本；不在 PATH 里时用 BUN 指明位置。
 */

import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const PROJECT_ROOT = join(import.meta.dirname, "..");
const SOURCES = [
  "engine",
  "tools",
  "host",
  "world-data",
  "prompts",
  "package.json",
  "tsconfig.json",
];
const NOTICES = ["LICENSE", "README.md", "README_ZH.md", "world-data/NOTICE.md"];
const MIN_BUN_VERSION = [1, 5] as const;

const bun = process.env["BUN"]?.trim() || "bun";
assertBunVersion(execFileSync(bun, ["--version"], { encoding: "utf-8" }).trim());

const output = join(PROJECT_ROOT, "dist", `fate-sandbox-${process.platform}-${process.arch}`);
const stage = mkdtempSync(join(tmpdir(), "fate-build-"));
try {
  stageSources(stage);
  // 不清空输出目录：试运行过的话，存档就在里面。
  mkdirSync(output, { recursive: true });
  execFileSync(
    bun,
    [
      "compile",
      ...assetPaths(stage).flatMap((path) => ["--asset", path]),
      "--outfile",
      join(output, "fate-sandbox"),
      "host/main.ts",
    ],
    { cwd: stage, stdio: "inherit" },
  );
} finally {
  rmSync(stage, { recursive: true, force: true });
}
for (const notice of NOTICES) {
  cpSync(join(PROJECT_ROOT, notice), join(output, basename(notice)));
}
process.stdout.write(`✓ 编译完成：${output}\n`);

function assertBunVersion(version: string): void {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  const [minMajor, minMinor] = MIN_BUN_VERSION;
  if (major < minMajor || (major === minMajor && minor < minMinor)) {
    throw new Error(`需要 Bun ${MIN_BUN_VERSION.join(".")} 或更高版本，当前是 ${version}。`);
  }
}

/** 只复制要发布的文件；玩家自己的规则和测试不进程序。 */
function stageSources(directory: string): void {
  const localRules = join(PROJECT_ROOT, "prompts", "user");
  for (const source of SOURCES) {
    cpSync(join(PROJECT_ROOT, source), join(directory, source), {
      recursive: true,
      filter: (path) => path !== localRules && !/\.test(?:-helper)?\.ts$/u.test(path),
    });
  }
  symlinkSync(join(PROJECT_ROOT, "node_modules"), join(directory, "node_modules"), "junction");
  stageWeb(join(PROJECT_ROOT, "web"), join(directory, "web"));
}

/** Bun 没有运行时去类型的接口，所以网页代码先转成 JS；文件名不变，页面里的引用照旧。 */
function stageWeb(from: string, to: string): void {
  mkdirSync(to);
  for (const file of readdirSync(from).filter((name) => !name.endsWith(".json"))) {
    const source = readFileSync(join(from, file), "utf-8");
    writeFileSync(join(to, file), file.endsWith(".ts") ? stripTypeScriptTypes(source) : source);
  }
}

function assetPaths(directory: string): string[] {
  const data = readdirSync(join(directory, "world-data")).filter((name) => name.endsWith(".json"));
  return ["prompts", "web", ...data.map((name) => `world-data/${name}`)];
}
