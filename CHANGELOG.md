# CHANGELOG

## v0.1.0 (未发布)

- **底座从 pi coding agent extension 迁到 `pi-durable`，游玩界面改为本机 Web UI**（ADR 0009）。每局一个 SQLite 存档；回退与重写改为开新分支，旧分支连同状态保留；中途退出后从断点继续；正文流式显示且预览同样遮蔽未揭示秘密。
- 开局改为 Web 表单：世界线、身份和设定一次选好，直接开场，不再先花一轮模型调用收集。
- 后台导演的候选完成后自动进入下一次结算，删除 `harvest_backstage_candidate`；导演运行期间可以继续游玩，候选送达后仍须落地或不采用才能继续结算。
- 每个回合写一条显式记录，正文、历史折叠、界面、审计和导出都读它，删除从工具调用反推回合的代码。
- 修档工具默认不提供给模型，设 `FATE_DEBUG_TOOLS=1` 开启；删除 `patch_state`、`migrate_state` 和旧存档迁移链。
- 修复：玩家输入里写出的未公开真名不再原样传给渲染器。
- `commit_turn` 的事件压平成一层，切换 beat 改为 `complete-beat` 加独立的 `begin-beat`，避免模型写坏深层嵌套的 JSON。
- 主角始终在场：模型提交的在场名单漏写主角时由引擎补上。
- 结算过程显示当前步骤和已用时间。
- 结算材料改用简体中文书写并沿用固定译名，减少正文里的英文人名和错译地名。
- 开局用较高的思考强度，之后的回合用较低的，不再沿用 pi 的默认思考强度。
- 修复：preset 的 `openingHooks` 从未交给模型，现在随 `initialize_new_game` 的结果返回；从者开局默认有御主。
- 修复：开局日期不再被模型随意改动，只有玩家指定了时间才覆盖 preset。
- 幕后事件拆成逐条事实，记录谁知道（`knownBy`）和只有知情者才说得出的短语（`markers`）；主角得知之前，这些短语不能写进公开状态和渲染材料。新增 `disclose_offscreen_fact` 记录谁得知了什么。旧存档不兼容。
- 幕后事件的时段由引擎按游戏时钟计算，模型不再填写时刻；`run_parallel_line` 改收 `elapsedMinutes`。
- 幕后人物的姓名用 `hiddenNames` 单独登记，主角得知之前同样拦截。
- 悬念账本写明编号；本轮结算和候选行动不得出现 beat 等内部术语。
- 渲染器不再收到 `internalName`，化名人物的真实姓名不会进入渲染材料。
- 后台导演改用简体中文输出。
- 修复：`runtime/debug` 的调试快照重新按回合清理，测试不再写入该目录。
- 升级开发工具与间接依赖，去掉用不到的 MCP 组件。
- 修复：结算简报和资金不足提示把货币写死成日元，非日本世界线的钱会被当成日元花掉；现在按本局币种显示。
- 修复：开局完成后清掉“玩家角色身份尚未锁定”的占位事实，不再留在记忆和玩家面板里。
- 修复：NPC 的目标、恐惧、当前打算和认知登记后只有幕后导演看得到，GM 自己看不到，不在场的人因此常常没了下文；现在每轮都列在 GM 的后台简报里。
- 开局时登记三四个各有所求的人物，包括暂时不在场的人；御主被问到姓名和来意时会照实回答，除非登记过隐瞒的理由。
- NPC 同一件事只问一次：等不到答复就去忙自己的，到期按自己的利益处理，不再每回合追着要答复。
- 开局表单可以选主角性别；不填时，正文避开「他」「她」，不再由模型猜。
- 修复：渲染模型没收尾的思考过程（`<thought>…`）会被当成正文显示；现在自动重写，仍不行就只显示本轮结果。
- 模型停下却没有提交本轮结果时，引擎会自动催它一次，仍不提交才算失败。
- 减少把任何题材都写成悬疑的倾向：NPC 不再每回合必填“绝不说出口的话题”；隐藏的只有登记过的秘密，其余的事知情者会直说；“悬念”改为“未了的事”；幕后导演交出的是后果，不再要求可追查的痕迹。
- 修复：世界线的题材与前提以前只显示在玩家面板，现在结算、渲染和幕后导演都能看到。
- 玩家在补充设定里点明基调时，开场以玩家的为准，不再硬套世界线预设的开场。
- 修复：重新登记已有人物会清空其伤势、能力、令咒和从者灵基；现在只更新公开资料，其余保留。`upsert_actor` 的 NPC 参数统一为 `id` 和 `kind`。
- 欠款现在会出现在 GM 简报和玩家面板里，并可用 `repay-debt` 偿还、抵销或免除；以前记下后没人看得到，也还不掉。
- GM 简报列出其他人的伤势，以及资金账户、伤势的编号。
- 修复：带“认识”“一定”等常用字的猜测被误判为“写成确认事实”而拒绝；“似乎”“也许”“据说”等说法现在也算不确定措辞。
- 修复：`recall_memory` 按人物编号查不到只写了人名的记忆。
- 修复：没有开启 beat 时爆发冲突，用 `begin-beat` 落账仍会被拒绝。
- 修复：`commit_turn` 的 `pin-fact` 漏写 `sourceEventId`、NPC 的 `refusesToSay` 留空时不再打回重来；初始化工具列出全部世界线。
- 修复：玩家面板的“普通随身物”会列出主角还没见过的人和其随身物品；现在只列主角和同行者。
- 玩家面板不再显示内部编号和英文状态值。
- 修复：在存档之间快速切换时，两份存档会抢着刷新同一个页面。
- 进行中的存档不再接受 `/skill:start-game`；想重新开局请回到第一次行动之前，或新建存档。
- FSN 开局可以指定对应的原作人物，并选择“就是这个人”“代替这个人”或“只占参战位置”。原作里牵着这个人的事，开局时逐条定下着落并一直留在 GM 简报里，不再因换人而断掉；没指定时，GM 会挑牵动最小的位置，本人仍在。
- 修复：`initialize_new_game` 会悄悄丢掉主角的令咒和魔术回路，GM 只能报错后把主角重写一遍；现在一次登记完成。回路字段少写一层 `circuits` 时，也不再被当成“不会魔术”清空。
- 存档列表可以重命名和删除存档；删除正在进行的存档会先停下当前回合，打不开的损坏存档也能删。
- 对局页可以导出当前分支的正文（Markdown 或网页），不必再用命令行。
- 「分支」页显示每条分支走到第几轮和最后一次行动，并可以给分支起名。
- 对局页新增「设置」：结算模型、正文模型和正文温度都在这里改，后两项按存档保存，优先于环境变量。
- 开局表单按世界线变化：每条世界线有自己的身份和专属选项（例如 Apocrypha 的阵营、月姬的死徒与代行者），不同身份要填的内容也不同；除世界线和身份外都可留空；内容自动保存，回到开局还能接着改。写明的内容由引擎直接写入，GM 只补没写的部分。
- 开局表单旁边多了一个助手：边聊边替你查设定、填表。它写的字段有标记，每处都能单独撤销；你自己写过的内容，它只能提建议，由你决定要不要采用。助手可以单独选模型，对话不会带进游戏。
- 真名、宝具、不为人知的事和人物动机只交给 GM，不再出现在玩家输入和渲染材料里。
- 移除阵营时钟和 `manage_faction_clock`；到期提醒并入 `update_hook`（`schedule` / `resolve-due` / `postpone-due`），按“多少分钟后”填写，内容仍只存在幕后。
- 移除 showrunner 审计和 `run_showrunner_audit`。
- 移除“连续两回合无代价就必须推进后台”的触发条件；推进 30 分钟以上或 beat 收口仍会触发。
- 移除正文最低字数，篇幅由渲染器决定。
- 正文检查只保留交付包装、伪菜单、格式残留、报告句和泄密；措辞禁词表移除，仍可用 `prompts/user/prose-lint.json` 自定义。
- 在场 NPC 不再逐个声明行动或静置，`npcOmissions` 改为按需填写。
- `update_actor_agenda`、`record_actor_knowledge`、`update_actor_impression`、`record_relationship_signal` 合并为 `update_npc`，一次调用整体成功或整体不写入；印象卡和关系记录的存档格式不变。
- 提示词从约 4.6 万字符压缩到约 2.8 万，删除 `story-driver`、`social-guide`、`style-blacklist` 三个模块。
- 本轮结算、威胁和目标只写主角能感知的内容，不再透露幕后事件。
- 移除：TUI 面板与 `/status`、`/reroll`、`/fuck` 等命令，`pi -p` 子进程，pi 包提供的 `web_search` / `fetch_content`，以及对旧 `sessions/*.jsonl` 存档的支持。

