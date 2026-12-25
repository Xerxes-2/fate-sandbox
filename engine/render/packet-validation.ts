import type { ActorId, State } from "../core/state/state.ts";
import type { RenderDirectionPacket } from "./packet-schema.ts";

import { sceneLead } from "../core/scene/scene-lead.ts";

/**
 * Direction Packet 语义校验（shape/secret 之外的第三道）：
 * 渲染器只能演出当前场景里真实存在的人。本模块保证：
 * - npcStances / npcOmissions 的 actorId 都存在且在场；
 * - 同一 actor 不会同时出现在 stance 和 omission；
 * - NPC 牵头时，这个人真的做了决定并动手，没有把决定推回给主角。
 */
export interface PacketValidationContext {
  /** 当前场景在场 actor id */
  presentActorIds: ReadonlySet<ActorId>;
  /** public.actors 里已存在的 actor id */
  knownActorIds: ReadonlySet<ActorId>;
  /** 牵头的 NPC；主角牵头时为 null */
  npcLead: ActorId | null;
}

const INTERNAL_JARGON =
  /\b(?:beat|packet|canon|(?:objective|threat|hook|secret|offscreen-(?:event|fact))-\d+)\b/iu;

export function buildPacketValidationContext(state: State): PacketValidationContext {
  const pub = state.public;
  const knownActorIds = new Set<ActorId>(Object.keys(pub.actors));
  const presentActorIds = new Set<ActorId>(pub.scene.presentActorIds);
  const lead = sceneLead(pub);
  return {
    presentActorIds,
    knownActorIds,
    npcLead: lead === pub.protagonistActorId ? null : lead,
  };
}

export function validateRenderDirectionPacket(
  packet: RenderDirectionPacket,
  ctx: PacketValidationContext,
): void {
  const errors: string[] = [];
  assertNoInternalJargon(packet, errors);
  assertDeclarativeEndWindow(packet.endWindow, errors);

  const stanceActorIds = new Set<ActorId>();
  packet.npcStances.forEach((stance, index) => {
    assertExistingPresentActor(stance.actorId, `npcStances[${index}].actorId`, ctx, errors);
    if (stanceActorIds.has(stance.actorId)) {
      errors.push(`npcStances 重复 actorId：${stance.actorId}。`);
    }
    stanceActorIds.add(stance.actorId);
  });

  const omissionActorIds = new Set<ActorId>();
  for (const [index, omission] of (packet.npcOmissions ?? []).entries()) {
    assertExistingPresentActor(omission.actorId, `npcOmissions[${index}].actorId`, ctx, errors);
    if (omissionActorIds.has(omission.actorId)) {
      errors.push(`npcOmissions 重复 actorId：${omission.actorId}。`);
    }
    omissionActorIds.add(omission.actorId);
  }

  for (const actorId of stanceActorIds) {
    if (omissionActorIds.has(actorId)) {
      errors.push(`actor 同时出现在 npcStances 和 npcOmissions：${actorId}。二选一。`);
    }
  }

  assertLeadDecides(packet, ctx.npcLead, errors);

  if (errors.length > 0) {
    throw new Error(
      [
        "direction packet 语义校验未通过：",
        ...errors.map((error) => `- ${error}`),
        `当前在场 actor：${formatActorList(ctx.presentActorIds)}。`,
      ].join("\n"),
    );
  }
}

/** 停在“等主角发话”上，等于又把决定推了回去。 */
const WAITS_FOR_PROTAGONIST =
  /等[^，。；！？\n]{0,24}(?:给个(?:意思|主意|准话)|拿(?:个)?主意|再给一句|该说什么|发话|说话|开口|表态|做(?:出)?决定|下(?:决定|指示|命令))/u;
/** 这些情形下牵头的人确实拿不了主意。 */
const CANNOT_DECIDE: ReadonlySet<string> = new Set(["unconscious", "blocked-by-threat"]);

