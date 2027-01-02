import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AgentEngine } from '../src/engine.ts';
import { changeBudget, isLow, jarFill, noteCredit } from '../src/jar.ts';
import { LOGOS } from '../src/logos.ts';
import { createServer } from '../src/server.ts';
import { SessionStore } from '../src/store.ts';
import { changeThing, keepThing, outlined, PLACES, readArt, readThing, reviveProject, scrapProject, type Thing } from '../src/things.ts';
import { readCredit } from '../src/venice.ts';

const use = (name: string, args: object) => ({ content: '', tool_calls: [{ id: `call-${Math.random()}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } }] });
const loaf = { palette: { a: '#c98a4b', '<': '#ffffff' }, rows: Array.from({ length: 10 }, () => '..aaaaaaaa..') };
const drawn = JSON.stringify({ ready: true, about: 'We made a bakery site.', name: 'Tiny loaf', place: 'shelf', ...loaf });
/** Costs $1 a step. `reply` answers each request; `seen` holds what was sent. */
async function setup(reply: (messages: any[], step: number) => any) {
  const data = await mkdtemp(join(tmpdir(), 'agent-pip-room-')); process.env.AGENT_PIP_DATA_DIR = join(data, 'data'); process.env.XDG_CONFIG_HOME = join(data, 'config');
  const root = join(data, 'bakery'); await mkdir(root); await writeFile(join(root, 'menu.txt'), 'buns\n');
  const store = new SessionStore(join(data, 'data')), session = await store.create(root), seen: any[][] = [];
  const engine = new AgentEngine(store, (async (messages: any[], _tools: any[], _signal: AbortSignal, emit: Function) => { seen.push(messages); emit({ type: 'cost', usd: 0.75, diem: 0.25 }); return reply(messages, seen.length); }) as any);
  return { store, session, engine, seen, root };
}
async function waitFor(check: () => unknown) { for (let i = 0; i < 300; i++) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 10)); } throw new Error('It never happened.'); }

test('a budget is low at a tenth of what was put in, once allowed only when it is empty, and filling it asks afresh', () => {
  const ten = changeBudget(null, 'set', 10)!;
  assert.equal(isLow(null), false); assert.equal(isLow(ten), false); assert.equal(isLow({ ...ten, left: 1 }), true);
  const allowed = changeBudget({ ...ten, left: 1 }, 'carry-on', undefined)!;
  assert.equal(isLow(allowed), false); assert.equal(isLow({ ...allowed, left: 0 }), true); assert.throws(() => changeBudget({ ...allowed, left: 0 }, 'carry-on', undefined), /empty/);
  assert.deepEqual(changeBudget({ ...allowed, left: 1 }, 'add', 4), { amount: 5, left: 5 }); assert.equal(changeBudget(ten, 'remove', undefined), null);
  for (const amount of [0, -5, NaN, Infinity, '5', undefined, 1e9]) assert.throws(() => changeBudget(null, 'set', amount), /amount/);
  assert.throws(() => changeBudget(null, 'steal', 5));
});

test('the jar shows a small budget as a few coins, and credit against its highest in 30 days', () => {
  assert.equal(jarFill({ amount: 5, left: 5 }, null), 0.1); assert.equal(jarFill({ amount: 50, left: 50 }, null), 1); assert.equal(jarFill({ amount: 200, left: 100 }, null), 0.5); assert.equal(jarFill({ amount: 5, left: -1 }, null), 0);
  assert.equal(jarFill(null, { now: 20, full: 80 }), 0.25); assert.equal(jarFill(null, { now: 0, full: 0 }), 0); assert.equal(jarFill(null, null), 0);
  const day = (n: number) => new Date(Date.UTC(2026, 0, n)), top = (history: any) => Math.max(...Object.values(history.highest) as number[]);
  let history = noteCredit(null, 'key', 40, day(1)); history = noteCredit(history, 'key', 90, day(2)); history = noteCredit(history, 'key', 30, day(2));
  assert.equal(top(history), 90); assert.equal(top(noteCredit(history, 'key', 30, day(31))), 90); assert.equal(top(noteCredit(history, 'key', 30, day(40))), 30);
  assert.equal(top(noteCredit(history, 'another key', 5, day(3))), 5); assert.ok(!JSON.stringify(history).includes('"key":"key"'));
});

test('credit is everything there is to spend', async () => {
  const answer = (balances: object) => (async () => new Response(JSON.stringify({ data: { balances } }))) as any;
  assert.equal(await readCredit('k', answer({ USD: 10.5, DIEM: 2, BUNDLED_CREDITS: 5 })), 17.5); assert.equal(await readCredit('k', answer({ USD: -0.2, DIEM: 2 })), 2);
  await assert.rejects(readCredit('k', (async () => new Response('', { status: 500 })) as any), /500/);
});

test('Pip pauses when the jar is nearly empty, and goes on once it is filled', async () => {
  const { store, session, engine, seen } = await setup((_messages, step) => step < 4 ? use('read_file', { path: 'menu.txt' }) : { content: 'Buns.' }), news: string[] = []; engine.onNews = ({ kind }) => news.push(kind);
  await store.changeBudget('set', 2);
  await engine.prompt(session.id, 'What is on the menu?');
  assert.equal(seen.length, 2); assert.equal((await store.budget())!.left, 0); assert.deepEqual(news, ['paused']);
  const events = (await store.get(session.id)).events; assert.equal(events.findLast(event => event.type === 'done')?.text, 'budget'); assert.equal((events.findLast(event => event.type === 'message')!.data as any).role, 'tool');
  await engine.prompt(session.id, 'Hello?'); assert.equal(seen.length, 2);
  await store.changeBudget('add', 50); await engine.prompt(session.id, 'Continue from where you stopped.');
  assert.equal(seen.length, 4); assert.equal((await store.budget())!.left, 48); assert.equal((await store.get(session.id)).messages.at(-1)!.content, 'Buns.');
});

test('Squeak spends from the same jar and stops too, and so does Pip on the command line', async () => {
  const { store, session, engine, seen } = await setup((messages, step) => messages[0].content.includes('you are not Pip but Squeak') ? use('read_file', { path: 'menu.txt' }) : step === 1 ? use('ask_helper', { title: 'Read', task: 'Read it.' }) : { content: 'Squeak is on it.' });
  await store.changeBudget('set', 4); await engine.prompt(session.id, 'Get Squeak to read it.');
  await waitFor(async () => (await store.get(session.id)).events.findLast(event => event.type === 'done')?.text === 'budget' && !engine.isBusy(session.id));
  assert.ok(seen.length <= 5); assert.match((await store.get(session.id)).messages.at(-1)!.content, /could not finish: The budget jar/);
  const other = await store.create(session.root); await engine.prompt(other.id, 'Hi', { interactive: false }); assert.match((await store.get(other.id)).events.find(event => event.type === 'error')!.text!, /budget jar/);
});

test('art is checked before it is kept, and gets an outline', () => {
  const art = readArt({ palette: { a: '#C98A4B', bb: '#ffffff', c: 'red;x' }, rows: ['', ...loaf.rows.map(row => `${row}c`), '....'], glow: 'url(x)' });
  assert.deepEqual([art.rows.length, art.rows[0]], [10, 'aaaaaaaa']); assert.deepEqual(art.palette, { a: '#C98A4B' }); assert.equal(art.glow, undefined);
  const lined = outlined(art); assert.equal(lined.rows.length, 12); assert.equal(lined.rows[0], '.########.'); assert.equal(lined.rows[1], '#aaaaaaaa#');
  for (const rows of [undefined, [], ['aaaa'], ['....'], Array(40).fill('aaaaaa'), Array(10).fill('a'.repeat(60)), [3]]) assert.throws(() => readArt({ palette: { a: '#ffffff' }, rows }), /did not come out/);
  assert.equal(readThing('{"ready":false}'), null); assert.throws(() => readThing('I would love to!'), /did not come out/);
  assert.equal(readThing(`Here you are:\n\`\`\`json\n${drawn}\n\`\`\``)!.place, 'shelf'); assert.equal(readThing(JSON.stringify({ ready: true, name: 'Lamp', about: '', logo: 'solana', place: 'roof' }))!.place, null);
  for (const [name, logo] of Object.entries(LOGOS)) { assert.deepEqual(readArt(logo).rows, logo.rows, name); assert.ok(logo.rows.every(row => row.length === logo.rows[0].length), name); }
});

