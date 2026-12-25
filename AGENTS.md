# AGENTS.md

面向在本项目工作的开发者与编码 agent。游玩说明见 `README.md`。

---

## 项目当前形态

`fate-sandbox` 不是一张 prompt 卡；它是本地运行的互动叙事 runtime。

核心组成：

- `prompts/`：GM prompt 模块，按 pass 分目录：`settlement/`（system、principles、world-context、input-guide、tool-policy、hard-rules、direction-contract、final-check）、`render/`（system、protocol、style-rules、output-contract）、`setup/`（开局助手的 system）。`user/` 不进 git，只放本地正文检查规则 `prose-lint.json`。
- `skills/start-game/`：新游戏初始化流程机，`SKILL.md` 是通用规则，`human.md` / `servant.md` 按主角身份二选一。只负责新游戏/重新开始/创建角色，不负责续局或修档。
- `engine/core/`：确定性领域引擎。state、scene、actor、servant、economy、memory、secret、offscreen 等逻辑在这里落地。
- `tools/`：GM 领域事件工具。工具不是状态栏更新器，而是 GM 改变世界的接口。
- `world-data/`：型月世界数据、lookup 数据、campaign preset、timeline contract。
- `host/`：pi-durable 宿主。存档与分支、结算请求装配、渲染任务、后台导演、模型接入、HTTP 服务（ADR 0009）。引擎和工具不得反向依赖它。
- `web/`：浏览器 UI。只能拿到 `host/game-view.ts` 的玩家安全投影。
- `games/`、`runtime/`：运行产物/本地私有配置，不属于发布内容，不进 git。

---

## 宪章

本项目是跑在**自己机器上**的东西——没有用户兼容性包袱、没有遗留接口、没有「先这样后面再改」。每一次妥协都会留到下一次、再下一次，最终变成屎山。唯一能拦住这个螺旋的是：**从一开始就不妥协。**

本文件是工程纪律的单一权威源。违反宪章的代码不叫「能跑就行」，叫「不合格」。

### 硬切优先，文档迁移负责持久化兼容

项目没有用户兼容性负担。旧概念一旦被判定为错误，就必须从当前契约中消失：

- 不保留 alias、deprecated 字段、兼容 normalizer、旧工具入口或旧 engine public API。
- 不在工具描述、prompt、错误信息里写「不要使用旧字段」；提到旧字段本身就是继续教模型使用它。
- 不用运行时 fallback 读取新字段；state 只能先迁移到当前 schema，再进入业务逻辑。
- 唯一允许的兼容层是持久化文档的迁移。

Game State 的版本就是 `GameStateDoc.version`（`host/documents.ts`）。发布过存档之后再改 state 结构，必须 bump 它并在文档的 `migrate` 里写相邻版本的线性迁移；禁止写 `v1 -> current` 这种 O(n²) 迁移矩阵。

### Prompt 不是防线

Prompt 负责引导，不能承担正确性。模型常犯错时，优先把约束下沉到 schema、tool boundary、normalizer、engine invariant、migration 和测试。只补一句 prompt 骂模型，等于没有修。

---

## 工具链基线

| 工具       | 配置                                                                                              | 不可绕过                           |
| ---------- | ------------------------------------------------------------------------------------------------- | ---------------------------------- |
| TypeScript | `tsconfig.json` — `strict` + `noUncheckedIndexedAccess` + `noUnusedLocals` + `noUnusedParameters` | `pnpm typecheck` 零错误才能 commit |
| oxlint     | `.oxlintrc.json` — `correctness` + `suspicious` + `typeAware` + 逐条显式                          | `pnpm lint` 零错误                 |
| oxfmt      | `.oxfmtrc.json` — import 分组排序                                                                 | `pnpm format:check` 零差异         |
| pnpm       | `pnpm@11.3.0`, `node>=24`, `packageManager` 钉死                                                  | 不用 npm/yarn                      |

