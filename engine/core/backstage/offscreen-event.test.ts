import assert from "node:assert/strict";
import test from "node:test";

import { buildGmBrief } from "../state/public-projection.ts";
import { createInitialState } from "../state/state-store.ts";
import { advanceClock } from "../turn/turn-time.ts";
import { recordOffscreenEvent } from "./offscreen-event.ts";

void test("offscreen events records secret offscreen events outside the public GM brief", () => {
  const draft = createInitialState();
  advanceClock(draft, 60, "测试推进到幕后事件结束后");
  const result = recordOffscreenEvent(draft, {
    lineId: "lancer-church",
    actorIds: [draft.public.protagonistActorId],
    summary: "库丘林完成森林外缘侦察。",
    facts: [
      {
        text: "言峰命令库丘林明晚继续监视柳洞寺外围。",
        knownBy: ["offscreen-actor"],
        markers: ["言峰命令库丘林"],
      },
    ],
    hiddenNames: [],
    futureHooks: ["玩家靠近柳洞寺外围时可能被 Lancer 发现。"],
  });

  assert.match(result.eventId, /^offscreen-event-/);
  assert.equal(draft.secrets.offscreenEventLog.length, 1);
  assert.doesNotMatch(buildGmBrief(draft.public), /库丘林完成森林外缘侦察/);
});
