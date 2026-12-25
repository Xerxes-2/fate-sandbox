import type { JsonValue } from "@earendil-works/pi-ai";

import { validateToolArguments } from "@earendil-works/pi-ai/utils/validation";
import assert from "node:assert/strict";
import test from "node:test";

import {
  cloneState,
  commitState,
  getState,
  resetState,
} from "../../engine/core/state/state-store.ts";
import { recordObligation } from "../../engine/core/turn/obligations.ts";
import { TURN_EVENT_INPUT_SCHEMA } from "../../engine/core/turn/turn-event-schema.ts";
import { commitTurnTool, commitTurnToolDefinition } from "./commit-turn.ts";

// objectives/threats 是 beat-scoped：需要在 active beat 里验证 scene objective 事件的用例先开 beat。
// beat 开启现在走 commit_turn 的 begin-beat scene 子事件（backport lotm 8d72578）。
function beginBeatViaTool(objectives: string[]): void {
  commitTurnTool({
    time: { kind: "elapsed", elapsedMinutes: 1, reason: "开启测试 beat。" },
    events: [
      {
        kind: "begin-beat",
        title: "测试 beat",
        objectives,
        purpose: "测试设置 beat",
      },
    ],
  });
}

void test("commit_turn publishes exact schemas for discriminator-dependent scene events", () => {
  const addObjectiveSchema = findSchemaForLiteralKind(
    commitTurnToolDefinition.parameters,
    "add-objective",
  );
  const addThreatSchema = findSchemaForLiteralKind(
    commitTurnToolDefinition.parameters,
    "add-threat",
  );

  assert.deepEqual(addObjectiveSchema["required"], ["kind", "summary", "reason"]);
  assert.deepEqual(addThreatSchema["required"], ["kind", "summary", "severity", "reason"]);
  assert.doesNotMatch(JSON.stringify(addObjectiveSchema), /objectiveSummary/);
  assert.doesNotMatch(JSON.stringify(addThreatSchema), /threatSummary/);
});

function findSchemaForLiteralKind(value: unknown, kind: string): Record<string, unknown> {
  const result = tryFindSchemaForLiteralKind(value, kind);
  if (result === undefined) {
    throw new Error(`commit_turn schema 没有 kind=${kind} 的精确分支。`);
  }
  return result;
}

