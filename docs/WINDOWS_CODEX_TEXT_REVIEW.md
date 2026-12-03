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
