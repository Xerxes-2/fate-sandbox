import type { ActorId, NoblePhantasm, SecretFact, State } from "../state/state.ts";
import type { SecretInput } from "./secrets-schema.ts";

import { recordMemory } from "../memory/memory.ts";
import { settleOldestObligation } from "../turn/obligations.ts";
import { createId } from "../utils/ids.ts";
import { assertNonEmptyString, isRecord } from "../utils/typebox-validation.ts";

/**
 * 还不是人人知道的事只有这一本账：真名、宝具、动机、开局定下的事实、幕后事件都在
 * `secrets.facts`。每条写明谁知道（knownBy）和只有知情者才说得出的短语（markers）；
 * 不该让玩家看到时，markers 不得进入公开状态、packet 和正文。
 * markers 是字面匹配，拦不住完全换一种说法的改写。
 */

/** 一个此刻不能写给玩家的短语，以及它的来源。 */
export interface GuardedPhrase {
  phrase: string;
  source: string;
}

/** 单字会误伤几乎所有文本，不拿来拦截。 */
const MIN_MARKER_CHARS = 2;

/**
 * 主角自己的真名和宝具，主角当然知道，但写出来等于告诉在场的人：要等在场有别人知道，
 * 或已经人人皆知，才放行。其余的事，主角知道就可以写。
 */
export function isConcealed(state: State, fact: SecretFact): boolean {
  const { protagonistActorId, scene } = state.public;
  if (fact.isPublic) {
    return false;
  }
  return isOwnIdentity(state, fact)
    ? !scene.presentActorIds.some(
        (actorId) => actorId !== protagonistActorId && fact.knownBy.includes(actorId),
      )
    : !fact.knownBy.includes(protagonistActorId);
}

function isOwnIdentity(state: State, { detail }: SecretFact): boolean {
  return detail.kind !== "plain" && detail.actorId === state.public.protagonistActorId;
}

export function concealedFacts(state: State): SecretFact[] {
  return state.secrets.facts.filter((fact) => isConcealed(state, fact));
}

export function undisclosedNames(state: State): string[] {
  return [...new Set(state.secrets.offscreenEventLog.flatMap((event) => event.hiddenNames))];
}

/** 可以写的事实里的短语不再拦截，哪怕另一条未公开事实也用了它。 */
export function guardedPhrases(state: State): GuardedPhrase[] {
  const open = new Set(
    state.secrets.facts
      .filter((fact) => !isConcealed(state, fact))
      .flatMap(({ markers }) => markers),
  );
  return [
    ...concealedFacts(state).flatMap(({ id, markers }) =>
      markers
        .filter((phrase) => phrase.length >= MIN_MARKER_CHARS && !open.has(phrase))
        .map((phrase) => ({ phrase, source: id })),
    ),
    ...undisclosedNames(state).map((phrase) => ({ phrase, source: "人物姓名" })),
  ];
}

/**
 * 正文里要遮蔽的真名和宝具名。渲染器看不到秘密，却可能凭原作知识认出人来；
 * 其他短语它无从得知，遮蔽只会误伤巧合。
 */
export function concealedIdentityNames(state: State): string[] {
  const identities = new Set(
    concealedFacts(state)
      .filter(({ detail }) => detail.kind !== "plain")
      .map(({ id }) => id),
  );
  return [
    ...new Set(
      guardedPhrases(state)
        .filter(({ source }) => identities.has(source))
        .map(({ phrase }) => phrase),
    ),
  ];
}

export interface RecordedSecrets {
  facts: SecretFact[];
  /** 公开状态里早就写着的短语；拦截只管新写入的文本。 */
  alreadyPublic: string[];
}

export function recordSecrets(draft: State, inputs: readonly SecretInput[]): RecordedSecrets {
  const texts = publicTexts(draft);
  const facts = inputs.map((input) => recordSecret(draft, input));
  return {
    facts,
    alreadyPublic: facts
      .flatMap(({ markers }) => markers)
      .filter((marker) => texts.some((text) => text.includes(marker))),
  };
}

function recordSecret(draft: State, input: SecretInput): SecretFact {
  if (input.kind === "plain") {
    return pushFact(draft, {
      id: createId(draft, "secret"),
      text: input.text,
      knownBy: input.knownBy,
      markers: input.markers,
    });
  }
  const actor = draft.public.actors[input.actorId];
  if (actor === undefined) {
    throw new Error(`actor 不存在: ${input.actorId}`);
  }
  if (actor.servantForm === null) {
    throw new Error(`actor 不是从者: ${input.actorId}`);
  }
  const { actorId } = input;
  const existing = draft.secrets.facts.find(({ detail }) =>
    input.kind === "true-name"
      ? detail.kind === "true-name" && detail.actorId === actorId
      : detail.kind === "noble-phantasm" &&
        detail.actorId === actorId &&
        detail.noblePhantasm.name === input.noblePhantasm.name,
  );
  if (existing?.isPublic === true) {
    throw new Error(`${existing.id} 已经人人皆知，不能再改成秘密。`);
  }
  const name = input.kind === "true-name" ? input.name : input.noblePhantasm.name;
  const label = input.kind === "true-name" ? "真名" : "宝具";
  const next = {
    text: `${actor.presentation.renderName}的${label}是${name}。`,
    knownBy: [...new Set([actorId, ...(existing?.knownBy ?? []), ...(input.knownBy ?? [])])],
    markers: [...new Set([name, ...(input.aliases ?? [])])],
    detail:
      input.kind === "true-name"
        ? { kind: input.kind, actorId, name }
        : { kind: input.kind, actorId, noblePhantasm: input.noblePhantasm },
  };
  const fact =
    existing === undefined
      ? pushFact(draft, { id: createId(draft, "secret"), ...next })
      : Object.assign(existing, next);
  if (isKnownToPlayerSide(draft, fact)) {
    revealIdentity(draft, fact);
  }
  return fact;
}

