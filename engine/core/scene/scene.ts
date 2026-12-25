import type { SceneThreat, State } from "../state/state.ts";
import type { SceneEvent } from "./scene-schema.ts";

import { settleOldestObligation } from "../turn/obligations.ts";
import { createId } from "../utils/ids.ts";
import { passSceneLead } from "./scene-lead.ts";

/** 同时挂着的目标、威胁各自的上限；满了说明有过时的没了结。 */
const MAX_OPEN_ENTRIES = 5;

type SceneEntry = Pick<SceneThreat, "id" | "summary">;

export function updateScene(draft: State, event: SceneEvent): string {
  const { scene } = draft.public;
  switch (event.kind) {
    case "set-location":
      scene.location = event.location;
      return "地点已修正。";
    case "set-situation":
      scene.situation = event.situation;
      return `态势已更新为 ${event.situation}。`;
    case "set-scene-limits":
      scene.limits = event.limits;
      return "这场戏的限制已更新。";
    case "add-objective": {
      assertRoom(scene.objectives, "目标", "resolve-objective");
      const id = createId(draft, "objective");
      scene.objectives.push({ id, summary: event.summary });
      settleOldestObligation(draft, ["scene-objective"]);
      return `目标已加入：${id}。`;
    }
    case "resolve-objective": {
      const { id } = findEntry(scene.objectives, event.objective, "目标");
      scene.objectives = scene.objectives.filter((entry) => entry.id !== id);
      settleOldestObligation(draft, ["scene-objective"]);
      return `目标已了结：${id}。`;
    }
    case "add-threat": {
      assertRoom(scene.threats, "威胁", "clear-threat");
      const id = createId(draft, "threat");
      scene.threats.push({ id, summary: event.summary, severity: event.severity });
      settleOldestObligation(draft, ["scene-threat"]);
      return `威胁已加入：${id}。`;
    }
    case "clear-threat": {
      const { id } = findEntry(scene.threats, event.threat, "威胁");
      scene.threats = scene.threats.filter((entry) => entry.id !== id);
      settleOldestObligation(draft, ["scene-threat"]);
      return `威胁已清除：${id}。`;
    }
    case "pass-lead":
      return passSceneLead(draft, event);
    default:
      return event satisfies never;
  }
}

function assertRoom(entries: readonly SceneEntry[], label: string, closingKind: string): void {
  if (entries.length >= MAX_OPEN_ENTRIES) {
    throw new Error(
      `${label}已有 ${MAX_OPEN_ENTRIES} 条，先用 ${closingKind} 了结过时的：\n${listEntries(entries)}`,
    );
  }
}

/** 按编号或原文找；只写了一部分时，必须只对得上一条。 */
function findEntry(entries: readonly SceneEntry[], wanted: string, label: string): SceneEntry {
  const exact = entries.find(({ id, summary }) => id === wanted || summary === wanted);
  const [partial, ...others] = entries.filter(
    ({ summary }) => summary.includes(wanted) || wanted.includes(summary),
  );
  const found = exact ?? (others.length === 0 ? partial : undefined);
  if (found === undefined) {
    throw new Error(`没有找到唯一对应的${label}「${wanted}」。现有：\n${listEntries(entries)}`);
  }
  return found;
}

function listEntries(entries: readonly SceneEntry[]): string {
  return entries.length === 0
    ? "无"
    : entries.map(({ id, summary }) => `- ${id}: ${summary}`).join("\n");
}
