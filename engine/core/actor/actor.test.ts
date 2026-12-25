import type { State } from "../state/state.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { buildGmBrief } from "../state/public-projection.ts";
import { createInitialState } from "../state/state-store.ts";
import { retireActor, setScenePresence, upsertActor } from "./actor.ts";

void test("upsertActor adds an entered NPC from safe public projection", () => {
  const draft = createInitialState();

  upsertActor(draft, {
    id: "tohsaka-rin",
    kind: "human",
    internalName: "远坂凛",
    publicIdentity: "穗群原学园二年A班学生，校内知名优等生。",
    apparentAge: "十七岁左右",
    outfit: { label: "穗群原学园制服", details: "红色外套与黑色长袜。" },
    demeanor: "优等生式的从容。",
    relationshipToProtagonist: { stance: "friendly", summary: "同校学生。" },
    ordinaryItems: [],
  });

  const publicState = draft.public;
  const actor = publicState.actors["tohsaka-rin"];
  assert.equal(actor?.presentation.internalName, "远坂凛");
  assert.equal(actor?.magecraft, null);
  assert.deepEqual(actor?.abilities, []);
  assert.equal(publicState.scene.presentActorIds.includes("tohsaka-rin"), false);
});

void test("a name and a public identity are enough to register someone", () => {
  const draft = createInitialState();

  upsertActor(draft, {
    id: "tohsaka-rin",
    internalName: "远坂凛",
    publicIdentity: "穗群原学园学生，当前与士郎同行调查的魔术师。",
  });

  const publicState = draft.public;
  const actor = publicState.actors["tohsaka-rin"];
  assert.equal(actor?.presentation.internalName, "远坂凛");
  assert.equal(actor?.presentation.renderName, "远坂凛");
  assert.equal(actor?.presentation.apparentAge, "玩家可见年龄未确认");
  assert.deepEqual(actor?.inventory.ordinaryItems, []);
  assert.equal(actor?.relationshipToProtagonist.stance, "neutral");
  assert.equal(publicState.scene.presentActorIds.includes("tohsaka-rin"), false);
});

void test("registration keeps a distinct player-facing render name", () => {
  const draft = createInitialState();

  upsertActor(draft, {
    id: "homurahara-duty-teacher",
    internalName: "Homurahara duty teacher",
    renderName: "值班老师",
    publicIdentity: "放学后仍在校内值班的穗群原学园教师。",
  });

  const actor = draft.public.actors["homurahara-duty-teacher"];
  assert.equal(actor?.presentation.internalName, "Homurahara duty teacher");
  assert.equal(actor?.presentation.renderName, "值班老师");
});

void test("an update changes only the fields it writes", () => {
  const draft = createInitialState();
  upsertTestCaster(draft);

  upsertActor(draft, {
    id: "caster",
    publicIdentity: "葛木的婚约者",
    servant: { personalSkills: [] },
  });

  const caster = draft.public.actors["caster"];
  assert.equal(caster?.identity.publicIdentity, "葛木的婚约者");
  assert.equal(caster.presentation.demeanor, "谨慎、孤高");
  assert.deepEqual(caster.servantForm?.skills.personalSkills, []);
  assert.equal(caster.servantForm.skills.classSkills[0]?.name, "阵地作成");
  assert.equal(caster.servantForm.condition.mana.value, 90);
});

void test("someone new needs a name and an identity, a new servant also a class", () => {
  const draft = createInitialState();
  const id = "stranger";
  assert.throws(() => upsertActor(draft, { id, internalName: "路人" }), /publicIdentity/u);
  assert.throws(
    () =>
      upsertActor(draft, {
        id,
        internalName: "路人",
        publicIdentity: "路人",
        servant: { className: "Caster" },
      }),
    /servant\.parameters/u,
  );
});

void test("mana, spiritual core and the contract cannot be reset by registering again", () => {
  const draft = createInitialState();
  upsertTestCaster(draft);
  for (const servant of [
    { mana: 100 },
    { spiritualCore: 50 },
    { masterActorId: draft.public.protagonistActorId },
  ]) {
    assert.throws(() => upsertActor(draft, { id: "caster", servant }), /不能靠重新登记改动/u);
  }
});

void test("upsertActor can replace protagonist setup skeleton", () => {
  const draft = createInitialState();

  upsertShirouProtagonist(draft, 40);

  const publicState = draft.public;
  assert.equal(
    publicState.actors[publicState.protagonistActorId]?.identity.publicIdentity,
    "卫宫士郎",
  );
  assert.match(buildGmBrief(publicState), /玩家角色：卫宫士郎 \/ human \/ 卫宫士郎/);
});

