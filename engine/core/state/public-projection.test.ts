import type { TrackedItemState } from "./state.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { buildGmBrief, buildInventoryMarkdown, buildStatusMarkdown } from "./public-projection.ts";
import { createInitialState } from "./state-store.ts";

void test("buildGmBrief throws when protagonist is missing", () => {
  const draft = createInitialState();
  const publicState = draft.public;

  assert.throws(
    () => buildGmBrief({ ...publicState, actors: {} }),
    new RegExp(`GM brief failed: protagonist ${publicState.protagonistActorId} missing`),
  );
});

void test("GM brief shows special boundaries; status markdown hides them", () => {
  const draft = createInitialState();
  const publicState = draft.public;
  publicState.scene.location = {
    region: "冬木市",
    site: "深山镇",
    detail: "卫宫邸",
    boundary: "bounded-field",
  };

  assert.match(buildGmBrief(publicState), /地点：冬木市 · 深山镇 · 卫宫邸（bounded-field）/);
  assert.match(buildStatusMarkdown(publicState), /- 地点：冬木市 · 深山镇 · 卫宫邸\n/);

  publicState.scene.location.boundary = "normal";
  assert.match(buildGmBrief(publicState), /地点：冬木市 · 深山镇 · 卫宫邸\n/);

  publicState.scene.location.detail = "";
  assert.match(buildGmBrief(publicState), /地点：冬木市 · 深山镇\n/);
});

void test("GM brief exposes canonical actor ids for domain tools", () => {
  const draft = createInitialState();
  const publicState = draft.public;
  const seed = publicState.actors[publicState.protagonistActorId];
  if (seed === undefined) throw new Error("seed protagonist missing");
  seed.presentation.renderName = "Saber";

  publicState.actors["ayaka-sajyou"] = {
    ...structuredClone(seed),
    id: "ayaka-sajyou",
    presentation: { ...structuredClone(seed.presentation), renderName: "绫香·沙条" },
  };
  publicState.actors["false-assassin"] = {
    ...structuredClone(seed),
    id: "false-assassin",
    presentation: { ...structuredClone(seed.presentation), renderName: "Assassin" },
  };
  publicState.scene.presentActorIds = [publicState.protagonistActorId, "ayaka-sajyou"];

  assert.match(
    buildGmBrief(publicState),
    new RegExp(
      `Actor ID 索引[^\\n]*${publicState.protagonistActorId}=Saber \\[玩家角色, 在场\\][^\\n]*ayaka-sajyou=绫香·沙条 \\[在场\\][^\\n]*false-assassin=Assassin \\[未在场\\]`,
    ),
  );
});

void test("GM brief lists only unresolved objectives", () => {
  const draft = createInitialState();
  const publicState = draft.public;
  publicState.scene.objectives = [
    { id: "obj-1", summary: "确认教会的中立立场", status: "active" },
    { id: "obj-2", summary: "已完成的旧目标", status: "resolved" },
    { id: "obj-3", summary: "受阻的调查", status: "blocked" },
  ];

  assert.match(buildGmBrief(publicState), /当前目标：obj-1: 确认教会的中立立场；obj-3: 受阻的调查/);
  assert.doesNotMatch(buildGmBrief(publicState), /已完成的旧目标/);

  publicState.scene.objectives = publicState.scene.objectives.map((objective) => ({
    ...objective,
    status: "resolved" as const,
  }));
  assert.match(buildGmBrief(publicState), /当前目标：无/);
});

void test("threat ids reach the GM brief; the player panel shows plain Chinese", () => {
  const draft = createInitialState();
  const publicState = draft.public;

  assert.match(buildGmBrief(publicState), /当前威胁：无/);
  assert.match(buildStatusMarkdown(publicState), /- 威胁：无/);
  // 无威胁时路由提示明确禁用 clear-threat。
  assert.match(buildGmBrief(publicState), /威胁清除规则：[^\n]*不要使用 clear-threat/);

  publicState.scene.threats = [
    { id: "threat-1", summary: "影子在街区徘徊", severity: "high" },
    { id: "threat-2", summary: "魔力反应残留", severity: "low" },
  ];
  // id 露出（跟 objective 一致），供 clear-threat 用 threatId / threatSummary 寻址。
  assert.match(
    buildGmBrief(publicState),
    /当前威胁：threat-1 \[high\]:影子在街区徘徊；threat-2 \[low\]:魔力反应残留/,
  );
  assert.match(
    buildStatusMarkdown(publicState),
    /- 威胁：影子在街区徘徊（严重）；魔力反应残留（轻微）/,
  );
  // 有威胁时路由提示教模型用 threatSummary 逐字复制。
  assert.match(buildGmBrief(publicState), /威胁清除规则：[^\n]*threatSummary/);
});

