# Engineering rules for all coding agents

- **The baseline is local `main`, which is the app the maintainer has installed or the newest installer built from it** (0.2.49 test-3, 2026-12-24). The main checkout (`ghost-bot`) always stays on `main`: never switch it to another branch, because Ghost Bot shows that folder's branch to the maintainer. Do task work in a separate worktree, merge it into `main` when it is built, then remove the worktree and branch. `origin/main` can be behind it until the maintainer pushes; when it is, do not reset or rebase onto it. Branch from local `main` (or the branch you were given). Old branches, worktrees, bundles, patches and PROGRESS entries bring back old code: never copy from them unless the maintainer names them. Read the current code first; documents older than it do not override it. If the code and a document disagree, the code on `main` wins and you fix the document.
- Read README, ARCHITECTURE, SECURITY and the documents your task touches (PRD, ROADMAP, PROVIDER_MATRIX, relevant ADR) before edits. Follow maintainer-approved milestone scope and the parallel development policy below; do not start unapproved milestones. Record decisions and actual results in docs/PROGRESS.md.
- For any interface work, `docs/DESIGN_SYSTEM.md` is the only design source, with its pictures in `design/current/`. Follow its steps, and update it in the same commit when the interface changes: replace what is no longer true, never add a second version. PROGRESS, CHANGELOG, old branches and old screenshots are history, not design. No unrelated redesign or gradients by default. Support light/dark/system, keyboard and reduced motion.
- TypeScript strict, validate external data at boundaries (Zod when scaffolded), small typed modules, no direct provider calls from renderer, no secrets in logs, no unsafe HTML or unrestricted IPC. Use typed events and capability discovery; avoid duplicate runtimes and competing owners of state.
- **Only three providers are in scope: Claude (Claude Code plan), Codex (ChatGPT plan) and Antigravity (Google AI plan).** Maintainer decision, 2026-12-23. "Every provider" or "every model" in a request means these three. Do not add to, test or document the other adapters still in the code (Claude API, Gemini API, OpenClaw, Kimi, Ollama, LM Studio, llama.cpp, OpenRouter) unless the maintainer asks.
- Subscription-first but not subscription-only. Check current official docs and terms, cite URL/date/version in provider matrix. Never copy browser cookies or ask for account passwords. Use supported auth flows only. No silent API fallback, no invented quotas/models/efforts. If a provider cannot support subscription access, document it and use supported API only with consent.
- Separate provider/account/model/runtime. Model selector must reflect discovered capabilities. Permission modes must be enforced at actual execution boundaries; fail closed on unsupported mode, sandbox unavailable or approval timeout. Full Access is explicit, not default; sensitive external actions have separate approval. No root or unrestricted host bridge.
- Local-first; credentials in OS keyring or runtime-managed store. Use SQLite migrations, transactions and stable IDs; keep canonical ownership explicit. Redact secrets in event/audit logs. Do not persist hidden model reasoning.
- Prefer minimal vertical slices and real integration probes; avoid empty abstractions, unneeded frameworks or fake completion. Use fixtures explicitly labeled mock. Tests must not consume paid quota by default. Do not add dependencies without justification; commit lockfile when generated.
- Before concluding: run available lint/typecheck/tests, review security regressions, update roadmap and progress with evidence, report blockers and changed files. Never claim an untested integration works.

- Use the exact roadmap states Not Started, In Progress, Implemented, Tested, Verified and Blocked. Record the evidence and handoff in docs/PROGRESS.md, docs/KNOWN_ISSUES.md and docs/NEXT_STEPS.md. Keep reference screenshots local until their distribution rights are confirmed.

- After completing any task, include a short summary paragraph in the final response. State what changed, what was verified, and any remaining blocker. Keep the existing milestone handoff fields when applicable.

### Parallel Agent Development and Integration

This maintainer-approved policy supersedes earlier exclusive shared-file ownership and review-before-development coordination rules. It applies to all coding agents, including after compaction, restoration or migration.

