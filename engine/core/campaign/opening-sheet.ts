import type {
  ActorRole,
  FateParams,
  MagecraftCapability,
  NoblePhantasm,
  State,
} from "../state/state.ts";
import type {
  HumanNewGameInput,
  NewGameCampaignInput,
  NewGameInitializationInput,
  ServantNewGameInput,
} from "./new-game-initialization.ts";

import { Compile } from "typebox/compile";

import {
  CAMPAIGN_PRESETS,
  type CampaignPreset,
  type CampaignPresetId,
  getCampaignPreset,
} from "../../../world-data/campaign-presets.ts";
import {
  OPENING_SCENARIOS,
  type OpeningRoleOption,
  type ScenarioField,
} from "../../../world-data/opening-scenarios.ts";
import { isProtagonistGender } from "../actor/protagonist-gender.ts";
import { pushFact } from "../secrets/secret-facts.ts";
import { SERVANT_CLASS_SCHEMA } from "../state/state-enum-schemas.ts";
import { localTimeToIso } from "../utils/date-time.ts";
import { isRecord } from "../utils/typebox-validation.ts";
import {
  CANON_ROLE_RELATIONS,
  type CanonPlacement,
  canonRoleName,
  matchCanonRole,
} from "./canon-role.ts";
import {
  COMMON_SETS,
  describeField,
  FIELD_SETS,
  type FieldSetId,
  type FieldSetValues,
  noblePhantasmRankOf,
  type OpeningField,
  type OpeningFields,
  parameterOf,
  parseFieldSet,
  rankOf,
  ROLE_SETS,
  type RoleKind,
  sealFieldSet,
  sheetLines,
} from "./opening-fields.ts";

/**
 * 填到一半的开局表。切换剧本或身份时不丢已写的内容，所以每一组都留着，
 * 哪些算数到 `sealOpeningSheet` 才决定。
 */
export interface OpeningDraft {
  presetId: string;
  roleId: string;
  sets: FieldSetValues;
  /** 各剧本的专属选项，按 preset 分开存。 */
  scenarios: Record<string, Record<string, string>>;
}

/** 主角的身份：按 `kind` 只带这种身份用得上的部分。 */
export type OpeningRole = {
  [K in RoleKind]: { kind: K; id: string; label: string } & Pick<
    FieldSetValues,
    (typeof ROLE_SETS)[K][number]
  >;
}[RoleKind];
type ServantRole = Extract<OpeningRole, { kind: "servant" }>;
type HumanRole = Exclude<OpeningRole, { kind: "servant" }>;

/** 核对过的开局表。空串表示玩家没写、由 GM 决定。 */
export interface OpeningSheet {
  presetId: CampaignPresetId;
  common: Pick<FieldSetValues, (typeof COMMON_SETS)[number]>;
  role: OpeningRole;
  scenario: Array<{ field: ScenarioField; value: string }>;
  canonRole: CanonPlacement | null;
}

/** 玩家写了的一项。 */
export interface OpeningEntry {
  key: string;
  field: OpeningField;
  lines: string[];
}

const SERVANT_CLASS_VALIDATOR = Compile(SERVANT_CLASS_SCHEMA);

/** 只核对形状；没给的项目视为没写。 */
export function parseOpeningDraft(value: unknown): OpeningDraft {
  if (!isRecord(value)) {
    throw new Error("开局表必须是对象。");
  }
  const sets = value["sets"] ?? {};
  if (!isRecord(sets)) {
    throw new Error("开局表的 sets 必须是对象。");
  }
  const parse = <K extends FieldSetId>(id: K): FieldSetValues[K] => parseFieldSet(id, sets[id]);
  return {
    presetId: textOf(value, "presetId", CAMPAIGN_PRESETS.fsn_2004_fuyuki.id),
    roleId: textOf(value, "roleId", OPENING_SCENARIOS.fsn_2004_fuyuki.roles[0].id),
    sets: {
      world: parse("world"),
      canon: parse("canon"),
      protagonist: parse("protagonist"),
      human: parse("human"),
      magecraft: parse("magecraft"),
      master: parse("master"),
      gift: parse("gift"),
      kaleido: parse("kaleido"),
      servant: parse("servant"),
      contract: parse("contract"),
      spirit: parse("spirit"),
      parameters: parse("parameters"),
      people: parse("people"),
      scene: parse("scene"),
    },
    scenarios: parseScenarios(value["scenarios"] ?? {}),
  };
}

