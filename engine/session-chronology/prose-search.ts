import type { DeliveredNarrativeTurn } from "./session-chronology.ts";

/** 命中句前后各带几句：正文多用代词，单看一句认不出说的是谁。 */
const CONTEXT_SENTENCES = 2;
/** 一句话连同句末标点和收尾引号；没有句末标点的行自成一句。 */
const SENTENCE_PATTERN = /[^。！？!?…\n]*[。！？!?…]+[」』”’）)]*|[^。！？!?…\n]+/gu;

export interface ProseSearchQuery {
  /** 命中任意一个即算匹配，命中越多、越少见的词排得越前。 */
  keywords: readonly string[];
  limit: number;
}

export interface ProseExcerpt {
  /** 当前分支上第几轮正文（1 起）。 */
  turn: number;
  text: string;
}

export interface ProseSearchResult {
  searchedTurns: number;
  /** 按时间顺序排列。 */
  excerpts: ProseExcerpt[];
}

interface Passage {
  turn: number;
  start: number;
  end: number;
  text: string;
  matched: readonly string[];
  /** 命中句自身含有的关键词数；同分时让命中句落在摘录中央。 */
  centerMatches: number;
}

/** 在已交付的正文里按关键词找原文。只读，不涉及 Game State。 */
export function searchProse(
  turns: readonly DeliveredNarrativeTurn[],
  { keywords, limit }: ProseSearchQuery,
): ProseSearchResult {
  const terms = [...new Set(keywords.map((keyword) => keyword.trim().toLowerCase()))].filter(
    (term) => term !== "",
  );
  const passages = turns.flatMap((turn, index) => findPassages(turn.prose, index + 1, terms));
  const weights = new Map(terms.map((term) => [term, rarity(turns, term)]));
  const scoreOf = (passage: Passage): number =>
    passage.matched.reduce((score, term) => score + (weights.get(term) ?? 0), 0);

  const ranked = passages.toSorted(
    (left, right) =>
      scoreOf(right) - scoreOf(left) ||
      right.centerMatches - left.centerMatches ||
      right.turn - left.turn ||
      left.start - right.start,
  );
  const picked: Passage[] = [];
  for (const passage of ranked) {
    if (picked.length >= limit) {
      break;
    }
    if (!picked.some((other) => overlaps(other, passage))) {
      picked.push(passage);
    }
  }
  return {
    searchedTurns: turns.length,
    excerpts: picked
      .toSorted((left, right) => left.turn - right.turn || left.start - right.start)
      .map(({ turn, text }) => ({ turn, text })),
  };
}

function findPassages(prose: string, turn: number, terms: readonly string[]): Passage[] {
  const sentences = [...prose.matchAll(SENTENCE_PATTERN)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    text: match[0],
  }));
  return sentences.flatMap((sentence, index) => {
    const centerMatches = matchedTerms(sentence.text, terms).length;
    if (centerMatches === 0) {
      return [];
    }
    const start = sentences[Math.max(0, index - CONTEXT_SENTENCES)]?.start ?? sentence.start;
    const end =
      sentences[Math.min(sentences.length - 1, index + CONTEXT_SENTENCES)]?.end ?? sentence.end;
    const text = prose.slice(start, end).trim();
    return [{ turn, start, end, text, matched: matchedTerms(text, terms), centerMatches }];
  });
}

function matchedTerms(text: string, terms: readonly string[]): string[] {
  const haystack = text.toLowerCase();
  return terms.filter((term) => haystack.includes(term));
}

/** 几乎每轮都出现的人名不该盖过只出现过一次的细节。 */
function rarity(turns: readonly DeliveredNarrativeTurn[], term: string): number {
  const found = turns.filter((turn) => turn.prose.toLowerCase().includes(term)).length;
  return Math.log(1 + turns.length / Math.max(found, 1));
}

function overlaps(left: Passage, right: Passage): boolean {
  return left.turn === right.turn && left.start < right.end && right.start < left.end;
}
