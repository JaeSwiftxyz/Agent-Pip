import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer } from '../src/server.ts';
import { SessionStore } from '../src/store.ts';

import { AgentEngine } from '../src/engine.ts';
async function setup(transport?: any, chooseFolder?: () => Promise<string | null>) {
  const root = await mkdtemp(join(tmpdir(), 'agent-pip-http-'));
  const store = new SessionStore(join(root, 'data'));
  const app = await createServer({ store, engine: transport ? new AgentEngine(store, transport) : undefined, port: 0, root: await realpath(root), chooseFolder });
  const base = `http://127.0.0.1:${app.port}`;
  return { app, store, base, root };
}

test('serves the workspace and reports public configuration only', async () => {
  const { app, base } = await setup();
  try {
    const page = await fetch(base); assert.equal(page.status, 200); assert.match(await page.text(), /Agent Pip/);
    const config = await (await fetch(`${base}/api/config`)).json();
    assert.equal(config.model.id, 'arlen-1'); assert.equal('key' in config, false);
    assert.equal((await fetch(`${base}/missing`)).status, 404);
  } finally { await app.close(); }
});

test('saves settings, rejects bad ones, and honours defaults for new sessions', async () => {
  const { app, base } = await setup();
  const post = (body: object) => fetch(`${base}/api/settings`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const config = await (await fetch(`${base}/api/config`)).json();
    assert.equal(config.home, homedir()); assert.equal(config.settings.maxSteps, 0); assert.equal(config.settings.compactionBuffer, 15);
    const saved = await post({ maxSteps: 25, thinking: 'expanded', toolCalls: 'hidden', autoEdits: true });
    assert.equal(saved.status, 200); assert.equal((await saved.json()).maxSteps, 25);
    assert.equal((await (await fetch(`${base}/api/settings`)).json()).thinking, 'expanded');
    for (const bad of [{ thinking: 'sometimes' }, { toolCalls: 'sometimes' }, { maxSteps: -1 }, { maxSteps: 1.5 }, { compactionBuffer: 0 }, { permissions: [{ pattern: 'ls *', effect: 'maybe' }] }, { permissions: [{ pattern: '', effect: 'allow' }] }, { sendOnEnter: 'yes' }, { instructions: 42 }]) assert.equal((await post(bad)).status, 400, JSON.stringify(bad));
    const created = await (await fetch(`${base}/api/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
    assert.equal(created.autoEdits, true);
  } finally { await app.close(); }
});

test('creates, lists, searches and restores sessions with bounded JSON validation', async () => {
  const { app, base, root } = await setup();
  try {
    const created = await fetch(`${base}/api/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ root }) });
    assert.equal(created.status, 201);
    const session = await created.json(); assert.ok(session.id);
    assert.equal((await (await fetch(`${base}/api/sessions?query=workshop`)).json()).length, 1);
    assert.equal((await fetch(`${base}/api/sessions/${session.id}`)).status, 200);
    assert.equal((await fetch(`${base}/api/sessions/nope`)).status, 404);
    const invalid = await fetch(`${base}/api/sessions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' });
    assert.equal(invalid.status, 400);
    assert.equal((await fetch(`${base}/api/sessions/nope`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 404);
  } finally { await app.close(); }
});

test('sends the page only what is new in a chat, and a list without the chats themselves', async () => {
  const { app, base, store, root } = await setup();
  try {
    const { id } = await store.create(root), since = async (after: string) => (await fetch(`${base}/api/sessions/${id}?after=${after}`)).json();
    for (const text of ['tea', 'read', 'idle']) await store.append(id, { type: 'activity', text });
    assert.deepEqual((await since('0')).events.map(e => e.text), ['tea', 'read', 'idle']); assert.equal((await since('0')).messages, undefined);
    assert.deepEqual((await since('2')).events.map(e => e.text), ['idle']); assert.deepEqual((await since('3')).events, []);
    assert.equal((await fetch(`${base}/api/sessions/${id}?after=-1`)).status, 400);
    const [listed] = await (await fetch(`${base}/api/sessions`)).json();
    assert.equal(listed.id, id); assert.equal(listed.events, undefined); assert.equal(listed.messages, undefined);
  } finally { await app.close(); }
});

test('streams ordered events and honours Last-Event-ID', async () => {
  const { app, base, store, root } = await setup();
  try {
    const session = await store.create(root);
    await store.append(session.id, { type: 'message', data: { role: 'user', content: 'Hello' } });
    await store.append(session.id, { type: 'activity', text: 'tea' });
    const response = await fetch(`${base}/api/sessions/${session.id}/events`, { headers: { 'last-event-id': '1' } });
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const text = await response.text();
    assert.doesNotMatch(text, /id: 1\n/); assert.match(text, /id: 2\n/); assert.match(text, /tea/);
    assert.doesNotMatch(text, /VENICE_API_KEY/);
  } finally { await app.close(); }
});

test('rejects DNS-rebinding Host headers and cross-origin mutations', async () => {
  const { app, base } = await setup();
  try {
    const response = await fetch(`${base}/api/config`, { headers: { host: 'evil.example:4173', origin: 'http://evil.example:4173' } });
    assert.equal(response.status, 403);
    const cross = await fetch(`${base}/api/sessions`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}' });
    assert.equal(cross.status, 403);
    const jsonRequired = await fetch(`${base}/api/sessions`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
    assert.equal(jsonRequired.status, 415);
  } finally { await app.close(); }
});

test('prompt answers before the tool finishes so approvals can be posted', async () => {
  const { app, base, store, root } = await setup(async () => ({ content: '', tool_calls: [{ id: 'w', type: 'function', function: { name: 'write_file', arguments: JSON.stringify({ path: 'new.txt', content: 'hello' }) } }] }));
  const session = await store.create(root);
  try {
    const response = await fetch(`${base}/api/sessions/${session.id}/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Write' }) });
    assert.equal(response.status, 202); await response.text();
    const asked = async () => (await (await fetch(`${base}/api/sessions/${session.id}`)).json()).events.some(e => e.type === 'permission');
    for (let i = 0; i < 300 && !await asked(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(await asked());
  } finally { await fetch(`${base}/api/sessions/${session.id}/stop`, { method: 'POST' }); await app.close(); }
});

test('validates prompts, approvals and stop routes', async () => {
  const { app, base, store, root } = await setup();
  try {
    const session = await store.create(root);
    const prompt = await fetch(`${base}/api/sessions/${session.id}/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Hello' }) });
    assert.equal(prompt.status, 202); await prompt.text();
    const stop = await fetch(`${base}/api/sessions/${session.id}/stop`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); assert.equal(stop.status, 200);
    const bad = await fetch(`${base}/api/sessions/${session.id}/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 3 }) });
    assert.equal(bad.status, 400);
    const approval = await fetch(`${base}/api/approvals/nope`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ allow: true }) });
    assert.equal(approval.status, 404);
  } finally { await app.close(); }
});

