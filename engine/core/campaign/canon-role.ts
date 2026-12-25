import type { ActorId, State } from "../state/state.ts";

import {
  type CanonRole,
  type CanonThread,
  FSN_CANON_ROLES,
} from "../../../world-data/canon-roles.ts";
import { pushFact } from "../secrets/secret-facts.ts";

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

/** GM 传进来的部分；玩家已经选定人物时只有 `outcomes` 有用。 */
export interface CanonRoleInput {
  roleId?: string;
  relation?: CanonRoleRelation;
  outcomes?: Array<{ threadId: string; outcome: string; markers?: string[] }>;
}

/** 玩家写的一件牵着这个人的事；`fate` 是这一局里怎样，空串表示由 GM 决定。 */
export interface CanonTie {
  text: string;
  fate: string;
}

/** 主角与某位原作人物的关系，以及要逐条落实的事。 */
export interface CanonPlacement {
  /** GM 材料里的称呼；从者带真名。 */
  name: string;
  relation: CanonRoleRelation;
  /** 资料里逐条核对过的人物；玩家另写的人物没有，要靠 GM 自己查。 */
  listed: CanonRole | null;
  ties: readonly CanonTie[];
}

type OpenThread = Pick<CanonThread, "id" | "text">;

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

/** 玩家写的名字对得上资料里的人就用资料；从者写职阶称呼或真名都行。 */
export function matchCanonRole(
  presetId: string,
  stance: string,
  person: string,
): CanonRole | undefined {
  const wanted = plainName(person);
  return canonRolesOf(presetId).find(
    (role) =>
      role.stance === stance &&
      [role.label, role.trueName ?? "", role.trueName?.split("·")[0] ?? ""].some(
        (name) => name !== "" && plainName(name) === wanted,
      ),
  );
}

export function listedPlacement(role: CanonRole, relation: CanonRoleRelation): CanonPlacement {
  return { name: canonRoleName(role), relation, listed: role, ties: [] };
}

/** 必须由 GM 当场定下答案的事。 */
export function openCanonThreads({ relation, listed, ties }: CanonPlacement): OpenThread[] {
  if (relation === "play") {
    return [];
  }
  const displaced = {
    id: DISPLACED_ID,
    text: `本人的去向：${listed?.displaced ?? "没能参战之后，本人在哪、打算做什么。"}`,
  };
  const threads = listed?.threads ?? [];
  return [
    ...(relation === "seat" ? [displaced] : []),
    ...(relation === "seat" ? threads.filter(({ follows }) => follows === "seat") : threads),
    ...ties.flatMap(({ text, fate }, index) => (fate === "" ? [{ id: tieId(index), text }] : [])),
  ];
}

/** 把原作人物的着落写成幕后事实；缺一条都不放行，免得故事链悬空。 */
export function settleCanonRole(
  draft: State,
  playerActorId: ActorId,
  placement: CanonPlacement,
  input: CanonRoleInput["outcomes"] = [],
): void {
  const { listed, relation, name, ties } = placement;
  const isServant = draft.public.actors[playerActorId]?.servantForm != null;
  if (listed !== null && isServant !== (listed.stance === "servant")) {
    throw new Error(
      `${listed.label} 是${listed.stance === "servant" ? "从者" : "御主"}，与主角的身份不符。`,
    );
  }
  const outcomes = new Map(input.map(({ threadId, outcome }) => [threadId, outcome]));
  const markers = new Map(input.map((entry) => [entry.threadId, entry.markers ?? []]));
  const open = openCanonThreads(placement);
  const extra = extraOutcomes(placement, open, outcomes);
  const missing = open.filter((thread) => !outcomes.has(thread.id));
  if (missing.length > 0) {
    throw new Error(
      [
        "canonRole.outcomes 还缺这些事的着落，请逐条写明在这一局里怎样成立：",
        ...missing.map((thread) => `- ${thread.id}：${thread.text}`),
      ].join("\n"),
    );
  }
  if (listed === null && ties.length === 0 && extra.length === 0) {
    throw new Error(
      `玩家没写牵着${name}的事。先用 lookup 查清谁会因为什么找上来，再在 canonRole.outcomes 里逐条写明这一局里怎样，threadId 自己起。`,
    );
  }

  const facts = [
    { id: "canon-role", text: describeRelation(name, relation) },
    ...[...open, ...extra].map((thread) => ({
      id: `canon-role-${thread.id}`,
      text: outcomes.get(thread.id) ?? thread.text,
      markers: markers.get(thread.id) ?? [],
    })),
    ...keptThreads(listed, relation).map((thread) => ({
      id: `canon-role-${thread.id}`,
      text: `${name}照旧：${thread.text}`,
    })),
    ...ties.flatMap(({ text, fate }, index) => {
      const id = `canon-role-${tieId(index)}`;
      if (fate !== "") {
        return [{ id, text: `原作：${text} 这一局：${fate}` }];
      }
      return relation === "play" ? [{ id, text: `${name}照旧：${text}` }] : [];
    }),
  ];
  for (const fact of facts) {
    pushFact(draft, fact);
  }
}

/** GM 材料里的称呼；从者带真名。 */
export function canonRoleName(role: CanonRole): string {
  return role.trueName === undefined ? role.label : `${role.label}（${role.trueName}）`;
}

export function tieId(index: number): string {
  return `tie-${index + 1}`;
}

/** 玩家另写的人物没有现成清单，GM 可以补；有清单的多写就是写错了编号。 */
function extraOutcomes(
  { listed, ties }: CanonPlacement,
  open: readonly OpenThread[],
  outcomes: ReadonlyMap<string, string>,
): OpenThread[] {
  const extra = [...outcomes.keys()].filter((id) => !open.some((thread) => thread.id === id));
  const reserved = new Set([DISPLACED_ID, ...ties.map((_tie, index) => tieId(index))]);
  const unknown = listed === null ? extra.filter((id) => reserved.has(id)) : extra;
  if (unknown.length > 0) {
    throw new Error(
      `canonRole.outcomes 里有对不上的 threadId：${unknown.join("、")}。可用：${open.map(({ id }) => id).join(" / ") || "无"}`,
    );
  }
  return extra.map((id) => ({ id, text: "" }));
}

function describeRelation(name: string, relation: CanonRoleRelation): string {
  const descriptions: Record<CanonRoleRelation, string> = {
    play: `主角就是${name}。`,
    replace: `主角顶替了${name}：这个世界没有${name}，不得让本人登场，也不得让别人提起。原作里冲着本人来的人，现在冲着主角来。`,
    seat: `主角占了${name}的参战位置，但主角是另一个人，本人的身世和关系都不归主角。`,
  };
  return descriptions[relation];
}

/** 不需要重新决定、照原作成立的事。从者没有现界时，没有可以照旧的事。 */
function keptThreads(role: CanonRole | null, relation: CanonRoleRelation): readonly CanonThread[] {
  if (role === null) {
    return [];
  }
  if (relation === "play") {
    return role.threads;
  }
  return relation === "seat" && role.stance === "master"
    ? role.threads.filter((thread) => thread.follows !== "seat")
    : [];
}

function plainName(name: string): string {
  return name.replaceAll(/[\s·・=＝]/gu, "").toLowerCase();
}
