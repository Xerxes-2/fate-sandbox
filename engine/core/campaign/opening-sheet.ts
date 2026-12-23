import type { ServantSecretNoblePhantasmInput } from "../secrets/secrets.ts";
import type { ActorRole, FateParams, MagecraftCapability, State } from "../state/state.ts";
import type {
  HumanNewGameInput,
  NewGameCampaignInput,
  NewGameInitializationInput,
  ServantNewGameInput,
} from "./new-game-initialization.ts";

import { type Static, type TSchema, Type } from "typebox";
import { Compile } from "typebox/compile";

import {
  CAMPAIGN_PRESETS,
  type CampaignPreset,
  getCampaignPreset,
} from "../../../world-data/campaign-presets.ts";
import {
  FATE_RANK_OR_NONE_SCHEMA,
  FATE_RANK_OR_UNKNOWN_SCHEMA,
  NOBLE_PHANTASM_RANK_SCHEMA,
} from "../actor/actor-schema.ts";
import { isProtagonistGender } from "../actor/protagonist-gender.ts";
import { SERVANT_CLASS_SCHEMA } from "../state/state-enum-schemas.ts";
import { localTimeToIso } from "../utils/date-time.ts";
import { isRecord, parseTypeBoxValue, trimStringsDeep } from "../utils/typebox-validation.ts";
import { CANON_ROLE_RELATIONS, type CanonRoleRelation, canonRolesOf } from "./canon-role.ts";

export const STANCES = {
  local: "本地人",
  master: "御主",
  traveller: "穿越者",
  servant: "从者",
} as const;
export type StanceId = keyof typeof STANCES;

const TEXT = Type.String({ maxLength: 4000 });
const MAX_ROWS = 12;
const rows = <T extends TSchema>(row: T) => Type.Array(row, { maxItems: MAX_ROWS });

/**
 * 开局表。草稿与定稿同一形状，空串表示玩家没写、由 GM 决定。草稿可以填到一半，
 * 所以这里只管形状；取值在 `sealOpeningSheet` 里核对。
 */
const OPENING_SHEET_SCHEMA = Type.Object({
  presetId: TEXT,
  stance: TEXT,
  newcomer: Type.Boolean(),
  /** 当地时间，`YYYY-MM-DDTHH:mm`。 */
  startsAt: TEXT,
  premise: TEXT,
  tone: TEXT,
  canonRoleId: TEXT,
  canonRelation: TEXT,
  name: TEXT,
  gender: TEXT,
  age: TEXT,
  appearance: TEXT,
  outfit: TEXT,
  personality: TEXT,
  background: TEXT,
  secret: TEXT,
  knowledge: TEXT,
  /** 每行一件。 */
  items: TEXT,
  /** 每行一项。 */
  abilities: TEXT,
  /** 御主开局时手背上有没有令咒：`yes` / `no`。 */
  commandSpells: TEXT,
  circuits: TEXT,
  circuitQuality: TEXT,
  affiliation: TEXT,
  disciplines: rows(Type.Object({ name: TEXT, rank: TEXT, notes: TEXT })),
  className: TEXT,
  trueName: TEXT,
  parameters: Type.Object({
    strength: TEXT,
    endurance: TEXT,
    agility: TEXT,
    mana: TEXT,
    luck: TEXT,
    noblePhantasm: TEXT,
  }),
  skills: rows(Type.Object({ name: TEXT, rank: TEXT, summary: TEXT })),
  noblePhantasms: rows(Type.Object({ name: TEXT, rank: TEXT, kind: TEXT, summary: TEXT })),
  people: rows(Type.Object({ name: TEXT, relation: TEXT, wants: TEXT, present: Type.Boolean() })),
  place: TEXT,
  situation: TEXT,
  avoid: TEXT,
  other: TEXT,
});
export type OpeningSheet = Static<typeof OPENING_SHEET_SCHEMA>;

const OPENING_SHEET_VALIDATOR = Compile(OPENING_SHEET_SCHEMA);
const RANK_VALIDATOR = Compile(FATE_RANK_OR_NONE_SCHEMA);
const PARAMETER_VALIDATOR = Compile(FATE_RANK_OR_UNKNOWN_SCHEMA);
const NOBLE_PHANTASM_RANK_VALIDATOR = Compile(NOBLE_PHANTASM_RANK_SCHEMA);
const SERVANT_CLASS_VALIDATOR = Compile(SERVANT_CLASS_SCHEMA);

