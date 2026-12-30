# Add skill, and hooks

## Add skill

**Add skill** in the Skills dialog takes a folder on the computer Pip is using, or a link to a public GitHub repository, one of its folders, or a `SKILL.md`. Pip lists the skills there; each can be read in full before **Add**. The copy goes in `skills` in Pip's data folder and starts switched off.

A GitHub link is fixed to one commit when it is looked at, and the same commit is what gets added, so the text shown is the text installed. Only GitHub's public API and file server are used, with no account. Private repositories, other hosts and branch names containing a slash are not supported.

Links inside a skill's folder, `.git` and `node_modules` are left out. A skill may have 500 files and 20 MB. A name Pip already has is refused. A half-finished copy is never left where it could be found.

**Remove** appears on skills added this way and deletes Pip's copy only. Skills in other tools' folders are never changed.

## Hooks

A hook is a command the user wants run by itself at one of four moments:

- **When a session starts**, after its first message. What it prints is given to Pip.
- **Before a tool**. If it fails, the tool does not run and Pip is told why. This happens before any approval is asked for.
- **After a tool** that worked. What it prints is added to the result Pip sees.
- **Before compacting**. What it prints is added to the request for the summary.

Tool hooks apply to any tool, only edits, or only commands. A hook runs in the project folder through the system shell, without Agent Pip's keys, for at most 60 seconds; running out of time counts as failing. It gets `PIP_EVENT`, `PIP_PROJECT`, `PIP_TOOL`, `PIP_FILE` and `PIP_COMMAND`, and the full details as JSON on its standard input. Stop ends it.

Only the user makes hooks, in the **Hooks** dialog. A project cannot bring its own. They are kept with the settings, and "Reset to defaults" leaves them alone. Hooks run without asking, because the user wrote them.

Two consequences elsewhere:

- A hook may tidy a file Pip has just edited. Undo then expects the tidied file, and Pip is told to read it again.
- Edits inside Agent Pip's own data folder always ask, even with auto-accept on. Otherwise Pip could give himself a hook or a command rule when working in the home folder.

## Not included

Updating an added skill (remove it and add it again), hooks that change what a tool does, hooks from projects or skills, a marketplace.
