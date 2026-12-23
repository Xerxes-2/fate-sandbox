import type { ActorAgendaState, ActorId, ActorKnowledgeLens, State } from "../state/state.ts";

import {
  deleteActorAgenda,
  deleteActorKnowledgeLens,
  getActorAgenda,
  getActorKnowledgeLens,
  setActorAgenda,
  setActorKnowledgeLens,
} from "../secrets/secret-actor-state.ts";

export type KnowledgeLensCategory = "knows" | "suspects" | "falseBeliefs" | "forbiddenKnowledge";

export interface UpsertActorAgendaInput {
  actorId: ActorId;
  goal: string;
  fear: string;
  currentOrder: string | null;
  lastIndependentActionAt: string | null;
}

export interface ReviseActorAgendaInput {
  goal?: string;
  fear?: string;
  /** null 表示当前没有指令。 */
  currentOrder?: string | null;
  /** 本轮在主角视野外自主行动过；由引擎盖上当前时刻。 */
  actedOffscreen?: boolean;
}

export function upsertActorAgenda(state: State, input: UpsertActorAgendaInput): ActorAgendaState {
  assertActorExists(state, input.actorId);
  const agenda = normalizeAgenda(input);
  setActorAgenda(state.secrets, input.actorId, agenda);
  return agenda;
}

/** 只改给出的字段；第一次登记必须同时给出 goal 和 fear。 */
export function reviseActorAgenda(
  state: State,
  actorId: ActorId,
  input: ReviseActorAgendaInput,
): ActorAgendaState {
  const current = getActorAgenda(state.secrets, actorId);
  const goal = input.goal ?? current?.goal;
  const fear = input.fear ?? current?.fear;
  if (goal === undefined || fear === undefined) {
    throw new Error(`actor ${actorId} 还没有 agenda；第一次登记必须同时给出 goal 和 fear。`);
  }
  return upsertActorAgenda(state, {
    actorId,
    goal,
    fear,
    currentOrder:
      input.currentOrder === undefined ? (current?.currentOrder ?? null) : input.currentOrder,
    lastIndependentActionAt:
      input.actedOffscreen === true
        ? state.public.clock.currentAt
        : (current?.lastIndependentActionAt ?? null),
  });
}

export function recordActorKnowledgeFact(
  state: State,
  actorId: ActorId,
  category: KnowledgeLensCategory,
  fact: string,
): ActorKnowledgeLens {
  assertActorExists(state, actorId);
  const lens = ensureKnowledgeLens(state, actorId);
  const entries = lensEntries(lens, category);
  const normalizedFact = normalizeFact(fact, "fact");
  if (!entries.includes(normalizedFact)) {
    entries.push(normalizedFact);
  }
  return structuredClone(lens);
}

/** 按原文删除一条认知，不论它在哪一类。 */
export function forgetActorKnowledge(
  state: State,
  actorId: ActorId,
  fact: string,
): ActorKnowledgeLens {
  const lens = findActorKnowledgeLens(state, actorId);
  const normalizedFact = normalizeFact(fact, "forget");
  const entries = [lens?.knows, lens?.suspects, lens?.falseBeliefs, lens?.forbiddenKnowledge].find(
    (list) => list?.includes(normalizedFact) === true,
  );
  if (lens === undefined || entries === undefined) {
    throw new Error(`actor ${actorId} 的认知里没有这一条：${normalizedFact}。`);
  }
  entries.splice(entries.indexOf(normalizedFact), 1);
  return structuredClone(lens);
}

/** NPC 退出本局跟踪：清除 agenda 与认知；印象卡和关系记录保留。 */
export function stopTrackingActor(state: State, actorId: ActorId): void {
  const tracked =
    getActorAgenda(state.secrets, actorId) !== undefined ||
    getActorKnowledgeLens(state.secrets, actorId) !== undefined;
  if (!tracked) {
    throw new Error(`actor ${actorId} 没有需要清除的 agenda 或认知。`);
  }
  deleteActorAgenda(state.secrets, actorId);
  deleteActorKnowledgeLens(state.secrets, actorId);
}

function normalizeAgenda(input: UpsertActorAgendaInput): ActorAgendaState {
  return {
    actorId: input.actorId,
    goal: normalizeFact(input.goal, "goal"),
    fear: normalizeFact(input.fear, "fear"),
    currentOrder:
      input.currentOrder === null ? null : normalizeFact(input.currentOrder, "currentOrder"),
    lastIndependentActionAt: input.lastIndependentActionAt,
  };
}

function normalizeFact(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`${fieldName} 不能为空。`);
  }
  return trimmed;
}

function ensureKnowledgeLens(state: State, actorId: ActorId): ActorKnowledgeLens {
  const lens = findActorKnowledgeLens(state, actorId);
  if (lens !== undefined) {
    return lens;
  }
  const fresh = { actorId, knows: [], suspects: [], falseBeliefs: [], forbiddenKnowledge: [] };
  setActorKnowledgeLens(state.secrets, actorId, fresh);
  return fresh;
}

function findActorKnowledgeLens(state: State, actorId: ActorId): ActorKnowledgeLens | undefined {
  return getActorKnowledgeLens(state.secrets, actorId);
}

function lensEntries(lens: ActorKnowledgeLens, category: KnowledgeLensCategory): string[] {
  switch (category) {
    case "knows":
      return lens.knows;
    case "suspects":
      return lens.suspects;
    case "falseBeliefs":
      return lens.falseBeliefs;
    case "forbiddenKnowledge":
      return lens.forbiddenKnowledge;
    default:
      throw new Error(`unknown knowledge lens category: ${String(category)}`);
  }
}

function assertActorExists(state: State, actorId: ActorId): void {
  if (state.public.actors[actorId] === undefined) {
    throw new Error(`actor ${actorId} 不存在。`);
  }
}