export function blankOpeningSheet(): OpeningSheet {
  return {
    presetId: CAMPAIGN_PRESETS.fsn_2004_fuyuki.id,
    stance: "local",
    newcomer: false,
    startsAt: "",
    premise: "",
    tone: "",
    canonRoleId: "",
    canonRelation: CANON_ROLE_RELATIONS[0],
    name: "",
    gender: "",
    age: "",
    appearance: "",
    outfit: "",
    personality: "",
    background: "",
    secret: "",
    knowledge: "",
    items: "",
    abilities: "",
    commandSpells: "",
    circuits: "",
    circuitQuality: "",
    affiliation: "",
    disciplines: [],
    className: "",
    trueName: "",
    parameters: blankParameters(),
    skills: [],
    noblePhantasms: [],
    people: [],
    place: "",
    situation: "",
    avoid: "",
    other: "",
  };
}

/** 只核对形状；没给的项目视为没写。 */
export function parseOpeningSheet(value: unknown): OpeningSheet {
  if (!isRecord(value)) {
    throw new Error("开局表必须是对象。");
  }
  return parseTypeBoxValue({ ...blankOpeningSheet(), ...value }, "开局表", OPENING_SHEET_VALIDATOR);
}

/**
 * 核对取值，并清掉与立场无关的项目：表单会留着切换立场之前填的内容。
 * 错误消息直接展示给玩家。
 */
export function sealOpeningSheet(draft: OpeningSheet): OpeningSheet {
  const sheet = parseOpeningSheet(trimStringsDeep(draft));
  const preset = Object.values(CAMPAIGN_PRESETS).find(({ id }) => id === sheet.presetId);
  if (preset === undefined) {
    throw new Error("请选择一条世界线。");
  }
  if (!isStance(sheet.stance)) {
    throw new Error("请选择一个立场。");
  }
  if (sheet.gender !== "" && !isProtagonistGender(sheet.gender)) {
    throw new Error("主角性别只能选女、男，或不填。");
  }
  if (preset.id === CAMPAIGN_PRESETS.custom_worldline.id && sheet.premise === "") {
    throw new Error("自定义世界线需要写明世界设定：时间、地点和背景。");
  }
  if (sheet.startsAt !== "") {
    startInstant(sheet.startsAt, preset);
  }
  const people = sheet.people.filter((person) => !isBlankRow(person));
  if (people.some((person) => person.name === "")) {
    throw new Error("「人物」里有一行没写姓名。");
  }
  const chosen = sealCanonRole({ ...sheet, people }, sheet.stance);
  return sheet.stance === "servant" ? sealServant(chosen) : sealHuman(chosen);
}

/**
 * 把玩家写明的内容盖到 GM 给出的开局上。GM 只负责补玩家没写的部分，抄错、漏抄或
 * 自作主张都不影响结果。
 */
export function applyOpeningSheet(
  input: NewGameInitializationInput,
  sheet: OpeningSheet,
): NewGameInitializationInput {
  if ((sheet.stance === "servant") !== (input.kind === "servant-protagonist")) {
    throw new Error(
      `玩家选的立场是${isStance(sheet.stance) ? STANCES[sheet.stance] : sheet.stance}，kind 应为 ${sheet.stance === "servant" ? "servant-protagonist" : "human-protagonist"}。`,
    );
  }
  const relation = CANON_ROLE_RELATIONS.find((candidate) => candidate === sheet.canonRelation);
  const canonRole =
    sheet.canonRoleId === "" || relation === undefined
      ? input.canonRole
      : { ...input.canonRole, roleId: sheet.canonRoleId, relation };
  const shared = {
    campaign: applyCampaign(input.campaign, sheet),
    ...(canonRole === undefined ? {} : { canonRole }),
  };
  return input.kind === "servant-protagonist"
    ? { ...applyServant(input, sheet), ...shared }
    : { ...applyHuman(input, sheet), ...shared };
}

