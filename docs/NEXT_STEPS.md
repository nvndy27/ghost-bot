# Next steps

Updated 2026-12-24 against local `main` (0.2.49 test-3: test-2 plus the startup fix), which matches `Downloads\GhostBot-Windows-0.2.49-test-3-x64-Setup.exe`. Everything older was replaced; it is in this file's Git history. Evidence stays in [progress](PROGRESS.md), design in [the design](DESIGN_SYSTEM.md).

## Now

| Order | Work | Done when | Needs the maintainer |
|---|---|---|---|
| 1 | Maintainer tests the installed 0.2.49 test-2: images with Claude, Codex and Antigravity in every permission mode; sending while a bot replies; terminal restore after a restart. | Each result recorded in [progress](PROGRESS.md); reported bugs fixed on a branch from `main`. | Installed app, signed-in CLIs |
| 2 | Codex 0.180 is reported as unsupported. Decide: verify 0.180 and add it, or keep refusing with a clear message. | Decision and test recorded. | Decision |
| 3 | Merge `fix/claude-task-notice` (Claude takes a left-over background notice for the reply). | Merged into `main` with its test. | Approval |
| 4 | Push `main` to `origin` and release 0.2.49. | `origin/main` equals local `main`; tag and installer published. | Approval to push and release |
| 5 | Try 0.2.53 on Windows: Close idle with a command running, step output with the real CLIs, Split in a small window. | Results in [progress](PROGRESS.md). | Installed app, signed-in CLIs |
| 6 | Review the PR for [#219](https://github.com/nvndy27/ghost-bot/issues/219) (notes on diff lines) and try it with Unikey and a CRLF file. | Merged, or changes asked. | Review and merge |
| 7 | Review the PR for [#233](https://github.com/nvndy27/ghost-bot/issues/233) (RPM updates itself). From the next release, attach `latest-linux.yml` from `ghost-bot-linux-x64` next to the RPM. Install that release by hand once, then update to the one after from the app. | The second update installs from the app and leaves no `pending` folder. | Review, release, administrator password |

## Later

- [#66](https://github.com/nvndy27/ghost-bot/issues/66): one live Antigravity model edit, then cancel and restart.
- [#122](https://github.com/nvndy27/ghost-bot/issues/122): Codex in Ghost Chat on Windows ([runbook](WINDOWS_CODEX_PILOT.md)).
- [#2](https://github.com/nvndy27/ghost-bot/issues/2): native Codex MCP mediation.
- [#4](https://github.com/nvndy27/ghost-bot/issues/4): live Teams, Scheduler, Computer Use and other gated features.
- Full automation of terminal questions, stopping only for passwords and high-impact actions.
- Windows first: no Linux or macOS packages until a Windows version is stable.
