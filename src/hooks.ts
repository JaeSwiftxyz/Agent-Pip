import { launch } from './commands.ts';

export const HOOK_EVENTS = ['session-start', 'before-tool', 'after-tool', 'before-compaction'] as const;
export const HOOK_TOOLS = ['any', 'edits', 'commands'] as const;
/** A command the user wants run by itself. `tools` narrows the two tool events. */
export type Hook = { event: typeof HOOK_EVENTS[number]; tools: typeof HOOK_TOOLS[number]; command: string; on: boolean };
export type HookResult = { command: string; code: number | null; output: string };
type About = { root: string; session: string; tool?: string; args?: any; file?: string; result?: string };

const groups: Record<Hook['tools'], string[] | null> = { any: null, edits: ['write_file', 'edit_file'], commands: ['run_command'] };
export const shell = (command: string) => process.platform === 'win32' ? ['cmd', '/d', '/s', '/c', command] : ['/bin/sh', '-c', command];

/** Runs the hooks for one moment, in order. Before a tool, the first to fail is the last to run. */
export async function runHooks(hooks: Hook[], event: Hook['event'], about: About, signal: AbortSignal, timeout = 60_000, onStart: (command: string) => void = () => {}): Promise<HookResult[]> {
  const { root, tool, args, file } = about, results: HookResult[] = [];
  for (const hook of hooks) {
    if (!hook.on || hook.event !== event || (tool && groups[hook.tools] && !groups[hook.tools]!.includes(tool))) continue;
    signal.throwIfAborted(); onStart(hook.command);
    let output = '', late = false;
    const env = { PIP_EVENT: event, PIP_PROJECT: root, PIP_TOOL: tool || '', PIP_FILE: file || '', PIP_COMMAND: Array.isArray(args?.argv) ? args.argv.join(' ') : '' };
    const { terminate, ended } = launch(shell(hook.command), root, text => { if (output.length < 20_000) output += text; }, { env, input: JSON.stringify({ event, ...about }) });
    const timer = setTimeout(() => { late = true; terminate(); }, timeout); signal.addEventListener('abort', terminate, { once: true });
    const code = await ended;
    clearTimeout(timer); signal.removeEventListener('abort', terminate); signal.throwIfAborted();
    results.push({ command: hook.command, code: late ? null : code, output: `${output.slice(0, 20_000).trim()}${late ? '\nIt took too long and was stopped.' : ''}`.trim() });
    if (event === 'before-tool' && results.at(-1)!.code !== 0) break;
  }
  return results;
}

/** What Pip is told. A hook that worked and printed nothing is not worth mentioning. */
export const hookNotes = (results: HookResult[]) => results.filter(({ code, output }) => output || code !== 0).map(({ command, code, output }) => `\n\nThe user's hook (${command}) printed:\n${output || '(nothing)'}${code === 0 ? '' : `\nExit code: ${code ?? 'none'}`}`).join('');
