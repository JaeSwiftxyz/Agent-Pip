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