const post = (url: string, value: object) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(value) });

test('starts sessions only in real, absolute folders', async () => {
  const { app, base, root } = await setup();
  try {
    assert.equal((await (await post(`${base}/api/sessions`, { root })).json()).root, await realpath(root));
    assert.equal((await (await post(`${base}/api/sessions`, { root: '~' })).json()).root, await realpath(homedir()));
    const missing = await post(`${base}/api/sessions`, { root: join(root, 'missing') });
    assert.equal(missing.status, 404); assert.match((await missing.json()).error, /^Folder not found/);
    const relative = await post(`${base}/api/sessions`, { root: 'src' });
    assert.equal(relative.status, 400); assert.match((await relative.json()).error, /full path/);
  } finally { await app.close(); }
});

test('returns the chosen folder, or null when the chooser is cancelled', async () => {
  let answer: string | null = '/chosen/project';
  const { app, base } = await setup(undefined, async () => answer);
  try {
    assert.deepEqual(await (await post(`${base}/api/choose-folder`, {})).json(), { root: '/chosen/project' });
    answer = null;
    assert.deepEqual(await (await post(`${base}/api/choose-folder`, {})).json(), { root: null });
  } finally { await app.close(); }
});

test('a chat that ends while it is being read still counts as busy, so the page comes back for the end', async () => {
  let finish!: () => void;
  const { app, base, store, root } = await setup(() => new Promise(resolve => { finish = () => resolve({ content: 'Done.' }); })), session = await store.create(root), url = `${base}/api/sessions/${session.id}?after=0`;
  try {
    await post(`${base}/api/sessions/${session.id}/prompt`, { text: 'Hello' }); while (!finish) await new Promise(resolve => setTimeout(resolve, 5));
    // Hands over the chat as it was, once he has finished.
    const get = store.get.bind(store); let slow = true;
    store.get = async id => { const found = await get(id); if (slow) { slow = false; finish(); while ((await (await fetch(`${base}/api/sessions/${id}/live`)).json()).busy) await new Promise(resolve => setTimeout(resolve, 5)); } return found; };
    const caught = await (await fetch(url)).json(), idle = (chat: any) => chat.events.at(-1).type === 'activity' && chat.events.at(-1).text === 'idle';
    assert.ok(caught.busy || idle(caught)); const after = await (await fetch(url)).json(); assert.equal(after.busy, false); assert.ok(idle(after));
  } finally { await app.close(); }
});

