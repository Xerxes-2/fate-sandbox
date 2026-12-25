import type { LintFinding } from "../audit/lint-rules.ts";
import type { RenderHistory } from "../session-chronology/session-chronology.ts";
import type { RenderDirectionPacket } from "./packet-schema.ts";

import { findSecretLeaks, lintFinalProse } from "../audit/lint-rules.ts";

/**
 * 散文史分层窗口（缓存友好：高低水位滞回，边界只在跨过高水位时
 * 按步长跳动，绝大多数轮次历史前缀字节级不变，provider 前缀缓存可逐轮命中）。
 *
 * - 全文层：最近 FULL_LOW..FULL_HIGH 轮的完整正文，语感连续性载体。
 * - 摘要层：更早轮次每轮一行，从该轮 direction packet 提取（零 LLM 成本）。
 */
const FULL_TURNS_HIGH = 16;
const FULL_TURNS_LOW = 10;
/** 全文层字符预算；heavy 轮堆积时按步长提前把旧转降级进摘要层。 */
const FULL_LAYER_CHAR_BUDGET = 45_000;
const DIGEST_TURNS_HIGH = 32;
const DIGEST_TURNS_LOW = 16;

/** 渲染器输入消息：扩展层映射成 pi-ai 消息后走 stream()。 */
export interface RendererMessage {
  role: "user" | "assistant";
  text: string;
}

/**
 * 不含 internalName：渲染器不得接触可能尚未公开的真实姓名。actorId 由模型起名，
 * 同样可能编码真名，只用来把 packet 换成固定译名，不写进渲染器输入。
 */
export interface RendererNameEntry {
  actorId: string;
  renderName: string;
  /** 写在名字后面的称呼规则，例如主角的性别。 */
  note?: string;
}

interface RenderedTurn {
  /** 绝对轮号（1 起）；永不重编，保证摘要行字节稳定 */
  turn: number;
  playerInput: string;
  prose: string;
  digest: string;
}

/** writer 产出的高质量摘要，按回合 id 索引。 */
export type ProseDigestOverrides = ReadonlyMap<string, string>;

/**
 * 装配渲染器（Pass B）输入：append-only 的多消息对话形。
 *
 * [user 摘要层?] + (user 玩家输入 / assistant 旧正文) \xd7 全文层
 * + user(本轮输入 + packet)。旧正文放 assistant 位：前缀逐轮可缓存，
 * 且模型把它们当「自己写的」，文风延续更自然。
 */
export function buildRendererMessages(
  history: RenderHistory,
  packet: RenderDirectionPacket,
  nameEntries: readonly RendererNameEntry[],
  digestOverrides?: ProseDigestOverrides,
  npcRenderCards?: string,
  premise?: string,
): RendererMessage[] {
  const turns: RenderedTurn[] = history.turns.map((turn, index) => {
    const turnNumber = index + 1;
    const writerDigest = digestOverrides?.get(turn.turnId);
    return {
      turn: turnNumber,
      playerInput: turn.playerInput,
      prose: turn.prose,
      digest:
        writerDigest === undefined
          ? buildTurnDigest(turnNumber, turn.packet)
          : `Turn ${turnNumber}: ${writerDigest}`,
    };
  });
  const fullStart = resolveFullLayerStart(turns);
  const digestStart = hysteresisStart(fullStart, DIGEST_TURNS_HIGH, DIGEST_TURNS_LOW);

  const result: RendererMessage[] = [];
  const digestTurns = turns.slice(digestStart, fullStart);
  if (digestTurns.length > 0) {
    result.push({
      role: "user",
      text: [
        "# Early Turn Digest (event continuity reference only)",
        "",
        ...digestTurns.map((turn) => turn.digest),
      ].join("\n"),
    });
  }
  for (const turn of turns.slice(fullStart)) {
    result.push({ role: "user", text: turn.playerInput });
    result.push({ role: "assistant", text: turn.prose });
  }

  const isOpeningScene = history.mode === "opening";
  const finalSections: string[] = [];
  if (isOpeningScene) {
    finalSections.push(...buildOpeningSceneSection());
  }
  if (premise !== undefined) {
    finalSections.push("# Story Premise", "", premise, "");
  }
  finalSections.push("# Current Player Input", "", history.currentInput, "");
  finalSections.push(...buildRendererNameSection(nameEntries));
  if (npcRenderCards !== undefined && npcRenderCards.length > 0) {
    finalSections.push(
      "# NPC Render Cards",
      "",
      "Use these player-safe cards to stage NPC posture, action texture, and dialogue voice. They do not authorize new facts or actions beyond the Direction Packet.",
      "",
      npcRenderCards,
      "",
    );
  }
  finalSections.push(
    "# Direction Packet",
    "",
    "```json",
    JSON.stringify(nameActorsInPacket(packet, nameEntries), null, 2),
    "```",
    "",
    "npcOmissions, when present, are binding: those present actors stay inactive this turn. Do not give them an active beat; at most reflect the playerSafeNote surface. Never invent actions for them.",
    "suggestedActions, when present, are UI-only. Do not mention, number, summarize, or paraphrase them in prose; end on endWindow instead.",
    isOpeningScene
      ? "Render the complete story opening under the Opening Scene contract. Treat # Current Player Input as premise and setup, not as dialogue to answer. Output only Chinese body prose."
      : "Continue directly from the latest body prose. First turn # Current Player Input into in-scene action or speech; do not preface it with renewed environment setup, character introduction, or a recap of the established situation. Then render consequences under the Direction Packet constraints. Output only Chinese body prose.",
  );
  result.push({ role: "user", text: finalSections.join("\n") });
  return result;
}

