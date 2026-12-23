import type { ActorId, OffscreenFact, State } from "../state/state.ts";

import { assertNonEmptyString, isRecord } from "../utils/typebox-validation.ts";

/**
 * 幕后事实的知情边界：每条事实记录谁知道（knownBy）和只有知情者才说得出的
 * 短语（markers）。主角不知情时，markers 不得进入玩家看得到的文本。
 * markers 是字面匹配，拦不住完全换一种说法的改写。
 */

/** 一个主角尚不该知道的短语，以及它的来源。 */
export interface GuardedPhrase {
  phrase: string;
  source: string;
}

export interface DiscloseOffscreenFactsInput {
  factIds: readonly string[];
  /** 新获知这些事实的 actor；可以是主角，也可以是 NPC。 */
  actorIds: readonly ActorId[];
  /** 主角新得知的人物姓名。 */
  names?: readonly string[];
}

/** 主角尚不知道的幕后事实，按记录顺序。 */
export function undisclosedOffscreenFacts(state: State): OffscreenFact[] {
  const { protagonistActorId } = state.public;
  return state.secrets.offscreenEventLog
    .flatMap((event) => event.facts)
    .filter((fact) => !fact.knownBy.includes(protagonistActorId));
}

export function undisclosedNames(state: State): string[] {
  return [...new Set(state.secrets.offscreenEventLog.flatMap((event) => event.hiddenNames))];
}

/** 主角已知事实里的短语不再拦截，哪怕另一条未公开事实也用了它。 */
export function guardedPhrases(state: State): GuardedPhrase[] {
  const { protagonistActorId } = state.public;
  const known = new Set(
    state.secrets.offscreenEventLog
      .flatMap((event) => event.facts)
      .filter((fact) => fact.knownBy.includes(protagonistActorId))
      .flatMap((fact) => fact.markers),
  );
  return [
    ...undisclosedOffscreenFacts(state).flatMap((fact) =>
      fact.markers
        .filter((phrase) => !known.has(phrase))
        .map((phrase) => ({ phrase, source: fact.id })),
    ),
    ...undisclosedNames(state).map((phrase) => ({ phrase, source: "人物姓名" })),
  ];
}

export function discloseOffscreenFacts(
  draft: State,
  input: DiscloseOffscreenFactsInput,
): OffscreenFact[] {
  const actorIds = input.actorIds.map((actorId) => assertNonEmptyString(actorId, "actorIds[]"));
  const facts = draft.secrets.offscreenEventLog.flatMap((event) => event.facts);
  const disclosed = input.factIds.map((factId) => {
    const fact = facts.find((candidate) => candidate.id === factId);
    if (fact === undefined) {
      throw new Error(`幕后事实不存在: ${factId}。可用的 id 见后台账本。`);
    }
    fact.knownBy = [...new Set([...fact.knownBy, ...actorIds])];
    return fact;
  });
  const protagonistLearned = actorIds.includes(draft.public.protagonistActorId) ? disclosed : [];
  for (const event of draft.secrets.offscreenEventLog) {
    event.hiddenNames = event.hiddenNames.filter(
      (name) =>
        input.names?.includes(name) !== true &&
        !protagonistLearned.some((fact) => fact.text.includes(name)),
    );
  }
  return disclosed;
}

export function findOffscreenLeaks(
  texts: readonly string[],
  guarded: readonly GuardedPhrase[],
): GuardedPhrase[] {
  return guarded.filter(({ phrase }) => texts.some((text) => text.includes(phrase)));
}

/** 领域事件提交前的关口：公开状态不得新增主角不知情的幕后事实。 */
export function assertNoOffscreenFactLeak(before: State, after: State): void {
  const guarded = guardedPhrases(after);
  if (guarded.length === 0) {
    return;
  }
  const known = new Set(publicTexts(before));
  const added = publicTexts(after).filter((text) => !known.has(text));
  const leaks = findOffscreenLeaks(added, guarded);
  if (leaks.length > 0) {
    throw new Error(`公开状态写入被拦截：${describeOffscreenLeaks(leaks)}`);
  }
}

export function describeOffscreenLeaks(leaks: readonly GuardedPhrase[]): string {
  const hits = leaks.map(({ phrase, source }) => `「${phrase}」（${source}）`).join("、");
  return (
    `${hits} 属于主角还不知道的幕后信息。` +
    "改成主角能看到、听到的表象；如果主角本轮确实得知了，先调用 disclose_offscreen_fact。"
  );
}

/** 玩家看得到的全部文本。internalName 只供 GM 使用，不算公开。 */
export function publicTexts(state: State): string[] {
  return collectTexts(state.public);
}

function collectTexts(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.flatMap((entry) => collectTexts(entry));
  }
  if (!isRecord(value)) {
    return [];
  }
  return Object.entries(value).flatMap(([key, entry]) =>
    key === "internalName" ? [] : collectTexts(entry),
  );
}
