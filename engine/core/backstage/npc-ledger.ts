import type { ActorKnowledgeLens, SecretFact, State } from "../state/state.ts";

import { allActorAgendas, getActorKnowledgeLens } from "../secrets/secret-actor-state.ts";
import { isConcealed } from "../secrets/secret-facts.ts";

/** 每类认知只展示最近几条，更早的给出条数。 */
const KNOWLEDGE_LIMIT = 6;

/** 结算器和后台导演共用的秘密账本条目；标题和用法由各自写。 */

/** 开局或登记人物时定下的秘密，例如真名、动机、原作人物的着落。 */
export function standingSecretLines(state: State): string[] {
  return state.secrets.facts
    .filter(({ sourceEventId, isPublic }) => sourceEventId === null && !isPublic)
    .map((fact) => `- ${standingSecretLine(state, fact)}`);
}

/** 开局表带来的内容有些主角本来就知道，没有登记知情者和短语，由读者按标题判断。 */
function standingSecretLine(state: State, fact: SecretFact): string {
  const { id, text, knownBy, markers } = fact;
  return [
    id,
    ...(knownBy.length === 0 ? [] : [`知情：${knownBy.join("、")}`]),
    text,
    ...(markers.length === 0
      ? []
      : [
          `短语：${markers.join("、")}`,
          isConcealed(state, fact) ? "此刻不得写给玩家" : "可以写给玩家",
        ]),
  ].join("｜");
}

/** 每个 NPC 想要什么、正在做什么、知道什么。 */
export function npcLedgerLines(state: State): string[] {
  const present = new Set(state.public.scene.presentActorIds);
  return allActorAgendas(state.secrets).flatMap((agenda) => {
    const name = state.public.actors[agenda.actorId]?.presentation.internalName ?? agenda.actorId;
    const lens = getActorKnowledgeLens(state.secrets, agenda.actorId);
    return [
      `- ${name}（${agenda.actorId}，${present.has(agenda.actorId) ? "在场" : "不在场"}）想要：${agenda.goal}｜最怕：${agenda.fear}｜正在做：${agenda.currentOrder ?? "未定"}`,
      ...(lens === undefined ? [] : formatKnowledge(lens)),
    ];
  });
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