/** 登记时没有特别说明的，就是一条没有公开、也不属于任何幕后事件的普通事实。 */
export function pushFact(
  draft: State,
  fact: Pick<SecretFact, "id" | "text"> & Partial<SecretFact>,
): SecretFact {
  const complete: SecretFact = {
    knownBy: [],
    isPublic: false,
    markers: [],
    detail: { kind: "plain" },
    sourceEventId: null,
    ...fact,
  };
  draft.secrets.facts.push(complete);
  return complete;
}

export interface DiscloseFactsInput {
  factIds: readonly string[];
  /** 新获知这些事实的 actor；可以是主角，也可以是 NPC。 */
  actorIds: readonly ActorId[];
  /** 已经人人皆知。 */
  toEveryone?: boolean;
  /** 主角新得知的人物姓名。 */
  names?: readonly string[];
}

export function discloseFacts(draft: State, input: DiscloseFactsInput): SecretFact[] {
  const { protagonistActorId } = draft.public;
  const actorIds = input.actorIds.map((actorId) => assertNonEmptyString(actorId, "actorIds[]"));
  const facts = input.factIds.map((factId) => {
    const fact = draft.secrets.facts.find(({ id }) => id === factId);
    if (fact === undefined) {
      throw new Error(`秘密不存在: ${factId}。可用的 id 见后台账本。`);
    }
    return fact;
  });
  for (const fact of facts) {
    const { knownBy, isPublic } = fact;
    const wasKnown = isKnownToPlayerSide(draft, fact);
    fact.knownBy = [...new Set([...fact.knownBy, ...actorIds])];
    fact.isPublic = fact.isPublic || input.toEveryone === true;
    if (!wasKnown && isKnownToPlayerSide(draft, fact)) {
      revealIdentity(draft, fact);
    }
    if (fact.knownBy.length > knownBy.length || fact.isPublic !== isPublic) {
      settleOldestObligation(draft, ["disclose-fact"]);
    }
  }
  const learned = facts.filter(
    (fact) => fact.isPublic || fact.knownBy.includes(protagonistActorId),
  );
  for (const event of draft.secrets.offscreenEventLog) {
    event.hiddenNames = event.hiddenNames.filter(
      (name) =>
        input.names?.includes(name) !== true && !learned.some((fact) => fact.text.includes(name)),
    );
  }
  return facts;
}

/** 从者面板只有一份：别人的身份主角知道就更新，主角自己的要等人人皆知。 */
function isKnownToPlayerSide(state: State, fact: SecretFact): boolean {
  return (
    fact.isPublic ||
    (!isOwnIdentity(state, fact) && fact.knownBy.includes(state.public.protagonistActorId))
  );
}

function revealIdentity(draft: State, { detail, text }: SecretFact): void {
  if (detail.kind === "plain") {
    return;
  }
  const servant = draft.public.actors[detail.actorId]?.servantForm;
  if (servant === undefined || servant === null) {
    return;
  }
  if (detail.kind === "true-name") {
    servant.identity.trueName = { status: "revealed", display: detail.name };
  } else {
    showNoblePhantasm(servant.noblePhantasms, detail.noblePhantasm);
  }
  recordMemory(draft, {
    kind: "record-major-event",
    title: detail.kind === "true-name" ? "真名揭示" : "宝具揭示",
    summary: text,
    consequences: [],
    claims: [
      { kind: "identity", statement: text, certainty: "confirmed", evidence: "剧情内得知。" },
    ],
  });
}

/** 面板上可能已有一条未确认的占位宝具，揭示时替换它，而不是多出一条。 */
function showNoblePhantasm(shown: NoblePhantasm[], secret: NoblePhantasm): void {
  const hidden = shown.filter(({ status }) => status === "hidden");
  const placeholder =
    hidden.find(({ name }) => name.includes(secret.name) || secret.name.includes(name)) ??
    hidden[0];
  const revealed = { ...secret, status: "revealed" as const };
  if (placeholder === undefined) {
    shown.push(revealed);
  } else {
    shown[shown.indexOf(placeholder)] = revealed;
  }
}

export function findLeaks(
  texts: readonly string[],
  guarded: readonly GuardedPhrase[],
): GuardedPhrase[] {
  return guarded.filter(({ phrase }) => texts.some((text) => text.includes(phrase)));
}

/** 领域事件提交前的关口：公开状态不得新增此刻不能写给玩家的内容。 */
export function assertNoSecretLeak(before: State, after: State): void {
  const guarded = guardedPhrases(after);
  if (guarded.length === 0) {
    return;
  }
  const known = new Set(publicTexts(before));
  const added = publicTexts(after).filter((text) => !known.has(text));
  const leaks = findLeaks(added, guarded);
  if (leaks.length > 0) {
    throw new Error(`公开状态写入被拦截：${describeLeaks(leaks)}`);
  }
}

export function describeLeaks(leaks: readonly GuardedPhrase[]): string {
  const hits = leaks.map(({ phrase, source }) => `「${phrase}」（${source}）`).join("、");
  return (
    `${hits} 是主角还不知道的事，或主角自己还没有告诉在场任何人的身份。` +
    "改成此刻能看到、听到的表象；如果本轮确实有人得知了，先调用 disclose_fact。"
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
