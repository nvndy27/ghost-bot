# Design: the one source for how Ghost Bot looks

This file and the code on the latest `main` describe the interface as it is now. If anything else disagrees (progress log, changelog, an old branch, an old screenshot, a chat summary), this file wins. The person's newest request wins over this file, and then this file changes with it.

## How to change the interface

1. Start from local `main`, which is the installed app (see `AGENTS.md`). Do not copy interface code from an older branch, worktree or backup.
2. Read the section for the screen here, look at its picture in `design/current/`, then read the component and its CSS as they are now.
3. Change only what was asked. Keep everything else on the screen as it is.
4. In the same commit, **replace** the text here that is no longer true. Do not add a second version, a date or "previously". Something removed on purpose goes in [Do not bring back](#do-not-bring-back). Replace the picture too if the screen looks different.
5. Before editing a CSS rule, search for its selector. When it is defined more than once, edit the last definition and remove what it overrides.

A new idea or style that the maintainer has not accepted yet belongs in its issue or PR, not here.

## Rules for the code
1. `apps/desktop/src/styles/tokens.css` is the single source of tokens. `design/tokens.json` mirrors it; `tests/design-system.test.ts` fails on any drift.
2. No hex colours in `apps/desktop/src/**/*.ts(x)`. Use `var(--gb-*)`. The test allowlist is limited to avatar identity palettes (`BotEditorModal`, `mockWorkspace`) and xterm canvas themes (`TerminalPane`, `TerminalFixture`), which need literal colours.
3. `tokens.css` and every other CSS file under `apps/desktop/src` (except the two test-only fixtures) have hex colours only inside the token blocks (enforced). The old `--wt-*` Ghost Terminal palette is retired; use `--gb-*`. New CSS uses the scale tokens below. Older rules still contain legacy raw values (half sizes such as 12.5px, 5/7/9px radii, black `rgba` shadows, avatar glow colours); migrate them only when you touch the rule.
4. Need something missing? Add the token to `tokens.css` and `tokens.json` and document it here first.

## Screens now

Dark theme pictures at 1440×900 are in `design/current/`. Sizes are in pixels at that window size.

| Screen | Picture | Code |
|---|---|---|
| Left panels | `chat.png`, `terminal.png` | `LeftSidebar.tsx`, `ProjectPanel.tsx`, `left-panel.css` |
| Bot chat | `chat.png`, `chat-light.png`, `chat-running.png` | `HeaderTools.tsx`, `ChatHeader.tsx`, `ConversationMenu.tsx`, `chat-bar.css`, `MessageList.tsx`, `ChatComposer.tsx`, `RightPanel.tsx`, `chat.css` |
| Group chat | `group.png` | `TeamDiscussionView.tsx`, `TeamWorkspaceView.tsx`, `TeamRightPanel.tsx` |
| Terminal | `terminal.png` (no project yet) | `Workspace.tsx`, `ProjectPanel.tsx`, `ProjectGitPanel.tsx`, `workspace.css`, `projectPanel.css` |
| Settings | `settings.png` | `SettingsModal.tsx` |
| New bot, new group, Add project | `new-bot.png`, `new-group.png` | `EditorParts.tsx`, `BotEditorModal.tsx`, `TeamEditorModal.tsx`, `NewDialog.tsx`, `editors.css` |

### Shell
The left panel is where the person chooses where they are; the right panel is what is inside it. Every bar at the top of a column is 48 high, controls are 32 high with radius 8, icon buttons are 32 with a 16px icon. A button with only an icon has an `aria-label` and a tooltip.

Title bar 42 high in three columns: logo and name on the left; the Chat / Split / Terminal switch always in the middle; Terminal's tabs (the open one always scrolled into view, no scrollbar) and launch buttons, then the window buttons, on the right. A status bar 26 high runs under every mode (`DesktopShell.tsx`, `.wt-globalbar`): on the left Terminal's branch and trust while Terminal or Split shows; on the right each plan's tightest limit as a meter with its percent (press for every window and reset), then the number of running terminals, which switches Split on and off. Split puts the chat and the terminals side by side with a handle between them: drag or arrow keys resize (20–80%), a double click halves it, and the share is kept. Chat, Split and Terminal share one right panel, the chat's (`.wt-right-host`): in Split and Terminal it sits at the far right. Its own column of icons folds and opens it, and stays when it is folded; there is no button for it in the title bar or the chat header. Terminal's projects step aside in Split. Left sidebar 240 (drag from 180 to 380; in a narrow chat, as in Split, at most 60% of it), right panel 340, both resizable and collapsible; the centre takes the rest. Near-black surfaces (`--gb-canvas` darkest, sidebar and panels one step up), hairline borders, one green accent, no gradients, colour mainly from the avatars.

- Keys: Ctrl+N new chat, Ctrl+K search, Ctrl+B sidebar, Ctrl+, Settings. A terminal keeps every key typed into it. In an open menu, Up, Down, Home and End move between its items (from the button that opened it too).
- Split below 1280px wide folds the right panel on the way in so chat and terminal keep their room; it can be opened again, and comes back by itself on leaving Split or widening the window. There the conversation list starts folded; its button opens it over the chat, and picking a chat, a press outside or Esc closes it, without changing the choice kept for wider windows. With the right panel open, chat and terminals share what it leaves by the divider's ratio, and opening a diff folds the panel. A chat under 420px wide leaves out the history arrows, the + menu and the project's name in its header, so its own name stays.

### Left sidebar in Chat
Search, a filter (All, GitHub, Local) and + (new bot, group or project) on top; then two sections, **Projects** and **Personal**. Private tasks come last, only while there are some.
- A project is a row with its coloured letter, its name in bold and an arrow. Open, a rail in the project's side holds its branch with the number of worktrees (pressing it lists at most 8; one opens in Split), then its Bots, then its Groups. New chat and More (new bot or group, archived, rename, remove) show on hover or focus. A project with nothing in it offers New bot.
- Personal holds the bots and groups that belong to no project, with Archived and + on its heading.
- A bot or group is one row of 36: face, name, then unread, a warning mark while an approval waits, a pin, or a group's member count. More has every action, and Move up and Move down where the order can change.
- Settings is at the foot; an update adds its button there.

### Bot chat
- The bar over the chat, for a bot and a group alike (`HeaderTools.tsx`): sidebar, Back and Forward, then from the left edge the project's letter, `/`, the face and the name with an arrow; New chat and the bell on the right. Back and Forward go through each chat opened (a bot's chat or a group), and a deleted chat drops out of them.
- The bell lists what needs the person first (approvals, terminals with a question), then what runs, each row going to its place, then Claude, Codex or Antigravity when signed out, with Sign in. Its dot is on only for something that waits or a provider signed out; with nothing it says "Nothing is waiting or running".
- Pressing the name opens the bot's chats (`ConversationMenu.tsx`). The menu has two tabs with their numbers, Chats and Archived, each with a search by name. A row is one line: name, time, and Rename, Archive, Delete (or Restore, Delete) always there at 35% strength, full on hover or keyboard focus. Saving an empty name says "Give the chat a name." under the box; Esc cancels the rename only. An archived chat opens read-only in a dialog with its messages, their steps and "Restore to write". The menu opens under the name, from its left edge. New chat stays beside the tabs on both, so the bar does not move; "Delete all archived" at the end of Archived.
- Deleting always asks first, with the name of the chat or the number of chats, "You can't undo this", and the focus on Cancel. A refusal is shown in that dialog. Archiving does not ask: a bar says "Moved to Archived" with Undo and View archived, and goes after 8 seconds. A chat that is still replying asks "Stop the reply, then archive?" in its row, and its Delete button says "Stop and delete"; both stop the reply first; the row follows a reply that starts or ends while the menu is open. Archiving a group shows "Archived Name" with Undo under the header of whatever is on screen; Archived groups lists each with its date and members. A banner about a choice not made ("Permission mode not changed.", "Nothing to compact yet") goes after 5 seconds; errors stay until dismissed. Retry prompt is off from the first press until the retry has started or failed.
- A bot has at most one empty chat from New: pressing it again opens the same one.
- The person's messages are tinted bubbles on the right. A bot has its avatar outside the text, then name and time, and everything it says on one left edge with no bubble.
- While a bot works, a line under the reply shows what it is doing and a timer from 1s: `Thinking 12s`, `Running Bash 1m 20s`. The timer never restarts within a reply. When the reply ends, `Worked for 2m 51s` stays above it.
- Reply text flows in steadily, catching up within about half a second, and keeps flowing to its end after the reply is done. Reduce motion shows it at once.
- Every menu and pick list (row menus, permission, provider and model lists) moves with Up, Down, Home and End from its button, starting at the chosen item; Esc closes it and gives the focus back to the button. Ctrl+N puts the cursor in the new chat's box.
- Finished tool steps fold to "Ran N steps". Each step names what it touched (the file, the command); a step that returned something has an arrow at its right end and opens to show it (the last 4,000 characters, masked like terminal text), a failed step is open with its error. A decided approval keeps its command, with Approved or Denied under it. Copy and Save to memory sit under the message.
- A queued message is edited on its own row (Enter saves, Esc cancels), so the text in the box stays. Send to terminal pastes into an idle shell by default (the one used last first, never an agent if a shell is free), offers the other panes in a list beside it, and names the pane it pasted into.
- A prompt for a terminal is a card: one line with the target and state, buttons below while there is something to do, always with 12px between them and the heading. Its preview shows the last three lines that matter: no tips, empty `>` prompt, rules or mode line.
- An agent terminal that waits shows a card above the message box (`TerminalQuestionCard.tsx`): the terminal's name, the words of the question, the whole command in a code box, one equal full-width button per option, and a quiet "Open terminal". No option is highlighted. A password, code or token, a command cut off on screen, or a box not read for certain has no answer buttons, one line that says so, and "Open terminal" as the main button. Several cards scroll inside half the height of the chat.
- A file named in a reply, as a link or in code (`src/a.ts`, `src/a.ts:12`, `a.ts#L12`, `data.csv`), is a dotted link: pressing it opens the file in Files with that line selected and scrolled into view. A path outside the bot's project says so. A linked file the chat can show (`LinkedFile.tsx`: mp3, wav, mp4, webm, ipynb, csv) is a card under the paragraph that names it: `›`, icon and file name, open at first and foldable. Players never start by themselves. A notebook is read only, its HTML is named but not shown, and it scrolls inside 480px. A table shows 200 rows and 50 columns inside 320px and says when more was left out. A failure is one line in the card. Other files stay links.
- Composer: attach and + first, then one model picker (`ModelPicker.tsx`): the trigger shows the provider's mark, model and effort, or the step still needed while the provider is not ready ("Add API key", "Authorize API use", "Connect account"); its popover has providers with their status on the left, and on the right the models, an effort gauge with exactly the levels the chosen model reports (a dot marks the provider default) and the Fast switch where the plan has it. Every list comes from discovery; nothing is written into the picker. A provider that cannot answer shows why above the models with the buttons that fix it: Install (Codex not installed: pastes `npm install -g @openai/codex` into an idle terminal, or copies it), Sign in (opens Accounts) and Check again. Then permission mode and the round Send button on the right. Send becomes Stop while the bot works, and says "Stopping…" at once. A waiting message offers "Stop and send". Auto and Bypass are in the warning colour. The permission menu is tall enough for all five modes. Settings' default permission uses the same list and names; Auto there asks the same system box first, and Bypass is chosen per bot. "Open Preview & Browser" in + opens the Browser tab even when the panel is already open. Text size and column width are in the + menu.
- While a Claude or Codex bot works, sending adds the message to that reply; it shows above the reply, marked "Added while working". Other bots, and messages with files, wait in the queue.
- Right panel (`PanelShell.tsx`, `styles/right-panel.css`): a 48px row of panes on top, the body, a 44px foot, and a 48px column on the right with the tabs Overview, Browser, Changes, Files and Sessions (icons; the name is the tooltip) and Collapse panel at the bottom. Only the chosen tab is in the Tab order; arrow keys, Home and End move between them. Collapsed, the column stays: the panes as icons, the tabs, Open panel; pressing any of them opens the panel there.
- The panes are the chat, then the terminals of its project (`panelCell.ts`). The shown one has its name, the others only their icon, with a yellow dot for needs you and a green one for working. Picking a pane changes the panel, never the centre; focusing a terminal or the chat in Split picks it. Terminal has no row, since its panes are listed on the left: the panel follows the pane used last. Everything in the panel is about the folder of the shown pane.
- Changes, Files and Sessions are Terminal's own bodies drawn inside the panel (`TerminalSection`), so every screen works the same; opening a file, a diff or a session switches to Split. A group has the same panel.
- Overview says only what the centre does not: the conversation's or the terminal's task as title, when the last work ended and how long it took, a yellow line for a terminal that waits (its question; the arrow goes to that terminal), In progress only while something runs (a delegated task's row opens its task chat), the project (opens Ghost Terminal), the branch only when it is another worktree, and up to eight changed files, each opening its diff in Changes. The foot has the context window as a ring with its percentage, Compact while there is something to compact, and Configure.
- Browser tab: at most four tabs, so + is off at four. A link that opens a new tab opens in the next isolated tab (in four tabs, in the same one). The console shows each message's text and level to the person; nothing sends it to a bot. A screenshot has Save, Copy, Attach to chat and Dismiss.

### Group chat
Uses the bot chat's messages, replies, composer and bar. The name opens the other groups and bots of the project, and Edit group; the Discussion / Group run switch stands beside it. A group keeps one conversation, so it has no New chat. The app says "group" everywhere, never "team". Each reply shows the bot's name, model and the turn's time, with Copy and Save to memory (into that bot's memory) under it. Names are shown instead of bot ids, in the @ list and in messages; two bots with one name read "Dev (1)" and "Dev (2)". Each bot's reply is shown while it is written. Below them: "Discussing, waiting for A, B" (those that have written nothing yet), then "Writing", with the timer; each reply keeps its own "Worked for". The right panel's Overview has the group's name with "Discussion", or the steps done, time and a 4px bar with one part per step while there is a run; what needs review; Members with their count and Add member (opens the group editor); then the project and its changed files. A member row is 48 high: avatar, name, a crown for the lead, the model in this group with its effort and Fast, and the permission; during a run, the member's step instead. The foot has Refresh and Configure. Pressing a member opens their permission (the bot's own, everywhere) and their model, effort and Fast (only where the model offers it) in this group; effort levels use the composer's names (Extra, Ultra); provider and account are folded; Save shows only after a change. Typing `@` in the box lists members whose name starts with what follows, A to Z, then those where a later word does; arrows move, Tab or Enter picks, Escape closes. The box stays open while the group replies: Enter queues the message (listed over the box, each edited on its own row or removed, the same rows as in a bot's chat) and the queue is sent in order when the group is done; a row sent while it was being edited gives the new text back to the box. The draft, the queue and a Group run's goal stay per group while the app is open; a queue left behind goes on when the group is opened again. Approvals a run or a private task waits on are pinned right over the box in both Discussion and Group run, never only in a side view.
- Task and step states are plain words (`taskStatus.ts`): Working, Waiting for approval, Cancelled (also for a task stopped with its run), Done; a private task step reads "private task", the lead's last step "summary", parts are numbered by their place, and no inner key, state code, session id or "0 tokens" is shown. A run's own first step is listed only when it failed. Messages of a run show their time. A private task waiting for approval says so in its header, avatar and progress line, never Working. Private Tasks in the sidebar has Clear finished, which hides finished tasks there; their chats stay reachable from the group. Deleting a bot from the sidebar names the groups it leaves.
- Group run: Preview plan lists the steps, one part per member other than the lead, then the lead's summary, within Steps per run (the run's own first step counts). Each step can change member and request, be removed, or be added before the summary, and the parts renumber in their names and in the requests nobody rewrote; the daemon checks the plan again after each change, and Start runs that plan for the same goal.
- Bot and group editors: closing with unsaved changes asks "Discard unsaved changes?" (Keep editing, Discard). The bot editor's Permission offers Auto where the provider allows it; switching provider keeps the model, effort and permission the new one still offers; choosing another folder moves the bot to the project that holds it. Steps per run is at least 2.

### First launch
- One question, "What may Ghost Bot do without asking?", with Ask every time and Allow ticked. Allow ticked saves at once: the system box confirms only later changes in Settings, and Auto, which this question never offers. Escape answers Ask every time.

### Terminal
- Left: search (projects and terminals), the filter (All, GitHub, Local) and Add project; then a tree of project and worktree, with one menu per project and per linked worktree. A worktree has two lines, the branch with a `primary` or `locked` tag and the folder, then its terminals row. Worktrees without a project of their own fold under "N more worktrees", with a filter when there are more than six.
- Under a worktree its terminals are one wrapping row: per kind (Claude, terminal, Codex, Antigravity) its icon, then each state with its number: spinner for running, yellow triangle for needs you, red cross for ended (stopped or disconnected: there is no exit code to tell a crash from a normal exit), hollow circle for idle (a new terminal), green check for done. Kinds and states with none are left out. Pressing a number opens the next terminal in it; its tooltip has their names.
- **Running terminals**, at the foot of the panel, lists every live terminal of every project with a line each: kind, task, name and state in words; those that need the person come first. Pressing one goes to it. The heading folds the list, and the choice is kept. The Terminal button in the title bar has a dot while one works (green) or waits (yellow), with the words in its tooltip.
- A terminal or agent is started from the title bar (`+` for shells, then one icon per agent), which stays there while a file is open. Do not add a second New terminal button on the left. Claude Code or Codex not installed keeps its icon there at 45% strength; pressing it says the npm command that installs it. At nine terminals the status bar adds Close idle…, which asks the system which shells have nothing running, names them and closes them after a yes; never an agent. A command that prints nothing counts as running in the project list. The Workspaces menu picks a layout; those the person added have Rename (Enter or leaving the box saves, Esc cancels) and Remove, which asks first while there are terminals in it.
- Each project folds with a press on its row, is open at first, and stays as it was left. Folded, it hides its worktrees and shows the same row for the whole project.
- Centre: tabs and split panes. Branch and terminal trust are in the app's status bar. "Agent terminals not reopened" is a 40-high row over the panes, which start below it. When one of them stands in another project or workspace, "Show the one in <project>" goes there. A pane that was not reopened offers Try again (resume), Start a new one and Remove; Antigravity cannot resume, so it has no Try again.
- A project whose folder changed or went missing offers Reconnect folder (title bar, Settings, Git and the empty state). The same folder is checked again; the same folder found elsewhere on that disk is taken as where it went after a move or rename, any other one (a copy, a clone) asks "Use a different folder?" first (Cancel is the default): the project keeps its id, its bots' folders inside it follow, and terminal trust is asked again.
- Right: the shared right panel (see Chat), about the pane used last. Changes and Files show the selected worktree.
- New worktree checks the branch name against Git's rules while it is typed, and New project checks the folder name; a failure says the real reason (folder exists, no permission, Git missing, already a project) and otherwise the error itself.
- Changes (`ProjectGitPanel.tsx`): Changes / History, then the branch. Stage and Unstage of one file act at once, with no system box; Stage all, Commit and Push still ask. Files are split into **To stage** and **Staged**, in rows of 36: the letter of the change, file name, folder, one button. Long paths never scroll sideways or push buttons out. The message box, Commit and Review push stay at the foot of the panel. Write with AI, the spark in the box, fills the commit message: one English Conventional Commits line from the provider and model chosen in the chat composer, over the staged diff (`electron/commit-message.ts`).
- Files (`ProjectFilesPanel.tsx`): Find a file and Reload over the tree. A yellow dot marks a changed file and the folders above it. Find a file searches names and paths of the whole project (not `node_modules`), 100 at most, and says when the project was too large to read whole.
- Sessions: Workspace / Project / All, then two-line rows: provider icon, title, folder or summary, and the day, or a green Open for one that is running here.
- Diff notes (`DiffNotes.tsx`): in the diff of an uncommitted file, the number gutter of a line shows **+** on hover or focus; press it, drag over lines or Shift+press to pick several lines of one hunk, or use the keyboard (Tab into the diff once, arrows move, Shift+arrows pick more, Enter or C writes). The note editor sits under the last picked line: Ctrl+Enter saves, Enter is a new line, Esc cancels and asks first when text was typed. A saved note is a flat card under its line (line numbers, plain text, Edit, Delete); one whose code is gone or found twice sits above the diff with an **Outdated** tag and its old lines, never on a guessed line. A file with notes says how many in the file list. While there are notes, a bar under the diff and under the file list says `3 notes in 2 files`, with **Add to chat with <bot>** and **Clear** (asks once). Add to chat puts every note after the open bot chat's draft, switches to Split and puts the cursor at its end; it sends nothing. A group or task chat turns it off with the reason, and a bot in another project gets a reminder. Diff lines are about 18px high, under the 28px target, so the whole gutter is the hit area.
- Files opens as two columns, Explorer and Editor / Preview, each scrolling by itself, with Explorer at 25% and collapsible. Closing the panel keeps the draft, the selected file and unsaved edits.

### Settings
A 940 x 700 window (`SettingsModal.tsx`, `styles/settings.css`): a 200-wide menu with a search box on the left, one page on the right, no tabs inside a page. Pages, under three captions: App (General, Terminal, System), Accounts (Accounts & usage), Bots (Permissions, Memory & documents, MCP & skills, Routines).
- Search finds a setting by its name or by other words for it (`settingsSearch.ts`); choosing one opens its page and puts the focus on it. A new setting gets a line there and the same name in `data-setting`. Escape clears the search first, then closes Settings.
- A page is rows with a line under each, not cards (`SettingsParts.tsx`): what it is on the left, one control on the right. A choice of two to five is a segmented group, on or off is a switch. Rare actions of a row are under More; Delete, Archive, Remove and Reset ask in the row itself, with the focus on Keep.
- Every bot reads Response style and Default instructions; the text is saved when the box is left or Settings closes.
- Accounts & usage: one row per provider with the limit nearest its end; open, it has every limit, the accounts, and CLI setup. The usage popover in the status bar shows the same limits.
- Permissions: what Ghost Bot does without asking, the mode of new bots (full access is chosen per bot), and terminal access by project. A folder that moved has Reconnect folder in place of its switch.
- Memory & documents: one table of switches, with a column for notes and one for documents, then the list of one owner (all bots, one bot, or a bot's project). If a list fails to load the old one is cleared, never shown under the new owner.
- An MCP server or skill that is not trusted says Needs trust. Review shows the command before Trust this program.
- Routines: Run now reports that the run was queued (or is already waiting), never that it ran. Restore brings an archived routine back off. Times are in this computer's clock.
- Only settings the app acts on are shown: Diagnostics logging, Redact extra diagnostic details and Local audit retention were stored but never used, so they are hidden.
- Copy buttons say Copied for two seconds (`CopyButton.tsx`). Esc while renaming an account cancels the rename, not Settings. A sign-in the person cancels shows no error. Errors everywhere go through `errorText()` (`userText.ts`): no "Error invoking remote method", no error class, no raw codes.

### New bot and new group
An 820-wide window in two parts (`EditorFrame`): the look on the left, 264 wide; on the right "Start from" chips, the fields, and a foot with Cancel and the main button.
- Bot look: the face, Surprise me, Import SVG and Reset look, then shapes, colours, eyes, tilt and Animate. Fields: name, role in one line, how it should work, then rows for Model (the composer's picker), Permission (a segmented group, or a menu when the provider has more modes) and Project. A folder outside a project is chosen with the folder button.
- Group look: Members (the faces of who is in it), Shape or Image. Members reply from top to bottom: drag a row, or press Up and Down on its handle. A row has the model, the permission, the crown of the lead and Remove; bots not in it are chips to add. The permission belongs to the bot, so it is saved at once and its menu says "Applies to <bot> everywhere".
- A new group takes its members' project when they share one. Run limits are folded with the main value on the right; a number out of its range goes to the nearest end. "Change linked project" in the chat's + menu opens the bot's form at Project.
- Menus inside a form close first on Escape; the next Escape closes the form, and asks when something changed.

### Add project and confirmations
- Add project (`NewDialog.tsx`) is 480 wide with four tiles: Open folder, From GitHub, New project, Worktree. Below them only the fields of the chosen one.
- A question in the page is `AskDialog`: what will happen, what is kept, Cancel with the focus.
- Auto, Skip permissions, removing a project and removing a worktree are asked in a window of the main process (`electron/mode-confirm.ts`), so the page that shows bot output can never answer. Cancel has the focus, Escape is Cancel.

### Deleting and archiving
- Delete in Edit bot never deletes on its own: the whole foot becomes the question (`DeleteBotAsk`), naming the bot, how many conversations go with it and the groups it leaves, with Keep bot focused and Delete bot at the far right, away from where Delete was. A second click of a double-click is ignored.
- Archive group in the sidebar menu archives at once, with Undo; in Edit group Keep group takes the place of Archive group with Confirm archive beside it, so a double-click never archives. After an archive the chat shows "Archived <name>" with Undo. Archived beside Personal, and in a project's menu, lists its archived groups, each with Restore and Delete; Delete turns the row into the question (Cancel focused, Delete forever lower down) and only an archived group can be deleted.

## Do not bring back

- An icon that swaps Discussion and Team run, or a More menu in the group header. The labelled switch replaced them.
- Token limits for groups.
- A "Context" or "Details" tab, a "Worktree" title, or a second row of tabs in the right panels. Overview replaced them.
- Bot activity, a Terminals list, saved-memory counts, provider names, or a preview of the last artifact in the right panel; the chat and the pane row have them.
- Terminal output attached to chat messages without the person asking, or shown as raw context in the chat.
- API-key and local providers in the composer, bell or bot form, except for a bot already using one.
- The system dialog for Auto, Skip permissions and removing a project or worktree. Ghost Bot has its own window, outside the chat page.
- A panel button in the title bar, a separate Conversations section, or a + menu in the chat's bar.
- A separate System Terminal button.
- A preview of terminal output in the right panel.
- A full-width "Open in Ghost Terminal" button in the right panel; the project's row does it.
- A spinner on a step after its reply has ended.
- A Plan usage card in the right panels; the status bar carries plan limits.
- Separate Provider, Model and Effort menus in the composer; the model picker replaced them.

## Tokens
| Group | Tokens | Notes |
|---|---|---|
| Surface | `--gb-canvas` `--gb-sidebar` `--gb-panel` `--gb-surface` | Dark and light values differ; see `tokens.css`. |
| Text | `--gb-text` `--gb-muted` `--gb-on-accent` | Muted text is for secondary info and descriptions only. |
| Line | `--gb-border` | 1px, translucent so it works on every surface. |
| Interaction | `--gb-surface-hover` `--gb-surface-active` | Hover and selected backgrounds. |
| Status | `--gb-accent` `--gb-accent-fill` `--gb-success` `--gb-danger` `--gb-warning` | Accent is the only brand colour. Never use colour alone to show status; add an icon or label. `--gb-accent-fill` is the background for filled buttons and badges whose text is `--gb-on-accent`; use `--gb-accent` only for text, borders and focus. All text and status colours must reach WCAG AA 4.5:1 on their surface; `tests/design-system.test.ts` checks the token pairs. |
| Type | `--gb-text-2xs` 11 · `-xs` 12 · `-sm` 13 · `-md` 14 (body) · `-lg` 16 | System sans, line-height 1.5. Section labels: 11px, 600, uppercase, 0.05em tracking. |
| Space | `--gb-space-1..5` = 4 · 8 · 12 · 16 · 24 | 8px grid with a 4px half step. |
| Radius | `--gb-radius-sm` 6 · `-md` 10 · `-lg` 16 · `-pill` 999 | Controls 8px, cards 10–12px, modals and composer 14–16px. |
| Shadow | `--gb-shadow-sm` `--gb-shadow-md` | Only for floating layers (popovers, modals, composer in light mode). No shadows on flat cards. No gradients. |
| Motion | `--gb-duration-fast` 120ms · `--gb-duration-base` 160ms · `--gb-ease` | Colour, background and opacity transitions only. Everything must honour reduced motion (OS setting and the manual toggle in Settings). |
| Sizing | `--gb-icon-xs..lg` 14–20 · `--gb-icon-btn-size` 32 · `-md` 36 · `--gb-chat-column` 1040 (760 when the person picks Narrow) · `--gb-chat-text` 14 (13 or 16) | Chat messages and composers share `--gb-chat-column`. |
| Avatar | `--gb-avatar-eye` | White eyes on every avatar colour. |
| Accent tints | `--gb-accent-soft` `--gb-accent-line` | Selected or highlighted background and its border, derived from `--gb-accent`. |

## Components
Each interactive component has: default, hover, `:focus-visible` (2px accent outline, 2px offset), disabled (48% opacity, `not-allowed`). Add loading or error states only where listed.

| Component | Class or file | Variants and states |
|---|---|---|
| Button | `.gb-btn` | 32 high. `.gb-btn-primary` / `-accent` (one per view), `.gb-btn-outline`, `.gb-btn-danger`, `.gb-btn-danger-fill` (the button that deletes, in a dialog), `.gb-btn-sm`. |
| Segmented group | `.gb-seg` | Segments 28 high, 2px inside the frame; `aria-pressed` or `aria-selected` marks the chosen one. |
| Row | `.gb-list-row` | 36 high for bots, groups and menu items; `--sm` is 32 for projects, files and pull requests. `aria-current` or `aria-selected` marks the chosen one. |
| Menu surface | `.gb-menu` | 4px under its button, 8px above when it opens upwards. Left edges line up, or right edges when it would leave the window. |
| Group mark | `.gb-group-tile` | The square behind members' faces, the people icon or the chosen picture. |
| Switch | `input[type=checkbox][role=switch]` | 34×20. Native checkbox elsewhere uses `accent-color: var(--gb-accent)`. |
| Icon button | `IconButton.tsx`, `.gb-icon-btn` | `--md`, `--outline`, `.active`. Needs an `aria-label`. |
| Text input and select | `.gb-input`, `.gb-select` | 32px high, 8px radius. Error: red border plus `role="alert"` message below. Windows draws a select's open list from Electron's native theme, so the app sets it to its own theme (System follows Windows). |
| Setting row | `SettingsParts.tsx`, `.gb-set-row` | At least 48px high, one line under it, control on the right; a small muted line only when the name is not enough. |
| Card | `.gb-card` | Flat, 1px border. Used for tool progress and approvals. |
| Badge | `.gb-badge` | Always with a text label. |
| Status dot | `StateDot`, `.gb-set-state` | Green, yellow or grey dot, always with a word. |
| Modal | `.gb-modal`, `.gb-modal-backdrop`, `.gb-modal-head` | Focus trap and Escape via `useModalDialog`. |
| Menu | `Menu.tsx` (`MenuButton`, `MenuItem`) | The menu surface with its button. Closes on Escape and outside click, focus back on the button. |
| Question | `AskDialog.tsx` | See Add project and confirmations. |
| Conversation | `styles/chat.css` | One left edge for everything a bot says (`--gb-chat-indent`); the person's bubble is the only tinted surface. `--gb-chat-text` and `--gb-chat-column` follow the reading settings in the composer menu. Cards that wait for the person get the accent edge and their main button first. Actions sit under a message in a row that keeps its height. |
| Composer | `ChatComposer.tsx`, `.gb-composer` | Controls bottom-left, send bottom-right. Width `--gb-chat-column`. |
| Avatar | `BotAvatar.tsx` | Idle, thinking, working, approval, sleeping, completed, error. |
| Workspace state | `WorkspaceState.tsx`, `.gb-state` | Kinds: `no-project`, `loading`, `error`, `denied`, `empty`. One icon, a title, a short reason and at most one primary action (`workspaceStates.ts` picks the content). `compact` for sidebars and inspectors. Errors and denied use `role="alert"`, the rest `role="status"`. |
| Diff text | `DiffText.tsx`, `.gb-diff` | Unified diff with tinted add, remove and hunk lines. The +/- marks stay visible so colour is not the only cue; plain commands are never tinted. Long lines scroll sideways. Line numbers come from CSS so copying leaves them out. With notes (`.gb-diff--notes`) it is a `div` per line instead of a `pre`, so a note card or editor can follow any line. |

## Avatar system
Original SVG shape library: Ghost, Chief, Developer, Researcher, Creative, Assistant, Automation, Observer, Writer, Security, Analyst, Personal. Two eyes are shared identity; choose shape, palette, eye style, tilt, animation. Store JSON config; use SVG and CSS rather than generated PNG per combination. States: idle blink, thinking sway, working bounce, approval pulse, sleeping narrow eyes, completed happy, error stable warning; never use animation as sole status. Custom PNG/WebP/SVG uploads must be validated and SVG sanitized/re-encoded. Use 24–40px avatars in sidebar and 80–128px in editor. Keep own identity, do not copy Grok original assets. Production component (`apps/desktop/src/components/BotAvatar.tsx`) supports accessible labels, `prefers-reduced-motion`, and manual reduced-motion toggle.

## How the result is judged

Clear next action in three seconds, one main button per area; hierarchy from size, weight and spacing before borders; edges within 1px; shared components and tokens; no repeated or technical text; empty, loading, error, long-text, many-item, narrow, dark and light states; keyboard use, visible focus, 4.5:1 text contrast and targets of at least 28px. Say which of these were checked, and how.

## Known gaps
- Raw px sizes, radii and black `rgba` shadows remain in older CSS rules and are not enforced yet.
- Some selectors are still defined in more than one place in `tokens.css` and `workspace.css`. Merge them when you touch them.
