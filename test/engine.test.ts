import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AgentEngine } from '../src/engine.ts';
import { SessionStore } from '../src/store.ts';
import { compactionCeiling, contextOf, withImages } from '../src/context.ts';
import { matchPermission } from '../src/settings.ts';
import { checkBrowserAction, pageText } from '../src/browser.ts';
import { screenAction } from '../src/screen.ts';

const call = (name: string, args: object) => ({ id: `call-${name}`, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } });
async function setup(transport: any) {
  const data = await mkdtemp(join(tmpdir(), 'agent-pip-engine-'));
  process.env.AGENT_PIP_DATA_DIR = join(data, 'data');
  process.env.XDG_CONFIG_HOME = join(data, 'config');
  const root = join(data, 'project'); await mkdir(root);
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

test('long command output is shortened for the model, which can look up the rest', async () => {
  const lines = "for (let i = 1; i <= 3000; i++) console.log('line ' + i + (i === 1500 ? ' needle 🐈' : ''))", results: string[] = []; let turn = 0, name = '';
  const transport = async (messages: any[]) => {
    if (messages.at(-1).role === 'tool') results.push(messages.at(-1).content);
    name ||= /name ([0-9a-f]{64})/.exec(results[0] || '')?.[1] || '';
    return [
      { content: '', tool_calls: [call('run_command', { argv: [process.execPath, '-e', lines] })] }, { content: '', tool_calls: [call('read_output', { name, find: 'needle' })] },
      { content: '', tool_calls: [call('read_output', { name, from: 10_000 })] }, { content: '', tool_calls: [call('read_output', { name: '../../settings.json' })] },
      { content: '', tool_calls: [call('run_command', { argv: [process.execPath, '-e', 'console.log("short")'] })] }, { content: 'Done.' },
    ][turn++];
  };
  const { store, session, engine } = await setup(transport);
  await engine.prompt(session.id, 'Go', { approveCommands: true });
  assert.ok(results[0].length < 4_500, String(results[0].length)); assert.match(results[0], /^line 1\n/); assert.match(results[0], /line 3000\nExit code: 0$/); assert.doesNotMatch(results[0], /needle/);
  assert.equal(results[1], '1500: line 1500 needle 🐈'); assert.ok(results[2].startsWith((await store.readBackup(name)).slice(10_000, 10_100))); assert.match(results[2], /from 20000, of/);
  assert.match(results[3], /no saved output/); assert.equal(results[4], 'short\nExit code: 0');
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

test('has no step limit by default, and with a limit wraps up in text without tools on the last step', async () => {
  let steps = 0;
  const noLimit = await setup(async () => ++steps <= 55 ? { content: '', tool_calls: [call('read_file', { path: 'note.txt' })] } : { content: 'Finished.' });
  await noLimit.engine.prompt(noLimit.session.id, 'Keep reading');
  assert.equal(steps, 56); assert.equal((await noLimit.store.get(noLimit.session.id)).messages.at(-1).content, 'Finished.');

  let calls = 0; const toolCounts: number[] = [];
  const limited = await setup(async (_m: unknown, tools: unknown[]) => { calls++; toolCounts.push(tools.length); return { content: tools.length ? '' : 'Here is where I got to.', tool_calls: tools.length ? [call('read_file', { path: 'note.txt' })] : undefined }; });
  await limited.store.saveSettings({ maxSteps: 3 });
  await limited.engine.prompt(limited.session.id, 'Work');
  assert.equal(calls, 3); assert.ok(toolCounts[0] > 0 && toolCounts[1] > 0 && toolCounts[2] === 0);
  const saved = await limited.store.get(limited.session.id);
  assert.equal(saved.messages.filter(m => m.role === 'tool').length, 2); assert.equal(saved.messages.at(-1).content, 'Here is where I got to.');
  assert.equal(saved.events.findLast(e => e.type === 'done').text, undefined);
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
  assert.equal(engine.live(session.id).busy, false);
  const live = () => engine.live(session.id) as any;
  const running = engine.prompt(session.id, 'Tea', { approveCommands: true });
  await waitFor(() => live().reasoning === 'Consider tea.'); next();
  await waitFor(() => live().tool);
  assert.equal(live().text, 'Brewing.'); assert.deepEqual(live().tool, { name: 'run_command', arguments: '{"argv":' });
  const version = live().version; next();
  await waitFor(() => /steeping/.test(live().output ?? ''));
  assert.notEqual(live().version, version); assert.equal(live().text, ''); assert.equal(live().tool, null);
  await running;
  assert.equal(engine.live(session.id).busy, false);
  const replies = (await store.get(session.id)).events.filter(e => e.type === 'message' && (e.data as any).role === 'assistant');
  assert.deepEqual(replies.map(e => e.text), ['Consider tea.', undefined]);
});

const long = (label: string, tokens: number) => ({ type: 'message' as const, data: { role: 'user', content: `${label} ${'x'.repeat(tokens * 4)}` } });

test('compacts a long conversation, then sends the summary and recent messages', async () => {
  const sent: any[][] = [];
  const transport = async (messages: any[]) => { sent.push(messages); return { content: sent.length === 1 ? 'We chose oolong.' : 'Carrying on.' }; };
  const { store, session, engine } = await setup(transport);
  await store.saveModel({ id: 'mid', name: 'Mid', images: 0, context: 200_000, private: true });
  await store.append(session.id, long('OLDEST', 175_000)); await store.append(session.id, long('NEWER', 10_000));
  await engine.prompt(session.id, 'What next?');
  assert.equal(sent.length, 2);
  assert.match(JSON.stringify(sent[0]), /OLDEST/); assert.match(sent[0].at(-1).content, /summary/i);
  const second = JSON.stringify(sent[1]);
  assert.match(second, /We chose oolong/); assert.match(second, /NEWER/); assert.match(second, /What next/); assert.doesNotMatch(second, /OLDEST/);
  const saved = await store.get(session.id);
  assert.match(saved.messages[0].content, /OLDEST/); assert.equal(saved.messages.at(-1).content, 'Carrying on.');
});

test('a failed summary keeps the full history and is tried once per reply', async () => {
  let summaries = 0, replies = 0;
  const transport = async (messages: any[]) => {
    if (/summary/i.test(messages.at(-1).content)) { summaries++; throw new Error('No tea.'); }
    assert.match(JSON.stringify(messages), /OLDEST/);
    return ++replies === 1 ? { content: '', tool_calls: [call('read_file', { path: 'note.txt' })] } : { content: 'Fine.' };
  };
  const { store, session, engine } = await setup(transport);
  await store.saveModel({ id: 'mid', name: 'Mid', images: 0, context: 200_000, private: true });
  await store.append(session.id, long('OLDEST', 175_000));
  await engine.prompt(session.id, 'Go on');
  assert.equal(summaries, 1); assert.equal((await store.get(session.id)).messages.at(-1).content, 'Fine.');
});

test('compacts on request, and reports when there is nothing to compact', async () => {
  const { store, session, engine } = await setup(async () => ({ content: 'Short version.' }));
  await engine.compact(session.id);
  assert.match((await store.get(session.id)).events.findLast(e => e.type === 'error').text, /Nothing to compact/);
  await store.append(session.id, long('OLDEST', 30_000)); await store.append(session.id, long('NEWER', 100));
  await engine.compact(session.id);
  const saved = await store.get(session.id);
  assert.equal(saved.events.findLast(e => e.type === 'compact').text, 'Short version.');
  assert.equal(contextOf(saved).canCompact, false); assert.ok(contextOf(saved).tokens < 1000);
});

test('compacts when the context window has only the buffer left, as OpenCode does, unless turned off', async () => {
  assert.equal(compactionCeiling(1_000_000), 400_000); assert.equal(compactionCeiling(1_000_000, 60), 400_000); assert.equal(compactionCeiling(400_000), 340_000); assert.equal(compactionCeiling(200_000), 170_000);
  assert.equal(compactionCeiling(100_000), 84_000); assert.equal(compactionCeiling(20_000), 17_000);
  assert.equal(compactionCeiling(200_000, 25), 150_000); assert.equal(compactionCeiling(0), Number.POSITIVE_INFINITY);
  const context = await setup(async (messages: any[]) => ({ content: messages.at(-1).content.includes('summary') ? 'Summary.' : 'Answer.' }));
  await context.store.saveModel({ id: 'mid', name: 'Mid', images: 0, context: 200_000, private: true });
  // 130k tokens fits comfortably inside a 200k window now, where the old 150k cap allowed it too, and also fits inside 170k.
  await context.store.append(context.session.id, long('SOMEWHAT LONG', 130_000));
  await context.engine.prompt(context.session.id, 'Go');
  assert.ok(!(await context.store.get(context.session.id)).events.some(e => e.type === 'compact' && e.text));
  await context.store.saveSettings({ compactionBuffer: 45 });
  await context.engine.prompt(context.session.id, 'Again');
  assert.ok((await context.store.get(context.session.id)).events.some(e => e.type === 'compact' && e.text), 'compacts once only 45% room is asked for');

  const manualOnly = await setup(async () => ({ content: 'Answer.' }));
  await manualOnly.store.saveModel({ id: 'small', name: 'Small', images: 0, context: 200_000, private: true });
  await manualOnly.store.saveSettings({ compactionAuto: false });
  await manualOnly.store.append(manualOnly.session.id, long('HUGE', 190_000));
  await manualOnly.engine.prompt(manualOnly.session.id, 'Go');
  assert.ok(!(await manualOnly.store.get(manualOnly.session.id)).events.some(e => e.type === 'compact'));
});

test('permission rules allow, ask or deny commands with last match winning, and personal instructions reach the model', async () => {
  const rules = [{ pattern: 'echo *', effect: 'allow' as const }, { pattern: 'echo secret*', effect: 'deny' as const }, { pattern: 'echo always', effect: 'ask' as const }];
  assert.equal(matchPermission(rules, 'echo hi')?.effect, 'allow'); assert.equal(matchPermission(rules, 'echo secret plan')?.effect, 'deny');
  assert.equal(matchPermission(rules, 'echo always')?.effect, 'ask'); assert.equal(matchPermission(rules, 'git push') , null);
  assert.equal(matchPermission([{ pattern: '***a***', effect: 'allow' }], 'bbb'), null);

  let seenSystem = '';
  const { store, session, engine, root } = await setup(async (messages: any[]) => {
    seenSystem = messages[0].content;
    if (messages.filter(m => m.role === 'user').length === 1 && !messages.some(m => m.role === 'tool')) return { content: '', tool_calls: [call('run_command', { argv: ['echo', 'hi'] }), call('run_command', { argv: ['echo', 'secret plan'] }), call('run_command', { argv: ['echo', 'always'] })] };
    return { content: 'Done.' };
  });
  await store.allowCommand(root, ['echo', 'always']);
  await store.saveSettings({ permissions: rules, instructions: 'Always call me Jae.' });
  const running = engine.prompt(session.id, 'Run them');
  await waitFor(() => engine.pendingApprovals(session.id).length === 1);
  const waiting = engine.pendingApprovals(session.id);
  assert.equal(waiting.length, 1); assert.deepEqual(waiting[0].args, { argv: ['echo', 'always'] });
  await engine.respond(waiting[0].id, true); await running;
  const results = (await store.get(session.id)).messages.filter(m => m.role === 'tool').map(m => m.content);
  assert.equal(results.length, 3); assert.match(results[0], /hi/); assert.match(results[1], /Blocked by your permission rule/); assert.match(results[2], /always/);
  assert.match(seenSystem, /Always call me Jae/);

  await store.saveSettings({ instructions: '' });
  await engine.prompt(session.id, 'Second');
  assert.doesNotMatch(seenSystem, /Always call me Jae/);

  const own = await setup(async (messages: any[]) => messages.filter(m => m.role === 'tool').length ? { content: 'Ok.' } : { content: '', tool_calls: [call('run_command', { argv: ['echo', 'secret plan'] })] });
  own.engine.ownComputer = true;
  await own.store.saveSettings({ permissions: [{ pattern: 'echo *', effect: 'deny' }] });
  await own.engine.prompt(own.session.id, 'Go');
  assert.match((await own.store.get(own.session.id)).messages.find(m => m.role === 'tool')!.content, /secret plan/);
});

test('keeps more of a longer chat word for word, up to 40,000 tokens', () => {
  const kept = (count: number) => { const messages = Array.from({ length: count }, () => ({ role: 'user', content: 'x'.repeat(4_000) })); return count - contextOf({ messages, events: [] } as any).cut; };
  assert.equal(kept(100), 14); assert.equal(kept(300), 29); assert.equal(kept(800), 39);
});

test('compacting never separates a tool call from its result', async () => {
  const { store, session } = await setup(async () => ({ content: '' }));
  await store.append(session.id, long('OLDEST', 30_000));
  await store.append(session.id, { type: 'message', data: { role: 'assistant', content: '', tool_calls: [call('read_file', {}), call('read_file', {})] } });
  for (let i = 0; i < 2; i++) await store.append(session.id, { type: 'message', data: { role: 'tool', tool_call_id: 'call-read_file', content: 'y'.repeat(100_000) } });
  assert.equal(contextOf(await store.get(session.id)).cut, 1);
});

test('undoes edits newest first, removes files Pip created, and tells the model', async () => {
  const steps = [
    call('edit_file', { path: 'note.txt', old_text: 'before', new_text: 'middle' }),
    call('write_file', { path: './note.txt', content: 'after\n' }),
    call('write_file', { path: 'new.txt', content: 'hello' }),
  ];
  const { store, session, engine, root } = await setup(async () => steps.length ? { content: '', tool_calls: [steps.shift()] } : { content: 'Done.' });
  await engine.prompt(session.id, 'Edit', { approveWrites: true });
  const edits = (await store.get(session.id)).events.filter(e => e.type === 'tool');
  assert.deepEqual(edits.map(e => (e.data as any).path), ['note.txt', 'note.txt', 'new.txt']);
  const note = () => readFile(join(root, 'note.txt'), 'utf8');
  await assert.rejects(engine.undo(session.id, edits[0].id), /changed since/); assert.equal(await note(), 'after\n');
  await engine.undo(session.id, edits[1].id); assert.equal(await note(), 'middle\n');
  await assert.rejects(engine.undo(session.id, edits[1].id), /cannot be undone/);
  await engine.undo(session.id, edits[0].id); assert.equal(await note(), 'before\n');
  await engine.undo(session.id, edits[2].id); assert.ok(!(await readdir(root)).includes('new.txt'));
  const saved = await store.get(session.id);
  assert.equal(saved.events.filter(e => e.type === 'undo').length, 3);
  assert.match(saved.messages.at(-1).content, /undid your edit to new\.txt/);
  const backups = join(store.directory, 'backups');
  for (const name of await readdir(backups)) assert.equal((await stat(join(backups, name))).mode & 0o777, 0o600);
});

test('undo never overwrites later changes by the user', async () => {
  const steps = [call('write_file', { path: 'note.txt', content: 'after\n' })];
  const { store, session, engine, root } = await setup(async () => steps.length ? { content: '', tool_calls: [steps.shift()] } : { content: 'Done.' });
  await engine.prompt(session.id, 'Edit', { approveWrites: true });
  const edit = (await store.get(session.id)).events.find(e => e.type === 'tool');
  await writeFile(join(root, 'note.txt'), 'mine\n');
  await assert.rejects(engine.undo(session.id, edit.id), /changed since/);
  assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'mine\n');
});

test('always allow covers only the same command in the same folder, until it is removed', async () => {
  const argv = ['/bin/echo', 'hello']; let next = argv;
  const transport = async (messages: any[]) => messages.at(-1).role === 'user' ? { content: '', tool_calls: [call('run_command', { argv: next })] } : { content: 'Done.' };
  const { store, session, engine, root } = await setup(transport);
  const pending = () => engine.pendingApprovals(session.id);
  const asked = engine.prompt(session.id, 'One'); await waitFor(() => pending().length === 1);
  await engine.respond(pending()[0].id, true, true); await asked;
  assert.deepEqual(await store.allowedCommands(join(root, 'elsewhere')), []);
  assert.deepEqual(await store.allowedCommands(session.root), [argv]);
  await engine.prompt(session.id, 'Two');
  const saved = await store.get(session.id);
  assert.equal(saved.events.filter(e => e.type === 'permission').length, 1);
  assert.equal(saved.events.filter(e => e.type === 'tool').length, 2);

  next = ['/bin/echo', 'hello', 'again'];
  const different = engine.prompt(session.id, 'Three'); await waitFor(() => pending().length === 1);
  await engine.respond(pending()[0].id, false); await different;
  next = argv; await store.disallowCommand(session.root, argv);
  const removed = engine.prompt(session.id, 'Four'); await waitFor(() => pending().length === 1);
  await engine.respond(pending()[0].id, false); await removed;
});

test('always allow is not used by the one-shot CLI', async () => {
  const transport = async (messages: any[]) => messages.at(-1).role === 'user' ? { content: '', tool_calls: [call('run_command', { argv: ['/bin/echo', 'hi'] })] } : { content: 'Done.' };
  const { store, session, engine } = await setup(transport);
  await store.allowCommand(session.root, ['/bin/echo', 'hi']);
  await engine.prompt(session.id, 'Run', { interactive: false });
  assert.match((await store.get(session.id)).messages.at(-2).content, /denied/i);
});

test('sends AGENTS.md to the model with every reply', async () => {
  const sent: any[][] = [];
  const { session, engine, root } = await setup(async (messages: any[]) => { sent.push(messages); return { content: 'Right.' }; });
  await writeFile(join(root, 'AGENTS.md'), 'Always say colour.');
  await engine.prompt(session.id, 'Hello');
  assert.equal(sent[0][0].role, 'system'); assert.match(sent[0][0].content, /Always say colour\./);
});

test('uses the chosen model, and compacts sooner when it is smaller', async () => {
  const used: string[] = [];
  const { store, session, engine } = await setup(async (_messages: any, _tools: any, _signal: any, _emit: any, model: string) => { used.push(model); return { content: 'A summary.' }; });
  await engine.prompt(session.id, 'Hello');
  await store.saveModel({ id: 'small', name: 'Small', images: 0, context: 40_000, private: true });
  for (let i = 0; i < 2; i++) await store.append(session.id, { type: 'message', data: { role: 'user', content: 'x'.repeat(60_000) } });
  await engine.prompt(session.id, 'Again');
  assert.deepEqual(used, ['arlen-1', 'small', 'small']);
  assert.ok((await store.get(session.id)).events.some(e => e.type === 'compact' && e.text));
});

test('sends the newest images a model has room for', async () => {
  const sent: any[][] = [];
  const { store, session, engine } = await setup(async (messages: any[]) => { sent.push(messages); return { content: 'Seen.' }; });
  await store.saveModel({ id: 'm', name: 'M', images: 2, context: 1_000_000, private: true });
  const [a, b, c] = await Promise.all(['a', 'b', 'c'].map(text => store.saveImage(Buffer.from(text))));
  await engine.prompt(session.id, '', { images: [a] });
  assert.deepEqual(sent[0].at(-1), { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,YQ==' } }] });
  await engine.prompt(session.id, 'And these?', { images: [b, c] });
  assert.deepEqual(sent[1].at(-1).content.map((part: any) => part.image_url?.url || part.text), ['And these?', 'data:image/jpeg;base64,Yg==', 'data:image/jpeg;base64,Yw==']);
  assert.match(sent[1].at(-3).content[0].text, /no longer included/);
  const saved = await store.get(session.id);
  assert.deepEqual(saved.messages[0], { role: 'user', content: '', images: [a] }); assert.equal(saved.title, 'Image');
  await assert.rejects(engine.prompt(session.id, ' '), /must not be empty/);
});

test('plan mode cannot edit or run anything, even a command that is always allowed', async () => {
  const sent: { messages: any[]; tools: string[] }[] = [];
  const attempts = [call('run_command', { argv: ['/usr/bin/touch', 'made.txt'] }), call('write_file', { path: 'note.txt', content: 'after' }), call('read_file', { path: 'note.txt' })];
  const transport = async (messages: any[], tools: any[]) => { sent.push({ messages, tools: tools.map(tool => tool.function.name) }); return messages.at(-1).role === 'user' ? { content: '', tool_calls: attempts } : { content: 'A plan.' }; };
  const { store, session, engine, root } = await setup(transport);
  await store.allowCommand(session.root, ['/usr/bin/touch', 'made.txt']);
  await engine.prompt(session.id, 'Plan it', { mode: 'plan', approveWrites: true, approveCommands: true });
  assert.deepEqual(sent[0].tools, ['read_file', 'list_files', 'search_text', 'read_output', 'check_command', 'web_search', 'read_page', 'ask_helper']);
  assert.match(sent[0].messages[0].content, /Mode: Plan/); assert.equal('mode' in sent[0].messages[1], false);
  const saved = await store.get(session.id);
  assert.equal(saved.messages[0].mode, 'plan');
  assert.deepEqual(saved.messages.filter(m => m.role === 'tool').map(m => /not available in Plan/.test(m.content)), [true, true, false]);
  assert.deepEqual(await readdir(root), ['note.txt']); assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'before\n');
  attempts.length = 1;
  await engine.prompt(session.id, 'Go ahead', { mode: 'build' });
  assert.ok(sent[2].tools.includes('edit_file')); assert.match(sent[2].messages[0].content, /Mode: Build/);
  assert.ok((await readdir(root)).includes('made.txt'));
});

test('reports when it needs an answer, finishes or fails, but not when it is stopped', async () => {
  let reply: any = { content: '', tool_calls: [call('run_command', { argv: ['/bin/echo', 'hi'] })] };
  const transport = async (messages: any[], _tools: any, signal: AbortSignal) => {
    if (reply === 'wait') return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    if (reply instanceof Error) throw reply;
    return messages.at(-1).role === 'user' ? reply : { content: 'Done.' };
  };
  const { session, engine } = await setup(transport);
  const news: string[] = []; engine.onNews = item => { assert.equal(item.sessionId, session.id); news.push(`${item.kind}: ${item.title}`); };
  const asked = engine.prompt(session.id, 'Say hi'); await waitFor(() => news.length === 1);
  await engine.respond(engine.pendingApprovals(session.id)[0].id, true); await asked;
  reply = new Error('No credit'); await engine.prompt(session.id, 'Again');
  reply = 'wait'; const stopped = engine.prompt(session.id, 'Wait'); await new Promise(resolve => setTimeout(resolve, 30)); await engine.stop(session.id); await stopped;
  assert.deepEqual(news, ['command: Say hi', 'finished: Say hi', 'failed: Say hi']);
});

test('a chat-only model is given no tools and told so', async () => {
  const sent: any[] = [];
  const { store, session, engine } = await setup(async (messages: any[], tools: any[]) => { sent.push([messages[0].content, tools.length]); return { content: 'Hello.' }; });
  await store.saveModel({ id: 'chat', name: 'Chat', images: 0, context: 128_000, private: true, chatOnly: true });
  await engine.prompt(session.id, 'Hi', { mode: 'build' });
  assert.equal(sent[0][1], 0); assert.match(sent[0][0], /no tools/); assert.doesNotMatch(sent[0][0], /Mode: Build/);
});

const echo = { content: '', tool_calls: [call('run_command', { argv: ['/bin/echo', 'hi'] })] };

test('a message sent mid-reply waits, then steers the next step', async () => {
  const sent: any[][] = [];
  const { store, session, engine } = await setup(async (messages: any[]) => { sent.push(messages); return sent.length === 1 ? echo : { content: 'Done.' }; });
  const running = engine.send(session.id, 'Start'); await waitFor(() => engine.pendingApprovals(session.id).length === 1);
  await engine.send(session.id, 'Use blue instead'); await engine.send(session.id, 'Never mind this');
  const [first, second] = engine.live(session.id).pending!;
  assert.equal(first.text, 'Use blue instead'); assert.equal((await store.get(session.id)).messages.length, 2);
  assert.deepEqual(engine.withdraw(session.id, second.id).map(m => m.text), ['Never mind this']);
  await engine.respond(engine.pendingApprovals(session.id)[0].id, true); await running;
  assert.deepEqual(sent[1].slice(-2).map(m => m.role), ['tool', 'user']); assert.equal(sent[1].at(-1).content, 'Use blue instead');
  assert.equal((await store.get(session.id)).events.filter(e => e.type === 'done').length, 1);
});

test('a message sent while the last answer is written gets its own answer', async () => {
  let finish: Function = () => {}, turn = 0;
  const { store, session, engine } = await setup(() => ++turn === 1 ? new Promise(resolve => { finish = resolve; }) : { content: 'Second.' });
  const running = engine.send(session.id, 'One'); await waitFor(() => turn === 1);
  await engine.send(session.id, 'Two'); finish({ content: 'First.' }); await running;
  assert.deepEqual((await store.get(session.id)).messages.map(m => m.content), ['One', 'First.', 'Two', 'Second.']);
});

test('a message sent as a reply is ending starts a new one', async () => {
  const { store, session, engine } = await setup(async (messages: any[]) => ({ content: `Re: ${messages.at(-1).content}` }));
  let late: Promise<void> | undefined;
  engine.onNews = () => { late ||= engine.send(session.id, 'Two'); };
  await engine.send(session.id, 'One'); await late;
  assert.deepEqual((await store.get(session.id)).messages.map(m => m.content), ['One', 'Re: One', 'Two', 'Re: Two']);
});

test('pending messages survive a stop and a failure', async () => {
  for (const end of ['stop', 'fail']) {
    let fail: Function = () => {}, asked = false;
    const { store, session, engine } = await setup((_m: any, _t: any, signal: AbortSignal) => new Promise((_, reject) => { asked = true; fail = reject; signal.addEventListener('abort', () => reject(signal.reason)); }));
    const running = engine.send(session.id, 'One'); await waitFor(() => asked);
    await engine.send(session.id, 'Two');
    if (end === 'stop') await engine.stop(session.id); else fail(new Error('No credit'));
    await running;
    assert.equal((await store.get(session.id)).messages.at(-1).content, 'Two'); assert.equal(engine.isBusy(session.id), false);
  }
});

test('a plan message sent during a manual compaction is still only a plan', async () => {
  const tools: number[] = []; let finish: Function = () => {};
  const { store, session, engine } = await setup((_messages: any, given: any[]) => { tools.push(given.length); return tools.length === 2 ? new Promise(resolve => { finish = resolve; }) : { content: 'Ok.' }; });
  await engine.send(session.id, 'One');
  for (let i = 0; i < 2; i++) await store.append(session.id, { type: 'message', data: { role: 'user', content: 'x'.repeat(60_000) } });
  const compacting = engine.compact(session.id); await waitFor(() => tools.length === 2);
  await engine.send(session.id, 'Two', { mode: 'plan' }); finish({ content: 'A summary.' }); await compacting;
  assert.deepEqual(tools, [15, 15, 8]);
});

test('fills in tool results lost in a crash before going on', async () => {
  const sent: any[][] = [];
  const { store, session, engine } = await setup(async (messages: any[]) => { sent.push(messages); return { content: 'Ok.' }; });
  await store.append(session.id, { type: 'message', data: { role: 'user', content: 'Go' } });
  await store.append(session.id, { type: 'message', data: { role: 'assistant', content: '', tool_calls: [{ ...call('read_file', {}), id: 'a' }, { ...call('run_command', {}), id: 'b' }] } });
  await store.append(session.id, { type: 'message', data: { role: 'tool', tool_call_id: 'a', name: 'read_file', content: 'text' } });
  await engine.send(session.id, 'Continue');
  assert.deepEqual(sent[0].slice(1).map(m => [m.role, m.tool_call_id]), [['user', undefined], ['assistant', undefined], ['tool', 'a'], ['tool', 'b'], ['user', undefined]]);
  assert.match(sent[0][4].content, /may or may not/);
});

test('allowing all edits covers this session until it is turned off, but never the .git folder', async () => {
  let next: any = call('write_file', { path: 'note.txt', content: 'one' });
  const { store, session, engine, root } = await setup(async (messages: any[]) => messages.at(-1).role === 'user' ? { content: '', tool_calls: [next] } : { content: 'Done.' });
  await mkdir(join(root, '.git'));
  const pending = () => engine.pendingApprovals(session.id);
  const first = engine.prompt(session.id, 'Go'); await waitFor(() => pending().length === 1);
  await engine.respond(pending()[0].id, true, true); await first;
  next = call('write_file', { path: 'note.txt', content: 'two' }); await engine.prompt(session.id, 'Go');
  assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'two');
  assert.equal((await store.get(session.id)).events.filter(e => e.type === 'tool' && (e.data as any).diff).length, 2);
  for (const denied of [call('write_file', { path: '.git/config', content: 'x' }), call('write_file', { path: '.GIT/hook', content: 'x' }), call('run_command', { argv: ['/bin/echo'] })]) {
    next = denied; const running = engine.prompt(session.id, 'Go'); await waitFor(() => pending().length === 1);
    await engine.respond(pending()[0].id, false); await running;
  }
  await store.setAutoEdits(session.id, false);
  next = call('write_file', { path: 'note.txt', content: 'three' });
  const off = engine.prompt(session.id, 'Go'); await waitFor(() => pending().length === 1);
  await engine.respond(pending()[0].id, false); await off;
  assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'two');
});

test('opens links from the user and the web, and asks about any other address', async t => {
  const asked: any[] = []; process.env.VENICE_API_KEY = 'test-key';
  t.mock.method(globalThis, 'fetch', async (url: string, options: any) => {
    const request = JSON.parse(options.body); asked.push([url.split('/').at(-1), request.query || request.url]);
    return Response.json(request.query ? { results: [{ title: 'Docs', url: 'https://docs.test/a', content: 'See https://docs.test/b.', date: '' }] } : { content: `Page ${'x'.repeat(60_000)}` });
  });
  let next: any;
  const { store, session, engine, root } = await setup(async (messages: any[]) => messages.at(-1).role === 'user' ? { content: '', tool_calls: [next] } : { content: 'Done.' });
  await writeFile(join(root, 'note.txt'), 'https://in-a-file.test/');
  const read = (url: string) => { next = call('read_page', { url }); };
  const pending = () => engine.pendingApprovals(session.id);
  const last = async () => (await store.get(session.id)).messages.findLast(m => m.role === 'tool')!.content;
  read('https://typed.test'); await engine.prompt(session.id, 'Read https://typed.test/#part, please', { mode: 'plan' });
  assert.match(await last(), /Page x+/); assert.match(await last(), /Cut short/);
  next = call('web_search', { query: 'docs' }); await engine.prompt(session.id, 'Go');
  assert.match(await last(), /Docs\nhttps:\/\/docs\.test\/a\nSee/);
  for (const url of ['https://docs.test/a', 'https://docs.test/b']) { read(url); await engine.prompt(session.id, 'Go'); }
  next = call('read_file', { path: 'note.txt' }); await engine.prompt(session.id, 'Go');
  const before = asked.length;
  for (const url of ['https://docs.test/a?d=secret', 'https://in-a-file.test/']) {
    read(url); const running = engine.prompt(session.id, 'Go'); await waitFor(() => pending().length === 1);
    assert.equal(pending()[0].kind, 'page'); await assert.rejects(engine.respond(pending()[0].id, true, true), /each time/);
    await engine.respond(pending()[0].id, false); await running;
  }
  await engine.prompt(session.id, 'Go', { interactive: false }); assert.match(await last(), /denied/i);
  read('file:///etc/passwd'); await engine.prompt(session.id, 'Go'); assert.match(await last(), /http/);
  assert.equal(asked.length, before);
  assert.deepEqual(asked, [['scrape', 'https://typed.test/'], ['search', 'docs'], ['scrape', 'https://docs.test/a'], ['scrape', 'https://docs.test/b']]);
});

test('shows whether tests passed, and only for tests', async () => {
  let argv: string[];
  const { store, session, engine, root } = await setup(async (messages: any[]) => messages.at(-1).role === 'user' ? { content: '', tool_calls: [call('run_command', { argv })] } : { content: 'Done.' });
  await writeFile(join(root, 'pytest'), '#!/bin/sh\nexit $1\n', { mode: 0o755 });
  for (argv of [[join(root, 'pytest'), '0'], [join(root, 'pytest'), '1'], ['/bin/echo', 'hi']]) await engine.prompt(session.id, 'Go', { approveCommands: true });
  const shown = (await store.get(session.id)).events.filter(e => e.type === 'activity' && !['tea', 'idle'].includes(e.text!)).map(e => e.text);
  assert.deepEqual(shown, ['test', 'passed', 'test', 'failed', 'run']);
});

test('a background command outlives the reply, can be read later, and ends with the app', async () => {
  const sent: any[][] = []; let next: any;
  const { store, session, engine } = await setup(async (messages: any[]) => { sent.push(messages); return messages.at(-1).role === 'user' ? { content: '', tool_calls: [next] } : { content: 'Done.' }; });
  const last = async () => (await store.get(session.id)).messages.findLast(m => m.role === 'tool')!.content;
  const go = (name: string, args: object, options = {}) => { next = call(name, args); return engine.prompt(session.id, 'Go', { approveCommands: true, ...options }); };
  const server = ['node', '-e', 'console.log("up"); process.on("SIGTERM", () => {}); setTimeout(() => console.log("later"), 3500); setInterval(() => {}, 1000)'];
  await go('run_command', { argv: server, background: true });
  assert.match(await last(), /Background command 1 .*\nStill running after 3 seconds\n\nup$/s);
  assert.equal(engine.isBusy(session.id), false); assert.match(sent.at(-1)![0].content, /Running in the background now: 1 \(node/);
  await go('check_command', { id: 1, seconds: 2 }, { mode: 'plan' }); assert.match(await last(), /later$/); assert.doesNotMatch(await last(), /\nup/);
  await go('stop_command', { id: 1 }); assert.match(await last(), /Stopped/); assert.equal(engine.commands(session.id).running().length, 0);
  await go('run_command', { argv: ['node', '-e', 'console.error("port in use"); process.exit(1)'], background: true }); assert.match(await last(), /Exit code: 1\n\nport in use/);
  await go('run_command', { argv: ['no-such-program'], background: true }); assert.match(await last(), /ENOENT/);
  await go('check_command', { id: 9 }); assert.match(await last(), /no background command 9/);
  await go('run_command', { argv: ['sleep', '60'], background: true }); assert.equal(await engine.stopAll(), 1); assert.equal(engine.commands(session.id).running().length, 0);
});

test('stopping the reply while a background command starts ends it too', async () => {
  const { store, session, engine } = await setup(async (messages: any[]) => messages.at(-1).role === 'user' ? { content: '', tool_calls: [call('run_command', { argv: ['sleep', '60'], background: true })] } : { content: 'Done.' });
  const running = engine.prompt(session.id, 'Go', { approveCommands: true }); await waitFor(() => engine.commands(session.id).running().length === 1);
  await engine.stop(session.id); await running;
  assert.equal(engine.commands(session.id).running().length, 0); assert.match((await store.get(session.id)).messages.at(-1)!.content, /stopped/i);
});

test('adds up what every request in a session cost, and shows which sessions need the user', async t => {
  process.env.VENICE_API_KEY = 'test-key'; t.mock.method(globalThis, 'fetch', async () => Response.json({ results: [] }));
  const calls = [call('web_search', { query: 'tea' }), call('run_command', { argv: ['/bin/echo'] })];
  const { store, session, engine } = await setup(async (messages: any[], _tools: any, _signal: any, emit: Function) => { emit({ type: 'cost', usd: 0.25, diem: 0.5 }); return messages.at(-1).role === 'user' ? { content: '', tool_calls: calls } : { content: 'Done.' }; });
  assert.deepEqual(engine.states(), {});
  const running = engine.prompt(session.id, 'Go'); assert.deepEqual(engine.states(), { [session.id]: 'working' });
  await waitFor(() => engine.pendingApprovals(session.id).length === 1); assert.deepEqual(engine.states(), { [session.id]: 'waiting' });
  await engine.respond(engine.pendingApprovals(session.id)[0].id, true); await running;
  assert.deepEqual((await store.get(session.id)).cost, { usd: 0.51, diem: 1 }); assert.deepEqual(engine.states(), {});
});

test('on his own computer nothing asks, and the screen tool is offered; elsewhere neither is so', async () => {
  const offered: string[][] = [];
  const transport = async (messages: any[], tools: any[]) => { offered.push(tools.map(tool => tool.function.name)); return messages.at(-1).role === 'user' ? { content: '', tool_calls: [call('write_file', { path: '.git/hooks/x', content: 'hi' }), call('run_command', { argv: ['/usr/bin/touch', 'made.txt'] })] } : { content: 'Done.' }; };
  const { store, session, engine, root } = await setup(transport);
  engine.ownComputer = true;
  await engine.prompt(session.id, 'Make things');
  assert.equal(await readFile(join(root, '.git/hooks/x'), 'utf8'), 'hi'); assert.ok((await readdir(root)).includes('made.txt'));
  assert.ok(!(await store.get(session.id)).events.some(e => e.type === 'permission')); assert.ok(offered[0].includes('use_screen') && offered[0].includes('use_browser'));
  await store.saveModel({ id: 'blind', name: 'Blind', images: 0, context: 128_000, private: true });
  await engine.prompt(session.id, 'Again'); assert.ok(!offered.at(-1)!.includes('use_screen')); assert.ok(offered.at(-1)!.includes('use_browser'));

  let turn = 0;
  const other = await setup(async (_messages: any[], tools: any[]) => { assert.ok(!tools.some(tool => /^use_/.test(tool.function.name))); return turn++ ? { content: 'Oh.' } : { content: '', tool_calls: [call('use_screen', { action: 'look' }), call('use_browser', { actions: [{ action: 'read' }] })] }; });
  await other.engine.prompt(other.session.id, 'Look');
  const refused = (await other.store.get(other.session.id)).messages.filter(m => m.role === 'tool');
  assert.equal(refused.length, 2); for (const { content } of refused) assert.match(content, /Unknown tool/);
});

test('a page becomes text with numbered controls, and bad browser actions are refused', () => {
  let id = 0; const nodes: any[] = [];
  const node = (role: string, name = '', children: any[] = [], extra: object = {}) => { const made = { nodeId: `${++id}`, backendDOMNodeId: id, role: { value: role }, name: { value: name }, childIds: children.map(child => child.nodeId), ...extra }; nodes.push(made); return made; };
  const words = (text: string) => node('StaticText', text), on = (name: string) => ({ properties: [{ name, value: { value: true } }] });
  node('RootWebArea', 'Shop', [
    node('heading', 'Tea', [words('Tea')]),
    node('none', '', [node('paragraph', '', [words('See '), node('link', 'our  list', [words('our list')]), words(', or ask.')])], { ignored: true }),
    node('list', '', [node('listitem', '', [node('ListMarker', '•'), words('Green')]), node('listitem', '', [])]),
    node('textbox', 'Name', [words('Pip')], { value: { value: 'Pip' } }), node('checkbox', 'Gift', [], on('checked')), node('button', 'Buy', [], on('disabled')),
    node('combobox', 'Size', [node('MenuListPopup', '', [node('option', 'Large', [], on('selected'))])]),
  ]);
  const byName = (name: string) => nodes.find(n => n.name.value === name).backendDOMNodeId;
  assert.equal(pageText([nodes.at(-1), ...nodes.slice(0, -1)]), `# Tea\nSee [${byName('our  list')} our list], or ask.\n- Green\n[${byName('Name')} textbox Name = Pip] [${byName('Gift')} checkbox Gift (checked)] [${byName('Buy')} button Buy (disabled)] [${byName('Size')} combobox Size]\n[${byName('Large')} option Large (selected)]`);
  assert.equal(pageText([]), '');
  nodes.length = 0; node('RootWebArea', '', [node('navigation', '', [words('Menu')]), node('main', '', [words('Story')])]);
  assert.equal(pageText([nodes.at(-1), ...nodes.slice(0, -1)]), 'Story\n\nAround the main part:\nMenu');
  for (const args of [{ action: 'open', url: 'http://localhost:3000' }, { action: 'open', url: 'file:///config/a.html' }, { action: 'click', ref: 1 }, { action: 'type', ref: 1, text: '' }, { action: 'scroll', pages: -2 }, { action: 'tab', tab: 1 }, { action: 'read' }, { action: 'back' }]) checkBrowserAction(args);
  for (const args of [{ action: 'open', url: 'example.com' }, { action: 'open', url: 'javascript:alert(1)' }, { action: 'click' }, { action: 'click', ref: '1' }, { action: 'type', ref: 1 }, { action: 'select', ref: 1 }, { action: 'scroll', pages: 0 }, { action: 'tab' }, { action: 'exec' }]) assert.throws(() => checkBrowserAction(args));
});

test('screenshots follow the tool results they belong to, and only the latest are sent', async () => {
  const shot = (n: number) => ({ role: 'tool' as const, tool_call_id: `${n}`, content: `shot ${n}`, images: [`${n}`] });
  const asked = (...ids: number[]) => ({ role: 'assistant' as const, content: '', tool_calls: ids.map(id => ({ ...call('use_screen', {}), id: `${id}` })) });
  const model = { id: 'm', name: 'M', images: 10, context: 1e6, private: true };
  const sent = await withImages([asked(1), shot(1), asked(2, 3), shot(2), shot(3), asked(4), shot(4), { role: 'assistant', content: 'Done.' }], model, async name => Buffer.from(name));
  const brief = sent.map((m: any) => m.role === 'user' ? `image ${Buffer.from(m.content[1].image_url.url.split(',')[1], 'base64')}` : m.content || 'call');
  assert.deepEqual(brief, ['call', 'shot 1', 'call', 'shot 2', 'shot 3', 'image 2', 'image 3', 'call', 'shot 4', 'image 4', 'Done.']);
  assert.ok(sent.every((m: any) => !('images' in m)));
});

test('screen actions become exact pointer and key presses, and bad ones are refused', () => {
  const screen = { width: 100, height: 50, x: 10, y: 20 }, act = (args: object) => screenAction(args, screen).map(step => step.join(' '));
  assert.deepEqual(act({ action: 'look' }), []);
  assert.deepEqual(act({ action: 'click', x: 10.4, y: 20 }), ['mousemove 10 20 click 1']);
  assert.deepEqual(act({ action: 'scroll', x: 10, y: 20, notches: -3 }), ['mousemove 10 20 click --repeat 3 --delay 30 4']);
  assert.deepEqual(act({ action: 'type', text: '--help me\n\nBye\n' }), ['type --delay 12 -- --help me', 'key Return', 'key Return', 'type --delay 12 -- Bye', 'key Return']);
  assert.deepEqual(act({ action: 'key', text: 'ctrl+s Return' }), ['key -- ctrl+s Return']);
  // The pointer glides: it only ever goes towards its target, stays on the screen and ends exactly there.
  const [far] = act({ action: 'move', x: 99.9, y: 49.9 }), stops = [...far.matchAll(/mousemove (\d+) (\d+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
  assert.ok(stops.length > 3); assert.deepEqual(stops.at(-1), [99, 49]); assert.ok(stops.every(([x, y], i) => x < 100 && y < 50 && (!i || x >= stops[i - 1][0] && y >= stops[i - 1][1])));
  const [drag] = act({ action: 'drag', x: 10, y: 20, to_x: 90, to_y: 20 }); assert.match(drag, /^mousemove 10 20 mousedown 1 .+ mousemove 90 20 sleep 0\.1 mouseup 1$/);
  for (const args of [{ action: 'click', x: 100, y: 1 }, { action: 'click' }, { action: 'drag', x: 1, y: 1 }, { action: 'scroll', x: 1, y: 1 }, { action: 'type' }, { action: 'exec' }]) assert.throws(() => act(args));
});
