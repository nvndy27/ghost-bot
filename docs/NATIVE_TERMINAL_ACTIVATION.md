# Native Workspace Terminal activation review

The native startup route and Workspace Terminal UI are wired for an independently reviewed Fedora x64 system installation via the explicit `--ghost-native-terminal-review` flag. Review uses a disposable offline profile for project registrations and never loads the user’s provider accounts. Normal startup retains provider configuration and exposes the embedded human PTY only if a separately approved daily-profile receipt matches the packaged installation. This path is a candidate, not accepted for distribution; explicit review mode remains offline. A source checkout, an extracted payload, and the isolated API and fixture profiles stay outside the production route. No approval record or package was installed for this assignment.

## Human-operated shells

- Main accepts opaque project and worktree IDs from the authorized top frame. It requires a foreground launch. Project consent binds the native decision to the directory identity and may be remembered within the existing mount and boot scope.
- The private daemon authorizes the target, pins the reviewed Bash or Fish digest and issues a short-lived single-use release. The supervisor and native helper revalidate directory identity, seal the executable and run the same bytes that passed validation. A revocation before release prevents launch. Revocation stops future launches. A human shell already admitted keeps its user-level OS access until it is closed.
- The supervisor owns the PTY and bounded process scope. Main checks opaque attachment leases and verifies cleanup through the recorded scope identity. The shell renders through the existing pane UI and uses the existing split, resize, copy, paste and input paths.
- This is a human-controlled PTY. Its authorization concerns the starting directory. No AI, provider credential or automatic command permission is conferred.

## Exact activation inputs

The verifier in [native-terminal-policy.ts](../packages/shared-types/native-terminal-policy.ts) accepts the Linux x64 executable from the system-owned Fedora RPM installation at `/opt/GhostBotV02Development/ghost-bot-v02-dev`. AppImage extracts and user-writable builds cannot satisfy that verifier. The administrator installs `/etc/ghost-bot/native-terminal-approval.json` only after accepting the independent review record and authorizing the exact delivery on the host. Its fields are `version: 1`, a nonempty `review` reference and `files`, a map of absolute canonical paths to lowercase SHA-256 digests. The daemon and Main independently require matching files. Without the optional `dailyProfile` field set to true the receipt authorizes **only** isolated review, never ordinary startup. Adding that field requires separate independent review and administrator acceptance of provider coexistence, not just a digested payload. No profile or environment flag can substitute for that decision. Review provenance separately from hashes. Do not generate an approval from a user-writable extraction or local digest alone.

The independent review must bind the exact release source and RPM to Electron, the production sandbox and IPC, the shipped daemon, and every native helper resource. Include Bash, Fish, the ELF interpreter, glibc, the approved loader cache, systemd-run, systemctl, sha256sum and transitive/runtime-loaded libraries in the trusted Fedora dependency disposition. On the test host, package ownership was Bash 5.3.15-2.fc45, Fish 4.6.0-2.fc45, systemd 262.1-1.fc45, coreutils 9.11-6.fc45 and glibc 2.44-2.fc45. The reviewed list must come from the exact deployed build and host. An administrator-managed kernel, mount namespace, package store and loader configuration are part of the threat model. Administrator changes during execution are out of scope. Close Ghost Bot before changing the installation or reviewed system dependencies, then review/update the approval record before restarting.

Run `./scripts/v02-platform terminal-native-verify --workspace-admission` on the source checkpoint. It checks the production admission shape in a disposable review harness, including shell identity, sealed Bash and Fish, the correct working directory, stale/revoked permit denial, helper digest mismatch and owned cleanup. It does not supply the system approval record. Verify the installed candidate via the normal Workspace route with physical GNOME Wayland input, the two shell profiles, ordinary commands, splits, nested pane resizing, IME, paste, and cleanup. R6-26 and R6-16 require their own records. To roll back the activation, close Ghost Bot, verify its owned scopes are clear, retire the system approval and restart. Project and file grants remain in the local database.

## Installed verification entry points

From the repository on the Fedora Wayland desktop, run:

```sh
node scripts/verify-installed-embedded-terminal.mjs --normal-check
node scripts/verify-installed-embedded-terminal.mjs
node scripts/verify-installed-embedded-terminal.mjs --daily-check
```

The first command launches the installed RPM with fresh local data and no provider credentials and verifies that normal startup does not expose a native or fixture shell bridge. The second requires the independently approved system RPM, returns exit code 2 if the installation or approval is missing, and never substitutes a source checkout or a fixture. After approval, it uses the installed app's isolated review profile to register temporary primary and linked checkouts and exercises native consent decisions, Bash/Fish, Backspace, both splits, keyboard divider resizing, mode switching, and owned-scope cleanup. Playwright automates dialog decisions and keystrokes. It is not evidence of physical input or normal-profile embedded shell support.

The third command uses the normal startup path with fresh local data and no account credentials, requires explicit daily-profile approval, and runs the same automated terminal checks. A separate maintainer run must still verify physical input and the existing provider profile without granting AI shell access. Build the candidate with `corepack pnpm --filter @ghost-bot/desktop package:rpm:terminal-daily-review`; its `0.2.0-0.2` RPM is for independent review. Do not replace a working installation or distribute it before qualification.

## Scoped AI Full Access

This is a separate authorization and launch boundary. Direct Sign in with ChatGPT remains tool-free. The supported Codex subscription contract uses the daemon's own OAuth access token with the official Responses provider override, a per-account child environment, renewal by replacing the child, and thread resume. The existing Codex-native account and usage RPCs are a separate qualified integration.

The inventory found a user-owned Codex ELF at `/home/nguyenduy/.codex/packages/standalone/releases/0.172.0-x86_64-unknown-linux-musl/bin/codex`. The pathname indicates a release label. Publisher provenance and the executable version remain unverified. It was not executed. Obtain a publisher-verifiable release record for that exact artifact or supply another verified executable. Independently demonstrate that tools cannot read the parent process bearer or host credentials through environment, inherited descriptors, process inspection or filesystem mounts, and cannot escape the admitted project, approved Git operations or network scope. The exact child configuration also needs the official Sign in with ChatGPT provider options and verification of token rotation and process cleanup. Until that boundary is accepted, Ghost Bot grants neither scoped AI command execution nor Full Access from the native filesystem permission dialog.

After approval, perform the six-step maintainer check in a disposable project: open a native shell, execute a command, have the authorized agent create and edit a test file, have it execute a bounded command, restart with remembered authorization, then revoke it and prove further admission and active execution are stopped. The human PTY path can be reviewed and activated separately.

[OpenAI Codex subscription contract](https://developers.openai.com/siwc/token-sharing-open-source/codex-app-server) · [Preview capabilities](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
