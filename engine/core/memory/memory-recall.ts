/** 记忆检索：长期事实、事件和每回合摘要一起按关键词或人物查。 */

import type { EventMemory, MemoryFact, State, TurnLogEntry } from "../state/state.ts";

export interface RecallMemoryQuery {
  /** 命中任何一个即可。 */
  keywords: readonly string[];
  /** 同时匹配该人物的名字。 */
  actorId: string | undefined;
  limit: number;
}

export interface RecallMemoryResult {
  facts: MemoryFact[];
  events: EventMemory[];
  turns: TurnLogEntry[];
  totalMatches: number;
}

export function recallMemory(state: State, query: RecallMemoryQuery): RecallMemoryResult {
  const { memory, turnLog } = state.public;
  const matches = matcher(state, query);
  const facts = memory.pinnedFacts.filter(({ subject, text }) => matches(`${subject} ${text}`));
  const events = memory.eventLog.filter(({ title, summary }) => matches(`${title} ${summary}`));
  const turns = turnLog.filter(({ summary }) => matches(summary));
  return {
    facts: facts.slice(-query.limit),
    events: events.slice(-query.limit),
    turns: turns.slice(-query.limit),
    totalMatches: facts.length + events.length + turns.length,
  };
}

function matcher(state: State, query: RecallMemoryQuery): (text: string) => boolean {
  const names = actorNames(state, query.actorId);
  return (text) => mentionsAny(text, names) && mentionsAny(text, query.keywords);
}

/** 没有给出条件时不过滤。 */
function mentionsAny(text: string, needles: readonly string[]): boolean {
  const haystack = text.toLowerCase();
  return needles.length === 0 || needles.some((needle) => haystack.includes(needle.toLowerCase()));
}

/** 记忆正文写的是人名而不是 id，所以按 id 查时要连同名字一起匹配。 */
function actorNames(state: State, actorId: string | undefined): string[] {
  if (actorId === undefined) {
    return [];
  }
  const presentation = state.public.actors[actorId]?.presentation;
  return presentation === undefined
    ? [actorId]
    : [actorId, presentation.internalName, presentation.renderName];
}
