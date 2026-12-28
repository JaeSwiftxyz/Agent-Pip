# Everyday use

**Enter to send.** Shift+Enter makes a new line. While Pip is working Enter does nothing, because the button means Stop then.

**AGENTS.md.** Read at the start of every reply and added to the system prompt: first the personal file (`AGENTS.md` beside the sessions, otherwise OpenCode's `~/.config/opencode/AGENTS.md`), then those from the repository's top folder down to the project folder. A project file that links outside the repository is ignored, as with `read_file`. The line under the message box says when rules are in use.

**Always allow.** Offered for commands, never edits. It matches the exact arguments in the exact project folder. The list lives in `allowed-commands.json` beside the sessions, out of reach of the project, and each entry can be removed. The command line tool ignores it and still needs `--approve-commands`.

Not included: patterns such as `npm *`, rules for edits, files named other than `AGENTS.md`.
