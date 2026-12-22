# Next steps

Updated 2026-12-22 against `main` at `145ce40` (0.2.40). Each item is its own issue, branch and PR. Earlier handoffs are in this file's Git history; evidence stays in [progress](PROGRESS.md).

## Now

| Order | Work | Done when | Needs the maintainer |
|---|---|---|---|
| 1 | Safety check of Chat → Terminal (0.2.38): a permission question the pane detector does not recognise must not be answered by a sent prompt; review what untrusted terminal output can make a Skip-permissions bot send. | Tests with real Claude Code, Codex and Antigravity permission screens. | Signed-in CLIs |
| 2 | Close unchecked states: approval, error and limit screens; reopening Codex and Antigravity; resuming a past session; the embedded browser in an installed build. | Each recorded in [progress](PROGRESS.md). | Uses account quota |
| 3 | Windows ([#96](https://github.com/nvndy27/ghost-bot/issues/96)): sign in and get a real reply from each supported plan on Windows 11. See [Windows](WINDOWS.md). | Recorded against the release SHA. | Windows 11 machine |
| 4 | Embedded terminal ([#72](https://github.com/nvndy27/ghost-bot/issues/72), [#100](https://github.com/nvndy27/ghost-bot/issues/100)): independent review; physical typing, IME and a long agent session. | Physical checks recorded against the release SHA. | Administrator and keyboard |
| 5 | Packaging ([#3](https://github.com/nvndy27/ghost-bot/issues/3)): smoke test the installed RPM and a FUSE-mounted AppImage. | Both pass. | Administrator install |

## Next feature

Deepen Chat → Terminal: take agent state from what the agent reports instead of inferring it from output, then verify results before they return to Chat. Needs its own issue and scope approval.

## Later

- [#66](https://github.com/nvndy27/ghost-bot/issues/66): one live Antigravity model edit, then cancel and restart.
- [#122](https://github.com/nvndy27/ghost-bot/issues/122): Codex in Ghost Chat on Windows ([runbook](WINDOWS_CODEX_PILOT.md)). It stays off until its sandbox is checked live.
- [#2](https://github.com/nvndy27/ghost-bot/issues/2): native Codex MCP mediation.
- [#4](https://github.com/nvndy27/ghost-bot/issues/4): live Teams, Scheduler, Computer Use and other gated providers.
- Public distribution: dependency and asset rights, attribution and secret/history review ([readiness](OPEN_SOURCE_READINESS.md)).
- Design system: migrate legacy px, radius and shadow values when touching a rule, then extend `tests/design-system.test.ts`.
