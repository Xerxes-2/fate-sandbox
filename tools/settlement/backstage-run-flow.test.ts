import type { BackstageRunResult } from "../../engine/core/backstage/backstage-director.ts";
import type { StateSlot } from "../../engine/core/state/state-store.ts";
import type { State } from "../../engine/core/state/state.ts";

import assert from "node:assert/strict";
import test from "node:test";

import { backstageCandidate } from "../../engine/core/backstage/backstage.test-helper.ts";
import { openStateSlot, runWithStateSlot } from "../../engine/core/state/state-store.ts";
import { createFakeToolHost } from "../runtime/tool-context.test-helper.ts";
import { adoptBackstageCandidateTool } from "./adopt-backstage-candidate.ts";
import { commitTurnTool } from "./commit-turn.ts";
import { resolveBackstageLineTool } from "./resolve-backstage-line.ts";
import { runParallelLineTool } from "./run-parallel-line.ts";

const LINE = "caster-ryudou";
const NO_CHANGE = { outcome: "no-change", reasonCode: "advanced-recently", note: "确无推进。" };

interface Scenario {
  slot: StateSlot;
  startLine: () => Promise<string>;
  finish: (runId: string, result: BackstageRunResult) => void;
  commit: (minutes: number) => void;
}

/** 每个用例一个独立状态槽；`finish` 扮演宿主送达结果。 */
async function scenario(
  run: (scenario: Scenario, state: () => State) => Promise<void>,
): Promise<void> {
  const slot = openStateSlot();
  const host = createFakeToolHost();
  await runWithStateSlot(slot, () =>
    run(
      {
        slot,
        startLine: async () => {
          await runParallelLineTool(
            {
              lineId: LINE,
              elapsedMinutes: 60,
            },
            host,
          );
          return host.directorRuns.at(-1)?.runId ?? "";
        },
        finish: (runId, result) => {
          slot.backstageResults = new Map([...slot.backstageResults, [runId, result]]);
        },
        commit: (minutes) => {
          commitTurnTool({
            summary: "推进。",
            time: { kind: "elapsed", elapsedMinutes: minutes, reason: "推进时间。" },
            events: [],
          });
        },
      },
      () => slot.state,
    ),
  );
}

void test("an obligation blocks until a director runs, then again once its candidate arrives", async () => {
  await scenario(async ({ startLine, finish, commit }, state) => {
    commit(45);
    assert.throws(() => commit(1), /未完成的后台世界推进义务/);

    const runId = await startLine();
    commit(1);
    assert.equal(state().secrets.backstageObligations.length, 1);

    finish(runId, { kind: "candidate", candidate: backstageCandidate(LINE) });
    assert.throws(() => commit(1), /候选已送达/);

    adoptBackstageCandidateTool({ lineId: LINE });
    assert.equal(state().secrets.offscreenEventLog[0]?.summary, "Caster 正在抽取沉睡住户的魔力。");
    assert.deepEqual(state().secrets.facts[0]?.markers, ["结界外扩"]);
    assert.equal(state().secrets.backstageRuns.length, 0);
    assert.equal(state().secrets.backstageObligations.length, 0);
    commit(1);
  });
});

void test("no-change cannot discard a candidate that is still being written", async () => {
  await scenario(async ({ startLine, finish }, state) => {
    const runId = await startLine();
    assert.throws(() => adoptBackstageCandidateTool({ lineId: LINE }), /没有待审查的候选/);
    assert.throws(() => resolveBackstageLineTool(NO_CHANGE), /仍在运行/);

    finish(runId, { kind: "candidate", candidate: { kind: "nothing", reason: "时段太短" } });
    assert.throws(() => adoptBackstageCandidateTool({ lineId: LINE }), /无事发生/);
    resolveBackstageLineTool(NO_CHANGE);
    assert.equal(state().secrets.backstageRuns.length, 0);
    assert.throws(() => resolveBackstageLineTool(NO_CHANGE), /无需 resolve_backstage_line/);
  });
});

void test("a failed run does not settle the obligation and can be restarted", async () => {
  await scenario(async ({ startLine, finish, commit }, state) => {
    commit(45);
    finish(await startLine(), { kind: "failed", reason: "超时" });
    assert.throws(() => commit(1), /未完成的后台世界推进义务/);

    await startLine();
    assert.equal(state().secrets.backstageRuns.length, 1);
    commit(1);
    assert.equal(state().secrets.backstageObligations.length, 1);
  });
});
