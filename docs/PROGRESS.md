# Progress log

## 2026-12-23: bots that could not be stopped (branch fix/stuck-runs)

- Cause (Linux): Stop sent SIGTERM once to the CLI and waited for its output to close. A program or child command that ignored it kept the turn and Antigravity's single slot. Now the process group is ended, then forced after 2 seconds. Windows already ended the whole tree.
- Tool steps settle when the run ends (daemon and saved stats), the cancel timeout has its own text, failed replies keep their reason, a running reply shows its step and time, queued messages have "Stop and send".
- Checked on Windows: typecheck, lint, window-free tests with no new failures, and a packaged copy with its own profile and a stand-in Claude (Stop, Stop and send, failed turn, unfinished step, restart). Not checked: real Claude and Antigravity, the "Waiting for" line with two real Antigravity bots, the packaged app on Linux.

## 2026-12-23: bot chat layout (branch ui/048-chat)

- One left edge for replies, steps and cards; tinted user bubbles; copy and save under each message; a long terminal prompt opens in the page instead of scrolling inside a box; Auto and Bypass are shown in the warning colour; text size and column width in the composer menu.
- Checked: typecheck, lint, chat and terminal-link tests, headless Chrome with sample data (dark, light, 520px, empty, streaming, approval). Edges differ by at most 1px. Not checked: the Electron window. `chat-conversation-context` timed out after 50 s in its Electron window; not compared with the base.
## 2026-12-23 — agent terminals come back after an update (branch fix/048-resume)

Root cause: on restart no saved terminal was live, so the layout was pruned to nothing; panes reopened only for the worktree being viewed; agents typed or switched with /resume by hand were never recorded; a failed resume silently started an empty conversation.

Also fixed: panes reopened before the Terminal view was first shown were squeezed to their minimum size and lost their first lines; a forced quit within seconds of opening a pane lost it (storage is now flushed on each change).

Now: the layout keeps each saved pane's place, every worktree's panes reopen one at a time, the running Claude conversation of each shell is recorded from ~/.claude/sessions, and a pane that cannot reopen says why with Try again / Start a new one / Remove.

Checked: tests/agent-panes.test.ts; unpacked Windows build with a temporary profile and a stand-in claude, force-killed and reopened (5 agents, 2 worktrees). Not checked: the real Claude, Codex and Antigravity CLIs; an installer update; hand-typed agents on Linux.

## Duet test findings on 0.2.46 (2026-12-23)

Branch `fix/duet-0.2.46`. Fixed: M1, M2, M3, M4, M7, M8, M9, M10, M14, M15, M16 and old 5, 13, 14, 25, 32, 34, 35, 39. Behaviour change: text shaped like a key (`sk-`, `ghp_`, `Bearer`, API key assignments) is masked before it reaches a provider. Checked: typecheck, lint, build, window-free tests (same 95 Windows failures as the base; one Codex cancellation test hung once and passed three times alone), and in an unpacked app with a temporary profile: M2, M3, M4, M7, M8, M10, M14, M16 and old 25, 32, 34, 35, 39. Not seen on the app: M1, M9 (automated tests only), old 5, 13, 14. M15 was not reproduced and has no automated test. Old 11 (group bots do not reply) is unimplemented; M5, M6, M11, M12, M13 had no content.
## 2026-12-23: group chat laid out like a bot chat (branch feat/team-chat-ui)

- Discussion and Team run use the bot chat's message, reply and composer styles. A labelled switch replaces the icon that swapped the two views, and the More menu is gone.
- The side panel is made of foldable cards that remember their state. Team run shows only when there is one, and only counts above zero. Member model settings moved into the panel.
- Checked: typecheck, lint, headless Chrome with sample data (dark, light, narrow). Eight team and computer-use tests fail the same with and without this change. Not checked: the Electron window, a live group, the updated verify scripts.

## 2026-12-23 — Group bot report N1–N15 (branch fix/group-bots, base d6321b8)

Implemented, not committed: N1–N12, N14, N15 from the 0.2.46 screenshot report. Typecheck, build and lint pass.
Non-window group/bot/approval tests: 39 of 42 pass; the 3 failures also occur without the change.
Not verified: no window test or visual check.

Live group discussion (maintainer asked for it on 2026-12-23): Codex, Claude plan and Antigravity members reply in text, read-only.
Claude and Antigravity get no folder and so no tools. Codex gets an empty temporary folder; its read-only sandbox can still read
files before the app sees the tool event and stops that reply. Team Run and private task delegation stay gated.
Walkthrough in the built app with a temporary profile: 12 mock steps passed; live runs passed with Claude plan (haiku) and
Antigravity members. Codex was not signed in there and is untested. Fixed from that walkthrough: live Claude/Antigravity members
were all refused (policy needs a folder path), and cancelling a private task could record it as failed.

Later the same day the maintainer asked for full group function, so Team Run and private task delegation now run on Codex,
Claude plan and Antigravity through the normal run path: the bot's own permission, workspace and approvals apply. Old default
team time limits (2 and 5 minutes) are raised to 10 minutes in real mode. Live app checks with Claude plan (haiku): delegation
with approval wrote a file, cancel, Team Run 3/3 steps, member model change, leave and return while running then stop, one
failing member. Codex not tested (not signed in in the temporary profile). Fixed: "@Name" reached the model as a bot id.
Statements above that live Teams stay gated are superseded.

## 0.2.47: in-app update on Windows (2026-12-23)

`electron-updater` downloads and installs on request. Releases must now carry `latest.yml` and the installer `.blockmap` beside the Setup file. Checked: typecheck, lint, update-check test, Windows build, and in the packaged app with a temporary profile that a missing `latest.yml` falls back to the browser link. Not checked: a real download and silent install, which needs a published release newer than the installed one.

## 0.2.47: attachments and a quieter chat (2026-12-23)

Branch `feat/memory-all-runtimes`. Checked: typecheck, lint, window-free tests (same failures as `main`), attachment rule tests, and in an isolated packaged app: folding, hidden terminal context, keyboard toggles, button/drop/paste attach, thumbnail, daemon rejection. Not checked: a real file reaching Codex, Claude or Antigravity, and a live streaming reply.

## 0.2.47: references for Claude and Antigravity, short titles (2026-12-23)

Branch `feat/memory-all-runtimes`. Checked: typecheck, lint, window-free tests (same failures as `main` on Windows), title and repository tests. Not checked: a live Claude or Antigravity reply that uses a note, and the new UI in a running app.

## 2026-12-23 · Several accounts per provider

**Implemented.** Settings → Accounts keeps the usual sign-in and up to four added ones for Codex, Claude and Antigravity; one per provider is in use, chosen by hand. There is no automatic switching. Each added account is a folder under `~/.config/ghost-bot/accounts`, signed in with the CLI's own login. Antigravity needs `AGY_CLI_FORCE_FILE_TOKEN_STORAGE`: without it every folder shares one keyring entry.

Checked on Windows 11 with a second ChatGPT (free) and Google (AI Plus) account: the Codex adapter and the Antigravity ACP adapter connect with each; the usual `agy` sign-in is unchanged. Claude: only folder separation is checked, no second account. Not checked: sign-in started from the app window, the Accounts screen itself, a chat reply or terminal on an added account, Linux. No prompt was sent.

## 0.2.46: bug report fixes, local Codex check (2026-12-23)

Fixes for the 0.2.42 bug report, Claude Code `/compact`, the new-version notice, `pnpm verify:codex`, the Codex Windows sandbox, foldable Plan usage, grouped terminal chips and aligned title-bar icons. 0.2.45 was built locally and never released. Still partial or open from the report: images and attachments, per-file commit diff, message-content search, one terminology, console redaction (kept on purpose).

Checked on Windows 11: typecheck and lint; tests that open no window (94 fail as on main, plus the `/compact` test whose fake Claude is a Unix script); the five live Codex 0.180.0 probes; the packaged app with a temporary profile for chat rendering, Plan usage folding and title-bar alignment. Not checked: `/compact` and Codex chat with a real account in the app, grouped chips, the update button against a published release.

## 0.2.47: new version notice (2026-12-23)

State: Implemented. The installed app asks GitHub for releases at start and every 6 hours and shows an `Update x.y.z` button in the title bar; clicking opens the Windows installer download (release page elsewhere) in the system browser. Nothing is downloaded or installed by the app. Unit tests cover version and link choice. The button was not seen in an installed build.

## 0.2.44: mode confirmation, chat links, grouped progress, Windows icon (2026-12-23)

The Auto / Skip permissions confirmation is a Main-owned modal window (`electron/mode-confirm.ts`) instead of the system dialog. A React modal was rejected: the chat page shows untrusted model output and must not be able to answer it. Auto is remembered in `permissions.json` at the maintainer's request; Skip permissions asks each time. A `data:` page cannot signal through `#` links, so the two buttons are links Main stops before they load.

Chat links did nothing because the app window denies every new window. That handler now sends http(s) links to the in-app Browser, and the window's `context-menu` offers the app Browser, the system browser or copying the address.

The Windows executable kept the Electron icon because `signAndEditExecutable` was off. It is on again with `build/icon.ico`, rendered from `build/icon.svg`. Packaging on Windows therefore needs the symlink privilege (Developer Mode or an administrator, as on CI) the first time electron-builder unpacks its tools.

Checked on Windows 11 in the built app with a temporary profile: every confirm and cancel path, Escape and Enter, both themes, the remembered answer and turning it off; left and right click on an injected link to a local server, tab reuse, the four-tab limit and a collapsed panel; the icon read back from the built executables. Grouped "In progress" rows were not seen with a running bot.

## 0.2.43: Windows fixes and plan models (2026-12-23)

Reproduced first on Windows 11. Browser proxy: a client reset during a CONNECT tunnel was an unhandled socket error in Main (regression test in `alpha2e1-workspace-browser.test.ts`). Terminals: `node-pty`'s output worker raised an unhandled `write EPIPE` when a printing shell was closed, which ended the supervisor; Main then never started another.

KaTeX was added because LaTeX needs a real parser. Only its MathML output is used, built as React elements, so there is no HTML injection, stylesheet or font.

Closing a pane no longer waits for the process tree, and the Sessions tab keeps its last list while reading. `@xterm/addon-webgl` (same publisher and version line as the installed xterm) replaces the DOM renderer, which stuttered on a full coloured screen; context loss or no WebGL falls back to DOM. Checks that read HTML rows need the DOM renderer. `--disable-webgl` had no effect on the packaged Windows app (CI failed on it), so the Windows check refuses the `webgl2` context in the page instead. The Linux verify scripts still pass the flag and were not re-run. Lag was not measured.

Model lists come from Claude Code's `initialize` answer and Antigravity's ACP session options. Neither sends a prompt.

## 2026-12-22: unused code and stale documents removed

Deleted the unmounted chat file tree, editor and tab modules with their two tests, an unloaded stylesheet, unused CSS rules, mock lists and Computer Use contract types, the offline prototype, `design/avatars/` and the Phase 0 kickoff documents. The reference screenshots are no longer tracked; they remain in Git history. Rewrote the test plan and the app READMEs. Includes the #69 documentation update from PR #201. No behaviour change intended.

## 0.2.42: quieter tool calls

Tool calls and Bot activity are folded.

## 0.2.41: Antigravity turns queue

A second turn waits instead of failing.

## 2026-12-22 — roadmap and backlog cleanup (#69)

Rewrote next steps against 0.2.40, updated the v0.2 roadmap states and corrected two stale terminal entries in known issues. Closed #68 and #74 on existing evidence (PR #145, #153, #162). Documentation only; no tests were re-run for the features described.

## 0.2.39: command modes are saved

The composer now sends Auto and Skip permissions to Main.

## 0.2.38: chat drives the terminal

Prompt card, wait and report back, y/N and password left to the user, terminals in Details.

## 0.2.35: tidier Chat panel

Usage bars, memory and document tiles, one project card.

## 0.2.34: Settings cleanup

Three subscriptions on Accounts, folded MCP form, larger window.

## 0.2.33: useful Chat details panel

Context tab merged into Details with a context meter and bot activity.

## 0.2.32: workspace menu

Restyled the title bar workspace menu.

## 0.2.31: square terminal sheet

The rounded workspace corner clipped the focused pane outline.

## 0.2.30: API providers hidden in the chat box

The composer kept its own provider list; it now hides Claude API and Gemini unless the bot uses one.

## 0.2.29: Antigravity command modes and one-line start row

Antigravity chat offers Auto and Skip permissions behind a warning (Claude Auto/Bypass show it too). Empty view row fixed.

## 2026-12-22 — 0.2.28 Antigravity switch and provider list

The sandbox check is unchanged; only the carried-over permission and its message changed. Claude API and Gemini API are hidden, their adapters remain.

## 2026-12-22 — 0.2.27 terminal frame

xterm 6 paints a black layer under the padding added in 0.2.26; it is now transparent and the frame takes the terminal theme colour. Project pictures are queued.

## 2026-12-22 — 0.2.26 title bar and Settings

Toolbar moved into the window title bar (no more row above the terminals, shell choice now only in Settings), room below the last terminal row, repository owner pictures for projects, and tidier Settings: Terminal has its own page, permissions are under Permissions, Usage shows Claude, Antigravity and ChatGPT, and Kimi is gone from the provider lists. Project pictures are fetched from github.com by Main; only the owner name is sent. Claude chat also gets Plan, Ask, Accept edits, Auto and Bypass (live CLI checks of the folder limit and the approval card; command modes are Claude-plan only), and receives recent terminal output.

## 2026-12-22 — 0.2.25 worktree cards and New dialog

Orca-style sidebar: worktrees as cards under their project with one row of terminal chips (spinner while working, tick when idle), and a New dialog that creates a worktree, opens a folder or starts a new project. Git runs from Main with repository hooks off; creating a worktree asks first unless Git actions are allowed.

Checked: typecheck, lint, unit tests, four UI tests, installed RPM. Working state is inferred from steady terminal output, not reported by the agent.

## 2026-12-22 — 0.2.24 compact sidebar

Compact left sidebar: one line per terminal with a status dot; the Files row is gone (Files stays in the right panel) and the external terminal is removed from the UI (its main-process handler is unreachable and left for a follow-up). The top bar is icons only, and a project opens with the system shell when terminals are allowed.

Checked: typecheck, lint, panel shell and system terminal tests, installed RPM screenshot.

## 2026-12-22 — 0.2.23 right panel and sidebar

The right panel is Git / Files / Sessions / Browser (the Details tab is gone; its terminal actions moved to the left sidebar), session rows show the last reply, sidebar rows carry agent marks, and the Antigravity mark is the app's own.

Checked: typecheck, lint, panel shell, browser and session tests; installed RPM screenshots. Not checked: the embedded browser loading a real page from the installed build.

## 0.2.22 (2026-12-22) — Chat and Terminal linked, sessions and usage; scored 9.5/10

Right panel Git/Files/Sessions/Details, first-run permissions, usage chips with a details panel, past Claude Code and Codex sessions with resume, agent panes reopened on their conversation after a restart, `/clear`, `/output` and "Send to terminal" in Chat. The installed build scored 9.5/10 (mean 9.48: A 9.5, B 9.5, C 9.4, D 9.5, E 9.4, F 9.6). Reopening was checked with a real Claude session. Not checked: reopening Codex or Antigravity, resume of a real past session from the list, the embedded browser, approval/error/limit states.

## UI redesign, wave 12 (2026-12-22) — Tested on the installed app, scored 9.5/10

Relaunch in the agent pane menu, one thin chevron on every select (Settings too), pane menu without stray icons. The installed 0.2.21 scored 9.5/10 on the independent rubric (A 9.4, B 9.5, C 9.4, D 9.5, E 9.6, F 9.5). Open nits: dim Markdown list markers, no end-of-file cue in the editor, heavy 2px focus ring at 1100px, repeated time stamp in Chat, empty band in the Git panel. Not judged: approval, error and limit states, hover, measured contrast, a nested file in the editor.

## UI redesign, wave 11 (2026-12-22) — Tested on the installed app

Commit box docked at the bottom of the Git panel with a divider, open file in Changes keeps full text colour with an accent bar, editor path prefix, Chat divider reads Today, bot card button labelled Configure. The installed 0.2.19 scored 9.4/10 on every screen. Known gaps: no Restart for an exited agent pane (the Agent menu relaunches it), thin Markdown colours, Settings and narrow screens not re-shot after the select change.

## UI redesign, wave 10 (2026-12-22) — Tested on the installed app

The Terminal editor shows syntax and Markdown colours with an aligned gutter and a path line; selects use one thin chevron; the open file in Changes is highlighted, not underlined; project names in the Chat sidebar have a tooltip. The installed 0.2.17 scored 9.2/10 on every screen; the target is 9.5. Known gaps: no Restart for an exited agent pane, the Git panel is empty under few changes, repeated time stamps in Chat.

## UI redesign, wave 9 (2026-12-22) — Tested on the installed app

One select style with a chevron, no duplicate System Terminal button in the Git panel, labelled Font row, more parallel file listings in the daemon. The installed 0.2.16 scored 9.0/10 on every screen including the light theme; typecheck and lint pass, CI runs the suites.

## UI redesign, wave 8 (2026-12-22) — Typecheck and lint only; CI runs the suites

Plain wording for shell access and Data & Context, Diagnostics folded away, one select style, Git list kept across tab switches, aligned editor gutter, stacked project actions. The installed app scored 8.2/10 before the last four edits; those were not re-shot.

## UI redesign, wave 7 (2026-12-21) — Tested

Usage and Permissions entries in Settings with readable limits; agent menu closes by itself; editor line numbers, wrap and path; terminal contrast on light theme; empty chat suggestions; bot read access folded in the Git panel. Every screen of the installed app was captured on a real repository.

