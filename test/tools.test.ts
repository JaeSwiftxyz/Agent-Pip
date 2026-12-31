import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { prepareTool, executePrepared, findFiles, runsTests, toolDefinitions } from '../src/tools.ts';
import { createDiff } from '../src/diff.ts';

async function project() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'agent pip tools-')));
  const root = join(base, 'project'); await mkdir(root);
  await writeFile(join(root, 'a file.txt'), 'cosy cat\nhello world\n');
  await mkdir(join(root, 'src')); await writeFile(join(root, 'src', 'code.ts'), 'const cosy = true;\n');
  await writeFile(join(root, 'binary.dat'), Buffer.from([0, 1, 2, 3]));
  await mkdir(join(base, 'project-sibling')); await writeFile(join(base, 'project-sibling', 'secret.txt'), 'secret');
  await symlink(join(root, 'a file.txt'), join(root, 'inside-link'));
  await symlink(join(base, 'project-sibling', 'secret.txt'), join(root, 'outside-link'));
  return { base, root };
}
const call = (name: string, args: unknown) => ({ id: '1', type: 'function' as const, function: { name, arguments: JSON.stringify(args) } });

test('declares the tools', () => {
  assert.deepEqual(toolDefinitions.map(t => t.function.name), ['read_file', 'list_files', 'search_text', 'edit_file', 'write_file', 'run_command', 'read_output', 'check_command', 'stop_command', 'web_search', 'read_page']);
});

test('reads and lists contained files, including spaces and symlinks', async () => {
  const { root } = await project();
  const read = await executePrepared(await prepareTool(call('read_file', { path: 'a file.txt' }), root), new AbortController().signal);
  assert.match(read.content, /cosy cat/);
  const linked = await executePrepared(await prepareTool(call('read_file', { path: 'inside-link' }), root), new AbortController().signal);
  assert.match(linked.content, /hello world/);
  const list = await executePrepared(await prepareTool(call('list_files', { path: '.' }), root), new AbortController().signal);
  assert.match(list.content, /a file.txt/);
  await assert.rejects(prepareTool(call('read_file', { path: 'missing.txt' }), root), /not found/i);
});

test('rejects root-prefix siblings and symlink escapes', async () => {
  const { root } = await project();
  await assert.rejects(prepareTool(call('read_file', { path: '../project-sibling/secret.txt' }), root), /outside the project root/);
  await assert.rejects(prepareTool(call('read_file', { path: 'outside-link' }), root), /outside the project root/);
});

test('searches text recursively and skips binary files', async () => {
  const { root } = await project();
  const result = await executePrepared(await prepareTool(call('search_text', { query: 'cosy' }), root), new AbortController().signal);
  assert.match(result.content, /a file.txt:1:cosy cat/);
  assert.match(result.content, /src\/code.ts:1:const cosy = true;/);
  assert.doesNotMatch(result.content, /binary.dat/);
});

test('write approval captures diff without changing the file early', async () => {
  const { root } = await project();
  const path = join(root, 'a file.txt');
  const prepared = await prepareTool(call('write_file', { path: 'a file.txt', content: 'cosier cat\nhello world\n' }), root);
  assert.equal(prepared.approval, 'write');
  assert.match(prepared.diff, /-cosy cat/);
  assert.match(prepared.diff, /\+cosier cat/);
  assert.equal(await readFile(path, 'utf8'), 'cosy cat\nhello world\n');
  const result = await executePrepared(prepared, new AbortController().signal);
  assert.equal(result.activity, 'build');
  assert.equal(await readFile(path, 'utf8'), 'cosier cat\nhello world\n');
});

test('new files may make folders, but only inside the project', async () => {
  const { root } = await project();
  const prepared = await prepareTool(call('write_file', { path: 'new.txt', content: 'new\n' }), root);
  assert.match(prepared.diff, /\+new/);
  await executePrepared(await prepareTool(call('write_file', { path: 'missing/new.txt', content: 'new' }), root), new AbortController().signal);
  assert.equal(await readFile(join(root, 'missing', 'new.txt'), 'utf8'), 'new');
  await assert.rejects(prepareTool(call('write_file', { path: '../project-sibling/new.txt', content: 'new' }), root), /outside the project root/);
});

