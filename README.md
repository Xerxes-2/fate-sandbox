# fate-sandbox

[中文说明](README_ZH.md)

A local interactive narrative runtime for TYPE-MOON settings, played in the browser and built on `pi-durable`.

`fate-sandbox` treats the language model as an unreliable planner rather than a state store. A deterministic TypeScript engine validates domain events, advances time, protects hidden information, and records an auditable turn history. The model handles decisions and prose; the engine owns the game state.

> Experimental fan project. Fate and TYPE-MOON rights belong to their respective holders. See [License and fan-content notice](#license-and-fan-content-notice).

## Engineering overview

Each player turn runs through separate settlement and rendering passes:

```mermaid
flowchart LR
    A[Player input] --> B[Settlement model]
    B --> C[Domain-event tools]
    C --> D[Deterministic engine]
    D --> E[(Versioned game state)]
    D --> F[Direction packet]
    F --> G[Render model]
    G --> H[Prose lint and rewrite]
    H --> I[Player-visible prose]
```

The runtime enforces the boundaries that prompts cannot guarantee:

- **Domain events instead of raw patches.** Travel, wounds, purchases, secret reveals, scene objectives, and offscreen actions enter through narrow tools with schema validation and engine invariants.
- **Auditable time.** Every canonical turn carries an elapsed-time or travel envelope and records its start and end timestamps.
- **Public and hidden state.** Public facts, protagonist knowledge, and hidden canonical facts remain separate. The renderer cannot reveal an unrevealed name or Noble Phantasm through prose alone.
- **Atomic settlement.** A failed event rejects the turn batch instead of leaving a partially updated world.
- **Versioned persistence.** Saved state is a versioned document, validated against one schema before gameplay code can read it.
- **Isolated background workers.** The backstage director runs in an isolated context with no access to game state. Its bare JSON output must pass engine schemas before the main runtime accepts it.
- **Recoverable interaction.** Rerendering preserves settled facts, and rolling back restores the matching state. Both open a new branch and keep the old one. A save closed mid-turn resumes where it stopped.

The repository currently uses strict TypeScript, oxlint with type-aware rules, oxfmt, and a deterministic Node test suite. Run all four quality gates with:

```bash
pnpm typecheck && pnpm lint && pnpm format:check && pnpm test
```

### Repository map

| Path                      | Responsibility                                                                                 |
| ------------------------- | ---------------------------------------------------------------------------------------------- |
| `engine/core/`            | State, turns, scenes, actors, economy, memory, secrets, and backstage work                     |
| `engine/prompt-assembly/` | Settlement/render prompt assembly and preset loading                                           |
| `tools/`                  | GM-facing domain-event tools and world-data lookup                                             |
| `prompts/settlement/`     | Settlement policy, world boundaries, tool routing, and direction contract                      |
| `prompts/render/`         | Rendering protocol, prose rules, and output contract                                           |
| `host/`                   | Durable saves and branches, render task, background workers, model access, and the HTTP server |
| `web/`                    | Browser UI                                                                                     |
| `world-data/`             | Campaign presets and canonical TYPE-MOON fact skeletons                                        |
| `docs/adr/`               | Architecture decisions for state separation, two-pass rendering, ledgers, and the durable host |

## Requirements

- Node.js 24 or later
- pnpm 11
- A model provider configured through pi. The game reuses the login in `~/.pi/agent`; run `pnpm exec pi` and `/login` if you have none.

The game relies on disciplined tool calling. Choose a model that retries after actionable tool errors and does not skip tools when changing world state.

## Quick start

### Linux and macOS

```bash
pnpm install
./start.sh
```

### Windows PowerShell

```powershell
pnpm install
.\start.ps1
```

If PowerShell blocks the script, allow it for the current process:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\start.ps1
```

Then open <http://127.0.0.1:4317>, name a save, and choose a worldline and a role. The form also takes the protagonist, abilities, characters, and opening scene; the GM decides whatever you leave blank. You can also talk to the assistant beside the form: it looks up canon, on the reference sites too, and fills fields for you, only suggests changes to what you wrote yourself, and every change can be undone. You can send it pictures, such as character art or a screenshot of a character sheet, if its model can see images; they are stored in the save and sent to that model's provider. The chat never reaches the game. The server only accepts connections from this machine.

| Variable           | Purpose                                                               |
| ------------------ | --------------------------------------------------------------------- |
| `FATE_MODEL`       | Settlement model for new saves, as `provider/model-id`. Default: pi's |
| `FATE_PORT`        | Port. Default: `4317`                                                 |
| `FATE_GAMES_DIR`   | Save directory. Default: `games/`                                     |
| `FATE_DEBUG_TOOLS` | `1` lets the model use the state-repair tools. Default: off           |

The opening runs at `high` thinking and later turns at `low`. Models without those levels use the nearest one they support.

### Canon sources

The bundled canon data is an outline. For details, the GM and the opening assistant read these reference sites, which need no key:

| Site                                                      | Used for                                                        |
| --------------------------------------------------------- | --------------------------------------------------------------- |
| [TYPE-MOON Wiki (English)](https://typemoon.fandom.com)   | All works, split by work and route, with citations              |
| [TYPE-MOON Wiki (Japanese)](https://typemoon.wiki.cre.jp) | Relationships, terms, quotes, and original names                |
| [Mooncell (Chinese)](https://fgo.wiki)                    | Official FGO servant profiles, Noble Phantasms, and voice lines |

Requests contain only an article title or a search term. The model is told to send canon names only, never your setup or story. Without a connection, the game runs on the bundled data.

## Playing

Type what you do, or pick a suggested action. Enter sends; Shift+Enter starts a new line.

- **重写这段** renders the last turn again. It does not rerun settlement, advance time, or change game state.
- **回到这次行动之前** returns to just before that input, restores the state of that moment, and puts the input back in the box.
- **中止** stops the current turn. You can then retry it or edit the action.

Rewriting and going back open a new branch. The 分支 tab switches between them, shows how far each one got, and lets you name them. The other tabs show the current status, relationships, loose ends, event log, and recap; they never count as story actions.

To start over, go back to before the first action, or create a new save.

导出 in the top bar downloads the current branch as Markdown or a web page, with or without your own actions.

The save list lets you rename (重命名) or delete (删除) a save. Deleting removes every branch and cannot be undone.

## Worldlines

The opening form offers 20 presets:

- **Fate Holy Grail conflicts:** _Fate/stay night_, _Fate/Zero_, _Fate/hollow ataraxia_, _Fate/strange Fake_, _Fate/Apocrypha_, _Fate/EXTRA_ and _EXTRA CCC_, _Fate/Prototype_, _Fate/Samurai Remnant_, and _Fate/type Redline_
- **Other Fate settings:** _The Case Files of Lord El-Melloi II_, _Fate/kaleid liner Prisma Illya_, and _Fate/Labyrinth_
- **Other TYPE-MOON settings:** original and remake _Tsukihime_, _The Garden of Sinners_, and _Witch on the Holy Night_
- **Special mode:** _Carnival Phantasm_
- **Custom:** describe the period, city, and conflict scale in the opening form

Presets provide a setting and canonical baseline. They do not force the original plot or protagonist.

### New to Fate?

Tick 我不熟悉 Fate in the opening form and enter as an ordinary person or outsider. The game introduces a term only when it affects your next decision; it does not use franchise terminology as an implicit puzzle prerequisite.

A low-complexity first setup:

```text
Fuyuki City, 2004. You are a student or temporary visitor with no knowledge of magecraft.
One evening, you see impossible light near an old storehouse.
```

## Settlement and render models

Settlement handles tool calls and rule adjudication. Rendering turns the validated direction packet into player-visible prose. You can assign a separate render model:

```bash
FATE_RENDER_MODEL=provider/model-id ./start.sh
```

You can also pick the prose model and temperature per save under 设置 in the top bar; that choice overrides these variables. Without `FATE_RENDER_MODEL`, both passes use the active settlement model. Invalid or unavailable model IDs produce a warning and fall back to that model.

Optional render controls:

```bash
FATE_RENDER_TEMPERATURE=0.9   # Only set this when the provider supports temperature
FATE_RENDER_CACHE=long        # Default: short; other value: none
```

The digest writer uses minimal reasoning on reasoning-capable models. Both main passes can also run at minimal reasoning because the tool sequence and direction packet externalize most decisions; raise settlement reasoning for complex combat or major reveals if packet quality drops.

The project has seen focused testing with GPT-5.5, Claude Opus 4.5, DeepSeek V4 Pro, and Gemini 3.1 Pro. Provider behavior and model quality change, so treat these as test coverage rather than compatibility guarantees.

## Prose lint

After rendering, the runtime scans for secret leakage, Markdown, stock AI openings, choice menus in the prose, report-like narration, and your own patterns. It requests one rewrite on a match and shows a UI warning if the rewrite still fails.

Built-in rules and their prompt contracts live in:

```text
engine/audit/lint-rules.ts
prompts/render/output-contract.md
```

Add private rules without changing source by creating the gitignored file `prompts/user/prose-lint.json`:

```json
{
  "rules": [
    { "id": "local-cliche", "scope": "anywhere", "pattern": "moonlight like water" },
    { "id": "no-opening-ah", "scope": "opening", "pattern": "^Ah" }
  ]
}
```

- `id`: starts with a lowercase letter and contains lowercase letters, digits, `-`, or `_`
- `scope`: `opening`, `ending`, `anywhere`, or `per-line`
- `pattern`: a JavaScript regular-expression string; the runtime adds the `g` and `u` flags

Local rules cannot disable the built-in blocks for unrevealed names and Noble Phantasms.

## Local data and testing

- `games/` contains saves, one SQLite file each. A save includes hidden facts, so reading it directly spoils the story.
- `games/opening-templates.json` holds the opening forms you kept as templates. Click one in the lobby to start a new game with the same form.
- `runtime/` contains exports and debug output. Per-call settlement and render contexts are written to `runtime/debug/<save>/` by default; set `FATE_DEBUG_API=0` to disable them.
- Credentials stay in `~/.pi/agent` and are never copied into the project.

Offline tools read the most recent save, or the file you pass:

```bash
pnpm export:book        # export the story as Markdown; export:book:html for HTML
pnpm audit:session      # narrative-discipline report
```

Saves from the earlier pi-extension version (`sessions/*.jsonl`) cannot be opened.

Package a release with:

```bash
pnpm run pack:release
```

The archive appears under `dist/` and excludes dependencies, tests, local prompts, saves, runtime state, and development docs.

To build a single executable that runs without Node.js or pnpm, install Bun 1.5 or later and run:

```bash
pnpm build:executable   # BUN=/path/to/bun if it is not on PATH
```

It appears under `dist/fate-sandbox-<platform>-<arch>/` and only targets the system you build on. Saves, debug snapshots, and `prompts/user/prose-lint.json` live next to the executable. It has no login screen: use an existing pi login in `~/.pi/agent` or a provider API key in the environment. Bun's ahead-of-time compiler is experimental.

## License and fan-content notice

The engine, host, tools, and prompt framework use GPL-3.0-or-later. See [LICENSE](LICENSE).

The GPL does not cover `world-data/`. That directory contains fan-maintained setting data derived from Fate and TYPE-MOON works. TYPE-MOON and the respective rights holders retain all rights to that material. The project provides it only for non-commercial fan use; see [world-data/NOTICE.md](world-data/NOTICE.md).
