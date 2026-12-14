# UI design system

## Visual source of truth
`design/references/workspace-dark.png` and `settings-usage-dark.png` are the user's supplied preferred UI. `grok-bot-inspiration.png` provides contextual inspiration. Match compact monochrome three-pane layout, muted text, no heavy decoration, colorful small avatars and subtle borders. Avoid importing proprietary imagery as app assets.

Desktop target 1440×900; left 240px, right 285px, center fluid; adjustable widths, collapse at narrow sizes. Top app bar 40px, chat header 60px; composer anchored below scrollable messages. Sidebar: bots/search/new bot, teams, settings. Right: live computer, routines, connected tools, account usage; label unavailable features. Chat: user bubbles dark gray, agent prose directly on canvas, compact tool progress and approval cards. Model/effort/permission bottom-left, send bottom-right. Settings: navigation left and scrollable content right; Usage section bars with percentage, source, reset window and activity chart. Light mode equivalent with contrast. Use CSS variables in design/tokens.json. Default 14px system sans, 1.5 line height, 8–12px corners, 1px borders, 8px spacing grid. Keyboard focus, semantic labels, reduced motion, adequate contrast and no color-only statuses.

## Ghost Chat desktop Files layout

The accepted desktop contract is **Navigation | Chat | File Explorer | Editor / Preview**. The two Files columns belong to the right-hand Workspace. The Workspace divider and the Explorer divider are independently resizable. The Explorer starts at 25% of the inner split and can collapse separately. Keep Chat, Explorer and Editor in one horizontal row at every supported width, with their own scrolling surfaces. Closing Workspace expands Chat. Reopening preserves the conversation, draft, selected file and unsaved edits. The local acceptance baseline is `9f5371baaa8e846e33a9dc0e29d442af6c99e018`. Change this layout only to correct a reproduced defect.

## Ghost Chat Context inspector

Context answers what the selected conversation is configured to use: its working folder, selected access mode, and saved reference material. Keep account usage under Settings → Accounts → Usage, global routines under Settings → Tools, and remove empty task sections. Saved references are not message attachments or a log of what the provider received.

## Avatar system
Original SVG shape library: Ghost, Chief, Developer, Researcher, Creative, Assistant, Automation, Observer, Writer, Security, Analyst, Personal. Two eyes are shared identity; choose shape, palette, eye style, tilt, animation. Store JSON config; use SVG and CSS rather than generated PNG per combination. States: idle blink, thinking sway, working bounce, approval pulse, sleeping narrow eyes, completed happy, error stable warning; never use animation as sole status. Custom PNG/WebP/SVG uploads must be validated and SVG sanitized/re-encoded. Use 24–40px avatars in sidebar and 80–128px in editor. Keep own identity, do not copy Grok original assets. Production component (`apps/desktop/src/components/BotAvatar.tsx`) supports accessible labels, `prefers-reduced-motion`, and manual reduced-motion toggle. Review screenshots from Phase 1B are stored in `design/reviews/phase-1b/`.

## Ghost Terminal Git inspector

Keep the branch and mode switch compact. Separate unstaged and staged files into **To stage** and **Staged**, with fixed action columns. Show file names first, folder paths second, and the exact full path on hover and in accessible action names. Long paths must not cause horizontal scrolling or push buttons past the inspector edge. Keep Commit and Review push separate from file actions and preserve native confirmation.
