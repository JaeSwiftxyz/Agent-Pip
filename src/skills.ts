import { readdir, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { SessionStore } from './store.ts';
import { inside, readText } from './tools.ts';

/** `path` is the real SKILL.md and `folder` the real folder around it. `added` ones are Pip's own copies. `problem` says why a skill cannot be used. */
export type Skill = { name: string; description: string; path: string; folder: string; where: 'project' | 'personal'; on: boolean; added: boolean; problem?: string };

const FRONT = /^---\n([^]*?)\n---(?:\n|$)/;
const clean = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

export const NO_DESCRIPTION = 'Its SKILL.md has no description, so Pip could not tell when to use it.';
/** The description, which may be plain, quoted, or folded over several indented lines. */
export const describe = (text: string) => readDescription(clean(text)).replace(/\s+/g, ' ').trim().slice(0, 1024);
function readDescription(text: string) {
  const lines = (FRONT.exec(text)?.[1] || '').split('\n'), start = lines.findIndex(line => line.startsWith('description:'));
  if (start < 0) return '';
  const end = lines.findIndex((line, index) => index > start && /^\S/.test(line));
  const first = lines[start].slice('description:'.length).trim().replace(/^[>|][-+\d]*$/, '');
  const value = [first, ...lines.slice(start + 1, end < 0 ? undefined : end)].map(line => line.trim()).filter(Boolean).join(' ');
  if (/^'.*'$/.test(value)) return value.slice(1, -1).replaceAll("''", "'");
  if (/^".*"$/.test(value)) try { return String(JSON.parse(value)); } catch { return value.slice(1, -1); }
  return value;
}

async function findIn(place: string, where: Skill['where'], enabled: string[], within?: string, own?: string): Promise<Skill[]> {
  const names = (await readdir(place).catch(() => [])).filter(name => !name.startsWith('.'));
  return (await Promise.all(names.map(async name => {
    let folder: string, path: string;
    try { folder = await realpath(join(place, name)); path = await realpath(join(folder, 'SKILL.md')); }
    catch { return []; }
    // A project must not reach files elsewhere by linking to them, and a lone linked SKILL.md must not open up what surrounds the real file.
    if (!inside(folder, path) || (within && !inside(within, folder))) return [];
    const skill: Skill = { name, description: '', path, folder, where, on: false, added: dirname(folder) === own };
    try {
      skill.description = describe(await readText(path));
      if (!skill.description) skill.problem = NO_DESCRIPTION;
    } catch (error) { skill.problem = error.message; }
    skill.on = !skill.problem && enabled.includes(path);
    return [skill];
  }))).flat();
}

/** Project skills, then personal ones, by name. The first place to hold a name wins within each group. */
export async function findSkills(root: string | null, dataFolder: string, enabled: string[]): Promise<Skill[]> {
  const personal = [join(dataFolder, 'skills'), join(homedir(), '.agents', 'skills'), join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode', 'skills'), join(homedir(), '.claude', 'skills')];
  // When Pip works in the home folder, the personal places are inside the project as well.
  const real = root && await realpath(root).catch(() => null);
  const project = real && real !== await realpath(homedir()).catch(() => homedir()) ? ['.agents', '.opencode', '.claude'].map(name => join(real, name, 'skills')) : [];
  const own = await realpath(join(dataFolder, 'skills')).catch(() => undefined);
  const group = async (places: string[], where: Skill['where'], within?: string) => {
    const found = (await Promise.all(places.map(place => findIn(place, where, enabled, within, own)))).flat();
    return found.filter((skill, index) => found.findIndex(other => other.name === skill.name) === index).sort((a, b) => a.name.localeCompare(b.name));
  };
  return [...await group(project, 'project', real || undefined), ...await group(personal, 'personal')];
}

/** What Pip can use here. An enabled project skill wins over a personal one with the same name. */
export async function activeSkills(root: string, store: SessionStore) {
  const enabled = await store.enabledSkills();
  if (!enabled.length) return [];
  const on = (await findSkills(root, store.directory, enabled)).filter(skill => skill.on);
  return on.filter((skill, index) => on.findIndex(other => other.name === skill.name) === index);
}

export const skillText = (skill: Skill) => readText(skill.path);

async function otherFiles(folder: string, prefix = ''): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(join(folder, prefix), { withFileTypes: true })) {
    if (['.git', 'node_modules', '.DS_Store'].includes(entry.name) || files.length >= 200) continue;
    if (entry.isDirectory()) files.push(...await otherFiles(folder, `${prefix}${entry.name}/`));
    else if (entry.isFile() && prefix + entry.name !== 'SKILL.md') files.push(prefix + entry.name);
  }
  return files.slice(0, 200);
}

export async function loadSkill(skills: Skill[], { name, file }: { name?: unknown; file?: unknown }): Promise<string> {
  const skill = skills.find(skill => skill.name === name);
  if (!skill) throw new Error(`No skill called ${name} is switched on.`);
  const limit = 100_000, cut = (text: string) => text.length > limit ? `${text.slice(0, limit)}\n[Cut short]` : text;
  if (file !== undefined && file !== '') {
    const path = await realpath(resolve(skill.folder, String(file))).catch(() => null);
    if (!path || !inside(skill.folder, path)) throw new Error(`There is no file ${file} in the ${skill.name} skill.`);
    return cut(await readText(path));
  }
  const files = await otherFiles(skill.folder);
  return `Skill: ${skill.name}\nFolder: ${skill.folder}\n${files.length ? `Other files, which load_skill can read one at a time:\n${files.join('\n')}\n` : ''}\n${cut(clean(await skillText(skill)).replace(FRONT, '').trim())}`;
}
