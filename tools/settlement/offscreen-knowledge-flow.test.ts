import type { ToolResult } from "../runtime/tool-result.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { buildBackstageGmBrief } from "../../engine/core/backstage/backstage-brief.ts";
import {
  cloneState,
  commitState,
  getState,
  resetState,
} from "../../engine/core/state/state-store.ts";
import { commitTurnTool } from "./commit-turn.ts";
import { discloseOffscreenFactTool } from "./disclose-offscreen-fact.ts";
import { recordOffscreenEventTool } from "./record-offscreen-event.ts";
import { submitDirectionPacketTool } from "./submit-direction-packet.ts";

const TECHNICIAN = "一名维修技师因后门被胶带顶住而被留下问话。";

function record(
  markers: string[],
  knownBy = ["takeover-unit"],
  hiddenNames: string[] = [],
): ToolResult {
  return recordOffscreenEventTool({
    lineId: "opera-sweep",
    actorIds: ["takeover-unit"],
    visibility: "foreshadowed",
    summary: "接手单位在歌剧院前厅设指挥点。",
    facts: [{ text: TECHNICIAN, knownBy, markers }],
    hiddenNames,
    futureHooks: [],
    createdFrom: "parallel-line-subagent",
    pressureType: "institutional",
  });
}

function addThreat(summary: string): ToolResult {
  return commitTurnTool({
    summary: "从侧门离开",
    time: { kind: "elapsed", elapsedMinutes: 5, reason: "离开" },
    events: [{ kind: "record-daily-event", eventKind: "travel", title: "离开歌剧院", summary }],
  });
}

function submit(resolvedChange: string): ToolResult {
  return submitDirectionPacketTool({
    needsRender: true,
    playerAction: "离开歌剧院",
    resolvedChanges: [resolvedChange],
    npcStances: [],
    sensoryAnchors: [],
    endWindow: "巷子里的厢车正在发动。",
    eventWeight: "normal",
    canonFacts: [],
  });
}

function disclose(actorId: string): ToolResult {
  return discloseOffscreenFactTool({
    factIds: ["offscreen-fact-1"],
    actorIds: [actorId],
    how: "在巷口亲耳听见",
  });
}

function brief(): string {
  return buildBackstageGmBrief(getState(), new Map());
}

const LEAK = "被问话的维修技师会把后门被动过、后巷有车的事交代出去";
const VISIBLE = "后巷墙角停着一辆厢车，车上的发电机在响";

void test("a fact stays out of public state and the packet until the protagonist learns it", () => {
  resetState();
  record(["维修技师", "被留下问话"]);

  const before = getState().public.clock.currentAt;
  assert.throws(() => addThreat(LEAK), /维修技师.*offscreen-fact-1.*disclose_offscreen_fact/u);
  assert.equal(getState().public.clock.currentAt, before);
  assert.throws(() => submit(LEAK), /resolvedChanges\[0\].*维修技师/u);
  addThreat(VISIBLE);
  submit(VISIBLE);

  disclose("stagehand");
  assert.throws(() => submit(LEAK), /知情边界/u);

  disclose(getState().public.protagonistActorId);
  addThreat(LEAK);
  submit(LEAK);
});

void test("the GM ledger lists who knows each undisclosed fact", () => {
  resetState();
  record(["维修技师"]);
  assert.match(brief(), /offscreen-fact-1｜知情：takeover-unit｜.*短语：维修技师/u);
  disclose(getState().public.protagonistActorId);
  assert.doesNotMatch(brief(), /offscreen-fact-1/u);
});

void test("markers the player can already see are dropped, but hidden real names are kept", () => {
  resetState();
  const draft = cloneState();
  const protagonist = draft.public.actors[draft.public.protagonistActorId];
  assert.ok(protagonist !== undefined);
  protagonist.presentation.internalName = "沈昭";
  commitState(draft);

  const site = getState().public.scene.location.site;
  const result = record([site, "沈昭"]);
  assert.match(JSON.stringify(result.content), new RegExp(`不再拦截：${site}`, "u"));
  assert.deepEqual(getState().secrets.offscreenEventLog[0]?.facts[0]?.markers, ["沈昭"]);
});

void test("offscreen facts cannot start out known to the protagonist", () => {
  resetState();
  assert.throws(
    () => record(["维修技师"], [getState().public.protagonistActorId]),
    /knownBy 不能包含主角/u,
  );
});

void test("a hidden person's name stays out until the protagonist learns it", () => {
  resetState();
  record(["胶带"], ["marlow"], ["马洛"]);
  assert.match(brief(), /不得写给玩家）：马洛/u);
  assert.throws(() => submit("马洛从后门跑了出来"), /马洛.*人物姓名/u);

  discloseOffscreenFactTool({ factIds: [], actorIds: [], names: ["马洛"], how: "他自报姓名" });
  submit("马洛从后门跑了出来");
  assert.throws(() => submit("后门被胶带顶住了"), /胶带/u);
});

void test("a phrase shared with a disclosed fact is no longer blocked", () => {
  resetState();
  record(["胶带"]);
  record(["胶带"]);
  disclose(getState().public.protagonistActorId);
  submit("后门被胶带顶住了");
});

void test("the engine dates offscreen events from the game clock", () => {
  resetState();
  const { startedAt } = getState().public.clock;
  addThreat("走出后门");
  const first = getState().public.clock.currentAt;
  record(["胶带"]);
  addThreat("走到巷口");
  record(["胶带"]);

  assert.deepEqual(
    getState().secrets.offscreenEventLog.map((event) => event.timeRange),
    [
      { start: startedAt, end: first },
      { start: first, end: getState().public.clock.currentAt },
    ],
  );
});

void test("the settlement list shown to the player rejects engine jargon", () => {
  resetState();
  assert.throws(() => submit("之前的撤离 beat 已收口"), /内部术语「beat」/u);
  assert.throws(() => submit("objective-2 已完成"), /内部术语「objective-2」/u);
});
