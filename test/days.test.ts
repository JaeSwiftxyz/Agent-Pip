import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { dayToWrite, diaryRequest } from '../src/diary.ts';
import { AgentEngine } from '../src/engine.ts';
import { isSad, newsRequest, readFeed, readNews } from '../src/news.ts';
import { createServer } from '../src/server.ts';
import { cleanSettings } from '../src/settings.ts';
import { SessionStore } from '../src/store.ts';
import { findTowns, kindOf, readWeather } from '../src/weather.ts';

const window: any = { pipWebcam: { MEND: { done: 1900 } } }, document = { createElement: () => ({ getContext: () => ({}) }) };
for (const name of ['seasons', 'gallery', 'show']) new Function('window', 'document', await readFile(new URL(`../public/${name}.js`, import.meta.url), 'utf8'))(window, document);

test('he dresses up only on days the user keeps, and for a birthday first', () => {
  const { dayFor } = window.pipSeasons, all = { christmas: true, halloween: true, aprilFools: true, birthday: '' }, on = (month: number, day: number, keep: object = all, year = 2027) => dayFor(new Date(year, month - 1, day, 0, 1), keep);
  assert.deepEqual([[11, 30], [12, 1], [12, 26], [12, 27], [10, 23], [10, 24], [10, 31], [11, 1], [4, 1], [4, 2]].map(([month, day]) => on(month, day)), [null, 'christmas', 'christmas', null, null, 'halloween', 'halloween', null, 'aprilFools', null]);
  for (const [month, day] of [[12, 25], [10, 31], [4, 1]]) assert.equal(on(month, day, {}), null);
  assert.equal(on(12, 25, { ...all, birthday: '12-25' }), 'birthday'); assert.equal(on(5, 4, { birthday: '05-04' }), 'birthday');
  const leap = { birthday: '02-29' }; assert.equal(on(2, 28, leap), 'birthday'); assert.equal(on(2, 28, leap, 2028), null); assert.equal(on(2, 29, leap, 2028), 'birthday');
});

test('the sun rises and sets when it does where the user lives, and the light follows it gradually', () => {
  const { sunAt, lightAt } = window.pipSeasons, home = { latitude: 53.7, longitude: -2.3 }, at = (time: string, town: object = home) => lightAt(null, new Date(time), town);
  // The sun's edge shows when its middle is .83 degrees down. Open-Meteo gives these times for the town.
  for (const [time, town] of [['2027-01-02T08:26Z', home], ['2027-01-02T16:00Z', home], ['2027-06-21T03:38Z', home], ['2027-06-21T20:42Z', home]] as const) { const { height } = sunAt(Date.parse(time), town); assert.ok(Math.abs(height + .83) < .5, `${time} ${height}`); }
  assert.equal(at('2027-01-02T07:00Z').night, 1); assert.equal(at('2027-01-02T12:00Z').night, 0); assert.ok(at('2027-06-21T20:00Z').night < .1); assert.ok(at('2027-01-02T08:26Z').rising); assert.ok(!at('2027-01-02T16:00Z').rising);
  let last = 1; for (let minute = 0; minute < 180; minute++) { const { night } = at(new Date(Date.parse('2027-01-02T07:00Z') + minute * 60_000).toISOString()); assert.ok(night <= last && last - night < .04, String(minute)); last = night; } assert.equal(last, 0);
  // No sun all day in an arctic winter, and none of it stuck halfway.
  assert.equal(at('2027-01-02T12:00Z', { latitude: 78, longitude: 15 }).night, 1);
  const clock = (hour: number, minute = 0) => lightAt(null, new Date(2027, 0, 2, hour, minute), null); assert.equal(clock(5).night, 1); assert.equal(clock(12).night, 0); assert.ok(clock(7).night > .2 && clock(7).night < .8); assert.equal(clock(21).night, 1);
  assert.equal(lightAt('day', new Date(2027, 0, 2, 3), home).night, 0); assert.equal(lightAt('night', new Date(2027, 0, 2, 12), home).night, 1);
});