/** 核对取值，只留下当前剧本和身份用得上的部分。错误消息直接展示给玩家。 */
export function sealOpeningSheet(draft: OpeningDraft): OpeningSheet {
  const { presetId } = draft;
  if (!isPresetId(presetId)) {
    throw new Error("请选择一条世界线。");
  }
  const option = OPENING_SCENARIOS[presetId].roles.find(({ id }) => id === draft.roleId);
  if (option === undefined) {
    throw new Error("这条世界线里没有这种身份，请重新选择。");
  }
  const seal = <K extends FieldSetId>(id: K): FieldSetValues[K] => sealFieldSet(id, draft.sets[id]);
  const common = {
    world: seal("world"),
    canon: seal("canon"),
    protagonist: withDefaultName(seal("protagonist"), option, draft.sets.canon),
    people: seal("people"),
    scene: seal("scene"),
  };
  if (presetId === CAMPAIGN_PRESETS.custom_worldline.id && common.world.premise === "") {
    throw new Error("自定义世界线需要写明世界设定：时间、地点和背景。");
  }
  const sheet = withCanonRole({
    presetId,
    common,
    role: sealRole(option, seal),
    scenario: sealScenario(presetId, option.kind, draft.scenarios[presetId] ?? {}),
    canonRole: null,
  });
  if (sheet.role.kind === "servant") {
    const { trueName } = sheet.role.servant;
    if (trueName !== "" && sheet.common.protagonist.name.includes(trueName)) {
      throw new Error("公开称呼里写了真名。剧情里还没有人知道真名，请换一个称呼。");
    }
  }
  return sheet;
}

/** 玩家写了的全部内容，按表单顺序。 */
export function openingEntries(sheet: OpeningSheet): OpeningEntry[] {
  const values: Partial<FieldSetValues> = { ...sheet.common, ...sheet.role };
  const ids: FieldSetId[] = [
    "world",
    "protagonist",
    ...ROLE_SETS[sheet.role.kind],
    "people",
    "scene",
  ];
  return [
    ...sheet.scenario.map(({ field, value }) => ({
      key: `scenario-${field.id}`,
      field,
      lines: describeField(field, value),
    })),
    ...ids.flatMap((id) => {
      const fields: OpeningFields = FIELD_SETS[id];
      const set: Readonly<Record<string, OpeningFieldValue>> = values[id] ?? {};
      return Object.entries(fields).map(([key, field]) => ({
        key,
        field,
        lines: describeField(field, set[key]),
      }));
    }),
  ].filter(({ lines }) => lines.length > 0);
}

type OpeningFieldValue = Parameters<typeof describeField>[1];

/**
 * 把玩家写明的内容盖到 GM 给出的开局上。GM 只负责补玩家没写的部分，抄错、漏抄或
 * 自作主张都不影响结果。
 */
export function applyOpeningSheet(
  input: NewGameInitializationInput,
  sheet: OpeningSheet,
): NewGameInitializationInput {
  const { role } = sheet;
  const shared = {
    campaign: applyCampaign(input.campaign, sheet),
    ...(sheet.canonRole === null ? {} : { canonPlacement: sheet.canonRole }),
  };
  if (role.kind === "servant") {
    if (input.kind !== "servant-protagonist") {
      throw new Error(kindMismatch(role, "servant-protagonist"));
    }
    return hideOwnIdentity({ ...applyServant(input, sheet, role), ...shared });
  }
  if (input.kind !== "human-protagonist") {
    throw new Error(kindMismatch(role, "human-protagonist"));
  }
  return { ...applyHuman(input, sheet, role), ...shared };
}

/**
 * 玩家和 GM 都可能在称呼、基调、技能说明里顺手写出真名或宝具名。这些字段会公开，也会交给
 * 渲染器；在这里换成职阶名和泛称，不为玩家自己写的字拒绝开局。
 */
