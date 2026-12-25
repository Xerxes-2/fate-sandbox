import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import {
  OFFSCREEN_EVENT_INPUT_SCHEMA,
  parseOffscreenEventInput,
} from "../../engine/core/backstage/offscreen-event-schema.ts";
import { landOffscreenEvent } from "./offscreen-landing.ts";

export function recordOffscreenEventTool(params: unknown): ToolResult {
  const event = parseOffscreenEventInput(params, "record_offscreen_event");
  return landOffscreenEvent(() => event);
}

export const recordOffscreenEventToolDefinition: FateToolDefinition = {
  name: "record_offscreen_event",
  description:
    "登记一件你自己写的、主角看不到的幕后事件。\n\n" +
    "- 原样采用导演的候选用 adopt_backstage_candidate；只有要改动候选时才在这里写你的版本，lineId 相同\n" +
    "- 只写已经发生的事；还没发生的放进 futureHooks\n" +
    "- 主角已知的事用 commit_turn 的记忆事件",
  parameters: OFFSCREEN_EVENT_INPUT_SCHEMA,
  execute: async (params) => recordOffscreenEventTool(params),
};
