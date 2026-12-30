import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, realpath, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { addSkill, lookUp } from '../src/add-skill.ts';
import { createServer } from '../src/server.ts';
import { findSkills } from '../src/skills.ts';
import { SessionStore } from '../src/store.ts';

const front = (description: string, body = 'Do it.') => `---\ndescription: ${description}\n---\n${body}\n`;
async function setup() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'agent-pip-add-'))), home = join(base, 'home'), data = join(base, 'data');
  process.env.HOME = home; process.env.XDG_CONFIG_HOME = join(home, '.config'); await mkdir(home);
  const put = async (path: string, text: string, mode = 0o644) => { await mkdir(dirname(join(base, path)), { recursive: true }); await writeFile(join(base, path), text, { mode }); return join(base, path); };
  return { base, home, data, put, store: new SessionStore(data) };
}

const SHA = 'a'.repeat(40);
/** GitHub with one repository in it, as path to text. */
function github(files: Record<string, string>, extra: object[] = [], more = {}) {
  const asked: string[] = [];
  const fetcher = (async (input: any) => {
    const url = String(input); asked.push(url);
    if (url.startsWith('https://api.github.com/repos/jae/tools/commits/')) return Response.json({ sha: SHA });
    if (url === `https://api.github.com/repos/jae/tools/git/trees/${SHA}?recursive=1`) return Response.json({ truncated: false, tree: [...Object.entries(files).map(([path, text]) => ({ path, type: 'blob', mode: path.endsWith('.sh') ? '100755' : '100644', size: text.length })), ...extra], ...more });
    const path = decodeURIComponent(url.replace(`https://raw.githubusercontent.com/jae/tools/${SHA}/`, ''));
    return path in files ? new Response(files[path]) : new Response('{}', { status: 404 });
  }) as typeof fetch;
  return { fetcher, asked };
}

test('adds a skill from a folder, switched off, without links or clutter', async () => {
  const { base, data, put, store } = await setup();
  await put('mine/tea time/SKILL.md', front('Makes tea.')); await put('mine/tea time/scripts/boil.sh', '#!/bin/sh', 0o755); await put('mine/tea time/.git/config', 'x'); await put('mine/other/SKILL.md', 'nothing');
  await put('secret', 'private'); await symlink(join(base, 'secret'), join(base, 'mine/tea time/link'));
  const { skills } = await lookUp(join(base, 'mine'));
  assert.deepEqual(skills.map(({ id, name, description, files }) => [id, name, description, files.map(({ path }) => path).sort()]), [['other', 'other', '', ['SKILL.md']], ['tea time', 'tea-time', 'Makes tea.', ['SKILL.md', 'scripts/boil.sh']]]);
  assert.match(skills[0].problem!, /description/);
  await assert.rejects(addSkill(store, join(base, 'mine'), 'other'), /description/);
  await addSkill(store, join(base, 'mine'), 'tea time');
  const [added] = await findSkills(null, data, await store.enabledSkills());
  assert.deepEqual([added.name, added.on, added.added], ['tea-time', false, true]);
  assert.equal((await stat(join(added.folder, 'scripts/boil.sh'))).mode & 0o100, 0o100); assert.equal((await stat(join(added.folder, 'SKILL.md'))).mode & 0o100, 0);
  assert.deepEqual((await readdir(added.folder)).sort(), ['SKILL.md', 'scripts']);
  await assert.rejects(addSkill(store, join(base, 'mine'), 'tea time'), /already has a skill called tea-time/);
  assert.deepEqual(await readdir(join(data, 'skills')), ['tea-time']);
  // The skill's own folder works too.
  assert.deepEqual((await lookUp(join(base, 'mine/tea time'))).skills.map(({ id, name }) => [id, name]), [['', 'tea-time']]);
  await assert.rejects(lookUp(join(base, 'home')), /no SKILL\.md/);
});

