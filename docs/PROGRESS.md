# Progress log

Evidence for recent work, newest first. It says what was checked at the time, not how the app looks or should look now: that is [the design](DESIGN_SYSTEM.md). Entries for 0.2.42 and older are in [the 0.2.48 copy](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/PROGRESS.md).

## Fixes from the real-app check of 0.2.59 (#297), 2026-12-26

- Found by hand on the installed 0.2.59 on Windows with real Claude, Codex and Antigravity plans, in a throwaway project.
- Codex: codex-cli 0.180.0 with a local fake model (no account, no quota) sends `userMessage` and `reasoning` items in a text-only turn, and a command item between two deltas of one message. 0.2.59 turned these into tool events and a paragraph break; the fixed adapter reports only the command and keeps the message whole. New `tests/codex-item-events.test.ts` failed before the fix. An unknown item kind still counts as a tool.
- The same false tool events made the Codex sandbox check count a try that never happened, and kept an empty Codex reply from being seen as empty. Both now look at real steps only.
- Hand off called the bot Git route, which needs a read grant given by hand in the file panel; the electron test granted it first, so it passed. A registered project that is exactly the bot's folder is now read through the project registry.
- File conflicts: a second save during a Git read hid that writer. One failed read removed the card.
- Not run: the fixed build on a real account, and the branch label and Shared rules default in the running app.

## Release 0.2.59 (#259), 2026-12-26

- `main` at a4be758 (before the version change): Linux CI, CodeQL, the Windows installer and installed-app check, and the Fedora package check passed.
- The release checks no longer name one version. `scripts/stage-release.py`, `verify-installed-upgrade.mjs` and `verify-windows-app.ps1` read it from `apps/desktop/package.json`, and the staging script reads the required screenshots from `ci.yml`. The upgrade check still starts from an exact synthetic 0.2.57 database.
- Not run: an update from an installed 0.2.58, real data, and real provider accounts. There is no database change between 0.2.58 and 0.2.59.

## Branch label after a switch (#273), 2026-12-26

- Branch `fix/273-branch-label-refresh`: `tests/project-refresh.test.ts` adds a case for the 10 s worktree re-read (only while shown, one read at a time, a failed read skipped, only a change reported). Passes on Windows; lint and typecheck clean.
- Not run: the app itself with `git switch` in an embedded terminal.

## Push preview count (#267), 2026-12-26

- Branch `fix/267-push-outgoing-count`: a branch the remote lacks lists only the commits its default branch lacks (the tip from the same `ls-remote`); a tip missing locally omits the list. New `tests/project-git-push-outgoing.test.ts` (real Git, runs on Windows) failed before the change and passes; the Linux-only `project-git-push.test.ts` now expects 1 commit, not 2, and runs on CI only. No UI change, no account.

## 2026-12-26: cumulative A1+A2+A3 integration (#259, #262)

- Accepted A1+A2 baseline main a8e500ba; standalone A3 ca954d53 passed Linux (626/640 root tests with 14 pre-existing environment-gated skips, 93 workspace tests) and Windows installed smoke, four actual manifest-bound light/dark viewport images, exact ordinary group/private click and dismissal. These are previous-head results, not cumulative acceptance.
- Reconciled shared session visibility and native cancellation, Main/preload IPC and search/summary navigation. Monotonic navigation tickets invalidate deferred results; serialized active session writes prevent older search/summary changing selection after newer navigation. Summary is hidden while search is active. Exact group run/discussion summary targets remount the team with the selected view; private tasks and archived search stay distinct.
- Local offline focused 27/27 pass (including 50k migration, prior-day SQLite and queued/deferred navigation). The pinned pnpm binary/cache disappeared after machine maintenance; copied existing dependencies from identical accepted A2 lockfile for local checks, no new dependencies. Fresh exact hosted frozen install, complete gates and normal-user regression remain required. Local renderer bundle and Main/daemon compilation succeeded on the intermediate reconciliation; native PTY header retrieval is blocked by DNS in the cloud, so do not mark the full build green locally.

## 2026-12-26: local chat search, backend foundation (#261)

- Additive migration 18 builds local chat text projection and FTS5 when available, with bounded literal/prefix search and indexless fallback, Vietnamese diacritics/đ folding, deletion and visibility reconciliation. Archived personal and group records retain navigable IDs. No provider/model calls. The A2 handoff is wired to local IPC, sidebar results, read-only archived transcripts and active group discussion/reply anchors. The 50k migration fixture is not a substitute for running the packaged app.
- Initial independent fixture upgrade from copied 0.2.57/17 with 50,000 historical messages retained all 50,000; 20 queries p50 1 ms/p95 5 ms, session deletion removed its hit. The follow-up reviewer/chaos fix updates visibility and fallback cancellation/SQL query plan; on that local candidate 9 focused + 9 adjacent tests pass, with rare indexless hit at 114 ms in the 50k in-memory fixture.
- New private socket-only route rejects TCP, validates bounded query and cancels fallback on disconnect. Positive Unix-socket integration test cannot bind here (EPERM); TCP negative check passed. Exact-head CI, real app flow and screenshots remain required before merge; no UI acceptance claimed.

## 2026-12-26: A1 file conflict (#260)

- Group follow-up: a migrated temporary SQLite fixture and two concurrent offline Codex test doubles wrote one file through the real run orchestrator. The wrong group could not Stop either; the chosen child was cancelled while the other stayed running. This is daemon-level coverage, not a visual group acceptance.
- Wired Handoff 3: polling for active chats, project-scoped read-only UI, explicit single-run Stop, diff pane and Files in use. Built-app fixture uses isolated data and a local executable emulating two writers. Desktop acceptance and screenshots not yet verified.

