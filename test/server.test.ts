import assert from 'node:assert/strict';
import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createServer } from '../src/server.ts';
import { SessionStore } from '../src/store.ts';

import { AgentEngine } from '../src/engine.ts';
async function setup(transport?: any) {
  const root = await mkdtemp(join(tmpdir(), 'agent-pip-http-'));
  const store = new SessionStore(join(root, 'data'));
  const app = await createServer({ store, engine: transport ? new AgentEngine(store, transport) : undefined, port: 0, root: await realpath(root) });
  const base = `http://127.0.0.1:${app.port}`;
  return { app, store, base, root };
}

test('serves the workspace and reports public configuration only', async () => {
  const { app, base } = await setup();
  try {
    const page = await fetch(base); assert.equal(page.status, 200); assert.match(await page.text(), /Agent Pip/);
    const config = await (await fetch(`${base}/api/config`)).json();
    assert.equal(config.model, 'arlen-1'); assert.equal('key' in config, false);
    assert.equal((await fetch(`${base}/missing`)).status, 404);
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
    await new Promise(resolve => setTimeout(resolve, 100));
    const events = await (await fetch(`${base}/api/sessions/${session.id}`)).json();
    assert.ok(events.events.some(e => e.type === 'permission'));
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
