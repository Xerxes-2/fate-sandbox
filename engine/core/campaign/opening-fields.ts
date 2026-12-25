import { type Static, Type } from "typebox";
import { Compile } from "typebox/compile";

import {
  FATE_RANK_OR_NONE_SCHEMA,
  FATE_RANK_OR_UNKNOWN_SCHEMA,
  NOBLE_PHANTASM_RANK_SCHEMA,
} from "../actor/actor-schema.ts";
import { SERVANT_CLASSES } from "../state/state-enum-schemas.ts";
import { DEFAULT_TIME_ZONE, localTimeToIso } from "../utils/date-time.ts";
import { isRecord } from "../utils/typebox-validation.ts";
import { CANON_ROLE_RELATION_LABELS } from "./canon-role.ts";

const MAX_TEXT = 4000;
const MAX_ROWS = 12;

interface FieldBase {
  label: string;
  /** `gm` 的内容只进 GM 材料；玩家输入会被渲染器读到。 */
  audience: "public" | "gm";
  /** 没有对应的 state 字段：记进幕后账本，否则开局规则离开上下文后 GM 就忘了。 */
  keep?: true;
  required?: true;
  hint?: string;
  placeholder?: string;
  size?: "half" | "small";
}
export type ChoiceField = FieldBase & { type: "choice"; options: Readonly<Record<string, string>> };
type CellField =
  /** `suggest`：输入时列出当前世界线和身份下资料齐全的原作人物。 */
  | (FieldBase & { type: "text"; long?: true; suggest?: "canon-roles" })
  | (FieldBase & { type: "rank"; scale: RankScale })
  | (FieldBase & { type: "check" })
  | ChoiceField;
type Columns = Readonly<Record<string, CellField>>;
export type OpeningField =
  | CellField
  /** 每行一项。 */
  | (FieldBase & { type: "lines" })
  /** 当地时间，`YYYY-MM-DDTHH:mm`。 */
  | (FieldBase & { type: "datetime" })
  | (FieldBase & { type: "rows"; noun: string; columns: Columns });
export type OpeningFields = Readonly<Record<string, OpeningField>>;

export type FieldRow = Record<string, string | boolean>;
export type FieldValue = string | boolean | FieldRow[];
/** 字段声明对应的取值；空串表示玩家没写。 */
type ValuesOf<F extends OpeningFields> = {
  -readonly [K in keyof F]: F[K] extends { type: "rows"; columns: infer C extends Columns }
    ? Array<ValuesOf<C>>
    : F[K] extends { type: "check" }
      ? boolean
      : string;
};

const RANK_VALIDATORS = {
  fate: Compile(FATE_RANK_OR_NONE_SCHEMA),
  parameter: Compile(FATE_RANK_OR_UNKNOWN_SCHEMA),
  noblePhantasm: Compile(NOBLE_PHANTASM_RANK_SCHEMA),
} as const;
type RankScale = keyof typeof RANK_VALIDATORS;

const NAME = { type: "text", label: "名称", audience: "public", required: true } as const;
const RANK = {
  type: "rank",
  scale: "fate",
  label: "等级",
  audience: "public",
  placeholder: "E～A、EX",
} as const;
const EFFECT = { type: "text", long: true, label: "效果", audience: "public" } as const;
const PARAMETER = {
  type: "rank",
  scale: "parameter",
  audience: "gm",
  placeholder: "E～A",
  size: "small",
} as const;
const CLASS_OPTIONS: Readonly<Record<string, string>> = Object.fromEntries(
  SERVANT_CLASSES.map((name) => [name, name === "Custom" ? "其他" : name]),
);

/**
 * 开局表的全部字段，唯一的声明处：取值类型、校验、网页控件和给 GM 的材料都由它得出。
 * 与剧本绑定的选项在 `world-data/opening-scenarios.ts`。
 */
