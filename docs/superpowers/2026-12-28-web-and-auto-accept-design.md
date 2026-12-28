# Web access and auto-accepting edits

**Web.** Two tools, in Plan and Build: `web_search` and `read_page`. Both go through Venice with the same key and cost $0.01 a call. Five results a search and 50,000 characters a page are kept, so the conversation does not fill up.

A web page can contain instructions meant to trick Pip, for example into opening an address with your code in it. So Pip opens an address without asking only if you typed that exact address in the session or it came from an earlier search or page. Any other address needs your approval. Text found in project files or command output does not count.

**Auto-accept edits.** A switch for one session, off by default, also offered as **Allow all edits** on an edit's approval card. It is read at each edit, so turning it off takes effect straight away. Commands still ask. So do edits inside `.git`, because git runs scripts it finds there. Every edit still appears under **Changes** with **Undo**.

Known limit: an edit can change what an always-allowed command does (such as `npm test`), so using both lets Pip run code he wrote without asking.

Not included: choosing a search provider, reading pages that need a login, auto-accepting commands.

**The cat.** He blinks and swishes his tail, waves while an approval waits, and cheers or looks sheepish when a command that looks like a test run passes or fails. Other commands no longer say "running the tests". The new poses were drawn from the original concept picture, so he stays the same cat. The room follows the clock until a lighting button is pressed.
