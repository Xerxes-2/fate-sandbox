import assert from "node:assert/strict";
import test from "node:test";

import { FSN_CANON_ROLES } from "../../world-data/canon-roles.ts";
import {
  type OpeningSheet,
  parseOpeningSheet,
  sealOpeningSheet,
} from "../core/campaign/opening-sheet.ts";
import { openingBriefing, openingInvocation, openingOptions } from "./opening-request.ts";
import { parseSkillInvocation } from "./skill-invocation.ts";
import { expandSkillInvocation } from "./skill-library.ts";

const seal = (value: Partial<OpeningSheet>): OpeningSheet =>
  sealOpeningSheet(parseOpeningSheet(value));
const visible = (sheet: OpeningSheet): string => openingInvocation(sheet).argumentsText ?? "";

void test("the form offers every preset once and defaults to FSN as a local", () => {
  const { presets, stances } = openingOptions();
  assert.equal(new Set(presets.map((preset) => preset.id)).size, 20);
  assert.deepEqual(presets[0], {
    id: "fsn_2004_fuyuki",
    label: "Fate/stay night",
    startsAt: "2004-01-30T16:00",
  });
  assert.equal(stances[0]?.id, "local");
});

void test("only what the player wrote is put into the invocation", () => {
  assert.deepEqual(openingInvocation(seal({})), {
    name: "start-game",
    argumentsText: "世界线：Fate/stay night（fsn_2004_fuyuki）\n立场：本地人",
  });
  assert.equal(openingBriefing(seal({})), "");
  const human = seal({
    name: "周叙",
    gender: "男",
    items: "星盘\n\n 旧怀表 ",
    disciplines: [{ name: "占星", rank: "E", notes: "" }],
    place: "柳洞寺",
    newcomer: true,
  });
  assert.equal(
    visible(human),
    [
      "世界线：Fate/stay night（fsn_2004_fuyuki）",
      "立场：本地人",
      "主角姓名：周叙",
      "主角性别：男",
      "随身物品：星盘、旧怀表",
      "魔术：占星E",
      "开场地点：柳洞寺",
      "新手模式：开",
    ].join("\n"),
  );
});

void test("what nobody in the story knows goes to the GM and not into the visible input", () => {
  const sheet = seal({
    stance: "servant",
    trueName: "两仪式",
    background: "观布子的住人",
    secret: "其实记得上一场战争",
    premise: "凛没有参战",
    noblePhantasms: [{ name: "直死之魔眼", rank: "EX", kind: "", summary: "看见死线" }],
    people: [{ name: "间桐慎二", relation: "御主", wants: "赢过凛", present: true }],
  });
  const briefing = openingBriefing(sheet);
  for (const text of ["两仪式", "观布子", "上一场战争", "凛没有参战", "直死之魔眼", "赢过凛"]) {
    assert.ok(!visible(sheet).includes(text), text);
    assert.ok(briefing.includes(text), text);
  }
});

void test("a canon role reaches the player input by label and the GM by briefing", () => {
  const sheet = seal({
    stance: "servant",
    canonRoleId: "fifth-archer",
    canonRelation: "play",
    trueName: "两仪式",
  });
  const invocation = openingInvocation(sheet);
  assert.match(visible(sheet), /对应的原作人物：第五次的 Archer（就是这个人）/u);
  assert.match(visible(sheet), /主角性别：男/u);
  assert.doesNotMatch(visible(sheet), /英灵卫宫/u);
  assert.match(sheet.trueName, /英灵卫宫/u);

  const message = expandSkillInvocation(invocation, openingBriefing(sheet));
  assert.match(message, /英灵卫宫/u);
  assert.deepEqual(parseSkillInvocation(message), invocation);
});

void test("a master without a chosen role gets the open seats; a local gets nothing", () => {
  const seats = openingBriefing(seal({ stance: "master" }));
  assert.match(seats, /shinji-matou/u);
  assert.doesNotMatch(seats, /fifth-saber/u);
  assert.equal(openingBriefing(seal({ stance: "master", presetId: "fsf_2008_snowfield" })), "");
});

void test("servant labels never carry the true name", () => {
  for (const role of FSN_CANON_ROLES) {
    assert.equal(new Set(role.threads.map(({ id }) => id)).size, role.threads.length);
    assert.equal(role.trueName !== undefined, role.stance === "servant");
    if (role.trueName !== undefined) assert.ok(!role.label.includes(role.trueName));
  }
});
