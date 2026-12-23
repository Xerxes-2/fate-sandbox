import type { Static } from "typebox";

import type { State } from "../../engine/core/state/state.ts";
import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import {
  forgetActorKnowledge,
  type KnowledgeLensCategory,
  recordActorKnowledgeFact,
  reviseActorAgenda,
  stopTrackingActor,
} from "../../engine/core/actor/actor-agenda.ts";
import { upsertActorImpression } from "../../engine/core/actor/actor-impression.ts";
import { RELATIONSHIP_SIGNAL_VISIBILITIES } from "../../engine/core/actor/actor-schema.ts";
import { recordRelationshipSignal } from "../../engine/core/actor/relationship-signal.ts";
import { nullable } from "../../engine/core/state/schema-primitives.ts";
import { stringEnumSchema } from "../../engine/core/state/state-enum-schemas.ts";
import { parseTypeBoxValue, trimStringsDeep } from "../../engine/core/utils/typebox-validation.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

const TEXT = Type.String({ minLength: 1 });
const FACTS = Type.Optional(Type.Array(TEXT));

const UPDATE_NPC_SCHEMA = Type.Object({
  actorId: Type.String({
    minLength: 1,
    description: "已存在的 actor id；只写 relationships 时也可以是主角",
  }),
  agenda: Type.Optional(
    Type.Object(
      {
        goal: Type.Optional(TEXT),
        fear: Type.Optional(TEXT),
        currentOrder: Type.Optional(nullable(TEXT)),
        actedOffscreen: Type.Optional(
          Type.Boolean({ description: "本轮在主角视野外自主行动过；时刻由引擎记录" }),
        ),
      },
      {
        description: "secret：目标、最怕的代价、当前指令。只写变化的字段；首次必须有 goal 和 fear",
      },
    ),
  ),
  knowledge: Type.Optional(
    Type.Object(
      {
        knows: FACTS,
        suspects: FACTS,
        falseBeliefs: FACTS,
        forbiddenKnowledge: FACTS,
        forget: Type.Optional(
          Type.Array(TEXT, { description: "按原文删除已证伪或过期的条目；先删后加" }),
        ),
      },
      { description: "secret：新增的认知，追加到已有条目；forbiddenKnowledge 是不该凭空知道的事" },
    ),
  ),
  impression: Type.Optional(
    Type.Object(
      {
        presence: Type.String({ minLength: 1, description: "给人的第一印象（1 行）" }),
        actionStyle: Type.String({ minLength: 1, description: "说话和行动习惯（1 行）" }),
        relationshipPosture: Type.String({ minLength: 1, description: "当前对主角的姿态（1 行）" }),
        voiceMaterial: Type.String({
          minLength: 1,
          description: "2-3 句只有这个角色会这么说的示例台词，加用词和断句特征",
        }),
      },
      { description: "整张印象卡，写入即替换；渲染器会看到，不得写秘密" },
    ),
  ),
  relationships: Type.Optional(
    Type.Array(
      Type.Object({
        targetActorId: TEXT,
        signal: Type.String({ minLength: 1, description: "行为证据：动作、称呼、距离、选择" }),
        interpretation: Type.String({ minLength: 1, description: "它怎样改变了这段关系" }),
        boundary: Type.String({ minLength: 1, description: "不能过度解读成什么" }),
        sourceEventId: Type.Optional(nullable(TEXT)),
        visibility: stringEnumSchema(RELATIONSHIP_SIGNAL_VISIBILITIES),
      }),
      { description: "关系发生可持续变化时才记；隐藏动机用 secret" },
    ),
  ),
  stopTracking: Type.Optional(
    Type.String({ minLength: 1, description: "NPC 退场的原因；清除 agenda 和 knowledge" }),
  ),
});

const UPDATE_NPC_VALIDATOR = Compile(UPDATE_NPC_SCHEMA);
const KNOWLEDGE_CATEGORIES = [
  "knows",
  "suspects",
  "falseBeliefs",
  "forbiddenKnowledge",
] as const satisfies readonly KnowledgeLensCategory[];

/** 一次调用是一个事务：任何一部分被拒绝，其余部分也不写入。 */
export function updateNpcTool(params: unknown): ToolResult {
  const input = parseTypeBoxValue(trimStringsDeep(params), "update_npc 参数", UPDATE_NPC_VALIDATOR);
  return runDomainEventTool({
    execute: (draft) => applyNpcUpdate(draft, input),
    details: (changes) => ({ actorId: input.actorId, changes }),
    message: (changes) => [`${input.actorId} 已更新：`, ...changes].join("\n- "),
  });
}

type UpdateNpcInput = Static<typeof UPDATE_NPC_SCHEMA>;

function applyNpcUpdate(draft: State, input: UpdateNpcInput): string[] {
  const { actorId, agenda, knowledge, impression, relationships, stopTracking } = input;
  if (stopTracking !== undefined && (agenda !== undefined || knowledge !== undefined)) {
    throw new Error("stopTracking 会清除 agenda 和 knowledge，不能同时更新它们。");
  }
  const changes: string[] = [];
  if (agenda !== undefined) {
    const { goal, fear, currentOrder } = reviseActorAgenda(draft, actorId, agenda);
    changes.push(`目标 ${goal}｜最怕 ${fear}｜指令 ${currentOrder ?? "无"}`);
  }
  if (knowledge !== undefined) {
    for (const fact of knowledge.forget ?? []) {
      forgetActorKnowledge(draft, actorId, fact);
      changes.push(`不再认为：${fact}`);
    }
    for (const category of KNOWLEDGE_CATEGORIES) {
      for (const fact of knowledge[category] ?? []) {
        recordActorKnowledgeFact(draft, actorId, category, fact);
        changes.push(`${category}：${fact}`);
      }
    }
  }
  if (impression !== undefined) {
    upsertActorImpression(draft, { actorId, ...impression });
    changes.push("印象卡已替换，在场时自动提供");
  }
  for (const relationship of relationships ?? []) {
    const signal = recordRelationshipSignal(draft, {
      ...relationship,
      actorId,
      sourceEventId: relationship.sourceEventId ?? null,
    });
    const layer = signal.visibility === "player-known" ? "玩家已知" : "隐藏";
    changes.push(`关系（${layer}）→ ${signal.targetActorId}：${signal.signal}`);
  }
  if (stopTracking !== undefined) {
    stopTrackingActor(draft, actorId);
    changes.push(`不再跟踪：${stopTracking}`);
  }
  if (changes.length === 0) {
    throw new Error("update_npc 至少要更新一项。");
  }
  return changes;
}

export const updateNpcToolDefinition: FateToolDefinition = {
  name: "update_npc",
  description:
    "更新一个 NPC：目标与指令、认知边界、印象卡、关系变化。一次写完该 NPC 本轮的全部变化，只写有变化的部分。\n\n" +
    "【使用边界】\n" +
    "- 重要 NPC 首次登场：agenda、knowledge、impression 一起建立；路人不用\n" +
    "- 之后只在目标、认知、态度或关系真的变了时更新\n\n" +
    "禁区：\n" +
    "- 把 GM 才知道的事写进 knows\n" +
    "- 把 agenda、knowledge 或 secret 关系直接写给玩家",
  parameters: UPDATE_NPC_SCHEMA,
  execute: async (params) => updateNpcTool(params),
};
