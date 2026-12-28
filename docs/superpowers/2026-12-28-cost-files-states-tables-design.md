# Cost, pointing at files, session states, tables

**Cost.** Venice sends the exact charge at the end of each streamed reply. Pip adds it to the session, along with $0.01 for each web call, and shows the total above the chat. Dollars and Diem are kept apart. Stopped replies are missing, and sessions from before 0.9 start from nothing.

**Pointing at files.** Typing `@` lists matching files and folders. Choosing one puts its path in the message; Pip reads it himself, so a big file is not sent unless he needs it. Names match before paths. `.git`, `node_modules` and links are left out.

**Session states.** The list shows Working or Waiting for you in place of the folder and date. Only sessions running in this app are known, not ones started from the command line.

**Tables.** Parsed to plain data like the other Markdown, and scrolled sideways when wide.

Not included: spending limits, cost per message, a mark for sessions that finished while you were elsewhere.
