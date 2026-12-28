# Steering, tidying sessions, recovering

**Steering.** A message sent while Pip works waits as pending and is added to the conversation at the next safe point: after the current step's tools have finished, or when he would otherwise stop. It gets a fresh 50-step allowance and brings its own Plan or Build mode. Until then it can be taken back into the message box. **Stop** is its own button and takes pending messages back first. If a reply fails or the app quits, pending messages are written to the chat, so they are not lost. They are only in memory, so a crash does lose them.

**Sessions.** Each one can be renamed or deleted from the list. Deleting asks first, is permanent, and is refused while Pip is working there. Saved images and undo backups are shared by content, so they stay.

**After a crash.** A reply that never reached its end shows as cut short, with **Continue**. Tool calls left without a result are given one saying the outcome is unknown, because models refuse a conversation with gaps.

Not included: queueing a message for after the whole reply, interrupting a running command to deliver one, restoring deleted sessions.
