# Roadmap

States are Not Started, In Progress, Implemented, Tested, Verified and Blocked. See [progress](PROGRESS.md) for test evidence.

## v0.2 · Ghost Chat and Ghost Terminal: separate jobs, one project

Direction confirmed 2026-12-03. [Orca](https://github.com/stablyai/orca) is a reference for arranging worktrees and split terminals, not a feature list to copy.

| Workspace | Owns | Does not duplicate |
|---|---|---|
| Ghost Chat | Personal or group conversations, bot instructions, selecting provider/model, asking for work, reviewing answers and approvals | No second terminal manager, PTY owner, worktree lifecycle or agent runtime launcher. Existing context views may show evidence and jump to Terminal. |
| Ghost Terminal | Human shell panes, project/worktree context, manual CLI sessions, live output, and execution navigation | No second Chat composer, bot/team roster, conversation history, provider-login UI, or scheduler. Reuse existing file/Git/approval services rather than creating a second source of truth. |

**Handoff:** Chat's existing “Open Ghost Terminal” navigates to the execution workspace. The next handoff binds only project/worktree/session identity; it does not paste the conversation, execute a command, or share credentials. Terminal links back to the originating chat/task when there is one. Provider and model configuration remains in Settings. No agent should own the same execution twice.

1. **Tested · Disposable human PTY.** Open the development preview, authorize the disposable checkout, create a terminal, split, use input/resize, then close and confirm cleanup. The preview keeps a real PTY inside Ghost Terminal, not inside Ghost Chat. No production project, account, or prompt enters the preview.
2. **Blocked · Human PTY for registered real projects.** Before enabling the existing New Terminal control for those projects, independently qualify project trust and revocation, checkout identity, exact executable ownership, renderer/navigation binding, shutdown/reload/replay, and packaged Linux behavior. Do not widen the fixture routes or reuse workspace write permission as shell consent.
   - Issue #72 integrates the reviewed admission path into the current stack. Native Bash/Fish startup and current-worktree identity have a passing disposable harness. A gated Fedora RPM review profile is not normal production availability; do not treat it as closing R6-16 or R6-26.
3. **Not Started · Manual CLI session handoff.** Once the human PTY gate passes, connect one detected official CLI to an explicit worktree-specific launch action. Validate stop, reconnect and account/permission separation. Ghost Chat text routing (including ACP) stays independent of user-operated shell sessions.
4. **Not Started · Execution evidence back to Chat.** Link the session/diff/test result to the requesting chat without storing duplicate transcripts or adding an autonomous scheduler. Remote access, fleets and optional budgets are later decisions.

### Workspace and project removal (#76)

- **Tested · Workspace lifecycle.** Remove an added layout tab, confirm before stopping its panes, and unregister a project from Ghost without deleting the checkout, Git state or Ghost Chat history. Terminal trust is scoped to the registration and does not survive removal. This does not change the integrated real-project PTY release gate.

### Files in Ghost Terminal (#79)

- **Tested · Manual local Files.** Opening Terminal shows the selected registration’s own folder, including independently registered linked worktrees. Read supported text by default; save a specific edited file via native confirmation and revision checks. Registration and human edits do not authorize AI access. [Orca worktree model](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/model/worktrees.mdx) is the reference for following the selected checkout, not a feature parity claim.

### Git in Ghost Terminal (#68)

- **Implemented · Read-only Git history.** In a registered worktree, Changes shows its current branch, staged/unstaged/untracked counts, latest 25 commits and the selected commit’s message and changed files. An ahead/behind value is explicitly based on the cached matching `origin/<branch>` ref; it is not a remote or push-permission check.
- **Tested · Stage and commit in supported primary checkouts.** See [Git actions](V02_GIT_ACTIONS.md) for tested scope. Start with explicit file/hunk selection and a review of the exact index and destination worktree. Revalidate project identity, branch, index and HEAD immediately before the native-confirmed write. Specify the signing and hook policy. Prove cancellation, races and refusal of cross-worktree writes in disposable repos.
- **Tested · Guarded Push.** Verified against a disposable bare repository, anonymous read-only GitHub HTTPS, and one authenticated push to a private disposable GitHub repository (2026-12-21, development build). Separate push from commit. Preview the explicit GitHub remote, branch, commit SHA and expected remote state. Require a fresh native confirmation per push, use supported Git credentials without exposing them to the renderer, and fail closed if branch/remote changed or histories diverge. No force push, deletes, implicit pull/merge, tags or default-branch publication in the first slice. Verify success or uncertainty by checking the exact remote ref; never retry an uncertain push automatically. First qualify against a disposable bare remote, then an explicitly approved test GitHub repository.
- **Boundary:** Git mutation controls belong to Ghost Terminal. Ghost Chat can link to a commit or worktree; it does not gain a credential bridge or can-push tool. Publishing Ghost Bot development changes via the separate maintainer workflow does not enable Git mutation in the app.

## Product release track — v0.1 Personal & Friends Alpha

Owner scope decision (2026-11-27): the first daily-use build for the maintainer and a small circle of friends is the existing Chat workspace foundation plus **exactly two new feature areas: Group Bot and the right-hand Workspace Panel**. Local-first, open-source-first direction, BYOK/local AI and supported subscription flows; no Ghost Bot account, payment, paid plan, central server or cloud dependency. The source repository is now public, with MIT OR Apache-2.0 selected for original project code and documentation. Asset-rights, dependency attribution and secret/history reviews remain required; public repository visibility does not imply release readiness.

This release track supplements, not replaces or renumbers, Phases 0–6 and the existing Core/CU/Provider milestones below and in [progress](PROGRESS.md) / [next steps](NEXT_STEPS.md). Existing evidence and gates remain authoritative. Implemented/offline-tested adapters are not proof of live execution. Do not skip the current assigned provider/integration work or declare any new feature complete based on this plan.

### Alpha.0 — Usable native Chat foundation
- **Verified** — Scoped internal personal Codex Chat was accepted on the Alpha.0 baseline merged via PR #15. The dedicated live acceptance verified completion, cancellation and restart recovery. See [progress](PROGRESS.md) for evidence and remaining provider and packaging gates.
- Preserve existing personal bot creation/editing, avatars, individual conversation history, model/effort selection, streaming, usage, Memory, Knowledge, MCP, Skills, Routines, Computer Use and Scoped Terminal in their actually supported capability states. Complete or visibly gate unsupported operations; do not silently remove safety gates or promise unsupported provider tools.
- Perform bounded live acceptance only with explicit authorization and valid official provider flows. A first usable personal Chat build may ship internally once this gate and its packaging smoke checks pass; the full v0.1 milestone also requires Alpha.1–3.
- Gate: at least one verified live provider path remains functional; each advertised live provider/capability has matching evidence; unsupported paths fail closed with clear status; no unauthorized inference or billing.

### Alpha.1 — Group Bot & private task collaboration
- **Tested** — Original Private Task integrity fixes and compact Group Chat polish are included in the unified Alpha.1 and Alpha.2 candidate. Independent acceptance, required CI and maintainer visual approval are pending.
- **Tested** — [Alpha.1B membership and routing](extensions/alpha1b-group-membership-model-routing-contract.md) supports scoped overrides and immutable offline routing. Other provider catalogs and live Teams remain gated.
- **Tested** — Alpha.1A adds durable bot and group pinning, ordering and search, provider-only labels alongside existing avatars and names, personal conversation management and durable personal unread indicators. See [Alpha.1A evidence](extensions/alpha1a-bot-conversation-management.md). Group tasks and Private Task Chats remain in later milestones.
- Group creation/editing: add/remove existing bots; default new groups 2–6 members, existing supported advanced cap 12, preserve legacy groups without destructive migration. Default concurrency 2 and automatic discussion 1–2 rounds; enforce daemon-side bounds and user-configurable token/time budgets within validated limits.
- Group is discussion-first: user/bot messages, `@bot` and `@all`, independent answers and bounded replies/reflection. No direct filesystem edits, command execution, browser actions or other side-effecting tools in group discussion. Keep Chief of Staff/DAG/ledger functionality as a bounded advanced task/activity surface; do not remove established security controls.
- Each member inherits its own provider/account/model/effort/personality by default. Click member to select a discovered, authorized model; distinguish explicit team-scoped overrides from global bot changes. Validate effective configuration at dispatch, snapshot it per run, and create compatible sessions when changing provider; never mutate an active run or silently substitute a model.
- Delegation: user-approved or explicitly pre-authorized work creates a dedicated, user-visible Private Task Chat under the assigned bot, linked to the group/task/run. Work happens there (files, tools, build/test, approvals); never inject task work into an unrelated personal thread. Independent tasks may run in parallel within bounds.
- Automatically publish a bounded status/summary/result back to the originating group, with artifacts/evidence/blockers and a link to the task conversation. Report actual success/failure/cancel/uncertain state, not inferred success; durable idempotent publishing, no raw secrets/log dump or private memory disclosure. Group remains usable while tasks run.
- Gate: real group UI and daemon persistence survive restart; per-bot runtime/model routing is correct; member removal/revocation/cancellation and duplicate delivery are tested; discussion cannot invoke privileged tools; private context stays isolated; at least a bounded, explicitly authorized multi-provider group/task workflow is verified before advertising live multi-model collaboration. Existing live Teams gates remain until separately verified and approved.

### Alpha.2 — Right-hand Workspace Panel (Mini IDE & Live Demo)
- **Not Started** — [Alpha.2C read-only Git proposal](extensions/alpha-shared-convergence.md) awaits approval.
- **In Progress** — Retain current three-panel Chat shell, light/dark/system theme and resizable/collapsible sidebars. Existing Bot Workspace / Team Activity becomes the default Overview tab; keep Live Computer, Active Tasks, Routines, Connected Tools and Account Usage. New tabs are Files/Editor, Changes, Browser and Output. Reuse the panel later in Terminal Mode.
- **Tested** — Alpha.2A/B integration candidate provides daemon-authorized personal workspace list and read over Electron IPC, with persisted tab selection and Team Activity in Group Chat.
- **Tested** — Alpha.2C.2 provisional PR #39 supports native-granted personal text save and empty file/folder creation. Exact-SHA integration acceptance remains pending.
- **Blocked** — Non-empty create, rename, quarantine delete, Ask Approval writes and group writes await safe publication or dedicated authorization.
- **In Progress** — Alpha.2C.1 workspace search, previews, and selection-to-chat. Workspace modules, isolated PDF rendering and UI await Agent 1 shared integration before end-to-end acceptance.
- **Tested** — Alpha.2D.1 native-granted, read-only Git Changes. Draft review and convergence remain pending.
- **Blocked** — Alpha.2D.2 stage, unstage and single-file revert await enforceable protection of the real index and working tree. The Changes tab exposes the gate and supports read-only refresh.
- Files/Editor: authorized workspace tree, open multiple files in tabs, syntax highlighting, edit/save, create/rename/delete with appropriate confirmation, file and content search, file-change watching, explicit send-selection-to-chat, preview Markdown/images/SVG/PDF. Handle unsaved/external-change conflicts; root/symlink/path traversal protections, bounded file sizes, binary/secret handling and no privileged renderer filesystem access.
- Changes: current branch, Git status, modified files, before/after diffs, stage/unstage, confirmed revert and basic commit history. Bind to selected bot/task authorized workspace; no implicit destructive Git operations. Show actual evidence, not fabricated changes.
- Browser/Live Demo: embedded user-controlled website and localhost preview, URL bar, back/forward/reload, tabs, dev-server HMR when available, desktop/mobile viewport, screenshot, console/DevTools. Separate from the existing isolated Computer Use worker and its approvals; isolate untrusted web content, deny privileged IPC/Node access, restrict navigation/protocols/popups/downloads and manage view lifecycle. No agent-controlled browser or DOM-to-agent automation in this milestone.
- Output: actual provider/tool/run log, command/build/test/exit state when emitted, clickable authorized paths/preview URLs, cancel when supported. Clearly label unavailable output. This is not an interactive PTY; preserve Scoped Terminal restrictions.
- Candidate libraries (not mandatory until justified against current lockfile/architecture): Monaco Editor, Chokidar, Git CLI, Ripgrep, Electron WebContentsView, optional Dockview, PDF.js and safe Markdown renderer. Avoid unnecessary dependencies; verify licenses, packaging and security.
- Gate: actual file/diff/live-preview/output vertical slices through validated IPC, workspace isolation and write-conflict tests, browser isolation and loopback fixture tests, no regression in existing Overview/Team/Computer Use/approval behavior, no fake production data, responsive panel layout and keyboard access.

- **Tested** — Alpha.2G integrates all five Workspace tabs with native grant and restart coverage on the provisional integration branch. See [convergence and package acceptance](extensions/alpha2g-workspace-convergence.md). Hosted CI and independent acceptance remain pending.

### Alpha.3 — Personal & Friends Alpha release acceptance
- **In Progress** — Hosted Workspace isolation remediation and private-task Output scoping are on the Workspace draft. Combined Alpha.1/Alpha.2 exact-SHA packaging and hosted acceptance are pending.
- **Not Started** — Integrate Alpha.0–2 after review on the accepted baseline. Existing migrations `0001–0013` are immutable; any schema change must use a coordinated forward migration, tested fresh/upgrade/restart/rollback. Do not bypass the existing policy broker, authenticated daemon, sandbox, approvals, or provider-specific gates.
- Two-agent parallel work is permitted only after agreeing contracts and ownership: separate worktrees/branches; one owner for shared IPC, schema/migration allocation and desktop shell integration; independent review and draft PRs; never edit the other agent's uncommitted work or auto-merge main. Keep existing assignments until explicitly changed.
- Gate: lint, typecheck, build, regression and real Electron E2E evidence, secrets/permissions review, data preservation, independent acceptance; install/launch/update/restart checks on Fedora GNOME and Ubuntu where available, Windows only when actually supported/tested (not a required first-alpha release platform). Verify packages and document supported platforms and known limitations. Prepare simple installation/usage instructions; no public repository visibility or license change as part of this roadmap decision.
- **Release boundary:** v0.1 Personal & Friends Alpha is ready only when Alpha.0–3 pass for the documented supported scope. No Terminal Workspace, full interactive PTY, advanced AI browser automation, Companion, billing or remote/cloud services are required. Use existing versioning convention; alpha tags/numbering to be coordinated at release.

### Post-alpha roadmap (deferred, not current assignments)
- **Not Started** — v0.2 Dual-Mode Workspace: Chat / Terminal switch in upper-left of both layouts; Orca-style project/worktree sidebar, interactive user PTY, CLI registry (including supported agy/Codex/Claude flows), tabs and nested splits, reconnect, usage from official sources. Reuse Alpha.2 workspace tools; retain existing scoped sandbox separately.
- **Not Started** — v0.3 Advanced collaboration: Ghost Council, Bridge, Verify and shared project memory, evidence-driven cross-provider handoff and verification.
- **Not Started** — v0.4+ Companion and optimization: Dots-inspired event-driven goals, explicit consent/budgets and background lifecycle; advanced routing, remote workspace, cloud computer, mobile and marketplace only after community demand and separate design/security acceptance. Commercial plans are deferred until meaningful adoption; no paywalls in the first alpha.

## Phase 0 — Technical proof

- **Verified** — Starter kit audit, project rename, Git initialization and initial private GitHub push.
- **Verified** — Reusable JSON-RPC stdio client (`packages/runtime-adapters/json-rpc-client.ts`) and Codex App Server adapter (`packages/runtime-adapters/codex/codex-app-server.ts`).
- **Verified** — Dedicated ChatGPT-authenticated Codex profile (`plus`), model/effort discovery, live rate-limit windows, streaming, cancellation, session resume, read-only/workspace sandboxing (`excludeSlashTmp: true`), and rejected approval with no side effect.
- **Verified** — OpenClaw CLI health and read-only loopback gateway probe (`operator.read`).
- **Tested** — 16 offline unit tests (JSON-RPC correlation, concurrency, timeouts, cancellation, crashes, malformed payloads, unknown quota, permission modes, approval rejection) and strict TypeScript check.
- **Blocked** — Live Ollama discovery (no local service) and live Kimi ACP (CLI not installed); non-blocking for Phase 1.
- **Verified** — Phase 0 exit gate **PASS** (2026-11-25). Ready for Phase 1 desktop foundation.

## Phase 1 — Desktop foundation
- [x] Electron + React TS + Vite + pnpm workspace, lint/typecheck/test pipeline (Phase 1A **Verified**).
- [x] Secure IPC, daemon lifecycle, mock adapter, and SQLite migrations (Phase 1A/1C **Verified**).
- [x] Three-panel shell, 13-section Settings, theming, resized/collapsed panels, keyboard accessibility (Phase 1B/1D **Verified**).
- [x] Bot CRUD, SVG avatar editor, SQLite persistence, and custom SVG sanitization (Phase 1C **Verified**).
- [x] Daemon runtime registry, policy broker, and Codex metadata/usage/model bridge (Phase 1D **Verified**).
Gate: restart persistence, UI matches references, offline integration tests pass — **Phase 1 Gate PASS**.

## Phase 2 — Functional MVP
- [x] Phase 2A — Daemon-owned session, run, event, and message persistence foundation (**Verified**; merged to `main` at `2ffc521`).
- [x] Phase 2B — Live read-only Codex execution, thread continuity, streaming, and cancellation (**Verified**; 3-turn live Electron+Codex E2E and offline suites passed).
- [x] Phase 2C — Live tools, durable interactive approvals, and workspace-write permissions (**Verified**; live Deny + Approve once + canary containment + 53/53 tests passed).
- [x] Phase 2D — Runtime recovery, reconnect, thread inspection, manual retry, and Linux AppImage packaging (**Verified**; 2-turn live recovery, security hardening, and packaged AppImage 2-launch verification passed; RPM packaging deferred to Phase 2E).
- [x] Real verified Codex integration; connect/disconnect/stream/cancel/resume.
- [x] OpenClaw adapter if verified; optional local Ollama (**Metadata Verified / Execution Gated** for OpenClaw `2026.11.8`; `OllamaLocalAdapter` optional/protocol-tested and unavailable on host).
- [x] Dynamic model/effort, actual permission enforcement, approval/diff display.
- [x] Usage source and timestamps; unknown quotas shown correctly; opt-in API costs.
- [x] Fedora packaging and security tests (AppImage **Verified** via `APPIMAGE_EXTRACT_AND_RUN=1`; native `rpmbuild` RPM built, inspected, and extracted-package smoke-verified).
Gate: one verified subscription path, real streaming, denial yields no side effect, restart recovery — **Phase 2 Gate PASS** (see `docs/PHASE2_RELEASE_REPORT.md`).

## Phase 3 — Agent core
- **Verified** (Phase 3D.0 Integration Foundation) — Merged Track B independent packages (`@ghost-bot/memory`, `@ghost-bot/knowledge`, `@ghost-bot/mcp`) onto `main` (`07839ff`), upgraded all workspaces to `zod@4.6.7` (`GHSA-mrhx-c7xc-m3w5` resolved, `0` prod vulnerabilities), and passed `typecheck`, `lint`, `build`, `verify-phase-2e-acceptance.mjs`, and 3 consecutive `102/102` test runs (see [Phase 3D.0 report](extensions/phase-3d0-integration-report.md)).
- **Verified** (Phase 3D.1 Production Memory Integration) — Added migration `0005_memory_core`, daemon-owned `MemoryService` (`createBorrowedMemoryDatabaseHandle`), trusted server-side `MemoryAuthContext`, strict Zod v4 memory IPC, `MemorySettingsSection` UI, and dispatch-boundary `RunOrchestrator` context assembly + revalidation (see [Phase 3D.1 report](extensions/phase-3d1-memory-integration.md)).
- **Verified** (Phase 3D.2 Production Knowledge & Retrieval Integration) — Added migration `0006_knowledge_core`, daemon-owned `KnowledgeService` (`createBorrowedKnowledgeDatabaseHandle`), trusted file-grant ingestion (`.txt`/`.md`), revision-aware citations, `KnowledgeSettingsSection` UI, and combined Memory+Knowledge dispatch-boundary context assembly (`<= 12288` bytes) (see [Phase 3D.2 report](extensions/phase-3d2-knowledge-integration.md)).
- **Verified** (Phase 3D.3 Production MCP Integration) — Added migration `0007_mcp_core`, daemon-owned `McpService` (`createBorrowedMcpDatabaseHandle`), `RuntimePolicyBroker.createMcpPolicyAdapter`, durable `approvals` + `mcp_approval_bindings` single-use execution, `McpSettingsSection` UI, and real local STDIO fixture tool/resource/prompt verification (see [Phase 3D.3 report](extensions/phase-3d3-mcp-integration.md)).
- **Verified (Offline RC)** (Phase 3D.4 Integrated End-to-End Acceptance) — Verified unified v4/v5/v6->v7 upgrades, combined 27-step Memory+Knowledge+MCP Electron E2E, ~2500-chunk cross-extension responsiveness, and rebuilt AppImage + Fedora RPM packaging; OS Secret Service keyring for MCP `secretRefs` and native Codex MCP (`unsupported_native_mcp`) remain open for follow-up (see [Phase 3D.4 report](extensions/phase-3d4-integrated-acceptance.md)).
- **Tested** (Provider.7 Unified Multi-Provider Execution) — Resolved `LIVE_INFERENCE_DISABLED` 501 execution gap in `RunOrchestrator`, `RuntimeRegistry`, and `DaemonServer` across `openclaw`, `ollama`, `claude-api`, `gemini-api`, `kimi-acp`, `lmstudio`, `llamacpp`, and `openrouter` while preserving Codex and fail-closed `RuntimePolicyBroker` gating (see [Provider.7 report](extensions/provider7-unified-execution.md)).
- **Tested** (Alpha.0A Native Chat Closure & Integration Readiness) — Closed A0-01..A0-06 native Chat consistency, atomic preflight/dispatch barriers, structured canonical history role separation, provider daemon-path coverage, and loopback proxy/sandbox checks (see [Alpha.0A report](extensions/alpha0a-native-chat-closure.md)).
- [ ] OS Secret Service keyring for MCP `secretRefs`, native Codex MCP (`dynamicToolCall`), skills, terminal/artifacts, and audit.
- [ ] Add other supported runtime/provider adapters according to verified matrix.
Gate: no cross-agent leaks; tool and memory consent validated.

## Phase 4 — Multi-agent teams
- [ ] Chief of Staff, team/group chat, task delegation, parallel execution, task ledger.
- [ ] Bound depth, attempts, tokens/time and concurrency; aggregate usage and stop propagation.
Gate: delegation failures, cancellation and budget exhaustion tested.

## Phase 5 — Autonomous work
- [ ] Durable scheduler, timezone, cron, webhook/file triggers, retry, missed-run policy, notifications.
- [ ] systemd user service opt-in, browser sandbox and live virtual desktop, logs.
Gate: restart/idempotency/approval handling and isolated browser tested.

## Phase 6 — Expansion
- [ ] Consented meeting assistant, mobile companion, remote gateway, marketplace, Windows/macOS.
Gate: threat model, consent, privacy and platform-specific tests reviewed.

## Independent v0.2 integration

- V2.0 **Verified**. Dedicated integration worktree at the accepted production base.
- V2.1 **Tested**. Isolated supported Electron platform and development packages. [Acceptance](extensions/v2.1-platform-compatibility.md)
- V2.2 **Tested**. Daemon-owned Project Registry, bounded Git inspection and revocable human-shell trust. [Acceptance](extensions/v2.2-project-registry-acceptance.md)
- V2.2R **Tested**. Security self-review and scoped hardening. [Review](extensions/v2.2r-security-self-review.md)
- V2.3 **Tested** in the native PTY fixture lane. [Acceptance and independent review handoff](extensions/v2.3-native-terminal-acceptance.md)
- V2.4 **Tested** in the isolated CLI runtime fixture lane. [Acceptance and V2.5 handoff](extensions/v2.4-cli-runtime-acceptance.md)
- V2.5 **Tested** in the isolated WT.03.3 Workspace UI and extracted-package lanes. [Acceptance](extensions/v2.5-workspace-ui-acceptance.md)
- V2.5 Ghost Chat Files contract and closeout **Tested** in sandboxed development and fresh extracted package payloads. [Acceptance](extensions/v2.5-workspace-ui-acceptance.md#final-v25-closeout)
- V2.6 **Tested** in isolated activity, native PTY and extract-only package fixtures. [Acceptance and Alpha handoff](extensions/v2.6-activity-acceptance.md)
- V2.7 **Tested** for independent offline fixture review. R6-16, R6-26 and controlled use remain gated. [Alpha preparation](extensions/v2.7-alpha-preparation.md)
