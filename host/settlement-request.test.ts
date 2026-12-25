import type { Message } from "@earendil-works/pi-ai";

import assert from "node:assert/strict";
import test from "node:test";

import { openStateSlot, runWithStateSlot } from "../engine/core/state/state-store.ts";
import {
  buildSettlementSystemPrompt,
  injectSettlementContext,
} from "../engine/prompt-assembly/injection.ts";
import { createFauxModels, FAUX_MODEL, submitPacket } from "./faux-game.test-helper.ts";
import { requireModel } from "./model-text.ts";
import { guardSettlementModels } from "./settlement-request.ts";

function inject(messages: Message[]): Message[] {
  return runWithStateSlot(openStateSlot(), () =>
    injectSettlementContext<Message>(messages, { hasInitializedState: false }),
  );
}

void test("a request without the full GM injection never reaches the provider", async () => {
  const faux = createFauxModels();
  const guarded = guardSettlementModels(faux.models);
  const model = requireModel(faux.models, FAUX_MODEL);
  const bare: Message[] = [{ role: "user", content: "直接问", timestamp: 0 }];

  assert.throws(() => guarded.streamSimple(model, { messages: bare }), /已在发送前拦截/u);
  assert.equal(faux.requests.length, 0);

  // section 渲染失败时 system 里没有规则，光有末尾注入也不能放行。
  assert.throws(() => guarded.streamSimple(model, { messages: inject(bare) }), /已在发送前拦截/u);
  assert.equal(faux.requests.length, 0);

  const system: Message = {
    role: "system",
    content: "",
    sections: { fate: buildSettlementSystemPrompt() },
    timestamp: 0,
  };
  const injected = inject([system, ...bare]);
  faux.script.settlement.push(submitPacket());
  const answer = await guarded.streamSimple(model, { messages: injected }).result();
  assert.equal(answer.stopReason, "toolUse");
});
