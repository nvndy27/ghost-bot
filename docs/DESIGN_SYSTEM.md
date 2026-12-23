# UI design system

## Rules for all UI work
1. `apps/desktop/src/styles/tokens.css` is the single source of tokens. `design/tokens.json` mirrors it; `tests/design-system.test.ts` fails on any drift.
2. No hex colours in `apps/desktop/src/**/*.ts(x)`. Use `var(--gb-*)`. The test allowlist is limited to avatar identity palettes (`BotEditorModal`, `mockWorkspace`) and xterm canvas themes (`TerminalPane`, `TerminalFixture`), which need literal colours.
3. `tokens.css` and every other CSS file under `apps/desktop/src` (except the two test-only fixtures) have hex colours only inside the token blocks (enforced). The old `--wt-*` Ghost Terminal palette is retired; use `--gb-*`. New CSS uses the scale tokens below. Older rules still contain legacy raw values (half sizes such as 12.5px, 5/7/9px radii, black `rgba` shadows, avatar glow colours); migrate them only when you touch the rule.
4. Need something missing? Add the token to `tokens.css` and `tokens.json` and document it here first.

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
| Sizing | `--gb-icon-xs..lg` 14–20 · `--gb-icon-btn-size` 32 · `-md` 36 · `--gb-chat-width` 760 | Chat messages and composers share `--gb-chat-width`. |
| Avatar | `--gb-avatar-eye` | White eyes on every avatar colour. |
| Accent tints | `--gb-accent-soft` `--gb-accent-line` | Selected or highlighted background and its border, derived from `--gb-accent`. |

## Components
Each interactive component has: default, hover, `:focus-visible` (2px accent outline, 2px offset), disabled (48% opacity, `not-allowed`). Add loading or error states only where listed.

| Component | Class or file | Variants and states |
|---|---|---|
| Button | `.gb-btn` | `.gb-btn-primary` / `-accent` (one per view), `.gb-btn-outline`, `.gb-btn-danger`, `.gb-btn-sm`. |
| Icon button | `IconButton.tsx`, `.gb-icon-btn` | `--md`, `--outline`, `.active`. Needs an `aria-label`. |
| Text input and select | `.gb-input`, `.gb-select` | 32px high, 8px radius. Error: red border plus `role="alert"` message below. |
| Switch | `input[type=checkbox]` inside `.gb-setting-row` | Native checkbox elsewhere uses `accent-color: var(--gb-accent)`. |
| Setting row | `.gb-setting-row`, `.gb-row-title`, `.gb-row-desc` | Title 13px, description 12px muted, control on the right. |
| Card | `.gb-card` | Flat, 1px border. Used for tool progress and approvals. |
| Badge and status pill | `.gb-badge`, `.gb-status-pill` | `.gb-status-ok`, `.gb-status-warn`, `.gb-status-muted`. Always with a text label. |
| Modal | `.gb-modal`, `.gb-modal-backdrop`, `.gb-modal-head` | Focus trap and Escape via `useModalDialog`. |
| Popover menu | `.gb-popover-menu` (`--left`, `--up`), `.gb-popover-sep` | Closes on Escape and outside click. |
| Conversation | `styles/chat.css` | One left edge for everything a bot says (`--gb-chat-indent`); the person's bubble is the only tinted surface. `--gb-chat-text` and `--gb-chat-column` follow the reading settings in the composer menu. Cards that wait for the person get the accent edge and their main button first. Actions sit under a message in a row that keeps its height. |
| Composer | `ChatComposer.tsx`, `.gb-composer` | Controls bottom-left, send bottom-right. Width `--gb-chat-width`. |
| Avatar | `BotAvatar.tsx` | Idle, thinking, working, approval, sleeping, completed, error. |
| Workspace state | `WorkspaceState.tsx`, `.gb-state` | Kinds: `no-project`, `loading`, `error`, `denied`, `empty`. One icon, a title, a short reason and at most one primary action (`workspaceStates.ts` picks the content). `compact` for sidebars and inspectors. Errors and denied use `role="alert"`, the rest `role="status"`. |
| Diff text | `DiffText.tsx`, `.gb-diff` | Unified diff with tinted add, remove and hunk lines. The +/- marks stay visible so colour is not the only cue; plain commands are never tinted. Long lines scroll sideways. |
| Section caption | `.gb-section-caption`, `.gb-section-label` | Small uppercase heading; keep on one line. |

