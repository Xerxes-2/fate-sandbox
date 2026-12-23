import assert from "node:assert/strict";
import test from "node:test";

import { createInitialState } from "../state/state-store.ts";
import { parseMemoryEvent } from "./memory-schema.ts";
import { recordMemory } from "./memory.ts";

void test("recordMemory stores pinned facts in public campaign memory", () => {
  const draft = createInitialState();

  const result = recordMemory(draft, {
    kind: "pin-fact",
    scope: "protagonist",
    subject: draft.public.protagonistActorId,
    text: "玩家确认自己是御主。",
    sourceEventId: null,
    claims: [{ kind: "mundane", statement: "玩家确认自己是御主。", certainty: "confirmed" }],
  });

  const fact = draft.public.memory.pinnedFacts.find((entry) => entry.id === result.factId);
  assert.equal(fact?.text, "玩家确认自己是御主。");
});

void test("recordMemory stores major events with consequences", () => {
  const draft = createInitialState();

  const result = recordMemory(draft, {
    kind: "record-major-event",
    title: "契约成立",
    summary: "玩家与 Saber 缔结契约。",
    consequences: ["玩家成为御主。"],
    claims: [{ kind: "mundane", statement: "玩家与 Saber 缔结契约。", certainty: "confirmed" }],
  });

  const event = draft.public.memory.eventLog.find((entry) => entry.id === result.eventId);
  assert.equal(event?.title, "契约成立");
  assert.deepEqual(event?.consequences, ["玩家成为御主。"]);
});

void test("recordMemory requires structured claims", () => {
  const draft = createInitialState();

  assert.throws(
    () =>
      recordMemory(draft, {
        kind: "record-major-event",
        title: "柳洞寺确认情报",
        summary: "凛确认 Caster 正在柳洞寺。",
        consequences: ["Caster 位置已确认。"],
        claims: [],
      }),
    /必须提供 claims/,
  );

  assert.throws(() => {
    const invalidEvent = {
      kind: "record-major-event",
      title: "柳洞寺确认情报",
      summary: "凛确认 Caster 正在柳洞寺。",
      consequences: ["Caster 位置已确认。"],
    };
    // @ts-expect-error runtime boundary regression: tool input may omit claims even though TypeScript callers cannot.
    recordMemory(draft, invalidEvent);
  }, /必须提供 claims/);
});

void test("recordMemory accepts missing major event consequences as empty", () => {
  const draft = createInitialState();

  const result = recordMemory(draft, {
    kind: "record-major-event",
    title: "新都采购急救物资",
    summary: "卫宫士郎与远坂凛在新都商业街采购急救物资并返回卫宫宅。",
    claims: [
      {
        kind: "mundane",
        statement: "卫宫士郎在新都商业街购买了急救物资。",
        certainty: "observed",
      },
    ],
  });

  const event = draft.public.memory.eventLog.find((entry) => entry.id === result.eventId);
  assert.deepEqual(event?.consequences, []);
});

void test("recordMemory rejects non-mundane confirmed claims without evidence", () => {
  const draft = createInitialState();

  assert.throws(
    () =>
      recordMemory(draft, {
        kind: "record-major-event",
        title: "柳洞寺确认情报",
        summary: "凛确认 Caster 正在柳洞寺。",
        consequences: ["Caster 位置已确认。"],
        claims: [
          {
            kind: "location",
            statement: "凛确认 Caster 正在柳洞寺。",
            certainty: "confirmed",
          },
        ],
      }),
    /非 mundane claim 必须提供 evidence/,
  );
});

void test("recordMemory accepts explicitly worded hypotheses", () => {
  const draft = createInitialState();

  const result = recordMemory(draft, {
    kind: "record-major-event",
    title: "关于柳洞寺的未证实猜测",
    summary: "士郎猜测 Caster 可能与柳洞寺有关，但没有证据确认。",
    consequences: ["该猜测未证实，不能作为行动事实。"],
    claims: [
      {
        kind: "location",
        statement: "士郎猜测 Caster 可能与柳洞寺有关。",
        certainty: "hypothesis",
      },
    ],
  });

  const event = draft.public.memory.eventLog.find((entry) => entry.id === result.eventId);
  assert.match(event?.summary ?? "", /猜测/);
});

