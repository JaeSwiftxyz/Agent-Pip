import { resolve } from 'node:path';
import { SessionStore } from './store.ts';
import { AgentEngine } from './engine.ts';

type CliIO = {
  cwd?: string;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  engineFactory?: (store: SessionStore) => any;
};

export async function runCli(argv: string[], io: CliIO): Promise<number> {
  let root = io.cwd || process.cwd(), sessionId = '', approveWrites = false, approveCommands = false;
  const prompts: string[] = [];
  if (argv.includes('--help') || argv.includes('-h')) {
    io.stdout('Agent Pip\n\nagent-pip run [--root path] [--session id] [--approve-writes] [--approve-commands] "prompt"\n\nReplies go to stdout; tool events go to stderr.\n'); return 0;
  }
  const args = argv[0] === 'run' ? argv.slice(1) : argv;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--root') root = resolve(args[++i] || '');
    else if (arg === '--session') sessionId = args[++i] || '';
    else if (arg === '--approve-writes') approveWrites = true;
    else if (arg === '--approve-commands') approveCommands = true;
    else if (arg.startsWith('--')) { io.stderr(`Unknown option: ${arg}\n`); return 1; }
    else prompts.push(arg);
  }
  const prompt = prompts.join(' ').trim();
  if (!prompt) { io.stderr('Provide a prompt. Try agent-pip run "Explain this project".\n'); return 1; }
  const store = new SessionStore();
  let engine: any;
  try {
    const session = sessionId ? await store.get(sessionId) : await store.create(root);
    engine = io.engineFactory ? io.engineFactory(store) : new AgentEngine(store);
    io.stderr(`Workshop: ${session.id}\nProject: ${session.root}\n`);
    let lastMessage = 0;
    const stop = () => { void engine.stop(session.id); };
    process.once('SIGINT', stop);
    let watching = false;
    const timer = setInterval(async () => {
      if (watching) return; watching = true;
      try {
        const current = await store.snapshot(session.id);
        for (const event of current.events.slice(lastMessage)) {
          if (event.type === 'activity') io.stderr(`Pip: ${event.text}\n`);
              if (event.type === 'permission') io.stderr(`Approval needed: ${event.data.kind}. ${event.data.diff || event.data.tool}\n`);
          if (event.type === 'approval') io.stderr(`Approval ${event.data.allow ? 'allowed' : 'denied'}: ${event.data.id}\n`);
          lastMessage = event.id;
        }
      } catch { /* A concurrent final read must not fail a completed run. */ }
      finally { watching = false; }
    }, 100);
    timer.unref();
    await engine.prompt(session.id, prompt, { approveWrites, approveCommands, interactive: false });
    process.removeListener('SIGINT', stop); clearInterval(timer);
    const saved = await store.get(session.id);
    const answer = [...saved.messages].reverse().find(m => m.role === 'assistant' && m.content);
    if (answer) io.stdout(`${answer.content}\n`);
    const error = [...saved.events].reverse().find(e => e.type === 'error');
    if (error) { io.stderr(`${error.text}\n`); return 1; }
    return 0;
  } catch (error) { io.stderr(`${error instanceof Error ? error.message : String(error)}\n`); return 1; }
  // Anything left running in the background would outlive this command.
  finally { await engine?.stopAll?.(); }
}
