import type {
  AssistantMessage,
  ImageContent,
  Message,
  Model,
  Models,
  ThinkingLevel,
  Tool,
  ToolCall,
} from "@earendil-works/pi-ai";

import type { OpeningValues } from "../engine/core/campaign/opening-edits.ts";
import type { CanonWiki } from "../engine/world-data/wiki-page.ts";
import type { ToolResult } from "../tools/runtime/tool-result.ts";

import { validateToolCall } from "@earendil-works/pi-ai";
import { type Static, Type } from "typebox";
import { Compile } from "typebox/compile";

import { buildOpeningAssistantPrompt } from "../engine/prompt-assembly/opening-assistant.ts";
import { hideThinking, stripThinkingResidue } from "../engine/render/strip-thinking.ts";
import {
  readCanonWikiTool,
  readCanonWikiToolDefinition,
  searchCanonWikiTool,
  searchCanonWikiToolDefinition,
} from "../tools/lookup/canon-wiki.ts";
import { lookupTool, lookupToolDefinition } from "../tools/lookup/lookup.ts";
import { modelMessage } from "./model-text.ts";

/** 一次回答里最多几轮工具调用；再多说明模型在原地打转。 */
const MAX_STEPS = 12;

const EDITS_SCHEMA = Type.Object({
  edits: Type.Array(
    Type.Object({
      path: Type.String({ description: "字段路径，照抄字段说明，例如 protagonist.name" }),
      value: Type.Union(
        [
          Type.String(),
          Type.Boolean(),
          Type.Array(Type.Record(Type.String(), Type.Union([Type.String(), Type.Boolean()]))),
        ],
        { description: "新的内容；空串表示清空，列表字段给完整列表" },
      ),
    }),
    { minItems: 1 },
  ),
});
const EDITS_VALIDATOR = Compile(EDITS_SCHEMA);
type Edits = Static<typeof EDITS_SCHEMA>["edits"];

const EDIT_TOOL: Tool = {
  name: "edit_opening",
  description:
    "改开局表，可以一次改多项。\n\n" +
    "使用边界：只写玩家说过、同意过或让你决定的内容；玩家自己写的字段会变成建议，等玩家采用。\n" +
    "有一项不合格时整次都不写入，按错误说明改好后重发。",
  parameters: EDITS_SCHEMA,
};
type Research = (
  args: unknown,
  input: Pick<OpeningAssistantInput, "wiki" | "signal">,
) => ToolResult | Promise<ToolResult>;
const RESEARCH: ReadonlyMap<string, Research> = new Map<string, Research>([
  [lookupToolDefinition.name, (args) => lookupTool(args)],
  [
    searchCanonWikiToolDefinition.name,
    (args, { wiki, signal }) => searchCanonWikiTool(args, wiki, signal),
  ],
  [
    readCanonWikiToolDefinition.name,
    (args, { wiki, signal }) => readCanonWikiTool(args, wiki, signal),
  ],
]);
/** 助手只能查设定和改表：碰不到 Game State，也不能开始游戏。 */
const TOOLS: Tool[] = [
  ...[lookupToolDefinition, searchCanonWikiToolDefinition, readCanonWikiToolDefinition].map(
    ({ name, description, parameters }) => ({ name, description, parameters }),
  ),
  EDIT_TOOL,
];

export type SpokenMessage =
  | { role: "user"; text: string; images: ImageContent[] }
  | { role: "assistant"; text: string };

export interface OpeningAssistantInput {
  models: Models;
  wiki: CanonWiki;
  model: Model<string>;
  reasoning: ThinkingLevel | undefined;
  sessionId: string;
  history: readonly SpokenMessage[];
  /** 玩家这句话、随附的图片和表单现状。 */
  request: Extract<SpokenMessage, { role: "user" }>;
  /** 改表并返回给模型看的结果；抛错表示整次没有写入。 */
  edit: (edits: OpeningValues) => Promise<string>;
  onText: (text: string) => void;
  signal: AbortSignal;
}

/** 回答玩家的一句话，中途可以查设定和改表。返回说给玩家听的全部文字。 */
export async function answerOpening(input: OpeningAssistantInput): Promise<string> {
  const systemPrompt = buildOpeningAssistantPrompt();
  const messages: Message[] = [...input.history, input.request].map((message) =>
    spokenMessage(message, input.model),
  );
  const said: string[] = [];
  for (let step = 0; step < MAX_STEPS; step++) {
    // oxlint-disable-next-line no-await-in-loop -- 每一步都依赖上一步的工具结果。
    const answer = await streamAnswer(input, systemPrompt, messages, (text) =>
      input.onText(joinSaid([...said, text])),
    );
    said.push(textOf(answer));
    const calls = answer.content.filter((part) => part.type === "toolCall");
    if (calls.length === 0) {
      return joinSaid(said);
    }
    messages.push(answer);
    for (const call of calls) {
      // oxlint-disable-next-line no-await-in-loop -- 几次改表有先后，后一次要看到前一次的结果。
      messages.push(await runTool(call, input));
    }
  }
  throw new Error("助手一直在查资料，没有给出回答。");
}

function spokenMessage(message: SpokenMessage, model: Model<string>): Message {
  return message.role === "assistant"
    ? modelMessage(message, model)
    : {
        role: "user",
        content: [...message.images, { type: "text", text: message.text }],
        timestamp: 0,
      };
}

async function streamAnswer(
  input: OpeningAssistantInput,
  systemPrompt: string,
  messages: readonly Message[],
  onText: (text: string) => void,
): Promise<AssistantMessage> {
  const events = input.models.streamSimple(
    input.model,
    { systemPrompt, messages: [...messages], tools: TOOLS },
    { signal: input.signal, reasoning: input.reasoning, sessionId: `${input.sessionId}:setup` },
  );
  let text = "";
  for await (const event of events) {
    if (event.type === "text_delta") {
      text += event.delta;
      onText(hideThinking(text));
    } else if (event.type === "done") {
      return event.message;
    } else if (event.type === "error") {
      throw new Error(event.error.errorMessage ?? "模型请求失败");
    }
  }
  throw new Error("模型没有给出回答。");
}

async function runTool(call: ToolCall, input: OpeningAssistantInput): Promise<Message> {
  input.signal.throwIfAborted();
  const reply = (text: string, isError: boolean): Message => ({
    role: "toolResult",
    toolCallId: call.id,
    toolName: call.name,
    content: [{ type: "text", text }],
    isError,
    timestamp: 0,
  });
  try {
    const args: unknown = validateToolCall(TOOLS, call);
    const research = RESEARCH.get(call.name);
    if (research !== undefined) {
      const { content } = await research(args, input);
      return reply(content.map((part) => part.text).join("\n"), false);
    }
    if (!EDITS_VALIDATOR.Check(args)) {
      throw new Error("edits 应为 [{ path, value }] 列表。");
    }
    return reply(await input.edit(toValues(args.edits)), false);
  } catch (error) {
    input.signal.throwIfAborted();
    return reply(error instanceof Error ? error.message : String(error), true);
  }
}

function toValues(edits: Edits): OpeningValues {
  return Object.fromEntries(edits.map(({ path, value }) => [path, value]));
}

function textOf(message: AssistantMessage): string {
  return stripThinkingResidue(
    message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(""),
  );
}

function joinSaid(parts: readonly string[]): string {
  return parts
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join("\n\n");
}
