import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { dirname, extname, join } from 'node:path';
import { contained } from './tools.ts';
import type { Session } from './types.ts';

export const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
};
// Keeps a page to its own files. Pip may have been tricked into writing it, and nobody has to click for it to load.
const OFFLINE = "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; form-action 'self'; report-uri /.pip-blocked";
// The browser cannot run these as they are, so the page needs the project's own server.
const NEEDS_BUILD = /<script[^>]+src=["'][^"']+\.(tsx?|jsx|vue|svelte)["'?]/i;
const hidden = (path: string) => path.split(/[\\/]/).some(part => part.startsWith('.'));

/** Sends a file, or the part of it the browser asked for. */
export async function sendFile(request: IncomingMessage, response: ServerResponse, path: string, headers: Record<string, string>) {
  const { size } = await stat(path), part = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range || '');
  const start = part ? Number(part[1]) : 0, end = part?.[2] ? Math.min(Number(part[2]), size - 1) : size - 1;
  if (part && start > end) { response.writeHead(416, { 'content-range': `bytes */${size}` }); response.end(); return; }
  response.writeHead(part ? 206 : 200, { ...headers, 'content-length': end - start + 1, 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', ...(part ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
  if (request.method === 'HEAD') { response.end(); return; }
  createReadStream(path, { start, end: Math.max(end, 0) }).on('error', () => response.destroy()).pipe(response);
}

/** The web page Pip worked on last: one he wrote, or the index.html beside or above a style, script or picture he wrote. */
export async function findPage({ root, events }: Session): Promise<{ path: string; event: number } | null> {
  const undone = new Set(events.filter(({ type }) => type === 'undo').map(({ data }) => (data as any).event)), tried = new Set<string>();
  for (const { id, type, data } of events.toReversed() as any[]) {
    if (type !== 'tool' || !['write_file', 'edit_file'].includes(data.tool) || undone.has(id)) continue;
    const written: string = data.path ?? data.args?.path, near: string[] = [];
    if (typeof written !== 'string') continue;
    if (/\.html?$/i.test(written)) near.push(written);
    else if (types[extname(written).toLowerCase()]) for (let folder = dirname(written); ; folder = dirname(folder)) { near.push(join(folder, 'index.html')); if (folder === dirname(folder)) break; }
    for (const path of near) {
      if (tried.has(path) || hidden(path)) continue; tried.add(path);
      const text = await contained(root, path).then(found => readFile(found.path, 'utf8')).catch(() => null);
      if (text !== null && !NEEDS_BUILD.test(text)) return { path, event: id };
    }
  }
  return null;
}

/** Serves one project's web files. On a port of its own, so the page is another site to the browser and cannot use Pip's own API. */
class Preview {
  internet = false; version = 0; blocked = new Set<string>(); port = 0;
  private seen = new Map<string, number>();
  private server: Server;
  private root: string;
  constructor(root: string) { this.root = root; this.server = createServer((request, response) => { this.answer(request, response).catch(() => { if (!response.headersSent) response.writeHead(404); response.end(); }); }); }
  async start() {
    await new Promise<void>((resolve, reject) => { this.server.once('error', reject); this.server.listen(0, '127.0.0.1', resolve); });
    this.port = (this.server.address() as any).port; return this;
  }
  close() { this.server.close(); this.server.closeAllConnections(); }
  private changed = (path: string) => stat(path).then(({ mtimeMs }) => mtimeMs, () => 0);
  /** Counts up when a file the page asked for has changed, appeared or gone. */
  async look() {
    for (const [path, before] of this.seen) { const now = await this.changed(path); if (now !== before) { this.seen.set(path, now); this.version++; } }
    return this.version;
  }
  private async answer(request: IncomingMessage, response: ServerResponse) {
    // Other websites may not use this to look at the project.
    if (request.headers.host !== `127.0.0.1:${this.port}` || request.headers['sec-fetch-site'] === 'cross-site') { response.writeHead(403); response.end(); return; }
    const pathname = decodeURIComponent(new URL(request.url || '/', 'http://127.0.0.1').pathname);
    if (pathname === '/.pip-blocked' && request.method === 'POST') {
      let text = ''; for await (const chunk of request) if ((text += chunk).length > 20_000) break;
      const address = JSON.parse(text)['csp-report']?.['blocked-uri'];
      if (URL.canParse(address) && /^(https?|wss?):/.test(address) && this.blocked.size < 5) this.blocked.add(new URL(address).host.slice(0, 80));
      response.writeHead(204); response.end(); return;
    }
    if (!['GET', 'HEAD'].includes(request.method!)) { response.writeHead(405); response.end(); return; }
    let asked = pathname.slice(1); if (!asked || asked.endsWith('/')) asked += 'index.html';
    const type = types[extname(asked).toLowerCase()];
    if (!type || hidden(asked)) { response.writeHead(404); response.end(); return; }
    const { path } = await contained(this.root, asked, true), now = await this.changed(path);
    if (this.seen.size < 500 || this.seen.has(path)) this.seen.set(path, now);
    await sendFile(request, response, path, { 'content-type': type, 'cache-control': 'no-store', 'x-dns-prefetch-control': 'off', ...(this.internet ? {} : { 'content-security-policy': OFFLINE }) });
  }
}

/** One for each chat that has something to show. They last until Pip closes. */
export class Previews {
  private all = new Map<string, Promise<Preview>>();
  async page(session: Session) {
    const found = await findPage(session); if (!found) return null;
    if (!this.all.has(session.id)) { const starting = new Preview(session.root).start(); this.all.set(session.id, starting); starting.catch(() => this.all.delete(session.id)); }
    const preview = await this.all.get(session.id)!;
    return { ...found, url: `http://127.0.0.1:${preview.port}/${found.path.split(/[\\/]/).map(encodeURIComponent).join('/')}`, version: await preview.look(), internet: preview.internet, blocked: [...preview.blocked] };
  }
  /** Lets this chat's pages use the internet, until Pip closes. */
  async allowInternet(id: string) { const preview = await this.all.get(id); if (!preview) throw new Error('There is no page to show.'); preview.internet = true; preview.blocked.clear(); preview.version++; }
  async close(id?: string) { for (const key of id ? [id] : [...this.all.keys()]) { const preview = this.all.get(key); this.all.delete(key); (await preview?.catch(() => null))?.close(); } }
}
