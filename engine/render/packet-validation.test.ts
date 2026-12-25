import assert from "node:assert/strict";
import test from "node:test";

import { type RenderDirectionPacket } from "./packet-schema.ts";
import {
  type PacketValidationContext,
  validateRenderDirectionPacket,
} from "./packet-validation.ts";

const LEAD = "hakuno";
const PACKET: RenderDirectionPacket = {
  needsRender: true,
  playerAction: "跟着她走",
  resolvedChanges: ["两人离开保健室"],
  npcStances: [
    { actorId: LEAD, stance: "紧张", wants: "弄清状况", move: "推开门，先往二楼的布告栏走" },
  ],
  leadDecision: { actorId: LEAD, decision: "先去二楼看布告栏，再回私室" },
  sensoryAnchors: [],
  endWindow: "她已经踏上楼梯，布告栏前站着一个陌生的御主。",
  eventWeight: "normal",
  canonFacts: [],
};

function check(changes: Partial<RenderDirectionPacket>, npcLead: string | null = LEAD): void {
  const ids = new Set(["servant-saber", LEAD]);
  const context: PacketValidationContext = { presentActorIds: ids, knownActorIds: ids, npcLead };
  validateRenderDirectionPacket({ ...PACKET, ...changes }, context);
}

void test("a leading NPC has to decide and act", () => {
  check({});
  assert.throws(() => check({ leadDecision: undefined }), /leadDecision 必填/u);
  assert.throws(() => check({ npcStances: [] }), /必须在 npcStances 里有一个 move/u);
  assert.throws(
    () => check({ leadDecision: { actorId: LEAD, decision: "接下来去哪？" } }),
    /不能是问句/u,
  );
});

void test("a leading NPC cannot hand the decision back by waiting", () => {
  for (const endWindow of [
    "岸波白野站在门口也回过头来，等着她给个意思。",
    "喘完了就抬眼看她，等着下一句该说什么。",
    "朝彩窗下空着的那片墙看，等着看不见的那位再给一句。",
    "盯着自己左手背，等着旁边这位剑士说话。",
  ]) {
    assert.throws(() => check({ endWindow }), /不能停在等别人发话上/u, endWindow);
    check({ endWindow, leadDecision: undefined }, null);
  }
});

void test("a lead who cannot act is excused, and a protagonist's decision stays with the player", () => {
  const omission = { actorId: LEAD, playerSafeNote: "睡得很沉" };
  const asleep = { npcStances: [], leadDecision: undefined };
  check({ ...asleep, npcOmissions: [{ ...omission, reasonCode: "unconscious" }] });
  assert.throws(
    () => check({ ...asleep, npcOmissions: [{ ...omission, reasonCode: "watching-silently" }] }),
    /leadDecision 必填/u,
  );
  assert.throws(() => check({}, null), /决定留给玩家/u);
});