void test("recordMemory rejects hypothesis worded as confirmed fact", () => {
  const draft = createInitialState();

  assert.throws(
    () =>
      recordMemory(draft, {
        kind: "pin-fact",
        scope: "world",
        subject: "柳洞寺",
        text: "凛确认 Caster 正在柳洞寺。",
        sourceEventId: null,
        claims: [
          {
            kind: "location",
            statement: "凛确认 Caster 正在柳洞寺。",
            certainty: "hypothesis",
          },
        ],
      }),
    /不能写成确认事实/,
  );
});

void test("recordMemory stores daily events without claims", () => {
  const draft = createInitialState();

  const result = recordMemory(draft, {
    kind: "record-daily-event",
    eventKind: "shopping",
    title: "新都采购",
    summary: "在新都商业街购入两件雨衣，花费2400円。",
  });

  const event = draft.public.memory.dailyEvents.find((entry) => entry.id === result.dailyEventId);
  assert.equal(event?.eventKind, "shopping");
  assert.equal(event?.title, "新都采购");
});

void test("recordMemory allows pin-fact without claims", () => {
  const draft = createInitialState();

  const result = recordMemory(draft, {
    kind: "pin-fact",
    scope: "protagonist",
    subject: draft.public.protagonistActorId,
    text: "玩家住在卫宫宅。",
    sourceEventId: null,
  });

  const fact = draft.public.memory.pinnedFacts.find((entry) => entry.id === result.factId);
  assert.equal(fact?.text, "玩家住在卫宫宅。");
});

void test("recordMemory persists major event claims for recall", () => {
  const draft = createInitialState();

  const result = recordMemory(draft, {
    kind: "record-major-event",
    title: "契约成立",
    summary: "玩家与 Saber 缔结契约。",
    claims: [{ kind: "mundane", statement: "玩家与 Saber 缔结契约。", certainty: "confirmed" }],
  });

  const event = draft.public.memory.eventLog.find((entry) => entry.id === result.eventId);
  assert.equal(event?.claims?.[0]?.statement, "玩家与 Saber 缔结契约。");
});

void test("recordMemory accepts actual daily summaries", () => {
  const draft = createInitialState();

  const result = recordMemory(draft, {
    kind: "record-daily-summary",
    startDate: "2004-01-30T00:00:00.000Z",
    endDate: "2004-01-30T23:59:00.000Z",
    summary: "今日下午在新都完成采购并返回卫宫宅休整。",
  });

  assert.equal(draft.public.memory.dailySummaries[0]?.id, result.dailySummaryId);
});

const recordHypothesis = (statement: string): unknown =>
  recordMemory(createInitialState(), {
    kind: "record-major-event",
    title: "传闻",
    summary: statement,
    claims: [{ kind: "identity", statement, certainty: "hypothesis" }],
  });

void test("everyday characters in a hypothesis do not read as confirmation", () => {
  for (const statement of [
    "他可能认识凛",
    "传闻她一定见过圣杯",
    "似乎有人来过",
    "还不确定他是谁",
  ]) {
    assert.doesNotThrow(() => recordHypothesis(statement), statement);
  }
  assert.throws(() => recordHypothesis("他能打开门"), /必须明确标注/);
});

void test("a pinned fact does not need a source event", () => {
  const draft = createInitialState();
  const event = parseMemoryEvent(
    { kind: "pin-fact", scope: "protagonist", subject: "林晓", text: "时薪九百日元" },
    "event",
  );
  recordMemory(draft, event);
  assert.equal(draft.public.memory.pinnedFacts.at(-1)?.sourceEventId, null);
});
