import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareVersions, lookForUpdate } from '../src/updates.ts';
import { createServer } from '../src/server.ts';
import packageJson from '../package.json' with { type: 'json' };

const release = (tag: string, extra: object = {}) => ({ tag_name: tag, html_url: `https://github.com/JaeSwiftxyz/Agent-Pip/releases/tag/${tag}`, body: `Notes for ${tag}`, prerelease: false, draft: false, ...extra });
const reply = (items: unknown) => (async () => new Response(JSON.stringify(items), { status: 200 })) as typeof fetch;

test('version comparison understands releases and prereleases', () => {
  assert.ok(compareVersions('0.15.1', '0.15.0') > 0);
  assert.ok(compareVersions('0.15.0', '0.15.0') === 0);
  assert.ok(compareVersions('0.15.0', '0.15.0-rc.1') > 0);
  assert.ok(compareVersions('0.15.0-rc.2', '0.15.0-rc.1') > 0);
  assert.ok(compareVersions('0.15.0-rc.10', '0.15.0-rc.2') > 0);
  assert.ok(compareVersions('0.15.0-beta', '0.15.0-alpha.9') > 0);
  assert.ok(compareVersions('1.0.0', '0.99.99') > 0);
  assert.ok(compareVersions('0.15.0', '0.15.0+build.4') === 0);
  assert.ok(compareVersions('not-a-version', '0.15.0') === 0);
});

test('the newest suitable GitHub release is offered, without drafts or malformed entries', async () => {
  const seen: string[] = [];
  const fetcher = (async (url: string) => { seen.push(url); return new Response(JSON.stringify([
    release('v0.14.0'), release('v0.15.1', { prerelease: true }), release('v0.16.0', { draft: true }), release('v0.15.0'), release('v0.15.2', { html_url: 'https://example.com/not-github' }), release('nonsense'),
  ])); }) as typeof fetch;
  const update = await lookForUpdate('0.15.0', fetcher);
  assert.equal(update?.version, '0.15.1'); assert.equal(update?.prerelease, true); assert.equal(update?.notes, 'Notes for v0.15.1');
  assert.match(seen[0], /api\.github\.com\/repos\/JaeSwiftxyz\/Agent-Pip\/releases/);
  assert.equal(await lookForUpdate('0.16.0', reply([release('v0.15.1')])), null);
});

test('a failed release check is an error for the caller, not a pretend update', async () => {
  await assert.rejects(lookForUpdate('0.15.0', (async () => new Response('no', { status: 503 })) as typeof fetch), /503/);
  await assert.rejects(lookForUpdate('0.15.0', reply({ nope: true })), /list/);
});

test('the update endpoint reports the current version and an offer', async () => {
  const app = await createServer({ port: 0, root: null, updates: async () => ({ version: '0.15.1', url: 'https://github.com/JaeSwiftxyz/Agent-Pip/releases/tag/v0.15.1', notes: 'A fix.', prerelease: true }) });
  try {
    const response = await fetch(`http://127.0.0.1:${app.port}/api/update`), data = await response.json();
    assert.equal(response.status, 200); assert.equal(data.current, packageJson.version); assert.equal(data.update.version, '0.15.1');
    assert.equal((await fetch(`http://127.0.0.1:${app.port}/api/nope`)).status, 404);
  } finally { await app.close(); }
});
