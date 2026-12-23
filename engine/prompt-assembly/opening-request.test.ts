import assert from "node:assert/strict";
import test from "node:test";

import { openingInvocation, openingOptions, parseOpeningRequest } from "./opening-request.ts";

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
