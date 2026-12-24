import type { PublicNpcSkeletonInput, ServantInput } from "../actor/actor.ts";
import type { ProtagonistGender } from "../actor/protagonist-gender.ts";
import type { MemoryClaim } from "../memory/memory.ts";
import type {
  ServantSecretNoblePhantasmInput,
  ServantSecretStringInput,
} from "../secrets/secrets.ts";
import type {
  ActorId,
  ActorRole,
  FateParams,
  MagecraftCapability,
  NoblePhantasm,
  OutfitState,
  PublicActorState,
  RelationshipState,
  ServantClass,
  ServantSkill,
  State,
} from "../state/state.ts";
import type { ConfigureCampaignInput } from "./campaign.ts";
import type { CanonPlacement, CanonRoleInput } from "./canon-role.ts";

import { getCampaignPreset } from "../../../world-data/campaign-presets.ts";
import { setScenePresence, upsertActor } from "../actor/actor.ts";
import { recordMemory } from "../memory/memory.ts";
import { getActorSecretSlots } from "../secrets/secret-actor-state.ts";
import { configureServantSecrets } from "../secrets/secrets.ts";
import { createInitialState, IDENTITY_UNFIXED_FACT_ID } from "../state/state-store.ts";
import { formatHumanTime } from "../utils/date-time.ts";
import { configureCampaign } from "./campaign.ts";
import { findCanonRole, listedPlacement, settleCanonRole } from "./canon-role.ts";

export type NewGameInitializationInput = HumanNewGameInput | ServantNewGameInput;

export interface NewGameCampaignInput extends Omit<
  ConfigureCampaignInput,
  "reason" | "startedAt" | "currentAt"
> {
  /** 默认沿用 preset 的开局时间；只有玩家自己指定了时间才覆盖，并附上玩家原话。 */
  startOverride?: { startedAt: string; playerRequest: string };
  reason?: string;
}

export interface HumanNewGameInput {
  kind: "human-protagonist";
  campaign: NewGameCampaignInput;
  protagonist: HumanProtagonistOpeningInput;
  canonRole?: CanonRoleInput;
  /** 玩家在开局表里选定的人物，由引擎写入；GM 不能改。 */
  canonPlacement?: CanonPlacement;
  presence?: NewGamePresenceInput;
  knownFacts?: NewGameKnownFactInput[];
  reason: string;
}

export interface ServantNewGameInput {
  kind: "servant-protagonist";
  campaign: NewGameCampaignInput;
  protagonist: ServantProtagonistOpeningInput;
  canonRole?: CanonRoleInput;
  /** 玩家在开局表里选定的人物，由引擎写入；GM 不能改。 */
  canonPlacement?: CanonPlacement;
  master?: PublicNpcSkeletonInput;
  presence?: NewGamePresenceInput;
  knownFacts?: NewGameKnownFactInput[];
  hiddenTrueName?: ServantSecretStringInput;
  hiddenNoblePhantasms?: ServantSecretNoblePhantasmInput[];
  reason: string;
}

export interface HumanProtagonistOpeningInput {
  actorId: ActorId;
  internalName: string;
  renderName?: string;
  publicIdentity: string;
  background: string;
  apparentAge: string;
  /** 只在玩家说明过，或主角是性别有定论的原作角色时给出。 */
  gender?: ProtagonistGender;
  outfit: OutfitState;
  demeanor: string;
  roles?: ActorRole[];
  magecraft?: MagecraftCapability | null;
  abilities?: string[];
  ordinaryItems?: string[];
}

export interface ServantProtagonistOpeningInput {
  actorId: ActorId;
  internalName: string;
  renderName?: string;
  publicIdentity: string;
  apparentAge: string;
  /** 只在玩家说明过，或主角是性别有定论的原作角色时给出。 */
  gender?: ProtagonistGender;
  outfit: OutfitState;
  demeanor: string;
  className: ServantClass;
  trueNameDisplay: string;
  trueNameStatus: "hidden" | "suspected";
  parameters?: FateParams;
  classSkills?: ServantSkill[];
  personalSkills?: ServantSkill[];
  noblePhantasms?: NoblePhantasm[];
  spiritualCore?: number;
  mana?: number;
  spiritualCondition?: string;
  masterActorId?: ActorId | null;
  masterName?: string | null;
  contractStatus?: "stable" | "weak" | "cut" | "masterless";
  manaSupply?: "sufficient" | "strained" | "starved";
  currentOrder?: string;
  publicRoles?: ActorRole[];
  relationshipToProtagonist?: RelationshipState;
  ordinaryItems?: string[];
}

