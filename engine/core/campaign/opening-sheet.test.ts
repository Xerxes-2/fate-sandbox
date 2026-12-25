import assert from "node:assert/strict";
import test from "node:test";

import { initializeNewGameTool } from "../../../tools/settlement/initialize-new-game.ts";
import { OPENING_SCENARIOS } from "../../../world-data/opening-scenarios.ts";
import { buildBackstageGmBrief } from "../backstage/backstage-brief.ts";
import { getState, resetState } from "../state/state-store.ts";
import {
  type OpeningDraft,
  type OpeningSheet,
  parseOpeningDraft,
  sealOpeningSheet,
} from "./opening-sheet.ts";

const parse = (draft: object): OpeningDraft => parseOpeningDraft(draft);
const seal = (draft: object): OpeningSheet => sealOpeningSheet(parse(draft));
const nameOf = (draft: object): string => seal(draft).common.protagonist.name;

void test("a half-filled draft is kept as is, and only starting checks its values", () => {
  const draft = { roleId: "servant", sets: { parameters: { mana: "很强" } } };
  assert.equal(parse(draft).sets.parameters.mana, "很强");
  assert.throws(() => seal(draft), /魔力.*很强/u);
  assert.throws(() => parse({ sets: { people: { people: "凛" } } }), /people/u);
  assert.deepEqual(parse(parse(draft)), parse(draft));
});

void test("contradictory or impossible choices are refused with a readable reason", () => {
  const cases: Array<[object, RegExp]> = [
    [{ presetId: "toString" }, /世界线/u],
    [{ roleId: "toString" }, /身份/u],
    [{ presetId: "tsukihime_2000_misaki", roleId: "servant" }, /身份/u],
    [{ sets: { protagonist: { gender: "toString" } } }, /性别/u],
    [{ sets: { world: { startsAt: "明天" } } }, /开局时间/u],
    [{ presetId: "custom_worldline" }, /世界设定/u],
    [{ roleId: "magus", sets: { magecraft: { circuitQuality: "很强" } } }, /回路/u],
    [{ sets: { people: { people: [{ relation: "妹妹" }] } } }, /「人物」里有一项没写姓名/u],
    [
      {
        roleId: "servant",
        sets: { protagonist: { name: "两仪式" }, servant: { trueName: "两仪式" } },
      },
      /真名/u,
    ],
    [
      {
        roleId: "servant",
        sets: { spirit: { noblePhantasms: [{ name: "剑", summary: "很强" }] } },
      },
      /宝具「剑」没写等级/u,
    ],
    [{ sets: { canon: { person: "远坂凛", relation: "x" } } }, /关系/u],
    [{ sets: { canon: { person: "远坂凛", relation: "seat" } } }, /参战位置/u],
    [
      {
        roleId: "servant",
        presetId: "fz_1994_fuyuki",
        sets: { canon: { person: "吉尔伽美什" }, protagonist: { name: "吉尔伽美什" } },
      },
      /真名/u,
    ],
    [{ scenarios: { fsn_2004_fuyuki: { route: "toString" } } }, /路线/u],
  ];
  for (const [value, message] of cases) {
    assert.throws(() => seal(value), message);
  }
});

void test("a sealed sheet carries only what its worldline and role ask for", () => {
  const draft = parse({
    presetId: "fsf_2008_snowfield",
    scenarios: { fsf_2008_snowfield: { war: "true" }, fsn_2004_fuyuki: { route: "hf" } },
    sets: {
      servant: { trueName: "两仪式" },
      // 别的身份留下的错误内容不拦这一局。
      parameters: { mana: "很强" },
      people: { people: [{ present: true }] },
    },
  });
  const sheet = sealOpeningSheet(draft);
  assert.deepEqual(Object.keys(sheet.role), ["kind", "id", "label", "human"]);
  assert.deepEqual([sheet.scenario, sheet.canonRole, sheet.common.people.people], [[], null, []]);
  const master = sealOpeningSheet({ ...draft, roleId: "master" });
  assert.deepEqual(
    master.scenario.map(({ field }) => field.id),
    ["war"],
  );
  assert.equal(draft.sets.servant.trueName, "两仪式");
});

void test("every role of every worldline can start from a blank form", () => {
  for (const [presetId, { roles }] of Object.entries(OPENING_SCENARIOS)) {
    for (const { id, kind } of roles) {
      const sheet = seal({ presetId, roleId: id, sets: { world: { premise: "现代都市" } } });
      assert.equal(sheet.role.kind, kind);
    }
  }
});

const HUMAN = {
  kind: "human-protagonist",
  campaign: { presetId: "fsf_2008_snowfield", premise: "GM 写的前提" },
  protagonist: {
    actorId: "zhou-xu",
    internalName: "周旭",
    publicIdentity: "交换生",
    background: "GM 编的背景",
    apparentAge: "三十岁",
    gender: "女",
    outfit: { label: "日常服装", details: "外套。" },
    demeanor: "谨慎。",
  },
  reason: "御主开局",
};

