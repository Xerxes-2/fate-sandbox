/** 联网查 canon 只走这几个站；加站前先确认它允许程序读取。 */
export const CANON_SOURCES = {
  typemoon: {
    label: "TYPE-MOON Wiki（英文）",
    home: "https://typemoon.fandom.com",
    coverage: "型月全作品，按作品和路线分节，条目多注明出处。用英文名搜，如 Rin Tohsaka",
    access: { kind: "api", endpoint: "https://typemoon.fandom.com/api.php" },
    pagePath: "/wiki/",
  },
  mooncell: {
    label: "Mooncell（中文）",
    home: "https://fgo.wiki",
    coverage: "FGO 从者的官方资料文本、宝具、技能和语音。用简体中文名搜",
    access: { kind: "api", endpoint: "https://fgo.wiki/api.php" },
    pagePath: "/w/",
  },
  "typemoon-ja": {
    label: "TYPE-MOON Wiki（日文）",
    home: "https://typemoon.wiki.cre.jp",
    coverage:
      "型月全作品的人物关系、用语、台词和名词原文。不能搜索，只能用日文条目名直接读，如 遠坂凛",
    // 该站 robots 规则禁止程序调用接口和站内搜索，条目页面允许读取。
    access: { kind: "page" },
    pagePath: "/wiki/",
  },
} as const satisfies Record<string, CanonSource>;

export type CanonSourceId = keyof typeof CANON_SOURCES;
/** 能站内搜索的来源。 */
export type SearchableSourceId = "typemoon" | "mooncell";

interface CanonSource {
  label: string;
  home: string;
  coverage: string;
  access: { kind: "api"; endpoint: string } | { kind: "page" };
  pagePath: string;
}

export function canonPageUrl(source: CanonSourceId, title: string): string {
  const { home, pagePath } = CANON_SOURCES[source];
  return `${home}${pagePath}${encodeURIComponent(title.trim().replaceAll(" ", "_")).replaceAll("%2F", "/")}`;
}
