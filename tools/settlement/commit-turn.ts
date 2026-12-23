import type { TurnCommitEvent } from "../../engine/core/turn/turn-commit.ts";
import type { FateToolDefinition } from "../runtime/tool-definition.ts";
import type { ToolResult } from "../runtime/tool-result.ts";

import { Type } from "typebox";

import {
  assertNoOpenBackstageObligation,
  recordCanonicalTurnForBackstage,
} from "../../engine/core/backstage/backstage-obligation.ts";
import { dropFailedBackstageRuns } from "../../engine/core/backstage/backstage-runs.ts";
import { getBackstageResults } from "../../engine/core/state/state-store.ts";
import { commitTurn } from "../../engine/core/turn/turn-commit.ts";
import { normalizeTurnCommitInput } from "./commit-turn-normalizer.ts";
import { commitTurnEventsToolSchema } from "./commit-turn-tool-schema.ts";
import { resultDetails, runDomainEventTool } from "./domain-tool-runner.ts";
import { timePolicySchema } from "./time-policy-tool-schema.ts";

// complete-beat 事件就是 beat 边界信号。
function turnHasBeatBoundary(events: readonly TurnCommitEvent[]): boolean {
  return events.some((event) => event.kind === "scene" && event.event.kind === "complete-beat");
}

export function commitTurnTool(params: unknown): ToolResult {
  const input = normalizeTurnCommitInput(params);
  return runDomainEventTool({
    execute: (draft) => {
      // 延迟硬阻断：上一轮触发的后台推进义务无人处理时拒绝本次 canonical turn。
      const backstageResults = getBackstageResults();
      assertNoOpenBackstageObligation(draft, backstageResults);
      dropFailedBackstageRuns(draft, backstageResults);
      const result = commitTurn(draft, input);
      recordCanonicalTurnForBackstage(draft, {
        elapsedMinutes: input.time.elapsedMinutes,
        beatBoundary: turnHasBeatBoundary(input.events),
      });
      return result;
    },
    details: resultDetails,
    message: (result) => result.message,
  });
}

export const commitTurnToolDefinition: FateToolDefinition = {
  name: "commit_turn",
  description:
    "每轮叙事结束时一次性提交本轮所有状态变化。把这轮里发生的各种变化——经济收支、记忆记录、角色状态、场景更新、beat 开启/收口——打包放进 events 数组。\n\n" +
    "时间推进：顶层 time 必填（elapsedMinutes >= 1），时间独立于 events；地点移动用 time.kind=travel。\n\n" +
    "events 每项只有一层：kind 直接写具体事件，字段与 kind 平级。示例：\n" +
    '  { kind: "spend-money", purseId: "...", amount: 900, reason: "买药" }\n' +
    '  { kind: "record-daily-event", eventKind: "shopping", title: "...", summary: "..." }\n' +
    '  { kind: "complete-beat", outcome: "..." }\n' +
    '  { kind: "begin-beat", title: "潜入柳洞寺", purpose: "...", objectives: [...] }\n\n' +
    "【使用边界】\n" +
    "- 每次 canonical turn 都必须提交顶层 time\n" +
    "- Scene Beat 开启/收口只用 begin-beat / complete-beat；切换 beat 时先 complete-beat，再在后面单独写一条 begin-beat\n" +
    "- objectives/threats 是 beat-scoped：resolve-objective 不能解决最后一个目标，收口用 complete-beat\n" +
    "- resolve_combat_exchange 登记的义务必须在本次 events 里落地\n\n" +
    "禁区：\n" +
    "- 把它当裸 patch\n" +
    "- 在 events 里写时间或移动\n" +
    "- 提交隐藏事实到 public\n" +
    "- 同一回复连续提交多个前台 canonical turn",
  parameters: Type.Object({
    summary: Type.Optional(
      Type.String({
        description: "本轮玩家可见状态变化摘要；省略时自动生成",
      }),
    ),
    time: timePolicySchema(),
    events: commitTurnEventsToolSchema(),
  }),
  execute: async (params) => commitTurnTool(params),
};
