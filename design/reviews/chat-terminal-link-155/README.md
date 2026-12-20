# Chat <-> Terminal link (#155)

Screenshots are the real Electron app (mock runtime, private X11 screen), not a browser mock. Terminal opened from a chat shows the new "Back to chat" button; "before" is `main` without it. Dark and light, 1280 wide and 960 wide.

960 is the smallest window the app allows (`minWidth: 960`), so 800px cannot be reached in Electron and was not tested; an attempt to emulate it did not change the page width, so no claim is made. The `*-focus.png` crops show the keyboard focus ring.
