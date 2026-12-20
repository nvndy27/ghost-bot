# Icon-button and placeholder styles (#151)

Screenshots are browser mock mode (Vite), not Electron. The Browser tab placeholder is the real component in its "unavailable" state. The icon buttons are **injected into the page with the real class names** (`gb-workspace-icon-btn`), because the real tabs that render them (Output, Git changes, Browser address bar) need the Electron bridge. States shown: normal, `aria-pressed`, disabled, hover, keyboard focus.

"Before" is the same page with the new rules removed at runtime, which equals the old behaviour (no rule for these classes was ever loaded).

Files and Editor could not be captured: `WorkspaceFileTree` and `WorkspaceCodeEditor` are not rendered anywhere on `main` (only their types are imported). The shared class styles apply to them if they come back.
