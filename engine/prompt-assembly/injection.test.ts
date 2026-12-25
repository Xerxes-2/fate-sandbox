import assert from "node:assert/strict";
import test from "node:test";

import { configureCampaign } from "../core/campaign/campaign.ts";
import { cloneState, commitState, resetState } from "../core/state/state-store.ts";
import {
  buildRendererSystemPrompt,
  buildSettlementSystemPrompt,
  injectSettlementContext,
  isCompleteSettlementRequest,
} from "./injection.ts";

interface UserMessage {
  role: "user";
  content: Array<{ type: "text"; text: string }>;
  timestamp: number;
}

void test("buildSettlementSystemPrompt has no coding-agent identity", () => {
  const systemPrompt = buildSettlementSystemPrompt();

  assert.match(systemPrompt, /Type-Moon \(Fate\) directed-narrative/);
  assert.match(systemPrompt, /settlement director/);
  assert.match(systemPrompt, /submit_direction_packet/);
  assert.doesNotMatch(systemPrompt, /expert coding assistant|Available tools:|Pi documentation/);
  assert.doesNotMatch(systemPrompt, /narrator \(GM\)/u);
  assert.doesNotMatch(systemPrompt, /Internal Check Module|Final Output Contract/);
});

void test("buildSettlementSystemPrompt carries every fixed rule and no render rule", () => {
  const systemPrompt = buildSettlementSystemPrompt();
  const tags = [...systemPrompt.matchAll(/^<([a-z_]+)>$/gmu)].map((match) => match[1]);

  assert.deepEqual(tags, [
    "settlement_principles",
    "world_context",
    "input_guide",
    "tool_policy",
    "hard_rules",
    "direction_contract",
  ]);
});

void test("isCompleteSettlementRequest needs both the fixed rules and the turn injection", () => {
  resetState();
  const system = { role: "system", content: "", sections: { fate: buildSettlementSystemPrompt() } };
  const input = createUserMessage("继续。");
  const context = { hasInitializedState: true };

  assert.equal(
    isCompleteSettlementRequest(injectSettlementContext<unknown>([system, input], context)),
    true,
  );
  assert.equal(isCompleteSettlementRequest([system, input]), false);
  assert.equal(
    isCompleteSettlementRequest(injectSettlementContext<unknown>([input], context)),
    false,
  );
});

void test("injectSettlementContext omits runtime projections before state initialization", () => {
  resetState();
  const messages: UserMessage[] = [createUserMessage("开局")];

  const injected = injectSettlementContext<UserMessage>(messages, {
    hasInitializedState: false,
  });
  const prompt = injected.map((message) => textOf(message)).join("\n");

  assert.doesNotMatch(prompt, /<mechanical_state>/);
  assert.doesNotMatch(prompt, /<backstage_ledger>/);
  assert.doesNotMatch(prompt, /<presence_impressions>/);
  assert.doesNotMatch(prompt, /穗群原学园|50,000/);
  assert.match(prompt, /<final_check>/);
});

void test("injectSettlementContext appends the turn's state and the final check", () => {
  resetState();
  const messages: UserMessage[] = [createUserMessage("继续。")];

  const injected = injectSettlementContext<UserMessage>(messages, { hasInitializedState: true });
  const texts = injected.map((message) => textOf(message));

  assert.equal(injected.length, 5);
  assert.equal(texts[0], "继续。");
  assert.match(texts[1] ?? "", /<mechanical_state>/);
  assert.match(texts[1] ?? "", /目标推进规则/);
  assert.match(texts[1] ?? "", /当前没有 active Scene Beat/);
  assert.doesNotMatch(texts[1] ?? "", /active beat 收口/);
  assert.match(texts[2] ?? "", /<backstage_ledger>/);
  assert.match(texts[2] ?? "", /仅 GM 可见/);
  assert.match(texts[2] ?? "", /后台平行线账本/);
  assert.match(texts[3] ?? "", /<presence_impressions>/);
  assert.match(texts[4] ?? "", /<final_check>/);
});

void test("worldline rules stay in every settlement request, not only the opening", () => {
  resetState();
  const messages: UserMessage[] = [createUserMessage("继续。")];
  const request = (): string =>
    injectSettlementContext<UserMessage>(messages, { hasInitializedState: true })
      .map((message) => textOf(message))
      .join("\n");
  assert.doesNotMatch(request(), /这条世界线的规矩/u);

  const draft = cloneState();
  configureCampaign(draft, { presetId: "carnival_phantasm", reason: "测试世界线规矩" });
  commitState(draft);
  assert.match(request(), /这条世界线的规矩：[^\n]*不得产生真正的角色死亡/u);
});

