# Security and privacy requirements

Treat model outputs, webpages, mail, attachments and MCP responses as untrusted data, never authority. Threats: prompt injection, malicious tools, path traversal/symlinks, command injection, cross-agent data leaks, token theft, Electron renderer compromise, remote gateway exposure, runaway tasks and spending.

## Permissions
Read Only: only validated read operations; no arbitrary shell, write or network side effects. Ask Approval (default): scoped read actions, approval before privileged action. Workspace Access: read/write within explicitly granted canonical directory, sandboxed execution; network and sensitive external actions separately approved. Full Access: deliberate user opt-in to user-level host access for compatible runtime, never root by default. External send/post/purchase/destructive operations retain separate approval. Deny unsupported modes; enforce through sandbox/runtime and policy broker. Resolve real paths and symlinks, protect against TOCTOU, avoid shell interpolation. No elevation by model.

Approval binds run, tool, exact arguments/diff hash, scope, expiry and decision; single use; revalidate after approval; deny on timeout/restart unless safely reissued. Show actual command/target and impact. Audit outcomes with secret redaction. No auto-click approval. Stop and revoke actions cancel future work; disclose if external side effects cannot be undone.

## Credentials / data
Use official auth or OS keyring, avoid plaintext DB, renderer or logs. No cookie/password harvesting. If keyring locked/unavailable, fail securely. Separate memory per agent, explicit team sharing, user review/delete/export, retention options. Sanitize Markdown, disable active HTML and remote image fetching by default, validate attachments and custom SVG (prefer re-encoding). Never persist hidden chain of thought. Redact event payloads, shell logs, HTTP headers and screenshots where possible.

## Electron & tools
contextIsolation, sandbox, nodeIntegration:false, restrictive CSP, validate IPC sender and inputs; no generic execute IPC. Deny navigation/new windows except allowlisted safe links. Loopback or Unix socket authenticated; no default public exposure. Rootless sandbox with explicit mounts, limited CPU/memory/time/network, independent browser profiles, no host credential mounts. MCP install is consented, pinned/versioned, scoped and audited. Tool calls from unattended routines use least privilege, stop on approval/limits, never bypass.

## Meeting assistant
Only with participant awareness/consent and platform-supported integration; opt-in recording, transcript retention and deletion controls. No covert recording.

## Phase 1D Settings & Runtime Bridge boundary

- `SettingsRepository` persists only non-secret user preferences (`general`, `appearance`, `personalization`, `permissions`, `privacy`) under `app.settings.v1`; credentials, access tokens, and refresh tokens are never stored in SQLite or exposed to renderer state. Mandatory secret redaction (`redactSecrets`, `redactStructuredValue`) is always enforced and cannot be disabled by the user; `privacy.redactLogs` controls optional extra diagnostic masking only.
- `RuntimeRegistry` and `RuntimePolicyBroker` expose metadata-only endpoints (`GET /runtime/snapshot`, `GET /providers`) with request deduplication, 30s TTL caching, runtime generation & account-switch cache invalidation, secret redaction, and zero model inference (`turn/start` is not exposed in Phase 1D).
- `RuntimePolicyBroker` binds verified permission evidence to the exact verified Codex version set (`0.172.0`; `0.179.0`, checked 2026-12-21 with four live probes through the adapter: read-only refused a write, ask-approval asked and honoured deny and allow, workspace refused a write outside it) and fails closed on unverified older or newer versions (except a version the person checked on their own computer with `pnpm verify:codex`, recorded per operating system in `~/.config/ghost-bot/codex-verified.json`), `full-access`, `mock` execution, `apiKey` accounts, and non-canonical workspaces. Dedicated `~/.config/ghost-bot/codex-profile` uses `0600` `auth.json` managed by official Codex CLI login without touching `~/.codex`.

## Phase 1C persistence and custom SVG boundary

- SQLite persistence (`ghost-bot.sqlite`, `-wal`, `-shm`) is owned exclusively by `@ghost-bot/daemon` under a canonicalized `0700` data directory with `0600` file permissions, separate from the `0700` Unix socket runtime directory. Foreign keys and `BEGIN IMMEDIATE` transactions are enforced on every connection.
- Custom SVG avatar imports (`packages/avatar/svg-sanitizer.ts`) are validated at the daemon boundary using `isomorphic-dompurify` plus an explicit pre- and post-parse allowlist: max 32 KB, max 150 elements, max nesting depth 32, max attribute length 8192, no duplicate attributes, no XML DTD/ENTITY/comment/CDATA declarations, no `<script>` / `<foreignObject>` / `<image>` / `<use>` / `<animate>` / `<style>`, no `on*` event handlers, and no external URLs (`http://`, `https://`, `javascript:`, `data:` except the exact `xmlns="http://www.w3.org/2000/svg"` namespace). Approved SVGs are stored and rendered solely as inert `data:image/svg+xml;base64,...` `<img>` sources without `dangerouslySetInnerHTML`.
- Bot workspace paths are validated and canonicalized (`realpath` + directory `stat`) at the daemon boundary; NUL bytes, `..` traversal, relative paths, and non-existent directories are rejected. `full-access` permission remains rejected at both Zod IPC schemas (`BotPermissionSchema`) and daemon persistence routes.

