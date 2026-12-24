# Preset reviewer onboarding

本文面向熟悉 SillyTavern preset、TypeScript 和 agent 系统的 reviewer，概述项目的设计意图、未决问题和评测工具。附录提供 SillyTavern 与本项目概念的对照。

Reviewer 可以读取和修改整个仓库。请通过 PR 或建议文档提交结论，并用 `render-bench` 或其它可复现结果说明依据。

---

## 0. 项目定位

这是一个在本机运行的 Fate 互动叙事 runtime：Node 进程跑在 pi-durable 上，浏览器是界面，每局一个 SQLite 存档（ADR 0009）。项目遵循 `AGENTS.md` 中的「Prompt 不是防线」原则：能机械验证的规则应落在 TypeScript schema、账本或 lint 中。Prompt 负责笔触、声音、节奏和临场判断等无法稳定机械验证的部分。

审查 prompt 时，请标出可以改为正则、schema 或 engine invariant 的规则，并说明适合的落点。

## 1. 架构概览

两段式 turn：

```
玩家输入
  → [Settlement pass] GM 作为"结算器"：跑领域工具改 state，
     最后 submit_direction_packet（简体中文事实陈述，过秘密防火墙）
  → [Render pass] 洁净室渲染器：一次无工具的模型调用，产出中文正文
     → 机械 lint 与未揭示秘密扫描不过则返工 → 仍泄密则遮蔽
```

- 结算器**不写散文**，渲染器**看不到结算过程、工具和 secrets**。它只拿到：本轮玩家输入、packet、近期正文与更早回合的摘要、角色固定译名、在场 NPC 的印象卡和故事前提。
- packet 的字段分 `binding`（必须到达成品场景）/ `free`（建议）/ `player-safe`（玩家可见的 NPC 表面）。
- 渲染器不可用时，玩家看到本轮的结算摘要；渲染是 durable 任务，中途退出后重跑渲染，不重跑结算。

关键文件：

| 文件                                                                           | 作用                                         |
| ------------------------------------------------------------------------------ | -------------------------------------------- |
| `prompts/preset-settlement.json`、`prompts/preset-render.json`                 | 两个 pass 各装配哪些 prompt 模块、按什么顺序 |
| `prompts/settlement/direction-contract.md`                                     | packet 的填写契约                            |
| `prompts/render/`                                                              | 渲染器身份、渲染协议、文风和输出格式         |
| `engine/render/packet-schema.ts`、`packet-validation.ts`、`packet-firewall.ts` | packet 的 schema、校验和秘密防火墙           |
| `engine/render/render-turn.ts`                                                 | 渲染输入装配与历史分层                       |
| `host/settlement-request.ts`                                                   | 结算请求装配                                 |
| `host/render-task.ts`、`host/prose-renderer.ts`                                | 渲染任务、返工与遮蔽                         |
| `engine/audit/lint-rules.ts`                                                   | 机械 lint，审计与渲染复用同一份              |

`prompts/user/` 是不进 git 的本地覆盖层：放一份同路径的文件，就替换 `prompts/` 里的那份。

## 2. 建议阅读顺序

1. `AGENTS.md` 宪章段：Prompt 不是防线 / public-secrets-knowledge 分层 / 真名防线 / 硬切优先。
2. `prompts/settlement/direction-contract.md` + `prompts/render/system.md`：确认 direction 与 render 的职责切分，§3 的 T1 来自这条边界。
3. 实际玩几轮，再对照 `runtime/debug/` 里每次结算与渲染调用的完整上下文。
4. 用 `scripts/render-bench.ts` 对这局存档跑一次盲样对比，建立 baseline 体感。
5. `docs/system-potential-backlog.md` 的「未完成」部分。

完成以上步骤后，再按具体问题查看 `engine/core/*` 和 `host/*`。

---

## 3. 未决问题

以下问题按预期影响排序。

### T1: direction 与 render 的职责边界

结算器把 NPC 的主动行为写成 `npcStances[].move`（一句具体的行动），渲染器再把它展开成有声音的场景。

- **哪些决策该在 direction（可被审计和账本约束），哪些该留给 render 自由发挥？** 现在 `move` 由结算器写定，渲染器可以演出，不可以改写。放太多到 direction，渲染僵硬；放太多到 render，失去机械可验证性。
- 只有本轮主动行动的 NPC 才写 `npcStances`，其余在场者可以留在背景里。这样避免了为填字段而编造行动，代价是结算器可能漏掉本该开口的人。
- packet 用简体中文写平实的事实陈述，不预写正文。渲染器可能照抄 packet 措辞，试读时请留意。

**建议输出**：拆解几个真实 turn 的 packet 和成品，分别标出 direction 过度规约与 render 自由度不足造成的问题，并设计调整边界的对照实验。

### T2: 文风规则里还有什么能机械化

