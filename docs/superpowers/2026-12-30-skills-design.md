# Skills: a loader and a Skills button

Pip can use the `SKILL.md` folders people already have for OpenCode, Claude Code and other agents. This is the first step of an extension layer; hooks, MCP and a marketplace follow, each with its own design.

Points marked (proposed) were filled in while writing this and have not been discussed.

## Approaches

- **Pip chooses (picked).** He sees the names and descriptions of enabled skills and loads one with a tool. Works with existing skills. Costs a little with every message, and he can miss one.
- **You choose.** No cost until used, but he never reaches for a skill himself. Kept as a "Use now" button.
- **The app chooses.** Word matching guesses badly, and good matching needs an extra Venice call per message. Rejected.

## Where skills are found

A skill is a folder holding a `SKILL.md`. Pip looks in these places on the computer he is running on (proposed):

1. In the project: `.agents/skills`, `.opencode/skills`, `.claude/skills`
2. Personal: `skills` in Agent Pip's data folder, `~/.agents/skills`, `~/.config/opencode/skills`, `~/.claude/skills`

Linked folders are followed for personal skills. A project skill must really be inside the project, the rule `AGENTS.md` already has.

A skill is known by its folder name, because the name written inside often differs (`rs-radare2` says `radare2`). When personal folders hold the same name, only the first is shown. An enabled project skill wins over a personal one with the same name.

This Mac and Pip's PC each have their own skills and their own choices. Pip's PC starts with none.

## On and off

Every skill starts off. Choices are kept in `skills.json` in the data folder, by the real path of the `SKILL.md`, so a project cannot switch one on by copying a name. They are separate from Settings, so "Reset to defaults" leaves them alone (proposed). A change applies from the next message.

An enabled skill stays enabled when its file changes, for example after a `git pull` (proposed).

## How Pip uses one

Enabled names and descriptions, at most 1,024 characters each, join the system prompt. With nothing enabled, nothing is added and the tool is not offered.

`load_skill` takes a `name` and an optional `file`. Without `file` it returns the skill's text, the folder's full path and a list of its other files. With `file` it returns that text file. It cannot read outside the skill's folder, only works for enabled skills, needs no approval, and works in Plan mode.

Scripts in a skill go through `run_command`, so the usual approvals and command rules apply. On Pip's PC he never asks.

Models that can only chat have no tools, so they get no skills.

## Skills button

It sits above Settings in the sidebar, and beside Settings in Focus view's bar. The dialog has a search box and lists project skills, then personal ones. Each row shows the name, description, folder and an on/off switch. **View** opens the whole `SKILL.md`.

**Use now** appears on enabled skills. It closes the dialog and puts "Use the reddit skill: " at the start of the message box, ready to finish (proposed). No separate command system is needed.

At the top: how many are on and roughly how many tokens they add to each message, with a line saying an enabled skill is an instruction Pip follows. Without an open session, only personal skills are listed.

## Builder's notes

Discovery and front matter reading go in a new `src/skills.ts`, following `instructions.ts`. The reader handles one-line, quoted and folded descriptions without a YAML dependency. A broken or oversized `SKILL.md` is shown with the reason and cannot be enabled. The API only accepts paths that discovery found. The README and its "not included" line need updating.

Tests cover discovery order and duplicates, everything off by default, folded descriptions, links that leave a project, files outside a skill's folder, a disabled skill being refused, and Plan mode.

## Not included

Installing or updating from GitHub, editing skills in the app, copying skills between computers, hooks, MCP, the marketplace. Skills written for tools Pip lacks, such as subagents, load but may only partly work.
