import { existsSync, readFileSync } from "node:fs";

/**
 * 输出契约的机械检查：交付包装、伪菜单、格式残留、系统报告腔，以及未揭示秘密。
 *
 * 只收“出现即错误”的模式。措辞品味不在这里：它属于 `prompts/render/style-rules.md`
 * 和玩家自己的 `prompts/user/prose-lint.json`。
 */

export type LintSeverity = "warn" | "block";

export interface LintFinding {
  ruleId: string;
  severity: LintSeverity;
  /** 命中的原文片段 */
  match: string;
  /** 命中处前后文摘录，便于人工定位 */
  excerpt: string;
}

type RuleScope = "opening" | "ending" | "anywhere" | "per-line";
interface LocalProseRule {
  id: string;
  scope: RuleScope;
  pattern: string;
}

interface ProseRule {
  id: string;
  scope: RuleScope;
  /** 必须带 g flag；每次匹配前 lastIndex 会被重置 */
  pattern: RegExp;
}

/** ending scope 检查的结尾窗口长度（字符） */
const ENDING_WINDOW_CHARS = 160;
const EXCERPT_RADIUS = 24;

const LOCAL_PROSE_LINT_PATH = "prompts/user/prose-lint.json";

const PROSE_RULES: readonly ProseRule[] = [
  {
    id: "opening-delivery-wrapper",
    scope: "opening",
    pattern: /^[「『"'（(]?(?:好的|好。|好，|以下是|那么|状态已经|现在为你写)/g,
  },
  {
    id: "pseudo-menu-ending",
    scope: "ending",
    pattern:
      /你可以[^。！？\n]{0,50}(?:也可以|或者)|左边是[^。！？\n]{0,50}右边是|是[^。！？\n，]{1,30}还是[^。！？\n]{1,30}[？?]/g,
  },
  {
    // 伪菜单套台词壳：「A，或者B，由你定」——枚举选项+把决定权句式化
    // 地交还玩家。台词内外都禁：这是系统发选项，不是角色在说话。
    id: "pseudo-menu-in-dialogue",
    scope: "ending",
    pattern:
      /[^。！？\n]{1,24}，或者[^。！？\n]{1,24}，(?:都)?(?:由|看|听)?你(?:来)?(?:定|决定|选|拿主意)/g,
  },
  { id: "markdown-divider", scope: "per-line", pattern: /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/g },
  { id: "markdown-heading", scope: "per-line", pattern: /^#{1,6}\s/g },
  {
    id: "machine-artifact",
    scope: "per-line",
    pattern: /^\s*[{}]\s*,?\s*$|^```|"[A-Za-z_][A-Za-z0-9_]*"\s*:/g,
  },
  {
    // 闭合的思维段已在 lint 前剥离；还能看到开标签，说明思考稿没有收尾、混进了正文。
    id: "thinking-residue",
    scope: "anywhere",
    pattern: /<(?:thinking|think|thought)\b[^>]*>/gi,
  },
  { id: "html-tag", scope: "anywhere", pattern: /<\/?(?:br|p|div|span|b|i|em|strong)\s*\/?>/gi },
  {
    id: "report-sentence",
    scope: "anywhere",
    pattern: /目标完成|威胁提升|当前局势|可选行动如下/g,
  },
];

function makeExcerpt(text: string, index: number, matchLength: number): string {
  const start = Math.max(0, index - EXCERPT_RADIUS);
  const end = Math.min(text.length, index + matchLength + EXCERPT_RADIUS);
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
}

function loadLocalProseRules(): ProseRule[] {
  if (!existsSync(LOCAL_PROSE_LINT_PATH)) {
    return [];
  }
  const raw = parseLocalProseLintFile();
  if (!isRecord(raw) || !Array.isArray(raw["rules"])) {
    throw new Error(`${LOCAL_PROSE_LINT_PATH}: root must be { rules: [...] }`);
  }
  return raw["rules"].map(parseLocalProseRule);
}

function parseLocalProseLintFile(): unknown {
  try {
    return JSON.parse(readFileSync(LOCAL_PROSE_LINT_PATH, "utf-8"));
  } catch (error) {
    throw new Error(`${LOCAL_PROSE_LINT_PATH}: invalid JSON or unreadable file`, { cause: error });
  }
}

function parseLocalProseRule(raw: unknown, index: number): ProseRule {
  if (!isRecord(raw)) {
    throw new Error(`${LOCAL_PROSE_LINT_PATH}: rules[${index}] must be an object`);
  }
  const rule = readLocalProseRule(raw, index);
  return { id: rule.id, scope: rule.scope, pattern: compileLocalPattern(rule, index) };
}

function readLocalProseRule(raw: Record<string, unknown>, index: number): LocalProseRule {
  const id = raw["id"];
  const scope = raw["scope"];
  const pattern = raw["pattern"];
  if (typeof id !== "string" || !/^[a-z][a-z0-9_-]*$/u.test(id)) {
    throw new Error(`${LOCAL_PROSE_LINT_PATH}: rules[${index}].id must be tag-safe`);
  }
  if (typeof scope !== "string" || !isRuleScope(scope)) {
    throw new Error(`${LOCAL_PROSE_LINT_PATH}: rules[${index}].scope is unknown`);
  }
  if (typeof pattern !== "string" || pattern.length === 0) {
    throw new Error(`${LOCAL_PROSE_LINT_PATH}: rules[${index}].pattern must be non-empty`);
  }
  return { id, scope, pattern };
}

function compileLocalPattern(rule: LocalProseRule, index: number): RegExp {
  try {
    return new RegExp(rule.pattern, "gu");
  } catch (error) {
    throw new Error(`${LOCAL_PROSE_LINT_PATH}: rules[${index}].pattern is invalid`, {
      cause: error,
    });
  }
}

function isRuleScope(value: string): value is RuleScope {
  return value === "opening" || value === "ending" || value === "anywhere" || value === "per-line";
}

function allProseRules(): ProseRule[] {
  return [...PROSE_RULES, ...loadLocalProseRules()];
}

function matchRule(rule: ProseRule, text: string): LintFinding[] {
  rule.pattern.lastIndex = 0;
  const findings: LintFinding[] = [];
  for (const m of text.matchAll(rule.pattern)) {
    findings.push({
      ruleId: rule.id,
      severity: "warn",
      match: m[0],
      excerpt: makeExcerpt(text, m.index, m[0].length),
    });
  }
  return findings;
}

function firstNonEmptyLine(prose: string): string {
  for (const line of prose.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length > 0) return trimmed;
  }
  return "";
}

/**
 * 对最终玩家可见正文跑全部 prose 规则。
 * 不含未揭示秘密扫描——那个需要 secrets 上下文，走 findSecretLeaks。
 */
export function lintFinalProse(prose: string): LintFinding[] {
  const findings: LintFinding[] = [];
  const opening = firstNonEmptyLine(prose);
  const ending = prose.slice(Math.max(0, prose.length - ENDING_WINDOW_CHARS));
  const lines = prose.split("\n");

  for (const rule of allProseRules()) {
    switch (rule.scope) {
      case "opening":
        findings.push(...matchRule(rule, opening));
        break;
      case "ending":
        findings.push(...matchRule(rule, ending));
        break;
      case "anywhere":
        findings.push(...matchRule(rule, prose));
        break;
      case "per-line":
        for (const line of lines) findings.push(...matchRule(rule, line));
        break;
    }
  }
  return findings;
}

/**
 * 扫描正文是否泄漏未揭示秘密字符串（真名 / 隐藏宝具名）。
 * 命中即 block 级 finding。
 */
export function findSecretLeaks(text: string, unrevealedSecrets: readonly string[]): LintFinding[] {
  const findings: LintFinding[] = [];
  for (const secret of unrevealedSecrets) {
    if (secret.length === 0) continue;
    let from = 0;
    for (;;) {
      const index = text.indexOf(secret, from);
      if (index === -1) break;
      findings.push({
        ruleId: "unrevealed-secret-leak",
        severity: "block",
        match: secret,
        excerpt: makeExcerpt(text, index, secret.length),
      });
      from = index + secret.length;
    }
  }
  return findings;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readUnrevealedValue(
  slot: unknown,
  pick: (value: unknown) => string | undefined,
): string | undefined {
  if (!isRecord(slot)) return undefined;
  if (slot["revealState"] === "revealed") return undefined;
  return pick(slot["value"]);
}

function pickString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function pickNoblePhantasmName(value: unknown): string | undefined {
  return isRecord(value) ? pickString(value["name"]) : undefined;
}

/**
 * 从持久化 state 的 `secrets` 域提取所有未揭示（revealState !== "revealed"）的
 * 真名与隐藏宝具名字符串。输入按 unknown 处理（来自 JSONL 快照，不可信任形状）。
 */
export function collectUnrevealedSecretStrings(secrets: unknown): string[] {
  if (!isRecord(secrets)) return [];
  const actorStates = secrets["actorStates"];
  if (!isRecord(actorStates)) return [];

  const out = new Set<string>();
  for (const bundle of Object.values(actorStates)) {
    if (!isRecord(bundle)) continue;
    const entry = bundle["secrets"];
    if (!isRecord(entry)) continue;
    const trueName = readUnrevealedValue(entry["trueName"], pickString);
    if (trueName !== undefined) out.add(trueName);
    const noblePhantasms = entry["hiddenNoblePhantasms"];
    if (Array.isArray(noblePhantasms)) {
      for (const np of noblePhantasms) {
        const name = readUnrevealedValue(np, pickNoblePhantasmName);
        if (name !== undefined) out.add(name);
      }
    }
  }
  return [...out];
}
