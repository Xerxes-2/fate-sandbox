# Host the runtime on pi-durable with a local web UI

## Decision

The game runs as its own Node process on `@earendil-works/pi-durable`, with a browser UI bound to `127.0.0.1`. The pi coding agent extension, its TUI panels, and the `pi -p` worker subprocesses are removed. `@earendil-works/pi-coding-agent` remains a dependency only for `ModelRuntime`: reading the user's existing pi login and refreshing OAuth tokens.

Each save is one SQLite file holding one Harness. A branch is a conversation. Game State is a rewindable conversation document that forks `asOf` an entry, so rewind and reroll only fork: they never rewrite history, and every branch keeps its own state. The engine sees none of this. A host opens a state slot, runs a tool inside `runWithStateSlot`, and writes the slot back.

The two passes, the secret firewall, and the settlement projection (ADR 0002, 0003, 0008) are unchanged. This decision replaces the substrate of ADR 0005 and ADR 0007 and the harvest step of ADR 0006, not their invariants.

## Invariants the host must keep

- **No uninjected settlement request.** pi-durable reports a throwing `beforeRequest` hook and then sends the original request. The Harness therefore receives a wrapped `Models` that refuses any request not ending in the final contract. Render, director, auditor, and digest calls use the unwrapped `Models`.
- **State and tool result settle together.** A tool that changes Game State stores its result in the same commit. After a crash the call replays that result instead of running the event again.
- **A turn is a record, not an inference.** Accepting a direction packet appends a `fate.turn` entry in the same commit as the tool result; the delivered prose names that entry. Rendering, history folding, the UI, audit, and export read it through `readTurns`. One player input accepts at most one packet.
- **Every director run ends in a result.** The director task judges its own output and stores a candidate or a failure in a session-scoped document, also when it times out or is aborted. A run without a result counts as still running and blocks the next one, so a missing result would stop the backstage forever. A failure is logged and retried on the next turn.
- **The engine starts the director.** `engine/core/backstage/backstage-run.ts` decides when, and the run starts in the commit that accepts the direction packet, so a task and its record in Game State exist together or not at all. The GM only adopts or ignores the candidate. An earlier design asked the GM to start runs and blocked turns until it did; that spent model attention on scheduling.
- **Workers stay hermetic.** The director is a background task: one model call, no tools, no conversation. The auditor is an in-process loop whose only tool is `lookup`. Both outputs still pass the engine schema gates, and their inputs live only in the gitignored save. Isolation is now by constructed context rather than by process, which holds because neither run is ever given a tool that reads or writes state.
- **The browser gets a projection.** `host/game-view.ts` is the only thing serialized to the client: delivered prose, accepted packet facts, and Public Game State widgets. Model text from the settlement loop is never sent. Streaming previews are redacted and hold back any suffix that could begin a secret.
- **No engine state outside a slot.** Access outside `runWithStateSlot` throws. Engine unit tests get a default slot under `node --test`; host tests disable it, because it hid exactly this class of bug.

## Consequences

- Rendering is a durable task. Closing the game mid-render resumes rendering, not settlement.
- pi packages no longer load, so `web_search` and `fetch_content` are gone. `search_canon_wiki` and `read_canon_wiki` replace them for canon only: the host client (`host/wiki-client.ts`) reaches just the sites in `world-data/canon-sources.ts`, needs no key, and sends only a title or keyword. General web search stays out, because it mixes fan fiction with canon.
- Old `sessions/*.jsonl` saves are not imported.
- pi-durable is experimental, so the `@earendil-works/*` packages are pinned to exact versions and upgraded together.
- Compaction is a pure function of the branch (`engine/prompt-assembly/settlement-history.ts`): the oldest turns fold into the deterministic digest when history exceeds its budget, and the fold point moves in large steps to preserve prompt caching.
