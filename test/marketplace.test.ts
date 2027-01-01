import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { itemName, marketplace, readList } from '../src/marketplace.ts';
import { createServer } from '../src/server.ts';
import { SessionStore } from '../src/store.ts';

const bundled = fileURLToPath(new URL('../public/marketplace.json', import.meta.url));
const about = { title: 'Tea', description: 'Makes tea.', by: 'Jae', link: 'https://example.com' };
const skill = { ...about, kind: 'skill', source: 'https://github.com/jae/tools', commit: 'a'.repeat(40), id: 'skills/tea' }, server = { ...about, kind: 'mcp', name: 'tea', command: 'npx -y tea@1.0.0' };
const read = (...items: unknown[]) => readList(JSON.stringify({ items }));

test('every item on the list that comes with Pip is sound, and held to one version', async () => {
  const text = await readFile(bundled, 'utf8'), items = readList(text);
  assert.equal(items.length, JSON.parse(text).items.length); assert.equal(new Set(items.map(item => item.kind + itemName(item))).size, items.length);
  for (const item of items) if (item.kind === 'mcp') assert.match(item.command, /(npx -y @?[\w/-]+@|ghcr\.io\/[\w/-]+:v)\d+\.\d+\.\d+( |$)/, item.title);
});

test('leaves out items that are malformed, hide something, or are of a kind it does not know', () => {
  assert.equal(read(skill, server, { ...server, name: 'two', keys: [{ name: 'TEA_KEY', about: 'From tea.example.' }] }).length, 3);
  assert.deepEqual(read({ ...skill, id: '' }).map(itemName), ['tools']);
  for (const bad of [null, 'x', {}, { ...skill, kind: 'theme' }, { ...skill, title: '' }, { ...skill, link: 'javascript:alert(1)' }, { ...skill, commit: 'main' }, { ...skill, source: 'https://example.com/jae/tools' }, { ...skill, id: 4 },
    { ...server, name: 'Tea Time' }, { ...server, command: 'npx tea\nrm -rf x' }, { ...server, command: 'npx tea \u202etac' }, { ...server, command: 'npx\u200b tea' }, { ...server, keys: [{ name: 'A B', about: 'x' }] }, { ...server, keys: 'x' }]) assert.deepEqual(read(bad, server).map(({ kind }) => kind), ['mcp'], JSON.stringify(bad));
  assert.throws(() => readList('{}'));
});

test('uses the newest list, or the copy that came with Pip when there is none', async () => {
  const answer = (response: () => Response) => marketplace(bundled, (async () => response()) as any);
  assert.deepEqual((await answer(() => Response.json({ items: [server] }))).items.map(({ title }) => title), ['Tea']);
  for (const broken of [() => new Response('', { status: 404 }), () => new Response('<html>'), () => { throw new Error('offline'); }]) { const found = await answer(broken); assert.equal(found.online, false); assert.ok(found.items.length > 5); }
});

test('the page is told which items Pip already has', async () => {
  const base = await mkdtemp(join(tmpdir(), 'agent-pip-market-')), store = new SessionStore(join(base, 'data')); process.env.HOME = base; process.env.XDG_CONFIG_HOME = join(base, 'config');
  await mkdir(join(base, 'data/skills/tea'), { recursive: true }); await writeFile(join(base, 'data/skills/tea/SKILL.md'), '---\ndescription: Tea.\n---\n');
  await store.changeMcpServers(servers => { servers.push({ name: 'Notes', command: 'x', env: {}, on: false, rules: {} }); });
  const listed = [skill, { ...skill, id: 'skills/cake' }, { ...server, name: 'notes' }, server];
  const app = await createServer({ store, port: 0, root: base, marketplace: async () => ({ online: true, items: read(...listed) }) });
  try {
    const { online, items } = await (await fetch(`http://127.0.0.1:${app.port}/api/marketplace`)).json() as any;
    assert.equal(online, true); assert.deepEqual(items.map(({ added }: any) => added), [true, false, true, false]);
  } finally { await app.engine.stopAll(); await app.close(); }
});

test('a new Pip starts with memory and library documentation, and nobody else is given them', async () => {
  const base = await mkdtemp(join(tmpdir(), 'agent-pip-first-'));
  const servers = async (data: string, remove: string[] = []) => {
    process.env.AGENT_PIP_DATA_DIR = join(base, data);
    const app = await createServer({ port: 0, root: base }), address = `http://127.0.0.1:${app.port}/api/mcp`;
    try {
      const list = await (await fetch(address)).json() as any[];
      for (const name of remove) await app.engine.mcp.remove(name);
      return list.map(({ name, on }) => [name, on]);
    } finally { await app.close(); }
  };
  try {
    assert.deepEqual(await servers('new', ['memory', 'context7']), [['memory', true], ['context7', true]]);
    assert.deepEqual(await servers('new'), [], 'they stay removed');
    await mkdir(join(base, 'used', 'sessions'), { recursive: true });
    assert.deepEqual(await servers('used'), []);
  } finally { delete process.env.AGENT_PIP_DATA_DIR; }
});
