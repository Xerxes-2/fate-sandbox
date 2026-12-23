import type { BackstageResults } from "../backstage/backstage-runs.ts";
import type { HumanActorState, PublicGameState, State } from "./state.ts";

import { AsyncLocalStorage } from "node:async_hooks";

import { pruneExpiredParamModifiers } from "../actor/servant.ts";
import { nowIso } from "../utils/date-time.ts";
import { generateSeed } from "../utils/seeded-rng.ts";
import { assertNonEmptyString } from "../utils/typebox-validation.ts";
import { parseStateSchema } from "./state-schema.ts";

/** 开局前的占位事实；身份锁定后由 initializeNewGame 清掉。 */
export const IDENTITY_UNFIXED_FACT_ID = "fact-opening-identity-unfixed";
const INITIAL_CURRENT_TIME = "2004-01-30T07:00:00.000Z";
const INITIAL_PLAYER_ACTOR_ID = "actor-1";
const ACTOR_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;

/**
 * 一局游戏某条分支的内存状态槽。宿主从 durable 文档打开它，在 `runWithStateSlot`
 * 内执行引擎代码，再把 `state` 写回文档。引擎自身不碰持久化。
 */
export interface StateSlot {
  state: State;
  /** 每次提交自增；宿主据此判断本次调用是否需要落盘。 */
  revision: number;
  /** 已结束的后台导演运行，按 run id；宿主在每次打开槽时刷新，不随 state 落盘。 */
  backstageResults: BackstageResults;
}

/**
 * 当前异步调用链绑定的状态槽。多局、多分支在同一进程内并发时，各调用链
 * 只能看到自己的槽；离开作用域后没有任何可读写的“当前状态”。
 */
const activeSlot = new AsyncLocalStorage<StateSlot>();

/** 单测没有宿主；只在 node --test 子进程里提供一个默认槽。 */
let testSlot: StateSlot | undefined;

/** 打开状态槽；`raw` 缺省表示尚未开局。 */
export function openStateSlot(raw?: unknown): StateSlot {
  const state = raw === undefined ? createInitialState() : parseStateSchema(raw);
  return { state: pruneExpiredParamModifiers(state), revision: 0, backstageResults: new Map() };
}

export function runWithStateSlot<T>(slot: StateSlot, run: () => T): T {
  return activeSlot.run(slot, run);
}

export function getState(): State {
  return cloneState();
}

export function getPublicState(): PublicGameState {
  return structuredClone(currentSlot().state.public);
}

export function cloneState(): State {
  return structuredClone(currentSlot().state);
}

export function getBackstageResults(): BackstageResults {
  return currentSlot().backstageResults;
}

/** 当前槽的身份；供按局去重的调用方用作 WeakMap key。 */
export function currentStateSlot(): object {
  return currentSlot();
}

/**
 * Game State Store 的唯一提交入口。仅供 Domain Event Tool Runner 与
 * store 生命周期代码（new game、debug 工具）调用；领域事件函数
 * 本身是 (draft, event) 形态的确定性函数，不得直接提交。
 */
export function commitState(next: State): State {
  writeSlot(touchState(parseStateSchema(next)));
  return cloneState();
}

export function resetState(): State {
  writeSlot(createInitialState());
  return cloneState();
}

function currentSlot(): StateSlot {
  const slot = activeSlot.getStore();
  if (slot !== undefined) {
    return slot;
  }
  if (process.env["NODE_TEST_CONTEXT"] === undefined) {
    throw new Error("Game State 只能在 runWithStateSlot 作用域内访问。");
  }
  testSlot ??= openStateSlot();
  return testSlot;
}

function writeSlot(state: State): void {
  const slot = currentSlot();
  slot.state = pruneExpiredParamModifiers(structuredClone(state));
  slot.revision += 1;
}

export function createInitialState(playerActorId: string = INITIAL_PLAYER_ACTOR_ID): State {
  const actorId = assertPlayerActorId(playerActorId);
  const now = nowIso();
  const protagonist = createInitialProtagonist(actorId);
  return {
    meta: {
      createdAt: now,
      updatedAt: now,
      rngSeed: generateSeed(),
      rngCounter: 0,
    },
    public: {
      campaign: {
        title: "Fate 叙事",
        timeline: "fsn",
        openingMode: "selected",
        premise: "2004 年冬木，玩家角色的身份与卷入方式尚待开局确认。",
        activeRuleSetIds: ["fate-worldview-filter", "fate-rank-combat", "jpy-2004-economy"],
      },
      clock: {
        startedAt: INITIAL_CURRENT_TIME,
        currentAt: INITIAL_CURRENT_TIME,
        timezone: "Asia/Tokyo",
        lastLongRestAt: null,
      },
      scene: {
        location: {
          region: "冬木市",
          site: "深山镇",
          detail: "穗群原学园·校门外",
          boundary: "normal",
        },
        situation: "daily",
        storyWindow: null,
        presentActorIds: [actorId],
        objectives: [],
        threats: [],
        lastResolvedAt: INITIAL_CURRENT_TIME,
      },
      actors: { [actorId]: protagonist },
      trackedItems: {},
      protagonistActorId: actorId,
      allyActorIds: [],
      economy: {
        currency: "JPY",
        accessibleFunds: [
          {
            id: `purse-${actorId}-cash`,
            ownerActorId: actorId,
            label: "随身现金",
            amount: 50000,
            access: "held",
          },
        ],
        debts: [],
      },
      memory: {
        pinnedFacts: [
          {
            id: IDENTITY_UNFIXED_FACT_ID,
            scope: "protagonist",
            subject: actorId,
            text: "玩家角色身份尚未锁定；不得默认是御主、普通人或从者。",
            since: INITIAL_CURRENT_TIME,
            sourceEventId: null,
          },
        ],
        eventLog: [],
        dailyEvents: [],
        dailySummaries: [],
      },
      turnLog: [],
      obligations: [],
      hooks: [],
      relationshipSignals: [],
      actorImpressions: {},
    },
    secrets: {
      actorStates: {},
      campaignSecrets: [],
      secretEventLog: [],
      offscreenEventLog: [],
      factionClocks: [],
      scheduledEvents: [],
      relationshipSignals: [],
      backstageObligations: [],
      backstageReviewLog: [],
      backstageRuns: [],
    },
  };
}

function createInitialProtagonist(actorId: string): HumanActorState {
  return {
    id: actorId,
    kind: "human",
    roles: [],
    magecraft: null,
    servantForm: null,
    identity: {
      publicIdentity: "身份未定的玩家角色",
      background: "开局尚未确认。由初始化或后续记忆事件锁定，不得在叙事中漂移。",
      lockedFacts: [],
    },
    presentation: {
      internalName: "你",
      renderName: "你",
      apparentAge: "未确认",
      outfit: { label: "日常服装", details: "开局尚未细化。" },
      demeanor: "由玩家行动定义。",
    },
    condition: { wounds: [], afflictions: [], permanentEffects: [] },
    inventory: { ordinaryItems: [] },
    abilities: [],
    relationshipToProtagonist: { stance: "self", summary: "玩家本人。" },
  };
}

function assertPlayerActorId(value: string): string {
  const actorId = assertNonEmptyString(value, "playerActorId");
  if (!ACTOR_ID_PATTERN.test(actorId)) {
    throw new Error(
      "非法 playerActorId：必须是至少两个 kebab-case 段组成的公开角色身份 ID，例如 ayaka-sajyou 或 servant-saber。",
    );
  }
  return actorId;
}

function touchState(state: State): State {
  return { ...state, meta: { ...state.meta, updatedAt: nowIso() } };
}
