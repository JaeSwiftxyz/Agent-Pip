import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadInstructions } from '../src/instructions.ts';

async function setup() {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'agent-pip-rules-')));
  const data = join(base, 'data'), repo = join(base, 'repo'), root = join(repo, 'app');
  process.env.XDG_CONFIG_HOME = join(base, 'config');
  await mkdir(data); await mkdir(root, { recursive: true }); await mkdir(join(base, 'config', 'opencode'), { recursive: true });
  return { base, data, repo, root, texts: async () => (await loadInstructions(root, data)).map(file => file.text) };
}

test('reads personal rules, then the repository from the outside in', async () => {
  const { base, data, repo, root, texts } = await setup();
  assert.deepEqual(await texts(), []);
  await writeFile(join(base, 'AGENTS.md'), 'unrelated'); await writeFile(join(repo, 'AGENTS.md'), 'repo'); await writeFile(join(root, 'AGENTS.md'), 'app');
  assert.deepEqual(await texts(), ['app']);
  await mkdir(join(repo, '.git'));
  await writeFile(join(base, 'config', 'opencode', 'AGENTS.md'), 'opencode');
  assert.deepEqual(await texts(), ['opencode', 'repo', 'app']);
  await writeFile(join(data, 'AGENTS.md'), 'pip');
  assert.deepEqual(await texts(), ['pip', 'repo', 'app']);
});

test('ignores project rules that link outside the repository', async () => {
  const { base, repo, root, texts } = await setup();
  await mkdir(join(repo, '.git')); await writeFile(join(base, 'secret'), 'private'); await writeFile(join(repo, 'RULES.md'), 'shared');
  await symlink(join(base, 'secret'), join(repo, 'AGENTS.md')); await symlink(join(repo, 'RULES.md'), join(root, 'AGENTS.md'));
  assert.deepEqual(await texts(), ['shared']);
});
