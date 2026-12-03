# Roadmap

States are `Not Started`, `In Progress`, `Implemented`, `Tested`, `Verified` and `Blocked`. See [progress](PROGRESS.md) for test evidence, [known issues](KNOWN_ISSUES.md) for current caveats, and [next steps](NEXT_STEPS.md) for handoffs.

This roadmap keeps Ghost Bot's core architecture and security principles intact across all releases: local-first storage, official subscription/CLI/API auth flows only (never cookie scraping or credential spoofing), explicit execution permission gates (`read-only`, `ask-approval`, `workspace`, explicit non-default `full-access`), OS keyring secret isolation, and verifiable capability discovery with no fabricated quotas or models.

---

## Active release track — v0.2 Dual-Mode Workspace (Ghost Chat & Ghost Terminal)

- **Status:** **In Progress** (active primary track as of 2026-12-03; supersedes the standalone v0.1 RC1/RC2 integration drafts `#47–#57`).
- **Direction:** Unified dual-mode desktop shell (`Ghost Chat` | `Ghost Terminal` switcher in the top-left rail) combining clean ChatGPT-aligned multi-provider conversations, project-scoped workspaces, right-hand inspector (`Preview | Browser | Context`), and sandboxed native terminal panes.

### Completed & active v0.2 foundation (`V2.0–V2.7` + UX stack `#58–#65`)
- **Verified** (`V2.0–V2.1`) — Isolated v0.2 development profile, Electron 45.5.0 baseline, and Linux platform package builds ([V2.1 acceptance](extensions/v2.1-platform-compatibility.md)).
- **Tested** (`V2.2 / V2.2R`) — Daemon-owned Project Registry, canonical workspace inspection, revocable human-shell trust, and adversarial Git boundary fixtures ([V2.2 acceptance](extensions/v2.2-project-registry-acceptance.md), [V2.2R review](extensions/v2.2r-security-self-review.md)).
- **Tested** (`V2.3`) — Sandboxed native Linux PTY (`pty-linux.node` + `launch` + `Supervisor`) in the isolated fixture lane ([V2.3 acceptance](extensions/v2.3-native-terminal-acceptance.md)).
- **Tested** (`V2.4`) — Isolated CLI session/runtime discovery fixtures ([V2.4 acceptance](extensions/v2.4-cli-runtime-acceptance.md)).
- **Tested** (`V2.5`) — Dual-mode `DesktopShell` (`Ghost Chat` / `Ghost Terminal`), compact project tree rail, and extracted-package checks ([V2.5 acceptance](extensions/v2.5-workspace-ui-acceptance.md)).
- **Tested** (`V2.6–V2.7`) — Living Pixel Ghost activity engine, bounded PTY saturation checks, and multi-panel workspace synchronization ([V2.6 acceptance](extensions/v2.6-activity-acceptance.md), [V2.7 open gates](extensions/v2.7-open-gates.md)).
- **Verified / Tested** (`Issues #58, #60, #62, #64` / `PRs #59, #61, #63, #65`) —
  - Compact 6-section Settings redesign (`General`, `Accounts`, `Data & Context`, `Tools`, `Security`, `System`), quota window bars (`5h` / `Weekly`), and modal keystroke focus fix.
  - Responsive `Ctrl+=` / `Ctrl++` / `Ctrl+-` / `Ctrl+0` zoom, flat seamless sidebar project hierarchy, and enlarged bot/team avatars.
  - Redesigned bottom composer (`Provider`, `Model`, `Reasoning effort` chips & searchable popovers scoped to `Codex`, `Claude`, `Gemini`), full discovered Codex effort range (`Low`–`Ultra`/`Minimal`), and continuous cross-provider/multi-model chat sessions without losing history.
  - Non-blocking prompt queue while streaming (`Queued (N)` with Edit/Remove/Clear & sequential auto-dispatch on `completed`) and header/rail background task & terminal activity indicator.
  - Container-responsive 3-panel layout keeping center chat wide and composer controls single-row on compact screens (`1080×720`) and zoomed views.

