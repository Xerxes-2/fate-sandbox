import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";

import { initializeNewGame } from "../../engine/core/campaign/new-game-initialization.ts";
import { parseNewGameInitializationInput } from "../../engine/core/campaign/new-game-schema.ts";
import {
  applyOpeningSheet,
  type OpeningDraft,
  recordOpeningFacts,
  sealOpeningSheet,
} from "../../engine/core/campaign/opening-sheet.ts";
import { isRecord } from "../../engine/core/utils/typebox-validation.ts";
import { CAMPAIGN_PRESETS } from "../../world-data/campaign-presets.ts";
import {
  normalizeMagecraft,
  normalizeMasterRoles,
  stripUndefinedRecord,
} from "./actor-input-normalizer.ts";
import { resultDetails, runDomainEventTool } from "./domain-tool-runner.ts";

export function initializeNewGameTool(params: unknown, opening?: OpeningDraft): ToolResult {
  return runDomainEventTool({
    execute: (draft) => {
      const input = parseNewGameInitializationInput(
        normalizeParams(params),
        "initialize_new_game 参数",
      );
      if (opening === undefined) {
        return initializeNewGame(draft, input);
      }
      const sheet = sealOpeningSheet(opening);
      const result = initializeNewGame(draft, applyOpeningSheet(input, sheet));
      recordOpeningFacts(draft, sheet);
      return result;
    },
    details: resultDetails,
    message: (result) => result.message,
  });
}

/** 人类主角的令咒与回路允许只写一部分，缺省与 upsert_actor 一致。 */
function normalizeParams(params: unknown): unknown {
  if (!isRecord(params) || params["kind"] !== "human-protagonist") {
    return params;
  }
  const protagonist = params["protagonist"];
  if (!isRecord(protagonist)) {
    return params;
  }
  return {
    ...params,
    protagonist: stripUndefinedRecord({
      ...protagonist,
      roles: normalizeMasterRoles(protagonist["roles"]),
      magecraft: normalizeMagecraft(protagonist["magecraft"]),
    }),
  };
}

export const initializeNewGameToolDefinition: FateToolDefinition = {
  name: "initialize_new_game",
  description:
    "初始化新游戏 Game State 的单入口 recipe：重置 state、配置 campaign、写 protagonist、设在场 actor、必要时配 protagonist 从者隐藏真名。\n\n" +
    "【使用边界】\n" +
    "- 玩家在开局表里写明的内容由引擎直接写入，参数里与之不同的值不生效\n" +
    "- /skill:start-game 已定好时间线/主角身份/开场，进正式剧情前一次性建立可运行 state\n" +
    "- protagonist 是从者/非人现界者且真名/宝具尚未公开\n\n" +
    "禁区：\n" +
    "- 用它续局、修档或剧情中重置后果\n" +
    "- 把 player-only 原作知识写成 public world fact\n" +
    "- protagonist 从者开局直接 public revealed 真名（未公开必须 hidden/suspected，真名写 hiddenTrueName）\n" +
    "- 用它替代后续领域事件工具",
  parameters: Type.Object({
    kind: Type.String({ description: "human-protagonist / servant-protagonist" }),
    campaign: Type.Object({
      presetId: Type.String({ description: Object.keys(CAMPAIGN_PRESETS).join(" / ") }),
      title: Type.Optional(Type.String()),
      premise: Type.Optional(Type.String()),
      startOverride: Type.Optional(
        Type.Object(
          {
            startedAt: Type.String({ description: "UTC ISO instant" }),
            playerRequest: Type.String({ description: "玩家指定开局时间的原话" }),
          },
          {
            description:
              "只有玩家在开局选择里明确指定了日期或时刻才传；否则省略，沿用 preset 的开局时间。",
          },
        ),
      ),
      reason: Type.Optional(Type.String()),
    }),
    protagonist: Type.Unknown({
      description:
        'human: actorId/internalName/renderName/publicIdentity/background/apparentAge/outfit/demeanor/gender/abilities/ordinaryItems/roles/magecraft；servant additionally className/trueNameDisplay/trueNameStatus(hidden|suspected)。actorId 按公开角色身份生成至少两段 kebab-case（如 ayaka-sajyou / servant-saber），不得编码未公开真名；renderName 是正文固定用名，中文名优先。gender（女|男）只在玩家说明过，或主角是性别有定论的原作角色时传；否则省略，不要猜。roles（仅 human）：手背已有令咒的写 {kind:"master"}，默认三划、尚无契约；身份用 {kind:"social",label}。magecraft（仅 human）：会魔术的写 {circuits:{count,quality:E~EX 或 none,od:0-100,status:normal/overheated/depleted/dormant/damaged,traits:[]},disciplines:[{name,rank,notes}],affiliation}；不会魔术就省略。',
    }),
    canonRole: Type.Optional(
      Type.Object(
        {
          roleId: Type.Optional(
            Type.String({ description: "由你挑参战位置时填开局材料给出的编号；玩家已选定时省略" }),
          ),
          relation: Type.Optional(
            Type.String({
              description:
                "play=主角就是本人 / replace=本人不存在，由主角顶替 / seat=本人还在，主角只占参战位置；玩家已选定时省略",
            }),
          ),
          outcomes: Type.Optional(
            Type.Array(
              Type.Object({
                threadId: Type.String({
                  description: "开局材料列出的事项编号；材料要你自己补的事，起一个 kebab-case 编号",
                }),
                outcome: Type.String({ description: "这件事在本局的结果；写清人名和去向" }),
                markers: Type.Optional(
                  Type.Array(Type.String(), {
                    description:
                      "主角还不知道这件事时，不能写给玩家的短语，1-3 个，2-6 字；主角本来就知道的事省略",
                  }),
                ),
              }),
            ),
          ),
        },
        { description: "主角与原作人物的关系；开局材料提到原作人物或参战位置时才传" },
      ),
    ),
    presence: Type.Optional(
      Type.Object({
        presentActorIds: Type.Array(Type.String()),
        allyActorIds: Type.Optional(Type.Array(Type.String())),
      }),
    ),
    hiddenTrueName: Type.Optional(
      Type.Object({
        name: Type.String({ description: "真名" }),
        aliases: Type.Optional(
          Type.Array(Type.String(), { description: "同样会泄底的别称，如称号、原文名" }),
        ),
      }),
    ),
    reason: Type.String(),
  }),
  execute: async (params, { openingDraft }) => initializeNewGameTool(params, openingDraft),
};
