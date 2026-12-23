import type { Context } from "@earendil-works/chord/context";
import type { ConversationId, DocumentReader } from "@earendil-works/pi-durable";

import type { BackstageRunResult } from "../engine/core/backstage/backstage-director.ts";

import { openStateSlot, type StateSlot } from "../engine/core/state/state-store.ts";
import { BackstageResultDoc, GameStateDoc } from "./documents.ts";

/**
 * 每条分支一个长寿命状态槽。durable 文档是真源，槽只是它的内存工作副本；
 * 提交失败时必须 `discard`，下次访问重新从文档打开。
 */
export class StateSlots {
  readonly #slots = new Map<ConversationId, StateSlot>();

  async open(
    reader: DocumentReader,
    conversationId: ConversationId,
    context: Context,
  ): Promise<StateSlot> {
    const slot =
      this.#slots.get(conversationId) ?? (await this.#load(reader, conversationId, context));
    const backstage = await reader.snapshot(BackstageResultDoc, context);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 只由导演任务写入，形状即 BackstageRunResult。
    const results = (backstage?.results ?? {}) as unknown as Record<string, BackstageRunResult>;
    slot.backstageResults = new Map(Object.entries(results));
    return slot;
  }

  discard(conversationId: ConversationId): void {
    this.#slots.delete(conversationId);
  }

  async #load(
    reader: DocumentReader,
    conversationId: ConversationId,
    context: Context,
  ): Promise<StateSlot> {
    const doc = await reader.snapshot(GameStateDoc, conversationId, context);
    // 等待期间可能已有并发调用打开了同一个槽；只保留先到的那个。
    const slot = this.#slots.get(conversationId) ?? openStateSlot(doc?.state ?? undefined);
    this.#slots.set(conversationId, slot);
    return slot;
  }
}
