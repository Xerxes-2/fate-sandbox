import type { CanonWiki } from "../../engine/world-data/wiki-page.ts";
import type { FateToolContext } from "./tool-definition.ts";

async function offline(): Promise<never> {
  throw new Error("测试没有提供资料站。");
}

/** 单测不联网；用到资料站的测试自己覆盖对应方法。 */
export function createOfflineWiki(overrides: Partial<CanonWiki> = {}): CanonWiki {
  return { search: offline, read: offline, ...overrides };
}

export interface FakeToolHost extends FateToolContext {
  directorRuns: Array<{ prompt: string; runId: string }>;
}

/** 单测用宿主：导演只登记启动，审计员默认不可用。 */
export function createFakeToolHost(): FakeToolHost {
  const directorRuns: Array<{ prompt: string; runId: string }> = [];
  return {
    directorRuns,
    signal: new AbortController().signal,
    openingDraft: undefined,
    wiki: createOfflineWiki(),
    deliveredTurns: async () => [],
    backstage: {
      start: async (prompt, lineId) => {
        const runId = `bl-${lineId}-${directorRuns.length + 1}`;
        directorRuns.push({ prompt, runId });
        return runId;
      },
    },
  };
}
