import type { TSchema } from "typebox";

import type { BackstageDirector } from "../../engine/core/backstage/backstage-director.ts";
import type { ShowrunnerAuditor } from "../../engine/core/showrunner/showrunner-auditor.ts";
import type { ToolResult } from "./tool-result.ts";

/** 工具可用的宿主能力。Game State 不在这里：它由宿主绑定的状态槽提供。 */
export interface FateToolContext {
  signal: AbortSignal;
  backstage: BackstageDirector;
  auditor: ShowrunnerAuditor;
}

/**
 * 单个 Domain Event Tool 的完整契约：name + description + parameters + execute。
 * 与实现同文件维护，不依赖任何具体宿主。
 */
export interface FateToolDefinition {
  name: string;
  description: string;
  parameters: TSchema;
  /** 最近一次成功结果在之后的回合里继续对结算器可见。 */
  retainLatestResult?: true;
  execute(params: unknown, context: FateToolContext): Promise<ToolResult>;
}