### Approved next v0.2 milestones (Conflict-free sequential & parallel scope)

#### 1. Ghost Terminal production enablement (`In Progress / Next`)
- **Production PTY bridge for registered projects:** Wire `native-pty` (`pty-linux.node` + `Supervisor`) through validated Electron/daemon project trust (`ProjectRegistry`) so trusted user projects launch real interactive `bash`/`zsh`/`fish` panes outside the disposable fixture mode (`window.terminalFixture`), preserving `systemd-run` / scope cleanup and buffer caps.
- **Daily terminal ergonomics:** Add in-buffer search (`Ctrl+F`), context/shortcut copy-paste, shell profile selection, confirmation before closing a pane with an active child process, and clean layout/CWD restoration per project.
- **Interactive CLI runtime launcher:** Upgrade `RuntimePicker` in `Workspace.tsx` from read-only status cards to launched, workspace-isolated panes for verified installed CLIs (`codex`, `agy`, `claude`).
- **Safe Git write operations (`Alpha.2D.2`):** Keep Git writes (`stage`/`unstage`/`commit`/`revert`) gated until per-operation native approval binds `(repo, paths, expectedRevision)` while preserving external index locks.

#### 2. Ghost Chat runtime & inspector completion (`In Progress / Next`)
- **Official Antigravity (`agy acp`) adapter:** Integrate Google's official Antigravity CLI (`agy acp --stdio` and `agy models`) via the Agent Client Protocol alongside `Codex`, `Claude API`, and `Gemini API`, documenting protocol version/boundaries in [provider matrix](PROVIDER_MATRIX.md). Never use unofficial cookie scraping or spoofed internal OAuth clients.
- **`BotEditorModal` parity:** Replace legacy native `<select>` dropdowns and unconfigured clutter in `BotEditorModal` with the curated themed selector experience used in the chat composer.
- **Workspace Browser usability (after Agent 2 reconciliation):** Reconcile Agent 2's in-flight `workspace-browser` address/network fixes (`apps/desktop/electron/workspace-browser/network.ts`), then incrementally add scoped persistent profiles, per-site permissions, gated downloads, and WebSocket/HMR preview support for local dev servers.
- **Native Codex MCP mediation (`Issue #2`):** Route `dynamicToolCall` / MCP invocations through daemon-owned `McpService` durable approval and digest pinning instead of `unsupported_native_mcp`.
- **Live Team & Scheduler verification (`Issue #4`):** Qualify Group Chat multi-provider routing, Private Task delegation, and autonomous Scheduler routines with live inference under explicit token/time budgets.
- **Linux packaging prerequisites (`CU4-PKG-02` / `Issue #3`):** Declare `bubblewrap` and `nodejs` in `electron-builder.yml` / `build-rpm.mjs` and verify native FUSE AppImage + installed RPM execution.

---

## Baseline history — v0.1 Personal & Friends Alpha (Merged to `main`)

The initial `v0.1` track landed foundational capabilities on `main` (`bae6304` via PR `#46`). Standalone v0.1 release-readiness drafts (`#47–#57`) have been closed as superseded by the active `v0.2` track above.

### Alpha.0 — Native Chat foundation
- **Verified** — Scoped personal Codex Chat (`initialize`, `model/list`, streaming `turn/start`, `turn/interrupt`, `thread/resume`, sandboxing, approvals) accepted on PR `#15`.
- Preserve existing personal bot CRUD, avatars, Memory, Knowledge, MCP, Skills, Routines, Computer Use, and Scoped Terminal fail-closed gates.

### Alpha.1 — Group Bot & private task collaboration
- **Verified (Merged on `main` via PR `#46`; Live Teams Execution Gated)** — Compact Group Chat layout, custom validated group avatars (Issue `#41`, closed), group member routing (`Alpha.1B`), tool-free bounded discussion (`Alpha.1C`), and explicit Private Task Chat delegation + summary publishing (`Alpha.1D`/`Alpha.1E`). Live multi-provider Group/Team execution stays tracked under Issue `#4`.