- **Review and CI gate merging, not independent production development.** Agents may implement approved milestones on isolated feature branches while an integration PR awaits review or CI. Record the exact base SHA, whether accepted or provisional, and its dependencies. Do not represent a provisional baseline as accepted. Reconcile against the accepted baseline before merge.
- **Keep working on approved scope.** If a review or CI is pending, publish the current checkpoint and switch to an independent feature worktree rather than waiting or polling. Fix assigned concrete CI failures when actionable. Stop only the affected path for a real technical, security or scope blocker; continue other approved work.
- **Separate worktrees, not exclusive shared files.** Agent 1 leads baseline reconciliation, Alpha.2C.1 shared discovery integration and Alpha.1 group features. Agent 2 leads workspace features, including Alpha.2D.1 read-only Git Changes. Each may implement feature-specific shared DTOs/IPC, daemon routes, Electron main/preload handlers and renderer wiring on its own branch. Coordinate interface names, schemas, route namespaces, lifecycle, authorization semantics, migrations and dependencies. Never edit another agent's worktree or overwrite published history. Avoid duplicate authorities or competing state. Shared-file overlap is handled by explicit reconciliation, not a blanket development embargo.
- **Review at important integration checkpoints.** Publish exact SHAs, focused evidence, interface changes and handoffs. Review security-sensitive or cross-feature integration deltas; reuse valid evidence for unchanged paths. Do not require peer approval for every intermediate feature commit or repeat whole-system audits. Independent acceptance and required CI for the actual merge candidate remain mandatory where required by the maintainer.
- **Maintainer retains merge authority.** No automatic merge without explicit applicable authorization. Revalidate the reviewed SHA, required checks, ancestry and compatibility with current main. A changed head needs relevant delta acceptance; no waiving checks or weakening tests. Preserve both histories and prior accepted functionality.
- **Security gates are unchanged.** Keep workspace filesystem mutations, unauthorized Group filesystem access, Git mutations, live Teams and other existing execution, provider, approval and sandbox restrictions gated. Enforce daemon-native grants and existing security boundaries; no live inference without explicit authorization. Preserve frozen migrations 0001–0013 and coordinate forward allocations. A pending dependency must fail closed, not be bypassed to enable parallel development.

### Task-to-Issue, Branch, Commit & PR Workflow

Every substantive implementation task or user-requested feature/fix change must follow this end-to-end Git/GitHub workflow unless the user explicitly asks to keep changes local-only:

- **Create or reuse a GitHub Issue per task.** Before or when starting approved work, reuse an existing open issue if it covers the exact scope, or create a new GitHub issue describing the outcome, scope, and acceptance criteria. Keep the issue open until its PR is verified and merged.
- **Work on an isolated issue branch.** Branch cleanly from the latest accepted baseline (local `main`, see the first rule, or the active integration checkpoint without picking up unrelated dirty/concurrent worktree files) using `<type>/<issue-number>-<short-slug>`, e.g. `feat/58-v02-chat-ux-multi-provider` or `fix/42-approval-expiry`. Keep separate agent worktrees isolated and never bundle unrelated uncommitted changes from another agent.
- **Checkpoint each completed block.** The maintainer requests an Issue and PR whenever a substantive block is finished. Reuse exact-scope issues; when the baseline PR is still open, publish a stacked draft against that branch so its changes do not enter the next review. Record the parent dependency, and retarget after it merges. Do not auto-merge.
- **Commit cleanly with Conventional Commits.** Stage only files belonging to the task, run `git diff --check`, scan the diff for secrets, and make focused Conventional Commits (`feat(...)`, `fix(...)`, `ui(...)`, `docs(...)`, `refactor(...)`, `test(...)`). Never force-push or rewrite published history.
- **Verify, update docs, push, and open a PR.** Update `docs/PROGRESS.md`, `docs/KNOWN_ISSUES.md`, and `docs/NEXT_STEPS.md` with actual evidence, run relevant lint/typecheck/build/tests on the exact PR head SHA, push the branch to `origin`, and open a Pull Request targeting `main` referencing the issue (`Closes #<issue>` when complete, `Refs #<issue>` if partial) along with summary, test results, and known limitations. Maintainer retains merge authority.

### Mandatory Completion Report

Every completed, partially completed, interrupted or blocked assignment must end with a self-contained, user-visible summary in the CLI's final response. Updating coordination files, GitHub comments or progress logs alone is insufficient. Never end a task with only a file reference or link.

The final report must include:

- Assignment and acceptance verdict.
- Completed implementation and important changes.
- Repository, branch, worktree and exact commit SHA.
- GitHub PR URL and publication status.
- Tests actually executed and their results.
- Untested functionality and remaining limitations.
- Security gates and unresolved blockers.
- Integration and cross-agent dependencies.
- Readiness for the next milestone.
- Exact recommended next action.

Clearly distinguish isolated module tests, integrated Electron acceptance and live verification. If blocked, give the exact blocker and required action before stopping. Do not silently wait, poll or repeat completed work. Keep reports concise and sufficiently complete for the maintainer to transfer directly to another AI session. Apply this rule after context compaction, session restoration or coding-agent migration.
