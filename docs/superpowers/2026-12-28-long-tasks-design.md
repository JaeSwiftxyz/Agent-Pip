# Long tasks: compacting, precise edits and more steps

## Compacting

When the conversation sent to Venice passes about 150,000 tokens, Pip asks the model for a summary and records it as a `compact` event. Later requests send the summary plus the most recent messages (about 20,000 tokens, never separating a tool call from its result). A Compact button does the same on request.

`session.messages` is never shortened: the full chat stays visible and searchable. The summary request reuses the same conversation prefix, so provider caching can apply. If an automatic summary fails, Pip continues with the full history and does not try again in that reply.

## Precise edits

`edit_file` replaces one exact, unique passage. It shares the write path: same diff approval, stale-file check and Changes entry. `write_file` remains for new files and full rewrites.

## Steps

The limit per reply is 50 steps. On reaching it the chat offers Continue.

## Replies and undo

`public/markdown.js` turns replies into plain data and the page builds elements from it, so model text is never treated as HTML. Tables, block quotes and images are left as written.

Before each approved edit the earlier content is saved under `backups`, named by its SHA-256. Undo restores it only while the file still matches what Pip wrote, newest edit first, and adds a message so the model knows. There is no redo.

## Not included

Redo, clearing old backups, a configurable threshold, exact token counts.
