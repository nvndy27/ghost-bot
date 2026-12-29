# Changelog

## Unreleased

- One bar instead of two. Chat, Split and Terminal stand beside the app's name, and how much of your Claude, Google AI and ChatGPT plans is used beside the window buttons, as a ring and a percent. The bar at the bottom is gone, so the chat is 26 pixels taller. The limits are named one way: 5h and Weekly.

- Computer use on Windows: a bot opens your apps, clicks and types in them while you watch, and stops for you before it sends, deletes, pays, installs or runs a dangerous command. Ctrl Alt G opens its bar; Esc twice stops it. For Claude Sonnet 5.6, GPT-6.1 Terra, GPT-6 Luna and Gemini Helium.

- Call a bot on Windows: press the phone over the chat and talk. It listens and speaks on your computer, in ten voices, and what is said is in the chat. Voices are in Settings, Voice calls: six Vietnamese ones that also say English words, four English ones, each with a sample, and a slider for the speed. The model can be changed on the card, the Computer bar has a phone too, and a call that is over is one row in the chat.

- A file a bot gives you is a card with a small page of the file itself. Open shows it beside the chat as it is meant to be seen: Markdown, tables, notebooks, pictures, sound and video. Several files stand side by side.

- Pictures from the project show in the chat. They used to be a link.

- A page running on your computer gets a card with Open, a list of links becomes rows, and long addresses are shown short.

- Copy is always visible on code and tables, and a table can be saved as CSV.

- A reply that edited code lists the files, with Review changes and, for Claude and Codex, the lines added and removed.

- A PDF, Word, Excel or PowerPoint file opens from its card in the app you use for it.

- What a command printed is a dark screen in a card, with Copy output and Send to terminal. A command that failed stands open in the reply with its exit code, and a long output opens whole beside the chat.

- A command that runs longer than a second has its own card with its time and, for Codex, its last lines as they come.

- When a terminal agent finishes, the chat shows a card, such as "Codex 4 finished", instead of a "Terminal result" line on your side. Terminal output sent with your message can be opened under it.

- Your messages are neutral grey, chat text is one step larger, and a chat with one bot no longer repeats its name over every reply.

- A bot moves only when it has something to say. Ready stands still and blinks; Thinking looks up; Working reads along a line; Needs you hops once and keeps its eyes wide; Done smiles for a moment; Problem sinks. All bots used to float the whole time.

- The list shows Working once a bot writes or uses a tool, and Problem when its reply failed. It used to say Thinking for the first and Ready for the second.

- The eyes follow the mouse in an empty chat, in the bot editor and on the bot you point at in the list.

- The tilt you choose for a bot is kept while it moves. It was lost as long as Animate was on.

## 0.2.72

- The left panel opens and closes from a button at its foot, beside Settings, in Chat, Split and Terminal, as the right panel does. The buttons over the chat and in the title bar are gone.

- Folded, the left panel of Chat stays as a narrow column: search, new, your projects, then the bots and groups of Personal. It used to disappear. A project there opens the bot you used last in it.

- In Terminal, Ctrl+B and Ctrl+K work on Terminal's own left panel. They used to change Chat's, which was not on screen.

## 0.2.71

- Claude Code, Codex and Antigravity can be installed from the app. A button over Collapse panel lists all three, with a yellow dot while one is missing; it stays when all are there, for signing in again, and can be hidden. Install runs its maker's own installer in the background: no terminal opens and Node is not needed. The row says how long it has run and can be stopped; a failure says why and keeps its log. Then Sign in opens the browser.

- On a computer with none of the three, Terminal shows that list in the centre. It used to say nothing about installing.

- An agent installed while the app is open is offered at once. A missing one in the title bar, on a prompt card and in the model picker now opens the same list instead of giving an `npm` command.

- In Split the terminals are always those of the chat's project. Picking a bot or a group of another project used to change only the chat: the terminals, the branch in the status bar and the panel stayed with the project before.

- A new terminal beside a chat opens in the chat's project, from every button, and the button names that project. Pressed right after changing chats it waits for the right project; pressed and left, it does not open. Split no longer opens a shell by itself.

- A terminal of another project can still be shown in Split. A line over it says so, with a button back.

- The panel no longer keeps a terminal of another project beside a chat, in Split or in Chat.

- The icon follows the agent in a narrow pane too. There the command stands on the next row, and Codex kept Claude's icon. A terminal named "Claude Code 5" by the app becomes "Codex 5" when Codex runs in it; a name you gave stays. After a restart such a pane opens the agent that was in it last.

- A terminal has one name everywhere: the one you gave, else its task, else "Claude Code 1". One whose agent has closed no longer loses its name in Terminal's list.

- A terminal just opened is the one the panel shows and the keyboard types in. While its project is still being read, the centre says "Opening shop…" and the buttons already work.

- On Windows, the menu of shells behind + no longer leaves a dead spot over the terminals. After it closed, the close button of the pane under it did nothing.

- On Windows a pinned Ghost Bot and its open window are the same app on the taskbar. They could show as two icons; if they still do, unpin the old one and pin it again.

- The green dot on Terminal no longer says "1 running" for a Codex that waits.

- Codex names its terminal after the folder until it has a task; that is no longer taken for the task.

- Panel: the branch and "No uncommitted changes" show in large repositories too. Changed files have a count, the kind of change, and the name before the folder. Terminals of other projects and pull requests are one row each until opened; a terminal that needs you is always listed. Groups have the list of terminals and its +.

- After a restart, a terminal whose conversation went on in another one is no longer reopened with "Its conversation could not be found".

- A prompt from a card is sent in a narrow terminal too. In Split with the right panel open, Codex and Claude cut off the lines the app reads, so the card said "did not show the prompt in its input box" or "was not ready after 60 seconds" though the agent was waiting. An agent at work is still recognised there, and gets nothing.

No database change since 0.2.59.

## 0.2.70

- Run on a card whose Codex or Claude has closed goes on with its conversation in a new terminal, with the model it had, instead of starting an empty one. Choosing another model still starts a new one. When the conversation is gone, the card says so and sends nothing.

- An agent closed before it was done, or left running in the background, is no longer reported to the bot as finished.

- While one prompt runs in a terminal, a second card for it says that Codex is asking you when it asks, not "Waiting for Codex".

- The menu Codex opens on Ctrl+C ("Task is still running") no longer tells a bot that the task runs when it has ended.

- The list of worktrees waits its turn when many terminals reopen at start, instead of showing "Worktree inventory unavailable".

- Choosing another model on an older card that could not send no longer folds the card.

No database change since 0.2.59.

## 0.2.69 (not published)

- A prompt written for an agent never runs as a command in the shell that agent left. When Codex 4 had closed, "Send again" on its card typed the prompt into PowerShell and pressed Enter. The card now says that Codex 4 no longer runs Codex, and Run opens a new one.

- A card whose terminal is open already says "Sending to Codex" while it checks that terminal, not "Opening Codex".

No database change since 0.2.59.

## 0.2.68 (not published)

- A terminal's result tells the bot which prompt it answers, in the words you sent. A result that came after your next message was taken for that one's, and a prompt you had edited for a mistake.

- For a terminal the bot named, the card says "As in Codex 4" instead of "Codex default".

- The model list opens below the card when there is little room above it.

- A terminal opened with a chosen model keeps it after a restart, also with "Start a new one".

No database change since 0.2.59.

## 0.2.67 (not published)

- A prompt for a terminal: choose provider, model and reasoning effort on the card, then Run. The card says beforehand which terminal it runs in, or that it opens a new one, and which sign-in terminals use.

- A free terminal is used only when it runs what you chose. A terminal at work or asking you something is never typed into: the prompt waits for the one the bot named and goes once, by itself.

- Text you left in an agent's input box is no longer mixed with the prompt. Nothing is sent either when the terminal changed to another agent or conversation while the prompt waited.

- An edited prompt and the choice are kept when you look at another chat or close the app.

- With five or more agent terminals the last one no longer gives up with "Project inspection is busy" at start.

No database change since 0.2.59.

## 0.2.66

- With an account added for Codex or Claude, terminals come back on their own conversation after a restart, and the Sessions tab lists the terminal's sessions. The app looked under the added account, while agents in Ghost Terminal use this computer's usual sign-in.

