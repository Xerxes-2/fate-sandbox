import type { ActorId, ResourceTrack, ServantCoreState, State } from "../state/state.ts";
import type { ServantFormEvent } from "./servant-schema.ts";

import { Temporal } from "@js-temporal/polyfill";

import { settleOldestObligation } from "../turn/obligations.ts";
import { createId } from "../utils/ids.ts";
import { assertNonEmptyString, assertPercent } from "../utils/typebox-validation.ts";
import { boundMaster, masterRole } from "./contract.ts";

export type { ServantFormEvent } from "./servant-schema.ts";

export interface ServantFormEventResult {
  message: string;
}

/**
 * 剪枝已过期的从者参数修正。时钟推进（turn-time）与 Game State Store
 * 提交路径都会调用；原地修改并返回同一个 state。
 */
export function pruneExpiredParamModifiers(state: State): State {
  const currentAt = Temporal.Instant.from(state.public.clock.currentAt);
  for (const actor of Object.values(state.public.actors)) {
    const servantForm = actor.servantForm;
    if (servantForm === null) continue;
    servantForm.parameters.modifiers = servantForm.parameters.modifiers.filter((modifier) => {
      if (modifier.expiresAt === null) return true;
      return Temporal.Instant.compare(Temporal.Instant.from(modifier.expiresAt), currentAt) > 0;
    });
  }
  return state;
}

export function updateServantForm(draft: State, event: ServantFormEvent): ServantFormEventResult {
  assertNonEmptyString(event.reason, "reason");
  const result = applyServantFormEvent(draft, event);
  settleOldestObligation(draft, ["servant-form"]);
  return result;
}

function applyServantFormEvent(draft: State, event: ServantFormEvent): ServantFormEventResult {
  switch (event.kind) {
    case "spend-mana":
      return updateResource(draft, event.actorId, "mana", -event.amount, "魔力已消耗");
    case "restore-mana":
      return updateResource(draft, event.actorId, "mana", event.amount, "魔力已恢复");
    case "damage-spiritual-core":
      return updateResource(draft, event.actorId, "spiritualCore", -event.amount, "灵核已受损");
    case "add-param-modifier":
      return addParamModifier(draft, event);
    case "change-contract":
      return changeContract(draft, event);
    case "use-command-spell":
      return useCommandSpell(draft, event);
    case "add-permanent-defect":
      return addPermanentDefect(draft, event);
    default:
      throw new Error("unreachable servant form event kind");
  }
}

function updateResource(
  draft: State,
  actorId: ActorId,
  track: keyof Pick<ServantCoreState["condition"], "mana" | "spiritualCore">,
  delta: number,
  message: string,
): ServantFormEventResult {
  const servant = requireServantForm(draft.public.actors[actorId]?.servantForm, actorId);
  const resource: ResourceTrack = servant.condition[track];
  resource.value = assertPercent(resource.value + delta, track);
  return { message };
}

function addParamModifier(
  draft: State,
  event: Extract<ServantFormEvent, { kind: "add-param-modifier" }>,
): ServantFormEventResult {
  const servant = requireServantForm(
    draft.public.actors[event.actorId]?.servantForm,
    event.actorId,
  );
  servant.parameters.modifiers.push({
    ...event.modifier,
    id: event.modifier.id || createId(draft, "param-mod"),
  });
  return { message: "参数修正已加入。" };
}

function changeContract(
  draft: State,
  event: Extract<ServantFormEvent, { kind: "change-contract" }>,
): ServantFormEventResult {
  const servant = requireServantForm(
    draft.public.actors[event.actorId]?.servantForm,
    event.actorId,
  );
  const { contract, newCommandSpells } = event;
  const bound = contract.status === "stable" || contract.status === "weak";
  if (bound && contract.masterActorId === null) {
    throw new Error(`契约状态为 ${contract.status} 时必须写 contract.masterActorId。`);
  }
  if (contract.masterActorId === event.actorId) {
    throw new Error("从者不能是自己的御主。");
  }
  servant.contract = contract;
  if (newCommandSpells !== undefined) {
    if (!bound || contract.masterActorId === null) {
      throw new Error("newCommandSpells 只在契约成立（stable / weak）时有意义。");
    }
    grantCommandSpells(draft, contract.masterActorId, newCommandSpells);
  }
  return { message: "契约状态已更新。" };
}

function grantCommandSpells(draft: State, masterId: ActorId, count: number): void {
  const master = draft.public.actors[masterId];
  if (master === undefined) {
    throw new Error(`御主 ${masterId} 尚未登记；先用 upsert_actor 登记。`);
  }
  const role = masterRole(master);
  if (role === undefined) {
    master.roles.push({ kind: "master", commandSpells: { total: count, remaining: count } });
  } else {
    role.commandSpells.total += count;
    role.commandSpells.remaining += count;
  }
}

function useCommandSpell(
  draft: State,
  event: Extract<ServantFormEvent, { kind: "use-command-spell" }>,
): ServantFormEventResult {
  const servant = requireServantForm(
    draft.public.actors[event.actorId]?.servantForm,
    event.actorId,
  );
  const masterActorId = boundMaster(draft.public, event.actorId);
  if (masterActorId === null) {
    throw new Error(`${event.actorId} 没有有效契约，令咒对其不起作用。`);
  }
  const spells = masterRole(draft.public.actors[masterActorId])?.commandSpells;
  if (spells === undefined || spells.remaining === 0) {
    throw new Error(`御主 ${masterActorId} 没有可用的令咒。`);
  }
  spells.remaining -= 1;
  servant.commandsReceived.push({
    masterActorId,
    command: event.command,
    time: draft.public.clock.currentAt,
  });
  return { message: `令咒已使用，剩 ${spells.remaining}/${spells.total} 划。` };
}

function addPermanentDefect(
  draft: State,
  event: Extract<ServantFormEvent, { kind: "add-permanent-defect" }>,
): ServantFormEventResult {
  const servant = requireServantForm(
    draft.public.actors[event.actorId]?.servantForm,
    event.actorId,
  );
  servant.condition.permanentDefects.push({
    ...event.defect,
    id: event.defect.id || createId(draft, "defect"),
  });
  return { message: "永久缺损已记录。" };
}

function requireServantForm(
  servantForm: ServantCoreState | null | undefined,
  actorId: ActorId,
): ServantCoreState {
  if (servantForm === null || servantForm === undefined) {
    throw new Error(`actor ${actorId} 没有 servantForm。`);
  }
  return servantForm;
}
