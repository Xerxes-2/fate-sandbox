import { type ParallelLineOutput, parseParallelLineOutput } from "./parallel-line-output-schema.ts";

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