- Several terminals reopening at once wait for each other instead of failing with "Project inspection is busy".

No database change since 0.2.59.

## 0.2.65 (not published)

- After a restart a Codex terminal is no longer opened on a bot's own chat from the same folder ("No saved session found"). One in which nothing was asked starts a new Codex. Bots' chats are also gone from the Sessions tab.

- Sending to an open Codex works in a narrow pane too, and never picks one that is still working.

No database change since 0.2.59.

## 0.2.64 (not published)

- "Open Codex and send" works on Windows. The prompt was put into Codex's box, but the app did not recognize the box and stopped with "did not show the prompt in its input box".

- Terminal button on: the app looks at each message to see whether it names a terminal or an agent, and tells the bot. 0.2.63 left that to the bot, which still handed over its own work.

No database change since 0.2.59.

## 0.2.63 (not published)

- Terminal button on: a bot keeps its own work also right after it sent a prompt to a terminal, and it passes on "send this prompt to Codex" instead of answering it.

- "Waiting for startup" in Codex is no longer shown as a question, and such a prompt is not reported as finished before Codex has worked on it.

- A terminal's icon follows the agent as soon as you type its command, also while it asks to trust the folder.

- A Codex terminal in which nothing was asked opens a new Codex after a restart, not "No saved session found".

- Closing a terminal whose agent has already left no longer asks whether to stop it.

- Windows: dialogs are titled Ghost Bot.

No database change since 0.2.59.

## 0.2.62 (not published)

- File conflict: files Claude edits in a chat are counted. 0.2.61 said so, but a run never passed them on.

- Terminal button on: a bot does its own work first, also while a terminal waits for you. It writes a prompt card only when you name the terminal.

- The question an agent asks stays readable after the pane changes width.

No database change since 0.2.59.

## 0.2.61 (not published)

- Safety: a prompt from chat is never typed into a pane where an agent is asking something, such as whether to trust the folder. In a narrow pane the question was not seen, and Enter would have answered it. Bots are told not to answer such questions, and to do their own work unless you name the terminal.

- Hand off: the branch and changed files are read for a bot whose folder you never allowed by hand. The fix in 0.2.60 did not reach that case.

- Terminals: a pane back at its prompt no longer says Needs you, and the question an agent asks is shown in the chat and the panel.

- Git: one large file (over 24 MB) no longer turns off Changes, Hand off's file list and conflict cards for the whole project. The file itself is not listed: commit it from a terminal.

- File conflict: files Claude edits count too, not only Codex's. When one bot finishes while the other still writes the same file, the card stays for a minute and says who has finished.

- Chat: a reply you stopped ends with Stopped by you. Search excerpts start at a word.

No database change since 0.2.59.

## 0.2.60 (not published)

- Terminal prompts from chat: when no terminal is open, the card opens Claude or Codex in the bot's project and sends the prompt once, after the agent is ready. While the agent asks something, such as whether to trust the folder, nothing is sent. Antigravity is not supported here yet.

- Chat: the bot's background steps are one grey line between its words, which opens to the list. A reply that stopped without an answer says where it stopped and why, with Continue.

- Codex effort: Persistent stands before Max and Ultra, as in Codex's own menu, and its name fits the row. Ultra is written in purple.

- Terminals: the icon follows the agent that runs in the pane, also after Claude is closed and Codex started there. Back at the shell, it is a plain terminal.

- Chat list: the time no longer shows through the row's buttons, and a long name ends before them.

- Hand off: the goal starts with your latest request, and the locked Mock summary button is gone.

- Chat search: opens at the matching line of a long message, and marks the phrase you typed instead of every similar word.

- Settings: System shows the version. Shared rules has one title.

- Codex version check: a terminated probe or temporary host resource failure keeps a known version instead of reporting the CLI missing. The check timeout is unchanged.

- Groups: Codex bots answer again. The prompt and Codex's thinking were taken for a tool, which ended every reply with "Tried to use a tool". A lost connection Codex repairs itself no longer ends a group reply either.

- Codex: a step that runs while Codex writes no longer cuts a word in two, and the steps list shows only real steps.

- Hand off: the branch and the changed files are read for a bot whose folder is a project you added.

- File conflict: the card stays while both bots keep saving, and View diff tries again while the file is being written.

- Windows: PowerShell commands Codex runs no longer leave a `ModuleAnalysisCache` file in the project.

- The branch in the right panel follows a switch made in a terminal. Shared rules opens on the project you are in, or asks you to choose one.

No database change since 0.2.59.

## 0.2.59

- Hand off (Chat actions): pass a chat to another bot with an editable slip: goal, done, still blocked and the files Git shows as changed. It opens a new conversation with an unsent draft; nothing is sent for you. You fill in the slip yourself: having the bot write it is still off.

- Shared rules (Settings): write project rules once for AGENTS.md and CLAUDE.md. It shows the diff of both, keeps the text you wrote outside its own block, and saves one existing file at a time after you confirm. It does not create a missing file.

- Remember this?: when you make the same correction twice, a card offers to save it to memory. You can edit it, and nothing is saved until you click. It recognizes a limited set of wordings and makes no model call.

- Groups: Ctrl+N starts a new discussion.

- Terminal: the branch beside a project follows a switch made while the app stays in focus.

