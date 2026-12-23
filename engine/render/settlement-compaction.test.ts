import type { SettledTurn } from "../session-chronology/session-chronology.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { settledTurn } from "../session-chronology/session-chronology.ts";
import { parseDirectionPacket } from "./packet-schema.ts";
import { buildSettlementCompactionSummary, buildTurnCapsules } from "./settlement-compaction.ts";

interface TurnSpec {
  id?: string;
  input: string;
  packet: Record<string, unknown>;
  prose?: string;
}

function turn({ id = "t1", input, packet, prose }: TurnSpec): SettledTurn {
  const args =
    packet["needsRender"] === false
      ? packet
      : {
          needsRender: true,
          playerAction: "行动",
          resolvedChanges: ["变化"],
          npcStances: [],
          sensoryAnchors: ["锚点"],
          endWindow: "下一步",
          eventWeight: "normal",
          canonFacts: [],
          ...packet,
        };
  const base = { turnId: id, playerInput: input };
  return settledTurn(base, parseDirectionPacket(args, "packet"), prose);
}

void test("the summary indexes one line per settled turn", () => {
  const summary = buildSettlementCompactionSummary([
    turn({
      input: "贴上去！",
      packet: { playerAction: "Saber 突进", resolvedChanges: ["受阻", "魔力 -10"] },
    }),
    turn({ input: "规则问题：令咒怎么用？", packet: { needsRender: false, directReply: "……" } }),
  ]);

  assert.match(summary, /\[结算上下文截断摘要/);
  assert.match(summary, /以注入的 state 为准/);
  assert.match(summary, /- 玩家「贴上去！」｜Saber 突进→ 受阻；魔力 -10/);
  assert.match(summary, /- 玩家「规则问题：令咒怎么用？」｜meta\/OOC 轮，直答：……/);
});

void test("the summary caps the total number of indexed turns", () => {
  const summary = buildSettlementCompactionSummary(
    Array.from({ length: 171 }, (_, index) =>
      turn({ input: `旧轮 ${index + 1}。`, packet: { playerAction: "行动" } }),
    ),
  );
  assert.match(summary, /更早的 11 轮索引已丢弃/);
  assert.doesNotMatch(summary, /「旧轮 11。」/);
  assert.match(summary, /「旧轮 12。」/);
  assert.match(summary, /「旧轮 171。」/);
});

void test("long player input is excerpted", () => {
  const summary = buildSettlementCompactionSummary([
    turn({ input: "这是一段非常长的玩家输入".repeat(10), packet: {} }),
  ]);
  assert.match(summary, /…」/);
  assert.match(summary, /这是一段非常长的玩家输入这是一段非常长的玩家输入/);
});

void test("meta turns retain a bounded direct reply", () => {
  const reply = "令咒可以强化从者、强制命令或实现短距离转移。".repeat(10);
  const summary = buildSettlementCompactionSummary([
    turn({ input: "令咒怎么用？", packet: { needsRender: false, directReply: reply } }),
  ]);
  assert.match(summary, /meta\/OOC 轮，直答：令咒可以强化从者/);
  assert.match(summary, /…$/m);
  assert.ok(summary.length < reply.length + 300);
});

void test("the prose excerpt appears only for delivered prose", () => {
  const spec = { input: "抱起她", packet: { playerAction: "Saber offers to carry" } };
  const delivered = buildSettlementCompactionSummary([
    turn({ ...spec, prose: "你一手托住膝弯，一手稳住她的后背。" }),
  ]);
  assert.match(delivered, /▸ 正文：你一手托住膝弯/);
  assert.doesNotMatch(buildSettlementCompactionSummary([turn(spec)]), /▸ 正文/);
});

function detailedTurns(total: number): SettledTurn[] {
  return Array.from({ length: total }, (_, offset) => {
    const index = offset + 1;
    return turn({
      id: `t${index}`,
      input: `行动 ${index}`,
      packet: {
        playerAction: `行动 ${index} 落地`,
        resolvedChanges: [`变化 ${index}`],
        endWindow: `窗口 ${index}`,
        npcStances: [
          {
            actorId: "tohsaka-rin",
            stance: "警惕",
            wants: "情报",
            move: `主动动作 ${index}`,
            refusesToSay: "家族目标",
          },
        ],
        npcOmissions: [
          {
            actorId: "quiet-npc",
            reasonCode: "watching-silently",
            playerSafeNote: `静置表现 ${index}`,
          },
        ],
        sensoryAnchors: [`只供渲染的意象 ${index}`],
        canonFacts: [`只供渲染的原作事实 ${index}`],
      },
    });
  });
}

void test("recent turns keep ruling details; older turns collapse to one line", () => {
  const summary = buildSettlementCompactionSummary(detailedTurns(16));
  // 最近 12 轮（5..16）带细节行；更早（1..4）只有单行索引。
  assert.match(summary, /⌛ 收尾窗口：窗口 16/);
  assert.match(summary, /☰ tohsaka-rin：主动动作 5/);
  assert.doesNotMatch(summary, /⌛ 收尾窗口：窗口 4/);
  assert.doesNotMatch(summary, /☰ tohsaka-rin：主动动作 1$/mu);
  assert.match(summary, /- 玩家「行动 1」/);
});

void test("capsules preserve plot causality without renderer-only packet fields", () => {
  const capsules = buildTurnCapsules(detailedTurns(14));
  const latest = capsules.get("t14") ?? "";

  assert.equal(capsules.size, 14);
  assert.match(latest, /玩家「行动 14」｜行动 14 落地→ 变化 14/);
  assert.match(latest, /收尾窗口：窗口 14/);
  assert.match(latest, /tohsaka-rin：主动动作 14/);
  assert.match(latest, /quiet-npc（watching-silently）：静置表现 14/);
  assert.doesNotMatch(latest, /只供渲染的/);
  assert.doesNotMatch(capsules.get("t2") ?? "", /收尾窗口/);
});
