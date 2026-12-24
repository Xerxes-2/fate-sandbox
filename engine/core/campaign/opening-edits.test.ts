import assert from "node:assert/strict";
import test from "node:test";

import {
  acceptOpeningChange,
  applyOpeningEdits,
  assistOpening,
  type OpeningChange,
  type OpeningValues,
  openingValues,
  undoOpeningChange,
} from "./opening-edits.ts";
import { type OpeningDraft, parseOpeningDraft } from "./opening-sheet.ts";

function draftWith(edits: OpeningValues = {}): OpeningDraft {
  return applyOpeningEdits(parseOpeningDraft({}), edits);
}

function only(changes: readonly OpeningChange[]): OpeningChange {
  assert.equal(changes.length, 1);
  const [change] = changes;
  assert.ok(change);
  return change;
}

void test("edits by path round-trip through the whole sheet", () => {
  const edits: OpeningValues = {
    presetId: "ha_2004_fuyuki",
    "scenario.ha_2004_fuyuki.loop": "aware",
    "world.newcomer": true,
    "people.people": [{ name: "凛", relation: "同学", wants: "", present: true }],
  };
  const values = openingValues(draftWith(edits));
  for (const [path, value] of Object.entries(edits)) {
    assert.deepEqual(values[path], value);
  }
  assert.throws(() => draftWith({ "protagonist.nickname": "x" }), /protagonist\.nickname/u);
  assert.throws(() => draftWith({ "world.newcomer": "是" }), /布尔/u);
});

void test("the assistant fills blanks but only suggests over what the player wrote", () => {
  const draft = draftWith({ "protagonist.name": "小满" });
  const { draft: next, changes } = assistOpening(
    draft,
    { "protagonist.name": "满月", "human.background": "花店的女儿" },
    [],
  );
  const values = openingValues(next);
  assert.equal(values["protagonist.name"], "小满");
  assert.equal(values["human.background"], "花店的女儿");
  assert.deepEqual(Object.fromEntries(changes.map(({ path, status }) => [path, status])), {
    "human.background": "applied",
    "protagonist.name": "proposed",
  });

  // 自己写的可以接着改；玩家动过之后就是玩家的了。
  const again = assistOpening(next, { "human.background": "花店的养女" }, changes);
  assert.equal(only(again.changes).status, "applied");
  const touched = applyOpeningEdits(again.draft, { "human.background": "面包店的女儿" });
  const refused = assistOpening(touched, { "human.background": "花店的养女" }, [
    ...changes,
    ...again.changes,
  ]);
  assert.equal(only(refused.changes).status, "proposed");
});

void test("an accepted suggestion lands and can be undone until edited again", () => {
  const draft = draftWith({ "protagonist.name": "小满" });
  const suggestion = only(assistOpening(draft, { "protagonist.name": "满月" }, []).changes);
  assert.equal(undoOpeningChange(draft, suggestion), draft);
  const accepted = acceptOpeningChange(draft, suggestion);
  assert.equal(openingValues(accepted.draft)["protagonist.name"], "满月");
  const applied = only(accepted.changes);
  assert.equal(
    openingValues(undoOpeningChange(accepted.draft, applied))["protagonist.name"],
    "小满",
  );
  const edited = applyOpeningEdits(accepted.draft, { "protagonist.name": "新月" });
  assert.throws(() => undoOpeningChange(edited, applied), /又改过/u);
});

void test("changing worldline keeps the closest role and records it", () => {
  const { draft, changes } = assistOpening(
    draftWith(),
    { presetId: "apocrypha_2004_trifas", roleId: "homunculus", "gift.nature": "只剩三年寿命" },
    [],
  );
  assert.equal(draft.roleId, "homunculus");
  assert.deepEqual(
    changes.map(({ path, afterText }) => [path, afterText]),
    [
      ["presetId", "Fate/Apocrypha"],
      ["roleId", "人造人"],
      ["gift.nature", "只剩三年寿命"],
    ],
  );
  const moved = assistOpening(draft, { presetId: "tsukihime_2000_misaki" }, changes);
  assert.equal(moved.draft.roleId, "gifted");
  assert.deepEqual(
    moved.changes.map(({ label, beforeText, afterText }) => [label, beforeText, afterText]),
    [
      ["世界线", "Fate/Apocrypha", "月姬（原作）"],
      ["身份", "人造人", "异能者或混血"],
    ],
  );
});

void test("a worldline the player chose is only suggested, together with nothing else", () => {
  const draft = draftWith({ presetId: "fz_1994_fuyuki", roleId: "master" });
  const { draft: next, changes } = assistOpening(
    draft,
    { presetId: "apocrypha_2004_trifas", "scenario.apocrypha_2004_trifas.faction": "black" },
    [],
  );
  assert.equal(next, draft);
  assert.equal(only(changes).path, "presetId");
  assert.equal(only(changes).status, "proposed");
  assert.equal(acceptOpeningChange(draft, only(changes)).draft.presetId, "apocrypha_2004_trifas");
});

void test("the assistant cannot write values the start would refuse", () => {
  const refuse = (edits: OpeningValues, reason: RegExp, draft = draftWith()): void => {
    assert.throws(() => assistOpening(draft, edits, []), reason);
  };
  refuse({ roleId: "pirate" }, /可选：local（本地人）/u);
  refuse({ "servant.trueName": "半" }, /没有 servant\.trueName/u);
  refuse({ "world.startsAt": "2004-02-30T10:00" }, /开局时间/u);
  refuse({ "world.startsAt": "2004年2月1日" }, /2004-02-01T19:30/u);
  refuse({ presetId: "custom_worldline" }, /世界设定/u);
  refuse(
    { "protagonist.name": "阿尔托莉雅" },
    /真名/u,
    draftWith({ roleId: "servant", "servant.trueName": "阿尔托莉雅" }),
  );
  refuse(
    { "spirit.noblePhantasms": [{ name: "约束之剑", rank: "强" }] },
    /约束之剑/u,
    draftWith({ roleId: "servant" }),
  );
});
