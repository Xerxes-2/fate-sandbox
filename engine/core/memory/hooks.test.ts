import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../state/state-store.ts";
import { closeHook, formatHookLedger, MAX_OPEN_HOOKS, openHook, updateHook } from "./hooks.ts";

void test("the ledger shows the latest progress of open hooks only", () => {
  const draft = createInitialState();
  assert.equal(formatHookLedger(draft.public.hooks), undefined);

  const debt = openHook(draft, "欠周老板一顿饭");
  const bell = openHook(draft, "教堂的钟声");
  updateHook(draft, debt.id, "约在周六");
  updateHook(draft, debt.id, "改到周日");
  closeHook(draft, bell.id, "是代行者在敲钟");

  const ledger = formatHookLedger(draft.public.hooks) ?? "";
  assert.match(ledger, new RegExp(`${debt.id}｜欠周老板一顿饭（最新：改到周日）`));
  assert.doesNotMatch(ledger, /约在周六|钟声/);
  assert.deepEqual(bell.progress, [{ at: draft.public.clock.currentAt, text: "是代行者在敲钟" }]);
});

void test("a closed hook takes no more progress and an unknown one lists what exists", () => {
  const draft = createInitialState();
  const hook = openHook(draft, "监视者的视线");
  assert.throws(() => updateHook(draft, hook.id, " "), /progress/);
  closeHook(draft, hook.id, "监视者现身");
  assert.throws(() => updateHook(draft, hook.id, "再次出现"), /已经了结/);
  assert.throws(() => closeHook(draft, "ghost", "x"), new RegExp(hook.id));
});

void test("closing one makes room when the ledger is full", () => {
  const draft = createInitialState();
  const hooks = Array.from({ length: MAX_OPEN_HOOKS }, (_, index) =>
    openHook(draft, `事情 ${index}`),
  );
  assert.throws(() => openHook(draft, "又一件"), /先了结/);
  closeHook(draft, hooks[0]?.id ?? "", "不会再有下文");
  assert.equal(openHook(draft, "又一件").isOpen, true);
});
