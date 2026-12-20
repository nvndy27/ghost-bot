# Windows x64 offline preview

This is an unsigned, per-user development preview of Ghost Bot. It is not the Linux
release, not a public production build, and does not claim real provider or Terminal
support on Windows. Preview chats use the labeled offline mock only. Local chat and
application settings persist independently under the user's Ghost Bot Windows
preview application-data directory. The in-app Browser, if used manually, retains
the isolated bounded browsing policy and can make ordinary network requests.

## Build and verify

- Native Windows runner: `pnpm install --frozen-lockfile`, then `pnpm package:windows`.
- Run `./scripts/verify-windows-preview.ps1 -Installer path/to/*-x64-Setup.exe` with the
  exact produced installer path. The check installs to a temporary directory, starts
  the actual installed executable with a new disposable profile and validates process
  cleanup. It does not use the user's existing application profile.
- GitHub workflow **CI**, manually dispatched with `target=windows-preview`, builds,
  performs the install/startup check, and only on success retains a short-lived
  workflow artifact and SHA-256. This is not a GitHub Release.
- Optional portable fallback (no installation): `pnpm --filter @ghost-bot/desktop package:windows:portable`.
- Linux can validate the unpacked PE payload with the electron-builder `dir` target;
  electron-builder still requires Wine to assemble the NSIS uninstaller, even with
  signing disabled. Do not distribute the partial first-stage NSIS bootstrap.

## Boundaries

- Embedded/system shell, Git/worktree registry, project filesystem access, native
  CLI bridges, live providers, MCP execution and Computer Use are not enabled.
- Windows-only daemon entry requires mock mode, a fresh 256-bit bearer token and an
  ephemeral listener bound only to `127.0.0.1`. No LAN bind, remote profile, fallback
  to an arbitrary advertised endpoint, or transfer of Linux Unix-socket privileges.
- The Windows profile uses the operating system's per-user directory ACL; POSIX
  permission bits are not an ACL equivalent. Linux socket, profile and PTY release
  gates are unchanged.
- The installer has no embedded certificate. Expect Windows reputation checks until
  a signed release exists. Verify the SHA-256 from the maintainer and follow your
  organization's normal software installation rules.
