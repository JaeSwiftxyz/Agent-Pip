import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const window: any = {}; new Function('window', await readFile(new URL('../public/gallery.js', import.meta.url), 'utf8'))(window);
const { PER_WALL, BOX, wallsFor, layout, strain, wornBy } = window.pipGallery;

test('everything on a wall fits in the picture without touching, however many things there are', () => {
  const things = (count: number) => Array.from({ length: count }, (_, id) => ({ id, picture: { width: 30, height: 30 } })), items = { shelf: things(PER_WALL + 4), scrap: things(40) };
  assert.deepEqual([0, 1, PER_WALL, PER_WALL + 1].map(wallsFor), [1, 1, 1, 2]);
  const walls = [layout(items, 0, false), layout(items, 1, false), layout(items, 0, true)]; assert.deepEqual(walls.map(wall => wall.length), [PER_WALL, 4, 18]); assert.equal(walls[1][0].thing.id, PER_WALL);
  for (const wall of walls) for (const [index, a] of wall.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + 30 <= 432 && a.y + 30 <= 270, `${index}`);
    for (const b of wall.slice(index + 1)) assert.ok(Math.abs(a.x - b.x) >= 30 || Math.abs(a.y - b.y) >= 30, `${index} touches another`);
  }
  for (const { x, y } of walls[0]) assert.ok(y + 30 <= BOX.y || x + 30 <= BOX.x, 'the box hides nothing');
});

const ran = (code: number | string, argv = ['npm', 'run', 'build']) => ({ type: 'tool', data: { tool: 'run_command', args: { argv }, result: `words\nExit code: ${code}` } }), done = { type: 'done' };
test('failures add up until something really works', () => {
  assert.equal(strain([]), 0); assert.equal(strain([ran(1), ran(2), { type: 'error', text: 'Venice returned 500' }]), 3);
  // Looking around does not help, the same command working does.
  assert.equal(strain([ran(1), ran(0, ['ls'])]), 1); assert.equal(strain([ran(1), ran(1), ran(0)]), 0);
  assert.equal(strain([ran(1), ran(1, ['npm', 'test']), { type: 'activity', text: 'passed' }]), 0);
  // So does a reply that ends on something that works, unless he stopped for his budget or an error.
  assert.equal(strain([ran(1), ran(0, ['ls']), done]), 0); assert.equal(strain([ran(1), ran(0, ['ls']), { type: 'done', text: 'budget' }]), 1); assert.equal(strain([ran(0), { type: 'error' }, done]), 1); assert.equal(strain([ran(1), done, done]), 1);
  // Being told no, being stopped, and searches that find nothing are not failures.
  assert.equal(strain([{ type: 'approval', data: { allow: false } }, ran('cancelled'), ran(1, ['grep', 'x']), ran(1, ['/usr/bin/rg', 'x'])]), 0); assert.equal(strain([ran(2, ['grep', 'x'])]), 1);
  // What a hook printed is not the command's own result.
  const hooked = ran(0); hooked.data.result += "\n\nThe user's hook (lint) printed:\nno\nExit code: 1"; assert.equal(strain([hooked]), 0);
  assert.deepEqual([0, 2, 3, 5, 6, 9, 10, 50].map(wornBy), [0, 0, 1, 1, 2, 2, 3, 3]);
});
