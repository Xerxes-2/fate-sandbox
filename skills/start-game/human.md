## 主角的初始化：人类

调用 `initialize_new_game kind=human-protagonist`。

最小字段：

```json
{
  "kind": "human-protagonist",
  "campaign": { "presetId": "fsn_2004_fuyuki" },
  "protagonist": {
    "actorId": "fuyuki-student",
    "internalName": "你",
    "publicIdentity": "不了解魔术的本地学生",
    "background": "在冬木的异常夜晚前仍过着普通生活。",
    "apparentAge": "高中生",
    "outfit": { "label": "日常服装", "details": "便于行动的普通衣物。" },
    "demeanor": "被异常逼到必须行动。",
    "ordinaryItems": ["手机", "学生证"]
  },
  "presence": { "presentActorIds": ["fuyuki-student"] },
  "reason": "初始化新手模式普通人 protagonist"
}
```

要求：

- `protagonist.actorId` 必填。按玩家当前扮演的公开角色身份生成至少两段 kebab-case，例如 `ayaka-sajyou`、`fuyuki-student`、`servant-saber`。
- actor id 必须稳定指向这个角色，不得编码“玩家/主角”地位，也不得包含尚未公开的从者真名。
- `presence.presentActorIds`、`masterActorId` 等引用必须使用同一个实际 actor id。
- 主角会魔术或手背已有令咒时，在 `protagonist` 里一次写齐，不必事后重新登记主角：`"roles": [{ "kind": "master" }]`，`"magecraft": { "circuits": { "count": "三条细弱的回路", "quality": "E", "od": 100, "status": "normal", "traits": ["占星"] }, "disciplines": [{ "name": "占星", "rank": "E", "notes": "家传的入门程度" }], "affiliation": null }`。
- 非圣杯战争开局不要强行写令咒、从者、七骑规则。
- 穿越者的原作知识不要写成 confirmed world fact。
- 若需要记录角色已知事实，初始化后再用 `record_memory` 写 `protagonist-known`，并遵守 claims 证据规则。