void test("GM brief objective routing covers all three branches", () => {
  const draft = createInitialState();
  const publicState = draft.public;

  // 无 active beat：objectives 是 beat-scoped，不能用 commit_turn 增删。
  assert.match(buildGmBrief(publicState), /当前没有 active Scene Beat/);

  publicState.scene.storyWindow = {
    currentArcId: "arc-1",
    currentBeatId: "beat-1",
    title: "夜间的调查",
    allowedActions: ["走访", "观察"],
    forbiddenEscalations: ["直接战斗"],
    completionCriteria: ["找到目击者"],
    nextBeatHints: [],
  };

  // 有 active beat 但目标已全部解决：提示用 complete 收口。
  publicState.scene.objectives = [{ id: "obj-1", summary: "调查异变", status: "resolved" }];
  assert.match(buildGmBrief(publicState), /complete-beat 事件收口/);

  // 有 active beat 且仍有未解决目标：局部推进用 resolve-objective，收口用 complete。
  publicState.scene.objectives = [{ id: "obj-1", summary: "调查异变", status: "active" }];
  const brief = buildGmBrief(publicState);
  assert.match(brief, /active beat 收口用 complete-beat 事件/);
  assert.match(
    brief,
    /arc-1\/beat-1《夜间的调查》；允许：走访、观察；禁区：直接战斗；完成：找到目击者/,
  );
});

void test("inventory markdown only lists player-known tracked items", () => {
  const draft = createInitialState();
  const publicState = draft.public;
  publicState.trackedItems = {
    "item-known": buildTrackedItem({
      id: "item-known",
      label: "红宝石吊坠",
      visibility: "player-known",
      holderActorId: publicState.protagonistActorId,
      notes: ["远坂凛交给士郎的回礼"],
    }),
    "item-secret": buildTrackedItem({
      id: "item-secret",
      label: "禁断的圣遗物",
      visibility: "suspected",
      holderActorId: null,
      notes: [],
    }),
  };

  const markdown = buildInventoryMarkdown(publicState);
  assert.match(markdown, /红宝石吊坠/);
  assert.match(markdown, /远坂凛交给士郎的回礼/);
  assert.equal(markdown.includes("禁断的圣遗物"), false);

  const brief = buildGmBrief(publicState);
  assert.match(brief, /关键物品：红宝石吊坠/);
  assert.equal(brief.includes("禁断的圣遗物"), false);
});

void test("funds carry the campaign currency in both the brief and the player panel", () => {
  const publicState = createInitialState().public;
  const cases = [
    ["JPY", "随身现金", "50,000 日元"],
    ["USD", "随身现金", "50,000 美元"],
    ["custom", "随身现金（英镑）", "50,000"],
  ] as const;
  for (const [currency, label, money] of cases) {
    const [purse] = publicState.economy.accessibleFunds;
    assert.ok(purse);
    purse.label = label;
    publicState.economy.currency = currency;
    assert.ok(buildGmBrief(publicState).includes(`资源：${label} ${money}（purseId=`));
    assert.ok(buildInventoryMarkdown(publicState).split("\n").includes(`- ${label}：${money}`));
  }
});

void test("inventory markdown reports placeholders for empty funds and items", () => {
  const draft = createInitialState();
  const publicState = draft.public;
  publicState.economy.accessibleFunds = [];
  publicState.trackedItems = {};
  for (const actor of Object.values(publicState.actors)) {
    actor.inventory.ordinaryItems = [];
  }

  const markdown = buildInventoryMarkdown(publicState);
  assert.match(markdown, /- 无可访问资金/);
  assert.match(markdown, /- 无关键物品/);
  assert.match(markdown, /- 无记录/);
});

