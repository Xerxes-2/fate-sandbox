import type { FateToolDefinition } from "./runtime/tool-definition.ts";

import { getStateSchemaToolDefinition } from "./debug/get-state-schema.ts";
import { overrideLockedFactToolDefinition } from "./debug/override-locked-fact.ts";
import { resetStateToolDefinition } from "./debug/reset-state.ts";
import { readCanonWikiToolDefinition, searchCanonWikiToolDefinition } from "./lookup/canon-wiki.ts";
import { lookupToolDefinition } from "./lookup/lookup.ts";
import { readSkillToolDefinition } from "./lookup/read-skill.ts";
import { searchProseToolDefinition } from "./lookup/search-prose.ts";
import { commitTurnToolDefinition } from "./settlement/commit-turn.ts";
import { configureCampaignToolDefinition } from "./settlement/configure-campaign.ts";
import { discloseOffscreenFactToolDefinition } from "./settlement/disclose-offscreen-fact.ts";
import { getStatusToolDefinition } from "./settlement/get-status.ts";
import { initializeNewGameToolDefinition } from "./settlement/initialize-new-game.ts";
import { privateResolveToolDefinition } from "./settlement/private-resolve.ts";
import { recallMemoryToolDefinition } from "./settlement/recall-memory.ts";
import { recordMemoryToolDefinition } from "./settlement/record-memory.ts";
import { recordOffscreenEventToolDefinition } from "./settlement/record-offscreen-event.ts";
import { resolveBackstageLineToolDefinition } from "./settlement/resolve-backstage-line.ts";
import { resolveCombatExchangeToolDefinition } from "./settlement/resolve-combat-exchange.ts";
import { retireActorToolDefinition } from "./settlement/retire-actor.ts";
import { revealSecretToolDefinition } from "./settlement/reveal-secret.ts";
import { runParallelLineToolDefinition } from "./settlement/run-parallel-line.ts";
import { setScenePresenceToolDefinition } from "./settlement/set-scene-presence.ts";
import { submitDirectionPacketToolDefinition } from "./settlement/submit-direction-packet.ts";
import { updateActorConditionToolDefinition } from "./settlement/update-actor-condition.ts";
import { updateEconomyToolDefinition } from "./settlement/update-economy.ts";
import { updateHookToolDefinition } from "./settlement/update-hook.ts";
import { updateNpcToolDefinition } from "./settlement/update-npc.ts";
import { updateServantFormToolDefinition } from "./settlement/update-servant-form.ts";
import { upsertActorToolDefinition } from "./settlement/upsert-actor.ts";

/** 正常游玩可用的 Domain Event Tool 契约清单；契约本体与实现同文件维护。 */
export const TOOL_DEFINITIONS: readonly FateToolDefinition[] = [
  initializeNewGameToolDefinition,
  configureCampaignToolDefinition,
  commitTurnToolDefinition,
  getStatusToolDefinition,
  recordMemoryToolDefinition,
  recordOffscreenEventToolDefinition,
  discloseOffscreenFactToolDefinition,
  retireActorToolDefinition,
  recallMemoryToolDefinition,
  updateNpcToolDefinition,
  updateActorConditionToolDefinition,
  setScenePresenceToolDefinition,
  upsertActorToolDefinition,
  updateEconomyToolDefinition,
  updateServantFormToolDefinition,
  revealSecretToolDefinition,
  resolveCombatExchangeToolDefinition,
  runParallelLineToolDefinition,
  resolveBackstageLineToolDefinition,
  privateResolveToolDefinition,
  submitDirectionPacketToolDefinition,
  updateHookToolDefinition,
  lookupToolDefinition,
  searchCanonWikiToolDefinition,
  readCanonWikiToolDefinition,
  searchProseToolDefinition,
  readSkillToolDefinition,
];

/**
 * 能绕过领域规则改账的修档工具。模型默认看不到它们；只有玩家用
 * `FATE_DEBUG_TOOLS=1` 启动时，宿主才会注册。
 */
export const DEBUG_TOOL_DEFINITIONS: readonly FateToolDefinition[] = [
  overrideLockedFactToolDefinition,
  resetStateToolDefinition,
  getStateSchemaToolDefinition,
];
