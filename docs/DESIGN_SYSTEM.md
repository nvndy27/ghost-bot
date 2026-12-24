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
| Bot chat | `chat.png`, `chat-light.png`, `chat-running.png` | `ChatHeader.tsx`, `MessageList.tsx`, `ChatComposer.tsx`, `RightPanel.tsx`, `chat.css` |
| Group chat | `group.png` | `TeamDiscussionView.tsx`, `TeamWorkspaceView.tsx`, `TeamRightPanel.tsx` |
| Terminal | `terminal.png` (no project yet) | `Workspace.tsx`, `ProjectPanel.tsx`, `ProjectGitPanel.tsx`, `workspace.css`, `projectPanel.css` |
| Settings | `settings.png` | `SettingsModal.tsx` |
| New bot, new group | `new-bot.png`, `new-group.png` | `BotEditorModal.tsx`, `TeamEditorModal.tsx`, `editors.css` |

### Shell
Title bar 42 high in three columns: logo and name on the left; the Chat / Split / Terminal switch always in the middle; Terminal's tabs and launch buttons, then the window buttons, on the right. A status bar 26 high runs under every mode (`DesktopShell.tsx`, `.wt-globalbar`): on the left Terminal's branch and trust while Terminal or Split shows; on the right each plan's tightest limit as a meter with its percent (press for every window and reset), then the number of running terminals, which switches Split on and off. Split puts the chat and the terminals side by side with a handle between them: drag or arrow keys resize (20–80%), a double click halves it, and the share is kept. Chat, Split and Terminal share one right panel, the chat's (`.wt-right-host`): in Split and Terminal it sits at the far right. Its only show/hide button is in the title bar, before the window buttons, in every mode (none inside the panel or the chat header); Terminal's projects step aside in Split. Left sidebar 240 (drag up to 520; in a narrow chat, as in Split, at most 60% of it), right panel 340, both resizable and collapsible; the centre takes the rest. Near-black surfaces (`--gb-canvas` darkest, sidebar and panels one step up), hairline borders, one green accent, no gradients, colour mainly from the avatars.

- Keys: Ctrl+N new chat, Ctrl+K search, Ctrl+B sidebar, Ctrl+, Settings. A terminal keeps every key typed into it. In an open menu, Up, Down, Home and End move between its items (from the button that opened it too).
- Split below 1280px wide folds the right panel on the way in so chat and terminal keep their room; it can be opened again, and comes back by itself on leaving Split or widening the window.

### Left sidebar in Chat
Search, then three foldable sections: Projects, Conversations, Groups, each with its add button on the right. An open project lists its bots, groups, then its Git worktrees under a foldable Branches header with their count (kept per project; branch, `primary` tag, a warning dot when the folder is unavailable, at most 8); pressing one opens it in Split. A row has the avatar, name, last message or role, and time. Pin and More replace the time on hover. Settings is at the bottom.