export const FIELD_SETS = {
  world: {
    startsAt: { type: "datetime", label: "开局时间", audience: "public" },
    premise: {
      type: "text",
      long: true,
      label: "世界设定",
      audience: "gm",
      keep: true,
      hint: "与原作不同的地方。选了自定义世界线，就在这里写清时间、地点和背景。",
      placeholder: "例如：凛没有参战；教会已经换了监督者",
    },
    tone: {
      type: "text",
      label: "基调",
      audience: "public",
      placeholder: "例如：轻松日常、残酷、悬疑",
    },
    newcomer: {
      type: "check",
      label: "新手模式",
      audience: "public",
      hint: "不熟悉 Fate 时勾选，遇到术语会顺便解释。",
    },
  },
  canon: {
    person: {
      type: "text",
      label: "对应的原作人物",
      audience: "gm",
      suggest: "canon-roles",
      placeholder: "例如：远坂凛、远野志贵",
      hint: "想扮演或顶替谁，写名字就行；留空就是原创角色。在 Fate/stay night 里当御主或从者又留空时，GM 会挑一个牵动最小的参战位置，原来的人还在。",
    },
    relation: {
      type: "choice",
      label: "与这个人的关系",
      audience: "gm",
      options: CANON_ROLE_RELATION_LABELS,
      hint: "代替：这个世界没有原来那个人，别人照旧会找上你。只占位置：原来那个人还在，只是没能参战；只有御主和从者能选。不选就当是本人。",
    },
    ties: {
      type: "rows",
      label: "牵着这个人的事",
      noun: "牵连",
      audience: "gm",
      hint: "原作里谁会因为什么找上来。可以让助手查了替你写；没写到的由 GM 补。",
      columns: {
        text: {
          type: "text",
          long: true,
          label: "原作里的事",
          audience: "gm",
          required: true,
          placeholder: "例如：父亲死后由言峰绮礼监护",
        },
        fate: {
          type: "text",
          long: true,
          label: "这一局里怎样",
          audience: "gm",
          placeholder: "留空由 GM 决定；本人照旧",
        },
      },
    },
  },
  protagonist: {
    name: { type: "text", label: "姓名或称呼", audience: "public", size: "half" },
    age: {
      type: "text",
      label: "年龄",
      audience: "public",
      size: "half",
      placeholder: "例如：高二、看着二十出头",
    },
    gender: {
      type: "choice",
      label: "性别",
      audience: "public",
      options: { 女: "女", 男: "男" },
      hint: "不选时，正文会避开「他」和「她」。",
    },
    appearance: { type: "text", long: true, label: "外貌", audience: "public", keep: true },
    outfit: { type: "text", label: "衣着", audience: "public" },
    personality: { type: "text", long: true, label: "性格", audience: "public", keep: true },
    secret: {
      type: "text",
      long: true,
      label: "不为人知的事",
      audience: "gm",
      keep: true,
      hint: "正文不会直接说破。你的角色自己知不知道，也写在这里。",
    },
    items: { type: "lines", label: "随身物品", audience: "public", hint: "每行一件。" },
  },
  human: {
    background: {
      type: "text",
      long: true,
      label: "背景",
      audience: "public",
      placeholder: "出身、经历、和谁有过往",
    },
    abilities: {
      type: "lines",
      label: "特长与能力",
      audience: "public",
      hint: "每行一项，不限超常的本事。",
    },
  },
  magecraft: {
    circuits: {
      type: "text",
      label: "魔术回路",
      audience: "public",
      size: "half",
      placeholder: "例如：二十七条",
    },
    circuitQuality: { ...RANK, label: "回路的质", size: "half" },
    affiliation: {
      type: "text",
      label: "所属",
      audience: "public",
      placeholder: "例如：时钟塔、圣堂教会",
    },
    disciplines: {
      type: "rows",
      label: "会用的魔术",
      noun: "魔术",
      audience: "public",
      columns: { name: NAME, rank: RANK, notes: { ...EFFECT, label: "说明" } },
    },
  },
  master: {
    commandSpells: {
      type: "choice",
      label: "令咒",
      audience: "gm",
      size: "half",
      options: { yes: "开局就有", no: "开局还没有" },
    },
    summoned: {
      type: "choice",
      label: "召唤",
      audience: "gm",
      keep: true,
      size: "half",
      options: { yes: "开局时已经召唤", no: "开局时还没召唤" },
    },
    partnerClass: {
      type: "choice",
      label: "从者的职阶",
      audience: "gm",
      keep: true,
      size: "half",
      options: CLASS_OPTIONS,
    },
    partnerTrueName: {
      type: "text",
      label: "从者的真名",
      audience: "gm",
      keep: true,
      size: "half",
    },
    partnerNotes: {
      type: "text",
      long: true,
      label: "从者是怎样的人",
      audience: "gm",
      keep: true,
      placeholder: "外貌、性格、想向圣杯要什么",
    },
  },
  gift: {
    nature: {
      type: "text",
      long: true,
      label: "体质与来历",
      audience: "gm",
      keep: true,
      placeholder: "例如：濒死之后看得见死线；有鬼种血脉，情绪激动时会反转",
    },
    powers: {
      type: "rows",
      label: "异能",
      noun: "异能",
      audience: "public",
      columns: { name: NAME, effect: EFFECT, cost: { ...EFFECT, label: "代价或限制" } },
    },
  },
  kaleido: {
    staff: {
      type: "text",
      label: "魔术礼装",
      audience: "public",
      placeholder: "例如：一根话很多的魔法杖",
    },
    cards: {
      type: "rows",
      label: "持有的职阶卡",
      noun: "职阶卡",
      audience: "gm",
      keep: true,
      columns: {
        className: {
          type: "choice",
          label: "职阶",
          audience: "gm",
          required: true,
          options: CLASS_OPTIONS,
        },
        spirit: { type: "text", label: "对应的英灵", audience: "gm" },
        effect: { ...EFFECT, label: "用起来怎样" },
      },
    },
  },
  servant: {
    className: { type: "choice", label: "职阶", audience: "public", options: CLASS_OPTIONS },
    trueName: {
      type: "text",
      label: "真名",
      audience: "gm",
      hint: "剧情里没有人知道，正文也不会写出来；正文用的是下面的称呼。",
    },
    legend: {
      type: "text",
      long: true,
      label: "生前经历",
      audience: "gm",
      keep: true,
    },
  },
  contract: {
    contract: {
      type: "choice",
      label: "契约",
      audience: "gm",
      keep: true,
      options: { contracted: "有御主", masterless: "没有御主" },
    },
    masterStyle: {
      type: "choice",
      label: "御主的作风",
      audience: "gm",
      keep: true,
      options: {
        commands: "说一不二",
        consults: "会听意见，但自己拿主意",
        relies: "常让从者拿主意",
        distant: "不太管从者",
      },
      hint: "在场时由御主决定去哪、打谁、和谁结盟；怎么打、听不听从由你决定。",
    },
    masterNotes: {
      type: "text",
      long: true,
      label: "御主是怎样的人",
      audience: "gm",
      keep: true,
    },
  },
  spirit: {
    skills: {
      type: "rows",
      label: "技能",
      noun: "技能",
      audience: "gm",
      columns: { name: NAME, rank: RANK, summary: EFFECT },
    },
    noblePhantasms: {
      type: "rows",
      label: "宝具",
      noun: "宝具",
      audience: "gm",
      hint: "在剧情里揭晓之前，正文不会写出来。",
      columns: {
        name: NAME,
        rank: { ...RANK, scale: "noblePhantasm", required: true },
        kind: {
          type: "text",
          label: "种类",
          audience: "gm",
          placeholder: "对人、对军、对城……",
        },
        summary: { ...EFFECT, required: true },
      },
    },
  },
  parameters: {
    strength: { ...PARAMETER, label: "筋力" },
    endurance: { ...PARAMETER, label: "耐久" },
    agility: { ...PARAMETER, label: "敏捷" },
    mana: { ...PARAMETER, label: "魔力" },
    luck: { ...PARAMETER, label: "幸运" },
    noblePhantasm: { ...PARAMETER, label: "宝具" },
  },
  people: {
    people: {
      type: "rows",
      label: "希望登场的人",
      noun: "人物",
      audience: "gm",
      keep: true,
      hint: "原作的或自己想的都行。",
      columns: {
        name: { ...NAME, label: "姓名" },
        relation: { type: "text", label: "与主角的关系", audience: "gm" },
        wants: { type: "text", long: true, label: "想要什么", audience: "gm" },
        present: { type: "check", label: "开场在场", audience: "gm" },
      },
    },
  },
  scene: {
    place: { type: "text", label: "开场地点", audience: "public" },
    situation: { type: "text", long: true, label: "开场情形", audience: "public" },
    knowledge: {
      type: "text",
      long: true,
      label: "开局时主角知道的事",
      audience: "gm",
      keep: true,
      placeholder: "例如：只听说过魔术，不知道圣杯战争",
    },
    avoid: {
      type: "text",
      long: true,
      label: "不要出现",
      audience: "public",
      hint: "整局有效。",
    },
    other: {
      type: "text",
      long: true,
      label: "其他要求",
      audience: "public",
      hint: "整局有效。放不进上面的都写在这里。",
      placeholder: "例如：节奏慢一点；别让凛太早原谅我",
    },
  },
} as const satisfies Readonly<Record<string, OpeningFields>>;

