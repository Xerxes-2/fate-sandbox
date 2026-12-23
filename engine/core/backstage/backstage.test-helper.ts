import type { ParallelLineOutput } from "../state/state.ts";

export function backstageCandidate(
  lineId: string,
  outcome: ParallelLineOutput["outcome"] = "progress",
): ParallelLineOutput {
  return {
    lineId,
    timelineId: "fsn",
    actorIds: [lineId],
    outcome,
    privateSummary: "Caster 正在抽取沉睡住户的魔力。",
    facts: [{ text: "结界外扩", knownBy: [lineId], markers: ["结界外扩"] }],
    publicLeakCandidates: ["居民异常疲惫"],
    hiddenNames: [],
    futureHooks: [],
    toneDriftRisk: "none",
    genreFitNotes: [],
    riskFlags: [],
    optionalNarrativeSnippet: null,
  };
}
