import type { BackstageRunResult } from "./backstage-director.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../state/state-store.ts";
import {
  assertBackstageLineIdle,
  dropFailedBackstageRuns,
  groupBackstageRuns,
  recordBackstageRun,
  selectBackstageLineToDecline,
} from "./backstage-runs.ts";
import { backstageCandidate } from "./backstage.test-helper.ts";

const READY: BackstageRunResult = { kind: "candidate", candidate: backstageCandidate("line-a") };
const FAILED: BackstageRunResult = { kind: "failed", reason: "超时" };

void test("runs are grouped by the result the host delivered", () => {
  const state = createInitialState();
  recordBackstageRun(state, { runId: "a", lineId: "line-a" });
  recordBackstageRun(state, { runId: "b", lineId: "line-b" });
  recordBackstageRun(state, { runId: "c", lineId: "line-c" });
  const results = new Map<string, BackstageRunResult>([
    ["a", READY],
    ["b", FAILED],
    ["other-branch", READY],
  ]);
  const groups = groupBackstageRuns(state, results);
  assert.deepEqual(
    groups.ready.map(({ run }) => run.runId),
    ["a"],
  );
  assert.deepEqual(
    groups.failed.map(({ run }) => run.runId),
    ["b"],
  );
  assert.deepEqual(
    groups.running.map((run) => run.runId),
    ["c"],
  );

  dropFailedBackstageRuns(state, results);
  assert.deepEqual(
    state.secrets.backstageRuns.map((run) => run.runId),
    ["a", "c"],
  );
});

void test("a line restarts only after its run failed", () => {
  const state = createInitialState();
  recordBackstageRun(state, { runId: "a1", lineId: "line-a" });
  assert.throws(() => assertBackstageLineIdle(state, new Map(), "line-a"), /仍在运行/);
  assert.throws(
    () => assertBackstageLineIdle(state, new Map([["a1", READY]]), "line-a"),
    /已有候选/,
  );
  assertBackstageLineIdle(state, new Map([["a1", FAILED]]), "line-a");
  recordBackstageRun(state, { runId: "a2", lineId: "line-a" });
  assert.deepEqual(
    state.secrets.backstageRuns.map((run) => run.runId),
    ["a2"],
  );
});

void test("declining needs a delivered candidate, named when there are several", () => {
  const state = createInitialState();
  assert.equal(selectBackstageLineToDecline(state, new Map(), undefined), undefined);
  recordBackstageRun(state, { runId: "a", lineId: "line-a" });
  assert.throws(() => selectBackstageLineToDecline(state, new Map(), undefined), /仍在运行/);
  recordBackstageRun(state, { runId: "b", lineId: "line-b" });
  assert.equal(selectBackstageLineToDecline(state, new Map([["a", READY]]), undefined), "line-a");
  const both = new Map([
    ["a", READY],
    ["b", READY],
  ]);
  assert.throws(() => selectBackstageLineToDecline(state, both, undefined), /line-a、line-b/);
  assert.equal(selectBackstageLineToDecline(state, both, "line-b"), "line-b");
});
