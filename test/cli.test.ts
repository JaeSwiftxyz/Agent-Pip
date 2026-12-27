import assert from 'node:assert/strict';
import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runCli } from '../src/cli.ts';

test('prints help without creating a session', async () => {
  let stdout = '', stderr = '';
  const code = await runCli(['--help'], { stdout: s => stdout += s, stderr: s => stderr += s });
  assert.equal(code, 0); assert.match(stdout, /agent-pip run/); assert.equal(stderr, '');
});

test('requires a prompt and rejects unknown options', async () => {
  assert.equal(await runCli([], { stdout: () => {}, stderr: () => {} }), 1);
  assert.equal(await runCli(['--unknown', 'hello'], { stdout: () => {}, stderr: () => {} }), 1);
});

test('uses current directory, prints replies to stdout and events to stderr', async () => {
  const root = await mkdtemp(join(tmpdir(), 'agent-pip-cli-'));
  process.env.AGENT_PIP_DATA_DIR = await mkdtemp(join(tmpdir(), 'agent-pip-cli-data-'));
  let stdout = '', stderr = '', givenRoot = '';
  const fake = {
    prompt: async (store: any, id: string, _text: string, options: object) => { givenRoot = (await store.get(id)).root; assert.deepEqual(options, { approveWrites: false, approveCommands: false, interactive: false }); },
    stop: async () => {},
  };
  const code = await runCli(['hello'], { cwd: root, stdout: s => stdout += s, stderr: s => { stderr += s; console.error(s.trim()); }, engineFactory: (store) => ({ prompt: fake.prompt.bind(null, store) }) });
  assert.equal(code, 0); assert.equal(givenRoot, await realpath(root));
  assert.match(stderr, /Workshop:/);
});