test('one kind of weather turns into another a little at a time', () => {
  const { skyOf, ease, mix, skyWords } = window.pipSeasons, dry = skyOf({ kind: 'clear', amount: 0, cloud: .1 }), wet = skyOf({ kind: 'rain', amount: 1, cloud: 1 });
  let now = dry; now = ease(now, wet, .1); assert.ok(now.rain > 0 && now.rain < .2); for (let i = 0; i < 200; i++) now = ease(now, wet, .1); assert.deepEqual(now, wet); assert.ok(skyOf({ kind: 'rain', amount: .25, cloud: 1 }).rain < wet.rain);
  assert.equal(mix('#000000', '#ffffff', .5), '#808080ff'); assert.equal(mix('#ff000000', '#ff0000', 2), '#ff0000ff');
  const light = { night: 0, warm: 0, rising: false }; assert.equal(skyWords({ kind: 'rain', amount: .25, cloud: 1, town: 'York' }, light), 'drizzling in York'); assert.equal(skyWords({ kind: 'clear', amount: 0, cloud: 0, town: 'York' }, { night: .4, warm: 1, rising: true }), 'sunrise in York');
});

test('settings take a real birthday and only a rough place', () => {
  assert.equal(cleanSettings({ birthday: '02-29' }).birthday, '02-29'); for (const birthday of ['02-30', '13-01', '04-31', '5-4', '00-10', 7, null]) assert.throws(() => cleanSettings({ birthday }), /birthday/);
  const kept = cleanSettings({ town: { name: 'Rawtenstall', latitude: 53.70076, longitude: -2.28442, extra: 1 } }); assert.deepEqual(kept.town, { name: 'Rawtenstall', latitude: 53.7, longitude: -2.3 });
  assert.equal(cleanSettings({ town: null }, kept).town, null); for (const town of [{}, 'Leeds', { name: 'X', latitude: 91, longitude: 0 }, { name: 'X', latitude: 1 }]) assert.throws(() => cleanSettings({ town }), /town/);
  const { news, diary, christmas, daysAsked } = cleanSettings({}); assert.deepEqual([news, diary, christmas, daysAsked], [false, true, false, false]);
});

test('the weather is asked for by rough position, and every code means something', async () => {
  assert.deepEqual([0, 1, 2, 3, 45, 51, 67, 71, 77, 80, 82, 85, 86, 95, 99].map(kindOf), ['clear', 'clear', 'cloud', 'cloud', 'fog', 'rain', 'rain', 'snow', 'snow', 'rain', 'rain', 'snow', 'snow', 'storm', 'storm']);
  const asked: string[] = [], answer = (body: object) => (async (url: string) => { asked.push(url); return Response.json(body); }) as any;
  assert.deepEqual(await findTowns('St Helens & co', answer({ results: [{ name: 'York', admin1: 'England', admin2: 'York', country: 'United Kingdom', latitude: 1, longitude: 2 }] })), [{ name: 'York, England, United Kingdom', latitude: 1, longitude: 2 }]);
  assert.match(asked[0], /name=St%20Helens%20%26%20co$/); assert.deepEqual(await findTowns('Nowhere', answer({})), []);
  assert.deepEqual(await readWeather({ name: 'York', latitude: 1, longitude: 2 }, answer({ current: { weather_code: 73, cloud_cover: 80 } })), { kind: 'snow', amount: .6, cloud: .8 });
});

const now = new Date(2027, 0, 2, 9), page = (name: string, extract = '', description = '') => ({ titles: { normalized: name.replaceAll('_', ' ') }, extract, description, content_urls: { desktop: { page: `https://en.wikipedia.org/wiki/${name}` } } });
const moon = 'https://en.wikipedia.org/wiki/Moon_landing', told = '<!--Jan 01-->A crew <b><a href="./Moon_landing">lands</a></b> on the Moon &amp; waves <i></i>.';
const feed = { news: [{ story: told, links: [page('Moon_landing', 'A landing.')] }, { story: 'An avalanche buries a village.', links: [page('Avalanche')] }], mostread: { articles: [page('Moon_landing'), page('Avalanche', 'Snow moving down a slope.'), page('Ann_Example', 'Ann Example is a dancer.', 'British dancer (born 1990)'), page('Cy_Example', 'Cy Example sings.', 'Filipino singer'), page('Bob_Example', 'Bob Example painted.', 'American painter (1940–2026)'), page('Cat', 'Its owner died last year.'), { ...page('Odd'), content_urls: { desktop: { page: 'javascript:alert(1)' } } }, page('World_Cup', 'The World Cup is a football tournament.', 'Football tournament')] } };
const art = { palette: { a: '#c98a4b' }, rows: Array.from({ length: 10 }, () => 'aaaaaaaa') }, picked = (change: object = {}) => JSON.stringify({ pick: 1, line: 'I packed cheese for the Moon.', ...art, ...change });

