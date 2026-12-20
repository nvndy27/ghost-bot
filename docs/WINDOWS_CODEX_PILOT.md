# Windows Codex pilot runbook (#122)

Goal: one real, ChatGPT-backed Codex chat on Windows x64, qualified separately from the offline preview. Nothing here is enabled yet.

## Status

| Gate | State | Evidence |
|---|---|---|
| Official Codex 0.172.0 executable verified, isolated profile, signed-out account discovery | Implemented, **needs the hosted Windows run** | `tests/windows-codex-auth.test.ts` (offline, passes), `.github/workflows/windows-codex-auth.yml` |
| Provider, shell, project, Git, MCP, Computer Use routes closed on Windows | Guarded | `tests/windows-gates-closed.test.ts` (source-level guard only) |
| Native Settings sign-in action | **Built in open PR #124, not merged** (conflicts with `main` in `docs/PROGRESS.md`) | hosted Windows CI passed signed-out and cancellation only |
| Tool-free text envelope check | **Built in open PR #125, not merged** | hosted Windows CI passed |
| Installable one-message Codex review | **Built in open PR #126, not merged** (conflicts in 5 files) | hosted install/start CI passed; no live account |
| Login persistence in Credential Manager, reconnect | **Not verified** | needs a standard Windows user and a live account |
| One approved short response, cancellation, restart, no API-key fallback | **Not verified** | needs a live account |

## Order of work (stop at each line until the evidence exists)

1. Run the hosted signed-out preflight (`workflow_dispatch`). Attach the log. Compare the executable checksum with the official release.
2. Land #124, #125 and #126 in order (they are stacked; rebase onto `main` first). They add the Settings sign-in action behind a pilot-only flag that is off in every shipped package. Browser login must stay restricted to official HTTPS domains and the explicit local callback already validated by the harness.
3. On a trusted Windows 11 x64 machine with a standard user: sign in, close the app, reopen, confirm the session persists through Credential Manager and that no token appears in logs, the profile directory or crash output.
4. One short approved response; cancel a second one; restart mid-run; confirm there is no fallback to an API key at any step.
5. Independent review of the exact installer before any wider use.

Note: `tests/windows-gates-closed.test.ts` guards the current closed gates. If #124 to #126 intentionally change a gate, update that test in the same PR and say why.

## Never reuse

Linux sandbox evidence, Fedora RPM evidence or the Mock-only offline preview result do not count for any Windows gate.

## Stays closed in the pilot

Native terminal, registered projects and files, Git, command and code execution, MCP, Computer Use, Live Teams, scheduler, `full-access`, and every provider route other than Codex.

## Rollback

Remove the pilot flag. The daemon rule that refuses non-mock runtime on `win32` returns the app to the offline preview. Delete the pilot profile directory and the Credential Manager entry.