export type FieldSetId = keyof typeof FIELD_SETS;
export type FieldSetValues = { [K in FieldSetId]: ValuesOf<(typeof FIELD_SETS)[K]> };

/** 每个剧本、每种身份都要填的部分。 */
export const COMMON_SETS = [
  "world",
  "canon",
  "protagonist",
  "people",
  "scene",
] as const satisfies readonly FieldSetId[];

/** 各类身份在共同部分之外要填的部分。 */
export const ROLE_SETS = {
  ordinary: ["human"],
  magus: ["human", "magecraft"],
  master: ["human", "master", "magecraft"],
  gifted: ["human", "gift"],
  kaleido: ["human", "kaleido"],
  servant: ["servant", "contract", "spirit", "parameters"],
} as const satisfies Readonly<Record<string, readonly FieldSetId[]>>;
export type RoleKind = keyof typeof ROLE_SETS;

/**
 * 表单的分组与顺序；`open` 的默认展开。主角本人的内容都在「主角」里，
 * 契约的另一方单独成组，免得分不清写的是谁。
 */
export const OPENING_SECTIONS: ReadonlyArray<{
  title: string;
  open: boolean;
  sets: readonly FieldSetId[];
}> = [
  { title: "世界", open: true, sets: ["world"] },
  { title: "原作人物", open: true, sets: ["canon"] },
  { title: "主角", open: true, sets: ["servant", "protagonist", "human"] },
  { title: "主角的技能、宝具与参数", open: true, sets: ["spirit", "parameters"] },
  { title: "你的御主", open: true, sets: ["contract"] },
  { title: "令咒与你的从者", open: true, sets: ["master"] },
  { title: "主角的魔术", open: true, sets: ["magecraft"] },
  { title: "主角的异能", open: true, sets: ["gift"] },
  { title: "礼装与职阶卡", open: true, sets: ["kaleido"] },
  { title: "人物", open: false, sets: ["people"] },
  { title: "开场与要求", open: false, sets: ["scene"] },
];

