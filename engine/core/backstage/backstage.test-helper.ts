import type { DirectorEvent } from "./parallel-line-output-schema.ts";

export function backstageCandidate(actorId: string): DirectorEvent {
  return {
    kind: "event",
    lineId: "caster-ryudou",
    actorIds: [actorId],
    summary: "Caster 正在抽取沉睡住户的魔力。",
    facts: [{ text: "结界外扩", knownBy: [actorId], markers: ["结界外扩"] }],
    hiddenNames: [],
    visibleTraces: ["居民异常疲惫"],
    futureHooks: [],
  };
}
