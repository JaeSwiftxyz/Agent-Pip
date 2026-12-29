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
  new Function('window', 'Image', await read('webcam.js'))(window, Image);
  let drawn: number[][] = [];
  const ctx = { fillRect() {}, fillText() {}, createRadialGradient: () => ({ addColorStop() {} }), drawImage: (_image: unknown, ...place: number[]) => { drawn.push(place); } };
  const seen: Record<string, Set<string>> = {};
  for (const pose of ['watch', 'work', 'read', 'tea', 'passed', 'failed', 'wave', 'asleep']) for (let t = 0; t < 60_000; t += 16) {
    drawn = []; window.pipWebcam.draw(ctx, t, { pose, since: 0, night: t % 2 === 0 });
    for (const [sx, sy, w, h, , y] of drawn) { assert.ok(sx >= 0 && sy >= 0 && sx + w <= width && sy + h <= height, pose); assert.ok(y >= -3 && Number.isInteger(y), pose); (seen[pose] ??= new Set()).add([sx, sy, y].join()); }
    if (['passed', 'failed', 'wave', 'asleep'].includes(pose)) assert.ok(drawn[1][5] >= 0, pose);
  }
  for (const [pose, places] of Object.entries(seen)) assert.ok(places.size > 2, `${pose} moves`);
});

test('Pip has somewhere to be for everything the engine says he is doing, in both views', async () => {
  const engine = await readFile(new URL('../src/engine.ts', import.meta.url), 'utf8');
  const names = new Set([...engine.matchAll(/(?:activity\(|\? |: |\|\| )'([a-z]+)'/g)].map(([, name]) => name).filter(name => ['tea', 'idle', 'build', 'test', 'run', 'web', 'screen', 'read', 'passed', 'failed'].includes(name)));
  assert.equal(names.size, 10);
  const nodes = new Map<string, any>(), anything: any = new Proxy(function () {}, { get: (_target, key) => key === Symbol.toPrimitive ? () => 0 : anything, set: () => true, apply: () => anything });
  const node = (name: string) => { if (!nodes.has(name)) nodes.set(name, { style: {}, setAttribute() {}, addEventListener() {}, offsetWidth: 100, offsetLeft: 0, offsetTop: 0, width: 720, height: 300, getContext: () => anything }); return nodes.get(name); };
  let next: any, pose = ''; const window: any = { pipWebcam: { draw: (_ctx: unknown, _t: number, state: any) => { pose = state.pose; } } };
  const page = { querySelector: node, querySelectorAll: () => [] };
  new Function('window', 'document', 'Image', 'requestAnimationFrame', 'setInterval', await read('room.js'))(window, page, class {}, (draw: unknown) => { next = draw; }, () => 0);
  for (const view of ['pip', 'both']) {
    window.pipRoom.setView(view);
    for (const name of names) { window.pipRoom.setAction(name); next(performance.now()); assert.notEqual(node('#scene-state').textContent, 'undefined'); if (name !== 'idle') assert.doesNotMatch(node('#scene-state').textContent, /asleep/, name); }
  }
  // At his desk his paws are empty while he works, and he is only pleased or sorry for a moment.
  for (const name of names) if (name !== 'idle') {
    window.pipRoom.setAction(name); const start = performance.now();
    next(start + 1000); assert.equal(pose, ['passed', 'failed'].includes(name) ? name : 'work');
    for (const later of [5_000, 60_000, 600_000]) { next(start + later); assert.equal(pose, 'work', name); }
  }
  // With nothing to do he starts by watching his screen, then has tea, reads or, later on, naps.
  window.pipRoom.setAction('idle'); const start = performance.now(); next(start + 1000); assert.equal(pose, 'watch');
  const early = new Set<string>(), all = new Set<string>();
  for (let t = 0; t < 7_200_000; t += 1000) { next(start + t); all.add(pose); if (t < 89_000) early.add(pose); }
  assert.ok(!early.has('asleep')); assert.deepEqual([...all].sort(), ['asleep', 'read', 'tea', 'watch']);
  window.pipRoom.setAction('tea'); next(performance.now()); assert.equal(pose, 'work'); assert.match(node('#scene-state').textContent, /thinking/);
  // A click makes him look up happily, two clicks make him wave, and afterwards he goes back to what he was doing.
  window.pipRoom.boop(false); next(performance.now()); assert.equal(pose, 'passed'); assert.match(node('#scene-state').textContent, /hello/);
  window.pipRoom.boop(true); next(performance.now()); assert.equal(pose, 'wave');
  next(performance.now() + 10_000); assert.equal(pose, 'work');
  window.pipRoom.setAction('idle'); next(performance.now()); assert.equal(pose, 'watch');
  window.pipRoom.boop(false); next(performance.now()); assert.equal(pose, 'passed');
  next(performance.now() + 10_000); assert.ok(['watch', 'tea', 'read'].includes(pose));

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
