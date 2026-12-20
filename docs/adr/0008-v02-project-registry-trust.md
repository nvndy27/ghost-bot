# ADR 0008 · Daemon ownership of the project registry and shell trust

Status **Implemented** on the isolated v0.2 branch. Independent authority and native review remain open.

## Ownership and compatibility

| Identity or policy | Owner and persistence |
| --- | --- |
| Project and current selection | The existing daemon SQLite connection. Migration 0015 creates a UUID-keyed registry with path and directory-identity uniqueness and a singleton selection. Unenrollment cascades selection and trust only. |
| Repository common metadata | The registered primary checkout authorizes inspection of its embedded directory. The common directory path and identity determine the repository ID. No independent Git database or cache is needed. |
| Worktree | The primary directory or linked worktree administrative directory and its repository determine the worktree ID. IDs stay stable across refresh and application restart in the same mount epoch. The inventory is derived and each linked checkout requires its own registration for inspection of the checkout. |
| Native selection and consent | Electron Main owns modal dialogs and the daemon's authenticated Unix transport. Sender, top frame, window focus for entry, and navigation epoch are checked. The renderer supplies opaque targets and can request a native decision. It has no private challenge, arbitrary path, confirmation, command, or launch endpoint. |
| Human shell trust | The daemon owns the `human-shell` grant, target binding, lifecycle generation, and in-process consent and future launch policy tickets. Session grants live only for this daemon. Remembered grants, revocation and observed invalidation use SQLite. |
| Existing Workspace, agent and execution | `WorkspaceFilesService`, `WorkspaceGitService`, `WorkspaceOutputService`, bot/task grants, provider adapters, the policy broker, and `ScopedTerminalService` keep their existing identities and ownership. Project records create none of those grants. |

Migration 0015 adds three STRICT tables using the existing ordering, transactions, foreign keys and private profile file modes. No v0.1 tables are rewritten. Review the allocation again when the actual released v0.1 SHA is available. Forward convergence may need a migration renumbering or an explicit compatibility migration against both schemas.

## Admission and revocation

Project registration requires a native directory chooser result. Registration authorizes displaying that project and inspecting supported local Git metadata in a bounded read-only broker. It creates no shell trust. Native consent uses a one-use daemon challenge recording the exact project, current worktree, observed directory identity via the generation, and a two-minute deadline. Main displays the canonical path and commits only a recognized native decision. A separately enrolled linked worktree has a separate consent challenge and grant. In-memory test doubles are instantiated by the test harness. The desktop process always uses Electron dialogs.

The daemon walks canonical absolute paths component by component through Linux directory descriptors, using no-follow directory opens. It records device, inode, birth timestamp, kernel mount ID, boot ID and mount namespace inode. Missing fields, malformed values, unsupported layouts, unavailable directories and substitutions deny policy issuance. The consistency binding for a remembered grant covers the exact scope, project, worktree, path, directory identity and generation. It detects inconsistent rows and does not protect against an actor with arbitrary write access to the same-user daemon database.

A missing original path is unavailable. A positively observed replacement or substituted path invalidates its grant and rotates the generation. Re-enrollment of a replacement through the chooser updates the registration and preserves its project display name, but requires a fresh consent. Moving to a new path does not transfer authority. Reopening the same valid authorization in the same boot and mount namespace requires no extra consent. Context changes such as reboot or namespace changes require re-enrollment and reauthorization. V2.2 uses descriptor-backed Linux mount and birth observations for policy only. The release launcher must independently qualify statx birth support, mount identity lifetime and substitution races, including legacy mount ID reuse and path races. Filesystems lacking reliable identity must remain disabled for shell admission.

Revocation atomically advances the generation and retires outstanding challenges, tickets and session grants. A revoked grant prevents new authorization and previously prepared launch policies from being consumed. A fresh explicit native decision is required to grant trust again. An eventual running host shell retains operating-system access until its process is shut down. V2.3 must define the separate running-session policy, the exact owned scope to stop, and what happens if cleanup cannot be confirmed.

A human-operated shell inherits the user's operating-system access. Trusted Workspace authorizes only its starting directory and shell category. It grants no AI approval, structured execution, filesystem modification, credentials, network operations on behalf of the app, sibling worktree trust or shell process restoration.

## Git boundary

Git runs only against a private snapshot via the existing fixed binary and Bubblewrap wrapper. The sandbox clears its environment, unshares namespaces and the network, denies protocols, limits resources, exposes a read-only snapshot, and omits the user home and repository configs. The snapshot permits selected Git metadata, the linked checkout HEAD/index overlay, and ordinary nonsensitive worktree paths. It discards Git configs, hooks, object alternates, replacement refs and external attributes configuration. Subprocess helpers are unavailable. The read-only status response contains counts and branch state. Links and unsupported metadata are skipped or refused, no arbitrary Git arguments reach the subprocess, and source, refs, index and admin metadata never enter a writable mount.

The broker follows only the registered primary and checkout identities. An unregistered worktree pointer is an inventory label and is never opened as a checkout. A linked checkout that lacks an enrolled primary, redirected metadata outside an enrolled primary, unsupported metadata layouts and malformed records return unsupported or unavailable. Labels from unregistered siblings cannot establish their missing or available state. Git status operates on a bounded observed snapshot. It can omit sensitive entries and does not evaluate custom repository configuration, external ignore sources or layout extensions. Unsupported repositories may return unavailable.

There are two concurrent project I/O slots, five-second logical deadlines, cancellable inspection operations, generation/target checks before returning results, and no polling. Expired work occupies its slot until the underlying operation settles. Kernel-blocked filesystem operations cannot always be killed. Concurrent modifications may also make a read-only status snapshot incomplete. No result is used to confer filesystem or shell privileges.

## V2.3 admission interface

The internal `prepareShellPolicy(ProjectTarget)` returns a ten-second, one-use policy ticket after rechecking current scope, registration and directory identity. `consumeShellPolicy(ticketId, ProjectTarget)` consumes it and rechecks target, generation, expiry, trust and identity. The version 1 result contains `projectId`, `worktreeId`, `generation`, `scope`, `canonicalPath`, directory identity and a daemon-monotonic expiry. There is no launch or ticket IPC endpoint in V2.2.

The future daemon admission coordinator must keep the expiry in its own clock domain and serialize final generation authorization with release and revocation. The dedicated launcher must pin and validate the native directory descriptor, validate the executable descriptor, hold both through scope admission and launch, and refuse on any mismatch or timeout. Main owns the window and PTY attachment. The daemon remains the trust authority. The supervisor owns child lifecycle and cleanup. Native execution stays gated until the applicable independent reviews and maintainer evidence pass.
