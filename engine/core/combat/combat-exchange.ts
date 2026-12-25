import type { ActorId, PublicActorState, State, TurnObligationKind } from "../state/state.ts";
import type {
  CombatExchangeInput,
  CombatExchangeRecord,
  CombatOutcome,
  CombatPosition,
} from "./combat-exchange-schema.ts";

import { fateRankTier } from "../actor/fate-rank.ts";
import { updateServantForm } from "../actor/servant.ts";
import { recordObligation } from "../turn/obligations.ts";
import { seededRandomInt } from "../utils/seeded-rng.ts";
import { assessCombatOdds, type OddsFactor, type ReleasedNoblePhantasm } from "./combat-odds.ts";

export interface CombatExchangeResult {
  record: CombatExchangeRecord;
  factors: OddsFactor[];
  /** 引擎已经扣掉的资源，不必再提交事件。 */
  paid: string[];
  /** 必须在本回合落地的后果，已登记为义务。 */
  landings: CombatLanding[];
  /** 赌注的兑现方式，按结果从事先写好的 stakes 里取。 */
  verdict: string;
}

interface CombatLanding {
  kind: TurnObligationKind;
  summary: string;
}

const PERCENT = 100;

/** 每档各结果的百分比，按 win / win-at-cost / shift / loss 排列。绝望时没有得手。 */
export const OUTCOME_ODDS: Readonly<
  Record<CombatPosition, ReadonlyArray<readonly [CombatOutcome, number]>>
> = {
  dominant: [
    ["win", 70],
    ["win-at-cost", 25],
    ["shift", 5],
  ],
  ahead: [
    ["win", 40],
    ["win-at-cost", 35],
    ["shift", 20],
    ["loss", 5],
  ],
  even: [
    ["win", 20],
    ["win-at-cost", 30],
    ["shift", 30],
    ["loss", 20],
  ],
  behind: [
    ["win", 5],
    ["win-at-cost", 20],
    ["shift", 35],
    ["loss", 40],
  ],
  hopeless: [
    ["shift", 30],
    ["loss", 70],
  ],
};

const COST_ODDS = [
  ["body", 40],
  ["ground", 35],
  ["energy", 25],
] as const;

const SPENT_MANA = 20;
const COST_ENERGY = 15;
/** 解放宝具的魔力消耗，按主级 E..A 排列。 */
const RELEASE_MANA = [10, 15, 20, 30, 40] as const;
const OFF_SCALE_RELEASE_MANA = 50;

const POSITION_LABELS: Readonly<Record<CombatPosition, string>> = {
  hopeless: "绝望",
  behind: "劣势",
  even: "相当",
  ahead: "占优",
  dominant: "压倒",
};
const OUTCOME_LABELS: Readonly<Record<CombatOutcome, string>> = {
  win: "得手",
  "win-at-cost": "得手，但付出代价",
  shift: "没能得手，局面变了",
  loss: "吃亏",
};

export function formatCombatExchange(record: CombatExchangeRecord): string {
  const { actorName, opponentName, position, outcome } = record;
  return `${actorName} 对 ${opponentName}：${POSITION_LABELS[position]} · ${OUTCOME_LABELS[outcome]}`;
}

/** 裁决一场交锋：算档位、扣资源、掷骰、登记后果。原地修改 draft。 */
export function resolveCombatExchange(
  draft: State,
  input: CombatExchangeInput,
): CombatExchangeResult {
  assertNewExchange(draft, input);
  const { position, factors, released } = assessCombatOdds(draft.public, input);
  const paid = [
    ...payRelease(draft, input.actorId, released.actor),
    ...payRelease(draft, input.opponentId, released.opponent),
    ...paySpend(draft, input),
  ];
  const outcome = rollFrom(draft, OUTCOME_ODDS[position]);
  const actor = requireActor(draft, input.actorId);
  const opponent = requireActor(draft, input.opponentId);
  const landings: CombatLanding[] = [
    ...outcomeLandings(draft, input, position, outcome),
    ...(released.actor === null && released.opponent === null
      ? []
      : [{ kind: "memory" as const, summary: "有人解放了宝具，在场者会记住这一幕。" }]),
  ];
  if (outcome === "win-at-cost") {
    const cost = rollCost(draft, actor);
    paid.push(...cost.paid);
    landings.push(...cost.landings);
  }
  for (const landing of landings) {
    recordObligation(draft, { source: "combat-exchange", ...landing });
  }
  const record: CombatExchangeRecord = {
    actorId: input.actorId,
    opponentId: input.opponentId,
    actorName: actor.presentation.renderName,
    opponentName: opponent.presentation.renderName,
    position,
    outcome,
  };
  draft.public.exchanges.push(record);
  return { record, factors, paid, landings, verdict: verdictText(outcome, input) };
}

/** 同一回合里同一对人只掷一次骰，否则对结果不满意就能重来。 */
function assertNewExchange(draft: State, { actorId, opponentId }: CombatExchangeInput): void {
  if (actorId === opponentId) {
    throw new Error("resolve_combat_exchange: actorId 与 opponentId 不能是同一个人。");
  }
  if (opponentId === draft.public.protagonistActorId) {
    throw new Error(
      `resolve_combat_exchange: 主角亲自参与时必须写在 actorId。对调双方，goal 和 stakes 改从主角的角度写。`,
    );
  }
  const settled = draft.public.exchanges.find((entry) =>
    [entry.actorId, entry.opponentId].every((id) => id === actorId || id === opponentId),
  );
  if (settled !== undefined) {
    throw new Error(
      `resolve_combat_exchange: 这一回合已经裁决过「${formatCombatExchange(settled)}」，不能重掷。按这个结果落地，下一手留到下一回合。`,
    );
  }
}