function hideOwnIdentity(input: ServantNewGameInput): ServantNewGameInput {
  const { campaign, protagonist, master, presence, knownFacts, hiddenTrueName, reason } = input;
  const { internalName, ...shown } = protagonist;
  const covers = [
    ...(input.hiddenNoblePhantasms ?? []).map(({ name }) => ({ name, cover: "宝具" })),
    ...(hiddenTrueName === undefined
      ? []
      : [hiddenTrueName.name, ...(hiddenTrueName.aliases ?? [])].map((name) => ({
          name,
          cover: protagonist.className,
        }))),
  ].filter(({ name }) => name.length > 1);
  const hide = <T>(value: T): T => {
    const json = covers.reduce(
      (text, { name, cover }) => text.replaceAll(JSON.stringify(name).slice(1, -1), cover),
      JSON.stringify(value),
    );
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 只替换了字符串内容，形状不变；写入 state 时还会校验。
    return JSON.parse(json) as T;
  };
  return {
    ...input,
    campaign: hide(campaign),
    reason: hide(reason),
    protagonist: { ...hide(shown), internalName },
    ...(master === undefined ? {} : { master: hide(master) }),
    ...(presence === undefined ? {} : { presence: hide(presence) }),
    ...(knownFacts === undefined ? {} : { knownFacts: hide(knownFacts) }),
  };
}

/** 没有对应 state 字段、但整局都要算数的内容，写进幕后账本。 */
export function recordOpeningFacts(draft: State, sheet: OpeningSheet): void {
  const facts = [
    { id: "role", text: `主角的身份：${sheet.role.label}` },
    ...openingEntries(sheet)
      .filter(({ key, field }) => field.keep === true || key.startsWith("scenario-"))
      .flatMap(({ key, lines }) =>
        lines.map((text, index) => ({
          id: lines.length === 1 ? key : `${key}-${index + 1}`,
          text,
        })),
      ),
  ];
  for (const { id, text } of facts) {
    pushFact(draft, { id: `opening-${id}`, text });
  }
}

export function presetLabel(preset: CampaignPreset): string {
  return preset.title.replace(/\s*叙事$/u, "");
}

export function isPresetId(value: string): value is CampaignPresetId {
  return Object.hasOwn(CAMPAIGN_PRESETS, value);
}

function kindMismatch(role: OpeningRole, expected: NewGameInitializationInput["kind"]): string {
  return `玩家选的身份是${role.label}，kind 应为 ${expected}。`;
}

function textOf(value: Record<string, unknown>, key: string, fallback: string): string {
  const text = value[key] ?? fallback;
  if (typeof text !== "string") {
    throw new Error(`开局表的 ${key} 必须是文本。`);
  }
  return text;
}

function parseScenarios(value: unknown): OpeningDraft["scenarios"] {
  if (!isRecord(value)) {
    throw new Error("开局表的 scenarios 必须是对象。");
  }
  return Object.fromEntries(
    Object.entries(OPENING_SCENARIOS).flatMap(([presetId, { fields }]) => {
      const chosen = value[presetId];
      return isRecord(chosen)
        ? [[presetId, Object.fromEntries(fields.map(({ id }) => [id, textOf(chosen, id, "")]))]]
        : [];
    }),
  );
}

function sealScenario(
  presetId: CampaignPresetId,
  kind: RoleKind,
  chosen: Readonly<Record<string, string>>,
): OpeningSheet["scenario"] {
  return OPENING_SCENARIOS[presetId].fields
    .filter(({ kinds }) => kinds === undefined || kinds.includes(kind))
    .flatMap((field) => {
      const value = chosen[field.id] ?? "";
      if (value === "") {
        return [];
      }
      if (!Object.hasOwn(field.options, value)) {
        throw new Error(`请重新选择「${field.label}」。`);
      }
      return [{ field, value }];
    });
}

function sealRole(
  { id, label, kind }: OpeningRoleOption,
  seal: <K extends FieldSetId>(id: K) => FieldSetValues[K],
): OpeningRole {
  switch (kind) {
    case "ordinary":
      return { kind, id, label, human: seal("human") };
    case "magus":
      return { kind, id, label, human: seal("human"), magecraft: seal("magecraft") };
    case "master":
      return {
        kind,
        id,
        label,
        human: seal("human"),
        master: seal("master"),
        magecraft: seal("magecraft"),
      };
    case "gifted":
      return { kind, id, label, human: seal("human"), gift: seal("gift") };
    case "kaleido":
      return { kind, id, label, human: seal("human"), kaleido: seal("kaleido") };
    case "servant":
      break;
  }
  return {
    kind,
    id,
    label,
    servant: seal("servant"),
    contract: seal("contract"),
    spirit: seal("spirit"),
    parameters: seal("parameters"),
  };
}

/** 对应了别的原作人物、或岸波白野已被顶替时，不能再套用默认姓名。 */
function withDefaultName(
  protagonist: FieldSetValues["protagonist"],
  { defaultName }: OpeningRoleOption,
  { person, relation }: FieldSetValues["canon"],
): FieldSetValues["protagonist"] {
  const fits =
    person.trim() === "" ||
    (person.trim() === defaultName && (relation === "" || relation === "play"));
  return protagonist.name === "" && fits && defaultName !== undefined
    ? { ...protagonist, name: defaultName }
    : protagonist;
}

