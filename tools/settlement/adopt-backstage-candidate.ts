import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";

import { requireCandidateEvent } from "../../engine/core/backstage/backstage-run.ts";
import { getBackstageResults } from "../../engine/core/state/state-store.ts";
import { landOffscreenEvent } from "./offscreen-landing.ts";

export function adoptBackstageCandidateTool(): ToolResult {
  return landOffscreenEvent((draft) => requireCandidateEvent(draft, getBackstageResults()));
}

export const adoptBackstageCandidateToolDefinition: FateToolDefinition = {
  name: "adopt_backstage_candidate",
  description:
    "原样采用后台账本里的候选：引擎把整件事写进幕后账本，不用重抄。要改动时改用 record_offscreen_event。",
  parameters: Type.Object({}),
  execute: async () => adoptBackstageCandidateTool(),
};
