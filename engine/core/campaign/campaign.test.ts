import assert from "node:assert/strict";
import test from "node:test";

import { CAMPAIGN_PRESETS } from "../../../world-data/campaign-presets.ts";
import { commitState, createInitialState, getPublicState } from "../state/state-store.ts";
import { formatHumanTime } from "../utils/date-time.ts";
import { configureCampaign } from "./campaign.ts";

void test("configureCampaign applies FSF Snowfield preset", () => {
  const draft = createInitialState();

  const result = configureCampaign(draft, {
    presetId: "fsf_2008_snowfield",
    currentAt: "2008-06-03T03:28:00.000Z",
    premise: "2008 年斯诺菲尔德，绫香·沙条召唤到的 Saber 是两仪式。",
    reason: "测试切换到 FSF 斯诺菲尔德线",
  });

  const state = draft;
  assert.equal(result.message, "Campaign 已配置：Fate/strange Fake 叙事 (fsf, America/Denver)。");
  assert.equal(state.public.campaign.timeline, "fsf");
  assert.equal(state.public.clock.timezone, "America/Denver");
  assert.equal(state.public.clock.currentAt, "2008-06-03T03:28:00.000Z");
  assert.equal(state.public.scene.location.region, "斯诺菲尔德");
  assert.equal(state.public.economy.currency, "USD");
  assert.equal(state.public.economy.accessibleFunds[0]?.amount, 200);
  commitState(draft);
  assert.equal(displayTime(), "2008年06月02日 星期一 21:28");
});

void test("configureCampaign applies Fate EXTRA SE.RA.PH preset", () => {
  const draft = createInitialState();

  const result = configureCampaign(draft, {
    presetId: "extra_2032_seraph",
    reason: "测试切换到 Fate/EXTRA SE.RA.PH 线",
  });

  const state = draft;
  assert.equal(result.message, "Campaign 已配置：Fate/EXTRA 叙事 (extra, UTC)。");
  assert.equal(state.public.campaign.timeline, "extra");
  assert.deepEqual(state.public.campaign.activeRuleSetIds, [
    "fate-worldview-filter",
    "fate-rank-combat",
    "moon-cell-seraph",
  ]);
  assert.equal(state.public.clock.timezone, "UTC");
  assert.equal(state.public.scene.location.region, "Moon Cell");
  assert.equal(state.public.scene.location.site, "SE.RA.PH");
  assert.equal(state.public.scene.location.boundary, "otherworld");
  assert.equal(state.public.economy.currency, "custom");
  commitState(draft);
  assert.equal(displayTime(), "2032年01月01日 星期四 08:00");
});

void test("the EXTRA premises keep what the protagonist has yet to discover out of the renderer", () => {
  assert.doesNotMatch(CAMPAIGN_PRESETS.extra_2032_seraph.premise, /预选|记忆|虚假/u);
  assert.doesNotMatch(CAMPAIGN_PRESETS.extra_ccc_2032_far_side.premise, /旧校舍|裏側|BB/u);
});

void test("configureCampaign applies Fate EXTRA CCC far side preset", () => {
  const draft = createInitialState();

  const result = configureCampaign(draft, {
    presetId: "extra_ccc_2032_far_side",
    reason: "测试切换到 Fate/EXTRA CCC 月之裏側线",
  });

  const state = draft;
  assert.equal(result.message, "Campaign 已配置：Fate/EXTRA CCC 叙事 (extra-ccc, UTC)。");
  assert.equal(state.public.campaign.timeline, "extra-ccc");
  assert.deepEqual(state.public.campaign.activeRuleSetIds, [
    "fate-worldview-filter",
    "fate-rank-combat",
    "moon-cell-seraph",
    "moon-cell-far-side",
  ]);
  assert.equal(state.public.clock.timezone, "UTC");
  assert.equal(state.public.scene.location.region, "Moon Cell");
  assert.equal(state.public.scene.location.site, "SE.RA.PH");
  assert.equal(state.public.scene.location.detail, "月海原学园·保健室");
  assert.equal(state.public.scene.location.boundary, "otherworld");
  assert.equal(state.public.economy.currency, "custom");
  commitState(draft);
  assert.equal(displayTime(), "2032年01月01日 星期四 15:00");
});

void test("configureCampaign rejects unknown preset", () => {
  const draft = createInitialState();

  assert.throws(
    () => configureCampaign(draft, { presetId: "missing", reason: "测试未知 preset" }),
    /campaign preset 不存在: missing/,
  );
});

function displayTime(): string {
  const { currentAt, timezone } = getPublicState().clock;
  return formatHumanTime(currentAt, timezone).display;
}
