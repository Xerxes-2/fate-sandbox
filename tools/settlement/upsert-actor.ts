import type {
  MasterRole,
  PublicActorState,
  PublicGameState,
} from "../../engine/core/state/state.ts";
import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";

import { parseActorRegistryInput } from "../../engine/core/actor/actor-schema.ts";
import { upsertActor } from "../../engine/core/actor/actor.ts";
import { masterRole } from "../../engine/core/actor/contract.ts";
import { ACTOR_KINDS } from "../../engine/core/state/state-enum-schemas.ts";
import { isRecord } from "../../engine/core/utils/typebox-validation.ts";
import {
  normalizeMagecraft,
  normalizeMasterRoles,
  stripUndefinedRecord,
} from "./actor-input-normalizer.ts";
import { resultDetails, runDomainEventTool } from "./domain-tool-runner.ts";

/**
 * upsert_actor 边界：结构校验交给 actor-schema；这里只保留领域归一化——
 * setup-protagonist 的 stripUndefined / magecraft / master role 缺省，
 * servant 的 nullable 缺省与玩家从者真名保护。
 */
export function upsertActorTool(params: unknown): ToolResult {
  return runDomainEventTool({
    execute: (draft) =>
      upsertActor(
        draft,
        parseActorRegistryInput(
          prepareUpsertActorParams(params, draft.public),
          "upsert_actor 参数",
        ),
      ),
    details: resultDetails,
    message: (result) => result.message,
  });
}

function prepareUpsertActorParams(params: unknown, publicState: PublicGameState): unknown {
  if (!isRecord(params)) {
    return params;
  }
  switch (params["kind"]) {
    case "setup-protagonist":
      return { ...params, actor: normalizeSetupProtagonistActor(params["actor"], publicState) };
    case "upsert-public-npc":
    case "ensure-public-npc":
      return { ...params, npc: normalizeNpcInput(params["npc"], publicState) };
    case "upsert-servant":
      return {
        ...params,
        servant: normalizeServantInput(params["servant"], publicState),
      };
    default:
      return params;
  }
}

function normalizeNpcInput(value: unknown, publicState: PublicGameState): unknown {
  if (!isRecord(value)) {
    return value;
  }
  return {
    ...value,
    publicRoles: normalizeMasterRoles(
      value["publicRoles"] ?? [],
      currentMasterRole(value["id"], publicState),
    ),
    ordinaryItems: value["ordinaryItems"] === undefined ? [] : value["ordinaryItems"],
  };
}

function normalizeServantInput(value: unknown, publicState: PublicGameState): unknown {
  if (!isRecord(value)) {
    return value;
  }
  guardProtagonistTrueName(value, publicState.protagonistActorId);
  return {
    ...value,
    masterActorId: value["masterActorId"] ?? null,
    masterName: value["masterName"] ?? null,
    publicRoles: normalizeMasterRoles(
      value["publicRoles"],
      currentMasterRole(value["id"], publicState),
    ),
  };
}

/** 玩家从者初始化不得公开真名——指向 reveal_secret 的领域报错，先于 schema。 */
function guardProtagonistTrueName(servant: Record<string, unknown>, playerActorId: string): void {
  if (servant["id"] === playerActorId && servant["trueNameStatus"] === "revealed") {
    throw new Error(
      "玩家从者初始化不得把 servant.trueNameStatus 写成 revealed；玩家知道真名也应保持 public trueName hidden/suspected，并用 reveal_secret 配置隐藏真名。",
    );
  }
}

function currentMasterRole(id: unknown, publicState: PublicGameState): MasterRole | undefined {
  return typeof id === "string" ? masterRole(publicState.actors[id.trim()]) : undefined;
}

function normalizeSetupProtagonistActor(
  actor: unknown,
  publicState: PublicGameState,
): PublicActorState {
  const normalized = stripUndefinedRecord(assertRecord(actor, "actor"));
  normalized["roles"] = normalizeMasterRoles(
    normalized["roles"],
    currentMasterRole(normalized["id"], publicState),
  );
  normalized["magecraft"] = normalizeMagecraft(normalized["magecraft"]);
  if (normalized["servantForm"] === undefined) {
    normalized["servantForm"] = null;
  }
  const presentation = normalized["presentation"];
  if (isRecord(presentation) && presentation["renderName"] === undefined) {
    if (normalized["servantForm"] !== null) {
      throw new Error(
        "从者必须写 actor.presentation.renderName：internalName 可能是尚未公开的真名。",
      );
    }
    presentation["renderName"] = presentation["internalName"];
  }
  assertPublicActorStateCandidate(normalized);
  return normalized;
}

