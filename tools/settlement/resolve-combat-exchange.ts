import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import {
  COMBAT_EXCHANGE_INPUT_SCHEMA,
  parseCombatExchangeInput,
} from "../../engine/core/combat/combat-exchange-schema.ts";
import {
  formatCombatExchange,
  resolveCombatExchange,
  type CombatExchangeResult,
} from "../../engine/core/combat/combat-exchange.ts";
import { resultDetails, runDomainEventTool } from "./domain-tool-runner.ts";

export function resolveCombatExchangeTool(params: unknown): ToolResult {
  const input = parseCombatExchangeInput(params, "resolve_combat_exchange 参数");
  return runDomainEventTool({
    execute: (draft) => resolveCombatExchange(draft, input),
    details: resultDetails,
    message: formatResult,
  });
}

function formatResult({ record, factors, paid, landings, verdict }: CombatExchangeResult): string {
  return [
    `交锋裁决：${formatCombatExchange(record)}`,
    `${verdict}。`,
    "",
    "胜算依据（一档为单位，正数对 actor 有利）：",
    ...factors.map(({ label, steps }) => `- ${label}：${steps > 0 ? "+" : ""}${steps}`),
    ...(paid.length === 0
      ? []
      : ["", "引擎已经扣除，不要再提交事件：", ...paid.map((line) => `- ${line}`)]),
    ...(landings.length === 0
      ? []
      : [
          "",
          "必须在本回合的 commit_turn 里落地：",
          ...landings.map(({ kind, summary }) => `- [${kind}] ${summary}`),
        ]),
    "",
    "只写到这一手分出结果为止。正文里不出现档位、点数和骰子。",
  ].join("\n");
}

export const resolveCombatExchangeToolDefinition: FateToolDefinition = {
  name: "resolve_combat_exchange",
  description:
    "裁决一次有对抗的行动。引擎按账上的参数、伤势和投入算出胜算，再掷骰决定结果，并扣除资源、登记必须落地的后果。\n\n" +
    "【使用边界】\n" +
    "- 一次只裁决一手，不是整场战斗；同一回合同一对人只能裁决一次\n" +
    "- 调用前先想好 stakes：得手和吃亏各会怎样，结果出来后照此兑现\n" +
    "- 参数选这一手真正较量的那项；填 noblePhantasm 表示当场解放宝具并耗费魔力\n" +
    "- edges 只写真正左右这一手的事，双方各至多一条，对手的优势也要写\n\n" +
    "禁区：\n" +
    "- 结果不合意就改写它，或换个说法再裁决一次\n" +
    "- 在参数里写未揭示的秘密",
  parameters: COMBAT_EXCHANGE_INPUT_SCHEMA,
  execute: async (params) => resolveCombatExchangeTool(params),
};
