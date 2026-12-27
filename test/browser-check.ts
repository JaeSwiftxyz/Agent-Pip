import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const root = new URL('../public/', import.meta.url);
const html = await readFile(new URL('index.html', root), 'utf8');
const app = await readFile(new URL('app.js', root), 'utf8');
assert.match(html, /id="provider-status"/);
assert.match(html, /<div class="activity"/);
assert.ok(html.indexOf('class="activity"') < html.indexOf('class="conversation"'));
assert.ok(html.indexOf('class="session-rail"') < html.indexOf('class="workspace"'));
assert.match(app, /#provider-status/);
assert.match(app, /textContent/);
assert.doesNotMatch(app, /innerHTML\s*=/);
assert.match(app, /e\.type === 'approval'/);
assert.match(app, /e\.type === 'permission' && !resolved/);
console.log('Agent Pip browser contract checks passed.');
