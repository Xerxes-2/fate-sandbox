import type { FateParams, NoblePhantasm, PublicActorState, State } from "../state/state.ts";
import type { CombatExchangeInput } from "./combat-exchange-schema.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../state/state-store.ts";
import { formatCombatExchange, OUTCOME_ODDS, resolveCombatExchange } from "./combat-exchange.ts";
import { assessCombatOdds } from "./combat-odds.ts";

const INPUT: CombatExchangeInput = {
  actorId: "saber",
  opponentId: "rider",
  intent: "正面逼退 Rider",
  goal: "defeat",
  actorParameter: "strength",
  opponentParameter: "strength",
  stakes: { onWin: "Rider 退到桥的另一头", onLoss: "Saber 被逼到栏杆边" },
};

function duel(
  saber: Partial<FateParams>,
  rider: Partial<FateParams>,
  phantasms: { saber?: NoblePhantasm[]; rider?: NoblePhantasm[] } = {},
): State {
  const draft = createInitialState();
  insertActor(
    draft,
    servantActor("saber", "Saber", { ...weakParams(), ...saber }, phantasms.saber),
  );
  insertActor(
    draft,
    servantActor("rider", "Rider", { ...weakParams(), ...rider }, phantasms.rider),
  );
  return draft;
}

function position(draft: State, overrides: Partial<CombatExchangeInput> = {}): string {
  return assessCombatOdds(draft.public, { ...INPUT, ...overrides }).position;
}

function phantasm(name: string, rank: NoblePhantasm["rank"]): NoblePhantasm {
  return { name, rank, kind: "对人宝具", status: "revealed", summary: "测试用。" };
}

function actorOf(draft: State, id: string): PublicActorState {
  const actor = draft.public.actors[id];
  assert.ok(actor);
  return actor;
}

/** 换不同的种子反复裁决同一场交锋。 */
function outcomes(
  make: () => State,
  input: CombatExchangeInput,
  count: number,
): Map<string, number> {
  const tally = new Map<string, number>();
  for (let seed = 1; seed <= count; seed += 1) {
    const draft = make();
    draft.meta.rngSeed = seed;
    const { outcome } = resolveCombatExchange(draft, input).record;
    tally.set(outcome, (tally.get(outcome) ?? 0) + 1);
  }
  return tally;
}

void test("rank difference sets the position", () => {
  assert.equal(position(duel({ strength: "A" }, { strength: "C" })), "dominant");
  assert.equal(position(duel({ strength: "B" }, { strength: "C" })), "ahead");
  assert.equal(position(duel({}, {})), "even");
  assert.equal(position(duel({ strength: "B-" }, { strength: "B" })), "behind");
  assert.equal(position(duel({}, { strength: "A" })), "hopeless");
  assert.equal(position(duel({ strength: "unknown" }, { strength: "A" })), "even");
});

void test("a human cannot beat a servant in good shape, whatever they bring", () => {
  const draft = duel({}, {});
  const { protagonistActorId } = draft.public;
  const human = actorOf(draft, protagonistActorId);
  human.magecraft = {
    circuits: { count: "多", quality: "A", od: 100, status: "normal", traits: [] },
    disciplines: [{ name: "强化", rank: "A", notes: "测试" }],
    affiliation: null,
  };
  const all: Partial<CombatExchangeInput> = {
    actorId: protagonistActorId,
    actorParameter: "mana",
    edges: [{ side: "actor", basis: "强化", how: "强化拳头" }],
    spend: "mana",
  };
  assert.equal(position(draft, all), "hopeless");
  assert.equal(position(draft, { ...all, goal: "escape" }), "behind");
  human.magecraft = null;
  human.abilities = [{ id: "a", label: "剑道", summary: "剑道三段" }];
  assert.equal(
    position(draft, {
      ...all,
      spend: "none",
      edges: [{ side: "actor", basis: "剑道", how: "先手一击" }],
    }),
    "hopeless",
  );
});

void test("an easier goal and spent resources each move the position", () => {
  const draft = duel({}, { strength: "A" });
  assert.equal(position(draft, { goal: "escape" }), "behind");
  assert.equal(position(draft, { goal: "escape", spend: "mana" }), "even");
});