void test("buildStatusMarkdown lists scene summary with present actor display names", () => {
  const draft = createInitialState();
  const publicState = draft.public;
  publicState.scene.presentActorIds = [publicState.protagonistActorId, "no-such-actor"];

  const markdown = buildStatusMarkdown(publicState);
  assert.match(markdown, /## 当前状态/);
  const protagonistName =
    publicState.actors[publicState.protagonistActorId]?.presentation.internalName ?? "";
  // 未知 actor 回退为 actor id，已知 actor 用 internalName。
  assert.match(markdown, new RegExp(`- 在场：${protagonistName}、no-such-actor`));
  assert.match(markdown, /## 资源与物品/);
});

function buildTrackedItem(
  overrides: Pick<TrackedItemState, "id" | "label" | "visibility" | "holderActorId" | "notes">,
): TrackedItemState {
  return {
    kind: "mundane",
    ownerActorId: null,
    location: null,
    condition: "intact",
    ...overrides,
  };
}

void test("GM brief states the campaign premise", () => {
  const publicState = createInitialState().public;
  publicState.campaign.premise = "搞笑空间，没有严肃战争。";
  assert.match(buildGmBrief(publicState), /题材与前提：搞笑空间，没有严肃战争。/);
});

void test("public projection builders never mutate their input", () => {
  const draft = createInitialState();
  const publicState = draft.public;
  const snapshot = JSON.stringify(publicState);

  buildGmBrief(publicState);
  buildStatusMarkdown(publicState);
  buildInventoryMarkdown(publicState);

  assert.equal(JSON.stringify(publicState), snapshot);
  assert.equal(JSON.stringify(draft.public), snapshot);
});

void test("GM brief states the protagonist's gender, or tells the GM not to guess it", () => {
  const { public: publicState } = createInitialState();
  assert.match(buildGmBrief(publicState), /玩家角色称呼：玩家没有说明性别：.*避免「他」「她」/);
  publicState.protagonistGender = "女";
  assert.match(buildGmBrief(publicState), /玩家角色称呼：性别女，第三人称用「她」/);
});

void test("debts and other people's wounds stay in front of the GM; the player sees debts too", () => {
  const { public: publicState } = createInitialState();
  const { protagonistActorId } = publicState;
  const seed = publicState.actors[protagonistActorId];
  if (seed === undefined) throw new Error("seed protagonist missing");
  assert.doesNotMatch(buildGmBrief(publicState), /欠款|其他人的伤势/);

  publicState.economy.debts = [
    {
      id: "debt-1",
      debtorActorId: protagonistActorId,
      creditor: "藤村大河",
      amount: 3000,
      reason: "垫付餐费",
    },
  ];
  const npc = structuredClone(seed);
  npc.id = "zhou-liben";
  npc.presentation.renderName = "周立本";
  npc.condition.wounds = [
    {
      id: "wound-1",
      text: "左臂骨折",
      severity: "severe",
      recoverable: true,
      treatment: null,
    },
  ];
  publicState.actors[npc.id] = npc;

  const brief = buildGmBrief(publicState);
  assert.match(brief, /debt-1 你欠藤村大河 .*3,?000.*垫付餐费/);
  assert.match(brief, /其他人的伤势：周立本：wound-1 severe:左臂骨折/);
  assert.match(buildInventoryMarkdown(publicState), /- 你欠藤村大河 .*垫付餐费/);
});

void test("the player panel lists belongings of the protagonist and allies only", () => {
  const { public: publicState } = createInitialState();
  const seed = publicState.actors[publicState.protagonistActorId];
  if (seed === undefined) throw new Error("seed protagonist missing");
  for (const [id, renderName] of [
    ["taiga-fujimura", "藤村大河"],
    ["morton-kell", "莫顿·凯尔"],
  ] as const) {
    publicState.actors[id] = {
      ...structuredClone(seed),
      id,
      presentation: { ...seed.presentation, renderName },
      inventory: { ordinaryItems: ["旧皮箱"] },
    };
  }
  publicState.allyActorIds = ["taiga-fujimura"];

  const markdown = buildInventoryMarkdown(publicState);
  assert.match(markdown, /藤村大河：旧皮箱/);
  assert.doesNotMatch(markdown, /莫顿/);
});