type NamedPacketEntry<Entry extends { actorId: string }> = Omit<Entry, "actorId"> & {
  renderName: string;
};

type RendererPacket = Omit<
  RenderDirectionPacket,
  "npcStances" | "npcOmissions" | "leadDecision"
> & {
  leadDecision?: NamedPacketEntry<NonNullable<RenderDirectionPacket["leadDecision"]>>;
  npcStances: NamedPacketEntry<RenderDirectionPacket["npcStances"][number]>[];
  npcOmissions?: NamedPacketEntry<NonNullable<RenderDirectionPacket["npcOmissions"]>[number]>[];
};

function nameActorsInPacket(
  packet: RenderDirectionPacket,
  nameEntries: readonly RendererNameEntry[],
): RendererPacket {
  const names = new Map(nameEntries.map((entry) => [entry.actorId, entry.renderName]));
  const nameOf = (actorId: string): string => {
    const name = names.get(actorId);
    if (name === undefined) {
      throw new Error(`packet 里的 actor 没有固定译名：${actorId}`);
    }
    return name;
  };
  const { npcStances, npcOmissions, leadDecision, ...rest } = packet;
  return {
    ...rest,
    ...(leadDecision === undefined
      ? {}
      : {
          leadDecision: {
            renderName: nameOf(leadDecision.actorId),
            decision: leadDecision.decision,
          },
        }),
    npcStances: npcStances.map(({ actorId, ...stance }) => ({
      renderName: nameOf(actorId),
      ...stance,
    })),
    ...(npcOmissions === undefined
      ? {}
      : {
          npcOmissions: npcOmissions.map(({ actorId, ...omission }) => ({
            renderName: nameOf(actorId),
            ...omission,
          })),
        }),
  };
}

function buildOpeningSceneSection(): string[] {
  return [
    "# Render Mode",
    "",
    "Opening Scene — Story Beginning",
    "",
    "Follow the opening_protocol in the system prompt. Treat Current Player Input as premise and setup rather than dialogue to answer.",
    "",
  ];
}

function buildRendererNameSection(nameEntries: readonly RendererNameEntry[]): string[] {
  if (nameEntries.length === 0) {
    return [];
  }
  const lines = [
    "# Actor Render Names (binding)",
    "",
    "Use each name below exactly for every appearance in Chinese prose. Never invent, vary, or re-transliterate these names into different Chinese homophones \u2014 reuse the spelling below verbatim each turn.",
  ];
  for (const entry of nameEntries) {
    const note = entry.note === undefined ? "" : ` (${entry.note})`;
    lines.push(`- ${entry.renderName}${note}`);
  }
  lines.push("");
  return lines;
}

function buildTurnDigest(turn: number, packet: RenderDirectionPacket): string {
  const changeText =
    packet.resolvedChanges.length > 0 ? `。${packet.resolvedChanges.join("，")}` : "";
  return `Turn ${turn}: ${packet.playerAction}${changeText}`;
}

/**
 * 滞回起点：total ≤ high 时全部保留；超出后边界按 step=high-low 对齐跳动，
 * 窗口在 (low, high] 间振荡，每 step 轮才作废一次前缀。
 */
function hysteresisStart(total: number, high: number, low: number): number {
  if (total <= high) return 0;
  const step = high - low;
  return Math.ceil((total - high) / step) * step;
}

/** 全文层起点：轮数滞回 + 字符预算（超预算时按同一步长继续前移）。 */
function resolveFullLayerStart(turns: readonly RenderedTurn[]): number {
  const step = FULL_TURNS_HIGH - FULL_TURNS_LOW;
  let start = hysteresisStart(turns.length, FULL_TURNS_HIGH, FULL_TURNS_LOW);
  while (
    turns.length - start > FULL_TURNS_LOW &&
    totalProseChars(turns, start) > FULL_LAYER_CHAR_BUDGET
  ) {
    start = Math.min(start + step, turns.length - FULL_TURNS_LOW);
  }
  return start;
}

function totalProseChars(turns: readonly RenderedTurn[], start: number): number {
  return turns.slice(start).reduce((chars, turn) => chars + turn.prose.length, 0);
}

export interface ProseLintReport {
  findings: LintFinding[];
  /** block 级（未揭示秘密泄漏）命中 */
  leaks: LintFinding[];
}

export function lintRenderedProse(
  prose: string,
  unrevealedSecrets: readonly string[],
): ProseLintReport {
  const leaks = findSecretLeaks(prose, unrevealedSecrets);
  return { findings: [...lintFinalProse(prose), ...leaks], leaks };
}

/** 终防线：重试后仍泄漏时遮蔽秘密字符串，保证正文可发而秘密不可读。 */
export function redactSecrets(prose: string, secrets: readonly string[]): string {
  let redacted = prose;
  for (const secret of secrets) {
    if (secret.length === 0) {
      continue;
    }
    redacted = redacted.replaceAll(secret, "▮".repeat(Math.min(secret.length, 4)));
  }
  return redacted;
}

/** 重试输入：原消息序列 + 首稿（assistant 位） + 违规清单；前缀与首次调用完全一致，缓存可复用。 */
export function buildLintRetryMessages(
  baseMessages: readonly RendererMessage[],
  firstProse: string,
  findings: readonly LintFinding[],
): RendererMessage[] {
  return [
    ...baseMessages,
    { role: "assistant", text: firstProse },
    {
      role: "user",
      text: [
        "你刚才的产出违反了以下输出契约条目，请重写全文修正：",
        ...findings.map((finding) => `- [${finding.ruleId}] ${finding.match}`),
        "",
        "保持事件、对白语义与篇幅不变。",
        "只输出修正后的正文。",
      ].join("\n"),
    },
  ];
}
