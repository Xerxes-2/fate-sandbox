import type {
  ActorId,
  PublicActorState,
  PublicGameState,
  ServantCoreState,
  State,
} from "../state/state.ts";
import type {
  ActorInput,
  RetireActorInput,
  ScenePresenceInput,
  ServantInput,
} from "./actor-schema.ts";

import { setPresentActors } from "../scene/scene-lead.ts";
import { deleteSecretActorState } from "../secrets/secret-actor-state.ts";
import { assertNonEmptyString } from "../utils/typebox-validation.ts";
import { scenePresenceWithProtagonist } from "./actor-presence.ts";

export type { ActorInput } from "./actor-schema.ts";

export function setScenePresence(draft: State, input: ScenePresenceInput): ScenePresenceResult {
  assertNonEmptyString(input.reason, "reason");
  assertKnownActors(draft.public.actors, input.presentActorIds, "presentActorIds");
  assertKnownActors(draft.public.actors, input.allyActorIds, "allyActorIds");
  setPresentActors(draft, scenePresenceWithProtagonist(draft, input.presentActorIds));
  draft.public.allyActorIds = uniqueActorIds(input.allyActorIds);
  return { message: "场景在场 actor 已更新。" };
}

export type { ScenePresenceInput } from "./actor-schema.ts";

export interface ScenePresenceResult {
  message: string;
}

export type { RetireActorInput } from "./actor-schema.ts";

export interface RetireActorResult {
  message: string;
}

/** 登记或更新一个人。没写的字段沿用旧值；伤势、令咒、契约和灵基的损耗只随事件变动。 */
export function upsertActor(draft: State, input: ActorInput): string {
  const { id } = input;
  if (id === draft.public.protagonistActorId && input.servant?.trueNameStatus === "revealed") {
    throw new Error(
      "主角的真名不能靠登记公开；先用 record_secret 登记，说出口时用 disclose_fact。",
    );
  }
  const existing = draft.public.actors[id];
  if (existing === undefined) {
    const actor = createActor(input);
    draft.public.actors[id] = actor;
    return `已登记：${id}（${actor.presentation.renderName}）。`;
  }
  draft.public.actors[id] = reviseActor(existing, input);
  return `资料已更新：${id}。`;
}

function createActor(input: ActorInput): PublicActorState {
  const { id, internalName, publicIdentity, servant, commandSpells } = input;
  if (internalName === undefined || publicIdentity === undefined) {
    throw new Error(`${id} 还没登记过；第一次登记必须写 internalName 和 publicIdentity。`);
  }
  const servantForm = servant === undefined ? null : createServantForm(id, internalName, servant);
  return {
    id,
    kind: input.kind ?? (servantForm === null ? "human" : "spirit"),
    commandSpells: fullCommandSpells(commandSpells),
    magecraft: input.magecraft ?? null,
    servantForm,
    identity: { publicIdentity, background: publicIdentity },
    presentation: {
      internalName,
      // internalName 可能就是真名；没写正文用名的从者用公开的真名显示，通常是职阶名。
      renderName: input.renderName ?? servantForm?.identity.trueName.display ?? internalName,
      apparentAge: input.apparentAge ?? "玩家可见年龄未确认",
      outfit: input.outfit ?? {
        label: "玩家可见外观未确认",
        details: "玩家可见外观未确认",
      },
      demeanor: input.demeanor ?? "玩家可见举止未确认",
    },
    condition: { wounds: [], afflictions: [], permanentEffects: [] },
    inventory: { ordinaryItems: input.ordinaryItems ?? [] },
    abilities: input.abilities ?? [],
    relationshipToProtagonist: input.relationshipToProtagonist ?? {
      stance: "neutral",
      summary: "尚未建立关系。",
    },
  };
}

