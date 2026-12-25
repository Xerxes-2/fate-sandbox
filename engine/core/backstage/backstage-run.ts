/**
 * 后台导演的运行账本。何时启动由引擎决定，结算器只决定采不采用。
 *
 * state 只记最近一次运行；结果由宿主随状态槽提供，两者按 run id 对上，所以回退或分叉后
 * 各分支仍能拿到同一份结果。
 */

import type { BackstageRun, State } from "../state/state.ts";
import type { BackstageRunResult } from "./backstage-director.ts";
import type { OffscreenEventInput } from "./offscreen-event-schema.ts";
import type { DirectorEvent } from "./parallel-line-output-schema.ts";

import { Temporal } from "@js-temporal/polyfill";

export type BackstageResults = ReadonlyMap<string, BackstageRunResult>;

/** 距上次启动推进了这么多分钟，就该让幕后再走一步。 */
export const DIRECTOR_INTERVAL_MINUTES = 30;

/**
 * 一个回合结算完时该做什么：
 * - `start`：启动导演；上一条没被采用的候选随之作废。
 * - `offer`：候选送达得晚，结算器可能还没看到，再留一整个回合。
 */
export type BackstageStep = "wait" | "offer" | "start";

export function nextBackstageStep(state: State, results: BackstageResults): BackstageStep {
  const { run } = state.secrets.backstage;
  if (run === null) {
    return isDirectorDue(state) ? "start" : "wait";
  }
  const result = results.get(run.runId);
  if (result === undefined) {
    return "wait";
  }
  if (result.kind === "failed") {
    return "start";
  }
  if (run.status === "open" && result.candidate.kind === "event") {
    return "offer";
  }
  return isDirectorDue(state) ? "start" : "wait";
}

function isDirectorDue(state: State): boolean {
  const { run, objectivesCleared } = state.secrets.backstage;
  const { startedAt, currentAt } = state.public.clock;
  const since = Temporal.Instant.from(run?.startedAt ?? startedAt);
  return (
    objectivesCleared ||
    Temporal.Instant.from(currentAt).since(since).total("minutes") >= DIRECTOR_INTERVAL_MINUTES
  );
}

/** 已经启动的运行取代上一次；留给导演的话和 目标了结的标记都用掉了。 */
export function recordDirectorStart(draft: State, runId: string): void {
  draft.secrets.backstage = {
    run: { runId, startedAt: draft.public.clock.currentAt, status: "open" },
    objectivesCleared: false,
    note: null,
  };
}

export function setRunStatus(draft: State, status: BackstageRun["status"]): void {
  const { run } = draft.secrets.backstage;
  if (run !== null) {
    run.status = status;
  }
}

/** 本回合留给下一次推演的线索。 */
export function recordTurnForDirector(
  draft: State,
  turn: { objectivesCleared: boolean; note: string | undefined },
): void {
  const { backstage } = draft.secrets;
  backstage.objectivesCleared ||= turn.objectivesCleared;
  backstage.note = turn.note ?? backstage.note;
}

/** 等结算器决定采不采用的候选。 */
export function openCandidate(state: State, results: BackstageResults): DirectorEvent | undefined {
  const { run } = state.secrets.backstage;
  if (run === null || run.status === "settled") {
    return undefined;
  }
  const result = results.get(run.runId);
  return result?.kind === "candidate" && result.candidate.kind === "event"
    ? result.candidate
    : undefined;
}

/** 表象只给 GM 写正文时参考，不进账本。 */
export function requireCandidateEvent(
  state: State,
  results: BackstageResults,
): OffscreenEventInput {
  const candidate = openCandidate(state, results);
  if (candidate === undefined) {
    throw new Error("现在没有可采用的后台候选。自己写的幕后事件用 record_offscreen_event。");
  }
  const { lineId, actorIds, summary, facts, hiddenNames, futureHooks } = candidate;
  return { lineId, actorIds, summary, facts, hiddenNames, futureHooks };
}
