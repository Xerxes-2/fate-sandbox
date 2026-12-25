import assert from "node:assert/strict";
import test from "node:test";

import { FSN_CANON_ROLES } from "../../world-data/canon-roles.ts";
import {
  type OpeningSheet,
  parseOpeningDraft,
  sealOpeningSheet,
} from "../core/campaign/opening-sheet.ts";
import {
  openingBriefing,
  openingInvocation,
  openingMessage,
  openingOptions,
} from "./opening-request.ts";
import { parseSkillInvocation } from "./skill-invocation.ts";

const seal = (draft: object): OpeningSheet => sealOpeningSheet(parseOpeningDraft(draft));
const visible = (sheet: OpeningSheet): string => openingInvocation(sheet).argumentsText ?? "";

void test("each worldline offers only the roles that exist in it", () => {
  const { presets } = openingOptions();
  assert.equal(new Set(presets.map(({ id }) => id)).size, 20);
  assert.equal(presets[0]?.id, "fsn_2004_fuyuki");
  assert.equal(presets[0]?.startsAt, "2004-01-30T16:00");
  const kinds = (id: string): Set<string> =>
    new Set(presets.find((preset) => preset.id === id)?.roles.map(({ kind }) => kind));
  for (const id of ["tsukihime_2000_misaki", "knk_1998_mifune", "case_files_2003_london"]) {
    assert.ok(!kinds(id).has("servant") && !kinds(id).has("master"), id);
  }
  assert.ok(kinds("prisma_2004_fuyuki").has("kaleido"));
});

void test("role labels tell the GM which kind to initialize", () => {
  // 技能说明只教 GM 认「从者」和「御主」这两个词。
  for (const { id, roles } of openingOptions().presets) {
    assert.equal(new Set(roles.map((role) => role.id)).size, roles.length, id);
    for (const { kind, label } of roles) {
      assert.equal(label === "从者", kind === "servant", `${id} ${label}`);
      assert.equal(label.includes("御主"), kind === "master", `${id} ${label}`);
    }
  }
});

void test("every field set is placed in exactly one section", () => {
  const { sections, roleSets } = openingOptions();
  const placed = sections.flatMap(({ sets }) => sets.map(({ id }) => id));
  assert.equal(new Set(placed).size, placed.length);
  assert.ok(Object.values(roleSets).every((sets) => sets.every((id) => placed.includes(id))));
});

void test("only what the player wrote is put into the invocation", () => {
  assert.deepEqual(openingInvocation(seal({})), {
    name: "start-game",
    argumentsText: "世界线：Fate/stay night（fsn_2004_fuyuki）\n身份：本地人",
  });
  assert.equal(openingBriefing(seal({})), "");
  const sheet = seal({
    presetId: "apocrypha_2004_trifas",
    roleId: "magus",
    scenarios: { apocrypha_2004_trifas: { faction: "black" } },
    sets: {
      world: { newcomer: true },
      protagonist: { name: "周叙", gender: "男", items: "星盘\n\n 旧怀表 " },
      magecraft: { disciplines: [{ name: "占星", rank: "E" }] },
      scene: { place: "城塞" },
    },
  });
  assert.equal(
    visible(sheet),
    [
      "世界线：Fate/Apocrypha（apocrypha_2004_trifas）",
      "身份：魔术师",
      "阵营：黑方",
      "新手模式：开",
      "姓名或称呼：周叙",
      "性别：男",
      "随身物品：星盘、旧怀表",
      "魔术「占星」；等级：E",
      "开场地点：城塞",
    ].join("\n"),
  );
});

void test("what nobody in the story knows goes to the GM and not into the visible input", () => {
  const sheet = seal({
    roleId: "servant",
    scenarios: { fsn_2004_fuyuki: { route: "hf" } },
    sets: {
      world: { premise: "凛没有参战" },
      protagonist: { secret: "其实记得上一场战争" },
      servant: {
        trueName: "两仪式",
        legend: "观布子的住人",
      },
      spirit: {
        noblePhantasms: [{ name: "直死之魔眼", rank: "EX", summary: "看见死线" }],
      },
      people: {
        people: [{ name: "间桐慎二", relation: "御主", wants: "赢过凛", present: true }],
      },
    },
  });
  const briefing = openingBriefing(sheet);
  for (const text of [
    "Heaven's Feel",
    "两仪式",
    "观布子",
    "上一场战争",
    "凛没有参战",
    "宝具「直死之魔眼」；等级：EX；效果：看见死线",
    "人物「间桐慎二」；与主角的关系：御主；想要什么：赢过凛；开场在场",
  ]) {
    assert.ok(!visible(sheet).includes(text), text);
    assert.ok(briefing.includes(text), text);
  }
});

void test("the canon character reaches only the GM", () => {
  const sheet = seal({
    roleId: "servant",
    sets: { canon: { person: "第五次的 Archer" }, servant: { trueName: "两仪式" } },
  });
  const invocation = openingInvocation(sheet);
  assert.doesNotMatch(visible(sheet), /Archer/u);
  assert.match(visible(sheet), /性别：男/u);
  assert.doesNotMatch(visible(sheet), /英灵卫宫/u);

  const message = openingMessage(sheet);
  assert.match(message, /真名：.*英灵卫宫/u);
  assert.doesNotMatch(openingBriefing(sheet), /两仪式/u);
  assert.deepEqual(parseSkillInvocation(message), invocation);
});

void test("the opening message carries only the rules this game needs", () => {
  const seraph = openingMessage(seal({ presetId: "extra_2032_seraph", roleId: "servant" }));
  assert.match(seraph, /主角的初始化：从者/u);
  assert.match(seraph, /月之圣杯战争预选/u);
  assert.doesNotMatch(seraph, /主角的初始化：人类|八骑体制|大圣杯迷宫/u);

  const fuyuki = openingMessage(seal({}));
  assert.match(fuyuki, /主角的初始化：人类/u);
  assert.doesNotMatch(fuyuki, /主角的初始化：从者|本世界线的注意事项\n/u);
});

void test("worldline notes never reach the opening form", () => {
  const options = JSON.stringify(openingOptions());
  assert.doesNotMatch(options, /openingNotes|月之圣杯战争预选/u);
});

void test("a character outside the vetted list asks the GM to research the ties", () => {
  const sheet = seal({
    presetId: "fz_1994_fuyuki",
    roleId: "servant",
    sets: { canon: { person: "吉尔伽美什" } },
  });
  assert.doesNotMatch(visible(sheet), /吉尔伽美什/u);
  const briefing = openingBriefing(sheet);
  assert.match(briefing, /真名：吉尔伽美什/u);
  assert.match(briefing, /`lookup` 查吉尔伽美什/u);
  assert.doesNotMatch(briefing, /要写结果的事/u);
});

void test("a master without a chosen role gets the open seats; other worldlines get nothing", () => {
  const seats = openingBriefing(seal({ roleId: "master" }));
  assert.match(seats, /shinji-matou/u);
  assert.doesNotMatch(seats, /fifth-saber/u);
  assert.equal(openingBriefing(seal({ roleId: "master", presetId: "fsf_2008_snowfield" })), "");
});

void test("servant labels never carry the true name", () => {
  for (const role of FSN_CANON_ROLES) {
    assert.equal(new Set(role.threads.map(({ id }) => id)).size, role.threads.length);
    assert.equal(role.trueName !== undefined, role.stance === "servant");
    if (role.trueName !== undefined) assert.ok(!role.label.includes(role.trueName));
  }
});
