/**
 * 后台导演运行账本（ADR 0006 / 0009）。
 *
 * state 只记“这条分支启动过哪些运行”，结果由宿主随状态槽提供，两者按 run id 对上。
 * 运行结束后候选自动出现在结算器的账本里；GM 只决定落地还是不采用，不必记得去取。
 */

import type { BackstageRun, State } from "../state/state.ts";
import type { BackstageRunResult } from "./backstage-director.ts";
import type { OffscreenEventInput } from "./offscreen-event-schema.ts";

export type BackstageResults = ReadonlyMap<string, BackstageRunResult>;

export interface BackstageRunGroups {
  running: BackstageRun[];
  ready: Array<{ run: BackstageRun; result: BackstageRunResult & { kind: "candidate" } }>;
  failed: Array<{ run: BackstageRun; reason: string }>;
}

export function groupBackstageRuns(state: State, results: BackstageResults): BackstageRunGroups {
  const groups: BackstageRunGroups = { running: [], ready: [], failed: [] };
  for (const run of state.secrets.backstageRuns) {
    const result = results.get(run.runId);
    if (result === undefined) {
      groups.running.push(run);
    } else if (result.kind === "candidate") {
      groups.ready.push({ run, result });
    } else {
      groups.failed.push({ run, reason: result.reason });
    }
  }
  return groups;
}

/** 同一条线还没有定论时不能重开，否则反复重启就能无限推迟义务。 */
export function assertBackstageLineIdle(
  state: State,
  results: BackstageResults,
  lineId: string,
): void {
  const { running, ready } = groupBackstageRuns(state, results);
  if (running.some((run) => run.lineId === lineId)) {
    throw new Error(`后台线 ${lineId} 的导演仍在运行，候选完成后会自动送达，不要重复启动。`);
  }
  if (ready.some(({ run }) => run.lineId === lineId)) {
    throw new Error(
      `后台线 ${lineId} 已有候选待审查：先用 adopt_backstage_candidate 采用，或用 resolve_backstage_line 不采用。`,
    );
  }
}

/** 待采用的候选事件。时段和来源由引擎掌握，表象只给 GM 写正文时参考，不进账本。 */
export function requireCandidateEvent(
  state: State,
  results: BackstageResults,
  lineId: string,
): OffscreenEventInput {
  const { ready } = groupBackstageRuns(state, results);
  const candidate = ready.find(({ run }) => run.lineId === lineId)?.result.candidate;
  if (candidate === undefined) {
    const available = ready.map(({ run }) => run.lineId).join("、") || "(无)";
    throw new Error(`后台线 ${lineId} 没有待审查的候选。当前可审查的：${available}。`);
  }
  if (candidate.kind === "nothing") {
    throw new Error(
      `后台线 ${lineId} 的导演认为无事发生，没有可采用的事件；请用 resolve_backstage_line。`,
    );
  }
  const { actorIds, summary, facts, hiddenNames, futureHooks } = candidate;
  return { lineId, actorIds, summary, facts, hiddenNames, futureHooks };
}

/** 登记一次新启动的运行；同一条线之前失败的运行随之作废。 */
export function recordBackstageRun(
  draft: State,
  input: Pick<BackstageRun, "runId" | "lineId">,
): void {
  clearBackstageLine(draft, input.lineId);
  draft.secrets.backstageRuns.push({ ...input, startedAt: draft.public.clock.currentAt });
}

export function clearBackstageLine(draft: State, lineId: string): void {
  draft.secrets.backstageRuns = draft.secrets.backstageRuns.filter((run) => run.lineId !== lineId);
}

/** 失败的运行不会再变好；提示过一次后就从账本移除，义务仍在。 */
export function dropFailedBackstageRuns(draft: State, results: BackstageResults): void {
  draft.secrets.backstageRuns = draft.secrets.backstageRuns.filter(
    (run) => results.get(run.runId)?.kind !== "failed",
  );
}

/**
 * resolve_backstage_line 关闭哪条线。有候选时必须对着候选做决定；导演仍在运行而没有
 * 任何候选时拒绝，避免用 no-change 丢掉即将产出的内容。没有任何运行时返回 undefined。
 */
export function selectBackstageLineToDecline(
  state: State,
  results: BackstageResults,
  lineId: string | undefined,
): string | undefined {
  const { running, ready } = groupBackstageRuns(state, results);
  if (ready.length === 0) {
    if (running.length > 0) {
      throw new Error(
        `后台导演仍在运行（${running.map((run) => run.lineId).join("、")}），拒绝 resolve_backstage_line：候选完成后会自动送达，本轮可以照常结算。`,
      );
    }
    return undefined;
  }
  const lines = ready.map(({ run }) => run.lineId);
  const [only] = lines;
  if (lineId === undefined && lines.length === 1) {
    return only;
  }
  if (lineId === undefined || !lines.includes(lineId)) {
    throw new Error(`请用 lineId 指明不采用哪条候选：${lines.join("、")}。`);
  }
  return lineId;
}
