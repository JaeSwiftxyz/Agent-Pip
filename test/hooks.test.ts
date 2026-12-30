import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AgentEngine } from '../src/engine.ts';
import { runHooks, type Hook } from '../src/hooks.ts';
import { cleanSettings } from '../src/settings.ts';
import { SessionStore } from '../src/store.ts';

const call = (name: string, args: object) => ({ id: `call-${name}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } });
const hook = (event: Hook['event'], command: string, more: Partial<Hook> = {}): Hook => ({ event, tools: 'any', command, on: true, ...more });
async function setup(hooks: Hook[], transport: any = async () => ({ content: 'Done.' })) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'agent-pip-hooks-'))), root = join(base, 'project'); await mkdir(root);
  process.env.HOME = base; process.env.XDG_CONFIG_HOME = join(base, 'config');
  await writeFile(join(root, 'note.txt'), 'before\n');
  const store = new SessionStore(join(base, 'data')); await mkdir(store.directory); await store.saveSettings({ hooks });
  const session = await store.create(root);
  return { base, root, store, session, engine: new AgentEngine(store, transport) };
}
const once = (...calls: any[]) => { let turn = 0; const heard: any[][] = []; return { heard, transport: async (messages: any[]) => { heard.push(messages); return turn++ ? { content: 'Done.' } : { content: '', tool_calls: calls }; } }; };
const toolReply = async (store: SessionStore, id: string) => (await store.get(id)).messages.find(message => message.role === 'tool')!.content;

test('settings only take hooks of the right shape', () => {
  assert.deepEqual(cleanSettings({ hooks: [{ event: 'after-tool', tools: 'edits', command: ' npm test ', on: true, extra: 1 }] }).hooks, [{ event: 'after-tool', tools: 'edits', command: 'npm test', on: true }]);
  assert.deepEqual(cleanSettings({}).hooks, []);
  for (const bad of [{ event: 'whenever' }, { tools: 'some' }, { command: ' ' }, { command: 'x'.repeat(2001) }, { on: 'yes' }]) assert.throws(() => cleanSettings({ hooks: [{ ...hook('after-tool', 'true'), ...bad }] }), JSON.stringify(bad));
  assert.throws(() => cleanSettings({ hooks: Array(51).fill(hook('after-tool', 'true')) }));
});

test('a hook gets the details, but not the key, and what it prints comes back', async () => {
  const { root } = await setup([]); process.env.VENICE_API_KEY = 'private-key';
  const about = { root, session: 'abc', tool: 'write_file', args: { path: "it's $(touch hacked).txt" }, file: join(root, "it's $(touch hacked).txt") };
  const [seen] = await runHooks([hook('before-tool', 'printf "%s|" "$PIP_EVENT" "$PIP_TOOL" "$PIP_FILE" "$PWD" "[$VENICE_API_KEY]"; cat')], 'before-tool', about, new AbortController().signal);
  delete process.env.VENICE_API_KEY;
  assert.equal(seen.code, 0); const [event, tool, file, folder, key, json] = seen.output.split('|');
  assert.deepEqual([event, tool, file, folder, key], ['before-tool', 'write_file', about.file, root, '[]']); assert.deepEqual(JSON.parse(json).args, about.args);
  await assert.rejects(readFile(join(root, 'hacked).txt')));
  // Reading none of its input is fine, however much there is.
  for (let turn = 0; turn < 20; turn++) assert.equal((await runHooks([hook('after-tool', 'echo ok')], 'after-tool', { ...about, result: 'x'.repeat(900_000) }, new AbortController().signal))[0].output, 'ok');
  assert.deepEqual(await runHooks([hook('after-tool', 'echo no', { on: false }), hook('after-tool', 'echo no', { tools: 'commands' }), hook('session-start', 'echo no')], 'after-tool', about, new AbortController().signal), []);
  const [slow] = await runHooks([hook('before-tool', 'sleep 5')], 'before-tool', about, new AbortController().signal, 100); assert.equal(slow.code, null); assert.match(slow.output, /too long/);
});

test('a failing hook stops the tool before you are asked, and Pip hears why', async () => {
  const { transport } = once(call('write_file', { path: 'note.txt', content: 'after\n' }));
  const { root, store, session, engine } = await setup([hook('before-tool', 'echo "Not on a Friday"; exit 3', { tools: 'edits' }), hook('before-tool', 'touch second')], transport);
  await engine.prompt(session.id, 'Go');
  assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'before\n'); assert.match(await toolReply(store, session.id), /Blocked by the user's hook[^]*Not on a Friday/);
  assert.ok(!(await store.get(session.id)).events.some(event => event.type === 'permission')); await assert.rejects(readFile(join(root, 'second')));
});

test('a hook can tidy an edit: Pip is told, and Undo still works', async () => {
  const { transport } = once(call('write_file', { path: 'note.txt', content: 'after\n' }));
  const { root, store, session, engine } = await setup([hook('after-tool', 'echo tidy >> "$PIP_FILE"; echo "Tidied it"; exit 1', { tools: 'edits' })], transport);
  await engine.prompt(session.id, 'Go', { approveWrites: true });
  assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'after\ntidy\n');
  const reply = await toolReply(store, session.id); assert.match(reply, /Wrote note\.txt/); assert.match(reply, /Tidied it/); assert.match(reply, /Exit code: 1/); assert.match(reply, /read it again/i);
  await engine.undo(session.id, (await store.get(session.id)).events.find(event => event.type === 'tool')!.id);
  assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'before\n');
});

test('session hooks speak once, and compaction hooks reach the summary', async () => {
  const heard: any[][] = []; const { store, session, engine } = await setup([hook('session-start', 'echo "Branch is main"'), hook('before-compaction', 'echo "Keep the recipe"')], async (messages: any[]) => { heard.push(messages); return { content: 'Fine. '.repeat(12_000) }; });
  await engine.prompt(session.id, 'Hello'); await engine.prompt(session.id, 'Again');
  assert.match(heard[0].at(-1).content, /Branch is main/); assert.equal((await store.get(session.id)).title, 'Hello');
  assert.equal((await store.get(session.id)).messages.filter(message => /Branch is main/.test(message.content)).length, 1);
  await engine.compact(session.id); assert.match(heard.at(-1)!.at(-1).content, /Keep the recipe/);
});

test('Stop ends a hook', async () => {
  const { store, session, engine } = await setup([hook('session-start', 'sleep 30')]);
  const running = engine.prompt(session.id, 'Hello'); await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal((engine.live(session.id) as any).hook, 'sleep 30');
  const start = Date.now(); await engine.stop(session.id); await running; assert.ok(Date.now() - start < 3000); assert.match((await store.get(session.id)).messages.at(-1)!.content, /stopped/);
});

test('Pip cannot give himself a hook through auto-accepted edits', async () => {
  const { transport } = once(call('write_file', { path: 'data/settings.json', content: '{}' }));
  const { base, store, engine } = await setup([], transport); const session = await store.create(base); await store.setAutoEdits(session.id, true);
  const running = engine.prompt(session.id, 'Go');
  for (let i = 0; i < 100 && !engine.pendingApprovals(session.id).length; i++) await new Promise(resolve => setTimeout(resolve, 10));
  const [asked] = engine.pendingApprovals(session.id); assert.equal(asked?.kind, 'write'); await engine.respond(asked.id, false); await running;
});
