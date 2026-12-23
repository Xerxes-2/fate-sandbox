import type { SkillInvocation } from "./skill-invocation.ts";

import { CAMPAIGN_PRESETS, type CampaignPreset } from "../../world-data/campaign-presets.ts";
import {
  CANON_ROLE_RELATION_LABELS,
  CANON_ROLE_RELATIONS,
  canonRolesOf,
  findCanonRole,
} from "../core/campaign/canon-role.ts";
import {
  describePerson,
  isStance,
  labelled,
  type OpeningSheet,
  sheetLines,
  STANCES,
} from "../core/campaign/opening-sheet.ts";
import { SERVANT_CLASSES } from "../core/state/state-enum-schemas.ts";
import { isoToLocalTime } from "../core/utils/date-time.ts";
import { chosenCanonRoleBriefing, openSeatBriefing } from "./canon-role-briefing.ts";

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
  /** `startsAt` 是不填时间时的开局时刻（当地时间）。 */
  presets: Array<OpeningOption & { startsAt: string }>;
  stances: OpeningOption[];
  servantClasses: string[];
}

export function openingOptions(): OpeningOptions {
  return {
    presets: presets().map((preset) => ({
      id: preset.id,
      label: presetLabel(preset),
      startsAt: isoToLocalTime(preset.startedAt, preset.timezone),
    })),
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
    servantClasses: [...SERVANT_CLASSES],
  };
}

/**
 * 玩家输入的可见形式。渲染器也读它，所以不为人知的内容不写在这里，
 * 只进 `openingBriefing`。
 */
export function openingInvocation(sheet: OpeningSheet): SkillInvocation {
  const role =
    sheet.canonRoleId === "" ? undefined : findCanonRole(sheet.presetId, sheet.canonRoleId);
  const relation = CANON_ROLE_RELATIONS.find((candidate) => candidate === sheet.canonRelation);
  const lines = [
    `世界线：${presets()
      .filter(({ id }) => id === sheet.presetId)
      .map(presetLabel)
      .join("")}（${sheet.presetId}）`,
    `立场：${isStance(sheet.stance) ? STANCES[sheet.stance] : sheet.stance}`,
    labelled("开局时间", sheet.startsAt.replace("T", " ")),
    role === undefined || relation === undefined
      ? ""
      : `对应的原作人物：${role.label}（${CANON_ROLE_RELATION_LABELS[relation]}）`,
    labelled(sheet.stance === "servant" ? "公开称呼" : "主角姓名", sheet.name),
    labelled("主角性别", sheet.gender),
    labelled("年龄", sheet.age),
    labelled("外貌", sheet.appearance),
    labelled("衣着", sheet.outfit),
    labelled("性格", sheet.personality),
    // 从者的经历往往会暴露真名。
    sheet.stance === "servant" ? "" : labelled("背景", sheet.background),
    labelled("随身物品", sheetLines(sheet.items).join("、")),
    labelled("能力", sheetLines(sheet.abilities).join("、")),
    labelled("魔术回路", [sheet.circuits, sheet.circuitQuality].filter(Boolean).join("，质 ")),
    labelled("魔术", sheet.disciplines.map(({ name, rank }) => name + rank).join("、")),
    labelled("所属", sheet.affiliation),
    labelled("职阶", sheet.className),
    labelled("开场地点", sheet.place),
    labelled("开场情形", sheet.situation),
    labelled("基调", sheet.tone),
    labelled("不要出现", sheet.avoid),
    labelled("其他要求", sheet.other),
    sheet.newcomer ? "新手模式：开" : "",
  ].filter((line) => line !== "");
  return { name: "start-game", argumentsText: lines.join("\n") };
}

/** 随开局规则交给 GM 的材料；含剧透，不进玩家输入。 */
export function openingBriefing(sheet: OpeningSheet): string {
  return [privateSheetBriefing(sheet), canonBriefing(sheet)]
    .filter((text) => text !== "")
    .join("\n\n");
}

function privateSheetBriefing(sheet: OpeningSheet): string {
  const parameters = Object.entries(sheet.parameters)
    .filter(([, rank]) => rank !== "")
    .map(([key, rank]) => `${key} ${rank}`);
  const lines = [
    labelled("世界设定", sheet.premise),
    labelled("真名（剧情内未公开）", sheet.trueName),
    sheet.stance === "servant" ? labelled("经历", sheet.background) : "",
    labelled("开局时主角知道的事", sheet.knowledge),
    labelled("不为人知的事", sheet.secret),
    COMMAND_SPELL_LINES[sheet.commandSpells] ?? "",
    ...sheet.disciplines.map(({ name, notes }) =>
      notes === "" ? "" : `魔术「${name}」：${notes}`,
    ),
    labelled("参数", parameters.join("、")),
    ...sheet.skills.map(({ name, rank, summary }) => `技能「${name}」${rank}：${summary}`),
    ...sheet.noblePhantasms.map(
      ({ name, rank, kind, summary }) => `宝具「${name}」${rank} ${kind}：${summary}`,
    ),
    ...sheet.people.map(describePerson),
  ].filter((line) => line !== "");
  return lines.length === 0
    ? ""
    : [
        "## 玩家填写的不公开内容（仅供 GM，不得写进 packet 的公开字段）",
        "",
        ...lines.map((line) => `- ${line}`),
        "",
        "真名、宝具、技能和参数由引擎写入，不用再登记。列出的人物要在阶段 4 的 C 步全部登记，写了「想要」的照此填 `agenda`；标明在场的，开场就在场。",
      ].join("\n");
}

const COMMAND_SPELL_LINES: Partial<Record<string, string>> = {
  yes: "令咒：开局时已经在手背上",
  no: "令咒：开局时还没有",
};

function canonBriefing({ presetId, stance, canonRoleId, canonRelation }: OpeningSheet): string {
  const relation = CANON_ROLE_RELATIONS.find((candidate) => candidate === canonRelation);
  if (canonRoleId !== "" && relation !== undefined) {
    return chosenCanonRoleBriefing(findCanonRole(presetId, canonRoleId), relation);
  }
  const seats = canonRolesOf(presetId).filter((role) => role.stance === stance);
  return seats.length === 0 ? "" : openSeatBriefing(seats);
}

function presets(): CampaignPreset[] {
  return Object.values(CAMPAIGN_PRESETS);
}

function presetLabel(preset: CampaignPreset): string {
  return preset.title.replace(/\s*叙事$/u, "");
}
