# Ghost Bot v0.2 friends alpha

This is the checklist for a small, installation-ready Windows-first pilot. It is not a release approval. A Windows installer that runs in Mock mode is an interface preview, not the alpha below.

## Recommended first pilot

- Start with two or three Windows 11 x64 testers who use standard (non-admin) accounts.
- Qualify Ghost Chat with **one real provider first**, ideally the first-party Codex/ChatGPT subscription route. Check sign-in, model discovery, one explicitly approved short response in the packaged desktop, cancel, and restart. Don't count Mock output, metadata, or an isolated command-line success as packaged inference.
- The Browser can be in scope after packaged navigation, sandbox and lifecycle checks. Label unsupported workflows clearly. Local app storage does not mean prompts or websites stay offline: explain what selected external providers and sites receive.
- Keep unsupported project/Git/file/PTY controls disabled on Windows. A **Chat-only** pilot can defer native shell, Git mutations, additional subscriptions and movie playback; a full **Ghost Terminal** release cannot claim those capabilities until separately accepted. Fedora native PTY admission is a different platform gate.

## Stop-ship checklist

| Gate | A pass means |
| --- | --- |
| Fresh install and restart | Test the exact installer artifact on Windows as a standard user. Start without private dev paths or an admin shell. Confirm a second launch doesn't start a second daemon. Test upgrade/persistence and uninstall in a disposable profile. |
| Provider and account data | Real packaged response via supported auth without hidden API credits, then sign-out or reconnect. Never include a maintainer's SQLite DB, cookies, token, machine path or saved credential. Test the disconnected/no-provider flow as well. |
| Capability and data protection | Unsupported operations say why before users attempt them. Boundary tests remain green; no disabling sandbox to make a build run. Confirm project files and conversations survive closing/removing a workspace as documented. |
| Artifact and source quality | Run hosted checks on the final exact commit; record SHA, installer checksum, signature status and Windows architecture. Do not ask testers to disable SmartScreen. Code signing and ordinary distribution need independent acceptance; an unsigned CI artifact is for a consenting internal preview only. |
| Tester handoff | Ship a short quick start, known limitations and an issue/report link. A useful report contains app version, Windows version, steps, expected/actual result and sanitized diagnostics. Never ask for subscription passwords, tokens or browser cookies. |

## Manual test script (about 15 minutes)

1. Install the exact candidate on a clean Windows 11 x64 machine, launch from Start, reopen once, and check only one app/profile owns the daemon.
2. Use compact and normal window widths in light and dark modes. Navigate Settings via keyboard, open a conversation, and verify message composition, cancel and restart.
3. With tester consent, connect the supported provider and send one short non-sensitive prompt. On a disconnected account verify the UI doesn't silently switch to API credits or Mock.
4. Open a public web page and a second tab, switch surfaces, close tabs, then quit. Check app restart, update and uninstall using the disposable tester profile.
5. Verify every unavailable action is labelled and cannot appear to succeed. Record the exact evidence with the candidate commit, package checksum and machine scope.

See also [v0.2 release preflight](V02_RELEASE_PREFLIGHT.md) for Fedora native acceptance and [Electron Windows build requirements](https://www.electron.build/v26/docs/features/multi-platform-build/) for packaging.
