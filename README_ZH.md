# fate-sandbox

[English README](README.md)

本地运行的型月世界观互动叙事 runtime，在浏览器里玩，底座是 `pi-durable`。

## Worldlines

开局可选 20 条世界线 preset（在开局表单里选择）：

- **Fate 圣杯战争系**：FSN 冬木（第五次）、Fate/Zero（第四次）、hollow ataraxia（五战半年后）、strange Fake 斯诺菲尔德、Apocrypha 大圣杯战争、EXTRA / EXTRA CCC、Prototype 蒼銀のフラグメンツ（第一次东京）/ Prototype OVA（第二次东京）、Samurai Remnant（江户盈月之仪）、type Redline（帝都圣杯奇谭）
- **Fate 非战争系**：二世事件簿（时钟塔）、魔法少女伊莉雅（职阶卡回收）、Fate/Labyrinth（大圣杯迷宫）
- **非 Fate 型月**：月姬（原作/重制两版）、空之境界、魔法使之夜
- **特殊模式**：幻想嘉年华（全明星喜剧）
- **自定义**：年代、城市、战争规模由开局问答确认

所有世界线都是沙盒：只提供世界结构与原作设定底盘，不锁原作剧情；玩家身份、原作主线是否发生由开局确认。

## Requirements

- Node.js >= 24
- pnpm 11
- 一个可用的模型渠道。直接复用 `~/.pi/agent` 里的 pi 登录；没有的话运行 `pnpm exec pi` 后 `/login`

## Quick Start

### Linux / macOS

```bash
pnpm install
./start.sh
```

### Windows PowerShell

```powershell
pnpm install
.\start.ps1
```

