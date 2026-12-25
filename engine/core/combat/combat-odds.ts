import type {
  FateParams,
  FateRank,
  NoblePhantasm,
  PublicActorState,
  PublicGameState,
} from "../state/state.ts";
import type {
  CombatEdge,
  CombatExchangeInput,
  CombatGoal,
  CombatPosition,
  CombatSpend,
} from "./combat-exchange-schema.ts";

import {
  type FateRankRange,
  fateRankOrderValue,
  fateRankPlusCount,
  fateRankTier,
  fateRankWithinRange,
  isFateRankRange,
} from "../actor/fate-rank.ts";
import { COMBAT_POSITIONS } from "./combat-exchange-schema.ts";

/**
 * 胜算只由账上的东西决定：参数、尺度、伤势、余力、投入的资源和有据可查的优势。
 * 每一项折算成几档，相加后落到五档之一；骰子不参与，也改变不了档位。
 */

export interface OddsFactor {
  label: string;
  /** 正数对 actor 有利，单位是档。 */
  steps: number;
}

export interface CombatOdds {
  position: CombatPosition;
  factors: OddsFactor[];
  /** 双方这次解放的宝具；没有解放时为 null。 */
  released: { actor: ReleasedNoblePhantasm | null; opponent: ReleasedNoblePhantasm | null };
}

export interface ReleasedNoblePhantasm {
  name: string;
  rank: FateRank;
}

interface Side {
  actor: PublicActorState;
  released: ReleasedNoblePhantasm | null;
  rank: FateRank | null;
  /** 拼上资源或解放宝具的一瞬，「+」才生效。 */
  bursting: boolean;
}

/** 从者状态完好时，魔术师倾尽全力正面相争也仍然绝望。 */
const SCALE_STEPS = { mundane: 0, mage: 1, servant: 5 } as const;
const GOAL_STEPS: Readonly<Record<CombatGoal, number>> = {
  defeat: 0,
  seize: 0,
  protect: 0,
  "break-free": 0,
  escape: 1,
  stall: 1,
  probe: 1,
};
const SPEND_STEPS: Readonly<Record<CombatSpend, number>> = {
  none: 0,
  mana: 1,
  "command-spell": 2,
};
const WOUND_LOAD = { minor: 0, moderate: 1, severe: 2, critical: 3 } as const;
/** 伤势负担每满两点差一档。 */
const WOUND_LOAD_PER_STEP = 2;
const MAX_WEAKNESS_STEPS = 2;
const MAX_BURST_STEPS = 2;
const LOW_MANA = 20;
const LOW_SPIRITUAL_CORE = 40;
const OFF_SCALE_NOBLE_PHANTASM_STEPS = 2;

export function assessCombatOdds(
  publicState: PublicGameState,
  input: CombatExchangeInput,
): CombatOdds {
  const actor = buildSide(publicState, input, "actor");
  const opponent = buildSide(publicState, input, "opponent");
  const factors = [
    strengthFactor(actor, opponent),
    releaseFactor(actor, opponent),
    { label: `${name(actor)}的伤势与余力`, steps: -weaknessSteps(actor.actor) },
    { label: `${name(opponent)}的伤势与余力`, steps: weaknessSteps(opponent.actor) },
    { label: "目标比正面取胜容易", steps: GOAL_STEPS[input.goal] },
    { label: "投入资源", steps: SPEND_STEPS[input.spend ?? "none"] },
    ...edgeFactors(publicState, input, [actor, opponent]),
  ].filter(({ steps }, index) => index === 0 || steps !== 0);
  const total = factors.reduce((sum, { steps }) => sum + steps, 0);
  return {
    position: positionAt(total),
    factors,
    released: { actor: actor.released, opponent: opponent.released },
  };
}

function positionAt(steps: number): CombatPosition {
  const middle = COMBAT_POSITIONS.indexOf("even");
  const index = Math.min(Math.max(middle + steps, 0), COMBAT_POSITIONS.length - 1);
  const position = COMBAT_POSITIONS[index];
  if (position === undefined) {
    throw new Error(`交锋档位越界：${steps}`);
  }
  return position;
}

function name({ actor }: Side): string {
  return actor.presentation.renderName;
}

