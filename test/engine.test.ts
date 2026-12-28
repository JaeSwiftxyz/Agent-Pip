import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AgentEngine } from '../src/engine.ts';
import { SessionStore } from '../src/store.ts';

const call = (name: string, args: object) => ({ id: `call-${name}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } });
async function setup(transport: any) {
  const data = await mkdtemp(join(tmpdir(), 'agent-pip-engine-'));
  process.env.AGENT_PIP_DATA_DIR = join(data, 'data');
  const root = join(data, 'project'); const { mkdir } = await import('node:fs/promises'); await mkdir(root);
  await writeFile(join(root, 'note.txt'), 'before\n');
  const store = new SessionStore(join(data, 'data'));
  const session = await store.create(root);
  return { store, session, engine: new AgentEngine(store, transport), root };
}
async function waitFor(check: () => boolean) {
  for (let i = 0; i < 100; i++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
  throw new Error('Timed out waiting for agent state.');
}

test('runs a tool only after approval and returns its result to the model', async () => {
  let turn = 0;
  const transport = async (messages: any[], _tools: unknown, _signal: AbortSignal, emit: Function) => {
    turn++;
    if (turn === 1) return { content: '', tool_calls: [call('write_file', { path: 'note.txt', content: 'after\n' })] };
    assert.equal(messages.at(-1).role, 'tool'); assert.match(messages.at(-1).content, /Wrote note.txt/);
    emit({ type: 'text', text: 'All cosy.' }); return { content: 'All cosy.' };
  };
  const { store, session, engine, root } = await setup(transport);
  const running = engine.prompt(session.id, 'Change the note');
  await waitFor(() => engine.pendingApprovals(session.id).length === 1);
  assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'before\n');
  const pending = engine.pendingApprovals(session.id);
  assert.equal(pending.length, 1); assert.equal(pending[0].kind, 'write');
  await engine.respond(pending[0].id, true);
  await running;
  const saved = await store.get(session.id);
  assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'after\n');
  assert.equal(saved.messages.at(-1).content, 'All cosy.');
  assert.ok(saved.events.some(e => e.type === 'permission'));
  assert.match(saved.events.find(e => e.type === 'tool').data.diff, /-before\n\+after/);
  assert.ok(saved.events.some(e => e.type === 'activity' && e.text === 'build'));
  assert.ok(saved.events.some(e => e.type === 'activity' && e.text === 'idle'));
});

test('denied writes do not touch the file', async () => {
  let turn = 0;
  const transport = async () => ++turn === 1 ? { content: '', tool_calls: [call('write_file', { path: 'note.txt', content: 'never\n' })] } : { content: 'Stopped.' };
  const { store, session, engine, root } = await setup(transport);
  const running = engine.prompt(session.id, 'Try a change');
  await waitFor(() => engine.pendingApprovals(session.id).length === 1);
  await engine.respond(engine.pendingApprovals(session.id)[0].id, false);
  await running;
  assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'before\n');
  assert.match((await store.get(session.id)).messages.find(m => m.role === 'tool').content, /denied/i);
});

test('stop during streaming preserves partial text and stops later work', async () => {
  let emitted = false;
  const transport = async (_m: unknown, _t: unknown, signal: AbortSignal, emit: Function) => {
    emit({ type: 'text', text: 'Partial' }); emitted = true;
    await new Promise<void>((resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason), { once: true }); });
  };
  const { store, session, engine } = await setup(transport);
  const running = engine.prompt(session.id, 'Talk');
  await waitFor(() => emitted);
  await engine.stop(session.id); await running;
  const saved = await store.get(session.id);
  assert.match(saved.messages.at(-1).content, /Partial/);
  assert.match(saved.messages.at(-1).content, /stopped/i);
});

test('stop during approval rejects the pending approval', async () => {
  let turn = 0;
  const transport = async () => ++turn === 1 ? { content: '', tool_calls: [call('write_file', { path: 'note.txt', content: 'after\n' })] } : { content: 'Stopped.' };
  const { session, engine } = await setup(transport);
  const running = engine.prompt(session.id, 'Change');
  await waitFor(() => engine.pendingApprovals(session.id).length === 1);
  const approval = engine.pendingApprovals(session.id)[0];
  await engine.stop(session.id); await running;
  assert.equal(engine.pendingApprovals(session.id).length, 0);
  assert.ok(approval);
});

test('non-interactive CLI denies commands rather than waiting for an answer', async () => {
  let turn = 0;
  const transport = async () => ++turn === 1 ? { content: '', tool_calls: [call('run_command', { argv: ['/bin/echo', 'should-not-run'] })] } : { content: 'Denied.' };
  const { store, session, engine } = await setup(transport);
  const { runCli } = await import('../src/cli.ts');
  const code = await runCli(['--session', session.id, 'Run'], { stdout: () => {}, stderr: s => { if (!/Workshop:|Project:/.test(s)) console.error(s.trim()); }, engineFactory: () => ({ prompt: (id: string, text: string, opts: object) => engine.prompt(id, text, opts), stop: (id: string) => engine.stop(id) }) });
  assert.equal(code, 0);
  assert.match((await store.get(session.id)).messages.find(m => m.role === 'tool').content, /denied/i);
});

test('caps repeated tool loops', async () => {
  const transport = async () => ({ content: '', tool_calls: [call('read_file', { path: 'note.txt' })] });
  const { store, session, engine } = await setup(transport);
  await engine.prompt(session.id, 'Keep reading');
  const saved = await store.get(session.id);
  assert.ok(saved.messages.filter(m => m.role === 'tool').length <= 12);
  assert.match(saved.messages.at(-1).content, /tool loop/i);
});

test('stopAll ends running commands, including ones that ignore the first signal', async () => {
  const transport = async () => ({ content: '', tool_calls: [call('run_command', { argv: ['/bin/sh', '-c', 'trap "" TERM; echo $$ > pid; while :; do sleep 0.1; done'] })] });
  const { session, engine, root } = await setup(transport);
  const running = engine.prompt(session.id, 'Wait', { approveCommands: true });
  let pid = 0;
  for (let i = 0; i < 200 && !pid; i++) { pid = Number(await readFile(join(root, 'pid'), 'utf8').catch(() => '')); await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.ok(pid);
  await engine.stopAll(); await running;
  assert.equal(engine.isBusy(session.id), false);
  assert.throws(() => process.kill(pid, 0), /ESRCH/);
});

test('shows thinking, text, tool calls and command output while they happen, and keeps thinking away from the model', async () => {
  let next!: () => void, turn = 0;
  const step = () => new Promise<void>(resolve => { next = resolve; });
  const transport = async (messages: unknown, _t: unknown, _s: AbortSignal, emit: Function) => {
    assert.doesNotMatch(JSON.stringify(messages), /Consider/);
    if (++turn > 1) return { content: 'Done.' };
    emit({ type: 'reasoning', text: 'Consider ' }); emit({ type: 'reasoning', text: 'tea.' }); await step();
    emit({ type: 'text', text: 'Brewing.' }); emit({ type: 'tool', name: 'run_command', arguments: '{"argv":' }); await step();
    return { content: 'Brewing.', tool_calls: [call('run_command', { argv: ['/bin/sh', '-c', 'echo steeping; sleep 0.4'] })] };
  };
  const { store, session, engine } = await setup(transport);
  assert.deepEqual(engine.live(session.id), { busy: false });
  const live = () => engine.live(session.id) as any;
  const running = engine.prompt(session.id, 'Tea', { approveCommands: true });
  await waitFor(() => live().reasoning === 'Consider tea.'); next();
  await waitFor(() => live().tool);
  assert.equal(live().text, 'Brewing.'); assert.deepEqual(live().tool, { name: 'run_command', arguments: '{"argv":' });
  const version = live().version; next();
  await waitFor(() => /steeping/.test(live().output ?? ''));
  assert.ok(live().version > version); assert.equal(live().text, ''); assert.equal(live().tool, null);
  await running;
  assert.deepEqual(engine.live(session.id), { busy: false });
  const replies = (await store.get(session.id)).events.filter(e => e.type === 'message' && (e.data as any).role === 'assistant');
  assert.deepEqual(replies.map(e => e.text), ['Consider tea.', undefined]);
});
