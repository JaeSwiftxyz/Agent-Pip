![Pip on his webcam beside his Linux desktop. Asked for a web page about a cat who writes code, he writes it, opens it in his browser and checks it on his screen.](docs/pip-at-work.gif)

# Agent Pip

> [!WARNING]
> **Extremely early alpha.** Agent Pip may not work properly, or at all, at times. He is being actively developed, so expect things to break and change. He can edit files and run commands on your computer: use him on projects you have backed up, and read what he asks before you allow it.

A cosy coding agent for your computer: a ginger cat in a rainy pixel workshop who reads your project, edits files, runs commands and looks things up, asking before anything risky. You can add to what he knows and can do with [skills](#skills), [MCP servers](#mcp-servers) and [hooks](#hooks), or pick from the [marketplace](#marketplace). He thinks through [Venice](https://venice.ai), so you need a Venice API key. He starts on a private model, so [nothing you send is stored](#privacy) by Venice or anyone else. There is a Mac app and a Linux app for now; Windows is still to come.

Above, sped up, he is on [a computer of his own](#give-pip-his-own-computer). On yours, he lives in his workshop:

![Pip, a ginger pixel cat, asleep on the rug in his workshop on a rainy evening](docs/workshop.png)

**New here? [Follow the guide with pictures](https://jaeswift.xyz/agentpip/)**, from installing him to giving him his own computer.

## Download

Get the latest app from [Releases](https://github.com/JaeSwiftxyz/Agent-Pip/releases). Pip checks GitHub for a newer release when he opens and once a day, and shows a popup with the release notes, a **Download update** button and a link to the [changelog](CHANGELOG.md). Nothing is downloaded or installed until you choose it. **Not now** hides that release until the next one. If GitHub cannot be reached, Pip carries on quietly. The button beside his name at the top shows your version and whether it is the newest; click it to look again at any time.

**Mac:** needs Apple silicon (M1 or newer) and macOS 13 or later. Open the `.dmg` and drag Agent Pip to Applications. It is not signed with an Apple developer certificate, so macOS will block it the first time. Try to open it once, then go to **System Settings → Privacy & Security** and choose **Open Anyway**. Your Venice key is encrypted with your Mac's keychain and stays on your Mac.

**Linux:** an `.AppImage` for x86-64. Make it executable (`chmod +x Agent-Pip-*.AppImage`) and run it. Ubuntu may need `libfuse2` first, and without FUSE (as in a container) launch it as `./Agent-Pip-*.AppImage --appimage-extract-and-run`. It has been opened on an Ubuntu 26.04 XFCE desktop, where the workshop and the first-run key dialog showed correctly; sending a message from the Linux app has not been tried yet, so treat that side as untested. On Linux the Venice key is saved in a plain file only your user can read, in `~/.local/share/agent-pip/venice-key.txt`, rather than encrypted.

## Build the app

```sh
npm ci --ignore-scripts
node node_modules/electron/install.js
npm run dist
```

This builds `dist/Agent-Pip-<version>-arm64.dmg` for Apple silicon. The app asks for a Venice key once and encrypts it with the Mac's keychain. `npm run app` runs it without building. When its window is not in front, it notifies you if Pip needs an approval, finishes or hits a problem. `npm run dist -- --linux` builds the Linux `.AppImage`. Pushing a tag that begins with `v` has GitHub build the Linux one and create the release; the `.dmg` is then added from a Mac with `gh release upload <tag> dist/Agent-Pip-<version>-arm64.dmg`. Windows is left out for now because its tests hang there.

## Run in a browser

Requires Node 24.24 or newer. Nothing needs installing for this; the npm packages are only for the desktop app.

```sh
export VENICE_API_KEY='…'
npm start
```

Open the printed loopback URL. **New session** asks which folder Pip should work in: a recent one, the macOS folder chooser, or a typed path. A session stays with its folder. The folder you started the server in (or `AGENT_PIP_ROOT`) is always offered. The model is **Arlen** (`arlen-1`) until you pick another; `VENICE_MODEL` overrides the choice. The name of the project folder at the top right opens this dialog too (it says **Home** in your home folder), and **Settings** is at the bottom of the sidebar (`Cmd+,` or `Ctrl+,` opens it too).

The key stays in the Node server, not in browser code. A missing key is reported in the interface.

## Give Pip his own computer

Pip can have a Linux desktop of his own on a server you rent or own. You open one web page, chat to him and watch him work: he sees his screen, clicks, types, browses and installs software. **[Set up Pip’s PC](pc/README.md)** goes through it step by step.

There is no shared or public one. Pip's PC only exists if you set it up, on your server, with your password and your Venice key. You can also [run it on your own computer](pc/README.md#on-your-own-computer) with Docker.

> [!CAUTION]
> **On his own computer Pip never asks before doing anything.** Only give him a server, or at least a container, that has nothing on it you would mind losing.

To have the desktop app open there, press **Pip’s PC** at the top of its window and sign in once. It opens there from then on; **This Mac** (or **This computer**) beside it switches back. The two have separate chats and files, and the app’s notifications are only for the one on your own computer.

When you are on Pip's PC, **Focus view** at the top makes the picture bigger and puts the chat on its right.

## Command line

```sh
./bin/agent-pip run "Explain this project"
./bin/agent-pip run --root /path/to/project "List the files"
./bin/agent-pip run --session <id> "Continue here"
```

`--approve-writes` and `--approve-commands` explicitly allow those actions. Without either flag, those approvals are **denied** in the one-shot CLI. Replies go to stdout; workshop activity and errors go to stderr. MCP tools run there only if you set them to **Allow** or **Allow, Plan too**. An interactive command line and providers other than Venice are not included.

## In the chat

Type `@` to point Pip at a file or folder in the project. The session list shows which sessions are **Working…** and which are **Waiting for you**. The price above the chat is what Venice reports charging for that session, including web access. A reply you stop part-way is not counted, because Venice only gives the price at the end.

<img src="docs/approval.png" width="760" alt="Pip waves from his webcam while the chat shows one added line in index.html, with buttons to allow the edit, allow all edits or deny it.">

Drag the line between the picture and the chat to resize them, and double-click it to reset.

## Long chats

The more a chat holds, the longer the model takes to answer and the more each step costs, because everything in it is sent every time. Pip compacts a chat before it gets too long: the model reads a detailed summary in place of the older part, and about the latest tenth word for word (15,000 to 40,000 tokens). The full chat stays on your screen.

That happens at 400,000 tokens, or sooner if the model holds less: when 15% of its room is left, or 16,000 tokens if that is more. **Settings** changes the percentage or turns it off, and **Compact** above the chat does it straight away. A summary can miss a detail, so start a new chat for a new job, and put lasting rules in `AGENTS.md` or **Personal instructions**.

## Squeak, his helper

Pip can hand a whole job to Squeak, a second cat with a chat of his own. Exploring a big project or running a long series of commands fills Squeak's chat instead of yours, and only his report comes back, which keeps your chat quicker and cheaper. Pip carries on meanwhile, and tells you the outcome when the report arrives.

<img src="docs/pip-and-squeak.gif" width="760" alt="Asked to get Squeak to look through a bakery website, Pip hands the job over. Squeak, a small blue-grey cat, pops up beside him, runs its tests, cheers when they pass, and leaves. Pip then tells the user what he found.">

While Squeak works he sits beside Pip on the webcam, and a line above the message box says what he is doing; click it to read his chat, which stays out of the sidebar. He follows the same rules as Pip: in Plan he only reads, and on your computer his commands and edits ask you first. His edits are listed under **Changes**, his cost is added to the chat's, and **Stop** stops them both. He does one job at a time, cannot have helpers of his own, and leaves the screen and browser on Pip's PC to Pip.

He uses DeepSeek V4.1 Flash 1214 Unrestricted, a cheap private model, unless you choose another under **Settings → Models**. There you can also give him the same model as Pip, or have no helper. The command line does not use him.

## The budget jar

The jar beside Pip on the webcam shows what there is to spend. Without a budget it follows your Venice credit: full at your highest balance of the last 30 days, emptier as the credit goes, and fuller again whenever it goes up, however that happens. He checks about once a minute and after each reply, which is free.

<img src="docs/budget-jar.gif" width="760" alt="Pip pauses because his budget is nearly used up. He holds a jar labelled Budget up to the camera, moves it back and points inside with his paw. The user adds money, coins fill the jar and Pip carries on.">

To give him a limit, click the jar or open **Settings → Budget** and type an amount in US dollars. Everything Pip and Squeak spend, in every chat, comes out of it. A small budget is a few coins at the bottom, and $50 or more fills the jar. With a tenth left, he finishes the step he is on, stops, and shows you the jar. **Add and continue** tops it up; **Carry on anyway** lets him go until it is empty. It lasts until you top it up, and does not refill by itself.

Venice gives the price after each step, so he can go slightly over, and a reply you stop part-way is not counted. For a limit that cannot be passed, set one on the key in your Venice settings. The command line uses the same budget and stops with an error. Your computer and Pip's PC each have their own.

## Things Pip makes

When a project is finished, or a clear part of it, Pip makes something for his room to remember it by: a loaf for a bakery site, a glowing Solana logo for a Solana app. He holds it up, and you keep it or bin it.

<img src="docs/pips-things.gif" width="760" alt="Pip is asked to make something for a bakery website. He holds up a small pixel-art loaf, the user keeps it, and it appears on his bookshelf.">

There are six places: the curtain rail, the fairy lights, the wall, two shelves and beside the lamp. A new thing takes an empty one. When the room is full, it replaces the thing whose project you left alone longest, and that one goes in his box. Click anything in the room, or open **Settings → Pip's things**, to move it, pin it so it is never replaced, or throw it away. Everything you kept and took down is in the box. If you bin something he holds up, he offers to draw another.

### His gallery

<img src="docs/gallery.png" width="760" alt="Pip's gallery: shelves of pixel-art loaves and logos, with Pip waving from the floor, telling the user about one of them, and a cardboard box marked Scrap.">

The arrow on the right of his webcam slides across to his gallery: shelves of everything you kept, newest first, with Pip on the floor looking up at them. Point at something and he says what it is and when you made it. Click it to open its chat where it began. **Latest**, at the bottom right of the chat, takes you to the end again. If you deleted the chat, the thing stays as a keepsake.

To give up on a project, press **⋯** beside one of its chats and choose **Scrap this project**. What Pip made for it goes in the scrap box on the gallery floor, or a crumpled page of plans if he had made nothing. Click the box to tip it out. **Give it another go** puts the project back. Scrapping deletes nothing: your files and chats stay as they were.

### His fur

Commands that fail, and errors, wear Pip out. After three in a chat his fur is ruffled, after six it is patchy, and after ten he is nearly bald. When the tests pass, a command that failed works, or a reply ends on a command that works, he shakes, spins, and his fur is back. Saying no to him, stopping him, and searches that find nothing don't count. Each chat has its own.

You can also ask for something in a chat, such as “make a teapot for your wall”, and he puts it in the place you name. Whatever was there goes in his box. Each of the two tried cost 4 to 5 cents with Arlen.

By himself he makes one thing for each project and at most one a day, after Build replies that changed files or ran commands. Your model is sent the chat's title, your last few requests, his last reply and the names of files he changed, and it draws the picture. With Arlen that cost between 0.3 and 8.4 cents when tried. Switch it off, or ask for one now, under **Pip's things**. Eight well-known logos are drawn already: Solana, Bitcoin, Ethereum, JavaScript, TypeScript, Python, React and Docker. They belong to their owners.

## His window and special days

<img src="docs/days.png" width="760" alt="Pip on his webcam four times: in a Santa hat beside a tree, in a witch's hat with pumpkins, in a party hat with a cake and balloons, and on April Fools' Day, when Squeak sits in his place with a fake ginger tail.">

Type your town under **Settings → His days**, and the weather outside Pip's window is the same as yours, from drizzle to downpours, and the sun rises and sets when it does where you are. It happens gradually, in real time: pink and gold on a clear day, grey on a wet one. Until you choose a town it always rains, and the light changes around 7am and 7pm. **Live** under the picture follows the real sky, while **Daylight** and **Evening** hold it still. The weather comes from [Open-Meteo](https://open-meteo.com/), which needs no account. It is sent the town's position to about seven miles, and nothing else.

Choose the days he dresses up for: Christmas (1 to 26 December), Halloween (24 to 31 October), April Fools' Day and your birthday. He asks once, and none are on until you choose. Your birthday stays with his settings and is never sent to a model.

### The news

Switch on **Let Pip look at the news once a day** and he looks at Wikipedia's news and the articles most people read there the day before, picks one big, cheerful story, puts something about it on his desk and makes a small joke. Click it for the article. Articles about people, and any that mention death, illness, disaster, war, crime or politics, are taken out before Arlen sees them, and it is told to pick nothing on a grim day. No filter is perfect. A look cost 2 to 6 cents when tried. It is off until you switch it on.

### His diary

The purple book beside his jar is his diary. The next time you open him after a day you worked together, he writes a few lines about it: what you made, what went wrong and what was left to do. Days when you only talked don't get a page. Arlen is sent a sketch of that day's chats, not all of them. It is always Arlen, which is private, even if you have chosen another model. A page cost under a cent when tried. Tear out any page, or switch the diary off, under **His days**. It is kept in `diary.json` beside the sessions.

The news and the diary both come out of the budget jar, and he does neither when it is nearly empty.

## Show and tell

Press **⋯** beside a chat and choose **Show and tell** for a picture of Pip with what you made, the date, the cost and how many failures it took. **Clip** makes a seven-second film of it instead. Change the words, then save it. Both are made on your computer and go nowhere unless you send them.

## Plan and Build

In **Plan**, Pip can read, list and search, in the project and on the web, but cannot edit files or run commands. MCP tools are off there too, except any you set to work in Plan. In **Build** he can, with your approval. The buttons above the chat switch between them, and each session remembers which it used last.

**Auto-accept edits**, above the chat, lets Pip edit files in that session without asking. Commands still ask, and so do edits inside `.git`. Every edit is still listed under **Changes**, with **Undo**. An edit can change what an always-allowed command such as `npm test` does, so using both lets Pip run code he wrote without asking.

## Skills

A skill is a folder with a `SKILL.md`: instructions for one kind of work, in the format OpenCode and Claude Code use. **Settings → Skills** lists the ones on the computer Pip is using. They all start switched off. Pip sees the name and description of each one you switch on, and loads the rest when a job calls for it. **Use now** starts your message with a request for one.

<img src="docs/skills.png" width="560" alt="The Skills tab in Settings, with one skill from the project and two personal ones. Two are switched on.">

**Add skill** takes a folder or a link to a public GitHub repository, shows you what is in it, and copies the ones you choose into Pip's data folder. A GitHub link is held to the commit you were shown. **Remove** deletes that copy. To update one, remove it and add it again.

He looks in `.agents/skills`, `.opencode/skills` and `.claude/skills` in the project, then in `skills` in his data folder, `~/.agents/skills`, `~/.config/opencode/skills` and `~/.claude/skills`.

> [!CAUTION]
> Pip follows the skills you switch on, and they stay on if their files change later. Read a skill before switching it on if you didn't write it. Scripts in a skill run as ordinary commands: he asks first on your computer, and never asks on his own.

Skills written for tools Pip doesn't have may only partly work.

## Hooks

A hook is a command of yours that runs by itself: when a session starts, before or after a tool, or before a long conversation is compacted. **Settings → Hooks** lists them. It runs in the project's folder through the shell, for up to a minute, without your Venice key. Pip sees what it prints. If one that runs *before* a tool fails, the tool doesn't run.

<img src="docs/hooks.png" width="560" alt="The Hooks tab in Settings, with one that tidies files after edits and one that keeps Pip out of .env files.">

```sh
npx prettier --write "$PIP_FILE"                    # after edits
case "$PIP_FILE" in *.env) echo "Hands off"; exit 1;; esac   # before edits
```

`PIP_EVENT`, `PIP_PROJECT`, `PIP_TOOL`, `PIP_FILE` and `PIP_COMMAND` say what is happening, and the full details arrive as JSON on standard input.

> [!CAUTION]
> Hooks run without asking. If one runs a script or tool from the project, Pip can change what it does by editing the project. A hook before edits doesn't see files changed by a command.

## MCP servers

An MCP server is a program that gives Pip extra tools, such as a database or an issue tracker. **Settings → MCP** lists yours. A new Pip starts with two, **Memory** and **Context7**, described under [Marketplace](#marketplace); switch them off or remove them there if you don’t want them. Add one by its command, or by pasting the JSON block its instructions give for other apps. It runs on the computer Pip is using, starts when he needs it and stops when you quit.

<img src="docs/mcp.png" width="560" alt="The MCP tab in Settings, with a running recipes server and a choice of Ask, Allow, Allow Plan too or Off for each of its tools.">

Set each tool to **Ask**, **Allow**, **Allow, Plan too** or **Off**, or use **All tools** to set a whole server at once. He asks before every use until you choose **Allow**, and asks again if the server changes what the tool says it does. In Plan he has only the tools set to **Plan too**, which suits a memory server; Plan can't promise that nothing changes if you choose it for others. On his own computer he never asks, but **Off** still holds. Every tool that is on makes each message a little longer, so switch off the ones you don't need.

> [!CAUTION]
> A server can do anything you can, whatever its tools are set to. Only add ones you trust. Keys you give it are kept in `mcp.json` in the data folder, which only your account can read, but they are not encrypted.

Servers on other computers, and MCP resources and prompts, are not supported yet.

## Marketplace

**Marketplace** in the sidebar is a short, hand-picked list of skills and MCP servers made by other people. Each item comes from its maker's own repository or package, held to the version that was picked, so a later change by its maker doesn't reach you. The list itself is [`public/marketplace.json`](public/marketplace.json) here, so it can grow without a new version of Pip; without a connection he shows the copy he came with.

<img src="docs/marketplace.png" width="560" alt="The Marketplace, with a Venice group at the top, then servers such as Memory and Context7, each with its maker, its command and an Add and start button.">

The servers are Venice, Memory, Context7 for up-to-date library documentation, a Playwright browser, GitHub, your Documents folder and Chrome DevTools. The skills cover web design, debugging, testing, PDFs, Word documents, spreadsheets, building MCP servers, researching the last 30 days and working out a website's API, along with all 28 of [Venice's own](https://github.com/veniceai/skills). Skills you add wait under **Settings → Skills**, switched off.

Pip makes images and videos [by himself](#making-images-and-videos), so you only need the **Venice** server for more, such as music and speech. It charges your key directly: the budget jar doesn't count it, and its tools don't show a price first.

Memory and Context7 are already on in a new Pip. They are downloaded from npm with your first message, and Context7 sends what Pip looks up to its maker, Upstash. If you used Pip before they came with him, add them here.

**Memory** lets Pip remember things between chats, in `agent-pip-memory.jsonl` in your home folder. He may not save something unless you ask, so say "add to memory". To let him use it in Plan as well, open **Settings → MCP** and set **All tools** to the choice ending in **Plan too**. Your computer and Pip's PC each have their own memory.

Being listed isn't a guarantee. Read a skill or a server's command before you add it. A server's own package is held to one version, but the packages it depends on may not be. Most servers need [Node.js](https://nodejs.org) on the computer Pip is using.

To suggest something, [open an issue](https://github.com/JaeSwiftxyz/Agent-Pip/issues).

## Web access

Pip can search the web and read public pages through Venice, at $0.01 a call on top of the model's price. He opens an address without asking if you typed it in the session or it came from an earlier search or page. He asks about any other, because a hostile page could try to make him send your code away inside an address. The one-shot CLI denies those. Reddit and X refuse to be read.

## Messages while Pip works

Send a message during a reply and it waits as **Pending**. Pip reads it at his next step, once any edit or command he has started is finished. **Take back** returns it to the message box, and **Stop** does that too before ending the reply. Rename or delete a session with **⋯** beside its name.

## Long-running commands

Pip can start a dev server, watcher or long build in the background. It needs your approval like any command, then keeps running while he carries on and after his reply ends, and he can read its output later. **Running** above the chat shows each one's output, a link if it printed a local address, and **Stop**. Quitting Agent Pip or deleting the session stops them.

When a command prints more than 4,000 characters, Pip is given the start and the end and can look up the rest, which keeps long chats quicker and cheaper. The full output is kept in `backups` beside the sessions.

## Models and images

Click the model's name below the message box to choose another Venice model. The list shows which are private and which are anonymised: see [Privacy](#privacy). **Chat only** models cannot use Pip's tools, so they cannot see your project. Venice may refuse models your account has no access to. The choice is used by every session and by the command line, and is kept in `model.json` beside the sessions. On his webcam, the tag on Pip's collar shows a short name for it, such as OPUS 5.6.

<img src="docs/models.png" width="500" alt="The model list, showing whether each model is private or anonymised, whether it sees images, its size and its price.">

Paste, drop or add images to show them to Pip. They are shrunk, stored in `images` beside the sessions on your computer and given to the model again with each step, up to the number the model accepts.

## Watching him work

On your own computer, a screen opens beside Pip once there is something to show. **Preview** has the web page he is building, drawn as it would look on a wide screen, and refreshes when a file it uses changes. If he starts a development server, it shows that instead, and it shows images and videos he makes. **Console** has his commands and what they print, as they run. It goes to whichever he is using until you choose one yourself.

Drag the lines to resize the pictures. **Pip**, **Both** and **His work** choose what you see. On Pip's PC, his desktop is there instead.

A page Pip writes opens by itself, so it starts without the internet and can only use web files in its project. If it asks for anything online, such as a font, you see which site and can choose **Allow internet**. That lasts for the chat until Pip closes, and a page with the internet could also send those files out. A development server is an ordinary command, so this does not apply to it.

## Making images and videos

Ask for an image or a video in **Build**. Pip shows what he will make, with which model and for about how much, and waits for your answer. What he makes appears in the chat and is saved in the project, in `images` or `videos` unless you say where. He never overwrites a file.

To choose how, click the model's name below the message box, then **Images** or **Videos**. Each has its own list, kept apart from the chat models, with the choices that model offers: one to four images at a time, shape, resolution and quality, or a video's length and sound. The price for your choices is beside them. You can also just ask for something else, such as "four of them, in 16:9".

You can let him make images without asking. Videos ask every time, even on Pip's PC, because one can cost dollars. Both count towards the budget jar, and he won't start one that costs more than is left. A video takes minutes. If you stop waiting, it is already paid for, so ask him to fetch it within a day rather than make it again.

Pip can't see what he made. Plan, Squeak and the command line can't make images or videos, and neither can **Chat only** models.

## Rules and trusted commands

Pip follows `AGENTS.md` from the project folder and from its repository above it. Personal rules come from `AGENTS.md` beside the sessions or, if there is none, OpenCode's `~/.config/opencode/AGENTS.md`. The model is given these with each message.

**Always allow** on a command lets Pip run that exact command in that project without asking. **Always allowed** above the chat lists them and removes them. The one-shot CLI ignores this list.

## Privacy

Agent Pip has no server of his own, and your chats are kept on your computer. To answer you, the model has to read your message and whatever Pip opened for the job. That reaches it through Venice, over an encrypted connection, and Venice doesn't store it. What happens next depends on the model:

- **Private models store nothing.** Whoever runs the model uses what you send to answer you and keeps no copy. Arlen, which Pip starts with, is private, and so are Squeak's model and the ones first chosen for images and videos.
- **Anonymised models**, such as ChatGPT and Claude, belong to other companies. Venice hides who you are from them, but they can read what Pip sends and may keep it under their own rules. Choose a private model for anything confidential.

Venice does record what it needs to bill you, such as the time, the model and the number of tokens, but not the words. It holds a video until Pip has downloaded it. Web searches go to a search company through Venice, your town's rough position goes to Open-Meteo if you ask for your weather, Wikipedia is asked for its news if you switch that on, and an MCP server you add has rules of its own. Venice explains all this on [its privacy page](https://docs.venice.ai/overview/privacy).

## Boundaries and data

Tools are confined to the session's approved project root, including symlinks. Reads and searches do not prompt; every edit shows a diff before changing a file, unless you auto-accept edits; commands run as an argv array, without a shell, with a timeout and the Venice key removed from the child environment. Command approval is still a real trust decision: the approved command runs with your user's normal privileges, so review its arguments. The one-shot CLI denies both categories unless explicitly allowed; the browser waits for your answer in its approval card.

Pip can read everything in the folder you choose without asking, so choose a project folder rather than your home folder. While Pip works, the chat shows its thinking, reply, tool calls and command output as they arrive. Thinking and tool calls are collapsed to one line each by default; click one to see the rest. Either can be opened or hidden completely in **Settings**. Hiding tool calls also hides command output and Squeak's notes, but never an approval request. Thinking is saved with the session and is not sent back to the model. Replies ease in as text arrives. **Settings** covers defaults for new chats (Build or Plan, auto-accepting edits), personal instructions, permission rules for commands (`allow`, `ask` or `deny` patterns, last match winning), how thinking and tool calls open, text size, animations, Enter versus Cmd/Ctrl+Enter, and notifications or a soft sound. There is no step limit unless you set one; with one set, his last step is a text wrap-up with tools off. **Changes** lists the edits Pip wrote in a session; files altered by an approved command are not tracked. **Undo** takes back the latest edit to a file, unless the file has changed since; the earlier contents are kept in `backups` beside the sessions. **Stop** ends the reply and any command it started, and quitting the server does the same.

Sessions are JSON in `~/Library/Application Support/agent-pip` on a Mac or `~/.local/share/agent-pip` on Linux, unless `AGENT_PIP_DATA_DIR` overrides it. Session content includes prompts, replies, tool arguments and results; the Venice API key is not saved there. No remote service is run by Agent Pip, no automatic publishing or git push is performed, and the HTTP server binds to `127.0.0.1` only, unless you set `AGENT_PIP_HOST` as Pip’s PC does inside its container.

## Art and tests

Pip is a sprite sheet, `public/pip.png`: sleeping, walking, jumping, hammering, typing, reading, drinking tea, waving, cheering and looking sheepish. He waves when he needs your approval, and cheers or looks sheepish when a command that looks like a test run passes or fails. The light outside is worked out in `public/seasons.js` from the sun's height at your town. `docs/art/make-sprites.py` builds it from two of the pictures in `docs/art/concepts` (needs Python with Pillow and numpy; running the app does not). The room is drawn in code. On your computer he sleeps on the rug until you give him something to do, then goes to his computer and is seen through its webcam until you next open the app. On his own PC it is the same in every view, and beside his desktop he starts there. The webcam picture is `public/webcam.png`, built by `docs/art/make-webcam.py` (which also needs scipy) and moved by `public/webcam.js`. The jar is drawn in code, and the logos in `src/logos.ts` are built by `docs/art/make-logos.py`. Squeak, `public/squeak.png`, is the same kitten made smaller and recoloured by that script.

```sh
npm test
```

See `docs/superpowers/2026-12-27-agent-pip-design.md` and `docs/superpowers/plans/2026-12-27-agent-pip.md` for design and scope.

## Licence

[MIT](LICENSE). Use, change and share Pip freely, as long as you keep the copyright notice.
