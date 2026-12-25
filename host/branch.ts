import type { Context } from "@earendil-works/chord/context";
import type { UserMessage } from "@earendil-works/pi-ai";
import type { Cursor, EntryId, EntryQuery, EntryRecord, Page } from "@earendil-works/pi-durable";

import type { CombatExchangeRecord } from "../engine/core/combat/combat-exchange-schema.ts";
import type { ProseDelivery } from "./prose-delivery.ts";

import { UserEntry } from "@earendil-works/pi-durable";

import { isSettlementReminder } from "../engine/prompt-assembly/settlement-reminder.ts";
import {
  formatSkillPlayerInput,
  parseSkillInvocation,
} from "../engine/prompt-assembly/skill-invocation.ts";
import { parseDirectionPacket } from "../engine/render/packet-schema.ts";
import { settledTurn, type SettledTurn } from "../engine/session-chronology/session-chronology.ts";
import { ProseEntry, TurnEntry } from "./documents.ts";

const PAGE_SIZE = 500;

/** `Conversation`、`HookApi` 与 `TaskRuntime` 共有的历史读取面。 */
export interface EntryReader {
  entries(
    query: Omit<EntryQuery, "conversationId">,
    limit: number,
    cursor: Cursor | undefined,
    context: Context,
  ): Promise<Page<EntryRecord, Cursor>>;
}

/** 按时间顺序读出一条分支的全部条目，含从父分支继承的历史。 */
export async function readBranch(reader: EntryReader, context: Context): Promise<EntryRecord[]> {
  const entries: EntryRecord[] = [];
  let cursor: Cursor | undefined;
  do {
    // oxlint-disable-next-line no-await-in-loop -- 游标分页只能串行。
    const page = await reader.entries({ order: "ascending" }, PAGE_SIZE, cursor, context);
    entries.push(...page.items);
    cursor = page.next;
  } while (cursor !== undefined);
  return entries;
}

export interface Settlement {
  turnId: EntryId;
  turn: SettledTurn;
  exchanges: readonly CombatExchangeRecord[];
}

/** 分支上的一个玩家回合：一次输入，至多一份被接受的 packet，至多一次交付。 */
export interface PlayerTurn {
  inputId: EntryId;
  content: UserMessage["content"];
  /** 提交给结算器的原文；技能调用在这里是规则全文。 */
  inputText: string;
  /** 玩家可见形式。 */
  playerInput: string;
  settlement?: Settlement;
  delivery?: ProseDelivery;
  /** 本轮的全部条目，从玩家输入开始。 */
  entries: EntryRecord[];
}

/** 读出回合。归属来自 TurnEntry 与 ProseEntry 记录的 id，不靠条目相邻关系推断。 */
export function readTurns(entries: readonly EntryRecord[]): PlayerTurn[] {
  const turns: PlayerTurn[] = [];
  const byInput = new Map<EntryId, PlayerTurn>();
  const byTurn = new Map<EntryId, PlayerTurn>();
  for (const entry of entries) {
    const message = entry.model?.[0];
    if (UserEntry.is(entry) && message?.role === "user" && !isSettlementReminder(message)) {
      const inputText = userText(message.content);
      const invocation = parseSkillInvocation(inputText);
      const turn: PlayerTurn = {
        inputId: entry.id,
        content: message.content,
        inputText,
        playerInput: invocation === undefined ? inputText : formatSkillPlayerInput(invocation),
        entries: [entry],
      };
      turns.push(turn);
      byInput.set(entry.id, turn);
      continue;
    }
    turns.at(-1)?.entries.push(entry);
    if (TurnEntry.is(entry)) {
      const turn = required(byInput.get(entry.data.inputId), `回合记录 ${entry.id}`);
      const packet = parseDirectionPacket(entry.data.packet, `回合记录 ${entry.id}`);
      const base = { turnId: String(entry.id), playerInput: turn.playerInput };
      turn.settlement = {
        turnId: entry.id,
        turn: settledTurn(base, packet, undefined),
        exchanges: entry.data.exchanges,
      };
      byTurn.set(entry.id, turn);
    } else if (ProseEntry.is(entry)) {
      const turn = required(byTurn.get(entry.data.details.turnId), `正文 ${entry.id}`);
      turn.delivery = entry.data;
      if (turn.settlement?.turn.kind === "narrative") {
        turn.settlement.turn.prose = entry.data.text;
      }
    }
  }
  return turns;
}

/** 分支上全部已结算回合，按时间顺序。 */
export function settledTurns(turns: readonly PlayerTurn[]): SettledTurn[] {
  return turns.flatMap((turn) => turn.settlement?.turn ?? []);
}

function userText(content: UserMessage["content"]): string {
  return typeof content === "string"
    ? content
    : content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");
}

function required(turn: PlayerTurn | undefined, label: string): PlayerTurn {
  if (turn === undefined) {
    throw new Error(`${label} 指向不存在的回合。`);
  }
  return turn;
}
