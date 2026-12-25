import type { State } from "../state/state.ts";
import type { ConfigureCampaignInput } from "./campaign-schema.ts";

import { getCampaignPreset } from "../../../world-data/campaign-presets.ts";
import { normalizeIsoInstant } from "../utils/date-time.ts";

export type { ConfigureCampaignInput } from "./campaign-schema.ts";

export interface ConfigureCampaignResult {
  message: string;
}

export function configureCampaign(
  draft: State,
  input: ConfigureCampaignInput,
): ConfigureCampaignResult {
  const preset = getCampaignPreset(input.presetId);
  const title = input.title ?? preset.title;
  const timeline = input.timeline ?? preset.timeline;
  const premise = input.premise ?? preset.premise;
  const timezone = input.timezone ?? preset.timezone;
  const startedAt = normalizeIsoInstant(input.startedAt ?? preset.startedAt, "startedAt");
  const currentAt = normalizeIsoInstant(
    input.currentAt ?? input.startedAt ?? preset.currentAt,
    "currentAt",
  );
  const location = input.location ?? preset.location;
  const situation = input.situation ?? preset.situation;
  const currency = input.currency ?? preset.economy.currency;
  const startingFunds = input.startingFunds ?? preset.economy.startingFunds;
  const purseLabel = input.purseLabel ?? preset.economy.purseLabel;
  draft.public.campaign = {
    title,
    timeline,
    premise,
  };
  draft.public.clock.startedAt = startedAt;
  draft.public.clock.currentAt = currentAt;
  draft.public.clock.timezone = timezone;
  draft.public.scene.location = location;
  draft.public.scene.situation = situation;
  draft.public.economy.currency = currency;
  draft.public.economy.accessibleFunds = [
    {
      id: `purse-${draft.public.protagonistActorId}-cash`,
      ownerActorId: draft.public.protagonistActorId,
      label: purseLabel,
      amount: startingFunds,
      access: "held",
    },
  ];

  return { message: `Campaign 已配置：${title} (${timeline}, ${timezone})。` };
}