const thing = (id: string, about: Partial<Thing> = {}): Thing => ({ id, project: id, session: id, from: id, createdAt: '2026-01-01', state: 'kept', name: id, about: '', place: null, pinned: false, art: readArt(loaf), ...about });
test('a new thing takes an empty place, then that of the project left alone longest, but never a pinned one', () => {
  const full = () => Object.keys(PLACES).map(place => thing(place, { place: place as any })), worked = new Map(Object.keys(PLACES).map((place, i) => [place, `2026-02-0${9 - i}`]));
  const where = (things: Thing[], id = 'new') => things.find(thing => thing.id === id)!.place, fresh = () => thing('new', { state: 'offered', place: 'rail' });
  let things = [thing('a', { place: 'rail' }), fresh()]; keepThing(things, 'new', worked); assert.equal(where(things), 'lights'); assert.equal(where(things, 'a'), 'rail');
  things = [...full(), fresh()]; keepThing(things, 'new', worked); assert.equal(where(things), 'lamp'); assert.equal(where(things, 'lamp'), null);
  things = [...full(), fresh()]; things[5].pinned = true; keepThing(things, 'new', worked); assert.equal(where(things), 'shelf');
  things = [...full().map(thing => ({ ...thing, pinned: true })), fresh()]; keepThing(things, 'new', worked); assert.equal(where(things), null); assert.equal(things.at(-1)!.state, 'kept');
  things = full(); changeThing(things, 'rail', { action: 'move', place: 'wall' }); assert.equal(where(things, 'rail'), 'wall'); assert.equal(where(things, 'wall'), 'rail');
  changeThing(things, 'rail', { action: 'bin' }); assert.equal(things[0].art, undefined); assert.throws(() => changeThing(things, 'rail', { action: 'pin', pinned: true }), /not found/);
  assert.throws(() => changeThing(things, 'wall', { action: 'move', place: 'constructor' }), /nothing like that/);
});