function requireActor(draft: State, actorId: ActorId): PublicActorState {
  const actor = draft.public.actors[actorId];
  if (actor === undefined) {
    throw new Error(`resolve_combat_exchange: actor ${actorId} 不存在。`);
  }
  return actor;
}

function payRelease(
  draft: State,
  actorId: ActorId,
  released: ReleasedNoblePhantasm | null,
): string[] {
  if (released === null) {
    return [];
  }
  const tier = fateRankTier(released.rank);
  const amount =
    tier === null ? OFF_SCALE_RELEASE_MANA : (RELEASE_MANA[Math.max(tier, 1) - 1] ?? 0);
  return [drainEnergy(draft, actorId, amount, `解放宝具「${released.name}」`)];
}

function paySpend(draft: State, { actorId, intent, spend }: CombatExchangeInput): string[] {
  switch (spend) {
    case undefined:
    case "none":
      return [];
    case "mana":
      return [drainEnergy(draft, actorId, SPENT_MANA, "拼上魔力")];
    case "command-spell":
      return [
        updateServantForm(draft, {
          kind: "use-command-spell",
          actorId,
          command: intent,
          reason: "交锋中投入令咒",
        }).message,
      ];
    default:
      return spend satisfies never;
  }
}

/** 从者扣魔力，魔术师扣 Od；付不起就不能这么做。 */
function drainEnergy(draft: State, actorId: ActorId, amount: number, reason: string): string {
  const actor = requireActor(draft, actorId);
  const energy = energyOf(actor);
  if (energy === null || energy < amount) {
    throw new Error(
      `resolve_combat_exchange: ${actorId} 付不起「${reason}」：需要 ${amount}，现有 ${energy ?? 0}。换一种打法。`,
    );
  }
  if (actor.servantForm !== null) {
    actor.servantForm.condition.mana.value -= amount;
  } else if (actor.magecraft !== null) {
    actor.magecraft.circuits.od -= amount;
  }
  return `${actor.presentation.renderName}因${reason}消耗 ${amount}，剩 ${energy - amount}`;
}

function energyOf({ servantForm, magecraft }: PublicActorState): number | null {
  return servantForm?.condition.mana.value ?? magecraft?.circuits.od ?? null;
}

function rollFrom<const T extends string>(
  draft: State,
  odds: ReadonlyArray<readonly [T, number]>,
): T {
  let remaining = seededRandomInt(draft, PERCENT);
  for (const [value, chance] of odds) {
    if (remaining < chance) {
      return value;
    }
    remaining -= chance;
  }
  throw new Error("概率表的总和不足 100。");
}

function outcomeLandings(
  draft: State,
  { actorId, opponentId, goal, stakes }: CombatExchangeInput,
  position: CombatPosition,
  outcome: CombatOutcome,
): CombatLanding[] {
  switch (outcome) {
    case "win":
    case "win-at-cost":
      return [
        ...(goal === "defeat"
          ? [woundLanding(opponentId, outcome === "win" ? "severe" : "moderate")]
          : []),
        ...(draft.public.scene.objectives.length === 0
          ? []
          : [{ kind: "scene-objective" as const, summary: `得手：${stakes.onWin}` }]),
      ];
    case "shift":
      return [
        { kind: "scene-threat", summary: "没能得手，但局面不是原样：写出新的威胁或对手的下一手。" },
      ];
    case "loss":
      return [
        woundLanding(actorId, position === "hopeless" ? "severe" : "moderate"),
        { kind: "scene-threat", summary: `吃亏：${stakes.onLoss}` },
      ];
    default:
      return outcome satisfies never;
  }
}

function woundLanding(actorId: ActorId, severity: "minor" | "moderate" | "severe"): CombatLanding {
  return {
    kind: "actor-condition",
    summary: `${actorId} 受 ${severity} 级的伤，或同等分量的异常状态。`,
  };
}

/** 代价落在哪里也由骰子决定，不由模型挑最轻的。 */
function rollCost(
  draft: State,
  actor: PublicActorState,
): { paid: string[]; landings: CombatLanding[] } {
  const cost = rollFrom(draft, COST_ODDS);
  if (cost === "body") {
    return { paid: [], landings: [woundLanding(actor.id, "minor")] };
  }
  if (cost === "energy" && (energyOf(actor) ?? 0) >= COST_ENERGY) {
    return { paid: [drainEnergy(draft, actor.id, COST_ENERGY, "这一手的代价")], landings: [] };
  }
  return {
    paid: [],
    landings: [
      {
        kind: "scene-threat",
        summary: "代价落在局面上：位置暴露、退路变窄、时间更紧，或对手有了下一手。",
      },
    ],
  };
}

function verdictText(outcome: CombatOutcome, { stakes }: CombatExchangeInput): string {
  switch (outcome) {
    case "win":
      return `事先说好的结果兑现：${stakes.onWin}`;
    case "win-at-cost":
      return `事先说好的结果兑现：${stakes.onWin}。同时付出下面的代价`;
    case "shift":
      return `既没有「${stakes.onWin}」，也没有「${stakes.onLoss}」；双方换到一个新的局面`;
    case "loss":
      return `事先说好的损失兑现：${stakes.onLoss}`;
    default:
      return outcome satisfies never;
  }
}