任何绕过（`// @ts-ignore`、`// oxlint-disable-next-line`、`/* prettier-ignore */`）必须附带一行注释说明**为什么这里非绕过不可**。无注释的绕过视为蓄意违规。

---

## 类型系统戒律

### 零 `any`

`any` 是瘟疫。项目里不应出现。如果第三方 SDK 的类型定义确实返回 `any`，在消费点立即窄化——写到类型守卫、写到 assert 函数里，不要扩散到业务代码。

```ts
// ❌ 不合格：把 any 传染出去
const data: any = pi.session.get("state");
return data.money;

// ✅ 正确：在边界窄化
const raw = pi.session.get("state");
const state = assertStateSchema(raw);
return state.money;
```

### `as` 断言必须有理由

类型断言不是「我知道这是什么」的声明，是「编译器不知道，我来告诉它」的覆盖。每次 `as` 都是一次信任链断裂。

```ts
// ❌ 不合格：静默绕过
const el = document.getElementById("root") as HTMLDivElement;

// ✅ 合格：断言后立即验证，或注释说明为什么安全
const el = document.getElementById("root");
if (!el || !(el instanceof HTMLDivElement)) throw new Error("root not found");
// 或
const state = raw as State; // safe: validated by assertStateSchema above
```

### 导出函数必须标注返回类型

公共 API 的返回类型是契约的一部分。让编译器推导是让契约变成「碰巧产生的副作用」。

```ts
// ❌ 不合格
export function getStatus() {
  return status();
}

// ✅ 合格
export function getStatus(): StatusSnapshot {
  return status();
}
```

### 歧视联合 > optional 字段 > `| undefined`

一个状态对象有 N 种形态 → 用 tagged union，不要靠 optional 字段的存在性区分。

```ts
// ❌ 不合格
type SceneResult = {
  settlement?: Settlement; // 只有 success 才有
  events?: Event[];
  error?: string; // 只有 failure 才有
};

// ✅ 合格
type SceneResult =
  | { kind: "success"; settlement: Settlement; events: Event[] }
  | { kind: "failure"; error: string };
```

---

## 叙事系统纪律

### 工具是领域事件，不是 MVU 状态栏

不要把工具设计成“把状态改一下”。工具必须表达世界里发生的事：

- `commit_turn`：canonical turn 的唯一提交入口，Scene Beat 的开启与收口也在这里；顶层 `time` 是必填 turn envelope。`events` 每项只有一层，新增事件时 `kind` 必须全局唯一，不要再套对象——模型在深层嵌套里会数错括号。
  - 场景、在场、伤势与物品、从者状态、资金、记忆都只能作为它的事件提交，没有独立工具；独立工具会绕开时间推进。
  - 资金事件有账户、有来源、有 reason；修账户名用 `rename-purse`，不要伪造 spend/gain。
- `resolve_combat_exchange`：有对抗的行动由引擎裁决。胜算只算账上的东西（`combat-odds.ts`），结果由骰子定（`combat-exchange.ts`）；不要加让模型自由打分的参数，新的优势来源必须能在 state 里查到。同一回合同一对人只裁决一次。
- `record_secret` / `disclose_fact`：登记一件只有部分人知道的事，以及记录谁得知了它；不能用叙事直接泄密。
- `record_offscreen_event`：玩家视野外的真实后台事件；前台只能看到痕迹、传闻、梦境、异常投影或后果。

模型犯错时，优先把错误沉淀成：

1. 工具层归一化或拒绝；
2. 领域引擎 invariant；
3. 清晰错误信息，列出可用 id / summary / actor；
4. 回归测试。

不要只加 prompt 骂模型。

### 时间推进是 turn envelope，不是 scene event

每个 canonical turn 都必须推进 clock：

