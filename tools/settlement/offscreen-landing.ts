import type { OffscreenEventInput } from "../../engine/core/backstage/offscreen-event-schema.ts";
import type { State } from "../../engine/core/state/state.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { openCandidate, setRunStatus } from "../../engine/core/backstage/backstage-run.ts";
import { recordOffscreenEvent } from "../../engine/core/backstage/offscreen-event.ts";
import { getBackstageResults } from "../../engine/core/state/state-store.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

/** 幕后事件落地。写的正是候选那条线时，候选就有了定论，不再展示。 */
export function landOffscreenEvent(selectEvent: (draft: State) => OffscreenEventInput): ToolResult {
  return runDomainEventTool({
    execute: (draft) => {
      const event = selectEvent(draft);
      if (openCandidate(draft, getBackstageResults())?.lineId === event.lineId) {
        setRunStatus(draft, "settled");
      }
      return recordOffscreenEvent(draft, event);
    },
    message: (result) =>
      [
        `幕后事件已记录：${result.eventId}`,
        ...result.facts.map(
          (fact) =>
            `- ${fact.id}｜知情：${fact.knownBy.join("、")}｜${fact.text}｜拦截短语：${fact.markers.join("、") || "(无)"}`,
        ),
        ...(result.publicMarkers.length === 0
          ? []
          : [`这些短语早已公开，不再拦截：${result.publicMarkers.join("、")}`]),
        "主角不知道以上内容。commit_turn 的威胁、目标、记忆和 packet 的每个字段都会给玩家看到，只写主角此刻能看到、听到或被告知的表象。主角或其他 NPC 得知时用 disclose_fact。",
      ].join("\n"),
  });
}
