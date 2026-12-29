## Computer use and calls (#335)

- Only Claude Sonnet 5.6, GPT-6.1 Terra, GPT-6 Luna and Gemini Helium passed the measurement and can be used. To try another model: start Ghost Bot with `GHOST_BOT_COMPUTER_UNMEASURED=1`; `GHOST_BOT_COMPUTER_HELPER` names another helper.
- Calls were tried with a stand-in microphone only: not with a real voice, loudspeakers next to the microphone (echo), or a room with noise. Accurate listening keeps a model of 1 GB in memory while a call lasts.
- A sentence is played once it is made whole: the helper gives sentences, not pieces of one. Talking over the bot is quiet at once, but KorvaTTS makes the sentence it is at to the end first (up to 1.5 s), so a new answer may start that much later. At 1.4x and faster some words get lost.
- What asks in Computer use goes by lists of words and commands. An unlisted command that does harm, or a button with a harmless name, runs unless the model marks it as risky. For everyday commands (`git`, `npm`, `dir`) its mark does not count, because GPT-6 Luna marks every command.
- Not in calls yet: adding a file on the card (the chat's own box takes one), and holding Ctrl Alt G to call (Electron does not tell when a key is let go). A task on the screen keeps its model when another is chosen on the card. Calls made with a build before this do not fold.
- A model can type a wrong letter and still say that it is done (GPT-6 Luna, one of six Notepad tasks on Windows). Ghost Bot does not compare the text with the task.
- The Computer panel shows no small picture of the app.
- A bot sees one picture after each step, not the screen as it moves. An app opens by its Start menu name only; one that is not there has to be opened by hand. An app or window that runs as administrator cannot be used.
- What stands in an allowed window goes to the model as it is, file names in a terminal too.
- A bank's page in a browser is not known as one: what protects there are the words on its buttons and the rule for card numbers and passwords.
- The measurement uses drawn pictures, which are easier than real apps.
- Tried on one Windows 11 computer and a hosted one, with no other antivirus than Defender.
- A program is known by its path, not its signature.

## Results in the chat (#340)

- PDF and Office files are not drawn in the app; their card opens them in the default app.
- Line counts in `N files changed`: Antigravity gives none. Claude's are read from `tool_use_result` of a saved file, a field not yet confirmed with the real CLI; without it the file shows no counts. Replies saved before this have none, and Codex replies saved before this have no card.
- Open changes Chat to Split, as every open file does, so the file is not inside the right panel itself.

## Open an agent and send (#296)

- Run goes on with a closed Codex only when Codex's own "codex resume" line is still in that terminal, and with a closed Claude only when the app recorded its conversation. Otherwise it opens a new one, and the card says so. After a restart the old terminal is not reopened, since its conversation moved.
- Ready is read from the screen. It is checked on Windows against the real Codex 0.180.0 and Claude Code 2.1.358, waiting, at work and with a prompt in the box, from 80 down to 15 columns. In a narrower pane, or when the model and folder at the bottom are cut off, the card may say that the prompt was not shown or the agent not ready; nothing is sent then. Antigravity's is unknown, so an Antigravity card is refused instead of guessed.
- Codex 0.180.0 shows its input box first and asks about the folder or its hooks 0.6 to 3.1 s later, so ready has to last 6 s. A question that comes later than that is caught before Enter, but the prompt's text has then already been typed at it.
- Codex's input box scrolls when a prompt is taller than it: only the end shows, with an arrow on the first row. Enter is pressed then only if the box was seen empty right before the paste and what shows is exactly the end of the prompt.
- Signed out is read from the words found in Claude Code 2.1.358 and Codex 0.180.0; it was not tried with a signed-out account.
- One agent opens at a time in a project; a second card pressed meanwhile says so and keeps its prompt.

## Local chat search (#261)

- Sidebar and message highlighting follow handoff A2. A1+A2 were accepted on main; A3 combined candidate still requires fresh cumulative gates. The fallback is scoped to search; a full clean installation on SQLite without FTS5 is not qualified because existing historical memory/knowledge migrations still require it. The integrated A1+A2 CI passed, but the A3 candidate requires cumulative verification. Installed-package migration remains a separate gate.

## File-conflict evidence (#260)

- A1 warnings, View diff and Stop are wired on the branch; group reports name and stop only verified ordinary workers for the currently selected group run. Account/routing ambiguity suppresses attribution. Only reliably attributed structured writes are named; arbitrary terminal edits are anonymous. Incomplete Git inspections cannot prove a path clean. A1+A2 Linux/Windows CI and mock app flows passed on the prior accepted checkpoint; the A3 integrated head needs fresh cumulative tests.

## Daily summary backend (#262)

- The desktop card and click-through are implemented on the feature branch. Group/private rows support navigation but not a continuation draft. Terminal/unknown process writes are not inferred; the file list can omit writes without reliable stored evidence. The bounded summary reports truncation where applicable; SQL date filtering still lacks global date indexes. Standalone A3 ca954d53 hosted Electron/Windows gates passed with all four required images; the combined exact A1+A2+A3 candidate still needs cumulative hosted CI and regression.

## Chat replies (#251)

- After a crash, a chat stays locked (with Reconnect) when the system cannot tell whether the old CLI still runs.
- "Sending…" shows only until the daemon has taken the message, often under a second.

## RPM self-update (#233)

- Fedora asks for the administrator password (polkit) on each update: the app is installed in `/opt`. Cancelling it leaves the downloaded update; clicking Update again asks again.
- Releases up to 0.2.53 open the release page: the first release with this change is installed by hand once. A release without `latest-linux.yml` also falls back to the page.
- The UI waits while dnf runs.

## Diff notes (#219)

- Notes live in memory only: closing or reloading the app loses them. Closing asks first.
- A file that is both staged and changed again has two diffs, each with its own notes. After staging or unstaging, a note follows its lines to the other diff once that diff was opened.
- Group chats, task chats, diffs of old commits and the approval diff take no notes.
- Typing a note with Unikey has not been tried with real keys.

## Output of tool steps

- Claude and Codex steps show what the CLI reports. Up to 36 KB of the end is saved for Open all; replies saved before this have the last 4,000 characters.
- Only Codex tells what a command prints while it runs. For Claude and Antigravity the running card has the command and its time, no text. An exit code comes from Codex, and from Claude when its output starts with one.
- The words for steps (`Read`, `Edited`, `Ran`) cover the tool names of Claude and Codex; those of Antigravity were not confirmed with the real `agy`, and an unknown tool keeps its name.
- The field that holds an Antigravity step's output was not confirmed with the real `agy`: a step without a known field shows no output.
- A group has New discussion in its header (since 0.2.56, #238), not New chat.

## Local Electron E2E failures on a shared desktop

- `pnpm test` on a GNOME Wayland desktop can report a changing set of Electron `TimeoutError` failures. These are not start-up timeouts: native consent requires a focused window (`An active application window is required for workspace authorization`), and parallel test windows or the desktop take that focus. The guard is intentional. Run the Electron files with `--test-concurrency=1` on a private X11 display, as CI does with `xvfb-run`.
- `terminal-context-menu-electron.test.ts` presses the mouse through XTEST, which a Wayland compositor refuses. On Fedora run it on `Xwayland :77 -geometry 1600x1000` inside a headless Weston. After a build with `tsc -p tsconfig.electron.json` alone the fixture preload does not load; use `pnpm --filter @ghost-bot/desktop build:portable`.

## Windows x64 (#96)

See [Windows](WINDOWS.md) for what is off there and why. Hosted CI installs and drives the app, but has no AI account and is not Windows 11 hardware.

## Installed terminal verification (#72)

The [installed verification entry point](NATIVE_TERMINAL_ACTIVATION.md#installed-verification-entry-points) detects the missing independent RPM approval. An offline review pass would not prove embedded terminals in the normal profile.

## v0.2 release-candidate scope

- **Embedded terminal in real projects.** Enabled in the installed Linux RPM since 0.2.2 and on Windows since 0.2.40, without independent security review (#72). An ordinary Linux source launch does not enable it. See [native installation requirements](NATIVE_TERMINAL_ACTIVATION.md).
- **Open — live Windows qualification.** Hosted Windows CI drives the installed app, but proves neither replies on a real plan nor Windows 11 hardware or a signed distribution. See the [friends alpha checklist](V02_FRIENDS_ALPHA.md).

## Windows Codex pilot (#122)

Codex in Ghost Chat stays off on Windows until its Windows sandbox is checked live in every permission mode, on that computer: Check Codex in Settings or the model picker does it (#255). The account-only preflight is not proof of login persistence. NSIS needs Wine on Linux, so installers are built and accepted on the Windows runner.

## Ghost Terminal Browser (#87)

- Browser sessions are ephemeral and shared between Ghost Chat and Ghost Terminal in the same app window. They are not a persistent system browser profile, AI browser automation, or a mechanism for borrowing provider login sessions.
- Keep HTTP loopback previews on their chosen origin. The existing bounded proxy does not support LAN or private-network access, non-default public ports, HTTP authentication prompts, popups, downloads, or development WebSocket hot reload in a loopback preview.

## Desktop Settings v0.2 redesign selector notes

- Legacy standalone verification scripts under `scripts/verify-*.mjs` (and older pre-refactor E2E checks such as `tests/alpha2a-workspace-panel-shell.test.ts`, which expects the legacy `rightWidth === 285` and initially uncollapsed Workspace panel, plus `tests/alpha1a-bot-conversation-management.test.ts` / `tests/phase-3d3-mcp.test.ts` expecting `15` migrations instead of `16`) reflect pre-consolidation UI selectors (`Accounts & Providers`, `Appearance`, uncollapsed provider cards) or pre-v0.2 defaults; Settings controls should now be targeted by the 6 top-level `Settings sections` tabs (`General`, `Accounts`, `Data & Context`, `Tools`, `Security`, `System`), segmented sub-tabs, and expandable provider accordions (see `verify-settings-e2e.mjs`).

## Workspace removal (#76)

- Removing an added tab stops its embedded panes; removing a project stops its embedded panes and forgets its registry entry. Neither deletes directories or Git worktrees, changes Ghost Chat history, or interrupts a separate system terminal.
- If pane cleanup cannot be proven, the project/tab remains registered. Retry after resolving cleanup. The default workspace tab remains until its project is unregistered. This does not unlock ordinary embedded PTY startup.

## Licensing and public source distribution

## Alpha.1B routing limits

- Routing catalogs expose the offline mock catalog or the active verified Codex subscription catalog. Other provider/account catalogs remain unavailable for team routing. Live Teams remains gated. The Codex catalog path has no live acceptance evidence.

- Original project code and documentation are offered under MIT OR Apache-2.0, subject to copyright holders' authority. This does not license third-party dependencies, screenshots, or trademarks. The reference screenshots formerly tracked under `design/references/` remain in the Git history; their rights are unresolved and they must not be redistributed without permission. Review dependency notices and packaged attributions, contributor rights, and Git history for secrets before public binary distribution. No full provenance or security audit was performed by the licensing change.

## Personal & Friends Alpha release risks (2026-11-27)

- Alpha.0 is accepted for scoped internal Codex Chat through PR #15. Public distribution remains blocked by CU4-PKG-02 (the RPM now declares `bubblewrap` and `/usr/bin/node`; installed-RPM and FUSE AppImage runs are still unverified). Live Teams, autonomous Scheduler, Computer Use, and the remaining provider gates stay in force.
- The Alpha.2A/B candidate exposes personal workspace list and read after native directory confirmation. Read grants expire when the daemon stops or the bot authorization changes. Group filesystem access requires an authorized task scope.
- The PR #39 checkpoint allows native-granted personal Workspace mode to save text and create empty files/folders on Linux. Save performs bounded verification after atomic replacement. External processes can race POSIX namespace operations. Non-empty creation needs descriptor-bound publication and cleanup. Rename and delete need source identity guarantees, and delete also needs safe quarantine creation and recovery. Existing quarantine entries stay recoverable. Ask Approval and group writes remain gated.
- Alpha.2D.2 Git writes are unavailable. Snapshot inspection is read-only. Real index publication needs to preserve external index and lock changes and validate the approved revision at publication. Reverting a working-tree file also needs a safe expected-revision replacement.
- Hosted Noble passed Workspace and failed Computer Use at Chrome's SUID helper on PR #45 through `c174875`. The replacement CI uses Jammy and pinned Bubblewrap 0.13.1. Exact-head hosted acceptance remains pending. [Previous hosted failure](https://github.com/nvndy27/ghost-bot/actions/runs/45998660975/job/140504401185)
- The unified candidate adds an explicit Private Task Chat guard for right-panel and draft routing. Personal Output filters private runs at the daemon boundary. Agent 2's integrated verdict remains pending.
- Alpha.2G Workspace package acceptance is scoped to Fedora desktop fixtures and the offline mock runtime. Installed RPM launcher, AppImage FUSE path, Ubuntu desktop packaging, public browser networking and live runtime checks require separate evidence.
- Unified acceptance requires independent review, maintainer visual approval and required CI on the actual candidate. Agent 2 owns any follow-up on the hosted isolation check.
- Group integrity PR #42 prevents new split private bindings and fails closed on legacy orphan metadata. Its corrected restart fixture exercises authorized private delegation. The correction also covers a concurrent operation-ID collision across assignees.
- Final Personal & Friends Alpha platform and live acceptance gates are open.

## Alpha.1A limits

- Durable unread and completion indicators cover personal conversation activity. Group task indicators require the Alpha.1D task and conversation contract.

## Shared baseline review

- Independent review of PR #20 and the convergence candidate remains pending. The read-only Git proposal is independent of the filesystem write gate and still requires maintainer approval.
- Alpha.2C.1 search, preview and chat draft insertion require Agent 1 shared IPC and composer integration. PDF previews require compatible host Poppler, prlimit and Bubblewrap with isolated user and network namespaces. Preview is unavailable when those capabilities cannot be established.

## Alpha.2C.1 integration

- The shared discovery candidate is provisionally stacked on PR #21. Daemon IPC is tested. Agent 2 owns combined Electron acceptance, including PDF and selection-to-draft. Save, group filesystem access and Git mutation gates are unchanged.

- Read-only Git Changes requires an isolated Linux runtime and an ordinary local repository at the granted root. Linked, redirected and oversized repositories fail closed. Packaging support awaits Alpha.3 verification.

## Alpha.1 convergence

- Issue #41 awaits independent acceptance and history-preserving convergence with Agent 2’s workspace stack. The successor introduces no database migration. Advance neither workspace permissions nor Alpha.3 acceptance during reconciliation.

## Existing issues

- Fedora RPM packaging via `electron-builder` (`pnpm package:rpm`) is blocked on this host because bundled `fpm` requires `libcrypt.so.1` (`libxcrypt-compat`, not installed) and `fpm` is not on `PATH`; deferred to Phase 2E.
- AppImage native FUSE launch requires `libfuse.so.2`, which is absent on Fedora 45; use `APPIMAGE_EXTRACT_AND_RUN=1` until FUSE2 or RPM distribution is available.
- Claude API, Gemini API, OpenClaw, Kimi, Ollama, LM Studio, llama.cpp and OpenRouter are out of scope and have not been checked with a real chat reply. See [Out of scope](PROVIDER_MATRIX.md#out-of-scope).
- Codex `full-access` (`dangerFullAccess`) remains disabled by default; only `read-only`, `ask-approval`, and `workspace` (with `excludeSlashTmp: true` and `excludeTmpdirEnvVar: true`) are verified.

## Open-source automation acceptance

CI, CodeQL, Scorecard, Dependabot and dependency-graph SBOM export are configured; first successful runs and repository settings are pending verification. OpenSSF Best Practices and REUSE compliance have not been achieved. A graph SBOM is not a complete packaged-binary SBOM or legal attribution inventory.

## V2.1 platform follow-up

R6-16 and R6-26 remain open. Ubuntu GNOME, installed Fedora RPM and broader Linux compatibility still require independent package acceptance. v0.2 development mode uses mock providers and separate profiles. See [V2.1 scope](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/extensions/v2.1-platform-compatibility.md).

## V2.2 registry and trust follow-up

Physical native dialogs, broader Git layouts and adversarial fixtures, kernel-stalled filesystem recovery and native mount/birth qualification remain open. Policy tickets have no launch endpoint. Context changes such as a reboot or mount namespace change require re-enrollment and new trust, and moved directories carry no authorization to the new path. Final Settings surface and native release/cleanup require later milestones. Production merge and release remain HOLD. [V2.2 disposition](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/extensions/v2.2-project-registry-acceptance.md)

V2.2R covers the expanded adversarial Git fixture set and logical cancellation. Broader Git compatibility, actual kernel-stall recovery, cross-boot identity qualification, native launch validation and independent review remain open. [Self-review disposition](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/extensions/v2.2r-security-self-review.md)

V2.3 verifies native PTYs in an explicit disposable fixture. Independent executable substitution, sustained input saturation, long-running resource stability, native dialogs and physical input, installed RPM and AppImage FUSE remain open. The Fedora-built launcher references GLIBC 2.38. [V2.3 disposition](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/extensions/v2.3-native-terminal-acceptance.md)

V2.4 verifies synthetic stdio and structured lifecycle only. Real CLI version, credential and quota observations, interactive provider PTY attachment, runtime-specific containment, and independent executable substitution and native saturation remain open. [V2.4 disposition](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/extensions/v2.4-cli-runtime-acceptance.md)

## V2.5 Workspace UI

GNOME foreground acquisition remains intermittent during injected desktop tests. The fixture launch gate rejects background requests. A private Wayland seat exercised the full flow. One legacy V2.3 run observed an unconfirmed natural-exit cleanup, with later baseline and V2.5 runs passing. The historical V2.3 screenshot checksum mismatch predates V2.5. Physical dialogs and input, direct IME and paste, native runtime attachment, cross-boot trust, sustained saturation, executable substitution and R6-16/R6-26 remain open. [Details and independent review handoff](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/extensions/v2.5-workspace-ui-acceptance.md)

The Ghost Chat Files layout correction passed the development Electron fixture. Its captures use a disposable project and injected consent. Extracted-package acceptance remains attached to the original V2.5 checkpoint. [Correction evidence](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/extensions/v2.5-workspace-ui-acceptance.md#ghost-chat-files-layout-correction)

Final V2.5 extract-only packages include the Ghost Chat Files correction. The closeout confirmed daemon-loss scope and socket cleanup. The legacy offline Electron window timeout passed in isolation. Physical and independent qualification remain open. [Closeout dispositions](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/extensions/v2.5-workspace-ui-acceptance.md#final-v25-closeout)

## V2.6 Activity Engine

The earlier Electron `firstWindow` timeout did not recur in baseline startup repetition or V2.6 full regressions. Its cause remains unknown. The Working animation incurred measurable CPU cost on private Weston with software rendering. Incremental engine PSS remains unresolved amid process-sharing variation. Combined Activity Demo and PTY-Supervisor fault injection remains untested. All inherited native, live-runtime, physical and package gates remain open. [Measurements and dispositions](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/extensions/v2.6-activity-acceptance.md)

## V2.7 Alpha qualification

The bounded PTY input probe verified safe saturation and queue disposal. Long-duration accepted throughput, physical paste and slow-filesystem recovery remain open. Short software profiles attribute the visible animation work chiefly to Chromium's GPU process. Chromium's visibility API continued to report visible after the native window was hidden in the controlled run. Executable bytes after descriptor pinning, cross-boot trust and provider attachment remain independent review gates. [Consolidated inventory](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/extensions/v2.7-open-gates.md)

- **#4 · Claude plan in Ghost Chat:** it runs the user's own Claude Code in print mode. Anthropic's terms for third-party apps are unclear, so the risk is to the user's account. It is text only (no tools, attachments or file edits) and sends at most the last 12 turns as context. Antigravity works with a personal Google AI Plus, Pro or Ultra plan and CLI 1.5.23 or later 1.x; a real text reply was received on 2026-12-21 with CLI 1.6.1. Only the model selected in Antigravity is offered. A future CLI version may change its behaviour before it is tested here.

- **Command modes outside a project (2026-12-23, maintainer's decision):** Claude and Antigravity bots with no project run Auto, Skip permissions and the other chosen modes in the bot's folder, by default the home folder, with no sandbox. The confirmation for these modes is unchanged. Read only still gets no files there.

- **Agent CLI buttons:** Ghost Terminal looks in `~/.local/bin`, `/usr/local/bin` and `/usr/bin`. A CLI installed elsewhere has no button; open a terminal and type its command. Embedded programs stop when Ghost Bot closes; use the CLI's own resume command afterwards.

- **Ghost Terminal real-project shell:** Works in the installed Fedora RPM. It is not a filesystem sandbox: a shell or agent has your own access. Source builds can use only the disposable checkout.

- **Provider permissions:** Antigravity now offers Linux Workspace Auto for file edits after explicit per-bot consent. A user-initiated live edit is still pending. Shell, web tools, MCP, Ask Approval and Full Access remain blocked. The API adapters do not gain tool mediation by switching models.

- **#68 · Ghost Terminal Git publishing:** History, commit details and a cached origin comparison are read-only. Stage, unstage, commit and a guarded push exist behind native confirmation (remote, branch, current remote commit and the commits to publish are shown). Push never forces, merges or pushes tags, and refuses the default branch. An authenticated push to a private disposable GitHub repository passed on 2026-12-21 from the development build; the installed RPM is not checked. For a branch that does not exist on the remote yet, "Commits to publish" counts what the remote's default branch lacks (#267), not commits only another remote branch has; when the default branch's tip is not in the local copy (fetch first) the list is left out. One display gap: the branch label beside the project name stays on the old branch after a switch made outside the app. Fetch, pull and GitHub PR creation are not available.

- **#72 · Embedded terminals have no independent security review.** The maintainer enabled them in 0.2.2 without one. Developer builds, extracted RPMs and AppImages still do not expose them. Physical typing, IME and long sessions are not formally recorded.

- **#74 · Changed or moved folders:** The separate System Terminal action was removed in 0.2.24; terminals run inside the app. If a directory was moved rather than replaced, use Add Project to register its new location. Reconnecting the same path cannot transfer old shell trust.

- **#79 Project Files** edits existing UTF-8 text (up to 1 MiB). It does not create, move or delete files, preview binary documents, provide remote access, or keep unsaved edits across restart. Filesystem races from unrelated host processes cannot be serialized by the local daemon; conflict/uncertain outcomes must not be retried blindly.

- **#81 large Git repositories:** a limited worktree list is not an invalid Git layout. Register a missing checkout directly if necessary. The actual Ghost Bot checkout still exceeds the 48 MiB working-changes snapshot budget; the separate read-only Commit history works within its higher metadata-only budget. File browsing and editing are independent of Git inspection.

- **#83 layout:** the Changes budget from #81 remains, while Commit history is available for the tested checkout.

- **#85 cross-version launch:** if an older open build owns the shared local profile, close that Ghost Bot window normally before opening the new build. Do not delete the database or lock file to switch versions.

- **#91:** YouTube homepage and Google search navigation are verified. Video playback and site sign-in are not part of the checked scope; Chromium and the browser isolation policy remain unchanged.

- **#93 Browser boundaries:** this is a local isolated manual browser, not an import of an existing Chrome profile. Automatic popups, downloads, unsupported protocols, private-network navigation and general site-login/media parity were not enabled. Public sites with slow or unsupported features can still fail; use the system browser for those workflows. The optional public test accepts one site per isolated run so one slow website does not imply the others fail.

- **#238 groups:** a discussion cannot be renamed, archived or deleted by itself; deleting the group deletes them all. A version from before #238 does not open the database once this one has (schema 17).
- **#238 pull requests:** listed only for a github.com `origin` and a signed-in `gh`; when they cannot be read nothing is shown and nothing says why. The list is kept for a minute.
- **#236 right panel:** In Split and Terminal, Changes and Files show the project selected in Terminal; the chat's own project is shown there only when it is the selected one. A terminal in another worktree of the bot's project is listed among the panel's panes only while it is the one in use. Find a file reads at most 600 folders or 10,000 files, and says so when it stops.
- **#236 Settings:** an MCP row does not say how many tools the server has, because they are known only while it is connected; More > Show what it offers lists them. A routine's one-time run and end date are still typed as ISO UTC.

## Design system gaps
- Raw px sizes, radii and black `rgba` shadows remain in older `tokens.css` rules; only hex colours are enforced.
- Electron E2E for `alpha2a` also times out on the Wayland dev machine (see PROGRESS); confirm on CI.

- **#74 · denied folders:** `denied` is shown for EACCES/EPERM only. Network or removable drives that fail otherwise still appear as unavailable. The Git inspector shows "Permission denied" without a reason line.

- A4 Handoff (#269): only current working-tree Git changes are listed, not historical commit attribution. Missing Git access or truncated status is labeled incomplete. The bot Git route intentionally rejects redirected Git metadata; a separately registered and exactly matched linked checkout can disclose its verified branch only, not a changed-file list. Unregistered/invalid linked checkouts remain Unknown. Local fallback leaves unverified Done blank. Live model generation remains disabled; only the mock-offline read-only source can request a deterministic, tool-free placeholder summary. Users complete fields manually. Existing built app and cross-provider UI acceptance not yet verified.

## Shared rules (#270; branch candidate)

A5 previews both registered AGENTS.md and CLAUDE.md and preserves unmanaged UTF-8/BOM/line endings. Owner approved separately confirmed existing-file writes on 2026-12-26. Preview both, explicitly select one file; after its verified write require a fresh preview and separate confirmation for the next. A canonical AGENTS.md referral already matches. Both snapshots, target metadata and staged bytes are rechecked; both files are read after the guarded single replacement. Uncertain outcomes require explicit re-preview, never automatic retry or rollback. Atomic two-file replacement and missing-file creation remain unavailable; the approved sequential update is non-atomic and never automatically rolls back. The underlying single-file rename is not compare-and-swap against an arbitrary external process, and Windows pathname-based parent validation has the existing same-user namespace race limitation. No Git commit or provider call. A5 exact hosted app/visual evidence is pending for the newly approved sequential contract. Missing file creation remains independently gated.

- A6 (#271): intentionally recognizes only a small explicitly supported wording vocabulary; after 500 eligible turns fails closed rather than guessing. Project scope is offered only for an exact registered workspace. Native mock desktop screenshots and cumulative CI pending.