test('reports a session as busy only while Pip is working', async () => {
  let finish!: () => void;
  const { app, base, store, root } = await setup(() => new Promise(resolve => { finish = () => resolve({ content: 'Done.' }); }));
  const session = await store.create(root);
  const busy = async () => (await (await fetch(`${base}/api/sessions/${session.id}`)).json()).busy;
  const until = async (check: () => unknown) => { for (let i = 0; i < 200; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 10)); } throw new Error('Timed out.'); };
  try {
    assert.equal(await busy(), false);
    await post(`${base}/api/sessions/${session.id}/prompt`, { text: 'Hello' });
    assert.equal(await busy(), true);
    const live = await (await fetch(`${base}/api/sessions/${session.id}/live`)).json();
    assert.equal(live.busy, true); assert.equal(live.reasoning, '');
    await until(() => finish); finish();
    await until(async () => !(await busy()));
  } finally { await app.close(); }
});

test('compacts through the API and reports the size of the conversation', async () => {
  const { app, base, store, root } = await setup(async () => ({ content: 'Summary.' }));
  const session = await store.create(root);
  const get = async () => (await fetch(`${base}/api/sessions/${session.id}`)).json();
  try {
    assert.equal((await get()).canCompact, false);
    for (const size of [120_000, 400]) await store.append(session.id, { type: 'message', data: { role: 'user', content: 'x'.repeat(size) } });
    const before = await get(); assert.equal(before.canCompact, true); assert.ok(before.tokens > 30_000);
    assert.equal((await post(`${base}/api/sessions/${session.id}/compact`, {})).status, 202);
    for (let i = 0; i < 200 && (await get()).busy; i++) await new Promise(resolve => setTimeout(resolve, 10));
    const after = await get(); assert.ok(after.tokens < 1000); assert.equal(after.messages.length, 2);
  } finally { await app.close(); }
});

test('desktop options: no default folder, and a key that can be saved but not read', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-pip-desktop-')), saved: string[] = [];
  const app = await createServer({ store: new SessionStore(join(root, 'data')), port: 0, root: null, saveKey: async key => { if (key === 'refused') throw new Error('Venice did not accept that key.'); saved.push(key); } });
  const base = `http://127.0.0.1:${app.port}`;
  try {
    const config = await (await fetch(`${base}/api/config`)).json();
    assert.equal(config.root, null); assert.equal(config.canSaveKey, true);
    assert.equal((await post(`${base}/api/sessions`, {})).status, 400);
    assert.equal((await post(`${base}/api/key`, { key: '  a-new-key \n' })).status, 200); assert.deepEqual(saved, ['a-new-key']);
    assert.equal((await post(`${base}/api/key`, { key: ' ' })).status, 400);
    const refused = await post(`${base}/api/key`, { key: 'refused' });
    assert.equal(refused.status, 400); assert.match((await refused.json()).error, /did not accept/);
    assert.equal((await fetch(`${base}/api/key`)).status, 404);
  } finally { await app.close(); }
  const plain = await setup();
  try { for (const path of ['key', 'pc']) assert.equal((await post(`${plain.base}/api/${path}`, { key: 'x' })).status, 404); } finally { await plain.app.close(); }
});

test('lists the rules in use and the commands always allowed, and removes them', async () => {
  const { app, base, store, root } = await setup();
  try {
    await writeFile(join(root, 'AGENTS.md'), 'Be kind.');
    const session = await (await post(`${base}/api/sessions`, { root })).json();
    assert.ok(session.instructions.includes(join(session.root, 'AGENTS.md'))); assert.deepEqual(session.allowed, []);
    await store.allowCommand(session.root, ['npm', 'test']);
    const get = async () => (await fetch(`${base}/api/sessions/${session.id}`)).json();
    assert.deepEqual((await get()).allowed, [['npm', 'test']]);
    assert.equal((await post(`${base}/api/sessions/${session.id}/disallow`, { argv: 'npm test' })).status, 400);
    assert.equal((await post(`${base}/api/sessions/${session.id}/disallow`, { argv: ['npm', 'test'] })).status, 200);
    assert.deepEqual((await get()).allowed, []);
  } finally { await app.close(); }
});

