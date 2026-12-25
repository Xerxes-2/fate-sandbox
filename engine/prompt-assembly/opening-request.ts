import { CAMPAIGN_PRESETS, getCampaignPreset } from "../../world-data/campaign-presets.ts";
import { OPENING_SCENARIOS, type OpeningScenario } from "../../world-data/opening-scenarios.ts";
import { worldRules } from "../../world-data/world-rules.ts";
import { canonRolesOf } from "../core/campaign/canon-role.ts";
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
  presetLabel,
} from "../core/campaign/opening-sheet.ts";
import { isoToLocalTime } from "../core/utils/date-time.ts";
import { chosenCanonRoleBriefing, openSeatBriefing } from "./canon-role-briefing.ts";
import { readPromptFile } from "./injection.ts";
import { expandSkillInvocation, type SkillInvocation } from "./skill-invocation.ts";

interface OpeningOption {
  id: string;
  label: string;
}

export interface PresetOption extends OpeningOption, OpeningScenario {
  /** 不填时间时的开局时刻（当地时间）。 */
  startsAt: string;
  /** 资料齐全的原作人物，供输入时挑选；写别的名字也行。 */
  canonRoles: Array<OpeningOption & { kind: RoleKind }>;
}

/** 画出开局表单所需的一切。 */
export interface OpeningOptions {
  presets: PresetOption[];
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
  const { presetId } = sheet;
  const lines = [
    `世界线：${presetLabel(getCampaignPreset(presetId))}（${presetId}）`,
    `身份：${sheet.role.label}`,
    ...linesFor(sheet, "public"),
  ];
  return { name: "start-game", argumentsText: lines.join("\n") };
}

/** 开局时提交给结算器的整条消息，规则只带这一局用得上的部分。 */
export function openingMessage(sheet: OpeningSheet): string {
  const recipe = sheet.role.kind === "servant" ? "servant" : "human";
  const rules = [
    readPromptFile("skills/start-game/SKILL.md").trim(),
    readPromptFile(`skills/start-game/${recipe}.md`).trim(),
    worldlineNotes(sheet),
    openingBriefing(sheet),
  ].filter((text) => text !== "");
  return expandSkillInvocation(openingInvocation(sheet), rules.join("\n\n"));
}

function worldlineNotes({ presetId }: OpeningSheet): string {
  const { timeline, openingNotes = [] } = getCampaignPreset(presetId);
  const notes = [...worldRules(timeline), ...openingNotes];
  return notes.length === 0
    ? ""
    : ["## 本世界线的注意事项", "", ...notes.map((note) => `- ${note}`)].join("\n");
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
        "主角的真名、宝具、技能和参数由引擎写入，不用再登记。列出的人物要在「登记人物」一步全部登记，写了「想要什么」的照此填 `agenda`；标明在场的，开场就在场。",
      ].join("\n");
}

function canonBriefing({ presetId, role, canonRole }: OpeningSheet): string {
  if (canonRole !== null) {
    return chosenCanonRoleBriefing(canonRole);
  }
  const seats = canonRolesOf(presetId).filter(({ stance }) => stance === role.kind);
  return seats.length === 0 ? "" : openSeatBriefing(seats);
}
