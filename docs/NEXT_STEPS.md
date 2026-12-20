# Next steps

## v0.2 completion plan: Ghost Terminal and Ghost Chat (2026-12-20)

Baseline: `cec8060` on `main`. The v0.2 code is merged; v0.2.0 is published as a pre-release under the decision in [V02_RELEASE_PREFLIGHT](V02_RELEASE_PREFLIGHT.md). Each item is its own issue, branch and PR.

| Order | Area | Work | Done when | Needs the maintainer |
|---|---|---|---|---|
| 1 | Terminal | Done (#152). Restore icon-button and placeholder styles: live Files, Editor, Browser and Git views use classes from `workspace-shell.css`, which nothing imports. Move the used rules to a loaded stylesheet on `--gb-*` tokens and delete the rest. | Before/after screenshots in dark and light; no unused stylesheet. | Visual review |
| 2 | Terminal | Done (#153). #74: finish project identity recovery with fresh consent and check every launch state. | Recovery E2E passes on disposable worktrees. | No |
| 3 | Terminal | Done (#154). #104: use the desktop's default terminal, not only Ptyxis. | Correct working directory and separate window verified for each supported terminal. | No |
| 4 | Both | Done (#156). Pass project/worktree/session identity from "Open Ghost Terminal" and link back to the originating chat. No transcript, command or credential crosses. | E2E opens the matching project and returns to the same chat. | No |
| 5 | Chat | After v0.2.0; the adapter accepts only CLI 1.5.23 and a Pro or Ultra plan, so it needs requalifying first. #66: one live model edit through Antigravity, then check cancel and restart. | Evidence in PROVIDER_MATRIX. | Uses account quota |
| 6 | Terminal | Done 2026-12-21. #68: one real authenticated GitHub push to a disposable repository. | Remote ref matches the confirmed SHA. | Approve the push |
| 7 | Release | RPM dependencies declared (#160, #161). #3: declare `bubblewrap` and Node.js in the RPM and verify the installed package. | Installed RPM smoke test passes. | Administrator install |
| 8 | Terminal | After v0.2.0; embedded shells for real projects stay locked. #72 and #100: approve the exact RPM, then type in embedded Bash/Fish in a real registered project. | Physical checks recorded against the release SHA. | Administrator and keyboard |
| 9 | Release | Set the version to `0.2.0`, date the changelog, tag and publish checksums. | Items 1, 2, 7 and 8 done and CI green on the tagged SHA. | Approve the release |

Later, not v0.2 blockers: Codex MCP mediation (#2), live Teams and other gated providers (#4), Windows (#96, #122), and the remaining ROADMAP cleanup (#69).

## Daily-profile terminal verification (#72)

Independently review the exact Fedora daily candidate for concurrent provider/PTY isolation and file provenance. After administrator approval, run `node scripts/verify-installed-embedded-terminal.mjs --daily-check` and record physical Bash/Fish input plus regular-profile provider continuity. Preserve the current install until those checks qualify a replacement.

## Installed terminal acceptance (#72)

Obtain independent review for the exact Fedora RPM, then run the [installed verification](NATIVE_TERMINAL_ACTIVATION.md#installed-verification-entry-points). Record physical input separately and qualify the ordinary profile before offering a replacement install.

## v0.2 candidate: terminal-first acceptance

- [Issue #100](https://github.com/nvndy27/ghost-bot/issues/100): test the disposable checkout from the README on Fedora with physical keyboard input, a split pane and clean exit. Record the exact source SHA.
- To qualify an embedded shell for real registered worktrees, use the separate [reviewed Fedora installation path](NATIVE_TERMINAL_ACTIVATION.md). The disposable PTY check and external terminal launcher do not close that gate.
- Require exact-candidate hosted checks and maintainer review before merging. Keep Windows labelled as an offline preview until its independent [friends alpha gates](V02_FRIENDS_ALPHA.md) pass.

## Windows real-account pilot (#122)

Follow the [pilot runbook](WINDOWS_CODEX_PILOT.md); it lists which gates are offline-verified and which need a Windows machine and a live account.

Run the hosted signed-out preflight. Then wire a native Settings sign-in action and validate consent, reconnect and Credential Manager persistence with a standard Windows user. Separately qualify the first live text response and restart without API-key fallback; never reuse Linux sandbox evidence for Windows.

## Issue #96 — Windows offline preview

Validate the NSIS artifact via the manual CI target `windows-preview`. Compare checksums before later testing on a trusted Windows x64 machine. The preview cannot substitute for signed-production packaging or Windows provider/Terminal engineering.

## Issue #87 — Browser release verification

Integrate on the accepted v0.2 base and repeat the safe Browser checks against the exact distribution build. After building development sources, run `node scripts/verify-terminal-browser.mjs` on an isolated Linux Wayland display. Set `GHOST_BROWSER_PUBLIC_SMOKE=1` to include the live public HTTPS check.

## Issue #76 — Review workspace removal

Review the stacked change against #75, then retarget after the base lands. Use `node scripts/verify-workspace-remove-desktop.mjs` after building for an isolated Linux desktop smoke test. Qualify the exact integrated install and its embedded terminal separately before a public release.

## Issue #64 — PR review & hosted CI acceptance

Review PR for issue [#64](https://github.com/nvndy27/ghost-bot/issues/64) (`feat/64-provider-model-selector-polish` targeting `main`, stacked after [#63](https://github.com/nvndy27/ghost-bot/pull/63)). Maintainer retains merge authority.

## Issue #62 — PR review & hosted CI acceptance

Review PR for issue [#62](https://github.com/nvndy27/ghost-bot/issues/62) (`feat/62-responsive-panels-compact-composer` targeting `main`, stacked after [#61](https://github.com/nvndy27/ghost-bot/pull/61)). Maintainer retains merge authority.

## Issue #60 — PR review & hosted CI acceptance

Review PR for issue [#60](https://github.com/nvndy27/ghost-bot/issues/60) (`feat/60-prompt-queue-background-activity` targeting `main`). Maintainer retains merge authority. Live Codex/provider long-stream multi-turn queuing with paid/subscription inference can be exercised manually in the desktop window without automated quota spending.

## Unified Alpha.1 and Alpha.2 acceptance

Review the exact unified Draft PR head and its integrated offline evidence. Agent 2 owns the focused independent verdict and the hosted Chromium sandbox prerequisite. The maintainer owns visual approval of the Group composer and Workspace tabs. Required CI must pass on the reviewed head. Keep the executable packaging harness for fresh Alpha.3 artifacts after scope is agreed.

## Alpha.1 integrity and Group Chat polish

Review the integrity and UI stack as part of the unified candidate. Alpha.3 acceptance awaits agreed scope.

## Alpha.1B and Alpha.1C

Review the Alpha.1B draft against accepted main. Keep the approved Alpha.1C discussion feature on a separate branch with mock-only, tool-free execution; preserve advanced Teams runs as separate functionality.

## Alpha.3 combined acceptance

Review daemon shutdown ownership, the explicit Private Task Chat context and personal Output isolation on the combined SHA. Confirm that hosted Ubuntu passes both isolation preflights and required tests. Use the existing Alpha.3 package harness on freshly built artifacts when package acceptance is authorized.

## Alpha.2G to Alpha.3 handoff

Use the [executable package acceptance harness](extensions/alpha2g-workspace-convergence.md#executable-alpha3-packaging-acceptance) for fresh Ubuntu desktop and installed Fedora artifacts. Preserve the current mutation gates and use the unified SHA for fresh package evidence.

## Alpha.2D.2 Git mutation handoff

Reconcile the provisional stack before acceptance. Keep Git write admission denied until a separate native per-operation approval can be bound to the repository, selected paths and expected revisions, and used with a commit mechanism that preserves external writes. Verify race, revocation and partial-publication behavior in real repositories and Electron before enabling any action. Agent 1 can resolve the exact-SHA Private Task Chat findings independently.

## Alpha.2C.2 write handoff

Review the hardened PR #39 head on the provisional stack. Preserve the same-grant admission checks and the new Electron watch and revocation regressions during reconciliation. Keep the gated operations disabled until their publication or authorization boundaries are enforceable.

## Open-source readiness follow-up

- Review and merge the scoped readiness PR; confirm licensing authority for existing contributions and coordinate active Alpha branches.
- Inspect CI, CodeQL, Scorecard and SBOM results; enable dependency graph, Dependabot alerts and private vulnerability reporting as appropriate.
- Register OpenSSF Best Practices with actual evidence; complete per-file rights/REUSE inventory, reference asset and secret/history review, artifact SBOM and signing/provenance before public binary release. See [readiness](OPEN_SOURCE_READINESS.md).

## Licensing follow-up (2026-11-27)

- Review the Apache-2.0 license and attribution change through a scoped PR. Coordinate merging with the active Alpha integration branches. Verify GitHub license detection on the default branch after merge.
- Before public binary distribution, complete dependency/asset-rights and secret/history review; confirm contributor licensing authority and required third-party notices. Existing Alpha assignments and acceptance gates are unchanged.

## Shared baseline maintainer review

Review the [convergence candidate and Alpha.2C proposal](extensions/alpha-shared-convergence.md) and the [Alpha.1B contract](extensions/alpha1b-group-membership-model-routing-contract.md). The maintainer approved Alpha.1B and read-only Git inspection. The shared baseline awaits Agent 2 acceptance of the reconciliation and passing required checks. The read-only Git proposal can be reviewed while write authorization and race protections remain open.

## Alpha.1A — Draft review

Review the Alpha.1A branch against accepted UI.1 main. Shared wiring is available in the separate convergence draft for maintainer review. Keep Group task indicators and Private Task Chats scoped to Alpha.1D.

## Alpha.2D.1 — Read-only Git Changes

Review the isolated draft stacked on PR #22. At convergence, preserve both the existing discovery contract and the feature-specific `inspectWorkspaceGit` / `cancelWorkspaceGit` channels. Re-run the focused Electron Git scenario on the combined baseline. Keep Git mutations gated.

## Alpha.2A–B — Shared Workspace Integration (Draft Review)

1. Review the history-preserving integration candidate on `integration/alpha2ab-shared-wiring`. Coordinate disposition of draft PRs #16 and #18 with their owner.
2. Agent 2 reviews the read contract and the focused Electron acceptance. A native directory confirmation grants daemon-lifetime read access for the persisted personal bot root identity. List/read validate both workspace ID and the grant’s authorization generation. Updating or restoring a workspace or changing its permission requires fresh confirmation. Group access requires an explicit authorized task scope. The saved tab is a UI preference.
3. Keep save disabled until the write boundary can prevent external revision and staged-entry races and can enforce the intended approval and task scope. Define the artifact reference contract when authorized task scope is available.
4. The approved read-only Alpha.2C Git scope awaits the accepted shared main SHA. Its scope is separate from the write boundary above.
5. Alpha.2C.1 has a separate authorized integration branch. Agent 1 reviews the search, preview, cancellation and composer interface handoff and wires shared boundaries. Wire the isolated PDF page renderer through the same guarded preview route. Validate actual Electron search, cancellation, previews and draft insertion on the refreshed convergence baseline before Alpha.2C.1 acceptance.

## Alpha.0B — Integrated Native Chat Release Candidate (Historical Handoff)

Alpha.0 accepted for scoped internal personal Codex Chat in PR #15. The steps below record the original handoff.

1. Agent 2 performs independent security review and Fedora GNOME / Ubuntu AppImage + RPM packaging smoke verification on `integration/alpha0-native-chat-rc`.
2. Owner reviews and authorizes the bounded live acceptance procedure (`<= 3` prompts on Codex CLI `0.172.0` ChatGPT `plus` profile; optional bounded second-provider check) in `docs/extensions/alpha0b-integrated-native-chat-rc.md`.
3. Upon Alpha.0 sign-off, converge PRs #6–#14, #12, and Alpha.0B RC, then allocate single-owner boundaries (`packages/shared-types/ipc.ts`, `apps/desktop/src/App.tsx`, `0014+` migrations) before starting parallel Alpha.1 (Group Bot) and Alpha.2 (Workspace Panel).

## Alpha.0A — Native Chat Closure & Integration Readiness (Completed Offline)

1. Converge stacked PRs #6–#13, documentation PR #12 (`docs/v0.1-personal-friends-alpha`), and Alpha.0A PR per `docs/extensions/alpha0a-native-chat-closure.md`.
2. Complete Agent 2 platform/packaging verification and bounded live acceptance (only when explicitly authorized) to close Alpha.0.
3. Once Alpha.0 is accepted, allocate shared `0014+` migration, `packages/shared-types/ipc.ts`, and `apps/desktop/src/App.tsx` ownership before starting parallel Alpha.1 (Group Bot) and Alpha.2 (Workspace Panel) tracks.

## Provider.7 — Unified Multi-Provider Execution Integration (Completed Offline / Live Spend Gated)

1. Proceed to **Agent 2 Cross-Provider Security Audit & Main Integration** (or Phase 6 Packaging/Release Candidate sign-off) once stacked PRs #6–#12 are reviewed.
2. When explicitly authorized, run bounded live inference checks against installed local runtimes (Ollama / LM Studio / llama.cpp / Kimi CLI) or explicit opt-in cloud API keys per `docs/extensions/provider7-unified-execution.md`.

## Provider.6 — Shared OpenAI-Compatible Runtime Integration (Completed Offline / Execution Gated)

1. When explicitly authorized, test live loopback inference against LM Studio or `llama-server` or bounded 2-request live OpenRouter verification per `docs/extensions/provider6-openai-compatible.md`.
2. Proceed to **Agent 2 Cross-Provider Security Audit & Main Integration** (or Phase 6 Packaging/Release Candidate sign-off) once all stacked PRs #6–#11 are reviewed.

## Provider.5 — Kimi Code ACP Runtime Integration (Completed Offline / Host CLI Absent)

1. Install Kimi Code CLI (`kimi`) and run `kimi login` when explicitly authorized to verify live `kimi acp` interoperability using `docs/extensions/provider5-kimi-acp.md`.
2. Consider a shared OpenAI-compatible provider adapter (`OpenRouter`, `LM Studio`, `llama.cpp`) reusing `ghost-bot.provider` `SecretStore`, `assertApprovedHttpsUrl`, and SSE parsing.

## Provider.4 — Google Gemini API Integration (Completed Offline / Execution Gated)

1. When explicitly authorized for live API testing, configure a Gemini API key in Settings -> Accounts & Providers and run the 2-request bounded live acceptance procedure in `docs/extensions/provider4-gemini-api.md`.
2. Proceed to **Provider.5: Moonshot Kimi ACP Integration** (protocol-tested offline with `kimi` CLI availability check and strict ACP framing/approval boundaries).

## Provider.3 — Anthropic Claude API Integration (Completed Offline / Execution Gated)

1. When explicitly authorized for billed API testing, configure an Anthropic API key in Settings -> Accounts & Providers and run the bounded one-turn live acceptance procedure in `docs/extensions/provider3-claude-api.md`.
2. Proceed to Google Gemini API-key integration (`Provider.4`) using the same isolated provider credential namespace, official `generativelanguage.googleapis.com` endpoint pinning, and explicit opt-in gates.

## Provider.2 — Ollama Local Runtime Production Integration (Completed Offline / Host Prerequisite Open)

1. Install Ollama locally and pull a lightweight local model (e.g., `qwen2.5:1.5b` or `llama3.2:1b` for the host's 13 GiB RAM / 4.9 GiB available / RTX 3050 Mobile) when explicitly authorized.
2. Run the bounded one-turn local inference acceptance procedure in `docs/extensions/provider2-ollama-local.md`.
3. Proceed to the next provider milestone (e.g., Anthropic Claude / Google Gemini API-key opt-in or Kimi ACP if CLI is installed).

## Phase 3D.4 — Integrated End-to-End Acceptance

1. Verify combined Memory + Knowledge + MCP production workflows in Electron and daemon regression suites on the integrated branch.
2. Verify Linux AppImage & Fedora RPM packaging builds and smoke launches on the integrated codebase.
3. Confirm release-candidate security sign-off (noting OS Secret Service keyring stub status for `secretRefs` and `unsupported_native_mcp` for Codex `0.172.0` / opt-in live verification requirements) before merging to `main`.

## Earlier Phase 3D.3 plan (Completed)

1. Add coordinated migration `0007_mcp_core` for `mcp_servers` (storing configuration and opaque `secretRefs` only, never raw secrets) and `mcp_approval_bindings`.
2. Wire `@ghost-bot/mcp` behind daemon-owned `McpService`, `HostMcpPolicyAdapter` in `RuntimePolicyBroker`, and durable approval binding in `RunOrchestrator`.
3. Follow with Phase 3D.4 (Integrated End-to-End Acceptance).

## Earlier Phase 3D.2 plan (Completed)

1. Add coordinated migration `0006_knowledge_core` for `knowledge_collections`, `knowledge_documents`, `knowledge_document_revisions`, `knowledge_chunks`, and `knowledge_chunks_fts`.
2. Wire `@ghost-bot/knowledge` behind a daemon-owned `KnowledgeService` with `buildValidatedKnowledgeContext` at the dispatch boundary and document management UI.
3. Follow with Phase 3D.3 (MCP Foundation) and Phase 3D.4 (Integrated End-to-End Acceptance).

## Earlier Phase 3D.1 plan (Completed)

1. Design and apply SQLite migration `0005+` for daemon-owned Memory integration while preserving `0001`–`0004` compatibility.
2. Wire `@ghost-bot/memory` into `apps/daemon` with explicit consent boundaries, `RuntimePolicyBroker` enforcement, and typed IPC in `packages/shared-types/ipc.ts`.
3. Follow with Phase 3D.2 (Knowledge & Retrieval), Phase 3D.3 (MCP Foundation), and Phase 3D.4 (Integrated End-to-End Acceptance).

## Earlier Phase 2E plan (Completed)

1. Build and verify the Fedora RPM package (`pnpm package:rpm`) in an environment with `libcrypt.so.1` (`libxcrypt-compat`) or system `fpm` (`USE_SYSTEM_FPM=true`).
2. Complete remaining Phase 2 items: OpenClaw Gateway adapter (if verified), optional local Ollama adapter, and usage source/reset timestamp polish.
3. Keep `full-access` (`dangerFullAccess`) and persistent `Approve Always` gated until explicit verification.

## Earlier Phase 2 plan

Phase 1 (1A–1D) Desktop Foundation is **Verified** and ready for acceptance review. Next milestone: **Phase 2 — Functional MVP**:

1. Wire live chat execution (`runs.start`, `runs.cancel`, `approvals.resolve`) through the daemon `RuntimePolicyBroker` and `CodexAppServerAdapter` (preserving `read-only`, `ask-approval`, and `workspace` sandboxing with `excludeSlashTmp: true`).
2. Persist sessions, runs, run events (`RuntimeEventV1` with monotonic `seq`), and messages transactionally in SQLite (`apps/daemon/src/db/`).
3. Surface real tool activity, approval requests, diff previews, and cancellation in the desktop workspace.
4. Implement native OpenClaw Gateway WebSocket adapter and optional local Ollama adapter after live verification.

Start with [progress](PROGRESS.md), [protocol](PROTOCOL.md), and [provider matrix](PROVIDER_MATRIX.md).

## Independent v0.2 handoff

V2.1 and V2.2 are **Tested**. V2.3 is **Not Started** and needs separate authorization. [V2.2 acceptance](extensions/v2.2-project-registry-acceptance.md) · [Proposed V2.3 assignment](extensions/v2.3-native-terminal-assignment.md)

V2.2R, V2.3 and V2.4 are **Tested** in their isolated fixture scopes. Submit the V2.4 checkpoint for independent runtime and native authority review. [V2.3 evidence](extensions/v2.3-native-terminal-acceptance.md) · [V2.4 handoff](extensions/v2.4-cli-runtime-acceptance.md)

## V2.5 through V2.7 checkpoints

V2.5 is **Tested** within its isolated fixtures. Keep the frozen four-region Ghost Chat contract and the independent native and runtime authority gates. [Verification, rollback and review scope](extensions/v2.5-workspace-ui-acceptance.md)

To review the V2.5 Ghost Chat layout correction, run the sandboxed development Files fixture and inspect the complete desktop captures. [Reproduction and screenshot paths](extensions/v2.5-workspace-ui-acceptance.md#ghost-chat-files-layout-correction)

V2.6 is **Tested** within its isolated fixtures. V2.7 is **Tested** for independent offline fixture review. A2 reviews native and runtime authority. A3 reviews the product, reliability and packaging. The maintainer supplies physical evidence. V2.8 is **Not Started** pending independent dispositions and separate authorization. R6-16 and R6-26 remain open. Production merge and public release remain HOLD. [A2 assignment](extensions/v2.7-a2-native-review.md) · [A3 assignment](extensions/v2.7-a3-alpha-review.md)

- **#4:** For Google, explicitly test one live text reply from the Ghost Chat composer with the connected Google AI subscription. Then qualify same-conversation recovery, sustained stream/cancel behavior, and independent containment review before widening the model/tool surface. Do not reuse Claude.ai OAuth credentials; keep Claude Code interactive and vendor-owned. See [subscription routes](PROVIDER_MATRIX.md#subscription-routes-reviewed-2026-12-03).

- **Ghost Terminal v0.2:** Start with the disposable in-app PTY preview, keep canonical project/worktree trust and launch controls in Terminal, and use Chat only for planning, approvals and links. Do not enable real-project PTYs before independent acceptance. See [workspace boundaries](ROADMAP.md#v02--ghost-chat-and-ghost-terminal-separate-jobs-one-project).

- **Antigravity permissions:** Run one user-initiated edit in a disposable checkout to confirm the new file-only Workspace Auto end to end. Qualify end-to-end tool approval, cancellation, and revocation before exposing Ask Approval or enabling commands. Do not treat permission as a model selector preference.

- **#68:** Next qualify exact-target stage/commit and a separate native push preview, using a disposable worktree and bare remote before any GitHub test. Reuse the registered project identity and shared Git service rather than introducing Git inside the Chat composer. The history PR is stacked on #67, itself dependent on #65.

- **#72:** Follow [v0.2 release preflight](V02_RELEASE_PREFLIGHT.md). Obtain independent sign-off on the exact Fedora RPM and actual dependency/loader chain. Then run physical registered-project acceptance on the approved installation. Resolve the release CI gate and verify one live provider in the normal packaged profile before publishing v0.2.

- **#74:** In the ordinary Linux app, re-select a changed folder from the Workspace and use the foreground-confirmed System Terminal action. Keep exact installed RPM and physical approval/cleanup tests separate from this fallback. Stage/Commit/Push remain the separate Git follow-up, not a workspace or AI side effect.

- **#79 Project Files:** try a disposable registered checkout: read a nested text file, save with Ctrl+S and native confirmation, switch to a separately registered linked worktree, and verify each editor stays with its checkout. Packaged Fedora acceptance still follows the v0.2 preflight.

- **#81:** continue from the large-checkout regression tests. Any future work to support full Changes for large repositories must keep the read-only Git sandbox, avoid falsely clean/partial counts, and qualify its own resource bounds.

- **#83 layout:** launch the desktop source build, expand a project and folder on the left, open a text file in the center, then select Commit history on the right. External terminal and developer preview remain separate from the pending real embedded PTY.

- **#85:** verify desktop mode and orderly profile handoff on the final packaged release. Do not ship fixture/mock launch flags in user-facing commands.

- **#91:** repeat the browser keyword/homepage flow on the packaged candidate before claiming release acceptance. Do not treat a successful homepage load as proof of media playback or signed-in access.

- **#93 compatibility:** repeat the safe public-site and local-preview checks on the packaged candidate. Do not claim full Chrome parity or authenticated/video/download support without testing each flow separately.

## Design system follow-up
- Migrate legacy px, radius and shadow values to tokens when touching a rule, then extend `tests/design-system.test.ts`.
- Confirm `alpha2a` on a clean `f35cd9e` or CI before treating it as environmental.