test('the news leaves out anything sad, any person, and what he has told before, before a model sees it', () => {
  const stories = readFeed(feed), cup = { title: 'World Cup', about: 'The World Cup is a football tournament.', url: 'https://en.wikipedia.org/wiki/World_Cup' };
  assert.deepEqual(readFeed({}), []); assert.deepEqual(readFeed(feed, [moon]), [cup]); assert.deepEqual(stories.at(-1), cup);
  for (const text of ['Two dead after crash', 'Star dies at 73', 'Missing hiker', 'War in its third year', 'President signs bill', 'Player arrested']) assert.ok(isSad(text), text);
  for (const text of ['Wildcats breed for the first time in a century', 'Meteor shower to light up sky', 'Film breaks record', 'England win the World Cup']) assert.ok(!isSad(text), text);
  assert.match(newsRequest(stories)[1].content, /^1\. A crew lands on the Moon & waves\.\n/); assert.equal(stories.length, 2);
});

test('what he says about the news links to the feed, and a sad joke is no joke', () => {
  const stories = readFeed(feed), made = readNews(`Here: ${picked({ url: 'https://evil.example' })}`, stories)!; assert.equal(made.url, moon); assert.equal(made.title, 'A crew lands on the Moon & waves.'); assert.equal(made.art.rows.length, 12);
  assert.equal(readNews('{"pick": null}', stories), null); assert.equal(readNews(picked({ line: 'At least nobody died.' }), stories), null);
  for (const reply of ['no', picked({ pick: 9 }), picked({ pick: '1' }), picked({ line: '' }), picked({ rows: [] })]) assert.throws(() => readNews(reply, stories));
});

async function setup(reply: () => string) {
  const data = await mkdtemp(join(tmpdir(), 'agent-pip-days-')), store = new SessionStore(join(data, 'data')), session = await store.create(data), sent: string[] = [];
  const engine = new AgentEngine(store, (async (messages: any[], _tools: any[], _signal: AbortSignal, emit: Function, model: string) => { assert.equal(model, 'arlen-1'); sent.push(messages[1].content); emit({ type: 'cost', usd: 0.5, diem: 0 }); return { content: reply() }; }) as any);
  engine.fetcher = (async () => Response.json({ news: feed.news })) as any; return { store, session, engine, sent };
}
/** As if the whole chat had been on another day. */
async function movedTo(store: SessionStore, id: string, date: Date) { const session = await store.get(id); for (const event of session.events) event.createdAt = date.toISOString(); session.updatedAt = date.toISOString(); return session; }

test('he writes about the last day worked, once, with only a sketch of it', async () => {
  const { store, session } = await setup(() => ''); await store.append(session.id, { type: 'message', data: { role: 'user', content: `Make a loaf ${'x'.repeat(900)}` } }); await store.append(session.id, { type: 'message', data: { role: 'assistant', content: 'Baked.' } });
  // A day of only talking is not worth a page.
  assert.equal(dayToWrite([await movedTo(store, session.id, new Date(2027, 0, 1, 23, 30))], [], now), null);
  await store.append(session.id, { type: 'tool', data: { tool: 'write_file', args: { path: 'loaf.html' } } });
  const chat = await movedTo(store, session.id, new Date(2027, 0, 1, 23, 30)), page = (day: string) => [{ day, text: '' }];
  assert.equal(dayToWrite([chat], [], now), '2027-01-01'); assert.equal(dayToWrite([chat], [], new Date(2027, 0, 1, 23, 50)), null); assert.equal(dayToWrite([chat], [], new Date(2027, 0, 20)), null);
  // A page that was torn out is not written again.
  assert.equal(dayToWrite([chat], page('2027-01-01'), now), null); assert.equal(dayToWrite([chat], page('2026-12-31'), now), '2027-01-01');
  const { content } = diaryRequest([chat], '2027-01-01')[1]; assert.match(content, /Make a loaf x/); assert.match(content, /Baked\./); assert.ok(content.length < 800); assert.equal(diaryRequest([chat], '2026-12-31')[1].content, '');
});