test('changes the model to one Venice offers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-pip-model-')), store = new SessionStore(join(root, 'data'));
  const offered = { id: 'other', name: 'Other', images: 1, context: 128_000, private: false, price: [1, 2] as [number, number] };
  const app = await createServer({ store, port: 0, root, models: async () => [offered] }), base = `http://127.0.0.1:${app.port}`;
  try {
    assert.deepEqual(await (await fetch(`${base}/api/models`)).json(), [offered]);
    assert.equal((await post(`${base}/api/model`, { id: 'made-up' })).status, 400);
    assert.equal((await post(`${base}/api/model`, { id: 'other' })).status, 200);
    assert.deepEqual((await (await fetch(`${base}/api/config`)).json()).model, offered);
    process.env.VENICE_MODEL = 'fixed';
    assert.equal((await store.model()).id, 'fixed');
    const refused = await post(`${base}/api/model`, { id: 'other' });
    assert.equal(refused.status, 400); assert.match((await refused.json()).error, /VENICE_MODEL/);
  } finally { delete process.env.VENICE_MODEL; await app.close(); }
});

test('accepts images with a message and serves them back', async () => {
  const { app, base, store, root } = await setup(async () => ({ content: 'Nice.' }));
  try {
    const session = await (await post(`${base}/api/sessions`, { root })).json(), url = `${base}/api/sessions/${session.id}`;
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(2_000_000)]), image = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
    assert.equal((await post(`${url}/prompt`, { text: '', images: [image] })).status, 202);
    let saved; do { await new Promise(r => setTimeout(r, 10)); saved = await (await fetch(url)).json(); } while (saved.busy || !saved.messages.length);
    const served = await fetch(`${base}/api/images/${saved.messages[0].images[0]}`);
    assert.equal(served.headers.get('content-type'), 'image/jpeg'); assert.deepEqual(Buffer.from(await served.arrayBuffer()), jpeg);
    assert.equal((await fetch(`${base}/api/images/..%2f..%2fmodel.json`)).status, 404);
    for (const images of ['x', ['data:image/svg+xml;base64,PHN2Zz4='], ['data:image/jpeg;base64,PHN2Zz4='], Array(11).fill(image.slice(0, 40))]) assert.equal((await post(`${url}/prompt`, { text: 'Hi', images })).status, 400);
    await store.saveModel({ id: 'blind', name: 'Blind', images: 0, context: 128_000, private: true });
    const refused = await post(`${url}/prompt`, { text: 'Hi', images: [image] });
    assert.equal(refused.status, 400); assert.match((await refused.json()).error, /Blind can’t see images/);
  } finally { await app.close(); }
});

test('passes the mode on and rejects unknown ones', async () => {
  const { app, base, root } = await setup(async () => ({ content: 'A plan.' }));
  try {
    const session = await (await post(`${base}/api/sessions`, { root })).json(), url = `${base}/api/sessions/${session.id}`;
    assert.equal((await post(`${url}/prompt`, { text: 'Hi', mode: 'yolo' })).status, 400);
    assert.equal((await post(`${url}/prompt`, { text: 'Hi', mode: 'plan' })).status, 202);
    let saved; do { await new Promise(r => setTimeout(r, 10)); saved = await (await fetch(url)).json(); } while (saved.busy || !saved.messages.length);
    assert.equal(saved.messages[0].mode, 'plan');
  } finally { await app.close(); }
});

test('renames and deletes sessions, but not one that is working', async () => {
  let finish: Function = () => {};
  const { app, base, root } = await setup(() => new Promise(resolve => { finish = resolve; }));
  try {
    const session = await (await post(`${base}/api/sessions`, { root })).json(), url = `${base}/api/sessions/${session.id}`;
    assert.equal((await post(`${url}/rename`, { title: '  ' })).status, 400);
    assert.equal((await post(`${url}/rename`, { title: '  Tea shop ' })).status, 200);
    assert.equal((await (await fetch(url)).json()).title, 'Tea shop');
    await post(`${url}/prompt`, { text: 'One' });
    assert.equal((await post(`${url}/prompt`, { text: 'Two' })).status, 202);
    const { pending } = await (await fetch(`${url}/live`)).json(); assert.deepEqual(pending.map((m: any) => m.text), ['Two']);
    assert.equal((await post(`${url}/delete`, {})).status, 409);
    assert.deepEqual((await (await post(`${url}/withdraw`, {})).json()).map((m: any) => m.text), ['Two']);
    for (let i = 0; i < 50 && !(await (await fetch(url)).json()).messages.length; i++) await new Promise(r => setTimeout(r, 10));
    await new Promise(r => setTimeout(r, 30)); finish({ content: 'Done.' });
    while ((await (await fetch(url)).json()).busy) await new Promise(r => setTimeout(r, 10));
    assert.equal((await (await fetch(url)).json()).title, 'Tea shop');
    assert.equal((await post(`${url}/delete`, {})).status, 200);
    assert.equal((await fetch(url)).status, 404); assert.deepEqual(await (await fetch(`${base}/api/sessions`)).json(), []);
  } finally { await app.close(); }
});

