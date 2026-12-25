import type {
  SceneThreatSeverity,
  SituationKind,
  TrackedItemCondition,
} from "./state-enum-schemas.ts";
import type { PublicGameState } from "./state.ts";

import { actorDisplayName } from "../actor/actor-display.ts";
import { formatContracts } from "../actor/contract.ts";
import { protagonistPronounRule } from "../actor/protagonist-gender.ts";
import { recentPlayerKnownRelationshipSignals } from "../actor/relationship-signal.ts";
import { formatMoney } from "../economy/format-money.ts";
import { formatHookLedger } from "../memory/hooks.ts";
import { formatSceneLead } from "../scene/scene-lead.ts";
import { formatHumanTime } from "../utils/date-time.ts";

const RECENT_EVENT_LIMIT = 5;

/** 玩家面板用的中文；GM 简报保留工具要求的原值。 */
const SITUATION_LABELS: Readonly<Record<SituationKind, string>> = {
  daily: "日常",
  investigation: "调查",
  social: "交谈",
  combat: "战斗",
  ritual: "仪式",
  escape: "脱身",
  downtime: "休整",
};
const SEVERITY_LABELS: Readonly<Record<SceneThreatSeverity, string>> = {
  low: "轻微",
  medium: "中等",
  high: "严重",
  lethal: "致命",
};
const ITEM_CONDITION_LABELS: Readonly<Record<TrackedItemCondition, string>> = {
  intact: "完好",
  damaged: "受损",
  broken: "损坏",
  spent: "已耗尽",
  unknown: "状况不明",
};

export function buildGmBrief(publicState: PublicGameState): string {
  const protagonist = publicState.actors[publicState.protagonistActorId];
  if (protagonist === undefined) {
    throw new Error(`GM brief failed: protagonist ${publicState.protagonistActorId} missing.`);
  }
  const time = formatHumanTime(publicState.clock.currentAt, publicState.clock.timezone);
  const { objectives, threats } = publicState.scene;
  return [
    "[当前 GM 简报]",
    `题材与前提：${publicState.campaign.premise}`,
    `时间：${time.display}`,
    `地点：${formatPublicLocation(publicState.scene.location, { includeBoundary: true })}`,
    `态势：${publicState.scene.situation}`,
    `玩家角色：${formatActorLine(protagonist)}`,
    `玩家角色称呼：${protagonistPronounRule(publicState)}`,
    `Actor ID 索引（工具 actorId/targetActorId 必须逐字使用等号左侧 id）：${formatActorIdIndex(publicState)}`,
    `同行者：${formatAllies(publicState)}`,
    ...formatContracts(publicState).map((line) => `契约：${line}`),
    `牵头人：${formatSceneLead(publicState)}`,
    `资源：${formatGmBriefFunds(publicState)}`,
    ...formatDebtLines(publicState),
    `伤势/长期影响：${formatCondition(protagonist.condition)}`,
    ...formatOtherConditionLines(publicState),
    ...formatSceneLimits(publicState),
    `当前目标：${joinOrNone(objectives.map(({ id, summary }) => `${id}: ${summary}`))}`,
    `当前威胁：${joinOrNone(threats.map(({ id, severity, summary }) => `${id} [${severity}]: ${summary}`))}`,
    ...formatOpenObligationLines(publicState),
    ...formatHookLedgerLines(publicState),
    `最近关系信号：${formatRecentRelationshipSignals(publicState)}`,
    `最近的事：${formatRecentEvents(publicState)}`,
  ].join("\n");
}

function formatHookLedgerLines(publicState: PublicGameState): string[] {
  const ledger = formatHookLedger(publicState.hooks);
  return ledger === undefined ? [] : [ledger];
}

function formatOpenObligationLines(publicState: PublicGameState): string[] {
  if (publicState.obligations.length === 0) return [];
  const entries = publicState.obligations
    .map((entry) => `[${entry.kind}] ${entry.summary}`)
    .join("；");
  return [`⚠ 未清裁决义务（canonical commit 前必须落地）：${entries}`];
}

export function buildStatusMarkdown(publicState: PublicGameState): string {
  return [
    "## 当前状态",
    "",
    `- 时间：${formatHumanTime(publicState.clock.currentAt, publicState.clock.timezone).display}`,
    `- 地点：${formatPublicLocation(publicState.scene.location)}`,
    `- 场景：${SITUATION_LABELS[publicState.scene.situation]}`,
    `- 在场：${formatPresentActors(publicState)}`,
    ...ownContracts(publicState),
    `- 目标：${joinOrNone(publicState.scene.objectives.map(({ summary }) => summary))}`,
    `- 威胁：${joinOrNone(publicState.scene.threats.map((threat) => `${threat.summary}（${SEVERITY_LABELS[threat.severity]}）`))}`,
    "",
    buildInventoryMarkdown(publicState),
  ].join("\n");
}

