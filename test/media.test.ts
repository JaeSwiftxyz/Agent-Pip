import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AgentEngine } from '../src/engine.ts';
import { collectVideo, DEFAULT_MEDIA, fitChoice, listMedia, priceOf, VideoFailed } from '../src/media.ts';
import { createServer } from '../src/server.ts';
import { SessionStore } from '../src/store.ts';

const PNG = Buffer.from('89504e470d0a1a0a00000000', 'hex'), price = (usd: number) => ({ usd, diem: usd });
const spec = (id: string, model_spec: object) => ({ id, model_spec: { name: id, privacy: 'private', offline: false, ...model_spec } });
const images = [
  spec('z-image-turbo', { pricing: { generation: price(0.01) }, constraints: { promptCharacterLimit: 7500, widthHeightDivisor: 8 } }),
  spec('fancy', { privacy: 'anonymized', pricing: { resolutions: { '1K': price(0.07), '2K': price(0.1) }, quality: { '2K': { low: price(0.05), high: price(0.1) } } }, constraints: { aspectRatios: ['1:1', '16:9'], defaultAspectRatio: '1:1', resolutions: ['1K', '2K'], defaultResolution: '1K', qualities: ['low', 'high'], defaultQuality: 'high' } }),
  spec('remover', { pricing: {}, constraints: {} }), spec('asleep', { offline: true, pricing: { generation: price(1) }, constraints: {} }),
];
const videos = [
  spec('longcat-distilled-text-to-video', { constraints: { model_type: 'text-to-video', aspect_ratios: ['16:9', '9:16'], resolutions: ['4k', '720p'], durations: ['5s', '10s'], audio_configurable: true } }),
  spec('from-image', { constraints: { model_type: 'image-to-video', durations: ['5s'] } }),
];
/** Stands in for Venice. `retrieve` answers each look at a video in turn. */
function venice(retrieve: (() => Response)[] = []) {
  const asked: { path: string; body: any }[] = [];
  const fetcher = (async (url: string, { body }: any = {}) => {
    const path = url.replace('https://api.venice.ai/api/v1/', ''), sent = body && JSON.parse(body); asked.push({ path, body: sent });
    if (path.startsWith('models')) return Response.json({ data: path.endsWith('image') ? images : videos });
    if (path === 'image/generate') return Response.json({ images: Array(sent.variants).fill(PNG.toString('base64')) });
    if (path === 'video/quote') return Response.json({ quote: 0.25 });
    if (path === 'video/queue') return Response.json({ queue_id: 'job-1' });
    if (path === 'video/retrieve') return retrieve.shift()!();
    throw new Error(`Nothing should ask for ${url}`);
  }) as unknown as typeof fetch;
  return { fetcher, asked, count: (path: string) => asked.filter(one => one.path === path).length };
}
const film = () => new Response('film', { headers: { 'content-type': 'video/mp4' } });
const call = (name: string, args: object) => ({ id: `call-${name}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } });
async function setup(calls: ReturnType<typeof call>[], fake: ReturnType<typeof venice>) {
  const base = await mkdtemp(join(tmpdir(), 'agent-pip-media-')), root = join(base, 'project'); await mkdir(root);
  process.env.XDG_CONFIG_HOME = join(base, 'config'); process.env.VENICE_API_KEY = 'test';
  const store = new SessionStore(join(base, 'data')), results: string[] = [], offered: string[][] = [];
  const engine = new AgentEngine(store, (async (messages: any[], tools: any[]) => {
    offered.push(tools.map(tool => tool.function.name)); if (messages.at(-1).role === 'tool') results.push(messages.at(-1).content);
    const next = calls.shift(); return next ? { content: '', tool_calls: [next] } : { content: 'Done.' };
  }) as any);
  engine.fetcher = fake.fetcher;
  return { base, store, engine, root, results, offered, session: await store.create(root) };
}
async function question(engine: AgentEngine, id: string) {
  for (let i = 0; i < 200; i++) { const [asking] = engine.pendingApprovals(id); if (asking) return asking; await new Promise(resolve => setTimeout(resolve, 10)); }
  throw new Error('Pip did not ask.');
}

test('lists what can make images or videos, with its options and prices', async () => {
  const { fetcher } = venice(), list = await listMedia('image', fetcher), [fancy, turbo] = list;
  assert.deepEqual(list.map(({ id }) => id), ['fancy', 'z-image-turbo']); assert.equal(turbo.pixels, true); assert.ok(turbo.shapes.includes('16:9'));
  assert.deepEqual([fancy.private, fancy.sizes, fancy.usual.quality], [false, ['1K', '2K'], 'high']);
  const wanted = { ...DEFAULT_MEDIA.image, count: 3 };
  assert.equal(await priceOf('image', turbo, wanted), 0.03);
  assert.equal((await priceOf('image', fancy, { ...wanted, size: '2K', quality: 'low' })).toFixed(2), '0.15');
  assert.equal((await priceOf('image', fancy, { ...wanted, size: '1K', quality: 'low' })).toFixed(2), '0.21');
  const [video, ...others] = await listMedia('video', fetcher); assert.equal(others.length, 0); assert.equal(video.usual.size, '720p'); assert.equal(video.sound, true);
});

test('a choice another model does not offer becomes its usual one', async () => {
  const [fancy] = await listMedia('image', venice().fetcher), kept = fitChoice(fancy, { count: 4, shape: '16:9', size: '8K' }, DEFAULT_MEDIA.image);
  assert.deepEqual([kept.count, kept.shape, kept.size, kept.quality], [4, '16:9', '1K', 'high']); assert.equal(fitChoice(fancy, { count: 9 }, kept).count, 1);
});

test('makes images after the user has seen the price, without overwriting anything', async () => {
  const fake = venice(), { store, engine, session, root, results } = await setup([call('generate_image', { prompt: 'A cat, asleep', path: 'art/cat.png', count: 2, shape: '16:9' })], fake);
  await mkdir(join(root, 'art')); await writeFile(join(root, 'art/cat.png'), 'mine');
  const running = engine.prompt(session.id, 'Draw a cat'), asking = await question(engine, session.id);
  assert.equal(asking.kind, 'image'); assert.deepEqual([asking.args.price, asking.args.count, asking.args.path], [0.02, 2, 'art/cat']); assert.equal(fake.count('image/generate'), 0);
  await engine.respond(asking.id, true); await running;
  const sent = fake.asked.find(({ path }) => path === 'image/generate')!.body;
  assert.deepEqual([sent.width, sent.height, sent.variants, sent.safe_mode, sent.aspect_ratio], [1280, 720, 2, true, undefined]);
  assert.equal(await readFile(join(root, 'art/cat.png'), 'utf8'), 'mine'); assert.deepEqual(await readFile(join(root, 'art/cat-3.png')), PNG);
  const saved = await store.get(session.id);
  assert.deepEqual((saved.events.find(({ type }) => type === 'tool')!.data as any).made, ['art/cat-2.png', 'art/cat-3.png']); assert.equal(saved.cost!.usd, 0.02); assert.match(results[0], /Saved art\/cat-2.png/);
});

test('makes nothing that was refused, is too dear for the jar, or belongs outside the project', async () => {
  const fake = venice(), { base, store, engine, session, root, results } = await setup([call('generate_image', { prompt: 'No' }), call('generate_image', { prompt: 'x', path: '../out' }), call('generate_image', { prompt: 'x', path: 'link/out' }), call('generate_image', { prompt: 'x', path: '.git/x' }), call('generate_image', { prompt: 'x', shape: '7:1' }), call('generate_video', { prompt: 'x' })], fake);
  await symlink(base, join(root, 'link')); await store.changeBudget('set', 0.2);
  const running = engine.prompt(session.id, 'Draw'); await engine.respond((await question(engine, session.id)).id, false); await running;
  assert.match(results[0], /denied/); assert.match(results[1], /outside/); assert.match(results[2], /outside/); assert.match(results[3], /somewhere else/); assert.match(results[4], /does not offer the shape 7:1/); assert.match(results[5], /jar has \$0\.20 left/);
  assert.equal(fake.count('image/generate') + fake.count('video/queue'), 0);
});

test('images can be always allowed, and videos never, not even on his own computer', async () => {
  const fake = venice([film]), { store, engine, session, root } = await setup([call('generate_image', { prompt: 'one' }), call('generate_image', { prompt: 'two' }), call('generate_video', { prompt: 'A film' })], fake);
  const running = engine.prompt(session.id, 'Go'); await engine.respond((await question(engine, session.id)).id, true, true);
  const asking = await question(engine, session.id); assert.equal(asking.kind, 'video'); assert.equal(asking.args.price, 0.25); assert.equal((await store.media('image')).ask, false); assert.equal(fake.count('video/queue'), 0);
  engine.ownComputer = true; await assert.rejects(engine.respond(asking.id, true, true), /each time/);
  await engine.respond(asking.id, true); await running;
  assert.deepEqual(await readdir(join(root, 'images')), ['one.png', 'two.png']); assert.equal(await readFile(join(root, 'videos/a-film.mp4'), 'utf8'), 'film');
  assert.equal(fake.asked.find(({ path }) => path === 'video/queue')!.body.audio, false); assert.equal((await store.get(session.id)).cost!.usd.toFixed(2), '0.27'); assert.deepEqual(await store.videos(session.id), []);
});

test('a video is not lost, or paid for twice, when the user stops waiting', async () => {
  const fake = venice([() => Response.json({ status: 'PROCESSING' }), film]), calls = [call('generate_video', { prompt: 'A film' })], { store, engine, session, root, offered } = await setup(calls, fake);
  const running = engine.prompt(session.id, 'Go'); await engine.respond((await question(engine, session.id)).id, true);
  while (!fake.count('video/retrieve')) await new Promise(resolve => setTimeout(resolve, 5));
  await engine.stop(session.id); await running; assert.equal((await store.videos(session.id)).length, 1); assert.ok(!offered[0].includes('collect_video'));
  calls.push(call('collect_video', {})); await engine.prompt(session.id, 'Fetch it');
  assert.ok(offered[1].includes('collect_video')); assert.equal(await readFile(join(root, 'videos/a-film.mp4'), 'utf8'), 'film'); assert.equal(fake.count('video/queue'), 1); assert.equal((await store.get(session.id)).cost!.usd, 0.25);
});

test('waits through hiccups, and says whether a failed video was refunded', async () => {
  const { root } = await setup([], venice()), job = { id: 'job', session: 's', model: 'm', path: 'film', price: 1, createdAt: new Date().toISOString() }, { signal } = new AbortController();
  assert.equal(await collectVideo(job, root, signal, venice([() => new Response('', { status: 503 }), () => { throw new Error('offline'); }, film]).fetcher, 1), 'film.mp4');
  await assert.rejects(collectVideo(job, root, signal, venice([() => Response.json({ error: 'No.', credits_refunded: true }, { status: 422 })]).fetcher, 1), (error: any) => error instanceof VideoFailed && error.refunded);
  await assert.rejects(collectVideo(job, root, signal, venice([() => new Response('broken', { status: 500 })]).fetcher, 1), (error: any) => error instanceof VideoFailed && !error.refunded);
  const busy = venice(Array(12).fill(() => new Response('', { status: 429 }))); await assert.rejects(collectVideo(job, root, signal, busy.fetcher, 1), (error: any) => !(error instanceof VideoFailed));
});

test('neither the command line, Plan nor the helper can make anything', async () => {
  for (const options of [{ interactive: false }, { mode: 'plan' as const }, { parent: 'another-chat' }]) {
    const fake = venice(), { engine, session, offered, results } = await setup([call('generate_image', { prompt: 'x' })], fake);
    await engine.prompt(session.id, 'Draw', options); assert.ok(!offered[0].some(name => name.startsWith('generate_')), JSON.stringify(options)); assert.match(results[0], /not available/); assert.equal(fake.count('image/generate'), 0);
  }
});

test('the page chooses models and options, and is only given files Pip made', async () => {
  const fake = venice(), { store, engine, session, root } = await setup([], fake), app = await createServer({ store, engine, port: 0, root }), base = `http://127.0.0.1:${app.port}/api`;
  const choose = (kind: string, body: object) => fetch(`${base}/media/${kind}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal((await choose('image', { id: 'made-up' })).status, 400);
    const { choice, price } = await (await choose('image', { id: 'fancy', count: 2, size: '2K' })).json() as any; assert.deepEqual([choice.model.id, choice.size, price], ['fancy', '2K', 0.2]);
    assert.equal(((await (await choose('video', { length: '10s' })).json()) as any).choice.length, '10s');
    assert.equal(((await (await fetch(`${base}/config`)).json()) as any).image.model.id, 'fancy');
    await writeFile(join(root, 'film.mp4'), '0123456789'); await writeFile(join(root, 'page.html'), '<script>');
    await store.append(session.id, { type: 'tool', data: { tool: 'generate_video', made: ['film.mp4', 'page.html', '../secret.png'] } });
    const made = (item: number, headers = {}) => fetch(`${base}/sessions/${session.id}/made?event=1&item=${item}`, { headers });
    const whole = await made(0); assert.equal(whole.headers.get('content-type'), 'video/mp4'); assert.equal(await whole.text(), '0123456789');
    const part = await made(0, { range: 'bytes=2-4' }); assert.equal(part.status, 206); assert.equal(part.headers.get('content-range'), 'bytes 2-4/10'); assert.equal(await part.text(), '234');
    assert.equal((await made(0, { range: 'bytes=20-' })).status, 416); assert.equal((await made(1)).status, 404); assert.ok((await made(2)).status >= 400); assert.equal((await made(7)).status, 404);
  } finally { await app.engine.stopAll(); await app.close(); }
});
