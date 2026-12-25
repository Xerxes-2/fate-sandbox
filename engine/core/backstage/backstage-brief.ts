/**
 * 给结算器看的后台账本：让 GM 在写这一回合之前就知道幕后有什么候选、什么事到期。
 * 内容全部含剧透，只能进结算请求，不得并入 public 投影或渲染器输入。
 */

import type { State } from "../state/state.ts";
import type { DirectorEvent } from "./parallel-line-output-schema.ts";

import { concealedFacts, undisclosedNames } from "../secrets/secret-facts.ts";
import { type BackstageResults, openCandidate } from "./backstage-run.ts";
import { npcLedgerLines, standingSecretLines } from "./npc-ledger.ts";
import { collectDueNotices, formatScheduledEvent } from "./scheduled-event.ts";

/** 只限制展示条数；拦截对所有未公开事实生效。 */
const UNDISCLOSED_FACT_LIMIT = 12;

export function buildBackstageGmBrief(state: State, results: BackstageResults): string {
  const candidate = openCandidate(state, results);
  const { scheduledEvents } = state.secrets;
  const lines: string[] = candidate === undefined ? [] : formatCandidate(candidate);

  if (scheduledEvents.length > 0) {
    lines.push(`幕后定时事件 ${scheduledEvents.length} 个：`);
    for (const event of scheduledEvents) {
      lines.push(`- ${formatScheduledEvent(state, event)}`);
    }
  }

  lines.push(...collectDueNotices(state));

  const hiddenNames = undisclosedNames(state);
  if (hiddenNames.length > 0) {
    lines.push(`主角还不知道姓名的幕后人物（不得写给玩家）：${hiddenNames.join("、")}`);
  }
  const undisclosed = concealedFacts(state)
    .filter(({ sourceEventId }) => sourceEventId !== null)
    .slice(-UNDISCLOSED_FACT_LIMIT);
  if (undisclosed.length > 0) {
    lines.push("主角还不知道的幕后事实（只有知情者能据此行动；短语不得写给玩家）：");
    for (const fact of undisclosed) {
      lines.push(
        `- ${fact.id}｜知情：${fact.knownBy.join("、")}｜${fact.text}｜短语：${fact.markers.join("、") || "(无)"}`,
      );
    }
  }

  lines.push(...formatStandingSecrets(state), ...formatNpcLedger(state));

  return lines.length === 0 ? "当前没有幕后事项。" : lines.join("\n");
}

function formatStandingSecrets(state: State): string[] {
  const lines = standingSecretLines(state);
  return lines.length === 0
    ? []
    : [
        "已定的事（不得改口，与原作不同时以这里为准；主角没有途径得知的部分不得写给玩家；只有知情者能据此说话行动；有人得知时用 disclose_fact）：",
        ...lines,
      ];
}

function formatNpcLedger(state: State): string[] {
  const lines = npcLedgerLines(state);
  return lines.length === 0
    ? []
    : [
        "NPC 账本（不得照抄给玩家）。每个人都按自己这一行行动；不在场的人也在做自己的事，做到主角面前时就让他们出现。已经问过主角的事不再追问，等不到答复就自己决定：",
        ...lines,
      ];
}

/** 候选已通过结构验收；是否成为 canonical 事实由 GM 决定。 */
function formatCandidate(candidate: DirectorEvent): string[] {
  return [
    "后台候选（导演推演的幕后动向，采用之前不算发生过）：",
    `- lineId: ${candidate.lineId}`,
    `- actorIds: ${candidate.actorIds.join(", ")}`,
    `- summary: ${candidate.summary}`,
    ...candidate.facts.map(
      (fact) =>
        `- fact: ${fact.text}｜knownBy=${fact.knownBy.join(", ")}｜markers=${fact.markers.join("、")}`,
    ),
    `- hiddenNames: ${candidate.hiddenNames.join("、") || "(none)"}`,
    `- futureHooks: ${candidate.futureHooks.join("；") || "(none)"}`,
    `- 主角可能看到的表象（只有这些可以写给玩家）: ${candidate.visibleTraces.join("；") || "(none)"}`,
    "- 原样采用：adopt_backstage_candidate。要改动：record_offscreen_event，lineId 相同。不采用就不用管。",
  ];
}
