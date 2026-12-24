/** 玩家操作不合时宜或参数不对；消息可以直接展示。 */
export class GameActionError extends Error {}

/** 解析玩家输入时的错误都是玩家能改正的，原样展示。 */
export function playerFacing<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw new GameActionError(error instanceof Error ? error.message : String(error));
  }
}