test('scrapping puts a whole project in the box, and another go brings back what was made', () => {
  const things = [thing('a', { project: 'p', place: 'rail', pinned: true }), thing('b', { project: 'p', state: 'offered' }), thing('c', { project: 'p', state: 'binned', art: undefined }), thing('d', { place: 'wall' })], about = { project: 'p', session: 's', from: 'bakery', createdAt: '2026-01-01' };
  scrapProject(things, about); assert.deepEqual(things.map(({ state, place, scrapped }) => [state, place, scrapped]), [['kept', null, true], ['kept', null, true], ['binned', null, undefined], ['kept', 'wall', undefined]]);
  assert.throws(() => changeThing(things, 'a', { action: 'move', place: 'rail' }), /another go/); scrapProject(things, about); assert.equal(things.length, 4);
  reviveProject(things, 'a'); assert.ok(things.every(thing => !thing.scrapped)); assert.throws(() => reviveProject(things, 'a'), /not found/);
  // One he made nothing for is only remembered while it is in the box.
  scrapProject(things, { ...about, project: 'q', from: 'recipes' }); const plans = things.at(-1)!; assert.deepEqual([plans.name, plans.art, plans.scrapped], ['recipes', undefined, true]);
  reviveProject(things, plans.id); assert.equal(things.length, 4);
});

test('Pip makes one thing for a project once enough is done, and one a day', async () => {
  let edits = 0; const isDrawing = (messages: any[]) => messages[0].content.includes('Reply with JSON only');
  const { store, session, engine, seen } = await setup(messages => isDrawing(messages) ? { content: drawn } : messages.at(-1).role === 'user' || edits % 5 ? use('write_file', { path: `page-${edits++}.html`, content: 'SECRET FILE' }) : { content: 'All done.' });
  const drawings = () => seen.filter(isDrawing);
  await engine.prompt(session.id, 'Make my bakery a site.', { approveWrites: true }); await waitFor(async () => (await store.things()).length);
  const [made] = await store.things(); assert.equal(made.state, 'offered'); assert.equal(made.from, 'bakery'); assert.equal(made.name, 'Tiny loaf'); assert.equal(drawings().length, 1);
  assert.match(drawings()[0][1].content, /Make my bakery a site\./); assert.doesNotMatch(JSON.stringify(drawings()), /SECRET FILE/); assert.equal((await store.get(session.id)).cost!.usd, 0.75 * seen.length);
  await assert.rejects(engine.makeThing(session.id, true), /holding something up/);
  await store.changeThings(things => keepThing(things, made.id, new Map())); await engine.prompt(session.id, 'More.', { approveWrites: true });
  const other = await store.create(join(session.root, '..')); await engine.prompt(other.id, 'Another.', { approveWrites: true }); await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(drawings().length, 1); assert.equal((await engine.makeThing(other.id, true))?.state, 'offered');
});

test('Pip makes nothing when it is switched off, and waits before asking himself again', async () => {
  let edits = 0; const isDrawing = (messages: any[]) => messages[0].content.includes('Reply with JSON only');
  const { store, session, engine, seen } = await setup(messages => isDrawing(messages) ? { content: '{"ready": false}' } : messages.at(-1).role === 'user' || edits % 5 ? use('write_file', { path: `page-${edits++}.html`, content: 'x' }) : { content: 'All done.' });
  const go = async () => { await engine.prompt(session.id, 'Go on.', { approveWrites: true }); await new Promise(resolve => setTimeout(resolve, 60)); return seen.filter(isDrawing).length; };
  await store.saveSettings({ things: false }); assert.equal(await go(), 0); await store.saveSettings({ things: true });
  assert.equal(await go(), 1); assert.equal(await go(), 1); assert.equal(await go(), 2); assert.deepEqual(await store.things(), []);
});

