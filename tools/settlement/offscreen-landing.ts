import type { OffscreenEventInput } from "../../engine/core/backstage/offscreen-event-schema.ts";
import type { State } from "../../engine/core/state/state.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { settleOldestBackstageObligation } from "../../engine/core/backstage/backstage-obligation.ts";
import { clearBackstageLine } from "../../engine/core/backstage/backstage-runs.ts";
import { recordOffscreenEvent } from "../../engine/core/backstage/offscreen-event.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

/** 幕后事件落地：不论是 GM 自己写的还是采用的候选，都算完成一条后台义务。 */
export function landOffscreenEvent(selectEvent: (draft: State) => OffscreenEventInput): ToolResult {
  return runDomainEventTool({
    execute: (draft) => {
      const event = selectEvent(draft);
      const result = recordOffscreenEvent(draft, event);
      settleOldestBackstageObligation(draft, {
        outcome: "landed",
        reasonCode: "candidate-landed",
        note: event.summary,
      });
      // 该 line 已有定论：对应的运行（含仍在跑的）不再需要审查。
      clearBackstageLine(draft, event.lineId);
      return { result };
    },
    details: ({ result }) => ({ result }),
    message: ({ result }) =>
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