void test("a plus counts only in the moment something is staked", () => {
  const draft = duel({ strength: "B+" }, { strength: "A" });
  assert.equal(position(draft), "behind");
  // 投入本身一档，「+」再一档。
  assert.equal(position(draft, { spend: "mana" }), "ahead");
});

void test("wounds and exhaustion weigh on whoever carries them", () => {
  const draft = duel({}, {});
  actorOf(draft, "rider").condition.wounds.push({
    id: "w",
    severity: "severe",
    text: "左肩贯穿",
    treatment: "无",
    recoverable: true,
  });
  assert.equal(position(draft), "ahead");
  const mana = actorOf(draft, "saber").servantForm?.condition.mana;
  assert.ok(mana);
  mana.value = 10;
  assert.equal(position(draft), "even");
});

void test("an edge must name something on record, one per side", () => {
  const draft = duel({}, {});
  const edge = { side: "actor", basis: "风王结界", how: "看不见剑身" } as const;
  assert.throws(() => position(draft, { edges: [edge] }), /没有登记过/u);
  const servant = actorOf(draft, "saber").servantForm;
  assert.ok(servant);
  servant.skills.personalSkills.push({ name: "风王结界", rank: "C", summary: "隐藏剑身" });
  assert.equal(position(draft, { edges: [edge] }), "ahead");
  assert.throws(() => position(draft, { edges: [edge, edge] }), /每一方最多一条/u);
});

void test("only a noble phantasm EX overwhelms, a parameter EX does not", () => {
  assert.equal(position(duel({ strength: "EX" }, { strength: "B" })), "even");
  const draft = duel(
    {},
    {},
    { saber: [phantasm("乖离剑", "EX")], rider: [phantasm("骑英之缰绳", "A+")] },
  );
  const clash = { actorParameter: "noblePhantasm", opponentParameter: "noblePhantasm" } as const;
  assert.equal(position(draft, clash), "dominant");
});

void test("a noble phantasm must be picked, in range, and paid for", () => {
  const draft = duel({}, {}, { saber: [phantasm("无限剑制", "E~A++"), phantasm("干将莫邪", "C")] });
  const release = { ...INPUT, actorParameter: "noblePhantasm" } as const;
  assert.throws(() => resolveCombatExchange(draft, release), /actorNoblePhantasmName/u);
  const named = { ...release, actorNoblePhantasmName: "无限剑制" };
  assert.throws(() => resolveCombatExchange(draft, named), /actorNoblePhantasmRelease/u);
  assert.throws(
    () => resolveCombatExchange(draft, { ...named, actorNoblePhantasmRelease: "EX" }),
    /E~A\+\+ 之内/u,
  );
  const mana = actorOf(draft, "saber").servantForm?.condition.mana;
  assert.ok(mana);
  mana.value = 30;
  const full: CombatExchangeInput = { ...named, actorNoblePhantasmRelease: "A" };
  assert.throws(() => resolveCombatExchange(draft, full), /付不起/u);
  assert.equal(mana.value, 30);
  mana.value = 100;
  resolveCombatExchange(draft, full);
  assert.ok(mana.value <= 60);
  assert.ok(draft.public.obligations.some(({ kind }) => kind === "memory"));
});

void test("a command spell is taken from the master at once", () => {
  const draft = duel({}, {});
  const { protagonistActorId } = draft.public;
  const master = actorOf(draft, protagonistActorId);
  master.roles.push({ kind: "master", commandSpells: { total: 3, remaining: 1 } });
  const servant = actorOf(draft, "saber").servantForm;
  assert.ok(servant);
  servant.contract = {
    masterActorId: protagonistActorId,
    masterName: null,
    status: "stable",
    manaSupply: "sufficient",
  };
  resolveCombatExchange(draft, { ...INPUT, spend: "command-spell" });
  assert.deepEqual(master.roles[0], {
    kind: "master",
    commandSpells: { total: 3, remaining: 0 },
  });
  assert.equal(servant.commandsReceived[0]?.command, INPUT.intent);
  draft.public.exchanges = [];
  assert.throws(
    () => resolveCombatExchange(draft, { ...INPUT, spend: "command-spell" }),
    /没有可用的令咒/u,
  );
});