## Phase 0 boundary evidence

The Codex App Server adapter (`packages/runtime-adapters/codex/codex-app-server.ts`) uses a dedicated persistent profile (`~/.config/ghost-bot/codex-profile`), never touches `~/.codex`, and strips `OPENAI_API_KEY` / `CODEX_API_KEY` from the child environment so subscription-first execution cannot silently fall back to paid API keys.

Live verification (`scripts/verify-codex-live.mjs`) confirmed:
- `read-only`: reads workspace files without modifying disk; writes are blocked and leave no side effects.
- `workspace`: writes succeed inside the canonical workspace root (`approvalPolicy: 'on-request'` allows in-workspace writes without prompting while prompting for external/untrusted actions); writes outside the workspace (including `/tmp`, `$TMPDIR`, and symlinks pointing outside, explicitly blocked via `excludeSlashTmp: true` and `excludeTmpdirEnvVar: true` in `sandboxPolicy`) are prevented.
- `ask-approval`: server-initiated approval requests (`item/commandExecution/requestApproval`, `item/fileChange/requestApproval`) are bound to `approvalId`, `runId`, canonical `argsHash`, and expiry; denied, cancelled, or mismatched decisions fail closed and produce no filesystem side effects. Note that Codex's `untrusted` policy governs untrusted commands/external actions rather than guaranteeing every individual in-workspace write prompts.
- `full-access`: remains disabled by default unless explicit opt-in and verified evidence are supplied.

The OpenClaw probe uses existing CLI-managed credentials (`operator.read`, `read_only`) and refuses a nonmatching Gateway URL. Probes and verification scripts emit redacted summaries only and are never exposed through renderer IPC.

## Phase 2E Multi-Runtime & Recovery Hardening
- **Startup crash recovery**: `RunOrchestrator.reconcileOnStartup()` reconstructs durable `sessionsWithUnconfirmedStop` quarantine (`execution.quarantinedSessions.v1`) for all non-terminal live provider states (`starting`, `running`, `awaiting_approval`, `cancelling`) while leaving `queued` and `mock` runs unquarantined.
- **Process termination evidence**: `JsonRpcClient.close()` waits for actual child exit (`exitInfo !== null`) and rejects with `TRANSPORT_ERROR` if `SIGKILL` fails; `RuntimeRegistry.closeOwnedClient()` throws `RUNTIME_TERMINATION_FAILED` so quarantine is preserved on termination failure.
- **OpenClaw & Ollama boundaries**: `OpenClawGatewayAdapter` enforces loopback `ws://`/`wss://` URLs, `1 MB` CLI `maxBuffer`, credential redaction on error details, non-termination of external Gateways, and fail-closed `RuntimePolicyBroker` gating for live execution. `OllamaLocalAdapter` enforces loopback `http://`/`https://` URLs, `read-only` tool-free execution, `32 KB` / `24`-turn bounded history, and `2 MB` stream limits.
- **Workspace containment note**: Phase 2C live verification confirmed `Approve once` / `Deny` and an unchanged outside `canary.txt`; deterministic unit tests verify `excludeSlashTmp: true`, `excludeTmpdirEnvVar: true`, `networkAccess: false`, and privilege-escalation denial. Live attempt-and-block testing of symlink escapes or post-approval network access was not separately re-run.

## Phase 3D.1 Memory Security & Privacy Boundary
- `MemoryService` (`apps/daemon/src/memory/service.ts`) constructs `MemoryAuthContext` exclusively inside the daemon from persisted `agents`/`sessions` ownership and canonicalized workspace paths; renderer-supplied `userId` or authorization flags are rejected at Zod IPC boundaries.
- `MemorySettingsSchema` defaults `automaticRetrieval: false`, `includeUserWide: false`, and `externalProviderConsent: false`. Non-mock runtimes require `externalProviderConsent === true` before memory context is attached; once sent to an external provider, local deletion cannot retroactively remove provider-retained data (users must start a New chat to avoid reusing an existing provider thread).
- Retrieved records are wrapped in `untrusted_memory_reference_data` (`authority: "none"`), revalidated at dispatch (with post-preparation cancellation checks), and never elevated into `baseInstructions` or persisted in `run_events` or user `messages`. `BotRepository.deleteBot()` and `memoryService.archiveMemoriesForBotInTx()` execute in one SQLite transaction.

