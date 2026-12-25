import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../state/state-store.ts";
import { updateScene } from "./scene.ts";

void test("correcting the location does not advance time", () => {
  const draft = createInitialState();
  const { currentAt } = draft.public.clock;
  updateScene(draft, {
    kind: "set-location",
    location: { region: "冬木市", site: "新都", detail: "公园长椅旁", boundary: "normal" },
  });
  assert.equal(draft.public.scene.location.detail, "公园长椅旁");
  assert.equal(draft.public.clock.currentAt, currentAt);
});

void test("objectives come and go at any time, the last one included", () => {
  const draft = createInitialState();
  updateScene(draft, { kind: "add-objective", summary: "确认结界" });
  updateScene(draft, { kind: "add-objective", summary: "撤离" });
  assert.deepEqual(draft.public.scene.objectives, [
    { id: "objective-1", summary: "确认结界" },
    { id: "objective-2", summary: "撤离" },
  ]);
  updateScene(draft, { kind: "resolve-objective", objective: "objective-1" });
  updateScene(draft, { kind: "resolve-objective", objective: "撤离" });
  assert.deepEqual(draft.public.scene.objectives, []);
});

void test("a threat is found by id, by text, or by a part that fits only one", () => {
  const draft = createInitialState();
  for (const summary of ["寺内巡逻接近", "寺外有使魔", "退路被封"]) {
    updateScene(draft, { kind: "add-threat", summary, severity: "medium" });
  }
  const clear = (threat: string): string => updateScene(draft, { kind: "clear-threat", threat });
  assert.throws(() => clear("寺"), /唯一对应的威胁[^]*threat-1: 寺内巡逻接近/u);
  assert.throws(() => clear("不存在"), /唯一对应的威胁/u);
  clear("巡逻");
  clear("threat-2");
  clear("退路被封");
  assert.deepEqual(draft.public.scene.threats, []);
});

void test("stale objectives have to be closed before a sixth is added", () => {
  const draft = createInitialState();
  for (const number of [1, 2, 3, 4, 5]) {
    updateScene(draft, { kind: "add-objective", summary: `目标${number}` });
  }
  assert.throws(
    () => updateScene(draft, { kind: "add-objective", summary: "目标6" }),
    /resolve-objective[^]*objective-5: 目标5/u,
  );
});

void test("scene limits are replaced as a whole and can be lifted", () => {
  const draft = createInitialState();
  updateScene(draft, { kind: "set-scene-limits", limits: ["不得开战"] });
  updateScene(draft, { kind: "set-scene-limits", limits: ["不得有人死亡"] });
  assert.deepEqual(draft.public.scene.limits, ["不得有人死亡"]);
  updateScene(draft, { kind: "set-scene-limits", limits: [] });
  assert.deepEqual(draft.public.scene.limits, []);
});