void test("GM brief separates human circuit aptitude from Od remaining percentage", () => {
  const draft = createInitialState();

  upsertShirouProtagonist(draft, 100);

  const brief = buildGmBrief(draft.public);
  assert.match(brief, /魔术回路27\/E；Od余量稳定（100%）/);
});

void test("GM brief separates servant mana parameter from mana remaining percentage", () => {
  const draft = createInitialState();

  upsertActor(draft, {
    id: draft.public.protagonistActorId,
    internalName: "Saber",
    publicIdentity: "玩家扮演的 Saber",
    apparentAge: "不明",
    outfit: { label: "蓝银甲胄", details: "灵装显现。" },
    demeanor: "克制而警惕。",
    servant: {
      className: "Saber",
      trueNameDisplay: "Saber",
      trueNameStatus: "hidden",
      parameters: {
        strength: "B",
        endurance: "C",
        agility: "C",
        mana: "A+",
        luck: "D",
        noblePhantasm: "A++",
      },
      classSkills: [],
      personalSkills: [],
      noblePhantasms: [],
      spiritualCore: 100,
      mana: 100,
    },
  });

  const brief = buildGmBrief(draft.public);
  assert.match(brief, /魔力余量稳定（100%；参数A\+）/);
});

void test("a servant without a render name never falls back to a hidden true name", () => {
  assert.equal(renderNameFor("hidden"), "Archer");
  assert.equal(renderNameFor("revealed"), "吉尔伽美什");
});

function renderNameFor(trueNameStatus: "hidden" | "revealed"): string | undefined {
  const draft = createInitialState();
  upsertActor(draft, {
    id: "servant-archer",
    internalName: "吉尔伽美什",
    publicIdentity: "金色铠甲的从者",
    apparentAge: "青年",
    outfit: { label: "金色铠甲", details: "灵装显现。" },
    demeanor: "傲慢。",
    servant: {
      className: "Archer",
      trueNameDisplay: trueNameStatus === "hidden" ? "Archer" : "吉尔伽美什",
      trueNameStatus,
      parameters: {
        strength: "B",
        endurance: "C",
        agility: "C",
        mana: "A",
        luck: "A",
        noblePhantasm: "EX",
      },
      classSkills: [],
      personalSkills: [],
      noblePhantasms: [],
      spiritualCore: 100,
      mana: 100,
    },
  });
  return draft.public.actors["servant-archer"]?.presentation.renderName;
}

function upsertShirouProtagonist(draft: State, od: number): void {
  upsertActor(draft, {
    id: draft.public.protagonistActorId,
    kind: "human",
    magecraft: {
      circuits: { count: "27", quality: "E", od, status: "normal" },
      disciplines: [
        { name: "强化", rank: "E", notes: "可强化物体结构。" },
        { name: "投影", rank: "E-", notes: "基础投影，稳定性低。" },
      ],
      affiliation: null,
    },
    publicIdentity: "卫宫士郎",
    internalName: "卫宫士郎",
    renderName: "卫宫士郎",
    apparentAge: "17岁",
    outfit: { label: "穗群原学园制服", details: "冬季制服。" },
    demeanor: "固执且容易主动帮忙。",
    ordinaryItems: [],
    abilities: ["强化魔术", "投影魔术"],
    relationshipToProtagonist: { stance: "self", summary: "玩家本人。" },
  });
}

function upsertTestCaster(draft: State): void {
  upsertTestCasterWithMaster(draft, undefined);
}

function upsertTestCasterWithMaster(draft: State, masterActorId: string | undefined): void {
  upsertActor(draft, {
    id: "caster",
    internalName: "Caster",
    publicIdentity: "柳洞寺驻留的从者",
    apparentAge: "不明",
    outfit: { label: "深紫色长袍与兜帽", details: "遮住面容" },
    demeanor: "谨慎、孤高",
    servant: {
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
      masterActorId,
    },
  });
}

