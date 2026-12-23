import type { FateToolDefinition } from "../runtime/tool-definition.ts";

import { Type } from "typebox";

import { assertNonEmptyString, isRecord } from "../../engine/core/utils/typebox-validation.ts";
import { findSkill } from "../../engine/prompt-assembly/skill-library.ts";
import { textResult, type ToolResult } from "../runtime/tool-result.ts";

export function readSkillTool(params: unknown): ToolResult {
  const name = assertNonEmptyString(isRecord(params) ? params["name"] : undefined, "name");
  return textResult(findSkill(name).body, { name });
}

export const readSkillToolDefinition: FateToolDefinition = {
  name: "read_skill",
  description:
    "读取一份技能全文。可用技能及适用场景见 system prompt 的技能清单；场景匹配时在结算前调用。",
  parameters: Type.Object({ name: Type.String({ description: "技能名，如 romance" }) }),
  execute: async (params) => readSkillTool(params),
};
