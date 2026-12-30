# Marketplace

A hand-picked list of skills and MCP servers that anyone using Pip can browse and add. It adds no new abilities: it fills in what **Add skill** and **Add server** would otherwise be told by hand, and uses the same code to do it.

The list is `public/marketplace.json` in the public repository, fetched when the dialog opens. If it cannot be fetched or read, the copy that came with the app is shown and the dialog says so.

Skills are held to a commit and MCP servers to an exact package version. Items that are malformed, contain invisible characters or a second line in a command, or are of an unknown kind are left out, so an older Pip can read a newer list.

A skill can be read before it is added, and starts switched off. A server's whole command is shown, and adding it opens the MCP dialog, which shows it starting or why it could not. Its tools start on Ask.

An item is listed only if its licence allows it, its maker still looks after it, and its server has been started and used through Pip.

## Not included

Public directories where anyone can publish, ratings, updates in place (remove it and add it again), and hooks, which run without asking.