test('switches auto-accepting edits on and off', async () => {
  const { app, base, root } = await setup();
  try {
    const session = await (await post(`${base}/api/sessions`, { root })).json(), url = `${base}/api/sessions/${session.id}`;
    for (const on of [true, false]) { assert.equal((await post(`${url}/auto-edits`, { on })).status, 200); assert.equal((await (await fetch(url)).json()).autoEdits, on); }
    assert.equal((await post(`${url}/auto-edits`, { on: 'yes' })).status, 400);
  } finally { await app.close(); }
});

test('lists background commands, ends them, and ends them when the session is deleted', async () => {
  const { app, base, root } = await setup();
  try {
    const session = await (await post(`${base}/api/sessions`, { root })).json(), url = `${base}/api/sessions/${session.id}`, commands = app.engine.commands(session.id);
    const list = async () => (await fetch(`${url}/commands`)).json();
    assert.deepEqual(await list(), []);
    const starting = [commands.start(['sleep', '60'], root, new AbortController().signal), commands.start(['sleep', '61'], root, new AbortController().signal)]; await Promise.all(starting);
    assert.deepEqual((await list()).map((c: any) => [c.id, c.argv[1], c.status]), [[1, '60', null], [2, '61', null]]);
    assert.equal((await post(`${url}/end-command`, { id: 1 })).status, 200); assert.equal((await post(`${url}/end-command`, { id: 7 })).status, 400);
    assert.deepEqual((await list()).map((c: any) => c.status), ['Stopped by the user', null]);
    assert.equal((await post(`${url}/delete`, {})).status, 200); assert.equal(commands.running().length, 0);
  } finally { await app.close(); }
});

test('suggests project files and reports session states', async () => {
  const { app, base, root } = await setup();
  try {
    await writeFile(join(root, 'tea list.md'), ''); const session = await (await post(`${base}/api/sessions`, { root })).json();
    assert.deepEqual(await (await fetch(`${base}/api/sessions/${session.id}/files?query=tea%20l`)).json(), ['tea list.md']);
    assert.deepEqual(await (await fetch(`${base}/api/states`)).json(), {});
  } finally { await app.close(); }
});

test('the page only uses relative links, so it also works under a folder of another site', async () => {
  for (const file of ['index.html', 'app.js', 'room.js', 'webcam.js', 'gallery.js', 'seasons.js', 'show.js', 'markdown.js', 'styles.css']) {
    const text = await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8');
    assert.deepEqual(text.match(/(?:["'`]|url\()\/[a-z][\w-]*[\/.][^"'`)\s]*/g) || [], [], file);
  }
});

test('the helper’s model can be chosen, and its chat can be read but not written to', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-pip-server-')), store = new SessionStore(join(root, 'data')), app = await createServer({ store, port: 0, root });
  const url = `http://127.0.0.1:${app.port}`, post = (path: string, body: object) => fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await (await fetch(`${url}/api/config`)).json()).helper.id, 'deepseek-v4-1-flash-1214-unrestricted');
    for (const id of ['same', 'off']) { assert.equal((await post('/api/model', { id, helper: true })).status, 200); assert.equal((await (await fetch(`${url}/api/config`)).json()).helper, id); }
    const chat = await store.create(root), helper = await store.create(root, { title: 'Look around', parent: chat.id });
    assert.deepEqual((await (await fetch(`${url}/api/sessions`)).json()).map((s: any) => s.id), [chat.id]);
    assert.equal((await fetch(`${url}/api/sessions/${helper.id}`)).status, 200); assert.equal((await post(`/api/sessions/${helper.id}/prompt`, { text: 'Hi' })).status, 400);
  } finally { await app.close(); }
});
