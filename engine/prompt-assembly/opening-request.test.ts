import assert from "node:assert/strict";
import test from "node:test";

import { FSN_CANON_ROLES } from "../../world-data/canon-roles.ts";
import {
  openingBriefing,
  openingInvocation,
  openingOptions,
  parseOpeningRequest,
} from "./opening-request.ts";
import { parseSkillInvocation } from "./skill-invocation.ts";
import { expandSkillInvocation } from "./skill-library.ts";

const LOCAL = { presetId: "fsn_2004_fuyuki", stance: "local", newcomer: false };

void test("the form offers every preset once and defaults to FSN as a local", () => {
  const { presets, stances } = openingOptions();
  assert.equal(new Set(presets.map((preset) => preset.id)).size, 20);
  assert.deepEqual(presets[0], { id: "fsn_2004_fuyuki", label: "Fate/stay night" });
  assert.equal(stances[0]?.id, "local");
});

void test("only what the player chose is written into the invocation", () => {
  assert.deepEqual(openingInvocation(parseOpeningRequest(LOCAL)), {
    name: "start-game",
    argumentsText: "世界线：Fate/stay night（fsn_2004_fuyuki）\n立场：本地人",
  });
  const servant = parseOpeningRequest({
    presetId: "fsf_2008_snowfield",
    stance: "servant",
    gender: "女",
    newcomer: true,
    trueName: " 两仪式 ",
    description: "在歌剧院醒来",
  });
  assert.equal(
    openingInvocation(servant).argumentsText,
    [
      "世界线：Fate/strange Fake（fsf_2008_snowfield）",
      "立场：从者",
      "主角性别：女",
      "新手模式：开",
      "真名（剧情内未公开）：两仪式",
      "补充设定：在歌剧院醒来",
    ].join("\n"),
  );
});

void test("incomplete or contradictory choices are refused with a readable reason", () => {
  assert.throws(() => parseOpeningRequest({ ...LOCAL, presetId: "nope" }), /世界线/u);
  assert.throws(() => parseOpeningRequest({ ...LOCAL, stance: "toString" }), /立场/u);
  assert.throws(() => parseOpeningRequest({ ...LOCAL, gender: "toString" }), /性别/u);
  assert.equal(parseOpeningRequest({ ...LOCAL, gender: "" }).gender, undefined);
  assert.throws(() => parseOpeningRequest({ ...LOCAL, trueName: "两仪式" }), /只有从者/u);
  assert.throws(() => parseOpeningRequest({ ...LOCAL, presetId: "custom_worldline" }), /补充设定/u);
});

const MASTER = { ...LOCAL, stance: "master" };

void test("a canon role reaches the player input by label and the GM by briefing", () => {
  const request = parseOpeningRequest({
    ...LOCAL,
    stance: "servant",
    canonRole: { id: "fifth-archer", relation: "play" },
  });
  const invocation = openingInvocation(request);
  assert.match(invocation.argumentsText ?? "", /对应的原作人物：第五次的 Archer（就是这个人）/u);
  assert.match(invocation.argumentsText ?? "", /主角性别：男/u);
  assert.doesNotMatch(invocation.argumentsText ?? "", /英灵卫宫/u);

  const message = expandSkillInvocation(invocation, openingBriefing(request));
  assert.match(message, /英灵卫宫/u);
  assert.deepEqual(parseSkillInvocation(message), invocation);
});

void test("a master without a chosen role gets the open seats; a local gets nothing", () => {
  const seats = openingBriefing(parseOpeningRequest(MASTER));
  assert.match(seats, /shinji-matou/u);
  assert.doesNotMatch(seats, /fifth-saber/u);
  assert.equal(openingBriefing(parseOpeningRequest(LOCAL)), "");
  assert.equal(
    openingBriefing(parseOpeningRequest({ ...MASTER, presetId: "fsf_2008_snowfield" })),
    "",
  );
});

void test("a canon role must fit the worldline, the stance and a known relation", () => {
  const canonRole = { id: "shirou-emiya", relation: "replace" };
  assert.equal(parseOpeningRequest({ ...MASTER, canonRole }).gender, undefined);
  assert.throws(() => parseOpeningRequest({ ...LOCAL, canonRole }), /没有这位/u);
  assert.throws(
    () => parseOpeningRequest({ ...MASTER, presetId: "fz_1994_fuyuki", canonRole }),
    /没有这位/u,
  );
  assert.throws(
    () => parseOpeningRequest({ ...MASTER, canonRole: { ...canonRole, relation: "x" } }),
    /关系/u,
  );
  assert.throws(
    () =>
      parseOpeningRequest({
        ...LOCAL,
        stance: "servant",
        trueName: "两仪式",
        canonRole: { id: "fifth-saber", relation: "play" },
      }),
    /真名已经定了/u,
  );
});

void test("servant labels never carry the true name", () => {
  for (const role of FSN_CANON_ROLES) {
    assert.equal(new Set(role.threads.map(({ id }) => id)).size, role.threads.length);
    assert.equal(role.trueName !== undefined, role.stance === "servant");
    if (role.trueName !== undefined) assert.ok(!role.label.includes(role.trueName));
  }
});