test('once a day he looks at the news if asked to, pays from the jar, and stops trying when it goes wrong', async () => {
  let reply = picked(); const { store, engine, sent } = await setup(() => reply), later = (hours: number) => new Date(now.getTime() + hours * 3_600_000);
  await engine.daily(now); assert.equal(sent.length, 0); assert.equal(await store.news(), null);
  await store.changeBudget('set', 10); await store.saveSettings({ news: true }); await engine.daily(now); await engine.daily(later(1));
  assert.equal(sent.length, 1); assert.equal((await store.news())!.line, 'I packed cheese for the Moon.'); assert.equal((await store.budget())!.left, 9.5);
  // After a restart too.
  const again = new AgentEngine(store, (async () => { throw new Error('not again'); }) as any); again.fetcher = (async () => { throw new Error('not again'); }) as any; await again.daily(later(2));
  const quiet = console.error; console.error = () => {}; reply = 'hmm'; engine.fetcher = (async () => Response.json(feed)) as any;
  try { for (const hours of [24, 24.5, 25.5, 27, 30, 33]) await engine.daily(later(hours)); } finally { console.error = quiet; }
  assert.equal(sent.length, 4);
  // He has told the only story there is, so there is nothing to ask the model.
  engine.fetcher = (async () => Response.json({ news: feed.news })) as any; await engine.daily(later(48)); assert.deepEqual(await store.news(), { day: '2027-01-04', seen: [moon] });
  await store.changeBudget('set', 10); await store.changeBudget('set', 0.01); await store.spend({ usd: 1, diem: 0 }); engine.fetcher = (async () => { throw new Error('not with an empty jar'); }) as any; await engine.daily(later(72)); assert.equal(sent.length, 4); assert.equal((await store.news())!.day, '2027-01-04');
});

test('the page gets the weather, the news and the diary, and can tear a page out', async () => {
  const data = await mkdtemp(join(tmpdir(), 'agent-pip-days-')), store = new SessionStore(join(data, 'data')), engine = new AgentEngine(store, (async () => { throw new Error('unused'); }) as any), today = new Date(), day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const asked: string[] = []; engine.fetcher = (async (url: string) => { asked.push(String(url)); return String(url).includes('geocoding') ? Response.json({ results: [] }) : Response.json({ current: { weather_code: 75, cloud_cover: 100 } }); }) as any;
  const app = await createServer({ store, engine, port: 0, root: data, credit: async () => 5 }), base = `http://127.0.0.1:${app.port}/api/`, get = async (path: string) => (await fetch(base + path)).json();
  try {
    await store.saveNews({ day, line: 'Hello Moon.', title: 'Moon', url: moon, art: { palette: {}, rows: [] } }); await store.changeDiary(() => [{ day: '2026-12-30', text: 'Loaf.' }, { day: '2026-12-31', text: 'Buns.' }]);
    let room = await get('room'); assert.deepEqual([room.weather, room.news, room.diary], [null, null, '2026-12-31']); assert.equal(asked.length, 0);
    await store.saveSettings({ news: true, town: { name: 'York, England', latitude: 53.9, longitude: -1.1 } }); await get('room'); await new Promise(resolve => setTimeout(resolve, 30)); room = await get('room');
    assert.deepEqual(room.weather, { kind: 'snow', amount: 1, cloud: 1, town: 'York' }); assert.equal(room.news.line, 'Hello Moon.'); assert.equal(asked.length, 1);
    await store.saveNews({ day: '2020-01-01', line: 'Old.' }); assert.equal((await get('room')).news, null);
    const torn = await (await fetch(`${base}diary`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tear: '2026-12-31' }) })).json(); assert.deepEqual(torn, [{ day: '2026-12-30', text: 'Loaf.' }]); assert.equal((await store.diary()).length, 2); assert.equal((await get('room')).diary, '2026-12-30');
    assert.deepEqual(await get('towns?name=Nowhere'), []); assert.equal((await fetch(`${base}towns?name=%20`)).status, 400);
  } finally { await app.close(); }
});

test('a picture to share says how it went, and a clip ends with Pip himself again', () => {
  const { lineFor, actAt } = window.pipShow, { history } = window.pipGallery, ran = (code: number) => ({ type: 'tool', data: { tool: 'run_command', args: { argv: ['npm', 'test'] }, result: `\nExit code: ${code}` } });
  const was = history([...Array.from({ length: 10 }, () => ran(1)), ran(0), ran(1), ran(0)]); assert.deepEqual(was, { count: 0, worst: 10, failures: 11 });
  assert.equal(lineFor(was, '$0.07'), '11 failures, $0.07, one nearly bald cat.'); assert.equal(lineFor({ failures: 1, worst: 1 }, ''), '1 failure, not a hair out of place.'); assert.equal(lineFor({ failures: 0, worst: 0 }, '$1.00'), 'No failures, $1.00, not a hair out of place.');
  assert.deepEqual(actAt(0, 3, true), { pose: 'failed', worn: 3 }); assert.equal(actAt(2000, 3, true).mending.worn, 3); assert.deepEqual(actAt(6000, 3, true), { pose: 'show' }); assert.deepEqual(actAt(0, 0, false), { pose: 'wave' }); assert.deepEqual(actAt(6000, 0, false), { pose: 'passed' });
});