/** 只核对形状；没给的字段视为没写，未声明的字段丢弃。 */
export function parseFieldSet<K extends FieldSetId>(id: K, value: unknown): FieldSetValues[K] {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- parseFields 按同一份声明逐字段产出，TS 无法把循环的结果对应回映射类型。
  return parseFields(FIELD_SETS[id], value) as FieldSetValues[K];
}

/** 核对取值并去掉空行。错误消息直接展示给玩家。 */
export function sealFieldSet<K extends FieldSetId>(
  id: K,
  values: FieldSetValues[K],
): FieldSetValues[K] {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 同 parseFieldSet。
  return sealFields(FIELD_SETS[id], values, "") as FieldSetValues[K];
}

/** 写成「名称：内容」；列表每行一条。没写的字段不出现。 */
export function describeField(field: OpeningField, value: FieldValue | undefined): string[] {
  if (Array.isArray(value)) {
    return field.type === "rows" ? value.map((row) => describeRow(field, row)) : [];
  }
  if (value === undefined || value === "" || value === false) {
    return [];
  }
  return [`${field.label}：${describeValue(field, value)}`];
}

/** 只写内容、不带字段名；没写时为空串。 */
export function fieldText(field: OpeningField, value: FieldValue): string {
  if (Array.isArray(value)) {
    return describeField(field, value).join("\n");
  }
  return value === "" || value === false ? "" : describeValue(field, value);
}

/** 核对单个字段的取值；错误消息直接展示给玩家。 */
export function checkField(field: OpeningField, value: FieldValue): void {
  sealValue(field, value, "");
}

/** 多行文本框里的一行一项。 */
export function sheetLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

export function rankOf(rank: string): Static<typeof FATE_RANK_OR_NONE_SCHEMA> | undefined {
  return RANK_VALIDATORS.fate.Check(rank) ? rank : undefined;
}

export function parameterOf(rank: string): Static<typeof FATE_RANK_OR_UNKNOWN_SCHEMA> | undefined {
  return RANK_VALIDATORS.parameter.Check(rank) ? rank : undefined;
}

export function noblePhantasmRankOf(
  rank: string,
): Static<typeof NOBLE_PHANTASM_RANK_SCHEMA> | undefined {
  return RANK_VALIDATORS.noblePhantasm.Check(rank) ? rank : undefined;
}

/** 日期控件只接受这一种写法，别的写法会显示成空白。 */
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u;
const TEXT_VALIDATOR = Compile(Type.String({ maxLength: MAX_TEXT }));

