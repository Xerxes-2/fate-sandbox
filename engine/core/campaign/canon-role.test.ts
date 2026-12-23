import assert from "node:assert/strict";
import test from "node:test";

import { buildBackstageGmBrief } from "../backstage/backstage-brief.ts";
import { createInitialState } from "../state/state-store.ts";
import {
  type CanonRoleInput,
  findCanonRole,
  openCanonThreads,
  settleCanonRole,
} from "./canon-role.ts";

const PRESET = "fsn_2004_fuyuki";

const settle = (input: CanonRoleInput): string => {
  const draft = createInitialState();
  settleCanonRole(draft, PRESET, draft.public.protagonistActorId, input);
  return buildBackstageGmBrief(draft, new Map());
};

const answers = (
  roleId: string,
  relation: CanonRoleInput["relation"],
): NonNullable<CanonRoleInput["outcomes"]> =>
  openCanonThreads(findCanonRole(PRESET, roleId), relation).map(({ id }) => ({
    threadId: id,
    outcome: `${id} 的新着落`,
  }));

void test("replacing a canon master requires an outcome for every thread", () => {
  const outcomes = answers("shirou-emiya", "replace");
  assert.equal(outcomes.length, 7);
  assert.throws(
    () => settle({ roleId: "shirou-emiya", relation: "replace", outcomes: outcomes.slice(1) }),
    /还缺[^]*- saber：/u,
  );
  const brief = settle({ roleId: "shirou-emiya", relation: "replace", outcomes });
  assert.match(brief, /这个世界没有卫宫士郎/u);
  assert.match(brief, /archer 的新着落/u);
  assert.doesNotMatch(brief, /照旧：/u);
});

void test("taking only the seat keeps the original person and their ties", () => {
  const outcomes = answers("shirou-emiya", "seat");
  assert.deepEqual(
    outcomes.map(({ threadId }) => threadId),
    ["displaced", "saber", "first-night"],
  );
  const brief = settle({ roleId: "shirou-emiya", relation: "seat", outcomes });
  assert.match(brief, /主角是另一个人/u);
  assert.match(brief, /卫宫士郎照旧：伊莉雅/u);
});

void test("playing the canon master keeps every thread and asks for nothing", () => {
  assert.match(settle({ roleId: "shirou-emiya", relation: "play" }), /照旧：凛的 Archer/u);
});

void test("unknown roles, threads and stances are refused", () => {
  assert.throws(() => settle({ roleId: "nobody", relation: "play" }), /可用：shirou-emiya/u);
  assert.throws(
    () =>
      settle({
        roleId: "shirou-emiya",
        relation: "play",
        outcomes: [{ threadId: "saber", outcome: "x" }],
      }),
    /对不上/u,
  );
  assert.throws(() => settle({ roleId: "fifth-saber", relation: "play" }), /身份不符/u);
});
