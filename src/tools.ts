import { spawn } from 'node:child_process';
import { chmod, lstat, readFile, readdir, realpath, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { ToolCall } from './types.ts';
import { createDiff } from './diff.ts';

export type PreparedTool = {
  call: ToolCall; name: string; args: any; root: string;
  approval: 'write' | 'command' | null; diff?: string; path?: string; before?: string; mode?: number;
};
export type ToolResult = { content: string; activity: 'read' | 'build' | 'test' };

const string = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback;
const schema = (properties: object, required: string[]) => ({ type: 'object', properties, required, additionalProperties: false });
const definition = (name: string, description: string, parameters: object) => ({ type: 'function', function: { name, description, parameters } });
export const toolDefinitions = [
  definition('read_file', 'Read a UTF-8 text file inside the project.', schema({ path: { type: 'string' } }, ['path'])),
  definition('list_files', 'List files in a project directory.', schema({ path: { type: 'string' } }, ['path'])),
  definition('search_text', 'Recursively search literal text in project files.', schema({ query: { type: 'string' }, path: { type: 'string' } }, ['query'])),
  definition('write_file', 'Replace a text file after the user approves the diff.', schema({ path: { type: 'string' }, content: { type: 'string' } }, ['path', 'content'])),
  definition('run_command', 'Run an approved command as an argv array, without a shell.', schema({ argv: { type: 'array', items: { type: 'string' } }, timeoutMs: { type: 'number' } }, ['argv'])),
];

function inside(root: string, path: string) {
  const rel = relative(root, path);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}
async function contained(root: string, requested: string, allowMissing = false) {
  const base = await realpath(root);
  let path = resolve(base, requested || '.');
  try { path = await realpath(path); }
  catch (error) {
    if (!allowMissing || error.code !== 'ENOENT') throw new Error(`Path not found: ${requested}`);
    const parent = await realpath(dirname(path)).catch(() => { throw new Error(`Parent not found: ${dirname(requested)}`); });
    if (!inside(base, parent)) throw new Error('Path is outside the project root.');
    return { base, path };
  }
  if (!inside(base, path)) throw new Error('Path is outside the project root.');
  return { base, path };
}
async function readText(path: string) {
  const info = await stat(path);
  if (!info.isFile()) throw new Error('Path is not a file.');
  if (info.size > 1_000_000) throw new Error('File is larger than 1 MB.');
  const buffer = await readFile(path);
  if (buffer.includes(0)) throw new Error('File is binary.');
  return buffer.toString('utf8');
}
async function search(root: string, query: string) {
  const results: string[] = [];
  async function visit(directory: string) {
    if (results.length >= 100) return;
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const path = resolve(directory, entry.name);
      const info = await lstat(path);
      if (info.isSymbolicLink()) continue;
      if (info.isDirectory()) await visit(path);
      else if (info.isFile() && info.size <= 1_000_000) {
        const text = await readText(path).catch(() => null);
        if (text === null) continue;
        text.split('\n').forEach((line, i) => {
          if (results.length < 100 && line.includes(query)) results.push(`${relative(root, path)}:${i + 1}:${line.slice(0, 500)}`);
        });
      }
      if (results.length >= 100) break;
    }
  }
  await visit(root); return results.join('\n') || 'No matches.';
}

export async function prepareTool(call: ToolCall, root: string, signal = new AbortController().signal): Promise<PreparedTool> {
  if (signal.aborted) throw signal.reason;
  let args: any;
  try { args = JSON.parse(call.function.arguments || '{}'); }
  catch { throw new Error('Tool arguments must be valid JSON.'); }
  if (!args || Array.isArray(args) || typeof args !== 'object') throw new Error('Tool arguments must be an object.');
  const prepared: PreparedTool = { call, name: call.function.name, args, root, approval: null };
  if (prepared.name === 'read_file' || prepared.name === 'list_files') await contained(root, string(args.path, '.'));
  if (prepared.name === 'search_text') await contained(root, string(args.path, '.'));
  if (prepared.name === 'write_file') {
    const { path } = await contained(root, string(args.path), true);
    const before = await readText(path).catch(error => error.code === 'ENOENT' || /not found/i.test(error.message) ? '' : Promise.reject(error));
    if (typeof args.content !== 'string') throw new Error('write_file content must be a string.');
    if (args.content.length > 1_000_000) throw new Error('write_file content exceeds 1 MB.');
    prepared.approval = 'write'; prepared.path = path; prepared.before = before;
    prepared.mode = await stat(path).then(info => info.mode & 0o777).catch(() => 0o600);
    prepared.diff = createDiff(relative(root, path), before, args.content);
  } else if (prepared.name === 'run_command') {
    if (!Array.isArray(args.argv) || !args.argv.length || args.argv.some((x: unknown) => typeof x !== 'string')) throw new Error('run_command argv must be a non-empty string array.');
    prepared.approval = 'command';
  }
  return prepared;
}

