import {
  activeOpeningFields,
  assistedPaths,
  choiceList,
  type OpeningChange,
  openingProblem,
  openingValues,
  playerPaths,
} from "../core/campaign/opening-edits.ts";
import {
  COMMON_SETS,
  FIELD_SETS,
  type FieldSetId,
  fieldText,
  type OpeningField,
  type OpeningFields,
  ROLE_SETS,
} from "../core/campaign/opening-fields.ts";
import { type OpeningDraft } from "../core/campaign/opening-sheet.ts";
import { readPromptFile } from "./injection.ts";
import { openingOptions } from "./opening-request.ts";

/** 开局助手的身份、规则和整张表的字段说明；各轮之间不变，便于缓存。 */
export function buildOpeningAssistantPrompt(): string {
  return [readPromptFile("prompts/setup/system.md").trim(), fieldCatalog()].join("\n\n");
}

/** 玩家这句话，连同表单此刻的样子。 */
export function openingAssistantRequest(
  text: string,
  draft: OpeningDraft,
  history: readonly OpeningChange[],
): string {
  return `<form>\n${formState(draft, history)}\n</form>\n\n<player>\n${text}\n</player>`;
}

/** 改表之后回给模型的结果。 */
export function openingEditReport(
  before: OpeningDraft,
  after: OpeningDraft,
  changes: readonly OpeningChange[],
): string {
  if (changes.length === 0) {
    return "没有变化：表里已经是这些内容。";
  }
  const problem = openingProblem(after);
  const reshaped = before.presetId !== after.presetId || before.roleId !== after.roleId;
  const awaitsShape = changes.some(
    ({ path, status }) => status === "proposed" && (path === "presetId" || path === "roleId"),
  );
  return [
    ...changes.map(({ path, afterText, status }) =>
      status === "proposed"
        ? `已向玩家建议：${path} → ${afterText || "清空"}（这是玩家自己写的，等玩家采用）`
        : `已写入：${path} → ${afterText || "清空"}`,
    ),
    ...(awaitsShape ? ["世界线或身份还没换，本次其他改动没有写入；等玩家采用后再填。"] : []),
    ...(reshaped ? [`现在能填：${[...activeOpeningFields(after).keys()].join("、")}`] : []),
    ...(problem === undefined ? [] : [`还不能开始：${problem}`]),
  ].join("\n");
}

function formState(draft: OpeningDraft, history: readonly OpeningChange[]): string {
  const values = openingValues(draft);
  const mine = playerPaths(draft, history);
  const assisted = assistedPaths(draft, history);
  const lines = [...activeOpeningFields(draft)].flatMap(([path, field]) => {
    const value = values[path];
    const text = value === undefined ? "" : fieldText(field, value);
    if (text === "") {
      return [];
    }
    const author = mine.has(path) ? "（玩家写的）" : assisted.has(path) ? "（你写的）" : "";
    return [`- ${path} ${field.label}${author}：${text}`];
  });
  const rejected = history
    .filter(({ status }) => status === "undone")
    .map(({ path, afterText }) => `- ${path}：${afterText || "清空"}`);
  const pending = history
    .filter(({ status }) => status === "proposed")
    .map(({ path, afterText }) => `- ${path}：${afterText || "清空"}`);
  const problem = openingProblem(draft);
  return [
    "已经填了的（没列出的都是空的）：",
    ...lines,
    ...section("玩家撤销或没有采用的：", rejected),
    ...section("等玩家决定的建议：", pending),
    ...(problem === undefined ? [] : ["", `还不能开始：${problem}`]),
  ].join("\n");
}

function section(title: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : ["", title, ...lines];
}

/** 只写可选项和标签；原作人物的来龙去脉不在这里，免得助手说漏嘴。 */
function fieldCatalog(): string {
  const { presets, canonRelations } = openingOptions();
  const worlds = presets.flatMap(({ id, label, startsAt, roles, fields, canonRoles }) => [
    `- ${id}：${label}；默认从 ${startsAt} 开始`,
    `  - roleId：${roles.map((role) => `${role.id}（${role.label}，${role.kind}）`).join("、")}`,
    ...fields.map(
      (field) =>
        `  - scenario.${id}.${field.id}：${field.label}；${choiceList(field)}${
          field.kinds === undefined ? "" : `；仅 ${field.kinds.join("、")}`
        }`,
    ),
    ...(canonRoles.length === 0
      ? []
      : [
          `  - canonRoleId：${canonRoles.map((role) => `${role.id}（${role.label}，${role.kind}）`).join("、")}`,
        ]),
  ]);
  const roleSets = Object.entries(ROLE_SETS).map(([kind, ids]) => `- ${kind}：${ids.join("、")}`);
  const allSets = new Set<FieldSetId>([...COMMON_SETS, ...Object.values(ROLE_SETS).flat()]);
  return [
    "# 表单字段",
    "",
    "## 世界线（presetId）与各自的身份、选项",
    "",
    ...worlds,
    "",
    `选了 canonRoleId 时用 canonRelation 说明关系：${canonRelations.map(({ id, label }) => `${id}（${label}）`).join("、")}。`,
    "",
    "## 哪些组可以填",
    "",
    `- 所有身份：${COMMON_SETS.join("、")}`,
    ...roleSets,
    ...[...allSets].flatMap((id) => {
      const fields: OpeningFields = FIELD_SETS[id];
      return [
        "",
        `## ${id}`,
        "",
        ...Object.entries(fields).map(([key, field]) => `- ${id}.${key}：${describeSpec(field)}`),
      ];
    }),
  ].join("\n");
}

function describeSpec(field: OpeningField): string {
  const parts = [
    field.label,
    ...(field.audience === "gm" ? ["仅 GM 可见"] : []),
    formatOf(field),
    ...(field.hint === undefined ? [] : [field.hint.replace(/。$/u, "")]),
  ];
  return parts.filter((part) => part !== "").join("；");
}

function formatOf(field: OpeningField): string {
  switch (field.type) {
    case "text":
      return field.placeholder ?? "";
    case "lines":
      return "文本，每行一项";
    case "check":
      return "true 或 false";
    case "datetime":
      return "当地时间，写成 2004-02-01T19:30";
    case "rank":
      return "E 到 A 或 EX，可带 + 或 -";
    case "choice":
      return choiceList(field);
    case "rows":
      return `列表，每项 {${Object.entries(field.columns)
        .map(([key, cell]) => {
          const format = formatOf(cell);
          return `${key}: ${cell.label}${cell.required === true ? "，必填" : ""}${format === "" ? "" : `，${format}`}`;
        })
        .join("；")}}`;
    default:
      return field satisfies never;
  }
}