- `commit_turn.time` 必填。
- 当前时间裁决只允许 `elapsed` 或 `travel`。
- 没有 `none`；短促对白、瞬间反应、换装、抬手格挡也至少 `elapsedMinutes: 1`。
- 地点移动用 `time.kind="travel"`，非移动耗时用 `time.kind="elapsed"`。
- Scene event 不承担时间推进；时间不是 `scene.kind` 的一个分支。
- `turnLog` 是审计账本，必须能看出每轮 `startedAt -> endedAt`。

如果 JSONL 显示 accepted tool call 大量没有推进时间，说明当前工具契约仍有可绕过时间约束的路径；删契约，不要写提示。

### 牵头人：眼前的事由谁拍板

- 每个场景有一个牵头人，规则只在 `engine/core/scene/scene-lead.ts`：默认由身份推出（主角是从者、契约还在、御主在场 → 御主；其余 → 主角），临时换手记在 `scene.lead`，用 `pass-lead` 事件。
- NPC 牵头时，packet 必须有此人的 `leadDecision` 和 `move`，不能停在等主角发话上；主角牵头时不得有 `leadDecision`。校验在 `engine/render/packet-validation.ts`。
- 不给某种身份单写“谁主动”的规则；新身份只改默认由谁牵头。
- 改在场名单一律走 `setPresentActors`，否则离场的人会继续牵头。

### Public / secrets / player knowledge 分层

“玩家知道”不是 public state visibility。

必须区分：

| 层级              | 含义                        | 允许落点                                                     |
| ----------------- | --------------------------- | ------------------------------------------------------------ |
| player-only       | 现实玩家知道；角色未必知道  | 不写 state；最多用于 GM 避免误剧透                           |
| protagonist-known | 玩家角色本人知道            | public actor identity / public memory，前提是剧情内成立      |
| scene-public      | 当前场景 NPC 或社会层也知道 | public state / public memory                                 |
| hidden-canonical  | 真实存在但未公开确认        | `secrets.facts`（`record_secret`、`record_offscreen_event`） |

所有还不是人人知道的事只有一本账：`secrets.facts`，规则只在 `engine/core/secrets/secret-facts.ts`。每条写明谁知道（`knownBy`）和哪些短语会泄底（`markers`）；公开状态、packet 和正文共用同一套拦截，`disclose_fact` 是唯一的揭开入口。不给某一类秘密另写一套登记、拦截或揭示。

典型禁区：

- 玩家设定里知道从者真名 ≠ `public.servantForm.identity.trueName.status = "revealed"`。
- 穿越者知道原作 ≠ public world fact。
- GM 知道幕后阵营行动 ≠ NPC 台词或玩家记忆。
- hidden-canonical 不得写入 public memory。

### Protagonist 从者真名防线

玩家就是从者时：

- 初始化 protagonist 从者不得直接 `trueNameStatus: "revealed"`。
- 未在剧情世界内公开时，public trueName 必须是 `hidden` 或 `suspected`，display 填职阶名或疑似称呼，如 `Saber`。
- 真实真名开局时写入 `initialize_new_game.hiddenTrueName`，之后用 `record_secret` 登记；主角把真名告诉某人时用 `disclose_fact`。
- 修档时可用 `FATE_DEBUG_TOOLS=1` 启动，再用 `override_locked_fact kind=servant-true-name status=hidden/suspected` 把误公开状态改回去。

### 新手模式

不了解 Fate 的玩家可以玩，但必须从普通人/穿越者/低知识边界进入。

- 开局表勾选了新手模式，或玩家写明第一次玩、不了解 Fate 时启用。
- 新手模式不把术语知识当解谜前提；危险不能来自玩家不知道“御主/令咒/真名/宝具”等专有名词。
- 专有名词首次影响行动时，只给一句与下一步选择相关的场内解释；禁止百科式灌输。
- 不建议新人第一次直接进入复杂 FSF 多阵营中心或从者开局，除非用户明确要求。

---

## 后台工作进程纪律

后台工作进程是导演组，不是陪聊 NPC。引擎只定义宿主缝（`BackstageDirector`），由 `host/` 实现，不依赖任何子代理框架（理由见 `docs/adr/0005`、`0009`）。

