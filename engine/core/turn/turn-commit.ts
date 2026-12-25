import type { State, TurnTimePolicy } from "../state/state.ts";
import type { TurnCommitEvent } from "./turn-event-schema.ts";

import { updateActorCondition } from "../actor/actor-condition.ts";
import { setScenePresence } from "../actor/actor.ts";
import { updateServantForm } from "../actor/servant.ts";
import { collectDueNotices } from "../backstage/scheduled-event.ts";
import { updateEconomy } from "../economy/economy.ts";
import { recordMemory } from "../memory/memory.ts";
import { updateScene } from "../scene/scene.ts";
import { assertNonEmptyString } from "../utils/typebox-validation.ts";
import { assertNoOpenObligations } from "./obligations.ts";
import { appendTurnLogEntry } from "./turn-log.ts";
import { applyTurnTime } from "./turn-time.ts";

export type { TurnCommitEvent } from "./turn-event-schema.ts";

export interface TurnCommitInput {
  summary: string;
  time: TurnTimePolicy;
  events: TurnCommitEvent[];
}

export interface TurnCommitResult {
  message: string;
  warnings: string[];
}

export function commitTurn(draft: State, input: TurnCommitInput): TurnCommitResult {
  const summary = assertNonEmptyString(input.summary, "summary");
  const startedAt = draft.public.clock.currentAt;
  applyTurnTime(draft, input.time);
  for (const event of input.events) {
    applyTurnEvent(draft, event);
  }
  // 本轮裁决登记的义务必须在 events 里落地，账未清则整次提交回滚。
  assertNoOpenObligations(draft);
  appendTurnLogEntry(draft, {
    summary,
    startedAt,
    endedAt: draft.public.clock.currentAt,
    time: input.time,
  });
  const warnings = collectWarnings(draft, input);
  return { message: formatMessage(summary, input.events.length, warnings), warnings };
}

function applyTurnEvent(draft: State, event: TurnCommitEvent): void {
  switch (event.kind) {
    case "scene":
      updateScene(draft, event.event);
      return;
    case "scene-presence":
      setScenePresence(draft, event.event);
      return;
    case "actor-condition":
      updateActorCondition(draft, event.event);
      return;
    case "servant-form":
      updateServantForm(draft, event.event);
      return;
    case "economy":
      updateEconomy(draft, event.event);
      return;
    case "memory":
      recordMemory(draft, event.event);
      return;
    default:
      throw new Error("unreachable turn commit event kind");
  }
}

function collectWarnings(draft: State, input: TurnCommitInput): string[] {
  const warnings: string[] = [];
  warnings.push(...collectPacingWarnings(input));
  // 幕后待办：时间推进越过 dueAt / 时钟填满时，engine 直接在返回值里提醒（backlog #3）
  warnings.push(...collectDueNotices(draft));
  return warnings;
}

function collectPacingWarnings(input: TurnCommitInput): string[] {
  const warnings: string[] = [];
  if (input.events.length >= 3) {
    warnings.push(
      "叙事节奏：本轮已有多个领域事件；请停止压入下一前台冲突，先把当前意图、代价、NPC 反应和自然可接的新局面写足。",
    );
  }
  if (input.time.elapsedMinutes > 30) {
    warnings.push(
      "叙事节奏：本轮已推进较长时间；除必要的后台记录外，请不要继续游玩下一个前台冲突。",
    );
  }
  return warnings;
}

function formatMessage(summary: string, eventCount: number, warnings: readonly string[]): string {
  const lines = [`回合已提交：${summary}`, `领域事件：${eventCount}`];
  if (warnings.length > 0) {
    lines.push("检查提醒：", ...warnings.map((warning) => `- ${warning}`));
  }
  return lines.join("\n");
}
