import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { findPage } from '../src/preview.ts';
import { createServer } from '../src/server.ts';
import { SessionStore } from '../src/store.ts';

async function setup(ownComputer = false) {
  const base = await mkdtemp(join(tmpdir(), 'agent-pip-preview-')), root = join(base, 'project'), store = new SessionStore(join(base, 'data')); await mkdir(join(root, 'site'), { recursive: true });
  const session = await store.create(root), app = await createServer({ store, port: 0, root, ownComputer }), address = `http://127.0.0.1:${app.port}`;
  const wrote = async (path: string, text = '', tool = 'write_file') => { await writeFile(join(root, path), text); await store.append(session.id, { type: 'tool', data: { tool, path, args: { path } } }); };
  const look = async (init?: object) => (await fetch(`${address}/api/sessions/${session.id}/preview`, init)).json() as any;
  return { base, root, store, session, app, address, wrote, look, close: async () => { await app.engine.stopAll(); await app.close(); } };
}

test('finds the page he worked on last, and leaves out ones that only a build can show', async () => {
  const { root, store, session, wrote, close } = await setup(), found = async () => (await findPage(await store.get(session.id)))?.path;
  try {
    assert.equal(await found(), undefined); await wrote('notes.md', 'x'); assert.equal(await found(), undefined);
    await wrote('site/index.html', '<h1>Hi</h1>'); assert.equal(await found(), 'site/index.html');
    await wrote('about.html', '<p>'); assert.equal(await found(), 'about.html');
    await mkdir(join(root, 'site/css')); await wrote('site/css/look.css', 'p{}', 'edit_file'); assert.equal(await found(), 'site/index.html');
    await wrote('app.html', '<script type="module" src="/src/main.tsx"></script>'); assert.equal(await found(), 'site/index.html');
    const { id } = await store.append(session.id, { type: 'tool', data: { tool: 'write_file', path: 'new.html', args: {} } }); await writeFile(join(root, 'new.html'), 'x'); assert.equal(await found(), 'new.html');
    await store.append(session.id, { type: 'undo', data: { event: id } }); assert.equal(await found(), 'site/index.html');
    await rm(join(root, 'site/index.html')); assert.equal(await found(), 'about.html');
  } finally { await close(); }
});

test('shows a page on a port of its own, without the internet, hidden files or anything outside the project', async () => {
  const { base, root, wrote, look, address, close } = await setup();
  try {
    assert.equal(await look(), null);
    await writeFile(join(root, '.env'), 'KEY=1'); await writeFile(join(root, 'notes.txt'), 'x'); await writeFile(join(base, 'secret.json'), '{}'); await symlink(join(base, 'secret.json'), join(root, 'link.json')); await mkdir(join(root, '.git')); await writeFile(join(root, '.git/x.json'), '{}');
    await wrote('site/my page.html', '<link rel=stylesheet href=a.css>'); const { url } = await look(), origin = new URL(url).origin; assert.notEqual(origin, address); assert.match(url, /\/site\/my%20page\.html$/);
    const page = await fetch(url); assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8'); assert.match(page.headers.get('content-security-policy')!, /default-src 'self'/); assert.match(await page.text(), /a\.css/);
    for (const path of ['.env', '.git/x.json', 'notes.txt', 'link.json', '%2e%2e/secret.json', '..%2fsecret.json', 'missing.html', '%ff']) assert.equal((await fetch(`${origin}/${path}`)).status, 404, path);
    const status = (headers: object) => new Promise(resolve => get(url, { headers } as any, response => { response.resume(); resolve(response.statusCode); }));
    assert.equal(await status({ host: 'evil.example' }), 403); assert.equal(await status({ 'sec-fetch-site': 'cross-site' }), 403); assert.equal(await status({ 'sec-fetch-site': 'same-site' }), 200);
    // The page cannot use Pip's own API.
    for (const from of [origin, 'null']) assert.ok((await fetch(`${address}/api/settings`, { method: 'POST', headers: { origin: from, 'content-type': 'application/json' }, body: '{}' })).status >= 400);
    assert.match((await fetch(address)).headers.get('content-security-policy')!, /frame-ancestors 'none'/);
  } finally { await close(); }
});

test('says when to refresh, and which sites a page was kept from until the user allows them', async () => {
  const { root, wrote, look, close } = await setup();
  try {
    await wrote('index.html', '<link rel=stylesheet href=a.css>'); const first = await look(), origin = new URL(first.url).origin;
    await fetch(first.url); await fetch(`${origin}/a.css`); assert.equal((await look()).version, first.version, 'loading a page is not a change');
    await writeFile(join(root, 'a.css'), 'p{}'); assert.equal((await look()).version, first.version + 1); assert.equal((await look()).version, first.version + 1);
    await utimes(join(root, 'index.html'), 1, 1); assert.equal((await look()).version, first.version + 2);
    const blocked = (uri: string) => fetch(`${origin}/.pip-blocked`, { method: 'POST', body: JSON.stringify({ 'csp-report': { 'blocked-uri': uri } }) });
    for (const uri of ['https://cdn.example/x.js', 'https://cdn.example/y.js', 'inline']) await blocked(uri);
    assert.deepEqual((await look()).blocked, ['cdn.example']);
    const allowed = await look({ method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); assert.deepEqual([allowed.internet, allowed.blocked, allowed.version], [true, [], first.version + 3]);
    assert.equal((await fetch(first.url)).headers.get('content-security-policy'), null);
  } finally { await close(); }
});

test('shows no page on his own computer, and stops serving when Pip closes', async () => {
  const own = await setup(true); try { await own.wrote('index.html', 'x'); assert.match((await own.look()).error, /Not found/); } finally { await own.close(); }
  const other = await setup(); await other.wrote('index.html', 'x'); const { url } = await other.look(); assert.equal((await fetch(url)).status, 200); await other.close(); await assert.rejects(fetch(url));
});

test('only offers servers on this computer, and never Pip himself', async () => {
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8'), source = app.slice(app.indexOf('  function addressIn('), app.indexOf('  let workThere ='));
  const addressIn = new Function('location', `${source}; return addressIn`)({ port: '47173' }), from = (output: string) => addressIn({ output });
  assert.equal(from('  Local:   http://localhost:5173/\n'), 'http://localhost:5173/'); assert.equal(from('on http://0.0.0.0:8000/ now'), 'http://localhost:8000/'); assert.equal(from('(http://[::]:8000/)'), 'http://localhost:8000/');
  assert.equal(from('http://127.0.0.1:47173/ then http://127.0.0.1:3000'), 'http://127.0.0.1:3000');
  for (const bad of ['http://localhost:5173@evil.example/', 'http://localhost.evil.example/', 'http://localhost:47173/', 'nothing']) assert.equal(from(bad), undefined, bad);
});