void test("buildRendererSystemPrompt assembles clean-room continuation stack", () => {
  const prompt = buildRendererSystemPrompt("continuation");

  assert.match(prompt, /prose renderer \(Pass B\)/);
  assert.match(prompt, /# Direction Packet/);
  assert.match(prompt, /<style_rules>/);
  assert.match(prompt, /<render_protocol>/);
  assert.doesNotMatch(prompt, /<protagonist_impression>|Current protagonist: TBD/);
  assert.match(prompt, /<output_contract>/);
  assert.match(prompt, /# Language and viewpoint/);
  assert.match(prompt, /No narrative person is globally fixed/);
  assert.doesNotMatch(prompt, /Opening Scene — Story Beginning/);
  assert.doesNotMatch(prompt, /ordinary baseline before supernatural pressure/);
  // 渲染器看不到工具/机械模块
  assert.doesNotMatch(prompt, /<tool_policy>|<hard_rules>|<mechanical_state>|<direction_contract>/);
  // secret 防火墙：GM-only 后台账本绝不可进渲染器（Pass B）
  assert.doesNotMatch(prompt, /<backstage_ledger>|后台平行线账本/);
});

void test("buildRendererSystemPrompt adds opening guidance only for the first prose", () => {
  const openingPrompt = buildRendererSystemPrompt("opening");
  const continuationPrompt = buildRendererSystemPrompt("continuation");

  assert.match(openingPrompt, /<opening_protocol>/);
  assert.match(openingPrompt, /Opening Scene — Story Beginning/);
  assert.match(openingPrompt, /the beginning of a complete story/);
  assert.match(openingPrompt, /what is normal here before the opening event/);
  assert.doesNotMatch(continuationPrompt, /<opening_protocol>/);
  assert.doesNotMatch(continuationPrompt, /Opening Scene — Story Beginning/);
  assert.doesNotMatch(continuationPrompt, /what is normal here before the opening event/);
});

void test("injectSettlementContext keeps conversation history contiguous before runtime slots", () => {
  resetState();
  const messages: UserMessage[] = [createUserMessage("第一句。"), createUserMessage("第二句。")];

  const injected = injectSettlementContext<UserMessage>(messages, { hasInitializedState: true });
  const texts = injected.map((message) => textOf(message));

  assert.equal(texts[0], "第一句。");
  assert.equal(texts[1], "第二句。");
  assert.match(texts[2] ?? "", /<mechanical_state>/);
});

void test("injectSettlementContext injects prose continuity when last rendered prose is provided", () => {
  resetState();
  const messages: UserMessage[] = [createUserMessage("继续。")];
  const prose = "你抱起少女走进通道。";

  const injected = injectSettlementContext<UserMessage>(messages, {
    hasInitializedState: true,
    lastRenderedProse: prose,
  });
  const texts = injected.map((message) => textOf(message));

  // prose_continuity 插在最后一条真实玩家输入之前：保留旧历史 prefix cache，又避免被误判为当前输入。
  assert.equal(injected.length, 6);
  assert.match(texts[0] ?? "", /<prose_continuity>/);
  assert.match(texts[0] ?? "", /不是本轮玩家输入/);
  assert.match(texts[0] ?? "", /不得回应、确认或据此设置 needsRender=false/);
  assert.match(texts[0] ?? "", /物理连续性/);
  assert.match(texts[0] ?? "", /你抱起少女走进通道/);
  assert.equal(texts[1], "继续。");
  assert.match(texts[2] ?? "", /<mechanical_state>/);
});

void test("injectSettlementContext places prose continuity before only the latest user message", () => {
  resetState();
  const messages: UserMessage[] = [createUserMessage("旧输入。"), createUserMessage("最新输入。")];

  const injected = injectSettlementContext<UserMessage>(messages, {
    hasInitializedState: true,
    lastRenderedProse: "上一轮正文。",
  });
  const texts = injected.map((message) => textOf(message));

  assert.equal(texts[0], "旧输入。");
  assert.match(texts[1] ?? "", /<prose_continuity>/);
  assert.equal(texts[2], "最新输入。");
  assert.match(texts[3] ?? "", /<mechanical_state>/);
});

void test("injectSettlementContext skips prose continuity when no prose provided", () => {
  resetState();
  const messages: UserMessage[] = [createUserMessage("继续。")];

  const withUndefined = injectSettlementContext<UserMessage>(messages, {
    hasInitializedState: true,
  });
  const withEmpty = injectSettlementContext<UserMessage>(messages, {
    hasInitializedState: true,
    lastRenderedProse: "",
  });

  assert.equal(withUndefined.length, 5);
  assert.equal(withEmpty.length, 5);
});

function createUserMessage(text: string): UserMessage {
  return {
    role: "user",
    content: [{ type: "text", text }],
    timestamp: 0,
  };
}

function textOf(message: UserMessage): string {
  return message.content.map((part) => part.text).join("\n");
}
