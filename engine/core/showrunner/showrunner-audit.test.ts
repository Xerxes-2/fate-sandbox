import type { ShowrunnerAnswer, ShowrunnerAuditor } from "./showrunner-auditor.ts";
import type { TimelineShowrunnerInput } from "./showrunner-prompt.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../state/state-store.ts";
import { runShowrunnerAudit } from "./showrunner-audit.ts";
import { VALID_SHOWRUNNER_OUTPUT } from "./showrunner-output-schema.test.ts";

const INPUT: TimelineShowrunnerInput = {
  timelineId: "fsf",
  openingMode: "random",
  premise: "False Grail War in Snowfield",
  activeRuleSetIds: ["fsf-false-war"],
  currentArc: "act-1",
  currentBeat: "hospital-visit",
  storyWindow: null,
  playerVisibleFacts: ["city lockdown tightening"],
  recentBeats: ["met Hansa", "news of patrols"],
  suspectedDrift: ["world motion stale"],
};

const SIGNAL = new AbortController().signal;

function answering(answer: ShowrunnerAnswer): ShowrunnerAuditor {
  return async () => answer;
}

void test("runShowrunnerAudit: verdict 只有过 schema gate 才回 GM", async () => {
  const calls: Array<{ prompt: string; persona: string }> = [];
  const result = await runShowrunnerAudit(
    createInitialState(),
    INPUT,
    async (prompt, persona) => {
      calls.push({ prompt, persona });
      return { kind: "answered", raw: JSON.stringify(VALID_SHOWRUNNER_OUTPUT) };
    },
    SIGNAL,
  );

  assert.equal(result.kind, "verdict");
  if (result.kind === "verdict") {
    assert.equal(result.output.verdict, "conditional-pass");
    assert.equal(result.output.worldMotion.status, "stale");
  }
  assert.match(calls[0]?.prompt ?? "", /<timeline_state_context>/);
  assert.match(calls[0]?.prompt ?? "", /"timelineId": "fsf"/);
  assert.match(calls[0]?.persona ?? "", /timeline-showrunner/);
});

void test("runShowrunnerAudit: schema 不合法 → invalid-output，不漏裸文本", async () => {
  const raw = JSON.stringify({ verdict: "pass", note: "RAW-CHILD-PROSE" });
  const result = await runShowrunnerAudit(
    createInitialState(),
    INPUT,
    answering({ kind: "answered", raw }),
    SIGNAL,
  );
  assert.equal(result.kind, "failure");
  if (result.kind === "failure") {
    assert.equal(result.reason, "invalid-output");
    assert.match(result.detail, /TimelineShowrunnerOutput/);
    assert.doesNotMatch(result.detail, /RAW-CHILD-PROSE/);
  }
});

void test("runShowrunnerAudit: 超时、请求失败、无输出都是结构化失败", async () => {
  const cases: Array<{ answer: ShowrunnerAnswer; reason: string; detail: RegExp }> = [
    { answer: { kind: "timeout", timeoutMs: 300_000 }, reason: "timeout", detail: /300000ms/ },
    { answer: { kind: "failed", reason: "HTTP 503" }, reason: "request-failed", detail: /503/ },
    { answer: { kind: "answered", raw: "  " }, reason: "no-output", detail: /没有返回文本/ },
  ];
  for (const { answer, reason, detail } of cases) {
    // oxlint-disable-next-line no-await-in-loop -- 用例按序断言，便于定位失败项。
    const result = await runShowrunnerAudit(createInitialState(), INPUT, answering(answer), SIGNAL);
    assert.equal(result.kind, "failure");
    if (result.kind === "failure") {
      assert.equal(result.reason, reason);
      assert.match(result.detail, detail);
    }
  }
});