async function command(prepared: PreparedTool, signal: AbortSignal, onOutput: (text: string) => void): Promise<string> {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(VENICE_|.*(?:API_KEY|TOKEN|SECRET|PASSWORD|KEY|PAT|CREDENTIAL))/i.test(key) && !/^(PATH|XDG_|HOME|USER|SHELL|TERM)/i.test(key)) delete env[key];
  return new Promise(resolveResult => {
    const child = spawn(prepared.args.argv[0], prepared.args.argv.slice(1), { cwd: prepared.root, env, shell: false, detached: true });
    let output = '', settled = false;
    const terminate = () => {
      if (!child.pid) return;
      try { process.kill(-child.pid, 'SIGTERM'); } catch {}
      // Not unref'd: a quitting server must live long enough to finish this.
      setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 500);
    };
    const timeout = setTimeout(() => { output += '\nCommand timed out.'; terminate(); }, Math.min(Math.max(Number(prepared.args.timeoutMs) || 120_000, 1), 600_000));
    const abort = () => { output += '\nCommand cancelled.'; terminate(); };
    signal.addEventListener('abort', abort, { once: true });
    const append = (data: Buffer) => { if (output.length < 100_000) output += data.toString(); onOutput(data.toString()); };
    child.stdout.on('data', append); child.stderr.on('data', append);
    let code: number | null = null;
    const finish = () => {
      if (settled) return; settled = true; clearTimeout(timeout); signal.removeEventListener('abort', abort);
      resolveResult(`${output.trim()}\nExit code: ${code ?? 'cancelled'}`.trim());
    };
    child.on('error', error => { output += `\n${error.message}`; finish(); });
    child.on('exit', exitCode => { code = exitCode; child.stdout.destroy(); child.stderr.destroy(); finish(); });
    if (signal.aborted) abort();
  });
}

export async function executePrepared(prepared: PreparedTool, signal: AbortSignal, onOutput: (text: string) => void = () => {}): Promise<ToolResult> {
  if (signal.aborted) throw signal.reason;
  const { name, args, root } = prepared;
  if (name === 'read_file') {
    const { path } = await contained(root, string(args.path));
    return { content: (await readText(path)).slice(0, 100_000), activity: 'read' };
  }
  if (name === 'list_files') {
    const { path } = await contained(root, string(args.path, '.'));
    const entries = await readdir(path, { withFileTypes: true });
    return { content: entries.map(e => `${e.name}${e.isDirectory() ? '/' : ''}`).join('\n').slice(0, 100_000), activity: 'read' };
  }
  if (name === 'search_text') {
    if (typeof args.query !== 'string' || !args.query) throw new Error('search_text query must not be empty.');
    const { path } = await contained(root, string(args.path, '.'));
    if (!(await stat(path)).isDirectory()) throw new Error('search_text path must be a directory.');
    return { content: await search(path, args.query), activity: 'read' };
  }
  if (name === 'write_file') {
    const { path } = await contained(root, string(args.path), true);
    if (!(await stat(dirname(path))).isDirectory()) throw new Error('Parent is not a directory.');
    const current = await readFile(path, 'utf8').catch(error => error.code === 'ENOENT' ? '' : Promise.reject(error));
    if (current !== prepared.before) throw new Error('File changed since approval; review a new diff before writing.');
    const temporary = `${path}.${process.pid}.tmp`;
    await writeFile(temporary, args.content, { flag: 'wx', mode: prepared.mode ?? 0o600 });
    await chmod(temporary, prepared.mode ?? 0o600);
    await rename(temporary, path);
    return { content: `Wrote ${relative(root, path)}.`, activity: 'build' };
  }
  if (name === 'run_command') return { content: await command(prepared, signal, onOutput), activity: 'test' };
  return { content: `Unknown tool: ${name}`, activity: 'read' };
}
