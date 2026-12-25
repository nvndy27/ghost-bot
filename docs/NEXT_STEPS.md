# Next steps

Updated 2026-12-25 for 0.2.56 (#236 the new layout, #238 discussions and pull requests). Everything older was replaced; it is in this file's Git history. Evidence stays in [progress](PROGRESS.md), design in [the design](DESIGN_SYSTEM.md).

## Now

| Order | Work | Done when | Needs the maintainer |
|---|---|---|---|
| 1 | Try 0.2.56 on Windows and Fedora with real accounts: two discussions in one group, the pull requests in Overview, every Settings page, New bot and New group, Split in a small window, Close idle with a command running, images in every permission mode, terminals after a restart, a note on a diff line typed with Unikey and in a CRLF file. | Results in [progress](PROGRESS.md); bugs fixed on a branch from `main`. | Installed app, signed-in CLIs |
| 2 | Codex 0.180 is reported as unsupported. Decide: verify 0.180 and add it, or keep refusing with a clear message. | Decision and test recorded. | Decision |
| 3 | [#233](https://github.com/nvndy27/ghost-bot/issues/233) (RPM updates itself) is in 0.2.54. Attach `latest-linux.yml` from `ghost-bot-linux-x64` next to the RPM in every release. With 0.2.54 installed by hand, update to the next release from the app. | The second update installs from the app and leaves no `pending` folder. | Review, release, administrator password |
| 4 | Merge `fix/claude-task-notice` (Claude takes a left-over background notice for the reply). The branch is not on `origin` or on the Fedora machine; it is probably still on the Windows one. | Merged into `main` with its test. | Push the branch |

## Overnight track (#259)

- [#262](https://github.com/nvndy27/ghost-bot/issues/262): A1/A2 are integrated. Verify exact combined A1+A2+A3 Linux/Windows gates, all 16 manifest-bound screenshots, normal-user mock regression, and migration/installed acceptance before merge/release. The standalone A3 head ca954d53 has green hosted gates; it is not substitute evidence for the combined head.

## Later

- [#66](https://github.com/nvndy27/ghost-bot/issues/66): one live Antigravity model edit, then cancel and restart.
- [#122](https://github.com/nvndy27/ghost-bot/issues/122): Codex in Ghost Chat on Windows ([runbook](WINDOWS_CODEX_PILOT.md)).
- [#2](https://github.com/nvndy27/ghost-bot/issues/2): native Codex MCP mediation.
- [#4](https://github.com/nvndy27/ghost-bot/issues/4): live Teams, Scheduler, Computer Use and other gated features.
- Full automation of terminal questions, stopping only for passwords and high-impact actions.
- Windows first: no Linux or macOS packages until a Windows version is stable.

- #269 A4: verify exact-head actual Hand off fixture (cancel, scoped worktrees, offline distinct-provider draft, no target run, reload/backlink, seven A4 screenshots and all prior gates); keep live source summary disabled until native no-tools policy proven. Finish independent review and all CI gates before merge.

## Shared rules (#270; branch candidate)

Approved A5 preview reads only registered AGENTS.md and CLAUDE.md, preserves unmanaged UTF-8/BOM/line endings, and binds one-time confirmation to both revisions. Single existing-file update uses the existing contained-file save path when the other is unchanged or an explicit pointer. Multi-file replacement or missing-file creation is fail-closed: no guarded cross-file CAS/rollback primitive, so no false all-or-nothing guarantee; no auto-commit. Exact real-app acceptance/screenshots remain required.
