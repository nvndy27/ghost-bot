## Local Electron E2E failures on a shared desktop

- `pnpm test` on a GNOME Wayland desktop can report a changing set of Electron `TimeoutError` failures. These are not start-up timeouts: native consent requires a focused window (`An active application window is required for workspace authorization`), and parallel test windows or the desktop take that focus. The guard is intentional. Run the Electron files with `--test-concurrency=1` on a private X11 display, as CI does with `xvfb-run`.

## Windows x64 offline preview (#96)

## Installed terminal verification (#72)

The [installed verification entry point](NATIVE_TERMINAL_ACTIVATION.md#installed-verification-entry-points) detects the missing independent RPM approval. An offline review pass would not prove embedded terminals in the normal profile.

## v0.2 release-candidate scope

- **Blocked — regular-project embedded terminal.** A real embedded PTY runs in the disposable Fedora workspace. An ordinary source launch or the Windows preview does not enable embedded shells for real registered projects. See [native installation and approval requirements](NATIVE_TERMINAL_ACTIVATION.md).
- **Blocked — live Windows qualification.** Hosted Windows CI can prove install and offline Mock startup, not subscription inference, Windows 11 hardware compatibility or a signed distribution. See the [friends alpha checklist](V02_FRIENDS_ALPHA.md).

## Windows Codex pilot (#122)

The installed Windows offline preview still cannot sign in or generate live responses. The account-only preflight is not an application release or proof of login persistence. No shell or provider scope was opened.

The unsigned preview is not production support. Real providers, registered project folders, Git inspection, shells, MCP and Computer Use remain unavailable on Windows. The Linux cross-assembler requires Wine for NSIS's uninstaller; native Windows workflow is the acceptance gate.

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

- Original project code and documentation are offered under MIT OR Apache-2.0, subject to copyright holders' authority. This does not license third-party dependencies, screenshots, or trademarks. The tracked files under `design/references/` require separate rights review and must not be redistributed without permission. Review dependency notices and packaged attributions, contributor rights, and Git history for secrets before public binary distribution. No full provenance or security audit was performed by the licensing change.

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
- Ollama CLI and daemon are not installed on this host (`http://127.0.0.1:11434` unreachable, `~/.ollama` absent); `OllamaLocalAdapter`, `RuntimePolicyBroker.authorizeOllamaExecution`, and Electron IPC/UI are verified against deterministic loopback HTTP fixtures, while live local inference requires installing Ollama and pulling a local model.
- LM Studio (`127.0.0.1:1234`), llama.cpp (`127.0.0.1:8080`), and OpenRouter (`https://openrouter.ai/api/v1`) are unified-execution verified against loopback HTTP / synthetic transport and Electron E2E, but local binaries/servers are absent on host and OpenRouter live API execution remains gated by default.
- Kimi Code CLI (`kimi`) is not installed locally; `KimiAcpAdapter`, `RuntimePolicyBroker.authorizeKimiAcpExecution`, and Electron UI/IPC are verified against pinned ACP v1 protocol fixtures, while live `kimi acp` interoperability remains unverified.
- Google Gemini API (`GoogleGeminiApiAdapter`) is implemented and offline-verified, but live API requests and `/v1beta/models` discovery remain gated by default until explicit user opt-in and API key configuration in OS Secret Service. `gemini` CLI is not installed on this host.
- Anthropic Claude API (`AnthropicClaudeApiAdapter`) is implemented and offline-verified, but live API-billed execution and `/v1/models` discovery remain gated by default until explicit user opt-in and API key configuration in OS Secret Service. Claude.ai subscription token extraction/proxying remains prohibited.
- OpenClaw Gateway probe verified `ws://127.0.0.1:18789` reachability with `operator.read` (`read_only`); a native WebSocket adapter with scoped device pairing and execution controls is not yet implemented.
- Codex `full-access` (`dangerFullAccess`) remains disabled by default; only `read-only`, `ask-approval`, and `workspace` (with `excludeSlashTmp: true` and `excludeTmpdirEnvVar: true`) are verified.
- Prototype settings, usage, tools, routines and approvals in `prototype/` remain demonstration data until Phase 1/2 desktop integration.
- The design screenshots under `design/references/` travel separately from Git while distribution rights are unresolved.

## Open-source automation acceptance

CI, CodeQL, Scorecard, Dependabot and dependency-graph SBOM export are configured; first successful runs and repository settings are pending verification. OpenSSF Best Practices and REUSE compliance have not been achieved. A graph SBOM is not a complete packaged-binary SBOM or legal attribution inventory.

## V2.1 platform follow-up

R6-16 and R6-26 remain open. Ubuntu GNOME, installed Fedora RPM and broader Linux compatibility still require independent package acceptance. v0.2 development mode uses mock providers and separate profiles. See [V2.1 scope](extensions/v2.1-platform-compatibility.md).

## V2.2 registry and trust follow-up

Physical native dialogs, broader Git layouts and adversarial fixtures, kernel-stalled filesystem recovery and native mount/birth qualification remain open. Policy tickets have no launch endpoint. Context changes such as a reboot or mount namespace change require re-enrollment and new trust, and moved directories carry no authorization to the new path. Final Settings surface and native release/cleanup require later milestones. Production merge and release remain HOLD. [V2.2 disposition](extensions/v2.2-project-registry-acceptance.md)

V2.2R covers the expanded adversarial Git fixture set and logical cancellation. Broader Git compatibility, actual kernel-stall recovery, cross-boot identity qualification, native launch validation and independent review remain open. [Self-review disposition](extensions/v2.2r-security-self-review.md)

V2.3 verifies native PTYs in an explicit disposable fixture. Independent executable substitution, sustained input saturation, long-running resource stability, native dialogs and physical input, installed RPM and AppImage FUSE remain open. The Fedora-built launcher references GLIBC 2.38. [V2.3 disposition](extensions/v2.3-native-terminal-acceptance.md)

V2.4 verifies synthetic stdio and structured lifecycle only. Real CLI version, credential and quota observations, interactive provider PTY attachment, runtime-specific containment, and independent executable substitution and native saturation remain open. [V2.4 disposition](extensions/v2.4-cli-runtime-acceptance.md)

## V2.5 Workspace UI

GNOME foreground acquisition remains intermittent during injected desktop tests. The fixture launch gate rejects background requests. A private Wayland seat exercised the full flow. One legacy V2.3 run observed an unconfirmed natural-exit cleanup, with later baseline and V2.5 runs passing. The historical V2.3 screenshot checksum mismatch predates V2.5. Physical dialogs and input, direct IME and paste, native runtime attachment, cross-boot trust, sustained saturation, executable substitution and R6-16/R6-26 remain open. [Details and independent review handoff](extensions/v2.5-workspace-ui-acceptance.md)

The Ghost Chat Files layout correction passed the development Electron fixture. Its captures use a disposable project and injected consent. Extracted-package acceptance remains attached to the original V2.5 checkpoint. [Correction evidence](extensions/v2.5-workspace-ui-acceptance.md#ghost-chat-files-layout-correction)

Final V2.5 extract-only packages include the Ghost Chat Files correction. The closeout confirmed daemon-loss scope and socket cleanup. The legacy offline Electron window timeout passed in isolation. Physical and independent qualification remain open. [Closeout dispositions](extensions/v2.5-workspace-ui-acceptance.md#final-v25-closeout)

## V2.6 Activity Engine

The earlier Electron `firstWindow` timeout did not recur in baseline startup repetition or V2.6 full regressions. Its cause remains unknown. The Working animation incurred measurable CPU cost on private Weston with software rendering. Incremental engine PSS remains unresolved amid process-sharing variation. Combined Activity Demo and PTY-Supervisor fault injection remains untested. All inherited native, live-runtime, physical and package gates remain open. [Measurements and dispositions](extensions/v2.6-activity-acceptance.md)

## V2.7 Alpha qualification

The bounded PTY input probe verified safe saturation and queue disposal. Long-duration accepted throughput, physical paste and slow-filesystem recovery remain open. Short software profiles attribute the visible animation work chiefly to Chromium's GPU process. Chromium's visibility API continued to report visible after the native window was hidden in the controlled run. Executable bytes after descriptor pinning, cross-boot trust and provider attachment remain independent review gates. [Consolidated inventory](extensions/v2.7-open-gates.md)

- **#4 · Native Claude and Google subscription Chat:** Anthropic does not support third-party Claude.ai subscription routing, so a Claude plan works only in the official Claude Code CLI, which Ghost Terminal can open. The Linux Antigravity ACP text-chat preview now verifies the personal subscription and discovers the Gemini model in the running desktop app. Real model inference is still awaiting a user-initiated smoke test. CLI 1.5.23 only; Read Only stays text-only, while Workspace Auto is described below. No API fallback, extra-credit use, or native terminal launch gate is changed.

- **Agent CLI buttons:** Ghost Terminal looks in `~/.local/bin`, `/usr/local/bin` and `/usr/bin`, and starts the CLI without your shell profile. A CLI whose Node.js comes from nvm, fnm or volta may not start; use **Open external terminal** and type its command instead.

- **Ghost Terminal real-project shell:** The Linux development preview can launch and exercise an integrated PTY only in its disposable checkout. Independent trust, executable identity, shutdown and package checks still gate launching a native shell in a registered real project. The human-operated preview is not a filesystem sandbox.

- **Provider permissions:** Antigravity now offers Linux Workspace Auto for file edits after explicit per-bot consent. A user-initiated live edit is still pending. Shell, web tools, MCP, Ask Approval and Full Access remain blocked. The API adapters do not gain tool mediation by switching models.

- **#68 · Ghost Terminal Git publishing:** History, commit details and a cached origin comparison are read-only. Stage, unstage, commit and a guarded push exist behind native confirmation (remote, branch, current remote commit and the commits to publish are shown). Push never forces, merges or pushes tags, and refuses the default branch. An authenticated push to a private disposable GitHub repository passed on 2026-12-21 from the development build; the installed RPM is not checked. Two display gaps: for a branch that does not exist on the remote yet, "Commits to publish" also counts commits the remote already has on other branches, and the branch label beside the project name stays on the old branch after a switch made outside the app. Fetch, pull and GitHub PR creation are not available.

- **#72 · Native Ghost Terminal daily-profile candidate is not yet accepted.** Developer builds, extracted RPMs, and AppImages must not expose the project-shell bridge. Only the approved system RPM can open the isolated native review profile. Normal startup also requires separate daily-profile approval and has not passed installed acceptance. Its tested Bash/Fish admission and fixture split/cleanup do not replace independent package qualification, physical input, or normal profile acceptance. R6-16/R6-26 and public v0.2 remain gated.

- **#74 · System Terminal vs embedded:** On Linux, the workspace can now open a separate system terminal (the terminal chosen in `xdg-terminals.list` among Ptyxis, Ghostty and kitty; Ptyxis if none matches) for an available registered folder. It is not an integrated pane and does not grant the AI shell access or open the embedded native-release gate. If the directory was moved rather than replaced, use Add Project to register its new location. Reconnecting the same path cannot transfer old shell trust.

- **#79 Project Files** edits existing UTF-8 text (up to 1 MiB). It does not create, move or delete files, preview binary documents, provide remote access, or keep unsaved edits across restart. Filesystem races from unrelated host processes cannot be serialized by the local daemon; conflict/uncertain outcomes must not be retried blindly. Reading and human-confirmed saves stay independent of the blocked real embedded shell.

- **#81 large Git repositories:** a limited worktree list is not an invalid Git layout. Register a missing checkout directly if necessary. The actual Ghost Bot checkout still exceeds the 48 MiB working-changes snapshot budget; the separate read-only Commit history works within its higher metadata-only budget. File browsing and editing are independent of Git inspection.

- **#83 layout is not an activation:** real-project embedded shells are still pending the independent installed-Fedora acceptance. The Changes budget from #81 remains, while Commit history is available for the tested checkout.

- **#85 cross-version launch:** if an older open build owns the shared local profile, close that Ghost Bot window normally before opening the new build. Do not delete the database or lock file to switch versions.

- **#91:** YouTube homepage and Google search navigation are verified. Video playback and site sign-in are not part of the checked scope; Chromium and the browser isolation policy remain unchanged.

- **#93 Browser boundaries:** this is a local isolated manual browser, not an import of an existing Chrome profile. Automatic popups, downloads, unsupported protocols, private-network navigation and general site-login/media parity were not enabled. Public sites with slow or unsupported features can still fail; use the system browser for those workflows. The optional public test accepts one site per isolated run so one slow website does not imply the others fail.

## Design system gaps
- Raw px sizes, radii and black `rgba` shadows remain in older `tokens.css` rules; only hex colours are enforced.
- Electron E2E for `alpha2a` also times out on the Wayland dev machine (see PROGRESS); confirm on CI.

- **#74 · denied folders:** `denied` is shown for EACCES/EPERM only. Network or removable drives that fail otherwise still appear as unavailable. The Git inspector shows "Permission denied" without a reason line.