function withCanonRole(sheet: OpeningSheet): OpeningSheet {
  const { person, ties } = sheet.common.canon;
  if (person === "") {
    return sheet;
  }
  // 核对过的取值只会是这几个之一；没选就当是本人。
  const relation =
    CANON_ROLE_RELATIONS.find((candidate) => candidate === sheet.common.canon.relation) ?? "play";
  const { kind } = sheet.role;
  if (relation === "seat" && kind !== "master" && kind !== "servant") {
    throw new Error("只有御主和从者才能只占原作人物的参战位置，请换一种关系。");
  }
  const canon = matchCanonRole(sheet.presetId, kind, person);
  const chosen: OpeningSheet = {
    ...sheet,
    canonRole: {
      name: canon === undefined ? person : canonRoleName(canon),
      relation,
      listed: canon ?? null,
      ties,
    },
  };
  if (relation !== "play") {
    return chosen;
  }
  if (canon === undefined) {
    // 从者的名字就是真名；玩家另外写了真名时以那个为准。
    return sheet.role.kind === "servant" && sheet.role.servant.trueName === ""
      ? {
          ...chosen,
          role: { ...sheet.role, servant: { ...sheet.role.servant, trueName: person } },
        }
      : chosen;
  }
  // 扮演本人时，真名和性别都由原作决定。
  const { protagonist } = sheet.common;
  return {
    ...chosen,
    common: {
      ...sheet.common,
      protagonist: {
        ...protagonist,
        gender: protagonist.gender === "" ? canon.gender : protagonist.gender,
      },
    },
    role:
      sheet.role.kind === "servant"
        ? { ...sheet.role, servant: { ...sheet.role.servant, trueName: canon.trueName ?? "" } }
        : sheet.role,
  };
}

function applyCampaign(campaign: NewGameCampaignInput, sheet: OpeningSheet): NewGameCampaignInput {
  const preset = getCampaignPreset(sheet.presetId);
  const { startsAt, tone } = sheet.common.world;
  const { avoid, other } = sheet.common.scene;
  // 结算、渲染和幕后导演都读 premise，这几项要让三方都看到。
  const wishes = [
    ...describeField(FIELD_SETS.world.tone, tone),
    ...describeField(FIELD_SETS.scene.avoid, avoid),
    ...describeField(FIELD_SETS.scene.other, other),
  ];
  return {
    ...campaign,
    presetId: sheet.presetId,
    ...(wishes.length === 0
      ? {}
      : { premise: [campaign.premise ?? preset.premise, ...wishes].join("\n") }),
    ...(startsAt === ""
      ? {}
      : {
          startOverride: { startedAt: startInstant(startsAt, preset), playerRequest: startsAt },
        }),
  };
}

type Protagonist = NewGameInitializationInput["protagonist"];

/** 人类与从者共有的部分。 */
function applyProtagonist<T extends Protagonist>(
  protagonist: T,
  chosen: FieldSetValues["protagonist"],
): T {
  const { name, gender, age, outfit } = chosen;
  const items = sheetLines(chosen.items);
  return {
    ...protagonist,
    ...(name === "" ? {} : { internalName: name, renderName: name }),
    ...(isProtagonistGender(gender) ? { gender } : {}),
    ...(age === "" ? {} : { apparentAge: age }),
    ...(outfit === "" ? {} : { outfit: { label: protagonist.outfit.label, details: outfit } }),
    ...(items.length === 0 ? {} : { ordinaryItems: items }),
  };
}

function applyHuman(
  input: HumanNewGameInput,
  sheet: OpeningSheet,
  role: HumanRole,
): HumanNewGameInput {
  const protagonist = applyProtagonist(input.protagonist, sheet.common.protagonist);
  const { background } = role.human;
  const abilities = sheetLines(role.human.abilities);
  return {
    ...input,
    protagonist: {
      ...protagonist,
      ...(background === "" ? {} : { background }),
      abilities: withAdded(
        abilities.length === 0 ? protagonist.abilities : abilities,
        powersOf(role),
      ),
      ordinaryItems: withAdded(protagonist.ordinaryItems, cardsOf(role)),
      ...("master" in role
        ? {
            roles: applyCommandSpells(
              protagonist.roles ?? [],
              startsBeforeContract(sheet) ? "no" : role.master.commandSpells,
            ),
          }
        : {}),
      ...("magecraft" in role
        ? { magecraft: applyMagecraft(protagonist.magecraft ?? null, role.magecraft) }
        : {}),
    },
  };
}

