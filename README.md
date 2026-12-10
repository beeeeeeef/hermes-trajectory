# hermes-trajectory

English | [中文](README.zh.md)

A read-only Hermes Desktop plugin that shows one chat as a chronological ledger of user messages, assistant replies, and tool calls.

![Trajectory](docs/banner.png)

## Screenshots

| Ledger | Tool detail |
|---|---|
| ![Ledger](docs/screenshots/ledger.png) | ![Tool detail](docs/screenshots/tool-detail.png) |

| Plan pinned above the list |
|---|
| ![Plan](docs/screenshots/plan.png) |

## What it shows

- **History** — user and assistant text from `session.history`, including the tool calls recorded there.
- **Live detail** — while the plugin is running, `tool.start` / `tool.complete` supply tool arguments, result text, and duration. When the gateway sends `tool.progress`, the running row also shows the progress message and a percentage or `3/12` count.
- **Live text** — `message.delta` and `reasoning.delta` stream the reply and its thinking into a dashed tail under the last row while a turn runs. Deltas are buffered and painted at most once per animation frame; the tail is cleared when the turn ends, because history owns the finished row.
- **Delegated work** — when the turn hands work to child agents, a separate block lists them in task order: goal, model, tool count, tokens and duration, each marked `●` while running and `✓` when done. Children are not timeline entries — one delegate call emits dozens of frames and the timeline is capped at 100 — so the block is capped at 20 rows and cleared when the next turn starts.
- **Waiting on you** — a tool that needs approval blocks the turn without printing anything. While a turn runs the plugin polls `approval.pending` every 2 s and puts a banner pinned to the top of the pane with the command waiting for an answer; `approval.cancelled` clears it immediately. The plugin shows the queue, it does not answer it.
- **Plan** — when the agent keeps a todo list, each `todo.updated` snapshot becomes a compact plan pinned to the top of the pane, floating over the list so it never pushes entries down: `✓` done, `◐` in progress, `○` pending, `✕` cancelled, with a done/total count.
- **Honest gaps** — a tool row from history has no result or duration in Hermes's display history. It says so instead of showing an empty or fabricated output.

## Data and privacy

| Source | Use |
|---|---|
| `session.history` | messages and historical tool-call metadata |
| `tool.start` / `tool.complete` | live tool arguments, results, durations |
| `tool.progress` | live progress on a running tool row (MCP progress notifications) |
| `message.delta` / `reasoning.delta` | live reply and thinking text for the turn in progress |
| `subagent.start` / `subagent.spawn_requested` / `subagent.tool` / `subagent.progress` / `subagent.complete` | the delegated-children block |
| `todo.updated` | the plan block above the timeline |
| `approval.pending` (polled) / `approval.cancelled` | the pending-approval banner |
| `message.start` / `message.complete` | turn activity and a history refresh trigger |

It does **not** write files, make network requests, read a database, or store credentials. Entries stay in memory, capped at the latest 100 per session.

## Known limits

- Historical tool output cannot be recovered by this plugin. Only calls observed while it runs carry a result.
- A live tool is marked **failed** when the gateway reports `is_error: true` on `tool.complete`. Result text that merely looks like an error is not classified. Historical tool rows usually carry no result or error flag, so they cannot be marked failed.
- Tool results are capped in memory (2,000 characters) and are lost when the plugin reloads.
- `tool.progress` only arrives for tools that report progress — mainly MCP calls — and only while the user's tool-progress display setting is on. A row without progress just says `Running…`. Desktop never sends `tool.generating` in a form this plugin can attach to a row (its payload carries only a tool name, no call id).
- Streamed text is not an entry: it is memory-only, capped at 20,000 characters, and it is not written to history. `reasoning.delta` arrives only while the session's show-reasoning display setting is on; with it off the tail shows the reply alone.
- Child agents appear only while a turn is running one, and the block is capped at 20 rows. A finished child stays visible until the next turn starts, so the result can be read before it goes away.
- Approvals are a queue rather than an event: the gateway pushes only `approval.cancelled`, so the plugin asks `approval.pending` itself. The banner can trail the real queue by up to one poll, and it shows the first 20 entries.
- The plan is live-only: it appears once a todo tool runs while the plugin is watching, and it is not restored from history. A snapshot with an older `revision` is ignored; an empty snapshot at a newer revision clears the block.
- The plugin shows content after it is available in `session.history`; it does not treat an empty `message.start` payload as the user's prompt.
- There is no cross-device or complete durable-event replay.

## Requirements

Hermes Desktop **0.22.3 or newer**. Earlier releases either lack the canonical `tool.complete` payload (`tool_id`, `is_error`, bounded result) or, in the case of 0.22.2, the `session.history` implementation, so live tool rows cannot be built.

## Language

The pane follows the desktop app's own `display.language` — there is no separate switch. Bundles ship for `en`, `zh` and `zh-hant`; every other locale falls back to English, and a key no bundle defines falls through to the key itself. Switching the app's language re-renders the pane immediately.

## Tests

The plugin has no build step. The mock test loads `desktop/plugin.js` in a Node VM with a fake Hermes SDK:

```sh
node test/plugin.test.cjs
```

## Install (local, before catalog publication)

Copy `desktop/plugin.js` to:

```
<HERMES_HOME>/desktop-plugins/hermes-trajectory/plugin.js
```

The directory name must match the plugin id. Then enable **Trajectory** under Capabilities → Plugins. There is no build step.

## License

MIT. See [LICENSE](LICENSE).