- Read-only, bounded project conflict calculation: successful structured Codex write events scoped to the registered Git identity, dirty paths and worktree; incomplete observation remains unknown, never a clean result. No inference of ownership from an idle/active terminal or unstructured text. No lock, stop or automatic write actions added.
- Initial implementation was independently reviewed; follow-up scope/identity and incomplete-snapshot regression added. The worker's final local focused suite and metadata replacement fixture passed; see [file conflict details](FILE_CONFLICTS.md).
- Cloud Git containment and Unix socket startup failed on this platform (existing baseline sandbox failure/EPERM). Exact-head hosted test, separate review, built app user flow and screenshots still required; no claim of two visible chat warnings or Stop delivery. Handoff 3 supplies the visual design.

## 2026-12-26: daily summary card (#262), implementation checkpoint

- The first personal chat can show the previous local day. Activity is computed from stored data, with no model or schedule. Personal, group discussion and validated private task rows have distinct navigation paths. Continue on personal chats appends an unsent draft. Switching the local time zone invalidates the window on focus, even when the date text stays the same.
- Added typed Electron IPC, preload bindings and a production Electron test with a mock profile. The test requests light/dark views at 1440×900 and 960×640, checks the active session and unsent draft, and reopens the app to verify dismissal. A test definition is not a screenshot or a completed gate. Installed app interaction, screenshot evidence and regression remain unverified.

## 2026-12-26: daily summary, local backend only (#262)

- Scope: local previous calendar day, recent runs, approved/recorded relative file changes and pending approvals/private tasks; dismiss by the local display day. No model or provider call. Bounded projection, deterministic pending-work priority, private linked-session classification, malformed old metadata handled fail closed; no database migration.
- Added a daemon Main-socket-only read/dismiss route. No renderer bridge, card, navigation UI or new design: the design handoff is outstanding, so the feature is not complete.
- Checked by the independent tester on the initial backend: 13 focused/neighboring tests, 7 timezone probes (including DST and international date line). The follow-up hardening and route are a newer head; CI/review must check that exact head.
- Local positive Unix-socket test cannot start in the cloud (EPERM, including an approved retry). TCP negative test passes. Actual built-app interaction/screenshots and full regression have not been verified; do not merge until the required gates pass.

## 2026-12-26: generated group plan slice (#275)

- Offline deterministic fixture only: strict JSON schema, member/DAG/order/bounds and immutable final lead summary checks. Expiring, one-use draft review binds exact edited plan, goal, group and routing state; explicit discard or restart invalidates the capability. Private Main-socket routes and generated mock dispatch refuse live mode. No model, project file read, tool approval or worker dispatch during generation/review.
- Real migrated SQLite service probe observes zero team runs, tasks and worker runs before Run; altered, revoked and replayed confirmations rejected. Exact explicit Run creates one parent, not an implicit worker. Focused validator/editor and adjacent tests passed (14 total at implementation checkpoint; final targeted 5 passed after credential and revocation hardening). Full lint passed at checkpoint. Complete exact-head lint/type/build/full suite, independent review, installed-app validation and screenshot evidence remain merge gates. A native mock-profile test is defined, but its existence is not evidence of a successful run.
- Full checkpoint a464bab: frozen install, lint and typecheck passed; root suite 634 tests, 532 passed, 90 failed, 12 existing skips; recursive suite failed in computer-use isolation. Initial full build failed at Electron native-header DNS download after portable build passed. Built Electron launch failed at the Chromium singleton socket (EPERM); no images were produced. Independent mock service probe confirmed both successful offline worker completion and a mode change to live refusing every worker/approval row. Follow-up credential-pattern test first failed then passed after reuse of the memory package recognizer; focused/adjacent 14/14. Exact final build and full regression still pending. Do not classify all failures as environmental.
- Live lead code-reading is not implemented: no proven strict provider-specific no-approval/read-only planner boundary here. Keep it gated. B1 editable per-step reply ceiling, drag/Undo and exact visual acceptance remain outstanding; no release or merge claimed.

- A7 integration checkpoint on accepted A1–A4+A6 main: bounded native registered-root read-only source facts, exclusion of credential-bearing/hidden/external or large/binary source, exact project and roster binding, snapshot digest rechecked before Generate/Review/Run, final synchronous project mount verification. No raw source text in plan, no live provider, no tasks before explicit Run. 7 focused tests pass including real registered source and stale-file review; daemon/renderer scoped TS and lint pass. Offline frozen install failed (missing pnpm store), local checks used dependency copy from an identical lockfile. Step name, drag, exact Undo and Ctrl Enter wired; no claim of actual UI evidence before hosted runs. Per-step soft reply ceiling and actual AI lead planning remain blocked.

## Prompt stalls (#251), 2026-12-25

- Branch `fix/251-prompt-stall`: new tests codex-will-retry, codex-version-generation, send-without-waiting, reconnect-notice, delta-batching, crash-unlock, silence-limit, no-silent-end, antigravity-slow-start, plus cases in claude-plan-cli. Fake-CLI cases with shebang scripts run on Linux CI only.
- Windows, dev build on a throwaway profile with mock `claude.exe`, `agy.exe`, `codex.exe` (no real account): 11 cases passed — plain replies from all three; Claude API retries and Codex reconnects shown then cleared; empty replies and crashes of each give a reason and Retry; agy that quits before the session is opened again with one prompt; agy that quits after the prompt shows its stderr and is not resent. Killing the daemon mid-reply and reopening: the chat was not locked and replied.
- Lint and typecheck clean. Tests that fail on Windows on main (codex-adapter 2, claude-plan-cli 5, antigravity-acp 1, phase-2d, phase-2e, alpha2f, phase-2c) fail the same on the branch.

