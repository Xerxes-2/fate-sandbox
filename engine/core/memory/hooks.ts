/** 未了的事的账本：记下、写进展、了结。了结的留着可查。 */

import type { HookState, State } from "../state/state.ts";

import { createId } from "../utils/ids.ts";
import { assertNonEmptyString } from "../utils/typebox-validation.ts";

/** 不了结旧的就不能一直加新的。 */
export const MAX_OPEN_HOOKS = 6;

export function openHook(draft: State, label: string): HookState {
  const labelValue = assertNonEmptyString(label, "label");
  const open = draft.public.hooks.filter(({ isOpen }) => isOpen);
  if (open.length >= MAX_OPEN_HOOKS) {
    throw new Error(
      `未了的事已有 ${open.length} 件：${open.map((hook) => `${hook.id}｜${hook.label}`).join("；")}。先了结不会再有下文的（close），再记新的。`,
    );
  }
  const hook: HookState = {
    id: createId(draft, "hook"),
    label: labelValue,
    isOpen: true,
    progress: [],
  };
  draft.public.hooks.push(hook);
  return hook;
}

export function updateHook(draft: State, hookId: string, progress: string): HookState {
  const hook = requireOpenHook(draft, hookId);
  hook.progress.push({
    at: draft.public.clock.currentAt,
    text: assertNonEmptyString(progress, "progress"),
  });
  return hook;
}

export function closeHook(draft: State, hookId: string, outcome: string): HookState {
  const hook = updateHook(draft, hookId, assertNonEmptyString(outcome, "outcome"));
  hook.isOpen = false;
  return hook;
}

/** 标题加最新进展；GM 简报和玩家面板共用。 */
export function describeHook({ label, progress }: HookState): string {
  const latest = progress.at(-1);
  return latest === undefined ? label : `${label}（最新：${latest.text}）`;
}

export function formatHookLedger(hooks: readonly HookState[]): string | undefined {
  const open = hooks.filter(({ isOpen }) => isOpen);
  if (open.length === 0) return undefined;
  const entries = open.map((hook) => `${hook.id}｜${describeHook(hook)}`).join("；");
  return `未了的事：${entries}。有实际进展时用 update_hook 记录；不必每轮都提。`;
}

function requireOpenHook(draft: State, hookId: string): HookState {
  const id = assertNonEmptyString(hookId, "hookId");
  const hook = draft.public.hooks.find((entry) => entry.id === id);
  if (hook === undefined) {
    const known = draft.public.hooks.map((entry) => entry.id).join(", ") || "（无）";
    throw new Error(`未了的事不存在: ${id}。已有: ${known}。`);
  }
  if (!hook.isOpen) {
    throw new Error(`${id} 已经了结；新的事请用 open 另记。`);
  }
  return hook;
}
