import type { SecretFact, State } from "../state/state.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { setScenePresence, upsertActor } from "../actor/actor.ts";
import { buildGmBrief } from "../state/public-projection.ts";
import { createInitialState } from "../state/state-store.ts";
import {
  assertNoSecretLeak,
  concealedIdentityNames,
  discloseFacts,
  guardedPhrases,
  recordSecrets,
} from "./secret-facts.ts";

const TRUE_NAME = "美狄亚";
const NOBLE_PHANTASM = {
  name: "Rule Breaker",
  rank: "C",
  kind: "对魔术宝具",
  status: "hidden",
  summary: "短剑形宝具，可强制解除魔力契约。",
} as const;

void test("a servant's identity stays out of public state until the protagonist learns it", () => {
  const draft = withCaster();
  const [name, noblePhantasm] = recordCaster(draft);
  assert.doesNotMatch(
    JSON.stringify(draft.public) + buildGmBrief(draft.public),
    /美狄亚|Rule Breaker/u,
  );
  assert.deepEqual(concealedIdentityNames(draft), [TRUE_NAME, NOBLE_PHANTASM.name]);

  discloseFacts(draft, { factIds: [name.id], actorIds: ["someone-else"] });
  assert.equal(casterForm(draft).identity.trueName.status, "hidden");

  discloseFacts(draft, {
    factIds: [name.id, noblePhantasm.id],
    actorIds: [draft.public.protagonistActorId],
  });
  assert.deepEqual(casterForm(draft).identity.trueName, { status: "revealed", display: TRUE_NAME });
  // 面板上未确认的占位宝具被替换，而不是多出一条。
  assert.deepEqual(casterForm(draft).noblePhantasms, [{ ...NOBLE_PHANTASM, status: "revealed" }]);
  assert.deepEqual(concealedIdentityNames(draft), []);
  assert.equal(draft.public.memory.eventLog.length, 2);
});

void test("disclosing the same fact twice does not record it twice", () => {
  const draft = withCaster();
  const [name] = recordCaster(draft);
  const input = { factIds: [name.id], actorIds: [draft.public.protagonistActorId] };
  discloseFacts(draft, input);
  discloseFacts(draft, { ...input, toEveryone: true });
  assert.equal(draft.public.memory.eventLog.length, 1);
});

void test("a name the protagonist already knows at registration goes straight to the panel", () => {
  const draft = withCaster();
  recordSecrets(draft, [
    {
      kind: "true-name",
      actorId: "caster",
      name: TRUE_NAME,
      knownBy: [draft.public.protagonistActorId],
    },
  ]);
  assert.equal(casterForm(draft).identity.trueName.display, TRUE_NAME);
});

void test("the protagonist's own true name can be written only while someone who knows it is present", () => {
  const draft = withCaster();
  const [name] = recordCaster(draft);
  draft.public.protagonistActorId = "caster";
  const present = (...others: string[]): void => {
    setScenePresence(draft, {
      presentActorIds: ["caster", ...others],
      allyActorIds: [],
      reason: "测试在场",
    });
  };
  upsertNpc(draft, "souichirou");
  upsertNpc(draft, "enemy");

  assert.ok(concealedIdentityNames(draft).includes(TRUE_NAME));
  discloseFacts(draft, { factIds: [name.id], actorIds: ["souichirou"] });
  present("enemy");
  assert.ok(concealedIdentityNames(draft).includes(TRUE_NAME));
  present("souichirou");
  assert.ok(!concealedIdentityNames(draft).includes(TRUE_NAME));
  assert.equal(casterForm(draft).identity.trueName.status, "hidden");

  discloseFacts(draft, { factIds: [name.id], actorIds: [], toEveryone: true });
  present("enemy");
  assert.ok(!concealedIdentityNames(draft).includes(TRUE_NAME));
  assert.equal(casterForm(draft).identity.trueName.status, "revealed");
});

