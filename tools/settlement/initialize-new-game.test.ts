import assert from "node:assert/strict";
import test from "node:test";

import { getState, resetState } from "../../engine/core/state/state-store.ts";
import { openingOptions } from "../../engine/prompt-assembly/opening-request.ts";
import { initializeNewGameTool, initializeNewGameToolDefinition } from "./initialize-new-game.ts";

void test("initializeNewGameTool initializes human protagonist and persists details", () => {
  resetState();

  const result = initializeNewGameTool({
    kind: "human-protagonist",
    campaign: { presetId: "fsn_2004_fuyuki" },
    protagonist: {
      actorId: "fuyuki-student",
      internalName: "你",
      publicIdentity: "不了解魔术的本地学生",
      background: "普通日常被异常打断。",
      apparentAge: "高中生",
      outfit: { label: "日常服装", details: "便于行动的普通衣物。" },
      demeanor: "谨慎而困惑。",
      ordinaryItems: ["手机", "学生证"],
    },
    presence: { presentActorIds: ["fuyuki-student"] },
    reason: "tool-level 初始化普通人 protagonist",
  });

  assert.match(textOf(result), /新游戏 state 已初始化/);
  const state = getState();
  assert.equal(state.public.protagonistActorId, "fuyuki-student");
  assert.deepEqual(state.public.scene.presentActorIds, ["fuyuki-student"]);
  assert.equal(
    state.public.actors["fuyuki-student"]?.identity.publicIdentity,
    "不了解魔术的本地学生",
  );
});

const openMage = (extra: Record<string, unknown>): void => {
  initializeNewGameTool({
    kind: "human-protagonist",
    campaign: { presetId: "fsn_2004_fuyuki" },
    protagonist: {
      actorId: "zhou-xu",
      internalName: "周叙",
      publicIdentity: "交换生",
      background: "没落的小魔术师家系。",
      apparentAge: "二十岁",
      outfit: { label: "日常服装", details: "外套。" },
      demeanor: "谨慎。",
      ...extra,
    },
    reason: "御主开局",
  });
};

void test("initializeNewGameTool registers command spells and circuits in one call", () => {
  resetState();
  const circuits = { count: "三条", quality: "E" };
  // 回路字段少套一层时也不能丢。
  for (const magecraft of [{ circuits }, circuits]) {
    openMage({ roles: [{ kind: "master" }], magecraft });
    const actor = getState().public.actors["zhou-xu"];
    assert.deepEqual(actor?.roles, [
      { kind: "master", commandSpells: { total: 3, remaining: 3 }, contractedServantIds: [] },
    ]);
    assert.deepEqual(actor?.magecraft, {
      circuits: { count: "三条", quality: "E", od: 100, status: "normal", traits: [] },
      disciplines: [],
      affiliation: null,
    });
  }

  openMage({});
  assert.deepEqual(getState().public.actors["zhou-xu"]?.roles, []);
  assert.equal(getState().public.actors["zhou-xu"]?.magecraft, null);
  assert.throws(
    () => openMage({ magecraft: { circuits: { count: "三条", quality: "很强" } } }),
    /quality/u,
  );
});

const open = (campaign: Record<string, unknown>): string => {
  resetState();
  return textOf(
    initializeNewGameTool({
      kind: "servant-protagonist",
      campaign: { presetId: "fsf_2008_snowfield", ...campaign },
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
      reason: "验证开局时间",
    }),
  );
};

void test("initializeNewGameTool keeps the preset start unless the player asked for one", () => {
  // 顶层 startedAt 不再是字段：模型自己挑的日期不会生效。
  const byPreset = open({ startedAt: "2008-10-18T05:40:00Z" });
  assert.equal(getState().public.clock.currentAt, "2008-06-03T03:00:00.000Z");
  assert.match(byPreset, /openingHooks[^]*从者：[^]*御主站在面前/u);
  assert.doesNotMatch(byPreset, /普通人：/u);

  open({ startOverride: { startedAt: "2008-10-18T05:40:00Z", playerRequest: "十月开局" } });
  assert.equal(getState().public.clock.currentAt, "2008-10-18T05:40:00.000Z");
});

