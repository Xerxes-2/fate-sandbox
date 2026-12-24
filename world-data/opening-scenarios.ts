import type { ChoiceField, RoleKind } from "../engine/core/campaign/opening-fields.ts";
import type { CampaignPresetId } from "./campaign-presets.ts";

/** 玩家能选的一种身份；`kind` 决定表单还要填哪些部分。 */
export interface OpeningRoleOption {
  id: string;
  label: string;
  kind: RoleKind;
  /** 玩家没写姓名时主角就叫这个；没有时由 GM 起名。 */
  defaultName?: string;
}

/** 只有这个剧本才有的选项。 */
export type ScenarioField = ChoiceField & {
  id: string;
  /** 只对这些身份有意义；缺省时对所有身份都有。 */
  kinds?: readonly RoleKind[];
};

export interface OpeningScenario {
  /** 第一项是默认身份。 */
  roles: readonly [OpeningRoleOption, ...OpeningRoleOption[]];
  fields: readonly ScenarioField[];
}

const LOCAL: OpeningRoleOption = { id: "local", label: "本地人", kind: "ordinary" };
const TRAVELLER: OpeningRoleOption = { id: "traveller", label: "穿越者", kind: "ordinary" };
const MAGUS: OpeningRoleOption = { id: "magus", label: "魔术师", kind: "magus" };
const MASTER: OpeningRoleOption = { id: "master", label: "御主", kind: "master" };
const SERVANT: OpeningRoleOption = { id: "servant", label: "从者", kind: "servant" };
const GIFTED: OpeningRoleOption = { id: "gifted", label: "异能者", kind: "gifted" };
const VAMPIRE: OpeningRoleOption = { id: "vampire", label: "死徒", kind: "gifted" };
const EXECUTOR: OpeningRoleOption = { id: "executor", label: "教会代行者", kind: "gifted" };

const GRAIL_WAR_ROLES = [LOCAL, MAGUS, MASTER, SERVANT, TRAVELLER] as const;
const COMBATANTS = ["master", "servant"] as const satisfies readonly RoleKind[];

const MEMORY: ScenarioField = {
  id: "memory",
  type: "choice",
  label: "主角的记忆",
  audience: "gm",
  options: { intact: "完整", partial: "缺了一部分", lost: "只剩名字" },
};

/** SE.RA.PH 里没有误入的普通人：不是参赛者，就是学园 NPC。 */
const SERAPH_ROLES: OpeningScenario["roles"] = [
  { ...MASTER, defaultName: "岸波白野" },
  SERVANT,
  { id: "npc", label: "学园 NPC", kind: "ordinary" },
  TRAVELLER,
];