void test("registering a true name again corrects it and keeps who knows", () => {
  const draft = withCaster();
  const [name] = recordCaster(draft);
  discloseFacts(draft, { factIds: [name.id], actorIds: ["souichirou"] });
  const { facts } = recordSecrets(draft, [
    { kind: "true-name", actorId: "caster", name: "喀耳刻", aliases: ["鹰之魔女"] },
  ]);
  assert.equal(facts[0]?.id, name.id);
  assert.deepEqual(facts[0]?.knownBy, ["caster", "souichirou"]);
  assert.deepEqual(facts[0]?.markers, ["喀耳刻", "鹰之魔女"]);
  assert.equal(draft.secrets.facts.length, 2);
});

void test("a plain secret is blocked in public state but not masked in prose", () => {
  const draft = withCaster();
  upsertNpc(draft, "souichirou");
  recordSecrets(draft, [
    { kind: "plain", text: "宗一郎受过暗杀训练。", knownBy: ["souichirou"], markers: ["暗杀训练"] },
  ]);
  const before = structuredClone(draft);
  draft.public.scene.presentActorIds.push("souichirou");
  assertNoSecretLeak(before, draft);
  draft.public.campaign.premise = "一名受过暗杀训练的教师";
  assert.throws(() => assertNoSecretLeak(before, draft), /暗杀训练.*disclose_fact/u);
  assert.deepEqual(concealedIdentityNames(draft), []);
  assert.deepEqual(guardedPhrases(draft), [{ phrase: "暗杀训练", source: "secret-1" }]);
});

void test("unknown facts, unknown actors and non-servants are refused", () => {
  const draft = withCaster();
  upsertNpc(draft, "souichirou");
  assert.throws(() => discloseFacts(draft, { factIds: ["secret-9"], actorIds: [] }), /secret-9/u);
  for (const [actorId, reason] of [
    ["ghost", /actor 不存在: ghost/u],
    ["souichirou", /actor 不是从者: souichirou/u],
  ] as const) {
    assert.throws(() => recordSecrets(draft, [{ kind: "true-name", actorId, name: "x" }]), reason);
  }
});

function recordCaster(draft: State): [SecretFact, SecretFact] {
  const [name, noblePhantasm] = recordSecrets(draft, [
    { kind: "true-name", actorId: "caster", name: TRUE_NAME },
    { kind: "noble-phantasm", actorId: "caster", noblePhantasm: NOBLE_PHANTASM },
  ]).facts;
  assert.ok(name !== undefined && noblePhantasm !== undefined);
  return [name, noblePhantasm];
}

function casterForm(draft: State): NonNullable<State["public"]["actors"][string]["servantForm"]> {
  const form = draft.public.actors["caster"]?.servantForm;
  assert.ok(form !== undefined && form !== null);
  return form;
}

function withCaster(): State {
  const draft = createInitialState();
  upsertActor(draft, {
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
      classSkills: [],
      personalSkills: [],
      noblePhantasms: [
        {
          name: "未确认宝具",
          rank: "none",
          kind: "对人宝具",
          status: "hidden",
          summary: "宝具真名与效果尚未确认",
        },
      ],
      spiritualCore: 100,
      mana: 90,
      spiritualCondition: "完好",
      masterActorId: null,
      masterName: null,
      contractStatus: "masterless",
      manaSupply: "sufficient",
      currentOrder: "守卫柳洞寺山门",
    },
    reason: "测试从者入场",
  });
  return draft;
}

function upsertNpc(draft: State, id: string): void {
  upsertActor(draft, {
    kind: "upsert-public-npc",
    npc: {
      id,
      kind: "human",
      internalName: id,
      publicIdentity: "教师",
      apparentAge: "三十岁左右",
      outfit: { label: "西装", details: "深色西装。" },
      demeanor: "寡言。",
      publicRoles: [{ kind: "social", label: "教师" }],
      relationshipToProtagonist: { stance: "neutral", summary: "认识。" },
      ordinaryItems: [],
    },
    reason: "测试 NPC 入场",
  });
}
