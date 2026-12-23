import assert from "node:assert/strict";
import test from "node:test";

import { getState, resetState } from "../../engine/core/state/state-store.ts";
import { createFakeToolHost } from "../runtime/tool-context.test-helper.ts";
import { runParallelLineTool } from "./run-parallel-line.ts";

void test("runParallelLineTool starts one director run and records it", async () => {
  resetState();
  const host = createFakeToolHost();
  const result = await runParallelLineTool({ lineId: "caster-ryudou", elapsedMinutes: 60 }, host);

  assert.equal(host.directorRuns.length, 1);
  assert.match(host.directorRuns[0]?.prompt ?? "", /"lineId": "caster-ryudou"/);

  const text = result.content[0]?.text ?? "";
  assert.match(text, /后台导演已启动（line caster-ryudou）/);
  // prompt 含 privateFacts：不得随工具结果进入结算器上下文或 session 明细。
  assert.deepEqual(result.details, { runId: "bl-caster-ryudou-1", lineId: "caster-ryudou" });

  const runs = getState().secrets.backstageRuns;
  assert.equal(runs.length, 1);
  assert.equal(runs[0]?.runId, "bl-caster-ryudou-1");
  assert.equal(runs[0]?.lineId, "caster-ryudou");
});

void test("runParallelLineTool rejects bad input before starting a run", async () => {
  resetState();
  const host = createFakeToolHost();
  await assert.rejects(
    runParallelLineTool({ elapsedMinutes: 60 }, host),
    /lineId 必须是非空字符串/,
  );
  await assert.rejects(runParallelLineTool({ lineId: "test" }, host), /elapsedMinutes 必须是/);
  assert.equal(host.directorRuns.length, 0);
});