export interface NewGamePresenceInput {
  presentActorIds: ActorId[];
  allyActorIds?: ActorId[];
}

export interface NewGameKnownFactInput {
  scope: "protagonist" | "npc" | "faction" | "world";
  subject?: string;
  text: string;
  claims?: MemoryClaim[];
}

export interface NewGameInitializationResult {
  message: string;
  playerActorId: ActorId;
  steps: string[];
}

const DEFAULT_FATE_PARAMS: FateParams = {
  strength: "E",
  endurance: "E",
  agility: "E",
  mana: "E",
  luck: "E",
  noblePhantasm: "E",
};

/** 玩家没有选定人物时，GM 从资料里挑的参战位置。 */
function requestedPlacement(
  presetId: string,
  input: CanonRoleInput | undefined,
): CanonPlacement | undefined {
  if (input === undefined) {
    return undefined;
  }
  if (input.roleId === undefined || input.relation === undefined) {
    throw new Error("canonRole 要同时写明 roleId 和 relation。");
  }
  return listedPlacement(findCanonRole(presetId, input.roleId), input.relation);
}

export function initializeNewGame(
  draft: State,
  input: NewGameInitializationInput,
): NewGameInitializationResult {
  const steps: string[] = [];
  const playerActorId = input.protagonist.actorId;
  Object.assign(draft, createInitialState(playerActorId));
  if (input.protagonist.gender !== undefined) {
    draft.public.protagonistGender = input.protagonist.gender;
  }
  steps.push("reset-state");

  const { startOverride, ...campaign } = input.campaign;
  configureCampaign(draft, {
    ...campaign,
    ...(startOverride === undefined ? {} : { startedAt: startOverride.startedAt }),
    reason: campaign.reason ?? input.reason,
  });
  steps.push("configure-campaign");

  if (input.kind === "human-protagonist") {
    upsertActor(draft, {
      kind: "setup-protagonist",
      actor: buildHumanProtagonist(input.protagonist),
      reason: input.reason,
    });
    steps.push("setup-human-protagonist");
  } else {
    initializeServantProtagonist(draft, input, steps);
  }
  const placement =
    input.canonPlacement ?? requestedPlacement(input.campaign.presetId, input.canonRole);
  if (placement !== undefined) {
    settleCanonRole(draft, playerActorId, placement, input.canonRole?.outcomes);
    steps.push("settle-canon-role");
  }
  const { memory } = draft.public;
  memory.pinnedFacts = memory.pinnedFacts.filter((fact) => fact.id !== IDENTITY_UNFIXED_FACT_ID);

  if (input.presence !== undefined) {
    setScenePresence(draft, {
      presentActorIds: input.presence.presentActorIds,
      allyActorIds: input.presence.allyActorIds ?? [],
      reason: input.reason,
    });
    steps.push("set-scene-presence");
  }

  for (const fact of input.knownFacts ?? []) {
    recordMemory(draft, {
      kind: "pin-fact",
      scope: fact.scope,
      subject: fact.subject ?? playerActorId,
      text: fact.text,
      claims: fact.claims ?? [{ kind: "mundane", statement: fact.text, certainty: "confirmed" }],
      sourceEventId: null,
    });
    steps.push("record-known-fact");
  }

  assertNewGameInitialized(draft, input);
  return {
    message: [
      `新游戏 state 已初始化；玩家 actor id：${playerActorId}。`,
      ...describeOpening(draft, input),
    ].join("\n"),
    playerActorId,
    steps,
  };
}

/** 开场锚点只存在于 preset，结算模型只能从这里读到它。 */
function describeOpening(draft: State, input: NewGameInitializationInput): string[] {
  const { clock, scene } = draft.public;
  const { region, site, detail } = scene.location;
  const hooks = getCampaignPreset(input.campaign.presetId).openingHooks;
  const anchors =
    input.kind === "servant-protagonist"
      ? [["从者", hooks?.servant] as const]
      : [["御主/魔术师", hooks?.master] as const, ["普通人", hooks?.human] as const];
  const usable = [...anchors, ["其他", hooks?.custom] as const].flatMap(([label, text]) =>
    text === undefined ? [] : [`- ${label}：${text}`],
  );
  return [
    `开局时间：${formatHumanTime(clock.currentAt, clock.timezone).display}`,
    `开局地点：${[region, site, detail].join(" · ")}`,
    ...(usable.length === 0
      ? []
      : ["openingHooks（开场骨架，与玩家的开局表冲突时以玩家为准）：", ...usable]),
  ];
}

