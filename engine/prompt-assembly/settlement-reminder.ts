import { isRecord } from "../core/utils/typebox-validation.ts";

const OPEN_TAG = "<settlement_reminder>";

/**
 * 模型想完整轮却没有调用任何工具就停下时，宿主替玩家催一次。它以 user 消息落盘，
 * 但不是玩家输入：回合划分与请求装配都必须用 `isSettlementReminder` 把它认出来。
 */
export const SETTLEMENT_REMINDER = [
  OPEN_TAG,
  "引擎提示，不是玩家输入：你停下了，但本轮还没有提交，刚才写的文字玩家看不到。",
  "继续结算上面那条玩家输入：已经成功的工具调用不要重做，补上还缺的，最后调用 submit_direction_packet。",
  "</settlement_reminder>",
].join("\n");

export function isSettlementReminder(message: unknown): boolean {
  if (!isRecord(message) || message["role"] !== "user") {
    return false;
  }
  const content = message["content"];
  const first: unknown = Array.isArray(content) ? content[0] : content;
  const text = isRecord(first) ? first["text"] : first;
  return typeof text === "string" && text.startsWith(OPEN_TAG);
}
