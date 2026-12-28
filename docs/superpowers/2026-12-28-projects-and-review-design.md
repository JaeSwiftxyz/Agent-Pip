# Projects, change review and cancellation

Extends the first version. Sprites stay out of scope.

## Choosing a project

"New session" opens a native `<dialog>`: recent folders, a "Choose folder…" button and a path field. Every session belongs to exactly one folder, fixed when it is created. The session list and the header both name it.

Recent folders come from the saved sessions, so there is no second list to keep in step. "Choose folder…" asks macOS for its own folder dialog through `osascript`; a browser cannot reveal a real path by itself. The path field is the fallback on other systems.

The dialog says plainly that Pip may read anything in the folder without asking and that what it reads goes to Venice.

## Reviewing changes

Diffs show changed lines with three lines of context instead of the whole file. Each successful `write_file` event stores its diff, and "Changes" lists them by file. Files altered by an approved command are not tracked, and the dialog says so.

## Cancelling

The server reports whether a session is busy; the page no longer guesses from event order. The composer names the running command and counts its seconds, and Send becomes Stop. Stop ends the whole reply, including the command's process group. Quitting the server stops running commands too.

## Live progress

While Pip works, the page asks `/api/sessions/:id/live` every 150 ms for what is happening now: reasoning, reply text, the tool call being written and command output. This lives in memory only. When a message finishes, its reasoning is saved on the event beside it and shown collapsed; it is never sent back to the model.

## Not included

Undo, stopping one command while the reply continues, and removing folders from the recent list.