### Alpha.2 — Right-hand Workspace Panel foundation
- **Merged (`main` `bae6304`) / Ongoing v0.2 refinement** — Integrated Workspace tabs (`Overview` / `Preview`, `Browser`, `Context`, `Files`, `Changes`, `Output`) landed in PR `#33` and PR `#46`:
  - **Tested** (`Alpha.2A/B/C.1`): Daemon-authorized workspace file list/read, search, and isolated previews.
  - **Tested** (`Alpha.2C.2`): Native-granted personal text save and empty create; non-empty create, rename, and quarantine delete remain permission-gated.
  - **Tested** (`Alpha.2D.1`): Read-only Git Changes inspection; write mutations (`Alpha.2D.2`) remain gated.
  - **Tested** (`Alpha.2E.1`): Isolated `WebContentsView` Browser tab (`WorkspaceBrowserTab` updates in progress by Agent 2).
  - **Tested** (`Alpha.2F`): Daemon-owned `WorkspaceOutputService` and Output tab.

---

## Phased architecture checklist (Historical & Remaining Gates)

### Phase 0 — Technical proof
- **Verified** (2026-11-25) — JSON-RPC stdio client, Codex App Server adapter, ChatGPT profile discovery, sandboxing, and OpenClaw gateway health probe. Gate **PASS**.

### Phase 1 — Desktop foundation
- **Verified** — Electron + React TS + Vite + pnpm monorepo, SQLite migrations, strict Zod IPC, daemon lifecycle, SVG avatar sanitizer, and Codex metadata/usage bridge. Gate **PASS**.

### Phase 2 — Functional MVP
- **Verified** — Session/run/event/message persistence (2A), live read-only Codex execution (2B), interactive diff/tool approvals & workspace writes (2C), runtime recovery & AppImage/RPM extraction checks (2D/2E). Gate **PASS** (see [Phase 2 report](PHASE2_RELEASE_REPORT.md)).

### Phase 3 — Agent core & multi-provider adapters
- **Verified** — Memory core (`3D.1`), Knowledge retrieval (`3D.2`), MCP core (`3D.3`), integrated `v4->v7` E2E (`3D.4`), and OS Secret Service keyring integration for MCP `secretRefs` (Issue `#1`, closed — wired via `createDefaultSecretStore()`).
- **Tested** — Unified multi-provider execution (`Provider.7`) and native Chat barriers (`Alpha.0A`) across `codex`, `claude-api`, `gemini-api`, `ollama`, `openclaw`, `kimi-acp`, `lmstudio`, `llamacpp`, `openrouter`.
- [ ] **Issue #2:** Host-mediated native Codex MCP (`dynamicToolCall`).
- [ ] Official Antigravity CLI/ACP (`agy acp`) adapter.

### Phase 4 — Multi-agent teams
- **Implemented / Offline-Tested** — Chief of Staff, Group Chat UI, Private Task delegation, task ledger, and per-member routing overrides.
- [ ] **Issue #4:** Live multi-provider Team execution, token/time budget calibration, and concurrent stop propagation.

### Phase 5 — Autonomous work
- **Implemented / Offline-Tested** — Durable Scheduler/Routines service + UI (`0010–0016` migrations), `bwrap` Computer Use isolated worker & live viewer modal.
- [ ] Live `systemd --user` scheduler opt-in, physical desktop Computer Use qualification, and Browser persistent sandbox parity.

### Phase 6 — Post-v0.2 expansion (`Not Started`)
- [ ] **v0.3 Collaboration:** Ghost Council, cross-provider Bridge & Verify, shared project memory handoffs.
- [ ] **v0.4+ Companion & Platforms:** Event-driven autonomous goals with explicit consent/budgets, Windows/macOS packaging validation, remote gateway, marketplace.
- [ ] **Issue #3:** Packaging prerequisite declaration (`CU4-PKG-02` for `bubblewrap` and `nodejs`) and native FUSE AppImage / installed RPM acceptance.