### Bot chat
- Header 46 high: sidebar, back, forward, New chat and Create (+: new bot, group or project) on the left; Back and Forward go through each chat opened (a bot's chat or a group), and a deleted chat drops out of them; avatar and name in the centre; running tasks, More and the bell on the right. The bell lists only Codex, Claude and Antigravity.
- The arrow after the bot's name is always there (`ConversationMenu.tsx`). Its menu has two tabs with their numbers, Chats and Archived, each with a search by name. A row is one line: name, time, and Rename, Archive, Delete (or Restore, Delete) always there at 35% strength, full on hover or keyboard focus. Saving an empty name says "Give the chat a name." under the box; Esc cancels the rename only. An archived chat opens read-only in a dialog with its messages and "Restore to write". The menu opens centred under the name. New stays beside the tabs on both, so the header does not move; "Delete all archived" at the end of Archived.
- Deleting always asks first, with the name of the chat or the number of chats, "You can't undo this", and the focus on Cancel. A refusal is shown in that dialog. Archiving does not ask: a bar says "Moved to Archived" with Undo and View archived, and goes after 8 seconds. A chat that is still replying asks "Stop the reply, then archive?" in its row, and its Delete button says "Stop and delete"; both stop the reply first. A banner about a choice not made ("Permission mode not changed.", "Nothing to compact yet") goes after 5 seconds; errors stay until dismissed. Retry prompt is off from the first press until the retry has started or failed.
- A bot has at most one empty chat from New: pressing it again opens the same one.
- The person's messages are tinted bubbles on the right. A bot has its avatar outside the text, then name and time, and everything it says on one left edge with no bubble.
- While a bot works, a line under the reply shows what it is doing and a timer from 1s: `Thinking 12s`, `Running Bash 1m 20s`. The timer never restarts within a reply. When the reply ends, `Worked for 2m 51s` stays above it.
- Reply text flows in steadily, catching up within about half a second, and keeps flowing to its end after the reply is done. Reduce motion shows it at once.
- Finished tool steps fold to "Ran N steps". Each step names what it touched (the file, the command) and opens to show what it returned; a failed step is open with its error. A decided approval keeps its command, with Approved or Denied under it. Copy and Save to memory sit under the message.
- A queued message is edited on its own row (Enter saves, Esc cancels), so the text in the box stays. Send to terminal pastes into an idle shell by default (the one used last first, never an agent if a shell is free), offers the other panes in a list beside it, and names the pane it pasted into.
- A prompt for a terminal is a card: one line with the target and state, buttons below while there is something to do, always with 12px between them and the heading. Its preview shows the last three lines that matter: no tips, empty `>` prompt, rules or mode line.
- An agent terminal that waits shows a card above the message box (`TerminalQuestionCard.tsx`): the terminal's name, the words of the question, the whole command in a code box, one equal full-width button per option, and a quiet "Open terminal". No option is highlighted. A password, code or token, a command cut off on screen, or a box not read for certain has no answer buttons, one line that says so, and "Open terminal" as the main button. Several cards scroll inside half the height of the chat.
- A file named in a reply, as a link or in code (`src/a.ts`, `src/a.ts:12`, `a.ts#L12`, `data.csv`), is a dotted link: pressing it opens the file in Files with that line selected and scrolled into view. A path outside the bot's project says so. A linked file the chat can show (`LinkedFile.tsx`: mp3, wav, mp4, webm, ipynb, csv) is a card under the paragraph that names it: `›`, icon and file name, open at first and foldable. Players never start by themselves. A notebook is read only, its HTML is named but not shown, and it scrolls inside 480px. A table shows 200 rows and 50 columns inside 320px and says when more was left out. A failure is one line in the card. Other files stay links.
- Composer: attach and + first, then one model picker (`ModelPicker.tsx`): the trigger shows the provider's mark, model and effort, or the step still needed while the provider is not ready ("Add API key", "Authorize API use", "Connect account"); its popover has providers with their status on the left, and on the right the models, an effort gauge with exactly the levels the chosen model reports (a dot marks the provider default) and the Fast switch where the plan has it. Every list comes from discovery; nothing is written into the picker. A provider that cannot answer shows why above the models with the buttons that fix it: Install (Codex not installed: pastes `npm install -g @openai/codex` into an idle terminal, or copies it), Sign in (opens Accounts) and Check again. Then permission mode and the round Send button on the right. Send becomes Stop while the bot works, and says "Stopping…" at once. A waiting message offers "Stop and send". Auto and Bypass are in the warning colour. The permission menu is tall enough for all five modes. Settings' default permission uses the same list and names; Auto there asks the same system box first, and Bypass is chosen per bot. "Open Preview & Browser" in + opens the Browser tab even when the panel is already open. Text size and column width are in the + menu.
- While a Claude or Codex bot works, sending adds the message to that reply; it shows above the reply, marked "Added while working". Other bots, and messages with files, wait in the queue.
- Right panel: one row of icon tabs (the name is the tooltip): Details, Browser, Git, Files, Sessions. Like every tab row, only the chosen tab is in the Tab order; arrow keys, Home and End move between them. Git, Files and Sessions are Terminal's own inspector body drawn inside the panel for the bot's project (`TerminalSection`), so both screens work the same; opening a file, a diff or a session switches to Split. A group has the same row and the same panel in every mode; its Details are the group (name, refresh, Configure), Members and the team run. A member row names the model it runs with in this group (the group's choice by its display name, marked "in this group", else the bot's own), then its effort ("Ultra effort") and Fast when chosen. The group editor's member list says the same. A member opens to a short form: label on the left, control on the right. Details is a column of flat sections split by a hairline, not boxed cards: bot with Configure, project, Terminals, Context window, Bot activity, In progress, Memory and documents. Plan limits are in the status bar. Memory and documents are two lines with their counts on the right.
- Project, Terminals, Bot activity and In progress fold with `PanelFold.tsx`, the same as in a group: `›` before the title turns down when open, the whole heading can be pressed, and each stays as it was left. Terminals starts open, the others closed.
- The closed project card is one line: its name, or its name and "Set project" for a bot without a project or folder. No "Open terminal" button: the status bar, the Terminal switch and the panel's Terminals row already open it. Open, it shows conversation, folder, access, branch and changed files. "N changed" opens the Git tab; a changed file's name opens the Git tab on that file's diff.
- Browser tab: at most four tabs, so + is off at four. A link that opens a new tab opens in the next isolated tab (in four tabs, in the same one). The console shows each message's text and level to the person; nothing sends it to a bot. A screenshot has Save, Copy, Attach to chat and Dismiss.
- Terminals has one line per terminal: state dot, task, the terminal's name in muted text, state. A long task is cut, the name never. Without a task only the name is shown. A line that says "needs you" can be pressed and shows the same question card under it.
- In progress is always there and keeps its height, so nothing below it moves. The number of tasks is in the heading. Closed, one line has the latest task and "+N", or "Nothing running"; a delegated task comes first there, with "Open task chat". Open, every task is listed and the list scrolls inside the card.

### Group chat
Uses the bot chat's messages, replies and composer. The header is the bot chat's bar: sidebar, Back and Forward on the left; the group's avatar and name in the centre (member count in its tooltip, "Task running" while a run works); the Discussion / Group run switch, Edit and the panel button on the right. The app says "group" everywhere, never "team". Each reply shows the bot's name, model and the turn's time, with Copy and Save to memory (into that bot's memory) under it. Names are shown instead of bot ids, in the @ list and in messages; two bots with one name read "Dev (1)" and "Dev (2)". Each bot's reply is shown while it is written. Below them: "Discussing, waiting for A, B" (those that have written nothing yet), then "Writing", with the timer; each reply keeps its own "Worked for". The right panel has foldable sections: group with Configure, Members. Pressing a member opens their permission (the bot's own, everywhere) and their model, effort and Fast (only where the model offers it) in this group; effort levels use the composer's names (Extra, Ultra); provider and account are folded; Save shows only after a change. Typing `@` in the box lists members whose name starts with what follows, A to Z, then those where a later word does; arrows move, Tab or Enter picks, Escape closes. The box stays open while the group replies: Enter queues the message (listed over the box, each removable) and the queue is sent in order when the group is done. Approvals a run waits on are pinned right over the box in both Discussion and Team run, never only in a side view.
- Task and step states are plain words (`taskStatus.ts`): Working, Waiting for approval, Cancelled (also for a task stopped with its run), Done; a private task step reads "private task" and no session id is shown. A private task waiting for approval says so in its header, avatar and progress line, never Working. Private Tasks in the sidebar has Clear finished, which hides finished tasks there; their chats stay reachable from the group. Deleting a bot from the sidebar names the groups it leaves.
- Group run: Preview plan lists the steps, one part per member other than the lead, then the lead's summary, within Steps per run (the run's own first step counts). Each step can change member and request, be removed, or be added before the summary; the daemon checks the plan again after each change, and Start runs that plan for the same goal.
- Bot and group editors: closing with unsaved changes asks "Discard unsaved changes?" (Keep editing, Discard). The bot editor's Permission offers Auto where the provider allows it; switching provider keeps the model, effort and permission the new one still offers; choosing another folder moves the bot to the project that holds it. Steps per run is at least 2.