function reviseActor(existing: PublicActorState, input: ActorInput): PublicActorState {
  assertNoReset(existing, input);
  const { identity, presentation, servantForm } = existing;
  return {
    ...existing,
    kind: input.kind ?? existing.kind,
    commandSpells: existing.commandSpells ?? fullCommandSpells(input.commandSpells),
    magecraft: reviseMagecraft(existing.magecraft, input.magecraft),
    servantForm: reviseServantForm(existing, input),
    identity: { ...identity, publicIdentity: input.publicIdentity ?? identity.publicIdentity },
    presentation: {
      internalName: input.internalName ?? presentation.internalName,
      renderName:
        input.renderName ??
        // 化名没有单独登记过时，改名要一起改；从者的内部用名可能是真名，不能跟着改。
        (servantForm === null && presentation.renderName === presentation.internalName
          ? (input.internalName ?? presentation.renderName)
          : presentation.renderName),
      apparentAge: input.apparentAge ?? presentation.apparentAge,
      outfit: input.outfit ?? presentation.outfit,
      demeanor: input.demeanor ?? presentation.demeanor,
    },
    inventory: { ordinaryItems: input.ordinaryItems ?? existing.inventory.ordinaryItems },
    abilities: input.abilities ?? existing.abilities,
    relationshipToProtagonist:
      input.relationshipToProtagonist ?? existing.relationshipToProtagonist,
  };
}

/** 会变少的东西不能靠重新登记补满。 */
function assertNoReset(
  { id, commandSpells, servantForm }: PublicActorState,
  input: ActorInput,
): void {
  const { servant } = input;
  const refuse = (field: string, event: string): never => {
    throw new Error(
      `${id} 的 ${field} 已经登记，不能靠重新登记改动：省略它，变化用 ${event} 事件。`,
    );
  };
  if (
    commandSpells !== null &&
    input.commandSpells !== undefined &&
    input.commandSpells !== commandSpells.remaining
  ) {
    refuse("commandSpells", "use-command-spell 或 change-contract");
  }
  if (servantForm === null || servant === undefined) {
    return;
  }
  const { condition, contract } = servantForm;
  if (differs(servant.masterActorId, contract.masterActorId)) {
    refuse("servant.masterActorId", "change-contract");
  }
  if (differs(servant.mana, condition.mana.value)) {
    refuse("servant.mana", "spend-mana 或 restore-mana");
  }
  if (differs(servant.spiritualCore, condition.spiritualCore.value)) {
    refuse("servant.spiritualCore", "damage-spiritual-core");
  }
}

function differs<T>(written: T | undefined, current: T | null): boolean {
  return written !== undefined && written !== current;
}

function fullCommandSpells(count: number | undefined): PublicActorState["commandSpells"] {
  return count === undefined ? null : { total: count, remaining: count };
}

/** 资料可以更正，已经用掉的 Od 和回路状态留着。 */
function reviseMagecraft(
  existing: PublicActorState["magecraft"],
  next: ActorInput["magecraft"],
): PublicActorState["magecraft"] {
  if (existing === null || next === undefined) {
    return next ?? existing;
  }
  const { od, status } = existing.circuits;
  return { ...next, circuits: { ...next.circuits, od, status } };
}

function createServantForm(
  id: ActorId,
  internalName: string,
  servant: ServantInput,
): ServantCoreState {
  const { className, parameters, masterActorId = null } = servant;
  if (className === undefined || parameters === undefined) {
    throw new Error(
      `${id} 还没有灵基；第一次登记从者必须写 servant.className 和 servant.parameters。`,
    );
  }
  if (masterActorId === id) {
    throw new Error("从者不能是自己的御主。");
  }
  const status = servant.trueNameStatus ?? "hidden";
  const display = servant.trueNameDisplay ?? (status === "revealed" ? internalName : className);
  return {
    identity: { className, trueName: { status, display } },
    condition: {
      spiritualCore: { value: servant.spiritualCore ?? 100 },
      mana: { value: servant.mana ?? 100 },
      permanentDefects: [],
    },
    contract: { masterActorId, status: masterActorId === null ? "masterless" : "stable" },
    commandsReceived: [],
    parameters: { base: parameters, modifiers: [] },
    skills: {
      classSkills: servant.classSkills ?? [],
      personalSkills: servant.personalSkills ?? [],
    },
    noblePhantasms: servant.noblePhantasms ?? [],
  };
}