/** 别人的令咒剩几划，主角未必知道；面板只列主角自己的契约。 */
function ownContracts(publicState: PublicGameState): string[] {
  const { protagonistActorId } = publicState;
  return formatContracts(publicState, (servantId, masterId) =>
    [servantId, masterId].includes(protagonistActorId),
  ).map((line) => `- 契约：${line}`);
}

export function buildInventoryMarkdown(publicState: PublicGameState): string {
  return [
    "## 资源与物品",
    "",
    "### 资金",
    "",
    formatFunds(publicState),
    ...formatDebts(publicState),
    "",
    "### 关键物品",
    "",
    formatTrackedItems(publicState),
    "",
    "### 普通随身物",
    "",
    formatOrdinaryItems(publicState),
  ].join("\n");
}

function formatPublicLocation(
  location: PublicGameState["scene"]["location"],
  options: { includeBoundary?: boolean } = {},
): string {
  const base = [location.region, location.site, location.detail]
    .filter((part) => part.length > 0)
    .join(" · ");
  if (!options.includeBoundary || location.boundary === "normal") {
    return base;
  }
  return `${base}（${location.boundary}）`;
}

function joinOrNone(entries: readonly string[]): string {
  return entries.length === 0 ? "无" : entries.join("；");
}

function formatSceneLimits({ scene }: PublicGameState): string[] {
  return scene.limits.length === 0 ? [] : [`这场戏不许发生：${scene.limits.join("；")}`];
}

function formatActorIdIndex(publicState: PublicGameState): string {
  const orderedIds = [
    publicState.protagonistActorId,
    ...publicState.scene.presentActorIds,
    ...Object.keys(publicState.actors).toSorted(),
  ];
  const seen = new Set<string>();
  const entries: string[] = [];
  for (const actorId of orderedIds) {
    const actor = publicState.actors[actorId];
    if (actor === undefined || seen.has(actorId)) continue;
    seen.add(actorId);
    const labels = [
      actorId === publicState.protagonistActorId ? "玩家角色" : undefined,
      publicState.scene.presentActorIds.includes(actorId) ? "在场" : "未在场",
    ].filter((label) => label !== undefined);
    entries.push(`${actorId}=${actor.presentation.renderName} [${labels.join(", ")}]`);
  }
  return entries.join("；");
}

function formatActorLine(actor: NonNullable<PublicGameState["actors"][string]>): string {
  const servant = actor.servantForm;
  const identity = actor.identity.publicIdentity;
  if (servant === null) {
    return [actor.presentation.renderName, actor.kind, identity, formatMagecraft(actor)].join(
      " / ",
    );
  }
  return [
    actor.presentation.renderName,
    actor.kind,
    servant.identity.className,
    `真名${servant.identity.trueName.status}:${servant.identity.trueName.display}`,
    `灵基完整度${resourceBand(servant.condition.spiritualCore.value)}（${servant.condition.spiritualCore.value}%）`,
    `魔力余量${resourceBand(servant.condition.mana.value)}（${servant.condition.mana.value}%；参数${servant.parameters.base.mana}）`,
    `契约${servant.contract.status}`,
  ].join(" / ");
}

function formatAllies(publicState: PublicGameState): string {
  if (publicState.allyActorIds.length === 0) {
    return "无";
  }
  return publicState.allyActorIds
    .map((actorId) => publicState.actors[actorId])
    .filter((actor) => actor !== undefined)
    .map(
      (actor) => `${actor.presentation.renderName}（${actor.relationshipToProtagonist.summary}）`,
    )
    .join("；");
}

function formatGmBriefFunds(publicState: PublicGameState): string {
  const { accessibleFunds, currency } = publicState.economy;
  const funds = accessibleFunds.map(
    (purse) => `${purse.label} ${formatMoney(purse.amount, currency)}（purseId=${purse.id}）`,
  );
  const keyItems = Object.values(publicState.trackedItems)
    .filter((item) => item.visibility === "player-known")
    .map((item) => item.label)
    .slice(0, 5);
  const itemText = keyItems.length === 0 ? "无关键物品" : `关键物品：${keyItems.join("、")}`;
  return `${funds.length === 0 ? "无可访问资金" : funds.join("、")}；${itemText}`;
}

/** 欠款不出现在这里，GM 就会忘记它；玩家面板另有一份。 */
function formatDebtLines(publicState: PublicGameState): string[] {
  const { debts, currency } = publicState.economy;
  if (debts.length === 0) return [];
  const entries = debts.map(
    (debt) =>
      `${debt.id} ${actorDisplayName(publicState, debt.debtorActorId)}欠${debt.creditor} ${formatMoney(debt.amount, currency)}（${debt.reason}）`,
  );
  return [`欠款（还清用 repay-debt）：${entries.join("；")}`];
}

