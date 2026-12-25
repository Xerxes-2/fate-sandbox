import type {
  ActorId,
  ActorRole,
  PublicActorState,
  PublicGameState,
  State,
} from "../state/state.ts";
import type {
  ActorRegistryInput,
  PublicNpcInput,
  PublicNpcSkeletonInput,
  RetireActorInput,
  ScenePresenceInput,
  ServantInput,
} from "./actor-schema.ts";

import { setPresentActors } from "../scene/scene-lead.ts";
import { deleteSecretActorState } from "../secrets/secret-actor-state.ts";
import { assertNonEmptyString } from "../utils/typebox-validation.ts";
import { scenePresenceWithProtagonist } from "./actor-presence.ts";

export type {
  ActorRegistryInput,
  PublicNpcInput,
  PublicNpcSkeletonInput,
  ServantInput,
} from "./actor-schema.ts";

export interface UpsertActorResult {
  message: string;
}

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

export function upsertActor(draft: State, input: ActorRegistryInput): UpsertActorResult {
  switch (input.kind) {
    case "setup-protagonist":
      return upsertProtagonist(draft, input);
    case "upsert-public-npc":
      return upsertPublicNpc(draft, input);
    case "ensure-public-npc":
      return ensurePublicNpc(draft, input);
    case "upsert-servant":
      return upsertServant(draft, input);
    default:
      throw new Error("unreachable actor registry input kind");
  }
}

function upsertProtagonist(
  draft: State,
  input: Extract<ActorRegistryInput, { kind: "setup-protagonist" }>,
): UpsertActorResult {
  assertNonEmptyString(input.reason, "reason");
  if (input.actor.id !== draft.public.protagonistActorId) {
    throw new Error("setup-protagonist 只能写入当前 protagonistActorId 指向的 actor。");
  }
  writeActor(draft, input.actor);
  return { message: `actor 已写入：${input.actor.id}。` };
}

function upsertPublicNpc(
  draft: State,
  input: Extract<ActorRegistryInput, { kind: "upsert-public-npc" }>,
): UpsertActorResult {
  assertNonEmptyString(input.reason, "reason");
  if (input.npc.id === draft.public.protagonistActorId) {
    throw new Error("upsert-public-npc 不能写主角；主角的变化用对应的领域事件记录。");
  }
  const existing = draft.public.actors[input.npc.id];
  const actor =
    existing === undefined
      ? toSafePublicActor(input.npc)
      : keepAccumulatedState(
          toSafePublicActor({ ...input.npc, kind: input.npc.kind ?? existing.kind }),
          existing,
        );
  writeActor(draft, actor);
  return { message: `public npc 已写入：${actor.id}。` };
}

function ensurePublicNpc(
  draft: State,
  input: Extract<ActorRegistryInput, { kind: "ensure-public-npc" }>,
): UpsertActorResult {
  assertNonEmptyString(input.reason, "reason");
  const actor = toSafePublicActorFromSkeleton(input.npc);
  if (draft.public.actors[actor.id] !== undefined) {
    return { message: `actor 已存在：${actor.id}。` };
  }
  draft.public.actors[actor.id] = actor;
  return { message: `public npc skeleton 已写入：${actor.id}。` };
}

function upsertServant(
  draft: State,
  input: Extract<ActorRegistryInput, { kind: "upsert-servant" }>,
): UpsertActorResult {
  assertNonEmptyString(input.reason, "reason");
  const sv = input.servant;
  assertNonEmptyString(sv.id, "servant.id");
  assertNonEmptyString(sv.internalName, "servant.internalName");
  assertNonEmptyString(sv.publicIdentity, "servant.publicIdentity");

  const actor: PublicActorState = {
    id: sv.id,
    kind: "spirit",
    origin: "圣杯召唤",
    roles: sv.publicRoles ?? [],
    magecraft: null,
    servantForm: {
      identity: {
        className: sv.className,
        trueName: {
          status: sv.trueNameStatus,
          display: sv.trueNameDisplay,
        },
        locked: true,
      },
      condition: {
        spiritualCore: { value: sv.spiritualCore },
        mana: { value: sv.mana },
        spiritualCondition: sv.spiritualCondition,
        permanentDefects: [],
      },
      contract: {
        masterActorId: normalizeServantMasterActorId(sv),
        masterName: normalizeServantMasterName(sv),
        status: sv.contractStatus,
        manaSupply: sv.manaSupply,
      },
      commandsReceived: [],
      parameters: {
        base: sv.parameters,
        modifiers: [],
        baseLocked: true,
      },
      skills: {
        classSkills: sv.classSkills,
        personalSkills: sv.personalSkills,
      },
      noblePhantasms: sv.noblePhantasms,
      currentOrder: sv.currentOrder,
    },
    identity: {
      publicIdentity: sv.publicIdentity,
      background: sv.publicIdentity,
      lockedFacts: [],
    },
    presentation: {
      internalName: sv.internalName,
      renderName: sv.renderName ?? defaultServantRenderName(sv),
      apparentAge: sv.apparentAge,
      outfit: sv.outfit,
      demeanor: sv.demeanor,
    },
    condition: { wounds: [], afflictions: [], permanentEffects: [] },
    inventory: { ordinaryItems: sv.ordinaryItems ?? [] },
    abilities: [],
    relationshipToProtagonist: sv.relationshipToProtagonist ?? {
      stance: "neutral",
      summary: "尚未建立关系。",
    },
  };

  const existing = draft.public.actors[sv.id];
  writeActor(draft, existing === undefined ? actor : keepAccumulatedState(actor, existing));
  return { message: `从者已写入：${sv.id} (${sv.className})。` };
}

