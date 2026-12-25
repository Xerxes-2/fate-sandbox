import type { FateRank } from "../state/state.ts";

/**
 * Canon 参数规则（Fate side material「パラメータールール」）：
 * - 「+」= 瞬间倍化：平时不变，条件触发的一瞬成倍增强。
 * - 「-」= 不安定：判定按原级，实际输出低一级。
 * - 「EX」= 规格外：不在 E~A 标尺上，也不默认强于 A。
 */
export type FateRankRange = `${FateRank}~${FateRank}`;

type FateRankMain = "E" | "D" | "C" | "B" | "A" | "EX";

const MAIN_RANK_ORDER: readonly FateRankMain[] = ["E", "D", "C", "B", "A", "EX"];
const RANK_PATTERN = /^(E|D|C|B|A|EX)(\+{1,3}|-)?$/;
const RANGE_PATTERN = /^(?:E|D|C|B|A|EX)(?:\+{1,3}|-)?~(?:E|D|C|B|A|EX)(?:\+{1,3}|-)?$/;

/** 主级（E=1..A=5，「-」低一级）；EX 是规格外，为 null。 */
export function fateRankTier(rank: FateRank): number | null {
  const { main, modifier } = parseFateRank(rank);
  if (main === "EX") return null;
  return MAIN_RANK_ORDER.indexOf(main) + 1 - Number(modifier === "-");
}

export function fateRankPlusCount(rank: FateRank): number {
  const { modifier } = parseFateRank(rank);
  return modifier === undefined || modifier === "-" ? 0 : modifier.length;
}

/** 用于范围上下界与最优系强排序的序值；EX 排在所有常规值之上仅作排序用途，不代表强度。 */
export function fateRankOrderValue(rank: FateRank): number {
  const parsed = parseFateRank(rank);
  const tier = (MAIN_RANK_ORDER.indexOf(parsed.main) + 1) * 10;
  if (parsed.modifier === undefined) return tier;
  if (parsed.modifier === "-") return tier - 5;
  return tier + parsed.modifier.length;
}

export function assertFateRank(value: unknown, fieldName: string): FateRank {
  if (typeof value !== "string") {
    throw new Error(`非法${fieldName}: 必须是 Fate rank 字符串。`);
  }
  return parseFateRank(value).rank;
}

export function isFateRankRange(value: string): value is FateRankRange {
  return RANGE_PATTERN.test(value);
}

export function parseFateRankRange(range: FateRankRange): { low: FateRank; high: FateRank } {
  const [lowText, highText] = range.split("~");
  const low = assertFateRank(lowText, "范围下界");
  const high = assertFateRank(highText, "范围上界");
  if (fateRankOrderValue(low) > fateRankOrderValue(high)) {
    throw new Error(`非法 Fate rank 范围: ${range}。下界不得高于上界。`);
  }
  return { low, high };
}

export function fateRankWithinRange(rank: FateRank, range: FateRankRange): boolean {
  const { low, high } = parseFateRankRange(range);
  const value = fateRankOrderValue(rank);
  return value >= fateRankOrderValue(low) && value <= fateRankOrderValue(high);
}

function parseFateRank(rank: string): {
  rank: FateRank;
  main: FateRankMain;
  modifier: string | undefined;
} {
  const match = RANK_PATTERN.exec(rank);
  if (match === null) {
    throw new Error(`非法 Fate rank: ${rank}。允许 E/D/C/B/A/EX 与可选 -、+、++、+++。`);
  }
  const base = match[1];
  if (!isFateRankMain(base)) {
    throw new Error(`非法 Fate rank: ${rank}。`);
  }
  return { rank: buildFateRank(base, match[2]), main: base, modifier: match[2] };
}

function isFateRankMain(value: unknown): value is FateRankMain {
  return (
    value === "E" ||
    value === "D" ||
    value === "C" ||
    value === "B" ||
    value === "A" ||
    value === "EX"
  );
}

function buildFateRank(base: FateRankMain, modifier: string | undefined): FateRank {
  if (modifier === "+" || modifier === "++" || modifier === "+++") {
    return `${base}${modifier}`;
  }
  if (modifier === "-") {
    return `${base}-`;
  }
  return base;
}