function buildSide(
  publicState: PublicGameState,
  input: CombatExchangeInput,
  side: "actor" | "opponent",
): Side {
  const actorId = input[`${side}Id`];
  const actor = publicState.actors[actorId];
  if (actor === undefined) {
    throw new Error(
      `resolve_combat_exchange: actor ${actorId} 不存在。可用: ${Object.keys(publicState.actors).join("、")}。`,
    );
  }
  const parameter = input[`${side}Parameter`];
  if (parameter === "noblePhantasm") {
    const released = selectNoblePhantasm(
      actor,
      input[`${side}NoblePhantasmName`],
      input[`${side}NoblePhantasmRelease`],
      side,
    );
    return { actor, released, rank: released.rank, bursting: true };
  }
  return {
    actor,
    released: null,
    rank: parameterRank(actor, parameter),
    bursting: side === "actor" && (input.spend ?? "none") !== "none",
  };
}

/** 人类没有身体参数的 rank；只有以魔术相争时，才拿回路和系统的评级来比。 */
function parameterRank(
  { servantForm, magecraft }: PublicActorState,
  parameter: keyof FateParams,
): FateRank | null {
  if (servantForm !== null) {
    const rank = servantForm.parameters.base[parameter];
    return rank === "unknown" ? null : rank;
  }
  if (magecraft === null || parameter !== "mana") {
    return null;
  }
  const ranks = [magecraft.circuits.quality, ...magecraft.disciplines.map(({ rank }) => rank)];
  return ranks.reduce<FateRank | null>(
    (best, rank) =>
      rank === "none" || (best !== null && fateRankOrderValue(best) >= fateRankOrderValue(rank))
        ? best
        : rank,
    null,
  );
}

/** 不同尺度之间不比参数：魔术师的 A 与从者的 A 不在一把尺子上。 */
function strengthFactor(actor: Side, opponent: Side): OddsFactor {
  const scaleSteps = SCALE_STEPS[scaleOf(actor.actor)] - SCALE_STEPS[scaleOf(opponent.actor)];
  if (scaleSteps !== 0) {
    return { label: "存在的尺度不同（从者 / 魔术师 / 普通人）", steps: scaleSteps };
  }
  const { rank: left } = actor;
  const { rank: right } = opponent;
  if (left === null || right === null) {
    return { label: "至少一方的参数未知或无从比较", steps: 0 };
  }
  const label = `${name(actor)} ${left} 对 ${name(opponent)} ${right}`;
  const leftTier = fateRankTier(left);
  const rightTier = fateRankTier(right);
  if (leftTier === null || rightTier === null) {
    const steps = offScaleSteps(actor) - offScaleSteps(opponent);
    return {
      label: `${label}（EX 是规格外：只有宝具的 EX 构成压制，参数的 EX 不比大小）`,
      steps,
    };
  }
  return {
    label,
    steps: leftTier - rightTier + burstSteps(actor) - burstSteps(opponent),
  };
}

function scaleOf(actor: PublicActorState): keyof typeof SCALE_STEPS {
  if (actor.servantForm !== null) return "servant";
  return actor.magecraft === null ? "mundane" : "mage";
}

function offScaleSteps({ released }: Side): number {
  return released !== null && fateRankTier(released.rank) === null
    ? OFF_SCALE_NOBLE_PHANTASM_STEPS
    : 0;
}

function burstSteps({ rank, bursting }: Side): number {
  return rank === null || !bursting ? 0 : Math.min(fateRankPlusCount(rank), MAX_BURST_STEPS);
}

function releaseFactor(actor: Side, opponent: Side): OddsFactor {
  const steps = Number(actor.released !== null) - Number(opponent.released !== null);
  return { label: `只有${name(steps > 0 ? actor : opponent)}解放宝具`, steps };
}

function weaknessSteps({ condition, servantForm }: PublicActorState): number {
  const load = condition.wounds.reduce((sum, { severity }) => sum + WOUND_LOAD[severity], 0);
  const exhausted = servantForm !== null && servantForm.condition.mana.value <= LOW_MANA;
  const cracked =
    servantForm !== null && servantForm.condition.spiritualCore.value <= LOW_SPIRITUAL_CORE;
  return Math.min(
    Math.floor(load / WOUND_LOAD_PER_STEP) + Number(exhausted) + Number(cracked),
    MAX_WEAKNESS_STEPS,
  );
}

