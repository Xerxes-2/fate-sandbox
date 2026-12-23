import type { ProtagonistGender } from "../engine/core/actor/protagonist-gender.ts";

/** 牵着这个人的一条线：谁因为什么找上来，或这个位置靠什么成立。 */
export interface CanonThread {
  id: string;
  /**
   * `person`：跟着这个人的身世和关系走；`seat`：跟着参战位置走；
   * `self`：答案就是本人，换了人无法照搬。
   */
  follows: "person" | "seat" | "self";
  text: string;
}

export interface CanonRole {
  id: string;
  /** 玩家会看到的称呼；从者只写职阶，不写真名。 */
  label: string;
  stance: "master" | "servant";
  gender: ProtagonistGender;
  /** 只有从者有。只进入 GM 材料。 */
  trueName?: string;
  /** 位置被别人占走时，本人原本的处境与动向。 */
  displaced: string;
  /** 顶替这个位置对其他人的牵动程度。 */
  weight: "light" | "medium" | "heavy";
  threads: readonly CanonThread[];
}

/** 第五次冬木圣杯战争的参战位置。 */
export const FSN_CANON_ROLES: readonly CanonRole[] = [
  {
    id: "shirou-emiya",
    label: "卫宫士郎",
    stance: "master",
    gender: "男",
    displaced:
      "仍住在卫宫宅，照常上学、打工、修东西；体内仍有剑鞘，伊莉雅仍会找他。没有从者，但见到有人受害就会插手。",
    weight: "heavy",
    threads: [
      {
        id: "saber",
        follows: "seat",
        text: "Saber 是凭他体内的剑鞘 Avalon 被召来的。换了御主，要说明召来的是谁、凭什么缘分；来的不是她，就说明她这一局在不在。",
      },
      {
        id: "first-night",
        follows: "seat",
        text: "他撞见从者交手，被 Lancer 灭口，由凛救回，再次遇袭时才召出从者。要说明这个位置怎样被卷进战争、怎样得到从者。",
      },
      {
        id: "kiritsugu",
        follows: "person",
        text: "十年前的大火里被卫宫切嗣救出并收养，切嗣几年后去世；言峰绮礼因此留意他。",
      },
      { id: "scabbard", follows: "person", text: "切嗣为救他，把剑鞘 Avalon 埋进了他体内。" },
      {
        id: "illya",
        follows: "person",
        text: "伊莉雅是切嗣的亲生女儿，认定养子夺走了父亲，来冬木既为圣杯，也为找他。",
      },
      {
        id: "sakura",
        follows: "person",
        text: "间桐樱常来家里帮忙做饭，把这里当成唯一能喘气的地方；藤村大河像家人一样出入。",
      },
      {
        id: "archer",
        follows: "self",
        text: "凛的 Archer 就是未来的他，想借这场战争抹掉过去的自己。",
      },
    ],
  },
  {
    id: "rin-tohsaka",
    label: "远坂凛",
    stance: "master",
    gender: "女",
    displaced:
      "仍是远坂家当主和冬木的管理者，有魔术刻印和宝石；没能得到从者，会追查是谁占了名额，并设法重新参战。",
    weight: "heavy",
    threads: [
      {
        id: "archer",
        follows: "seat",
        text: "Archer 与远坂家传的红宝石吊坠有缘。换了御主，要说明召来的是谁、凭什么缘分；来的不是他，就说明他这一局在不在。",
      },
      {
        id: "steward",
        follows: "person",
        text: "远坂家是御三家之一，管理冬木的灵脉；外来魔术师和教会都要与当主打交道。",
      },
      {
        id: "kotomine",
        follows: "person",
        text: "父亲远坂时臣死于上一次战争，言峰绮礼是师兄兼监护人，也正是杀死时臣的人；本人不知情。",
      },
      {
        id: "sakura",
        follows: "person",
        text: "间桐樱是被送去间桐家的亲妹妹，两人在学校里装作不熟。",
      },
      {
        id: "shirou",
        follows: "person",
        text: "卫宫士郎被 Lancer 刺穿心脏时，是她用父亲留下的宝石救活的，两人因此结盟或对立。",
      },
    ],
  },
  {
    id: "shinji-matou",
    label: "间桐慎二",
    stance: "master",
    gender: "男",
    displaced:
      "仍是间桐家长子，没有魔术回路，也没拿到伪臣之书；自尊受挫，会想办法证明自己也配参战。",
    weight: "light",
    threads: [
      {
        id: "rider",
        follows: "seat",
        text: "Rider 实际由间桐樱召唤，他靠伪臣之书代行御主权。要说明新御主怎样从樱那里得到 Rider，或另有从者时 Rider 归谁。",
      },
      {
        id: "school-barrier",
        follows: "seat",
        text: "为了补足魔力，学校里布下了会吸取全校师生生命的结界。要说明这件事由谁做、做不做。",
      },
      {
        id: "sakura",
        follows: "person",
        text: "妹妹樱才是间桐选中的继承人，他嫉妒她，也把气撒在她身上。",
      },
      { id: "shirou", follows: "person", text: "与卫宫士郎曾是弓道部的朋友，如今处处较劲。" },
      { id: "zouken", follows: "person", text: "祖父间桐脏砚看不起他，只当他是可用可弃的棋子。" },
    ],
  },
  {
    id: "sakura-matou",
    label: "间桐樱",
    stance: "master",
    gender: "女",
    displaced: "仍在间桐家受脏砚控制，仍常去卫宫家；没有召出从者，脏砚会另想办法用她。",
    weight: "heavy",
    threads: [
      {
        id: "rider",
        follows: "seat",
        text: "Rider 由她召唤，和她境遇相近，真心护着她，表面上却听慎二使唤。要说明新御主与 Rider 或别的从者怎样结缘。",
      },
      {
        id: "zouken",
        follows: "person",
        text: "从小被过继到间桐家，长年承受虫魔术改造，受脏砚控制。",
      },
      { id: "rin", follows: "person", text: "远坂凛是亲姐姐，两人都不说破。" },
      {
        id: "shirou",
        follows: "person",
        text: "喜欢卫宫士郎，常去他家做饭，最怕他知道间桐家的事。",
      },
      {
        id: "shadow",
        follows: "self",
        text: "体内埋着上次圣杯的碎片，是脏砚备下的另一个圣杯；一旦失控就会出现吞噬从者的黑影。",
      },
    ],
  },
  {
    id: "illyasviel-von-einzbern",
    label: "伊莉雅丝菲尔",
    stance: "master",
    gender: "女",
    displaced:
      "仍是爱因兹贝伦造出的小圣杯，仍带着塞拉和莉兹来到冬木郊外的城堡；没有 Berserker，但仍要找切嗣的养子。",
    weight: "heavy",
    threads: [
      {
        id: "berserker",
        follows: "seat",
        text: "爱因兹贝伦在雪国提前召出 Berserker，经过残酷的磨合才让两者彼此信任。要说明新御主凭什么带得动这样的从者。",
      },
      {
        id: "einzbern",
        follows: "person",
        text: "背着爱因兹贝伦夺取圣杯的使命，本家不容失败；塞拉和莉兹随行照料。",
      },
      {
        id: "shirou",
        follows: "person",
        text: "父亲切嗣一去不回，她被告知是父亲背叛；切嗣的养子卫宫士郎就在冬木。",
      },
      {
        id: "lesser-grail",
        follows: "self",
        text: "她自己就是小圣杯，战败从者的灵魂会收进她体内，人性会随之流失。",
      },
    ],
  },
  {
    id: "souichirou-kuzuki",
    label: "葛木宗一郎",
    stance: "master",
    gender: "男",
    displaced: "仍在穗群原教书，寄住柳洞寺；没有遇见 Caster，对战争一无所知。",
    weight: "light",
    threads: [
      {
        id: "caster",
        follows: "seat",
        text: "Caster 杀了原来的御主，濒临消失时被他捡到。要说明新御主怎样遇见 Caster，以及 Caster 图什么。",
      },
      {
        id: "ryudou",
        follows: "seat",
        text: "柳洞寺是 Caster 的阵地，她从全城收集魔力，又违规召出 Assassin 守山门。要说明据点在哪、守门的是谁。",
      },
      {
        id: "teacher",
        follows: "person",
        text: "穗群原的老师，凛和士郎都是他的学生；寄住柳洞寺，与柳洞一成一家熟识。",
      },
      {
        id: "assassin-past",
        follows: "person",
        text: "从小被当作杀人工具培养，完成任务后便没有了目的。",
      },
    ],
  },
  {
    id: "bazett-fraga-mcremitz",
    label: "巴泽特",
    stance: "master",
    gender: "女",
    displaced: "仍受魔术协会派遣来到冬木，但没有召出 Lancer；仍信任言峰绮礼，会以执行者身份行动。",
    weight: "light",
    threads: [
      {
        id: "lancer",
        follows: "seat",
        text: "她召出 Lancer 后遭言峰绮礼偷袭，令咒和从者一并被夺，Lancer 从此替言峰侦察各组。要说明这次偷袭还发不发生、Lancer 现在听谁的。",
      },
      {
        id: "association",
        follows: "person",
        text: "魔术协会派来的封印指定执行者，协会等着她的报告。",
      },
      { id: "kotomine", follows: "person", text: "与言峰绮礼共过事，对他抱有好感和信任。" },
    ],
  },
  {
    id: "fifth-saber",
    label: "第五次的 Saber",
    stance: "servant",
    gender: "女",
    trueName: "阿尔托莉雅·潘德拉贡",
    displaced: "这一局没有现界；剑鞘 Avalon 仍在卫宫士郎体内。",
    weight: "heavy",
    threads: [
      {
        id: "shirou",
        follows: "seat",
        text: "由卫宫士郎在遇袭时召出，契约不完整，供魔不足。要说明这位从者凭什么缘分应召、契约状况如何。",
      },
      {
        id: "scabbard",
        follows: "person",
        text: "失落的剑鞘就在御主体内，两人靠近时能治愈御主的伤。",
      },
      {
        id: "fourth-war",
        follows: "person",
        text: "上一次战争里是卫宫切嗣的从者，最后被令咒强迫毁掉圣杯；她不知道切嗣的理由。",
      },
      {
        id: "gilgamesh",
        follows: "person",
        text: "吉尔伽美什从上次战争留存至今，仍执意要得到她。",
      },
      {
        id: "wish",
        follows: "self",
        text: "她还没有真正死去，想用圣杯重选不列颠之王，抹去自己的统治。",
      },
    ],
  },
  {
    id: "fifth-archer",
    label: "第五次的 Archer",
    stance: "servant",
    gender: "男",
    trueName: "英灵卫宫",
    displaced: "这一局没有现界；卫宫士郎仍有可能走上成为他的那条路。",
    weight: "heavy",
    threads: [
      {
        id: "rin",
        follows: "seat",
        text: "由远坂凛召出，召唤出了差错，落在她家客厅。要说明这位从者凭什么缘分应召、怎样与凛磨合。",
      },
      {
        id: "pendant",
        follows: "person",
        text: "一直带着凛救人用的那枚红宝石吊坠，早就认识凛。",
      },
      {
        id: "saber",
        follows: "person",
        text: "生前与 Saber 并肩作战过，认得她，却装作不认识。",
      },
      {
        id: "shirou",
        follows: "self",
        text: "他是未来的卫宫士郎，厌倦了守护者的职责，想亲手杀死过去的自己。",
      },
    ],
  },
  {
    id: "fifth-lancer",
    label: "第五次的 Lancer",
    stance: "servant",
    gender: "男",
    trueName: "库·丘林",
    displaced: "这一局没有现界；替言峰绮礼四处侦察的变成了占住位置的人。",
    weight: "medium",
    threads: [
      {
        id: "kotomine",
        follows: "seat",
        text: "御主巴泽特遭言峰绮礼偷袭，契约被夺；言峰命他先与每一组交手一次，不许取胜。要说明这位从者现在听谁的、接了什么命令。",
      },
      {
        id: "first-night",
        follows: "seat",
        text: "在学校与 Archer 交手时被卫宫士郎撞见，奉命灭口。要说明这件事由谁做、做不做。",
      },
      {
        id: "bazett",
        follows: "person",
        text: "巴泽特自幼仰慕他的传说，他对没能保护好她耿耿于怀。",
      },
    ],
  },
  {
    id: "fifth-rider",
    label: "第五次的 Rider",
    stance: "servant",
    gender: "女",
    trueName: "美杜莎",
    displaced: "这一局没有现界；间桐樱身边少了唯一真心护着她的人。",
    weight: "medium",
    threads: [
      {
        id: "sakura",
        follows: "seat",
        text: "由间桐樱召出，却被伪臣之书交给慎二使唤。要说明这位从者听谁的、怎样看待这两个人。",
      },
      {
        id: "school-barrier",
        follows: "seat",
        text: "奉慎二之命在学校布下吸取生命的结界。要说明这件事由谁做、做不做。",
      },
      {
        id: "kinship",
        follows: "person",
        text: "从樱身上看见自己终将变成怪物的命运，因此暗中只护着她。",
      },
    ],
  },
  {
    id: "fifth-caster",
    label: "第五次的 Caster",
    stance: "servant",
    gender: "女",
    trueName: "美狄亚",
    displaced: "这一局没有现界；柳洞寺没有魔女的阵地，葛木宗一郎仍过着教师的日子。",
    weight: "light",
    threads: [
      {
        id: "kuzuki",
        follows: "seat",
        text: "杀掉原来的御主后濒临消失，被葛木宗一郎收留。要说明这位从者怎样活下来、现在的御主是谁。",
      },
      {
        id: "ryudou",
        follows: "seat",
        text: "占据柳洞寺，从全城收集魔力，又违规召出 Assassin 守山门。要说明据点在哪、Assassin 从何而来。",
      },
      {
        id: "home",
        follows: "person",
        text: "一生被神和男人摆布，背着叛徒魔女的恶名，真正想要的是回到故乡。",
      },
    ],
  },
  {
    id: "fifth-assassin",
    label: "第五次的 Assassin",
    stance: "servant",
    gender: "男",
    trueName: "佐佐木小次郎",
    displaced: "这一局没有现界；柳洞寺山门无人把守。",
    weight: "light",
    threads: [
      {
        id: "gate",
        follows: "seat",
        text: "由 Caster 违规召出，以柳洞寺山门为依凭，离不开那里。要说明这位从者受什么束缚、能走多远。",
      },
      {
        id: "nameless",
        follows: "person",
        text: "其实是没有名字的剑客，只借了这个名号，唯一的心愿是与强者痛快比一次剑。",
      },
    ],
  },
  {
    id: "fifth-berserker",
    label: "第五次的 Berserker",
    stance: "servant",
    gender: "男",
    trueName: "赫拉克勒斯",
    displaced: "这一局没有现界；伊莉雅少了唯一肯无条件保护她的巨人。",
    weight: "medium",
    threads: [
      {
        id: "illya",
        follows: "seat",
        text: "由伊莉雅在雪国召出，几经生死才彼此信任。要说明这位从者与伊莉雅怎样走到一起。",
      },
      {
        id: "guardian",
        follows: "person",
        text: "即使失去理智仍拼死护着伊莉雅，把她看得比胜负更重。",
      },
    ],
  },
];