### First launch
- One question, "What may Ghost Bot do without asking?", with Ask every time and Allow ticked. Allow ticked saves at once: the system box confirms only later changes in Settings, and Auto, which this question never offers. Escape answers Ask every time.

### Terminal
- Left: a tree of project and worktree, with one menu per project; filter by All, GitHub or Local. The `…` menus of a project and a worktree are floating `.gb-popover-menu` cards under the button, each item with an icon (New worktree, Remove from list in red, Remove worktree in red); never bare text in the panel. Each worktree is a card: a dot (green while it has terminals), the branch with a `primary` or `locked` tag, the folder name in muted text, then its terminals row on a recessed strip. Worktrees past the first cards fold under "N more worktrees" as slimmer cards (dot, branch, folder, Open on hover).
- Terminals in the left panel are laid out **across**, never as a list with a line each. Under a worktree is one wrapping row: per kind (Claude, terminal, Codex, Antigravity) its icon, then each state with its number: spinner for running, yellow dot for needs you, red cross for ended (stopped or disconnected: there is no exit code to tell a crash from a normal exit), hollow circle for idle (a new terminal), green check for done. Kinds and states with none are left out. Pressing a number opens the next terminal in it; its tooltip has their names. Names are on the tabs and panes in the centre.
- The left panel has only Add project. A terminal or agent is started from the title bar (`+` for shells, then one icon per agent), which stays there while a file is open. Do not add a second New terminal button on the left. Claude Code or Codex not installed keeps its icon there at 45% strength; pressing it says the npm command that installs it. At nine terminals the status bar adds Close idle (N), which closes shells with no command running and never an agent. In the Workspaces menu a double click renames a workspace you added (Enter or leaving the box saves, Esc cancels); one click still picks it.
- Each project folds with the `›` before its menu, is open at first, and stays as it was left. Folded, it hides its worktrees and shows the same row for the whole project.
- Centre: tabs and split panes. Branch and terminal trust are in the app's status bar. "Agent terminals not reopened" is a 40-high row over the panes, which start below it. A pane that was not reopened offers Try again (resume), Start a new one and Remove; Antigravity cannot resume, so it has no Try again.
- A project whose folder changed or went missing offers Reconnect folder (title bar, Settings, Git and the empty state). The same folder is checked again; another folder is taken as where it went after a move or rename: the project keeps its id, its bots' folders inside it follow, and terminal trust is asked again.
- Right: the shared right panel (see Chat). Git, Files and Sessions show the selected worktree and keep Terminal's own row styles.
- New worktree checks the branch name against Git's rules while it is typed, and New project checks the folder name; a failure says the real reason (folder exists, no permission, Git missing, already a project) and otherwise the error itself.
- Git: branch and mode switch compact. Stage and Unstage of one file act at once, with no system box; Stage all, Commit and Push still ask. Files are split into **To stage** and **Staged** with fixed action columns, file name first and folder second. Long paths never scroll sideways or push buttons out. Commit and Review push stay apart from file actions. Write with AI fills the commit message: one English Conventional Commits line from the provider and model chosen in the chat composer, over the staged diff (`electron/commit-message.ts`).
- Diff notes (`DiffNotes.tsx`): in the diff of an uncommitted file, the number gutter of a line shows **+** on hover or focus; press it, drag over lines or Shift+press to pick several lines of one hunk, or use the keyboard (Tab into the diff once, arrows move, Shift+arrows pick more, Enter or C writes). The note editor sits under the last picked line: Ctrl+Enter saves, Enter is a new line, Esc cancels and asks first when text was typed. A saved note is a flat card under its line (line numbers, plain text, Edit, Delete); one whose code is gone or found twice sits above the diff with an **Outdated** tag and its old lines, never on a guessed line. A file with notes says how many in the file list. While there are notes, a bar under the diff and under the file list says `3 notes in 2 files`, with **Add to chat with <bot>** and **Clear** (asks once). Add to chat puts every note after the open bot chat's draft, switches to Split and puts the cursor at its end; it sends nothing. A group or task chat turns it off with the reason, and a bot in another project gets a reminder. Diff lines are about 18px high, under the 28px target, so the whole gutter is the hit area.
- Files opens as two columns, Explorer and Editor / Preview, each scrolling by itself, with Explorer at 25% and collapsible. Closing the panel keeps the draft, the selected file and unsaved edits.

