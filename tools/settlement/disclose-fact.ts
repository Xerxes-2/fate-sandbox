import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { discloseFacts, isConcealed } from "../../engine/core/secrets/secret-facts.ts";
import { parseTypeBoxValue, trimStringsDeep } from "../../engine/core/utils/typebox-validation.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

const DISCLOSE_VALIDATOR = Compile(
  Type.Object({
    factIds: Type.Array(Type.String({ minLength: 1 })),
    actorIds: Type.Array(Type.String({ minLength: 1 })),
    toEveryone: Type.Optional(Type.Boolean()),
    names: Type.Optional(Type.Array(Type.String({ minLength: 1 }))),
    how: Type.String({ minLength: 1 }),
  }),
);

export function discloseFactTool(params: unknown): ToolResult {
  return runDomainEventTool({
    execute: (draft) => {
      const input = parseTypeBoxValue(
        trimStringsDeep(params),
        "disclose_fact 参数",
        DISCLOSE_VALIDATOR,
      );
      const facts = discloseFacts(draft, input).map((fact) => ({
        fact,
        concealed: isConcealed(draft, fact),
      }));
      return { facts, names: input.names ?? [], how: input.how };
    },
    details: ({ facts, how }) => ({ facts: facts.map(({ fact }) => fact), how }),
    message: ({ facts, names, how }) =>
      [
        `知情范围已更新（${how}）：`,
        ...facts.map(({ fact, concealed }) =>
          [
            `- ${fact.id}｜知情：${fact.isPublic ? "人人皆知" : fact.knownBy.join("、")}`,
            concealed ? "此刻仍不能写给玩家" : "可以写进公开状态和 packet",
          ].join("｜"),
        ),
        ...(names.length === 0 ? [] : [`- 主角得知姓名：${names.join("、")}`]),
      ].join("\n"),
  });
}

export const discloseFactToolDefinition: FateToolDefinition = {
  name: "disclose_fact",
  description:
    "记录有人得知了后台账本里的一件事。主角得知后，它才能进入公开状态和 packet；得知从者的真名或宝具时，面板随之更新。\n\n" +
    "使用边界：本轮剧情里确实发生了目击、听闻、被告知、猜中并得到印证，或查到证据；在 commit_turn 之前调用。\n" +
    "- 主角把自己的真名告诉某人时，actorIds 写那个人；只有这个人在场时才能写出真名。\n" +
    "- 主角当众喊出自己的真名或宝具名时用 toEveryone；之后面板才更新，宝具才能用于交锋裁决。\n" +
    "禁区：为了绕过拦截而调用；没有剧情内途径就让人知情；主角只是猜测、没有印证。",
  parameters: Type.Object({
    factIds: Type.Array(Type.String(), {
      description: "后台账本里的 id；只得知姓名时填空数组",
    }),
    actorIds: Type.Array(Type.String(), { description: "新获知的 actor id；主角或 NPC" }),
    toEveryone: Type.Optional(
      Type.Boolean({ description: "当众揭破、已经人人皆知时为 true；只有个别人知道就省略" }),
    ),
    names: Type.Optional(Type.Array(Type.String(), { description: "主角新得知的幕后人物姓名" })),
    how: Type.String({ description: "剧情内通过什么途径得知" }),
  }),
  execute: async (params) => discloseFactTool(params),
};