- 升级 Pi 运行时依赖至 0.80.6；双 pass 正文改在 `agent_settled` 后追加，删除 25ms 轮询与 10 秒超时丢稿路径，同时保留 queued continuation 的多篇正文顺序。
- 新增 `/reroll` 正文重 roll 命令（`extensions/two-pass-render/`）：复用上一轮结算包，
  只重跑渲染段并替换最后一条 `fsn-prose`，不改变游戏状态。
- 新增 `/fuck [N]` 快速回退命令（`extensions/rewind/`）：中断当前生成、回到倒数第 N 条用户输入之前、从 session 文件物理删除废弃分支，原输入回填输入框便于修改重发；游戏状态由 session_tree 钩子自动从回退点快照重新水合。

- 架构：工具契约（name/description/parameters）与实现合并到同一文件：每个工具导出 `FsnToolDefinition`，`tools/registry.ts` 从 1087 行缩为 60 行注册清单；共享 entry schema 片段归位各工具文件（time policy 入 `time-policy-tool-schema.ts`）；`reset_state`/`lookup`/`patch_state`/`resolve_combat_exchange` 边界改收 `unknown` 并自行归一化，删除 `PatchOp`/`RawCombatExchangeInput` 死类型；registry 测试升级为全工具文件的 loose-schema 守卫 + registry 瘦身断言。
- 架构：`state.ts` 杂物抽屉拆解为纯类型词汇表（零函数）；store 生命周期迁入 `state-store.ts`，边界断言并入 `typebox-validation.ts`（Tool Input Normalization），session 胶水并入 `state-persistence.ts`，`advanceClock` 归位 `turn-time.ts`，参数修正剪枝归位 `servant.ts`，新增 `ids.ts`（ID 分配）与 `turn-log.ts`；删除死导出 `allowedPatchPaths`/`StatePatchPath`。
- 架构：领域事件函数纯化为 `(draft, event)` 形态；Game State Store 的写入收口到 Domain Event Tool Runner（clone → 执行 → 校验 → commit）。`updateState`/`transactState` 删除，事务回滚 hack 消失（失败 = 不提交）。顺带修复：`createId` 改为扫描 draft（消除同一提交内撞 ID 与测试间 ID 漂移）；过期参数修正剪枝移到时钟推进领域逻辑；领域测试不再需要 `resetState()` 仪式。

- 初始测试发布包。
- 提供 Fate/strange Fake 斯诺菲尔德沙盒；当前大量测试集中在绫香线。
- 包含项目隔离启动脚本、项目 subagents、FSN compaction command 与发布打包脚本。
