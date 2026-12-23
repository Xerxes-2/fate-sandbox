import type { Message } from "@earendil-works/pi-ai";

import assert from "node:assert/strict";
import test from "node:test";

import { openStateSlot, runWithStateSlot } from "../engine/core/state/state-store.ts";
import { injectGmPromptMessages } from "../engine/prompt-assembly/injection.ts";
import { createFauxModels, FAUX_MODEL, submitPacket } from "./faux-game.test-helper.ts";
import { requireModel } from "./model-text.ts";
import { guardSettlementModels } from "./settlement-request.ts";

void test("a request without the full GM injection never reaches the provider", async () => {
  const faux = createFauxModels();
  const guarded = guardSettlementModels(faux.models);
  const model = requireModel(faux.models, FAUX_MODEL);
  const bare: Message[] = [{ role: "user", content: "直接问", timestamp: 0 }];

  assert.throws(() => guarded.streamSimple(model, { messages: bare }), /已在发送前拦截/u);
  assert.equal(faux.requests.length, 0);

  const injected = runWithStateSlot(openStateSlot(), () =>
    injectGmPromptMessages<Message>(bare, { hasInitializedState: false }),
  );
  faux.script.settlement.push(submitPacket());
  const answer = await guarded.streamSimple(model, { messages: injected }).result();
  assert.equal(answer.stopReason, "toolUse");
});
