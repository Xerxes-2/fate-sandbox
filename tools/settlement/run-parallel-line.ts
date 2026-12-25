import type { BackstageLineRequest } from "../../engine/core/backstage/backstage-director-prompt.ts";
import type { TypeBoxValidator } from "../../engine/core/utils/typebox-validation.ts";
import type { FateToolContext, FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";
import { Compile } from "typebox/compile";

import { buildBackstageDirectorPrompt } from "../../engine/core/backstage/backstage-director-prompt.ts";
import {
  assertBackstageLineIdle,
  recordBackstageRun,
} from "../../engine/core/backstage/backstage-runs.ts";
import { getBackstageResults, getState } from "../../engine/core/state/state-store.ts";
import { parseTypeBoxValue, trimStringsDeep } from "../../engine/core/utils/typebox-validation.ts";
import { runDomainEventTool } from "./domain-tool-runner.ts";

const RUN_PARALLEL_LINE_SCHEMA = Type.Object({
  lineId: Type.String({
    minLength: 1,
    description: "后台线标识，如 caster-ryudou、lancer-church；继续一条旧线就用原来的标识",
  }),
  elapsedMinutes: Type.Integer({
    minimum: 0,
    description: "本回合接下来还会推进多少分钟；commit_turn 已提交则填 0",
  }),
  note: Type.Optional(
    Type.String({
      minLength: 1,
      description:
        "可选：想让这条线推进什么、不能发生什么，以及本回合刚发生、还没有提交的事。账本和近况引擎会自动附上，不要重复",
    }),
  ),
});

const COMPILED = Compile(RUN_PARALLEL_LINE_SCHEMA);
const VALIDATOR: TypeBoxValidator<BackstageLineRequest> = COMPILED;

export async function runParallelLineTool(
  params: unknown,
  { backstage }: Pick<FateToolContext, "backstage">,
): Promise<ToolResult> {
  const request = parseTypeBoxValue(trimStringsDeep(params), "run_parallel_line", VALIDATOR);
  const { lineId } = request;
  assertBackstageLineIdle(getState(), getBackstageResults(), lineId);
  const runId = await backstage.start(buildBackstageDirectorPrompt(getState(), request), lineId);
  return runDomainEventTool({
    execute: (draft) => {
      recordBackstageRun(draft, { runId, lineId });
      return { runId, lineId };
    },
    details: (run) => run,
    message: () =>
      [
        `后台导演已启动（line ${lineId}），不阻塞本回合：照常完成本轮结算。`,
        "候选完成后会自动出现在后台账本，届时审查并落地或不采用。启动本身不算完成义务。",
      ].join("\n"),
  });
}

export const runParallelLineToolDefinition: FateToolDefinition = {
  name: "run_parallel_line",
  description: "启动一条后台线，由后台导演推演主角视野外发生的事；不阻塞当前回合。",
  parameters: RUN_PARALLEL_LINE_SCHEMA,
  execute: runParallelLineTool,
};