当前只有一条后台工作：

- **后台平行线（异步 hermetic 导演）**：persona/契约住在 engine（`engine/core/backstage/backstage-director-persona.ts`）；`run_parallel_line` 用 `buildBackstageDirectorPrompt` 拼出 director prompt（一份规则加一份局面，原作背景取自 `world-data/timelines.json`，不另写清单），并启动一个 durable 后台任务（`host/director-task.ts`，不经主 agent loop、不阻塞，重启后继续），只输出结构化 offscreen 候选，不改 state、不面向玩家写正文。导演结束时由宿主过结构验收，候选写进 session 级的 `BackstageResultDoc`，并自动出现在下一次结算请求的后台账本里；GM 用 `adopt_backstage_candidate` 原样采用（引擎直接写账，不重抄）、用 `record_offscreen_event` 写改过的版本，或用 `resolve_backstage_line` 不采用。state 只记启动过哪些 run（`secrets.backstageRuns`，`engine/core/backstage/backstage-runs.ts`）。义务的硬阻断只在导演正在运行时放行，候选一到就恢复；失败、超时、中止都会送达一份失败结果，不算完成义务。

硬规则：

- 隔离靠构造上下文，不靠 prompt：导演是一次没有工具、没有对话的模型调用。不得给它任何能读写 state 或对话的工具。
- 它的输入输出含 hidden-canonical 内容，只能落在 gitignored 的存档里，不得发给浏览器。
- 输出必须是 bare JSON；回程必须过 engine schema 验收（`parseParallelLineOutput`）才能回到 GM 或落地，验收失败只报字段路径、不回流裸文本。
- 运行失败/超时/无输出不得静默当成成功；导演失败不清 backstage 义务。
- 后台事件必须归属到 actor / faction / location / consequence，并给前台一个可行动痕迹；新闻、巡逻、门响、信件不能替代事件本体。

---

## 发布与本地隐私纪律

发布包不是 git 工作区原样打包。

- 不要提交或发布 `games/`、`runtime/` 或任何凭据。
- 不要把 `prompts/user/` 的本地规则打进发布包。
- `docs/` 是开发文档，不进 release zip。
- 发布脚本会删除 `prompts/user/` 和 `*.test.ts`；不要移除这道防线。
- `start.ps1` 必须保持 ASCII-safe / UTF-8 without BOM，避免 Windows PowerShell 编码误读。
- README/release copy 描述项目为 experimental interactive narrative game；当前测试重点是 FSF 绫香线，但不要把具体玩家角色作为发布默认。
- License 为 GPL-3.0-or-later；Fate / TYPE-MOON rights remain with their respective holders。

---

## 文件与命名

### 文件按职责分目录，不按类型平铺

```
engine/                # 确定性运行时引擎
  core/                # state、scene、actor、servant、economy、memory、secret 等领域逻辑
  prompt-assembly/     # prompt 组装（素材在顶层 prompts/）
  world-data/          # lookup 索引与世界数据读取

world-data/                  # 结构化世界数据、campaign preset、timeline contract

tools/                 # 工具定义与注册
  registry.ts          # 工具注册清单
  state/               # 状态领域工具
  debug/               # debug/修档工具；常规玩法不得依赖
  lookup/              # 世界数据查询工具

prompts/                # GM prompt 分层模块
skills/start-game/     # 开局规则
host/                  # pi-durable 宿主、后台任务、HTTP 服务
web/                   # 浏览器 UI（独立 tsconfig，DOM lib）
scripts/               # 打包/发布脚本
```

### 文件名：kebab-case

```
core/state.ts     ✅
core/State.ts     ❌
core/stateStore.ts ❌（应拆成 state-store.ts）
```

### 变量/函数：camelCase。类型/接口：PascalCase。常量：UPPER_SNAKE_CASE

```ts
const INITIAL_STATE: GameState = { ... };
function adjustMoney(delta: number): void { ... }
type SceneParams = { ... };
```

