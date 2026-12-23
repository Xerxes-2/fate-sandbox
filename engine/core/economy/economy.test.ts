import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../state/state-store.ts";
import { updateEconomy } from "./economy.ts";

function defaultPurseId(draft: ReturnType<typeof createInitialState>): string {
  const purse = draft.public.economy.accessibleFunds.find(
    (entry) => entry.ownerActorId === draft.public.protagonistActorId && entry.access === "held",
  );
  if (purse === undefined) {
    throw new Error("default player purse missing");
  }
  return purse.id;
}

void test("updateEconomy spends money from a named purse", () => {
  const draft = createInitialState();

  updateEconomy(draft, {
    kind: "spend-money",
    purseId: defaultPurseId(draft),
    amount: 1200,
    reason: "晚餐",
  });

  const purse = draft.public.economy.accessibleFunds.find(
    (entry) => entry.id === defaultPurseId(draft),
  );
  assert.equal(purse?.amount, 48800);
});

void test("updateEconomy can spend from actor held purse", () => {
  const draft = createInitialState();

  updateEconomy(draft, {
    kind: "spend-money",
    ownerActorId: draft.public.protagonistActorId,
    amount: 4200,
    reason: "采购医疗用品",
  });

  const purse = draft.public.economy.accessibleFunds.find(
    (entry) => entry.id === defaultPurseId(draft),
  );
  assert.equal(purse?.amount, 45800);
});

void test("updateEconomy can gain money from an audited source", () => {
  const draft = createInitialState();

  updateEconomy(draft, {
    kind: "gain-money",
    ownerActorId: draft.public.protagonistActorId,
    amount: 12000,
    source: "earned",
    counterparty: "藤村大河",
    reason: "寒假帮忙整理仓库的报酬",
  });

  const purse = draft.public.economy.accessibleFunds.find(
    (entry) => entry.id === defaultPurseId(draft),
  );
  assert.equal(purse?.amount, 62000);
});

void test("updateEconomy rejects unaudited large found money", () => {
  const draft = createInitialState();

  assert.throws(
    () =>
      updateEconomy(draft, {
        kind: "gain-money",
        purseId: defaultPurseId(draft),
        amount: 949999,
        source: "found",
        counterparty: "路边",
        reason: "把现金改成999999円",
      }),
    /不能用 gain-money 把现金设为目标数值|大额资金增加不能标记为 found/,
  );
});

void test("updateEconomy requires a counterparty for gained money", () => {
  const draft = createInitialState();

  assert.throws(
    () =>
      updateEconomy(draft, {
        kind: "gain-money",
        purseId: defaultPurseId(draft),
        amount: 1000,
        source: "gift",
        counterparty: "",
        reason: "礼物",
      }),
    /counterparty/,
  );
});

void test("updateEconomy rejects zero amount changes", () => {
  const draft = createInitialState();

  assert.throws(
    () =>
      updateEconomy(draft, {
        kind: "gain-money",
        purseId: defaultPurseId(draft),
        amount: 0,
        source: "earned",
        counterparty: "藤村大河",
        reason: "报酬",
      }),
    /必须大于 0/,
  );
  assert.throws(
    () =>
      updateEconomy(draft, {
        kind: "spend-money",
        purseId: defaultPurseId(draft),
        amount: 0,
        reason: "测试零额支出",
      }),
    /必须大于 0/,
  );
});

void test("updateEconomy rejects overspending", () => {
  const draft = createInitialState();
  draft.public.economy.currency = "USD";

  assert.throws(
    () =>
      updateEconomy(draft, {
        kind: "spend-money",
        purseId: defaultPurseId(draft),
        amount: 999999,
        reason: "买下冬木市",
      }),
    /资金不足: 随身现金 只有 50,000 美元/,
  );
});

void test("updateEconomy renames a purse without changing funds", () => {
  const draft = createInitialState();

  updateEconomy(draft, {
    kind: "rename-purse",
    purseId: defaultPurseId(draft),
    label: "绫香的钱包",
    reason: "修正资金账户显示名",
  });

  const purse = draft.public.economy.accessibleFunds.find(
    (entry) => entry.id === defaultPurseId(draft),
  );
  assert.equal(purse?.label, "绫香的钱包");
  assert.equal(purse?.amount, 50000);
});

void test("updateEconomy reports available purse ids for an unknown purse", () => {
  const draft = createInitialState();

  assert.throws(
    () =>
      updateEconomy(draft, {
        kind: "spend-money",
        purseId: "missing-cash",
        amount: 100,
        reason: "测试错误信息",
      }),
    new RegExp(defaultPurseId(draft)),
  );
});

void test("a debt can be repaid in part, settled from a purse, or forgiven", () => {
  const draft = createInitialState();
  const debtorActorId = draft.public.protagonistActorId;
  for (const creditor of ["藤村大河", "远坂凛"]) {
    updateEconomy(draft, {
      kind: "add-debt",
      debtorActorId,
      creditor,
      amount: 3000,
      reason: "垫付餐费",
    });
  }
  const purseId = defaultPurseId(draft);
  const pay = (debtId: string, amount: number, from?: string): string =>
    updateEconomy(draft, {
      kind: "repay-debt",
      debtId,
      amount,
      reason: "还钱",
      ...(from === undefined ? {} : { purseId: from }),
    }).message;

  assert.match(pay("debt-1", 1000, purseId), /还欠/);
  assert.throws(() => pay("debt-1", 2001, purseId), /还款超过欠款/);
  assert.match(pay("debt-1", 2000, purseId), /结清/);
  assert.match(pay("debt-2", 3000), /结清/);
  assert.throws(() => pay("debt-2", 1), /债务不存在/);

  assert.deepEqual(draft.public.economy.debts, []);
  assert.equal(draft.public.economy.accessibleFunds[0]?.amount, 47000);
});
