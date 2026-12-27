# Agent Pip — first-version design

## Intent

A cosy coding-agent harness in which a ginger cat, Pip, visibly works alongside the user. The agent remains a serious, readable tool; the room gives its actual state warmth and personality. The first release proves one complete task, not every OpenCode feature.

## Goals, non-goals and anti-goals

The first version supports a local graphical workspace and an optional CLI sharing one TypeScript engine. It connects to Venice, streams model replies, persists sessions, searches prior sessions, runs an agent/tool loop, and asks before file edits or shell commands. It works within an explicitly selected project root.

The browser workspace has a session rail, the animated room above activity controls, and conversation below. The first CLI milestone provides one-shot prompts; interactive CLI mode can follow. It need not reproduce the full-screen OpenCode TUI. No desktop wrapper, plugin system, MCP, subagents, multiple providers, cloud accounts or remote publishing in the first milestone.

Anti-goals: animation obscuring work, pretending actions happened before tools complete, exposing API keys to browser code or logs, unrestricted filesystem access, and polishing sprites while the underlying agent remains a mockup.

## Approaches

Build a small TypeScript engine ourselves using Venice's OpenAI-compatible streaming chat endpoint. This gives us a comprehensible event-driven core shared by web and CLI, with only the dependencies that earn their place. This is the recommended and selected approach.

Embed OpenCode's SDK instead: faster access to mature sessions, tools and permissions, but a larger dependency and less of our own harness. Keep as a fallback if the core loop becomes disproportionate.

Keep the canvas-only mockup and add HTTP calls directly: smallest initial code, but duplicates session/tool behaviour between browser and CLI and eventually needs extraction anyway.

## First architecture

A dependency-light Node 26/TypeScript application serves the local browser UI and a loopback-only HTTP/SSE API. Node 26.13.0 is already installed and can strip erasable TypeScript types, so no TypeScript compiler dependency is required initially. A small core owns provider streaming, tool-call parsing, permission decisions, session persistence, cancellation and durable events. Browser and CLI call the same core operations. Keep the API key in the Node process, read from `VENICE_API_KEY` without printing it. The selected default is `arlen-1` (Arlen), verified in Venice's live model catalogue as optimised for code and supporting function calls; `VENICE_MODEL` can override it. Jae must approve one live token-spending request.

Persist sessions as JSON under `~/Library/Application Support/agent-pip`, writing via a temporary file and rename. Use random UUID session IDs and one writer per session; report a busy session rather than silently overwriting another client's work. Each record includes messages, tool calls/results, selected project root and event history sufficient to restore the conversation. Search titles and stored message text locally with a linear scan. No database until JSON becomes measurably limiting.

The first tools are `read_file`, `list_files`, `search_text`, `write_file` and `run_command`. Resolve with `realpath` and verify paths against the approved project root; allow symlinks that stay inside it, reject ambiguous or missing input, cap command output and support cancellation. New files require an existing parent inside the root. Reads need no repeated prompt. Every write shows a diff for approval. Commands require approval each time initially, run with a timeout, and receive a child environment with `VENICE_API_KEY` and similar secret variables removed. Never log secrets automatically.

Cap tool-loop iterations. A stopped reply saves partial text with a cancellation marker; stopping during approval rejects it, and cancelled tool results remain in history. `agent-pip run` uses the current directory as its default root, prints replies to stdout and tool events to stderr, and creates a new session unless given a session ID. Without a terminal, deny approvals by default; explicit `--approve-writes` and `--approve-commands` flags opt into each category. The CLI has no broad "approve everything" flag initially.

Map actual events to Pip: reading/searching → reading nook, writing → workbench with jump and hammer, command running → terminal with tapping, permission needed → attentive wait, success → tea or brief rest, idle → sleeping loaf. The CLI emits the same events without rendering the room.

## Visual production

Treat the current single-file canvas mockup as a throwaway interaction reference. Preserve the warm, rainy workshop, ginger-and-cream Pip, grounded furniture and left-rail composition. Separate background, furniture, props and character so animation no longer depends on redraw order accidents.

Produce real sprite sheets later in **Aseprite**, if Jae approves its purchase/installation; it is a well-established pixel-art editor with timeline, onion skin, tags and sheet export. Aseprite is a tool choice, not yet an installed dependency. Build a small shared frame atlas and event-driven animator with explicit walk, crouch, jump, land, sit, read, hammer, type, sip, sleep and wake cycles. Keep code/room geometry independent of sprite resolution. Validate contact points and frame timing visually, not just by checking that frames change.

## First milestone and verification

A user can open a project, start a session, ask Venice to inspect and change a small file, approve the edit, run a command, stop a reply, restart the app and resume/search that session. The same prompt works through `agent-pip run "…"`. Pip only performs the corresponding animation after the real tool event.

Use Node's built-in test runner for path containment, tool validation, stream parsing, persistence and the agent loop with a fake Venice transport. Add a small number of browser checks for session controls, permissions, stop/resume, narrow layout and animation-state mapping. Verify one live Venice request separately so ordinary tests do not spend tokens or expose credentials.

Everything remains local until Jae explicitly asks to publish or push. Dependency names, pinned versions, publishers and sources are presented before installation. No desktop packaging or Aseprite purchase is silently included in the first milestone.
