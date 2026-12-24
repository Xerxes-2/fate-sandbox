import type { CampaignPresetId } from "../../../world-data/campaign-presets.ts";

import { CAMPAIGN_PRESETS, getCampaignPreset } from "../../../world-data/campaign-presets.ts";
import {
  OPENING_SCENARIOS,
  type OpeningRoleOption,
} from "../../../world-data/opening-scenarios.ts";
import { isRecord } from "../utils/typebox-validation.ts";
import { CANON_ROLE_RELATION_LABELS, CANON_ROLE_RELATIONS, canonRolesOf } from "./canon-role.ts";
import {
  checkField,
  type ChoiceField,
  COMMON_SETS,
  FIELD_SETS,
  type FieldSetId,
  fieldText,
  type FieldValue,
  type OpeningField,
  type OpeningFields,
  ROLE_SETS,
} from "./opening-fields.ts";
import {
  isPresetId,
  type OpeningDraft,
  parseOpeningDraft,
  presetLabel,
  sealOpeningSheet,
} from "./opening-sheet.ts";

/**
 * 整张表摊平后的样子，网页、助手和改动记录都用这一套路径：`presetId`、
 * `protagonist.name`、`scenario.<世界线>.<选项>`。
 */
export type OpeningValues = Record<string, FieldValue>;

/** 助手对一个字段的改动。文字在改动当时写好，之后换了世界线也认得出改的是什么。 */
export type OpeningChange = {
  path: string;
  label: string;
  before: FieldValue;
  after: FieldValue;
  beforeText: string;
  afterText: string;
  /** `proposed`：会盖掉玩家写的内容，等玩家点头。`undone`：玩家撤销或没有采用。 */
  status: "applied" | "proposed" | "undone";
};

export interface OpeningRevision {
  draft: OpeningDraft;
  changes: OpeningChange[];
}

const SETUP_PATHS = ["presetId", "roleId", "canonRoleId", "canonRelation"] as const;
/** 决定表单还有哪些字段的两项。 */
const SHAPE_PATHS: readonly string[] = ["presetId", "roleId"];

export function openingValues(draft: OpeningDraft): OpeningValues {
  return Object.fromEntries([
    ...SETUP_PATHS.map((path) => [path, draft[path]] as const),
    ...presetIds().flatMap((presetId) =>
      OPENING_SCENARIOS[presetId].fields.map(
        ({ id }) => [scenarioPath(presetId, id), draft.scenarios[presetId]?.[id] ?? ""] as const,
      ),
    ),
    ...setIds().flatMap((id) => {
      const values: Readonly<OpeningValues> = draft.sets[id];
      return Object.entries(values).map(([key, value]) => [`${id}.${key}`, value] as const);
    }),
  ]);
}

/** 只核对路径和形状；取值对不对到开始时才管，玩家可以写到一半。 */
export function applyOpeningEdits(draft: OpeningDraft, edits: unknown): OpeningDraft {
  if (!isRecord(edits)) {
    throw new Error("改动必须是对象。");
  }
  const current = openingValues(draft);
  const unknownPath = Object.keys(edits).find((path) => !Object.hasOwn(current, path));
  if (unknownPath !== undefined) {
    throw new Error(`开局表没有「${unknownPath}」这一项。`);
  }
  const values: Record<string, unknown> = { ...current, ...edits };
  return parseOpeningDraft({
    ...Object.fromEntries(SETUP_PATHS.map((path) => [path, values[path]])),
    sets: Object.fromEntries(
      setIds().map((id) => [
        id,
        Object.fromEntries(Object.keys(FIELD_SETS[id]).map((key) => [key, values[`${id}.${key}`]])),
      ]),
    ),
    scenarios: Object.fromEntries(
      presetIds().map((presetId) => [
        presetId,
        Object.fromEntries(
          OPENING_SCENARIOS[presetId].fields.map(({ id }) => [
            id,
            values[scenarioPath(presetId, id)],
          ]),
        ),
      ]),
    ),
  });
}

