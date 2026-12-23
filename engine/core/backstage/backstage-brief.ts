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

import type { ActorKnowledgeLens, ParallelLineOutput, State } from "../state/state.ts";

import { allActorAgendas, getActorKnowledgeLens } from "../secrets/secret-actor-state.ts";
import { type BackstageResults, groupBackstageRuns } from "./backstage-runs.ts";
import { undisclosedNames, undisclosedOffscreenFacts } from "./offscreen-knowledge.ts";
import { collectDueNotices, formatScheduledEvent } from "./scheduled-event.ts";

/** 只限制展示条数；拦截对所有未公开事实生效。 */
const UNDISCLOSED_FACT_LIMIT = 12;
/** 每类认知只展示最近几条，更早的给出条数。 */
const KNOWLEDGE_LIMIT = 6;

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

  for (const { result } of ready) {
    lines.push(...formatCandidate(result.candidate));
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
  const undisclosed = undisclosedOffscreenFacts(state).slice(-UNDISCLOSED_FACT_LIMIT);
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
  lines.push(...formatCampaignSecrets(state), ...formatNpcLedger(state));

  return lines.join("\n");
}

/** 开局时定下的幕后事实，例如原作人物的着落。 */
function formatCampaignSecrets(state: State): string[] {
  const facts = state.secrets.campaignSecrets.filter(
    ({ revealState }) => revealState !== "revealed",
  );
  return facts.length === 0
    ? []
    : [
        "开局已定的幕后事实（不得改口，与原作不同时以这里为准；主角没有途径得知的部分不得写给玩家）：",
        ...facts.map(({ text }) => `- ${text}`),
      ];
}

/** 每个 NPC 想要什么、正在做什么、知道什么；只有结算器和后台导演能看到。 */
function formatNpcLedger(state: State): string[] {
  const agendas = allActorAgendas(state.secrets);
  if (agendas.length === 0) {
    return [];
  }
  const present = new Set(state.public.scene.presentActorIds);
  const entries = agendas.map((agenda) => {
    const name = state.public.actors[agenda.actorId]?.presentation.internalName ?? agenda.actorId;
    const lens = getActorKnowledgeLens(state.secrets, agenda.actorId);
    return [
      `- ${name}（${agenda.actorId}，${present.has(agenda.actorId) ? "在场" : "不在场"}）想要：${agenda.goal}｜最怕：${agenda.fear}｜正在做：${agenda.currentOrder ?? "未定"}`,
      ...(lens === undefined ? [] : formatKnowledge(lens)),
    ].join("\n");
  });
  return [
    "NPC 账本（不得照抄给玩家）。每个人都按自己这一行行动；不在场的人也在做自己的事，做到主角面前时就让他们出现。已经问过主角的事不再追问，等不到答复就自己决定：",
    ...entries,
  ];
}

function formatKnowledge(lens: ActorKnowledgeLens): string[] {
  const categories: Array<[string, readonly string[]]> = [
    ["知道", lens.knows],
    ["怀疑", lens.suspects],
    ["误以为", lens.falseBeliefs],
    ["不该知道", lens.forbiddenKnowledge],
  ];
  return categories
    .filter(([, facts]) => facts.length > 0)
    .map(([label, facts]) => {
      const older = facts.length - KNOWLEDGE_LIMIT;
      const suffix = older > 0 ? `（另有更早的 ${older} 条）` : "";
      return `  - ${label}：${facts.slice(-KNOWLEDGE_LIMIT).join("；")}${suffix}`;
    });
}

/** 候选已通过结构验收；是否成为 canonical 事实由 GM 决定。 */
function formatCandidate(candidate: ParallelLineOutput): string[] {
  const lands = candidate.outcome === "progress" || candidate.outcome === "escalation";
  return [
    `后台候选待审查｜line ${candidate.lineId}｜outcome=${candidate.outcome}`,
    `- actorIds: ${candidate.actorIds.join(", ") || "(none)"}`,
    `- privateSummary: ${candidate.privateSummary}`,
    ...candidate.facts.map(
      (fact) =>
        `- fact: ${fact.text}｜knownBy=${fact.knownBy.join(", ")}｜markers=${fact.markers.join("、")}`,
    ),
    `- hiddenNames: ${candidate.hiddenNames.join("、") || "(none)"}`,
    `- futureHooks: ${candidate.futureHooks.join("；") || "(none)"}`,
    `- publicLeakCandidates（唯一可给玩家看的表象）: ${candidate.publicLeakCandidates.join("；") || "(none)"}`,
    `- toneDriftRisk: ${candidate.toneDriftRisk}；riskFlags: ${candidate.riskFlags.join("；") || "(none)"}`,
    lands
      ? "- 采用：record_offscreen_event（lineId/actorIds/hiddenNames 照抄；privateSummary→summary；facts 照抄；futureHooks→futureHooks）。不采用：resolve_backstage_line。"
      : "- 审查确认无可落地进展：resolve_backstage_line。",
  ];
}
