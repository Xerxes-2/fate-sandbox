import type { DeliveredNarrativeTurn } from "./session-chronology.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { searchProse } from "./prose-search.ts";

function turnsOf(...proses: string[]): DeliveredNarrativeTurn[] {
  return proses.map((prose, index) => ({
    kind: "narrative",
    turnId: `t${index + 1}`,
    playerInput: "继续",
    prose,
    packet: {
      needsRender: true,
      playerAction: "继续",
      resolvedChanges: ["时间过去了一分钟"],
      npcStances: [],
      sensoryAnchors: [],
      endWindow: "门开着",
      eventWeight: "normal",
      canonFacts: [],
    },
  }));
}

void test("an excerpt keeps the sentences around the match, so pronouns stay readable", () => {
  const turns = turnsOf(
    "雨停了。老板娘走进来。她把伞靠在墙边。她的左眼是灰色的。你点了点头。钟响了。",
  );

  const { excerpts } = searchProse(turns, { keywords: ["左眼"], limit: 5 });

  assert.deepEqual(excerpts, [
    { turn: 1, text: "老板娘走进来。她把伞靠在墙边。她的左眼是灰色的。你点了点头。钟响了。" },
  ]);
});

void test("a rare detail outranks a name that appears in every turn", () => {
  const turns = turnsOf(
    "凛说她欠你一顿饭。",
    "凛走在前面。",
    "凛推开了门。",
    "凛没有回头。",
    "凛在等你。",
  );

  const { excerpts } = searchProse(turns, { keywords: ["凛", "欠你"], limit: 1 });

  assert.deepEqual(excerpts, [{ turn: 1, text: "凛说她欠你一顿饭。" }]);
});

void test("excerpts come back in story order without overlapping each other", () => {
  const turns = turnsOf("钥匙在桌上。你拿起钥匙。钥匙很凉。", "什么也没有。", "你又摸到那把钥匙。");

  const { excerpts, searchedTurns } = searchProse(turns, { keywords: ["钥匙"], limit: 5 });

  assert.equal(searchedTurns, 3);
  assert.deepEqual(
    excerpts.map((excerpt) => excerpt.turn),
    [1, 3],
  );
});

void test("keywords are matched literally and without regard to case", () => {
  const turns = turnsOf("墙上写着 SABER (?)。");

  assert.equal(searchProse(turns, { keywords: ["saber (?)"], limit: 5 }).excerpts.length, 1);
  assert.equal(searchProse(turns, { keywords: [".*"], limit: 5 }).excerpts.length, 0);
});
