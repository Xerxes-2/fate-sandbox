import type { CanonRole } from "../../world-data/canon-roles.ts";

import {
  type CanonPlacement,
  canonRoleName,
  type CanonRoleRelation,
  type CanonTie,
  listedPlacement,
  openCanonThreads,
} from "../core/campaign/canon-role.ts";

const WEIGHT_LABELS: Record<CanonRole["weight"], string> = {
  light: "牵动小",
  medium: "牵动中等",
  heavy: "牵动大",
};

/** 玩家指定了原作人物时，附在开局规则后面的 GM 材料。 */
export function chosenCanonRoleBriefing(placement: CanonPlacement): string {
  const { listed, relation, ties } = placement;
  const open = openCanonThreads(placement);
  const settled = ties.filter(({ fate }) => fate !== "");
  const kept = relation === "play" ? [...(listed?.threads ?? []), ...ties.filter(isOpen)] : [];
  const own = (listed?.threads ?? []).filter(({ follows }) => follows === "self");
  return [
    "## 原作人物的着落（仅供 GM，不得写给玩家）",
    "",
    `人物和关系由引擎写入，\`canonRole\` 里不用填 \`roleId\` 和 \`relation\`。${outcomeRequest(placement, open.length)}`,
    "",
    RELATION_GUIDES[relation](placement),
    ...section(
      "要写结果的事：",
      open.map(
        ({ id, text }) =>
          `- \`${id}\`：${text}${own.some((thread) => thread.id === id) ? "（这件事的答案原本就是本人，必须换一个新答案。）" : ""}`,
      ),
    ),
    ...section(
      "玩家已经定下结果的事，照办，不用再写：",
      settled.map(({ text, fate }) => `- 原作：${text} 这一局：${fate}`),
    ),
    ...section(
      "原作里牵着这个人的事，照旧成立：",
      kept.map(({ text }) => `- ${text}`),
    ),
    ...(relation === "play" ? [] : ["", OUTCOME_RULES]),
    ...(relation === "play" && listed === null ? ["", PLAY_RULES] : []),
  ].join("\n");
}

/** 资料里没有的人物没有现成清单，要 GM 自己查，查到的也由引擎记进账本。 */
function outcomeRequest({ name, listed, ties }: CanonPlacement, open: number): string {
  if (listed !== null) {
    return open === 0 ? "不用传 `outcomes`。" : "`outcomes` 为下面每一条写一个结果。";
  }
  const own = `先用 \`lookup\` 查${name}和相关的人，${ties.length === 0 ? "" : "玩家没列到的重要牵连也"}`;
  return `${open === 0 ? "" : "`outcomes` 为下面每一条写一个结果。"}${own}用 \`outcomes\` 写明：谁会因为什么找上来、什么事因这个人而成立，这一局里怎样；\`threadId\` 自己起。通常三到六件，查不到的不要编成原作设定。`;
}

function isOpen({ fate }: CanonTie): boolean {
  return fate === "";
}

function section(title: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : ["", title, "", ...lines];
}

/** 玩家选了参战身份却没指定位置：让 GM 挑一个牵动最少的。 */
export function openSeatBriefing(roles: readonly CanonRole[]): string {
  return [
    "## 参战位置（仅供 GM，不得写给玩家）",
    "",
    "七个位置在原作里都有人。玩家写明主角就是或顶替了某位原作人物时，照玩家写的办；写明是多出来的第八组、或没有参战时，不传 `canonRole`。其余情况，主角占一个位置，本人还在：挑与玩家的开局表最合得来的，没有线索就挑牵动小的，用 `canonRole`（`relation` 填 `seat`）写进 `initialize_new_game`。",
    "",
    ...roles.flatMap((role) => [
      `- \`${role.id}\` ${canonRoleName(role)}（${WEIGHT_LABELS[role.weight]}）`,
      ...openCanonThreads(listedPlacement(role, "seat")).map(
        ({ id, text }) => `  - \`${id}\`：${text}`,
      ),
    ]),
    "",
    OUTCOME_RULES,
  ].join("\n");
}

const OUTCOME_RULES =
  "每条结果用一两句话写清这一局里是谁、做了什么、接下来会做什么，定了就不再改。可以换人来做、换个方式发生，或者不发生；不发生时写明谁因此改变了打算。结果牵涉到的重要人物，要按结果登记目标和眼下要做的事。";

/** 主角就是本人时没有要换答案的事，只要把照旧成立的记下来。 */
const PLAY_RULES =
  "每件用一两句话写清是谁、因为什么、接下来会做什么。开局之前的事照原作，玩家另写的除外；定了就不再改。";

const RELATION_GUIDES: Record<CanonRoleRelation, (placement: CanonPlacement) => string> = {
  play: ({ name, listed }) =>
    `主角就是${name}。身世、性格和人际关系按当前世界线，玩家另写的以玩家为准；主角本人不知道的事不得让主角知道。${listed?.trueName === undefined ? "" : `\`hiddenTrueName.value\` 填 ${listed.trueName}。`}`,
  replace: ({ name }) =>
    `这个世界没有${name}，主角是活在这个位置上的另一个人。大框架保留：别人为什么会来找主角，照旧成立。细节重写：姓名、性格、彼此经历过什么，以玩家写的为准，没写的按主角这个人来补。`,
  seat: ({ name }) =>
    `${name}是另一个人。主角只拿走参战资格和对应的位置，不继承本人的身世、住处、亲友和恩怨。`,
};