### Settings
A modal with navigation on the left (General, Accounts, Data & Context, Terminal, Tools, Permissions, Usage, System) and cards of setting rows on the right.
- Copy buttons say Copied for two seconds (`CopyButton.tsx`). Esc while renaming an account cancels the rename, not Settings. A sign-in the person cancels shows no error. Errors everywhere go through `errorText()` (`userText.ts`): no "Error invoking remote method", no error class, no raw codes.
- Only settings the app acts on are shown: Diagnostics logging, Redact extra diagnostic details and Local audit retention were stored but never used, so they are hidden (Data & Context is Memory and Knowledge). Response style and Default instructions say they apply to every bot, and Default instructions saves when the box is left, so the caret stays where you type.
- Memory and Knowledge rows have View (a long note opens past three lines; a document shows its stored text) and Restore on archived ones. If a scope fails to load the old list is cleared, never shown under the new scope.
- Routines: Run now reports that the run was queued (or is already waiting), never that it ran. Archived routines have Restore, which brings them back off. The list shows this computer's clock and time zone, and Next is in local time.

### New bot and new group
A 640-wide modal with fixed head and foot. Look and name come first, then "Start from" chips. Bot: role, how it works, Runs on, Model, Effort, Permission. Group: members in reply order with Lead and move buttons. A new group takes its members' project when they share one; with no project chosen while every member is in one, the Project field offers "Use <project>". Rare settings are folded, with their current value on the right. "Change linked project" in the chat's + menu opens the bot's form with Folder and project open and its Project list focused.
- Delete in Edit bot never deletes on its own: the whole foot becomes the question (`DeleteBotConfirm`), naming the bot, how many conversations go with it and the groups it leaves, with Keep bot focused and Delete bot at the far right, away from where Delete was. A second click of a double-click is ignored.
- Archiving a group is never one double-click: in the sidebar menu Confirm archive ignores the second click, and in Edit group Keep group takes the place of Archive group with Confirm archive beside it. After an archive the chat shows "Archived <name>" with Undo. The archive icon beside Groups opens the archived groups across the width of the sidebar, each with Restore and Delete; Delete turns the row into the question (Cancel focused, Delete forever lower down) and only an archived group can be deleted.