/**
 * 没有对应 state 字段、但整局都要算数的内容。开局规则在下一轮就会从上下文里消失，
 * 留在幕后账本里 GM 才不会忘。
 */
export function recordOpeningFacts(draft: State, sheet: OpeningSheet): void {
  const facts: Array<[id: string, text: string]> = [
    ["premise", labelled("世界设定", sheet.premise)],
    ["appearance", labelled("主角外貌", sheet.appearance)],
    ["personality", labelled("主角性格", sheet.personality)],
    ["background", sheet.stance === "servant" ? labelled("主角经历", sheet.background) : ""],
    ["knowledge", labelled("开局时主角知道的事", sheet.knowledge)],
    ["secret", labelled("主角不为人知的事", sheet.secret)],
    ...sheet.people.map((person, index): [string, string] => [
      `person-${index + 1}`,
      describePerson(person),
    ]),
  ];
  draft.secrets.campaignSecrets.push(
    ...facts
      .filter(([, text]) => text !== "")
      .map(([id, text]) => ({
        id: `opening-${id}`,
        text,
        relatedActorIds: [draft.public.protagonistActorId],
        revealState: "hidden" as const,
      })),
  );
}

export function describePerson(person: OpeningSheet["people"][number]): string {
  return [
    `人物「${person.name}」${person.present ? "（开场在场）" : ""}`,
    labelled("与主角的关系", person.relation),
    labelled("想要", person.wants),
  ]
    .filter((part) => part !== "")
    .join("；");
}

export function labelled(label: string, text: string): string {
  return text === "" ? "" : `${label}：${text}`;
}

/** 多行文本框里的一行一项。 */
export function sheetLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function sealCanonRole(sheet: OpeningSheet, stance: StanceId): OpeningSheet {
  const available = canonRolesOf(sheet.presetId).filter((role) => role.stance === stance);
  const role = available.find(({ id }) => id === sheet.canonRoleId);
  if (sheet.canonRoleId === "" || (role === undefined && available.length === 0)) {
    return { ...sheet, canonRoleId: "", canonRelation: "" };
  }
  if (role === undefined) {
    throw new Error("这条世界线和立场下没有这位原作人物，请重新选择。");
  }
  if (!isCanonRelation(sheet.canonRelation)) {
    throw new Error("请选择主角与原作人物的关系。");
  }
  // 扮演本人时，真名和性别都由原作决定。
  return sheet.canonRelation === "play"
    ? {
        ...sheet,
        trueName: role.trueName ?? "",
        gender: sheet.gender === "" ? role.gender : sheet.gender,
      }
    : sheet;
}

function sealHuman(sheet: OpeningSheet): OpeningSheet {
  assertRank(sheet.circuitQuality, "魔术回路的质");
  const disciplines = sheet.disciplines.filter((row) => !isBlankRow(row));
  for (const { name, rank } of disciplines) {
    assertNamed(name, "魔术");
    assertRank(rank, `魔术「${name}」的等级`);
  }
  if (!["", "yes", "no"].includes(sheet.commandSpells)) {
    throw new Error("请重新选择开局时有没有令咒。");
  }
  return {
    ...sheet,
    disciplines,
    commandSpells: sheet.stance === "master" ? sheet.commandSpells : "",
    className: "",
    trueName: "",
    parameters: blankParameters(),
    skills: [],
    noblePhantasms: [],
  };
}

