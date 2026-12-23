import type { CanonRole } from "../../world-data/canon-roles.ts";
import type { SkillInvocation } from "./skill-invocation.ts";

import { CAMPAIGN_PRESETS, type CampaignPreset } from "../../world-data/campaign-presets.ts";
import { isProtagonistGender, type ProtagonistGender } from "../core/actor/protagonist-gender.ts";
import {
  CANON_ROLE_RELATION_LABELS,
  CANON_ROLE_RELATIONS,
  type CanonRoleRelation,
  canonRolesOf,
} from "../core/campaign/canon-role.ts";
import { isRecord } from "../core/utils/typebox-validation.ts";
import { chosenCanonRoleBriefing, openSeatBriefing } from "./canon-role-briefing.ts";

const CUSTOM_PRESET_ID = CAMPAIGN_PRESETS.custom_worldline.id;

const STANCES = {
  local: "本地人",
  master: "御主",
  traveller: "穿越者",
  servant: "从者",
} as const;

type StanceId = keyof typeof STANCES;

interface OpeningOption {
  id: string;
  label: string;
}

export interface CanonRoleOption extends OpeningOption {
  presetId: string;
  stance: string;
}

/** 开局表单的可选项；第一项是默认值。 */
export interface OpeningOptions {
  canonRoles: CanonRoleOption[];
  canonRelations: OpeningOption[];
  presets: OpeningOption[];
  stances: OpeningOption[];
}

/** 玩家在开局表单里做出的选择。 */
export interface OpeningRequest {
  preset: CampaignPreset;
  stance: StanceId;
  /** 没选就是 undefined：正文避开带性别的称呼。 */
  gender: ProtagonistGender | undefined;
  /** 主角对应的原作人物，以及两者的关系；没指定就是 undefined。 */
  canonRole: { role: CanonRole; relation: CanonRoleRelation } | undefined;
  /** 玩家不熟悉 Fate：主角同样不懂魔术，术语随用随解释。 */
  newcomer: boolean;
  /** 只有从者有；剧情内未公开。空串表示交给 GM 决定。 */
  trueName: string;
  description: string;
}

export function openingOptions(): OpeningOptions {
  return {
    presets: presets().map((preset) => ({ id: preset.id, label: presetLabel(preset) })),
    stances: Object.entries(STANCES).map(([id, label]) => ({ id, label })),
    canonRoles: presets().flatMap((preset) =>
      canonRolesOf(preset.id).map(({ id, label, stance }) => ({
        id,
        label,
        stance,
        presetId: preset.id,
      })),
    ),
    canonRelations: CANON_ROLE_RELATIONS.map((id) => ({
      id,
      label: CANON_ROLE_RELATION_LABELS[id],
    })),
  };
}

/** 校验表单；错误消息直接展示给玩家。 */
export function parseOpeningRequest(value: unknown): OpeningRequest {
  if (!isRecord(value)) {
    throw new Error("开局设定必须是对象。");
  }
  const preset = presets().find((candidate) => candidate.id === value["presetId"]);
  if (preset === undefined) {
    throw new Error("请选择一条世界线。");
  }
  const stance = value["stance"];
  if (!isStance(stance)) {
    throw new Error("请选择一个立场。");
  }
  const gender = value["gender"];
  if (gender !== undefined && gender !== "" && !isProtagonistGender(gender)) {
    throw new Error("主角性别只能选女、男，或不填。");
  }
  const trueName = text(value["trueName"]);
  if (trueName !== "" && stance !== "servant") {
    throw new Error("只有从者需要填写真名。");
  }
  const canonRole = parseCanonRole(preset, stance, value["canonRole"]);
  if (canonRole?.relation === "play" && trueName !== "") {
    throw new Error("扮演原作从者时，真名已经定了，不用再填。");
  }
  const description = text(value["description"]);
  if (preset.id === CUSTOM_PRESET_ID && description === "") {
    throw new Error("自定义世界线需要在补充设定里写明时间、地点和背景。");
  }
  return {
    preset,
    stance,
    gender: isProtagonistGender(gender)
      ? gender
      : canonRole?.relation === "play"
        ? canonRole.role.gender
        : undefined,
    canonRole,
    newcomer: value["newcomer"] === true,
    trueName,
    description,
  };
}

export function openingInvocation(request: OpeningRequest): SkillInvocation {
  const { preset, stance, gender, canonRole, newcomer, trueName, description } = request;
  const lines = [
    `世界线：${presetLabel(preset)}（${preset.id}）`,
    `立场：${STANCES[stance]}`,
    ...(canonRole === undefined
      ? []
      : [
          `对应的原作人物：${canonRole.role.label}（${CANON_ROLE_RELATION_LABELS[canonRole.relation]}）`,
        ]),
    ...(gender === undefined ? [] : [`主角性别：${gender}`]),
    ...(newcomer ? ["新手模式：开"] : []),
    ...(trueName === "" ? [] : [`真名（剧情内未公开）：${trueName}`]),
    ...(description === "" ? [] : [`补充设定：${description}`]),
  ];
  return { name: "start-game", argumentsText: lines.join("\n") };
}

/** 随开局规则交给 GM 的材料；含剧透，不进玩家输入。 */
export function openingBriefing({ preset, stance, canonRole }: OpeningRequest): string {
  if (canonRole !== undefined) {
    return chosenCanonRoleBriefing(canonRole.role, canonRole.relation);
  }
  const seats = canonRolesOf(preset.id).filter((role) => role.stance === stance);
  return seats.length === 0 ? "" : openSeatBriefing(seats);
}

function parseCanonRole(
  preset: CampaignPreset,
  stance: StanceId,
  value: unknown,
): OpeningRequest["canonRole"] {
  if (value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw new Error("请重新选择对应的原作人物。");
  }
  const role = canonRolesOf(preset.id).find(
    (candidate) => candidate.id === value["id"] && candidate.stance === stance,
  );
  if (role === undefined) {
    throw new Error("这条世界线和立场下没有这位原作人物。");
  }
  const relation = CANON_ROLE_RELATIONS.find((candidate) => candidate === value["relation"]);
  if (relation === undefined) {
    throw new Error("请选择主角与原作人物的关系。");
  }
  return { role, relation };
}

function presets(): CampaignPreset[] {
  return Object.values(CAMPAIGN_PRESETS);
}

function presetLabel(preset: CampaignPreset): string {
  return preset.title.replace(/\s*叙事$/u, "");
}

function isStance(value: unknown): value is StanceId {
  return typeof value === "string" && Object.hasOwn(STANCES, value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
