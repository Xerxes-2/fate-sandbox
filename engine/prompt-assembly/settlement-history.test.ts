import assert from "node:assert/strict";
import test from "node:test";

import { parseDirectionPacket } from "../render/packet-schema.ts";
import { settledTurn } from "../session-chronology/session-chronology.ts";
import { buildSettlementHistory, type PastTurn } from "./settlement-history.ts";

function turns(total: number): PastTurn[] {
  return Array.from({ length: total }, (_, offset) => {
    const index = String(offset + 1).padStart(2, "0");
    const inputText = `第 ${index} 次输入`;
    const packet = parseDirectionPacket(
      {
        needsRender: true,
        playerAction: `行动${index}`,
        resolvedChanges: [`变化${index}`],
        npcStances: [],
        sensoryAnchors: ["雨声"],
        endWindow: "门外有脚步声。",
        eventWeight: "light",
        canonFacts: [],
      },
      "packet",
    );
    return {
      inputText,
      settled: settledTurn({ turnId: `t${index}`, playerInput: inputText }, packet, undefined),
      retainedResults: [],
    };
  });
}

const TURN_SIZE = buildSettlementHistory(turns(1), Infinity).messages.reduce(
  (size, message) => size + message.text.length,
  0,
);

void test("each past turn is its input plus one capsule", () => {
  const history = buildSettlementHistory(turns(3), Infinity);
  assert.equal(history.summary, undefined);
  assert.deepEqual(
    history.messages.map((message) => message.role),
    ["user", "assistant", "user", "assistant", "user", "assistant"],
  );
  assert.equal(history.messages[0]?.text, "第 01 次输入");
  assert.match(history.messages[1]?.text ?? "", /行动01→ 变化01/);
});

void test("an unsettled turn says so and retained results follow their capsule", () => {
  const [settled] = turns(1);
  assert.ok(settled);
  const history = buildSettlementHistory(
    [
      { inputText: "失败的一轮", retainedResults: [] },
      { ...settled, retainedResults: ["审计结论"] },
    ],
    Infinity,
  );
  assert.match(history.messages[1]?.text ?? "", /没有完成/);
  assert.match(history.messages[3]?.text ?? "", /变化01[\s\S]*审计结论$/);
});

void test("folding indexes exactly the dropped turns", () => {
  const history = buildSettlementHistory(turns(10), TURN_SIZE * 6);
  const kept = JSON.stringify(history.messages);
  for (let index = 1; index <= 10; index++) {
    const action = `行动${String(index).padStart(2, "0")}`;
    assert.notEqual(
      history.summary?.includes(action) === true,
      kept.includes(action),
      `第 ${index} 轮必须恰好出现在一处`,
    );
  }
  assert.ok(!kept.includes("行动01"));
});

function firstKept(total: number): string | undefined {
  return buildSettlementHistory(turns(total), TURN_SIZE * 8).messages[0]?.text;
}

void test("the fold point stays put for several turns", () => {
  const points = new Set([10, 11, 12].map(firstKept));
  assert.equal(points.size, 1);
  assert.notEqual([...points][0], "第 01 次输入");
});
