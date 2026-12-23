import type { FateToolDefinition } from "./runtime/tool-definition.ts";

import { getStateSchemaToolDefinition } from "./debug/get-state-schema.ts";
import { overrideLockedFactToolDefinition } from "./debug/override-locked-fact.ts";
import { resetStateToolDefinition } from "./debug/reset-state.ts";
import { lookupToolDefinition } from "./lookup/lookup.ts";
import { readSkillToolDefinition } from "./lookup/read-skill.ts";
import { commitTurnToolDefinition } from "./settlement/commit-turn.ts";
import { configureCampaignToolDefinition } from "./settlement/configure-campaign.ts";
import { discloseOffscreenFactToolDefinition } from "./settlement/disclose-offscreen-fact.ts";
import { getStatusToolDefinition } from "./settlement/get-status.ts";
import { initializeNewGameToolDefinition } from "./settlement/initialize-new-game.ts";
import { manageFactionClockToolDefinition } from "./settlement/manage-faction-clock.ts";
import { privateResolveToolDefinition } from "./settlement/private-resolve.ts";
import { recallMemoryToolDefinition } from "./settlement/recall-memory.ts";
import { recordActorKnowledgeToolDefinition } from "./settlement/record-actor-knowledge.ts";
import { recordMemoryToolDefinition } from "./settlement/record-memory.ts";
import { recordOffscreenEventToolDefinition } from "./settlement/record-offscreen-event.ts";
import { recordRelationshipSignalToolDefinition } from "./settlement/record-relationship-signal.ts";
import { resolveBackstageLineToolDefinition } from "./settlement/resolve-backstage-line.ts";
import { resolveCombatExchangeToolDefinition } from "./settlement/resolve-combat-exchange.ts";
import { retireActorToolDefinition } from "./settlement/retire-actor.ts";
import { revealSecretToolDefinition } from "./settlement/reveal-secret.ts";
import { runParallelLineToolDefinition } from "./settlement/run-parallel-line.ts";
import { runShowrunnerAuditToolDefinition } from "./settlement/run-showrunner-audit.ts";
import { setScenePresenceToolDefinition } from "./settlement/set-scene-presence.ts";
import { submitDirectionPacketToolDefinition } from "./settlement/submit-direction-packet.ts";
import { updateActorAgendaToolDefinition } from "./settlement/update-actor-agenda.ts";
import { updateActorConditionToolDefinition } from "./settlement/update-actor-condition.ts";
import { updateActorImpressionToolDefinition } from "./settlement/update-actor-impression.ts";
import { updateEconomyToolDefinition } from "./settlement/update-economy.ts";
import { updateHookToolDefinition } from "./settlement/update-hook.ts";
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
  manageFactionClockToolDefinition,
  retireActorToolDefinition,
  updateActorAgendaToolDefinition,
  recordActorKnowledgeToolDefinition,
  recordRelationshipSignalToolDefinition,
  recallMemoryToolDefinition,
  updateActorImpressionToolDefinition,
  updateActorConditionToolDefinition,
  setScenePresenceToolDefinition,
  upsertActorToolDefinition,
  updateEconomyToolDefinition,
  updateServantFormToolDefinition,
  revealSecretToolDefinition,
  resolveCombatExchangeToolDefinition,
  runParallelLineToolDefinition,
  runShowrunnerAuditToolDefinition,
  resolveBackstageLineToolDefinition,
  privateResolveToolDefinition,
  submitDirectionPacketToolDefinition,
  updateHookToolDefinition,
  lookupToolDefinition,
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

/** 最近一次成功结果需要跨回合保留的工具名。 */
export const RETAINED_RESULT_TOOLS: ReadonlySet<string> = new Set(
  TOOL_DEFINITIONS.filter((definition) => definition.retainLatestResult === true).map(
    (definition) => definition.name,
  ),
);
