import assert from "node:assert/strict";
import test from "node:test";

import { VALID_SHOWRUNNER_OUTPUT } from "../../engine/core/showrunner/showrunner-output-schema.test.ts";
import { resetState } from "../../engine/core/state/state-store.ts";
import { createFakeToolHost } from "../runtime/tool-context.test-helper.ts";
import { runShowrunnerAuditTool } from "./run-showrunner-audit.ts";

const VALID_PARAMS = {
  timelineId: "fsn",
  openingMode: "selected",
  premise: "Fifth Holy Grail War, night one",
  activeRuleSetIds: ["fsn-grail-war"],
  currentArc: "opening",
  currentBeat: "church-visit",
  playerVisibleFacts: ["Kotomine supervises the war"],
  recentBeats: ["arrived at church"],
  suspectedDrift: ["mystery hook repetition"],
};

void test("runShowrunnerAuditTool: verdict 过 gate 后返回 GM", async () => {
  resetState();
  const prompts: string[] = [];
  const result = await runShowrunnerAuditTool(VALID_PARAMS, {
    ...createFakeToolHost(),
    auditor: async (prompt) => {
      prompts.push(prompt);
      return { kind: "answered", raw: JSON.stringify(VALID_SHOWRUNNER_OUTPUT) };
    },
  });

  const text = result.content[0]?.text ?? "";
  assert.match(text, /审计完成/);
  assert.match(text, /verdict: conditional-pass/);
  assert.match(text, /requiredCorrections/);
  const verdict = result.details["verdict"];
  assert.ok(verdict !== null && typeof verdict === "object");

  // storyWindow 省略 → 引擎归一化为 null；投影由 engine 内嵌（单一写入者）
  assert.match(prompts[0] ?? "", /"storyWindow": null/);
  assert.match(prompts[0] ?? "", /<timeline_state_context>/);
});

void test("runShowrunnerAuditTool: 失败分支返回结构化失败，不静默当通过", async () => {
  resetState();
  const result = await runShowrunnerAuditTool(VALID_PARAMS, {
    ...createFakeToolHost(),
    auditor: async () => ({ kind: "timeout", timeoutMs: 300_000 }),
  });
  const text = result.content[0]?.text ?? "";
  assert.match(text, /审计失败（timeout）/);
  assert.match(text, /失败不算审计通过/);
  assert.equal(result.details["reason"], "timeout");
});

void test("runShowrunnerAuditTool: 烂输入在工具边界被拒（typed 参数是防线）", async () => {
  resetState();
  const host = createFakeToolHost();
  const { premise: _dropped, ...missing } = VALID_PARAMS;
  await assert.rejects(runShowrunnerAuditTool(missing, host), /premise/);
  await assert.rejects(
    runShowrunnerAuditTool({ ...VALID_PARAMS, timelineId: "sao" }, host),
    /timelineId/,
  );
});
