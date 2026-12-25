import type { State } from "../state/state.ts";
import type { BackstageRunResult } from "./backstage-director.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../state/state-store.ts";
import { advanceClock } from "../turn/turn-time.ts";
import {
  type BackstageResults,
  nextBackstageStep,
  openCandidate,
  recordDirectorStart,
  recordTurnForDirector,
  requireCandidateEvent,
  setRunStatus,
} from "./backstage-run.ts";
import { backstageCandidate } from "./backstage.test-helper.ts";

const NONE: BackstageResults = new Map();
const finished = (result: BackstageRunResult): BackstageResults => new Map([["run-1", result]]);
const CANDIDATE = finished({ kind: "candidate", candidate: backstageCandidate("caster") });

function started(): State {
  const state = createInitialState();
  recordDirectorStart(state, "run-1");
  return state;
}

void test("short turns add up until the backstage is due", () => {
  const state = createInitialState();
  assert.equal(nextBackstageStep(state, NONE), "wait");
  advanceClock(state, 20, "测试");
  assert.equal(nextBackstageStep(state, NONE), "wait");
  advanceClock(state, 10, "测试");
  assert.equal(nextBackstageStep(state, NONE), "start");
});

void test("settling every objective is due at once, and starting uses up the note", () => {
  const state = createInitialState();
  recordTurnForDirector(state, { objectivesCleared: true, note: "让葛木起疑" });
  recordTurnForDirector(state, { objectivesCleared: false, note: undefined });
  assert.equal(state.secrets.backstage.note, "让葛木起疑");
  assert.equal(nextBackstageStep(state, NONE), "start");
  recordDirectorStart(state, "run-1");
  assert.equal(state.secrets.backstage.note, null);
  assert.equal(nextBackstageStep(state, NONE), "wait");
});

void test("a running director is never doubled, however much time passes", () => {
  const state = started();
  advanceClock(state, 300, "测试");
  assert.equal(nextBackstageStep(state, NONE), "wait");
});

void test("a failed run is retried on the next turn without waiting for more time", () => {
  assert.equal(nextBackstageStep(started(), finished({ kind: "failed", reason: "超时" })), "start");
});

void test("a candidate stays for one whole turn before a new run may replace it", () => {
  const state = started();
  advanceClock(state, 60, "测试");
  assert.equal(nextBackstageStep(state, CANDIDATE), "offer");
  setRunStatus(state, "offered");
  assert.ok(openCandidate(state, CANDIDATE));
  assert.equal(nextBackstageStep(state, CANDIDATE), "start");
});

void test("nothing happening leaves no candidate and waits for the next interval", () => {
  const state = started();
  const nothing = finished({
    kind: "candidate",
    candidate: { kind: "nothing", reason: "时段太短" },
  });
  assert.equal(openCandidate(state, nothing), undefined);
  assert.equal(nextBackstageStep(state, nothing), "wait");
  assert.throws(() => requireCandidateEvent(state, nothing), /没有可采用的后台候选/u);
});