function sealServant(sheet: OpeningSheet): OpeningSheet {
  if (sheet.className !== "" && !SERVANT_CLASS_VALIDATOR.Check(sheet.className)) {
    throw new Error("请重新选择职阶。");
  }
  if (sheet.trueName !== "" && sheet.name.includes(sheet.trueName)) {
    throw new Error("公开称呼里写了真名。剧情里还没有人知道真名，请换一个称呼。");
  }
  for (const value of Object.values(sheet.parameters)) {
    if (value !== "" && !PARAMETER_VALIDATOR.Check(value)) {
      throw new Error(`从者参数「${value}」不对，应为 E 到 A、EX，可带 + 或 -。`);
    }
  }
  const skills = sheet.skills.filter((row) => !isBlankRow(row));
  for (const { name, rank } of skills) {
    assertNamed(name, "技能");
    assertRank(rank, `技能「${name}」的等级`);
  }
  const noblePhantasms = sheet.noblePhantasms.filter(({ name, rank, summary }) =>
    Boolean(name + rank + summary),
  );
  for (const { name, rank, summary } of noblePhantasms) {
    assertNamed(name, "宝具");
    if (!NOBLE_PHANTASM_RANK_VALIDATOR.Check(rank)) {
      throw new Error(`宝具「${name}」需要等级，例如 A、B+ 或 E~A++。`);
    }
    if (summary === "") {
      throw new Error(`宝具「${name}」需要写明效果。`);
    }
  }
  return {
    ...sheet,
    skills,
    noblePhantasms,
    commandSpells: "",
    circuits: "",
    circuitQuality: "",
    affiliation: "",
    disciplines: [],
    abilities: "",
  };
}

function applyCampaign(campaign: NewGameCampaignInput, sheet: OpeningSheet): NewGameCampaignInput {
  const preset = getCampaignPreset(sheet.presetId);
  // 结算、渲染和幕后导演都读 premise，这几项要让三方都看到。
  const wishes = [
    labelled("基调", sheet.tone),
    labelled("不要出现", sheet.avoid),
    labelled("其他要求", sheet.other),
  ].filter((text) => text !== "");
  return {
    ...campaign,
    presetId: sheet.presetId,
    ...(wishes.length === 0
      ? {}
      : { premise: [campaign.premise ?? preset.premise, ...wishes].join("\n") }),
    ...(sheet.startsAt === ""
      ? {}
      : {
          startOverride: {
            startedAt: startInstant(sheet.startsAt, preset),
            playerRequest: sheet.startsAt,
          },
        }),
  };
}

type Protagonist = NewGameInitializationInput["protagonist"];

/** 人类与从者共有的部分。 */
function applyProtagonist<T extends Protagonist>(protagonist: T, sheet: OpeningSheet): T {
  const { gender } = sheet;
  const items = sheetLines(sheet.items);
  return {
    ...protagonist,
    ...(sheet.name === "" ? {} : { internalName: sheet.name, renderName: sheet.name }),
    ...(isProtagonistGender(gender) ? { gender } : {}),
    ...(sheet.age === "" ? {} : { apparentAge: sheet.age }),
    ...(sheet.outfit === ""
      ? {}
      : { outfit: { label: protagonist.outfit.label, details: sheet.outfit } }),
    ...(items.length === 0 ? {} : { ordinaryItems: items }),
  };
}

function applyHuman(input: HumanNewGameInput, sheet: OpeningSheet): HumanNewGameInput {
  const protagonist = applyProtagonist(input.protagonist, sheet);
  const abilities = sheetLines(sheet.abilities);
  return {
    ...input,
    protagonist: {
      ...protagonist,
      ...(sheet.background === "" ? {} : { background: sheet.background }),
      ...(abilities.length === 0 ? {} : { abilities }),
      roles: applyCommandSpells(protagonist.roles ?? [], sheet.commandSpells),
      magecraft: applyMagecraft(protagonist.magecraft ?? null, sheet),
    },
  };
}

function applyCommandSpells(roles: ActorRole[], choice: string): ActorRole[] {
  if (choice === "no") {
    return roles.filter((role) => role.kind !== "master");
  }
  return choice === "yes" && !roles.some((role) => role.kind === "master")
    ? [
        ...roles,
        { kind: "master", commandSpells: { total: 3, remaining: 3 }, contractedServantIds: [] },
      ]
    : roles;
}

function applyMagecraft(
  magecraft: MagecraftCapability | null,
  sheet: OpeningSheet,
): MagecraftCapability | null {
  const { circuits, circuitQuality, affiliation, disciplines } = sheet;
  if (circuits + circuitQuality + affiliation === "" && disciplines.length === 0) {
    return magecraft;
  }
  const base = magecraft ?? {
    circuits: { count: "未确认", quality: "none", od: 100, status: "normal", traits: [] },
    disciplines: [],
    affiliation: null,
  };
  return {
    circuits: {
      ...base.circuits,
      ...(circuits === "" ? {} : { count: circuits }),
      ...(RANK_VALIDATOR.Check(circuitQuality) ? { quality: circuitQuality } : {}),
    },
    disciplines:
      disciplines.length === 0
        ? base.disciplines
        : disciplines.map(({ name, rank, notes }) => ({
            name,
            rank: rankOrNone(rank),
            notes: notes === "" ? name : notes,
          })),
    affiliation: affiliation === "" ? base.affiliation : affiliation,
  };
}

