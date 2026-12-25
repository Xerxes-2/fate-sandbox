import type { AuditInput, AuditTurn } from "../engine/audit/session-audit.ts";

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai";
import { createRegistry, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";

import { concealedIdentityNames } from "../engine/core/secrets/secret-facts.ts";
import { parseStateSchema } from "../engine/core/state/state-schema.ts";
import { type PlayerTurn, readBranch, readTurns } from "./branch.ts";
import { GameDoc, GameStateDoc, OpeningSheetDoc, ProseDigestDoc } from "./documents.ts";

export const DEFAULT_GAMES_DIRECTORY = join(import.meta.dirname, "..", "games");

export interface SaveContents {
  /** 当前分支，按时间顺序。 */
  turns: PlayerTurn[];
  /** 第一次输入是开局表，不是玩家的行动。 */
  openedFromSheet: boolean;
  audit: AuditInput;
  digests: ReadonlyMap<string, string>;
  /** 每个已结算回合结束时的 Game State，按回合记录的 id 索引；未经校验。 */
  states: ReadonlyMap<string, unknown>;
}

/** 离线脚本用的只读入口：不启动任务，不修改存档。 */
export async function readSave(path: string): Promise<SaveContents> {
  if (!existsSync(path)) {
    throw new Error(`存档不存在：${path}`);
  }
  const context = BACKGROUND_CONTEXT;
  const harness = await Harness.open(
    await openNodeSqliteStorage(path),
    { models: createModels(), registry: createRegistry(), readOnly: true },
    context,
  );
  try {
    const activeBranch = (await harness.snapshot(GameDoc, context))?.activeBranch ?? null;
    const conversation =
      activeBranch === null ? undefined : await harness.conversation(activeBranch, context);
    if (conversation === undefined) {
      throw new Error(`不是 Fate Sandbox 存档：${path}`);
    }
    const turns = readTurns(await readBranch(conversation, context));
    const states = await Promise.all(
      turns.map(async (turn) => {
        const last = turn.entries.at(-1);
        const at = last?.id ?? turn.inputId;
        const doc = await harness.snapshotAsOf(GameStateDoc, conversation.id, at, context);
        return doc?.state ?? undefined;
      }),
    );
    const digests = await harness.snapshot(ProseDigestDoc, context);
    const opening = await harness.snapshot(OpeningSheetDoc, conversation.id, context);
    return {
      turns,
      openedFromSheet: (opening?.sheet ?? null) !== null,
      audit: {
        turns: turns.map((turn, index) => auditTurn(turn, index + 1, states[index])),
        secrets: states.at(-1)?.["secrets"],
      },
      digests: new Map(Object.entries(digests?.digests ?? {})),
      states: new Map<string, unknown>(
        turns.flatMap((turn, index) => {
          const state = states[index];
          return turn.settlement === undefined || state === undefined
            ? []
            : [[turn.settlement.turn.turnId, state] as const];
        }),
      ),
    };
  } finally {
    await harness.close(context);
  }
}

function auditTurn(turn: PlayerTurn, index: number, state: unknown): AuditTurn {
  const messages = turn.entries.flatMap((entry) => entry.model ?? []);
  const accepted = new Set(
    messages.flatMap((message) =>
      message.role === "toolResult" && !message.isError ? [message.toolCallId] : [],
    ),
  );
  const parts = messages.flatMap((message) =>
    message.role === "assistant" ? message.content : [],
  );
  return {
    index,
    toolCalls: parts.flatMap((part) =>
      part.type === "toolCall"
        ? [{ name: part.name, args: part.arguments, accepted: accepted.has(part.id) }]
        : [],
    ),
    settlementText: parts.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n"),
    finalProse: turn.settlement?.turn.kind === "narrative" ? (turn.delivery?.text ?? "") : "",
    unrevealedSecrets: state === undefined ? [] : concealedIdentityNames(parseStateSchema(state)),
  };
}

export async function newestSave(directory: string = DEFAULT_GAMES_DIRECTORY): Promise<string> {
  const names = existsSync(directory) ? await readdir(directory) : [];
  const saves = await Promise.all(
    names
      .filter((name) => name.endsWith(".sqlite"))
      .map(async (name) => {
        const path = join(directory, name);
        return { path, modifiedAt: (await stat(path)).mtimeMs };
      }),
  );
  const newest = saves.toSorted((left, right) => right.modifiedAt - left.modifiedAt)[0];
  if (newest === undefined) {
    throw new Error(`${directory} 下没有存档`);
  }
  return newest.path;
}
