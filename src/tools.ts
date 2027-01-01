import { isUtf8 } from 'node:buffer';
import { existsSync } from 'node:fs';
import { chmod, lstat, mkdir, readFile, readdir, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { Message, ToolCall } from './types.ts';
import { BackgroundCommands, launch } from './commands.ts';
import { createDiff } from './diff.ts';
import type { McpTool } from './mcp.ts';
import type { PreparedMedia } from './media.ts';
import { askWeb } from './venice.ts';

export type Permission = 'write' | 'command' | 'page' | 'mcp' | 'image' | 'video';
export type PreparedTool = {
  call: ToolCall; name: string; args: any; root: string;
  approval: Permission | null; diff?: string; path?: string; before?: string; content?: string; created?: boolean; mode?: number; mcp?: McpTool; media?: PreparedMedia;
};
export type ToolResult = { content: string; activity: 'read' | 'build' | 'test' };

const string = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback;
export const schema = (properties: object, required: string[]) => ({ type: 'object', properties, required, additionalProperties: false });
export const definition = (name: string, description: string, parameters: object) => ({ type: 'function', function: { name, description, parameters } });
export const toolDefinitions = [
  definition('read_file', 'Read a UTF-8 text file inside the project.', schema({ path: { type: 'string' } }, ['path'])),
  definition('list_files', 'List files in a project directory.', schema({ path: { type: 'string' } }, ['path'])),
  definition('search_text', 'Recursively search literal text in project files.', schema({ query: { type: 'string' }, path: { type: 'string' } }, ['query'])),
  definition('edit_file', 'Replace one passage in an existing text file after the user approves the diff. old_text must match the file exactly, including whitespace, and appear only once; include surrounding lines to make it unique. Prefer this over write_file for existing files.', schema({ path: { type: 'string' }, old_text: { type: 'string' }, new_text: { type: 'string' } }, ['path', 'old_text', 'new_text'])),
  definition('write_file', 'Create a text file, or replace all of its content, after the user approves the diff.', schema({ path: { type: 'string' }, content: { type: 'string' } }, ['path', 'content'])),
  definition('run_command', 'Run an approved command as an argv array, without a shell. Set background to true for servers, watchers and anything else that does not end by itself, or that takes minutes: it returns a number after a few seconds and the command keeps running, even after your reply.', schema({ argv: { type: 'array', items: { type: 'string' } }, timeoutMs: { type: 'number' }, background: { type: 'boolean' } }, ['argv'])),
  definition('read_output', 'Look in the full output of a command, when its result was cut short. With find it gives the lines containing that text; otherwise it gives the part starting at from.', schema({ name: { type: 'string', description: 'The name given where the output was cut.' }, find: { type: 'string' }, from: { type: 'number', description: 'The character to start at.' } }, ['name'])),
  definition('check_command', 'Read what a background command has printed since you last checked, and whether it is still running.', schema({ id: { type: 'number' }, seconds: { type: 'number', description: 'Wait this long first, up to 60, or until the command ends.' } }, ['id'])),
  definition('stop_command', 'Stop a background command you started.', schema({ id: { type: 'number' } }, ['id'])),
  definition('web_search', 'Search the web. Returns up to five results with their addresses and matching text.', schema({ query: { type: 'string', description: 'At most 400 characters.' } }, ['query'])),
  definition('read_page', 'Read one public web page as text. Addresses the user gave you or that came from web results open straight away; the user is asked about any other.', schema({ url: { type: 'string' } }, ['url'])),
];
/** This and use_screen are only offered where the whole computer is Pip's. */
export const browserTool = definition('use_browser', 'Use the web browser on your screen directly. Does up to 20 actions in order, waiting for pages to load, then gives you the page as text, so a read at the end is not needed. Much quicker and surer than use_screen for anything on a web page. In the text, links read [number name] and other controls [number kind name]; pass the number as ref. Numbers belong to the page you were last shown, so end the call at an action that opens another page, back included. Put everything on one page into one call, such as filling in a whole form. For pictures, layout, or something on the page that is not in the text, use use_screen.', schema({
  actions: { type: 'array', minItems: 1, maxItems: 20, items: schema({
    action: { type: 'string', enum: ['open', 'read', 'click', 'type', 'select', 'scroll', 'back', 'tab'], description: 'type replaces what is in a box. select picks from a combobox or listbox. read only looks.' },
    url: { type: 'string', description: 'For open: a full address, also file:// or a local server.' },
    ref: { type: 'number' },
    text: { type: 'string', description: 'For type, the text. For select, the name of the choice.' },
    enter: { type: 'boolean', description: 'Press Return after typing.' },
    pages: { type: 'number', description: 'How many screens to scroll: positive is down, negative is up. Only needed when a page loads more as it is scrolled.' },
    tab: { type: 'number', description: 'Which tab to switch to, from the list of tabs.' },
    from: { type: 'number', description: 'For read: the character to go on from in a long page. Each read in a call gives its own part.' },
    seconds: { type: 'number', description: 'Wait this long after the action, up to 30. Only for when something was still missing.' },
  }, ['action']) },
}, ['actions']));
export const screenTool = definition('use_screen', 'See and use your own screen. Does up to 20 actions in order, then shows you one screenshot of the result. Positions are pixels in the latest screenshot. Every call takes seconds, so put everything you can already foresee into one: click a field, type, press Return. End the call where you need to see what happened before you can go on, such as a menu or window whose contents you do not know yet.', schema({
  actions: { type: 'array', minItems: 1, maxItems: 20, items: schema({
    action: { type: 'string', enum: ['look', 'click', 'double_click', 'right_click', 'move', 'drag', 'scroll', 'type', 'key'] },
    x: { type: 'number' }, y: { type: 'number' }, to_x: { type: 'number', description: 'Where a drag ends.' }, to_y: { type: 'number' },
    notches: { type: 'number', description: 'How far to scroll: positive is down, negative is up.' },
    text: { type: 'string', description: 'For type, the text, which may have several lines. For key, names such as Return, ctrl+s or alt+F4, separated by spaces when there are several.' },
    seconds: { type: 'number', description: 'Wait this long after the action, up to 30, when something needs time to open.' },
  }, ['action']) },
}, ['actions']));
/** Only offered when the user has switched a skill on. */
export const skillTool = definition('load_skill', 'Load one of the skills the user switched on: instructions for a particular kind of work. Without file it gives the instructions, the skill\'s folder and a list of its other files. With file it gives that one text file. To run a script that comes with a skill, use run_command with its full path.', schema({ name: { type: 'string' }, file: { type: 'string', description: 'A path from the list of the skill\'s files.' } }, ['name']));
/** Not offered to the helper itself. */
export const helperTool = definition('ask_helper', 'Give a whole job to Squeak, your helper: a second cat with a chat of its own, who works in the background while you carry on. Only the report comes back, so use this for work that would read or print a lot, such as exploring a big project, researching something or a long run of commands. Do small jobs yourself. Squeak cannot see this chat: put everything needed in task, and say what the report should contain. The job is then his: never do or check any of it yourself meanwhile. The report arrives by itself as a message, which starts a new reply if yours has ended, so end your reply unless the user asked for something else as well.', schema({
  title: { type: 'string', description: 'The job in a few words, for the user.' }, task: { type: 'string', description: 'Full instructions.' },
  helper: { type: 'string', description: 'Only to follow up: the helper number from an earlier job, whose chat Squeak then remembers.' },
}, ['title', 'task']));
export const planTools = toolDefinitions.filter(tool => ['read_file', 'list_files', 'search_text', 'web_search', 'read_page', 'read_output', 'check_command'].includes(tool.function.name));

const SHOWN = [1_500, 2_500];
/** The start and end of long output, since everything a command prints is sent again with each step. */
export async function shorten(output: string, save: (text: string) => Promise<string>) {
  const [start, end] = SHOWN;
  if (output.length <= start + end) return output;
  return `${output.slice(0, start)}\n[… ${(output.length - start - end).toLocaleString('en-GB')} characters left out. read_output finds them under the name ${await save(output)} …]\n${output.slice(-end)}`.toWellFormed();
}
export async function readOutput({ name, find, from }: { name?: unknown; find?: unknown; from?: unknown }, read: (name: string) => Promise<string>) {
  const text = /^[0-9a-f]{64}$/.test(String(name)) ? await read(String(name)).catch(() => null) : null, part = 10_000;
  if (text === null) throw new Error('There is no saved output with that name.');
  if (typeof find === 'string' && find) {
    const found = text.split('\n').flatMap((line, index) => line.includes(find) ? [`${index + 1}: ${line.slice(0, 500)}`] : []);
    return `${found.slice(0, 100).join('\n') || 'No line has that text.'}${found.length > 100 ? `\n[${found.length - 100} more lines have it.]` : ''}`.toWellFormed();
  }
  const start = Math.max(0, Math.floor(Number(from) || 0)), next = start + part;
  return `${text.slice(start, next) || 'The output ends before that.'}${next < text.length ? `\n[Goes on from ${next}, of ${text.length} characters.]` : ''}`.toWellFormed();
}

/** Whether a command runs a project's tests, so Pip can react to the outcome. A guess that only changes what he does in his room. */
export function runsTests(argv: string[]) {
  const [program, ...rest] = argv, name = program.split('/').at(-1)!;
  if (/^(vitest|jest|pytest|mocha|rspec|phpunit|ctest)$/.test(name)) return true;
  return /^(npm|pnpm|yarn|bun|npx|node|deno|cargo|go|dotnet|make|mvn|gradlew?|swift|uv|python[\d.]*)$/.test(name)
    && !rest.some(part => /^(install|add|i|remove|uninstall)$/.test(part)) && rest.some(part => /^(--?)?(test|vitest|jest|pytest|mocha)(:.+)?$/.test(part));
}

export function inside(root: string, path: string) {
  const rel = relative(root, path);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}
export async function contained(root: string, requested: string, allowMissing = false) {
  const base = await realpath(root);
  let path = resolve(base, requested || '.');
  try { path = await realpath(path); }
  catch (error) {
    if (!allowMissing || error.code !== 'ENOENT') throw new Error(`Path not found: ${requested}`);
    // The nearest folder that exists must be inside the project. The missing folders are made when the file is written.
    let parent = dirname(path);
    while (!existsSync(parent) && parent !== dirname(parent)) parent = dirname(parent);
    if (parent === path || !inside(base, await realpath(parent))) throw new Error('Path is outside the project root.');
    return { base, path };
  }
  if (!inside(base, path)) throw new Error('Path is outside the project root.');
  return { base, path };
}
export async function readText(path: string) {
  const info = await stat(path);
  if (!info.isFile()) throw new Error('Path is not a file.');
  if (info.size > 1_000_000) throw new Error('File is larger than 1 MB.');
  const buffer = await readFile(path);
  if (buffer.includes(0)) throw new Error('File is binary.');
  if (!isUtf8(buffer)) throw new Error('File is not UTF-8 text.');
  return buffer.toString('utf8');
}
const address = (text: string) => { const url = new URL(text); url.hash = ''; return url.href; };
/** Addresses the user typed or a web result contained. Any other could be made up to carry project text out of the computer. */
export function knownAddresses(messages: Message[]) {
  const text = messages.filter(message => (message.role === 'user' && !message.from) || ['web_search', 'read_page'].includes(message.name || '')).map(message => message.content).join('\n');
  const links = (text.match(/https?:\/\/[^\s<>"'`()[\]{}\\|]+/g) || []).map(link => link.replace(/[.,;:!?*_]+$/, ''));
  return new Set(links.filter(link => URL.canParse(link)).map(address));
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

/** Files and folders whose path contains the query, best match first. Folders end in a slash. */
export async function findFiles(root: string, query: string) {
  const found: string[] = [], folders = [''], needle = query.toLowerCase();
  for (const folder of folders) {
    // shortcut: looks at the first 20,000 paths, nearest folders first; keep an index if bigger projects miss files.
    if (found.length >= 20_000) break;
    for (const entry of await readdir(resolve(root, folder), { withFileTypes: true }).catch(() => [])) {
      if (['.git', 'node_modules', '.DS_Store'].includes(entry.name)) continue;
      if (entry.isDirectory()) { folders.push(`${folder}${entry.name}/`); found.push(`${folder}${entry.name}/`); }
      else if (entry.isFile()) found.push(folder + entry.name);
    }
  }
  const rank = (path: string) => { const name = path.toLowerCase().split('/').filter(Boolean).at(-1)!; return name.startsWith(needle) ? 0 : name.includes(needle) ? 1 : 2; };
  return found.filter(path => path.toLowerCase().includes(needle)).sort((a, b) => rank(a) - rank(b) || a.length - b.length || a.localeCompare(b)).slice(0, 8);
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
  if (prepared.name === 'write_file' || prepared.name === 'edit_file') {
    const { path } = await contained(root, string(args.path), prepared.name === 'write_file');
    const before = await readText(path).catch(error => error.code === 'ENOENT' || /not found/i.test(error.message) ? '' : Promise.reject(error));
    let content = args.content;
    if (prepared.name === 'edit_file') {
      if (typeof args.old_text !== 'string' || !args.old_text || typeof args.new_text !== 'string') throw new Error('edit_file needs a non-empty old_text and a new_text string.');
      const parts = before.split(args.old_text);
      if (parts.length === 1) throw new Error('old_text was not found in the file. Read the file again and copy the passage exactly.');
      if (parts.length > 2) throw new Error('old_text appears more than once. Include surrounding lines to make it unique.');
      content = parts.join(args.new_text);
    }
    if (typeof content !== 'string') throw new Error('write_file content must be a string.');
    if (content.length > 1_000_000) throw new Error('The file would exceed 1 MB.');
    prepared.content = content; prepared.approval = 'write'; prepared.path = path; prepared.before = before;
    prepared.mode = await stat(path).then(info => info.mode & 0o777).catch(() => { prepared.created = true; return 0o600; });
    prepared.diff = createDiff(relative(root, path), before, content);
  } else if (prepared.name === 'run_command') {
    if (!Array.isArray(args.argv) || !args.argv.length || args.argv.some((x: unknown) => typeof x !== 'string')) throw new Error('run_command argv must be a non-empty string array.');
    prepared.approval = 'command';
  } else if (prepared.name === 'read_page') {
    if (!URL.canParse(args.url) || !/^https?:/i.test(args.url)) throw new Error('read_page needs a full address starting with http:// or https://.');
    args.url = address(args.url); prepared.approval = 'page';
  }
  return prepared;
}

async function command(prepared: PreparedTool, signal: AbortSignal, onOutput: (text: string) => void): Promise<string> {
  let output = '';
  const { terminate, ended } = launch(prepared.args.argv, prepared.root, text => { if (output.length < 100_000) output += text; onOutput(text); });
  const timeout = setTimeout(() => { output += '\nCommand timed out.'; terminate(); }, Math.min(Math.max(Number(prepared.args.timeoutMs) || 120_000, 1), 600_000));
  const abort = () => { output += '\nCommand cancelled.'; terminate(); };
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  const code = await ended;
  clearTimeout(timeout); signal.removeEventListener('abort', abort);
  return `${output.trim()}\nExit code: ${code ?? 'cancelled'}`.trim();
}

async function replaceFile(path: string, content: string, mode: number) {
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, content, { flag: 'wx', mode });
  await chmod(temporary, mode);
  await rename(temporary, path);
}

/** Puts a file back to `before`, or removes it when `before` is null, but only while `isUntouched` accepts its content. */
export async function restoreFile(root: string, requested: string, before: string | null, isUntouched: (current: string) => boolean) {
  const { path } = await contained(root, requested, true);
  const current = await readText(path).catch(() => null);
  if (current === null || !isUntouched(current)) throw new Error(`${requested} has changed since that edit, so undoing it could lose work. Nothing was changed.`);
  if (before === null) await unlink(path);
  else await replaceFile(path, before, (await stat(path)).mode & 0o777);
}

export async function executePrepared(prepared: PreparedTool, signal: AbortSignal, onOutput: (text: string) => void = () => {}, commands = new BackgroundCommands()): Promise<ToolResult> {
  if (signal.aborted) throw signal.reason;
  const { name, args, root } = prepared;
  if (name === 'read_file') {
    const { path } = await contained(root, string(args.path));
    const text = await readText(path), limit = 100_000;
    const note = `\n[Cut short: first ${limit.toLocaleString('en-GB')} of ${text.length.toLocaleString('en-GB')} characters. Find the rest with search_text and change it with edit_file, not write_file.]`;
    return { content: text.length > limit ? text.slice(0, limit) + note : text, activity: 'read' };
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
  if (name === 'web_search') {
    if (typeof args.query !== 'string' || !args.query.trim()) throw new Error('web_search query must not be empty.');
    const { results } = await askWeb('search', { query: args.query, limit: 5 }, signal);
    return { content: results.map((result: any) => [`${result.title}${result.date ? ` (${result.date})` : ''}`, result.url, result.content.slice(0, 4000)].join('\n')).join('\n\n') || 'No results.', activity: 'read' };
  }
  if (name === 'read_page') {
    const { content } = await askWeb('scrape', { url: args.url }, signal), limit = 50_000;
    return { content: `${args.url}\n\n${content.slice(0, limit)}${content.length > limit ? `\n[Cut short: first ${limit.toLocaleString('en-GB')} of ${content.length.toLocaleString('en-GB')} characters.]` : ''}`, activity: 'read' };
  }
  if (name === 'write_file' || name === 'edit_file') {
    const { path } = await contained(root, string(args.path), true);
    // A new file may need folders made for it, as write_file is allowed to create a missing folder.
    await mkdir(dirname(path), { recursive: true });
    const current = await readFile(path, 'utf8').catch(error => error.code === 'ENOENT' ? '' : Promise.reject(error));
    if (current !== prepared.before) throw new Error('File changed since approval; review a new diff before writing.');
    await replaceFile(path, prepared.content!, prepared.mode ?? 0o600);
    return { content: `Wrote ${relative(root, path)}.`, activity: 'build' };
  }
  if (name === 'run_command' && args.background === true) return { content: await commands.start(args.argv, root, signal), activity: 'test' };
  if (name === 'check_command') return { content: await commands.check(args.id, Number(args.seconds) || 0, signal), activity: 'read' };
  if (name === 'stop_command') { await commands.stop(args.id); return { content: await commands.check(args.id, 0, signal), activity: 'read' }; }
  if (name === 'run_command') return { content: await command(prepared, signal, onOutput), activity: 'test' };
  return { content: `Unknown tool: ${name}`, activity: 'read' };
}
