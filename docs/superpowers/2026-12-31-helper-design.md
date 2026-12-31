# A helper for Pip

**Built in 0.14.0.** The second cat is called Squeak. The hoodies became a collar in another colour, and no pose had to be redrawn: with two cats the picture has more pixels, so each looks smaller.

Pip can hand a whole job to a second cat, as OpenCode's main agent does with its General helper. **Why:** what a job reads and prints stays in the helper's own chat and only a report comes back, so the main chat stays short, quick and cheap. In one real chat, command output was 59% of everything sent.

## What the user asked for

- The same way of working as OpenCode's General helper, with a chat of its own that stays out of the sidebar.
- DeepSeek V4.1 Flash 1214 Unrestricted (`deepseek-v4-1-flash-1214-unrestricted`) as the helper's model by default.
- A second cat of another colour beside Pip on the webcam while the helper works, with the helper's model on its collar.

## How it works

- Pip gets a tool, `ask_helper`, with a short title and full instructions. The helper starts knowing only those, the project's `AGENTS.md` and the personal instructions.
- It works in the background. Pip carries on, or ends his reply; the report reaches him as a message at his next step, or starts a new reply if he has finished. Pip can send the same helper a follow-up.
- Its chat is a session with a `parent`. The sidebar and search leave those out. A line in the main chat says what the helper is doing and opens its chat to read. Deleting the main chat deletes it.
- It has Pip's tools, including MCP tools and skills, with the same limits: Plan stays read-only, and on the user's own computer its commands and edits ask first, in the main chat, marked as the helper's. "Always allow" counts for both.
- It cannot start helpers of its own, and on Pip's PC it does not get the screen or the browser, because there is only one mouse.
- **Stop** stops both. Its cost is added to the main chat's price.
- **Helper's model** in Settings: any Venice model that can use tools, the same as Pip's, or no helper at all. If Venice no longer offers the chosen model, the helper uses Pip's.
- On the webcam the picture moves back to fit two cats. The second leaves when its job is done.

## Approaches

1. **In the background, as OpenCode does (chosen by the user).** Pip can carry on. It reuses what already delivers messages sent while he works.
2. Pip waits for the report. Simpler, but he sits idle.
3. Only for looking things up. Safer, but commands are what fill his chats.

## My calls, to check

- One helper at a time to begin with. OpenCode allows several.
- The second cat appears on the webcam only, not in the workshop.

## Not now

Several helpers at once, helpers the user writes themselves, and a helper that checks Pip's work.
