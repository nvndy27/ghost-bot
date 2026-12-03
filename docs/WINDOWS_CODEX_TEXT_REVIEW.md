# Windows Codex one-message review (#122)

**In Progress. Not a general Windows release.** The existing offline
installer does not enable review mode. The draft text review is stacked on
the exact Windows loopback check from #125. That job exercised official
Windows x64 Codex 0.172.0 and inspected a synthetic request: zero tools,
no account credentials, and only the fixture message as user text. It did
not send a request to OpenAI.

The review uses the existing app-owned Codex keyring profile, but runs one
ephemeral thread in its own disposable empty directory. Both thread and
turn select no execution environment. Both inherit the tested launch
restrictions. The review does not reconnect the general Chat composer,
daemon, file/Git tools, terminal, or browser. Its native confirmation shows
the exact message before a request is allowed. A failed run or cancellation
returns no partial reply. The renderer never receives credential or RPC
payloads. No API-key or Mock fallback exists on this route.

## Acceptance before sharing a build

1. Match the exact draft SHA and pass both hosted Windows jobs. Independently
   review account-profile ACL/keyring isolation, local configuration
   inheritance, disabled environment and tools, native consent, cancellation,
   and fail-closed behavior. The fixture result alone does not authorize live
   execution.
2. Stage a separate validated Windows x64 package for an authorized tester.
   Keep the existing offline installer and default startup unchanged.
3. With the tester present, sign in with ChatGPT in the official browser
   flow, return to **Settings → Accounts & Providers → Connections**, and
   check the account. With their consent send one harmless text request,
   confirm a genuine reply, test cancellation, fully quit and reopen, and
   confirm the same sign-in is retained. Do not collect a password, token or
   API key. Record only results, not account details.
4. Do not present the release as usable until the actual package passes
   acceptance. No installer has been published by this checkpoint.

Protocol: [OpenAI Codex App Server](https://developers.openai.com/codex/app-server/)
and the [pinned 0.172.0 schema and runtime](https://github.com/openai/codex/tree/rust-v0.172.0).

## Separate x64 installer

The dedicated review build uses `electron-builder.windows-codex-review.yml`.
A resource marker enables the review panel at ordinary startup without
command-line flags. It has a separate app ID, Start-menu name and per-user
profile so it does not replace the offline preview. The setup remains unsigned
and requires no administrator privileges. Do not disable SmartScreen.

The native install job makes and installs the setup in a disposable Windows
runner, starts it twice, checks the packaged executable hash and exercises
signed-out and cancellation safeguards. It does not upload the installer
or use a ChatGPT account. A signed-out restart is not proof of retained
sign-in; that requires the attended live acceptance above.

## Browser-return recovery

The Windows pilot checks account status when the installed app opens and when
the browser hands focus back. A matched failed login event produces a retry
message rather than an indefinite waiting message; no provider error text is
forwarded. Both native launch paths select the pinned Codex encrypted secrets
backend with a Windows keyring and no plaintext fallback. Existing direct-store
sessions may need one fresh sign-in in this review app. This change needs a real
Windows account test; signed-out CI does not verify retention or a reply.