void test("upsert-servant writes servant form with full parameter block", () => {
  const draft = createInitialState();

  upsertActor(draft, {
    id: "caster",
    internalName: "Caster",
    publicIdentity: "柳洞寺驻留的从者",
    apparentAge: "不明",
    outfit: { label: "深紫色长袍与兜帽", details: "遮住面容" },
    demeanor: "谨慎、孤高",
    servant: {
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
      noblePhantasms: [
        {
          name: "Rule Breaker",
          rank: "C",
          kind: "对魔术宝具",
          status: "hidden",
          summary: "短剑形宝具，可强制解除魔力契约",
        },
      ],
      spiritualCore: 100,
      mana: 90,
    },
  });

  const state = draft;
  const caster = state.public.actors["caster"];
  assert.notEqual(caster, undefined);
  assert.equal(caster?.kind, "spirit");
  assert.notEqual(caster?.servantForm, null);
  assert.equal(caster?.servantForm?.identity.className, "Caster");
  assert.equal(caster?.servantForm?.identity.trueName.status, "hidden");
  assert.equal(caster?.servantForm?.parameters.base.strength, "E");
  assert.equal(caster?.servantForm?.parameters.base.mana, "A+");
  assert.equal(caster?.servantForm?.skills.classSkills[0]?.name, "阵地作成");
  assert.equal(caster?.servantForm?.noblePhantasms[0]?.name, "Rule Breaker");
  assert.equal(caster?.servantForm?.noblePhantasms[0]?.status, "hidden");
  assert.equal(caster?.servantForm?.contract.status, "masterless");
  assert.equal(caster?.magecraft, null);
});

void test("retireActor protects whoever protagonistActorId points to, not a literal id", () => {
  const draft = createInitialState();
  upsertTestCaster(draft);
  // 模拟换主角：把主角指针指向 caster（种子 actor id 不再是主角）。
  draft.public.protagonistActorId = "caster";

  assert.throws(
    () => retireActor(draft, { actorId: "caster", reason: "试图退场当前主角" }),
    /不能 retire protagonist/,
  );
});

void test("retireActor removes a non-referenced actor from registry and scene", () => {
  const draft = createInitialState();
  upsertTestCaster(draft);
  setScenePresence(draft, {
    presentActorIds: [draft.public.protagonistActorId, "caster"],
    allyActorIds: [],
    reason: "Caster enters before retiring",
  });

  const result = retireActor(draft, { actorId: "caster", reason: "测试敌人退场" });
  const state = draft;

  assert.match(result.message, /caster/);
  assert.equal(state.public.actors["caster"], undefined);
  assert.deepEqual(state.public.scene.presentActorIds, [draft.public.protagonistActorId]);
});

void test("retireActor rejects actors referenced by master contracts", () => {
  const draft = createInitialState();
  upsertActor(draft, {
    id: "master",
    kind: "human",
    internalName: "御主",
    publicIdentity: "测试御主",
    apparentAge: "不明",
    outfit: { label: "便服", details: "测试" },
    demeanor: "谨慎",
    relationshipToProtagonist: { stance: "neutral", summary: "测试" },
    ordinaryItems: [],
  });
  upsertTestCasterWithMaster(draft, "master");

  assert.throws(
    () => retireActor(draft, { actorId: "master", reason: "仍被从者契约引用" }),
    /masterActorId/,
  );
});

void test("retireActor refuses an actor who still owns funds or holds debt", () => {
  const draft = createInitialState();
  upsertActor(draft, {
    id: "tohsaka-rin",
    kind: "human",
    internalName: "远坂凛",
    publicIdentity: "学生。",
    apparentAge: "十七",
    outfit: { label: "制服", details: "红外套。" },
    demeanor: "从容。",
    relationshipToProtagonist: { stance: "friendly", summary: "同校。" },
    ordinaryItems: [],
  });
  draft.public.economy.accessibleFunds.push({
    id: "rin-wallet",
    ownerActorId: "tohsaka-rin",
    label: "凛的钱包",
    amount: 5000,
    access: "held",
  });

  assert.throws(
    () => retireActor(draft, { actorId: "tohsaka-rin", reason: "资金未结算" }),
    /资金|结算/,
  );
});

function countActorReferences(state: State, actorId: string): Record<string, number> {
  return {
    "public.actors": state.public.actors[actorId] === undefined ? 0 : 1,
    "public.actorImpressions": state.public.actorImpressions[actorId] === undefined ? 0 : 1,
    "public.relationshipSignals": state.public.relationshipSignals.filter(
      (row) => row.actorId === actorId || row.targetActorId === actorId,
    ).length,
    "public.scene.presentActorIds": state.public.scene.presentActorIds.filter(
      (id) => id === actorId,
    ).length,
    "public.allyActorIds": state.public.allyActorIds.filter((id) => id === actorId).length,
    "secrets.actorStates.agenda": state.secrets.actorStates[actorId]?.agenda === undefined ? 0 : 1,
    "secrets.actorStates.knowledgeLens":
      state.secrets.actorStates[actorId]?.knowledgeLens === undefined ? 0 : 1,
    "secrets.relationshipSignals": state.secrets.relationshipSignals.filter(
      (row) => row.actorId === actorId || row.targetActorId === actorId,
    ).length,
  };
}

