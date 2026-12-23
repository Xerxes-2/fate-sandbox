import type { SkillInvocation } from "./skill-invocation.ts";

import {
  CAMPAIGN_PRESETS,
  type CampaignPreset,
  getCampaignPreset,
} from "../../world-data/campaign-presets.ts";
import { OPENING_SCENARIOS, type OpeningScenario } from "../../world-data/opening-scenarios.ts";
import {
  CANON_ROLE_RELATION_LABELS,
  CANON_ROLE_RELATIONS,
  canonRolesOf,
  findCanonRole,
} from "../core/campaign/canon-role.ts";
import {
  FIELD_SETS,
  type FieldSetId,
  OPENING_SECTIONS,
  type OpeningFields,
  ROLE_SETS,
  type RoleKind,
} from "../core/campaign/opening-fields.ts";
import {
  isPresetId,
  openingEntries,
  type OpeningEntry,
  type OpeningSheet,
} from "../core/campaign/opening-sheet.ts";
import { isoToLocalTime } from "../core/utils/date-time.ts";
import { chosenCanonRoleBriefing, openSeatBriefing } from "./canon-role-briefing.ts";

interface OpeningOption {
  id: string;
  label: string;
}

export interface PresetOption extends OpeningOption, OpeningScenario {
  /** 不填时间时的开局时刻（当地时间）。 */
  startsAt: string;
  canonRoles: Array<OpeningOption & { kind: RoleKind }>;
}

/** 画出开局表单所需的一切。 */
export interface OpeningOptions {
  presets: PresetOption[];
  canonRelations: OpeningOption[];
  sections: Array<{
    title: string;
    open: boolean;
    sets: Array<{ id: FieldSetId; fields: OpeningFields }>;
  }>;
  roleSets: Record<RoleKind, readonly FieldSetId[]>;
}

export function openingOptions(): OpeningOptions {
  return {
    presets: Object.keys(CAMPAIGN_PRESETS)
      .filter(isPresetId)
      .map((id) => {
        const preset = getCampaignPreset(id);
        return {
          id,
          label: presetLabel(preset),
          startsAt: isoToLocalTime(preset.startedAt, preset.timezone),
          ...OPENING_SCENARIOS[id],
          canonRoles: canonRolesOf(id).map((role) => ({
            id: role.id,
            label: role.label,
            kind: role.stance,
          })),
        };
      }),
    canonRelations: CANON_ROLE_RELATIONS.map((id) => ({
      id,
      label: CANON_ROLE_RELATION_LABELS[id],
    })),
    sections: OPENING_SECTIONS.map(({ title, open, sets }) => ({
      title,
      open,
      sets: sets.map((id) => ({ id, fields: FIELD_SETS[id] })),
    })),
    roleSets: ROLE_SETS,
  };
}

/**
 * 玩家输入的可见形式。渲染器也读它，所以不为人知的内容不写在这里，
 * 只进 `openingBriefing`。
 */
export function openingInvocation(sheet: OpeningSheet): SkillInvocation {
  const { presetId, canonRole } = sheet;
  const lines = [
    `世界线：${presetLabel(getCampaignPreset(presetId))}（${presetId}）`,
    `身份：${sheet.role.label}`,
    ...(canonRole === null
      ? []
      : [
          `对应的原作人物：${findCanonRole(presetId, canonRole.id).label}（${CANON_ROLE_RELATION_LABELS[canonRole.relation]}）`,
        ]),
    ...linesFor(sheet, "public"),
  ];
  return { name: "start-game", argumentsText: lines.join("\n") };
}

/** 随开局规则交给 GM 的材料；含剧透，不进玩家输入。 */
export function openingBriefing(sheet: OpeningSheet): string {
  return [privateSheetBriefing(sheet), canonBriefing(sheet)]
    .filter((text) => text !== "")
    .join("\n\n");
}

function linesFor(sheet: OpeningSheet, audience: OpeningEntry["field"]["audience"]): string[] {
  return openingEntries(sheet)
    .filter(({ field }) => field.audience === audience)
    .flatMap(({ lines }) => lines);
}

function privateSheetBriefing(sheet: OpeningSheet): string {
  const lines = linesFor(sheet, "gm");
  return lines.length === 0
    ? ""
    : [
        "## 玩家填写的不公开内容（仅供 GM，不得写进 packet 的公开字段）",
        "",
        ...lines.map((line) => `- ${line}`),
        "",
        "主角的真名、宝具、技能和参数由引擎写入，不用再登记。列出的人物要在阶段 4 的 C 步全部登记，写了「想要什么」的照此填 `agenda`；标明在场的，开场就在场。",
      ].join("\n");
}

function canonBriefing({ presetId, role, canonRole }: OpeningSheet): string {
  if (canonRole !== null) {
    return chosenCanonRoleBriefing(findCanonRole(presetId, canonRole.id), canonRole.relation);
  }
  const seats = canonRolesOf(presetId).filter(({ stance }) => stance === role.kind);
  return seats.length === 0 ? "" : openSeatBriefing(seats);
}

function presetLabel(preset: CampaignPreset): string {
  return preset.title.replace(/\s*叙事$/u, "");
}
