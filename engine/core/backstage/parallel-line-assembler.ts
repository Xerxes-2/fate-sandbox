/**
 * Engine-side parallel-line input assembler（backlog #5）。
 *
 * GM 只需提供 `lineId + elapsedMinutes + optional hints`，其余字段由 engine
 * 从 secret state、actor agenda、offscreenEventLog、pressure palette 自动装配，
 * 减少泄密、降低懒得调子代理的门槛、稳定后台世界运动。
 */

import type { TimelinePressureSlot } from "../../../world-data/timeline-pressure-palettes.ts";
import type {
  ActorAgendaState,
  ParallelLineInput,
  ParallelLinePressureSlotHint,
  ParallelLineRecentEvent,
  State,
} from "../state/state.ts";

import { Temporal } from "@js-temporal/polyfill";

import { getTimelinePressureSlots } from "../../../world-data/timeline-pressure-palettes.ts";
import { worldRules } from "../../../world-data/world-rules.ts";
import { allActorAgendas } from "../secrets/secret-actor-state.ts";
import { assertNonEmptyString } from "../utils/typebox-validation.ts";
import { offscreenTimeRange } from "./offscreen-event.ts";

export interface AssembleParallelLineInput {
  lineId: string;
  /** 启动后本回合还会推进多少分钟；时段的绝对时刻由引擎计算。 */
  elapsedMinutes: number;
  /** 可选：覆盖自动推断的 currentArc/currentBeat */
  currentArc?: string;
  currentBeat?: string;
  /** 可选偏好 */
  preferredPressureType?: string;
  excludedActorIds?: string[];
  excludedPressureTypes?: string[];
  majorBeatEnd?: boolean;
  arcTransition?: boolean;
  /** 可选追加 knownFacts（叠加 engine 自动提取的） */
  additionalKnownFacts?: string[];
  additionalPrivateFacts?: string[];
  /** 可选追加 allowedScope / forbiddenEscalations */
  allowedScope?: string[];
  forbiddenEscalations?: string[];
  /** 可选：GM 手写一行 previousLineState 覆盖 engine 自动拼 */
  previousLineState?: string;
  /** 可选：手写 playerSideSummary 覆盖 engine 自动拼 */
  playerSideSummary?: string;
}

const RECENT_OFFSCREEN_LIMIT = 6;
const MAX_KNOWN_FACTS = 12;
/** 要装得下开局定下的全部原作人物着落。 */
const MAX_PRIVATE_FACTS = 30;

export function assembleParallelLineInput(
  state: State,
  input: AssembleParallelLineInput,
): ParallelLineInput {
  const lineId = assertNonEmptyString(input.lineId, "lineId");
  const timeline = state.public.campaign.timeline;

  const recentOffscreenEvents = buildRecentOffscreenEvents(state);
  const activePressurePalette = buildPressurePalette(timeline, recentOffscreenEvents);

  const storyWindow = state.public.scene.storyWindow;
  const currentArc = input.currentArc ?? storyWindow?.currentArcId ?? "ongoing";
  const currentBeat = input.currentBeat ?? storyWindow?.currentBeatId ?? "open";

  return {
    lineId,
    timelineId: timeline,
    genreContract: [
      `${state.public.campaign.title}：${state.public.campaign.premise}`,
      ...worldRules(timeline),
    ].join("\n"),
    activePressurePalette,
    timeWindow: buildTimeWindow(state, lineId, input.elapsedMinutes),
    currentArc,
    currentBeat,
    allowedScope: input.allowedScope ?? [],
    forbiddenEscalations: buildForbiddenEscalations(state, input),
    knownFacts: buildKnownFacts(state, input),
    privateFacts: buildPrivateFacts(state, input),
    actorGoals: buildActorGoals(state),
    previousLineState: input.previousLineState ?? buildPreviousLineState(state, lineId),
    playerSideSummary: input.playerSideSummary ?? buildPlayerSideSummary(state),
    recentOffscreenEvents,
    excludedActorIds: input.excludedActorIds,
    excludedPressureTypes: input.excludedPressureTypes,
    preferredPressureType: input.preferredPressureType,
    majorBeatEnd: input.majorBeatEnd,
    arcTransition: input.arcTransition,
  };
}

function buildTimeWindow(
  state: State,
  lineId: string,
  elapsedMinutes: number,
): ParallelLineInput["timeWindow"] {
  const { start, end } = offscreenTimeRange(state, lineId);
  return {
    start,
    end: Temporal.Instant.from(end).add({ minutes: elapsedMinutes }).toString(),
  };
}

