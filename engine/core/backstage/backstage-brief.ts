/**
 * GM-only backstage ledger brief (secret tier — NEVER enters public projection / renderer).
 *
 * This is the standing, decision-time projection of the backstage ledgers so the GM
 * perceives offscreen debt BEFORE composing the turn (and can weave foreshadowing in the
 * same beat) rather than only learning about it reactively from a tool return AFTER commit.
 * It joins the ledgers in secrets with the director results the host delivered.
 *
 * Firewall: this text is injected ONLY through the settlement (Pass A / GM) preset; the
 * renderer (Pass B) preset contains no runtime:backstage-ledger module, so it is physically
 * unreachable from player-facing prose. Do not wire this into public-projection.ts.
 */

import type { State } from "../state/state.ts";
import type { ParallelLineOutput } from "./parallel-line-output-schema.ts";

import { concealedFacts, undisclosedNames } from "../secrets/secret-facts.ts";
import { type BackstageResults, groupBackstageRuns } from "./backstage-runs.ts";
import { npcLedgerLines, standingSecretLines } from "./npc-ledger.ts";
import { collectDueNotices, formatScheduledEvent } from "./scheduled-event.ts";

/** 只限制展示条数；拦截对所有未公开事实生效。 */
const UNDISCLOSED_FACT_LIMIT = 12;

export function buildBackstageGmBrief(state: State, results: BackstageResults): string {
  const obligations = state.secrets.backstageObligations;
  const { running, ready, failed } = groupBackstageRuns(state, results);
  const scheduledEvents = state.secrets.scheduledEvents;

  const lines: string[] = [];

  if (obligations.length > 0) {
    lines.push(
      `未完成后台义务 ${obligations.length} 条（没有导演在运行时会硬阻断 canonical commit）：`,
    );
    for (const obligation of obligations) {
      lines.push(`- ${obligation.summary}`);
    }
  }

  for (const { run, result } of ready) {
    lines.push(...formatCandidate(run.lineId, result.candidate));
  }
  for (const { run, reason } of failed) {
    lines.push(
      `后台线 ${run.lineId} 的导演运行失败：${reason}。没有候选，义务未清；可以重新 run_parallel_line。`,
    );
  }
  for (const run of running) {
    lines.push(
      `后台线 ${run.lineId} 的导演正在运行（起于 ${run.startedAt}）；完成后候选会自动出现在这里，不必等待。`,
    );
  }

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

  if (lines.length === 0) {
    lines.push(
      "后台平行线账本：当前无未清义务、无进行中的导演。需要时用 run_parallel_line 起一条后台线。",
    );
  }
  lines.push(...formatStandingSecrets(state), ...formatNpcLedger(state));

  return lines.join("\n");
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
function formatCandidate(lineId: string, candidate: ParallelLineOutput): string[] {
  if (candidate.kind === "nothing") {
    return [
      `后台线 ${lineId} 的导演认为此刻无事发生：${candidate.reason}。同意就用 resolve_backstage_line。`,
    ];
  }
  return [
    `后台候选待审查｜line ${lineId}`,
    `- actorIds: ${candidate.actorIds.join(", ")}`,
    `- summary: ${candidate.summary}`,
    ...candidate.facts.map(
      (fact) =>
        `- fact: ${fact.text}｜knownBy=${fact.knownBy.join(", ")}｜markers=${fact.markers.join("、")}`,
    ),
    `- hiddenNames: ${candidate.hiddenNames.join("、") || "(none)"}`,
    `- futureHooks: ${candidate.futureHooks.join("；") || "(none)"}`,
    `- 主角可能看到的表象（只有这些可以写给玩家）: ${candidate.visibleTraces.join("；") || "(none)"}`,
    "- 原样采用：adopt_backstage_candidate。要改动：record_offscreen_event，lineId 相同。不采用：resolve_backstage_line。",
  ];
}
