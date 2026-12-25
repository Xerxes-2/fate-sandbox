import type { TimelineId } from "../engine/core/state/state-enum-schemas.ts";

const NO_GRAIL_WAR = [
  "没有令咒、从者、七骑规则；不要把圣杯战争结构带入。",
  "战斗的对手是死徒、鬼种、魔术师或怪异，不是从者之间的阶位对决。",
] as const;

/**
 * 一条世界线整局都有效的规矩。每次结算和每次后台导演都会读到，只写会一直成立的事；
 * 只在开局那一轮有用的写进 `campaign-presets.ts` 的 `openingNotes`。含剧透，不得发给玩家或渲染器。
 */
const WORLD_RULES: Partial<Record<TimelineId, readonly string[]>> = {
  fsf: ["主角或其他人占了原作人物的位置时，不要让原作的行动覆盖过来；后续原作事件不会自动发生。"],
  extra: [
    "这是 Moon Cell 的月之圣杯战争，不套用冬木的七骑规则。",
    "不要混入 Fate/EXTRA CCC、FGO SE.RA.PH 或 EXTELLA 的后续设定。",
  ],
  "extra-ccc": [
    "这是月之裏側、旧校舍与樱之迷宫的异常事态，不是普通的 128 人淘汰赛。",
    "不要混入 CCC FoxTail、FGO SE.RA.PH、EXTELLA 或后续的 Sakura Five 设定。",
    "情念主题必须服务隐私、记忆、欲望、控制和选择的代价，不要写成无意义卖肉。",
  ],
  "case-files": NO_GRAIL_WAR,
  "tsukihime-2000": NO_GRAIL_WAR,
  "tsukihime-2021": NO_GRAIL_WAR,
  "kara-no-kyoukai": NO_GRAIL_WAR,
  mahoyo: NO_GRAIL_WAR,
  prototype: [
    "东京圣杯战争是八骑体制，不要套用冬木的七骑结构。",
    "第一次（1991 年，蒼銀）和第二次（199X 年）的年代与参战者不同，以本局这一场为准。",
    "不要默认「兽」必然觉醒，或爱歌必然以特定形态回归。",
    "不要把 FSN、FZ 的人物关系搬过来。",
  ],
  "samurai-remnant": [
    "江户「盈月之仪」不是冬木圣杯战争的照搬；仪式基盘、参赛规则、游离从者都有差异。",
    "术式、魔术基盘与物资获取应符合 1651 年江户的时代感，不要搬入现代体系。",
    "货币单位是「文」，经济规模与现代日圆不可直接换算。",
  ],
  redline: [
    "1945 年帝都战时环境：空袭、物资统制、灯火管制是常态，不是背景装饰。",
    "军部介入改变了御主招募与从者运用方式，不要套用冬木式私人决斗。",
    "赤城奏丈的穿越机制不应被玩家自由复用。",
  ],
  "prisma-illya": [
    "没有正式的圣杯战争；核心机制是职阶卡回收与魔法少女变身。",
    "以轻松日常为基底，严肃度逐步上升。",
    "不要过早揭示美游身世或平行世界真相。",
  ],
  "carnival-phantasm": [
    "纯喜剧：没有严肃的战斗与经济规则，不得产生真正的角色死亡或不可逆伤害。",
    "跨作品角色可以自由互动，不需要世界观逻辑解释。",
  ],
  labyrinth: [
    "迷宫是封闭空间，不要写成开放世界；找到出口是剧情目标。",
    "从者宝具受迷宫环境和魔力限制，不能无限制使用。",
    "资源管理（魔力、食物、治疗）是核心压力源。",
  ],
};

export function worldRules(timeline: TimelineId): readonly string[] {
  return WORLD_RULES[timeline] ?? [];
}
