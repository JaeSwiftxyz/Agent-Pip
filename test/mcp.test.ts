import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AgentEngine } from '../src/engine.ts';
import { McpHub, readServers } from '../src/mcp.ts';
import { createServer } from '../src/server.ts';
import { SessionStore } from '../src/store.ts';

const script = fileURLToPath(new URL('./mcp-server.mjs', import.meta.url)), quote = (text: string) => `'${text}'`;
const call = (name: string, args: object) => ({ id: `call-${name}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } });
async function setup(...behaviours: string[]) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'agent-pip-mcp-'))), root = join(base, 'project'), log = join(base, 'log'); await mkdir(root);
  process.env.HOME = base; process.env.XDG_CONFIG_HOME = join(base, 'config');
  const store = new SessionStore(join(base, 'data')), hub = new McpHub(store);
  for (const how of behaviours) await hub.add([{ name: how, command: `${quote(process.execPath)} ${quote(script)} ${how} ${quote(log)}`, env: { NOTES_KEY: 'note-key' } }]);
  return { base, root, log, store, hub };
}
const signal = () => new AbortController().signal;
const waitFor = async (check: () => unknown) => { for (let i = 0; i < 300; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 10)); } throw new Error('Timed out.'); };

test('reads the JSON that server instructions give', () => {
  assert.deepEqual(readServers('{"mcpServers":{"my notes":{"command":"npx","args":["-y","@me/notes","it\'s here"],"env":{"KEY":"a b"}}}}'), [{ name: 'my-notes', command: "npx -y @me/notes 'it'\\''s here'", env: { KEY: 'a b' } }]);
  assert.deepEqual(readServers('"mcpServers": {"a": {"command": "run me.sh"}}'), [{ name: 'a', command: 'run me.sh', env: {} }]);
  assert.deepEqual(readServers('{"mcp":{"b":{"type":"local","command":["node","x.js"],"environment":{"N":1}}}}'), [{ name: 'b', command: 'node x.js', env: { N: '1' } }]);
  assert.deepEqual(readServers('{"c":{"command":"c"}}').map(({ name }) => name), ['c']);
  assert.throws(() => readServers('{"mcpServers":{"far":{"url":"https://example.com/mcp"}}}'), /another computer/);
  for (const bad of ['{', '{}', '[]', '{"mcpServers":{"x":{}}}', '{"mcpServers":{"x":{"command":"x","env":{"A B":"1"}}}}', '{"mcpServers":{"!!":{"command":"x"}}}']) assert.throws(() => readServers(bad), bad);
});

test('speaks to new, old and awkward servers', async () => {
  const { base, hub } = await setup('modern', 'legacy', 'noisy', 'fragile', 'silent'); process.env.VENICE_API_KEY = 'private-key';
  try {
    const tools = await hub.ready(signal());
    assert.deepEqual(tools.map(({ id }) => id).sort(), ['fragile', 'legacy', 'modern', 'noisy', 'silent'].flatMap(name => [`mcp__${name}__add_note`, `mcp__${name}__get_env`]));
    for (const name of ['modern', 'legacy', 'noisy', 'fragile', 'silent']) {
      const [add, env] = ['add_note', 'get.env'].map(tool => tools.find(known => known.server === name && known.tool === tool)!);
      assert.equal(add.rule, 'ask'); assert.match(add.definition.function.description, /Adds a note/);
      const reply = await hub.call(add, { text: 'tea' }, signal()); assert.match(reply, /Noted: tea/, name); assert.match(reply, /image\/png/); assert.match(reply, /inside/); assert.match(reply, /note:2/);
      assert.equal(await hub.call(env, {}, signal()), `note-key|undefined|${base}`);
      assert.equal(await hub.call(add, { text: 'split' }, signal()), 'café');
    }
    const add = tools.find(({ server }) => server === 'modern')!;
    assert.match(await hub.call(add, { text: 'wrong' }, signal()), /reported a problem[^]*No room/);
    await assert.rejects(hub.call(add, { text: 'refuse' }, signal()), /Unknown tool/); await assert.rejects(hub.call(add, { text: 'ask' }, signal()), /question/);
  } finally { delete process.env.VENICE_API_KEY; assert.equal(await hub.stopAll(), 5); }
});

test('a server that cannot start is explained, left alone, and does not hold up the rest', async () => {
  const { hub, log } = await setup('broken', 'newer', 'modern');
  try {
    assert.deepEqual((await hub.ready(signal())).map(({ server }) => server), ['modern', 'modern']);
    const [broken, newer] = await hub.list(); assert.equal(broken.status, 'failed'); assert.match(broken.error!, /NOTES_KEY/); assert.match(newer.error!, /version/);
    await hub.add([{ name: 'gone', command: 'no-such-program-here', env: {} }]); await hub.ready(signal()); assert.match((await hub.list()).at(-1)!.error!, /not found/);
    await hub.add([{ name: 'bare', command: 'PATH=/nowhere; npx -y something', env: {} }]); await hub.ready(signal()); assert.match((await hub.list()).at(-1)!.error!, /needs Node\.js, from nodejs\.org/);
    // Stopping is noticed, and the next message starts it again.
    const [add] = (await hub.ready(signal())); await assert.rejects(hub.call(add, { text: 'crash' }, signal()), /stopped/);
    await waitFor(async () => (await hub.list())[2].status === 'stopped');
    const [again] = await hub.ready(signal()); assert.match(await hub.call(again, { text: 'back' }, signal()), /Noted: back/);
    const stop = new AbortController(), slow = hub.call(again, { text: 'slow' }, stop.signal); setTimeout(() => stop.abort(new DOMException('Stopped by user.', 'AbortError')), 50);
    await assert.rejects(slow, { name: 'AbortError' }); await waitFor(async () => (await readFile(log, 'utf8')).includes('notifications/cancelled'));
  } finally { await hub.stopAll(); }
});

test('allowing lasts only while the tool stays the same, and Off hides it', async () => {
  const { hub, log, store } = await setup('modern');
  try {
    await hub.ready(signal()); await hub.setRule('modern', 'add_note', 'allow'); await hub.setRule('modern', 'get.env', 'off');
    assert.deepEqual((await hub.ready(signal())).map(({ tool, rule }) => [tool, rule]), [['add_note', 'allow']]); assert.deepEqual(await hub.tools(true), []);
    await hub.setRule('modern', 'add_note', 'plan'); assert.deepEqual((await hub.tools(true)).map(({ tool }) => tool), ['add_note']);
    await writeFile(`${log}.changed`, ''); assert.deepEqual((await hub.ready(signal())).map(({ rule }) => rule), ['ask']);
    assert.deepEqual(await hub.tools(true), []); await assert.rejects(hub.setRule('modern', 'nope', 'allow')); await assert.rejects(hub.setRule('modern', 'add_note', 'maybe' as any));
    await hub.setRule('modern', undefined, 'plan'); assert.deepEqual((await hub.tools(true)).map(({ tool }) => tool), ['add_note', 'get.env']); await hub.setRule('modern', undefined, 'ask'); assert.deepEqual((await store.mcpServers())[0].rules, {});
    await hub.setOn('modern', false); assert.deepEqual(await hub.ready(signal()), []); assert.equal((await hub.list())[0].status, 'off');
    await assert.rejects(hub.add([{ name: 'Modern', command: 'x', env: {} }]), /already/);
    assert.equal((await stat(join(store.directory, 'mcp.json'))).mode & 0o777, 0o600);
    await hub.remove('modern'); assert.deepEqual(await hub.list(), []);
  } finally { await hub.stopAll(); }
});

test('Pip asks before each MCP tool until it is always allowed, and never has them in Plan mode', async () => {
  const { root, store } = await setup('modern'); const offered: string[][] = [], told: string[] = []; let turn = 0;
  const engine = new AgentEngine(store, (async (messages: any[], tools: any[]) => { told.push(messages[0].content); offered.push(tools.map(tool => tool.function.name)); return turn++ % 2 ? { content: 'Done.' } : { content: '', tool_calls: [call('mcp__modern__add_note', { text: 'tea' })] }; }) as any);
  const session = await store.create(root), replies = async () => (await store.get(session.id)).messages.filter(message => message.role === 'tool').map(message => message.content);
  try {
    await engine.prompt(session.id, 'Plan', { mode: 'plan' }); assert.ok(!offered[0].some(name => name.startsWith('mcp__'))); assert.match((await replies())[0], /not available in Plan mode/); assert.match(told[0], /If asked to remember something and you have no tool here to save it, say it needs Build/);
    await engine.prompt(session.id, 'Command line', { mode: 'build', interactive: false, approveCommands: true }); assert.match((await replies())[1], /denied/);
    let running = engine.prompt(session.id, 'Go', { mode: 'build' }); const question = async () => (await store.get(session.id)).events.findLast(event => event.type === 'permission')?.data as any; await waitFor(question);
    const [asked] = engine.pendingApprovals(session.id); assert.equal(asked.kind, 'mcp'); assert.deepEqual(asked.args, { text: 'tea' }); assert.deepEqual((await question()).mcp, { server: 'modern', tool: 'add_note' });
    await engine.respond(asked.id, true, true); await running; assert.match((await replies())[2], /Noted: tea/); assert.deepEqual(await store.allowedCommands(session.root), []);
    await engine.prompt(session.id, 'Again', { interactive: false }); assert.match((await replies())[3], /Noted: tea/);
    // On his own computer he does not ask, but Off still holds.
    engine.ownComputer = true; await engine.mcp.setRule('modern', 'add_note', 'off'); await engine.prompt(session.id, 'Off'); assert.match((await replies())[4], /not available/);
    await engine.mcp.setRule('modern', 'add_note', 'ask'); await engine.prompt(session.id, 'Own'); assert.match((await replies())[5], /Noted: tea/);
    // In Plan he has only what was allowed there, even on his own computer.
    await engine.prompt(session.id, 'Plan', { mode: 'plan' }); assert.match((await replies())[6], /not available in Plan mode/);
    engine.ownComputer = false; await engine.mcp.setRule('modern', 'add_note', 'plan'); await engine.mcp.stopAll();
    await engine.prompt(session.id, 'Plan', { mode: 'plan' }); assert.match((await replies())[7], /Noted: tea/); assert.deepEqual(offered.at(-1)!.filter(name => name.startsWith('mcp__')), ['mcp__modern__add_note']);
    await engine.prompt(session.id, 'Build', { mode: 'build' }); assert.match((await replies())[8], /Noted: tea/);
  } finally { await engine.stopAll(); }
});

test('the page can manage servers and never sees their keys', async () => {
  const { store, root } = await setup(); const app = await createServer({ store, port: 0, root }), url = `http://127.0.0.1:${app.port}/api/mcp`;
  const post = async (body: object) => { const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: response.status, text: await response.text() }; };
  const list = async () => (await fetch(url)).text();
  try {
    assert.equal((await post({ action: 'add', name: 'notes', command: `${quote(process.execPath)} ${quote(script)} modern`, env: 'NOTES_KEY=very=private\n\n# comment\n' })).status, 200);
    await waitFor(async () => JSON.parse(await list())[0].status === 'ready');
    const text = await list(), [notes] = JSON.parse(text); assert.doesNotMatch(text, /private/); assert.deepEqual(notes.env, ['NOTES_KEY']); assert.deepEqual(notes.tools.map(({ name, rule }: any) => [name, rule]), [['add_note', 'ask'], ['get.env', 'ask']]);
    assert.equal((await store.mcpServers())[0].env.NOTES_KEY, 'very=private');
    assert.equal((await post({ action: 'tool', name: 'notes', tool: 'add_note', rule: 'allow' })).status, 200); assert.equal((await post({ action: 'set', name: 'notes', on: false })).status, 200);
    for (const bad of [{ action: 'add', name: '', command: 'x' }, { action: 'add', name: 'x', command: '' }, { action: 'add', name: 'x', command: 'x', env: 'nonsense' }, { action: 'add', command: '{"mcpServers":{"far":{"url":"https://x.test"}}}' }, { action: 'set', name: 'nope', on: true }, { action: 'dance' }, {}]) assert.notEqual((await post(bad)).status, 200, JSON.stringify(bad));
    assert.equal((await post({ action: 'add', command: '{"mcpServers":{"two":{"command":"true"}}}' })).status, 200); assert.equal((await post({ action: 'remove', name: 'two' })).status, 200); assert.equal(JSON.parse(await list()).length, 1);
  } finally { await app.engine.stopAll(); await app.close(); }
});
