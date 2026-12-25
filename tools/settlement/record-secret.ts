import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";

import { recordSecrets } from "../../engine/core/secrets/secret-facts.ts";
import {
  parseRecordSecretInput,
  RECORD_SECRET_INPUT_SCHEMA,
} from "../../engine/core/secrets/secrets-schema.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

export function recordSecretTool(params: unknown): ToolResult {
  return runDomainEventTool({
    execute: (draft) =>
      recordSecrets(draft, parseRecordSecretInput(params, "record_secret 参数").secrets),
    details: ({ facts }) => ({ facts }),
    message: ({ facts, alreadyPublic }) =>
      [
        "秘密已登记：",
        ...facts.map(
          ({ id, knownBy, text, markers }) =>
            `- ${id}｜知情：${knownBy.join("、") || "无人"}｜${text}｜拦截短语：${markers.join("、")}`,
        ),
        ...(alreadyPublic.length === 0
          ? []
          : [`公开状态里已经写着这些短语，尽快改掉：${alreadyPublic.join("、")}`]),
      ].join("\n"),
  });
}

export const recordSecretToolDefinition: FateToolDefinition = {
  name: "record_secret",
  description:
    "登记一件只有部分人知道的事：从者的真名、未公开的宝具，或人物的隐藏动机、所属、来历。\n\n" +
    "使用边界：建立从者或重要 NPC 时，真相已定但还没有公开；同一从者的真名再次登记即为更正。\n" +
    "禁区：登记主角现场就能看出来的事；视野外正在发生的事用 record_offscreen_event。",
  parameters: Type.Object({
    ...RECORD_SECRET_INPUT_SCHEMA.properties,
  }),
  execute: async (params) => recordSecretTool(params),
};
