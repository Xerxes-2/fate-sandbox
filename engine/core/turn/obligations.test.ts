import type { State } from "../state/state.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { updateActorCondition } from "../actor/actor-condition.ts";
import { createInitialState } from "../state/state-store.ts";
import {
  assertNoOpenObligations,
  recordObligation,
  settleOldestObligation,
} from "./obligations.ts";
import { commitTurn } from "./turn-commit.ts";

function draftWithObligation(): State {
  const draft = createInitialState();
  recordObligation(draft, {
    source: "combat-exchange",
    kind: "actor-condition",
    summary: "主角在交锋中受了实质伤势，必须登记伤口。",
  });
  return draft;
}

void test("recordObligation appends to the ledger with the game clock", () => {
  const draft = draftWithObligation();

  assert.equal(draft.public.obligations.length, 1);
  assert.equal(draft.public.obligations[0]?.kind, "actor-condition");
  assert.equal(draft.public.obligations[0]?.createdAt, draft.public.clock.currentAt);
});

void test("settleOldestObligation clears FIFO, one per call", () => {
  const draft = draftWithObligation();
  recordObligation(draft, {
    source: "combat-exchange",
    kind: "actor-condition",
    summary: "第二条伤势义务。",
  });

  const settled = settleOldestObligation(draft, ["actor-condition"]);
  assert.match(settled?.summary ?? "", /必须登记伤口/);
  assert.equal(draft.public.obligations.length, 1);

  assert.equal(settleOldestObligation(draft, ["servant-form"]), undefined);
  assert.equal(draft.public.obligations.length, 1);
});

void test("updateActorCondition settles a pending actor-condition obligation", () => {
  const draft = draftWithObligation();

  updateActorCondition(draft, {
    kind: "add-wound",
    actorId: draft.public.protagonistActorId,
    severity: "moderate",
    text: "左肩撕裂伤，发力受限",
    source: "交锋落地",
    recoverable: true,
  });

  assert.equal(draft.public.obligations.length, 0);
});

void test("commitTurn rejects while the ledger has open obligations", () => {
  const draft = draftWithObligation();

  assert.throws(
    () =>
      commitTurn(draft, {
        summary: "无落地的提交。",
        time: { kind: "elapsed", elapsedMinutes: 5, reason: "对峙喘息" },
        events: [],
      }),
    /未落地的裁决义务[\s\S]*actor-condition/,
  );
});

void test("commitTurn passes when its own events settle the ledger", () => {
  const draft = draftWithObligation();

  const result = commitTurn(draft, {
    summary: "伤势落地。",
    time: { kind: "elapsed", elapsedMinutes: 5, reason: "交锋后处理伤口" },
    events: [
      {
        kind: "actor-condition",
        event: {
          kind: "add-wound",
          actorId: draft.public.protagonistActorId,
          severity: "moderate",
          text: "左肩撕裂伤，发力受限",
          source: "交锋落地",
          recoverable: true,
        },
      },
    ],
  });

  assert.equal(draft.public.obligations.length, 0);
  assert.match(result.message, /伤势落地/);
});

void test("assertNoOpenObligations lists every open entry with guidance", () => {
  const draft = draftWithObligation();
  recordObligation(draft, {
    source: "combat-exchange",
    kind: "scene-threat",
    summary: "战场出现新威胁，必须登记。",
  });

  assert.throws(
    () => assertNoOpenObligations(draft),
    (error: unknown) => {
      const message = error instanceof Error ? error.message : "";
      return (
        message.includes("actor-condition") &&
        message.includes("scene-threat") &&
        message.includes("落地方式")
      );
    },
  );
});

void test("a fight that breaks out before any beat can land by opening one", () => {
  const draft = createInitialState();
  for (const kind of ["scene-objective", "scene-threat"] as const) {
    recordObligation(draft, { source: "combat-exchange", kind, summary: "交锋落点。" });
  }

  commitTurn(draft, {
    summary: "冲突爆发。",
    time: { kind: "elapsed", elapsedMinutes: 1, reason: "交锋" },
    events: [
      {
        kind: "scene",
        event: {
          kind: "begin-beat",
          title: "门口的冲突",
          purpose: "对方堵住了门",
          objectives: ["脱身"],
          threats: [{ summary: "对方堵门", severity: "low" }],
        },
      },
    ],
  });

  assert.deepEqual(draft.public.obligations, []);
});