test('commands use argv, root cwd, timeouts and scrubbed secrets', async () => {
  const { root } = await project();
  process.env.VENICE_API_KEY = 'not-for-child';
  const result = await executePrepared(await prepareTool(call('run_command', { argv: [process.execPath, '-e', 'console.log(process.cwd()); console.log(process.env.VENICE_API_KEY || "scrubbed")'] }), root), new AbortController().signal);
  assert.equal(result.activity, 'test');
  assert.match(result.content, /scrubbed/);
  assert.doesNotMatch(result.content, /not-for-child/);
  assert.match(result.content, /project/);
  const slow = await executePrepared(await prepareTool(call('run_command', { argv: [process.execPath, '-e', 'setTimeout(()=>{},5000)'], timeoutMs: 30 }), root), new AbortController().signal);
  assert.match(slow.content, /timed out/);
});

test('bad arguments and unknown tools become model-readable errors', async () => {
  const { root } = await project();
  const unknown = await prepareTool(call('dance', {}), root);
  assert.match((await executePrepared(unknown, new AbortController().signal)).content, /Unknown tool/);
  await assert.rejects(prepareTool({ id: '1', type: 'function', function: { name: 'read_file', arguments: '{bad' } }, root), /arguments/);
});

test('preserves executable mode and refuses stale approval writes', async () => {
  const { root } = await project();
  const path = join(root, 'script.sh');
  await writeFile(path, 'echo before\n', { mode: 0o755 });
  const prepared = await prepareTool(call('write_file', { path: 'script.sh', content: 'echo after\n' }), root);
  await writeFile(path, 'echo user edit\n');
  await assert.rejects(executePrepared(prepared, new AbortController().signal), /changed/i);
  assert.equal(await readFile(path, 'utf8'), 'echo user edit\n');
  const second = await prepareTool(call('write_file', { path: 'script.sh', content: 'echo final\n' }), root);
  await executePrepared(second, new AbortController().signal);
  const { stat } = await import('node:fs/promises');
  assert.equal((await stat(path)).mode & 0o777, 0o755);
});

test('command timeout and cancellation terminate a stubborn process group promptly', async () => {
  const { root } = await project();
  const started = Date.now();
  const result = await executePrepared(await prepareTool(call('run_command', { argv: ['/bin/sh', '-c', 'trap "" TERM; (sleep 10) & wait'], timeoutMs: 100 }), root), new AbortController().signal);
  assert.match(result.content, /timed out/);
  assert.ok(Date.now() - started < 2000);
  const controller = new AbortController();
  const running = executePrepared(await prepareTool(call('run_command', { argv: ['/bin/sh', '-c', 'trap "" TERM; sleep 10'] }), root), controller.signal);
  setTimeout(() => controller.abort(), 80);
  assert.match((await running).content, /cancelled/);
});

test('createDiff identifies added and removed lines', () => {
  const diff = createDiff('a.txt', 'one\ntwo\n', 'one\nthree\n');
  assert.match(diff, /--- a\/a.txt/); assert.match(diff, /\+\+\+ b\/a.txt/);
  assert.match(diff, /-two/); assert.match(diff, /\+three/);
});

