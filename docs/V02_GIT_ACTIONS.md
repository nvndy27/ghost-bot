# Git actions in Ghost Terminal

Open a supported registered checkout, open **Ghost Terminal → Changes**, then stage or unstage individual files. **Commit** only includes staged files; review the folder, current branch, message and staged paths in the native dialog. Configure a Git author if the app says it is missing. This first slice doesn't write reflog entries or support hunk staging, signing or repository hooks; keep using your own terminal for workflows requiring those policies.

**Review push** is separate. It reviews the current local commit, canonical GitHub HTTPS `origin`, destination branch and observed remote commit before asking for approval. It uses the official `gh` login when supported, without sending credentials to the renderer or exposing a shell. It does not force-push, push tags or the main/default branch, merge divergences, or retry automatically after an uncertain result. Inspect the remote before retrying.

This is a human workflow independent of AI or shell trust. Ghost Chat cannot invoke these actions. Working snapshots have fixed limits and exclude generated directories such as `node_modules`, `release` and `dist`; a commit with excluded staged paths is refused rather than hiding them. Controls apply on Linux to a primary repository and to a linked worktree whose main repository is also a registered project (stage, unstage and commit; Review push stays primary-only). Unsupported Git layouts and Windows preview remain unavailable. For unsupported cases, keep using the read-only commit history and system terminal.

## Verification checklist

- Disposable primary repository: cancel leaves the index unchanged; stage, unstage, exact commit content and history; a neighboring worktree is unchanged; a linked worktree commits on its own branch without touching the main checkout.
- Git transport: fast-forward through a disposable bare remote, refusal of stale or changed destination and protected default branch; no real project, real GitHub ref or provider prompt is used by the tests.
- Before claiming end-to-end GitHub support outside the test harness, use an explicitly authorized test repository and account on the exact Fedora build.
