import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cloneState, openStateSlot, resetState } from "../../engine/core/state/state-store.ts";
import { commitTurnTool } from "./commit-turn.ts";
import { setScenePresenceTool } from "./set-scene-presence.ts";
import { updateActorConditionTool } from "./update-actor-condition.ts";
import { updateEconomyTool } from "./update-economy.ts";
import { upsertActorTool } from "./upsert-actor.ts";

void describe("Fate state tool-level smoke flow", () => {
  void it("round-trips committed state through JSON into a new slot", () => {
    resetState();

    const moveResult = commitTurnTool({
      time: {
        kind: "travel",
        location: {
          region: "冬木市",
          site: "新都",
          detail: "駅前商店街",
          boundary: "normal",
        },
        elapsedMinutes: 30,
        reason: "smoke test moves to a known public location",
      },
      events: [],
    });
    assert.match(textOf(moveResult), /回合已提交/);

    const spendResult = updateEconomyTool({
      kind: "spend-money",
      purseId: "purse-actor-1-cash",
      amount: 1200,
      reason: "smoke test buys food during the move",
    });
    assert.match(textOf(spendResult), /资金已支出/);

    const woundResult = updateActorConditionTool({
      kind: "add-wound",
      actorId: "actor-1",
      severity: "minor",
      text: "左手手背擦伤。",
      source: "smoke test scripted scrape",
      recoverable: true,
    });
    assert.match(textOf(woundResult), /伤势已记录/);

    const beforeHydration = cloneState();
    const stored: unknown = JSON.parse(JSON.stringify(beforeHydration));
    const hydrated = openStateSlot(stored).state;

    assert.equal(hydrated.public.scene.location.site, "新都");
    assert.equal(hydrated.public.scene.location.detail, "駅前商店街");
    assert.equal(hydrated.public.economy.accessibleFunds[0]?.amount, 48800);
    assert.equal(hydrated.public.actors["actor-1"]?.condition.wounds[0]?.severity, "minor");
    assert.deepEqual(hydrated.public, beforeHydration.public);
  });

  void it("accepts minimal NPC skeletons through upsert_actor tool", () => {
    resetState();

    const result = upsertActorTool({
      kind: "ensure-public-npc",
      npc: {
        actorId: "tohsaka-rin",
        internalName: "远坂凛",
        publicIdentity: "穗群原学园学生，当前与士郎同行调查的魔术师。",
      },
      reason: "tool smoke test ensures a known NPC skeleton",
    });

    assert.match(textOf(result), /public npc skeleton 已写入：tohsaka-rin/);
    const state = cloneState();
    assert.equal(state.public.actors["tohsaka-rin"]?.presentation.internalName, "远坂凛");
    assert.equal(state.public.scene.presentActorIds.includes("tohsaka-rin"), false);
  });

  void it("accepts runtime servant setup through upsert_actor tool", () => {
    resetState();

    const result = upsertActorTool({
      kind: "upsert-servant",
      servant: {
        id: "caster",
        internalName: "Caster",
        publicIdentity: "柳洞寺驻留的从者",
        apparentAge: "不明",
        outfit: { label: "深紫色长袍与兜帽", details: "遮住面容" },
        demeanor: "谨慎、孤高",
        className: "Caster",
        trueNameDisplay: "Caster",
        trueNameStatus: "hidden",
        parameters: {
          strength: "E",
          endurance: "D",
          agility: "C",
          mana: "A+",
          luck: "B",
          noblePhantasm: "C",
        },
        classSkills: [{ name: "阵地作成", rank: "A", summary: "建造工房级别的魔术阵地" }],
        personalSkills: [{ name: "高速神言", rank: "A", summary: "无需咏唱发动大魔术" }],
        noblePhantasms: [],
        spiritualCore: 100,
        mana: 90,
        spiritualCondition: "完好",
        masterActorId: null,
        masterName: "葛木宗一郎",
        contractStatus: "masterless",
        manaSupply: "sufficient",
        currentOrder: "守卫柳洞寺山门",
      },
      reason: "tool smoke test servant setup",
    });

    assert.match(textOf(result), /从者已写入：caster/);
    const presenceResult = setScenePresenceTool({
      presentActorIds: ["actor-1", "caster"],
      allyActorIds: [],
      reason: "Caster enters scene",
    });
    assert.match(textOf(presenceResult), /场景在场 actor 已更新/);
    const state = cloneState();
    assert.equal(state.public.actors["caster"]?.servantForm?.identity.className, "Caster");
    assert.deepEqual(state.public.scene.presentActorIds, ["actor-1", "caster"]);
  });
});

function textOf(result: { content: Array<{ text: string }> }): string {
  return result.content.map((part) => part.text).join("\n");
}
