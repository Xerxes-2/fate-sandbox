import type { AuditToolCall, AuditTurn } from "./session-audit.ts";

import assert from "node:assert/strict";
import test from "node:test";

import {
  auditSession,
  measureBackstageLedger,
  measureGetStatusUsage,
  measureLint,
  measureParallelLine,
  measurePressure,
  measureTimeCoverage,
  renderAuditReport,
} from "./session-audit.ts";

const ELAPSED_5 = { kind: "elapsed", elapsedMinutes: 5, reason: "对话" };
const ELAPSED_45 = { kind: "elapsed", elapsedMinutes: 45, reason: "休整" };
const PLAIN_PROSE = "她合上门，走廊重新陷入安静。脚步声停在第三级台阶。";

function call(name: string, args: unknown = {}, accepted = true): AuditToolCall {
  return { name, args, accepted };
}

function commit(time: unknown, events: unknown[] = []): AuditToolCall {
  return call("commit_turn", { events, time });
}

function turnsOf(...turns: Array<Partial<AuditTurn>>): AuditTurn[] {
  return turns.map((turn, index) => ({
    index: index + 1,
    toolCalls: [],
    settlementText: "",
    finalProse: PLAIN_PROSE,
    unrevealedSecrets: [],
    ...turn,
  }));
}

void test("measureTimeCoverage counts accepted canonical calls with top-level time", () => {
  const coverage = measureTimeCoverage(
    turnsOf(
      { toolCalls: [commit(ELAPSED_5)] },
      { toolCalls: [commit(undefined)] },
      { toolCalls: [call("commit_turn", { time: ELAPSED_5 }, false)] },
    ),
  );
  assert.equal(coverage.acceptedCanonicalCalls, 2);
  assert.equal(coverage.acceptedWithTime, 1);
  assert.equal(coverage.turnsWithCanonical, 2);
  assert.equal(coverage.turnsCovered, 1);
  assert.deepEqual(coverage.missingTimeTurns, [2]);
});

void test("measureGetStatusUsage flags repeat reads without state change", () => {
  const usage = measureGetStatusUsage(
    turnsOf({
      toolCalls: [
        call("get_status"),
        call("get_status"), // 冗余
        commit(ELAPSED_5),
        call("get_status"), // 合法：state 已变
      ],
    }),
  );
  assert.equal(usage.calls, 3);
  assert.equal(usage.redundant, 1);
});

void test("measurePressure tracks no-cost streaks", () => {
  const plain = { toolCalls: [commit(ELAPSED_5)] };
  const pressure = measurePressure(
    turnsOf(plain, plain, { toolCalls: [call("resolve_combat_exchange")] }, plain),
  );
  assert.equal(pressure.noCostTurns, 3);
  assert.equal(pressure.longestStreak, 2);
  assert.deepEqual(pressure.streaks, [2, 1]);
});

void test("add-threat scene event counts as cost", () => {
  const threat = { kind: "update-scene", event: { kind: "add-threat", threatId: "t" } };
  const pressure = measurePressure(turnsOf({ toolCalls: [commit(ELAPSED_5, [threat])] }));
  assert.equal(pressure.noCostTurns, 0);
});

void test("measureLint reports prose violations and secret leaks", () => {
  const lint = measureLint(
    turnsOf({
      finalProse: "好的，以下是剧情。她说：你就是两仪式吧。",
      unrevealedSecrets: ["两仪式"],
    }),
  );
  assert.equal(lint.turnsWithFindings, 1);
  assert.ok((lint.findingsByRule["opening-delivery-wrapper"] ?? 0) >= 1);
  assert.equal(lint.blockFindings.length, 1);
  assert.equal(lint.blockFindings[0]?.finding.match, "两仪式");
});

void test("measureLint also scans settlement text the player never saw", () => {
  const lint = measureLint(
    turnsOf({ settlementText: "幕后，美狄亚冷笑。", unrevealedSecrets: ["美狄亚"] }),
  );
  assert.equal(lint.blockFindings.length, 1);
});

void test("measureLint reports underlength prose from packet context", () => {
  const packet = {
    needsRender: true,
    playerAction: "玩家行动",
    eventWeight: "normal",
    resolvedChanges: ["她抵达门前"],
    npcStances: [],
    sensoryAnchors: ["门环冰凉"],
    endWindow: "门后有动静",
    canonFacts: [],
  };
  const lint = measureLint(
    turnsOf({ toolCalls: [call("submit_direction_packet", packet)], finalProse: "她抵达门前。" }),
  );
  assert.equal(lint.findingsByRule["underlength-prose"], 1);
});

void test("measureParallelLine computes trigger hit ratio", () => {
  const report = measureParallelLine(
    turnsOf(
      { toolCalls: [commit(ELAPSED_45), call("run_parallel_line")] },
      { toolCalls: [commit(ELAPSED_45)] },
    ),
  );
  assert.equal(report.calls, 1);
  assert.equal(report.triggeredTurns, 2);
  assert.equal(report.triggeredTurnsWithCall, 1);
});

void test("beat complete triggers parallel-line expectation", () => {
  const beat = { kind: "complete-beat" };
  const report = measureParallelLine(turnsOf({ toolCalls: [commit(ELAPSED_5, [beat])] }));
  assert.equal(report.triggeredTurns, 1);
  assert.equal(report.triggeredTurnsWithCall, 0);
});

// ---------- backstage 账本 ----------

void test("measureBackstageLedger reads outcome + open ledger from secrets snapshot", () => {
  const report = measureBackstageLedger({
    backstageReviewLog: [
      {
        id: "r1",
        obligationId: "o1",
        outcome: "landed",
        reasonCode: "candidate-landed",
        note: "x",
      },
      {
        id: "r2",
        obligationId: "o2",
        outcome: "no-change",
        reasonCode: "advanced-recently",
        note: "y",
      },
      {
        id: "r3",
        obligationId: "o3",
        outcome: "no-change",
        reasonCode: "actors-on-scene",
        note: "z",
      },
    ],
    backstageObligations: [{ id: "o4", trigger: "time-advance", summary: "s", createdAt: "t" }],
  });
  assert.equal(report.reviewed, 3);
  assert.equal(report.byOutcome["landed"], 1);
  assert.equal(report.byOutcome["no-change"], 2);
  assert.equal(report.openAtEnd, 1);
  assert.deepEqual(report.openTriggers, ["time-advance"]);
  assert.ok(Math.abs(report.nonLandedRatio - 2 / 3) < 1e-9);
});

void test("auditSession end-to-end smoke", () => {
  const report = auditSession({
    turns: turnsOf({ toolCalls: [commit(ELAPSED_5)] }, { toolCalls: [commit(undefined)] }),
    secrets: undefined,
  });
  assert.equal(report.turnCount, 2);
  assert.equal(report.timeCoverage.acceptedCanonicalCalls, 2);
  assert.equal(report.backstageLedger.reviewed, 0);
  const rendered = renderAuditReport(report);
  assert.ok(rendered.includes("[时间推进覆盖率]"));
  assert.ok(rendered.includes("commit_turn"));
});
