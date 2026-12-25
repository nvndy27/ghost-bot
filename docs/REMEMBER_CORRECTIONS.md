# Remember this? (#271)

A conservative local-only suggestion when a standalone bot conversation includes
a second distinct, completed user correction with the same normalized wording.
The current vocabulary deliberately recognizes only explicit formatting,
language, or package-manager alternatives (English and a small Vietnamese
pattern). It never uses model inference, sends no provider request, and does
not extract arbitrary text, quoted messages, terminal output, credentials,
or attachment/steer metadata. Unsupported wording is intentionally ignored.

The renderer displays the card under the matching response, with editable text
restricted to the same safe vocabulary, bot/project/all-bots scope, Remember
and No. A No decision suppresses the normalized correction for that bot even
after app restart or a new conversation. Remember uses the existing explicit
memory service; the user must press it. No implicit memory or auto-retrieval
changes. Undo archives only the exact created memory ID and is available on
the original response, even after later corrections.

The socket-only daemon routes revalidate the active standalone session, linked
session exclusions, completed assistant and distinct completed user runs.
Existing settings store only a scoped one-way fingerprint, decision state,
and successful memory/reply IDs; no second memory store or schema migration.
A saving reservation blocks repeat writes after an uncertain completion or
restart. Known validation/disabled/duplicate failures can be retried without
ever undoing a pre-existing duplicate. History beyond 500 qualifying messages
fails closed rather than guessing which occurrence is second.

## Verification

Test-first failure due to missing implementation; focused tests on migrated
SQLite and actual MemoryService cover duplicate/replay input, first/second/
third correction, No across new chat, disabled memory, credential rejection,
exact once creation and exact Undo, linked-session and malformed metadata
exclusion. Native Electron UI and screenshots remain unverified until the app
build opens through the actual mock-runtime desktop entry point.

Project scope is bound to the canonical workspace identity from the preview. A bot workspace move between preview and save is rejected before creating a note; the memory service also checks the resolved scope at creation. A real-profile regression covers that case. Electron mock smoke covers first/second/third, edit, confirmation, refusal, Undo, and writes the four requested theme/viewport images only after an actual successful native launch.

Cloud checks: pinned frozen install succeeded; focus 3/3 (including durable reopen, workspace rebind and exact undo); scoped daemon typecheck passed; root suite 526 pass, 93 fail, 12 existing skips (631 total, not green), package recursive stopped at computer-use (11 pass/5 fail), full build blocked by Electron 45.5.0 native headers download, native mock smoke tried twice with Chromium sandbox and failed before any window with socket EPERM. No screenshot or acceptance claim.
