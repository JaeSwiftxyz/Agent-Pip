import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const read = (name: string) => readFile(new URL(`../public/${name}`, import.meta.url), 'utf8');

test('every element the page scripts look up exists in the markup', async () => {
  const html = await read('index.html');
  for (const script of ['app.js', 'room.js']) {
    for (const [, id] of (await read(script)).matchAll(/\$\('#([\w-]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), `${script} looks up #${id}`);
  }
});

test('model and file text is never inserted as HTML', async () => {
  for (const script of ['app.js', 'markdown.js']) assert.doesNotMatch(await read(script), /innerHTML|insertAdjacentHTML/);
});

test('the page avoids browser prompts, which desktop windows do not support', async () => {
  assert.doesNotMatch(await read('app.js'), /[^.\w](prompt|alert|confirm)\(/);
});

test('the webcam view draws every pose from inside its picture, with nothing cut off above the bottom edge', async () => {
  const png = await readFile(new URL('../public/webcam.png', import.meta.url)), [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  const window: any = {}, Image = class { complete = true; naturalWidth = width; src = ''; };
  new Function('window', await read('seasons.js'))(window); new Function('window', 'Image', await read('webcam.js'))(window, Image);
  let drawn: number[][] = [];
  const ctx = { save() {}, restore() {}, translate() {}, beginPath() {}, rect() {}, clip() {}, fillRect() {}, fillText() {}, createRadialGradient: () => ({ addColorStop() {} }), drawImage: (_image: unknown, ...place: number[]) => { drawn.push(place); } };
  const seen: Record<string, Set<string>> = {};
  for (const pose of ['watch', 'work', 'read', 'tea', 'passed', 'failed', 'wave', 'asleep']) for (let t = 0; t < 60_000; t += 16) {
    drawn = []; window.pipWebcam.draw(ctx, t, { pose, since: 0, night: t % 2 === 0 });
    for (const [sx, sy, w, h, , y] of drawn) { assert.ok(sx >= 0 && sy >= 0 && sx + w <= width && sy + h <= height, pose); assert.ok(y >= -3 && Number.isInteger(y), pose); (seen[pose] ??= new Set()).add([sx, sy, y].join()); }
    if (['passed', 'failed', 'wave', 'asleep'].includes(pose)) assert.ok(drawn[1][5] >= 0, pose);
  }
  for (const [pose, places] of Object.entries(seen)) assert.ok(places.size > 2, `${pose} moves`);
});

/** Runs room.js on a stand-in page. `seen.pose` is what the webcam was last asked to draw. */
async function room(storage = new Map<string, string>()) {
  const nodes = new Map<string, any>(), anything: any = new Proxy(function () {}, { get: (_target, key) => key === Symbol.toPrimitive ? () => 0 : anything, set: () => true, apply: () => anything });
  const node = (name: string) => { if (!nodes.has(name)) nodes.set(name, { style: {}, setAttribute() {}, addEventListener(name: string, run: () => void) { this[`on${name}`] = run; }, replaceChildren(...children: any[]) { this.children = children; }, contains: () => false, dataset: {}, parentElement: { classList: { toggle() {} } }, offsetWidth: 100, offsetLeft: 0, offsetTop: 0, width: 720, height: 300, getContext: () => anything }); return nodes.get(name); };
  let next: any; const seen: any = { pose: '' }, timers: (() => void)[] = [], window: any = { pipWebcam: { SCENE: { width: 432, height: 270 }, pipAt: () => ({ x: 88, y: 110 }), tagName: (name: string) => name.toUpperCase(), draw: (_ctx: unknown, _t: number, state: any) => { seen.pose = state.pose; seen.squeak = state.squeak; seen.worn = state.worn; seen.mending = state.mending; }, MEND: { shake: 900, done: 1900 } } };
  new Function('window', await read('seasons.js'))(window); new Function('window', await read('gallery.js'))(window); window.pipGallery.draw = (_ctx: unknown, _t: number, state: any) => { seen.wall = state.wall; };
  const page = { querySelector: node, querySelectorAll: () => [], createElement: (name: string) => node(`${name} ${nodes.size}`) }, session = { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) };
  new Function('window', 'document', 'Image', 'requestAnimationFrame', 'setInterval', 'setTimeout', 'sessionStorage', await read('room.js'))(window, page, class {}, (draw: unknown) => { next = draw; }, () => 0, (then: () => void) => timers.push(then), session);
  return { window, node, seen, timers, storage, frame: (t: number) => next(t) };
}

test('Squeak joins Pip on the webcam while he helps, waking him if needed, and leaves afterwards', async () => {
  const { window, node, frame, seen, timers } = await room(), helper = { model: 'DeepSeek', doing: 'run', asking: false };
  window.pipRoom.setAction('idle'); window.pipRoom.setHelper(helper);
  for (let t = 0; t < 20_000; t += 16) { frame(performance.now() + t); timers.splice(0).forEach(run => run()); }
  assert.equal(node('#scene-name').textContent, 'Pip’s webcam'); assert.equal(node('#room').width, 432);
  frame(performance.now() + 1000); assert.equal(seen.squeak.tag, 'DEEPSEEK'); assert.equal(seen.squeak.pose, 'work'); assert.equal(seen.squeak.rise, 1);
  window.pipRoom.setHelper({ ...helper, asking: true }); frame(performance.now() + 1000); assert.equal(seen.squeak.pose, 'wave'); assert.equal(seen.squeak.rise, 1);
  window.pipRoom.setHelper(null); frame(performance.now() + 200); assert.ok(seen.squeak.rise < 1); frame(performance.now() + 1000); assert.equal(seen.squeak, null); assert.equal(node('#room').width, 432);
});

test('Pip has somewhere to be for everything the engine says he is doing, in both views', async () => {
  const engine = await readFile(new URL('../src/engine.ts', import.meta.url), 'utf8');
  const names = new Set([...engine.matchAll(/(?:activity\(|\? |: |\|\| )'([a-z]+)'/g)].map(([, name]) => name).filter(name => ['tea', 'idle', 'build', 'test', 'run', 'web', 'screen', 'read', 'passed', 'failed'].includes(name)));
  assert.equal(names.size, 10);
  const { window, node, frame, seen } = await room();
  for (const view of ['pip', 'both']) {
    window.pipRoom.setView(view);
    for (const name of names) { window.pipRoom.setAction(name); frame(performance.now()); assert.notEqual(node('#scene-state').textContent, 'undefined'); if (name !== 'idle') assert.doesNotMatch(node('#scene-state').textContent, /asleep/, name); }
  }
  // At his desk his paws are empty while he works, and he is only pleased or sorry for a moment.
  for (const name of names) if (name !== 'idle') {
    window.pipRoom.setAction(name); const start = performance.now();
    frame(start + 1000); assert.equal(seen.pose, ['passed', 'failed'].includes(name) ? name : 'work');
    for (const later of [5_000, 60_000, 600_000]) { frame(start + later); assert.equal(seen.pose, 'work', name); }
  }
  // With nothing to do he starts by watching his screen, then has tea, reads or, later on, naps.
  window.pipRoom.setAction('idle'); const start = performance.now(); frame(start + 1000); assert.equal(seen.pose, 'watch');
  const early = new Set<string>(), all = new Set<string>();
  for (let t = 0; t < 7_200_000; t += 1000) { frame(start + t); all.add(seen.pose); if (t < 89_000) early.add(seen.pose); }
  assert.ok(!early.has('asleep')); assert.deepEqual([...all].sort(), ['asleep', 'read', 'tea', 'watch']);
  window.pipRoom.setAction('tea'); frame(performance.now()); assert.equal(seen.pose, 'work'); assert.match(node('#scene-state').textContent, /thinking/);
  // A click makes him look up happily, two clicks make him wave, and afterwards he goes back to what he was doing.
  window.pipRoom.boop(false); frame(performance.now()); assert.equal(seen.pose, 'passed'); assert.match(node('#scene-state').textContent, /hello/);
  window.pipRoom.boop(true); frame(performance.now()); assert.equal(seen.pose, 'wave');
  frame(performance.now() + 10_000); assert.equal(seen.pose, 'work');
  window.pipRoom.setAction('idle'); frame(performance.now()); assert.equal(seen.pose, 'watch');
  window.pipRoom.boop(false); frame(performance.now()); assert.equal(seen.pose, 'passed');
  frame(performance.now() + 10_000); assert.ok(['watch', 'tea', 'read'].includes(seen.pose));
});

test('on your own computer Pip sleeps until there is work, walks to his computer, and stays on his webcam', async () => {
  const walk = (frame: (t: number) => void) => { for (let t = 0; t < 10_000; t += 40) frame(t); };
  const { window, node, frame, timers, storage } = await room(), label = () => node('#scene-name').textContent;
  window.pipRoom.setAction('idle'); frame(0);
  assert.match(node('#scene-state').textContent, /asleep on the rug/); assert.equal(node('#room').width, 720);
  window.pipRoom.setAction('tea'); assert.equal(node('#speech').textContent, 'On my way…'); assert.equal(timers.length, 0);
  // Finishing before he gets there does not send him back to bed.
  window.pipRoom.setAction('idle'); walk(frame);
  assert.equal(node('#room').width, 720); assert.equal(timers.length, 1); timers[0]();
  assert.equal(label(), 'Pip’s webcam'); assert.equal(node('#room').width, 432);
  for (const name of ['build', 'idle']) { window.pipRoom.setAction(name); walk(frame); assert.equal(label(), 'Pip’s webcam'); }
  // A reload keeps him there; opening the app again starts with an empty storage.
  const reloaded = await room(storage); reloaded.window.pipRoom.setAction('idle'); assert.equal(reloaded.node('#scene-name').textContent, 'Pip’s webcam');
  // With animations off he cannot walk, so the picture changes at once.
  const still = await room(); still.window.pipRoom.setAnimations(false); still.window.pipRoom.setAction('tea'); assert.equal(still.node('#scene-name').textContent, 'Pip’s webcam');
  // On his own PC he sleeps in the Pip view too, but once he has been at his computer no view sends him back.
  const own = await room(), width = () => own.node('#room').width, views = () => ['desktop', 'pip', 'both', 'pip'].map(view => { own.window.pipRoom.setView(view); return width(); });
  own.window.pipRoom.setView('pip'); own.window.pipRoom.setAction('idle'); assert.equal(width(), 720);
  own.window.pipRoom.setAction('tea'); walk(own.frame); own.timers[0](); assert.equal(width(), 432);
  own.window.pipRoom.setAction('idle'); assert.deepEqual(views(), [432, 432, 432, 432]);
  const beside = await room(); beside.window.pipRoom.setView('both'); beside.window.pipRoom.setView('pip'); assert.equal(beside.node('#room').width, 432);
});

test('the arrows slide from his webcam along the walls, a question brings him back, and things can be opened', async () => {
  const { window, node, frame, seen } = await room(), picture = { width: 20, height: 20 }, things = (count: number, name: string) => Array.from({ length: count }, (_, i) => ({ id: `${name}${i}`, name, says: 'We made it.', picture }));
  const settle = () => { frame(performance.now() + 2000); seen.wall = undefined; frame(performance.now() + 2000); }, opened: string[] = []; window.pipRoom.onProject = (thing: any) => opened.push(thing.id);
  window.pipRoom.setAction('idle'); assert.equal(node('#room').width, 720); window.pipRoom.setRoom({ jar: null, things: [], offer: null, gallery: { shelf: things(25, 'Loaf'), scrap: things(2, 'Flop') } });
  assert.equal(node('#wall-back').hidden, true); assert.equal(node('#wall-next').hidden, false);
  node('#wall-next').onclick(); settle(); assert.equal(seen.wall, 0); assert.equal(node('#scene-name').textContent, 'Pip’s gallery'); assert.equal(node('#gallery').children.length, 22);
  node('#gallery').children[0].onpointerenter(); assert.equal(node('#gallery-says').textContent, 'Loaf. We made it.'); node('#gallery').children[0].onclick(); assert.deepEqual(opened, ['Loaf0']);
  node('#gallery').children.at(-1).onclick(); settle(); assert.equal(node('#gallery').children.length, 3); assert.match(node('#gallery-says').textContent, /got away/);
  node('#wall-next').onclick(); settle(); assert.equal(seen.wall, 1); assert.equal(node('#gallery').children.length, 5); assert.equal(node('#wall-next').hidden, true);
  window.pipRoom.setRoom({ jar: null, things: [], offer: null, gallery: { shelf: things(3, 'Loaf'), scrap: [] } }); settle(); assert.equal(seen.wall, 0);
  window.pipRoom.setAsking(true); settle(); assert.equal(seen.wall, undefined); assert.equal(node('#gallery').hidden, true); assert.equal(node('#scene-name').textContent, 'Pip’s webcam');
});

test('failures wear Pip out, success mends him, and opening another chat does neither for show', async () => {
  const { window, node, frame, seen } = await room(), { setStrain } = window.pipRoom; window.pipRoom.setView('both');
  const now = () => { frame(performance.now()); return [seen.worn, Boolean(seen.mending)]; };
  setStrain(2, true); assert.deepEqual(now(), [0, false]); setStrain(3); assert.deepEqual(now(), [1, false]); setStrain(10); assert.deepEqual(now(), [3, false]);
  setStrain(0); assert.deepEqual(now(), [0, true]); assert.match(node('#speech').textContent, /Brrr/); frame(performance.now() + 1000); assert.match(node('#speech').textContent, /good as new/i); frame(performance.now() + 9000); assert.deepEqual(now(), [0, false]);
  setStrain(8, true); setStrain(0, true); assert.deepEqual(now(), [0, false]);
});

test('streamed text eases towards its target and never jumps past or behind backwards', async () => {
  const window: any = {};
  new Function('window', await read('stream.js'))(window);
  const { advance } = window.pipStream;
  let shown = 0; const steps: number[] = [];
  for (let frame = 0; frame < 200 && shown < 400; frame++) { const next = advance(shown, 400, 16); assert.ok(next >= shown && next <= 400); steps.push(next - shown); shown = next; }
  assert.equal(shown, 400); assert.ok(steps[0] < steps.at(-2)! || steps.length > 3, 'eases in');
  assert.ok(advance(100, 50, 16) <= 50); assert.equal(advance(10, 0, 16), 0); assert.equal(advance(10, Number.NaN, 16), 0);
});

test('the focus tab strip is hidden again in normal view', async () => {
  const styles = await read('styles.css');
  const normal = styles.match(/(?:^|\})\s*\.rail-tabs\{([^}]*)\}/)?.[1] || '';
  assert.match(normal, /display\s*:\s*none/);
});

test('choosing Pip hides what is beside him and leaves room for the workshop until he is at his computer', async () => {
  const styles = await read('styles.css'), shown = styles.indexOf('.panes #screen{display:block'), hidden = styles.indexOf('.panes [data-view=pip] #screen{display:none}');
  assert.ok(shown >= 0 && hidden > shown); assert.match(styles, /\.panes \[data-view=pip\] \.room-wrap:not\(\.webcam\)\{[^}]*aspect-ratio:12\/5/);
});

test('the drag lines resize the picture, the chat and the two panes within bounds', async () => {
  const window: any = {}; new Function('window', await read('layout.js'))(window);
  const { dragStage, dragShare, paneHeights, clamp } = window.pipLayout;
  assert.equal(dragStage(300, 40, { min: 100, max: 400 }), 340); assert.equal(dragStage(300, 500, { min: 100, max: 400 }), 400); assert.equal(dragStage(300, -500, { min: 100, max: 400 }), 100);
  assert.ok(dragShare(0.5, -40, 300) > 0.5, 'dragging left makes his screen larger'); assert.ok(dragShare(0.5, 40, 300) < 0.5);
  assert.equal(dragShare(0.5, -9999, 300), 0.7); assert.equal(dragShare(0.5, 9999, 300), 0.3); assert.equal(dragShare(0.5, 0, 0), 0.5);
  for (const share of [0.3, 0.5, 0.7]) { const { web, desk } = paneHeights(share); assert.ok(Math.abs(web + desk - 2) < 1e-9); assert.ok(desk > 0 && web > 0); }
  assert.equal(clamp(5, 1, 3), 3);
  const html = await read('index.html'), app = await read('app.js');
  assert.match(html, /id="split-stage"[^>]*role="separator"/); assert.match(html, /id="split-panes"[^>]*role="separator"/);
  assert.ok(app.includes("dragSeparator($('#split-stage')") && app.includes("dragSeparator($('#split-panes')"));
});

test('a dragged line stays under the mouse, however many moves the drag is made of', async () => {
  const app = await read('app.js'), source = app.slice(app.indexOf('  function dragSeparator('), app.indexOf('  const currentStage ='));
  const listeners: Record<string, Function> = {}, handle = { addEventListener: (name: string, then: Function) => { listeners[name] = then; }, removeEventListener() {}, setPointerCapture() {}, releasePointerCapture() {}, focus() {}, classList: { add() {}, remove() {} } };
  let size = 300; new Function(`${source}; return dragSeparator`)()(handle, () => size, (start: number, _dx: number, dy: number) => { size = start + dy; });
  const at = (clientY: number) => ({ clientX: 0, clientY, button: 0, pointerType: 'mouse', pointerId: 1, preventDefault() {} });
  listeners.pointerdown(at(500)); for (let y = 501; y <= 560; y++) { listeners.pointermove(at(y)); assert.equal(size, 300 + y - 500); }
  listeners.pointerup(at(560)); listeners.pointerdown(at(560)); listeners.pointermove(at(550)); assert.equal(size, 350);
});

test('a window closes when its background is clicked, and not when a press began or ended inside', async () => {
  const app = await read('app.js'), source = app.slice(app.indexOf('  function closeOutside('), app.indexOf('  closeOutside(document);')), on: Record<string, Function> = {};
  let closed = 0; const dialog = { tagName: 'DIALOG', getBoundingClientRect: () => ({ left: 100, right: 200, top: 100, bottom: 200 }), close: () => { closed++; } };
  new Function('page', `${source}; closeOutside(page);`)({ addEventListener: (name: string, run: Function) => { on[name] = run; } });
  const click = (from: number, to: number, target: object = dialog) => { on.pointerdown({ target, clientX: from, clientY: 150 }); on.click({ target, clientX: to, clientY: 150 }); };
  click(150, 150); click(150, 50); click(50, 150); click(50, 50, { tagName: 'BUTTON' }); assert.equal(closed, 0);
  click(50, 50); assert.equal(closed, 1); on.click({ target: dialog, clientX: 50, clientY: 150 }); assert.equal(closed, 1);
});

test('asks for every kind of approval, with buttons to answer', async () => {
  const app = await read('app.js'), cut = (from: string, to: string) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)));
  const element = (tag: string, _name = '', text = '') => { const node: any = { tag, text, children: [], append(...more: any[]) { node.children.push(...more); }, addEventListener() {} }; return node; };
  const words = (node: any): string => [node.text, ...node.children.map(words)].join(' ');
  const source = `${cut('  const cents =', '\n')}\n${cut('  const madeDetails =', '\n')}\n${cut('  function approvalView(', '\n  }\n')}\n  }\n return approvalView`;
  const view = new Function('element', 'diffView', 'commandText', 'folderName', 'current', source)(element, () => element('pre', '', 'diff'), (argv: string[]) => argv.join(' '), () => 'project', { root: '/project' });
  const made = { prompt: 'A cat', path: 'images/cat', model: 'Turbo', private: true, price: 0.01 };
  const kinds: [string, object, RegExp, number][] = [['write', { args: { path: 'a' }, diff: '' }, /file edit/, 3], ['command', { args: { argv: ['npm', 'test'] } }, /command\?.*npm test/, 3], ['page', { args: { url: 'https://a.example' } }, /a\.example/, 2],
    ['mcp', { args: { x: 1 }, mcp: { tool: 'add', server: 'notes' } }, /using add from notes/, 3], ['image', { args: { ...made, count: 2 } }, /2 images for about \$0\.01/, 3], ['video', { args: made }, /a video for about/, 2]];
  for (const [kind, data, says, buttons] of kinds) { const box = view({ data: { id: 'x', kind, ...data } }); assert.match(words(box), says, kind); assert.equal(box.children.at(-1).children.length, buttons, kind); }
});