### 带 `_` 前缀表示有意未使用

```ts
function handleTurn(state: State, _turnIndex: number): void {
  // _turnIndex 保留给未来使用，当前不需要
}
```

`noUnusedParameters` 已开启，不用 `_` 前缀的未用参数会直接编译失败。

---

## 导入纪律

### 零副作用导入

`import "./side-effects"` 不存在于本项目中。运行与测试都用 node 原生 type stripping，不要依赖模块初始化顺序。相对导入必须带 `.ts` 后缀（node 原生运行的硬性要求）。

### type import 必须显式

`verbatimModuleSyntax` 已开启。运行时用不到的东西必须标注 `type`：

```ts
import type { State, StatusSnapshot } from "./types";

import { patchState } from "./state";
```

### 导入分组顺序

oxfmt 已配置自动排序：`type-import` → `type-internal` → `type-parent/sibling/index` → `value-builtin/external` → `value-internal` → `value-parent/sibling/index`。不要手动排——跑 `pnpm format`。

---

## 错误处理

### 不吞错误

每个 `catch` 必须做点什么——throw、log、warp。空 `catch {}` 不存在。

```ts
// ❌ 不合格
try {
  doRisky();
} catch {}

// ✅ 合格：至少 log
try {
  doRisky();
} catch (e) {
  console.error("doRisky failed:", e);
  throw e;
}
```

### 抛有意义的错误

```ts
// ❌ 不合格
throw new Error("failed");

// ✅ 合格
throw new Error(`lookup("location", "${query}"): no match found`);
```

### 不要用异常做控制流

异常是异常。不要「try 一个操作，失败表示另一种状态」——用 discriminated union 表达两种可能性。

---

## 函数设计

### 单一职责，小函数

一个函数做一件事。函数体超过 30 行 → 开始怀疑它在做不止一件事。

### 纯函数优先

能不依赖外部状态的函数，就不依赖。纯函数可测试、可缓存、可复用。

```ts
// ❌ 不纯：依赖 global state store
function getBalance(): number {
  return globalThis.__idol_master_state_store__.money;
}

// ✅ 纯：传入 state
function getBalance(state: State): number {
  return state.money;
}
```

### 不写「可能以后有用」的抽象

YAGNI。只写当前需要的代码。多余的泛型参数、未调用的工厂函数、预留的扩展点——都是死后腐烂的尸体。

---

## 死代码零容忍

`noUnusedLocals` + `noUnusedParameters` 保证函数级干净。但还要注意：

- 未调用的导出函数 → 删
- 注释掉的代码 → 删（git 里有历史）
- 「先留着万一要用」的 `world-data/*.json` 字段 → 删
- 写了但没在 `tools/registry.ts` 注册的工具 → 删或注册

---

## 注释

### 注释解释「为什么」，不解释「是什么」

代码说「是什么」。如果代码说清楚了自己是什么，就不要注释。如果代码说不清楚——**先改代码**，后补注释。

```ts
// ❌ 不合格：复述代码
// increment money by delta
money += delta;

// ❌ 不合格：该改代码
// if status is 3 it means banned
if (user.status === 3) { ... }

// ✅ 合格：解释不可见的约束
// 必须用 adjustMoney 而非直接 patch——money 是 protected path，
// 裸 patch 会被 schema guard 拒绝
adjustMoney(delta);
```

### 不写 JSDoc 废话

```ts
// ❌ 不合格：复述签名
/** Get the current status */
export function getStatus(): StatusSnapshot { ... }
```

如果 JSDoc 只说了一遍类型签名已经写明的东西——删了它。

---

## 测试

### 确定性代码必测

state migration、schema validation、lookup 索引、场景结算公式——这些确定性逻辑必须有测试。测试跑在 `pnpm test` 里，CI 不可跳过。

### 不测 LLM 行为

GM 的叙事质量、工具调用的时机——这些不写测试。不是不想，是测不了。把测试资源集中在引擎逻辑上。

