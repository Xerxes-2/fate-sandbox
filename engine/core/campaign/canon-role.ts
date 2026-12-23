import type { ActorId, State } from "../state/state.ts";

import {
  type CanonRole,
  type CanonThread,
  FSN_CANON_ROLES,
} from "../../../world-data/canon-roles.ts";

export const CANON_ROLE_RELATIONS = ["play", "replace", "seat"] as const;
export type CanonRoleRelation = (typeof CANON_ROLE_RELATIONS)[number];

/** 玩家选择的三种关系在表单和材料里的说法。 */
export const CANON_ROLE_RELATION_LABELS: Record<CanonRoleRelation, string> = {
  play: "就是这个人",
  replace: "代替这个人",
  seat: "只占这个人的参战位置",
};

/** “只占位置”时，本人去向那一条的编号。 */
const DISPLACED_ID = "displaced";

export interface CanonRoleInput {
  roleId: string;
  relation: CanonRoleRelation;
  outcomes?: Array<{ threadId: string; outcome: string }>;
}

export function canonRolesOf(presetId: string): readonly CanonRole[] {
  return presetId === "fsn_2004_fuyuki" ? FSN_CANON_ROLES : [];
}

export function findCanonRole(presetId: string, roleId: string): CanonRole {
  const roles = canonRolesOf(presetId);
  const role = roles.find((candidate) => candidate.id === roleId);
  if (role === undefined) {
    throw new Error(
      `世界线 ${presetId} 没有原作人物 ${roleId}。可用：${roles.map(({ id }) => id).join(" / ") || "无"}`,
    );
  }
  return role;
}

/** 换人之后必须由 GM 当场定下新答案的事。 */
export function openCanonThreads(
  role: CanonRole,
  relation: CanonRoleRelation,
): Array<Pick<CanonThread, "id" | "text">> {
  if (relation === "play") {
    return [];
  }
  return relation === "replace"
    ? [...role.threads]
    : [
        { id: DISPLACED_ID, text: `本人的去向：${role.displaced}` },
        ...role.threads.filter((thread) => thread.follows === "seat"),
      ];
}

/** 把原作人物的着落写成幕后事实；缺一条都不放行，免得故事链悬空。 */
export function settleCanonRole(
  draft: State,
  presetId: string,
  playerActorId: ActorId,
  input: CanonRoleInput,
): void {
  const role = findCanonRole(presetId, input.roleId);
  const isServant = draft.public.actors[playerActorId]?.servantForm != null;
  if (isServant !== (role.stance === "servant")) {
    throw new Error(
      `${role.label} 是${role.stance === "servant" ? "从者" : "御主"}，与主角的立场不符。`,
    );
  }
  const outcomes = new Map(
    (input.outcomes ?? []).map(({ threadId, outcome }) => [threadId, outcome]),
  );
  const open = openCanonThreads(role, input.relation);
  const unknown = [...outcomes.keys()].filter((id) => !open.some((thread) => thread.id === id));
  if (unknown.length > 0) {
    throw new Error(
      `canonRole.outcomes 里有对不上的 threadId：${unknown.join("、")}。可用：${open.map(({ id }) => id).join(" / ") || "无"}`,
    );
  }
  const missing = open.filter((thread) => !outcomes.has(thread.id));
  if (missing.length > 0) {
    throw new Error(
      [
        "canonRole.outcomes 还缺这些事的着落，请逐条写明在这一局里怎样成立：",
        ...missing.map((thread) => `- ${thread.id}：${thread.text}`),
      ].join("\n"),
    );
  }

  const facts = [
    { id: "canon-role", text: describeRelation(role, input.relation) },
    ...open.map((thread) => ({
      id: `canon-role-${thread.id}`,
      text: outcomes.get(thread.id) ?? thread.text,
    })),
    ...keptThreads(role, input.relation).map((thread) => ({
      id: `canon-role-${thread.id}`,
      text: `${canonRoleName(role)}照旧：${thread.text}`,
    })),
  ];
  draft.secrets.campaignSecrets.push(
    ...facts.map((fact) => ({
      ...fact,
      relatedActorIds: [playerActorId],
      revealState: "hidden" as const,
    })),
  );
}

/** GM 材料里的称呼；从者带真名。 */
export function canonRoleName(role: CanonRole): string {
  return role.trueName === undefined ? role.label : `${role.label}（${role.trueName}）`;
}

function describeRelation(role: CanonRole, relation: CanonRoleRelation): string {
  const name = canonRoleName(role);
  const descriptions: Record<CanonRoleRelation, string> = {
    play: `主角就是${name}。`,
    replace: `主角顶替了${name}：这个世界没有${name}，不得让本人登场，也不得让别人提起。原作里冲着本人来的人，现在冲着主角来。`,
    seat: `主角占了${name}的参战位置，但主角是另一个人，本人的身世和关系都不归主角。`,
  };
  return descriptions[relation];
}

/** 不需要重新决定、照原作成立的事。从者没有现界时，没有可以照旧的事。 */
function keptThreads(role: CanonRole, relation: CanonRoleRelation): readonly CanonThread[] {
  if (relation === "play") {
    return role.threads;
  }
  return relation === "seat" && role.stance === "master"
    ? role.threads.filter((thread) => thread.follows !== "seat")
    : [];
}
