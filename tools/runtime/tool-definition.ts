import type { TSchema } from "typebox";

import type { BackstageDirector } from "../../engine/core/backstage/backstage-director.ts";
import type { OpeningSheet } from "../../engine/core/campaign/opening-sheet.ts";
import type { ToolResult } from "./tool-result.ts";

/** 工具可用的宿主能力。Game State 不在这里：它由宿主绑定的状态槽提供。 */
export interface FateToolContext {
  signal: AbortSignal;
  backstage: BackstageDirector;
  /** 玩家点「开始」时定稿的开局表；不是从表单开局时缺省。 */
  openingSheet: OpeningSheet | undefined;
}

/**
 * 单个 Domain Event Tool 的完整契约：name + description + parameters + execute。
 * 与实现同文件维护，不依赖任何具体宿主。
 */
export interface FateToolDefinition {
  name: string;
  description: string;
  parameters: TSchema;
  execute(params: unknown, context: FateToolContext): Promise<ToolResult>;
}