## Do not bring back

- An icon that swaps Discussion and Team run, or a More menu in the group header. The labelled switch replaced them.
- Token limits for groups.
- A "Context" tab or a "Worktree" title in the right panels. Details replaced the tab.
- Terminal output attached to chat messages without the person asking, or shown as raw context in the chat.
- API-key and local providers in the composer, bell or bot form, except for a bot already using one.
- The system dialog for Auto and Skip permissions. Ghost Bot has its own window, outside the chat page.
- A separate System Terminal button.
- A preview of terminal output in the chat's Terminals card.
- A full-width "Open in Ghost Terminal" button in the bot chat's project card.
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
| Button | `.gb-btn` | `.gb-btn-primary` / `-accent` (one per view), `.gb-btn-outline`, `.gb-btn-danger`, `.gb-btn-sm`. |
| Icon button | `IconButton.tsx`, `.gb-icon-btn` | `--md`, `--outline`, `.active`. Needs an `aria-label`. |
| Text input and select | `.gb-input`, `.gb-select` | 32px high, 8px radius. Error: red border plus `role="alert"` message below. Windows draws a select's open list from Electron's native theme, so the app sets it to its own theme (System follows Windows). |
| Switch | `input[type=checkbox]` inside `.gb-setting-row` | Native checkbox elsewhere uses `accent-color: var(--gb-accent)`. |
| Setting row | `.gb-setting-row`, `.gb-row-title`, `.gb-row-desc` | Title 13px, description 12px muted, control on the right. |
| Card | `.gb-card` | Flat, 1px border. Used for tool progress and approvals. |
| Badge and status pill | `.gb-badge`, `.gb-status-pill` | `.gb-status-ok`, `.gb-status-warn`, `.gb-status-muted`. Always with a text label. |
| Modal | `.gb-modal`, `.gb-modal-backdrop`, `.gb-modal-head` | Focus trap and Escape via `useModalDialog`. |
| Popover menu | `.gb-popover-menu` (`--left`, `--up`), `.gb-popover-sep` | Closes on Escape and outside click. |
| Conversation | `styles/chat.css` | One left edge for everything a bot says (`--gb-chat-indent`); the person's bubble is the only tinted surface. `--gb-chat-text` and `--gb-chat-column` follow the reading settings in the composer menu. Cards that wait for the person get the accent edge and their main button first. Actions sit under a message in a row that keeps its height. |
| Composer | `ChatComposer.tsx`, `.gb-composer` | Controls bottom-left, send bottom-right. Width `--gb-chat-column`. |
| Avatar | `BotAvatar.tsx` | Idle, thinking, working, approval, sleeping, completed, error. |
| Workspace state | `WorkspaceState.tsx`, `.gb-state` | Kinds: `no-project`, `loading`, `error`, `denied`, `empty`. One icon, a title, a short reason and at most one primary action (`workspaceStates.ts` picks the content). `compact` for sidebars and inspectors. Errors and denied use `role="alert"`, the rest `role="status"`. |
| Diff text | `DiffText.tsx`, `.gb-diff` | Unified diff with tinted add, remove and hunk lines. The +/- marks stay visible so colour is not the only cue; plain commands are never tinted. Long lines scroll sideways. Line numbers come from CSS so copying leaves them out. With notes (`.gb-diff--notes`) it is a `div` per line instead of a `pre`, so a note card or editor can follow any line. |
| Section caption | `.gb-section-caption`, `.gb-section-label` | Small uppercase heading; keep on one line. |