void test("what the player wrote overrides whatever the GM passed", () => {
  resetState();
  initializeNewGameTool(
    HUMAN,
    parse({
      roleId: "master",
      scenarios: { fsn_2004_fuyuki: { route: "ubw" } },
      sets: {
        world: { startsAt: "2004-02-14T20:30", tone: "轻松日常", premise: "凛没有参战" },
        protagonist: {
          name: "周叙",
          gender: "男",
          age: "二十岁",
          outfit: "旧风衣",
          items: "星盘\n旧怀表",
        },
        human: { background: "没落的占星世家" },
        master: { commandSpells: "yes", partnerClass: "Caster" },
        magecraft: { circuits: "三条", disciplines: [{ name: "占星", rank: "D" }] },
        people: {
          people: [{ name: "远坂凛", relation: "同班", wants: "借到笔记", present: true }],
        },
      },
    }),
  );
  const state = getState();
  const actor = state.public.actors["zhou-xu"];
  // 冬木时间 20:30。
  assert.equal(state.public.clock.currentAt, "2004-02-14T11:30:00.000Z");
  assert.equal(state.public.campaign.premise, "GM 写的前提\n基调：轻松日常");
  assert.equal(state.public.protagonistGender, "男");
  assert.deepEqual(actor?.presentation, {
    internalName: "周叙",
    renderName: "周叙",
    apparentAge: "二十岁",
    outfit: { label: "日常服装", details: "旧风衣" },
    demeanor: "谨慎。",
  });
  assert.equal(actor?.identity.background, "没落的占星世家");
  assert.deepEqual(actor?.inventory.ordinaryItems, ["星盘", "旧怀表"]);
  assert.equal(actor?.roles[0]?.kind, "master");
  assert.equal(actor?.magecraft?.circuits.count, "三条");
  assert.deepEqual(actor?.magecraft?.disciplines, [{ name: "占星", rank: "D", notes: "占星" }]);
  const brief = buildBackstageGmBrief(state, new Map());
  for (const text of [
    "主角的身份：御主",
    "以哪条路线的事实为准：Unlimited Blade Works",
    "世界设定：凛没有参战",
    "从者的职阶：Caster",
    "人物「远坂凛」；与主角的关系：同班；想要什么：借到笔记；开场在场",
  ]) {
    assert.ok(brief.includes(text), text);
  }
});

void test("what the player left blank stays with the GM", () => {
  resetState();
  initializeNewGameTool(HUMAN, parse({ presetId: "fsf_2008_snowfield" }));
  const { actors, campaign, clock } = getState().public;
  assert.equal(campaign.premise, "GM 写的前提");
  assert.equal(clock.currentAt, "2008-06-03T03:00:00.000Z");
  assert.equal(actors["zhou-xu"]?.presentation.internalName, "周旭");
  assert.deepEqual(
    getState().secrets.facts.map(({ id }) => id),
    ["opening-role"],
  );
});

void test("an EXTRA master has no command spells until the preliminary's contract", () => {
  const cases: Array<[string, string[]]> = [
    ["", []],
    ["prelim", []],
    ["round-1", ["master"]],
  ];
  for (const [stage, expected] of cases) {
    resetState();
    initializeNewGameTool(
      { ...HUMAN, protagonist: { ...HUMAN.protagonist, roles: [{ kind: "master" }] } },
      parse({
        presetId: "extra_2032_seraph",
        roleId: "master",
        scenarios: { extra_2032_seraph: { stage } },
        sets: { master: { commandSpells: "yes" } },
      }),
    );
    const roles = getState().public.actors["zhou-xu"]?.roles.map(({ kind }) => kind);
    assert.deepEqual(roles, expected, stage);
  }
});

void test("an unnamed EXTRA master is Hakuno Kishinami unless another canon character is chosen", () => {
  for (const presetId of ["extra_2032_seraph", "extra_ccc_2032_far_side"]) {
    const master = { presetId, roleId: "master" };
    assert.equal(nameOf(master), "岸波白野");
    assert.equal(nameOf({ ...master, sets: { protagonist: { name: "周叙" } } }), "周叙");
    assert.equal(nameOf({ ...master, sets: { canon: { person: "远坂凛" } } }), "");
    const hakuno = (relation: string): object => ({
      ...master,
      sets: { canon: { person: "岸波白野", relation } },
    });
    assert.equal(nameOf(hakuno("play")), "岸波白野");
    assert.equal(nameOf(hakuno("replace")), "");
    assert.equal(nameOf({ presetId, roleId: "npc" }), "");
  }
  assert.equal(nameOf({ roleId: "master" }), "");
});

