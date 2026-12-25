/**
 * 后台导演的完整输入：固定规则 + 这一刻的局面。
 *
 * 导演故意能看到秘密，后台线本来就要靠秘密推进。安全来自隔离：它没有工具、
 * 写不了 state，产出由 GM 审查后才落地。拼好的 prompt 因此含秘密，只能留在存档里，
 * 不得进入工具结果或发给浏览器。
 */

import type { OffscreenEvent, RelationshipSignal, State } from "../state/state.ts";

import { Temporal } from "@js-temporal/polyfill";

import { worldRules } from "../../../world-data/world-rules.ts";
import { timelineNotes } from "../../world-data/lookup.ts";
import { formatHumanTime } from "../utils/date-time.ts";
import { BACKSTAGE_DIRECTOR_PERSONA } from "./backstage-director-persona.ts";
import { npcLedgerLines, standingSecretLines } from "./npc-ledger.ts";
import { offscreenTimeRange } from "./offscreen-event.ts";

export interface BackstageLineRequest {
  lineId: string;
  /** 启动后本回合还会推进多少分钟。 */
  elapsedMinutes: number;
  /** GM 对这条线的要求，以及本回合刚发生、还没有提交的事。 */
  note?: string;
}

const RECENT_EVENT_LIMIT = 6;
const RECENT_PUBLIC_EVENT_LIMIT = 5;
const RECENT_SIGNAL_LIMIT = 8;

export function buildBackstageDirectorPrompt(state: State, request: BackstageLineRequest): string {
  const { campaign, scene } = state.public;
  return [
    BACKSTAGE_DIRECTOR_PERSONA,
    section("这一局", [
      `${campaign.title}：${campaign.premise}`,
      ...worldRules(campaign.timeline).map((rule) => `- ${rule}`),
    ]),
    section("这条线", [
      `line：${request.lineId}`,
      `时段：${formatTimeWindow(state, request)}`,
      ...(request.note === undefined ? [] : [`GM 的要求：${request.note}`]),
    ]),
    section(
      "不得发生",
      (scene.storyWindow?.forbiddenEscalations ?? []).map((entry) => `- ${entry}`),
    ),
    section("已定的事（与原作不同时以这里为准）", standingSecretLines(state)),
    section("NPC 账本", npcLedgerLines(state)),
    section("已登记的人物", actorLines(state)),
    section("关系", relationshipLines(state)),
    section("最近的幕后事件（从旧到新）", recentEventLines(state, request.lineId)),
    section("主角这边（幕后的人未必知道）", protagonistSideLines(state)),
    section("世界线资料（原作背景；与上面不一致时以上面为准）", [
      timelineNotes(campaign.timeline) ?? "",
    ]),
  ]
    .filter((part) => part.length > 0)
    .join("\n\n");
}

function section(title: string, lines: readonly string[]): string {
  const body = lines.filter((line) => line.length > 0);
  return body.length === 0 ? "" : [`# ${title}`, ...body].join("\n");
}

function formatTimeWindow(state: State, request: BackstageLineRequest): string {
  const { timezone } = state.public.clock;
  const { start, end } = offscreenTimeRange(state, request.lineId);
  const from = Temporal.Instant.from(start);
  const until = Temporal.Instant.from(end).add({ minutes: request.elapsedMinutes });
  const minutes = Math.round(until.since(from).total("minutes"));
  return `${formatHumanTime(start, timezone).display} 到 ${formatHumanTime(until.toString(), timezone).display}，共 ${minutes} 分钟`;
}

function actorLines(state: State): string[] {
  const { actors, protagonistActorId, scene } = state.public;
  return Object.values(actors).map((actor) => {
    const place = scene.presentActorIds.includes(actor.id) ? "在场" : "不在场";
    const wounds = actor.condition.wounds.map(({ text }) => text);
    return [
      `- ${actor.id}：${actor.presentation.renderName}`,
      actor.id === protagonistActorId ? "主角" : place,
      ...(wounds.length === 0 ? [] : [`伤势：${wounds.join("、")}`]),
    ].join("｜");
  });
}

function relationshipLines(state: State): string[] {
  return [...state.public.relationshipSignals, ...state.secrets.relationshipSignals]
    .toSorted((left, right) => signalOrder(left) - signalOrder(right))
    .slice(-RECENT_SIGNAL_LIMIT)
    .map(
      ({ actorId, targetActorId, signal, interpretation, boundary }) =>
        `- ${actorId} 对 ${targetActorId}：${signal}（${interpretation}；${boundary}）`,
    );
}

/** 公开和秘密信号分开存放，但共用一个递增编号。 */
function signalOrder({ id }: RelationshipSignal): number {
  return Number(/-(\d+)$/u.exec(id)?.[1] ?? 0);
}

/** 这条线自己的上一件事总要在场，哪怕它早已不算最近。 */
function recentEventLines(state: State, lineId: string): string[] {
  const log = state.secrets.offscreenEventLog;
  const recent = log.slice(-RECENT_EVENT_LIMIT);
  const previous = log.findLast((event) => event.lineId === lineId);
  const events =
    previous === undefined || recent.includes(previous) ? recent : [previous, ...recent];
  return events.flatMap((event) => eventLines(state, event));
}

function eventLines(state: State, event: OffscreenEvent): string[] {
  const end = formatHumanTime(event.timeRange.end, state.public.clock.timezone).display;
  return [
    `- ${event.lineId}｜${end}｜${event.actorIds.join("、")}｜${event.summary}`,
    ...state.secrets.facts
      .filter(({ sourceEventId }) => sourceEventId === event.id)
      .map(({ text, knownBy }) => `  - 知情：${knownBy.join("、")}｜${text}`),
    ...event.futureHooks.map((hook) => `  - 后续：${hook}`),
  ];
}

function protagonistSideLines(state: State): string[] {
  const { scene, memory } = state.public;
  const { region, site, detail } = scene.location;
  return [
    `地点：${[region, site, detail].filter((part) => part.length > 0).join(" · ")}`,
    ...scene.objectives.map(({ summary }) => `- 目标：${summary}`),
    ...scene.threats.map(({ summary }) => `- 威胁：${summary}`),
    ...memory.pinnedFacts
      .filter(({ scope }) => scope === "world" || scope === "faction")
      .map(({ text }) => `- 公开的事：${text}`),
    ...memory.eventLog
      .slice(-RECENT_PUBLIC_EVENT_LIMIT)
      .map(({ title, summary }) => `- 刚发生：${title}，${summary}`),
  ];
}
