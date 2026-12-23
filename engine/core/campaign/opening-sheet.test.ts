import assert from "node:assert/strict";
import test from "node:test";

import { initializeNewGameTool } from "../../../tools/settlement/initialize-new-game.ts";
import { buildBackstageGmBrief } from "../backstage/backstage-brief.ts";
import { getState, resetState } from "../state/state-store.ts";
import { type OpeningSheet, parseOpeningSheet, sealOpeningSheet } from "./opening-sheet.ts";

const seal = (value: Partial<OpeningSheet>): OpeningSheet =>
  sealOpeningSheet(parseOpeningSheet(value));

void test("a half-filled draft is kept as is, and only starting checks its values", () => {
  const draft = { stance: "servant", parameters: { ...seal({}).parameters, mana: "很强" } };
  assert.equal(parseOpeningSheet(draft).parameters.mana, "很强");
  assert.throws(() => seal(draft), /很强/u);
  assert.throws(() => parseOpeningSheet({ people: "凛" }), /people/u);
});

void test("contradictory or impossible choices are refused with a readable reason", () => {
  const cases: Array<[Partial<OpeningSheet>, RegExp]> = [
    [{ presetId: "nope" }, /世界线/u],
    [{ stance: "toString" }, /立场/u],
    [{ gender: "toString" }, /性别/u],
    [{ startsAt: "明天" }, /开局时间/u],
    [{ presetId: "custom_worldline" }, /世界设定/u],
    [{ circuitQuality: "很强" }, /回路/u],
    [{ people: [{ name: "", relation: "妹妹", wants: "", present: false }] }, /姓名/u],
    [{ stance: "servant", name: "两仪式", trueName: "两仪式" }, /真名/u],
    [
      {
        stance: "servant",
        noblePhantasms: [{ name: "剑", rank: "", kind: "", summary: "很强" }],
      },
      /等级/u,
    ],
    [{ stance: "master", canonRoleId: "fifth-saber" }, /原作人物/u],
    [{ stance: "master", canonRoleId: "shirou-emiya", canonRelation: "x" }, /关系/u],
  ];
  for (const [value, message] of cases) {
    assert.throws(() => seal(value), message);
  }
});

void test("switching stance drops what no longer applies, and blank rows vanish", () => {
  const sheet = seal({
    trueName: "两仪式",
    className: "Saber",
    commandSpells: "yes",
    canonRoleId: "fifth-saber",
    presetId: "fz_1994_fuyuki",
    people: [{ name: "", relation: "", wants: "", present: true }],
  });
  assert.equal(sheet.trueName + sheet.className + sheet.commandSpells + sheet.canonRoleId, "");
  assert.deepEqual(sheet.people, []);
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
    seal({
      stance: "master",
      startsAt: "2004-02-14T20:30",
      tone: "轻松日常",
      premise: "凛没有参战",
      name: "周叙",
      gender: "男",
      age: "二十岁",
      outfit: "旧风衣",
      background: "没落的占星世家",
      items: "星盘\n旧怀表",
      commandSpells: "yes",
      circuits: "三条",
      disciplines: [{ name: "占星", rank: "D", notes: "" }],
      people: [{ name: "远坂凛", relation: "同班", wants: "借到笔记", present: true }],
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
  assert.match(brief, /世界设定：凛没有参战/u);
  assert.match(brief, /人物「远坂凛」（开场在场）；与主角的关系：同班；想要：借到笔记/u);
});

void test("what the player left blank stays with the GM", () => {
  resetState();
  initializeNewGameTool(HUMAN, seal({ presetId: "fsf_2008_snowfield" }));
  const { actors, campaign, clock } = getState().public;
  assert.equal(campaign.premise, "GM 写的前提");
  assert.equal(clock.currentAt, "2008-06-03T03:00:00.000Z");
  assert.equal(actors["zhou-xu"]?.presentation.internalName, "周旭");
  assert.equal(getState().secrets.campaignSecrets.length, 0);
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
  const sheet = seal({
    stance: "servant",
    className: "Assassin",
    trueName: "两仪式",
    parameters: { ...seal({}).parameters, agility: "A+" },
    noblePhantasms: [{ name: "直死之魔眼", rank: "EX", kind: "", summary: "看见死线" }],
  });
  initializeNewGameTool(SERVANT, sheet);
  const state = getState();
  const slots = state.secrets.actorStates["servant-saber"]?.secrets;
  assert.equal(slots?.trueName?.value, "两仪式");
  assert.equal(slots?.hiddenNoblePhantasms[0]?.value.name, "直死之魔眼");
  assert.doesNotMatch(JSON.stringify(state.public), /两仪式|直死/u);
  const form = state.public.actors["servant-saber"]?.servantForm;
  assert.equal(form?.identity.className, "Assassin");
  assert.equal(form?.parameters.base.agility, "A+");
  assert.equal(form?.parameters.base.luck, "unknown");

  const leaking = { ...SERVANT.protagonist, publicIdentity: "两仪式" };
  assert.throws(
    () => initializeNewGameTool({ ...SERVANT, protagonist: leaking }, sheet),
    /公开字段里写了真名/u,
  );
});

void test("the chosen stance and canon role cannot be dropped by the GM", () => {
  resetState();
  assert.throws(
    () => initializeNewGameTool(HUMAN, seal({ stance: "servant" })),
    /servant-protagonist/u,
  );
  const sheet = seal({
    stance: "master",
    canonRoleId: "shirou-emiya",
    canonRelation: "replace",
  });
  assert.throws(() => initializeNewGameTool(HUMAN, sheet), /outcomes 还缺/u);
});