function parseFields(fields: OpeningFields, value: unknown): Record<string, FieldValue> {
  const source = value === undefined ? {} : value;
  if (!isRecord(source)) {
    throw new Error("开局表的每一组都必须是对象。");
  }
  return Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [key, parseField(key, field, source[key])]),
  );
}

function parseField(key: string, field: OpeningField, value: unknown): FieldValue {
  if (field.type !== "rows") {
    return parseCell(key, field, value);
  }
  const rows = value ?? [];
  if (!Array.isArray(rows) || rows.length > MAX_ROWS) {
    throw new Error(`「${field.label}」（${key}）应为列表，最多 ${MAX_ROWS} 项。`);
  }
  return rows.map((row: unknown) => {
    if (!isRecord(row)) {
      throw new Error(`「${field.label}」（${key}）的每一项都必须是对象。`);
    }
    return Object.fromEntries(
      Object.entries(field.columns).map(([column, cell]) => [
        column,
        parseCell(`${key}.${column}`, cell, row[column]),
      ]),
    );
  });
}

function parseCell(key: string, field: OpeningField, value: unknown): string | boolean {
  if (field.type === "check") {
    const checked = value ?? false;
    if (typeof checked !== "boolean") {
      throw new Error(`「${field.label}」（${key}）应为布尔值。`);
    }
    return checked;
  }
  const text = value ?? "";
  if (!TEXT_VALIDATOR.Check(text)) {
    throw new Error(`「${field.label}」（${key}）应为文本，最多 ${MAX_TEXT} 字。`);
  }
  return text;
}

function sealFields(
  fields: OpeningFields,
  values: Readonly<Record<string, FieldValue>>,
  within: string,
): Record<string, FieldValue> {
  return Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [key, sealValue(field, values[key], within)]),
  );
}

function sealValue(field: OpeningField, value: FieldValue | undefined, within: string): FieldValue {
  if (field.type === "rows") {
    const rows = Array.isArray(value) ? value : [];
    return rows
      .filter((row) => !isBlankRow(row))
      .map((row) => sealRow(field.noun, field.columns, row));
  }
  if (typeof value === "boolean") {
    return value;
  }
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "") {
    if (field.required === true) {
      throw new Error(`${within}没写${field.label}。`);
    }
    return "";
  }
  if (field.type === "choice" && !Object.hasOwn(field.options, text)) {
    throw new Error(`${within}请重新选择「${field.label}」。`);
  }
  if (field.type === "datetime") {
    if (!LOCAL_TIME.test(text)) {
      throw new Error(`「${field.label}」应写成 2004-02-01T19:30 这样的格式。`);
    }
    // 时区不影响日期本身是否存在。
    localTimeToIso(text, DEFAULT_TIME_ZONE, field.label);
  }
  if (field.type === "rank" && !RANK_VALIDATORS[field.scale].Check(text)) {
    throw new Error(
      `${within}「${field.label}」填的「${text}」不对，应为 E 到 A、EX，可带 + 或 -。`,
    );
  }
  return text;
}

function sealRow(noun: string, columns: Columns, row: FieldRow): FieldRow {
  const name = typeof row["name"] === "string" ? row["name"].trim() : "";
  const within = name === "" ? `「${noun}」里有一项` : `${noun}「${name}」`;
  return Object.fromEntries(
    Object.entries(columns).map(([key, field]) => {
      const sealed = sealValue(field, row[key], within);
      return [key, Array.isArray(sealed) ? "" : sealed];
    }),
  );
}

function describeRow(field: OpeningField & { type: "rows" }, row: FieldRow): string {
  const [first, ...rest] = Object.entries(field.columns).map(([key, cell]) => {
    const value = row[key];
    return value === undefined || value === "" || value === false
      ? undefined
      : { cell, text: describeValue(cell, value) };
  });
  return [
    `${field.noun}「${first?.text ?? ""}」`,
    ...rest
      .filter((part) => part !== undefined)
      .map(({ cell, text }) => (cell.type === "check" ? cell.label : `${cell.label}：${text}`)),
  ].join("；");
}

function describeValue(field: OpeningField, value: string | boolean): string {
  if (typeof value === "boolean") {
    return "开";
  }
  switch (field.type) {
    case "choice":
      return field.options[value] ?? value;
    case "lines":
      return sheetLines(value).join("、");
    case "datetime":
      return value.replace("T", " ");
    default:
      return value;
  }
}

function isBlankRow(row: FieldRow): boolean {
  return Object.values(row).every((value) => typeof value === "boolean" || value.trim() === "");
}