function buildRecentOffscreenEvents(state: State): ParallelLineRecentEvent[] {
  return state.secrets.offscreenEventLog.slice(-RECENT_OFFSCREEN_LIMIT).map((event) => ({
    lineId: event.lineId,
    actorIds: event.actorIds,
    // canonical 字段：写入时已决定，运行期不再对 summary 做正则推断。
    pressureType: event.pressureType,
    summary: event.summary,
  }));
}

function buildPressurePalette(
  timeline: State["public"]["campaign"]["timeline"],
  recentEvents: readonly ParallelLineRecentEvent[],
): ParallelLinePressureSlotHint[] {
  const recentPressureTypes = recentEvents.map((event) => event.pressureType);
  return getTimelinePressureSlots(timeline).map((slot) => toSlotHint(slot, recentPressureTypes));
}

function toSlotHint(
  slot: TimelinePressureSlot,
  recentPressureTypes: readonly string[],
): ParallelLinePressureSlotHint {
  const recentUses = recentPressureTypes.filter((type) => type === slot.pressureType).length;
  const windowStart = Math.max(0, recentPressureTypes.length - slot.cooldownTurns);
  const coolingDown =
    slot.cooldownTurns > 0 && recentPressureTypes.slice(windowStart).includes(slot.pressureType);
  return { ...slot, recentUses, coolingDown };
}

function buildKnownFacts(state: State, input: AssembleParallelLineInput): string[] {
  const facts: string[] = [];
  // 从 public memory 提取最近事件标题
  for (const event of state.public.memory.eventLog.slice(-5)) {
    facts.push(`${event.title}: ${event.summary}`);
  }
  // 从 pinnedFacts 取关键 world/faction
  for (const fact of state.public.memory.pinnedFacts) {
    if (fact.scope === "world" || fact.scope === "faction") {
      facts.push(fact.text);
    }
  }
  if (input.additionalKnownFacts !== undefined) {
    facts.push(...input.additionalKnownFacts);
  }
  return facts.slice(-MAX_KNOWN_FACTS);
}

function buildPrivateFacts(state: State, input: AssembleParallelLineInput): string[] {
  const facts: string[] = [];
  // 幕后事件的事实已随 recentOffscreenEvents 提供。
  for (const secret of state.secrets.facts) {
    if (secret.sourceEventId === null && !secret.isPublic) {
      facts.push(secret.text);
    }
  }
  if (input.additionalPrivateFacts !== undefined) {
    facts.push(...input.additionalPrivateFacts);
  }
  return facts.slice(-MAX_PRIVATE_FACTS);
}

function buildActorGoals(state: State): string[] {
  return allActorAgendas(state.secrets).map((agenda) => formatAgendaGoal(agenda));
}

function formatAgendaGoal(agenda: ActorAgendaState): string {
  const order = agenda.currentOrder === null ? "" : ` (order: ${agenda.currentOrder})`;
  return `${agenda.actorId}: goal=${agenda.goal}, fear=${agenda.fear}${order}`;
}

function buildForbiddenEscalations(state: State, input: AssembleParallelLineInput): string[] {
  const escalations =
    input.forbiddenEscalations !== undefined ? [...input.forbiddenEscalations] : [];
  // storyWindow.forbiddenEscalations 自动注入
  if (state.public.scene.storyWindow !== null) {
    for (const forbidden of state.public.scene.storyWindow.forbiddenEscalations) {
      if (!escalations.includes(forbidden)) {
        escalations.push(forbidden);
      }
    }
  }
  return escalations;
}

function buildPreviousLineState(state: State, lineId: string): string {
  const matching = state.secrets.offscreenEventLog.filter((event) => event.lineId === lineId);
  const latest = matching.at(-1);
  if (latest === undefined) {
    return "No previous line state recorded.";
  }
  return `Latest ${lineId} event: ${latest.summary} (${latest.timeRange.start} – ${latest.timeRange.end})`;
}

function buildPlayerSideSummary(state: State): string {
  const protagonist = state.public.actors[state.public.protagonistActorId];
  if (protagonist === undefined) return "Player state unknown.";
  const location = formatLocation(state);
  const situation = state.public.scene.situation;
  const wounds = protagonist.condition.wounds.length;
  const allies = state.public.allyActorIds
    .map((id) => state.public.actors[id]?.presentation.renderName ?? id)
    .join(", ");
  return `${protagonist.presentation.renderName} at ${location} (${situation}). Wounds: ${wounds}. Allies: ${allies.length > 0 ? allies : "none"}.`;
}

function formatLocation(state: State): string {
  const location = state.public.scene.location;
  return [location.region, location.site, location.detail]
    .filter((part) => part.length > 0)
    .join(" · ");
}
