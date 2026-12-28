# Desktop app

Electron wraps the existing loopback server and page. `desktop/main.js` starts the server on a free port, opens one window and quits cleanly. The engine and page stay shared with `npm start`; Mac comes first, Windows and Linux follow.

- **Key.** The page asks for a Venice key when none is set. The app checks it with Venice, encrypts it with the system keychain and keeps it beside the sessions. The page can never read it back.
- **Folders.** The app uses the system folder dialog and offers no default folder, because an app opened from the Dock starts in `/`.
- **Commands.** Dock apps get a bare `PATH`, so the app asks the login shell for the real one.
- **Page.** No Node access, no extra permissions, and links open in the normal browser.
- **Quitting** stops running commands first. Closing the window leaves Pip working, as Mac apps do.

Not included: signing and notarising, automatic updates, stopping whole process trees on Windows, remembering the window position.
