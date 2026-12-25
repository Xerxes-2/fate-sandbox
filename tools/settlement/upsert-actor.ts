import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";

import { ACTOR_INPUT_SCHEMA, parseActorInput } from "../../engine/core/actor/actor-schema.ts";
import { upsertActor } from "../../engine/core/actor/actor.ts";
import { getState } from "../../engine/core/state/state-store.ts";
import { isRecord } from "../../engine/core/utils/typebox-validation.ts";
import { normalizeMagecraft } from "./actor-input-normalizer.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

export function upsertActorTool(params: unknown): ToolResult {
  const input = parseActorInput(withFullMagecraft(params), "upsert_actor 参数");
  return runDomainEventTool({
    execute: (draft) => upsertActor(draft, input),
    message: (message) => message,
  });
}

function withFullMagecraft(params: unknown): unknown {
  if (!isRecord(params)) {
    return params;
  }
  const { magecraft: written, ...rest } = params;
  const { id } = rest;
  const registered = typeof id === "string" ? getState().public.actors[id]?.magecraft : null;
  const magecraft = normalizeMagecraft(written, registered ?? undefined);
  return magecraft === null ? rest : { ...rest, magecraft };
}

export const upsertActorToolDefinition: FateToolDefinition = {
  name: "upsert_actor",
  description:
    "登记一个人，或更新其公开资料。只写知道的和变了的字段，没写的沿用旧值。\n\n" +
    "【使用边界】\n" +
    "- 会在场、会被别的工具引用的人先登记：internalName 和 publicIdentity 就够，其余以后补\n" +
    "- 从者另写 servant，至少有 className 和 parameters；普通人省略 servant\n" +
    "- 伤势、令咒、契约、魔力和灵核只随 commit_turn 的事件变动\n\n" +
    "禁区：\n" +
    "- 把还没公开的真名、宝具或身份写进 internalName 以外的字段\n" +
    "- 把本局不需要追踪的角色全量登记",
  parameters: Type.Object({
    ...ACTOR_INPUT_SCHEMA.properties,
    magecraft: Type.Optional(
      Type.Unknown({
        description:
          "会魔术的才写：{circuits:{count,quality:E~EX 或 none,od:0-100,status:normal/overheated/depleted/dormant/damaged},disciplines:[{name,rank,notes}],affiliation}",
      }),
    ),
  }),
  execute: async (params) => upsertActorTool(params),
};