function assertLeadDecides(
  packet: RenderDirectionPacket,
  npcLead: ActorId | null,
  errors: string[],
): void {
  const { leadDecision } = packet;
  if (npcLead === null) {
    if (leadDecision !== undefined) {
      errors.push(
        "现在由主角牵头，决定留给玩家：删去 leadDecision，把 NPC 的行动写进 npcStances。",
      );
    }
    return;
  }
  const incapable = (packet.npcOmissions ?? []).some(
    ({ actorId, reasonCode }) => actorId === npcLead && CANNOT_DECIDE.has(reasonCode),
  );
  if (incapable) {
    if (leadDecision !== undefined) {
      errors.push(`npcOmissions 写明 ${npcLead} 无法行动，不能同时有 leadDecision。`);
    }
    return;
  }
  if (leadDecision?.actorId !== npcLead) {
    errors.push(
      `现在由 ${npcLead} 牵头：leadDecision 必填，actorId 写此人，decision 写此人已经定下的事；此人昏迷或被制住时改写 npcOmissions。`,
    );
  } else if (/[?？]/u.test(leadDecision.decision)) {
    errors.push("leadDecision.decision 必须是已经定下的事，不能是问句。");
  }
  if (!packet.npcStances.some(({ actorId }) => actorId === npcLead)) {
    errors.push(`牵头的 ${npcLead} 必须在 npcStances 里有一个 move，把决定付诸行动。`);
  }
  const handedBack = [leadDecision?.decision ?? "", packet.endWindow].some((text) =>
    WAITS_FOR_PROTAGONIST.test(text),
  );
  if (handedBack) {
    errors.push(
      `现在由 ${npcLead} 牵头，不能停在等别人发话上：写此人已经决定并开始做的事，让主角去接。`,
    );
  }
}

const END_WINDOW_MENU_PATTERNS: readonly RegExp[] = [
  /(?:^|[，,；;])\s*(?:还是|或者|或是)\s*/u,
  /要么[^。！？\n]{1,80}要么/u,
  /你可以[^。！？\n]{1,80}(?:也可以|或者|或是)/u,
  /是[^。！？\n，,]{1,40}还是[^。！？\n]{1,40}[？?]?$/u,
  /(?:^|\n)\s*(?:\d+[.)、]|[-*])\s+/mu,
  /\beither\b[^.?!\n]{1,80}\bor\b/iu,
  /\b(?:choose|decide)\b[^.?!\n]{1,80}\bor\b/iu,
];

/** 这些字段原样显示给玩家，不能出现引擎术语或内部编号。 */
function assertNoInternalJargon(packet: RenderDirectionPacket, errors: string[]): void {
  const shown = [
    ...packet.resolvedChanges.map((text, i) => [`resolvedChanges[${i}]`, text] as const),
    ...(packet.suggestedActions ?? []).map(
      ({ submitText }, i) => [`suggestedActions[${i}].submitText`, submitText] as const,
    ),
  ];
  for (const [path, text] of shown) {
    const term = INTERNAL_JARGON.exec(text)?.[0];
    if (term !== undefined) {
      errors.push(`${path} 会直接显示给玩家，不能出现内部术语「${term}」；改写成剧情里发生的事。`);
    }
  }
}

function assertDeclarativeEndWindow(endWindow: string, errors: string[]): void {
  if (END_WINDOW_MENU_PATTERNS.some((pattern) => pattern.test(endWindow))) {
    errors.push(
      "endWindow 必须是单一局势停点；不得列出选项、二选一或编号菜单。候选行动请只写入 suggestedActions。",
    );
  }
}

function assertExistingPresentActor(
  actorId: ActorId,
  path: string,
  ctx: PacketValidationContext,
  errors: string[],
): void {
  if (!ctx.knownActorIds.has(actorId)) {
    errors.push(`${path} 指向不存在的 actor：${actorId}。`);
    return;
  }
  if (!ctx.presentActorIds.has(actorId)) {
    errors.push(
      `${path} 指向不在场的 actor：${actorId}。远程/投影/通讯请先用 commit_turn 的 scene-presence 事件写进在场名单，再写 stance。`,
    );
  }
}

function formatActorList(actorIds: ReadonlySet<ActorId>): string {
  return actorIds.size === 0 ? "（无）" : [...actorIds].join("、");
}