function initializeServantProtagonist(
  draft: State,
  input: ServantNewGameInput,
  steps: string[],
): void {
  if (input.master !== undefined) {
    upsertActor(draft, { kind: "ensure-public-npc", npc: input.master, reason: input.reason });
    steps.push("ensure-master-npc");
  }

  upsertActor(draft, {
    kind: "upsert-servant",
    servant: buildServantProtagonist(input.protagonist),
    reason: input.reason,
  });
  steps.push("setup-servant-protagonist");

  if (input.hiddenTrueName !== undefined || input.hiddenNoblePhantasms !== undefined) {
    configureServantSecrets(draft, {
      kind: "configure-servant-secrets",
      actorId: input.protagonist.actorId,
      trueName: input.hiddenTrueName,
      hiddenNoblePhantasms: input.hiddenNoblePhantasms,
      reason: input.reason,
    });
    steps.push("configure-servant-secrets");
  }
}

function buildHumanProtagonist(input: HumanProtagonistOpeningInput): PublicActorState {
  return {
    id: input.actorId,
    kind: "human",
    roles: input.roles ?? [],
    magecraft: input.magecraft ?? null,
    servantForm: null,
    identity: {
      publicIdentity: input.publicIdentity,
      background: input.background,
      lockedFacts: [],
    },
    presentation: {
      internalName: input.internalName,
      renderName: input.renderName ?? input.internalName,
      apparentAge: input.apparentAge,
      outfit: input.outfit,
      demeanor: input.demeanor,
    },
    condition: { wounds: [], afflictions: [], permanentEffects: [] },
    inventory: { ordinaryItems: input.ordinaryItems ?? [] },
    abilities: (input.abilities ?? []).map((summary, index) => ({
      id: `ability-${input.actorId}-${index + 1}`,
      label: summary,
      summary,
    })),
    relationshipToProtagonist: { stance: "self", summary: "玩家本人。" },
  };
}

function buildServantProtagonist(input: ServantProtagonistOpeningInput): ServantInput {
  return {
    id: input.actorId,
    internalName: input.internalName,
    renderName: input.renderName,
    publicIdentity: input.publicIdentity,
    apparentAge: input.apparentAge,
    outfit: input.outfit,
    demeanor: input.demeanor,
    className: input.className,
    trueNameDisplay: input.trueNameDisplay,
    trueNameStatus: input.trueNameStatus,
    parameters: input.parameters ?? DEFAULT_FATE_PARAMS,
    classSkills: input.classSkills ?? [],
    personalSkills: input.personalSkills ?? [],
    noblePhantasms: input.noblePhantasms ?? [],
    spiritualCore: input.spiritualCore ?? 100,
    mana: input.mana ?? 100,
    spiritualCondition: input.spiritualCondition ?? "现界稳定。",
    masterActorId: input.masterActorId ?? null,
    masterName: input.masterName ?? null,
    contractStatus: input.contractStatus ?? "masterless",
    manaSupply: input.manaSupply ?? "sufficient",
    currentOrder: input.currentOrder ?? "等待玩家行动。",
    publicRoles: input.publicRoles ?? [],
    relationshipToProtagonist: input.relationshipToProtagonist ?? {
      stance: "self",
      summary: "玩家本人。",
    },
    ordinaryItems: input.ordinaryItems ?? [],
  };
}

function assertNewGameInitialized(state: State, input: NewGameInitializationInput): void {
  const playerActorId = input.protagonist.actorId;
  const protagonist = state.public.actors[playerActorId];
  if (protagonist === undefined) {
    throw new Error(`新游戏初始化失败：玩家 actor ${playerActorId} 不存在。`);
  }
  if (state.public.protagonistActorId !== playerActorId) {
    throw new Error("新游戏初始化失败：protagonistActorId 未指向玩家 actor。");
  }
  if (state.public.campaign.title.trim().length === 0) {
    throw new Error("新游戏初始化失败：campaign 未配置。");
  }
  if (input.kind === "servant-protagonist") {
    const trueName = protagonist.servantForm?.identity.trueName;
    if (trueName === undefined) {
      throw new Error("新游戏初始化失败：从者 protagonist 缺少 servantForm。");
    }
    if (trueName.status === "revealed") {
      throw new Error("新游戏初始化失败：protagonist 从者开局不得直接 public revealed 真名。");
    }
    if (
      input.hiddenTrueName !== undefined &&
      getActorSecretSlots(state.secrets, playerActorId) === undefined
    ) {
      throw new Error("新游戏初始化失败：隐藏真名未写入 Secret Game State。");
    }
  }
}