// 退场必须清空一个 actor 在所有侧表里的痕迹。当前 retireActor 只清了
// public.actors / secrets.actorSecrets / presentActorIds / allyActorIds，
// 漏了 impressions / agendas / knowledgeLenses / 两层 relationshipSignals。
// 这个测试故意覆盖全部侧表，应当暴露孤儿行。
void test("retireActor leaves no orphan rows in any actor-keyed side table", () => {
  const draft = createInitialState();
  upsertActor(draft, {
    id: "tohsaka-rin",
    kind: "human",
    internalName: "远坂凛",
    publicIdentity: "穗群原学园学生。",
    apparentAge: "十七岁左右",
    outfit: { label: "制服", details: "红色外套。" },
    demeanor: "从容。",
    relationshipToProtagonist: { stance: "friendly", summary: "同校学生。" },
    ordinaryItems: [],
  });
  setScenePresence(draft, {
    presentActorIds: [draft.public.protagonistActorId, "tohsaka-rin"],
    allyActorIds: ["tohsaka-rin"],
    reason: "present before retire",
  });

  draft.public.actorImpressions["tohsaka-rin"] = {
    actorId: "tohsaka-rin",
    presence: "清冷优等生。",
    actionStyle: "言简意赅。",
    relationshipPosture: "保持距离。",
    voiceMaterial: "「哼。」",
    updatedAt: "2004-02-01T08:00:00+09:00",
  };
  draft.public.relationshipSignals.push({
    id: "sig-public-1",
    actorId: "tohsaka-rin",
    targetActorId: draft.public.protagonistActorId,
    signal: "递出一枚宝石。",
    interpretation: "试探性的善意。",
    boundary: "公开",
    sourceEventId: null,
    visibility: "player-known",
  });
  draft.secrets.actorStates["tohsaka-rin"] = {
    actorId: "tohsaka-rin",
    agenda: {
      actorId: "tohsaka-rin",
      goal: "赢得圣杯战争。",
      fear: "主角受伤。",
      currentOrder: null,
    },
    knowledgeLens: {
      actorId: "tohsaka-rin",
      knows: ["主角是魔术师。"],
      suspects: [],
      falseBeliefs: [],
      forbiddenKnowledge: [],
    },
  };
  draft.secrets.relationshipSignals.push({
    id: "sig-secret-1",
    actorId: draft.public.protagonistActorId,
    targetActorId: "tohsaka-rin",
    signal: "主角私下提防她。",
    interpretation: "未公开的戒心。",
    boundary: "隐藏",
    sourceEventId: null,
    visibility: "secret",
  });

  retireActor(draft, { actorId: "tohsaka-rin", reason: "测试退场后无孤儿行" });

  const references = countActorReferences(draft, "tohsaka-rin");
  const leftover = Object.entries(references).filter(([, count]) => count > 0);
  assert.deepEqual(
    leftover,
    [],
    `退场后仍有侧表残留 tohsaka-rin：${leftover.map(([table, count]) => `${table}=${count}`).join(", ")}`,
  );
});

void test("setScenePresence updates current scene independently from actor registry", () => {
  const draft = createInitialState();
  upsertTestCaster(draft);

  const result = setScenePresence(draft, {
    presentActorIds: [draft.public.protagonistActorId, "caster"],
    allyActorIds: ["caster"],
    reason: "Caster enters the scene as temporary ally",
  });

  const publicState = draft.public;
  assert.equal(result.message, "场景在场 actor 已更新。");
  assert.deepEqual(publicState.scene.presentActorIds, [draft.public.protagonistActorId, "caster"]);
  assert.deepEqual(publicState.allyActorIds, ["caster"]);
});

void test("setScenePresence rejects unknown actors", () => {
  const draft = createInitialState();

  assert.throws(
    () =>
      setScenePresence(draft, {
        presentActorIds: [draft.public.protagonistActorId, "caster"],
        allyActorIds: [],
        reason: "unknown actor should fail",
      }),
    /presentActorIds 包含不存在的 actor: caster/,
  );
});
