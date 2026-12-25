import assert from "node:assert/strict";
import test from "node:test";

import { backstageCandidate } from "./backstage.test-helper.ts";
import { parseParallelLineOutput } from "./parallel-line-output-schema.ts";

void test("an event passes, with or without a code fence", () => {
  const candidate = backstageCandidate("caster");
  const raw = JSON.stringify(candidate);
  assert.deepEqual(parseParallelLineOutput(raw), candidate);
  assert.deepEqual(parseParallelLineOutput(`\`\`\`json\n${raw}\n\`\`\``), candidate);
});

void test("nothing needs a reason", () => {
  const nothing = { kind: "nothing", reason: "时段太短" };
  assert.deepEqual(parseParallelLineOutput(JSON.stringify(nothing)), nothing);
  assert.throws(() => parseParallelLineOutput('{"kind":"nothing"}'), /reason/u);
});

void test("a malformed answer names the field at fault", () => {
  assert.throws(() => parseParallelLineOutput("只有文字"), /没有返回 JSON/u);
  assert.throws(() => parseParallelLineOutput('{"kind":"progress"}'), /kind 必须是允许值之一/u);
  const { summary: _summary, ...incomplete } = {
    summary: "",
    ...backstageCandidate("caster"),
  };
  assert.throws(() => parseParallelLineOutput(JSON.stringify(incomplete)), /summary/u);
});
