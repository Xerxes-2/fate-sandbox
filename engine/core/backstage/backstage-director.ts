import type { ParallelLineOutput } from "../state/state.ts";

import { parseParallelLineOutput } from "./parallel-line-output-schema.ts";

/**
 * 后台导演的宿主缝（ADR 0005 / 0009）。
 *
 * 引擎只描述“启动一次隔离运行”；宿主把它实现成 durable 后台任务，并在结束时把
 * 验收过的结果放进状态槽。导演没有工具、看不到 session、不能写 canonical state：
 * 它的全部世界就是 `start` 收到的那份 prompt。
 */
export interface BackstageDirector {
  /** 启动后立即返回 run id，不等待产出。 */
  start(prompt: string, lineId: string): Promise<string>;
}

/** 一次已经结束的导演运行。 */
export type BackstageRunResult =
  | { kind: "candidate"; candidate: ParallelLineOutput }
  | { kind: "failed"; reason: string };

/** 导演的裸输出必须过结构验收才能成为候选。 */
export function judgeDirectorAnswer(raw: string): BackstageRunResult {
  try {
    return { kind: "candidate", candidate: parseParallelLineOutput(raw) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { kind: "failed", reason: `候选未通过结构验收：${reason}` };
  }
}
