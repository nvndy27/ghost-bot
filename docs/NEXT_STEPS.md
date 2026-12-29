# Next steps

Updated 2026-12-25 for 0.2.56 (#236 the new layout, #238 discussions and pull requests). Everything older was replaced; it is in this file's Git history. Evidence stays in [progress](PROGRESS.md), design in [the design](DESIGN_SYSTEM.md).

## Now

| Order | Work | Done when | Needs the maintainer |
|---|---|---|---|
| 0 | Merge the fix for narrow panes ([#326](https://github.com/nvndy27/ghost-bot/issues/326)), then build and install it on Windows: Run on a card in Split with the right panel open, for Codex and Claude. The rest of 0.2.70 was checked there. | Results in [progress](PROGRESS.md); then publish. | Review, installed app, signed-in CLIs |
| 1 | Try 0.2.56 on Windows and Fedora with real accounts: two discussions in one group, the pull requests in Overview, every Settings page, New bot and New group, Split in a small window, Close idle with a command running, images in every permission mode, terminals after a restart, a note on a diff line typed with Unikey and in a CRLF file. | Results in [progress](PROGRESS.md); bugs fixed on a branch from `main`. | Installed app, signed-in CLIs |
| 2 | Codex 0.180 is reported as unsupported. Decide: verify 0.180 and add it, or keep refusing with a clear message. | Decision and test recorded. | Decision |
| 3 | [#233](https://github.com/nvndy27/ghost-bot/issues/233) (RPM updates itself) is in 0.2.54. Attach `latest-linux.yml` from `ghost-bot-linux-x64` next to the RPM in every release. With 0.2.54 installed by hand, update to the next release from the app. | The second update installs from the app and leaves no `pending` folder. | Review, release, administrator password |
| 4 | Merge `fix/claude-task-notice` (Claude takes a left-over background notice for the reply). The branch is not on `origin` or on the Fedora machine; it is probably still on the Windows one. | Merged into `main` with its test. | Push the branch |

## Computer use and calls (#335)

1. On the maintainer's Windows, with the newest installer: a bot at work in Ghost Bot's own window, a voice chosen and downloaded in Settings, then a real call: loudspeakers and a headset, talking over the bot, a task on the computer, a question while in the call.
2. The maintainer's ear on the voices in a real call: KorvaTTS and Kokoro at 1.2x. VieNeu v3 Turbo may be tried later, and is not added before it was listened to.
3. What calls do not have yet is in [Known issues](KNOWN_ISSUES.md).

## Results in the chat (#340)

- [#340](https://github.com/nvndy27/ghost-bot/issues/340) results in the chat: try it on Windows with a real reply from Claude, Codex and Antigravity. Look there at the line counts of Claude and Codex edits, and at a PDF and a Word file opened in their app.
- [#340](https://github.com/nvndy27/ghost-bot/issues/340) output of commands in the chat: with a real Codex, watch a command that runs longer than a second and see that its lines appear; with Claude and Codex, let a test fail and look at the exit code; send a prompt to a terminal and look at the card when it is done.

## Overnight track (#259)

- [#262](https://github.com/nvndy27/ghost-bot/issues/262): A1/A2 are integrated. Verify exact combined A1+A2+A3 Linux/Windows gates, all 16 manifest-bound screenshots, normal-user mock regression, and migration/installed acceptance before merge/release. The standalone A3 head ca954d53 has green hosted gates; it is not substitute evidence for the combined head.

## Later

- [#66](https://github.com/nvndy27/ghost-bot/issues/66): one live Antigravity model edit, then cancel and restart.
- [#122](https://github.com/nvndy27/ghost-bot/issues/122): Codex in Ghost Chat on Windows ([runbook](WINDOWS_CODEX_PILOT.md)).
- [#2](https://github.com/nvndy27/ghost-bot/issues/2): native Codex MCP mediation.
- [#4](https://github.com/nvndy27/ghost-bot/issues/4): live Teams, Scheduler, Computer Use and other gated features.
- Full automation of terminal questions, stopping only for passwords and high-impact actions.
- Windows first: no Linux or macOS packages until a Windows version is stable.

- #269 A4: merged into main eee9898 after exact CI, independent review and real fixture screenshots; keep live source summary disabled until native no-tools policy proven. Main post-merge CI and 17 mock regression steps passed. No later release claim.

## Shared rules (#270; branch candidate)

Run A5 actual Settings fixture and all cumulative CI checks (37 PNGs incl. accepted A6). Verify two existing files with independent confirmation, cancellation after partial first save, fresh preview, external modification, both themes and viewport sizes. No automatic retry, rollback or Git commit; missing file creation remains gated.

- #271 A6: require exact cumulative Linux/Windows CI, all 30 PNGs and independent actual mock smoke (first/second/third, disabled save, three refusals, scope, exact Undo and relaunch), then verify real-app combined regression. A5 sequential contract approved; exact gates pending.
