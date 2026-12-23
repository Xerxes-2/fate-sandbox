import type { SkillInvocation } from "./skill-invocation.ts";

import { CAMPAIGN_PRESETS, type CampaignPreset } from "../../world-data/campaign-presets.ts";
import { isProtagonistGender, type ProtagonistGender } from "../core/actor/protagonist-gender.ts";
import { isRecord } from "../core/utils/typebox-validation.ts";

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

/** 开局表单的可选项；第一项是默认值。 */
export interface OpeningOptions {
  presets: OpeningOption[];
  stances: OpeningOption[];
}

/** 玩家在开局表单里做出的选择。 */
export interface OpeningRequest {
  preset: CampaignPreset;
  stance: StanceId;
  /** 没选就是 undefined：正文避开带性别的称呼。 */
  gender: ProtagonistGender | undefined;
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
  const description = text(value["description"]);
  if (preset.id === CUSTOM_PRESET_ID && description === "") {
    throw new Error("自定义世界线需要在补充设定里写明时间、地点和背景。");
  }
  return {
    preset,
    stance,
    gender: isProtagonistGender(gender) ? gender : undefined,
    newcomer: value["newcomer"] === true,
    trueName,
    description,
  };
}

export function openingInvocation(request: OpeningRequest): SkillInvocation {
  const { preset, stance, gender, newcomer, trueName, description } = request;
  const lines = [
    `世界线：${presetLabel(preset)}（${preset.id}）`,
    `立场：${STANCES[stance]}`,
    ...(gender === undefined ? [] : [`主角性别：${gender}`]),
    ...(newcomer ? ["新手模式：开"] : []),
    ...(trueName === "" ? [] : [`真名（剧情内未公开）：${trueName}`]),
    ...(description === "" ? [] : [`补充设定：${description}`]),
  ];
  return { name: "start-game", argumentsText: lines.join("\n") };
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