function withAdded(base: readonly string[] | undefined, added: readonly string[]): string[] {
  return [...new Set([...(base ?? []), ...added])];
}

function powersOf(role: HumanRole): string[] {
  switch (role.kind) {
    case "gifted":
      return role.gift.powers.map(({ name, effect, cost }) =>
        [name, effect, cost === "" ? "" : `代价或限制：${cost}`].filter(Boolean).join("；"),
      );
    case "kaleido":
      return role.kaleido.staff === "" ? [] : [`魔术礼装：${role.kaleido.staff}`];
    default:
      return [];
  }
}

function cardsOf(role: HumanRole): string[] {
  return role.kind === "kaleido"
    ? role.kaleido.cards.map(({ className }) => `职阶卡「${className}」`)
    : [];
}

/** EXTRA 的令咒随契约出现：从预选开始时，玩家和 GM 写了有令咒，也要等到契约成立。 */
function startsBeforeContract({ presetId, scenario }: OpeningSheet): boolean {
  const stage = scenario.find(({ field }) => field.id === "stage")?.value ?? "prelim";
  return presetId === CAMPAIGN_PRESETS.extra_2032_seraph.id && stage === "prelim";
}

function applyCommandSpells(roles: ActorRole[], choice: string): ActorRole[] {
  if (choice === "no") {
    return roles.filter((role) => role.kind !== "master");
  }
  return choice === "yes" && !roles.some((role) => role.kind === "master")
    ? [...roles, { kind: "master", commandSpells: { total: 3, remaining: 3 } }]
    : roles;
}

function applyMagecraft(
  magecraft: MagecraftCapability | null,
  chosen: FieldSetValues["magecraft"],
): MagecraftCapability | null {
  const { circuits, circuitQuality, affiliation, disciplines } = chosen;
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
      count: circuits === "" ? base.circuits.count : circuits,
      quality: rankOf(circuitQuality) ?? base.circuits.quality,
    },
    disciplines:
      disciplines.length === 0
        ? base.disciplines
        : disciplines.map(({ name, rank, notes }) => ({
            name,
            rank: rankOf(rank) ?? "none",
            notes: notes === "" ? name : notes,
          })),
    affiliation: affiliation === "" ? base.affiliation : affiliation,
  };
}

function applyServant(
  input: ServantNewGameInput,
  sheet: OpeningSheet,
  { servant, spirit, parameters }: ServantRole,
): ServantNewGameInput {
  const { trueName, className } = servant;
  const { skills } = spirit;
  const protagonist = applyProtagonist(input.protagonist, sheet.common.protagonist);
  const noblePhantasms = spirit.noblePhantasms.flatMap(hiddenNoblePhantasm);
  return {
    ...input,
    protagonist: {
      ...protagonist,
      ...(SERVANT_CLASS_VALIDATOR.Check(className) ? { className } : {}),
      ...applyParameters(protagonist.parameters, parameters),
      ...(skills.length === 0
        ? {}
        : {
            personalSkills: skills.map(({ name, rank, summary }) => ({
              name,
              rank: rankOf(rank) ?? "none",
              summary: summary === "" ? name : summary,
            })),
          }),
    },
    ...(trueName === ""
      ? {}
      : {
          hiddenTrueName: { ...input.hiddenTrueName, name: trueName },
        }),
    ...(noblePhantasms.length === 0 ? {} : { hiddenNoblePhantasms: noblePhantasms }),
  };
}

function hiddenNoblePhantasm({
  name,
  rank: written,
  kind,
  summary,
}: FieldSetValues["spirit"]["noblePhantasms"][number]): NoblePhantasm[] {
  const rank = noblePhantasmRankOf(written);
  return rank === undefined
    ? []
    : [{ name, rank, kind: kind === "" ? "宝具" : kind, status: "hidden", summary }];
}

function applyParameters(
  base: FateParams | undefined,
  chosen: FieldSetValues["parameters"],
): { parameters?: FateParams } {
  if (Object.values(chosen).every((value) => value === "")) {
    return {};
  }
  const pick = (key: keyof FateParams): FateParams[keyof FateParams] =>
    parameterOf(chosen[key]) ?? base?.[key] ?? "unknown";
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