`prompts/render/style-rules.md` 现在只留下需要模型判断的部分，「出现即错误」的模式在 `lint-rules.ts`。仍靠自觉的例子是「不要连续几轮依赖同一意象」：可以统计近期正文的意象用词，超限时在下一轮渲染输入里点名本轮应避开的意象。请判断误报率是否可接受，以及还有哪些规则适合这样处理。

### T3: packet 是否只含主角能感知的事实

未揭示的真名和宝具名由 packet 防火墙与正文扫描拦截，幕后事件登记过的人名和短语也不能写进 packet。但这些检查只认得登记过的字符串。用别的说法写出的幕后事实仍可能进入 `resolvedChanges`，目前只靠 `direction-contract.md` 约束。请从真实存档里找出这类 packet，判断能否用 schema 或账本表达「谁感知到了什么」。

### T4: backlog 中尚未完成的项目

- **#14 heavy 轮并行渲染选优**：需要先验证延迟与费用。
- **#19 actor id 不透明化**：消除 actor id 带出真名的路径，主要涉及 TypeScript 和 schema。
- **#7 canon 资料缺口**，以及几个已落地条目的后续。

### T5: 双 pass 的延迟与成本

结算阶段在网页上显示当前步骤和已用时间，正文以流式预览显示。文笔模型和温度可以在网页「设置」里按存档选择，也可以用 `FATE_RENDER_MODEL` 和 `FATE_RENDER_TEMPERATURE` 设默认值。请判断等待体验是否可接受，以及两个 pass 怎样搭配模型更划算。

---

## 4. 评测工具

不要只用「更沉浸」等无法复现的判断说明改动。仓库已有以下工具：

- `scripts/render-bench.ts`（用法见文件头，例如 `node scripts/render-bench.ts --turns 1 --rounds 3`）：从存档取历史回合，做多模型 × 多轮 × 盲样渲染对比。会产生模型费用。
- 它的结果写到本地的 `docs/render-bench/<timestamp>/turn-NN/`（不进 git）：`baseline.md` 是当时交付的正文，各模型目录下是 `round-N.md`，`blind/` 里是匿名样本和揭盲用的 `key.json`。
- `docs/spikes/two-pass/`：双 pass 的早期实测样本（turn-52/55/57 的 input/baseline/rendered），早于现在的 packet 契约，只作参考。
- `pnpm audit:session`：对存档做叙事纪律回归，包括时间推进覆盖率、工具调用与错误、正文 lint、**未揭示秘密泄漏**和后台义务的处理情况。

可以扩展评测，加入 NPC 声音区分度、意象重复率或节奏曲线等指标，也可以给盲样加评审模型。新增指标应能在本地脚本中复现。

---

## 5. 工作纪律（提交前必过）

`AGENTS.md`「提交」段要求通过 typecheck、lint、format check 和 test。一个 commit 只处理一件事，commit message 使用英文祈使句。若 prompt 规则可以机械检测，应优先把它下沉到 `lint-rules.ts` 或其它合适的 engine 边界，并补测试。

---

## 附录 A — SillyTavern → 本项目概念映射

| ST 概念                  | 本项目对应                                                     | 备注                                                            |
| ------------------------ | -------------------------------------------------------------- | --------------------------------------------------------------- |
| System prompt / 角色卡   | `prompts/settlement/`、`prompts/render/`                       | 按 pass 分目录，装配顺序在 `prompts/preset-*.json`              |
| Preset 的本地修改        | `prompts/user/`                                                | 本地覆盖层，不进 git，不进发布包                                |
| Jailbreak                | 洁净室渲染器                                                   | 用结构隔离代替越狱                                              |
| World Info / Lorebook    | `world-data/` + `lookup` 工具                                  | GM 按需查询，不靠关键词触发                                     |
| Regex 后处理             | `engine/audit/lint-rules.ts`                                   | 审计与渲染复用同一份；本地规则放 `prompts/user/prose-lint.json` |
| Author's Note / 深度注入 | 每次结算请求末尾的动态块                                       | state brief、后台账本、在场 NPC 印象卡和 packet 契约            |
| 变量 / MVU 状态栏        | `engine/core/state/state.ts` 的 public/secrets 分层 + 领域工具 | 工具是领域事件，不是状态栏                                      |
| 楼层记忆 / 摘要          | 渲染侧的全文层与摘要层；结算侧折叠旧回合                       | 见 backlog #13 与 ADR 0008                                      |
| Swipe / 分支             | 重写与回退都开新分支                                           | 旧分支连同状态保留（ADR 0009）                                  |
| 抽卡 / 骰子              | `engine/core/utils/seeded-rng.ts`                              | 确定性，回退后重放结果一致                                      |

附录 B（按需）：`docs/adr/` 记录双 pass、public/secret 拆分、engine 账本执法和 durable 宿主等架构决策。标有 Superseded 的只作历史参考。

---

_维护：本文是活文档。若内容过时或未决问题已经关闭，请直接更新。_