function reviseServantForm(
  { id, servantForm: form, presentation }: PublicActorState,
  { internalName, servant }: ActorInput,
): PublicActorState["servantForm"] {
  if (servant === undefined) {
    return form;
  }
  if (form === null) {
    return createServantForm(id, internalName ?? presentation.internalName, servant);
  }
  const { className, trueName } = form.identity;
  return {
    ...form,
    identity: {
      className: servant.className ?? className,
      trueName: {
        status: servant.trueNameStatus ?? trueName.status,
        display: servant.trueNameDisplay ?? trueName.display,
      },
    },
    parameters: { ...form.parameters, base: servant.parameters ?? form.parameters.base },
    skills: {
      classSkills: servant.classSkills ?? form.skills.classSkills,
      personalSkills: servant.personalSkills ?? form.skills.personalSkills,
    },
    noblePhantasms: servant.noblePhantasms ?? form.noblePhantasms,
  };
}

export function retireActor(draft: State, input: RetireActorInput): RetireActorResult {
  const actorId = assertNonEmptyString(input.actorId, "actorId");
  assertNonEmptyString(input.reason, "reason");
  if (actorId === draft.public.protagonistActorId) {
    throw new Error("不能 retire protagonist。");
  }
  const actor = draft.public.actors[actorId];
  if (actor === undefined) {
    throw new Error(`actor 不存在，无法 retire: ${actorId}。`);
  }
  assertActorHasNoBlockingReferences(draft.public, actorId);
  removeActorEverywhere(draft, actorId);
  return { message: `actor 已退场并从当前 registry 移除：${actorId}。` };
}

/**
 * actor 生命周期的唯一级联出口：从所有按 actorId 聚合的状态中抹除该 actor。
 * 独占状态（public.actors / public.actorImpressions / secrets.actorStates）按 key 删除；
 * 关系边（两层 relationshipSignals）凡是碰到该 actor 的一端就一起删。
 * 所有退场路径必须走这里，不允许再手动逐表删除。
 */
export function removeActorEverywhere(draft: State, actorId: ActorId): void {
  delete draft.public.actors[actorId];
  delete draft.public.actorImpressions[actorId];
  deleteSecretActorState(draft.secrets, actorId);
  setPresentActors(
    draft,
    draft.public.scene.presentActorIds.filter((presentActorId) => presentActorId !== actorId),
  );
  draft.public.allyActorIds = draft.public.allyActorIds.filter(
    (allyActorId) => allyActorId !== actorId,
  );
  draft.public.relationshipSignals = draft.public.relationshipSignals.filter(
    (signal) => signal.actorId !== actorId && signal.targetActorId !== actorId,
  );
  draft.secrets.relationshipSignals = draft.secrets.relationshipSignals.filter(
    (signal) => signal.actorId !== actorId && signal.targetActorId !== actorId,
  );
}

function assertActorHasNoBlockingReferences(publicState: PublicGameState, actorId: ActorId): void {
  for (const [otherActorId, actor] of Object.entries(publicState.actors)) {
    if (otherActorId === actorId) continue;
    if (actor.servantForm?.contract.masterActorId === actorId) {
      throw new Error(`actor ${actorId} 仍是 ${otherActorId} 的 masterActorId。`);
    }
  }
  for (const [itemId, item] of Object.entries(publicState.trackedItems)) {
    if (item.ownerActorId === actorId || item.holderActorId === actorId) {
      throw new Error(`actor ${actorId} 仍持有/拥有 tracked item ${itemId}；请先转移或结算物品。`);
    }
  }
  for (const purse of publicState.economy.accessibleFunds) {
    if (purse.ownerActorId === actorId) {
      throw new Error(`actor ${actorId} 仍拥有资金账户 ${purse.id}；请先转移或结算资金。`);
    }
  }
  for (const debt of publicState.economy.debts) {
    if (debt.debtorActorId === actorId) {
      throw new Error(`actor ${actorId} 仍背负债务 ${debt.id}；请先结算或免除债务。`);
    }
  }
}

function assertKnownActors(
  actors: Readonly<Record<ActorId, unknown>>,
  actorIds: readonly ActorId[],
  fieldName: string,
): void {
  for (const actorId of actorIds) {
    if (actors[actorId] === undefined) {
      throw new Error(`${fieldName} 包含不存在的 actor: ${actorId}`);
    }
  }
}

function uniqueActorIds(actorIds: readonly ActorId[]): ActorId[] {
  return [...new Set(actorIds.map((actorId) => assertNonEmptyString(actorId, "actorId")))];
}