void test("powers and class cards land on the protagonist", () => {
  resetState();
  initializeNewGameTool(
    HUMAN,
    parse({
      presetId: "tsukihime_2000_misaki",
      roleId: "gifted",
      sets: {
        gift: {
          nature: "濒死后得来",
          powers: [{ name: "直死之魔眼", effect: "看见死线", cost: "头痛" }],
        },
      },
    }),
  );
  assert.deepEqual(
    getState().public.actors["zhou-xu"]?.abilities.map(({ label }) => label),
    ["直死之魔眼；看见死线；代价或限制：头痛"],
  );
  assert.doesNotMatch(JSON.stringify(getState().public), /濒死/u);

  resetState();
  initializeNewGameTool(
    HUMAN,
    parse({
      presetId: "prisma_2004_fuyuki",
      roleId: "kaleido",
      sets: { kaleido: { cards: [{ className: "Archer", spirit: "英灵卫宫" }] } },
    }),
  );
  const { inventory } = getState().public.actors["zhou-xu"] ?? {};
  assert.deepEqual(inventory?.ordinaryItems, ["职阶卡「Archer」"]);
  assert.doesNotMatch(JSON.stringify(getState().public), /英灵卫宫/u);
});

const SERVANT = {
  kind: "servant-protagonist",
  campaign: { presetId: "fsn_2004_fuyuki" },
  protagonist: {
    actorId: "servant-saber",
    internalName: "Saber",
    publicIdentity: "刚现界的 Saber",
    apparentAge: "青年",
    outfit: { label: "战斗礼装", details: "轻甲。" },
    demeanor: "克制。",
    className: "Saber",
    trueNameDisplay: "Saber",
    trueNameStatus: "hidden",
  },
  reason: "从者开局",
};

void test("a servant's true name and noble phantasms land in secrets even if the GM omits them", () => {
  resetState();
  const draft = parse({
    roleId: "servant",
    sets: {
      servant: {
        className: "Assassin",
        trueName: "两仪式",
      },
      spirit: {
        noblePhantasms: [{ name: "直死之魔眼", rank: "EX", summary: "看见死线" }],
      },
      parameters: { agility: "A+" },
    },
  });
  initializeNewGameTool(SERVANT, draft);
  const state = getState();
  assert.deepEqual(
    state.secrets.facts.flatMap(({ detail, markers }) =>
      detail.kind === "plain" ? [] : [markers],
    ),
    [["两仪式"], ["直死之魔眼"]],
  );
  assert.doesNotMatch(JSON.stringify(state.public), /两仪式|直死/u);
  const form = state.public.actors["servant-saber"]?.servantForm;
  assert.equal(form?.identity.className, "Assassin");
  assert.equal(form?.parameters.base.agility, "A+");
  assert.equal(form?.parameters.base.luck, "unknown");

  resetState();
  const leaking = {
    ...SERVANT.protagonist,
    publicIdentity: "自称两仪式的剑士",
    demeanor: "随时准备用直死之魔眼",
  };
  initializeNewGameTool({ ...SERVANT, protagonist: leaking }, draft);
  const actor = getState().public.actors["servant-saber"];
  assert.equal(actor?.identity.publicIdentity, "自称Assassin的剑士");
  assert.doesNotMatch(JSON.stringify(getState().public), /两仪式|直死/u);
});

void test("the chosen role and canon character cannot be dropped by the GM", () => {
  resetState();
  assert.throws(
    () => initializeNewGameTool(HUMAN, parse({ roleId: "servant" })),
    /servant-protagonist/u,
  );
  const draft = parse({
    roleId: "master",
    sets: { canon: { person: "卫宫士郎", relation: "replace" } },
  });
  assert.throws(() => initializeNewGameTool(HUMAN, draft), /outcomes 还缺/u);
});

void test("a canon character of the player's own choosing is recorded for the GM", () => {
  resetState();
  const draft = parse({
    presetId: "tsukihime_2000_misaki",
    roleId: "gifted",
    sets: {
      canon: {
        person: "远野志贵",
        relation: "replace",
        ties: [{ text: "秋叶把他从有间家叫回来", fate: "秋叶叫回来的是主角" }],
      },
    },
  });
  assert.throws(
    () => initializeNewGameTool({ ...HUMAN, canonRole: { roleId: "nobody" } }, parse({})),
    /roleId 和 relation/u,
  );
  initializeNewGameTool(HUMAN, draft);
  const brief = buildBackstageGmBrief(getState(), new Map());
  assert.match(brief, /这个世界没有远野志贵/u);
  assert.match(brief, /这一局：秋叶叫回来的是主角/u);
  assert.doesNotMatch(JSON.stringify(getState().public), /远野志贵/u);
});
