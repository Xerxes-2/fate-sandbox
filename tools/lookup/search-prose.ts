import type { ProseSearchResult } from "../../engine/session-chronology/prose-search.ts";
import type { DeliveredNarrativeTurn } from "../../engine/session-chronology/session-chronology.ts";
import type { FateToolDefinition } from "../runtime/tool-definition.ts";

import { type Static, Type } from "typebox";
import { Compile } from "typebox/compile";

import { parseTypeBoxValue, trimStringsDeep } from "../../engine/core/utils/typebox-validation.ts";
import { searchProse } from "../../engine/session-chronology/prose-search.ts";
import { textResult, type ToolResult } from "../runtime/tool-result.ts";

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;
const MAX_KEYWORDS = 6;

const SEARCH_PROSE_PARAMETERS = Type.Object({
  keywords: Type.Array(Type.String({ minLength: 1 }), {
    minItems: 1,
    maxItems: MAX_KEYWORDS,
    description: '正文里可能出现的短词，任意一个命中即可，如 ["老板娘", "左眼"]；不要写整句',
  }),
  limit: Type.Optional(
    Type.Integer({
      minimum: 1,
      maximum: MAX_LIMIT,
      description: `最多返回几段，默认 ${DEFAULT_LIMIT}`,
    }),
  ),
});
const VALIDATOR = Compile(SEARCH_PROSE_PARAMETERS);

export function searchProseTool(
  params: unknown,
  turns: readonly DeliveredNarrativeTurn[],
): ToolResult {
  const query: Static<typeof SEARCH_PROSE_PARAMETERS> = parseTypeBoxValue(
    trimStringsDeep(params),
    "search_prose",
    VALIDATOR,
  );
  const result = searchProse(turns, {
    keywords: query.keywords,
    limit: query.limit ?? DEFAULT_LIMIT,
  });
  return textResult(formatResult(result), { excerptCount: result.excerpts.length });
}

function formatResult({ searchedTurns, excerpts }: ProseSearchResult): string {
  if (excerpts.length === 0) {
    return `已搜索 ${searchedTurns} 轮正文，没有匹配。可以换更短的词或别的说法再试；仍找不到就不要声称前文写过。`;
  }
  return [
    `已搜索 ${searchedTurns} 轮正文，按时间顺序列出 ${excerpts.length} 段原文：`,
    ...excerpts.map((excerpt) => `\n【第 ${excerpt.turn} 轮】\n${excerpt.text}`),
  ].join("\n");
}

export const searchProseToolDefinition: FateToolDefinition = {
  name: "search_prose",
  description:
    "在玩家已经读过的正文里按关键词找原文。只读，只看当前分支。\n\n" +
    "- 用于正文写过、但没有记进 state 的细节：外貌、摆设、原话、随口的约定\n" +
    "- 记进账本的事实先查 recall_memory；原作设定查 lookup\n" +
    "- 上一轮正文已经在上下文里，不用搜\n" +
    "- 原文和当前 state 不一致时以 state 为准",
  parameters: SEARCH_PROSE_PARAMETERS,
  execute: async (params, context) => searchProseTool(params, await context.deliveredTurns()),
};