function tryFindSchemaForLiteralKind(
  value: unknown,
  kind: string,
): Record<string, unknown> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const properties = value["properties"];
  if (isRecord(properties)) {
    const kindSchema = properties["kind"];
    if (isRecord(kindSchema) && kindSchema["const"] === kind) {
      return value;
    }
  }
  for (const child of Object.values(value)) {
    if (Array.isArray(child)) {
      for (const item of child) {
        const result = tryFindSchemaForLiteralKind(item, kind);
        if (result !== undefined) {
          return result;
        }
      }
    } else {
      const result = tryFindSchemaForLiteralKind(child, kind);
      if (result !== undefined) {
        return result;
      }
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

void test("commitTurnTool requires top-level time", () => {
  resetState();

  assert.throws(
    () =>
      commitTurnTool({
        events: [],
      }),
    /time 必须是对象/,
  );
});

void test("commitTurnTool accepts travel time as the only state change", () => {
  resetState();

  const result = commitTurnTool({
    time: {
      kind: "travel",
      elapsedMinutes: 15,
      reason: "前往住宅区入口。",
      location: {
        boundary: "normal",
        detail: "住宅区入口",
        region: "斯诺菲尔德",
        site: "住宅区",
      },
    },
    events: [],
  });

  assert.match(result.content[0]?.text ?? "", /回合已提交/);
  assert.equal(getState().public.scene.location.detail, "住宅区入口");
});

void test("commitTurnTool accepts canonical non-time event kinds only", () => {
  resetState();
  beginBeatViaTool(["占位目标"]);

  const result = commitTurnTool({
    summary: "添加目标。",
    time: { kind: "elapsed", elapsedMinutes: 1, reason: "添加目标推进一个最小时间单位。" },
    events: [
      {
        kind: "add-objective",
        summary: "确认门外是否安全",
        reason: "门外有动静",
      },
    ],
  });

  assert.match(result.content[0]?.text ?? "", /回合已提交/);
});

void test("the examples in the commit_turn description pass the host's own argument check", () => {
  const { description, name, parameters } = commitTurnToolDefinition;
  const examples = description.split("\n").filter((line) => line.startsWith("  { kind:"));
  assert.equal(examples.length, 4);
  // 示例是 JS 写法的单行对象；补上键的引号就是 JSON，省略号换成一个占位目标。
  const events: JsonValue[] = examples.map((line) =>
    JSON.parse(line.replace("[...]", '["目标"]').replace(/([{,] )(\w+):/gu, '$1"$2":')),
  );
  const time = { kind: "elapsed", elapsedMinutes: 1, reason: "示例。" };
  assert.doesNotThrow(() =>
    validateToolArguments(
      { name, description, parameters },
      { type: "toolCall", id: "example", name, arguments: { time, events } },
    ),
  );
});

void test("complete-beat settles objective and continued-threat obligations", () => {
  resetState();
  beginBeatViaTool(["Reach the exit."]);
  const draft = cloneState();
  recordObligation(draft, {
    source: "combat-exchange",
    kind: "scene-objective",
    summary: "Land the objective.",
  });
  recordObligation(draft, {
    source: "combat-exchange",
    kind: "scene-threat",
    summary: "Preserve pressure.",
  });
  commitState(draft);

  const result = commitTurnTool({
    time: { kind: "elapsed", elapsedMinutes: 1, reason: "Escape succeeds at a cost." },
    events: [
      {
        kind: "complete-beat",
        outcome: "The pair reaches the exit while pursuit continues.",
      },
      {
        kind: "begin-beat",
        purpose: "Keep the pursuit alive.",
        title: "Outside, still pursued",
        objectives: ["Create distance."],
        threats: [{ summary: "The pursuer takes a flanking route.", severity: "high" }],
        situation: "escape",
      },
    ],
  });

  assert.match(result.content[0]?.text ?? "", /回合已提交/);
  assert.deepEqual(getState().public.obligations, []);
});

void test("commit_turn events stay one level deep with unique kinds", () => {
  const kinds: unknown[] = [];
  for (const variant of TURN_EVENT_INPUT_SCHEMA.anyOf) {
    kinds.push(variant.properties.kind.const);
    assert.ok(!("event" in variant.properties));
  }
  assert.equal(new Set(kinds).size, kinds.length);
  assert.throws(
    () =>
      commitTurnTool({
        time: { kind: "elapsed", elapsedMinutes: 1, reason: "旧写法。" },
        events: [{ kind: "economy", event: { kind: "spend-money" } }],
      }),
    /每项只有一层[\s\S]*spend-money/u,
  );
});

void test("complete-beat does not erase an unlanded threat obligation", () => {
  resetState();
  beginBeatViaTool(["Reach the exit."]);
  const draft = cloneState();
  recordObligation(draft, {
    source: "combat-exchange",
    kind: "scene-threat",
    summary: "Preserve pressure.",
  });
  commitState(draft);

  assert.throws(
    () =>
      commitTurnTool({
        time: { kind: "elapsed", elapsedMinutes: 1, reason: "The beat closes." },
        events: [
          {
            kind: "complete-beat",
            outcome: "The pair reaches the exit.",
          },
        ],
      }),
    /scene-threat/,
  );
});

void test("commitTurnTool does not commit state when a later domain event fails", () => {
  resetState();
  const before = getState();

  assert.throws(
    () =>
      commitTurnTool({
        summary: "测试事务原子性。",
        time: { kind: "elapsed", elapsedMinutes: 40, reason: "测试推进时间后失败。" },
        events: [
          {
            kind: "record-major-event",
            title: "无效记忆",
            summary: "缺少 claims。",
            consequences: [],
            claims: [],
          },
        ],
      }),
    /必须提供 claims/,
  );

  // Runner 未 commitState：Game State Store 保持提交前状态。
  assert.equal(getState().public.clock.currentAt, before.public.clock.currentAt);
  assert.equal(getState().public.scene.location.detail, before.public.scene.location.detail);
});
