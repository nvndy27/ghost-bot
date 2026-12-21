# Ghost Bot v0.2 release preflight

Review branch: `feat/72-native-terminal-admission`, based on #71 → #67 → #65. Keep build/test evidence tied to the exact commit and artifact. This document is not an approval receipt or release authorization.

## v0.2.0 release decision (2026-12-21)

The maintainer chose to publish v0.2.0 as a GitHub pre-release with embedded shells for registered projects **still locked**. Steps 2 and 3 below gate that unlock, not this release. The admission code, receipt check and consent are unchanged, and the RPM carries no approval.

Not verified for v0.2.0: physical typing in an embedded shell, a real provider turn from the installed RPM, install on a clean Fedora machine, and a native FUSE AppImage run. The release notes list these limits.

## v0.2.2 release decision (2026-12-21)

The maintainer chose to enable embedded terminals for registered projects in the normal RPM, without the administrator receipt and without the independent review in step 3. The steps below describe the earlier plan and are kept as history. See [what the RPM checks](NATIVE_TERMINAL_ACTIVATION.md#what-the-installed-rpm-checks).

## Terminal scope for the first usable build

- Human-operated Bash/Fish, cwd tied to the registered project/worktree, split/resize, normal paste/input and cleanup on close. No new AI shell or Git mutation access.
- Git Changes and commit history stay read-only. In-app Stage/Commit/Push is not required for this first Terminal slice.
- The current review mode is an explicit isolated Fedora RPM test, not production availability. The installer must not contain a receipt, copy a maintainer profile, or start live inference.

## Verification sequence

1. Run lint, strict typecheck, build, dedicated terminal/registry tests, `./scripts/v02-platform terminal-native-verify --workspace-admission`, and `./scripts/v02-platform terminal-verify`.
2. Build one exact Fedora x86_64 review RPM using `pnpm --filter @ghost-bot/desktop package:rpm:terminal-review`. Verify RPM/payload digests and normal extracted startup. Extraction must not unlock the real project-shell bridge.
3. Independently review the exact installed executable, helper and trusted system dependencies using [native activation review](NATIVE_TERMINAL_ACTIVATION.md). Only the administrator can authorize the exact installed RPM. Then try the approved `--ghost-native-terminal-review` profile against a disposable registered directory and a linked Git worktree with physical GNOME Wayland input. Check both split directions, paste, reload, close, retained scopes and grant revocation. Normal human trust is not an AI permission or a filesystem sandbox.
4. On the intended release candidate, get hosted CI green. Verify fresh install, restart, upgrade/retained history and a small real provider turn through the normal package using explicit quota consent. Do not label an unpacked smoke test as installed-package acceptance, or metadata as successful inference.
5. Publish to GitHub only after review/merge of the approved release SHA, native and provider acceptance, and a clean artifact/asset/secret review. Record tag, platform scope, checksums, prerequisites, and limits. Do not publish an unsigned review RPM as the completed v0.2 release.

Current blockers: independent exact-RPM/native dependency approval, physical installed acceptance, hosted CI on the converged candidate, and live inference on the release package.

## Local evidence for step 1 (2026-12-20, fixture only)

On commit `1af5185` (Fedora, Wayland, non-root): terminal, registry and shell-preference tests 33/33; `./scripts/v02-platform terminal-native-verify --workspace-admission` and `terminal-verify` both exit 0 with owned scopes cleared. These ran on disposable fixture directories, not a real project, and do not replace the exact-RPM review, installed physical acceptance or hosted CI. Noise in the log (gvfs mount, a11y bus) comes from the desktop session, not the checks.

**Stop point:** the administrator approval of the exact RPM and its dependency chain (step 3) was not requested, no RPM was built or installed, and no receipt or approval was created.

## Current local review artifact

- Name: `ghost-bot-v02-dev-0.2.0-0.1.x86_64.rpm` in `apps/desktop/release/v02-native-review/` (local, not published).
- Size: 112,665,053 bytes. SHA-256: `57ed9eb2c0429c346d830c1bee3b974426c271eb5f9b113be8069848f4276bba`.
- Header and payload digests and extracted packaged startup passed; OpenPGP signature is absent. No scriptlets or bundled approval. The extracted UI exposed no native project-shell bridge, and its supervised daemon shut down.