/** 按 preset 声明，新增 preset 时漏写会编译失败。 */
export const OPENING_SCENARIOS: Readonly<Record<CampaignPresetId, OpeningScenario>> = {
  fsn_2004_fuyuki: {
    roles: GRAIL_WAR_ROLES,
    fields: [
      {
        id: "route",
        type: "choice",
        label: "以哪条路线的事实为准",
        audience: "gm",
        options: { fate: "Fate", ubw: "Unlimited Blade Works", hf: "Heaven's Feel" },
      },
    ],
  },
  fsf_2008_snowfield: {
    roles: GRAIL_WAR_ROLES,
    fields: [
      {
        id: "war",
        type: "choice",
        label: "参加的是哪一场",
        audience: "gm",
        kinds: COMBATANTS,
        options: { false: "虚假的圣杯战争", true: "真正的圣杯战争" },
      },
    ],
  },
  extra_2032_seraph: {
    roles: SERAPH_ROLES,
    fields: [
      {
        id: "stage",
        type: "choice",
        label: "从哪里开始",
        // 写正文的模型知道这是预选，就会替主角说破。
        audience: "gm",
        options: {
          prelim: "预选",
          "round-1": "第一轮",
          "round-2": "第二轮",
          "round-3": "第三轮",
          "round-4": "第四轮",
          "round-5": "第五轮",
          "round-6": "第六轮",
          "round-7": "第七轮",
        },
        hint: "不选就从预选开始，和原作一样：从四天期限的最后一天写起，先是普通的学园生活；看破之后，在人偶战败的那一刻召唤从者、得到令咒。",
      },
      {
        ...MEMORY,
        label: "通过预选后的记忆",
        kinds: ["master"],
        hint: "预选期间，所有御主都想不起自己是来参赛的。通过之后别人会恢复，原作主角没能恢复。",
      },
    ],
  },
  extra_ccc_2032_far_side: {
    roles: SERAPH_ROLES,
    fields: [
      {
        id: "stage",
        type: "choice",
        label: "从哪里开始",
        audience: "gm",
        options: {
          before: "异变之前的学园",
          awakening: "在旧校舍醒来",
          labyrinth: "第一次进入樱之迷宫",
        },
        hint: "不选就从异变之前开始，和原作一样：先在保健室救下樱，再被黑影吞没，然后在旧校舍醒来。",
      },
      {
        ...MEMORY,
        label: "在旧校舍醒来后的记忆",
        hint: "原作主角醒来时又丢了一部分记忆。",
      },
    ],
  },
  fz_1994_fuyuki: { roles: GRAIL_WAR_ROLES, fields: [] },
  ha_2004_fuyuki: {
    roles: GRAIL_WAR_ROLES,
    fields: [
      {
        id: "loop",
        type: "choice",
        label: "主角察觉到日子在重复吗",
        audience: "gm",
        options: { unaware: "没有察觉", uneasy: "隐约觉得不对", aware: "记得之前的日子" },
      },
    ],
  },
  apocrypha_2004_trifas: {
    roles: [
      LOCAL,
      MAGUS,
      MASTER,
      SERVANT,
      { id: "homunculus", label: "人造人", kind: "gifted" },
      TRAVELLER,
    ],
    fields: [
      {
        id: "faction",
        type: "choice",
        label: "阵营",
        audience: "public",
        options: { black: "黑方", red: "红方", neither: "不属于任何一方" },
      },
    ],
  },
  case_files_2003_london: {
    roles: [
      { id: "student", label: "时钟塔学生", kind: "magus" },
      { ...MAGUS, label: "外来的魔术师" },
      { ...LOCAL, label: "普通人" },
      TRAVELLER,
    ],
    fields: [
      {
        id: "classroom",
        type: "choice",
        label: "与二世教室的关系",
        audience: "public",
        options: {
          member: "教室的学生",
          client: "来求助或委托",
          rival: "其他派阀的人",
          none: "没有往来",
        },
      },
      {
        id: "case",
        type: "choice",
        label: "想碰上的案件",
        audience: "public",
        options: {
          inheritance: "遗产继承",
          sealing: "封印指定",
          runaway: "家系秘术失控",
          relic: "古代礼装觉醒",
        },
      },
    ],
  },
  tsukihime_2000_misaki: {
    roles: [LOCAL, { ...GIFTED, label: "异能者或混血" }, VAMPIRE, EXECUTOR, MAGUS, TRAVELLER],
    fields: [
      {
        id: "route",
        type: "choice",
        label: "以哪条路线的事实为准",
        audience: "gm",
        options: {
          arcueid: "爱尔奎特",
          ciel: "希耶尔",
          akiha: "秋叶",
          hisui: "翡翠",
          kohaku: "琥珀",
        },
      },
    ],
  },
  tsukihime_2021_souya: {
    roles: [LOCAL, { ...GIFTED, label: "异能者或混血" }, VAMPIRE, EXECUTOR, MAGUS, TRAVELLER],
    fields: [
      {
        id: "route",
        type: "choice",
        label: "以哪条路线的事实为准",
        audience: "gm",
        options: { arcueid: "爱尔奎特", ciel: "希耶尔" },
      },
    ],
  },
  knk_1998_mifune: {
    roles: [LOCAL, GIFTED, MAGUS, TRAVELLER],
    fields: [
      {
        id: "garan",
        type: "choice",
        label: "与伽蓝之堂的关系",
        audience: "public",
        options: {
          client: "委托人",
          staff: "在那里做事",
          involved: "卷进了他们查的事",
          none: "没有往来",
        },
      },
    ],
  },
  mahoyo_1989_misaki: {
    roles: [LOCAL, MAGUS, TRAVELLER],
    fields: [
      {
        id: "mansion",
        type: "choice",
        label: "与山上洋馆的关系",
        audience: "public",
        options: {
          resident: "住在洋馆里",
          schoolmate: "同校学生",
          intruder: "冲着灵脉来的外人",
          none: "没有往来",
        },
      },
    ],
  },
  prototype_fragments_1991_tokyo: { roles: GRAIL_WAR_ROLES, fields: [] },
  prototype_199x_tokyo: { roles: GRAIL_WAR_ROLES, fields: [] },
  samurai_1651_edo: {
    roles: [LOCAL, { ...MAGUS, label: "术者" }, MASTER, SERVANT, TRAVELLER],
    fields: [
      {
        id: "estate",
        type: "choice",
        label: "在江户的身份",
        audience: "public",
        kinds: ["ordinary", "magus", "master"],
        options: {
          samurai: "武士",
          ronin: "浪人",
          townsfolk: "町人",
          clergy: "僧侣或神官",
          yoshiwara: "吉原的人",
        },
      },
    ],
  },
  redline_1945_teito: {
    roles: GRAIL_WAR_ROLES,
    fields: [
      {
        id: "army",
        type: "choice",
        label: "与军部的关系",
        audience: "gm",
        options: { inside: "军部的人", outside: "没有关系", hunted: "正被军部追查" },
      },
    ],
  },
  prisma_2004_fuyuki: {
    roles: [LOCAL, { id: "kaleido", label: "魔法少女", kind: "kaleido" }, MAGUS, TRAVELLER],
    fields: [],
  },
  carnival_phantasm: {
    roles: [{ ...LOCAL, label: "普通人" }, MASTER, SERVANT, MAGUS, GIFTED, TRAVELLER],
    fields: [],
  },
  labyrinth_fuyuki_grail: {
    roles: [
      { id: "explorer", label: "迷宫探索者", kind: "magus" },
      { ...MASTER, label: "Saber 的御主" },
      SERVANT,
      TRAVELLER,
    ],
    fields: [],
  },
  custom_worldline: {
    roles: [LOCAL, MAGUS, MASTER, SERVANT, GIFTED, VAMPIRE, EXECUTOR, TRAVELLER],
    fields: [
      {
        id: "war",
        type: "choice",
        label: "圣杯战争",
        audience: "public",
        options: { none: "没有", seven: "七骑", other: "其他规模" },
      },
    ],
  },
};