/** 当前世界线和身份下能填的字段，按表单顺序。 */
export function activeOpeningFields(draft: OpeningDraft): Map<string, OpeningField> {
  const { presetId } = draft;
  const fields = new Map<string, OpeningField>([["presetId", PRESET_FIELD]]);
  if (!isPresetId(presetId)) {
    return fields;
  }
  const { roles, fields: scenario } = OPENING_SCENARIOS[presetId];
  fields.set("roleId", choice("身份", roles));
  const role = roles.find(({ id }) => id === draft.roleId);
  if (role === undefined) {
    return fields;
  }
  const canonRoles = canonRolesOf(presetId).filter(({ stance }) => stance === role.kind);
  if (canonRoles.length > 0) {
    fields.set("canonRoleId", choice("对应的原作人物", canonRoles));
    fields.set("canonRelation", RELATION_FIELD);
  }
  for (const field of scenario) {
    if (field.kinds === undefined || field.kinds.includes(role.kind)) {
      fields.set(scenarioPath(presetId, field.id), field);
    }
  }
  for (const id of [...COMMON_SETS, ...ROLE_SETS[role.kind]]) {
    const set: OpeningFields = FIELD_SETS[id];
    for (const [key, field] of Object.entries(set)) {
      fields.set(`${id}.${key}`, field);
    }
  }
  return fields;
}

/**
 * 助手改表。玩家写过的内容不直接改，只记成建议；取值和适用范围在这里就核对，
 * 因为错误要回给模型重写，而不是等玩家点开始时才报。
 */
export function assistOpening(
  draft: OpeningDraft,
  edits: OpeningValues,
  history: readonly OpeningChange[],
): OpeningRevision {
  const next = settleRole(applyOpeningEdits(draft, edits));
  assertUsable(next, edits);
  const changes = diff(draft, next);
  const mine = playerPaths(draft, history);
  const contested = changes.filter(({ path }) => mine.has(path));
  if (contested.length === 0) {
    return revision(draft, next, changes);
  }
  if (contested.some(({ path }) => SHAPE_PATHS.includes(path))) {
    // 其余改动是照新的世界线或身份写的，玩家没同意之前放不进表里。
    return {
      draft,
      changes: changes
        .filter(({ path }) => SHAPE_PATHS.includes(path) && Object.hasOwn(edits, path))
        .map(propose),
    };
  }
  const kept = applyOpeningEdits(
    next,
    Object.fromEntries(contested.map(({ path, before }) => [path, before])),
  );
  return revision(
    draft,
    kept,
    changes.map((change) => (mine.has(change.path) ? propose(change) : change)),
  );
}

/** 玩家采用一条建议；换世界线可能连带换身份，所以改动可能不止一条。 */
export function acceptOpeningChange(draft: OpeningDraft, change: OpeningChange): OpeningRevision {
  if (change.status !== "proposed") {
    throw new Error("这条建议已经处理过了。");
  }
  const edits = { [change.path]: change.after };
  const next = settleRole(applyOpeningEdits(draft, edits));
  assertUsable(next, edits);
  return { draft: next, changes: diff(draft, next) };
}

/** 玩家撤销一条改动，或不采用一条建议。 */
export function undoOpeningChange(draft: OpeningDraft, change: OpeningChange): OpeningDraft {
  if (change.status === "proposed") {
    return draft;
  }
  if (change.status !== "applied" || !isCurrent(draft, change)) {
    throw new Error("这一项之后又改过，不能再撤销。");
  }
  return settleRole(applyOpeningEdits(draft, { [change.path]: change.before }));
}

/** 仍然是助手写的那个值的字段。 */
export function assistedPaths(draft: OpeningDraft, history: readonly OpeningChange[]): Set<string> {
  const values = openingValues(draft);
  return new Set(
    history
      .filter(({ path, after, status }) => status === "applied" && same(values[path], after))
      .map(({ path }) => path),
  );
}

/** 玩家自己写的字段：不是默认值，也不是助手写的。 */
export function playerPaths(draft: OpeningDraft, history: readonly OpeningChange[]): Set<string> {
  const blank = openingValues(parseOpeningDraft({}));
  const assisted = assistedPaths(draft, history);
  return new Set(
    Object.entries(openingValues(draft))
      .filter(([path, value]) => !same(value, blank[path]) && !assisted.has(path))
      .map(([path]) => path),
  );
}

