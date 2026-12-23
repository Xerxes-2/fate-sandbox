/**
 * Showrunner Audit 编排（ADR 0007）。
 *
 * 装配审计 prompt，运行一次隔离审计，并把裸 verdict 过 TimelineShowrunnerOutput
 * schema gate。每种失败都映射成结构化失败分支，引擎零重试；失败绝不静默当作通过。
 */

import type { ShowrunnerAuditor } from "./showrunner-auditor.ts";
import type { TimelineShowrunnerOutput } from "./showrunner-output-schema.ts";
import type { TimelineShowrunnerInput } from "./showrunner-prompt.ts";

import { parseShowrunnerOutput } from "./showrunner-output-schema.ts";
import { TIMELINE_SHOWRUNNER_PERSONA } from "./showrunner-persona.ts";
import { buildShowrunnerAuditPrompt } from "./showrunner-prompt.ts";

export type ShowrunnerAuditFailureReason =
  | "request-failed"
  | "timeout"
  | "no-output"
  | "invalid-output";

export type ShowrunnerAuditResult =
  | { kind: "verdict"; output: TimelineShowrunnerOutput }
  | { kind: "failure"; reason: ShowrunnerAuditFailureReason; detail: string };

export async function runShowrunnerAudit(
  rawState: unknown,
  input: TimelineShowrunnerInput,
  auditor: ShowrunnerAuditor,
  signal: AbortSignal,
): Promise<ShowrunnerAuditResult> {
  const prompt = buildShowrunnerAuditPrompt(rawState, input);
  const answer = await auditor(prompt, TIMELINE_SHOWRUNNER_PERSONA, signal);
  if (answer.kind === "failed") {
    return failure("request-failed", `审计请求失败：${answer.reason}`);
  }
  if (answer.kind === "timeout") {
    return failure("timeout", `审计在 ${answer.timeoutMs}ms 内未完成。`);
  }
  if (answer.raw.trim() === "") {
    return failure("no-output", "审计员没有返回文本。");
  }
  try {
    return { kind: "verdict", output: parseShowrunnerOutput(answer.raw) };
  } catch (error) {
    return failure("invalid-output", error instanceof Error ? error.message : String(error));
  }
}

function failure(reason: ShowrunnerAuditFailureReason, detail: string): ShowrunnerAuditResult {
  return { kind: "failure", reason, detail };
}
