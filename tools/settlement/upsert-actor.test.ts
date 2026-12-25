import assert from "node:assert/strict";
import test from "node:test";

import { commitState, getState, resetState } from "../../engine/core/state/state-store.ts";
import { upsertActorTool } from "./upsert-actor.ts";

const CASTER = {
  id: "caster",
  internalName: "美狄亚",
  publicIdentity: "身份不明的从者",
  servant: {
    className: "Caster",
    parameters: {
      strength: "E",
      endurance: "D",
      agility: "C",
      mana: "A",
      luck: "B",
      noblePhantasm: "A",
    },
  },
};

const NOODLE_OWNER = {
  id: "zhou-liben",
  internalName: "周立本",
  publicIdentity: "面馆老板",
  ordinaryItems: ["菜刀"],
  commandSpells: 3,
};

void test("a servant needs only a class and parameters; the true name stays hidden", () => {
  resetState();
  upsertActorTool(CASTER);

  const actor = getState().public.actors["caster"];
  assert.equal(actor?.kind, "spirit");
  assert.equal(actor.presentation.renderName, "Caster");
  assert.deepEqual(actor.servantForm?.identity.trueName, { status: "hidden", display: "Caster" });
  assert.deepEqual(actor.servantForm.contract, { masterActorId: null, status: "masterless" });
  assert.equal(actor.servantForm.condition.mana.value, 100);
});

const withMaster = (masterActorId: string): object => ({
  ...CASTER,
  servant: { ...CASTER.servant, masterActorId },
});

void test("a servant may enter with a contract, but not with an unknown master", () => {
  resetState();
  upsertActorTool(NOODLE_OWNER);
  assert.throws(() => upsertActorTool(withMaster("nobody")), /actor nobody 不存在/u);
  upsertActorTool(withMaster("zhou-liben"));
  assert.deepEqual(getState().public.actors["caster"]?.servantForm?.contract, {
    masterActorId: "zhou-liben",
    status: "stable",
  });
});

void test("updating the profile keeps wounds, items and spent command spells", () => {
  resetState();
  upsertActorTool(NOODLE_OWNER);
  const state = getState();
  const owner = state.public.actors["zhou-liben"];
  assert.ok(owner);
  owner.condition.wounds.push({ id: "wound-1", text: "左臂骨折", severity: "severe" });
  owner.commandSpells = { total: 3, remaining: 1 };
  commitState(state);

  upsertActorTool({ id: "zhou-liben", publicIdentity: "退休刑警" });

  assert.deepEqual(getState().public.actors["zhou-liben"], {
    ...owner,
    identity: { ...owner.identity, publicIdentity: "退休刑警" },
  });
});

void test("partial magecraft is filled in; an update keeps the rest", () => {
  resetState();
  const { protagonistActorId: id } = getState().public;
  const magecraft = (): unknown => getState().public.actors[id]?.magecraft;
  upsertActorTool({ id, magecraft: { circuits: { count: "三条", quality: "E", od: 40 } } });
  assert.deepEqual(magecraft(), {
    circuits: { count: "三条", quality: "E", od: 40, status: "normal" },
    disciplines: [],
    affiliation: null,
  });

  upsertActorTool({ id, magecraft: { affiliation: "时钟塔" } });
  assert.deepEqual(magecraft(), {
    circuits: { count: "三条", quality: "E", od: 40, status: "normal" },
    disciplines: [],
    affiliation: "时钟塔",
  });

  upsertActorTool({ id, demeanor: "疲惫" });
  assert.notEqual(magecraft(), null);
});

void test("the protagonist's true name cannot be revealed by registering", () => {
  const { protagonistActorId: id } = resetState().public;
  assert.throws(
    () =>
      upsertActorTool({
        ...CASTER,
        id,
        servant: { ...CASTER.servant, trueNameStatus: "revealed" },
      }),
    /主角的真名不能靠登记公开/u,
  );
});

void test("invalid enums are reported with the allowed values", () => {
  resetState();
  assert.throws(
    () =>
      upsertActorTool({
        ...NOODLE_OWNER,
        relationshipToProtagonist: { stance: "close", summary: "熟人" },
      }),
    /relationshipToProtagonist\.stance 必须是允许值之一: self, ally, friendly/u,
  );
});