void test("every position's odds add up, and a hopeless fight is never won", () => {
  for (const odds of Object.values(OUTCOME_ODDS)) {
    assert.equal(
      odds.reduce((sum, [, chance]) => sum + chance, 0),
      100,
    );
  }
  const tally = outcomes(() => duel({}, { strength: "A" }), INPUT, 300);
  assert.deepEqual(new Set(tally.keys()), new Set(["shift", "loss"]));
});

void test("an even fight can go any way", () => {
  const tally = outcomes(() => duel({}, {}), INPUT, 300);
  assert.deepEqual(new Set(tally.keys()), new Set(["win", "win-at-cost", "shift", "loss"]));
});

void test("the same pair is rolled once per turn, from either side", () => {
  const draft = duel({}, {});
  const { record } = resolveCombatExchange(draft, INPUT);
  assert.match(formatCombatExchange(record), /^Saber 对 Rider：相当 · /u);
  assert.throws(() => resolveCombatExchange(draft, INPUT), /不能重掷/u);
  assert.throws(
    () => resolveCombatExchange(draft, { ...INPUT, actorId: "rider", opponentId: "saber" }),
    /不能重掷/u,
  );
});

void test("the protagonist is always the acting side", () => {
  const draft = duel({}, {});
  assert.throws(
    () => resolveCombatExchange(draft, { ...INPUT, opponentId: draft.public.protagonistActorId }),
    /必须写在 actorId/u,
  );
});

void test("a loss lands the stated stake and a wound", () => {
  for (let seed = 1; seed <= 50; seed += 1) {
    const draft = duel({}, { strength: "A" });
    draft.meta.rngSeed = seed;
    const { record, landings } = resolveCombatExchange(draft, INPUT);
    if (record.outcome !== "loss") continue;
    assert.deepEqual(
      landings.map(({ kind }) => kind),
      ["actor-condition", "scene-threat"],
    );
    assert.match(landings[1]?.summary ?? "", /栏杆边/u);
    assert.equal(draft.public.obligations.length, 2);
    return;
  }
  assert.fail("50 个种子里没有掷出吃亏。");
});

function insertActor(draft: State, actor: PublicActorState): void {
  draft.public.actors[actor.id] = actor;
}

function servantActor(
  id: string,
  internalName: string,
  parameters: FateParams,
  noblePhantasms: NoblePhantasm[] = [],
): PublicActorState {
  return {
    id,
    kind: "spirit",
    origin: "测试英灵",
    roles: [],
    magecraft: null,
    servantForm: {
      identity: {
        className: "Saber",
        trueName: { status: "hidden", display: "Saber" },
        locked: true,
      },
      condition: {
        spiritualCore: { value: 100 },
        mana: { value: 100 },
        spiritualCondition: "完好",
        permanentDefects: [],
      },
      contract: {
        masterActorId: null,
        masterName: null,
        status: "masterless",
        manaSupply: "sufficient",
      },
      commandsReceived: [],
      parameters: { base: parameters, modifiers: [], baseLocked: true },
      skills: { classSkills: [], personalSkills: [] },
      noblePhantasms,
      currentOrder: "测试交锋",
    },
    identity: { publicIdentity: internalName, background: "测试 actor", lockedFacts: [] },
    presentation: {
      internalName,
      renderName: internalName,
      apparentAge: "未知",
      outfit: { label: "测试服装", details: "测试用。" },
      demeanor: "测试状态",
    },
    condition: { wounds: [], afflictions: [], permanentEffects: [] },
    inventory: { ordinaryItems: [] },
    abilities: [],
    relationshipToProtagonist: { stance: "neutral", summary: "测试关系。" },
  };
}

function weakParams(): FateParams {
  return {
    strength: "C",
    endurance: "C",
    agility: "C",
    mana: "C",
    luck: "D",
    noblePhantasm: "C",
  };
}
