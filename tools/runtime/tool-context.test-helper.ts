import type { FateToolContext } from "./tool-definition.ts";

export interface FakeToolHost extends FateToolContext {
  directorRuns: Array<{ prompt: string; runId: string }>;
}

/** 单测用宿主：导演只登记启动，审计员默认不可用。 */
export function createFakeToolHost(): FakeToolHost {
  const directorRuns: Array<{ prompt: string; runId: string }> = [];
  return {
    directorRuns,
    signal: new AbortController().signal,
    backstage: {
      start: async (prompt, lineId) => {
        const runId = `bl-${lineId}-${directorRuns.length + 1}`;
        directorRuns.push({ prompt, runId });
        return runId;
      },
    },
    auditor: async () => ({ kind: "failed", reason: "单测没有审计员" }),
  };
}
