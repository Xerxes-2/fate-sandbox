import type { CanonRole } from "../../world-data/canon-roles.ts";

import {
  canonRoleName,
  type CanonRoleRelation,
  openCanonThreads,
} from "../core/campaign/canon-role.ts";

const WEIGHT_LABELS: Record<CanonRole["weight"], string> = {
  light: "牵动小",
  medium: "牵动中等",
  heavy: "牵动大",
};

/** 玩家指定了原作人物时，附在开局规则后面的 GM 材料。 */
export function chosenCanonRoleBriefing(role: CanonRole, relation: CanonRoleRelation): string {
  const open = openCanonThreads(role, relation);
  const lines = [
    "## 原作人物的着落（仅供 GM，不得写给玩家）",
    "",
    `\`initialize_new_game\` 要带上 \`canonRole\`：\`roleId\` 填 \`${role.id}\`，\`relation\` 填 \`${relation}\`${open.length === 0 ? "，不填 `outcomes`。" : "，`outcomes` 为下面每一条写一个结果。"}`,
    "",
    RELATION_GUIDES[relation](role),
  ];
  if (open.length > 0) {
    lines.push("", "要写结果的事：", "");
    for (const thread of open) {
      const bound = role.threads.some(({ id, follows }) => id === thread.id && follows === "self");
      lines.push(
        `- \`${thread.id}\`：${thread.text}${bound ? "（这件事的答案原本就是本人，必须换一个新答案。）" : ""}`,
      );
    }
    lines.push("", OUTCOME_RULES);
  } else {
    lines.push("", "原作里牵着这个人的事：", "", ...role.threads.map(({ text }) => `- ${text}`));
  }
  return lines.join("\n");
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
      ...openCanonThreads(role, "seat").map(({ id, text }) => `  - \`${id}\`：${text}`),
    ]),
    "",
    OUTCOME_RULES,
  ].join("\n");
}

const OUTCOME_RULES =
  "每条结果用一两句话写清这一局里是谁、做了什么、接下来会做什么，定了就不再改。可以换人来做、换个方式发生，或者不发生；不发生时写明谁因此改变了打算。结果牵涉到的重要人物，要按结果登记目标和眼下要做的事。";

const RELATION_GUIDES: Record<CanonRoleRelation, (role: CanonRole) => string> = {
  play: (role) =>
    `主角就是${canonRoleName(role)}。身世、性格和人际关系按当前世界线，玩家另写的以玩家为准；主角本人不知道的事不得让主角知道。${role.trueName === undefined ? "" : `\`hiddenTrueName.value\` 填 ${role.trueName}。`}`,
  replace: (role) =>
    `这个世界没有${canonRoleName(role)}，主角是活在这个位置上的另一个人。大框架保留：别人为什么会来找主角，照旧成立。细节重写：姓名、性格、彼此经历过什么，以玩家写的为准，没写的按主角这个人来补。`,
  seat: (role) =>
    `${canonRoleName(role)}是另一个人。主角只拿走参战资格和对应的位置，不继承本人的身世、住处、亲友和恩怨。`,
};