## 2026-12-25: Check Codex from the app (#255, branch fix/codex-verify-in-app)

An installed build had no way to allow a Codex version on Windows (only `pnpm verify:codex` in the source folder), and the picker called that state "not installed". Added `RuntimeRegistry.verifyCodex()` behind `POST /runtime/verify-codex` (IPC `ghost:runtime:verify-codex`), the same five probes, recorded only when all pass and only with a ChatGPT sign-in; "Check Codex" in the model picker and Settings, state "Not checked". Checked: typecheck, eslint on changed files, `tests/codex-verified-versions.test.ts` (new: pass records, leaking sandbox and no sign-in do not) and `tests/minor-fixes.test.ts`, 14/14; 30 related non-window test files show the same 13 failures as `main`, none new. Not checked: a live run against a real Codex 0.180 and the real window.

## 2026-12-25: terminals in the right panel (#252, branch feat/252-terminal-panel)

- Handoff 2, parts 4 and 1. Overview lists every terminal of every project (Needs you, Working, Idle with their times; six at most, "Show N more"), or New terminal when there are none. In Chat a picked terminal is the running pane itself, moved into the panel (480 wide, kept apart from 340) and typed into; × gives it back. Split shows the shown terminal's folder, branch, "No uncommitted changes" and the other terminals, and picking one moves the centre. A pane says when it is starting, could not start or ended.
- Checked on Windows 11: typecheck, lint, `tests/panel-cells.test.ts` (6, two new) and `tests/design-system.test.ts`. The dev build was opened on a throwaway profile: Overview shows Terminals and New terminal.
- Not checked: typing in a terminal moved into the panel, in the real app. Embedded terminals need the packaged app, and the packaged app shares its profile and lock with the installed one, so it was not run beside it. The Electron window tests were not run.

## 2026-12-25: Terminal's left panel, one line per item (#252, branch feat/252-terminal-left-panel)

- Handoff 2, part 3. Project 32, branch 28, terminal 32. A project lists main, where the person stands and branches with terminals; the count cells, "N more worktrees" and Running terminals are gone. The main branch opens the worktree picker (300 wide: search, Has terminals, Nothing open, folder at the foot, New worktree; Open and, for worktrees opened as projects, a bin on hover). A terminal line is its task with a state icon; × on hover closes it, asking first while it runs.
- Checked on Windows 11: typecheck, lint, `tests/panel-rows.test.ts` (3, two new) and `tests/design-system.test.ts`. Dev build on a throwaway profile with a repo of four worktrees: the left panel and the open picker match the handoff.
- Not checked: terminal lines, their states and × (embedded terminals need the packaged app, which shares its profile and lock with the installed one); the Electron window tests.

## 2026-12-25: tabs in the panes (#252, branch feat/252-tabs)

- Handoff 2, part 2. The title bar no longer holds Terminal and file tabs. Files open in their own pane beside the terminals, one 32px tab each (× always, unsaved dot, middle-click). A terminal's 32px caption is its tab (× always, middle-click, asks while running). A file that is not text shows "is not a text file" with Show in folder (new `files:reveal`, path checked inside the registered folder) and Close tab. File names in chat replies are links only when the project lists the file.
- Checked: desktop and Electron typecheck, eslint on the changed files, `tests/design-system.test.ts`. The Electron tests that used the old tab row were pointed at the new names but not run (they open windows).
- Not done from the handoff: several tabs inside one terminal pane, dragging a file tab to split or move, and resizing the file pane (it takes half the centre).

## 2026-12-25: reads survive a change of trust (#247, branch fix/247-reads-survive-trust-change)

- The first Windows package check of 0.2.56 stopped with "Project operation is no longer current": worktrees were read while the project's terminal permission was being granted. The race is older than 0.2.56. Reading worktrees, status and the GitHub address now starts again, up to three times, when the project's trust changed meanwhile; anything that writes or gives authority is still refused.
- Checked: a new test in `tests/v22-project-registry.test.ts` that failed before the change.

## 2026-12-25: discussions, pull requests and the drawings compared, version 0.2.56 (#238, branch feat/238-discussions)