test('adds from GitHub exactly the commit that was shown', async () => {
  const { data, store } = await setup();
  const { fetcher, asked } = github({ 'README.md': 'hi', 'skills/reddit/SKILL.md': front('Reddit.'), 'skills/reddit/run me.sh': 'echo', 'skills/tea/SKILL.md': front('Tea.') }, [{ path: 'skills/reddit/link', type: 'blob', mode: '120000', size: 4 }, { path: 'skills/reddit/module', type: 'commit', mode: '160000' }]);
  const found = await lookUp('https://github.com/jae/tools', { fetcher });
  assert.equal(found.commit, SHA); assert.deepEqual(found.skills.map(({ id }) => id), ['skills/reddit', 'skills/tea']); assert.match(found.skills[0].text, /Reddit\./);
  for (const link of ['github.com/jae/tools.git', 'https://github.com/jae/tools/tree/main/skills/reddit', 'https://www.github.com/jae/tools/blob/main/skills/reddit/SKILL.md?plain=1'])
    assert.equal((await lookUp(link, { fetcher })).skills[0].name, 'reddit', link);
  assert.equal((await lookUp('https://github.com/jae/tools/tree/main/skills/reddit', { fetcher })).skills.length, 1);
  asked.length = 0;
  await addSkill(store, 'https://github.com/jae/tools', 'skills/reddit', { commit: SHA, fetcher });
  assert.ok(!asked.some(url => url.includes('/commits/')), 'must not look up a newer commit'); assert.ok(!asked.some(url => url.includes('/tea/')));
  assert.equal(await readFile(join(data, 'skills/reddit/run me.sh'), 'utf8'), 'echo'); assert.equal((await readdir(join(data, 'skills/reddit'))).length, 2);
});

test('refuses links and repositories it cannot use, and leaves nothing half-added', async () => {
  const { data, store } = await setup();
  for (const link of ['https://github.com/jae', 'https://github.com/jae/tools/issues/1', 'https://github.com/jae/tools/blob/main/README.md', 'https://example.com/jae/tools', 'https://github.com.evil.test/jae/tools']) await assert.rejects(lookUp(link, { fetcher: (() => assert.fail('should not ask')) as any }), /GitHub/, link);
  await assert.rejects(lookUp('https://github.com/jae/tools', { commit: '../../x', fetcher: (() => assert.fail()) as any }), /commit/);
  const gone = (status: number) => (async () => new Response('{}', { status })) as typeof fetch;
  await assert.rejects(lookUp('https://github.com/jae/tools', { fetcher: gone(404) }), /nothing public/); await assert.rejects(lookUp('https://github.com/jae/tools', { fetcher: gone(403) }), /Try again/);
  await assert.rejects(lookUp('https://github.com/jae/tools', { fetcher: github({}, [], { truncated: true }).fetcher }), /too big/);
  const big = await lookUp('https://github.com/jae/tools', { fetcher: github({ 'big/SKILL.md': front('Big.') }, [{ path: 'big/film.mp4', type: 'blob', mode: '100644', size: 30_000_000 }]).fetcher });
  assert.match(big.skills[0].problem!, /20 MB/);
  // A file that cannot be fetched, and one that would land outside the skill.
  for (const path of ['bad/missing.md', 'bad/../../escaped']) await assert.rejects(addSkill(store, 'https://github.com/jae/tools', 'bad', { commit: SHA, fetcher: github({ 'bad/SKILL.md': front('Bad.'), ...(path.includes('..') ? { [path]: 'x' } : {}) }, path.includes('..') ? [] : [{ path, type: 'blob', mode: '100644', size: 1 }]).fetcher }));
  assert.deepEqual(await readdir(join(data, 'skills')), []); assert.ok(!(await readdir(data)).includes('escaped'));
});

test('the page can look, add and remove, but not remove skills Pip did not add', async () => {
  const { base, home, data, put, store } = await setup();
  await put('mine/tea/SKILL.md', front('Tea.', 'Boil it.')); const theirs = await put('home/.agents/skills/theirs/SKILL.md', front('Theirs.'));
  const app = await createServer({ store, port: 0, root: base });
  const post = async (action: string, body: object) => { const response = await fetch(`http://127.0.0.1:${app.port}/api/skills/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: response.status, data: await response.json() }; };
  try {
    const look = await post('look', { source: join(base, 'mine') });
    assert.deepEqual(look.data.skills.map(({ id, name, files, text }: any) => [id, name, files, /Boil it/.test(text)]), [['tea', 'tea', 1, true]]);
    assert.equal((await post('add', { source: join(base, 'mine'), id: 'tea' })).status, 200);
    const path = join(data, 'skills/tea/SKILL.md'); await store.setSkill(path, true);
    for (const bad of [{ path: theirs }, { path: join(base, 'mine/tea/SKILL.md') }, {}]) assert.notEqual((await post('remove', bad)).status, 200);
    assert.equal((await post('remove', { path })).status, 200);
    assert.deepEqual(await readdir(join(data, 'skills')), []); assert.deepEqual(await store.enabledSkills(), []); assert.ok(await readFile(theirs, 'utf8')); assert.ok(home);
    for (const bad of [{ source: 'relative' }, { source: '' }, {}, { source: join(base, 'nowhere') }]) assert.notEqual((await post('look', bad)).status, 200);
  } finally { await app.close(); }
});