如果 PowerShell 执行策略拦截脚本，可在当前窗口临时放开：

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\start.ps1
```

然后打开 <http://127.0.0.1:4317>，给存档起名，再选世界线和身份就能开始；想细写的话，表单里还可以定主角、能力、登场人物和开场，留空的由 GM 决定。不想自己填，就在右边跟助手聊，让它查设定、改表；你自己写过的内容它只提建议，每处改动都能单独撤销。也可以发人物图或角色卡截图给它看（模型要能看图；图片存在存档里，并会发给模型服务商）。对话和图片都不会带进游戏。服务只接受本机访问。

开局使用 `high` 思考强度，之后的回合使用 `low`；模型没有对应档位时自动取相近的一档。

环境变量：`FATE_MODEL=provider/model-id` 指定新存档的结算模型（默认用 pi 的默认模型），`FATE_PORT` 改端口，`FATE_GAMES_DIR` 改存档目录，`FATE_DEBUG_TOOLS=1` 让模型可以使用修档工具（默认关闭）。

输入你要做的事，或点选建议行动。回车发送，Shift+回车换行。

- **重写这段**：正文不满意时用。只重跑渲染，不重新结算、不推进时间、不改游戏状态。
- **回到这次行动之前**：恢复到那次输入前一刻的游戏状态，原输入回填到输入框。
- **中止**：停下当前回合，之后可以重试或改写这次行动。

重写和回退都会开新分支，旧分支连同它的状态完整保留，在「分支」页切换。那里会显示每条分支走到第几轮、最后做了什么，也可以给分支起名。其余几页是状态、关系、未了的事、日志和回顾，只供查看，不算剧情动作。

想重新开局，就回到第一次行动之前，或者新建一个存档。

顶栏的「导出」把当前分支的正文存成 Markdown 或网页，可以选择是否包含自己的行动。

存档列表里可以重命名或删除存档。删除会连同所有分支一起清掉，无法恢复。

## New to Fate?

可以玩。推荐选择“新手模式”：普通人或穿越者视角进入异常，让玩家角色和玩家本人一起理解魔术世界。

第一次玩不建议直接选择复杂 FSF 多阵营中心或从者开局。更稳的开局是：

```txt
2004 年冬木市，你是不了解魔术的普通学生或临时来客。某天放学后，你在旧仓库附近看见了不该存在的光。
```

GM 应该只解释影响下一步行动的最小术语，不会要求玩家先懂 Fate 设定。

## 模型说明

本项目强依赖模型的工具调用纪律。它不是普通 prompt 角色卡：移动、过夜、花钱、受伤、揭示真名、推进 scene beat 等状态变化都应该通过工具落地。

推荐使用能稳定 tool calling、愿意根据工具错误重试的模型。模型可以犯参数错，工具会拒绝坏状态并给出可用选项；但如果模型经常跳过工具直接续写，体验会退化成普通聊天卡，状态和剧情会开始分家。

已重点测试：GPT-5.5。也测试过 Opus 4.5、DeepSeek V4 Pro。后台导演沿用结算模型。

### 双模型：结算与渲染分开

每一轮分两段跑：结算轮（工具调用、规则裁决）和渲染轮（玩家可见正文）。两轮可以用不同模型，在对局页顶栏的「设置」里分别选；正文模型和温度按存档保存。

也可以用环境变量给没有单独选过的存档定默认值：

```bash
FATE_RENDER_MODEL=provider/model-id ./start.sh
```

例如 `FATE_RENDER_MODEL=anthropic/claude-opus-4-5`。未设置时，渲染轮复用结算轮的当前模型；格式错误或模型未注册时会告警并回退。结算轮和渲染轮可以分别选择工具调用更稳定、正文表现更合适的模型。

2026-06-12 的本地盲评覆盖 5 个模型和 2 个 turn，每个 turn 每模型生成 3 轮，每个模型共 6 个样本。脚本见 `scripts/render-bench.ts`。样本量较小，结果只反映当前测试覆盖：

- 结算使用 GPT-5.5、渲染使用 Gemini 3.1 Pro 时，六个样本均分 4.3/5，其中三个为 5 分，且没有触发 lint，输出长度也较稳定。已知问题是结尾可能把伪菜单写进台词，`pseudo-menu-in-dialogue` 规则会拦截这种输出。
- Claude Opus 4.5 的六个样本均完成渲染，均分 3.2，标准差为 0.47，是本次测试中波动最小的模型。
- DeepSeek V4 Pro 在本次测试中速度和缓存表现最好，单轮成本低约一个数量级。但它的盲评得分最低，六个裸渲染样本也都触发了否定反转句式 lint。

双 pass 拆分后，两侧模型都可以先使用 `minimal` 推理档。工具序列和 packet schema 承担了结算侧的部分推理，渲染侧则从 packet 读取已完成的裁决。这通常能减少 token 用量和首 token 延迟。如果 heavy 轮的 packet 质量下降，可只提高结算侧的推理档。

渲染轮还有几个环境变量，其中温度也可以在「设置」里按存档改：

- `FATE_RENDER_TEMPERATURE=0.9` 只作用于渲染和重写调用，结算轮不受影响。默认不传此参数，因为部分模型不支持它，并会导致渲染回退为机械摘要。
- digest writer（前情提要写手）在推理模型上自动使用 `minimal` 档。压缩摘要通常不需要更高推理档。
- `FATE_RENDER_CACHE=long|none` 控制渲染轮的 prompt cache 保留时间，默认为 `short`（Anthropic 5 分钟 TTL，命中后免费续期）。实测 Claude OAuth 渠道不支持 1 小时 TTL；`long` 档会支付 2 倍写入费用，却不会延长保留时间。使用 API key 且渠道支持时再开启。

### 自定义正文 lint 规则

渲染轮结束后会跑一层正则 lint，拦截泄密、Markdown、AI 腔开场白、伪菜单、报告句等。默认规则在：

```txt
engine/audit/lint-rules.ts
```

默认规则对应的提示词说明在：

```txt
prompts/render/output-contract.md
```

如果只是玩家本地想加自己的禁词/禁句，不要改源码，建这个文件即可（`prompts/user/` 已被 gitignore）：

```txt
prompts/user/prose-lint.json
```

示例：

```json
{
  "rules": [
    { "id": "local-cliche", "scope": "anywhere", "pattern": "月光如水" },
    { "id": "no-opening-ah", "scope": "opening", "pattern": "^啊" }
  ]
}
```

字段说明：

- `id`：小写字母开头，只用小写字母、数字、`-`、`_`。
- `scope`：`opening`（首个非空行）、`ending`（结尾窗口）、`anywhere`（全文）、`per-line`（逐行）。
- `pattern`：JavaScript 正则字符串；运行时自动加 `g`/`u` flag。

规则命中后渲染器会重写一次；重写后仍命中则照常交付并记录规则。未揭示真名/宝具泄密是内置 block 规则，不能用本地配置关闭。

## Local State

- `games/`：存档，每局一个 SQLite 文件。里面有未揭示的真相，直接打开会被剧透。
- `runtime/`：导出与调试产物。结算与渲染的逐次调用上下文默认写入 `runtime/debug/<存档>/`；设置 `FATE_DEBUG_API=0` 可关闭。
- 登录凭据只在 `~/.pi/agent`，不会复制进项目。
- `pnpm export:book` 导出成书（`export:book:html` 为 HTML），`pnpm audit:session` 审计叙事纪律；默认读取最近的存档。
- 旧版（pi extension）的 `sessions/*.jsonl` 存档无法打开。

## License

GPL-3.0-or-later. See `LICENSE`. **GPL 仅覆盖代码**（引擎、宿主、工具、提示词框架）。

`world-data/` 目录不适用 GPL：其中是基于 Fate / TYPE-MOON 作品整理的同人设定数据，版权归 TYPE-MOON 及各自权利方所有，仅供非商业同人用途，详见 `world-data/NOTICE.md`。这是同人实验项目。

## Package

```bash
pnpm run pack:release
```

输出在：

```txt
dist/
```

想要一个不依赖 Node.js 和 pnpm 的单文件程序，装好 Bun 1.5 或更高版本后运行：

```bash
pnpm build:executable   # Bun 不在 PATH 里时用 BUN=/path/to/bun 指明
```

输出在 `dist/fate-sandbox-<系统>-<架构>/`，只能为当前系统编译。存档、调试快照和 `prompts/user/prose-lint.json` 放在程序旁边。程序里没有登录界面：沿用 `~/.pi/agent` 里的 pi 登录，或用环境变量提供 API key。Bun 的 AOT 编译仍是实验功能。

发布包不包含 `node_modules/`、`games/`、`runtime/`、`prompts/user/`、`docs/` 和 `*.test.ts`。