## UI redesign, wave 6 (2026-12-21) — Tested

One header row with an Agent menu; A/M/D letters and Stage all (the list comes from the daemon's verified snapshot, protected files are skipped); word and syntax highlighting in diffs; the chat side panel shows the linked project's branch and changed-file count. Not done: commit graph, plan usage.

## UI redesign, wave 5 (2026-12-21) — Tested

Full-height change list, one-line history, no git preamble in diffs, chat panel without the repeated summaries and empty box, project add buttons on hover. Independent score of the installed app on a real repository: 6.6/10 (mockup 9.1). Open: merged header rows and one launcher menu, M/A/U letters and Stage all, chat work context, syntax and word highlighting.

## UI redesign, wave 4 and terminal start fix (2026-12-21) — Tested

Diff has its own centre tab, line numbers, previous/next, wrap and stage file; Git panel is flat; empty sidebar lines are gone; the chat Details panel opens by default. Fixed: opening a terminal was refused with "inspection is busy" while the tree or Git panel was loading (reproduced 2/2 on a real repository, 2/2 pass after). Independent score of the installed app: 6.3/10.

## UI redesign, wave 3: centre diff and status bar (2026-12-21) — Tested

A file diff opens over the centre area (closes with its button or by changing centre tab; stays in the Git panel while the Browser tab is selected). A status bar holds the branch, shell trust and running terminal count. Settings and dialogs are unchanged; Usage, discard and per-hunk staging are not implemented.

## UI redesign, wave 2: sidebars and Git panel (2026-12-21) — Tested

Chat rows show the last message and its time; the All/Bots/Groups filter is gone and personal teams are headed "Groups". The project tree marks files with uncommitted changes (from the Git panel, so only after it has loaded). The Git panel puts the commit box first and uses icon stage buttons; the inspector tab is "Git" and no longer repeats headings. Not in the app: discard changes, per-hunk staging, M/U letters.

## UI redesign, wave 1: shared shell (2026-12-21) — Tested

The owner approved the mockup on branch `design/layout-mockups` (`design/mockups/index.html`). Wave 1 replaces the icon rail with one top bar (brand, Chat/Terminal switch, window controls), keeps Settings at the foot of each sidebar, and draws the work surface as an inset sheet. Not yet done: sidebar contents and right panel (wave 2), centre area, dialogs and status bar (wave 3). Not in the app: command palette.

## Issue #68 — authenticated GitHub push (2026-12-21)

- **Tested** on `7c0f532`, development build on Fedora, with the maintainer's approval, a temporary app profile, the existing `gh` sign-in and a private disposable repository.
- Through the Changes panel: stage, commit and push a feature branch. The remote ref matched the commit shown in the confirmation, and the remote `main` did not move.
- Cancel left the remote unchanged. Push was disabled on `main`. When another commit reached the remote branch while the confirmation was open, the push was refused and that commit was kept.
- The confirmation was answered by the test script, which first checked the repository, branch and commit in its text. A person did not click the native dialog, and the installed RPM was not used.

## v0.2 baseline check (2026-12-20)

- **Tested** on `cec8060`: lint, typecheck and build pass; root tests 297 total, 295 pass, 0 fail, 2 opt-in skips; package tests pass. Electron files ran serially on private X11 displays. Hosted CI passed on the same SHA. No live inference, installed RPM or physical keyboard check was run.
- The [completion plan](NEXT_STEPS.md) lists the remaining work.

## Issue #133 — post-v0.2 cleanup

**Implemented.** Removed renderer files left from the retired Alpha.2 Workspace Panel that nothing imports (`ScopedTerminalModal`, `WorkspacePanelShell`, `WorkspaceDiscoveryPanel`, `WorkspaceFilesTab`, `WorkspacePlaceholderTab`, `workspaceDiscoveryClient`, `workspace-files.css`). `workspaceFilesStore`, `workspaceTabs` and the editor/file-tree types they use stay because Alpha.2 tests import them. `build-rpm.mjs` now makes the installed app directories traversable for every RPM variant. Removed the unused electron-builder `rpm:` block and the retired `build/96-windows-alpha` workflow trigger. `CLAUDE.md` no longer points agents to the Phase 0 kickoff prompt. Lint passes locally; offline CI is the acceptance gate.

## Issue #72 — reviewed daily-profile PTY candidate

**Implemented; installed acceptance blocked.** On provisional base `0ed95aa` (#116), the normal packaged profile may host the existing human PTY without changing provider configuration, only after separate exact-package daily-profile approval. The offline review mode stays isolated. Focused mode/authority tests, the disposable real Bash/Fish admission harness and a sandboxed unpacked normal-launch denial check passed. This is not an installed PTY or provider coexistence pass.

## Issue #72 — refresh installed terminal acceptance

**Tested (negative lane); Blocked (installed PTY).** On provisional stack base `70e1ac7` (#115), ported the installed test from the older #77 checkpoint to the current one-click consent, split layout, and shell picker. The exact installed Fedora RPM starts with no native or fixture bridge in a fresh normal-launch test profile; the positive installed lane returns exit code 2 without independent approval. No runtime code, approval, installed package or user profile was changed.

## Issue #68 — Ghost Terminal Git actions

**Tested**. The Fedora disposable Electron flow verified native cancellation, stage and unstage of a named file, exact commit content and history, a protected main-branch push button, and unchanged neighboring worktree. The Git transport suite verified a real write to a disposable bare repository, refusal of a negotiation-time remote race, unsupported upstream/config rejection, and an anonymous, read-only GitHub HTTPS probe. A read-only eligibility check also succeeded on the large maintainer checkout after excluding generated artifacts. No real checkout mutation or authenticated GitHub write was performed. See [Git actions](V02_GIT_ACTIONS.md) for scope and remaining platform/credential limits.

## Issue #111 — Invalid UUID when saving an Antigravity bot

**Tested** in a disposable Fedora Electron profile. The same bot-update IPC returned `Invalid UUID` before the change and successfully saved the seeded bot afterward. Check, authorize, and revoke use the shared bounded BotId schema; grant checks still require an existing active bot and a previously authorized directory identity. A valid grant for the same folder can be reused for the current session only. Untrusted folders still require native consent. Daemon protocol, focused restored-account tests, and the Context Electron test also passed. No live prompt or grant to a user's real project was sent.

## Issue #106 — one confirmation for starting a shell

**Tested** on Fedora with the real disposable PTY. The first **New terminal** opens the existing folder-specific native dialog directly. Cancel opens nothing; **Remember This Folder** opens the pane and skips additional dialogs for the same still-trusted directory. Another checkout remains untrusted. No AI or provider permission is inferred from shell trust; the review gate for real projects is unchanged.

## Issue #105 — restore Antigravity account availability

**Tested** on Fedora. The ordinary app restored the existing Codex ChatGPT session and discovered models. In a separate ordinary Electron profile, an explicit Antigravity connect used the existing official CLI login; after a full exit and restart, the first status read verified the same subscription tier without another connect. The profile stores only a boolean opt-in, not account secrets or workspace write grants. No prompts or billed inference were sent. Disposable terminal windows now identify themselves as offline and do not offer a misleading provider connect action.

## Issue #102 — shell picker in Ghost Terminal

**Tested** in the Fedora disposable workspace. Selected Fish from the toolbar and opened an embedded pane, checked the real working directory and file IO, then selected Bash and split. The first pane stayed Fish and the new pane ran Bash. OS default maps the login-shell entry to a reviewed Bash/Fish profile, never to an arbitrary executable. This does not change native admission or the external terminal launcher.


## Issue #100 — v0.2 main integration candidate

**In Progress.** The draft consolidates the v0.2 stack at `9dd7095` against `main` at `bae6304`. Verified the built baseline on Fedora 45 GNOME/Wayland with an isolated Electron profile and the real embedded PTY in a disposable checkout: matching `pwd`, shell output, local write/read and Split Right. Native dialog interaction was automated for that test. The maintainer’s manual check and hosted checks on the final candidate remain open. The system-installed native admission prerequisites are not present; no regular-project shell or Windows live provider is claimed.

## Issue #58 — v0.2 Chat UX polish, themed composer popovers, cross-provider continuity & dynamic effort

**Tested** (local interactive Electron + live Codex subscription metadata **Verified**) on branch `feat/58-v02-chat-ux-multi-provider` (issue [#58](https://github.com/nvndy27/ghost-bot/issues/58), stacked cleanly on `53f39116836f909264c93548e99417df4ded661e` without touching uncommitted parallel Agent 2 workspace-browser changes).

Implemented changes included on this stack (`480b76d..HEAD`):
- `480b76d`: Compact 6-section Settings UI (`General`, `Accounts`, `Data & Context`, `Tools`, `Security`, `System`), quota window bars (`5h`, `Weekly`), expandable provider accordions, unified row switches/toggles.
- `37119db`: Fixed `useModalDialog` keystroke focus stealing (`onClose` ref + `initKeyRef`) in `BotEditorModal` and `TeamEditorModal`.
- `91fbd0f`: Enlarged `BotAvatar` and `TeamAvatar` sizing across desktop surfaces and aligned `.gb-assistant-prose` padding.
- `0f665d4`: Added `Ctrl+=`, `Ctrl++`, `Ctrl+-`, `Ctrl+0` (and numpad) zoom shortcut handling (`apps/desktop/electron/zoom.ts`, `tests/zoom-shortcuts.test.ts`).
- `32a4397`: Replaced native `<select>` composer controls with upward-opening themed popovers (`ComposerMenuSelect.tsx`) and narrowed inline composer providers to `Codex`, `Claude`, `Gemini`.
- `e35cd13`: Preserved canonical `sessionId` history across cross-provider/multi-model switches (`codex` <-> `claude-api` <-> `gemini-api`) without erasing chat history, updating per-turn history provenance/model attribution in `apps/daemon/src/sessions/orchestrator.ts` (`tests/cross-provider-chat.test.ts`).
- `53f3911`: Flattened sidebar `.gb-project-block` / `.gb-project-toggle` / `.gb-bot-item.active` borders so project trees render seamlessly without nested box outlines, added `BotEffortSchema` across `packages/shared-types/ipc.ts`, `apps/daemon/src/bots/repository.ts`, `apps/desktop/src/state/providerCatalog.ts`, `BotEditorModal.tsx`, `ChatComposer.tsx`, and `App.tsx` so Codex exposes all discovered efforts (`Low`, `Med`, `High`, `XHigh`, `Max`, `Ultra`) while providers without efforts (`Claude`, `Gemini`) hide/disable effort controls cleanly (`tests/provider-effort-levels.test.ts`).

Security & scope notes: No database migrations altered (`0001–0016` preserved); no new external dependencies added; existing permission, credential, sandbox, and live-inference boundaries preserved (`full-access` remains fail-closed/gated).

## Windows Codex account-only preflight (#122)

Implemented a native Win64 development harness that verifies the exact OpenAI Codex 0.172.0 executable, isolates the profile environment and exercises signed-out account discovery/restart without invoking a turn. Browser login responses are validated against official HTTPS domains and an explicit local callback. The hosted Windows acceptance run is still required; no installer and no live account were used.

## Issue #96 — Windows x64 offline preview lane

**Implemented** beside the Linux release path on provisional base `7fdeb63`. Added unsigned per-user NSIS packaging, a manual native Windows install/startup smoke workflow, strict authenticated IPv4 loopback for the owned Windows daemon, and explicit offline-only capability messaging. Linux Unix-socket startup and native admission gates are retained. See [Windows offline preview](WINDOWS.md) for evidence and limits.

## Issue #87 — In-app Browser in Ghost Terminal

**Tested** on provisional base `a9c728b`. The Browser tab in Ghost Terminal and Chat’s Browser inspector host the same app-window session. Only a visible surface owns the embedded viewport. Switch tabs or modes without another browser login, keep terminal panes running, and hide the native view while a modal is open. Public hostname shorthand defaults to HTTPS; supported loopback shorthand defaults to HTTP. Existing Browser proxy, scope, request policies and renderer sandbox are unchanged.

Validated in a private Fedora Weston/Wayland Electron session with separate app data and unavailable secret store: localhost, cross-origin-request refusal, switching modes and dialogs, back/forward, mobile width, screenshot, console redaction, view disposal, and public `https://example.com/`. This was a development build, not the exact v0.2 release install.

## Issue #76 — Remove Ghost Terminal workspaces

**Tested** on provisional base `f71d072` (#75). The added workspace tabs can be removed; a tab with embedded sessions asks before stopping them. The default workspace remains. Project removal asks in a native dialog, stops only its owned embedded sessions, then unregisters the project and retires trust and pending permits. The checkout, Git metadata and Ghost Chat are untouched. A missing or changed checkout can be unregistered without opening it.

- Shared one list refresh per project-change event across Chat, Terminal and Settings. Independent duplicate reads could exhaust the daemon’s two I/O lanes, leaving one view stale.
- Focused checks: `node --test tests/v22-project-registry.test.ts` (20 passing), including native cancellation and refusal when cleanup is uncertain.
- Desktop acceptance: `node scripts/verify-workspace-remove-desktop.mjs`. Normal app uses a disposable Git checkout; live embedded cleanup uses the explicit disposable PTY fixture, not the release install.

## Issue #64 — Redesigned Provider & Model chips and popovers

**Verified** (live Codex subscription discovery + Electron dark/compact UI inspection) on branch `feat/64-provider-model-selector-polish` (issue [#64](https://github.com/nvndy27/ghost-bot/issues/64), stacked on `208ad32`).

- Redesigned `ComposerMenuSelect.tsx`, `ChatComposer.tsx`, and `tokens.css` so `Provider`, `Model`, and `Reasoning effort` render as clean, separated chips (replacing the single bullet-joined pill).
- Enriched `Provider` popover with connection dots (`Ready` / `Opt-in` / `Offline`), provider subtitles (`ChatGPT subscription`, `Anthropic API`, `Google Gemini API`), and an `Accounts` header shortcut; enriched `Model` popover with quick search filtering (`>= 5` models), capability hints (`Low – Ultra`), and `Fast` badges.
- Eliminated stale cross-provider model fallback (`GPT-*` no longer stays displayed on `Claude`/`Gemini` when no provider models are loaded; the Model chip shows `Connect account` / `No models` and opens an explanatory popover with an `Open Accounts & Models` action).
- Maintained single-row alignment on compact `1080×720` windows (`provTop=674`, `modTop=674`, `permTop=674`) with both sidebars open.

## Issue #62 — Responsive left/right panels & single-row composer on compact screens

**Verified** (built Electron multi-panel compact capture at `1080×720`) on branch `feat/62-responsive-panels-compact-composer` (issue [#62](https://github.com/nvndy27/ghost-bot/issues/62), stacked cleanly on `181909b`).

- Added `@container` responsive queries (`gb-shell`, `gb-right-panel`, `gb-center`) in `apps/desktop/src/styles/tokens.css` so compact or zoomed windows proportionally constrain `.gb-left-sidebar` (`<= 240px` below `1240px`) and `.gb-workspace-slot` / `.gb-right-panel` (`<= 290px` below `1240px`), widening the center chat column cleanly while preserving RightPanel tab/card readability.
- Tightened `.gb-composer-footer`, `.gb-composer-runtime-pill`, `.gb-composer-fast-pill`, and `.gb-composer-menu-trigger` spacing below `640px` and `580px` container width (compacting `Fast` to its icon with tooltip and adding `margin-left: auto` on `.gb-composer-inline-controls`), keeping all composer controls aligned on one row at `1080×720` (`leftW=206px`, `centerW=545.9px`, `rightW=278.1px`, `providerY=676.5`, `permY=673.5`, `sendY=673`, single-row tabs `Preview | Browser | Context`).

## Issue #60 — Prompt queue during streaming and background task/terminal indicator

**Tested** (Electron mock-daemon + built renderer E2E & unit tests) on branch `feat/60-prompt-queue-background-activity` (issue [#60](https://github.com/nvndy27/ghost-bot/issues/60), stacked on `a289b57`).

- Added per-session / per-bot follow-up prompt queue helpers (`apps/desktop/src/state/promptQueue.ts`) and kept `<textarea>` enabled in `ChatComposer.tsx` during streaming (`isStreaming`) with a live `Queued (N)` preview strip (`Edit`, `Remove`, `Clear`) plus side-by-side `Queue next prompt` (`ArrowUp`) and `Stop generation` (`Square`) actions in `ComposerSendButton.tsx`.
- Refactored `dispatchBridgePrompt` and `dispatchMockTurnForBot` in `apps/desktop/src/App.tsx` so queued prompts auto-dispatch sequentially only on normal `completed` completion of the prior run for that `(botId, sessionId)` (including migrating `pending:<botId>` items into created `session:<id>`), while pausing safely without data loss on `cancelled` / `failed` / `interrupted`.
- Added live background activity aggregation (`collectBackgroundActivity`) combining active chat runs (`activeRunBySession`, `sessionsByBot`), active `PrivateTaskChatRecord` tasks, polling `WorkspaceOutput` running non-chat commands (`listWorkspaceOutput`), and active Ghost Terminal PTYs (`Workspace.tsx` `onTerminalSessionsChange` -> `DesktopShell.tsx`), surfacing a rail status dot on `Ghost Terminal` and a clickable `ChatHeader.tsx` `background-activity-pill` + popover jumping directly to the running chat, task, Output tab, or Terminal.

Evidence: `pnpm lint`, recursive `pnpm typecheck` (`11/12` including `tsconfig.electron.json`), `pnpm build`, `node --experimental-strip-types --test` (10/10 across `prompt-queue-background-activity`, `provider-effort-levels`, `cross-provider-chat`, `ui-preferences`, `zoom-shortcuts`), and interactive Electron/renderer verification (`verify-v18-queue.mjs` + visual inspection of `ghost-chat-v18-queue-and-activity.png`) passed. Zero live paid inference was consumed.

## Modal Focus Preservation Fix (v0.2 branch)

**Tested** on `feat/v0.2-workspace-separation` after `480b76d292e9a7eaae9f8f4ebc88d795ee2cb570`. Fixed the focus-stealing regression where typing one character in `Bot name *` inside `BotEditorModal` triggered `useModalDialog`'s `useEffect([open, containerRef, onClose])` via un-memoized `attemptClose`, pulling focus back onto `Close bot editor`. Updated `apps/desktop/src/hooks/useModalDialog.ts` to track `onClose` via `useRef`, honor `[data-autofocus]` when `container` does not yet contain focus, and only run open/close focus effects on `[open, containerRef]`. Added `initKeyRef` guards in `apps/desktop/src/components/BotEditorModal.tsx` and `apps/desktop/src/components/TeamEditorModal.tsx` so parent background updates do not reset form fields mid-edit.

## Desktop Settings Complete Redesign (v0.2 branch)

**Tested** on `feat/v0.2-workspace-separation` (following `8c989fac01c55addd9b1a0c6a86e75dca0be06d4`). Rebuilt the Settings dialog into a compact ChatGPT-like 6-section layout (`General`, `Accounts`, `Data & Context`, `Tools`, `Security`, `System`) with segmented sub-tabs (`Connections | Usage | Models`, `Memory | Knowledge | Privacy`, `MCP & Skills | Routines | Browser | Terminal`), extracting `apps/desktop/src/components/SettingsAccountsSection.tsx` for primary subscription/quota status (`5h` and `Weekly`) plus single-line collapsible accordions for optional API/local runtimes. Fixed `.gb-setting-row` checkbox collapsing, styled row toggles as crisp pill switches, unified embedded settings controls (`McpSettingsSection`, `KnowledgeSettingsSection`, `MemorySettingsSection`, `RoutinesSettingsSection`, `ComputerUseSettingsSection`, `ProjectSettings`) under `apps/desktop/src/styles/tokens.css`, and preserved all `App.tsx` `initialSection` deep-link routes and existing security/consent gates.

Verification after final edits: recursive `pnpm typecheck` (`11/12` workspace projects with typecheck scripts), `pnpm lint`, and `pnpm --filter @ghost-bot/desktop build` passed; interactive Electron E2E (`verify-settings-e2e.mjs`) passed across Theme switching (`dark`/`light`), `reducedMotion`, all 6 tabs/sub-tabs, provider accordion expansion, Knowledge toggle bounding boxes, and `Escape` dismissal; live ChatGPT/Codex Electron capture verified connected `Plus` status with `5h`/`Weekly` quota bars. On the broader legacy `node --test` run of 16 test files, 52/56 tests passed; 4 pre-existing `feat/v0.2-workspace-separation` mismatches unrelated to Settings remain (`alpha1a` & `phase-3d3-mcp` asserting 15 migrations vs 16 on branch; `alpha2a-workspace-panel-shell` asserting legacy `rightWidth === 285` and initially open Workspace panel vs default `340`/`rightCollapsed: true`).

## Unified Alpha.1 and Alpha.2

The integration candidate preserves main `815023b7dc134fe5fc4037ccf434db2ae3d34b1f`, Alpha.1 PR #44 at `c9d332d39d1df4a2429d52c7dbba94bb5444db34` (including PR #42 at `bdb6c75d37fcab1d38473cdd77f7f5d55d969acf`) and coordinated Workspace PR #45 successor `871190743d8a35735cfb895c0a4a85629a2fe228`, which contains the pinned icon refinement `c174875bcfa9fded3f08fbec09f9eacdba6ec541`. Branding PR #38 stays separate.

The PR #42 regression fixtures delegate through the authorized boundary and hold dispatch. Concurrent contenders with one operation ID and different assignees preserve the winning task, session, dispatch and stored metadata. The unified candidate closes the personal Workspace panel and draft handoff in Private Task Chat, stops admitting new discussion and task requests during daemon shutdown, and persists appearance changes as ordered, field-specific updates. Existing migrations `0001–0014` and the Alpha.3 executable harness are preserved.

Lint, recursive typecheck and build passed. Focused tests passed 31/31 for daemon IPC, permission gates, settings persistence, fresh and legacy database fixtures, routing, discussion, delegation and summaries. The PR #42 correction independently passed 7/7. Required hosted CI, Agent 2 acceptance and maintainer visual approval are pending. No inference or package acceptance ran on the unified candidate.

All six Workspace scenarios passed in local offline Electron with Git and PDF sandbox enforcement before the coordinated Output delta. The Group Chat Electron run passed native avatar content validation and restart persistence, member routing and two-round discussion, single-action task approval, cancellation, summary navigation and Private Task Workspace isolation. Two Personal Chat launches passed conversation switching during a mock run, provider and grant changes, sidebar and tab restoration, and read-only save denial. The Group composer and five icon-only Workspace tabs were checked together at 900 px in dark and light. Personal Workspace tabs also passed in both themes at 220 px. Synthetic screenshots are stored locally for maintainer review.

After merging the Workspace successor, affected lint, daemon typecheck, desktop build and Output tests passed. Output passed 2/2, covering one service test and one Electron scenario. The Group Chat rerun verified that Personal Output cannot list, filter by session or cancel a real mock private delegation. PR #45's hosted checks passed on the successor.

## Alpha.1 integrity and Issue #41

**Tested** — Original Private Task findings fixed on Draft PR #42. Successor adds a compact Group Chat, native validated avatar selection and crop, and persisted Auto, bot snapshot and upload modes. Focused daemon integrity tests passed 4/4. Lint, affected typechecks/build, and combined offline Electron acceptance passed. The visual refinement shares the Personal Chat composer and send button, adds searchable keyboard-accessible mention and rounds popovers, and compacts summary bubbles and Overview member rows. Desktop checks and the combined offline Electron scenario passed after refinement. Synthetic light/dark screenshots at 1440×900 and 900×700 are kept locally. Zero live inference.

## Alpha.1B — Group membership and model routing

**Tested** on accepted main `815023b7dc134fe5fc4037ccf434db2ae3d34b1f`. Team-scoped settings validate daemon catalog choices without mutating bots. Membership edits prune overrides and require a retained lead. Offline dispatch snapshots effective routing and uses durable scoped child sessions. Lint, affected typechecks/build, focused tests 4/4, and two-launch offline Electron acceptance passed. Zero live inference.

## Alpha.3 hosted isolation and Output handoff

Hosted PR #45 at `c174875bcfa9fded3f08fbec09f9eacdba6ec541` reproduced the Computer Use Chrome SUID helper abort while passing Workspace. CI returns to the known-good Jammy runner with a checksum-pinned Bubblewrap 0.13.1 build and distinct namespace preflights. The runtime launches, containment tests and Chromium sandbox requirements stay in force.

The upstream archive hash and build were reproduced inside an unprivileged Jammy container. Both CI preflights and 12/12 targeted isolation regressions passed with that binary mounted at the production path on Fedora. Lint, recursive typecheck and build passed. The exact hosted check remains required.

Personal Workspace Output now excludes marked private-task sessions and legacy linked team sessions for listing and cancellation. Focused output module and Electron checks passed. The same targeted scenario passed in a rebuilt Fedora AppImage, including Linux sandbox checks and mock daemon restart. This evidence applies to the Workspace branch. See [cause, validation and unified handoff](extensions/alpha2g-workspace-convergence.md#alpha3-hosted-isolation-remediation).

## Alpha.2G Workspace convergence

**Tested** on the provisional `integration/alpha2g-workspace` stack. Main `815023b7dc134fe5fc4037ccf434db2ae3d34b1f` and PRs #33, #35, #36, #39, and #43 are preserved by ancestry. Fixed Output cancellation wiring and polling, protected output state across context switches, and updated the shell and discovery tests for the integrated surface. The six Alpha.3 Workspace scenarios now accept a real packaged executable and assert Linux renderer sandboxing, offline daemon startup and mock runtime availability. See [evidence and commands](extensions/alpha2g-workspace-convergence.md).

The Workspace header uses 18 px UI.1 icons and 32 px tab targets. All five tabs stay in one row at the 220 px minimum. Renderer appearance patching preserves the theme and widths when the active tab changes. The focused Electron shell suite passed 3/3. Captures show the real [dark](../design/reviews/alpha-2g/workspace-icons-dark-220px.png) and [light](../design/reviews/alpha-2g/workspace-icons-light-220px.png) panels at minimum width.

Stage, unstage and revert remain **Blocked**. The Git lock probe confirmed cooperating index exclusion while the working tree and HEAD remained independently writable. PR #42 received a [targeted Changes requested review](https://github.com/nvndy27/ghost-bot/pull/42#issuecomment-7217776424) at `ca8e951636828c59739b3e172a22f3885612fe1f`. The unified checkpoint includes the subsequent restart and concurrent-delegation fixture correction.

## Alpha.2D.2 Git mutations

**Blocked** for stage, unstage and revert on the provisional PR #39 base `963dde64c02f6f4287221a705aa438081b194203`. Changes shows disabled mutation controls and the reason. Dedicated daemon admission rejects Git write authorization and dispatch regardless of read or Files write grants. Renderer IPC carries only inspection and cancellation. Refresh rereads the repository in the existing read-only sandbox. The UI reports acknowledged, inactive or unconfirmed inspection cancellation.

Lint, all workspace typechecks and build passed. Linux sandbox-required regressions passed 17/17, including real mock-runtime Electron Files, Changes, discovery and Output with stubbed native dialog decisions. The Git scenario refreshed an external index and working-tree edit without modifying the index or unrelated files. Daemon IPC and discovery passed 12/12, including mutation denial before consent, after native read and Files write grants, and after write revocation. Denial preserved the external index, pending lock and working-tree bytes. These checks cover read-only inspection and denial. Mutation execution and recovery from a partially committed Git write remain unverified.

PR #37 received a [Changes requested verdict](https://github.com/nvndy27/ghost-bot/pull/37#issuecomment-7217574184) at `9bb9e3c0eb98046f96f0193b32924432a23f5711` for Private Task Chat delegation, restart recovery and cancellation. Its two offline fixture tests passed. Agent 1 owns follow-up.

## Alpha.2C.2 write hardening (PR #39)

**Tested** on the provisional PR #39 base `dc449c8c834ea17107e404d5e1d72f0c2dd12509`. Save and empty-file/folder creation check the same native personal grant before staging, under the file lock, and at commit. Revocation and bot policy changes serialize with commit admission. Empty-file creation uses an exclusive open and keeps the returned descriptor through verification. Non-empty creation, rename, quarantine delete, Ask Approval writes and group writes are gated. Existing quarantine contents are preserved.

Lint, all workspace typechecks and build, and 14/14 focused tests passed. The daemon IPC and workspace discovery suites passed 11/11, including separate checks for malformed and unauthorized save requests. Focused regressions cover grant revocation, expiry and reissuance, policy/root changes, parent replacement, destination collision, post-create substitution and growth, and existing save conflicts. Real Electron verified native consent, clean-file refresh, dirty-draft preservation and revocation using an offline mock runtime and stubbed native dialog decisions. Save keeps staged atomic replacement, bounded verification and an uncertain outcome if verification fails. Arbitrary external mutation can race POSIX path checks and rename.

## Alpha.2C.1 shared discovery integration

**Tested** — Provisional base PR #21 at `1e2858fc8dfdf6b9ecb324c71154d31c0dac7e1f` with PR #22 at `a58686e17c47a9f92642da1cea9dfe41244a9dae` merged by ancestry. Native-grant search, preview and cancellation routes, Electron bridge and conversation-scoped draft insertion are wired. Lint, affected typechecks, desktop build and 5/5 daemon IPC tests passed. Combined Electron acceptance is pending with Agent 2. Reconcile against accepted main before merge. Zero live inference.

## Shared baseline convergence

**Tested** — Combined PR #20 and the independently read-only accepted PR #19 in a dedicated candidate. Lint, affected typechecks/builds, 7/7 focused tests and one two-launch offline Electron scenario passed. Agent 2 accepted the implementation at `78d0822` and requested targeted acceptance after bringing in current main. The reconciliation preserves both documentation histories and the newer main changes. See the [combined evidence](extensions/alpha-shared-convergence.md).

## Alpha.1A — Bot and Conversation Management

**Tested** on post-UI.1 main. Continued from `290d956` and fixed legacy workspace path handling for provider edits, explicit bot navigation read state and conversation paging. Focused tests passed 3/3, database and Teams regressions 8/8, and the offline two-launch Electron scenario passed. Zero live inference. See [Alpha.1A scope and evidence](extensions/alpha1a-bot-conversation-management.md).

## Alpha.2D.1 — Read-only Git Changes

Implemented on an isolated feature branch from PR #22 at `a58686e17c47a9f92642da1cea9dfe41244a9dae`. The Changes tab uses the existing native personal workspace grant through validated Electron IPC. The daemon reinspects authorization before releasing results and scopes cancellation to the bot, root, generation and operation.

Git reads a bounded daemon-owned snapshot inside Bubblewrap. The snapshot excludes sensitive paths, special files, repository-local configuration, helper metadata and object alternates. The snapshot mount is read-only and the subprocess has no network or host workspace mount. No file or Git mutation routes were added. Repo status, bounded file patches and HEAD history work for supported local root repositories. See [Git Changes scope](extensions/alpha2d1-git-changes.md).

**Tested** — Focused suite 9/9 with the Git sandbox required. The isolated Git service exercised output limits, redirected metadata, sensitive paths, stale grants and cancellation. Real Electron rendered native-granted status, working-tree and untracked diffs and commit details, then verified grant revocation. Existing workspace shell and daemon security checks, lint, recursive typecheck and recursive build passed. No live inference.

## Alpha.2C.1 — Workspace search and previews

The maintainer authorized the read-only feature branch from `c91ebcba34a9308ce5e3645417f5afaacd56e472` (PR #19). Workspace-owned modules implement descriptor-relative name and text search, matching-line navigation, preview loading, Markdown text rendering, sanitized SVG and bounded static PNG/GIF data, isolated PDF rasterization, and a draft insertion callback. Search limits are 8 levels, 96 directory visits, 4,000 scanned entries, 600 files, 100 results, 64 KiB per text file and a 2.5-second cooperative deadline. An in-flight filesystem operation completes before the deadline or cancellation can be observed. Preview inputs are capped at 1 MiB, with a lower SVG limit and a raster pixel limit.

Agent 1 owns shared DTOs, daemon grant checks and route registration, preload/main, and draft insertion. The workspace UI reports the integration as unavailable until those capabilities are wired. PDF rasterization runs through fixed system Poppler commands in Bubblewrap with separate network and PID namespaces, read-only system runtime files and fonts, an empty environment and no workspace or home bind. The process receives at most 1 MiB on stdin. Each job is limited to 20 source pages, one 1000-pixel page and 1 MiB output, a shared three-second wall deadline, and one concurrent job. The sandbox child also has CPU, address-space, file-size and descriptor limits. Missing runtime or isolation fails closed. Save, create, rename, delete and group filesystem access stay gated.

| State | Evidence |
|---|---|
| Tested | Three isolated discovery tests passed. They cover filename and text results, matching lines, search bounds, cancellation, stale context, sensitive files, validated raster input and missing preview files. The continuation adds real sandboxed Poppler fixtures, operation grant and cancellation tests, and raster admission tests for animation, compressed metadata and oversized frames. |
| Tested | Seven scoped Electron and daemon IPC baseline checks passed, including read-only file opening and the Alpha.2C.1 unavailable UI without shared wiring. Lint, recursive typecheck and recursive build passed. |
| Blocked | Integrated search, preview, cancellation and composer acceptance require Agent 1's shared wiring and the refreshed convergence baseline. PDF is verified at the workspace module boundary on the recorded host, and end-to-end preview acceptance is pending. |

## Alpha.2A–B — Shared Workspace Integration

The integration branch preserves the merge at `d3dc3c3`. The reconciliation follow-up binds native read grants to the bot, workspace identity, and current authorization generation. A workspace or permission change clears the grant. The staged save service checks the pinned inode, staged entry metadata, and bytes before rename. Regression coverage includes restoring a prior root, replacing the stage entry, and modifying staged bytes without changing their length. See the coordination handoff for the exact tested revision and acceptance results.

The integration candidate joins the accepted UI.1 baseline `3ce8c3f6f7dcc925461010dab1ffa0f729562e00` with PR #18 at `9a0e07ec3e20cd036785b256f81d77d258f3f8a2`, which already includes PR #16 at `821d5d1a0a64d3b14c4f5d9757be3fc0d91d1c8b`.

| State | Evidence |
|---|---|
| Tested | Personal Chat and Group Chat share the Workspace Panel shell. Overview preserves UI.1 icon controls and Team Activity. The daemon settings record persists the selected tab across contexts and restart. |
| Tested | Real Electron IPC and authenticated daemon routes listed and opened a temporary file after native directory confirmation. The test supplied the dialog result from the Electron main test process. It verified rejection of a different selected root, renderer permission claims, absolute file paths, save attempts, stale workspace context and group access. It also checked editor content, read-only state, restart and shutdown. |
| Tested | Workspace lint, shared-types and desktop typecheck, daemon and desktop builds passed. The focused daemon IPC, workspace service and Electron test run passed 13/13. The service tests exercised stale revisions and authorization changes during isolated saves. Zero live model inference. |
| Blocked | File writes remain disabled at the daemon route. Staged-descriptor, directory-entry and byte checks narrow the pre-rename race. An external writer can still alter the target revision or staged directory entry before rename. Ask Approval and group/task write authority also need an approved binding. |
| Implemented | The integration adds no migration or dependency. Alpha.1A continued in its separate worktree and is tracked independently in PR #20. |

## Open-source readiness — dual license and CI

Owner approved MIT OR Apache-2.0 and repository health automation. Added MIT text, dual-license metadata and contributor terms, CI, CodeQL, Dependabot, OpenSSF Scorecard, SPDX dependency-graph SBOM export and community templates. First workflow results pending; no certification or test pass is claimed. Existing milestones unchanged.

## Repository licensing — Apache-2.0 (2026-11-27)

Owner selected Apache License 2.0 for original Ghost Bot code and documentation. This change adds the standard license text from GitHub's Choose a License template, a scoped NOTICE, license metadata, contribution/security reporting guidance and public-repository README corrections. No runtime code, dependencies, migrations or feature gates changed. Documentation/metadata change only; application tests and live inference not run. Third-party dependency and reference-asset rights review and secret/history review remain open; public repository visibility is not a release-acceptance result.

## Alpha.0 Final Live Acceptance (Bounded 3-Prompt Codex Check)

2026-11-27. Executed the finalized bounded 3-prompt live Codex `0.172.0` acceptance (`GHOST_BOT_RUN_LIVE_CODEX=1 node scripts/verify-alpha0-live-codex.mjs`) on `22b3b16` (`integration/alpha0-native-chat-rc`, production baseline `6779ab3`, PR #15) using the dedicated ChatGPT `plus` profile (`gpt-6.2-sol`, `effort: low`, `read-only` permission, isolated temp dirs). See [Alpha.0 Final Live Acceptance report](extensions/alpha0-final-live-acceptance.md).

| State | Evidence |
|---|---|
| Verified | **Live Codex `0.172.0` PASS (3/3 prompts)**: Prompt 1 (`run_afca03dc-...`) **`completed`** (`deltaEventCount: 4`, `ALPHA0_OK` assistant match, `inputTokens: 14992`, `outputTokens: 8`); Prompt 2 (`run_0dff4316-...`) **`cancelled`** (`stopClicked: true`, `terminalEvent: "run.cancelled"`, `usage: "unavailable"`); Electron+daemon restart preserved identical `externalSessionId` and `SessionRecord.accountId` (`accountBindingVerified: true`), and Prompt 3 (`run_490ca871-...`) **`completed`** (`deltaEventCount: 4`, `ALPHA0_OK` recalled, `inputTokens: 15098`, `outputTokens: 8`). IPC/SQLite run IDs matched, `workspaceIntact: true`, and runtime usage windows reported (`300m: 10%`, `10080m: 30%`). Agent 2 independent security & packaging sign-off on PR #15 remains pending. |

## Alpha.0B — Integrated Native Chat Release Candidate

2026-11-27. Branched `integration/alpha0-native-chat-rc` from `fec34fc` (`feat/alpha0a-native-chat-closure`, PR #14), verified complete Git ancestry from `origin/main` (`07839ff`), reconciled full owner-approved `v0.1 Personal & Friends Alpha` `README.md` and `docs/ROADMAP.md` from PR #12 (`docs/v0.1-personal-friends-alpha`), and verified offline RC readiness with zero live inference or paid API spend. See [Alpha.0B RC report](extensions/alpha0b-integrated-native-chat-rc.md).

| State | Evidence |
|---|---|
| Implemented | Reconciled PR #12 (`1802b0af`, `d4d5dbd`) full `README.md` and `docs/ROADMAP.md` (`Alpha.0`–`Alpha.3`, `Post-alpha`) while retaining Provider.7, Alpha.0A, and all `Phase 0`–`Phase 6` technical milestones; preserved frozen migrations `0001`–`0013` byte-for-byte; documented authoritative provider capability matrix, Agent 2 packaging/security handoff, bounded live acceptance request, and Alpha.1/Alpha.2 shared contract ownership. |
| Tested | `corepack pnpm lint && corepack pnpm -r --if-present typecheck && corepack pnpm -r --if-present build` (11/11), `corepack pnpm audit --prod` (`No known vulnerabilities found`), frozen migration diff check (`0` changes to `migrations.ts`/`schema.ts` since `ddc97fc`), 3 consecutive full-workspace regression runs (**234/234** per run: `root` 141/141, `teams` 20/20, `scheduler` 17/17, `computer-use` 16/16, `memory` 14/14, `knowledge` 12/12, `mcp` 14/14), all 16 Electron E2E/IPC scripts sequentially (16/16), and 4-worker `@ghost-bot/mcp` concurrency stress (`14/14` PASS) all passed. |

## Alpha.0A — Native Chat Closure & Integration Readiness

2026-11-27. Branched `feat/alpha0a-native-chat-closure` from `0291693` (`feat/provider7-unified-execution`). Closed A0-01..A0-06 native Chat correctness/security findings, extended daemon-path provider acceptance (`llamacpp`, `claude-api`, `gemini-api`, `ollama` via deterministic fixtures), and prepared PR #6–#13 + PR #12 reconciliation and Alpha.1/Alpha.2 contract inventory with zero live inference or paid API spend. See [Alpha.0A report](extensions/alpha0a-native-chat-closure.md).

| State | Evidence |
|---|---|
| Implemented | **A0-01/A0-03**: Enforced `modelId`/`effort`/`permission`/`instructions` equality in `resumeSession()` across `OpenAiCompatibleRuntimeBase`, `AnthropicClaudeApiAdapter`, `GoogleGeminiApiAdapter`, and `OllamaLocalAdapter`; added `SESSION_CONFIG_MISMATCH` (409), `UNSUPPORTED_MODEL` (400), `UNSUPPORTED_EFFORT` (400), and `PERMISSION_DENIED` (403) dispatch checks in `RunOrchestrator.startRun()`; disabled unsupported Effort `<select>` in `BotEditorModal.tsx`. |
| Implemented | **A0-02/A0-04/A0-06**: Added atomic preflight-to-transaction equality & pre-dispatch DB snapshot checks (`EXECUTION_CONFIG_CHANGED` 409) in `RunOrchestrator` (`startRun`, `executeUnifiedProviderRun`, `executeCodexRun`); added structured `ConversationHistoryTurn[]` (`SessionConfig.history`) with `LIMIT 40` SQLite query + `redactSecrets()` so untrusted history is never elevated into `system` instructions; added `assertNoLoopbackProxyBypass()` for `NODE_USE_ENV_PROXY=1`. |
| Tested | `corepack pnpm lint && corepack pnpm -r --if-present typecheck && corepack pnpm -r --if-present build` (11/11), `tests/alpha0a-native-chat-closure.test.ts` (2/2), 3 consecutive full-workspace regression runs (**234/234** per run: `root` 141/141, `teams` 20/20, `scheduler` 17/17, `computer-use` 16/16, `memory` 14/14, `knowledge` 12/12, `mcp` 14/14), all 16 Electron E2E/IPC scripts, and 4-worker `@ghost-bot/mcp` concurrency stress (`14/14` PASS) all passed. |

## Provider.7 — Unified Multi-Provider Execution Integration

2026-11-27. Branched `feat/provider7-unified-execution` from `5d57c39` (`feat/provider6-openai-compatible`). Resolved the HTTP 501 `LIVE_INFERENCE_DISABLED` execution gap in `RunOrchestrator`, `RuntimeRegistry`, and `DaemonServer` across `openclaw`, `ollama`, `claude-api`, `gemini-api`, `kimi-acp`, `lmstudio`, `llamacpp`, and `openrouter` while preserving Codex and fail-closed `RuntimePolicyBroker` gating, and closed the targeted Provider.6 residual checks with zero live inference or paid API spend. See [Provider.7 report](extensions/provider7-unified-execution.md).

| State | Evidence |
|---|---|
| Implemented | Added persistent adapter ownership (`RuntimeRegistry.registerPersistentAdapter`, `getPersistentAdapter`, `getUnifiedExecutionAdapter`, `stop()` disconnect), `DaemonServer.registerPersistentProviderAdapters()` + `buildProviderPolicyInput()` + `configGeneration` tracking on `/lmstudio/config` & `/llamacpp/config`, and `RunOrchestrator.executeUnifiedProviderRun()` (pre-dispatch `RuntimePolicyBroker.authorize` revalidation, canonical `messages` history reconstruction on restart, streaming/cancellation, and uncertain-outcome quarantine without automatic replay). |
| Implemented | Closed Provider.6 residuals: `readBoundedResponseText()` incremental metadata byte limits (`openai-compatible-transport.ts`, `anthropic-claude-api.ts`, `google-gemini-api.ts`), exact path/query/fragment enforcement in `assertPinnedHttpsOriginUrl()`, removal of `allowNetworkDiscovery` unauthenticated bypass for cloud adapters, `configGeneration` in `CompatSessionState` (`A -> B -> A` invalidation), post-`[DONE]` frame suppression, and unexpected `finish_reason` rejection. |
| Tested | `corepack pnpm lint && corepack pnpm -r --if-present typecheck && corepack pnpm -r --if-present build` (11/11), `tests/provider7-unified-execution.test.ts`, 3 consecutive full-workspace regression runs (**232/232** per run: `root` 139/139, `teams` 20/20, `scheduler` 17/17, `computer-use` 16/16, `memory` 14/14, `knowledge` 12/12, `mcp` 14/14), all 16 Electron E2E/IPC scripts (`verify-provider7-unified-execution-desktop.mjs` + 15 existing), and 4-worker `@ghost-bot/mcp` concurrency stress (`14/14` PASS) all passed. |

## Provider.6 — Shared OpenAI-Compatible Runtime Integration

2026-11-27. Branched `feat/provider6-openai-compatible` from `d13e686` (`feat/provider5-kimi-acp`). Implemented shared OpenAI-compatible transport (`OpenAiCompatibleRuntimeBase`) and three provider runtimes (`lmstudio`, `llamacpp`, `openrouter`), `RuntimePolicyBroker` gates, daemon routes, Electron IPC, and Desktop Settings/`BotEditorModal` UI with zero live inference or paid API spend. See [Provider.6 report](extensions/provider6-openai-compatible.md).

| State | Evidence |
|---|---|
| Implemented | Added `OpenAiCompatibleRuntimeBase` (`packages/runtime-adapters/openai-compat/openai-compatible-transport.ts`), `LmStudioLocalAdapter` (`lmstudio`, `http://127.0.0.1:1234/v1`), `LlamaCppLocalAdapter` (`llamacpp`, `http://127.0.0.1:8080/v1`), and `OpenRouterApiAdapter` (`openrouter`, pinned `https://openrouter.ai/api/v1`, `provider.allow_fallbacks: false`, `ghost-bot.provider` OS Secret Service key isolation). Enforces pre-request endpoint/credential/auth checks, `redirect: 'error'` + `3xx` mapping, fragmented UTF-8 SSE parsing, idle/total timeouts, abort-raced stream reads, tool-call rejection, reasoning suppression, non-cumulative usage, and `RuntimePolicyBroker` gating. |
| Tested | `corepack pnpm lint && corepack pnpm -r --if-present typecheck && corepack pnpm -r --if-present build` (11/11), `tests/provider6-openai-compat-production.test.ts` (3/3), 3 consecutive full-workspace regression runs (**231/231** per run: `root` 138/138, `teams` 20/20, `scheduler` 17/17, `computer-use` 16/16, `memory` 14/14, `knowledge` 12/12, `mcp` 14/14), all 14 Electron E2E/IPC scripts (`verify-provider6-openai-compat-desktop.mjs` + 13 existing), and 4-worker `@ghost-bot/mcp` concurrency stress (`MCP_CONCURRENCY_STRESS_PASSED`) all passed. |

## Provider.5 — Kimi Code ACP Runtime Integration

2026-11-27. Branched `feat/provider5-kimi-acp` from `c65a621` (`feat/provider4-gemini-api`). Commit 1 (`42b708b`) closed shared provider pre-request credential revalidation, proactive abort on rotation/revocation, and stalled stream cancellation; Commit 2 implemented `KimiAcpAdapter` (`kimi-acp`), `RuntimePolicyBroker.authorizeKimiAcpExecution()`, `GET /kimi/status`, `IPC_CHANNELS.KIMI_STATUS`, and Desktop Settings & BotEditorModal UI with zero live inference or CLI installation. See [Provider.5 report](extensions/provider5-kimi-acp.md).

| State | Evidence |
|---|---|
| Verified | Shared provider security hardening (`42b708b`): immediate pre-request `credentialGeneration`/`isExecutionAuthorized()`/`resolveApiKey()` verification, `abortActiveRuns()` on rotation/deletion/revocation, and abort-raced `readWithAbort()` for stalled SSE streams (`tests/shared-provider-security.test.ts` PASS). |
| Implemented | Added `KimiAcpAdapter` (`packages/runtime-adapters/kimi/kimi-acp.ts`) speaking ACP v1 JSON-RPC over stdio (`initialize`, `session/new`, `session/load`, `session/prompt`, `session/update`, `session/request_permission`, `session/cancel`) with `fs/*` & `terminal/*` callback rejection, `allow_always` stripping, `agent_thought_chunk` suppression, session quarantine on unexpected exit, `RuntimePolicyBroker.authorizeKimiAcpExecution()`, and Desktop Settings / BotEditorModal UI. `kimi` CLI is not installed on host. |
| Tested | `corepack pnpm lint && corepack pnpm -r --if-present typecheck && corepack pnpm -r --if-present build` (11/11), `tests/provider5-kimi-production.test.ts` (2/2), 3 consecutive full-workspace regression runs (**228/228** per run: `root` 135/135, `teams` 20/20, `scheduler` 17/17, `computer-use` 16/16, `memory` 14/14, `knowledge` 12/12, `mcp` 14/14), all 13 Electron E2E/IPC scripts (`verify-provider5-kimi-desktop.mjs` + 12 existing), and 4-worker `@ghost-bot/mcp` concurrency stress (`MCP_CONCURRENCY_STRESS_PASSED`) all passed. |

## Provider.4 — Google Gemini API Production Integration

2026-11-27. Branched `feat/provider4-gemini-api` from `fcded26` (`feat/provider3-claude-api`). Implemented `GoogleGeminiApiAdapter` (`v1beta/models`, `streamGenerateContent?alt=sse`, `x-goog-api-key`), shared provider credential hardening, Desktop Settings & BotEditorModal UI, and read-only Gemini CLI assessment with zero live inference or external API requests. See [Provider.4 report](extensions/provider4-gemini-api.md).

| State | Evidence |
|---|---|
| Implemented | Added `GoogleGeminiApiAdapter` (`packages/runtime-adapters/gemini/google-gemini-api.ts`) pinned to `https://generativelanguage.googleapis.com` (`v1beta`), `x-goog-api-key` header (query `?key=` rejected), paginated `generateContent` model discovery, `read-only` tool-free SSE streaming, non-cumulative `usageMetadata` snapshot emission, safety/`MAX_TOKENS`/`thought` handling, mid-stream credential rotation abort (hardened across both Claude and Gemini adapters), stale `accountRef` cleanup in `apps/daemon/src/server.ts`, `RuntimePolicyBroker.authorizeGeminiApiExecution()`, `/gemini/*` daemon routes, `IPC_CHANNELS.GEMINI_*`, and `SettingsModal.tsx` / `BotEditorModal.tsx` UI. |
| Tested | `corepack pnpm lint && corepack pnpm -r --if-present typecheck && corepack pnpm -r --if-present build` (11/11), `tests/provider4-gemini-production.test.ts` (2/2), 3 consecutive full-workspace regression runs (**225/225** per run: `root` 132/132, `teams` 20/20, `scheduler` 17/17, `computer-use` 16/16, `memory` 14/14, `knowledge` 12/12, `mcp` 14/14), all 12 Electron E2E/IPC scripts (`verify-provider4-gemini-desktop.mjs` + 11 existing), and 4-worker `@ghost-bot/mcp` concurrency stress (`MCP_CONCURRENCY_STRESS_PASSED`) all passed. |

## Provider.3 — Anthropic Claude API Integration & Targeted Core Hardening

2026-11-27. Branched `feat/provider3-claude-api` from `94a71dc` (`feat/provider2-ollama-local`). Commit 1 (`edfbad1`) closed `CORE2-TERM-01` and `CORE1-SS-01`; Commit 2 implemented `AnthropicClaudeApiAdapter` and provider credential namespace with zero live inference or external API calls. See [Provider.3 report](extensions/provider3-claude-api.md).

| State | Evidence |
|---|---|
| Verified | Closed `CORE2-TERM-01` (`ScopedTerminalService.revokeByRunId`/`revokeByBotId` wired to `RunOrchestrator.setOnRunTerminated` and `PATCH/DELETE /bots/:id`, startup race closed, unconfirmed running commands marked `uncertain`) and `CORE1-SS-01` (`LinuxSecretServiceStore.getStatus()` fails closed when `busctl`, `org.freedesktop.secrets`, or collections are unavailable/locked) in `tests/core-security-hardening.test.ts` (2/2 PASS). |
| Implemented | Added `AnthropicClaudeApiAdapter` (`packages/runtime-adapters/claude/anthropic-claude-api.ts`) pinned to `https://api.anthropic.com` (`anthropic-version: 2023-06-01`), `read-only` tool-free SSE streaming, bounded history/tokens/duration/stream, `maxAttempts: 1`, `ProviderSecretCoordinate` (`ghost-bot.provider`) in `SecretStore`, `RuntimePolicyBroker.authorizeClaudeApiExecution()`, `/claude/*` daemon routes, `IPC_CHANNELS.CLAUDE_*`, and `SettingsModal.tsx` / `BotEditorModal.tsx` UI. Assessed local `claude` CLI `2.1.331` read-only (`capabilities.claudeCodeCli: false`). |
| Tested | `corepack pnpm lint && corepack pnpm -r --if-present typecheck && corepack pnpm -r --if-present build` (11/11), `tests/provider3-claude-production.test.ts` + `tests/core-security-hardening.test.ts` (4/4), 3 consecutive full-workspace regression runs (**223/223** per run: `root` 130/130, `teams` 20/20, `scheduler` 17/17, `computer-use` 16/16, `memory` 14/14, `knowledge` 12/12, `mcp` 14/14), all 11 Electron E2E/IPC scripts (`verify-provider3-claude-desktop.mjs` + 10 existing), and 4-worker `@ghost-bot/mcp` concurrency stress (`MCP_CONCURRENCY_STRESS_PASSED`) all passed. |

## Provider.2 — Ollama Local Runtime Production Integration

2026-11-27. Branched `feat/provider2-ollama-local` from `d6436c6` (`feat/provider1-openclaw-execution`). Offline Provider.2 implementation is **Tested / Implemented** (host Ollama CLI/daemon unavailable) with zero live inference, model downloads, or `sudo` changes. See [Provider.2 report](extensions/provider2-ollama-local.md).

| State | Evidence |
|---|---|
| Implemented | Hardened `OllamaLocalAdapter` (`packages/runtime-adapters/ollama/ollama-adapter.ts`): loopback-only URLs without credentials, `redirect: 'error'` + explicit `3xx` rejection, cloud-model rejection (`:cloud`, `remote_model`, `remote_host`), `listModelDetails`, `inspectModel`, `listRunningModels`, `inspectLocalRuntime`, `resumeSession`, `inspectSession`, `reconnect`, `read-only` tool-free enforcement, `maxConcurrentRuns`, `24`-turn/`32 KB` history, `num_predict` cap, `120s` timeout, `2 MB` stream limit, `OLLAMA_UNKNOWN_TERMINATION` on incomplete streams, and actual token usage mapping (`getUsage() -> null`). |
| Implemented | Added `RuntimePolicyBroker.authorizeOllamaExecution()` (`apps/daemon/src/runtime/policy-broker.ts`), `RuntimeRegistry.getOllamaStatus()` (`apps/daemon/src/runtime/registry.ts`), `GET /ollama/status` (`apps/daemon/src/server.ts`), `IPC_CHANNELS.OLLAMA_STATUS` + `OllamaStatusDtoSchema` (`packages/shared-types/ipc.ts`), Electron preload/main handlers, and `SettingsModal.tsx` / `BotEditorModal.tsx` UI integration. |
| Tested | `corepack pnpm lint && corepack pnpm -r --if-present typecheck && corepack pnpm -r --if-present build` (11/11), `tests/provider2-ollama-production.test.ts` + `tests/ollama-adapter.test.ts` (4/4), 3 consecutive full-workspace regression runs (**219/219** per run: `root` 126/126, `teams` 20/20, `scheduler` 17/17, `computer-use` 16/16, `memory` 14/14, `knowledge` 12/12, `mcp` 14/14), all 10 Electron E2E/IPC scripts (`verify-provider2-ollama-desktop.mjs` + 9 existing), and 4-worker `@ghost-bot/mcp` concurrency stress (`MCP_CONCURRENCY_STRESS_PASSED`) all passed. |

## Phase 3D.4 — Integrated End-to-End Acceptance

2026-11-26. Branched `feat/phase-3d4-integrated-acceptance` from `04e324c` (Phase 3D.3 hardened). Offline integrated RC is **Verified** (**PASS**) with zero live subscription inference turns consumed. See [Phase 3D.4 report](extensions/phase-3d4-integrated-acceptance.md).

| State | Evidence |
|---|---|
| Verified | Verified fresh + populated v4/v5/v6->v7 upgrades (`0700`/`0600` permissions, FTS5 consistency, foreign keys), atomic bot archival rollback across Core + Memory + Knowledge + MCP, combined `4096`/`8192`/`12288`-byte UTF-8 budgets, and `CodexAppServerAdapter` dispatch-time revalidation (`tests/phase-3d4-integrated.test.ts`). |
| Verified | Verified unified 27-step Memory + Knowledge + MCP + restart Electron E2E (`scripts/verify-phase-3d4-electron.mjs`, 4 screenshots in `design/reviews/phase-3d4/`, deny = `0` invocations, approve = `1` invocation, no auto-launch on restart) and ~2500-chunk cross-extension responsiveness (`searchP50Ms: 75.27–91.63`, `searchP95Ms: 104.70–120.58`, `healthP95Ms: 1.39–1.53`, `eventLoopP95Ms: 10.74–10.76`). |
| Verified | Rebuilt and verified Linux AppImage (`GhostBot-0.1.0-x86_64.AppImage`, sha256 `b8d45e8b0eb4d232a20bef2cff47fd3dc88dc34bc8368b5df73083f3893faca8`, `APPIMAGE_EXTRACT_AND_RUN=1` 2-launch E2E) and Fedora RPM (`ghost-bot-0.1.0-1.x86_64.rpm`, sha256 `24ba149303222cb8318905b4b16260969b5d6532e21018a4f6923e332103f9c6`, `rpm -qip` + extracted smoke launch, zero credentials/DB bundled). |
| Tested | `corepack pnpm install --frozen-lockfile`, `corepack pnpm -r --if-present lint`, `corepack pnpm -r --if-present typecheck` (8/8), `corepack pnpm -r --if-present build`, `corepack pnpm audit --prod` (`No known vulnerabilities found`), all 5 Electron E2E suites (`2e`, `3d1`, `3d2`, `3d3`, `3d4`), and **3 consecutive full test runs** (`14/14` memory, `12/12` knowledge, `14/14` mcp, `81/81` core = **121/121** each) all passed. |

## Phase 3D.3 — Production MCP Integration

2026-11-26. Branched `feat/phase-3d3-mcp-integration` from `9b6ba1b` (Phase 3D.2 hardened). Phase 3D.3 is **Verified** (**PASS**) with zero live subscription inference turns and native Codex MCP execution kept disabled (`unsupported_native_mcp`). See [Phase 3D.3 report](extensions/phase-3d3-mcp-integration.md).

| State | Evidence |
|---|---|
| Verified | Added `createBorrowedMcpDatabaseHandle()` (`packages/mcp/src/storage/sqlite-client.ts`), production migration `0007_mcp_core` (`mcp_servers` + `mcp_approval_bindings` in `apps/daemon/src/db/migrations.ts`, `schema.ts`), and `RuntimePolicyBroker.createMcpPolicyAdapter()` (`apps/daemon/src/runtime/policy-broker.ts`) blocking `full-access` and `read-only` for local STDIO MCP. |
| Verified | Implemented daemon-owned `McpService` (`apps/daemon/src/mcp/service.ts`) with trusted `McpAuthContext`, explicit trust + binary digest pinning, fail-closed default `McpSecretResolver`, `archiveMcpForBotInTx()` + post-commit `invalidateBotConnections()` on `DELETE /bots/:id`, and `RunOrchestrator` durable `approvals` + `mcp_approval_bindings` single-use execution (`pending -> dispatched -> completed | failed | uncertain | cancelled`). |
| Verified | Wired 12 Zod v4 MCP IPC channels (`packages/shared-types/ipc.ts`, `apps/desktop/electron/preload.cts`, `main.ts`), `McpSettingsSection` UI (`apps/desktop/src/components/McpSettingsSection.tsx`, `SettingsModal.tsx`), and `/mcp/*` daemon routes (`apps/daemon/src/server.ts`). |
| Tested | `corepack pnpm install --frozen-lockfile`, `corepack pnpm -r --if-present lint`, `corepack pnpm -r --if-present typecheck` (8/8), `corepack pnpm -r --if-present build`, `corepack pnpm audit --prod` (`No known vulnerabilities found`), `verify-phase-2e-acceptance.mjs`, `verify-phase-3d1-electron.mjs`, `verify-phase-3d2-electron.mjs`, `verify-phase-3d3-electron.mjs` (4 screenshots in `design/reviews/phase-3d3/`), cross-extension responsiveness benchmark (`searchP95Ms: 17.43–21.92`, `healthMemoryP95Ms: 3.78–5.66`, `eventLoopP95Ms: 10.43–10.76`), hardening regressions (`tests/phase-3d3-hardening.test.ts`), and **3 consecutive full test runs** (`14/14` memory, `12/12` knowledge, `14/14` mcp, `78/78` core = **118/118** each) all passed. |

## Phase 3D.2 — Production Knowledge & Retrieval Integration

2026-11-26. Branched `feat/phase-3d2-knowledge-integration` from `ac4f80d` (Phase 3D.1 closure gate). Phase 3D.2 is **Verified** (**PASS**) with zero MCP production integration and zero live subscription inference turns. See [Phase 3D.2 report](extensions/phase-3d2-knowledge-integration.md).

| State | Evidence |
|---|---|
| Verified | Added production migration `0006_knowledge_core` (`apps/daemon/src/db/migrations.ts`, `schema.ts`) and `createBorrowedKnowledgeDatabaseHandle()` (`packages/knowledge/src/storage/sqlite-client.ts`) so `KnowledgeService.close()` never closes the daemon's `DatabaseSync`. |
| Verified | Implemented daemon-owned `KnowledgeService` (`apps/daemon/src/knowledge/service.ts`) constructing trusted `KnowledgeAuthContext`, supporting `direct_text`, UTF-8 `.txt`, and `.md`/`.markdown` (via Electron `dialog.showOpenDialog` in `apps/desktop/electron/main.ts` + `O_NOFOLLOW`), revision-aware citations (`resolveCitation`), and atomic bot-scoped archival via `archiveKnowledgeForBotInTx()` in `DELETE /bots/:id`. |
| Verified | Added `KnowledgeSettingsSchema` / `KnowledgeSettingsPatchSchema` (`enabled: true`, `automaticRetrieval: false`, `includeUserWide: false`, `externalProviderConsent: false`), 11 strict Zod v4 IPC channels, `KnowledgeSettingsSection` UI (`apps/desktop/src/components/KnowledgeSettingsSection.tsx`), and combined Memory+Knowledge `context-assembler.ts` (`<= 12288` bytes) with `CodexAppServerAdapter.run()` `prepareReferenceContext` revalidation. |
| Tested | `corepack pnpm install --frozen-lockfile`, `corepack pnpm lint`, `corepack pnpm -r --if-present typecheck` (8/8), `corepack pnpm -r --if-present build`, `corepack pnpm audit --prod` (0 vulns), `verify-phase-2e-acceptance.mjs`, `verify-phase-3d1-electron.mjs`, `verify-phase-3d2-electron.mjs` (2 screenshots in `design/reviews/phase-3d2/`), 573-chunk (`searchMs: 44.04`, `prepareMs: 36.95`) and 2501-chunk (`searchMs: 255.35`) benchmarks, hardening regressions (bytes-only ingestion, cross-scope collection rejection, atomic rollback, `run.context_prepared`), and **3 consecutive full test runs** (`14/14` memory, `12/12` knowledge, `14/14` mcp, `71/71` core = **111/111** each) all passed. |

## Phase 3D.1 — Production Memory Integration

2026-11-26. Branched `feat/phase-3d1-memory-integration` from `158a728`. Phase 3D.1 is **Verified** (**PASS**) with zero Knowledge/MCP production integration and zero live subscription inference turns. See [Phase 3D.1 report](extensions/phase-3d1-memory-integration.md).

| State | Evidence |
|---|---|
| Verified | Added production migration `0005_memory_core` (`apps/daemon/src/db/migrations.ts`, `schema.ts`) creating `memories` (`bot_id REFERENCES agents(id) ON DELETE RESTRICT`) and `memories_fts` (`unicode61 remove_diacritics 2`); added `createBorrowedMemoryDatabaseHandle()` (`packages/memory/src/storage/sqlite-client.ts`) so `MemoryService.close()` never closes the daemon's `DatabaseSync`. |
| Verified | Implemented daemon-owned `MemoryService` (`apps/daemon/src/memory/service.ts`) constructing trusted `MemoryAuthContext` (`LOCAL_USER_ID`, `agents` ownership, `realpath` workspace hash `deriveWorkspaceId`), archiving bot-scoped memories on `DELETE /bots/:id` while preserving user-wide memories, and enforcing `MemorySettingsSchema` (`enabled: true`, `automaticRetrieval: false`, `includeUserWide: false`, `externalProviderConsent: false`). |
| Verified | Wired 6 strict Zod v4 IPC channels (`ghost:memory:*` in `packages/shared-types/ipc.ts`, `apps/desktop/electron/preload.cts`, `main.ts`, `apps/daemon/src/server.ts`), `MemorySettingsSection` (`apps/desktop/src/components/MemorySettingsSection.tsx`, `SettingsModal.tsx`), and dispatch-boundary `RunOrchestrator` + `CodexAppServerAdapter` `turn/start.input` reference context (`baseInstructions` untouched, `run_events` metadata-only). |
| Tested | `corepack pnpm install --frozen-lockfile`, `corepack pnpm lint`, `corepack pnpm -r --if-present typecheck` (8/8), `corepack pnpm -r --if-present build`, `corepack pnpm audit --prod` (0 vulns), `node scripts/verify-phase-2e-acceptance.mjs`, `node scripts/verify-phase-3d1-electron.mjs` (2 screenshots in `design/reviews/phase-3d1/`), 250-record synthetic benchmark (`searchMs: 13.61`, `prepareMs: 7.14`), closure-gate barrier tests (`CodexAppServerAdapter.run` `prepareReferenceContext`), and **3 consecutive full test runs** (`14/14` memory, `12/12` knowledge, `14/14` mcp, `67/67` core = **107/107** each) all passed. |

## Phase 3D.0 — Core and Extension Integration Foundation

2026-11-26. Branched `feat/phase-3d0-integration-foundation` from `main` (`07839ff`), merged accepted Track B (`d7ec6ba`, `feat/phase-3c-mcp-foundation`), and upgraded `zod` to `4.6.7` across all 6 dependent workspace packages. Phase 3D.0 is **Verified** (**PASS**) with zero `0005+` migrations or Phase 3D.1–3D.4 daemon wiring. See [Phase 3D.0 report](extensions/phase-3d0-integration-report.md).

| State | Evidence |
|---|---|
| Verified | Merged `d7ec6ba` (`--no-ff`) onto `07839ff` preserving Track A (`electron-builder@26.0.12`, `apps/desktop/scripts/build-rpm.mjs`, migrations `0001`–`0004`) and Track B (`@ghost-bot/memory`, `@ghost-bot/knowledge`, `@ghost-bot/mcp` remaining daemon-agnostic). |
| Verified | Upgraded `"zod": "^4.6.7"` across all 6 workspace packages (`shared-types`, `memory`, `knowledge`, `mcp`, `desktop`, `daemon`), resolving `GHSA-mrhx-c7xc-m3w5` (`corepack pnpm audit --prod`: `No known vulnerabilities found`; `corepack pnpm list -r zod --depth 0`: all `zod@4.6.7`). Fixed Zod v4 strictness in `packages/shared-types/ipc.ts` (`.prefault({})` on `AppSettingsSchema` sections) and `packages/mcp/src/contracts/schemas.ts` (`z.record(z.string(), z.unknown())`). |
| Tested | `corepack pnpm install --frozen-lockfile`, `corepack pnpm -r --if-present typecheck` (8/8), `corepack pnpm lint`, `corepack pnpm -r --if-present build`, `node scripts/verify-phase-2e-acceptance.mjs` (`0` console errors, `daemonExitedCleanly: true`), and **3 consecutive full test runs** (`14/14` memory, `12/12` knowledge, `14/14` mcp, `62/62` core = **102/102** each) all passed. |

## Phase 2D — Runtime Recovery, Reconnect, Resume & Release Preparation

2026-11-26. Phase 2C merged to `main` (`c7891af`); Phase 2D **Implemented & Offline-Tested** on `feat/phase-2d-recovery-resume` (**CONDITIONAL PASS**: `55/55` unit tests and Electron recovery E2E passed; `electron-builder` not installed for AppImage/RPM artifact build and `GHOST_BOT_RUN_LIVE_RECOVERY=1` not executed without new live budget).

| State | Evidence |
|---|---|
| Implemented | Extended `RuntimeRegistry` (`apps/daemon/src/runtime/registry.ts`) with explicit `RuntimeLifecycleState` (`unavailable`, `connecting`, `connected`, `disconnected`, `reconnecting`, `authentication_required`, `unsupported`, `failed`), deduplicated `reconnect()`, and `closeOwnedClient()`. |
| Implemented | Hardened `RunOrchestrator` quarantine (`sessionsWithUnconfirmedStop`) so generation changes alone cannot clear quarantine without confirmed provider termination or `reconnectRuntime()` closing the owned runtime; added `inspectSession()` and explicit manual `retryRun()` (`SESSIONS_INSPECT`, `RUNS_RETRY`, `RUNTIME_RECONNECT`). |
| Implemented | Extended `RightPanel.tsx` and `App.tsx` with recovery banners (`interrupted`, `failed`, `quarantined`), explicit `Retry prompt` / `Reconnect runtime` / `New chat` actions, and usage refresh + reset timestamp display without auto-replay. |
| Implemented | Added Fedora/Linux packaging configuration (`apps/desktop/electron-builder.yml`, `apps/desktop/build/icon.svg`); `rpmbuild` is present on host, `electron-builder` is absent (no AppImage/RPM artifact built yet). |
| Tested | `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (**55/55** including `tests/phase-2d-recovery.test.ts`), Electron smoke, `verify-phase-1b-ui.mjs` through `verify-phase-2c-ui.mjs`, `verify-electron-persistence.mjs`, `verify-phase-1d-electron.mjs`, `verify-phase-2a-electron.mjs`, and `verify-phase-2d-electron.mjs` (2 screenshots in `design/reviews/phase-2d/`) all passed. |

## Phase 2E — Multi-Runtime Completion, Packaging & Functional MVP Acceptance

2026-11-26. Branched `feat/phase-2e-functional-mvp` from `main` (`4489f2b`). Phase 2E is **Verified** (**PASS**) and merged to `main`. All **62/62** unit/protocol tests across 3 consecutive runs, `pnpm verify:offline`, OpenClaw/Ollama security hardening, AppImage 2-launch verification, native `rpmbuild` Fedora RPM generation + extracted-package smoke launch, and total process-tree resource measurements passed with zero additional live inference turns.

| State | Evidence |
|---|---|
| Verified | Hardened `reconcileOnStartup()` (`apps/daemon/src/execution/orchestrator.ts`) to reconstruct durable quarantine for all live non-terminal states (`starting`, `running`, `awaiting_approval`, `cancelling`) while leaving `queued` and `mock` runs unquarantined; hardened `JsonRpcClient.close()` (`packages/runtime-adapters/json-rpc-client.ts`) to confirm child exit before resolving. |
| Verified | Hardened `OpenClawGatewayAdapter` (`maxBuffer: 1MB`, credential redaction on error strings, strict loopback validation, execution gated by `RuntimePolicyBroker`) and `OllamaLocalAdapter` (`OLLAMA_MAX_HISTORY_BYTES = 32KB`, `OLLAMA_MAX_STREAM_BYTES = 2MB`, loopback-only, `read-only` tool-free); verified live OpenClaw `2026.11.8` metadata (`health`, `status`, `models.list`) and deterministic protocol suites (`tests/openclaw-adapter.test.ts`, `tests/ollama-adapter.test.ts`, `tests/phase-2e-mvp.test.ts`). |
| Verified | Built native Fedora RPM (`apps/desktop/scripts/build-rpm.mjs`, `ghost-bot-0.1.0-1.x86_64.rpm`, `93996141` bytes, SHA-256 `74cd2950b57e1c6b4b7926f45c7bb78a06c785b4c8d0b5b8bac2088529710cdc`) via `/usr/bin/rpmbuild` v6.1.0 without `fpm`/`libcrypt.so.1`; inspected metadata/deps/scripts and passed `rpm2cpio | cpio` extracted-package smoke launch (`sandboxed: true`). |
| Verified | Rebuilt `apps/desktop/release/GhostBot-0.1.0-x86_64.AppImage` (`121058094` bytes, SHA-256 `8bc27be83628f00fd5d697283dc3dfa55f1ffeb2f49ec5152348313daede61af`) and passed `scripts/verify-packaged-appimage.mjs` (`APPIMAGE_EXTRACT_AND_RUN=1`, 0 bundled credentials/DBs, `sandboxed: true`, strict CSP, 2-launch SQLite persistence `0700`/`0600`). |
| Verified | Measured application-only process-tree resources & 15-step UX (`scripts/verify-phase-2e-acceptance.mjs`): cold `1695ms`, warm `1774ms`, daemon `186.2 MB` RSS / `130.1 MB` PSS, total tree `685.4 MB` RSS / `380.4 MB` PSS, renderer `118.8 MB`, GPU `139.5 MB`, idle CPU `0.66%`, streaming `189ms`, refresh `4ms`, history `6ms`, shutdown `1869ms`, `daemonExitedCleanly: true`. |
| Tested | `pnpm lint`, `pnpm typecheck`, **3x `pnpm test` (`62/62` each)**, `pnpm verify:offline`, `pnpm package:appimage`, `pnpm package:rpm`, Electron smoke, 5 UI suites (`1B`–`2C`), 4 Electron E2E suites (`persistence`, `1D`, `2A`, `2D`), and `verify-packaged-appimage.mjs` all passed after final edits. |
| Blocked | Host FUSE2 (`libfuse.so.2`) absent for native AppImage FUSE launch (`APPIMAGE_EXTRACT_AND_RUN=1` verified); host-installed RPM launch not run without authorization; live OpenClaw/Ollama inference not authorized. |

### Phase 2D final acceptance & merge — 2026-11-26

Phase 2D is **Verified** (**PASS** with authorized RPM packaging deferral to Phase 2E) on `feat/phase-2d-recovery-resume` and merged to `main`.

| State | Evidence |
|---|---|
| Verified | Hardened `RuntimeRegistry.closeOwnedClient()` (`apps/daemon/src/runtime/registry.ts`) and `POST /runtime/reconnect` (`apps/daemon/src/server.ts`) so runtime termination failures throw `RUNTIME_TERMINATION_FAILED` and preserve durable `sessionsWithUnconfirmedStop` quarantine (`execution.quarantinedSessions.v1`) across restarts. |
| Verified | Hardened `RunOrchestrator.retryRun()` (`apps/daemon/src/execution/orchestrator.ts`, `packages/shared-types/ipc.ts`, `apps/desktop/electron/main.ts`, `apps/desktop/src/App.tsx`) to require `confirmSideEffects: true` (`RETRY_CONFIRMATION_REQUIRED`) and explicit two-step UI confirmation when `hasToolActivityForRun()` is true. |
| Verified | Added `CodexAppServerAdapter.readThread()` (`thread/read`, `includeTurns: false`) and updated `RunOrchestrator.inspectSession()` to validate `accountKey` ownership and live provider thread accessibility (`providerThreadStatus`: `accessible` / `unavailable` / `unknown`); added focused regression tests in `tests/phase-2d-recovery.test.ts` (**56/56** total tests). |
| Verified | Authorized 2-turn live recovery (`GHOST_BOT_RUN_LIVE_RECOVERY=1 node scripts/verify-phase-2d-live.mjs`, **2/2 turns** consumed, `sessionId: "sess_3aa2c48c-9a91-4c92-825a-9bec3f1e2c51"`, `threadId: "01a213e8-cfce-7ab3-87f8-831c5c768078"`): Turn 1 (`GHOST_2D_TOKEN_91`), Electron restart (0 auto-inference), `reconnectRuntime()` (`lifecycleState: "connected"`), `inspectSession()` (`providerThreadStatus: "accessible"`, `resumable: true`, `quarantined: false`), Turn 2 same-thread recall (`GHOST_2D_TOKEN_91`), `run_events >= 4`, `workspaceIntact: true`; screenshots in `design/reviews/phase-2d/`. |
| Verified | Packaged `apps/desktop/release/GhostBot-0.1.0-x86_64.AppImage` (`121054137` bytes, SHA-256 `7b02c1d49ef2af99548dd5fdaf485ebe49efa642e116950a48b4136edc0bf610`) passed `scripts/verify-packaged-appimage.mjs` (0 bundled credentials/user data, `sandboxed: true`, strict CSP `default-src 'self'`, daemon startup, mock execution, 2-launch SQLite persistence `0700`/`0600`, clean shutdown; `APPIMAGE_EXTRACT_AND_RUN=1` required on Fedora 45 without `libfuse.so.2`). |
| Tested | `pnpm lint`, `pnpm typecheck`, 2x `pnpm test` (**56/56**), `pnpm build`, Electron smoke (`GHOST_BOT_SMOKE_EXIT=1`), 5 Playwright UI suites (`1B`, `1C`, `1D`, `2A`, `2C`), 4 Electron E2E suites (`verify-electron-persistence.mjs`, `verify-phase-1d-electron.mjs`, `verify-phase-2a-electron.mjs`, `verify-phase-2d-electron.mjs`), and `verify-packaged-appimage.mjs` all passed after final code edits. |
| Blocked | `pnpm package:rpm` remains blocked by missing host `libcrypt.so.1` (`libxcrypt-compat`) for `electron-builder`'s bundled `fpm` (deferred to Phase 2E per human authorization). `full-access` and persistent `Approve Always` remain gated/disabled. |

## Phase 2C — Live Tools, Interactive Approvals & Workspace Permissions

2026-11-25. Phase 2B merged to `main` (`a144aaf`); Phase 2C **Verified** (`PASS` — all offline security/approval tests and authorized 3-turn live Codex approval/workspace verification passed).

| State | Evidence |
|---|---|
| Verified | Added SQLite migration `0004_durable_approvals` (`apps/daemon/src/db/schema.ts`, `migrations.ts`) creating the durable `approvals` table binding approval ID, run/session/agent IDs, runtime generation, account identity, thread/turn/provider request IDs (`turn_id` populated from `CodexAppServerAdapter`), action type, summary, redacted args, `args_hash`, `permission_mode`, lifecycle status (`pending`, `resolving`, `approved`, `denied`, `expired`, `revoked`, `resolution_failed`), expiry, and decision metadata. |
| Verified | Hardened `CodexAppServerAdapter.handleServerRequest()` to decline privilege/network escalation requests (`withEscalatedPermissions`, `escalated`, `networkAccess`, `additionalPermissions`, `grantRoot`) and duplicate/mismatched-turn approval IDs, and hardened `RunOrchestrator` `sessionsWithUnconfirmedStop` quarantine to remain active until provider termination or runtime generation reset. |
| Verified | Unlocked `ask-approval` (`workspace-write` + `untrusted`) and `workspace` (`workspace-write` + `on-request`, `networkAccess: false`, `excludeSlashTmp: true`, `excludeTmpdirEnvVar: true`) in `RuntimePolicyBroker.authorizeLiveExecution()`, while keeping `full-access` and `Approve Always` disabled. |
| Verified | Authorized live verification (`GHOST_BOT_RUN_LIVE_TOOLS=1 node scripts/verify-phase-2c-live.mjs`, 3 total turns consumed across session) passed: Scenario 1 `VERIFIED_DENIED` (`notes.md` unchanged), Scenario 2 `VERIFIED_APPROVED_ONCE` (`notes.md` updated to `# Initial Notes\nAPPROVED_ONCE_OK\n`), `unrelated.txt` and outside `canary.txt` untouched (`canaryIntact: true`), `approvalCount: 2` persisted in SQLite, Electron restart restoration verified, and screenshots saved in `design/reviews/phase-2c/`. |
| Tested | `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (`53/53`), Electron smoke, `verify-phase-1b-ui.mjs`, `verify-phase-1c-ui.mjs`, `verify-phase-1d-ui.mjs`, `verify-phase-2a-ui.mjs`, `verify-phase-2c-ui.mjs`, `verify-electron-persistence.mjs`, `verify-phase-1d-electron.mjs`, and `verify-phase-2a-electron.mjs` all passed. |

## Phase 2B — Live Codex Execution & Streaming

2026-11-25. Phase 2A hardened (`6d132e1`) and merged to `main` (`2ffc521`); Phase 2B **Verified** (`PASS` — all offline checks and authorized 3-turn live Codex Electron E2E passed).

| State | Evidence |
|---|---|
| Verified | Connected `CodexAppServerAdapter` into daemon-owned `RunOrchestrator` (`apps/daemon/src/execution/orchestrator.ts`) via `RuntimeRegistry.getExecutionAdapter()` (with execution-time live `getAccountSummary(false)` check bypassing 30s cache) and `RuntimePolicyBroker.authorizeLiveExecution()` (`apps/daemon/src/runtime/policy-broker.ts`), restricting Phase 2B live execution to verified `0.172.0`, ChatGPT subscription auth, canonical workspace, and `read-only` permission mode. |
| Verified | Added Codex thread identity binding & continuation (`sessions.external_session_id` + `account_id` verified before `thread/start` and `thread/resume`), effective prompt composition (`bot.instructions` + `settings.personalization.defaultInstructions`/`responseStyle` on `thread/start` only), runtime generation checks, end-to-end cancellation (`turn/interrupt` + 8s `CANCEL_ACK_TIMEOUT` unconfirmed-stop session guard), and Phase 2B live approval auto-denial (`approval.denied`). |
| Verified | Updated `ChatComposer.tsx` and `App.tsx` to support verified read-only Codex prompts, live model/effort selection, disabled Phase 2C permission options, and `approval.denied` rendering while preserving mock mode separation. |
| Verified | Authorized live verification (`GHOST_BOT_RUN_LIVE_CODEX=1 node scripts/verify-phase-2b-live.mjs`, 3 turns consumed) passed: Turn 1 live `GHOST_OK` streaming, Turn 2 same-thread continuation (`external_session_id` persisted), Turn 3 live cancellation (`VERIFIED_CANCELLED`), zero unauthorized workspace changes (`sentinel.txt` intact), refreshed account usage (`usageStatus: "available"`, 2 windows), Electron restart conversation restoration, and 4 screenshots saved in `design/reviews/phase-2b/`. |
| Tested | `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (`50/50`), Electron smoke, `verify-phase-1b-ui.mjs`, `verify-phase-1c-ui.mjs`, `verify-phase-1d-ui.mjs`, `verify-phase-2a-ui.mjs`, `verify-electron-persistence.mjs`, `verify-phase-1d-electron.mjs`, and `verify-phase-2a-electron.mjs` all passed. |

## Phase 2A — Session, Run, Event and Message Persistence Foundation

2026-11-25. Phase 1D hardened (`chmod 0700` on existing Codex profile dir) and merged to `main` (`20c236a`); Phase 2A **Verified** on `feat/phase-2a-execution-foundation` after independent review and hardening (live AI inference intentionally disabled until Phase 2B).

| State | Evidence |
|---|---|
| Verified | Documented [ADR 0006](adr/0006-daemon-execution-foundation.md) and added SQLite migration `0003_execution_foundation` (`apps/daemon/src/db/schema.ts`, `migrations.ts`) adding `sessions.updated_at`/`archived_at`, `messages.seq_order`/`status`/`updated_at` (`ON DELETE RESTRICT`), `runs` (`UNIQUE(session_id, idempotency_key)`), and `run_events` (`UNIQUE(run_id, seq)`, `UNIQUE(run_id, event_key)`). |
| Verified | Built `RunStateMachine` (`apps/daemon/src/execution/state-machine.ts`), `RunEventStore` (`apps/daemon/src/execution/event-store.ts`), `SessionRepository` (`apps/daemon/src/sessions/repository.ts`), `mock-scenarios.ts`, and `RunOrchestrator` (`apps/daemon/src/execution/orchestrator.ts`) with startup crash reconciliation (`reconcileOnStartup`), single-active-run-per-session lock, idempotency conflict detection (`IDEMPOTENCY_CONFLICT` on payload mismatch), active-run bot archival guard (`ACTIVE_RUN_EXISTS`), single-daemon `daemon.lock` ownership, bounded message batching, and explicit blocking of live Codex inference in Phase 2A (`LIVE_INFERENCE_DISABLED`). |
| Verified | Fixed genuine `CodexAppServerAdapter` `turnId` notification buffering race (`packages/runtime-adapters/codex/codex-app-server.ts` — buffering `pendingNotifications` while `active.turnId === null` when `turn/start` response and notifications coalesce in one stdout read) and added coalesced-chunk regression test (`tests/codex-adapter.test.ts`). |
| Verified | Wired 11 Zod-validated IPC channels & daemon routes (`packages/shared-types/ipc.ts`, `apps/daemon/src/server.ts`, `apps/desktop/electron/main.ts`, `preload.cts`) and integrated `App.tsx` / `ChatHeader.tsx` with daemon-owned sessions, persisted message history, `+ New chat` / session switching, `runs.start`/`cancel`/`resolveApproval`, and self-scheduling `120ms` `afterSeq` cursor polling with pagination drain. |
| Tested | `pnpm lint`, `pnpm typecheck`, `pnpm build`, **5 consecutive full parallel `pnpm test` runs (48/48 passing each run, 0 failures)**, Electron smoke test, `scripts/verify-phase-1b-ui.mjs` (6 screenshots), `scripts/verify-phase-1c-ui.mjs` (4 screenshots), `scripts/verify-phase-1d-ui.mjs` (5 screenshots), `scripts/verify-phase-2a-ui.mjs` (4 screenshots in `design/reviews/phase-2a/`), `scripts/verify-electron-persistence.mjs` (4 launches), `scripts/verify-phase-1d-electron.mjs` (Codex `0.172.0` metadata), and `scripts/verify-phase-2a-electron.mjs` (idempotency retry+conflict, cancel, approval, interrupted-run recovery, Codex inference blocked) all passed. |

## Phase 1D — Settings & Runtime Bridge

2026-11-25. Phase 1C upgraded (`0002_sessions_restrict_agent_delete`), hardened (`lstat` DB dir/file checks), and merged to `main` (`d371b6d`); Phase 1D **Verified**.

| State | Evidence |
|---|---|
| Verified | Implemented SQLite-backed `SettingsRepository` (`apps/daemon/src/settings/repository.ts`) with Zod validation, atomic transactions, corrupt JSON recovery, reset-to-defaults, and idempotent one-time `localStorage` appearance migration. |
| Verified | Implemented all 13 Settings sections in `SettingsModal.tsx` (`General`, `Appearance`, `Accounts & Providers`, `Models`, `Usage`, `Personalization`, `Memory`, `Tools & MCP`, `Permissions`, `Computer Use`, `Routines`, `Data & Privacy`, `Advanced`), clearly classifying persisted, runtime-managed, read-only, and deferred Phase 3/5 sections. |
| Verified | Implemented daemon-owned `RuntimeRegistry` (`apps/daemon/src/runtime/registry.ts`) and `RuntimePolicyBroker` (`apps/daemon/src/runtime/policy-broker.ts`) with request deduplication, 30s TTL cache, 2s refresh cooldown, stale fallback, secret redaction, and zero model inference. |
| Verified | Real Electron → IPC → Daemon → Policy Broker → Codex App Server `0.172.0` metadata bridge (`scripts/verify-phase-1d-electron.mjs`) confirmed `status: "available"`, `authMethod: "chatgpt"`, `planType: "plus"`, 10 discovered models, 2 live rate-limit windows, and `verifiedPermissionModes: ["read-only", "ask-approval", "workspace"]` without modifying `~/.codex` or running inference. |
| Tested | `pnpm lint`, `pnpm typecheck`, `pnpm test` (40/40 tests including exact-version `0.172.0` policy broker, generation/account-switch cache invalidation, mandatory structured secret redaction, SQLite `b33f975` → `0002` upgrade, symlink DB/dir checks, adversarial SVG), `pnpm build`, Electron smoke test, 4-launch Bot persistence E2E (`verify-electron-persistence.mjs`), Phase 1D Electron mock+Codex test (`verify-phase-1d-electron.mjs`), and Phase 1B/1C/1D Playwright UI suites all passed. |

## Phase 1C — Bot management, SQLite persistence, and Avatar Editor

2026-11-25. Phase 1B merged to `main` (`24ba08b`); Phase 1C **Verified**.

| State | Evidence |
|---|---|
| Verified | Implemented SQLite persistence in `@ghost-bot/daemon` using `node:sqlite` (`DatabaseSync`, compatible across Electron 36 Node v22.19.0 and system Node v24.22.3) + `drizzle-orm/sqlite-core` + `drizzle-orm/sqlite-proxy` ([ADR 0005](adr/0005-node-sqlite-and-drizzle.md)). Persistent data dir (`0700`) and DB file (`0600`) kept separate from temporary runtime dir; `PRAGMA foreign_keys = ON`, `WAL`, transactional versioned migrations (`schema_migrations`), and single-time first-launch seeding (`seed.initial_bots.v1`). |
| Verified | Implemented Bot CRUD (`list`, `create`, `update`, `duplicate`, `delete`, `setActiveBot`), audit logging, and workspace directory picker (`dialog.showOpenDialog`) behind Zod-validated IPC (`packages/shared-types/ipc.ts`) and Bearer-authenticated daemon routes (`apps/daemon/src/bots/repository.ts`, `server.ts`). `full-access` remains rejected at Zod/daemon boundaries. |
| Verified | Implemented full Ghost Avatar Editor (`BotEditorModal.tsx`) with 12 presets, 12-color palette, 4 eye styles, rotation, animation toggle, randomize, reset, 7-state live preview, and strict custom SVG sanitization (`packages/avatar/svg-sanitizer.ts` using `isomorphic-dompurify` + tag/attribute/URL/DTD/size/complexity allowlist, rendered via inert `<img src="data:image/svg+xml;base64,...">`). |
| Tested | `pnpm lint`, `pnpm typecheck`, `pnpm test` (32/32 tests including SQLite migrations, unsupported schema version rejection, soft-archive FK preservation, workspace traversal/missing-dir rejection, rollback, corrupt recovery, adversarial SVG rejection), `pnpm build`, Electron smoke test, 4-launch real Electron SQLite persistence E2E (`scripts/verify-electron-persistence.mjs`, including deleting all seeded bots across restart), and Phase 1C UI suite (`scripts/verify-phase-1c-ui.mjs`, 4 screenshots in `design/reviews/phase-1c/`) all passed. |

## Phase 1B — Main workspace UI

2026-11-25. Phase 1A hardened and merged to `main` (`da5c07a`); Phase 1B **Verified**.

| State | Evidence |
|---|---|
| Verified | Phase 1A hardening: private `0700` runtime dir with `0600` Unix socket, exact URL/origin navigation checks, loopback-only `GHOST_BOT_DEV_URL`, WebContents + mainFrame IPC sender validation, parent-exit daemon shutdown, version-bound Codex permission evidence (`resolveCodexVerifiedEvidence`), and enhanced Electron smoke verification asserting React render + preload IPC + zero console errors. Merged to `main` (`da5c07a`). |
| Verified | Built modular three-panel React workspace in `apps/desktop/src/` (`LeftSidebar`, `ChatHeader`, `MessageList`, `ChatComposer`, `RightPanel`, `DiffPreviewModal`, `SettingsModal`, `BotAvatar`) matching `design/references/workspace-dark.png` and `design/tokens.json`. |
| Verified | Implemented 12-preset `BotAvatar` with 7 states (`idle`, `thinking`, `working`, `approval`, `sleeping`, `completed`, `error`), `prefers-reduced-motion` + manual toggle, Light/Dark/System themes, draggable + keyboard sidebar resize/collapse, and Zod-validated `localStorage` UI preferences. |
| Tested | `pnpm lint`, `pnpm typecheck`, `pnpm test` (27/27 tests including `UiPreferencesSchema` bounds & storage fallback), `pnpm build`, Electron smoke test, and extended Playwright UI verification (`scripts/verify-phase-1b-ui.mjs`: 0 console errors, no horizontal overflow across `1920x1080`, `1440x900`, `1366x768`, `960x640`, IME composition guard, Escape/Tab focus trap & restoration, reload persistence, 12 presets, 7 states) all passed. Captured 6 review screenshots under `design/reviews/phase-1b/`. |

## Phase 1A — Desktop scaffold & Step 0 review hardening

2026-11-25. Step 0 merged to `main` (`87665ed`); Phase 1A **Verified**.

| State | Evidence |
|---|---|
| Verified | Step 0 hardening: `CodexAppServerAdapter` now prevents simultaneous same-thread runs, correlates notifications by `turnId`, handles pre-`turnId` cancellation, revalidates ChatGPT subscription at execution boundaries, canonicalizes symlinked workspaces (`realpath`), revokes pending approvals on cancel/completion/exit, and `verify-codex-live.mjs` asserts all mandatory checks with symlink containment. Merged to `main` (`87665ed`). |
| Verified | Scaffolded pnpm workspace (`pnpm-workspace.yaml`, `pnpm-lock.yaml`) with `@ghost-bot/shared-types`, `@ghost-bot/runtime-adapters` (including explicit `MockRuntimeAdapter`), `@ghost-bot/avatar`, `@ghost-bot/daemon`, and `@ghost-bot/desktop`. |
| Verified | Built `@ghost-bot/daemon` (`apps/daemon/src/server.ts`) with Unix socket + constant-time Bearer token auth, centralized error normalization + secret redaction, and graceful shutdown. |
| Verified | Built Electron main (`apps/desktop/electron/main.ts`), CJS sandboxed preload (`apps/desktop/electron/preload.cts`), and React+Vite renderer (`apps/desktop/src/`) with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, restrictive CSP, sender/Zod IPC validation, blocked external navigation, and Fedora GTK3/Wayland switches (`gtk-version=3`, `ozone-platform-hint=auto`). |
| Tested | `pnpm lint`, `pnpm typecheck`, `pnpm test` (23/23 tests), `pnpm build`, and Fedora Electron+daemon smoke launch (`GHOST_BOT_SMOKE_EXIT=1`) all passed with exit code 0. |

## Phase 0B & 0C — Authenticated Codex integration and security verification

2026-11-25. Phase 0 exit gate **PASS**.

| State | Evidence |
|---|---|
| Verified | Built reusable `JsonRpcStdioClient` (`packages/runtime-adapters/json-rpc-client.ts`) and `CodexAppServerAdapter` (`packages/runtime-adapters/codex/codex-app-server.ts`) against Codex App Server 0.172.0 protocol schema. |
| Verified | Authenticated dedicated persistent Codex profile (`~/.config/ghost-bot/codex-profile`) via official ChatGPT device-code flow without modifying `~/.codex` or inheriting API keys. Confirmed `accountType: "chatgpt"`, `planType: "plus"`, 10 discovered models, and live rate-limit windows (`300m` at 7%, `10080m` at 13%). |
| Verified | Live `node scripts/verify-codex-live.mjs` passed all boundary and lifecycle checks on `gpt-6.2-sol`: streaming (`roStreamed: true`), read-only file read (`roReadMatched: true`), denied write in read-only (`readOnlyDeniedWriteClean: true`), workspace-contained write (`workspaceWriteSucceeded: true`), outside-workspace write blocked including `/tmp` via `excludeSlashTmp: true` (`outsideWriteBlocked: true`), approval request and rejection with no side effect (`sawApprovalRequest: true`, `rejectedApprovalNoSideEffect: true`), turn cancellation (`cancellationVerified: true`), and session resume continuity (`sessionContinuityVerified: true`). |
| Tested | `npm test` passed 16/16 offline tests across `tests/phase-zero.test.ts`, `tests/json-rpc-client.test.ts`, and `tests/codex-adapter.test.ts`. Strict TypeScript check (`tsc --noEmit --strict`) passed with 0 errors. |
| Verified | OpenClaw Gateway loopback probe (`openclaw gateway probe --json`) confirmed `ws://127.0.0.1:18789` reachable with `role: "operator"`, `scopes: ["operator.read"]`, `capability: "read_only"`. |
| Blocked | Live Ollama discovery (`127.0.0.1:11434` / binary absent) and live Kimi ACP (`kimi` CLI absent). Claude subscription login remains blocked pending vendor approval. |
| Implemented | [ADR 0004](adr/0004-codex-jsonrpc-and-sandbox-containment.md) documenting JSON-RPC transport and `excludeSlashTmp` containment. |

## Phase 0A — Starter audit and runtime discovery

2026-11-25. Local baseline completed.

| State | Evidence |
|---|---|
| Verified | Audited starter files and three screenshots. Chrome headless loaded Chief of Staff, demo approval and offline composer. Preserved prototype behavior, design tokens and twelve SVG presets. |
| Verified | Initialized `main` and pushed starter commit `4af838c` to the authorized private repository. |
| Verified | Node 24.22.3, Codex 0.172.0 and OpenClaw CLI 2026.11.8 (2d4ab29). |
| Tested | `npm test` passed four offline tests. Strict TypeScript check and JavaScript syntax checks passed. |

## V2.1 — Independent v0.2 platform

**Tested.** Pinned Electron 45.5.0 on the isolated integration branch and verified development profile/daemon coexistence, offline suites, native ABI and extracted package launches. See [results and acceptance](extensions/v2.1-platform-compatibility.md).

## V2.2 — Project Registry and Trusted Workspace

**Tested.** The daemon owns project enrollment, read-only worktree inventory and revocable human-shell trust in the existing private SQLite profile. Migration 0015 passed fresh, upgraded and failed-transaction fixtures. Electron Main owns directory selection and native consent. Verification covered 196 root tests, 93 workspace-package tests, and a sandboxed Fedora Wayland startup. Native shell launch, physical maintainer acceptance and independent review remain gated. [Acceptance and evidence](extensions/v2.2-project-registry-acceptance.md)

## V2.2R — Security self-review

**Tested.** A4 reproduced and corrected six defects covering Unix transport scope, stale worktree trust, concurrent revocation, database initialization cleanup, descriptor path drift and late cancelled observations. The expanded matrix is 32 PASS and 3 PARTIAL. Reauthorization remains required after boot or mount namespace changes. [Self-review and evidence](extensions/v2.2r-security-self-review.md)

## V2.3 — Native PTY fixture integration

**Tested.** Dedicated supervisor, descriptor-bound trust release, scoped lifecycle cleanup, bounded streaming and fixture UI verified through nine simultaneous real PTYs on Fedora GNOME Wayland. Development, AppImage extraction and unpacked RPM ran the isolated fixture. The matrix records 39 PASS and 3 PARTIAL. R6-16, R6-26, ordinary native shell launch, production merge and public release remain gated. [Acceptance and evidence](extensions/v2.3-native-terminal-acceptance.md)

## V2.4 — CLI runtime fixture integration

**Tested.** Metadata-only discovery distinguishes six CLI identities. Codex and OpenCode protocol fixtures support bounded structured runs and isolated typed interactive stdio. Consent stays deny-only and activity is fixture-provenanced. V2.3 native launch gates stay in place. [Acceptance, reproduction and independent handoff](extensions/v2.4-cli-runtime-acceptance.md)

## Independent v0.2 V2.5 — Workspace Terminal

V2.4 is sealed at `377abd13457415eedf15e4d6cafc331c5a968173`. V2.5 is **Tested** in development and extract-only packaging fixtures. The integrated Workspace preserves the existing Chat, project registry, consent, terminal lifecycle and metadata-only runtime contracts. Verification included 222 root and 93 package tests, strict TypeScript, lint, build, Fedora GNOME startup, and nine native fixture panes with development, AppImage and RPM payloads. Physical input and independent native review remain open. [Acceptance and evidence](extensions/v2.5-workspace-ui-acceptance.md)

## V2.5 Ghost Chat Files layout correction

**Tested** in a sandboxed Electron fixture at 1440 × 900 and 960 × 700 CSS px. Navigation, Chat, Explorer, and Editor/Preview stay horizontal. Both dividers resize, Explorer and Editor scroll independently, and closing Workspace preserves the conversation draft and file edits. [Evidence and reproduction](extensions/v2.5-workspace-ui-acceptance.md#ghost-chat-files-layout-correction)

## Final V2.5 closeout

V2.5 is **Tested** in sandboxed development and extract-only package fixtures. The closeout preserves the accepted four-region Chat Files contract, completes the compact project rail and verifies daemon-loss cleanup and fresh packages. [Acceptance and closeout evidence](extensions/v2.5-workspace-ui-acceptance.md#final-v25-closeout)

## V2.6 Activity Engine and Living Pixel Ghost

**Tested** in isolated offline fixtures. The daemon projects bounded, scoped runtime activity and the Workspace renders the six approved expressions. Human PTY observations remain neutral. The closeout verifies reload, daemon loss, motion preferences, the frozen Ghost Chat layout and extract-only packages. Both full V2.6 root suites passed with the original Electron startup deadline. Physical acceptance, independent review and rendering cost qualification remain open. [Acceptance and evidence](extensions/v2.6-activity-acceptance.md)

## V2.7 independent Alpha preparation

**Tested** in isolated offline fixtures. Bounded native saturation and replay, a nine-PTY soak, process-level rendering profiles, supervisor and daemon fault cleanup, and the final regressions and extracted packages passed within their recorded scopes. The exact candidate and open gates are ready for independent fixture review. [Preparation and evidence](extensions/v2.7-alpha-preparation.md)

## Ghost Chat 3-tier Sidebar & 3-tab Inspector (`feat/v0.2-workspace-separation`)

**Tested** (UI/build, Codex ChatGPT subscription metadata handshake & targeted unit suites passed; 12 pre-v0.2 legacy E2E alignment items open) in local SQLite, Codex CLI `0.172.0` ChatGPT `plus` profile (`~/.config/ghost-bot/codex-profile`), and Chromium/Electron window verification (1440×900). Added additive SQLite migration `0016_project_scoped_bots_teams`, project-scoped bots/teams (`LeftSidebar` 3 tiers, `BotEditorModal`/`TeamEditorModal`), `RightPanel` 3 tabs (`Preview | Browser | Context` showing live policy & `5h`/`Weekly` ChatGPT quota windows without mock strings), centered `ChatHeader` inside `<main className="gb-center">` with unified 46px 3-column chrome, and bottom `ChatComposer` controls (`Provider`, `Model`, `Effort`, `Fast`, `Permission`) with `reconcileBotSessionForRuntime` and quick workspace recovery. Wired live `codex` mode in `apps/desktop/electron/main.ts` for normal non-fixture runs (`GHOST_BOT_CODEX_PROFILE_DIR` / `GHOST_BOT_HOST_HOME`), unified tilde-aware workspace resolution between `BotRepository` and `RunOrchestrator`, and constrained Codex efforts to schema-supported values. Added pure React `SafeMarkdown` (zero `dangerouslySetInnerHTML`) in `MessageList` plus `\n\n` paragraph breaks across multi-step tool deltas in `CodexAppServerAdapter` so `**xxx**` asterisks and glued paragraphs no longer appear; compacted `SettingsModal` into 4 clean sidebar groups without noisy dev badges, added missing `.gb-btn`/`.gb-btn-primary`/`.gb-input`/`.gb-select`/`.gb-settings-card` styles, fixed `.gb-setting-row` checkbox flexing, and tidied `KnowledgeSettingsSection`. Verified with `pnpm typecheck`, `pnpm lint`, `pnpm --filter @ghost-bot/desktop build`, targeted `node --test` suites, and Electron visual screenshots.

### 2026-12-03 · Claude and Google subscription routes (#4)

Implemented external-terminal handoff in Settings › Accounts & Usage › Connections. Claude has a labelled offline transcript. The Google card opens vendor-owned Antigravity CLI via a fixed-argument Ptyxis launch on Linux with native user confirmation, or provides commands for manual use. It does not read credentials or enable either API adapter. The ordinary Ghost Terminal PTY remains gated. In an isolated temporary profile, Antigravity CLI 1.5.22 responded to the ACP v1 initialize request; no session or prompt was sent. A separate Ptyxis transport smoke launched the installed binary with `--version` and returned 1.5.22. Provider credentials and live inference were not tested.

Evidence: desktop build, lint, strict TypeScript, three focused unit tests, and `node scripts/verify-subscription-routes-desktop.mjs` passed. The desktop test checks Claude's offline preview and verifies that the Google launcher fails closed in mock mode without API authorization. The native confirmation dialog and the user's subscription were not exercised by the desktop test.

### 2026-12-03 · Antigravity in the Ghost Chat composer (#4)

Built on the current composer UI from #65 (`0246f11`) plus the earlier Claude demo. Settings separates subscriptions/demos, API keys and local runtimes, provides inline Antigravity account/model status, and uses a compact horizontal settings navigation at narrow widths. Ghost Chat now routes Antigravity through the daemon and official ACP, not a terminal window. Electron live metadata verified personal Google AI Pro, discovered Gemini, and configured plan mode without sending a model prompt. Local ACP fixture checks a successful text turn, forbidden permission callbacks, and failed tool attempts, including the daemon run and saved-message path. No production terminal ports or launch permissions were enabled.

### 2026-12-03 · Ghost Terminal opening path and workspace boundary

The development build now exposes an opt-in disposable Ghost Terminal window from the Terminal empty state. Main uses a fixed fixture command, a separate session bus, no renderer-supplied project/command, and a native confirmation. The existing trust dialog still gates the shell and normal project PTY remains disabled. Production packages do not advertise the preview. The terminal test verifies the new button's cancel/confirm route and starts a separate fixture process. The existing native/Wayland suite passed startup, real shell input/output, split panes, resize, replay and owned-scope cleanup. The roadmap assigns Chat the conversation/approval surface and Terminal the execution workspace, sharing the existing project/file/Git services.

### 2026-12-03 · Provider model names and Antigravity thinking level (#4)

The composer and Bot Editor show human-readable model names while preserving routing IDs. Antigravity reads the separate ACP Model and Thinking Level option groups rather than representing each effort as a new Gemini model. The daemon checks that the chosen effort, model and protected plan mode remain active before submitting a prompt; legacy effort-suffixed selections remain compatible. The installed CLI 1.5.23 confirmed Low, Medium, High and Extra for Gemini 4 Hydrogen with no model prompt. Seven focused tests, lint, strict typecheck, desktop build, and the desktop account/composer smoke passed. The desktop smoke selected Low and confirmed persistence; the fixture verifies that requested effort reaches ACP before prompt dispatch. Permissions remain limited to the modes the provider runtime actually enforces.

### 2026-12-03 · Antigravity Workspace Auto for file edits (#4)

The Linux composer enables Workspace Auto when its Bubblewrap/keyring and official ACP accept-edits probe succeeds. Electron asks for native per-bot approval of the canonical path; the daemon rechecks the grant and checkout identity, pins a descriptor into the mount, uses a fresh profile and a filtered Secret Service connection, and keeps commands, web tools, and MCP denied. Git metadata, common environment files, and local dependency trees are masked. Shared writable files, linked protected metadata, nested mounts, hard-linked files and replacement checkouts fail closed. Grant switches or restarts require a new consent. Tests cover actual mount-limited writes, protected paths, outside symlink rejection, grant isolation, and native cancel/allow UI with a real Google account. The real CLI opened an authorized workspace in accept-edits mode; no real user prompt, edits by the live model, or spend were performed.

### 2026-12-03 · GitHub checkpoint and Ghost Terminal commit history

Published the Antigravity/Workspace Auto/terminal preview checkpoint (Issue #66, draft PR #67, head `efd0af5`; stacked on #65). Tracked the next Git slice in #68. Ghost Terminal Changes can inspect the selected registered worktree's 25 recent commits, selected message and changed files, plus local cached origin comparison. The metadata-only snapshot uses the existing network-disabled Git sandbox and does not consume repository config or scan working files for history. No change to push/commit gates. The roadmap defines distinct confirmation and verification for future Git mutation.

Verification: lint, strict TypeScript, build, 17 project-registry tests, and Electron Git history on a registered disposable checkout all passed. Verified empty and detached history, commit membership, sensitive-file omission, cached comparison, refresh, and unchanged checkout bytes/mtime. No GitHub repository was mutated by the feature tests.

### 2026-12-03 · Native Ghost Terminal admission, current v0.2 stack (#72)

Integrated the previously prepared native terminal admission, sealed Bash/Fish image, digest-checked packaged PTY assets, per-worktree consent and supervised cleanup without replacing PR #71's Git History or PR #67's subscription UI. The exact system-owned install and independent receipt are still required; the opt-in review profile is temporary and does not load live providers. Native harness and fixture acceptance passed, including registered-workspace cwd, split/resize/replay and owned process cleanup. No production approval was created. No app or release was published.

### 2026-12-03 · Ghost Terminal recovery and human shell UX (#74)

Reorganized the workspace header, current branch/context, action hierarchy and Terminal, Git, Files, Output and runtime empty states without changing Ghost Chat or the integrated PTY gate. A folder whose identity changed now has a native re-selection action; confirming the original folder preserves its project ID and invalidates stale shell trust. Unrelated bot context is not silently shown. Linux builds with Ptyxis can open the selected real registered checkout in a separate human-operated system terminal, after a one-time foreground confirmation and descriptor identity revalidation. A disposable Electron test reproduced the missing identity state, repaired it, proved Cancel never starts a process, started actual Ptyxis in the repaired checkout, and rechecked Git History. Read-only Git and provider separation remain in place.

### 2026-12-03 · Files and manual editing in the registered checkout (#79)

**Tested.** Base: provisional `3574529` (#78). Ghost Terminal opens its own local Files panel on the selected registered project/worktree. It needs no bot link, second folder chooser, or human-shell grant. The daemon revalidates the directory registration and Linux descriptor/mount identity, reuses the bounded text containment routines and validates one-use save tickets against the draft, revision, generation and expiry. Main confirms each save with the exact folder and relative filename, and the editor retains independent in-memory drafts on cancellation or conflict. This does not change Ghost Chat grants, provider execution, Git writes or native PTY release gates.

Evidence: lint, strict typecheck and build; 29 targeted registry/chat-files tests; sandboxed Electron with two disposable Git checkouts using the ordinary desktop route. Verified project-root browsing and nested reads, confirmation cancellation, editing a linked checkout without changing the primary one, keeping the primary draft across the switch, and rejecting an external edit conflict without touching disk. No live provider calls, actual user workspace edits, or packaged-release acceptance.

### 2026-12-03 · Large Git worktree inventory (#81)

**Tested.** Base: provisional `3cf6e7d` (#80). The actual Ghost Bot checkout has more than 90 linked worktrees; the former 64-entry hard failure rejected the entire inventory. Scan at most 256 administrative entries, show at most 64 linked entries, prioritize the selected and registered checkouts, and report partial inventory. An unrelated invalid administrative record is omitted; the opened checkout still requires exact identity, backlink and mount checks. Keep working-change inspection bounded at 48 MiB. The metadata-only history view has a separate 64 MiB limit and returned 25 commits from the actual checkout. No Git operations mutate the repository. Lint, strict typecheck, build and 24 focused tests passed. The installed native terminal and v0.2 release gates are unchanged.

Electron verification: actual checkout in an isolated profile showed the capped inventory rather than “Git layout unsupported,” reported the working-changes budget explicitly, and opened 25 commit summaries and selected commit details. The disposable Git-history desktop regression also passed. Busy read-only inventory and Files requests now share a bounded renderer retry rather than dropping the inventory when both panels load together.

### 2026-12-03 · Ghost Terminal three-column layout (#83)

Base: provisional `b515e0a` (#82). Projects and lazily expandable file trees now share the left sidebar. A file opens the center Editor beside the Terminal tab, and project-specific edits are retained while the explorer is collapsed or the work area changes. The resizable, collapsible right Worktree inspector owns Changes and Commit history, Output, Runtimes and Details. Project removal lives in Details. Developer preview is no longer a primary action, and the external terminal is explicitly named. Ghost Chat, file-save authorization and the real-project embedded PTY gate are unchanged.

**Tested:** lint, strict typecheck and build; Electron files/editor, sidebar conceal/restore, inspector collapse, keyboard tabs, cancel and native-confirmed saves, per-checkout drafts and stale edits; real-checkout worktree inventory and Git history; workspace registration and PTY cleanup in the disposable fixture; and the existing reconnect/external launch test. Inspected dark 1440px and light 990px screenshots. No release or installed embedded acceptance.

### 2026-12-03 · Desktop startup with an existing profile owner (#85)

Base: provisional `a9c728b` (#84). Reproduced the generic exit-code failure and confirmed its cause on the development host: a living Codex-mode Ghost Bot daemon already held the profile lock. The separate Chromium GPU cache line was not the daemon rejection. BrowserWindow now uses Electron's documented profile-scoped singleton to focus an existing window, and a living legacy daemon yields a fixed, readable startup error. The daemon emits only a classified notice, refuses to start if it cannot acquire the lock, and the desktop closes local HTTP connections and requests orderly daemon stop on quit. Real provider mode and saved accounts are unchanged. Isolated Electron tests confirmed duplicate launch, a living legacy holder, retained lock, orderly close, and restart. The real profile's schema check passed; no live provider prompt was sent and the running user window was left open.

[Electron app singleton contract](https://www.electronjs.org/docs/latest/api/app/#apprequestsingleinstancelockadditionaldata)

### 2026-12-03 · Compact Ghost Terminal header (#86)

**Tested.** Replaced the repeated project banner and separate workspace toolbar with a 34px combined row, plus a 28px desktop window strip. Project path is available in the title and Details without occupying another line. Lower dismissible notices avoid moving the upper work area. The sandboxed Electron Files and Git flow checked the height and one-row structure, and visual checks covered dark and compact light layouts. No provider or file-grant changes.

Integrated startup/header/Browser stack: the existing normal desktop reported Codex mode with a connected ChatGPT Plus account and eight discovered models, not Mock. This was a status read, not a provider prompt. The running user window was left untouched. On the integrated build, isolated Electron verified a duplicate desktop, a live legacy holder, recovery of a stale PID record, and display of public HTTPS and loopback pages; compact dark/light layout and Files regression also passed.

### 2026-12-03 · Browser search and YouTube shortcut (#91)

**Tested.** Base: provisional `6d345ad` (#90). Reproduced the address bar treating `youtube` as an unsupported single-label host. The same field now opens the official YouTube homepage for that shortcut and sends other keywords to Google only when submitted. Explicit URLs, local preview origins, sandbox/proxy restrictions, and existing Codex profile behavior are unchanged. Lint, strict typecheck, build and three address tests passed. Sandboxed Electron on isolated Wayland verified an actual Google search URL, the live YouTube page title/visible HTTPS view, example.com, and loopback isolation. No playback, sign-in, or provider prompt tested.

### 2026-12-03 · Everyday Browser navigation (#93)

Base: provisional `0e03dd5` (#92). Added explicit user-operated keyboard shortcuts for the address field, tabs and reload, plus a native right-click menu for permitted links. A separate system-browser button hands off only a visible committed public URL, not the embedded storage, cookies or provider profile. The isolated proxy, sandbox, redirect/loopback policies, download/popup blocking and credential restrictions are unchanged. Verified lint, strict typecheck, desktop build, four focused network/address tests, and isolated Wayland with real Wikipedia, GitHub and example.com HTTPS pages. The maintained Electron test exercised same-origin link opening, cross-origin denial, editor/settings hiding, Chat/Terminal handoff, keyboard actions, and the OS handoff API with an inert spy. The legacy Alpha desktop test still addresses the retired `workspace-tab-browser` selector; it is not release evidence.

### 2026-12-03 · Friends-alpha preflight (#95)

The obsolete Alpha Browser E2E used the retired `workspace-tab-browser` navigation and viewport button text. It now targets the actual Terminal Browser tab, the accessible mobile toggle, and verifies that the isolated browser is hidden while the Editor is active before closing the native view. The sandboxed Electron/Wayland test passed (2/2). Added a separate [friends-alpha checklist](V02_FRIENDS_ALPHA.md) covering a Windows-first Chat pilot, a real packaged subscription response, safe artifact handoff, and explicit platform/feature limits.

The hosted Ubuntu 22.04 CI for `7fdeb63` failed compiling the Linux launcher because its headers lack `MFD_EXEC` and `F_SEAL_EXEC`. The source now supplies the stable [memfd](https://github.com/torvalds/linux/blob/master/include/uapi/linux/memfd.h) and [seal](https://github.com/torvalds/linux/blob/master/include/uapi/linux/fcntl.h) numbers only when the headers do not define them; the kernel still has to accept both and the launcher still fails closed otherwise. Verified compilation with an older-header shim. This is a build fix, not a new activation path.

The UI audit reproduced the Chat context Browser address field collapsing at 960×640 and an explicit Chat-to-Terminal handoff retaining an unrelated selected project. The Browser toolbar now preserves a useful address field in both workspaces, and handoff selects the requested registered project before opening Terminal. Isolated Wayland Electron covered both light/dark, the linked project and editor, and Browser input at minimum window size. Focused lint/typecheck/build passed; no live inference.

## Issue #108 — make Ghost Chat Context actionable

**Tested:** the inspector shows conversation/project scope, selected access, and saved local references with a clear distinction from transmitted content. Usage and routines stay in Settings. On Fedora, a sandboxed Electron fixture verified the actual panel, scoped folder/access, omission of global placeholders, offline reference behavior, and the Edit Bot shortcut. No provider inference was used.

## 2026-12-14 · v0.2 merged toward `main`

Candidate: `feat/72-reviewed-daily-terminal` (`be65e48`, #117), which contains the stacked v0.2 branches #65–#116, merged with `main` (`cbceb8b`, install guides #119/#121). README keeps the v0.2 content with Windows and Fedora install sections updated for the `ghost-bot-v02-dev` RPM.

- Phase 2D recovery tests aligned with cross-provider chat (`e35cd13`): the Codex thread check applies when the bot itself runs Codex, so the fixtures now switch the bot as well as the session.
- Six Electron E2E tests drove the Ghost Chat right-hand Workspace Panel, which is no longer mounted since `5789374`. They now test the same behaviour where v0.2 shows it, in Ghost Terminal (helper `tests/helpers/ghost-terminal.ts`):
  - `alpha2a`: Work area and Worktree inspector tabs with keyboard, inspector resize limits, collapse, themes from Settings, sidebar bot identity, and bot workspace grants (strict input, absolute paths, write consent, root change, restart).
  - `alpha2c2`: bot workspace read and write consent, create, save and revocation through the bridge; Ghost Terminal Files native save confirmation, cancel, reload, dirty-draft conflict and read-only file.
  - `alpha2cd`: native read grant, filename and content search, PDF page preview, cancel and stale grant through the bridge; the file opens in Ghost Terminal and the Ghost Chat draft is kept and not sent.
  - `alpha2d1` and `alpha2f`: Changes and Output under the Ghost Terminal inspector for the folder linked to a bot.
  - `v25-chat-files-layout`: projects, file explorer, editor and inspector side by side, resizing, collapsing, scrolling and a narrow window.
  - Not covered any more because v0.2 has no UI for them: the Ghost Chat Files search box, file preview pane and "Add selection to chat draft".
- Evidence (Linux x64 container, Node 24.24.0, non-root, Xvfb): `pnpm lint` PASS, `pnpm typecheck` PASS, JS build PASS. The six rewritten E2E files: 14 tests pass, repeated three times. The native PTY build could not fetch Electron headers in that container; hosted CI is the gate for it. Root tests: remaining failures in the container match the same failures on `main` there (no D-Bus Secret Service or user namespaces), not v0.2 regressions.


## UI design system foundation (branch `ui/design-system-foundation`)
- Tested: `pnpm lint`, `tsc --noEmit` and `pnpm build` pass; `tests/design-system.test.ts` passes 3/3 (also verified to fail on an injected hex and a changed token).
- Full `pnpm test`: 271 of 278 pass, 2 skipped, 5 Electron E2E fail with `TimeoutError` in `registerTerminalProject` on this Wayland machine (alpha2a, alpha2c2, alpha2cd, alpha2f, v25-chat-files-layout). `alpha2a` was not in the earlier known list and was not compared against a clean `f35cd9e`.
- Screenshots (browser mock mode, dark and light, 1440 and 900 wide): `design/reviews/design-system-foundation/`. Not verified in the real Electron app.

## Ghost Terminal workspace states (#74, branch `ui/74-workspace-states`, stacked on `ui/design-system-foundation`)
- Added `denied` availability, `WorkspaceState` and `workspaceStates.ts`; migrated workspace CSS from `--wt-*` to `--gb-*`; extended `tests/design-system.test.ts` to all CSS.
- Tests: `tests/workspace-states.test.ts` (4), a daemon test for EACCES in `tests/v22-project-registry.test.ts`, and 5 design-system tests.
- Screenshots (browser with a stubbed bridge, dark and light, before and after): `design/reviews/workspace-states/`. They do not exercise the real daemon or the embedded terminal. The Start-shell state was not captured.

## Step 3 · contrast, narrow right panel, diff colours (branches `ui/step3-contrast` -> `ui/step3-right-panel` -> `ui/step3-diff-colors`)
- Inventory and before screenshots: `design/reviews/step3-before/` (INVENTORY.md). After screenshots with matching names: `design/reviews/step3-after/`.
- Contrast: `--gb-accent-fill`, darker light accent and success, accent tint 12%; new AA test over the token pairs. Right panel: tab labels collapse to the active one at 250px or narrower. Diff: `DiffText` + `diffLines.ts` with 2 tests.
- Screenshots are browser mock mode, not Electron. Zoom (Ctrl+= / Ctrl+-) and keyboard-only walkthrough were not done.

## Issue #72 — preparation only (2026-12-20)
Ran step 1 of the v0.2 preflight on fixtures (see V02_RELEASE_PREFLIGHT). Nothing was packaged, installed or approved; native admission stays gated.

## Git on real repositories (0.2.4 and 0.2.5, 2026-12-21)
- Ghost Terminal → Changes shows a file's diff (#170). Status, history and diffs skip generated folders and use the project Git budget, so a normal Node checkout is no longer refused; a linked worktree can stage, unstage and commit when its main repository is also a registered project (#172).
- This entry was staged and committed with the 0.2.5 Changes panel itself, on the linked worktree `ghost-bot-converged`.
- Not done: pull, branch switching, revert, hunk staging, Review push from a linked worktree.
