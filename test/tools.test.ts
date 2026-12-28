import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { prepareTool, executePrepared, toolDefinitions } from '../src/tools.ts';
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

test('declares the five first-version tools', () => {
  assert.deepEqual(toolDefinitions.map(t => t.function.name), ['read_file', 'list_files', 'search_text', 'write_file', 'run_command']);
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

test('new files need an existing contained parent', async () => {
  const { root } = await project();
  const prepared = await prepareTool(call('write_file', { path: 'new.txt', content: 'new\n' }), root);
  assert.match(prepared.diff, /\+new/);
  await assert.rejects(prepareTool(call('write_file', { path: 'missing/new.txt', content: 'new' }), root), /parent.*not found/i);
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
