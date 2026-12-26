# File conflicts: daemon contract (#260)

Private bearer-authenticated route: POST `/project-registry/git/file-conflicts` with
the existing registered `{projectId, worktreeId}` target. Read-only. Main validates
the application window and epoch; the private daemon projects results for the
requested audience before Main returns them on `ghost:project:conflicts`. No new write
grant, lock, model request or database migration.

* `conflicts`: one stable key per (repository identity, case-preserved relative
  path) when two distinct bots reported successful writes and that path is
  currently dirty in their checked-out trees. A writer includes exact
  `botId, sessionId, runId, projectId, worktreeId`. `differentWorktrees`
  distinguishes separate working copies from one shared file.
* `inUse`: confirmed active writers for each currently dirty file, including
  files with one known writer. Direct chats see their own files. A group can
  see names for current ordinary workers in the exact selected group run.
  Other writers in the group view are anonymous. Private task IDs are never returned.
* `unattributed`: dirty paths without reliable writer evidence. Present as
  “changed by another process”; never infer a bot from a shell command, a
  read/approval, output, directory name or merely being active. Unknown changes
  are not proof of two simultaneous writers. No Stop target for unknown writers.
* `incomplete`: a registered checkout exceeded inspection limits or safe Git
  status wasn't available. A missing snapshot must not clear remembered writes.
  The selected checkout and up to three available, enrolled peers from the
  same Git inventory are inspected. Independent clones are not pooled.

The Codex adapter accepts only a completed, successful structured file-change
item carrying the matching thread and turn. No raw diff or absolute path is
persisted. The daemon binds it to a standalone writable run or a verified ordinary group worker, and its captured
directory, enrollment, repository and worktree identities, rechecked when a write
is reported. Group-private tasks, native shells and other providers
currently supply no named-writer evidence. Git inspection uses the existing
isolated snapshot, sensitive-path exclusions and deadlines. Where the isolated
Git runtime is unavailable the route fails closed rather than running host Git.

The in-memory ledger is bounded (128 runs, 512 paths per run), retires finished
runs and removes claims when a complete status inspection sees a path clean.
Only paths allowed by the existing Git inspector and confirmed in a separate read-only, identity-bound snapshot can be reported.
Disagreement between scans is uncertainty, not a clean file. Paths omitted from the sandbox snapshot (including descendants of omitted directories)
are unknown, not clean: existing claims stay hidden without being discarded.
Writing, reverting and rewriting between two inspections is not observable from
Git status; names describe confirmed writes during active runs, not authorship
of every current line. Separate tool and Git observations are not atomic.
Idempotent reads return the current list instead of appending alerts. Participating active chats poll for conflicts, show a warning and can open a read-only diff. Stop revalidates both live conflict evidence and the exact run before calling cancellation. It never reverts files. Group Stop validates a fresh Git conflict on the private socket, then synchronously revalidates the active worker link, attempt, owner, membership, account, revision, exact child session and at least two current group writers before invoking ordinary cancellation on the selected child only. Private task workers are never named; groups cannot stop direct-chat writers or another group’s children. Desktop acceptance and actual latency are pending.

Offline tests: `tests/file-conflicts.test.ts`, `tests/file-conflicts-registry.test.ts`,
and the writer-evidence cases in `tests/codex-adapter.test.ts` and
`tests/live-codex-execution.test.ts`. The linked-worktree fixture requires the
same functioning Bubblewrap user/network sandbox as existing Git tests.