### 测试文件跟源文件同目录，或放 `tests/`

```
engine/core/state.test.ts   ✅
tests/state.test.ts         ✅
__tests__/state.ts          ❌（不用 jest 目录惯例）
```

---

## 提交

### 一个 commit 做一件事

不要「修了 A bug + 重构了 B + 加了 C 字段」。拆开。

### 每步完成后 commit & push

每完成一个独立可验收步骤，必须在四项检查通过后立即 commit 并 push；不要把多个已完成步骤堆在工作区里等最后一起提交。下一步开始前工作区应保持干净，除非用户明确要求继续累积未提交改动。

### commit message 用英文 imperative

```
feat: add state rollback on session fork
fix: reject bare patch on protected money path
refactor: extract lookup index builder to shared utility
```

不要写「更新」「修」「改」这类无信息量的词。

### 提交前必须通过四项检查

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
```

一条不过 = 不能 commit。不允许 `--no-verify`。

---

## 反模式黑名单

以下模式在本项目中不存在，代码审查时看到即打回：

| 反模式 | 为什么禁止 |
| ---------------------------- | ----------------------------------------------------------------------------------- | ------------- | -------------- | --- | ----------------------------- |
| `Record<string, any>` | any 瘟疫的载体。定义具体类型 |
| `as unknown as T` | 双重断言等于放弃类型系统。写 type guard |
| `setTimeout` 做异步控制 | 用 durable 任务、hook 或工具返回值驱动 |
| mutation of function params | 纯函数不收副作用。clone 后改 |
| `!!` 做布尔转换 | 写 `Boolean(x)`——意图明确 |
| `x                           |                                                                                     | defaultValue` | 用 `??` 而非 `|     |`，除非你真的想捕获 `""`和`0` |
| 导出 mutable 对象 | `export const X = {}` 是全局可变状态。用函数包装 |
| magic number / magic string | 3.14 → `const TAX_RATE = 0.0314`。`"battle"` → `const SceneKind = { ... } as const` |
| 深层嵌套三元 | `a ? b ? c : d : e` → 用 if-else 或 lookup table |
| `import * as X` 命名空间导入 | 除非是 `import * as fs from "node:fs"` 这种标准库，否则具名导入 |
| 裸 JSON Patch 修正常规玩法 | 用领域工具；没有工具就新增窄领域事件 |
| 把 debug 工具当正常 GM 工具 | debug 只用于开发修档，正常剧情必须走领域工具 |

---

## 修改提示词 / 数据 / 引擎时的规则

- **改 GM prompt** → 保持模块分工：`settlement/system.md` 与 `render/system.md` 只放身份与最高契约；世界边界与型月硬限制在 `world-context.md`；硬规则在 `hard-rules.md`；工具路由在 `tool-policy.md`；剧情推进原则在 `principles.md`；渲染在 `render/protocol.md`；输入解释在 `input-guide.md`；输出格式在 `output-contract.md`；怎么写对白、感情和时间经过属于渲染器，结算规则只管事情会不会发生。每条规则只写一处：什么时候做写在规则文件，参数怎么填写在工具说明，谁知道什么只写在 `hard-rules.md`，查原作只写在 `tool-policy.md`；引擎会拒绝的，靠错误信息说清，不在提示词里重复。顺序写在 `engine/prompt-assembly/injection.ts`。固定规则都进 system prompt，每次请求末尾只放随回合变化的 state 投影和几行 `final-check.md`；不要往末尾加固定规则。投影出错必须抛出，不得换成一句提示继续结算。
- **改开局规则（`skills/start-game/`）** → 它只处理新游戏/重新开始/创建角色，一轮内完成初始化和开场。选项由 Web 表单收集，字段只在 `engine/core/campaign/opening-fields.ts` 声明（类型、可见范围、是否记进幕后账本），各世界线的身份与专属选项在 `world-data/opening-scenarios.ts`；校验、网页控件和 GM 材料都由声明得出，不要另写。写入 state 的规则在 `engine/core/campaign/opening-sheet.ts`，原作人物的着落由 `engine/core/campaign/canon-role.ts` 逐条核对：`world-data/canon-roles.ts` 里的人照清单，玩家另写的人由玩家或 GM 列出，缺一条都不能开局。改字段时同步 `SKILL.md` 里「读取选择」的表格。某条世界线整局有效的规矩写进 `world-data/world-rules.ts`（每次结算和后台导演都读），只在开局有用的写进 `world-data/campaign-presets.ts` 的 `openingNotes`，不要写进通用规则；消息由 `openingMessage` 拼出，只带这一局用得上的部分。必须保持public/secrets/player knowledge 分层、protagonist 从者真名防泄露、新手模式。
- **改开局助手** → 它只能查设定（本地和资料站）和改表，碰不到 Game State，也不能开始游戏；对话存在 `OpeningChatDoc`，结算、渲染和导演都不得读取。玩家发来的图片另存在 `OpeningImageDoc`，同样只给助手看，网页只收编号。网页和助手都按字段路径提交改动，规则在 `engine/core/campaign/opening-edits.ts`：玩家写过的字段只能变成建议，不合格的取值退回给模型。对话流程在 `host/opening-desk.ts`，规则文本在 `prompts/setup/system.md`，字段说明由声明生成。
- **新增工具** → 在 `tools/registry.ts` 注册；description 写成紧凑的「一行用途 + 使用边界 bullet + 禁区 bullet」，避免「必须调用场景/严禁行为」长清单诱导模型过度推理。工具应是领域事件，不是状态栏 setter。宿主先按 `parameters` 校验参数再执行，所以要容忍的写法必须写进 schema，执行函数里补救不到。不要在当前工具契约里提旧字段、旧 kind 或旧入口。
- **模型常犯错** → 先写回归测试或 JSONL 统计复现，再加工具拒绝/领域 invariant/schema 约束/迁移。不要只补 prompt。
- **改 state 结构** → 同步 initial state + schema；有已发布存档时 bump `GameStateDoc.version` 并新增相邻版本迁移和测试。只允许经迁移后访问新字段，不做运行时 fallback。
- **查 state 的代码** → 必须处理 `noUncheckedIndexedAccess` 带来的 `| undefined`——每个索引访问都有判空路径。
- **改 lookup/data** → 保留 canonical fact skeleton，避免复制 wiki prose；不要引入非 TYPE-MOON 材料污染目标世界。
- **改联网资料站** → 站点只在 `world-data/canon-sources.ts` 声明，先确认该站允许程序读取再加；请求由 `host/wiki-client.ts` 发出，解析在 `engine/world-data/wiki-page.ts`。请求里只能有原作名词，不带玩家设定或剧情。不接通用搜索引擎：会混进同人设定。
- **改后台导演** → 上下文隔离（零工具）、bare JSON + engine schema 验收、输入输出只落 gitignored 存档、失败不静默这四条必须保留；persona 只在 engine 内的 persona 模块里改。
- **改宿主（`host/`）** → 守住 ADR 0009 的不变量：未注入的结算请求在模型出口被拒；state 与工具结果同一次提交；回合只从 `fate.turn` 记录读（`host/branch.ts`），不从工具调用反推；浏览器只收 `GameView`；宿主测试不得使用 `node --test` 的默认状态槽。
- **改 release 包** → 跑打包检查，确认不含 `games/`、`runtime/`、`prompts/user/`、`docs/`、`*.test.ts`。
- **任何改动** → `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` 全过。

---

## 与 tavern2agent skill 的关系

tavern2agent 是迁移工具——它产出的代码只需要「能代表卡片逻辑」。但本项目的工程标准**远高于** tavern2agent 的基线要求。skill 迁移完之后的代码，必须在本项目的 lint/typecheck/format 三件套下归零，该重构就重构。不通过的不算「迁移完成」。
