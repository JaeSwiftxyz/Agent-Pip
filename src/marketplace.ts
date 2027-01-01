import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import type { SessionStore } from './store.ts';

const LIST = 'https://raw.githubusercontent.com/JaeSwiftxyz/Agent-Pip/main/public/marketplace.json';
type About = { title: string; description: string; by: string; link: string; needs?: string };
export type Item = About & ({ kind: 'skill'; source: string; commit: string; id: string } | { kind: 'mcp'; name: string; command: string; keys: { name: string; about: string }[] });

// Nothing invisible or on a second line, so what the user reads is all there is.
const line = (value: unknown, most: number): value is string => typeof value === 'string' && value.trim() !== '' && value.length <= most && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
function clean(item: any): Item[] {
  if (!item || !line(item.title, 60) || !line(item.description, 300) || !line(item.by, 60) || !line(item.link, 300) || !item.link.startsWith('https://') || (item.needs !== undefined && !line(item.needs, 200))) return [];
  const { title, description, by, link, needs } = item, about = { title, description, by, link, needs };
  if (item.kind === 'skill') {
    const { source, commit, id } = item;
    return line(source, 200) && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(source) && /^[0-9a-f]{40}$/.test(commit) && (id === '' || line(id, 200)) ? [{ ...about, kind: 'skill', source, commit, id }] : [];
  }
  const { name, command, keys = [] } = item;
  if (item.kind !== 'mcp' || !line(name, 30) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || !line(command, 1000) || !Array.isArray(keys) || !keys.every(key => line(key?.name, 60) && /^[A-Za-z_]\w*$/.test(key.name) && line(key.about, 200))) return [];
  return [{ ...about, kind: 'mcp', name, command, keys: keys.map(({ name, about }) => ({ name, about })) }];
}
/** Leaves out anything malformed, or of a kind that only a newer Pip knows. */
export function readList(text: string): Item[] {
  const { items } = JSON.parse(text);
  if (!Array.isArray(items)) throw new Error('That is not a marketplace list.');
  return items.slice(0, 500).flatMap(clean);
}
/** The list as it is on GitHub now, or the copy that came with this Pip. */
export async function marketplace(bundled: string, fetcher: typeof fetch = fetch): Promise<{ online: boolean; items: Item[] }> {
  try {
    const response = await fetcher(LIST, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Not there.');
    return { online: true, items: readList(await response.text()) };
  } catch { return { online: false, items: readList(await readFile(bundled, 'utf8')) }; }
}
const FIRST = ['memory', 'context7'];
/** Switches on the servers a new Pip starts with, as listed in the copy that came with him. */
export async function addFirstServers(store: SessionStore, bundled: string) {
  if (!await store.isNew()) return;
  const items = readList(await readFile(bundled, 'utf8'));
  await store.changeMcpServers(servers => { for (const item of items) if (item.kind === 'mcp' && FIRST.includes(item.name)) servers.push({ name: item.name, command: item.command, env: {}, on: true, rules: {} }); });
}
/** A skill with no id is the repository itself. */
export const itemName = (item: Item) => item.kind === 'mcp' ? item.name : basename(item.id || item.source);
