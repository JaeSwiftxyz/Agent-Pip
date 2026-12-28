# Long tasks: compacting, precise edits and more steps

## Compacting

When the conversation sent to Venice passes about 150,000 tokens, Pip asks the model for a summary and records it as a `compact` event. Later requests send the summary plus the most recent messages (about 20,000 tokens, never separating a tool call from its result). A Compact button does the same on request.

`session.messages` is never shortened: the full chat stays visible and searchable. The summary request reuses the same conversation prefix, so provider caching can apply. If an automatic summary fails, Pip continues with the full history and does not try again in that reply.

## Precise edits

`edit_file` replaces one exact, unique passage. It shares the write path: same diff approval, stale-file check and Changes entry. `write_file` remains for new files and full rewrites.

## Steps

The limit per reply is 50 steps. On reaching it the chat offers Continue.

## Not included

Undo, Markdown rendering, a configurable threshold, exact token counts.
