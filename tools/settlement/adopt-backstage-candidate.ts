import type { TypeBoxValidator } from "../../engine/core/utils/typebox-validation.ts";
import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { requireCandidateEvent } from "../../engine/core/backstage/backstage-runs.ts";
import { getBackstageResults } from "../../engine/core/state/state-store.ts";
import { parseTypeBoxValue, trimStringsDeep } from "../../engine/core/utils/typebox-validation.ts";
import { landOffscreenEvent } from "./offscreen-landing.ts";

const PARAMETERS = Type.Object({
  lineId: Type.String({ minLength: 1, description: "后台账本里待审查候选的 line" }),
});
const COMPILED = Compile(PARAMETERS);
const VALIDATOR: TypeBoxValidator<{ lineId: string }> = COMPILED;

export function adoptBackstageCandidateTool(params: unknown): ToolResult {
  const { lineId } = parseTypeBoxValue(
    trimStringsDeep(params),
    "adopt_backstage_candidate",
    VALIDATOR,
  );
  return landOffscreenEvent((draft) => requireCandidateEvent(draft, getBackstageResults(), lineId));
}

export const adoptBackstageCandidateToolDefinition: FateToolDefinition = {
  name: "adopt_backstage_candidate",
  description:
    "原样采用一条后台候选：引擎把整件事写进幕后账本，不用重抄。要改动时改用 record_offscreen_event，不采用时用 resolve_backstage_line。",
  parameters: PARAMETERS,
  execute: async (params) => adoptBackstageCandidateTool(params),
};
