import assert from "node:assert/strict";
import test from "node:test";

import { getState, resetState } from "../../engine/core/state/state-store.ts";
import { updateActorImpressionTool } from "./update-actor-impression.ts";

void test("updateActorImpressionTool commits the impression to the state slot", () => {
  resetState();
  const result = updateActorImpressionTool({
    actorId: "actor-1",
    presence: "安静但警觉",
    actionStyle: "先观察出口再回答",
    relationshipPosture: "谨慎合作",
    voiceMaterial: "“先等等。”短句，避免立即承诺。",
  });

  assert.match(result.content[0]?.text ?? "", /印象卡已更新/);
  assert.equal(getState().public.actorImpressions["actor-1"]?.presence, "安静但警觉");
});
