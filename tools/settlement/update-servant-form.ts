import type { ServantFormEvent } from "../../engine/core/actor/servant.ts";
import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";

import {
  parseServantFormEvent,
  SERVANT_FORM_EVENT_KINDS,
} from "../../engine/core/actor/servant-schema.ts";
import { updateServantForm } from "../../engine/core/actor/servant.ts";
import { isRecord } from "../../engine/core/utils/typebox-validation.ts";
import { resultDetails, runDomainEventTool } from "./domain-tool-runner.ts";

/** 锁定字段的 kind 有专属指引，必须先于 schema 枚举报错。 */
const LOCKED_FIELD_KINDS = [
  "change-true-name",
  "change-class",
  "change-base-params",
  "change-noble-phantasm",
] as const;

export function updateServantFormTool(params: unknown): ToolResult {
  return runDomainEventTool({
    execute: (draft) => updateServantForm(draft, parseServantFormEventBoundary(params)),
    details: resultDetails,
    message: (result) => result.message,
  });
}

function parseServantFormEventBoundary(params: unknown): ServantFormEvent {
  assertNotLockedFieldKind(params);
  return parseServantFormEvent(normalizeNullableFields(params), "update_servant_form 参数");
}

function assertNotLockedFieldKind(params: unknown): void {
  const kind = isRecord(params) ? params["kind"] : undefined;
  if (typeof kind !== "string" || !LOCKED_FIELD_KINDS.some((locked) => locked === kind)) {
    return;
  }
  throw new Error(
    `非法 update_servant_form.kind: ${JSON.stringify(kind)}。真名、职阶、基础参数、宝具是锁定字段，游玩中不可改动。公开真名用 reveal_secret。允许值: ${SERVANT_FORM_EVENT_KINDS.join(", ")}。`,
  );
}

/** contract/modifier 的 nullable 字段容错：缺省归一为 null——领域归一化，不是校验。 */
function normalizeNullableFields(params: unknown): unknown {
  if (!isRecord(params)) {
    return params;
  }
  const next = { ...params };
  if (isRecord(next["contract"])) {
    next["contract"] = {
      ...next["contract"],
      masterActorId: next["contract"]["masterActorId"] ?? null,
      masterName: next["contract"]["masterName"] ?? null,
    };
  }
  if (isRecord(next["modifier"])) {
    next["modifier"] = {
      ...next["modifier"],
      expiresAt: next["modifier"]["expiresAt"] ?? null,
    };
  }
  return next;
}

export const updateServantFormToolDefinition: FateToolDefinition = {
  name: "update_servant_form",
  description:
    "更新从者形态的魔力、灵核、契约、参数修正和永久缺损；锁定字段不可改。\n\n" +
    "使用边界：魔力消耗/恢复、灵核受损、契约变化、使用令咒、供魔不足、参数修正、概念伤或不可恢复创伤。\n" +
    "禁区：改写已确立职阶/真名/基础参数/宝具，临场新增宝具，或把资源写成免费恢复。",
  parameters: Type.Object({
    kind: Type.String({
      description:
        "允许: spend-mana, restore-mana, damage-spiritual-core, add-param-modifier, change-contract, use-command-spell, add-permanent-defect。锁定字段不可用本工具修改。",
    }),
    actorId: Type.String({ description: "目标从者 actor id；必须已存在于 public actors" }),
    amount: Type.Optional(
      Type.Unknown({ description: "数值；可填 number 或数字字符串，由领域工具校验。" }),
    ),
    modifier: Type.Optional(paramModifierSchema()),
    contract: Type.Optional(servantContractSchema()),
    newCommandSpells: Type.Optional(
      Type.Integer({ description: "change-contract：御主因这次契约新得到的令咒划数" }),
    ),
    command: Type.Optional(Type.String({ description: "use-command-spell：命令内容" })),
    defect: Type.Optional(permanentDefectSchema()),
    reason: Type.String(),
  }),
  execute: async (params) => updateServantFormTool(params),
};

function servantContractSchema(): ReturnType<typeof Type.Object> {
  return Type.Object({
    masterActorId: Type.Optional(
      Type.Unknown({ description: "当前御主 actor id；无主从者可省略、填 null 或填 none" }),
    ),
    masterName: Type.Optional(
      Type.Unknown({ description: "当前御主玩家可见姓名；无主从者可省略、填 null 或填 无" }),
    ),
    status: Type.String({ description: "契约状态，允许: stable / weak / cut / masterless" }),
    manaSupply: Type.String({ description: "供魔状态，允许: sufficient / strained / starved" }),
  });
}
function paramModifierSchema(): ReturnType<typeof Type.Object> {
  return Type.Object({
    id: Type.Optional(Type.String()),
    source: Type.String(),
    affectedParams: Type.Array(
      Type.String({
        description:
          "受影响参数，允许: strength / endurance / agility / mana / luck / noblePhantasm",
      }),
    ),
    summary: Type.String(),
    expiresAt: Type.Unknown({ description: "过期时间 ISO 字符串或 null。" }),
  });
}
function permanentDefectSchema(): ReturnType<typeof Type.Object> {
  return Type.Object({
    id: Type.Optional(Type.String()),
    source: Type.String(),
    text: Type.String(),
    mechanicalEffect: Type.String(),
  });
}
