# 系统潜力挖掘 backlog

起点是 2026-06-11 对上下文管理、提示词注入、工具设计和引擎的盘点。原则：把还停留在 prompt 里的纪律下沉为结构；把 GM 手工装配的活变成 engine 自动供给。

代码注释用 `backlog #N` 引用本文，编号不得重排。已落地的条目只记它现在在哪里、还剩什么；当时的方案和取舍在 git 历史与 `docs/adr/` 里。动手前先按当时的代码核对对应小节。

## 未完成

### 7. Canon 资料缺口

- [ ] 状态：联网查资料已完成；补本地缺口未开始。

本地资料只是轮廓，细节现在由 `search_canon_wiki` 和 `read_canon_wiki` 联网查。还没做的是发现并补上 `world-data/` 的缺口：断网时，或每次开局都要用到的事，仍应在本地。

- 先统计：从存档里找出没有命中的 `lookup` 查询，以及反复去资料站读的条目，看缺的是什么。
- 补充时遵守 `AGENTS.md` 的数据规则：只写事实骨架，不复制 wiki 正文。
- `lookup` 结果留在结算的工作集里，命中多条时会占不少上下文；是否要收窄返回内容，用 `runtime/debug/` 的快照测量后再定。

### 14. heavy 轮并行渲染选优

- [ ] 状态：未开始。

只在 `eventWeight: heavy` 的回合（战斗高潮、重大揭示、关系转折）让渲染器并行写 2 到 3 稿，再选一稿。

- 落点是渲染任务（`host/render-task.ts`、`host/prose-renderer.ts`）：不碰结算，也不改 state。
- 机械 lint 先淘汰违规稿，剩下的再决定要不要模型评审；现有的“lint 不过就返工”可以变成从备选稿里挑。
- 要先定流式预览显示哪一稿，并测量延迟和费用。
- 渲染是 durable 任务，中途退出会重跑；并行稿不落存档时，重跑要付整份费用。

### 19. actor id 不透明化与名字解析

- [ ] 状态：部分完成。主角已经用公开角色身份 id，“谁是主角”只由 `protagonistActorId` 决定。NPC 的 id 仍由模型起。

剩下的问题：

1. **id 可能编码真名。** `upsert_actor` 的 id 只要求非空。模型给隐藏真名的从者起 `gilgamesh`，真名就成了 `public.actors` 的 key；渲染器的 `# Actor Render Names` 会逐个列出 actor id，而 packet 防火墙只扫描文本字段，不检查 actor id。这是把秘密带进渲染器的路径（ADR 0001）。
2. **模型直接填 id，容易填错。** 工具挡得住不存在的 id，挡不住存在但指错人的 id。

方向：由系统用 `createId` 生成 id 并返回给模型；工具入口加一层解析，允许用 `renderName` 指人。

### 已落地条目的后续

- **#6**：按当前地点和在场人物，自动把 2 到 3 条相关旧记忆放进 state brief。现在只能由 GM 主动调用 `recall_memory`。
- **#8**：审计还不读悬念账本，查不出账本之外反复出现的悬念。
- **#13**：渲染器更早的回合滑出摘要层后就看不到了，可以加一层篇章级摘要。
- **#17**：审计统计后台压力类型的连续重复率。

## 已落地

| #   | 内容                 | 现在的位置                                                                                                                                                      |
| --- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 正文机械 lint        | `engine/audit/lint-rules.ts`，渲染与审计共用。只收“出现即错误”的模式，措辞品味归 `prompts/render/style-rules.md`；本地附加规则放 `prompts/user/prose-lint.json` |
| 2   | 悬念账本             | `engine/core/memory/hooks.ts`、`update_hook`。同时施压的悬念有上限，复现必须带来新状态                                                                          |
| 3   | 幕后定时事件         | `engine/core/backstage/scheduled-event.ts`、`update_hook`。最初的阵营时钟已删除，改为到期提醒                                                                   |
| 4   | 回合义务账本         | `engine/core/turn/obligations.ts`。战斗裁决的后果没有落地时，`commit_turn` 拒绝提交                                                                             |
| 5   | 后台平行线           | `run_parallel_line` 装配输入，`host/director-task.ts` 运行，`parallel-line-output-schema.ts` 验收；义务见 `backstage-obligation.ts`（ADR 0005、0006、0009）     |
| 6   | NPC 印象卡与记忆检索 | `engine/core/actor/actor-impression.ts`、`engine/core/memory/memory-recall.ts`，工具是 `update_npc` 和 `recall_memory`                                          |
| 8   | 存档审计             | `pnpm audit:session`，指标在 `engine/audit/session-audit.ts`                                                                                                    |
| 9   | 确定性随机源         | `engine/core/utils/seeded-rng.ts`                                                                                                                               |
| 10  | 玩家侧面板与导出     | `engine/core/state/player-widgets.ts` 经 `host/game-view.ts` 显示在网页上；`pnpm export:book` 导出成书                                                          |
| 11  | 注入顺序             | `engine/prompt-assembly/injection.ts`：固定规则在 system prompt，动态状态和收尾提醒在末尾                                                                       |
| 12  | 结算与渲染双 pass    | ADR 0002、0009；接口是 `engine/render/packet-schema.ts`，早期实测在 `docs/spikes/two-pass/`                                                                     |
| 13  | 渲染侧分层历史       | `engine/render/render-turn.ts`：近期回合用全文，更早的用一行摘要；摘要由 `host/render-task.ts` 的后台任务写入，缺失时退回 packet 的机械摘要                     |
| 15  | NPC 动机与认知边界   | `engine/core/actor/actor-agenda.ts`、`update_npc`                                                                                                               |
| 16  | 关系信号账本         | `engine/core/actor/relationship-signal.ts`、`update_npc`                                                                                                        |
| 17  | 各世界线的后台压力表 | `world-data/timeline-pressure-palettes.ts`，由后台导演的输入装配读取                                                                                            |
| 18  | Windows 启动脚本     | `start.ps1` 与 `start.sh` 都只启动 `host/main.ts`                                                                                                               |
| 20  | 旧正文搜索           | `engine/session-chronology/prose-search.ts`、`search_prose`。GM 按关键词查当前分支的正文原文，补上没有记账的细节                                                |

## 实施提醒

工程规则以 `AGENTS.md` 为准。最容易漏的两条：改 Game State 结构时，已发布的存档要靠 `GameStateDoc.version` 和相邻版本迁移读取；新工具必须在 `tools/registry.ts` 注册。
