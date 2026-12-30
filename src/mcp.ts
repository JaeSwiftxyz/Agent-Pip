import { homedir } from 'node:os';
import { delimiter, dirname } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { launch } from './commands.ts';
import { shell } from './hooks.ts';
import { fingerprint, type SessionStore } from './store.ts';

const MODERN = '2026-07-28', LEGACY = '2025-11-25', START_TIME = 60_000, CALL_TIME = 600_000;
// `plan` is allow, in Plan mode too.
const RULES = ['ask', 'allow', 'plan', 'off'] as const;
export type McpRule = typeof RULES[number];
type NewServer = { name: string; command: string; env: Record<string, string> };
/** `rules` leaves out tools that ask. An allowed tool is allowed as it was described then, which `as` stands for. */
export type McpServer = NewServer & { on: boolean; rules: Record<string, { rule: 'allow' | 'plan'; as: string } | { rule: 'off' }> };
type Listed = { tool: string; definition: { type: 'function'; function: { name: string; description: string; parameters: object } } };
export type McpTool = Listed & { id: string; server: string; rule: McpRule };

const quote = (part: string) => /^[\w@%+=:,./-]+$/.test(part) ? part : `'${part.replaceAll("'", "'\\''")}'`;
const isObject = (value: any) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function cleanServer({ name, command, env }: NewServer): NewServer {
  // No double underscores, which separate the parts of a tool's name.
  const clean = String(name ?? '').trim().replace(/[^A-Za-z0-9_-]+/g, '-').replace(/__+/g, '_').replace(/^[-_]+|[-_]+$/g, '').slice(0, 30).replace(/[-_]+$/, '');
  if (!clean) throw new Error('Give the server a name, using letters and numbers.');
  if (typeof command !== 'string' || !command.trim()) throw new Error(`${clean} needs a command to start it.`);
  for (const key of Object.keys(env)) if (!/^[A-Za-z_]\w*$/.test(key)) throw new Error(`“${key}” can’t be the name of a key. Use letters, numbers and underscores.`);
  return { name: clean, command: command.trim(), env };
}
export const isServerJson = (text: string) => /^\s*(\{|"[^"]*"\s*:)/.test(text);
/** Reads the JSON block that a server's instructions give for other apps. */
export function readServers(text: string): NewServer[] {
  let data: any;
  try { data = JSON.parse(text.trim().startsWith('"') ? `{${text.trim().replace(/,$/, '')}}` : text); }
  catch { throw new Error('That JSON is incomplete or has a mistake in it. Copy the whole block.'); }
  const servers = data?.mcpServers || data?.servers || data?.mcp?.servers || data?.mcp || data;
  if (!isObject(servers) || !Object.keys(servers).length) throw new Error('There are no MCP servers in that JSON.');
  return Object.entries<any>(servers).map(([name, server]) => {
    if (server?.url || server?.serverUrl || server?.httpUrl) throw new Error(`${name} runs on another computer. Pip can only use servers that run on his own for now.`);
    const command = Array.isArray(server?.command) ? server.command.map(String).map(quote).join(' ')
      : typeof server?.command === 'string' && Array.isArray(server.args) ? [server.command, ...server.args.map(String)].map(quote).join(' ') : server?.command;
    const env = server?.env || server?.environment || {};
    if (!isObject(env)) throw new Error(`The keys for ${name} are not a list of names and values.`);
    return cleanServer({ name, command, env: Object.fromEntries(Object.entries(env).map(([key, value]) => [key, String(value)])) });
  });
}
/** Reads keys typed as NAME=value, one on each line. */
export function readKeys(text: string): Record<string, string> {
  return Object.fromEntries(text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#')).map(line => {
    const at = line.indexOf('='); if (at < 1) throw new Error('Write each key as NAME=value, one on each line.');
    return [line.slice(0, at).trim(), line.slice(at + 1).trim().replace(/^(["'])(.*)\1$/, '$2')];
  }));
}

/** One running server. It speaks the 2026-07-28 protocol, or the older kind that starts with a handshake. */
class Connection {
  status: 'starting' | 'ready' | 'failed' | 'stopped' = 'starting';
  error = '';
  tools: Listed[] = [];
  readonly opened: Promise<void>;
  private server: McpServer;
  private process!: ReturnType<typeof launch>;
  private running = false;
  private closed = false;
  private modern = false;
  private count = 0;
  private buffer = '';
  private log = '';
  private waiting = new Map<number, { resolve: (result: any) => void; reject: (error: Error) => void }>();
  constructor(server: McpServer) { this.server = server; this.opened = this.open(); }

  private async open() {
    try {
      this.start();
      try { await this.greet(); }
      catch (error) {
        // Some older servers give up when asked anything before the handshake.
        if (this.running || this.closed) throw error;
        this.start(); await this.shakeHands();
      }
      this.tools = await this.listTools(); this.status = 'ready';
    } catch (error) {
      const missing = /\b(npx|node|uvx): (command )?not found/.exec(this.log)?.[1];
      this.status = 'failed'; this.error = [missing ? `This needs ${missing === 'uvx' ? 'uv, from docs.astral.sh/uv' : 'Node.js, from nodejs.org'}. Install it on the computer Pip is using, then open Agent Pip again.` : error.message, this.log.trim().slice(-1500)].filter(Boolean).join('\n');
      await this.close();
    }
  }
  private start() {
    this.buffer = ''; this.log = '';
    const own = this.process = launch(shell(this.server.command), homedir(), (text, isError) => { if (isError) this.log = (this.log + text).slice(-4000); else this.read(text); },
      // Pip's own Node first, where there is one: many servers need a newer Node than a system comes with.
      { env: { PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH}`, ...this.server.env } });
    this.running = true;
    void own.ended.then(() => {
      this.running = false; if (this.status === 'ready') this.status = 'stopped';
      for (const { reject } of [...this.waiting.values()]) reject(new Error(`The MCP server ${this.server.name} stopped.`));
    });
  }
  private read(text: string) {
    this.buffer += text;
    if (this.buffer.length > 20_000_000) { this.buffer = ''; this.log += '\nIt sent more than 20 MB at once.'; this.process.terminate(); return; }
    if (!text.includes('\n')) return;
    const lines = this.buffer.split('\n'); this.buffer = lines.pop()!;
    for (const line of lines) {
      let message: any;
      // Some servers print a greeting where only messages belong.
      try { message = JSON.parse(line); } catch { this.log = `${this.log}${line}\n`.slice(-4000); continue; }
      for (const one of [message].flat()) if (isObject(one)) this.receive(one);
    }
  }
  private receive({ id, method, result, error }: any) {
    if (method) {
      // Only older servers ask things of Pip, and he offers them nothing but a sign of life.
      if (id !== undefined && !this.modern) this.send(method === 'ping' ? { id, result: {} } : { id, error: { code: -32601, message: 'Not supported.' } });
      return;
    }
    const waiting = this.waiting.get(id); if (!waiting) return;
    if (error) waiting.reject(Object.assign(new Error(String(error.message || 'The MCP server gave an error.')), { code: error.code, data: error.data })); else waiting.resolve(result || {});
  }
  private send(message: object) { if (this.running) this.process.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`); }
  private request(method: string, params: object = {}, timeout = START_TIME, signal?: AbortSignal): Promise<any> {
    if (!this.running) return Promise.reject(new Error(`The MCP server ${this.server.name} stopped.`));
    if (signal?.aborted) return Promise.reject(signal.reason);
    const id = ++this.count, meta = { 'io.modelcontextprotocol/protocolVersion': MODERN, 'io.modelcontextprotocol/clientInfo': { name: 'agent-pip', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} };
    const answer = new Promise<any>((resolve, reject) => { this.waiting.set(id, { resolve, reject }); });
    const giveUp = (reason: Error) => {
      // The handshake must not be cancelled.
      if (method.startsWith('tools/')) this.send({ method: 'notifications/cancelled', params: { requestId: id } });
      this.waiting.get(id)?.reject(reason);
    };
    const timer = setTimeout(() => giveUp(new Error(`The MCP server ${this.server.name} did not answer within ${Math.round(timeout / 1000)} seconds.`)), timeout), abort = () => giveUp(signal!.reason);
    signal?.addEventListener('abort', abort, { once: true });
    this.send({ id, method, params: this.modern || method === 'server/discover' ? { ...params, _meta: meta } : params });
    return answer.finally(() => { this.waiting.delete(id); clearTimeout(timer); signal?.removeEventListener('abort', abort); });
  }
  private async greet() {
    // -32022 is how a newer server says it does not speak this version. Any other error means an older one.
    const asked = this.request('server/discover').then(result => result.supportedVersions, error => { if (error.code === -32022) return error.data?.supported || []; throw error; });
    let versions = await Promise.race([asked.catch(() => null), pause(3000, 'late')]);
    // Silence is an older server, or one still starting up. Whichever question is answered first decides.
    if (versions === 'late') {
      let failure!: Error; const hands = this.shakeHands().then(() => 'older', error => { failure = error; throw error; });
      versions = await Promise.any([asked, hands]).catch(() => { throw failure; });
      if (versions === 'older') return;
    }
    if (Array.isArray(versions) && versions.includes(MODERN)) { this.modern = true; return; }
    if (Array.isArray(versions) && !versions.some(version => version < MODERN)) throw new Error(`It only speaks MCP version ${versions.join(', ') || 'unknown'}, which Pip doesn’t know yet.`);
    await this.shakeHands();
  }
  private async shakeHands() {
    await this.request('initialize', { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: 'agent-pip', version: '1' } });
    this.send({ method: 'notifications/initialized' });
  }
  private async listTools() {
    const listed: Listed[] = [], ids = new Set<string>(); let cursor: string | undefined;
    for (let page = 0; page < 100; page++) {
      const { tools, nextCursor } = await this.request('tools/list', cursor === undefined ? {} : { cursor });
      for (const { name, title, description, inputSchema } of Array.isArray(tools) ? tools.filter(isObject) : []) {
        if (typeof name !== 'string' || !name || !isObject(inputSchema)) continue;
        // Models take names of up to 64 letters, numbers, _ and -.
        let id = `mcp__${this.server.name}__${name.replace(/[^\w-]/g, '_')}`;
        if (id.length > 64 || ids.has(id)) id = `${id.slice(0, 55)}_${fingerprint(name).slice(0, 8)}`;
        ids.add(id); listed.push({ tool: name, definition: { type: 'function', function: { name: id, description: [title, description].filter(text => typeof text === 'string' && text).join('. ').slice(0, 4000), parameters: inputSchema } } });
      }
      if (typeof nextCursor !== 'string') break;
      cursor = nextCursor;
    }
    return listed;
  }
  /** Tools can change while a server runs. One too busy to say keeps those it had. */
  async refresh() { await this.opened; if (this.status === 'ready') this.tools = await this.listTools().catch(() => this.tools); }
  call(name: string, args: object, signal: AbortSignal) { return this.request('tools/call', { name, arguments: args }, CALL_TIME, signal); }
  /** Closing its input asks it to finish. Whether it was running. */
  async close() {
    this.closed = true; const { running } = this; if (!running) return false;
    const { stdin, ended, terminate } = this.process;
    stdin.end(); await Promise.race([ended, pause(300)]); terminate(); await ended; return running;
  }
}

function resultText({ content, structuredContent, isError, resultType }: any) {
  if (resultType === 'input_required') throw new Error('This tool wanted to ask the user a question part-way, which Agent Pip can’t do yet.');
  const parts = (Array.isArray(content) ? content : []).filter(isObject).map((part: any) => part.type === 'text' ? String(part.text)
    : part.type === 'resource' && typeof part.resource?.text === 'string' ? `${part.resource.uri}\n${part.resource.text}`
    : part.type === 'resource_link' || part.type === 'resource' ? `[${part.name || 'File'}: ${part.uri || part.resource?.uri}]` : `[${part.type}, ${part.mimeType || 'unknown kind'}: not shown]`);
  const text = parts.join('\n\n') || (structuredContent === undefined ? '(The tool gave nothing back.)' : JSON.stringify(structuredContent, null, 2)), limit = 50_000;
  return `${isError ? 'The tool reported a problem:\n' : ''}${text.slice(0, limit)}${text.length > limit ? `\n[Cut short: first ${limit.toLocaleString('en-GB')} of ${text.length.toLocaleString('en-GB')} characters.]` : ''}`;
}

/** The user's MCP servers, shared by every session. */
export class McpHub {
  private connections = new Map<string, Connection>();
  private store: SessionStore;
  constructor(store: SessionStore) { this.store = store; }
  /** Starts servers that are not running, and gives the tools of those that work. One that failed waits until the user tries it again. */
  async ready(signal: AbortSignal, plan = false) {
    signal.throwIfAborted();
    const starting = Promise.all((await this.store.mcpServers()).filter(({ on, rules }) => on && (!plan || Object.values(rules).some(({ rule }) => rule === 'plan'))).map(server => {
      let connection = this.connections.get(server.name);
      if (!connection || connection.status === 'stopped') this.connections.set(server.name, connection = new Connection(server));
      return connection.refresh();
    }));
    await Promise.race([starting, new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))]);
    return this.tools(plan);
  }
  /** What Pip may use now, without starting anything. */
  async tools(plan = false): Promise<McpTool[]> {
    return (await this.store.mcpServers()).flatMap(server => this.known(server).filter(({ rule }) => plan ? rule === 'plan' : rule !== 'off'));
  }
  private known(server: McpServer): McpTool[] {
    const connection = this.connections.get(server.name);
    return !server.on || connection?.status !== 'ready' ? [] : connection.tools.map(listed => {
      const kept = server.rules[listed.tool];
      return { ...listed, id: listed.definition.function.name, server: server.name, rule: !kept ? 'ask' : kept.rule === 'off' || kept.as === fingerprint(JSON.stringify(listed.definition)) ? kept.rule : 'ask' };
    });
  }
  /** For the page, so without the values of keys. */
  async list() {
    return (await this.store.mcpServers()).map(server => {
      const connection = this.connections.get(server.name);
      return { name: server.name, command: server.command, env: Object.keys(server.env), on: server.on, status: !server.on ? 'off' : connection?.status || 'stopped', error: server.on ? connection?.error : '',
        tools: this.known(server).map(({ tool, rule, definition }) => ({ name: tool, description: definition.function.description, rule, size: JSON.stringify(definition).length })) };
    });
  }
  async call({ server, tool }: McpTool, args: object, signal: AbortSignal) {
    const connection = this.connections.get(server);
    if (connection?.status !== 'ready') throw new Error(`The MCP server ${server} has stopped.`);
    return resultText(await connection.call(tool, args, signal));
  }
  async add(servers: NewServer[]) {
    const cleaned = servers.map(cleanServer);
    await this.store.changeMcpServers(known => {
      for (const server of cleaned) {
        if (known.some(({ name }) => name.toLowerCase() === server.name.toLowerCase())) throw new Error(`There is already a server called ${server.name}.`);
        known.push({ ...server, on: true, rules: {} });
      }
    });
  }
  async remove(name: string) { await this.change(name, (server, all) => { all.splice(all.indexOf(server), 1); }); await this.drop(name); }
  async setOn(name: string, on: boolean) { await this.change(name, server => { server.on = on; }); await this.drop(name); }
  /** Forgets a failed start, so the next `ready` tries again. */
  async retry(name: string) { if (this.connections.get(name)?.status === 'failed') await this.drop(name); }
  /** Without a tool, sets every one the server has. */
  async setRule(name: string, tool: string | undefined, rule: McpRule) {
    if (!RULES.includes(rule)) throw new Error('A tool can be set to ask, allow, plan or off.');
    await this.change(name, server => {
      const listed = this.known(server).filter(known => tool === undefined || known.tool === tool);
      if (!listed.length) throw new Error(tool === undefined ? `${name} has no tools at the moment.` : `${name} has no tool called ${tool} at the moment.`);
      for (const { tool, definition } of listed) if (rule === 'ask') delete server.rules[tool]; else server.rules[tool] = rule === 'off' ? { rule } : { rule, as: fingerprint(JSON.stringify(definition)) };
    });
  }
  private change(name: string, edit: (server: McpServer, all: McpServer[]) => void) {
    return this.store.changeMcpServers(all => { const server = all.find(server => server.name === name); if (!server) throw new Error(`There is no MCP server called ${name}.`); edit(server, all); });
  }
  private async drop(name: string) { const connection = this.connections.get(name); this.connections.delete(name); await connection?.close(); }
  /** How many were running. */
  async stopAll() {
    const open = [...this.connections.values()]; this.connections.clear();
    return (await Promise.all(open.map(connection => connection.close()))).filter(Boolean).length;
  }
}