- 0.2.55 was merged (PR #237) and released before this.
- A group can have several discussions. Migration 17 adds `discussion_id` to `team_discussion_turns`; empty means the first discussion, which holds every older message. One reply runs at a time in each discussion, and a private task's summary goes to the discussion it was given in.
- Overview lists up to eight open pull requests of the project's github.com `origin`. The daemon asks `api.github.com` with the token of `gh`, which never leaves it; the window gets numbers and titles, and the address opened is built in the main process. No sign-in, no GitHub origin or no network shows nothing. Push was not changed.
- The drawings were rendered and put beside the running app. Left on purpose: provider permission names, the terminal consent note, "This cannot be undone." when deleting a bot, Everyone in the @ list, the unit beside a limit, CLI setup on its own line in Accounts. The MCP page was left for the maintainer; the state dot and row sizes it shares with the other pages did change.
- Tests added: old messages kept by migration 17; two discussions replying at once, Stop ending only its own, a second message refused while one runs; drafts kept for each; 27 discussions with long names at 960x640, by keyboard; pull requests with a stand-in for GitHub (addresses, titles with control characters, too many, errors, the kept list) and in the app.
- Fixed on the way: the bell's dot was on for anything running and off for a signed-out provider.
- Found by CI on a slow machine, and already in 0.2.55: the window gave up on a bot's browser after 5 s, while starting it may take several times that; the browser could then be open with no Stop shown. The browser's requests now wait up to 60 s, and the list is read again after an error. With the processor held to 60% of one core `tests/bot-browser-electron.test.ts` failed before the change and passes after it.
- Checked on Fedora 45 (offline runtime, private displays): lint, typecheck, build; 411 tests without a window (5 skipped); 161 Electron tests in three groups (3 skipped) and the 5 of the terminal menu; `scripts/verify-phase-2e-acceptance.mjs` with no console errors. Chat, Split and Terminal at 1440x900 and 960x640, dark and light, with narrow and wide panels: nothing outside the window, every button named and at least 24px. The pull request reader was run once against GitHub with the real `gh` sign-in.
- Not checked: real Claude, Codex and Antigravity replies in two discussions, Windows by hand, a screen reader.

## 2026-12-25: the new layout, version 0.2.55 (#236, branch feat/236-ui-handoff)

- Every screen of the UI handoff is built except the parts it leaves as they are, "New discussion" and pull requests (see [known issues](KNOWN_ISSUES.md)). [The design](DESIGN_SYSTEM.md) and its pictures describe the result.
- Removed from the right panel: the preview of the last artifact (the approval card in the chat opens the diff or command), Bot activity, saved memory (Settings), the model line (message box). The viewer window for a bot's browser is now the Browser tab.
- Fixed on the way: a settings change of one field reset the other fields of its group (`packages/shared-types/ipc.ts`); a wide right panel left the window in Split; the bell and the panel worded a terminal's question differently; white letters on some project icons were under 4.5:1.
- Security: Auto, Skip permissions, removing a project and removing a worktree are asked in a window of the main process with no script. `liveModelDrivenEnabled` is still false; a bot's browser still needs the tick for each session and a press for each action, and Stop is in the status bar in every mode. The daemon was not changed.
- Checked on Fedora 45 (offline runtime, private displays): lint, typecheck, build; 410 tests without a window; the Electron tests in three groups, and the five that need a real pointer on Xwayland; `scripts/verify-phase-2e-acceptance.mjs`. In the app at 1440x900 and 960x640, with the side panels at 180/240, 240/340 and 380/800, dark and light, in Chat, Split and Terminal: nothing outside the window, every button has a name and is at least 24px, text at 4.5:1. Tab alone reaches everything in Chat with a visible focus; nothing moves with reduced motion.
- Not checked: real Claude, Codex and Antigravity accounts, a real MCP connection, the installed Windows app beyond what CI does, a screen reader. `scripts/verify-cu5-computer-use-desktop.mjs` and other old scripts that no command uses still look for the old labels.

## 2026-12-25: version 0.2.54 (branch chore/release-0.2.54)

- 0.2.53 plus #233 (the RPM updates itself; the downloaded installer is deleted). The release attaches `latest-linux.yml` beside the RPM.

## 2026-12-25: the RPM updates itself (#233, branch feat/233-rpm-self-update)

- Update on Fedora downloaded nothing: only the installed Windows app installed updates, everything else opened the release page. The release RPM now carries `resources/package-type` (`rpm`) and `resources/app-update.yml`, and `scripts/build-rpm.mjs` writes `latest-linux.yml` beside it, so `electron-updater` installs the RPM through `pkexec dnf`. CI uploads `latest-linux.yml` and checks both files in the installed RPM.
- The update check offers the `.rpm` on Linux and keeps the release page for when it cannot install (no RPM install, no `latest-linux.yml`, failure).
- The downloaded installer stayed in the updater's `pending` folder on both systems. It is removed at the next start. On Windows that folder is `%LOCALAPPDATA%\@ghost-botdesktop-updater`, read from the 0.2.53 installer's `app-update.yml`.
- Checked: typecheck, lint, `tests/desktop-update-check.test.ts`, `tests/rpm-requires.test.ts`; `pnpm package:rpm` built 0.2.53 with both files (0644) and a `latest-linux.yml` whose sha512 and size match the RPM.
- Not checked: an update from one installed RPM to the next (needs a release with `latest-linux.yml` and the administrator password), the Windows clean-up on a real install.

## 2026-12-25: version 0.2.53 (branch chore/release-0.2.53)

- 0.2.52 was never released, but test builds with that number are installed, and the app offers only a higher one. So the same code goes out as 0.2.53, and the changelog section moved with it. The RPM takes its version from `apps/desktop/package.json`.

## 2026-12-25: folders without Git, after trying #229 and #230 together (branch fix/0.2.52-non-git-and-permission-names)

- #229 and #230 were run together in the app and do what they say. Found next to them and fixed here:
  - A pane saved without a worktree was still refused once `git init` had been run in its folder (and one saved with a worktree once `.git` was gone). `reopenPane` now asks for the folder's worktree as it is instead of using the saved one.
  - Coming back to the app after a `git init`, it could say "No projects registered": the list left out a project whose trust another request was invalidating. It is read again now.
  - From another project the notice about terminals that did not reopen could not be cleared. It has "Show the one in <project>".
  - After a `git init` the running terminals vanished from the project list; it matched them by worktree. After `.git` was removed, Files kept its change marks.
  - "Add repository folder" with the same folder chosen again did nothing and said nothing.
  - Editor: a Bypass bot switched to Codex while Codex is not connected kept Full Access, which Codex never offers; and Bypass left the list as soon as another mode was picked.
  - Antigravity's messages said "Workspace Auto" and "Read Only"; its menu says "Accept edits" and "Read only". `scripts/verify-subscription-routes-desktop.mjs` looks for the new names, not run.
- Checked: typecheck, lint, unit tests, `tests/reopen-panes-electron.test.ts` (new); in the running app with stand-in `claude` and `codex` commands: restart with panes of a plain and a Git project, `git init` and removing `.git` in between, chat, group, Files, Git tab, Split, moving the folder and reconnecting; the editor with Claude, Antigravity and Codex answering by hand, Codex also as not connected.
- Not checked: Windows by hand, the real CLIs and accounts.

## 2026-12-25: permission names in the bot editor (#227, branch fix/227-bot-editor-permission-names)

- The Create/Edit bot dialog listed fixed names (Read Only, Ask Approval, Workspace Auto, Auto) and showed modes the provider lacks as "(Unavailable)". It now uses `PERMISSION_ORDER` and `permissionName(mode, runtimeId)`, like the chat menu: each provider's own names, and only the modes it offers. Read only stays; Bypass still shows only for a bot that already has it.
- Checked: typecheck, lint, `tests/bot-delete-confirm.test.ts` and `tests/design-system.test.ts`.
- Not checked: the dialog in the running app; `scripts/verify-subscription-routes-desktop.mjs` still looks for the old names in the chat menu and was not run.

## 2026-12-25: reopening panes of a folder without Git (#228, branch fix/228-reopen-pane-without-worktree)

- "Try all again" looked dead: the stuck pane was a Claude pane of a project folder that is not a Git repository, saved with `worktreeId: null`, and `reopenPane` refused every pane without a worktree, so each retry failed the same way and the banner came straight back. It now reopens such panes with `worktreeId: null`, as the schema expects.
- Checked: typecheck, lint, `tests/agent-panes.test.ts`; the stuck pane was read from the saved data of the installed build.
- Not checked: a reopen in the running app; there is no test for `reopenPane`. The banner still counts panes of every project without naming the project.

## 2026-12-25: second full pass over the 0.2.52 fixes (branch fix/0.2.51-retest-bugs)

- The whole app again on the fixed build, not only the listed findings. Old findings: none came back, except that the arrow keys did not reach the menu of a bot under Conversations (those bots are a list themselves).
- New, all fixed: words shown twice when a message joined a running reply (the stored text was ahead of the events still to be read); Git, file and folder clicks refused while a panel was loading; a half-written diff note staying behind when its file was staged; a group's draft, queue and goal lost on opening another chat; run limits saved as something else or refused with a raw message; plan steps made in the same millisecond listed in random order; letters typed right after picking an @ name; inner words in a stopped step; a denied action failing the run with an internal error (offline preview only); a bot's line in the sidebar going blank while it writes; the tabs of a 960 px Split hiding the open file.
- Also fixed: the project list failing as busy, and the RPM, whose spec had stayed at 0.2.49 while the script looked for the new version's file. Both now read `apps/desktop/package.json`; build it in CI with target `packages`, which no push does by itself.
- Checked: typecheck, lint, unit tests, the Electron tests; in the running app with the offline mock and, for steps, approvals, joining, queueing, Stop and groups, a stand-in Claude Code (`~/.local/bin/claude` speaking stream-json). `diff-notes-electron` failed in about one of three runs before the busy fix and passed 12 of 12 after it.
- Not checked: Windows by hand (CI installs and drives the installer), real accounts, real `agy` output, typing with Unikey.

## 2026-12-25: fixes from retesting 0.2.51 (branch fix/0.2.51-retest-bugs)

- 36 findings of the 0.2.51 retest: one severe (Close idle closed terminals with a command running), the medium and small ones, and the parts of 13 older findings that were still open. The type-to-jump list of the bot editor is left out: it exists only on `fix/bot-editor` (#218). The Electron test fixes of #225 are merged into this branch, so that CI can check it.
- Found on the way: the Details panel kept a project's old folder after Reconnect; a held arrow key on a panel's edge counted from an old width; a queued message sent while it was being edited lost the new text; a private task waiting for approval was missing from the header's count; the discovery test hung because nobody answered the read access box, so CI never reached the files after it.
- Checked: typecheck, lint, the unit tests (the 17 that fail in the Linux sandbox used fail there on 0.2.51 too: no Chrome, keyring, real bubblewrap or KaTeX), and the Electron tests of the areas changed. In the running app (offline mock, Linux, shells and CLIs replaced by stand-ins): each fix by its own steps, dark theme, 1440 and 960 px windows.
- Not checked: Windows, real accounts, the field names of a real `agy` step's output, typing with Unikey, light theme by eye.

## 2026-12-24: notes on diff lines (#219, branch feat/219-diff-notes)

- `diffRows` counts each hunk against its `@@` header, so a removed `-- comment` and an added `++ x` line are lines of the hunk, not file headers. Notes are kept per project and worktree in memory only (`state/diffNotes.ts`, at most 50, 2,000 characters each). `placeNote` keeps a note where its code still matches, moves it to the only other match, else marks it Outdated. `formatNotes` masks keys with `maskSecrets`, turns ``` into ''', and cuts quotes to 40 lines and 2,000 characters. The draft goes through a new `draft` workspace request; App refuses a group or task chat, a draft that is a slash command, and a result over 30,000 characters, and then keeps the notes.
- Checked: typecheck, lint, the design-system test, the unit tests for diff rows, note placement, the message and `appendDraft`. In the dev build on a disposable profile with a sample repo: the `-- comment` line and its numbers; notes by mouse (+, drag stops at the hunk edge, Shift) and by keyboard only; Esc asks first and never closes the diff; notes kept across files, the Files tab and staging; a changed file marks the right note Outdated; Add to chat keeps the draft, adds the notes after it, switches to Split, puts the cursor at its end, starts no run and leaves `git status` unchanged; the key is masked; a group chat turns the button off with the reason; Vietnamese text; Ctrl+Enter during an input-method composition does not save; dark, light and a 900px window by screenshot.
- Also checked: `tests/diff-notes-electron.test.ts` (3 cases, including a task chat) passed on Windows through a launcher that puts the profile in the test folder, not the developer's. A real CRLF file (autocrlf off, `\r` in `git diff`): the note sits on its line, follows it when two lines are added above, and the draft has no `\r`. The accessibility tree reads each line as a button such as "Added line 2: int x = 10;", not the CSS numbers.
- Not checked: typing with Unikey. It runs on this machine, but Windows would not let a script bring the dev window to the front, so no real keys were sent; only a composition sent through the DevTools protocol was tried. A real screen reader.

## 2026-12-24: unified shell test (branch ui/unified-shell)

- From the maintainer's mockup (`ai_studio_code.html`): darker surfaces and hairline borders, the Chat / Split / Terminal switch centred in a 42-high title bar, one 26-high status bar for every mode (plan limits, running terminals, Terminal's branch and trust), Split with chat and terminals side by side, flat right-panel sections, and one model picker in the composer with an effort gauge.
- Not taken from the mockup: its model names, effort levels and quota numbers. The picker lists what each provider reports, so a model shows exactly its own levels. Its permission names (Ask, Plan, Auto-edit, Full auto), Ultracode and Ultra switches, the breadcrumb, Delegate / Round-robin / Broadcast and "Ask agent" were left out: they need behaviour the app does not have, or would rename modes enforced at execution.
- Checked: typecheck, lint, the design-system test, and the tests that open no window (no new failures against `main`: 86 fail on Windows on both). The dev build was opened on a disposable profile with real CLIs: model picker with Codex (two models, five levels), Split, Terminal, status bar with real Claude, Antigravity and ChatGPT limits.
- Not checked: light theme by eye, a project with running terminals in Split, group chat, the window tests.

## 2026-12-24: one baseline — `main` is the installed app

- Local `main` was 0.2.48 while the installed app was 0.2.49 test-2 (`fc858e1`, branch `try/0.2.49-test`). Agents started from `main` and from old worktrees, so they kept undoing newer work, such as putting the Terminal view's terminals back in a vertical list. `fc858e1` was merged into `main`; `git diff fc858e1 main` is empty.
- All 28 extra worktrees and the old local branches were removed. Only `main` and `fix/claude-task-notice` (not merged yet) are left. Every branch was saved first in a Git bundle and each worktree's unsaved changes in a patch, outside the repository. Remote branches on GitHub were left as they are; they are history, not a base.
- `AGENTS.md` now says the baseline is local `main`, and `NEXT_STEPS.md` was rewritten against it.

## 2026-12-23: archived chats and deleting for good (branch ui/chat-panel-fold)

- `deleteSession` and `deleteArchivedSessions` in `sessions/repository.ts` delete in one transaction, children first, with foreign keys on: run_events, terminal_commands, cu_sessions (its approvals and ledger follow), approvals (mcp_approval_bindings follow), runs, then the session with its messages. The id also leaves `ui.activeSessionByBot.v1`, `ui.sessionReadAt.v1` and the list of runs that did not stop.
- Kept on purpose: usage_records, so totals stay right, and audit_logs, which gets one `session.delete` line with the id and no text. Saved memories stay too. scheduler_tasks and the group and routine links are never touched, because their chats are refused (409 SESSION_LINKED). A test lists every foreign key to sessions, runs and approvals and fails when a migration adds one.
- Checked on Windows in a packaged copy with its own profile and a stand-in Claude: New five times, search, archive, Undo with its draft, View archived, Restore with messages, Esc and focus in the dialog, delete the open chat, a running one (refused), all archived, the last one, by keyboard only, after a restart; then the database: no broken keys, no rows without a chat.
- Not checked: the window tests in `tests/`. On Windows they ignore their temporary folder and would open the developer profile. Refusing a routine's chat is tested in the daemon, not on screen.

## 2026-12-23: answering an agent from chat (branch ui/chat-panel-fold)

- `terminalQuestion.ts` reads the box on the pane's screen and gives up unless every part is certain. `answerPane` moves the mark with the arrow keys and presses Enter only when the same question shows the chosen option marked. `answerIn` is the one place that decides who answers; a full-auto mode would go there.
- Checked with the real Claude Code 2.1.357 on Windows against a local stand-in server, so without quota: trust, command, file, fetch, questions with several steps; Yes and No pressed in the chat of a packaged copy. Its screens are the test fixture. The resume box needs a subscription, so its text comes from a saved pane and answering it is only simulated.
- Not checked: other Claude Code versions, Linux, the window tests. Codex and Antigravity boxes only offer Open terminal. Group chats do not show the card.

## 2026-12-23: steady In progress card, terminal card, linked files (branch ui/chat-panel-fold)

- In progress keeps one height; terminal prompt cards have space above their buttons and a preview without tips, empty prompts, rules and the mode line; linked media, notebooks and CSV files show under the reply. The main process reads them, only for a registered project, checks the real path before and after opening, and reads one file at a time so the registry stays free.
- Checked on Windows in a packaged copy with its own profile: the card is 65px idle, running and with ten tasks; a real PowerShell pane with the noise lines; all six file types played or shown, a damaged sound, a missing file, a file outside the project, and a notebook with scripts and a terminal prompt in it, none of which ran.
- Not checked: links through file symlinks (this Windows account may not make them; folder junctions are), Linux, files over 64 MB, the window tests. Files attached to a message are not shown: the app keeps only their name and size.

## 2026-12-23: folding cards beside the chat (branch ui/chat-panel-fold)

- The project, Terminals, Bot activity and Plan usage cards share `PanelFold.tsx` with the group panel and remember their state. The project card is one line when closed, with a small button; terminals are one line each, without output.
- Checked on Windows in a packaged copy with its own profile and real PowerShell panes: long task names, 240px width, keyboard, light theme, state after changing chat and after a restart, the button does not fold the card, the group panel looks the same. Not checked: `chat-conversation-context` and `chat-terminal-link-electron`, which open windows; the first was changed to open the project card.

## 2026-12-23: replies flow in steadily (branch fix/steady-replies)

- From the maintainer's patch: text that arrives in blocks is shown at a steady pace, and a reply agy sends only with its result is no longer lost. Added: Reduce motion in Settings is honoured, the pace does not restart with every new piece, groups show each member's text while it is written, and a group no longer pulls a reader who scrolled up to the end.
- Checked on Windows in a packaged copy with a stand-in Claude sending blocks of 675 characters: at most 27 characters per frame in a bot chat and a group, the end stays in view, reading higher up is not interrupted, Reduce motion shows blocks at once. Window-free tests have no new failures. Not checked: two rounds in a group on screen, a long real reply in the app.

## 2026-12-23: one design source (branch docs/one-design-source)

- Old interface work kept coming back: the main checkout was 50 commits behind, the rules sent agents to a 139 KB log with every old redesign and to old screenshots, and the design document had outdated sizes. Now `docs/DESIGN_SYSTEM.md` describes the current screens, `design/current/` has their pictures, and AGENTS.md makes it the only design source, updated in the same commit.
- Removed: `docs/extensions/`, the Phase 2 report, `design/reviews/`, log entries for 0.2.42 and older, and the finished v0.1 plan. All are in tag v0.2.48. Also 28 CSS declarations that a later identical selector always overrode, 6 unused classes and an unused token.
- Checked on Windows: computed styles of every element on six screens are the same before and after (Terminal without a project); window-free tests have no new failures; two design checks that never passed on Windows now do. Not checked: Terminal styles with a project open.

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

Branch `fix/images-every-provider`: Codex, Claude and Antigravity accept images in every permission mode. In Auto and Skip permissions, `agy` takes text only, so images are saved to a temporary folder it may read and removed after the reply. Checked with a real image: Antigravity (Gemini Neon) in Auto, Skip permissions and Read only. Not checked: Accept edits, Codex and Claude with a real image, and the app window. The docs now say only these three providers are in scope.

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

## 2026-12-26 A4 (#269)
Reconciled with the exact released v0.2.58 tree. Local fallback extracts a redacted goal; no completion is inferred from claims. Current Git status and both worktree grant identities are refreshed before and after inactive recipient creation. Canonical visible source and recipient checks, shared navigation intent, no auto-send, and a bounded local source backlink prevent stale navigation and private chat disclosure. Failed and uncertain transfer keeps edited fields and prevents duplicate retry. Optional explicit native mock-only summary emits no tools/approvals and never calls a live provider. The genuine Electron fixture covers four main viewports/themes, Empty, Running and Error (23 cumulative required PNGs with earlier features), actual linked Git worktrees, cancel, unsent target draft, reload/backlink, and distinct saved Codex/Claude provider IDs without executing either. Native hosted screenshot and cross-provider draft acceptance remain pending. No A4 merge or release claimed.

## 2026-12-26 A5 (#270; branch candidate)

Reconciled against accepted A4 main eee9898 (source tree 5fd6597); A4 post-merge CI and independent 17-step mock regression passed. A5 red tests reproduced canonical referral mismatch, invalid UTF-8 and missing post-publication verification, then deterministic target chmod race. All eight focused tests passed after conservative exact-reference recognition, strict target metadata and both-file verification. The real Settings fixture exercises both previews, cancellation, stale target/counterpart, scoped drafts, keyboard and seven A5 captures. Native hosted acceptance is pending. Multi-file replacement/create remain blocked rather than claiming conditional cross-file rollback; underlying guarded rename is not an external-writer atomic CAS. No auto-commit/provider call.

## 2026-12-26 A6 (#271)
Reconciled original draft with accepted A4 main eee9898 (A5 not merged). Test-first real SQLite fixture red on missing project revision, then passes three focused tests including exact registered project and generation, private route/late disable rejection at the existing memory insertion transaction, distinct repeated corrections, persistent per-phrase refusal and three consecutive chat refusals, explicit scope sharing and exact Undo. Added production renderer card with search suppression, scope keyboard and editable local text, no inference. Existing explicit Save to memory remains an explicit local note write; an actual duplicate may say Nothing new. Native hosted real mock app acceptance and 30 cumulative PNGs remain pending; no integration or release claim.

## 2026-12-26 A7 explicit per-step reply budget checkpoint

Duy authorized real bot runs for items 7–8 only after the user sees the estimated reply cost and explicitly clicks Run; planning may only read code, and all automated tests remain mock. This checkpoint still uses the deterministic mock planner. Each generated step defaults to one worker attempt; the editable 76px reply-limit selection cannot exceed the team's existing hard attempt bound. The exact reviewed plan receipt includes each ceiling and the maximum total native worker attempts. Existing durable task max_attempts enforces the ceiling without stopping a reply halfway, preserves independent completed work, and reports a reached limit on a confirmed retryable failure. No migration, automatic real-provider invocation, unattended schedule, or quota bypass. The real planning route and separate explicit cost/consent remain to be implemented.

## 2026-12-26 A7 manual-live candidate

The only new provider route is a manually confirmed Linux Antigravity file-backed profile that passes the official CLI identity, exact tier/model/effort/version, standalone mode, strict tool denial and verified owned-group cleanup. Other providers/platforms/default keyring remain fail-closed; use the existing local template. Before one planner attempt the UI shows one estimated reply and the bounded source manifest; native confirmation defaults to Cancel. The one-use admission is exact to owner/team/lead/goal/source revision/account/runtime; the durable pending marker survives a crash or unknown termination and blocks subsequent planner prompts. Source text only goes to the confirmed isolated planner as inert bounded data, no histories or automatic provider dispatch. The returned strict editable plan requires a separate native Run confirmation with initial replies and maximum step attempts; all selected workers must have verified supported live routing and existing bounded permissions. No actual provider account has been used during development/testing; fake native transport and mock service fixtures verify the contract, not a vendor live trial. Keep draft until exact Linux/Windows mock UI and independent review complete. Items 9–10 remain locked.

Independent review found the ordinary worker adapter can reopen a selected profile before the real native prompt; the live generated-worker Run is therefore explicitly gated again until its reviewed account binding reaches the actual provider prompt and a fake native race proves no dispatch. The standalone manually confirmed planner route remains a candidate; this is not complete A7. Main receipt cancellation and review epoch are checked again after native dialogs, and the service checks exact group/registered root after async preflight.

## A7 direct read-only worker checkpoint (2026-12-26)

The ordinary provider account-binding gap is avoided, not asserted away: eligible configured read-only workers execute only through the same exact, separate one-shot isolated transport, after the separately reviewed native Run. Exact durable receipt, registered source identity and current task/attempt are checked before actual fake native prompt and after response. Source and dependency results are bounded inert data. Serial admission, confirmed cancellation and durable pending markers protect planner and worker calls across uncertainty; unknown stop wins over elapsed budget. Finite token-budget live groups are blocked as this adapter does not report enforceable usage. Fake coordinator tests actually admit two worker replies and prove a changed account immediately inside the native prompt callback sends zero; Stop admits no next step and unknown planner/worker termination stays quarantined. Existing plan editor/native cost dialog only; if proposed worker is ineligible, retain editable draft and disable Run pending review. The provider/model/account profile and eligible read-only worker names, source manifest, initial estimated replies and maximum step attempts are visible before separate confirmations. No actual account/inference used. Writable steps, other provider/platform routes and exact hosted visual acceptance remain pending; no merge/release.

## A7 shared isolated journal review (2026-12-26)

Previous exact `cb3ccdfe` Linux/Windows/PR/CodeQL passed; 707 root + 98 workspace tests, 38 Linux and 3 Windows genuine PNG independently viewed. Same-product QA ordinary 17 passed; supplementary native shell step 18 failed the pre-existing unconfirmed cleanup baseline. Those are previous-head results. Cross-integration review with A8 identified a check-before-await metadata reservation race. Now previews and execution reviews acquire the same global durable reservation as planner and worker prompts before provider metadata, release only the exact receipt, retain/reconcile on uncertain termination, and abort/drain isolated work at daemon shutdown. Unrelated provider authentication is excluded from isolated route metadata. The native confirmation includes the exact goal. Local focused fake/mock 16/16, scoped TS/lint passed. Fresh exact hosted gates pending; real account/provider never called and full writable/other provider routes remain gated.

A healthy conflicting reservation now rejects before new native launch without falsely marking the new attempt uncertain. Tests prove a blocked worker sends no prompt and can be followed by a fresh reviewed planner after release; exact mismatch still preserves quarantine.

## 2026-12-26 A5 approved sequential contract

On 10:17 ICT the owner accepted the independently confirmed per-file alternative. Reconciled with accepted A6 main. Test-first changed both-file fixture failed the old single-file-only guard, then passed: write exactly the selected existing file with one-use preview, retain the other byte-for-byte, require fresh preview and second native confirmation. Native race fixture proves two competing receipts admit at most one write; missing-file creation remains blocked. Stale, metadata, sibling drift and uncertain-outcome tests preserved. No auto-resend, automatic rollback, external-writer CAS claim, Git commit or provider use. Exact hosted Linux/Windows, independent review, 37 cumulative captures and regression gates pending.

## 2026-12-27 A7 integration on released stage-2 main

Integrated A7 restricted manual plan candidate with current main `934302f`, keeping the published 0.2.59 baseline, A5 shared rules and all 45 cumulative genuine captures. Previous exact A7 `adf2132` Linux/Windows/PR/CodeQL green; its same-product QA root 709 passed, 14 baseline skips, ordinary steps passed but native shell step 18 still failed unconfirmed cleanup. A8 independently reproduced A4 reload seeing an empty composer while the recipient session hydrates. Retain exact unsent draft assertion, verify durable exact storage before reload, then wait bounded for exact restored text and session; persist drafts and links in layout phase before the committed composer is interactive. Local focused 16/16 on reconciled A7; fresh hosted exact-head and independent review still required; all tests remain mock, real accounts not used.


## 2026-12-27 Codex version probe transient failures (#304)

A7 integrated exact direct rerun hit an unchanged version-probe fixture (`null` rather than `undefined` with 1 ms deadline), while the PR was green. Exact CI failure category was not logged, so its cause is not asserted. The version probe previously mapped all asynchronous failures except `killed` to missing, including host resource exhaustion and signalled exit. Test-first explicit fake execution errors reproduced the distinction failure; classify temporary resource/time/signal errors as unknown, preserve missing/unexecutable/nonzero semantics and unchanged production deadline. The actual 1 ms timeout test now uses a disposable Node subprocess with a deliberately delayed reply rather than assuming the host Node version query is slow. Local five tests green. No real provider, no permission change, no test skip or timeout increase. Exact hosted gates and independent review pending.