/** internalName 可能就是真名；真名未公开时退回公开的真名显示（通常是职阶名）。 */
function defaultServantRenderName(servant: ServantInput): string {
  return servant.trueNameStatus === "revealed" ? servant.internalName : servant.trueNameDisplay;
}

function normalizeServantMasterActorId(servant: ServantInput): ActorId | null {
  if (servant.contractStatus !== "masterless") {
    return assertNonEmptyString(servant.masterActorId, "servant.masterActorId");
  }
  if (
    servant.masterActorId === undefined ||
    servant.masterActorId === null ||
    servant.masterActorId === "none"
  ) {
    return null;
  }
  return assertNonEmptyString(servant.masterActorId, "servant.masterActorId");
}

function normalizeServantMasterName(servant: ServantInput): string | null {
  if (servant.contractStatus !== "masterless") {
    return assertNonEmptyString(servant.masterName, "servant.masterName");
  }
  if (
    servant.masterName === undefined ||
    servant.masterName === null ||
    servant.masterName === "无"
  ) {
    return null;
  }
  return assertNonEmptyString(servant.masterName, "servant.masterName");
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

/**
 * 重新登记已有人物只更新公开资料。伤势、能力、锁定事实、魔术回路和灵基上的积累
 * 不在输入里，不能因为没写就清空。
 */
function keepAccumulatedState(
  next: PublicActorState,
  existing: PublicActorState,
): PublicActorState {
  // 从者不会因为一次普通资料更新失去灵基，种类也随之保留。
  const base = next.servantForm === null && existing.servantForm !== null ? existing : next;
  return {
    ...base,
    roles: mergeRoles(next.roles, existing.roles),
    magecraft: existing.magecraft,
    servantForm: mergeServantForm(next.servantForm, existing.servantForm),
    identity: { ...next.identity, lockedFacts: existing.identity.lockedFacts },
    presentation: next.presentation,
    condition: existing.condition,
    inventory: next.inventory.ordinaryItems.length === 0 ? existing.inventory : next.inventory,
    abilities: existing.abilities,
    relationshipToProtagonist: next.relationshipToProtagonist,
  };
}

/** 漏写御主身份不等于令咒消失。 */
function mergeRoles(next: ActorRole[], existing: ActorRole[]): ActorRole[] {
  if (next.length === 0) return existing;
  return next.some(({ kind }) => kind === "master")
    ? next
    : [...next, ...existing.filter(({ kind }) => kind === "master")];
}

function mergeServantForm(
  next: PublicActorState["servantForm"],
  existing: PublicActorState["servantForm"],
): PublicActorState["servantForm"] {
  if (next === null || existing === null) {
    return next ?? existing;
  }
  return {
    ...next,
    commandsReceived: existing.commandsReceived,
    condition: { ...next.condition, permanentDefects: existing.condition.permanentDefects },
    parameters: { ...next.parameters, modifiers: existing.parameters.modifiers },
  };
}

function writeActor(draft: State, actor: PublicActorState): void {
  draft.public.actors[actor.id] = actor;
}

function toSafePublicActor(npc: PublicNpcInput): PublicActorState {
  const base = {
    id: assertNonEmptyString(npc.id, "npc.id"),
    roles: npc.publicRoles,
    magecraft: null,
    servantForm: null,
    identity: {
      publicIdentity: assertNonEmptyString(npc.publicIdentity, "npc.publicIdentity"),
      background: assertNonEmptyString(npc.publicIdentity, "npc.publicIdentity"),
      lockedFacts: [],
    },
    presentation: {
      internalName: assertNonEmptyString(npc.internalName, "npc.internalName"),
      renderName: assertNonEmptyString(npc.renderName ?? npc.internalName, "npc.renderName"),
      apparentAge: assertNonEmptyString(npc.apparentAge, "npc.apparentAge"),
      outfit: npc.outfit,
      demeanor: assertNonEmptyString(npc.demeanor, "npc.demeanor"),
    },
    condition: { wounds: [], afflictions: [], permanentEffects: [] },
    inventory: { ordinaryItems: npc.ordinaryItems },
    abilities: [],
    relationshipToProtagonist: npc.relationshipToProtagonist,
  };

  switch (npc.kind ?? "human") {
    case "human":
      return { ...base, kind: "human" };
    case "outsider":
      return {
        ...base,
        kind: "outsider",
        sourceProfile: "玩家可见信息未确认",
        fateTranslation: "玩家可见信息未确认",
        restrictions: [],
      };
    case "spirit":
      return { ...base, kind: "spirit", origin: "玩家可见信息未确认" };
    case "other":
      return { ...base, kind: "other", nature: "玩家可见信息未确认" };
    default:
      throw new Error("unreachable public npc kind");
  }
}

function toSafePublicActorFromSkeleton(npc: PublicNpcSkeletonInput): PublicActorState {
  return toSafePublicActor({
    id: npc.id,
    kind: npc.kind,
    internalName: npc.internalName,
    renderName: npc.renderName,
    publicIdentity: npc.publicIdentity,
    apparentAge: npc.apparentAge ?? "玩家可见年龄未确认",
    outfit: npc.outfit ?? {
      label: "玩家可见外观未确认",
      details: "玩家可见外观未确认",
    },
    demeanor: npc.demeanor ?? "玩家可见举止未确认",
    publicRoles: npc.publicRoles ?? [],
    relationshipToProtagonist: npc.relationshipToProtagonist ?? {
      stance: "neutral",
      summary: "尚未建立关系。",
    },
    ordinaryItems: npc.ordinaryItems ?? [],
  });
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