function formatOtherConditionLines(publicState: PublicGameState): string[] {
  const entries = Object.values(publicState.actors)
    .filter(
      ({ id, condition }) =>
        id !== publicState.protagonistActorId &&
        condition.wounds.length + condition.afflictions.length + condition.permanentEffects.length >
          0,
    )
    .map((actor) => `${actor.presentation.renderName}：${formatCondition(actor.condition)}`);
  return entries.length === 0 ? [] : [`其他人的伤势：${entries.join("｜")}`];
}

function formatCondition(
  condition: NonNullable<PublicGameState["actors"][string]>["condition"],
): string {
  const wounds = condition.wounds.map((wound) => `${wound.id} ${wound.severity}:${wound.text}`);
  const afflictions = condition.afflictions.map((entry) => `${entry.id} ${entry.text}`);
  const effects = condition.permanentEffects.map((effect) => effect.text);
  const all = [...wounds, ...afflictions, ...effects];
  return all.length === 0 ? "无显著伤势或长期影响" : all.join("；");
}

function formatRecentEvents(publicState: PublicGameState): string {
  return joinOrNone(
    publicState.memory.eventLog
      .slice(-RECENT_EVENT_LIMIT)
      .map((event) => `${event.title}：${event.summary}`),
  );
}

function formatRecentRelationshipSignals(publicState: PublicGameState): string {
  const recent = recentPlayerKnownRelationshipSignals(publicState, 4);
  return recent.length === 0
    ? "无"
    : recent
        .map(
          (signal) =>
            `${actorDisplayName(publicState, signal.actorId)}→${actorDisplayName(publicState, signal.targetActorId)}：${signal.signal}（边界：${signal.boundary}）`,
        )
        .join("；");
}

function formatPresentActors(publicState: PublicGameState): string {
  const names = publicState.scene.presentActorIds.map((actorId) =>
    actorDisplayName(publicState, actorId),
  );
  return names.length === 0 ? "无" : names.join("、");
}

function formatFunds(publicState: PublicGameState): string {
  if (publicState.economy.accessibleFunds.length === 0) {
    return "- 无可访问资金";
  }
  return publicState.economy.accessibleFunds
    .map((purse) => `- ${purse.label}：${formatMoney(purse.amount, publicState.economy.currency)}`)
    .join("\n");
}

function formatDebts(publicState: PublicGameState): string[] {
  const { debts, currency } = publicState.economy;
  return debts.map(
    (debt) =>
      `- ${actorDisplayName(publicState, debt.debtorActorId)}欠${debt.creditor} ${formatMoney(debt.amount, currency)}：${debt.reason}`,
  );
}

function formatTrackedItems(publicState: PublicGameState): string {
  const items = Object.values(publicState.trackedItems)
    .filter((item) => item.visibility === "player-known")
    .toSorted((left, right) => left.label.localeCompare(right.label));
  if (items.length === 0) {
    return "- 无关键物品";
  }
  return items
    .map((item) => {
      const holder =
        item.holderActorId === null
          ? "未随身持有"
          : actorDisplayName(publicState, item.holderActorId);
      const notes = item.notes.length === 0 ? "" : `；${item.notes.join("；")}`;
      return `- ${item.label}（${holder}；${ITEM_CONDITION_LABELS[item.condition]}${notes}）`;
    })
    .join("\n");
}

function formatOrdinaryItems(publicState: PublicGameState): string {
  // 登记在册的人主角未必见过；别人随身带着什么，主角也不会凭空知道。
  const known = new Set([publicState.protagonistActorId, ...publicState.allyActorIds]);
  const lines = Object.values(publicState.actors)
    .filter((actor) => known.has(actor.id) && actor.inventory.ordinaryItems.length > 0)
    .map(
      (actor) => `- ${actor.presentation.renderName}：${actor.inventory.ordinaryItems.join("、")}`,
    );
  return lines.length === 0 ? "- 无记录" : lines.join("\n");
}

function formatMagecraft(actor: NonNullable<PublicGameState["actors"][string]>): string {
  const magecraft = actor.magecraft;
  if (magecraft === null) {
    return "无可用魔术回路";
  }
  return `魔术回路${magecraft.circuits.count}/${magecraft.circuits.quality}；Od余量${resourceBand(magecraft.circuits.od)}（${magecraft.circuits.od}%）`;
}

function resourceBand(value: number): string {
  if (value >= 80) return "稳定";
  if (value >= 50) return "尚可";
  if (value >= 25) return "低落";
  if (value > 0) return "危险";
  return "枯竭";
}
