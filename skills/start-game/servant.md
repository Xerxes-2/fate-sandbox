## 主角的初始化：从者

调用 `initialize_new_game kind=servant-protagonist`。

最小字段：

```json
{
  "kind": "servant-protagonist",
  "campaign": { "presetId": "fsf_2008_snowfield" },
  "protagonist": {
    "actorId": "servant-saber",
    "internalName": "Saber",
    "publicIdentity": "刚被召唤、真名未公开的 Saber",
    "apparentAge": "青年",
    "outfit": { "label": "战斗礼装", "details": "灵基投影出的轻甲。" },
    "demeanor": "警戒而克制。",
    "className": "Saber",
    "trueNameDisplay": "Saber",
    "trueNameStatus": "hidden"
  },
  "hiddenTrueName": {
    "name": "真实真名",
    "aliases": ["同样会泄底的称号或原文名"]
  },
  "presence": { "presentActorIds": ["servant-saber"] },
  "reason": "初始化玩家从者；真名尚未在剧情内公开"
}
```

### 真名

如果真名没有在当前剧情世界公开：

- trueNameStatus = hidden 或 suspected
- trueNameDisplay = 职阶名或疑似称呼，如 Saber
- 真实真名写入 `initialize_new_game.hiddenTrueName`；拦截从开局起生效，在场没有别人知道时，packet 和正文都写不出真名
- 御主或其他在场的人已经知道真名时，初始化后用 `disclose_fact` 记上他们

只有用户明确要求“完全公开”，且剧情世界内 NPC 也应知道时，才可在初始化后用 `disclose_fact` 的 `toEveryone` 公开；初始化本身仍不得 public revealed。

### 御主

- 除非玩家明确写了“没有御主”，主角就有御主。“对御主毫无印象”“不认识御主”只表示主角不了解这个人，不表示契约不存在。
- 御主在开场第一轮就用 `upsert_actor` 建立：有中文名字、自己的目的，以及此刻想让主角做的一件事。
- 御主在场时由御主牵头，决定去哪、打谁、和谁结盟；开场第一轮就要替自己拿一个主意。没经验的御主也会拿主意，只是可能拿错。
- 玩家写了「御主的作风」就照着演：常让从者拿主意的，用 `pass-lead` 把牵头交给主角；不太管从者的，御主忙自己的事，常常不在场。
- 御主也按自己的利益说话：主角问起姓名、来意和打算时照实回答。只有登记过具体的隐瞒理由才拒绝，而且要让主角听得出那个理由。
- 初始化后的契约默认是 masterless。建立御主后用 `update_servant_form kind=change-contract` 写入 `masterActorId`、契约状态和供魔状态；主角还不知道御主姓名时，`masterName` 写可见称呼。
- 御主默认在开场现场。玩家写明主角独自醒来时，御主可以不在场，但第一轮要给出可感知的联系，例如契约牵引的方向、留下的物品或正在靠近的声音，并在随后一两轮内出现。

错误示例，禁止：

```json
{
  "actorId": "ryougi-shiki",
  "trueNameDisplay": "两仪式",
  "trueNameStatus": "revealed"
}
```

如果真名未公开，actor id 也只能依据公开身份，例如 `servant-saber`；不能通过 registry key 泄露 hidden-canonical。