function applyServant(input: ServantNewGameInput, sheet: OpeningSheet): ServantNewGameInput {
  const { trueName, className, skills, noblePhantasms } = sheet;
  if (trueName !== "" && JSON.stringify(input.protagonist).includes(trueName)) {
    throw new Error(
      "protagonist 的公开字段里写了真名。真名只属于 hiddenTrueName；请改用职阶名或公开称呼。",
    );
  }
  const protagonist = applyProtagonist(input.protagonist, sheet);
  return {
    ...input,
    protagonist: {
      ...protagonist,
      ...(SERVANT_CLASS_VALIDATOR.Check(className) ? { className } : {}),
      ...applyParameters(protagonist.parameters, sheet.parameters),
      ...(skills.length === 0
        ? {}
        : {
            personalSkills: skills.map(({ name, rank, summary }) => ({
              name,
              rank: rankOrNone(rank),
              summary: summary === "" ? name : summary,
            })),
          }),
    },
    ...(trueName === ""
      ? {}
      : {
          hiddenTrueName: {
            value: trueName,
            revealConditions: input.hiddenTrueName?.revealConditions ?? [trueName],
          },
        }),
    ...(noblePhantasms.length === 0
      ? {}
      : { hiddenNoblePhantasms: noblePhantasms.flatMap(hiddenNoblePhantasm) }),
  };
}

function hiddenNoblePhantasm({
  name,
  rank,
  kind,
  summary,
}: OpeningSheet["noblePhantasms"][number]): ServantSecretNoblePhantasmInput[] {
  return NOBLE_PHANTASM_RANK_VALIDATOR.Check(rank)
    ? [
        {
          value: { name, rank, kind: kind === "" ? "宝具" : kind, status: "hidden", summary },
          revealConditions: [name],
        },
      ]
    : [];
}

function applyParameters(
  base: FateParams | undefined,
  chosen: OpeningSheet["parameters"],
): { parameters?: FateParams } {
  if (Object.values(chosen).every((value) => value === "")) {
    return {};
  }
  const pick = (key: keyof FateParams): FateParams[keyof FateParams] => {
    const value = chosen[key];
    return PARAMETER_VALIDATOR.Check(value) ? value : (base?.[key] ?? "unknown");
  };
  return {
    parameters: {
      strength: pick("strength"),
      endurance: pick("endurance"),
      agility: pick("agility"),
      mana: pick("mana"),
      luck: pick("luck"),
      noblePhantasm: pick("noblePhantasm"),
    },
  };
}

function startInstant(local: string, preset: CampaignPreset): string {
  return localTimeToIso(local, preset.timezone, "开局时间");
}

function rankOrNone(rank: string): Static<typeof FATE_RANK_OR_NONE_SCHEMA> {
  return RANK_VALIDATOR.Check(rank) ? rank : "none";
}

function assertRank(rank: string, label: string): void {
  if (rank !== "" && !RANK_VALIDATOR.Check(rank)) {
    throw new Error(`${label}「${rank}」不对，应为 E 到 A、EX，可带 + 或 -。`);
  }
}

function assertNamed(name: string, label: string): void {
  if (name === "") {
    throw new Error(`「${label}」里有一行没写名称。`);
  }
}

function isBlankRow(row: Record<string, string | boolean>): boolean {
  return Object.values(row).every((value) => value === "" || typeof value === "boolean");
}

function blankParameters(): OpeningSheet["parameters"] {
  return { strength: "", endurance: "", agility: "", mana: "", luck: "", noblePhantasm: "" };
}

export function isStance(value: string): value is StanceId {
  return Object.hasOwn(STANCES, value);
}

function isCanonRelation(value: string): value is CanonRoleRelation {
  return CANON_ROLE_RELATIONS.some((relation) => relation === value);
}
