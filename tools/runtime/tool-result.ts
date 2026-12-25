export type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  /** 本轮所有调用都置为 true 时结束结算循环。 */
  terminate?: true;
};

export function textResult(text: string): ToolResult {
  return { content: [{ type: "text", text }] };
}