void test("initializeNewGameTool rejects a one-segment player actor id", () => {
  resetState();

  assert.throws(
    () =>
      initializeNewGameTool({
        kind: "human-protagonist",
        campaign: { presetId: "fsn_2004_fuyuki" },
        protagonist: {
          actorId: "player",
          internalName: "你",
          publicIdentity: "身份待定",
          background: "开局身份仍在确认。",
          apparentAge: "青年",
          outfit: { label: "日常服装", details: "普通衣物。" },
          demeanor: "谨慎。",
        },
        reason: "验证玩家 actor id 契约",
      }),
    /protagonist\.actorId/,
  );
});

void test("initializeNewGameTool initializes servant protagonist hidden true name", () => {
  resetState();
  initializeNewGameTool({
    kind: "servant-protagonist",
    campaign: { presetId: "fsf_2008_snowfield" },
    protagonist: {
      actorId: "servant-saber",
      internalName: "Saber",
      publicIdentity: "刚现界且真名未公开的 Saber",
      apparentAge: "青年",
      outfit: { label: "战斗礼装", details: "灵基投影出的轻甲。" },
      demeanor: "警戒而克制。",
      className: "Saber",
      trueNameDisplay: "Saber",
      trueNameStatus: "hidden",
    },
    hiddenTrueName: {
      value: "隐藏真名",
      revealConditions: ["剧情内提出可验证证据"],
    },
    reason: "tool-level 初始化玩家从者并隐藏真名",
  });

  const state = getState();
  assert.equal(state.public.protagonistActorId, "servant-saber");
  assert.equal(
    state.public.actors["servant-saber"]?.servantForm?.identity.trueName.status,
    "hidden",
  );
  assert.equal(state.secrets.actorStates["servant-saber"]?.secrets !== undefined, true);
});

void test("initializeNewGameTool rejects public revealed servant protagonist true name", () => {
  resetState();

  assert.throws(
    () =>
      initializeNewGameTool({
        kind: "servant-protagonist",
        campaign: { presetId: "fsf_2008_snowfield" },
        protagonist: {
          actorId: "servant-saber",
          internalName: "Saber",
          publicIdentity: "真名不该公开的 Saber",
          apparentAge: "青年",
          outfit: { label: "战斗礼装", details: "灵基投影出的轻甲。" },
          demeanor: "警戒而克制。",
          className: "Saber",
          trueNameDisplay: "两仪式",
          trueNameStatus: "revealed",
        },
        reason: "tool-level 测试拒绝开局公开真名",
      }),
    /protagonist.trueNameStatus/,
  );
});

void test("initializeNewGameTool coerces scalar reveal conditions into an array", () => {
  resetState();

  initializeNewGameTool({
    kind: "servant-protagonist",
    campaign: { presetId: "fsf_2008_snowfield" },
    protagonist: {
      actorId: "servant-saber",
      internalName: "Saber",
      publicIdentity: "刚现界且真名未公开的 Saber",
      apparentAge: "青年",
      outfit: { label: "战斗礼装", details: "灵基投影出的轻甲。" },
      demeanor: "警戒而克制。",
      className: "Saber",
      trueNameDisplay: "Saber",
      trueNameStatus: "hidden",
    },
    // TypeBox Convert 的系统性宽容：标量字符串自动包装为单元素数组。
    hiddenTrueName: { value: "隐藏真名", revealConditions: "剧情内证据" },
    reason: "tool-level 测试标量 revealConditions coercion",
  });

  const trueName = getState().secrets.actorStates["servant-saber"]?.secrets?.trueName;
  assert.equal(trueName?.value, "隐藏真名");
  assert.deepEqual(trueName?.revealConditions, ["剧情内证据"]);
});

function textOf(result: { content: Array<{ text: string }> }): string {
  return result.content.map((part) => part.text).join("\n");
}

void test("the tool lists every worldline the opening form offers", () => {
  const parameters = JSON.stringify(initializeNewGameToolDefinition.parameters);
  for (const { id } of openingOptions().presets) {
    assert.ok(parameters.includes(id), id);
  }
});