function assertPublicActorStateCandidate(value: unknown): asserts value is PublicActorState {
  const actor = assertRecord(value, "actor");
  assertString(actor["id"], "actor.id");
  assertActorKind(actor["kind"], "actor.kind");
  // Full actor shape is intentionally validated by the Domain Event Tool Runner commit (assertState) after cleanup; this assertion only narrows the tool-boundary record type.
}

function assertRecord(value: unknown, fieldName: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new Error(`${fieldName} 必须是对象。`);
  }
  return value;
}

function assertString(value: unknown, fieldName: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldName} 必须是非空字符串。`);
  }
  return value.trim();
}

function assertActorKind(value: unknown, fieldName: string): void {
  if (typeof value !== "string" || !ACTOR_KINDS.some((kind) => kind === value)) {
    throw new Error(`非法 ${fieldName}: ${String(value)}。允许值: ${ACTOR_KINDS.join(", ")}。`);
  }
}

export const upsertActorToolDefinition: FateToolDefinition = {
  name: "upsert_actor",
  description:
    "将 protagonist、公开 NPC skeleton、公开 NPC 摘要或从者数据写入 public actor registry。\n\n" +
    "【使用边界】\n" +
    "- 重要 NPC 只需可被 scene/presence 引用：ensure-public-npc\n" +
    "- 重要 NPC 需要完整公开投影，或已登记的人公开身份、称呼变了：upsert-public-npc（伤势、能力、令咒会保留）\n" +
    "- 开局确认玩家角色：setup-protagonist\n" +
    "- 从者正式入场：upsert-servant\n" +
    "- 无主从者用 masterless，并省略或置空 masterActorId/masterName\n\n" +
    "禁区：\n" +
    "- 对普通 NPC 使用 upsert-servant\n" +
    "- 用 upsert-public-npc 写入魔术、真名、宝具或隐藏身份\n" +
    "- 把本局不需要追踪的角色全量写进 state",
  parameters: Type.Object({
    kind: Type.String({
      description: "setup-protagonist / ensure-public-npc / upsert-public-npc / upsert-servant",
    }),
    actor: Type.Optional(publicActorSchema()),
    npc: Type.Optional(loosePublicNpcSchema()),
    servant: Type.Optional(looseServantSchema()),
    reason: Type.String(),
  }),
  execute: async (params) => upsertActorTool(params),
};

function loosePublicNpcSchema(): ReturnType<typeof Type.Object> {
  return Type.Object({
    id: Type.String({ description: "actor id" }),
    kind: Type.Optional(
      Type.String({ description: "human / outsider / spirit / other；省略时按 human" }),
    ),
    internalName: Type.String({
      description: "内部/绑定层用名（可含玩家尚未得知的真名）；正文不直接使用",
    }),
    renderName: Type.Optional(
      Type.String({ description: "正文固定用名（玩家当前可见的称呼）；缺省时拷贝 internalName" }),
    ),
    publicIdentity: Type.String({ description: "玩家当前可知的身份摘要" }),
    apparentAge: Type.Optional(Type.String()),
    outfit: Type.Optional(Type.Object({ label: Type.String(), details: Type.String() })),
    demeanor: Type.Optional(Type.String({ description: "玩家可见举止" })),
    publicRoles: Type.Optional(Type.Array(looseActorRoleSchema())),
    relationshipToProtagonist: Type.Optional(
      Type.Object({
        stance: Type.String({
          description: "self / ally / friendly / neutral / wary / hostile / unknown",
        }),
        summary: Type.String(),
      }),
    ),
    ordinaryItems: Type.Optional(Type.Array(Type.String())),
  });
}
function looseActorRoleSchema(): ReturnType<typeof Type.Object> {
  return Type.Object({
    kind: Type.String({ description: "social / faction / master" }),
    label: Type.Optional(Type.String()),
    factionId: Type.Optional(Type.String()),
    commandSpells: Type.Optional(Type.Object({ total: Type.Integer(), remaining: Type.Integer() })),
  });
}
function looseServantSchema(): ReturnType<typeof Type.Object> {
  return Type.Object({
    id: Type.String({ description: "从者 actor id" }),
    internalName: Type.String({
      description: "内部/绑定层用名（可含玩家尚未得知的真名）；正文不直接使用",
    }),
    renderName: Type.Optional(
      Type.String({
        description:
          "正文固定用名（玩家当前可见的称呼）；缺省时，真名已公开用 internalName，否则用 trueNameDisplay",
      }),
    ),
    publicIdentity: Type.String({ description: "玩家当前可知的公开身份摘要" }),
    apparentAge: Type.String(),
    outfit: Type.Object({ label: Type.String(), details: Type.String() }),
    demeanor: Type.String(),
    className: Type.String({
      description: "Saber / Archer / Lancer / Rider / Caster / Assassin / Berserker",
    }),
    trueNameDisplay: Type.String({ description: "真名显示文本；hidden 时填职阶名" }),
    trueNameStatus: Type.String({ description: "hidden / suspected / revealed" }),
    parameters: Type.Object({
      strength: Type.String({ description: "Fate rank" }),
      endurance: Type.String(),
      agility: Type.String(),
      mana: Type.String(),
      luck: Type.String(),
      noblePhantasm: Type.String(),
    }),
    classSkills: Type.Array(
      Type.Object({
        name: Type.String(),
        rank: Type.String({ description: "Fate rank 或 none" }),
        summary: Type.String(),
      }),
    ),
    personalSkills: Type.Array(
      Type.Object({
        name: Type.String(),
        rank: Type.String({ description: "Fate rank 或 none" }),
        summary: Type.String(),
      }),
    ),
    noblePhantasms: Type.Array(
      Type.Object({
        name: Type.String(),
        rank: Type.String({ description: "Fate rank" }),
        kind: Type.String({ description: "宝具类型" }),
        status: Type.String({ description: "hidden / suspected / revealed" }),
        summary: Type.String(),
      }),
    ),
    spiritualCore: Type.Integer({ description: "0-100 灵核完整度" }),
    mana: Type.Integer({ description: "0-100 从者魔力余量" }),
    spiritualCondition: Type.String({ description: "灵核状态描述" }),
    masterActorId: Type.Optional(Type.Unknown({ description: "当前御主 actor id；无主可置空" })),
    masterName: Type.Optional(Type.Unknown({ description: "当前御主玩家可见姓名；无主可置空" })),
    contractStatus: Type.String({ description: "stable / weak / cut / masterless" }),
    manaSupply: Type.String({ description: "sufficient / strained / starved" }),
    currentOrder: Type.String({ description: "当前御主命令或自主行动目标" }),
    publicRoles: Type.Optional(Type.Array(looseActorRoleSchema())),
    relationshipToProtagonist: Type.Optional(
      Type.Object({
        stance: Type.String({
          description: "self / ally / friendly / neutral / wary / hostile / unknown",
        }),
        summary: Type.String(),
      }),
    ),
    ordinaryItems: Type.Optional(Type.Array(Type.String())),
  });
}
function publicActorSchema(): ReturnType<typeof Type.Object> {
  return Type.Object({
    id: Type.String(),
    kind: Type.String({ description: "human / outsider / spirit / other" }),
    roles: Type.Array(looseActorRoleSchema()),
    magecraft: Type.Unknown({
      description: "魔术回路对象或 null；内部字段由工具校验",
    }),
    servantForm: Type.Unknown({
      description: "从者形态对象或 null；内部字段由工具校验",
    }),
    identity: Type.Object({
      publicIdentity: Type.String(),
      background: Type.String(),
      lockedFacts: Type.Array(Type.Object({ id: Type.String(), text: Type.String() })),
    }),
    presentation: Type.Object({
      internalName: Type.String(),
      renderName: Type.Optional(Type.String()),
      apparentAge: Type.String(),
      outfit: Type.Object({ label: Type.String(), details: Type.String() }),
      demeanor: Type.String(),
    }),
    condition: Type.Object({
      wounds: Type.Array(Type.Unknown()),
      afflictions: Type.Array(Type.Unknown()),
      permanentEffects: Type.Array(Type.Unknown()),
    }),
    inventory: Type.Object({
      ordinaryItems: Type.Array(Type.String()),
    }),
    abilities: Type.Array(
      Type.Object({ id: Type.String(), label: Type.String(), summary: Type.String() }),
    ),
    relationshipToProtagonist: Type.Object({
      stance: Type.String({
        description: "self / ally / friendly / neutral / wary / hostile / unknown",
      }),
      summary: Type.String(),
    }),
  });
}
