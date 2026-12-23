import assert from "node:assert/strict";
import test from "node:test";

import { safePreview, supportsAssistantPrefill } from "./prose-renderer.ts";

void test("Claude models reject assistant prefill regardless of provider routing", () => {
  assert.equal(supportsAssistantPrefill({ id: "claude-sonnet-4", provider: "anthropic" }), false);
  assert.equal(
    supportsAssistantPrefill({ id: "anthropic/claude-3.5-sonnet", provider: "openrouter" }),
    false,
  );
  assert.equal(supportsAssistantPrefill({ id: "Claude-Opus", provider: "openrouter" }), false);
  assert.equal(supportsAssistantPrefill({ id: "test-model", provider: "anthropic" }), false);
});

void test("other models keep the thinking prefill", () => {
  assert.equal(supportsAssistantPrefill({ id: "gemini-2.5-pro", provider: "google" }), true);
  assert.equal(supportsAssistantPrefill({ id: "deepseek-v4-pro", provider: "deepseek" }), true);
});

void test("a streaming preview never shows any part of a secret", () => {
  const secrets = ["阿尔托莉雅", "阿瓦隆"];
  const draft = "她说自己是阿尔托莉雅，剑鞘名为阿瓦隆。";
  for (let length = 0; length <= draft.length; length++) {
    assert.ok(!/阿尔|阿瓦|莉雅|瓦隆|阿$/u.test(safePreview(draft.slice(0, length), secrets)));
  }
  assert.equal(safePreview("普通的雨夜", secrets), "普通的雨夜");
});