test('says what Pip is doing at every moment of a reply', async () => {
  const app = await read('app.js'), source = app.slice(app.indexOf('  const lastStep ='), app.indexOf("  const liveView ="));
  const say = (events: object[], live: object = {}) => new Function('live', 'commandText', 'toolName', `${source}; return statusText`)(live, (argv: string[]) => argv.join(' '), (name: string) => name)({ events });
  const createdAt = new Date().toISOString(), asked = (kind: string, more: object) => [{ type: 'permission', data: { id: 'x', kind, ...more } }, { type: 'approval', createdAt, data: { id: 'x', allow: true } }];
  assert.match(say([]), /^Waiting for Venice/); assert.match(say([{ type: 'message', data: { role: 'user' } }], { reasoning: 'Hm' }), /^Thinking/); assert.match(say([{ type: 'tool', data: {} }], { text: 'Hi' }), /^Writing/);
  assert.match(say([{ type: 'approval', createdAt, data: { id: 'x', allow: false } }]), /^Waiting for Venice/); assert.equal(say(asked('write', { args: {} }).slice(0, 1)), 'Waiting for your answer');
  assert.match(say(asked('command', { args: { argv: ['npm', 'test'] } })), /^Running npm test/); assert.match(say(asked('image', { args: { count: 2 } })), /^Making the images/); assert.match(say(asked('mcp', { args: {}, mcp: { tool: 'add', server: 'notes' } })), /^Using add from notes/);
});

