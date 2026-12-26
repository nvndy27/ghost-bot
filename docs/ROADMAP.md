# Roadmap

States are Not Started, In Progress, Implemented, Tested, Verified and Blocked. See [progress](PROGRESS.md) for test evidence.

## Group decision (B2, #276) — In Progress (restricted candidate)

- User-approved early v0.2 candidate: exact native N+1 consent, mock options plus a restricted manual isolated Linux Antigravity route (read-only bots, verified added account), neutral genuine lead synthesis, explicit project memory and exact Undo, local per-recipient receipts with no provider send. Other real providers/platforms remain blocked; live account acceptance by maintainer only.

## v0.2 · Ghost Chat and Ghost Terminal: separate jobs, one project

Direction confirmed 2026-12-03. [Orca](https://github.com/stablyai/orca) is a reference for arranging worktrees and split terminals, not a feature list to copy.

| Workspace | Owns | Does not duplicate |
|---|---|---|
| Ghost Chat | Personal or group conversations, bot instructions, selecting provider/model, asking for work, reviewing answers and approvals | No second terminal manager, PTY owner, worktree lifecycle or agent runtime launcher. Existing context views may show evidence and jump to Terminal. |
| Ghost Terminal | Human shell panes, project/worktree context, manual CLI sessions, live output, and execution navigation | No second Chat composer, bot/team roster, conversation history, provider-login UI, or scheduler. Reuse existing file/Git/approval services rather than creating a second source of truth. |

**Handoff:** Chat's existing “Open Ghost Terminal” navigates to the execution workspace. The next handoff binds only project/worktree/session identity; it does not paste the conversation, execute a command, or share credentials. One exception (#219): on the person's click, text they wrote as diff notes and the diff lines they chose, with keys masked, go from Terminal into the open bot chat's draft; nothing is sent. Terminal links back to the originating chat/task when there is one. Provider and model configuration remains in Settings. No agent should own the same execution twice.

1. **Tested · Disposable human PTY.** Open the development preview, authorize the disposable checkout, create a terminal, split, use input/resize, then close and confirm cleanup. The preview keeps a real PTY inside Ghost Terminal, not inside Ghost Chat. No production project, account, or prompt enters the preview.
2. **Implemented · Human PTY for registered real projects.** Enabled in the installed Linux RPM since 0.2.2 by the maintainer’s decision, with folder permission, shell checksum, root-owned installation and cleanup checks; on Windows since 0.2.40. No independent security review has taken place (#72, R6-16 and R6-26 stay open). Developer builds, extracted RPMs and AppImages do not expose it on Linux.
   - Physical typing, IME and a long agent session are not formally recorded (#100).
3. **Implemented · CLI sessions.** Claude Code, Codex and Antigravity open in panes of the selected worktree; past Claude Code and Codex sessions can be resumed (0.2.22). Reopening was checked with a real Claude session only.
4. **In Progress · Chat and Terminal.** Chat reads recent pane output (0.2.26) and can send a prompt to a pane of the same project and read the result back (0.2.38). Agent state is inferred from output; verifying results before they return is not started.

### Workspace and project removal (#76)

- **Tested · Workspace lifecycle.** Remove an added layout tab, confirm before stopping its panes, and unregister a project from Ghost without deleting the checkout, Git state or Ghost Chat history. Terminal trust is scoped to the registration and does not survive removal. This does not change the integrated real-project PTY release gate.

### Files in Ghost Terminal (#79)

- **Tested · Manual local Files.** Opening Terminal shows the selected registration’s own folder, including independently registered linked worktrees. Read supported text by default; save a specific edited file via native confirmation and revision checks. Registration and human edits do not authorize AI access. [Orca worktree model](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/model/worktrees.mdx) is the reference for following the selected checkout, not a feature parity claim.

### Git in Ghost Terminal (#68)

First slice complete; #68 is closed. The statements below record its scope and limits.

- **Tested · Read-only Git history.** In a registered worktree, Changes shows its current branch, staged/unstaged/untracked counts, latest 25 commits and the selected commit’s message and changed files. An ahead/behind value is explicitly based on the cached matching `origin/<branch>` ref; it is not a remote or push-permission check.
- **Tested · Stage and commit in supported primary checkouts.** See [Git actions](V02_GIT_ACTIONS.md) for tested scope. Start with explicit file/hunk selection and a review of the exact index and destination worktree. Revalidate project identity, branch, index and HEAD immediately before the native-confirmed write. Specify the signing and hook policy. Prove cancellation, races and refusal of cross-worktree writes in disposable repos.
- **Tested · Guarded Push.** Verified against a disposable bare repository, anonymous read-only GitHub HTTPS, and one authenticated push to a private disposable GitHub repository (2026-12-21, development build). Separate push from commit. Preview the explicit GitHub remote, branch, commit SHA and expected remote state. Require a fresh native confirmation per push, use supported Git credentials without exposing them to the renderer, and fail closed if branch/remote changed or histories diverge. No force push, deletes, implicit pull/merge, tags or default-branch publication in the first slice. Verify success or uncertainty by checking the exact remote ref; never retry an uncertain push automatically. First qualify against a disposable bare remote, then an explicitly approved test GitHub repository.
- **Boundary:** Git mutation controls belong to Ghost Terminal. Ghost Chat can link to a commit or worktree; it does not gain a credential bridge or can-push tool. Publishing Ghost Bot development changes via the separate maintainer workflow does not enable Git mutation in the app.

### Overnight foundation (#259)

- **Verified** — Local chat search (#261), migration 18 backend projection/FTS, sidebar and anchored transcript accepted in main. Cumulative A3 regression remains pending.

- **Verified** — File-conflict evidence (#260): read-only conflict observations without locking; A1 notification/Stop/diff accepted in main. Cumulative A3 regression remains pending.

- **Tested** — Daily summary (#262): standalone ca954d53 passed hosted Linux and Windows gates; integrated candidate needs fresh cumulative validation of prior-day projection, draft-only navigation and dismissal.

## Later

- **Not Started** — v0.3 Advanced collaboration: Ghost Council, Bridge, Verify and shared project memory, evidence-driven cross-provider handoff and verification.
- **Not Started** — v0.4+ Companion and optimization: Dots-inspired event-driven goals, explicit consent/budgets and background lifecycle; advanced routing, remote workspace, cloud computer, mobile and marketplace only after community demand and separate design/security acceptance. Commercial plans are deferred until meaningful adoption; no paywalls in the first alpha.

The finished v0.1 plan and Phases 0–6 are in [the 0.2.48 copy](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/ROADMAP.md).

- **In Progress** — Handoff (#269): local draft, Git evidence, local navigation backlink and optional tool-free mock summary; live summary remains disabled pending native permission evidence. Hosted UI and independent acceptance pending.

- **In Progress** — Shared rules (#270): guarded two-file preview and independently confirmed existing-file updates (approved sequential contract), exact cumulative CI pending.
- **Unavailable** — Shared rules atomic cross-file replacement and missing-file creation: no safe cross-file conditional publication/rollback mechanism across supported platforms.

- **In Progress** — Remember this? (#271): conservative local repeated corrections, explicit save/Undo, durable refusals and canonical scope. Focused native tests pass; integrated Electron and cumulative CI pending.
