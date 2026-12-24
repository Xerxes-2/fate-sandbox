import assert from "node:assert/strict";
import test from "node:test";

import { commitState, getState, resetState } from "../../engine/core/state/state-store.ts";
import { upsertActorTool } from "./upsert-actor.ts";

void test("upsertActorTool accepts omitted master fields for masterless servants", () => {
  resetState();

  const result = upsertActorTool({
    kind: "upsert-servant",
    servant: baseMasterlessServant(),
    reason: "测试无主从者工具输入",
  });

  assert.match(result.content[0]?.text ?? "", /从者已写入：masterless-caster/);
  const contract = getState().public.actors["masterless-caster"]?.servantForm?.contract;
  assert.equal(contract?.status, "masterless");
  assert.equal(contract?.masterActorId, null);
  assert.equal(contract?.masterName, null);
});

void test("upsertActorTool normalizes placeholder master fields for masterless servants", () => {
  resetState();

  upsertActorTool({
    kind: "upsert-servant",
    servant: {
      ...baseMasterlessServant(),
      masterActorId: "none",
      masterName: "无",
    },
    reason: "测试无主从者占位输入",
  });

  const contract = getState().public.actors["masterless-caster"]?.servantForm?.contract;
  assert.equal(contract?.masterActorId, null);
  assert.equal(contract?.masterName, null);
});

void test("upsertActorTool defaults omitted public NPC ordinary items", () => {
  resetState();

  upsertActorTool({
    kind: "upsert-public-npc",
    npc: {
      id: "ordinary-human",
      kind: "human",
      internalName: "普通市民",
      publicIdentity: "附近居民",
      apparentAge: "成年人",
      outfit: { label: "便服", details: "朴素的日常衣物。" },
      demeanor: "神情平静",
      publicRoles: [],
      relationshipToProtagonist: { stance: "neutral", summary: "尚不相识。" },
    },
    reason: "测试普通物品缺省值。",
  });

  assert.deepEqual(getState().public.actors["ordinary-human"]?.inventory.ordinaryItems, []);
});

void test("upsertActorTool preserves ensure-public-npc renderName", () => {
  resetState();

  upsertActorTool({
    kind: "ensure-public-npc",
    npc: {
      id: "homurahara-duty-teacher",
      internalName: "Homurahara duty teacher",
      renderName: "值班老师",
      publicIdentity: "放学后仍在校内值班的穗群原学园教师。",
    },
    reason: "确保工具入口保留玩家可见名称",
  });

  const presentation = getState().public.actors["homurahara-duty-teacher"]?.presentation;
  assert.equal(presentation?.internalName, "Homurahara duty teacher");
  assert.equal(presentation?.renderName, "值班老师");
});

void test("upsertActorTool defaults omitted public NPC master role fields", () => {
  resetState();

  upsertActorTool({
    kind: "ensure-public-npc",
    npc: {
      id: "moon-master",
      internalName: "未知御主",
      publicIdentity: "月之圣杯战争参赛者",
      publicRoles: [{ kind: "master" }],
    },
    reason: "测试 NPC Master role 缺省字段。",
  });

  const role = getState().public.actors["moon-master"]?.roles[0];
  assert.equal(role?.kind, "master");
  if (role?.kind !== "master") throw new Error("expected master role");
  assert.deepEqual(role.commandSpells, { total: 3, remaining: 3 });
  assert.deepEqual(role.contractedServantIds, []);
});

void test("upsertActorTool reports invalid servant enums in domain language", () => {
  resetState();

  assert.throws(
    () =>
      upsertActorTool({
        kind: "upsert-servant",
        servant: {
          ...baseMasterlessServant(),
          contractStatus: "free",
        },
        reason: "测试非法契约状态",
      }),
    /servant\.contractStatus 必须是允许值之一: stable, weak, cut, masterless/,
  );
});

void test("upsertActorTool reports invalid npc relationship stance in domain language", () => {
  resetState();

  assert.throws(
    () =>
      upsertActorTool({
        kind: "ensure-public-npc",
        npc: {
          id: "tohsaka-rin",
          internalName: "远坂凛",
          publicIdentity: "穗群原学园学生",
          relationshipToProtagonist: { stance: "close", summary: "关系尚未明确。" },
        },
        reason: "测试非法关系 stance",
      }),
    /npc\.relationshipToProtagonist\.stance 必须是允许值之一: self, ally, friendly, neutral, wary, hostile, unknown/,
  );
});

void test("upsertActorTool rejects revealed true name for protagonist servant setup", () => {
  resetState();

  assert.throws(
    () =>
      upsertActorTool({
        kind: "upsert-servant",
        servant: {
          ...baseMasterlessServant(),
          id: "actor-1",
          trueNameDisplay: "两仪式",
          trueNameStatus: "revealed",
        },
        reason: "测试玩家从者初始化真名泄露保护",
      }),
    /玩家从者初始化不得把 servant\.trueNameStatus 写成 revealed/,
  );
});

void test("upsertActorTool normalizes undefined protagonist setup optionals", () => {
  resetState();

  upsertActorTool({
    kind: "setup-protagonist",
    actor: {
      ...baseProtagonistActor(),
      roles: [{ kind: "master", commandSpells: undefined, contractedServantIds: undefined }],
      magecraft: { circuits: undefined, disciplines: undefined, affiliation: undefined },
    },
    reason: "测试模型传入 undefined 可选字段。",
  });

  const protagonist = getState().public.actors["actor-1"];
  const masterRole = protagonist?.roles[0];
  assert.equal(masterRole?.kind, "master");
  if (masterRole?.kind !== "master") throw new Error("expected master role");
  assert.deepEqual(masterRole.commandSpells, { total: 3, remaining: 3 });
  assert.deepEqual(masterRole.contractedServantIds, []);
  assert.equal(protagonist?.magecraft, null);
});

