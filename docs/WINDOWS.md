# Windows x64

One code base, one window and one daemon for Linux and Windows. Only the lowest layer differs. The installer is
unsigned and per user, so SmartScreen warns about it. Do not turn SmartScreen off; compare the SHA-256 instead.

## What differs from Linux

| Part | Linux | Windows |
| --- | --- | --- |
| Window to daemon | Unix socket | Named pipe with a random name; every request needs the 256-bit token |
| Project files | Descriptor paths (`/proc/self/fd`) | Real path plus NTFS file identity. Links, junctions, streams, device names and 8.3 names are refused |
| Git | `git` inside Bubblewrap | `git.exe` from Git for Windows on the same private snapshot and closed configuration, **not sandboxed** |
| Git push | `gh` sign-in | `gh.exe` sign-in, Windows certificate store |
| Terminal | PTY and a systemd scope | ConPTY through `node-pty`: PowerShell (7 if installed), Command Prompt, Git Bash |
| Credentials | Secret Service | DPAPI, encrypted for the Windows account, in the profile's `secrets` folder |

Install [Git for Windows](https://git-scm.com/download/win) for Git, Git Bash and Claude Code's Bash tool. Claude Code,
Codex and `agy` must be native `.exe` programs. Ghost Bot finds them in their official install folders, in npm's global
folder, or on `PATH`.

## Off on Windows

- **Codex in Ghost Chat.** The permission modes were checked live with the Linux sandbox only. Codex works in Ghost Terminal.
- **The bot's own command sandbox, the isolated Computer Use browser, PDF page previews and Antigravity Workspace Auto.**
  They are built on Bubblewrap.
- **Project files for an Antigravity bot in Read only.** It answers in text there; choose Auto to let it read the project.

## Known limits

- Without Bubblewrap, a flaw in `git.exe` itself would run with the user's rights. Hooks, filters, helpers and
  repository configuration stay off, as on Linux.
- Another program of the same user that swaps a parent folder in the middle of an operation is caught by the identity
  checks before and after it, not by the open itself.
- If the terminal service stops, its terminals end and the next one starts it again. The cause is in `terminal-supervisor.log` in the app's logs folder.
- A program that deliberately detaches from its console can outlive its terminal pane.

## Build and check

`pnpm install --frozen-lockfile`, then `pnpm package:windows` on Windows. The **CI** workflow with `target=windows` tests
the daemon on NTFS, installs the package, and drives the installed app (`scripts/verify-windows-app.mjs`): project,
files, Git, all three shells, signed-out Claude Code and a clean exit. The tested installer is kept as an artifact for
seven days. CI has no AI account, so replies from a real plan are not covered.
