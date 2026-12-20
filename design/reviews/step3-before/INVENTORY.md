# Step 3 inventory (before any change)

Captured on branch `ui/74-workspace-states` (not `origin/main`), browser mock mode, 1440x900 unless named. Dark and light for every screen; 1024 and 800 wide in dark only. Real Electron, Windows and X11 were not captured.

## Findings by priority (A = most visible)
**A1 Contrast below WCAG AA (4.5:1)**
- White text on `--gb-accent` in dark: 3.37 (primary buttons such as "Approve once", "Save changes").
- Accent text on `--gb-accent-soft`: 4.28 dark, 3.90 light (selected rows and highlights).
- `--gb-success` text on canvas in light: 4.18.
- Disabled controls are exempt from AA.
**A2 Right panel breaks at narrow widths:** at 800px the Preview/Browser/Context tab labels overlap, and the open panel squeezes chat to about 410px.
**A3 Diff views have no add/remove colouring** (modal and right-panel preview), so the change is hard to read.
**A4 Native form controls:** 54 native `<select>` and 21 checkboxes outside the settings switch rows (bot editor, team editor, Tools). They show OS chevrons and default checkboxes next to custom chips and switches.
**B1 Settings → Security:** Trusted Workspaces is plain paragraphs; "Workspace registry unavailable." should use the shared `WorkspaceState`.
**B2 Team editor:** nested "Group avatar" fieldset has a heavy legend border; team name input has odd left padding; member list uses default checkboxes.
**B3 Composer widths:** group goal composer in Advanced view is wider than the 760px chat width.
**B4 Icon-only button without an accessible name:** `.gb-btn-outline` in the right panel Preview tab.
**B5 Bot editor:** colour swatches are about 18px (small touch target); "Short description" placeholder contrast is low.
**C1 Hard-coded values in CSS:** 184 raw `font-size` px (68 are half sizes) vs 5 tokenised; 123 raw `border-radius` vs 11 tokenised.
**C2 Inline styles in TSX:** Routines 92, MCP 63, Bot editor 55, Knowledge 39, Team workspace 38, Computer Use viewer 37, Team editor 29, Computer Use settings 29.
**C3 `outline: none` in 11 rules:** each needs a visible `:focus-visible` replacement, to be verified one by one.
**C4 Motion:** 24 transitions, only 5 `prefers-reduced-motion` blocks; verify the manual reduce-motion toggle covers them.

## Not yet captured
Zoom (Ctrl+= / Ctrl+-), keyboard-only walkthrough, empty chat (no bots), loading and error states of Settings sections, the Start-shell workspace state.
