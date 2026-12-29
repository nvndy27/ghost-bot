# Progress log

Evidence for recent work, newest first. It says what was checked at the time, not how the app looks or should look now: that is [the design](DESIGN_SYSTEM.md). Entries for 0.2.42 and older are in [the 0.2.48 copy](https://github.com/nvndy27/ghost-bot/blob/v0.2.48/docs/PROGRESS.md).

## 0.2.73 put together (#336, #339, #341, #342, #344), 2026-12-29

- The five pull requests of the day merged into one branch and checked together. Found there: Stop for a bot that uses the computer looked for the old status bar and would not have shown; it is in the title bar now, with a check in `tests/title-bar-electron.test.ts`.
- Not run: a real microphone in a call; the title bar and the results in the chat on the maintainer's Windows; replies of real providers in the new cards.

## One title bar (#343), 2026-12-29

- `tests/title-bar-electron.test.ts` (the built app, stand-in terminals and plan limits): nothing under the chat; the details open in the top layer and Escape gives the focus back; with nine terminals, every agent's button and a bot's browser running, no button is covered, cut or outside the window in Chat, Split and Terminal at 1440, 1260, 1120 and 960. It found the window buttons pushed out of a 1440 window in Split, now fixed.
- Looked at in dark and light.
- Not run: the installed app on Windows, real plan limits, dragging the window by the bar, the details over a live page in the Browser panel, a real bot browser (skipped here: no sandbox for it).

## Each detail of a call and of what asks (#335), 2026-12-29

- Every state of the call looked at in pictures, dark and light. Wrong and fixed: state and time were cut off on the card; the buttons without a microphone stood over its edge; a problem or a missing microphone kept it from becoming small; a task that went on after the call read "Still working" for ever; a question of a task was heard but not shown; muting and unmuting quickly could leave a second microphone open; the bar had room for three words during a task; a microphone that is plugged in again is used at once.
- A review of the lists of commands and buttons (`packages/computer-use/tests/desktop-session.test.ts`): git runs unasked only for a list of everyday subcommands without options that throw work away or start a program; PowerShell cmdlets that change something ask; script names are read in parts.

- Seen on Windows with b614dbe and fixed: a wish written while the model was thinking was lost when its reply was that the task is done (now that reply is dropped and the model hears the wish; a new chat of the same task hears it again); the row of a call counted 4 s of getting ready; words said over the bot were not shown while it thought.

- Also from there: opening the Format menu of Notepad asked twice, and now menus open without a question (Format in Explorer still asks); a model that reached for a tool stopped the task at once, and now it is told so once in a new chat before the task waits.

- Seen with bc76043 on Windows and fixed: Stop while a delete was asked about left the command at the prompt; Enter in Notepad asked in one run of six (GPT-6 Luna); `copy a b` ran unasked, and in PowerShell it writes over a file silently; a model that answered in its own words after Continue blocked the task, and now has its last try in a new chat.
- b31a41d on the maintainer's Windows, GPT-6 Luna: Stop at a delete left an empty prompt 3 of 3, Deny too; Esc twice pressed nothing more; six Notepad tasks without a question about Enter; `copy` asked. One of them wrote "Bao" for "Ba" and called it done, one run stopped to ask something that was not recorded. Not tried by hand there: Stop with a moving mouse, a click in the terminal while the card is up.

## Three faults from the second run on Windows (#335), 2026-12-29

- ca0a1f8 on the maintainer's Windows: Notepad and a terminal open and are written in without a question; a delete asks, Deny leaves the file and an empty line; a new wish typed in the middle of a task is followed from the next line; the call is the bar of 360 by 56.
- Wrong there, fixed here, not tried there again: GPT-6 Luna marks `dir` as risky, so it asked; a Codex bot with a writing mode was left on Read only after Antigravity and back; the row of a call said 3 s for 67 s and missed what was said to the task.
- `tests/chat-steer.test.ts`, `tests/call-chat.test.ts`, `tests/call-card-electron.test.ts`, `packages/computer-use/tests/desktop-session.test.ts` cover each.

## Fewer questions, and a slim call (#335), 2026-12-29

- From the maintainer after the first run of 30369af on their Windows: writing in Notepad asked, and the call card (504 by 385) hid too much. Bots on "ask" had every step asked, and Codex bots have no other mode.
- `packages/computer-use/tests/desktop-session.test.ts`: ordinary commands run, dangerous and unclear ones ask; plain typing never asks, also when the model marks it; no card for ordinary apps, one for a password manager and for Ghost Bot; look only stays look only. `tests/desktop-control.test.ts`: the same over the daemon, with nothing saved. `tests/call-card-electron.test.ts`: the call starts as a bar of 360 by 56, and the choice is kept.
- What that run on Windows showed with 30369af: the call by typing answers after 2.5 s (GPT-6 Luna) and 6.3 s (Gemini Helium), speaking took 46% of the processor and 1.5 GB; a task given in a call and a call during a task work, Stop took 48 ms. A new wish in the middle of a task was not seen to its end. Going from Codex to Antigravity and back left the bot on Read only: fixed, not tried there again.

## A call is one row, its model, and a phone in the bar (#335), 2026-12-29

- `tests/call-app-electron.test.ts`, the built app on Linux with stand-ins: the row is open during the call, folded after End call, and opens on a press. `tests/call-card-electron.test.ts`: another provider and model on the card. `tests/computer-bar-electron.test.ts`: the phone, and none while a bot works. `tests/call-chat.test.ts`: where a call begins and ends, one number for all of it, and that Accept edits, Auto and Full access never go along to another provider.
- Not done: a change of model with real providers in a call, and any of it on Windows.

## KorvaTTS and Kokoro speak in calls (#335), 2026-12-29

- Asked for by the maintainer in place of the eight Supertonic voices. KorvaTTS (Apache-2.0, six voices) runs in the helper that was there, as it has Supertonic's shape; `korva.rs` turns its voice files into the ones sherpa-onnx reads. Its makers go over a sentence 32 times and call 8 to 16 faster; here it is 12.
- Kokoro (Apache-2.0, four voices) comes from sherpa-onnx's copy of the same weights, because the one of onnx-community lacks what sherpa-onnx needs to read text. sherpa-onnx leaves out words its list lacks (GitHub, CLI, opened), so `english.rs` puts their sounds together.
- `e2e/voices.ts` on hosted Windows with 4 cores, 2 of them used. The voice speaks, Whisper Turbo writes down what it hears, and the words are compared; "pool" counts as "pull". Nobody listened, so this says nothing about how natural it sounds.

| Voice | Text | Speed | Words heard | Time to the first sentence | Work for 1 s of sound | Memory |
| --- | --- | --- | --- | --- | --- | --- |
| Ngọc Huyền | one sentence with English words and a short one, 8 times | 1.0x / 1.2x / 1.4x | 100% / 99.4% / 90.6% | 1.8 / 1.3 / 1.3 s | 0.34 to 0.42 s | 503 MB |
| Ngọc Huyền | 46 s at 1.0x, twice | 1.0x / 1.2x / 1.4x | 99.3% / 99.3% / 97.6% | 0.9 / 0.8 / 0.7 s (a faster machine) | 0.18 to 0.19 s | 576 MB |
| the other five | the same two sentences, 3 times | 1.2x | 98.3 to 100% | 1.3 to 1.5 s | 0.33 to 0.36 s | 502 MB |
| Heart | two sentences, 8 times | 1.0x / 1.2x / 1.4x | 100% / 100% / 96.6% | 5.5 / 4.8 / 4.1 s | 1.1 to 1.3 s | 540 MB |
| Heart | 41 s at 1.0x, twice | 1.0x / 1.2x / 1.4x | 100% / 100% / 97.0% | 4.3 / 3.9 / 3.0 s | 1.1 s | 728 MB |
| the other three | two sentences, 3 times | 1.2x | 100% | 4.6 to 5.4 s | 1.1 to 1.2 s | 544 MB |

- The Kokoro rows are its small copy (int8, 132 MB). It needs more time than the sound lasts on that machine, so there are gaps between its sentences. The maintainer had named it, saw these numbers and chose the whole model (350 MB), which is what the app downloads: on the same kind of machine 0.56 to 0.65 s for 1 s of sound, the first sentence after 1.9 to 2.8 s, 100% of the words at 1.0x and 1.2x and 96.6 to 98.3% at 1.4x, 675 to 933 MB of memory.
- Twice (at 1.2x and 1.4x) Whisper wrote the short sentence two times. The sound lasted 1.9 and 1.7 s, which is that sentence once, and gave the same when heard again: Whisper repeats, not the voice. Eight extra words in one long run at 1.0x were not traced.
- Speed is the engine's own in both; the pitch was not measured. 1.4x loses words in both, so 1.2x is the first setting.
- `tests/speech-models.test.ts`: the voices of an engine share one download, the other engine is another, a change of mind stops the first. `tests/call-card-electron.test.ts` counts sounds in a real audio context: talking over the bot and going on never plays two at once. `tests/call-app-electron.test.ts`: a sample and a made preview in Settings of the built app, with a stand-in helper.
- CI job Speech helper on hosted Windows downloads both engines and both ways to hear as the app does, fetches the six samples, speaks and hears.
- Not done: ears of a person, a real microphone, echo, a real model in a call, the maintainer's computer.

## Calls with a bot (#335, sections 5 and 7), 2026-12-29

- `tests/call-app-electron.test.ts`: the built app on Linux with a stand-in helper and Chromium's own microphone. The phone, the setup, Call, a sentence heard, sent to the chat, answered by the mock model and spoken, the strip, Mute, End call; the main window is refused the microphone.
- `tests/call-card-electron.test.ts`: every state of the card and the strip, talking over the bot, typing, a question, no microphone. `tests/call-chat.test.ts`: the messages, steering a reply that runs, the hand-over to Computer use. `packages/voice`: the turns.
- By hand, on Linux: the card in Chromium with the real helper and models, and a spoken Vietnamese sentence as the microphone. "Mở terminal rồi chạy thử giúp mình nhé" was heard right; words showed while it was said; the text was final about 2 s after the end, and the first sentence of the answer took 0.6 s to make.
- The helper cut a sentence too close and lost short words at both ends ("Bot ơi", "nhé"). It now keeps 0.6 s before and the pause after: `e2e/run.ts` heard 88% of the words before (6 runs) and 96% after (8 runs).
- Not done: Windows, a real microphone and voice, echo, a real model in a call.

## A bot can use Ghost Bot's own window (#335), 2026-12-29

- Asked for by the maintainer: until now the helper refused every window of Ghost Bot. Now it takes the number of the main window and allows that one only.
- `guard.rs`: the main window when it is named, never another window of Ghost Bot, never by way of another app. `desktop-session.test.ts`: a card of its own even with All apps; terminals, Enter and "Create" ask. `person-only.test.ts`: what is refused while a bot is in that window, and what goes on working.
- `native/computer-helper/e2e/run.ts` clicks a named Ghost Bot window on hosted Windows (CI job Computer helper). Not run yet with the built app and a model.

## Listening and speaking for calls (#335, section 5), 2026-12-29

- Twelve Vietnamese sentences with English words in them, spoken by Supertonic 3, on 2 threads of a Linux computer: Whisper Turbo int8 kept the most English words (terminal, GitHub, pull request, build, email), 1.3 to 2 s each; Qwen3-ASR 0.6B 0.9 to 1.6 s with more mistakes; a Zipformer for Vietnamese 0.05 to 0.09 s and nearly no English. So Whisper writes what is sent and the Zipformer only the words shown meanwhile. Zipformer-30M is non-commercial (CC BY-NC-ND) and was left out.
- `native/speech-helper/e2e/run.ts` with the real models: three sentences spoken and heard back through one program, ready after 3.8 s, a sentence made in 0.8 to 1 s and heard in 1.5 to 1.8 s, silence gives nothing.
- Settings has Voice calls: `tests/speech-models.test.ts` (one download at a time, goes on after a cut, damaged ones thrown away, a full disk said before it starts), `tests/voice-settings-electron.test.ts` (every state of the page, also looked at in Chromium).
- CI job Speech helper does it on hosted Windows with the real models: downloads them as the app does, speaks three sentences and hears them.
- Not done: a real voice.

## Computer use opens apps by itself (#335), 2026-12-29

- Asked for after the first try on the maintainer's computer: the bot could use only the window in front. The model is OpenAI's [Skydive](https://openai.com/index/meet-skydive/), which works over the whole desktop and stops before certain actions; its page names sending and deleting only, so the list here is our own.
- `packages/computer-use/tests/desktop-session.test.ts`: opening, going between windows, All apps without the guarded ones, titles kept back, a command that only shows against one that changes something. `tests/desktop-control.test.ts`: the same over the helper's protocol, and that an opened app does not get Ghost Bot's environment.
- `native/computer-helper/e2e/run.ts` opens an app from the Start menu on hosted Windows (CI job Computer helper).
- On the maintainer's Windows 11, the built app with Claude Sonnet 5.6 and a bot on Auto: "open Terminal and run dir" showed the window after 3.8 s and ended after 9.6 s with one card; a command that makes a folder stopped before Enter and, denied, did not run; Notepad, Calculator (12 x 34) and back in 15.6 s; a minimized window brought back. The earlier build there: Vietnamese typed exactly, a menu at 150%, Pause, Continue, Stop after 0.05 s and Esc twice after 0.26 s, the last with simulated keys.
- Found there and fixed after it, not yet run there: "Opening ..." stayed in the bar, a line break in Notepad asked, a denied command stayed in the terminal, an open menu covered the bot's pointer.
- Not run: Gemini Helium and the GPT models with this build, and the bot waiting while a real hand moves the mouse.
- The click benchmark was not run again with the longer instructions.

## Computer use, its interface (#335, section 7), 2026-12-29

- `tests/computer-bar.test.ts`: where the bar stands and how it grows, what is drawn on a second screen at 150%, the times and the bot's status.
- `tests/computer-bar-electron.test.ts`: every button of the bar in each state sends exactly what it says, nothing is allowed in the first 0.6 s or by Enter, and the drawing over an app stays on the screen. Run in Chromium here; in Electron by CI.
- The bar's twelve states and two menus, the overlay with a pointer, a guide and a maximized app looked at in Chromium with a made-up task, dark and light.
- On the maintainer's Windows 11 (Unikey on; screens at 100% and 150%) with the helper alone and a classic Notepad: capture 72 to 148 ms, a 43-character Vietnamese sentence typed exactly, four chosen letters hit, a drag of 80 x 40 px, all on both screens.
- The click benchmark there, 120 questions in pixels at low effort: Claude Sonnet 5.6 98 of 100 and 20 of 20 "not there", 1.2 s in the middle; Gemini Helium 100 and 20, 3.8 s. GPT-6.1 Terra 98 and 20, 1.8 s; GPT-6 Luna 99 and 20, 1.7 s. Every miss was "not there", never a wrong place.
- The call card is still to be made.

## Computer use and calls, the parts under the interface (#335), 2026-12-29

- Hosted Windows 2025 (`native/computer-helper/e2e/run.ts`, CI job Computer helper), with real windows: nine clicks, 0 px from the middle; Vietnamese and an emoji typed exactly; 20 pictures without the app on top, 191 ms in the middle; no click on a covered place, on Ghost Bot's window or on a place that changed; Esc twice stopped typing 20 of 20 times while the test process hung, with no key after the second Esc; a whole task through `DesktopSession`.
- Found there and fixed: a browser-based app describes its controls only a moment after it was first asked, so the first click had no name and would always have asked.
- Offline: `packages/computer-use/tests/desktop-session.test.ts` (23), `tests/picture-chats.test.ts` (4, stand-in CLIs), `tests/computer-use-bench.test.ts` (4), `tests/desktop-control.test.ts` (8, the real daemon with a stand-in helper), `packages/voice/tests/call.test.ts` (9).
- Not run: a real model, a real microphone or voice, the maintainer's Windows. `make-cases.ts` drew its 22 pictures; no question was sent.

## Bot motion in a call and at the computer (#335, section 7), 2026-12-29

- Using the computer, Listening and Talking on `BotAvatar`, and the eyes on the mouse in a call. Not seen in the app yet: the floating bar and the call card, which set these statuses, are still to be made.
- `tests/bot-motion-electron.test.ts`, "in a call and at the computer": the real avatar drawn over the built app at 64 and 22 px and as an uploaded picture. Its pointer outside the window, the mouse ignored meanwhile, the tilt, loudness 1, 0 and unknown, reduced motion. `tests/bot-motion.test.ts`: at most 20 loudness changes a second.
- Not run: Windows, more than one screen or a scale other than 100%, a real voice.

## Output of commands and terminals in the chat (#340), 2026-12-29

- `tests/chat-terminal-output-electron.test.ts` (the built app on Linux, with a saved conversation put in its place): a running, a finished, a failed and a long command, Open all beside the chat, the card of a finished terminal, output sent with a typed message, dark and light. `tests/command-output.test.ts`, a running command in `codex-adapter` (a stand-in for Codex) and in `no-silent-end` (the daemon).
- The offline tests were run in a container without Bubblewrap, the native terminal and a key store: the tests that failed there fail without this change too.
- The name and form of `item/commandExecution/outputDelta` were read in Codex's generated protocol types, not seen from a real Codex.
- Not run: Windows; a real Claude, Codex or Antigravity; Open terminal on a card with that terminal still open.

## Results in the chat (#340), 2026-12-29

- `tests/chat-results-electron.test.ts` (the built app on Linux, with a saved conversation put in its place): file card, five files with one missing, picture, table saved as CSV, link rows, code, files changed, Open beside the chat, Preview and Source, dark and light. `tests/file-cards.test.ts` (5), three new tests in `tests/safe-markdown.test.ts`, more cases in `tests/file-preview.test.ts`.
- The offline tests were run in a container without Bubblewrap, the native terminal and a key store. The files that failed there, and every other Electron test, were run on `main` too: the same tests fail on both.
- Added later the same day: a PDF goes to the default app (the call is caught in the test, no app was started), and the files of Codex edits with line counts, in the same test and in `codex-adapter`, `claude-plan-cli`, `step-output`, `file-preview`. The form of Codex's changes was compared with its source.
- Not run: Windows; a reply from a real Claude, Codex or Antigravity; sound and video in the built app; a group.

## Bot motion (#337), 2026-12-29

- `tests/bot-motion-electron.test.ts` (3, the built app, with the run held in each state): the motion of every status in the list and over the chat, none replayed after changing chats, the tilt kept, Done back to Ready, ended replies still; the eyes in an empty chat and on the row pointed at, back after 3 s, none with reduced motion. `tests/bot-motion.test.ts` (4): twelve bots never blink together.
- Every status looked at large and at 22 px, dark and light, with a tilted bot, the dark Ghost and an uploaded picture.
- On the maintainer's Windows 11, an installer built from 27fd73c0: a Claude bot in Ask mode asked for a command (eyes wide in the list and over the chat), was approved, read along the line while it ran, and was Ready again; the eyes in an empty chat, in Split, on the row pointed at and in New bot; the tilt and the line around a dark Ghost.
- Not run: a failed run and reduced motion in the installed app; the load of a long list. Using the computer, Listening and Talking wait for the interface of #335.

## Left panel opened and closed from its foot (#333), 2026-12-29

- `tests/left-panel-electron.test.ts` (3, the built app): the button is on the same spot open and folded, in Chat and in Terminal; the folded column opens a project, a bot, a group and search, and is kept over a restart; Ctrl+B in Terminal leaves Chat's panel alone; in a small Split the list opens over the chat and the chat does not move.
- On the maintainer's Windows 11, an installer built from 649e8c57 over a local 0.2.71 build: folded and opened in Chat, Split and Terminal; ghost-test opened from the column changed the terminals beside the chat; search and Ctrl+B in Terminal; the three Claude terminals came back.
- Not run there: a window small enough for the list to open over the chat; a dot for an approval or an unread reply in the column.

## Install the agent CLIs from the app (#331), 2026-12-28

- Found: with none of the three CLIs on the computer the app said nothing about installing; with one missing it gave an `npm` command, which needs Node, and nothing for Antigravity.
- The three real installers, run through `agent-install.ts` on clean hosted computers (`scripts/verify-agent-installers.ts`, CI target `installers`): all installed, none asked anything. Windows Server 2022: Claude Code 2.1.358 in 31 s, Codex 0.180.0 in 16 s, Antigravity 1.6.4 in 23 s. Ubuntu 22.04: 8, 7 and 4 s. Signed out, all three answer their status command with exit code 1.
- The packaged app on clean hosted Windows (`verify-windows-app.mjs`): Install pressed for Codex and Antigravity, each then offered Sign in, and the title bar offered them without a restart.
- `tests/agent-install.test.ts` (8) and `tests/agent-setup-electron.test.ts` (5, the built app with a stand-in installer).
- On the maintainer's Windows 11, over 0.2.70 and earlier 0.2.71 builds: the button shows without a dot, all three agents read Ready, the three Claude terminals came back.
- Seen there: a third-party taskbar showed a pinned Ghost Bot as a letter beside the open window. The app now tells Windows the id its shortcuts carry. The old pin did not join the window by itself: it was pinned again by hand.
- Not run: a real sign-in from the new button; Fedora; a computer where the antivirus or the network blocks the script.

## Split follows the chat, icons, names and the panel (#329), 2026-12-28

- Seen in 0.2.70 on Windows: Split kept the terminals of the project before, and Claude's button beside a chat of ghost-bot opened in ghost-test. Cause: the chat and the terminals each remembered a project, and picking a bot told only the chat. Now the project is worked out from the open chat at every render, and a terminal is opened with the project it is for.
- Seen: Codex started after Claude in a 22-column pane kept Claude's icon; in a wide pane it was right. Cause: the command stood on the next row of the same line, and rows were read one by one.
- Seen: no branch in Overview for ghost-bot (20 worktrees). It was read together with the state of every file, which has 5 s. It now comes from the worktree list.
- `tests/split-follows-chat-electron.test.ts` drives the built app with three projects and a stand-in terminal: six of its seven tests failed first. The seventh, the cross over a pane, passed before too.
- Electron tests run one at a time on a private X display; what fails there without bubblewrap fails the same without this change.
- Then on Windows 11, installers built locally from the branch (0.2.71, not published), over 0.2.70, with real Claude Code 2.1.358 and Codex 0.180.0 and no prompt sent. Passed: the three Claude terminals came back after each of four installs; Split followed the chat both ways, for a group, with a diff open and through five quick switches; Claude's and Codex's buttons opened in the chat's project; icon and name followed Claude to Codex and back in a narrow pane; rename, close and the changed-file links.
- Found there and fixed, each with a test that failed first: a new terminal had neither the keyboard nor the panel; Codex's folder name was taken for its task; "worktree is not ready" while it was only loading; "1 running" on Terminal with every agent idle.
- The cross that did nothing: opening and closing the menu of shells behind + left a dead spot of about 20 by 60 px under it, over the cross of the pane at the right. The menu was a `<details>` in the title bar, which stays in the page when closed, and Windows went on taking its place for the title bar. Seen twice, gone with the new menu. The test checks that the menu is taken out, not the dead spot itself.
- Seen once, not fixed: right after an install Codex answered `codex resume` with "thread … is closing; retry", and its pane stayed a shell. A Claude terminal in which nothing was asked says "Nothing was saved for this conversation" after a restart; that is meant.
- Not run: a prompt sent with this build, another account.

## Real-app check of 0.2.70 and a fix for narrow panes (#326), 2026-12-28

- Installed on Windows over 0.2.69 (commit d01ec04, checksum matched). Passed with real Codex 0.180.0 and Claude Code 2.1.358: Ctrl+C with a second card waiting; Exit and Run in background told to the bot as closed; Run after Codex and after Claude had closed went on with the old conversation; a prompt answered by Claude; a start with five terminals without "Worktree inventory unavailable" (one start).
- Half passed: with Codex's Ctrl+C menu still open after the work had ended, the bot no longer says the task runs, but says it cannot tell whether it has ended.
- Found: in Split with the right panel open a prompt was not sent. The code was the same in 0.2.69. Three causes: both agents cut off or wrap the lines the app reads; after a pane gets narrower xterm keeps the old text past its right edge on Codex's screen, and the app read that too; "esc to interrupt" and "Waiting for startup" are cut off as well, so an agent at work would have looked free.
- Fixed with tests that failed first, written from what both agents really draw at 80 to 12 columns (90 recorded screens, all read correctly from 15 columns on). Then the built app with a throwaway profile, its terminal bridge replaced by one to the real agents: at 22 columns (Claude) and 17 (Codex) Run resumed the conversation, pasted once, pressed Enter once, and the answer knew the earlier question.
- On Windows 64 tests outside the Electron set fail, the same 64 without the change.
- Not fixed: after a start, the terminal whose conversation moved to another one says "Its conversation could not be found"; a terminal whose Claude has closed loses its name in Terminal's left panel.
- Not run: an installer with this fix.

## Release 0.2.70 (#326), 2026-12-28

- Found while checking the open faults of 0.2.69 against the code and real Codex 0.180.0 on Linux with a fake model server (no account, no quota). Five faults fixed, each with a test that failed first; the card's words were tested in the built app only after the change.
- The same real Codex, driven by the app's own code: with a second card waiting, Ctrl+C made that card say Codex is asking, and nothing was typed into the menu; Exit and Run in background in that menu were told to the bot as closed, not finished; Run then opened `codex resume <id>` and the prompt was answered in the old conversation, also after the task had gone on in the background.
- Measured: `codex resume <id>` with `-c model_reasoning_effort=…` opens read-only ("This conversation is open in another app"); with `-m` alone or no flag it does not. So another model on the card starts a new conversation. Codex prints an id also when nothing was asked, and then cannot resume it: the app looks for the saved session first.
- "Worktree inventory unavailable": the list gave up after 1.5 s of a busy daemon, while reopening terminals wait much longer. That is the likely cause of what was seen on Windows, not proven there.
- "Hook failed" in Codex: shown word for word with a failing hook in Codex's own `config.toml`; the app sets no hooks for Codex. The hooks on the maintainer's computer were not looked at.
- Not run: this build on Windows, a conversation of Claude continued from a card, a prompt that Claude answers.

## Real-app check of 0.2.69 (#321), 2026-12-28

- Installed on Windows over 0.2.68 (commit e767fc6). The case that failed was run again with real Codex 0.180.0: a prompt waited for Codex 4, Codex 4 was closed from its own menu, nothing was sent. The card said "Codex 4 no longer runs Codex. Opens a new Codex terminal in ghost-test, on thu-nhanh." Run opened Codex 5 as GPT-6 Luna low, the answer came back to its card, and the shell of Codex 4 stayed empty.
- Also seen: "Sending to Codex" for a terminal that is open; three Claude terminals and Codex 4 back on their conversations after the update.
- Found: choosing a model on that card folded it before the effort could be chosen. Fixed after 0.2.69 with a test in the real app; not yet run on Windows.
- Not run: another account, a prompt that Claude answers, a lost network, a killed app.

## Real-app check of 0.2.68 and a fix (#321), 2026-12-28

- Installed on Windows over 0.2.67. Passed with real Codex 0.180.0: three Claude terminals and Codex 4 came back, Codex on its conversation and model; the picker opens below near the top of the chat; two prompts one after the other each got their own result, one of them edited on the card; with a prompt waiting, Codex's own "Task is still running" menu stayed untouched and the card said Codex was asking; after Exit in that menu nothing was sent and the shell stayed empty.
- Found, and the reason 0.2.68 is not published: "Send again" after that typed the prompt into PowerShell and pressed Enter. Cause: the card asked what the terminal is now, a shell, not what the prompt was written for. Fixed in the card and once more where text is sent; a test in the real app with a stand-in terminal fails on the old code.
- Not run: another account, a prompt that Claude answers, a lost network, a killed app.

## Real-app check of 0.2.67: choose, then run (#321), 2026-12-28

- Installed on Windows over 0.2.66. Passed with real Codex 0.180.0: GPT-6-Luna at Medium chosen on the card, and Codex's own footer said "GPT-6 Luna medium"; a prompt for Codex 4 while it worked waited and went once when it was done; unsent text in its box was left alone and named on the card; Luna Low offered a new terminal, Luna Medium the open one; after closing the app the edited prompt, the choice and Codex's conversation were there, and Run sent the edited text.
- Claude Code was opened with `--model haiku --effort medium`, asked to trust the folder, and nothing was sent. Nobody has trusted it, so a prompt that Claude answers is not checked.
- Found and fixed: a result did not say which prompt it answers; the picker had room for three models near the top of the chat; "Start a new one" dropped the model.
- Not run: another account, a lost network, a killed app.

## Real-app check of 0.2.66 (#315), 2026-12-28

- Installed on Windows over 0.2.65. Passed: the Sessions tab lists the terminal's Codex sessions and none of the bots'; a session picked there continues its conversation; after closing and starting the app three Claude terminals and that Codex one came back on their own conversations; dialogs are titled Ghost Bot.
- Found: with five agent terminals the last one still gave up as busy at the first start; Try again opened it. It now waits longer (not yet run on Windows).
- Not run: a lost network, a killed app.

## Real-app check of 0.2.65 and fixes (#315), 2026-12-28

- Installed on Windows over 0.2.64 with five agent terminals open. The three Claude ones came back; of the two Codex ones, one said its project was busy and one that its conversation was not found. After Try again the one with a conversation opened empty.
- Cause, confirmed in Settings on that computer: "Account 2" was chosen for Codex. Agents typed into a shell use the usual sign-in, but the list of sessions was read under the added account.
- Open question for the maintainer: whether terminals should use the added account as well. Not changed, since it decides which plan is used.

## Real-app check of 0.2.64 and fixes (#315), 2026-12-27

- Installed on Windows over 0.2.63. Passed with real Codex: a prompt that is itself an order ("Reply OK only") became a card; Open Codex and send opened it, waited through "Waiting for startup", sent once and brought the answer back; right after it the bot did three steps of its own work itself; a second prompt to the open Codex; closing an ended agent without a question.
- Found and fixed: the session an unused Codex pane was reopened on was a bot's. Shown with real Codex 0.180.0 and a fake model server: a bot's file says `originator: ghost-bot`, a terminal's `codex-tui`, and a terminal writes none before the first question. The fix in 0.2.63 rested on a wrong guess.
- Not run: a lost network, a killed app.

## Real-app check of 0.2.63 and fixes (#315), 2026-12-27

- Installed on Windows over 0.2.62; three Claude terminals came back. Passed: the icon changed to Claude while it asked for trust, and back to Codex.
- Found and fixed: "Open Codex and send" pasted the prompt but never pressed Enter, because Codex 0.180.0 draws its box without rules there; the third wording of the bot's instructions still failed in the real chat, so the app now decides for each message.
- The new texts were tried with real Codex on Windows in the form and place the app gives them, in the chat that had failed: own work, a prompt to pass on, own work after it.

## Real-app check of 0.2.62 and fixes (#315), 2026-12-27

- Installed on Windows over 0.2.61. Passed with real plans: the File conflict card for Codex and Claude in one file, with "(finished)" once one ended; Codex's trust question in a pane at full width; after the folder was trusted, a prompt sent from its card ran in Codex and its answer came back to the chat.
- Found and fixed: a bot gave its own work to the terminal right after a prompt was sent there; "Waiting for startup" read as a question; the Codex icon stayed while Claude asked for trust; an unused Codex pane was resumed; an ended agent called still running.
- The new instructions were tried with real Codex on Windows, typed into a message, in the chat where the old ones had failed.
- Not run: a lost network, a killed app.

## Real-app check of 0.2.61 and fixes (#313), 2026-12-27

- Installed on Windows over 0.2.60. Passed with real plans: Changes and Hand off's branch and files with a 120 MB file in the project; Codex's trust question seen in a split pane, nothing pressed; a bot no longer answers it.
- Found and fixed: Claude's edits were recorded only in Codex's runner, which Claude never uses; a bot waited for a pane instead of working; a question's text mixed with old lines after a change of width.
- `tests/claude-file-conflict.test.ts` goes from Claude Code's output through a run to the conflict check. The new instructions were tried with real Codex on Windows, typed into a message, before they were put in.
- Not run: a prompt answered after the folder is trusted, the icon after changing agents, a lost network, a killed app.

## Real-app check of 0.2.60 and fixes (#311), 2026-12-27

- The 0.2.60 draft was installed on Windows over 0.2.59 and used with real Claude, Codex and Antigravity plans in a throwaway project. Data, chats and three terminals came back.
- Passed: four bots answer in a group; steps as one line; first message after launch; the conflict card in under 8 s and steady, View diff, Keep both; search opens at the phrase; Ultra and Persist; version; Shared rules opens on the current project; the prompt card opens Codex and waits while it asks to trust the folder.
- Found and fixed here: a split pane hid Codex's trust question from the app; Hand off still read no Git; a bot sent its own work to the terminal; an old question kept Needs you; small text faults.
- `tests/handoff-daemon.test.ts` runs Hand off against the real service, because the earlier test used an answer the service never gives.
- Not run: a prompt answered after the folder is trusted, the icon after changing agents (both wait for the maintainer to trust the folder), a lost network, a killed app.
- One untracked 126 MB file had turned off Changes, Hand off's file list and conflict cards; a file over 24 MB is now left out alone. Conflicts also count Claude's Edit and Write, and a bot that has just finished. Antigravity's edits and shell commands are still not attributed.

## Release 0.2.60 (#296, #300, #302, #306, #308), 2026-12-27

- Five pull requests merged on one branch: #299, #301, #303, #307, #309. The only conflicts were in `CHANGELOG.md`.
- Typecheck, lint and the unit tests pass on the merged code. In the built app on Linux with sample data: the prompt card before and after a failed open, the chat list, the effort row, Hand off, a search hit on line 96 of a 120-line message, System and Shared rules.
- Codex is recognised from screens captured from the real codex-cli 0.180.0.
- Not run: a prompt answered by the real Claude or Codex after the card opened them on Windows, the terminal icon changing on Windows, an update from an installed 0.2.59, and real data.

## Open an agent and send from chat, the card (#296, handoff 4 D2), 2026-12-26

- On top of `feat/d1-background-steps` (`e96fc63`). The card has the five states; `openAndSend()` now waits a question out, can be cancelled and reuses the terminal it opened. `openAgent()` in `Workspace.tsx` opens it in the chat's project without selecting that project.
- Thirty lines in Codex: the box scrolls, so the whole prompt was never found and Enter never pressed. Seen with real Codex 0.180.0 on Windows at 80x24, 130x40 and panel size (typed, not sent); fixed, with tests from those screens.
- `terminal-open-send` 26 pass; `terminal-link` 14, `terminal-question` 10, `duet-security` 5; lint and `corepack pnpm -r --if-present typecheck` 0.
- Real app on Windows (this build in a test `GhostBot.exe`, throwaway profile, bot on the offline runtime), folder `ghost-test`: a double click on Open Claude and on Open Codex opened one terminal each, both asked to trust the folder, nothing was sent, Trust was not pressed, Cancel left both running.
- Same app with a stand-in `claude` that draws the real screens: question for 9 s, then the prompt went once, 6 s after the answer, as one paste and one Enter. Full access opened nothing by itself. Antigravity and a 2,400-character prompt opened no terminal. Pictures: `design/current/prompt-card-*.png`.
- Not tried: a send answered by the real Claude or Codex (both wait for the maintainer to trust the folder), Linux, a signed-out agent.

## Open an agent and send from chat, background only (#296), 2026-12-26

- Base `22d2b7e`. No button or interface change yet; the card does not call this.
- `terminalContext(…, projectId)` tells the bot how to write an `open: claude|codex|antigravity` card when the project has no terminal. `parsePrompt` reads that line.
- `openAndSend()` refuses before opening when the prompt holds a hidden secret, is too long or names Antigravity. It then opens through a passed-in `open`, waits for the agent's own input line (never a shell prompt) and sends once through `runPrompt`. A question, a missing agent, a failed open or 60 s without the input line sends nothing and puts the reason on the card. A second press while opening does nothing, and an open terminal is used as before.
- `tests/terminal-open-send.test.ts` 8 pass (red before the code); `terminal-link` 14, `terminal-question` 10, `duet-security` 5 pass; lint and `corepack pnpm -r --if-present typecheck` 0. Not tried with a real Claude, Codex or Antigravity.
- Follow-up, same day: the maintainer saw real Codex 0.180.0 on Linux look ready for 0.7 to 1.4 s and then ask to trust the folder. The same happens on Windows in a bare terminal (trust after 0.6 to 3.0 s, hooks review after 3.1 s). Ready must now last 6 s, and Enter needs the input box to hold exactly the prompt, because Codex hides its hint once text is typed. Sending again after a failed start no longer types into the shell left behind.
- `terminal-open-send` 14 pass (8 red before the fix), related tests, lint and typecheck as above. Real CLIs were only opened and typed into: Enter was never pressed, so a full send is still untried.

## Fixes from the real-app check of 0.2.59 (#297), 2026-12-26

- Found by hand on the installed 0.2.59 on Windows with real Claude, Codex and Antigravity plans, in a throwaway project.
- Codex: codex-cli 0.180.0 with a local fake model (no account, no quota) sends `userMessage` and `reasoning` items in a text-only turn, and a command item between two deltas of one message. 0.2.59 turned these into tool events and a paragraph break; the fixed adapter reports only the command and keeps the message whole. New `tests/codex-item-events.test.ts` failed before the fix. An unknown item kind still counts as a tool.
- The same false tool events made the Codex sandbox check count a try that never happened, and kept an empty Codex reply from being seen as empty. Both now look at real steps only.
- Hand off called the bot Git route, which needs a read grant given by hand in the file panel; the electron test granted it first, so it passed. A registered project that is exactly the bot's folder is now read through the project registry.
- File conflicts: a second save during a Git read hid that writer. One failed read removed the card.
- Not run: the fixed build on a real account, and the branch label and Shared rules default in the running app.

## Release 0.2.59 (#259), 2026-12-26

- `main` at a4be758 (before the version change): Linux CI, CodeQL, the Windows installer and installed-app check, and the Fedora package check passed.
- The release checks no longer name one version. `scripts/stage-release.py`, `verify-installed-upgrade.mjs` and `verify-windows-app.ps1` read it from `apps/desktop/package.json`, and the staging script reads the required screenshots from `ci.yml`. The upgrade check still starts from an exact synthetic 0.2.57 database.
- Not run: an update from an installed 0.2.58, real data, and real provider accounts. There is no database change between 0.2.58 and 0.2.59.

## Branch label after a switch (#273), 2026-12-26

- Branch `fix/273-branch-label-refresh`: `tests/project-refresh.test.ts` adds a case for the 10 s worktree re-read (only while shown, one read at a time, a failed read skipped, only a change reported). Passes on Windows; lint and typecheck clean.
- Not run: the app itself with `git switch` in an embedded terminal.

## Push preview count (#267), 2026-12-26

- Branch `fix/267-push-outgoing-count`: a branch the remote lacks lists only the commits its default branch lacks (the tip from the same `ls-remote`); a tip missing locally omits the list. New `tests/project-git-push-outgoing.test.ts` (real Git, runs on Windows) failed before the change and passes; the Linux-only `project-git-push.test.ts` now expects 1 commit, not 2, and runs on CI only. No UI change, no account.

## 2026-12-26: cumulative A1+A2+A3 integration (#259, #262)

- Accepted A1+A2 baseline main a8e500ba; standalone A3 ca954d53 passed Linux (626/640 root tests with 14 pre-existing environment-gated skips, 93 workspace tests) and Windows installed smoke, four actual manifest-bound light/dark viewport images, exact ordinary group/private click and dismissal. These are previous-head results, not cumulative acceptance.
- Reconciled shared session visibility and native cancellation, Main/preload IPC and search/summary navigation. Monotonic navigation tickets invalidate deferred results; serialized active session writes prevent older search/summary changing selection after newer navigation. Summary is hidden while search is active. Exact group run/discussion summary targets remount the team with the selected view; private tasks and archived search stay distinct.
- Local offline focused 27/27 pass (including 50k migration, prior-day SQLite and queued/deferred navigation). The pinned pnpm binary/cache disappeared after machine maintenance; copied existing dependencies from identical accepted A2 lockfile for local checks, no new dependencies. Fresh exact hosted frozen install, complete gates and normal-user regression remain required. Local renderer bundle and Main/daemon compilation succeeded on the intermediate reconciliation; native PTY header retrieval is blocked by DNS in the cloud, so do not mark the full build green locally.

## 2026-12-26: local chat search, backend foundation (#261)

- Additive migration 18 builds local chat text projection and FTS5 when available, with bounded literal/prefix search and indexless fallback, Vietnamese diacritics/đ folding, deletion and visibility reconciliation. Archived personal and group records retain navigable IDs. No provider/model calls. The A2 handoff is wired to local IPC, sidebar results, read-only archived transcripts and active group discussion/reply anchors. The 50k migration fixture is not a substitute for running the packaged app.
- Initial independent fixture upgrade from copied 0.2.57/17 with 50,000 historical messages retained all 50,000; 20 queries p50 1 ms/p95 5 ms, session deletion removed its hit. The follow-up reviewer/chaos fix updates visibility and fallback cancellation/SQL query plan; on that local candidate 9 focused + 9 adjacent tests pass, with rare indexless hit at 114 ms in the 50k in-memory fixture.
- New private socket-only route rejects TCP, validates bounded query and cancels fallback on disconnect. Positive Unix-socket integration test cannot bind here (EPERM); TCP negative check passed. Exact-head CI, real app flow and screenshots remain required before merge; no UI acceptance claimed.

## 2026-12-26: A1 file conflict (#260)

- Group follow-up: a migrated temporary SQLite fixture and two concurrent offline Codex test doubles wrote one file through the real run orchestrator. The wrong group could not Stop either; the chosen child was cancelled while the other stayed running. This is daemon-level coverage, not a visual group acceptance.
- Wired Handoff 3: polling for active chats, project-scoped read-only UI, explicit single-run Stop, diff pane and Files in use. Built-app fixture uses isolated data and a local executable emulating two writers. Desktop acceptance and screenshots not yet verified.

- Read-only, bounded project conflict calculation: successful structured Codex write events scoped to the registered Git identity, dirty paths and worktree; incomplete observation remains unknown, never a clean result. No inference of ownership from an idle/active terminal or unstructured text. No lock, stop or automatic write actions added.
- Initial implementation was independently reviewed; follow-up scope/identity and incomplete-snapshot regression added. The worker's final local focused suite and metadata replacement fixture passed; see [file conflict details](FILE_CONFLICTS.md).
- Cloud Git containment and Unix socket startup failed on this platform (existing baseline sandbox failure/EPERM). Exact-head hosted test, separate review, built app user flow and screenshots still required; no claim of two visible chat warnings or Stop delivery. Handoff 3 supplies the visual design.

## 2026-12-26: daily summary card (#262), implementation checkpoint

- The first personal chat can show the previous local day. Activity is computed from stored data, with no model or schedule. Personal, group discussion and validated private task rows have distinct navigation paths. Continue on personal chats appends an unsent draft. Switching the local time zone invalidates the window on focus, even when the date text stays the same.
- Added typed Electron IPC, preload bindings and a production Electron test with a mock profile. The test requests light/dark views at 1440×900 and 960×640, checks the active session and unsent draft, and reopens the app to verify dismissal. A test definition is not a screenshot or a completed gate. Installed app interaction, screenshot evidence and regression remain unverified.

## 2026-12-26: daily summary, local backend only (#262)

- Scope: local previous calendar day, recent runs, approved/recorded relative file changes and pending approvals/private tasks; dismiss by the local display day. No model or provider call. Bounded projection, deterministic pending-work priority, private linked-session classification, malformed old metadata handled fail closed; no database migration.
- Added a daemon Main-socket-only read/dismiss route. No renderer bridge, card, navigation UI or new design: the design handoff is outstanding, so the feature is not complete.
- Checked by the independent tester on the initial backend: 13 focused/neighboring tests, 7 timezone probes (including DST and international date line). The follow-up hardening and route are a newer head; CI/review must check that exact head.
- Local positive Unix-socket test cannot start in the cloud (EPERM, including an approved retry). TCP negative test passes. Actual built-app interaction/screenshots and full regression have not been verified; do not merge until the required gates pass.

## Prompt stalls (#251), 2026-12-25

- Branch `fix/251-prompt-stall`: new tests codex-will-retry, codex-version-generation, send-without-waiting, reconnect-notice, delta-batching, crash-unlock, silence-limit, no-silent-end, antigravity-slow-start, plus cases in claude-plan-cli. Fake-CLI cases with shebang scripts run on Linux CI only.
- Windows, dev build on a throwaway profile with mock `claude.exe`, `agy.exe`, `codex.exe` (no real account): 11 cases passed — plain replies from all three; Claude API retries and Codex reconnects shown then cleared; empty replies and crashes of each give a reason and Retry; agy that quits before the session is opened again with one prompt; agy that quits after the prompt shows its stderr and is not resent. Killing the daemon mid-reply and reopening: the chat was not locked and replied.
- Lint and typecheck clean. Tests that fail on Windows on main (codex-adapter 2, claude-plan-cli 5, antigravity-acp 1, phase-2d, phase-2e, alpha2f, phase-2c) fail the same on the branch.

## 2026-12-25: Check Codex from the app (#255, branch fix/codex-verify-in-app)

An installed build had no way to allow a Codex version on Windows (only `pnpm verify:codex` in the source folder), and the picker called that state "not installed". Added `RuntimeRegistry.verifyCodex()` behind `POST /runtime/verify-codex` (IPC `ghost:runtime:verify-codex`), the same five probes, recorded only when all pass and only with a ChatGPT sign-in; "Check Codex" in the model picker and Settings, state "Not checked". Checked: typecheck, eslint on changed files, `tests/codex-verified-versions.test.ts` (new: pass records, leaking sandbox and no sign-in do not) and `tests/minor-fixes.test.ts`, 14/14; 30 related non-window test files show the same 13 failures as `main`, none new. Not checked: a live run against a real Codex 0.180 and the real window.

## 2026-12-25: terminals in the right panel (#252, branch feat/252-terminal-panel)

- Handoff 2, parts 4 and 1. Overview lists every terminal of every project (Needs you, Working, Idle with their times; six at most, "Show N more"), or New terminal when there are none. In Chat a picked terminal is the running pane itself, moved into the panel (480 wide, kept apart from 340) and typed into; × gives it back. Split shows the shown terminal's folder, branch, "No uncommitted changes" and the other terminals, and picking one moves the centre. A pane says when it is starting, could not start or ended.
- Checked on Windows 11: typecheck, lint, `tests/panel-cells.test.ts` (6, two new) and `tests/design-system.test.ts`. The dev build was opened on a throwaway profile: Overview shows Terminals and New terminal.
- Not checked: typing in a terminal moved into the panel, in the real app. Embedded terminals need the packaged app, and the packaged app shares its profile and lock with the installed one, so it was not run beside it. The Electron window tests were not run.

## 2026-12-25: Terminal's left panel, one line per item (#252, branch feat/252-terminal-left-panel)

- Handoff 2, part 3. Project 32, branch 28, terminal 32. A project lists main, where the person stands and branches with terminals; the count cells, "N more worktrees" and Running terminals are gone. The main branch opens the worktree picker (300 wide: search, Has terminals, Nothing open, folder at the foot, New worktree; Open and, for worktrees opened as projects, a bin on hover). A terminal line is its task with a state icon; × on hover closes it, asking first while it runs.
- Checked on Windows 11: typecheck, lint, `tests/panel-rows.test.ts` (3, two new) and `tests/design-system.test.ts`. Dev build on a throwaway profile with a repo of four worktrees: the left panel and the open picker match the handoff.
- Not checked: terminal lines, their states and × (embedded terminals need the packaged app, which shares its profile and lock with the installed one); the Electron window tests.

## 2026-12-25: tabs in the panes (#252, branch feat/252-tabs)

- Handoff 2, part 2. The title bar no longer holds Terminal and file tabs. Files open in their own pane beside the terminals, one 32px tab each (× always, unsaved dot, middle-click). A terminal's 32px caption is its tab (× always, middle-click, asks while running). A file that is not text shows "is not a text file" with Show in folder (new `files:reveal`, path checked inside the registered folder) and Close tab. File names in chat replies are links only when the project lists the file.
- Checked: desktop and Electron typecheck, eslint on the changed files, `tests/design-system.test.ts`. The Electron tests that used the old tab row were pointed at the new names but not run (they open windows).
- Not done from the handoff: several tabs inside one terminal pane, dragging a file tab to split or move, and resizing the file pane (it takes half the centre).

## 2026-12-25: reads survive a change of trust (#247, branch fix/247-reads-survive-trust-change)

- The first Windows package check of 0.2.56 stopped with "Project operation is no longer current": worktrees were read while the project's terminal permission was being granted. The race is older than 0.2.56. Reading worktrees, status and the GitHub address now starts again, up to three times, when the project's trust changed meanwhile; anything that writes or gives authority is still refused.
- Checked: a new test in `tests/v22-project-registry.test.ts` that failed before the change.

## 2026-12-25: discussions, pull requests and the drawings compared, version 0.2.56 (#238, branch feat/238-discussions)

- 0.2.55 was merged (PR #237) and released before this.
- A group can have several discussions. Migration 17 adds `discussion_id` to `team_discussion_turns`; empty means the first discussion, which holds every older message. One reply runs at a time in each discussion, and a private task's summary goes to the discussion it was given in.
- Overview lists up to eight open pull requests of the project's github.com `origin`. The daemon asks `api.github.com` with the token of `gh`, which never leaves it; the window gets numbers and titles, and the address opened is built in the main process. No sign-in, no GitHub origin or no network shows nothing. Push was not changed.
- The drawings were rendered and put beside the running app. Left on purpose: provider permission names, the terminal consent note, "This cannot be undone." when deleting a bot, Everyone in the @ list, the unit beside a limit, CLI setup on its own line in Accounts. The MCP page was left for the maintainer; the state dot and row sizes it shares with the other pages did change.
- Tests added: old messages kept by migration 17; two discussions replying at once, Stop ending only its own, a second message refused while one runs; drafts kept for each; 27 discussions with long names at 960x640, by keyboard; pull requests with a stand-in for GitHub (addresses, titles with control characters, too many, errors, the kept list) and in the app.
- Fixed on the way: the bell's dot was on for anything running and off for a signed-out provider.
- Found by CI on a slow machine, and already in 0.2.55: the window gave up on a bot's browser after 5 s, while starting it may take several times that; the browser could then be open with no Stop shown. The browser's requests now wait up to 60 s, and the list is read again after an error. With the processor held to 60% of one core `tests/bot-browser-electron.test.ts` failed before the change and passes after it.
- Checked on Fedora 45 (offline runtime, private displays): lint, typecheck, build; 411 tests without a window (5 skipped); 161 Electron tests in three groups (3 skipped) and the 5 of the terminal menu; `scripts/verify-phase-2e-acceptance.mjs` with no console errors. Chat, Split and Terminal at 1440x900 and 960x640, dark and light, with narrow and wide panels: nothing outside the window, every button named and at least 24px. The pull request reader was run once against GitHub with the real `gh` sign-in.
- Not checked: real Claude, Codex and Antigravity replies in two discussions, Windows by hand, a screen reader.

## 2026-12-25: the new layout, version 0.2.55 (#236, branch feat/236-ui-handoff)

- Every screen of the UI handoff is built except the parts it leaves as they are, "New discussion" and pull requests (see [known issues](KNOWN_ISSUES.md)). [The design](DESIGN_SYSTEM.md) and its pictures describe the result.
- Removed from the right panel: the preview of the last artifact (the approval card in the chat opens the diff or command), Bot activity, saved memory (Settings), the model line (message box). The viewer window for a bot's browser is now the Browser tab.
- Fixed on the way: a settings change of one field reset the other fields of its group (`packages/shared-types/ipc.ts`); a wide right panel left the window in Split; the bell and the panel worded a terminal's question differently; white letters on some project icons were under 4.5:1.
- Security: Auto, Skip permissions, removing a project and removing a worktree are asked in a window of the main process with no script. `liveModelDrivenEnabled` is still false; a bot's browser still needs the tick for each session and a press for each action, and Stop is in the status bar in every mode. The daemon was not changed.
- Checked on Fedora 45 (offline runtime, private displays): lint, typecheck, build; 410 tests without a window; the Electron tests in three groups, and the five that need a real pointer on Xwayland; `scripts/verify-phase-2e-acceptance.mjs`. In the app at 1440x900 and 960x640, with the side panels at 180/240, 240/340 and 380/800, dark and light, in Chat, Split and Terminal: nothing outside the window, every button has a name and is at least 24px, text at 4.5:1. Tab alone reaches everything in Chat with a visible focus; nothing moves with reduced motion.
- Not checked: real Claude, Codex and Antigravity accounts, a real MCP connection, the installed Windows app beyond what CI does, a screen reader. `scripts/verify-cu5-computer-use-desktop.mjs` and other old scripts that no command uses still look for the old labels.

## 2026-12-25: version 0.2.54 (branch chore/release-0.2.54)

- 0.2.53 plus #233 (the RPM updates itself; the downloaded installer is deleted). The release attaches `latest-linux.yml` beside the RPM.

## 2026-12-25: the RPM updates itself (#233, branch feat/233-rpm-self-update)

- Update on Fedora downloaded nothing: only the installed Windows app installed updates, everything else opened the release page. The release RPM now carries `resources/package-type` (`rpm`) and `resources/app-update.yml`, and `scripts/build-rpm.mjs` writes `latest-linux.yml` beside it, so `electron-updater` installs the RPM through `pkexec dnf`. CI uploads `latest-linux.yml` and checks both files in the installed RPM.
- The update check offers the `.rpm` on Linux and keeps the release page for when it cannot install (no RPM install, no `latest-linux.yml`, failure).
- The downloaded installer stayed in the updater's `pending` folder on both systems. It is removed at the next start. On Windows that folder is `%LOCALAPPDATA%\@ghost-botdesktop-updater`, read from the 0.2.53 installer's `app-update.yml`.
- Checked: typecheck, lint, `tests/desktop-update-check.test.ts`, `tests/rpm-requires.test.ts`; `pnpm package:rpm` built 0.2.53 with both files (0644) and a `latest-linux.yml` whose sha512 and size match the RPM.
- Not checked: an update from one installed RPM to the next (needs a release with `latest-linux.yml` and the administrator password), the Windows clean-up on a real install.

## 2026-12-25: version 0.2.53 (branch chore/release-0.2.53)

- 0.2.52 was never released, but test builds with that number are installed, and the app offers only a higher one. So the same code goes out as 0.2.53, and the changelog section moved with it. The RPM takes its version from `apps/desktop/package.json`.

## 2026-12-25: folders without Git, after trying #229 and #230 together (branch fix/0.2.52-non-git-and-permission-names)

- #229 and #230 were run together in the app and do what they say. Found next to them and fixed here:
  - A pane saved without a worktree was still refused once `git init` had been run in its folder (and one saved with a worktree once `.git` was gone). `reopenPane` now asks for the folder's worktree as it is instead of using the saved one.
  - Coming back to the app after a `git init`, it could say "No projects registered": the list left out a project whose trust another request was invalidating. It is read again now.
  - From another project the notice about terminals that did not reopen could not be cleared. It has "Show the one in <project>".
  - After a `git init` the running terminals vanished from the project list; it matched them by worktree. After `.git` was removed, Files kept its change marks.
  - "Add repository folder" with the same folder chosen again did nothing and said nothing.
  - Editor: a Bypass bot switched to Codex while Codex is not connected kept Full Access, which Codex never offers; and Bypass left the list as soon as another mode was picked.
  - Antigravity's messages said "Workspace Auto" and "Read Only"; its menu says "Accept edits" and "Read only". `scripts/verify-subscription-routes-desktop.mjs` looks for the new names, not run.
- Checked: typecheck, lint, unit tests, `tests/reopen-panes-electron.test.ts` (new); in the running app with stand-in `claude` and `codex` commands: restart with panes of a plain and a Git project, `git init` and removing `.git` in between, chat, group, Files, Git tab, Split, moving the folder and reconnecting; the editor with Claude, Antigravity and Codex answering by hand, Codex also as not connected.
- Not checked: Windows by hand, the real CLIs and accounts.

## 2026-12-25: permission names in the bot editor (#227, branch fix/227-bot-editor-permission-names)

- The Create/Edit bot dialog listed fixed names (Read Only, Ask Approval, Workspace Auto, Auto) and showed modes the provider lacks as "(Unavailable)". It now uses `PERMISSION_ORDER` and `permissionName(mode, runtimeId)`, like the chat menu: each provider's own names, and only the modes it offers. Read only stays; Bypass still shows only for a bot that already has it.
- Checked: typecheck, lint, `tests/bot-delete-confirm.test.ts` and `tests/design-system.test.ts`.
- Not checked: the dialog in the running app; `scripts/verify-subscription-routes-desktop.mjs` still looks for the old names in the chat menu and was not run.

## 2026-12-25: reopening panes of a folder without Git (#228, branch fix/228-reopen-pane-without-worktree)

- "Try all again" looked dead: the stuck pane was a Claude pane of a project folder that is not a Git repository, saved with `worktreeId: null`, and `reopenPane` refused every pane without a worktree, so each retry failed the same way and the banner came straight back. It now reopens such panes with `worktreeId: null`, as the schema expects.
- Checked: typecheck, lint, `tests/agent-panes.test.ts`; the stuck pane was read from the saved data of the installed build.
- Not checked: a reopen in the running app; there is no test for `reopenPane`. The banner still counts panes of every project without naming the project.

## 2026-12-25: second full pass over the 0.2.52 fixes (branch fix/0.2.51-retest-bugs)

- The whole app again on the fixed build, not only the listed findings. Old findings: none came back, except that the arrow keys did not reach the menu of a bot under Conversations (those bots are a list themselves).
- New, all fixed: words shown twice when a message joined a running reply (the stored text was ahead of the events still to be read); Git, file and folder clicks refused while a panel was loading; a half-written diff note staying behind when its file was staged; a group's draft, queue and goal lost on opening another chat; run limits saved as something else or refused with a raw message; plan steps made in the same millisecond listed in random order; letters typed right after picking an @ name; inner words in a stopped step; a denied action failing the run with an internal error (offline preview only); a bot's line in the sidebar going blank while it writes; the tabs of a 960 px Split hiding the open file.
- Also fixed: the project list failing as busy, and the RPM, whose spec had stayed at 0.2.49 while the script looked for the new version's file. Both now read `apps/desktop/package.json`; build it in CI with target `packages`, which no push does by itself.
- Checked: typecheck, lint, unit tests, the Electron tests; in the running app with the offline mock and, for steps, approvals, joining, queueing, Stop and groups, a stand-in Claude Code (`~/.local/bin/claude` speaking stream-json). `diff-notes-electron` failed in about one of three runs before the busy fix and passed 12 of 12 after it.
- Not checked: Windows by hand (CI installs and drives the installer), real accounts, real `agy` output, typing with Unikey.

## 2026-12-25: fixes from retesting 0.2.51 (branch fix/0.2.51-retest-bugs)

- 36 findings of the 0.2.51 retest: one severe (Close idle closed terminals with a command running), the medium and small ones, and the parts of 13 older findings that were still open. The type-to-jump list of the bot editor is left out: it exists only on `fix/bot-editor` (#218). The Electron test fixes of #225 are merged into this branch, so that CI can check it.
- Found on the way: the Details panel kept a project's old folder after Reconnect; a held arrow key on a panel's edge counted from an old width; a queued message sent while it was being edited lost the new text; a private task waiting for approval was missing from the header's count; the discovery test hung because nobody answered the read access box, so CI never reached the files after it.
- Checked: typecheck, lint, the unit tests (the 17 that fail in the Linux sandbox used fail there on 0.2.51 too: no Chrome, keyring, real bubblewrap or KaTeX), and the Electron tests of the areas changed. In the running app (offline mock, Linux, shells and CLIs replaced by stand-ins): each fix by its own steps, dark theme, 1440 and 960 px windows.
- Not checked: Windows, real accounts, the field names of a real `agy` step's output, typing with Unikey, light theme by eye.

## 2026-12-24: notes on diff lines (#219, branch feat/219-diff-notes)

- `diffRows` counts each hunk against its `@@` header, so a removed `-- comment` and an added `++ x` line are lines of the hunk, not file headers. Notes are kept per project and worktree in memory only (`state/diffNotes.ts`, at most 50, 2,000 characters each). `placeNote` keeps a note where its code still matches, moves it to the only other match, else marks it Outdated. `formatNotes` masks keys with `maskSecrets`, turns ``` into ''', and cuts quotes to 40 lines and 2,000 characters. The draft goes through a new `draft` workspace request; App refuses a group or task chat, a draft that is a slash command, and a result over 30,000 characters, and then keeps the notes.
- Checked: typecheck, lint, the design-system test, the unit tests for diff rows, note placement, the message and `appendDraft`. In the dev build on a disposable profile with a sample repo: the `-- comment` line and its numbers; notes by mouse (+, drag stops at the hunk edge, Shift) and by keyboard only; Esc asks first and never closes the diff; notes kept across files, the Files tab and staging; a changed file marks the right note Outdated; Add to chat keeps the draft, adds the notes after it, switches to Split, puts the cursor at its end, starts no run and leaves `git status` unchanged; the key is masked; a group chat turns the button off with the reason; Vietnamese text; Ctrl+Enter during an input-method composition does not save; dark, light and a 900px window by screenshot.
- Also checked: `tests/diff-notes-electron.test.ts` (3 cases, including a task chat) passed on Windows through a launcher that puts the profile in the test folder, not the developer's. A real CRLF file (autocrlf off, `\r` in `git diff`): the note sits on its line, follows it when two lines are added above, and the draft has no `\r`. The accessibility tree reads each line as a button such as "Added line 2: int x = 10;", not the CSS numbers.
- Not checked: typing with Unikey. It runs on this machine, but Windows would not let a script bring the dev window to the front, so no real keys were sent; only a composition sent through the DevTools protocol was tried. A real screen reader.

## 2026-12-24: unified shell test (branch ui/unified-shell)

- From the maintainer's mockup (`ai_studio_code.html`): darker surfaces and hairline borders, the Chat / Split / Terminal switch centred in a 42-high title bar, one 26-high status bar for every mode (plan limits, running terminals, Terminal's branch and trust), Split with chat and terminals side by side, flat right-panel sections, and one model picker in the composer with an effort gauge.
- Not taken from the mockup: its model names, effort levels and quota numbers. The picker lists what each provider reports, so a model shows exactly its own levels. Its permission names (Ask, Plan, Auto-edit, Full auto), Ultracode and Ultra switches, the breadcrumb, Delegate / Round-robin / Broadcast and "Ask agent" were left out: they need behaviour the app does not have, or would rename modes enforced at execution.
- Checked: typecheck, lint, the design-system test, and the tests that open no window (no new failures against `main`: 86 fail on Windows on both). The dev build was opened on a disposable profile with real CLIs: model picker with Codex (two models, five levels), Split, Terminal, status bar with real Claude, Antigravity and ChatGPT limits.
- Not checked: light theme by eye, a project with running terminals in Split, group chat, the window tests.

## 2026-12-24: one baseline — `main` is the installed app

- Local `main` was 0.2.48 while the installed app was 0.2.49 test-2 (`fc858e1`, branch `try/0.2.49-test`). Agents started from `main` and from old worktrees, so they kept undoing newer work, such as putting the Terminal view's terminals back in a vertical list. `fc858e1` was merged into `main`; `git diff fc858e1 main` is empty.
- All 28 extra worktrees and the old local branches were removed. Only `main` and `fix/claude-task-notice` (not merged yet) are left. Every branch was saved first in a Git bundle and each worktree's unsaved changes in a patch, outside the repository. Remote branches on GitHub were left as they are; they are history, not a base.
- `AGENTS.md` now says the baseline is local `main`, and `NEXT_STEPS.md` was rewritten against it.

## 2026-12-23: archived chats and deleting for good (branch ui/chat-panel-fold)

- `deleteSession` and `deleteArchivedSessions` in `sessions/repository.ts` delete in one transaction, children first, with foreign keys on: run_events, terminal_commands, cu_sessions (its approvals and ledger follow), approvals (mcp_approval_bindings follow), runs, then the session with its messages. The id also leaves `ui.activeSessionByBot.v1`, `ui.sessionReadAt.v1` and the list of runs that did not stop.
- Kept on purpose: usage_records, so totals stay right, and audit_logs, which gets one `session.delete` line with the id and no text. Saved memories stay too. scheduler_tasks and the group and routine links are never touched, because their chats are refused (409 SESSION_LINKED). A test lists every foreign key to sessions, runs and approvals and fails when a migration adds one.
- Checked on Windows in a packaged copy with its own profile and a stand-in Claude: New five times, search, archive, Undo with its draft, View archived, Restore with messages, Esc and focus in the dialog, delete the open chat, a running one (refused), all archived, the last one, by keyboard only, after a restart; then the database: no broken keys, no rows without a chat.
- Not checked: the window tests in `tests/`. On Windows they ignore their temporary folder and would open the developer profile. Refusing a routine's chat is tested in the daemon, not on screen.

## 2026-12-23: answering an agent from chat (branch ui/chat-panel-fold)

- `terminalQuestion.ts` reads the box on the pane's screen and gives up unless every part is certain. `answerPane` moves the mark with the arrow keys and presses Enter only when the same question shows the chosen option marked. `answerIn` is the one place that decides who answers; a full-auto mode would go there.
- Checked with the real Claude Code 2.1.357 on Windows against a local stand-in server, so without quota: trust, command, file, fetch, questions with several steps; Yes and No pressed in the chat of a packaged copy. Its screens are the test fixture. The resume box needs a subscription, so its text comes from a saved pane and answering it is only simulated.
- Not checked: other Claude Code versions, Linux, the window tests. Codex and Antigravity boxes only offer Open terminal. Group chats do not show the card.

## 2026-12-23: steady In progress card, terminal card, linked files (branch ui/chat-panel-fold)

- In progress keeps one height; terminal prompt cards have space above their buttons and a preview without tips, empty prompts, rules and the mode line; linked media, notebooks and CSV files show under the reply. The main process reads them, only for a registered project, checks the real path before and after opening, and reads one file at a time so the registry stays free.
- Checked on Windows in a packaged copy with its own profile: the card is 65px idle, running and with ten tasks; a real PowerShell pane with the noise lines; all six file types played or shown, a damaged sound, a missing file, a file outside the project, and a notebook with scripts and a terminal prompt in it, none of which ran.
- Not checked: links through file symlinks (this Windows account may not make them; folder junctions are), Linux, files over 64 MB, the window tests. Files attached to a message are not shown: the app keeps only their name and size.

## 2026-12-23: folding cards beside the chat (branch ui/chat-panel-fold)

- The project, Terminals, Bot activity and Plan usage cards share `PanelFold.tsx` with the group panel and remember their state. The project card is one line when closed, with a small button; terminals are one line each, without output.
- Checked on Windows in a packaged copy with its own profile and real PowerShell panes: long task names, 240px width, keyboard, light theme, state after changing chat and after a restart, the button does not fold the card, the group panel looks the same. Not checked: `chat-conversation-context` and `chat-terminal-link-electron`, which open windows; the first was changed to open the project card.

## 2026-12-23: replies flow in steadily (branch fix/steady-replies)

- From the maintainer's patch: text that arrives in blocks is shown at a steady pace, and a reply agy sends only with its result is no longer lost. Added: Reduce motion in Settings is honoured, the pace does not restart with every new piece, groups show each member's text while it is written, and a group no longer pulls a reader who scrolled up to the end.
- Checked on Windows in a packaged copy with a stand-in Claude sending blocks of 675 characters: at most 27 characters per frame in a bot chat and a group, the end stays in view, reading higher up is not interrupted, Reduce motion shows blocks at once. Window-free tests have no new failures. Not checked: two rounds in a group on screen, a long real reply in the app.

## 2026-12-23: one design source (branch docs/one-design-source)

- Old interface work kept coming back: the main checkout was 50 commits behind, the rules sent agents to a 139 KB log with every old redesign and to old screenshots, and the design document had outdated sizes. Now `docs/DESIGN_SYSTEM.md` describes the current screens, `design/current/` has their pictures, and AGENTS.md makes it the only design source, updated in the same commit.
- Removed: `docs/extensions/`, the Phase 2 report, `design/reviews/`, log entries for 0.2.42 and older, and the finished v0.1 plan. All are in tag v0.2.48. Also 28 CSS declarations that a later identical selector always overrode, 6 unused classes and an unused token.
- Checked on Windows: computed styles of every element on six screens are the same before and after (Terminal without a project); window-free tests have no new failures; two design checks that never passed on Windows now do. Not checked: Terminal styles with a project open.

## 2026-12-23: bots that could not be stopped (branch fix/stuck-runs)

- Cause (Linux): Stop sent SIGTERM once to the CLI and waited for its output to close. A program or child command that ignored it kept the turn and Antigravity's single slot. Now the process group is ended, then forced after 2 seconds. Windows already ended the whole tree.
- Tool steps settle when the run ends (daemon and saved stats), the cancel timeout has its own text, failed replies keep their reason, a running reply shows its step and time, queued messages have "Stop and send".
- Checked on Windows: typecheck, lint, window-free tests with no new failures, and a packaged copy with its own profile and a stand-in Claude (Stop, Stop and send, failed turn, unfinished step, restart). Not checked: real Claude and Antigravity, the "Waiting for" line with two real Antigravity bots, the packaged app on Linux.

## 2026-12-23: bot chat layout (branch ui/048-chat)

- One left edge for replies, steps and cards; tinted user bubbles; copy and save under each message; a long terminal prompt opens in the page instead of scrolling inside a box; Auto and Bypass are shown in the warning colour; text size and column width in the composer menu.
- Checked: typecheck, lint, chat and terminal-link tests, headless Chrome with sample data (dark, light, 520px, empty, streaming, approval). Edges differ by at most 1px. Not checked: the Electron window. `chat-conversation-context` timed out after 50 s in its Electron window; not compared with the base.
## 2026-12-23 — agent terminals come back after an update (branch fix/048-resume)

Root cause: on restart no saved terminal was live, so the layout was pruned to nothing; panes reopened only for the worktree being viewed; agents typed or switched with /resume by hand were never recorded; a failed resume silently started an empty conversation.

Also fixed: panes reopened before the Terminal view was first shown were squeezed to their minimum size and lost their first lines; a forced quit within seconds of opening a pane lost it (storage is now flushed on each change).

Now: the layout keeps each saved pane's place, every worktree's panes reopen one at a time, the running Claude conversation of each shell is recorded from ~/.claude/sessions, and a pane that cannot reopen says why with Try again / Start a new one / Remove.

Checked: tests/agent-panes.test.ts; unpacked Windows build with a temporary profile and a stand-in claude, force-killed and reopened (5 agents, 2 worktrees). Not checked: the real Claude, Codex and Antigravity CLIs; an installer update; hand-typed agents on Linux.

## Duet test findings on 0.2.46 (2026-12-23)

Branch `fix/duet-0.2.46`. Fixed: M1, M2, M3, M4, M7, M8, M9, M10, M14, M15, M16 and old 5, 13, 14, 25, 32, 34, 35, 39. Behaviour change: text shaped like a key (`sk-`, `ghp_`, `Bearer`, API key assignments) is masked before it reaches a provider. Checked: typecheck, lint, build, window-free tests (same 95 Windows failures as the base; one Codex cancellation test hung once and passed three times alone), and in an unpacked app with a temporary profile: M2, M3, M4, M7, M8, M10, M14, M16 and old 25, 32, 34, 35, 39. Not seen on the app: M1, M9 (automated tests only), old 5, 13, 14. M15 was not reproduced and has no automated test. Old 11 (group bots do not reply) is unimplemented; M5, M6, M11, M12, M13 had no content.
## 2026-12-23: group chat laid out like a bot chat (branch feat/team-chat-ui)

- Discussion and Team run use the bot chat's message, reply and composer styles. A labelled switch replaces the icon that swapped the two views, and the More menu is gone.
- The side panel is made of foldable cards that remember their state. Team run shows only when there is one, and only counts above zero. Member model settings moved into the panel.
- Checked: typecheck, lint, headless Chrome with sample data (dark, light, narrow). Eight team and computer-use tests fail the same with and without this change. Not checked: the Electron window, a live group, the updated verify scripts.

## 2026-12-23 — Group bot report N1–N15 (branch fix/group-bots, base d6321b8)

Implemented, not committed: N1–N12, N14, N15 from the 0.2.46 screenshot report. Typecheck, build and lint pass.
Non-window group/bot/approval tests: 39 of 42 pass; the 3 failures also occur without the change.
Not verified: no window test or visual check.

Live group discussion (maintainer asked for it on 2026-12-23): Codex, Claude plan and Antigravity members reply in text, read-only.
Claude and Antigravity get no folder and so no tools. Codex gets an empty temporary folder; its read-only sandbox can still read
files before the app sees the tool event and stops that reply. Team Run and private task delegation stay gated.
Walkthrough in the built app with a temporary profile: 12 mock steps passed; live runs passed with Claude plan (haiku) and
Antigravity members. Codex was not signed in there and is untested. Fixed from that walkthrough: live Claude/Antigravity members
were all refused (policy needs a folder path), and cancelling a private task could record it as failed.

Later the same day the maintainer asked for full group function, so Team Run and private task delegation now run on Codex,
Claude plan and Antigravity through the normal run path: the bot's own permission, workspace and approvals apply. Old default
team time limits (2 and 5 minutes) are raised to 10 minutes in real mode. Live app checks with Claude plan (haiku): delegation
with approval wrote a file, cancel, Team Run 3/3 steps, member model change, leave and return while running then stop, one
failing member. Codex not tested (not signed in in the temporary profile). Fixed: "@Name" reached the model as a bot id.
Statements above that live Teams stay gated are superseded.

## 0.2.47: in-app update on Windows (2026-12-23)

`electron-updater` downloads and installs on request. Releases must now carry `latest.yml` and the installer `.blockmap` beside the Setup file. Checked: typecheck, lint, update-check test, Windows build, and in the packaged app with a temporary profile that a missing `latest.yml` falls back to the browser link. Not checked: a real download and silent install, which needs a published release newer than the installed one.

## 0.2.47: attachments and a quieter chat (2026-12-23)

Branch `feat/memory-all-runtimes`. Checked: typecheck, lint, window-free tests (same failures as `main`), attachment rule tests, and in an isolated packaged app: folding, hidden terminal context, keyboard toggles, button/drop/paste attach, thumbnail, daemon rejection. Not checked: a real file reaching Codex, Claude or Antigravity, and a live streaming reply.

Branch `fix/images-every-provider`: Codex, Claude and Antigravity accept images in every permission mode. In Auto and Skip permissions, `agy` takes text only, so images are saved to a temporary folder it may read and removed after the reply. Checked with a real image: Antigravity (Gemini Neon) in Auto, Skip permissions and Read only. Not checked: Accept edits, Codex and Claude with a real image, and the app window. The docs now say only these three providers are in scope.

## 0.2.47: references for Claude and Antigravity, short titles (2026-12-23)

Branch `feat/memory-all-runtimes`. Checked: typecheck, lint, window-free tests (same failures as `main` on Windows), title and repository tests. Not checked: a live Claude or Antigravity reply that uses a note, and the new UI in a running app.

## 2026-12-23 · Several accounts per provider

**Implemented.** Settings → Accounts keeps the usual sign-in and up to four added ones for Codex, Claude and Antigravity; one per provider is in use, chosen by hand. There is no automatic switching. Each added account is a folder under `~/.config/ghost-bot/accounts`, signed in with the CLI's own login. Antigravity needs `AGY_CLI_FORCE_FILE_TOKEN_STORAGE`: without it every folder shares one keyring entry.

Checked on Windows 11 with a second ChatGPT (free) and Google (AI Plus) account: the Codex adapter and the Antigravity ACP adapter connect with each; the usual `agy` sign-in is unchanged. Claude: only folder separation is checked, no second account. Not checked: sign-in started from the app window, the Accounts screen itself, a chat reply or terminal on an added account, Linux. No prompt was sent.

## 0.2.46: bug report fixes, local Codex check (2026-12-23)

Fixes for the 0.2.42 bug report, Claude Code `/compact`, the new-version notice, `pnpm verify:codex`, the Codex Windows sandbox, foldable Plan usage, grouped terminal chips and aligned title-bar icons. 0.2.45 was built locally and never released. Still partial or open from the report: images and attachments, per-file commit diff, message-content search, one terminology, console redaction (kept on purpose).

Checked on Windows 11: typecheck and lint; tests that open no window (94 fail as on main, plus the `/compact` test whose fake Claude is a Unix script); the five live Codex 0.180.0 probes; the packaged app with a temporary profile for chat rendering, Plan usage folding and title-bar alignment. Not checked: `/compact` and Codex chat with a real account in the app, grouped chips, the update button against a published release.

## 0.2.47: new version notice (2026-12-23)

State: Implemented. The installed app asks GitHub for releases at start and every 6 hours and shows an `Update x.y.z` button in the title bar; clicking opens the Windows installer download (release page elsewhere) in the system browser. Nothing is downloaded or installed by the app. Unit tests cover version and link choice. The button was not seen in an installed build.

## 0.2.44: mode confirmation, chat links, grouped progress, Windows icon (2026-12-23)

The Auto / Skip permissions confirmation is a Main-owned modal window (`electron/mode-confirm.ts`) instead of the system dialog. A React modal was rejected: the chat page shows untrusted model output and must not be able to answer it. Auto is remembered in `permissions.json` at the maintainer's request; Skip permissions asks each time. A `data:` page cannot signal through `#` links, so the two buttons are links Main stops before they load.

Chat links did nothing because the app window denies every new window. That handler now sends http(s) links to the in-app Browser, and the window's `context-menu` offers the app Browser, the system browser or copying the address.

The Windows executable kept the Electron icon because `signAndEditExecutable` was off. It is on again with `build/icon.ico`, rendered from `build/icon.svg`. Packaging on Windows therefore needs the symlink privilege (Developer Mode or an administrator, as on CI) the first time electron-builder unpacks its tools.

Checked on Windows 11 in the built app with a temporary profile: every confirm and cancel path, Escape and Enter, both themes, the remembered answer and turning it off; left and right click on an injected link to a local server, tab reuse, the four-tab limit and a collapsed panel; the icon read back from the built executables. Grouped "In progress" rows were not seen with a running bot.

## 0.2.43: Windows fixes and plan models (2026-12-23)

Reproduced first on Windows 11. Browser proxy: a client reset during a CONNECT tunnel was an unhandled socket error in Main (regression test in `alpha2e1-workspace-browser.test.ts`). Terminals: `node-pty`'s output worker raised an unhandled `write EPIPE` when a printing shell was closed, which ended the supervisor; Main then never started another.

KaTeX was added because LaTeX needs a real parser. Only its MathML output is used, built as React elements, so there is no HTML injection, stylesheet or font.

Closing a pane no longer waits for the process tree, and the Sessions tab keeps its last list while reading. `@xterm/addon-webgl` (same publisher and version line as the installed xterm) replaces the DOM renderer, which stuttered on a full coloured screen; context loss or no WebGL falls back to DOM. Checks that read HTML rows need the DOM renderer. `--disable-webgl` had no effect on the packaged Windows app (CI failed on it), so the Windows check refuses the `webgl2` context in the page instead. The Linux verify scripts still pass the flag and were not re-run. Lag was not measured.

Model lists come from Claude Code's `initialize` answer and Antigravity's ACP session options. Neither sends a prompt.

## 2026-12-26 A4 (#269)
Reconciled with the exact released v0.2.58 tree. Local fallback extracts a redacted goal; no completion is inferred from claims. Current Git status and both worktree grant identities are refreshed before and after inactive recipient creation. Canonical visible source and recipient checks, shared navigation intent, no auto-send, and a bounded local source backlink prevent stale navigation and private chat disclosure. Failed and uncertain transfer keeps edited fields and prevents duplicate retry. Optional explicit native mock-only summary emits no tools/approvals and never calls a live provider. The genuine Electron fixture covers four main viewports/themes, Empty, Running and Error (23 cumulative required PNGs with earlier features), actual linked Git worktrees, cancel, unsent target draft, reload/backlink, and distinct saved Codex/Claude provider IDs without executing either. Native hosted screenshot and cross-provider draft acceptance remain pending. No A4 merge or release claimed.

## 2026-12-26 A5 (#270; branch candidate)

Reconciled against accepted A4 main eee9898 (source tree 5fd6597); A4 post-merge CI and independent 17-step mock regression passed. A5 red tests reproduced canonical referral mismatch, invalid UTF-8 and missing post-publication verification, then deterministic target chmod race. All eight focused tests passed after conservative exact-reference recognition, strict target metadata and both-file verification. The real Settings fixture exercises both previews, cancellation, stale target/counterpart, scoped drafts, keyboard and seven A5 captures. Native hosted acceptance is pending. Multi-file replacement/create remain blocked rather than claiming conditional cross-file rollback; underlying guarded rename is not an external-writer atomic CAS. No auto-commit/provider call.

## 2026-12-26 A6 (#271)
Reconciled original draft with accepted A4 main eee9898 (A5 not merged). Test-first real SQLite fixture red on missing project revision, then passes three focused tests including exact registered project and generation, private route/late disable rejection at the existing memory insertion transaction, distinct repeated corrections, persistent per-phrase refusal and three consecutive chat refusals, explicit scope sharing and exact Undo. Added production renderer card with search suppression, scope keyboard and editable local text, no inference. Existing explicit Save to memory remains an explicit local note write; an actual duplicate may say Nothing new. Native hosted real mock app acceptance and 30 cumulative PNGs remain pending; no integration or release claim.

## 2026-12-26 A5 approved sequential contract

On 10:17 ICT the owner accepted the independently confirmed per-file alternative. Reconciled with accepted A6 main. Test-first changed both-file fixture failed the old single-file-only guard, then passed: write exactly the selected existing file with one-use preview, retain the other byte-for-byte, require fresh preview and second native confirmation. Native race fixture proves two competing receipts admit at most one write; missing-file creation remains blocked. Stale, metadata, sibling drift and uncertain-outcome tests preserved. No auto-resend, automatic rollback, external-writer CAS claim, Git commit or provider use. Exact hosted Linux/Windows, independent review, 37 cumulative captures and regression gates pending.


## 2026-12-27 Codex version probe transient failures (#304)

A7 integrated exact direct rerun hit an unchanged version-probe fixture (`null` rather than `undefined` with 1 ms deadline), while the PR was green. Exact CI failure category was not logged, so its cause is not asserted. The version probe previously mapped all asynchronous failures except `killed` to missing, including host resource exhaustion and signalled exit. Test-first explicit fake execution errors reproduced the distinction failure; classify temporary resource/time/signal errors as unknown, preserve missing/unexecutable/nonzero semantics and unchanged production deadline. The actual 1 ms timeout test now uses a disposable Node subprocess with a deliberately delayed reply rather than assuming the host Node version query is slow. Local five tests green. No real provider, no permission change, no test skip or timeout increase. Exact hosted gates and independent review pending.
