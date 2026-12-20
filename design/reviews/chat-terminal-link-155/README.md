# Chat <-> Terminal link (#155)

Real Electron app (mock runtime, private X11 screen), not a browser mock. Terminal opened from a chat shows the new "Back to chat" button; `before-*` is `main` without it.

- Dark and light are switched through Settings > Theme, and each shot is taken only after `document.documentElement.dataset.theme` changed; all ten PNGs have different md5 sums.
- Widths: 1440 and 960. 960 is the smallest window the app allows (`minWidth: 960`), so 800px cannot be reached in Electron and was not tested.
- `after-long-*`: 60-character bot name and conversation title. The label ellipsizes, the arrow stays 14x14 (asserted in the E2E test too), and the button ends before the window controls.