test('the page gets the jar and the things, and can change them', async () => {
  const { store, session, engine } = await setup(() => ({ content: drawn })), key = process.env.VENICE_API_KEY; let asked = 0; process.env.VENICE_API_KEY = 'demo';
  await store.append(session.id, { type: 'message', data: { role: 'user', content: 'Hi' } }); await store.append(session.id, { type: 'message', data: { role: 'assistant', content: 'Hello' } });
  const app = await createServer({ store, engine, port: 0, root: session.root, credit: async () => { if (++asked > 1) throw new Error('down'); return 25; } }), base = `http://127.0.0.1:${app.port}/api/`;
  const post = async (path: string, change: object) => { const reply = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change) }); return { status: reply.status, ...await reply.json() }; };
  try {
    const [first] = await Promise.all([1, 2, 3].map(() => fetch(`${base}room`).then(reply => reply.json()))); assert.deepEqual(first, { weather: null, news: null, diary: null, jar: { fill: 1, low: false, budget: null, credit: { now: 25, full: 25 } }, things: [] }); assert.equal(asked, 1);
    assert.deepEqual((await post('budget', { action: 'set', amount: 10 })).jar.budget, { amount: 10, left: 10 }); assert.equal((await post('budget', { action: 'set', amount: 'lots' })).status, 400);
    const { things: [made] } = await post('things', { action: 'make', session: session.id }); assert.equal(made.state, 'offered');
    assert.equal((await post('things', { action: 'keep', id: made.id })).things[0].place, 'shelf'); assert.equal((await post('things', { action: 'move', id: made.id, place: null })).things[0].place, null);
    assert.deepEqual((await post('things', { action: 'bin', id: made.id })).things, []); assert.equal((await post('things', { action: 'keep', id: 'nothing' })).status, 404); assert.equal((await post('things', { action: 'make', session: '../x' })).status, 400);
    const { things: [scrapped] } = await post('things', { action: 'scrap', session: session.id }); assert.deepEqual([scrapped.name, scrapped.scrapped, scrapped.gone, scrapped.project], ['bakery', true, false, session.root]); assert.equal((await post('things', { action: 'scrap', session: '../x' })).status, 400);
    assert.deepEqual((await post('things', { action: 'revive', id: scrapped.id })).things, []); await post('things', { action: 'scrap', session: session.id }); await store.remove(session.id); assert.equal((await (await fetch(`${base}room`)).json()).things[0].gone, true);
  } finally { if (key === undefined) delete process.env.VENICE_API_KEY; else process.env.VENICE_API_KEY = key; await app.close(); }
});

test('asked in a chat, he puts something in the place he is told to, and what was there goes in his box', async () => {
  let offered: any[] = []; const shuttle = { name: 'Blackburn shuttle', about: 'For your birthplace.', place: 'top', ...loaf }, tries = [{ ...shuttle, rows: ['a'] }, { ...shuttle, place: 'roof' }, shuttle, { ...shuttle, name: 'Red rose' }];
  const { store, session } = await setup(() => ({ content: '' })), engine = new AgentEngine(store, (async (messages: any[], tools: any[]) => { const tool = tools.find(tool => tool.function.name === 'put_in_room'); offered.push(tool?.function.description); const next = tool && tries.shift(); return next ? { content: '', tool_calls: [{ id: String(tries.length), type: 'function', function: { name: 'put_in_room', arguments: JSON.stringify(next) } }] } : { content: 'Done.' }; }) as any);
  await engine.prompt(session.id, 'Make something for your shelf.'); const things = await store.things(), results = (await store.get(session.id)).messages.filter(message => message.role === 'tool').map(message => message.content);
  assert.match(results[0], /could not be used/); assert.match(results[1], /place must be one of/); assert.match(results[2], /in your room now.*top shelf/); assert.match(results[3], /Blackburn shuttle was there/);
  assert.deepEqual(things.map(({ name, place, state }) => [name, place, state]), [['Blackburn shuttle', null, 'kept'], ['Red rose', 'top', 'kept']]);
  assert.match(offered[0], /top \(top shelf\): empty/); assert.match(offered[3], /top \(top shelf\): Blackburn shuttle/);
  // Plan mode changes nothing, and his room is no exception.
  offered = []; await engine.prompt(session.id, 'And now?', { mode: 'plan' } as any); assert.deepEqual(offered, [undefined]);
});