## Avatar system
Original SVG shape library: Ghost, Chief, Developer, Researcher, Creative, Assistant, Automation, Observer, Writer, Security, Analyst, Personal. Two eyes are shared identity; choose shape, palette, eye style, tilt, animation. Store JSON config; use SVG and CSS rather than generated PNG per combination. States: idle blink, thinking sway, working bounce, approval pulse, sleeping narrow eyes, completed happy, error stable warning; never use animation as sole status. Custom PNG/WebP/SVG uploads must be validated and SVG sanitized/re-encoded. Use 24–40px avatars in sidebar and 80–128px in editor. Keep own identity, do not copy Grok original assets. Production component (`apps/desktop/src/components/BotAvatar.tsx`) supports accessible labels, `prefers-reduced-motion`, and manual reduced-motion toggle.

## How the result is judged

Clear next action in three seconds, one main button per area; hierarchy from size, weight and spacing before borders; edges within 1px; shared components and tokens; no repeated or technical text; empty, loading, error, long-text, many-item, narrow, dark and light states; keyboard use, visible focus, 4.5:1 text contrast and targets of at least 28px. Say which of these were checked, and how.

## Known gaps
- Raw px sizes, radii and black `rgba` shadows remain in older CSS rules and are not enforced yet.
- Some selectors are still defined in more than one place in `tokens.css` and `workspace.css`. Merge them when you touch them.
- The group chat header differs from the bot chat header.
