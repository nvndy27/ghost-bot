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
and Not now. A Not now decision suppresses the normalized correction for that bot even
after app restart or a new conversation. Three consecutive distinct refusals silence that chat, including stale pending cards; a successful explicit Remember before the third resets the chat count. Remember uses the existing explicit
memory service; the user must press it. No implicit memory or auto-retrieval
changes. Undo archives only the exact created memory ID and is available on
the original response, even after later corrections.

The socket-only daemon routes revalidate the active standalone session, canonical live chat-search visibility (including private metadata, bound and malformed
sessions, linked routine and group routes), excludes synthetic handoff source runs, completed assistant and distinct completed user runs.
Existing settings store only a scoped one-way fingerprint, decision state,
successful memory/reply IDs and bounded per-chat refusal count; no second memory store or schema migration.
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

Project scope is available only for a bot bound to an exact registered canonical checkout. Native directory identity, mount and registry generation are preview-bound and revalidated, including synchronous admission inside the existing memory insertion transaction after async resolution; a move or reclassification or disabled storage fails before insertion. Native real SQLite tests also verify two bots at one project share the explicit note, another workspace cannot see it, explicit all-bots scope, exact Undo even with storage disabled, and late private route/disabled races. Electron mock fixture requires first/second/third completion, editable suggestion, explicit scope, manual Save to memory duplicate, Not now and durable suppression/relaunch, exact Undo, real disabled Error, actual SQLite writer lock for observable Running, and four main viewports/themes plus three state PNGs. No native screenshot or hosting result is claimed until CI passes.

Cloud checks: pinned frozen install succeeded; focus 3/3 (including durable reopen, workspace rebind and exact undo); scoped daemon typecheck passed; root suite 526 pass, 93 fail, 12 existing skips (631 total, not green), package recursive stopped at computer-use (11 pass/5 fail), full build blocked by Electron 45.5.0 native headers download, native mock smoke tried twice with Chromium sandbox and failed before any window with socket EPERM. No screenshot or acceptance claim.
