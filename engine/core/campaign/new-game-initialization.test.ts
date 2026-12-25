import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createInitialState } from "../state/state-store.ts";
import { initializeNewGame } from "./new-game-initialization.ts";

const PLAIN_OUTFIT = { label: "日常服装", details: "便于行动的普通衣物。" };

void describe("initializeNewGame", () => {
  void it("initializes a human protagonist campaign recipe", () => {
    const draft = createInitialState();
    const result = initializeNewGame(draft, {
      kind: "human-protagonist",
      campaign: { presetId: "fsn_2004_fuyuki" },
      protagonist: {
        actorId: "fuyuki-student",
        internalName: "你",
        publicIdentity: "不了解魔术的本地学生",
        background: "在冬木的异常夜晚前仍过着普通生活。",
        apparentAge: "高中生",
        gender: "女",
        outfit: PLAIN_OUTFIT,
        demeanor: "被异常逼到必须行动。",
        ordinaryItems: ["学生证", "手机"],
      },
      presence: { presentActorIds: ["fuyuki-student"] },
      knownFacts: [{ scope: "protagonist", text: "你不知道圣杯战争规则。" }],
      reason: "新手模式初始化普通人 protagonist",
    });

    const state = draft;
    const protagonist = state.public.actors["fuyuki-student"];

    assert.deepEqual(result.steps, [
      "reset-state",
      "configure-campaign",
      "setup-human-protagonist",
      "set-scene-presence",
      "record-known-fact",
    ]);
    assert.equal(result.playerActorId, "fuyuki-student");
    assert.equal(state.public.protagonistActorId, "fuyuki-student");
    assert.equal(state.public.protagonistGender, "女");
    assert.equal(state.public.campaign.timeline, "fsn");
    assert.equal(protagonist?.identity.publicIdentity, "不了解魔术的本地学生");
    assert.equal(protagonist?.servantForm, null);
    assert.deepEqual(state.public.scene.presentActorIds, ["fuyuki-student"]);
    assert.equal(
      state.public.memory.pinnedFacts.some((fact) => fact.text === "你不知道圣杯战争规则。"),
      true,
    );
    assert.ok(!state.public.memory.pinnedFacts.some((fact) => fact.text.includes("身份尚未锁定")));
  });

  void it("initializes servant protagonist secrets without revealing true name publicly", () => {
    const draft = createInitialState();
    initializeNewGame(draft, {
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
        name: "隐藏真名",
      },
      reason: "初始化玩家从者且隐藏真名",
    });

    const state = draft;
    const protagonist = state.public.actors["servant-saber"];

    assert.equal(state.public.protagonistActorId, "servant-saber");
    assert.equal(protagonist?.servantForm?.identity.trueName.status, "hidden");
    assert.equal(protagonist?.servantForm?.identity.trueName.display, "Saber");
    assert.deepEqual(
      state.secrets.facts.map(({ knownBy, markers }) => ({ knownBy, markers })),
      [{ knownBy: ["servant-saber"], markers: ["隐藏真名"] }],
    );
  });
});