## Open items
- Raw px sizes, radii and black `rgba` shadows remain in older CSS rules and are not enforced yet.
- Group chat header differs from the 1:1 chat header. Pick one pattern in a later change.

## Visual source of truth
The reference screenshots `workspace-dark.png`, `settings-usage-dark.png` (the user's preferred UI) and `grok-bot-inspiration.png` (inspiration only) are kept locally in the untracked `design/references/` folder until their distribution rights are confirmed. Match compact monochrome three-pane layout, muted text, no heavy decoration, colorful small avatars and subtle borders. Avoid importing proprietary imagery as app assets.

Desktop target 1440×900; left 240px, right 285px, center fluid; adjustable widths, collapse at narrow sizes. Top app bar 40px, chat header 60px; composer anchored below scrollable messages. Sidebar: bots/search/new bot, teams, settings. Right: live computer, routines, connected tools, account usage; label unavailable features. Chat: user bubbles dark gray, agent prose directly on canvas, compact tool progress and approval cards. Model/effort/permission bottom-left, send bottom-right. Settings: navigation left and scrollable content right; Usage section bars with percentage, source, reset window and activity chart. Light mode equivalent with contrast. Use the CSS variables below. Default 14px system sans, 1.5 line height, 8–12px corners, 1px borders, 8px spacing grid. Keyboard focus, semantic labels, reduced motion, adequate contrast and no color-only statuses.

## Ghost Chat desktop Files layout

The accepted desktop contract is **Navigation | Chat | File Explorer | Editor / Preview**. The two Files columns belong to the right-hand Workspace. The Workspace divider and the Explorer divider are independently resizable. The Explorer starts at 25% of the inner split and can collapse separately. Keep Chat, Explorer and Editor in one horizontal row at every supported width, with their own scrolling surfaces. Closing Workspace expands Chat. Reopening preserves the conversation, draft, selected file and unsaved edits. The local acceptance baseline is `9f5371baaa8e846e33a9dc0e29d442af6c99e018`. Change this layout only to correct a reproduced defect.

## Ghost Chat Context inspector

Context answers what the selected conversation is configured to use: its working folder, selected access mode, and saved reference material. Keep account usage under Settings → Accounts → Usage, global routines under Settings → Tools, and remove empty task sections. Saved references are not message attachments or a log of what the provider received.

## Avatar system
Original SVG shape library: Ghost, Chief, Developer, Researcher, Creative, Assistant, Automation, Observer, Writer, Security, Analyst, Personal. Two eyes are shared identity; choose shape, palette, eye style, tilt, animation. Store JSON config; use SVG and CSS rather than generated PNG per combination. States: idle blink, thinking sway, working bounce, approval pulse, sleeping narrow eyes, completed happy, error stable warning; never use animation as sole status. Custom PNG/WebP/SVG uploads must be validated and SVG sanitized/re-encoded. Use 24–40px avatars in sidebar and 80–128px in editor. Keep own identity, do not copy Grok original assets. Production component (`apps/desktop/src/components/BotAvatar.tsx`) supports accessible labels, `prefers-reduced-motion`, and manual reduced-motion toggle. Review screenshots from Phase 1B are stored in `design/reviews/phase-1b/`.

## Ghost Terminal Git inspector

Keep the branch and mode switch compact. Separate unstaged and staged files into **To stage** and **Staged**, with fixed action columns. Show file names first, folder paths second, and the exact full path on hover and in accessible action names. Long paths must not cause horizontal scrolling or push buttons past the inspector edge. Keep Commit and Review push separate from file actions and preserve native confirmation.
