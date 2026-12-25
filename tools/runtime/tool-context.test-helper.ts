import type { CanonWiki } from "../../engine/world-data/wiki-page.ts";

async function offline(): Promise<never> {
  throw new Error("测试没有提供资料站。");
}

/** 单测不联网；用到资料站的测试自己覆盖对应方法。 */
export function createOfflineWiki(overrides: Partial<CanonWiki> = {}): CanonWiki {
  return { search: offline, read: offline, ...overrides };
}