- Git: the push confirmation for a new branch lists only the commits the remote does not have yet (#267).

- Security: stored project pictures are checked before they are shown, and two slow text patterns are gone.

No database change since 0.2.58. Coming from 0.2.57 or older, migration 18 runs: back up Ghost Bot data before updating, and do not reopen upgraded data with 0.2.57.

## 0.2.58

- Search chat titles and messages locally from the sidebar, including archived conversations and groups; open a hit at its exact message. Migration 18 adds the local search index.

- Show overlapping confirmed file writes in participating chats with View diff, Keep both and an explicit writer Stop menu. The warning does not lock or revert files.

- Daily summary: a card in the first bot chat lists yesterday’s local work and pending approvals. Open a row to return to its chat; Continue on a personal chat prepares a draft without sending it. Dismiss hides the card for the local day. No model call or schedule.

This version adds migration 18. Back up Ghost Bot data before updating; do not reopen upgraded data with 0.2.57.

## 0.2.57

- Terminal: the left panel has one line per project, branch and terminal. A project shows its main branch, the branch you are in and branches with terminals; the main branch opens a worktree picker. Hover a terminal for × to close it.
- Terminal: tabs are in the panes. Open files sit beside the terminals, split by a divider you can drag. A file that is not text says so, with Show in folder.
- Right panel: Overview lists the project's terminals, and Chat shows the one that is running.
- Codex: an installed app can now check and allow a new Codex version itself (Check Codex in the model picker and Settings). An unchecked version reads Not checked, not "not installed".
- Chat (#251): every message ends with a reply or with why it failed and Retry. Sending shows your message and "Sending…" at once; Codex plan checks and a slow `codex --version` no longer hold it up or cut Claude and Antigravity.
- When Claude Code or Codex retries its connection, the reply says "Connection problem, trying again (2 of 10)" until text arrives.
- Antigravity: a slow or failed start is opened again once (never after the prompt is sent) and reconnects by itself with longer waits; when agy quits, what it printed is the reason.
- Time limits count silence, not total time: a long reply that keeps writing is not cut, and waiting for approval does not count.
- A crash no longer leaves a chat locked when its CLI is gone; a CLI still running is stopped first.
- In a group, a bot whose reply failed has Retry, which asks only that bot again.

## 0.2.56

- Groups: **New discussion** starts another topic with the same bots. Press the group's name to go back to an earlier one. Each keeps its own messages, draft and queue, and two can reply at the same time. Messages you already have stay in the first discussion.
- Right panel: Overview lists the project's open pull requests on GitHub, when `gh` is signed in. Press one to open it in your browser.
- The bell shows who it is about: the bot's face or the provider's mark.
- Icons, spacing and small texts in the menus, New bot, New group, Settings, the Browser tab and the panels now match the design.
- A project's menu says how many archived chats and groups it has.
- Fixed: on a slow computer a bot's browser gave "Daemon request timed out", and could stay open without a Stop button in sight.
- Fixed: a project's changed files, branch and worktrees could stay empty when they were read while its terminal permission was being granted.

This version changes the database. After opening it, 0.2.55 and older no longer start with the same data.

## 0.2.55

A new layout for the whole app (#236). The left panel is where you are, the right panel is what is in it.

- Left panel in Chat: Projects and Personal instead of three sections. A project holds its branch, bots and groups. Search has a filter (All, GitHub, Local), and + makes a bot, a group or a project.
- Left panel in Terminal: **Running terminals** lists every open terminal with its name and state, those that wait for you first. The Terminal button has a dot while one works or waits.
- The bar over a chat is the same for bots and groups. Press the name for the bot's chats, or to change group. The bell shows what waits for you, what runs, and who is signed out.
- Right panel: a column of icons that stays when the panel is folded. In Split and Terminal it follows the terminal you use, and says what it asks.
- New bot and New group are one wide window with the look on the left. Drag members to change who answers first. A member's permission can be changed there, and applies to that bot everywhere.
- Settings has eight pages and a search box. One window adds a project from a folder, from GitHub, as a new one or as a worktree.
- Message box: new + and / menus, model picker and permission menu.
- Ghost Bot asks about Auto, Skip permissions and removing a project or worktree in its own window, with Cancel chosen first.
- Fixed: changing Response style erased Default instructions, and the other way round.
- Fixed: with both side panels wide, the right one left the window in Split.

## 0.2.54

- Update on Fedora installs the new RPM from the app, as the installed Windows app already did: it downloads it, checks it against the release, asks before restarting and asks for the administrator password. Install 0.2.54 by hand once; updates after it come from the app.
- The downloaded installer is deleted at the next start, on Windows and Fedora.

## 0.2.53

Fixes from testing 0.2.51. There is no 0.2.52 release: its number was used by test builds, and all of it is here.

- Terminal: **Close idle** no longer closes a terminal that has a command running, even one that prints nothing. It lists what it will close and asks first.
- Notes on diff lines: a note you are still typing stays when Git refreshes, when you change tabs or open another file, and after staging. Deleting a note has Undo. Notes on a file with no changes left are listed instead of disappearing.
- A file name in Details opens its diff, also from Chat. The open diff stays when the panel is folded or shows another tab.
- Reconnect asks before a project takes a folder that is not the one it had, and the Git tab offers Reconnect too. The branch and folder on screen follow at once.
- Steps in a reply open to what they printed, or why they failed, with Claude and Codex, and with Antigravity where it reports it. Keys and tokens are hidden.
- Groups: the header has the + menu, what runs in the background and the providers' bell. Approvals a private task waits on are pinned over the box. Queued messages can be edited. Runs show times and plain words, and the parts of a plan renumber when you add or remove one.
- Undo after archiving a group shows wherever you are, and archived groups list their date and members.
- Chats: Stop and archive, and Stop and delete, follow a reply that starts or ends while the menu is open. Archived chats show their steps.
- Split in a small window keeps room for the chat and the terminal: the conversation list opens over the chat, and an open diff folds the side panel. The model picker is no longer cut off.
- Menus and pick lists move with the arrow keys, Ctrl+N puts the cursor in the new chat, and holding an arrow key on a panel's edge resizes it steadily.
- Browser: screenshots can be attached and copied again, and the console keeps every message. MCP servers can be deleted.
- "N changed" counts a file once, and a failed memory list no longer also says there are none.
- A message added while a bot is writing no longer makes words of the reply show twice.
- Stage, Commit and other Git clicks right after the Git tab opens are no longer refused as "busy", and a note you are still typing follows its file when you stage it.
- Groups: a draft, queued messages and a half-typed goal stay when you open another chat. Run limits say their range and keep to it, so 0 minutes no longer stops a run after one second. Steps are listed in plan order.
- The Fedora RPM can be built again: since 0.2.50 its spec still said 0.2.49.
- Claude and Codex terminals of a folder that is not a Git repository reopen after a restart, also when `git init` was run there since. The notice about terminals that did not reopen has a button that goes to them.
- A project no longer disappears from the list, and its terminals keep their place, after a `git init`. The file list drops its change marks when a folder is no longer a repository.
- The bot editor names the permissions as each provider does and lists only what it offers. Messages about Antigravity say "Accept edits", like its menu.

## 0.2.51

Fixes from testing 0.2.50 (#221, #222, #223), and notes on diff lines (#220).

- Notes on diff lines: in the Git tab, press + beside a line of an uncommitted file (or pick several lines) and write a note. Notes stay while you move between files, tabs and worktrees and after staging. **Add to chat** puts them all, with file, lines and the quoted code, after the open bot chat's draft. Nothing is sent until you press Send.
- A removed line that starts with `-- ` (an SQL or Lua comment) or an added line that starts with `++ ` no longer disappears from the diff, and the line numbers after it are right.
- Groups: a double-click on Archive no longer loses the group, archived groups can be restored or deleted, and Delete in Edit bot asks first and names the groups the bot leaves.
- Chat: a running chat stops before it is archived or deleted; archived chats open read-only; file names in replies open in Files at their line; Retry and Send into this reply act once.
- Steps in a reply show the file or command and open to their output. Editing a queued message no longer replaces what you are typing.
- New chat has its own button, Back and Forward go through the chats you opened, and Ctrl+N, Ctrl+K, Ctrl+B and Ctrl+, work outside the terminal.
- Errors read as plain sentences instead of "Error invoking remote method".
- Settings: default instructions keep the caret, Auto is a default permission, copy buttons say Copied, cancelling a sign-in shows no error.
- Terminal: Close idle at the 9-terminal limit, live branch-name check in New worktree, the real reason when New project fails, a faint button and install hint for a missing agent, and no box for staging or unstaging one file.
- Group replies have the time, Copy and Save to memory; names are shown instead of bot ids, and task states read as plain words.

## 0.2.50

- New layout: Chat, Split and Terminal in the title bar. Split shows the chat and a terminal side by side, with a handle to resize them. Plan limits are in one status bar at the bottom.
- One model picker in the chat box: provider, model, effort and Fast in one place.
- One right panel for Chat, Split and Terminal, with Details, Browser, Git, Files and Sessions. Git can write a commit message with the chat's model.
- Groups have the same right panel. The group editor and the member list show the model, effort and Fast each member uses in that group.
- Fast can be turned on for a member in a group, where the model offers it.
- A new group takes the project its members are in. A group with no project offers to use its members' project.
- Drop-down lists follow the app's dark or light theme on Windows instead of showing white.
- Claude chats can use the MCP servers set up in Settings.
- Terminal: project and worktree menus are floating cards with icons, and extra worktrees are slim cards.
- Fixed: a slow first check no longer opens the app in offline preview, and a terminal closed by hand no longer reopens its old session.

## 0.2.49

- Chats can be deleted for good, and archived chats can be seen: the arrow after the bot's name has the tabs Chats and Archived, with search, Restore, Delete and Delete all archived. A chat that is running, or that belongs to a group or a routine, is not deleted. Files in the project and the history kept by Claude, Codex and Antigravity are not touched.
- Chat: messages can be sent in Bypass (Skip permissions for Antigravity). The Send button stayed off in that mode.
- MCP servers can be connected on Windows. The program must be an `.exe`; shells and package runners are still refused.
- A browser session that cannot start no longer leaves its bot marked as running, or a chat that cannot be deleted.
- A chat or group whose reply has files opens at its end, and stays there while the files load.
- New routines use the computer's time zone instead of UTC.
- Terminal, left panel: terminals are one row of counts by agent and shell, split by running, needs you and done, instead of a line each. Press a number to go through its terminals.
- Terminal: one place to start a terminal, the title bar, also while a file is open. The second button in the left panel is gone.
- New opens the bot's empty chat if it has one, instead of adding another.
- Claude and Codex chats: a message sent while the bot works now joins that reply instead of waiting for it to end.
- Group chat: typing `@` lists members by the start of their name; arrows move, Tab or Enter picks.
- Group panel: press a member to change their permission, and their model and effort in that group.
- When Claude Code in a terminal asks something, the chat shows the question, the command it is about and one button per answer. Passwords, codes and questions the app cannot read for certain are answered in the terminal.
- A prompt from chat no longer goes into a terminal that shows the "Resume from summary" box or any other question.
- Files a bot links to are shown under its reply: MP3, WAV, MP4 and WebM in a player that never starts by itself, notebooks to read only, CSV as a table. Only files inside the project folder are read.
- Terminal prompt cards leave out tips, the empty prompt, rules and the mode line, and a folded card has space above its buttons.
- The In progress card is always shown at the same height, so the chat side panel no longer jumps while a bot works.
- Chat side panel: the project, Terminals, Bot activity and Plan usage cards fold and stay as you left them. The project card is one line with a small button, and each terminal is one line without its output.
- Stop ends a Claude or Antigravity bot together with the commands it started. On Linux a program that ignored the first request kept running, blocked the next message and held up every other Antigravity bot.
- Stop shows "Stopping…" at once. If the program really does not end, the message says so instead of "daemon restarted", and what the bot had written stays.
- Tool steps no longer spin after a reply has ended, also in older conversations. A step without an answer says "no result".
- A running reply shows Thinking or what it is doing, with a timer, and keeps "Worked for 8m 51s" when it ends. Groups and delegated tasks have it too. It also says when it is waiting for another Antigravity conversation.
- Antigravity in Read only and Accept edits shows its reply while it is being written, and a reply it sends only at the end is no longer lost.
- Replies flow in steadily instead of appearing in blocks. Reduce motion turns this off. A group shows what each bot is writing instead of waiting for all of them.
- A message waiting in the queue has "Stop and send".
- A failed reply keeps its reason in the conversation after you send the next message.

## 0.2.48

- Settings, Accounts: keep the usual sign-in and up to four more for Codex, Claude and Antigravity, and choose which one is in use. There is no automatic switching. Removing an added account deletes only its own folder.
- Groups: bots answer with your own plans (Codex, Claude, Antigravity), text only in the discussion. Team runs and delegated tasks work with real plans too. **Each bot keeps its own permission in a group: one set to Auto or Bypass works without asking.**
- Groups: a failing bot no longer loses the other replies, a deleted bot leaves its groups, and a running turn is still shown and can be stopped after you leave and return.
- The group chat is laid out like a bot chat, with a Discussion / Team run switch and foldable cards in the side panel.
- Terminal: projects are a tree of branches and terminals, filtered by All, GitHub or Local. Download a project from a GitHub link. A terminal waiting for an answer says so.
- Text shaped like a key (`sk-`, `ghp_`, `Bearer`, key assignments) is hidden before it reaches a model, in chat, groups and terminal results. A command containing a hidden key is refused instead of being run.
- Auto and Bypass show in the chat only after you confirm them. Archiving a conversation asks first and can be undone. Closing a busy terminal asks first.
- The project list waits for a free slot instead of reporting "Project registry unavailable".
- Fixed: long content widening the chat, sent terminal prompts still showing Send, a dead web address opening a blank page, and smaller fixes to labels, scrolling and small windows. The light theme has stronger contrast.
- Agent terminals come back after an update or a forced quit, in every branch and in the same places, including Claude started by hand in a terminal. One that cannot reopen says why and offers Try again, instead of quietly starting an empty conversation. An Antigravity conversation cannot be reopened this way.
- Groups have no token limit. A stuck team run stops after one hour, and Stop works before that. Limits you can set yourself will come later.
- New windows for making a group or a bot: look, name, members with their model and permission, who leads and who answers first.
- Bot chat: one left edge for every reply and card, Copy and Save to memory under each message, long terminal prompts shown whole, and text size and column width in the + menu.
- Terminal side panel: one row per terminal with its state, clearer buttons and one menu per project.

## 0.2.47

- Windows installer version: Update downloads the new release inside Ghost Bot, then "Restart to update" installs it. This version itself is still installed by hand.
- Attach images and text files to Codex, Claude and Antigravity bots (button, drop, paste). Anything a bot cannot receive is refused before sending.
- Terminal prompts and results fold to one line, finished tool steps fold to "Ran N steps", and terminal context added by the app is no longer shown.
- Claude and Antigravity bots now receive memory notes and knowledge documents, as untrusted reference data, under the same switches as Codex.
- Replies say which notes and documents went with them; any message can be saved as a memory note; Settings lists the switches still off.
- Conversations get a short name made on this computer instead of the raw first message.

## 0.2.46

- Ghost Terminal: chips of the same kind and state fold into one with "+N"; the title-bar icons line up.
- Plan usage in the chat side panel can be folded; it is open unless you fold it.
- A newer Codex can be used after `pnpm verify:codex` checks its sandbox and approvals on your computer.
- Fixed (Windows): Codex chat now starts its Windows sandbox, so writing inside the working folder no longer asks first.

## 0.2.45

- Ghost Bot says when a newer release exists and opens its download.
- Chat follows new messages, with "Jump to latest" after scrolling up. Messages are grouped by day. A failed reply shows its reason and Retry in the conversation.
- `/compact` uses Claude Code's own summary for Claude bots. Conversations are named after their first message.
- Stop or a failed reply returns waiting messages to the input box. An unknown `/` command is no longer sent to the model.
- Terminal output is no longer attached to chat messages unless the Terminal button is on.
- Ctrl+W and Ctrl+R no longer close or reload the app. Deleting a bot cannot be confirmed by a double-click.
- Projects: "Remove worktree" deletes the folder of a clean linked worktree and keeps the branch. Vietnamese branch names keep their letters in the folder name.
- Terminals: closing a busy or agent pane asks first; Copy and Paste in the right-click menu; on Windows Ctrl+C copies selected text.
- Editor and Git: Tab indents, closing an unsaved file asks, commit details open under the commit.
- First run pre-ticks only starting terminals and saving files.
- Markdown: strikethrough, task boxes, bare links, coloured code with a Copy button.
- Right panel (Browser and Sessions) alignment, and smaller fixes to Settings, search, small windows and labels.

## 0.2.44

- Auto and Skip permissions are confirmed in a Ghost Bot window instead of the system dialog. Auto is asked once and remembered; Settings, "Allowed without asking", turns the question back on. Skip permissions still asks every time it is turned on.
- A link in chat opens in the in-app Browser. Right-click it to choose the app Browser, the system browser or copying the address. Before, clicking did nothing.
- In progress groups running tools by name: "WebSearch +4" is five searches.
- The bell menu lists only Codex, Claude and Antigravity. The other providers are still in Settings.
- Fixed (Windows): the app, its shortcuts and the installer showed the Electron icon instead of the Ghost Bot icon.

## 0.2.43

- Fixed (Windows): "Uncaught Exception: write ECONNABORTED" when a page in the in-app Browser dropped its connection.
- Fixed (Windows): closing a terminal that was still printing ended the terminal service, and every later terminal failed to open. The service survives it, starts again if it ever stops, and writes the cause to `terminal-supervisor.log`.
- Terminals: a failed start leaves no dead entry and says why; clicking a terminal in the project list shows it; ended terminals can be closed and do not count towards the limit of 9; reaching the limit is announced.
- Windows: choose PowerShell, Command Prompt or Git Bash where a terminal is created.
- Terminals: closing a pane removes it at once while the process stops behind it, and the session list shows the last answer while it reads the next one.
- Windows: Ctrl+V pastes in Ghost Terminal. The terminal draws with WebGL where available, so scrolling a full screen does not stutter.
- Chat: tables, LaTeX formulas, nested lists, list numbering and code inside italics are rendered. Adds KaTeX.
- Models: Claude and Antigravity bots offer every model the signed-in plan reports, with that model's thinking levels. The bot form no longer lists the demo models for Claude.
- Fixed: after signing in to Antigravity again, Ghost Bot could report it as signed out.
- Claude and Antigravity: Auto, Skip permissions and the other chosen modes also work for a bot outside a project folder. They run in the bot's folder, by default your home folder, with no sandbox.

## 0.2.42

- More than two tool calls in a reply fold into one line. Bot activity in the side panel is closed until opened.

## 0.2.41

- Chat: a wider column, coloured headings, code and list markers, more space between lines; file links show their name.
- Fixed: asking an Antigravity bot again while another of its conversations was still answering failed at once. The second turn now waits for the first.

## 0.2.40

- Windows does what Linux does: projects, files, Git, Ghost Terminal with PowerShell, Command Prompt or Git Bash, agent CLIs in panes, Claude plan and Antigravity chat. Codex in Ghost Chat and the Bubblewrap-based tools stay off there. See `docs/WINDOWS.md`.

## 0.2.39

- Fixed: choosing Auto or Skip permissions in the chat composer changed only the label. The bot kept its old mode and no warning was shown.
- Fixed: Antigravity in Read only failed on any question about the code. A bot inside a project now reads its files (mounted read-only; no edits, commands or web).

## 0.2.38

- Ghost Chat can send a prompt to a Ghost Terminal pane of the same project: it shows a card to confirm (Skip permissions bots send to agent panes by themselves, five times at most), waits, and reads the result back.
- A pane asking y/N or for a password is never answered; the card asks you to.
- The Details panel lists the project's terminals.
- A desktop notification when an agent in Ghost Terminal finishes or needs you while you are elsewhere.

## 0.2.35

- Chat panel: project and scope in one card, a full-width bar per plan limit, memories and documents as two counts you can open.

## 0.2.34

- Accounts lists only the ChatGPT, Claude and Antigravity plans. API-key and local providers are offered only to bots already using them.
- The MCP form is folded under "Add MCP server", with shorter text.
- A larger Settings window with a clearer navigation.

## 0.2.33

- The Terminal side panel starts at its tabs; the "Worktree" title is gone.
- The Chat side panel has Details and Browser only. Details shows the context window, what the bot ran, changed files, plan usage, and the scope and memory counts that were under Context.

## 0.2.32

- The workspace menu has a heading, left-aligned rows with a mark on the current one, and a separate Add workspace row.

## 0.2.31

- The focused terminal outline is no longer cut off at the top-left corner.

## 0.2.30

- Claude API and Gemini are also gone from the provider menu in the chat box.

## 0.2.29

- The Pixel Ghost block above Settings is gone, and the app icon is now the same ghost as in the title bar.
- Antigravity chat gets **Auto** and **Skip permissions** for bots inside a project. Choosing Auto, Bypass or Skip permissions, for Claude or Antigravity, first shows a warning that commands run as you, anywhere on the computer.
- The empty view really keeps Claude Code, Codex, Antigravity and Shell on one line, with matching buttons.

## 0.2.28

- Antigravity Accept edits no longer refuses a whole project because of a few hard-linked or shared files: the folders holding them are hidden from the agent. Such a file at the project root is still refused.
- The Claude, Codex and Antigravity buttons stay in the title bar when no terminal is open, and the empty view offers the four ways to start on one line.
- Switching a bot to Antigravity starts at Read only, so a project with hard-linked or shared files no longer blocks the switch. Choosing Accept edits there names the file that prevents it.
- Claude API and Gemini API are gone from the provider lists and Accounts; bots that already use them keep them.

## 0.2.27

- A new or empty workspace opens your shell by itself once the shell is allowed.
- The terminal no longer has a black frame around it.
- Project pictures are requested one at a time, so none is refused when several projects load together.

## 0.2.26

- The permission menu follows the provider and lists only what it can enforce. Claude chat for a bot inside a project gets **Plan**, **Ask** (an approval card for every edit and command), **Accept edits**, **Auto** and **Bypass**. Auto and Bypass run commands as you, anywhere on the computer; they are never the default and routines cannot use them.
- Ghost Chat now receives recent output of the project's terminals with each typed message (up to two panes, the last 60 lines each). It is shown folded under the message and the **Terminal** button next to the composer turns it off. Terminal output goes to the model provider.
- Claude models are labelled and pinned by generation (Sonnet 5.6, Opus 5.6, Haiku 5.5).
- The chat sidebar no longer grows a `+ Bot / + Team` row on hover; use the project's `+` and `…` buttons.
- Toolbar moved into the window title bar (no more row above the terminals, shell choice now only in Settings), room below the last terminal row, repository owner pictures for projects, and tidier Settings: Terminal has its own page, permissions are under Permissions, Usage shows Claude, Antigravity and ChatGPT, and Kimi is gone from the provider lists.

## 0.2.25

- Orca-style sidebar: worktrees as cards under their project with one row of terminal chips (spinner while working, tick when idle), and a New dialog that creates a worktree, opens a folder or starts a new project.

## 0.2.24

- Compact left sidebar: one line per terminal with a status dot; the Files row is gone (Files stays in the right panel) and the external terminal is removed, so every terminal runs inside the app. The top bar is icons only, and a project opens with your system shell if you allowed terminals.

## 0.2.23

- The right panel is Git / Files / Sessions / Browser (the Details tab is gone; its terminal actions moved to the left sidebar), session rows show the last reply, sidebar rows carry agent marks, and the Antigravity mark is the app's own.

## 0.2.22 - 2026-12-22

- Agent panes come back on the same conversation after the app or computer restarts (Claude Code; Codex by its newest session in that folder).
- Sessions tab: past Claude Code and Codex sessions by workspace, project or all, and resume one.
- Ghost Chat: `/clear`, `/output` to attach terminal output, "Send to terminal" for shell code (pasted, never run).
- Right panel is Git, Files, Sessions, Details; account usage in the status bar; a first-run permission dialog.

## 0.2.21 - 2026-12-22

- Relaunch an agent from its pane menu; one thin dropdown arrow everywhere including Settings; cleaner pane menu.

## 0.2.19 - 2026-12-22

- Docked commit box, clearer open file in Changes, editor folder prefix, Markdown list colours, Configure label, Today divider.

## 0.2.17 - 2026-12-22

- Editor colours for code and Markdown, aligned line numbers, one dropdown chevron, highlighted open file, project name tooltips.

## 0.2.16 - 2026-12-22

- One look for dropdowns, labelled terminal font, fewer duplicate buttons, steadier project file lists.

## 0.2.15 - 2026-12-22

- Shell access wording (allowed or blocked), shorter Data & Context text, diagnostics folded, one look for dropdowns, steadier Git list, aligned editor line numbers.

## 0.2.14 - 2026-12-21

- Settings: Usage and Permissions; editor line numbers and wrap; readable light terminal; agent menu closes properly; chat suggestions.

## 0.2.11 - 2026-12-21

- Stage all, change letters, highlighted diffs, one header row with an Agent menu, project status in chat.

## 0.2.10 - 2026-12-21

- Full-height change list, one-line commit history, cleaner diff and chat side panel.

## 0.2.9 - 2026-12-21

- Fixed: a terminal or agent could fail to open while the project tree or Git panel was still loading.
- Diff tab with line numbers, previous/next file, wrap and stage; flatter Git panel.

## 0.2.8 - 2026-12-21

- Redesigned shell: Chat/Terminal switch in the top bar, two-line chat rows, changed-file marks, simpler Git panel, file diff in the centre, status bar.

## 0.2.49

## 0.2.7 · 2026-12-21

- Codex 0.179.0 is supported: read-only, ask-before-changes and workspace modes were checked live against it. Other versions are still refused, and the message now says so correctly.
- New bot no longer starts on the offline demo; it uses Codex when connected, otherwise Claude.
- Editing a bot while its provider is unavailable keeps its permission instead of showing and saving Read Only.
- The API-key provider is called "Claude API" in the status menu, so there are no longer two "Claude" rows.

## 0.2.6 · 2026-12-21

- Ghost Terminal: each project in the left list has an **×** button to remove it from the list (with the same confirmation; files and chats are kept). Before, the only button was in the right panel under Details.

## 0.2.5 · 2026-12-21

- Ghost Terminal → Changes works on real repositories: status and diffs skip generated folders such as `node_modules`, and use the larger project Git limit, so a normal Node checkout no longer reports "exceeds the safe inspection limit".
- Stage, unstage and commit work in a linked worktree when its main repository is also a project. Review push is still primary-only.
- A folder that is not itself a repository now says to add the repository folder instead.

## 0.2.4 · 2026-12-21

- Fixed: switching a bot from the offline demo to a live provider (Claude, Codex, Antigravity) failed with “start a New conversation”. Ghost Chat now opens a new conversation for it; the old one stays in the list.
- The sample bots of a new install start on Codex instead of the offline demo.
- Ghost Terminal → Changes: click a file to see its diff (staged or not staged; a new file is shown whole). The diff comes from the same read-only Git snapshot as the status.

### Fix · terminal right-click menu closed itself
- The menu (Rename, Split Right, Split Down, Maximize, Close) closed as soon as anything else took the keyboard focus, such as the terminal's own hidden input, so its entries could not be used. It now closes only on a press outside it, Escape, an entry, or Tab to another control, and sits above xterm's hidden input. Tested with a real X11 right click on the offline fixture; I could not reproduce the exact trigger on Wayland, so the test forces a focus steal instead.

## 0.2.3 · 2026-12-21

### Claude plan chat in Ghost Chat
- Choose **Claude** in the Ghost Chat provider menu to chat with your own Claude Pro, Max, Team or Enterprise plan in normal chat bubbles. Ghost Bot runs your installed, signed-in Claude Code (`claude -p`) with every tool off and never reads the login. Replies stream, the chat keeps its recent history, and usage counts against your plan limits.
- Anthropic's terms are unclear for third-party apps: its support page says `claude -p` and third-party app usage draw from plan limits, while its legal page forbids routing plan credentials for other users. Use it for your own chats; the risk is to your account.
- The Anthropic API-key provider is now labelled **Claude API**.
- Removed: the "Claude Code" item in the Ghost Chat provider menu that opened a terminal. Claude Code stays in Ghost Terminal.

## 0.2.2 · 2026-12-21

### Coding agents and shells inside Ghost Terminal
- The Claude Code, Codex and Antigravity buttons open that program in a Ghost Terminal pane, in the selected project. Panes can be split, moved, renamed and maximized. No extra window opens. The external terminal stays available as **System Terminal**.
- The installed RPM now runs embedded Bash and Fish in registered projects with your own home folder, startup files and PATH. The first start in a folder still asks for permission.
- When an agent exits, the pane becomes a normal shell in the same folder. A hidden pane keeps running; closing the pane or Ghost Bot stops it.
- Ctrl+Shift+C copies the selection and long text can be pasted.
- Fixed: a pane froze when a program asked the terminal for a mode (Codex and Antigravity do), and a program in an unfocused pane waited for answers forever.

### Subscriptions in Ghost Chat
- **Claude Code** in the provider menu shows your Claude Code session inside the chat, one per bot. Anthropic allows a Claude plan only in its own program, so this is Claude Code itself, not chat bubbles. Ghost Bot does not read its sign-in or messages.
- **Antigravity** accepts CLI 1.5.23 and later 1.x versions (it updates itself) and the Google AI Plus plan. Checked with CLI 1.6.1.

### Release decision
- The maintainer removed the separate administrator approval file for embedded terminals. Root-owned installation files, the shell checksum, folder permission and process cleanup are still checked. No independent security review has taken place.

## 0.2.1 · 2026-12-21

### Use your own Claude Code, Codex or Antigravity

- Ghost Terminal shows a button for each official CLI it finds. It opens in the project folder, in your terminal app, after a confirmation, and uses your own account and plan. No API key is needed. Ghost Bot sends it no prompt and does not read its sign-in or session.
- The provider menu in Ghost Chat has a "Claude Code" shortcut to Ghost Terminal when the CLI is installed. Claude inside Ghost Chat still needs an API key.
- Settings explains this route instead of showing an offline demo.

## 0.2.0 · 2026-12-21

Early preview for Fedora x86_64. The sections below cover everything since the project started.

### Claude and Gemini setup in Ghost Chat
- Without an API key the model button says "Add API key", and "Authorize API use" once a key is saved but not allowed yet, instead of "Connect account". The provider menu says these options need an API key and do not use Claude Pro/Max or Google AI Pro/Ultra.
- The context panel shows the same model as the composer. It no longer pairs a provider with the previous provider's model.
- A bot switched to a provider before its models were known kept the old model id, and the next message used it. Sending now saves the model shown in the composer first.

### Version
- The desktop app version is `0.2.0` and the normal RPM is `0.2.0-2`, so `dnf` upgrades an installed `0.2.0-0.1` development build. Review and fixture RPMs keep their lower `0.x` release numbers.

### #3 · RPM declares the Git and optional-feature programs
- `Requires: git-core, util-linux`: the sandboxed Git code runs `/usr/bin/git`, `git-upload-pack`, `git-receive-pack`, `git-remote-https` (all in `git-core`) and `/usr/bin/prlimit` (`util-linux`).
- `Recommends: poppler-utils, gh, libsecret, xdg-dbus-proxy` for PDF preview, Git push sign-in, the Secret Service credential store and the Antigravity sandbox. Without one, that feature reports itself unavailable and stays closed; nothing was loosened.
- Installed-RPM and FUSE AppImage runs are still unverified (#3 stays open).

### #3 · RPM declares bubblewrap and Node.js
- The RPM now has `Requires: bubblewrap` and `Requires: /usr/bin/node` (the spec turns automatic dependency generation off, so nothing was declared before). The Git, PDF and Computer Use sandboxes run `/usr/bin/bwrap`; the sandboxed Computer Use workers run `/usr/bin/node`. Node is required as a file path so both Fedora's and NodeSource's `nodejs` satisfy it. Without bwrap the code still fails closed (`BACKEND_FAILED`); nothing was loosened. A small test keeps both declarations. Installing the RPM and the AppImage FUSE run are still unverified (#3 stays open).

### #157 · linked bot Git view
- Removed the Stage, Unstage and Revert buttons that were always disabled in the linked bot's read-only Git view. The Ghost Terminal Stage and commit controls below it are unchanged.

### #155 · Ghost Chat and Ghost Terminal link both ways
- Terminal opened from a chat shows "Back to chat: <bot or team>: <conversation>". It returns to that bot or team and conversation; if it was removed meanwhile, the bot's remaining conversation or the ordinary chat view is shown without an error. Terminal entered from the navigation rail has no such button. Only IDs and a label are kept, in memory.
- A bot without a project id but whose folder path equals a registered project's path now selects that project when opening Terminal; no match keeps the old behaviour.
- The team panel has an "Open in Ghost Terminal" button when the team has a project. It opens the team's project (not the previously selected bot's) and Back returns to that team.

### #104 · external terminal follows the desktop default
- "Open external terminal" now starts the first usable terminal from the user's `xdg-terminals.list` (xdg-terminal-exec lookup order) among a fixed reviewed list: Ptyxis, Ghostty, kitty. Otherwise it uses Ptyxis, then the next reviewed one. Only the desktop-entry ID is read; no `Exec` line is run and the renderer cannot choose a terminal or arguments.
- The confirmation dialog and error messages name the terminal that will open. All earlier guards are unchanged (root-owned binary, fd-pinned directory, filtered environment, no shell, native confirmation, 12 windows).

### #151 · workspace tab controls
- Restored the icon-button (hover, focus, pressed, disabled) and placeholder-card styles used by the Browser, Output and Git workspace tabs by moving them into the loaded stylesheet with `--gb-*` tokens. Deleted `workspace-shell.css`, which no file imported; its other rules were unused.

### Fix #148 · chat draft lost while the session loads
- Text typed before a bot's first session id arrived was stored under the bot key and disappeared when the key switched to the session. It now moves to the session draft (never overwriting an existing one). Added `chatDrafts.ts` with unit tests.

### #72 · native terminal preparation (docs only)
- Recorded fixture evidence for preflight step 1 and the explicit stop before administrator RPM approval. No code or gate changed.

### #122 · Windows Codex pilot (docs and guards only)
- Added the pilot runbook and a source-level test that fails if the Windows provider, shell, project or non-mock runtime gates are opened. No Windows capability was enabled.

### #68 · Git publishing
- The native push confirmation now lists how many commits will be published and the subjects of up to five. The Git tab uses the shared state component for loading, unavailable and empty states. A test asserts the Git write schema cannot express a force push or refspec. Known-issues text corrected.

### Step 3 · small screens polish
- Security settings show "Workspace registry unavailable." with the shared state component; team editor: name field aligned with other fields, calmer avatar group; team goal composer capped at 760px like chat; bot avatar colour swatches are 24px.

### Step 3 · accessibility
- The icon-only button in the right panel (bot card) is now named "Configure bot". Composer selectors and the menu search show a focus ring; the composer frame highlights while its text box has keyboard focus.
- Checked, no change needed: reduced motion already covers system and in-app settings; keyboard Tab order reaches every control in chat with a visible focus cue (51 controls, dark and light).

### Step 3 · native controls
- Selects in dialogs and Settings share one look (themed arrow, hover, disabled) and plain checkboxes become themed boxes with a check mark. Settings switches and composer selectors are unchanged.

### Step 3 · diff colours
- Added `DiffText`: added, removed and hunk lines are tinted in the diff modal and the right panel preview; narrow panels scroll the diff sideways instead of breaking words. Plain commands are not tinted.

### Step 3 · right panel at narrow widths
- When the right panel is 250px or narrower, only the active tab keeps its text; the other tabs stay available to screen readers and as tooltips, so labels no longer overlap.

### Step 3 · contrast
- Filled buttons and badges use `--gb-accent-fill` so white text reaches 4.5:1 in dark mode; light accent and success darkened and the accent tint reduced to 12% so selected rows and success text pass WCAG AA. Added a contrast test over the token pairs.

### Ghost Terminal workspace states (#74)
- Added the `denied` project availability (EACCES/EPERM) to the daemon and IPC schema, so a folder without permission is no longer reported as unavailable.
- Added a shared `WorkspaceState` component and a tested selector for the no-project, loading, error, permission-denied and empty states, each with a clear reason and one next action.
- Moved the Ghost Terminal workspace from its own `--wt-*` palette to the shared `--gb-*` tokens; the accent is now the app's green and the terminal canvas matches the panel colour.

### UI design system foundation
- Documented tokens and components in `docs/DESIGN_SYSTEM.md`; added type, space, shadow, motion and warning tokens to `tokens.css` and mirrored them in `design/tokens.json`.
- Replaced hard-coded hex colours in TSX and CSS rules with tokens; removed the unused `.gb-screen-*` mock CSS.
- Added `tests/design-system.test.ts`: blocks hex in `apps/desktop/src/**/*.ts(x)` and in `tokens.css` rules, and checks `tokens.json` parity.
- Fixed wrapping "Personal teams" label, group composer width, themed checkboxes and scrollbars, and an empty provider section; group header now has the same sidebar toggle as the chat header.

### Phase 3D — Production Memory, Knowledge, and MCP Integration + Acceptance (Phase 3D.0–3D.4)
- **Phase 3D.0:** Merged `@ghost-bot/memory`, `@ghost-bot/knowledge`, and `@ghost-bot/mcp` foundations onto `main` (`07839ff`), upgraded all workspace packages to `zod@4.6.7`, and resolved `GHSA-mrhx-c7xc-m3w5`.
- **Phase 3D.1:** Integrated daemon-owned `MemoryService`, migration `0005_memory_core`, `MemorySettingsSection`, 6 Zod-validated IPC channels, and dispatch-boundary `CodexAppServerAdapter` context revalidation (`<= 4096` bytes).
- **Phase 3D.2:** Integrated daemon-owned `KnowledgeService`, migration `0006_knowledge_core`, `KnowledgeSettingsSection`, 11 IPC channels, `O_NOFOLLOW` file-grant ingestion, revision-aware citations, and combined Memory+Knowledge context assembly (`<= 12288` bytes).
- **Phase 3D.3:** Integrated daemon-owned `McpService`, migration `0007_mcp_core` (`mcp_servers`, `mcp_approval_bindings`), `McpSettingsSection`, 12 IPC channels, `ask-approval`-only `HostMcpPolicyAdapter` enforcement, explicit binary digest pinning, and single-use durable approval dispatch (keeping native Codex MCP disabled as `unsupported_native_mcp`).
- **Phase 3D.4:** Added integrated v4/v5/v6->v7 persistence & atomic archival rollback tests (`tests/phase-3d4-integrated.test.ts`), 27-step combined Electron E2E (`scripts/verify-phase-3d4-electron.mjs`, 4 screenshots in `design/reviews/phase-3d4/`), ~2500-chunk cross-extension responsiveness benchmark, and rebuilt/verified Linux AppImage & Fedora RPM packages.

### Phase 2E — Multi-Runtime Completion, Packaging & Functional MVP Acceptance
- Added `OpenClawGatewayAdapter` (`packages/runtime-adapters/openclaw/openclaw-gateway.ts`) with loopback-only validation, `health`/`status`/`models.list` discovery, normalized streaming/tool/approval protocol support, and fail-closed `RuntimePolicyBroker` execution gating.
- Added optional `OllamaLocalAdapter` (`packages/runtime-adapters/ollama/ollama-adapter.ts`) with loopback HTTP validation, `/api/version` + `/api/tags` discovery, bounded stateless `/api/chat` NDJSON streaming, `AbortController` cancellation, and `read-only` enforcement.
- Hardened `JsonRpcClient.close()` to wait for actual child process exit and reject on failed termination, and updated `RunOrchestrator.reconcileOnStartup()` to reconstruct durable quarantine for interrupted `cancelling` runs.
- Polished `RightPanel.tsx` and `SettingsModal.tsx` usage/rate-limit displays (source, account/plan, used/remaining %, reset timestamp, last refresh, stale status) and increased `ghost:providers:list` timeout to 15s.
- Added `apps/desktop/scripts/build-rpm.mjs` (`pnpm package:rpm` via native `/usr/bin/rpmbuild` v6.1.0), `tests/openclaw-adapter.test.ts`, `tests/ollama-adapter.test.ts`, `tests/phase-2e-mvp.test.ts` (62/62 unit tests across 3 consecutive runs), `scripts/verify-phase-2e-acceptance.mjs` (process-tree RSS/PSS/CPU + 4 screenshots in `design/reviews/phase-2e/`), `verify:offline` script, and `docs/PHASE2_RELEASE_REPORT.md`.

### Phase 2D — Runtime Recovery, Reconnect, Resume & Release Preparation
- Added `RuntimeLifecycleState`, deduplicated `RuntimeRegistry.reconnect()`, and `closeOwnedClient()` (`apps/daemon/src/runtime/registry.ts`).
- Hardened `RunOrchestrator` quarantine (`sessionsWithUnconfirmedStop`) and added `inspectSession()`, `retryRun()`, and `reconnectRuntime()` behind `SESSIONS_INSPECT`, `RUNS_RETRY`, and `RUNTIME_RECONNECT` IPC/daemon routes.
- Added recovery banner (`Retry prompt`, `Reconnect runtime`, `New chat`) and usage refresh/reset timestamps in `App.tsx` and `RightPanel.tsx`.
- Prepared Fedora/Linux packaging (`apps/desktop/electron-builder.yml`, `apps/desktop/build/icon.svg`, `apps/desktop/scripts/bundle-daemon.mjs`, pinned `electron-builder@26.0.12`), durable quarantine persistence (`execution.quarantinedSessions.v1`) preserved on termination failure (`RUNTIME_TERMINATION_FAILED`), `RETRY_CONFIRMATION_REQUIRED` + two-step UI confirmation for tool-activity retries, `CodexAppServerAdapter.readThread()` (`thread/read`) + account ownership validation in `inspectSession()`, 25s daemon timeout for runtime reconnect/inspect, `tests/phase-2d-recovery.test.ts` (56/56 unit tests), `scripts/verify-phase-2d-electron.mjs`, `scripts/verify-packaged-appimage.mjs`, and opt-in 2-turn `scripts/verify-phase-2d-live.mjs`.

### Phase 2C — Live Tools, Interactive Approvals & Workspace Permissions
- Added SQLite migration `0004_durable_approvals` (`approvals` table) and durable approval lifecycle (`pending`, `resolving`, `approved`, `denied`, `expired`, `revoked`, `resolution_failed`) in `RunOrchestrator`.
- Unlocked verified `ask-approval` and `workspace` execution modes in `RuntimePolicyBroker.authorizeLiveExecution()` (`networkAccess: false`, `excludeSlashTmp: true`, `excludeTmpdirEnvVar: true`) while keeping `full-access` disabled.
- Updated `ApprovalCard`, `ChatComposer`, `App.tsx`, and `shared-types/ipc.ts` for `Approve once` / `Deny`, duplicate-click prevention, `argsHash` verification, and clear mock vs live approval labels.
- Added `tests/phase-2c-approvals.test.ts` (52/52 unit tests), `scripts/verify-phase-2c-ui.mjs` (3 screenshots in `design/reviews/phase-2c/`), and opt-in `scripts/verify-phase-2c-live.mjs` (`GHOST_BOT_RUN_LIVE_TOOLS=1`).

### Phase 2B — Live Codex Execution & Streaming
- Connected `CodexAppServerAdapter` to `RunOrchestrator` via `RuntimeRegistry.getExecutionAdapter()` and `RuntimePolicyBroker.authorizeLiveExecution()`, enforcing verified `0.172.0` Codex version, ChatGPT subscription auth, canonical workspace, and `read-only` mode for Phase 2B.
- Persisted `sessions.external_session_id` and `account_id` before `turn/start`, supporting same-thread `thread/resume` continuation, instruction composition (`bot.instructions` + `settings.personalization`), end-to-end `turn/interrupt` cancellation, and automatic denial of unexpected live approval requests (`approval.denied`).
- Updated `ChatComposer.tsx` and `App.tsx` for live read-only Codex execution while keeping `ask-approval` and `workspace` gated for Phase 2C.
- Added `tests/live-codex-execution.test.ts` (50/50 total unit tests) and opt-in `scripts/verify-phase-2b-live.mjs`.

### Phase 2A — Session, Run, Event and Message Persistence Foundation
- Documented [ADR 0006](docs/adr/0006-daemon-execution-foundation.md) and added SQLite migration `0003_execution_foundation` (`runs`, `run_events`, updated `sessions` and `messages` with `ON DELETE RESTRICT` and monotonic sequence/idempotency indexes).
- Added daemon-owned `RunStateMachine`, `RunEventStore`, `SessionRepository`, deterministic `mock-scenarios`, and `RunOrchestrator` with startup crash recovery (`interrupted` reconciliation), concurrency/idempotency enforcement, bounded message batching, and Phase 2A live inference guard (`LIVE_INFERENCE_DISABLED`).
- Added 11 Zod-validated IPC channels and daemon HTTP routes for sessions, messages, runs, cursor-based events, cancellation, and mock approval resolution.
- Replaced React's `setInterval` mock timer in `App.tsx` with daemon-owned sessions, persisted chat history, session switcher / `+ New chat` in `ChatHeader.tsx`, and `120ms` `afterSeq` cursor polling.
- Added `tests/execution-foundation.test.ts`, `scripts/verify-phase-2a-ui.mjs` (4 screenshots in `design/reviews/phase-2a/`), and `scripts/verify-phase-2a-electron.mjs`.

### Phase 1D — Settings & Runtime Bridge
- Added SQLite-backed `SettingsRepository` (`apps/daemon/src/settings/repository.ts`) with Zod schemas, atomic updates, corrupt JSON recovery, reset-to-defaults, and idempotent `localStorage` migration.
- Completed all 13 Settings sections in `SettingsModal.tsx` with explicit persisted, runtime-managed, read-only, and deferred Phase 3/5 classifications.
- Added daemon-owned `RuntimeRegistry` (`apps/daemon/src/runtime/registry.ts`) and `RuntimePolicyBroker` (`apps/daemon/src/runtime/policy-broker.ts`) with request deduplication, 30s cache, stale fallback, secret redaction, and version-bound Codex enforcement.
- Wired live Codex `0.172.0` account, model/effort discovery, and rate-limit windows into Electron IPC (`ghost:runtime:snapshot`) without inference or modifying `~/.codex`.
- Added `tests/settings-runtime.test.ts` (37/37 unit tests), `scripts/verify-phase-1d-electron.mjs`, `scripts/verify-phase-1d-ui.mjs`, and 5 review screenshots in `design/reviews/phase-1d/`.

### Phase 1C — Bot management, SQLite persistence, and Avatar Editor
- Added SQLite persistence in `@ghost-bot/daemon` using `node:sqlite` (`DatabaseSync`) + `drizzle-orm` ([ADR 0005](docs/adr/0005-node-sqlite-and-drizzle.md)) with `0700`/`0600` permissions, `PRAGMA foreign_keys = ON`, transactional migrations (`schema_migrations`), and single-time first-launch seeding.
- Added Bot CRUD (`list`, `create`, `update`, `duplicate`, `delete`, `setActiveBot`), audit logging, and directory picker IPC behind Zod validation (`packages/shared-types/ipc.ts`).
- Added full Ghost Avatar Editor (`BotEditorModal.tsx`) with 12 presets, 12-color palette, 4 eye styles, rotation, randomize, reset, 7-state preview, and strict custom SVG sanitization (`packages/avatar/svg-sanitizer.ts`) rendered via inert `<img>` data URLs.
- Added `tests/db-persistence.test.ts`, `tests/svg-sanitizer.test.ts`, `scripts/verify-electron-persistence.mjs`, and `scripts/verify-phase-1c-ui.mjs` (32/32 unit tests + real 3-launch Electron persistence E2E passing).

### Phase 1B — Main workspace UI & Phase 1A hardening
- Hardened Phase 1A daemon runtime dir (`0700`) and Unix socket (`0600`), exact URL/origin navigation checks, loopback-only dev URLs, WebContents + mainFrame IPC sender validation, version-bound Codex permission evidence, and enhanced Electron smoke verification; merged Phase 1A into `main`.
- Implemented the three-panel React workspace (`LeftSidebar`, `ChatHeader`, `MessageList`, `ChatComposer`, `RightPanel`, `DiffPreviewModal`, `SettingsModal`, `BotAvatar`) using `design/tokens.json` and all 12 `avatarPresets`.
- Added Light/Dark/System themes, `prefers-reduced-motion` support, draggable + keyboard sidebar resize/collapse, and Zod-validated UI preferences.
- Added `scripts/verify-phase-1b-ui.mjs` Playwright UI verification and captured 6 review screenshots in `design/reviews/phase-1b/`.

### Phase 1A — Desktop scaffold & Step 0 hardening
- Hardened `CodexAppServerAdapter` (same-thread run lock, `turnId` notification correlation, pre-`turnId` cancellation, boundary auth revalidation, `realpath` workspace canonicalization, pending approval revocation) and `verify-codex-live.mjs` assertions/symlink check; merged Phase 0 into `main`.
- Added pnpm workspace (`pnpm-workspace.yaml`, `pnpm-lock.yaml`), ESLint + TypeScript strict pipeline, and `@ghost-bot/shared-types/ipc` Zod contracts.
- Added `@ghost-bot/daemon` with Unix socket + Bearer token auth, centralized error normalization, secret redaction, and explicit `MockRuntimeAdapter`.
- Added `@ghost-bot/desktop` (Electron 36 + React 19 + Vite 6) with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, restrictive CSP, validated IPC, controlled navigation, and Fedora GTK3/Wayland support.

### Phase 0B & 0C
- Added reusable newline-delimited JSON-RPC 2.0 stdio client (`packages/runtime-adapters/json-rpc-client.ts`) with concurrent request correlation, server-initiated request handling, timeouts, `AbortSignal` cancellation, malformed payload resilience, and graceful shutdown.
- Added `CodexAppServerAdapter` (`packages/runtime-adapters/codex/codex-app-server.ts`) using an isolated persistent profile (`~/.config/ghost-bot/codex-profile`), ChatGPT subscription auth, live rate-limit normalization, streaming, cancellation, session resume, `argsHash`-bound approvals, and `excludeSlashTmp: true` workspace containment.
- Added 12 new offline unit tests (`tests/json-rpc-client.test.ts`, `tests/codex-adapter.test.ts`) bringing total offline tests to 16/16 passing.
- Added opt-in live Codex verification harness (`scripts/verify-codex-live.mjs`) and verified all Phase 0 exit gate criteria.
- Documented [ADR 0004](docs/adr/0004-codex-jsonrpc-and-sandbox-containment.md) and updated provider matrix, security, roadmap, progress, and test plan.

### Phase 0A
- Initialized the ghost-bot repository from the starter kit with the original offline prototype and avatar system.
- Added opt-in Codex App Server, OpenClaw Gateway and Ollama discovery probes.
- Added normalized model discovery, versioned runtime events and tested permission preflight.
- Documented provider evidence, SQLite design, security boundaries and the Phase 0 handoff.
