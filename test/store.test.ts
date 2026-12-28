import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { dataDirectory, SessionStore } from '../src/store.ts';

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'agent-pip-store-'));
  return { dir, store: new SessionStore(dir) };
}

test('creates, restores and searches sessions with UUID identity', async () => {
  const { dir, store } = await setup();
  const session = await store.create(dir);
  assert.match(session.id, /^[0-9a-f-]{36}$/);
  assert.equal(session.root, await realpath(dir));
  await store.append(session.id, { type: 'message', data: { role: 'user', content: 'Find the cosy cat' } });
  assert.equal((await store.get(session.id)).events.length, 1);
  assert.equal((await store.list('cosy')).length, 1);
  assert.equal((await store.list('nothing')).length, 0);
  await assert.rejects(store.get('missing'), /Session not found/);
});

test('serialises atomic appends without losing events', async () => {
  const { dir, store } = await setup();
  const session = await store.create(dir);
  await Promise.all(Array.from({ length: 15 }, (_, i) => store.append(session.id, { type: 'text', text: `part ${i}` })));
  const restored = await store.get(session.id);
  assert.equal(restored.events.length, 15);
  assert.deepEqual(restored.events.map(e => e.id), Array.from({ length: 15 }, (_, i) => i + 1));
  const files = await readFile(join(dir, 'sessions', session.id + '.json'), 'utf8');
  assert.equal(JSON.parse(files).events.length, 15);
});

test('lists healthy sessions despite one corrupt file and recovers a dead process lock', async () => {
  const { dir, store } = await setup();
  const session = await store.create(dir);
  await writeFile(join(dir, 'sessions', 'damaged.json'), '{bad');
  assert.equal((await store.list()).length, 1);
  await writeFile(join(dir, 'sessions', `${session.id}.lock`), '999999');
  await store.append(session.id, { type: 'text', text: 'recovered' });
  assert.equal((await store.get(session.id)).events.length, 1);
});

test('reports malformed session JSON and locks a busy session', async () => {
  const { dir, store } = await setup();
  const session = await store.create(dir);
  await writeFile(join(dir, 'sessions', `${session.id}.lock`), String(process.pid), { flag: 'wx' });
  await assert.rejects(store.append(session.id, { type: 'text', text: 'busy' }), /busy/);
  await unlink(join(dir, 'sessions', `${session.id}.lock`));
  await store.append(session.id, { type: 'text', text: 'after retry' });
  await writeFile(join(dir, 'sessions', `${session.id}.json`), '{bad json');
  await assert.rejects(store.get(session.id), /Invalid session JSON/);
});

test('keeps data where each system expects it', () => {
  assert.equal(dataDirectory('darwin', {}, '/Users/pip'), join('/Users/pip', 'Library', 'Application Support', 'agent-pip'));
  assert.equal(dataDirectory('win32', { APPDATA: '/roaming' }, '/Users/pip'), join('/roaming', 'agent-pip'));
  assert.equal(dataDirectory('linux', {}, '/home/pip'), join('/home/pip', '.local', 'share', 'agent-pip'));
  assert.equal(dataDirectory('linux', { AGENT_PIP_DATA_DIR: '/elsewhere' }, '/home/pip'), '/elsewhere');
});
