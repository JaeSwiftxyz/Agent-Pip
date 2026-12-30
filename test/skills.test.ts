import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { AgentEngine } from '../src/engine.ts';
import { createServer } from '../src/server.ts';
import { activeSkills, findSkills, loadSkill, skillText } from '../src/skills.ts';
import { SessionStore } from '../src/store.ts';

const call = (name: string, args: object) => ({ id: `call-${name}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } });
async function setup() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'agent-pip-skills-')));
  const home = join(base, 'home'), root = join(base, 'project'), data = join(base, 'data');
  process.env.HOME = home; process.env.XDG_CONFIG_HOME = join(home, '.config');
  await mkdir(home); await mkdir(root); await mkdir(data);
  const put = async (path: string, text: string) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, text); return path; };
  const skill = (folder: string, description = 'A skill.', body = 'Do it.') => put(join(folder, 'SKILL.md'), `---\nname: Something else\ndescription: ${description}\n---\n\n${body}\n`);
  return { base, home, root, data, put, skill, store: new SessionStore(data) };
}

test('finds project skills, then personal ones, each name once and all of them off', async () => {
  const { home, root, data, skill } = await setup();
  await skill(join(root, '.agents/skills/tidy'), 'project');
  await skill(join(data, 'skills/tidy'), 'own'); await skill(join(home, '.agents/skills/tidy'), 'hidden');
  await skill(join(home, '.config/opencode/skills/reddit'), 'opencode'); await skill(join(home, '.claude/skills/reddit'), 'hidden');
  const found = await findSkills(root, data, []);
  assert.deepEqual(found.map(({ name, where, description, on }) => [name, where, description, on]), [['tidy', 'project', 'project', false], ['reddit', 'personal', 'opencode', false], ['tidy', 'personal', 'own', false]]);
  assert.deepEqual((await findSkills(null, data, [])).map(({ name }) => name), ['reddit', 'tidy']);
  // In the home folder the personal places are the project's own, and must not be listed twice.
  assert.deepEqual((await findSkills(home, data, [])).map(({ where }) => where), ['personal', 'personal']);
});

test('an enabled project skill wins over a personal one with the same name', async () => {
  const { home, root, skill, store } = await setup();
  const project = await skill(join(root, '.claude/skills/tidy')), personal = await skill(join(home, '.agents/skills/tidy'));
  assert.deepEqual(await activeSkills(root, store), []);
  await store.setSkill(personal, true);
  assert.deepEqual((await activeSkills(root, store)).map(({ path }) => path), [personal]);
  await store.setSkill(project, true);
  assert.deepEqual((await activeSkills(root, store)).map(({ path }) => path), [project]);
  assert.deepEqual((await activeSkills(join(root, 'deleted'), store)).map(({ path }) => path), [personal]);
  await store.setSkill(project, false); await store.setSkill(personal, false);
  assert.deepEqual(await activeSkills(root, store), []);
});

test('reads plain, quoted and folded descriptions, and reports a skill it cannot use', async () => {
  const { home, data, put } = await setup();
  const at = (name: string) => join(home, '.agents/skills', name, 'SKILL.md');
  await put(at('a'), '---\r\ndescription: Use when: tea is needed\r\n---\r\nBody');
  await put(at('b'), '---\ndescription: "Says \\"hi\\""\n---\n');
  await put(at('c'), "---\ndescription: 'It''s fine'\n---\n");
  await put(at('d'), '---\ndescription: >-\n  First line\n  second line.\n\n  Third.\nlicense: MIT\n---\n');
  await put(at('e'), `---\ndescription: ${'x'.repeat(3000)}\n---\n`);
  await put(at('f'), 'No front matter at all.'); await put(at('g'), '---\ndescription: big\n---\n' + 'x'.repeat(1_000_001));
  const found = await findSkills(null, data, [at('a'), at('f')]);
  assert.deepEqual(found.slice(0, 4).map(({ description }) => description), ['Use when: tea is needed', 'Says "hi"', 'It\'s fine', 'First line second line. Third.']);
  assert.equal(found[4].description.length, 1024);
  assert.match(found[5].problem!, /description/); assert.match(found[6].problem!, /1 MB/);
  assert.deepEqual(found.map(({ on }) => on), [true, false, false, false, false, false, false]);
  assert.match(await skillText(found[5]), /No front matter/);
});

test('follows personal links, but a project cannot link to a skill outside itself', async () => {
  const { base, home, root, data, put, skill } = await setup();
  await skill(join(base, 'elsewhere/linked')); await put(join(base, 'secret.md'), '---\ndescription: private\n---\nsecret');
  await mkdir(join(home, '.agents/skills/sly'), { recursive: true }); await mkdir(join(root, '.agents/skills/sly'), { recursive: true });
  await symlink(join(base, 'elsewhere/linked'), join(home, '.agents/skills/linked'));
  await symlink(join(base, 'elsewhere/linked'), join(root, '.agents/skills/linked'));
  // A lone linked file would make everything around the real file readable.
  for (const place of [home, root]) await symlink(join(base, 'secret.md'), join(place, '.agents/skills/sly/SKILL.md'));
  assert.deepEqual((await findSkills(root, data, [])).map(({ name, where }) => [name, where]), [['linked', 'personal']]);
});

test('loads an enabled skill with its files, and nothing outside its folder', async () => {
  const { base, home, root, put, skill, store } = await setup();
  const folder = join(home, '.agents/skills/tidy');
  await store.setSkill(await skill(folder, 'Tidies.', 'Fold everything.'), true); await skill(join(home, '.agents/skills/off'));
  await put(join(folder, 'references/socks.md'), 'Roll them.'); await put(join(base, 'secret'), 'private'); await symlink(join(base, 'secret'), join(folder, 'link'));
  const skills = await activeSkills(root, store), text = await loadSkill(skills, { name: 'tidy' });
  assert.match(text, /Fold everything\./); assert.ok(text.includes(folder)); assert.match(text, /references\/socks\.md/); assert.doesNotMatch(text, /description:/);
  assert.equal(await loadSkill(skills, { name: 'tidy', file: 'references/socks.md' }), 'Roll them.');
  for (const file of ['../off/SKILL.md', join(base, 'secret'), 'link', 'missing.md']) await assert.rejects(loadSkill(skills, { name: 'tidy', file }), /in the tidy skill/, file);
  await assert.rejects(loadSkill(skills, { name: 'off' }), /switched on/);
});

test('Pip is told about enabled skills only, and can load one in Plan mode', async () => {
  const { home, root, skill, store } = await setup();
  const path = await skill(join(home, '.agents/skills/tidy'), 'Tidies drawers.', 'Fold everything.');
  const seen: { system: string; tools: string[] }[] = []; let turn = 0;
  const engine = new AgentEngine(store, (async (messages: any[], tools: any[]) => {
    seen.push({ system: messages[0].content, tools: tools.map(tool => tool.function.name) });
    return ++turn === 2 ? { content: '', tool_calls: [call('load_skill', { name: 'tidy' })] } : { content: 'Done.' };
  }) as any);
  const session = await store.create(root);
  await engine.prompt(session.id, 'Hello');
  assert.doesNotMatch(seen[0].system, /Tidies drawers/); assert.ok(!seen[0].tools.includes('load_skill'));
  await store.setSkill(path, true);
  await engine.prompt(session.id, 'Tidy up', { mode: 'plan' });
  assert.match(seen[1].system, /tidy: Tidies drawers\./); assert.ok(seen[1].tools.includes('load_skill')); assert.ok(!seen[1].tools.includes('write_file'));
  assert.match((await store.get(session.id)).messages.find(message => message.role === 'tool')!.content, /Fold everything\./);
});

test('the page can list, read and switch skills, but only ones that were found', async () => {
  const { base, home, root, put, skill, store } = await setup();
  const path = await skill(join(home, '.agents/skills/tidy'), 'Tidies.', 'Fold.'), mine = await skill(join(root, '.agents/skills/mine')), secret = await put(join(base, 'secret'), 'private');
  const broken = await put(join(home, '.agents/skills/broken/SKILL.md'), 'nothing');
  const session = await store.create(root), app = await createServer({ store, port: 0, root }), url = `http://127.0.0.1:${app.port}/api/skills`;
  const get = async (query: string) => { const response = await fetch(url + query); return { status: response.status, data: await response.json() }; };
  const post = async (body: object) => { const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: response.status, data: await response.json() }; };
  try {
    assert.deepEqual((await get('')).data.map(({ name }: any) => name), ['broken', 'tidy']);
    assert.deepEqual((await get(`?session=${session.id}`)).data.map(({ name }: any) => name), ['mine', 'broken', 'tidy']);
    assert.match((await get(`?path=${encodeURIComponent(path)}`)).data.text, /description: Tidies\.[^]*Fold\./);
    assert.notEqual((await get(`?path=${encodeURIComponent(secret)}`)).status, 200);
    assert.notEqual((await get('?session=../../secret')).status, 200);
    assert.equal((await post({ path, on: true })).data.find(({ name }: any) => name === 'tidy').on, true);
    assert.equal((await post({ path: mine, on: true, session: session.id })).status, 200);
    for (const bad of [{ path: secret, on: true }, { path: mine, on: true }, { path: broken, on: true }, { path, on: 'yes' }, {}]) assert.notEqual((await post(bad)).status, 200, JSON.stringify(bad));
    assert.deepEqual((await store.enabledSkills()).sort(), [path, mine].sort());
  } finally { await app.close(); }
});
