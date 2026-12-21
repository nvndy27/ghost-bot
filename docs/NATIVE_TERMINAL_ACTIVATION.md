# Native Workspace Terminal activation review

The installed Fedora x64 RPM runs human-operated shells and the official Claude Code, Codex and Antigravity CLIs inside Ghost Terminal. A source checkout, an extracted payload, and the isolated API and fixture profiles stay outside this route.

## Human-operated shells

- Main accepts opaque project and worktree IDs from the authorized top frame. It requires a foreground launch. Project consent binds the native decision to the directory identity and may be remembered within the existing mount and boot scope.
- The private daemon authorizes the target, pins the reviewed Bash or Fish digest and issues a short-lived single-use release. The supervisor and native helper revalidate directory identity, seal the executable and run the same bytes that passed validation. A revocation before release prevents launch. Revocation stops future launches. A human shell already admitted keeps its user-level OS access until it is closed.
- The supervisor owns the PTY and bounded process scope. Main checks opaque attachment leases and verifies cleanup through the recorded scope identity. The shell renders through the existing pane UI and uses the existing split, resize, copy, paste and input paths.
- This is a human-controlled PTY. Its authorization concerns the starting directory. Ghost Bot's own bots get no access to it. An agent CLI the person starts there has its own sign-in and permissions.

## What the installed RPM checks

On 2026-12-21 the maintainer decided that the installed RPM is enough to enable embedded terminals, and removed the separate `/etc/ghost-bot/native-terminal-approval.json` receipt. This is a product decision, not the result of an independent security review. None has taken place.

[native-terminal-policy.ts](../packages/shared-types/native-terminal-policy.ts) still requires Linux x64, an unprivileged user, the executable at `/opt/GhostBotV02Development/ghost-bot-v02-dev`, and root-owned files that others cannot write for the app, daemon, native helpers, Bash, systemd tools, loader and glibc. Main and the daemon check this independently. AppImage extracts, user-writable builds and source checkouts do not qualify. Without the receipt, a changed root-owned file is no longer compared with a reviewed digest; the package manager and administrator are trusted for that.

In the normal profile a shell uses the person's home folder, login startup files, desktop session and `~/.local/bin`, with no memory limit and up to 8192 tasks. The agent buttons start the program found by `agent-cli.ts` with no arguments. Ghost Bot settings and tokens are not in its environment. The review profile (`--ghost-native-terminal-review`) and the fixtures keep the private home, no startup files, and the 128 MB and 64 task limits.

## Installed verification entry points

From the repository on the Fedora Wayland desktop, with the RPM installed:

```sh
node scripts/verify-installed-embedded-terminal.mjs
node scripts/verify-installed-embedded-terminal.mjs --review-check
```

The first uses the normal startup path with fresh local data: folder permission, Bash and Fish, splits, resize, a stand-in agent, mode switch and cleanup. The second runs the offline review profile. Playwright automates dialogs and keystrokes, so neither is evidence of physical input. `node scripts/verify-embedded-agent.mjs bash ~/.local/bin/claude` shows a real CLI's screen from a source build.

## Scoped AI Full Access

This is a separate authorization and launch boundary. Direct Sign in with ChatGPT remains tool-free. The supported Codex subscription contract uses the daemon's own OAuth access token with the official Responses provider override, a per-account child environment, renewal by replacing the child, and thread resume. The existing Codex-native account and usage RPCs are a separate qualified integration.

The inventory found a user-owned Codex ELF at `/home/nguyenduy/.codex/packages/standalone/releases/0.172.0-x86_64-unknown-linux-musl/bin/codex`. The pathname indicates a release label. Publisher provenance and the executable version remain unverified. It was not executed. Obtain a publisher-verifiable release record for that exact artifact or supply another verified executable. Independently demonstrate that tools cannot read the parent process bearer or host credentials through environment, inherited descriptors, process inspection or filesystem mounts, and cannot escape the admitted project, approved Git operations or network scope. The exact child configuration also needs the official Sign in with ChatGPT provider options and verification of token rotation and process cleanup. Until that boundary is accepted, Ghost Bot grants neither scoped AI command execution nor Full Access from the native filesystem permission dialog.

After approval, perform the six-step maintainer check in a disposable project: open a native shell, execute a command, have the authorized agent create and edit a test file, have it execute a bounded command, restart with remembered authorization, then revoke it and prove further admission and active execution are stopped. The human PTY path can be reviewed and activated separately.

[OpenAI Codex subscription contract](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) · [Preview capabilities](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
