import type { JsonObject } from "@earendil-works/pi-durable";

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createRegistry, defineDoc, Harness } from "@earendil-works/pi-durable";
import { MemoryStorage } from "@earendil-works/pi-durable/storage/memory";
import assert from "node:assert/strict";
import test from "node:test";

import { parseStateSchema } from "../engine/core/state/state-schema.ts";
import { createInitialState } from "../engine/core/state/state-store.ts";
import { GameStateDoc } from "./documents.ts";
import { createFauxModels } from "./faux-game.test-helper.ts";
import { toJsonObject } from "./json.ts";

void test("a game saved before scenes had a lead still opens", async () => {
  const before = defineDoc<{ state: JsonObject | null }>({
    kind: "fate.game-state",
    version: 1,
    scope: "conversation",
    history: "rewindable",
    fork: "asOf",
    initial: () => ({ state: null }),
    checkpointWhen: () => true,
  });
  const state = createInitialState();
  const { lead: _added, ...scene } = state.public.scene;
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createFauxModels().models, registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );
  const { id } = await harness.root(BACKGROUND_CONTEXT);
  await harness.commit(async (tx) => {
    (await tx.doc(before, id)).state = toJsonObject({
      ...state,
      public: { ...state.public, scene },
    });
  }, BACKGROUND_CONTEXT);
  const opened = await harness.snapshot(GameStateDoc, id, BACKGROUND_CONTEXT);
  assert.deepEqual(parseStateSchema(opened?.state), state);
  await harness.close(BACKGROUND_CONTEXT);
});