test('the version button says how Pip stands, and always answers a click', async () => {
  const app = await read('app.js'), source = app.slice(app.indexOf('  async function checkForUpdate('), app.indexOf("  $('#version').addEventListener"));
  const check = async (answer: object | null, asked: boolean, { dismissed = null as string | null, open = false } = {}) => {
    const nodes: Record<string, any> = {}, shown: string[] = [], told: string[] = [], $ = (name: string) => nodes[name] ||= {};
    await new Function('$', 'api', 'config', 'showUpdate', 'window', 'document', 'report', `let availableUpdate, updateDismissed = ${JSON.stringify(dismissed)}; ${source}; return checkForUpdate(${asked})`)($, async () => { if (!answer) throw new Error('offline'); return answer; }, {}, (update: any) => shown.push(update.version), { pipRoom: { toast: (text: string) => told.push(text) } }, { querySelector: () => open || null }, (error: Error) => told.push(error.message));
    assert.equal(nodes['#version'].disabled, false); return [nodes['#version-state'].textContent, shown.length, told.length];
  };
  const none = { current: '1.0.0', update: null }, newer = { current: '1.0.0', update: { version: '1.1.0' } };
  assert.deepEqual(await check(none, false), ['Up to date', 0, 0]); assert.deepEqual(await check(none, true), ['Up to date', 0, 1]);
  assert.deepEqual(await check(newer, false), ['1.1.0 available', 1, 0]); assert.deepEqual(await check(newer, false, { open: true }), ['1.1.0 available', 0, 0]);
  assert.deepEqual(await check(newer, false, { dismissed: '1.1.0' }), ['1.1.0 available', 0, 0]); assert.deepEqual(await check(newer, true, { dismissed: '1.1.0' }), ['1.1.0 available', 1, 0]);
  for (const failed of [{ ...none, unavailable: true }, null]) { assert.deepEqual(await check(failed, false), ['Couldn’t check', 0, 0]); assert.deepEqual(await check(failed, true), ['Couldn’t check', 0, 1]); }
});