/** 现在点开始会被拒绝的原因；可以开始时为 undefined。 */
export function openingProblem(draft: OpeningDraft): string | undefined {
  try {
    sealOpeningSheet(draft);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

const PRESET_FIELD = choice(
  "世界线",
  presetIds().map((id) => ({ id, label: presetLabel(getCampaignPreset(id)) })),
);
const RELATION_FIELD = choice(
  "与原作人物的关系",
  CANON_ROLE_RELATIONS.map((id) => ({ id, label: CANON_ROLE_RELATION_LABELS[id] })),
);

function choice(label: string, options: ReadonlyArray<{ id: string; label: string }>): ChoiceField {
  return {
    type: "choice",
    label,
    audience: "public",
    options: Object.fromEntries(options.map((option) => [option.id, option.label])),
  };
}

/** `id（名称）` 列表；两者相同时只写一次。 */
export function choiceList({ options }: Pick<ChoiceField, "options">): string {
  return Object.entries(options)
    .map(([id, label]) => (id === label ? id : `${id}（${label}）`))
    .join("、");
}

function assertUsable(draft: OpeningDraft, edits: OpeningValues): void {
  const active = activeOpeningFields(draft);
  for (const [path, value] of Object.entries(edits)) {
    const field = active.get(path);
    if (field === undefined) {
      throw new Error(
        `当前世界线和身份下没有 ${path}。能填的是：${[...active.keys()].join("、")}。`,
      );
    }
    // 看原本要填的值：不存在的身份已经被 settleRole 换成别的了。
    if (field.type === "choice" && typeof value === "string" && value !== "") {
      if (!Object.hasOwn(field.options, value)) {
        throw new Error(
          `「${field.label}」（${path}）没有「${value}」，可选：${choiceList(field)}。`,
        );
      }
    }
    checkField(field, value);
  }
}

/** 助手不能把能开始的表改成不能开始的，例如把真名写进公开称呼。 */
function revision(
  before: OpeningDraft,
  after: OpeningDraft,
  changes: OpeningChange[],
): OpeningRevision {
  const problem = openingProblem(after);
  if (problem !== undefined && openingProblem(before) === undefined) {
    throw new Error(`这样改之后就不能开始了：${problem}`);
  }
  return { draft: after, changes };
}

/** 换世界线时尽量保留身份：先找同一个，再找要填的内容相同的。 */
function settleRole(draft: OpeningDraft): OpeningDraft {
  const { presetId } = draft;
  if (!isPresetId(presetId)) {
    return draft;
  }
  const { roles } = OPENING_SCENARIOS[presetId];
  const role =
    roles.find(({ id }) => id === draft.roleId) ??
    roles.find(({ kind }) => kind === roleKind(draft.roleId)) ??
    roles[0];
  const canon = canonRolesOf(presetId).find(({ id }) => id === draft.canonRoleId);
  return {
    ...draft,
    roleId: role.id,
    canonRoleId: canon?.stance === role.kind ? canon.id : "",
  };
}

function roleKind(roleId: string): OpeningRoleOption["kind"] | undefined {
  return presetIds()
    .flatMap((id) => OPENING_SCENARIOS[id].roles)
    .find(({ id }) => id === roleId)?.kind;
}

function diff(before: OpeningDraft, after: OpeningDraft): OpeningChange[] {
  const previous = openingValues(before);
  const fieldsBefore = activeOpeningFields(before);
  const fieldsAfter = activeOpeningFields(after);
  return Object.entries(openingValues(after)).flatMap(([path, value]) => {
    const old = previous[path];
    const field = fieldsAfter.get(path) ?? fieldsBefore.get(path);
    if (old === undefined || field === undefined || same(old, value)) {
      return [];
    }
    return [
      {
        path,
        label: field.label,
        before: old,
        after: value,
        // 身份和原作人物的选项随世界线变，旧值要用旧的选项解释。
        beforeText: fieldText(fieldsBefore.get(path) ?? field, old),
        afterText: fieldText(field, value),
        status: "applied" as const,
      },
    ];
  });
}

function propose(change: OpeningChange): OpeningChange {
  return { ...change, status: "proposed" };
}

function isCurrent(draft: OpeningDraft, { path, after }: OpeningChange): boolean {
  return same(openingValues(draft)[path], after);
}

function same(left: FieldValue | undefined, right: FieldValue | undefined): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function scenarioPath(presetId: CampaignPresetId, id: string): string {
  return `scenario.${presetId}.${id}`;
}

function presetIds(): CampaignPresetId[] {
  return Object.keys(CAMPAIGN_PRESETS).filter(isPresetId);
}

function setIds(): FieldSetId[] {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- FIELD_SETS 是只读常量，键就是 FieldSetId；TS 的 Object.keys 只给 string。
  return Object.keys(FIELD_SETS) as FieldSetId[];
}
