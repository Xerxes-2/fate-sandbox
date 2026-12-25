import assert from "node:assert/strict";
import test from "node:test";

import {
  assertFateRank,
  fateRankOrderValue,
  fateRankPlusCount,
  fateRankTier,
  fateRankWithinRange,
  isFateRankRange,
  parseFateRankRange,
} from "./fate-rank.ts";

void test("rank tiers follow the canon modifiers", () => {
  assert.equal(fateRankTier("E"), 1);
  assert.equal(fateRankTier("A"), 5);
  assert.equal(fateRankTier("B+"), 4);
  assert.equal(fateRankTier("B-"), 3);
  assert.equal(fateRankTier("EX"), null);
  assert.equal(fateRankPlusCount("C+++"), 3);
  assert.equal(fateRankPlusCount("C-"), 0);
});

void test("Fate rank validation accepts multi-plus ranks", () => {
  assert.equal(assertFateRank("A++", "rank"), "A++");
  assert.equal(assertFateRank("B+++", "rank"), "B+++");
});

void test("Fate rank validation rejects invalid rank grammar", () => {
  assert.throws(() => assertFateRank("S", "rank"), /非法 Fate rank/);
  assert.throws(() => assertFateRank("unknown", "rank"), /非法 Fate rank/);
  assert.throws(() => assertFateRank("E~A++", "rank"), /非法 Fate rank/);
});

void test("Fate rank ranges parse and bound release picks", () => {
  assert.equal(isFateRankRange("E~A++"), true);
  assert.equal(isFateRankRange("B"), false);

  const range = parseFateRankRange("E~A++");
  assert.equal(range.low, "E");
  assert.equal(range.high, "A++");

  assert.equal(fateRankWithinRange("C", "E~A++"), true);
  assert.equal(fateRankWithinRange("A++", "E~A++"), true);
  assert.equal(fateRankWithinRange("EX", "E~A++"), false);
  assert.throws(() => parseFateRankRange("A~E"), /下界不得高于上界/u);
});

void test("order value ranks modifiers for sorting without inflating tiers", () => {
  assert.ok(fateRankOrderValue("B+") > fateRankOrderValue("B"));
  assert.ok(fateRankOrderValue("B-") < fateRankOrderValue("B"));
  assert.ok(fateRankOrderValue("A") > fateRankOrderValue("B+++"));
});