- Claude (`claude-plan`) and Antigravity (`antigravity-acp`) receive the same envelope as a `referenceData` field of the user turn, never in the system prompt. Their own saved sessions keep what was sent.

- Chat attachments: the renderer reads only files the person picked, dropped or pasted; the daemon re-checks type, size (5 files, images 5 MB, text 30 KB, 10 MB in all), image signature and UTF-8, and masks known secret patterns in text files. Only names, sizes and a small thumbnail are stored; file contents are not.

## Phase 3D.2 Knowledge Security & Privacy Boundary
- `KnowledgeService` (`apps/daemon/src/knowledge/service.ts`) constructs `KnowledgeAuthContext` exclusively inside the daemon and enforces same-scope `collection_id` binding (`assertCollectionMatchesScope`). File imports use Electron `dialog.showOpenDialog` in `apps/desktop/electron/main.ts` (`lstat`/`fstat`, `nlink <= 1`, `O_RDONLY | O_NOFOLLOW`, `<= 2 MiB`) and send bounded bytes to `POST /knowledge/documents/ingest-bytes`; no arbitrary filesystem path route is exposed by the daemon.
- `KnowledgeSettingsSchema` independently defaults `automaticRetrieval: false`, `includeUserWide: false`, and `externalProviderConsent: false`. Combined Memory+Knowledge context is bounded to `12288` UTF-8 bytes and revalidated inside `CodexAppServerAdapter.run()` via `prepareReferenceContext`, emitting `run.context_prepared` only after cancellation checks pass.

## Phase 3D.3 MCP Security & Approval Boundary
- `McpService` (`apps/daemon/src/mcp/service.ts`) constructs `McpAuthContext` exclusively inside the daemon, pins executable/script SHA-256 digests (`trustedBinaryDigest`) on explicit `approveTrust`, rejects archived bots (`archived_at IS NULL`), and fails closed (`MCP_SECRET_UNAVAILABLE`) when `secretRefs.length > 0` without an explicit secret store.
- `RuntimePolicyBroker.createMcpPolicyAdapter(permissionMode)` blocks local STDIO MCP launch, resource/prompt access, and tool invocation under `full-access`, `read-only`, and `workspace` (unsandboxed local STDIO MCP runs with daemon user OS privileges and cannot enforce workspace containment or network isolation), permitting `ask-approval` only with per-call durable approval (`approvals` + `mcp_approval_bindings` with single-use `pending -> dispatched` claim, `args_hash`, `config_fingerprint`, `definition_hash`, `connection_generation`, and mid-approval trust/config/archival checks).
- Electron main enforces `assertBoundedMcpIpcPayload()` before Zod parsing on MCP IPC channels. Native Codex `0.172.0` MCP execution remains disabled (`unsupported_native_mcp`).

Claude plan chat (0.2.26): `claude -p` with `--setting-sources ''` and `--strict-mcp-config`; tools only for a bot inside a project folder (a folder containing the home directory gets none). `read-only`: `manual` mode, Read/Grep/Glob (not `plan` mode: in a live check it read a file outside the project). `workspace`: `acceptEdits`, file tools only. `ask-approval`: `manual` with every prompt relayed to a single-use approval card that shows the command or file. `auto` and `full-access` (`bypassPermissions`), added at the maintainer's request, run Bash as the user **without a sandbox and not confined to the project**; this is an exception to the Workspace Access and approval rules above. They are Claude-plan only, never a default, and refused for routines.

Claude plan chat saves its session in Claude Code (`~/.claude/projects`), so turns resume it and `/compact` uses Claude Code's own compaction. This is a second copy of the chat on disk, and archiving the conversation in Ghost Bot does not remove it. Slash commands are enabled only for the `/compact` turn.

Antigravity workspace sandbox (0.2.28): a subfolder containing a hard-linked, shared-writable, special or foreign-owned entry is replaced by a read-only empty tmpfs instead of refusing the checkout, so none of those entries is reachable. At the root, and for nested mounts or outward symlinks, the checkout is still refused.

Links (0.2.44): the app window opens no windows. A clicked http(s) link, or `window.open` from the page, is loaded in the isolated in-app Browser, which the page could already drive; the system browser is reached only from the native right-click menu.

Command modes (0.2.29): choosing `auto` or `full-access` is confirmed by a warning that Main owns: a modal, sandboxed window with no script and no preload, which the chat page cannot answer. At the maintainer's request (2026-12-23) the answer for `auto` is remembered in `permissions.json`, so later switches to `auto`, by any bot, do not ask; `full-access` is asked every time it is turned on. Antigravity runs them through `agy` print mode with the user's real home and its own CLI login, outside the sandbox, at the maintainer's request; routines and other runtimes are refused.

Update notice: an installed build reads the public GitHub releases list of `nvndy27/ghost-bot` (no account, no identifiers beyond the request itself) and only ever opens a release link from that repository in the system browser. It does not download or run anything.
