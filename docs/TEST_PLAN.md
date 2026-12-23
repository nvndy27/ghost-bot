# Test plan

Tests are offline and use fixtures marked as mock. They must not spend quota. Results belong in [progress](PROGRESS.md), not here.

## Every change

Needs Node 24 and pnpm.

| Command | Covers |
|---|---|
| `pnpm lint` | ESLint over `packages`, `apps` and `tests` |
| `pnpm typecheck` | Strict TypeScript in every workspace package |
| `pnpm build` | Renderer, Electron main and preload, bundled daemon and native PTY |
| `pnpm test` | Root tests in `tests/`, including Electron tests of the built app. Build first |
| `pnpm -r --if-present test` | Tests inside `packages/*` |

[CI](../.github/workflows/ci.yml) is the reference environment: Ubuntu 22.04, Xvfb, a private D-Bus session, Bubblewrap 0.13.1, Poppler, Weston and Chrome, one root test file at a time. Without these, sandbox, keyring and Electron tests fail for reasons unrelated to the change; compare with `main` before calling a failure environmental. On a shared desktop see [known issues](KNOWN_ISSUES.md#local-electron-e2e-failures-on-a-shared-desktop).

## Windows

Run the CI workflow with `target=windows`. It tests the daemon on NTFS, builds the installer and drives the installed app. See [Windows](WINDOWS.md#build-and-check).

## Packages

- `pnpm package:rpm` needs `rpmbuild`; `pnpm package:appimage` builds the AppImage. Smoke-test with a fresh `GHOST_BOT_DATA_DIR`, `GHOST_BOT_RUNTIME_MODE=mock` and `GHOST_BOT_SMOKE_EXIT=1`. Without FUSE 2, add `APPIMAGE_EXTRACT_AND_RUN=1`, which does not prove the FUSE launch.
- For embedded terminals, follow the [installed verification](NATIVE_TERMINAL_ACTIVATION.md#installed-verification-entry-points).

## Opt-in checks with real services

Ask before running these.

- `node scripts/verify-codex-live.mjs --login-only`, then `node scripts/verify-codex-live.mjs`: uses ChatGPT plan quota.
- `node scripts/probe-codex.mjs`, `node scripts/probe-openclaw.mjs` and `node scripts/probe-ollama.mjs`: discovery only, no model turn.

Redact diagnostics before sharing them.

Many `scripts/verify-phase-*` and `verify-provider*` scripts target older screens. A failure there needs checking against the current interface first.
