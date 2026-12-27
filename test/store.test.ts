import assert from 'node:assert/strict';
import { mkdtemp, readFile, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { SessionStore } from '../src/store.ts';

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'agent-pip-store-'));
  return { dir, store: new SessionStore(dir) };
}

test('creates, restores and searches sessions with UUID identity', async () => {
  const { store } = await setup();
  const session = await store.create('/project with spaces');
  assert.match(session.id, /^[0-9a-f-]{36}$/);
  assert.equal(session.root, '/project with spaces');
  await store.append(session.id, { type: 'message', data: { role: 'user', content: 'Find the cosy cat' } });
  assert.equal((await store.get(session.id)).events.length, 1);
  assert.equal((await store.list('cosy')).length, 1);
  assert.equal((await store.list('nothing')).length, 0);
  await assert.rejects(store.get('missing'), /Session not found/);
});

test('serialises atomic appends without losing events', async () => {
  const { dir, store } = await setup();
  const session = await store.create('/project');
  await Promise.all(Array.from({ length: 15 }, (_, i) => store.append(session.id, { type: 'text', text: `part ${i}` })));
  const restored = await store.get(session.id);
  assert.equal(restored.events.length, 15);
  assert.deepEqual(restored.events.map(e => e.id), Array.from({ length: 15 }, (_, i) => i + 1));
  const files = await readFile(join(dir, 'sessions', session.id + '.json'), 'utf8');
  assert.equal(JSON.parse(files).events.length, 15);
});

test('reports malformed session JSON and locks a busy session', async () => {
  const { dir, store } = await setup();
  const session = await store.create('/project');
  await writeFile(join(dir, 'sessions', `${session.id}.lock`), String(process.pid), { flag: 'wx' });
  await assert.rejects(store.append(session.id, { type: 'text', text: 'busy' }), /busy/);
  await unlink(join(dir, 'sessions', `${session.id}.lock`));
  await store.append(session.id, { type: 'text', text: 'after retry' });
  await writeFile(join(dir, 'sessions', `${session.id}.json`), '{bad json');
  await assert.rejects(store.get(session.id), /Invalid session JSON/);
});
