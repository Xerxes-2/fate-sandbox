import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { discloseOffscreenFacts } from "../../engine/core/backstage/offscreen-knowledge.ts";
import { parseTypeBoxValue, trimStringsDeep } from "../../engine/core/utils/typebox-validation.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

const DISCLOSE_VALIDATOR = Compile(
  Type.Object({
    factIds: Type.Array(Type.String({ minLength: 1 })),
    actorIds: Type.Array(Type.String({ minLength: 1 })),
    names: Type.Optional(Type.Array(Type.String({ minLength: 1 }))),
    how: Type.String({ minLength: 1 }),
  }),
);

export function discloseOffscreenFactTool(params: unknown): ToolResult {
  return runDomainEventTool({
    execute: (draft) => {
      const input = parseTypeBoxValue(
        trimStringsDeep(params),
        "disclose_offscreen_fact 参数",
        DISCLOSE_VALIDATOR,
      );
      const facts = discloseOffscreenFacts(draft, input);
      return {
        facts,
        names: input.names ?? [],
        how: input.how,
        protagonistActorId: draft.public.protagonistActorId,
      };
    },
    details: ({ facts, how }) => ({ facts, how }),
    message: ({ facts, names, how, protagonistActorId }) =>
      [
        `知情范围已更新（${how}）：`,
        ...facts.map((fact) =>
          [
            `- ${fact.id}｜知情：${fact.knownBy.join("、")}`,
            fact.knownBy.includes(protagonistActorId)
              ? "主角已知，可以写进公开状态和 packet"
              : "主角仍不知道",
          ].join("｜"),
        ),
        ...(names.length === 0 ? [] : [`- 主角得知姓名：${names.join("、")}`]),
      ].join("\n"),
  });
}

export const discloseOffscreenFactToolDefinition: FateToolDefinition = {
  name: "disclose_offscreen_fact",
  description:
    "记录某个 actor 得知了一条幕后事实。主角得知后，该事实才能进入公开状态和 packet。\n\n" +
    "使用边界：本轮剧情里确实发生了目击、听闻、被告知或查到证据；在 commit_turn 之前调用。\n" +
    "禁区：为了绕过拦截而调用；没有剧情内途径就让主角知情。",
  parameters: Type.Object({
    factIds: Type.Array(Type.String(), {
      description: "后台账本里的事实 id；只得知姓名时填空数组",
    }),
    actorIds: Type.Array(Type.String(), { description: "新获知的 actor id；主角或 NPC" }),
    names: Type.Optional(Type.Array(Type.String(), { description: "主角新得知的幕后人物姓名" })),
    how: Type.String({ description: "剧情内通过什么途径得知" }),
  }),
  execute: async (params) => discloseOffscreenFactTool(params),
};
