import assert from "node:assert/strict";
import test from "node:test";

import { parseStateSchema } from "../state/state-schema.ts";
import { createInitialState } from "../state/state-store.ts";
import { setScenePresence } from "./actor.ts";

void test("the protagonist stays on scene when a presence list omits them", () => {
  const state = createInitialState();
  const protagonist = state.public.protagonistActorId;
  setScenePresence(state, { presentActorIds: [], allyActorIds: [], reason: "离开歌剧院" });
  assert.deepEqual(state.public.scene.presentActorIds, [protagonist]);
});

void test("a state without the protagonist on scene is rejected", () => {
  const state = createInitialState();
  state.public.scene.presentActorIds = [];
  assert.throws(() => parseStateSchema(state), /必须包含主角/u);
});
