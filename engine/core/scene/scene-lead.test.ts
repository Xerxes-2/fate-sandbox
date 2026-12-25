import type { State } from "../state/state.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { commitTurnTool } from "../../../tools/settlement/commit-turn.ts";
import { initializeNewGameTool } from "../../../tools/settlement/initialize-new-game.ts";
import { upsertActorTool } from "../../../tools/settlement/upsert-actor.ts";
import { setScenePresence } from "../actor/actor.ts";
import { buildGmBrief } from "../state/public-projection.ts";
import { cloneState, resetState } from "../state/state-store.ts";
import { sceneLead } from "./scene-lead.ts";
import { updateScene } from "./scene.ts";

const SERVANT = "servant-saber";
const MASTER = "hakuno";
const PRIEST = "kirei";

function contractedServant(): State {
  resetState();
  initializeNewGameTool({
    kind: "servant-protagonist",
    campaign: { presetId: "extra_2032_seraph" },
    protagonist: {
      actorId: SERVANT,
      internalName: "Saber",
      publicIdentity: "真名未公开的 Saber",
      apparentAge: "青年",
      outfit: { label: "和服", details: "十二单。" },
      demeanor: "从容。",
      className: "Saber",
      trueNameDisplay: "Saber",
      trueNameStatus: "hidden",
    },
    reason: "从者开局",
  });
  for (const [id, name] of [
    [MASTER, "岸波白野"],
    [PRIEST, "言峰绮礼"],
  ]) {
    upsertActorTool({
      kind: "ensure-public-npc",
      npc: { id, internalName: name, renderName: name, publicIdentity: "学园里的人" },
      reason: "登记人物",
    });
  }
  commitTurnTool({
    time: { kind: "elapsed", elapsedMinutes: 1, reason: "契约成立" },
    events: [
      {
        kind: "change-contract",
        actorId: SERVANT,
        contract: {
          masterActorId: MASTER,
          masterName: "岸波白野",
          status: "stable",
          manaSupply: "sufficient",
        },
        reason: "契约成立",
      },
    ],
  });
  return cloneState();
}

function present(draft: State, ...ids: string[]): void {
  setScenePresence(draft, { presentActorIds: ids, allyActorIds: [], reason: "测试" });
}

void test("a contracted master leads while present, and the servant leads otherwise", () => {
  const draft = contractedServant();
  present(draft);
  assert.equal(sceneLead(draft.public), SERVANT);
  present(draft, MASTER);
  assert.equal(sceneLead(draft.public), MASTER);
  assert.match(buildGmBrief(draft.public), /牵头人：岸波白野（hakuno）。方向由此人定/u);
  const contract = draft.public.actors[SERVANT]?.servantForm?.contract;
  assert.ok(contract);
  contract.status = "cut";
  assert.equal(sceneLead(draft.public), SERVANT);
});

void test("the lead can change hands, and lapses when the reason for it is gone", () => {
  const draft = contractedServant();
  const pass = (leadActorId: string): unknown =>
    updateScene(draft, { kind: "pass-lead", leadActorId, reason: "你来指挥" });
  present(draft, MASTER);
  assert.throws(() => pass(PRIEST), /必须是在场人物/u);
  pass(SERVANT);
  assert.equal(sceneLead(draft.public), SERVANT);
  // 无关的人进出不影响换手。
  present(draft, MASTER, PRIEST);
  assert.equal(sceneLead(draft.public), SERVANT);
  // 御主离开又回来，回到平时的样子。
  present(draft, PRIEST);
  present(draft, PRIEST, MASTER);
  assert.equal(sceneLead(draft.public), MASTER);
  pass(PRIEST);
  assert.equal(sceneLead(draft.public), PRIEST);
  present(draft, MASTER);
  assert.equal(sceneLead(draft.public), MASTER);
  pass(MASTER);
  assert.equal(draft.public.scene.lead, null);
});
