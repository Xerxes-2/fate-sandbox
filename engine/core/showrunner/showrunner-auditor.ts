/**
 * Showrunner 审计员的宿主缝（ADR 0007 / 0009）。
 *
 * 审计员在一次性上下文里运行，唯一工具是 `lookup`；裸输出必须再过
 * TimelineShowrunnerOutput schema gate 才能回到 GM。
 */
export type ShowrunnerAuditor = (
  prompt: string,
  persona: string,
  signal: AbortSignal,
) => Promise<ShowrunnerAnswer>;

export type ShowrunnerAnswer =
  | { kind: "answered"; raw: string }
  | { kind: "timeout"; timeoutMs: number }
  | { kind: "failed"; reason: string };
