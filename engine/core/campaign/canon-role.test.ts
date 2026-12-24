import assert from "node:assert/strict";
import test from "node:test";

import { buildBackstageGmBrief } from "../backstage/backstage-brief.ts";
import { createInitialState } from "../state/state-store.ts";
import {
  type CanonPlacement,
  type CanonRoleInput,
  type CanonRoleRelation,
  findCanonRole,
  listedPlacement,
  matchCanonRole,
  openCanonThreads,
  settleCanonRole,
} from "./canon-role.ts";

const PRESET = "fsn_2004_fuyuki";

type Outcomes = CanonRoleInput["outcomes"];

const settlePlacement = (placement: CanonPlacement, outcomes?: Outcomes): string => {
  const draft = createInitialState();
  settleCanonRole(draft, draft.public.protagonistActorId, placement, outcomes);
  return buildBackstageGmBrief(draft, new Map());
};

const settle = (input: {
  roleId: string;
  relation: CanonRoleRelation;
  outcomes?: Outcomes;
}): string =>
  settlePlacement(
    listedPlacement(findCanonRole(PRESET, input.roleId), input.relation),
    input.outcomes,
  );

const answers = (
  roleId: string,
  relation: CanonRoleRelation,
): NonNullable<CanonRoleInput["outcomes"]> =>
  openCanonThreads(listedPlacement(findCanonRole(PRESET, roleId), relation)).map(({ id }) => ({
    threadId: id,
    outcome: `${id} 的新着落`,
  }));

const find = (stance: string, person: string): string | undefined =>
  matchCanonRole(PRESET, stance, person)?.id;

const person = (relation: CanonRoleRelation, ties: CanonPlacement["ties"]): CanonPlacement => ({
  name: "间桐雁夜",
  relation,
  listed: null,
  ties,
});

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

void test("a typed name finds the vetted role only for the matching side", () => {
  assert.equal(find("master", " 远坂 凛 "), "rin-tohsaka");
  assert.equal(find("servant", "第五次的Saber"), "fifth-saber");
  assert.equal(find("servant", "阿尔托莉雅"), "fifth-saber");
  assert.equal(find("servant", "远坂凛"), undefined);
  assert.equal(find("magus", "远坂凛"), undefined);
  assert.equal(matchCanonRole("fz_1994_fuyuki", "master", "远坂凛"), undefined);
});

void test("a person outside the vetted list still has every tie settled", () => {
  // 玩家什么都没写：GM 必须自己查出来写，不能空着过关。
  for (const relation of ["play", "replace"] as const) {
    assert.throws(() => settlePlacement(person(relation, [])), /lookup/u);
  }
  const researched = [{ threadId: "sakura", outcome: "樱还在间桐家，没有人答应过救她。" }];
  assert.match(settlePlacement(person("replace", []), researched), /没有人答应过救她/u);

  const ties = [
    { text: "为救樱回到间桐家", fate: "" },
    { text: "恨着时臣", fate: "两人和解了" },
  ];
  assert.throws(() => settlePlacement(person("replace", ties)), /tie-1：为救樱/u);
  assert.throws(() => settlePlacement(person("seat", ties)), /displaced：本人的去向/u);
  assert.throws(
    () =>
      settlePlacement(person("replace", ties), [
        { threadId: "tie-1", outcome: "x" },
        { threadId: "tie-2", outcome: "没有和解" },
      ]),
    /对不上.*tie-2/u,
  );
  const played = settlePlacement(person("play", ties));
  assert.match(played, /主角就是间桐雁夜/u);
  assert.match(played, /照旧：为救樱/u);
  assert.match(played, /原作：恨着时臣 这一局：两人和解了/u);
});
