import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";

import { lintFinalProse } from "./lint-rules.ts";

const localLintPath = "prompts/user/prose-lint.json";

void test("players can add local prose lint regex rules", () => {
  withLocalLintFile(
    JSON.stringify({ rules: [{ id: "local-cliche", scope: "anywhere", pattern: "月光如水" }] }),
    () => {
      const findings = lintFinalProse("月光如水，落在窗边。");
      assert.ok(findings.some((finding) => finding.ruleId === "local-cliche"));
    },
  );
});

function withLocalLintFile(content: string, run: () => void): void {
  const original = existsSync(localLintPath) ? readFileSync(localLintPath, "utf-8") : undefined;
  mkdirSync("prompts/user", { recursive: true });
  writeFileSync(localLintPath, content, "utf-8");
  try {
    run();
  } finally {
    if (original === undefined) {
      rmSync(localLintPath, { force: true });
    } else {
      writeFileSync(localLintPath, original, "utf-8");
    }
  }
}
