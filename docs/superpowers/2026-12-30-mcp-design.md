# MCP servers

An MCP server is a program that offers tools. Pip can use ones that run on the same computer as him and talk over standard input and output. Remote servers, which need sign-in flows, come later.

## The user's side

**MCP** in the sidebar lists servers with their state, command, tools and a switch. A server is added from a command, a name and any keys it needs, or by pasting the JSON block most servers give in their README. Adding one starts it, and the dialog says so.

Each tool is set to **Ask** (the default), **Allow**, **Allow, Plan too** or **Off**. The approval box shows the server, the tool and exactly what it is being sent, with **Always allow** as a shortcut to Allow. On Pip's own computer he never asks, but Off still holds.

"Allow" belongs to the tool as it was described at the time. If the server changes the tool's description or inputs, it goes back to Ask.

MCP tools are offered in Plan mode only when the user chose that for the tool, because a server's own claim that a tool changes nothing cannot be relied on. The one-shot command line only runs tools set to Allow.

## Servers

- They start with the first message that could use them, or when the dialog is opened, and are shared by every session. They stop when Agent Pip closes.
- They run through the system shell in the home folder, without Agent Pip's keys, plus the variables the user gave.
- One that cannot start is shown with the last thing it printed, and is not tried again until the user asks. The reply goes on without it. One that stops later is started again with the next message.
- Names, commands, variables and choices are in `mcp.json` in the data folder, readable only by the user but not encrypted. The page is only ever told the names of variables.

## Protocol

Both eras are spoken, as the 2026-07-28 specification describes: `server/discover` first, and the older `initialize` handshake if that gives any error but a modern one, or no answer in three seconds. Whichever is answered first decides. A server that dies on the first question is started once more with the old handshake only.

Only tools are used. Roots, sampling and logging are deprecated and not offered. A tool that asks the user a question part-way (elicitation) is reported to Pip as something he cannot do. Text and embedded text come back to Pip; pictures and sound are named but not shown.

Tool results are treated as information, never instructions, and an address found in one still needs approval before Pip opens it.

## Not included

Remote servers and sign-in, resources and prompts, elicitation, pictures in results, editing a server (remove it and add it again).