test('createDiff shows changed lines with nearby context, not the whole file', () => {
  const before = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`);
  const after = before.with(9, 'ten').with(29, 'thirty');
  const diff = createDiff('a.txt', before.join('\n'), after.join('\n')).split('\n');
  assert.ok(diff.includes('@@ line 7 @@')); assert.ok(diff.includes('@@ line 27 @@'));
  assert.ok(diff.includes(' line 7')); assert.ok(diff.includes(' line 13'));
  assert.ok(!diff.includes(' line 6')); assert.ok(!diff.includes(' line 20'));
  assert.ok(diff.includes('-line 10')); assert.ok(diff.includes('+thirty'));
});

test('edit_file changes one exact passage and refuses missing, repeated or stale ones', async () => {
  const { root } = await project();
  const path = join(root, 'menu.txt'); await writeFile(path, 'tea: 1\ncake: 2\ntea: 3\n');
  const edit = (old_text: string, new_text: string) => prepareTool(call('edit_file', { path: 'menu.txt', old_text, new_text }), root);
  const prepared = await edit('cake: 2', "cake: $& $'");
  assert.equal(prepared.approval, 'write'); assert.match(prepared.diff, /-cake: 2/);
  await executePrepared(prepared, new AbortController().signal);
  assert.equal(await readFile(path, 'utf8'), "tea: 1\ncake: $& $'\ntea: 3\n");
  await assert.rejects(edit('coffee', 'x'), /not found/i);
  await assert.rejects(edit('tea', 'x'), /more than once/);
  await assert.rejects(edit('', 'x'), /old_text/);
  await assert.rejects(prepareTool(call('edit_file', { path: 'missing.txt', old_text: 'a', new_text: 'b' }), root), /not found/i);
  const stale = await edit('tea: 3', 'tea: 4'); await writeFile(path, 'changed\n');
  await assert.rejects(executePrepared(stale, new AbortController().signal), /changed/i);
});

test('says when a long file was cut short', async () => {
  const { root } = await project();
  await writeFile(join(root, 'long.txt'), 'z'.repeat(150_000));
  const { content } = await executePrepared(await prepareTool(call('read_file', { path: 'long.txt' }), root), new AbortController().signal);
  assert.match(content, /first 100,000 of 150,000 characters/);
});

test('createDiff copes with small edits and full rewrites of very long files', () => {
  const lines = Array.from({ length: 60_000 }, (_, i) => `line ${i + 1}`);
  const small = createDiff('a.txt', lines.join('\n'), lines.with(49_999, 'changed').join('\n'));
  assert.match(small, /@@ line 49997 @@/); assert.match(small, /-line 50000\n\+changed/);
  const rewrite = createDiff('a.txt', lines.join('\n'), lines.map(line => `new ${line}`).join('\n'));
  assert.match(rewrite, /-line 60000\n\+new line 1\n/);
});

test('refuses to edit text that is not UTF-8 rather than damaging it', async () => {
  const { root } = await project();
  await writeFile(join(root, 'latin.txt'), Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]));
  await assert.rejects(prepareTool(call('edit_file', { path: 'latin.txt', old_text: 'caf', new_text: 'tea' }), root), /UTF-8/);
});

test('recognises commands that run tests', () => {
  for (const command of ['npm test', 'npm run test:unit', 'node --test', 'cargo test', 'python3 -m pytest -q', 'npx vitest run', '/usr/local/bin/pytest']) assert.equal(runsTests(command.split(' ')), true, command);
  for (const command of ['ls test', 'cat test/a.ts', 'npm install jest', 'npm run build', 'git commit -m test', 'node scripts/test.js']) assert.equal(runsTests(command.split(' ')), false, command);
});

test('finds files by name first, without git internals, dependencies or links', async () => {
  const { root } = await project();
  await mkdir(join(root, 'node_modules')); await writeFile(join(root, 'node_modules', 'code.js'), ''); await mkdir(join(root, 'code')); await writeFile(join(root, 'code', 'z.ts'), '');
  assert.deepEqual(await findFiles(root, 'CODE'), ['code/', 'src/code.ts', 'code/z.ts']);
  assert.deepEqual(await findFiles(root, 'link'), []); assert.ok((await findFiles(root, '')).includes('a file.txt'));
});

test('a new file gets the folders it needs', async () => {
  const { root } = await project();
  const prepared = await prepareTool(call('write_file', { path: 'fresh/place/note.txt', content: 'hi' }), root);
  await executePrepared(prepared, new AbortController().signal);
  assert.equal(await readFile(join(root, 'fresh', 'place', 'note.txt'), 'utf8'), 'hi');
  const blocked = await prepareTool(call('write_file', { path: 'a file.txt/inside.txt', content: 'no' }), root).catch(e => e);
  assert.ok(blocked instanceof Error);
});
