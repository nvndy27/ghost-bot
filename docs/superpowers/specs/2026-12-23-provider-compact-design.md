# /compact uses each provider's own compaction

Status: approved. Claude is built; Codex is not yet.

## Intent
`/compact` should shrink context the way each provider already does it, with as little of our own design as possible.

## Today
- Codex keeps a real thread (`sessions.external_session_id`, `thread/resume`).
- Claude runs with `--no-session-persistence`; each turn resends at most the last 12 messages.
- Antigravity also resends at most the last 12 messages.
- `/compact` asks the model for a summary and puts it in a new conversation (uncommitted, `fix/severe-ux`).

## Approaches
1. Ask the model for a summary everywhere. One code path, but only sees what the provider was sent.
2. **Chosen:** native compaction where the provider has it, the summary as the fallback.

## Design
The app sends `/compact` as an ordinary run, so no new API is needed; other providers keep the summary flow. A native compact stays in the same conversation and adds one line, "Context compacted".

| Provider | Compaction |
|---|---|
| Codex | `thread/compact/start` on the saved thread |
| Claude | save the Claude Code session, `--resume` it each turn, send `/compact` |
| Antigravity | no native command known; summary flow |

### Claude
- First turn: `--session-id <uuid>`, saved in `sessions.external_session_id`. Later turns: `--resume <uuid>`, sending only the new message.
- Same working directory every turn, or the session is not found.
- If resume fails, start a new session with the history as today.
- Slash commands stay disabled for typed messages; only the compact call enables them.
- The transcript stays when a conversation is archived, as Ghost Bot's own messages do.
- Tool, permission and MCP flags stay exactly as they are on every turn.

## Constraints and risks
- Claude Code then keeps a copy of the chat on disk. `docs/SECURITY.md` must say so.
- Checked live on 2026-12-23: `/compact` with `--resume` compacts (4121 to 997 tokens) and is refused under `--disable-slash-commands`.
- Codex compaction has not been run either; Codex chat on Windows is blocked until `verify:codex` passes.

## Order
1. Live test of Claude `/compact` in an empty folder.
2. Claude session resume and compact.
3. Codex compact.

## Non-goals
Auto-compaction settings, a context meter, native compaction for Antigravity or the API-key providers.
