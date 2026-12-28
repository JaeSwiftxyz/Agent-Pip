# Long-running commands

`run_command` takes `background: true` for servers, watchers and slow builds. It asks for approval like any command, waits three seconds to catch a quick failure, then returns a number and leaves the command running. `check_command` returns what it has printed since the last check, optionally after waiting up to a minute. `stop_command` ends it. Neither needs approval, because they only reach commands Pip started in that session. Plan mode has `check_command` only.

A background command keeps running after the reply, and after **Stop**. **Running** above the chat lists them with their latest output, a link if they print a local address, and a **Stop** button. Quitting the app, deleting the session or ending a one-shot CLI run stops them. The model is told which are running at every step, so it still knows after a compaction or a restart.

They are only in memory. If the app itself is killed by force, a command it started can be left running, as with ordinary commands before.

Not included: typing into a running command, restarting them when the app opens, notifying when one ends.
