import type { State } from "../state/state.ts";
import type { ServantFormEvent } from "./servant-schema.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { commitTurnTool } from "../../../tools/settlement/commit-turn.ts";
import { upsertActorTool } from "../../../tools/settlement/upsert-actor.ts";
import { buildGmBrief, buildStatusMarkdown } from "../state/public-projection.ts";
import { cloneState, getState, resetState } from "../state/state-store.ts";
import { boundMaster, masterRole } from "./contract.ts";

const SERVANT = "saber";
const MASTER = "hakuno";

function setup(): void {
  resetState();
  upsertActorTool({
    kind: "ensure-public-npc",
    npc: { id: MASTER, internalName: "岸波白野", publicIdentity: "学生" },
    reason: "登记",
  });
  upsertActorTool({
    kind: "upsert-servant",
    servant: {
      id: SERVANT,
      internalName: "Saber",
      publicIdentity: "剑士",
      apparentAge: "青年",
      outfit: { label: "和服", details: "十二单。" },
      demeanor: "从容",
      className: "Saber",
      trueNameDisplay: "Saber",
      trueNameStatus: "hidden",
      parameters: {
        strength: "C",
        endurance: "C",
        agility: "A",
        mana: "C",
        luck: "B",
        noblePhantasm: "EX",
      },
      classSkills: [],
      personalSkills: [],
      noblePhantasms: [],
      spiritualCore: 100,
      mana: 100,
      spiritualCondition: "完好",
      contractStatus: "masterless",
      manaSupply: "starved",
      currentOrder: "无",
    },
    reason: "登记",
  });
}

function commitServantEvent(event: ServantFormEvent): void {
  commitTurnTool({
    time: { kind: "elapsed", elapsedMinutes: 1, reason: event.reason },
    events: [event],
  });
}

function changeContract(
  status: "stable" | "cut",
  extra: Partial<Extract<ServantFormEvent, { kind: "change-contract" }>> = {},
): void {
  commitServantEvent({
    kind: "change-contract",
    actorId: SERVANT,
    contract: {
      masterActorId: MASTER,
      masterName: "岸波白野",
      status,
      manaSupply: "sufficient",
    },
    reason: "契约变化",
    ...extra,
  });
}

function command(text: string): void {
  commitServantEvent({
    kind: "use-command-spell",
    actorId: SERVANT,
    command: text,
    reason: "御主下令",
  });
}

function withScene(presentActorIds: string[]): State {
  const state = cloneState();
  state.public.scene.presentActorIds = [state.public.protagonistActorId, ...presentActorIds];
  return state;
}

void test("a command spell needs a contract and a stroke, and the order is kept", () => {
  setup();
  assert.throws(() => command("过来"), /没有有效契约/u);
  changeContract("stable");
  assert.throws(() => command("过来"), /没有可用的令咒/u);

  changeContract("stable", { newCommandSpells: 2 });
  command("不许伤害樱");
  command("回到我身边");
  assert.throws(() => command("再来一次"), /没有可用的令咒/u);

  const { actors } = getState().public;
  assert.deepEqual(masterRole(actors[MASTER])?.commandSpells, { total: 2, remaining: 0 });
  assert.match(
    buildGmBrief(withScene([SERVANT]).public),
    /契约：Saber的御主是岸波白野，令咒剩 0\/2 划，令咒下过的命令：不许伤害樱；回到我身边/u,
  );

  changeContract("cut");
  assert.equal(boundMaster(getState().public, SERVANT), null);
  assert.throws(() => command("过来"), /没有有效契约/u);
});

void test("the player panel shows only the protagonist's own contract", () => {
  setup();
  changeContract("stable", { newCommandSpells: 3 });
  const state = withScene([SERVANT, MASTER]);
  assert.doesNotMatch(buildStatusMarkdown(state.public), /令咒/u);
  state.public.protagonistActorId = MASTER;
  assert.match(buildStatusMarkdown(state.public), /令咒剩 3\/3 划/u);
});

void test("re-registering a master neither refills nor drops command spells", () => {
  setup();
  changeContract("stable", { newCommandSpells: 3 });
  command("回到我身边");
  const register = (publicRoles: unknown[]): unknown =>
    upsertActorTool({
      kind: "upsert-public-npc",
      npc: {
        id: MASTER,
        internalName: "岸波白野",
        publicIdentity: "御主",
        apparentAge: "十七",
        outfit: { label: "制服", details: "月海原学园制服。" },
        demeanor: "平静",
        publicRoles,
        relationshipToProtagonist: { stance: "ally", summary: "御主" },
      },
      reason: "更新资料",
    });
  register([{ kind: "social", label: "学生" }]);
  assert.equal(masterRole(getState().public.actors[MASTER])?.commandSpells.remaining, 2);
  assert.throws(
    () => register([{ kind: "master", commandSpells: { total: 3, remaining: 3 } }]),
    /不能靠重新登记改动/u,
  );
});

void test("a valid contract names a master other than the servant", () => {
  setup();
  const contract = { masterName: null, status: "stable", manaSupply: "sufficient" } as const;
  for (const masterActorId of [null, SERVANT]) {
    assert.throws(() => changeContract("stable", { contract: { ...contract, masterActorId } }));
  }
});
