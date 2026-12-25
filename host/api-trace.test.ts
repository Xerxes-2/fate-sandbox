import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { ApiTrace, isApiTraceEnabled, renderTranscript, traceDirectory } from "./api-trace.ts";

void test("api trace defaults to enabled outside tests", () => {
  assert.equal(isApiTraceEnabled({}), true);
});

void test("api trace can be explicitly disabled", () => {
  assert.equal(isApiTraceEnabled({ FATE_DEBUG_API: " 0 " }), false);
});

void test("api trace is disabled under node:test even if explicitly enabled", () => {
  assert.equal(isApiTraceEnabled({ FATE_DEBUG_API: "1", NODE_TEST_CONTEXT: "test" }), false);
});

void test("renderTranscript renders system prompt, text, toolCall and thinking parts", () => {
  const transcript = renderTranscript("结算 LLM 调用 #1", "你是 GM。", [
    { role: "user", content: "玩家输入" },
    {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "内心推理" },
        { type: "text", text: "旁白草稿" },
        { type: "toolCall", name: "commit_turn", arguments: { events: [] } },
      ],
    },
    { role: "user", content: [{ type: "text", text: "正文" }] },
    "not-a-record",
  ]);

  assert.match(transcript, /# 结算 LLM 调用 #1/);
  assert.match(transcript, /消息数：4 · system 字符：6/);
  assert.match(transcript, /## SYSTEM\n```\n你是 GM。\n```/);
  assert.match(transcript, /## \[1\] user\n玩家输入/);
  assert.match(transcript, /_\[thinking\]_/);
  assert.match(transcript, /旁白草稿/);
  assert.match(transcript, /→ tool: commit_turn/);
  assert.match(transcript, /"events": \[\]/);
  // 非 record 消息被跳过，不产生第 4 节。
  assert.doesNotMatch(transcript, /## \[4\]/);
});

void test("each save keeps its own snapshots, cleared when its next turn starts", async (t) => {
  const { FATE_DEBUG_API: flag, NODE_TEST_CONTEXT: runner } = process.env;
  const home = process.cwd();
  const scratch = await mkdtemp(join(tmpdir(), "fate-trace-"));
  t.after(async () => {
    process.chdir(home);
    process.env["NODE_TEST_CONTEXT"] = runner;
    if (flag !== undefined) process.env["FATE_DEBUG_API"] = flag;
    await rm(scratch, { recursive: true });
  });
  process.chdir(scratch);
  delete process.env["NODE_TEST_CONTEXT"];
  delete process.env["FATE_DEBUG_API"];

  const [first, second] = ["a", "b"].map((id) => new ApiTrace(id, assert.fail));
  assert.ok(first !== undefined && second !== undefined);
  first.settlement("规则", []);
  first.render("规则", [], "渲染正文");
  second.settlement("规则", []);
  first.beginTurn();
  first.settlement("规则", []);

  assert.deepEqual(await readdir(traceDirectory("a")), ["settlement-1.md"]);
  assert.deepEqual(await readdir(traceDirectory("b")), ["settlement-1.md"]);
});