function edgeFactors(
  publicState: PublicGameState,
  input: CombatExchangeInput,
  sides: readonly Side[],
): OddsFactor[] {
  const edges = input.edges ?? [];
  if (new Set(edges.map(({ side }) => side)).size !== edges.length) {
    throw new Error("resolve_combat_exchange: edges 每一方最多一条，只写影响最大的。");
  }
  const available = registeredBases(publicState, sides);
  return edges.map((edge) => {
    if (!available.includes(edge.basis)) {
      throw new Error(
        `resolve_combat_exchange: 优势依据「${edge.basis}」没有登记过，或正作为宝具解放。可用: ${available.join("、") || "无"}。`,
      );
    }
    return edgeFactor(edge);
  });
}

function edgeFactor({ side, basis, how }: CombatEdge): OddsFactor {
  return { label: `${basis}：${how}`, steps: side === "actor" ? 1 : -1 };
}

/** 可以拿来当优势依据的东西。伤势和魔力已经单独计过，不在其中。 */
function registeredBases(publicState: PublicGameState, sides: readonly Side[]): string[] {
  const sideIds = sides.map(({ actor }) => actor.id);
  const others = publicState.scene.presentActorIds.filter((id) => !sideIds.includes(id));
  return [
    ...new Set([
      ...sides.flatMap(sideBases),
      ...Object.values(publicState.trackedItems).flatMap(({ holderActorId, condition, label }) =>
        holderActorId !== null &&
        sideIds.includes(holderActorId) &&
        condition !== "broken" &&
        condition !== "spent"
          ? [label]
          : [],
      ),
      ...others.flatMap((id) => publicState.actors[id]?.presentation.renderName ?? []),
      ...publicState.memory.pinnedFacts.map(({ subject }) => subject),
    ]),
  ];
}

function sideBases({ actor, released }: Side): string[] {
  const { servantForm, magecraft, condition, abilities } = actor;
  return [
    ...abilities.map(({ label }) => label),
    ...(magecraft?.disciplines ?? []).map((discipline) => discipline.name),
    ...[...condition.afflictions, ...condition.permanentEffects].map(({ text }) => text),
    ...(servantForm === null
      ? []
      : [
          ...servantForm.skills.classSkills.map((skill) => skill.name),
          ...servantForm.skills.personalSkills.map((skill) => skill.name),
          ...servantForm.noblePhantasms
            .filter((entry) => entry.status !== "hidden" && entry.name !== released?.name)
            .map((entry) => entry.name),
          ...servantForm.parameters.modifiers.map(({ source }) => source),
          ...servantForm.condition.permanentDefects.map(({ text }) => text),
          ...(servantForm.identity.trueName.status === "revealed"
            ? [`真名：${servantForm.identity.trueName.display}`]
            : []),
        ]),
  ];
}

function selectNoblePhantasm(
  actor: PublicActorState,
  wanted: string | undefined,
  release: FateRank | undefined,
  side: "actor" | "opponent",
): ReleasedNoblePhantasm {
  const candidates = (actor.servantForm?.noblePhantasms ?? []).filter(isReleasable);
  const named = candidates.filter((entry) => wanted === undefined || entry.name === wanted);
  const matched = named.length === 1 ? named[0] : undefined;
  if (matched === undefined) {
    throw new Error(
      `resolve_combat_exchange: 解放宝具必须用 ${side}NoblePhantasmName 指定 ${actor.id} 的一个公开宝具。可用: ${candidates.map((entry) => `「${entry.name}」(${entry.rank})`).join("、") || "无"}。`,
    );
  }
  if (!isFateRankRange(matched.rank)) {
    return { name: matched.name, rank: matched.rank };
  }
  if (release === undefined || !fateRankWithinRange(release, matched.rank)) {
    throw new Error(
      `resolve_combat_exchange: 宝具「${matched.name}」的评级可变，必须用 ${side}NoblePhantasmRelease 指定 ${matched.rank} 之内的本次档位。`,
    );
  }
  return { name: matched.name, rank: release };
}

function isReleasable(
  entry: NoblePhantasm,
): entry is NoblePhantasm & { rank: FateRank | FateRankRange } {
  return entry.status !== "hidden" && entry.rank !== "none";
}
