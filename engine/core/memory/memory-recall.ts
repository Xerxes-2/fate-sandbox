/**
 * Campaign memory 检索引擎（backlog #6b）。
 *
 * 无向量、无外部依赖——纯关键词/actor/地点/scope 过滤即可。
 * eventLog + pinnedFacts + dailyEvents + dailySummaries 全量可搜。
 */

import type {
  CampaignMemory,
  DailyEventMemory,
  DailySummaryMemory,
  MajorEventMemory,
  MemoryFact,
  State,
} from "../state/state.ts";

export interface RecallMemoryQuery {
  /** 关键词搜索（中英文均可，空格分词 OR 语义） */
  keywords?: string[];
  /** 按 actorId 过滤；同时匹配该人物的名字 */
  actorId?: string;
  /** 按地点关键词过滤 */
  location?: string;
  /** 按 scope 过滤（仅 pinnedFacts） */
  scope?: string;
  /** 最多返回条数 */
  limit?: number;
}

export interface RecallMemoryResult {
  pinnedFacts: MemoryFact[];
  events: MajorEventMemory[];
  dailyEvents: DailyEventMemory[];
  dailySummaries: DailySummaryMemory[];
  totalMatches: number;
}

const DEFAULT_LIMIT = 8;

export function recallMemory(state: State, query: RecallMemoryQuery): RecallMemoryResult {
  const { memory } = state.public;
  const names = actorNames(state, query.actorId);
  const limit = Math.min(Math.max(query.limit ?? DEFAULT_LIMIT, 1), 20);

  const matchedFacts = filterPinnedFacts(memory, query, names);
  const matchedEvents = filterEvents(memory, query, names);
  const matchedDailyEvents = filterDailyEvents(memory, query, names);
  const matchedSummaries = filterSummaries(memory, query, names);

  const totalMatches =
    matchedFacts.length +
    matchedEvents.length +
    matchedDailyEvents.length +
    matchedSummaries.length;

  return {
    pinnedFacts: matchedFacts.slice(-limit),
    events: matchedEvents.slice(-limit),
    dailyEvents: matchedDailyEvents.slice(-limit),
    dailySummaries: matchedSummaries.slice(-limit),
    totalMatches,
  };
}

function filterDailyEvents(
  memory: CampaignMemory,
  query: RecallMemoryQuery,
  names: ActorNames,
): DailyEventMemory[] {
  return memory.dailyEvents.filter((event) => matchesDailyEvent(event, query, names));
}

function matchesDailyEvent(
  event: DailyEventMemory,
  query: RecallMemoryQuery,
  names: ActorNames,
): boolean {
  const haystack = `${event.eventKind} ${event.title} ${event.summary}`;
  if (!mentionsActor(haystack, names)) {
    return false;
  }
  return matchesKeywords(haystack, query);
}

function filterPinnedFacts(
  memory: CampaignMemory,
  query: RecallMemoryQuery,
  names: ActorNames,
): MemoryFact[] {
  return memory.pinnedFacts.filter((fact) => matchesPinnedFact(fact, query, names));
}

function matchesPinnedFact(fact: MemoryFact, query: RecallMemoryQuery, names: ActorNames): boolean {
  if (query.scope !== undefined && fact.scope !== query.scope) {
    return false;
  }
  if (!mentionsActor(`${fact.subject} ${fact.text}`, names)) {
    return false;
  }
  return matchesKeywords(`${fact.subject} ${fact.text}`, query);
}

function filterEvents(
  memory: CampaignMemory,
  query: RecallMemoryQuery,
  names: ActorNames,
): MajorEventMemory[] {
  return memory.eventLog.filter((event) => matchesEvent(event, query, names));
}

function matchesEvent(
  event: MajorEventMemory,
  query: RecallMemoryQuery,
  names: ActorNames,
): boolean {
  const claimTexts = (event.claims ?? []).map((claim) => claim.statement).join(" ");
  const haystack = `${event.title} ${event.summary} ${event.consequences.join(" ")} ${claimTexts}`;
  if (!mentionsActor(haystack, names)) {
    return false;
  }
  return matchesKeywords(haystack, query);
}

function filterSummaries(
  memory: CampaignMemory,
  query: RecallMemoryQuery,
  names: ActorNames,
): DailySummaryMemory[] {
  return memory.dailySummaries.filter((summary) => matchesSummary(summary, query, names));
}

function matchesSummary(
  summary: DailySummaryMemory,
  query: RecallMemoryQuery,
  names: ActorNames,
): boolean {
  const haystack = summary.summary;
  if (!mentionsActor(haystack, names)) {
    return false;
  }
  return matchesKeywords(haystack, query);
}

function matchesKeywords(haystack: string, query: RecallMemoryQuery): boolean {
  const keywords = query.keywords;
  const location = query.location;
  // 如果没有任何关键词和地点过滤，返回全部
  if ((keywords === undefined || keywords.length === 0) && location === undefined) {
    return true;
  }
  const lowerHaystack = haystack.toLowerCase();
  // location 是 AND 条件
  if (location !== undefined && !lowerHaystack.includes(location.toLowerCase())) {
    return false;
  }
  // keywords 是 OR 条件（任何一个匹配即可）
  if (keywords !== undefined && keywords.length > 0) {
    return keywords.some((keyword) => lowerHaystack.includes(keyword.toLowerCase()));
  }
  return true;
}

/** 记忆正文写的是人名而不是 id，所以按 id 查时要连同名字一起匹配；undefined 表示不按人过滤。 */
type ActorNames = readonly string[] | undefined;

function actorNames(state: State, actorId: string | undefined): ActorNames {
  if (actorId === undefined) {
    return undefined;
  }
  const presentation = state.public.actors[actorId]?.presentation;
  return presentation === undefined
    ? [actorId]
    : [actorId, presentation.internalName, presentation.renderName];
}

function mentionsActor(haystack: string, names: ActorNames): boolean {
  return names === undefined || names.some((name) => matchesText(haystack, name));
}

function matchesText(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}