void test("upsertActorTool fills omitted magecraft discipline array", () => {
  resetState();

  upsertActorTool({
    kind: "setup-protagonist",
    actor: {
      ...baseProtagonistActor(),
      magecraft: {
        circuits: {
          count: "未确认",
          quality: "none",
          od: 100,
          status: "normal",
          traits: undefined,
        },
        disciplines: undefined,
        affiliation: undefined,
      },
    },
    reason: "测试魔术字段缺省数组归一化。",
  });

  const magecraft = getState().public.actors["actor-1"]?.magecraft;
  assert.deepEqual(magecraft?.disciplines, []);
  assert.deepEqual(magecraft?.circuits.traits, []);
  assert.equal(magecraft?.affiliation, null);
});

function baseProtagonistActor(): Record<string, unknown> {
  return {
    id: "actor-1",
    kind: "human",
    roles: [],
    magecraft: null,
    servantForm: null,
    identity: {
      publicIdentity: "月之圣杯战争参赛者",
      background: "月之圣杯战争参赛者",
      lockedFacts: [],
    },
    presentation: {
      internalName: "主人公",
      renderName: "主人公",
      apparentAge: "十几岁",
      outfit: { label: "旧校舍制服", details: "黑色学生制服。" },
      demeanor: "警惕但保持冷静",
    },
    condition: { wounds: [], afflictions: [], permanentEffects: [] },
    inventory: { ordinaryItems: [] },
    abilities: [],
    relationshipToProtagonist: { stance: "self", summary: "玩家角色本人。" },
  };
}

function baseMasterlessServant(): Record<string, unknown> {
  return {
    id: "masterless-caster",
    internalName: "Caster",
    publicIdentity: "身份不明的无主从者",
    apparentAge: "二十岁后半",
    outfit: { label: "长袍", details: "深蓝色连帽长袍。" },
    demeanor: "沉静寡言",
    className: "Caster",
    trueNameDisplay: "Caster",
    trueNameStatus: "hidden",
    parameters: {
      strength: "E",
      endurance: "D",
      agility: "C",
      mana: "A",
      luck: "B",
      noblePhantasm: "A",
    },
    classSkills: [{ name: "阵地作成", rank: "A", summary: "可建造魔术阵地。" }],
    personalSkills: [{ name: "高速神言", rank: "A", summary: "无需咏唱发动大魔术。" }],
    noblePhantasms: [],
    spiritualCore: 100,
    mana: 100,
    spiritualCondition: "完好",
    contractStatus: "masterless",
    manaSupply: "starved",
    currentOrder: "自主行动——寻找魔力源维持现界",
  };
}

const NOODLE_OWNER = {
  id: "zhou-liben",
  internalName: "周立本",
  publicIdentity: "面馆老板",
  apparentAge: "五十岁",
  outfit: { label: "围裙", details: "洗得发白的围裙。" },
  demeanor: "爽快",
  relationshipToProtagonist: { stance: "friendly", summary: "主角的雇主。" },
};

void test("re-registering an NPC updates the public profile and keeps everything else", () => {
  resetState();
  upsertActorTool({
    kind: "upsert-public-npc",
    npc: {
      ...NOODLE_OWNER,
      ordinaryItems: ["菜刀"],
      publicRoles: [{ kind: "master", commandSpells: { total: 3, remaining: 1 } }],
    },
    reason: "登场",
  });
  const wounded = getState();
  const wound = {
    id: "wound-1",
    text: "左臂骨折",
    severity: "severe" as const,
    recoverable: true,
    treatment: null,
  };
  wounded.public.actors["zhou-liben"]?.condition.wounds.push(wound);
  commitState(wounded);

  upsertActorTool({
    kind: "upsert-public-npc",
    npc: { ...NOODLE_OWNER, publicIdentity: "退休刑警", publicRoles: [{ kind: "master" }] },
    reason: "身份揭晓",
  });

  const actor = getState().public.actors["zhou-liben"];
  assert.equal(actor?.identity.publicIdentity, "退休刑警");
  assert.deepEqual(
    actor.condition.wounds.map((entry) => entry.text),
    ["左臂骨折"],
  );
  assert.deepEqual(actor.inventory.ordinaryItems, ["菜刀"]);
  const [role] = actor.roles;
  assert.equal(role?.kind === "master" ? role.commandSpells.remaining : undefined, 1);
});

void test("a servant keeps its servant form when only the public profile is rewritten", () => {
  resetState();
  upsertActorTool({ kind: "upsert-servant", servant: baseMasterlessServant(), reason: "登场" });
  upsertActorTool({
    kind: "upsert-public-npc",
    npc: { ...NOODLE_OWNER, id: "masterless-caster" },
    reason: "换了公开身份",
  });

  const actor = getState().public.actors["masterless-caster"];
  assert.equal(actor?.kind, "spirit");
  assert.equal(actor.servantForm?.identity.className, "Caster");
  assert.equal(actor.identity.publicIdentity, "面馆老板");
});

void test("upsert-public-npc refuses to overwrite the protagonist", () => {
  const { protagonistActorId } = resetState().public;
  assert.throws(
    () =>
      upsertActorTool({
        kind: "upsert-public-npc",
        npc: { ...NOODLE_OWNER, id: protagonistActorId },
        reason: "误写",
      }),
    /不能写主角/,
  );
});
