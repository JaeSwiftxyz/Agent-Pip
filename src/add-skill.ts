import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { describe, findSkills, NO_DESCRIPTION, type Skill } from './skills.ts';
import type { SessionStore } from './store.ts';
import { inside } from './tools.ts';

type File = { path: string; size: number; run: boolean; read: () => Promise<Buffer> };
/** A skill that could be added. `id` is its folder within the source, and empty for the source itself. */
export type Offer = { id: string; name: string; description: string; text: string; problem?: string; size: number; files: File[] };
type Options = { commit?: string; only?: string; fetcher?: typeof fetch };

const MOST_FILES = 500, MOST_BYTES = 20_000_000;
const slug = (name: string) => name.trim().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[.-]+|-+$/g, '').slice(0, 64);
export const isLink = (source: string) => /^(https?:\/\/|(www\.)?github\.com\/)/i.test(source.trim());

async function filesIn(folder: string, prefix = '', found: File[] = []): Promise<File[]> {
  for (const entry of await readdir(join(folder, prefix), { withFileTypes: true })) {
    if (['.git', 'node_modules', '.DS_Store'].includes(entry.name)) continue;
    const path = prefix + entry.name, full = join(folder, path);
    if (entry.isDirectory()) await filesIn(folder, `${path}/`, found);
    else if (entry.isFile()) { const { size, mode } = await stat(full); found.push({ path, size, run: Boolean(mode & 0o111), read: () => readFile(full) }); }
    if (found.length > 5000) throw new Error('That folder is too big to look through. Choose the skill’s own folder.');
  }
  return found;
}

function parseLink(source: string) {
  const link = source.trim().replace(/^(?!https?:)/i, 'https://');
  const url = URL.canParse(link) ? new URL(link) : null;
  if (!url || !/^(www\.)?github\.com$/i.test(url.hostname)) throw new Error('Only links to GitHub work here.');
  const [owner, name, kind, ref, ...path] = url.pathname.split('/').filter(Boolean).map(decodeURIComponent), repo = name?.replace(/\.git$/, '');
  if (!owner || !repo || ![owner, repo].every(part => /^[\w.-]+$/.test(part)) || (kind && (!['tree', 'blob'].includes(kind) || !ref)) || (kind === 'blob' && path.pop() !== 'SKILL.md')) throw new Error('Use a link to a GitHub repository, a folder in one, or a SKILL.md.');
  return { owner, repo, ref, path: path.join('/') };
}

async function fromGitHub(source: string, { commit, fetcher = fetch }: Options) {
  const { owner, repo, ref, path } = parseLink(source);
  if (commit !== undefined && !/^[0-9a-f]{40}$/.test(commit)) throw new Error('That is not a commit.');
  const get = async (url: string) => {
    const response = await fetcher(url, { signal: AbortSignal.timeout(30_000) }).catch(() => { throw new Error('GitHub did not answer. Check that you are online.'); });
    if ([403, 429].includes(response.status)) throw new Error('GitHub has had enough requests from here for now. Try again within the hour.');
    if (!response.ok) throw new Error('GitHub has nothing public at that link.');
    return response;
  };
  const api = `https://api.github.com/repos/${owner}/${repo}`;
  // Held to one commit, so what is added is what was shown.
  const sha: string = commit ?? (await (await get(`${api}/commits/${encodeURIComponent(ref || 'HEAD')}`)).json()).sha;
  const { tree, truncated } = await (await get(`${api}/git/trees/${sha}?recursive=1`)).json();
  if (truncated) throw new Error('That repository is too big to look through.');
  const files: File[] = tree.filter((entry: any) => entry.type === 'blob' && entry.mode !== '120000' && (!path || entry.path.startsWith(`${path}/`))).map((entry: any) => ({
    path: path ? entry.path.slice(path.length + 1) : entry.path, size: entry.size, run: entry.mode === '100755',
    read: async () => Buffer.from(await (await get(`https://raw.githubusercontent.com/${owner}/${repo}/${sha}/${entry.path.split('/').map(encodeURIComponent).join('/')}`)).arrayBuffer()),
  }));
  return { files, commit: sha, name: path.split('/').at(-1) || repo };
}

/** The skills in a folder or behind a GitHub link. `only` reads just the one with that id. */
export async function lookUp(source: string, options: Options = {}): Promise<{ commit?: string; skills: Offer[] }> {
  const { files, commit, name } = isLink(source) ? await fromGitHub(source, options) : { files: await filesIn(source), commit: undefined, name: basename(source) };
  const guides = files.filter(file => basename(file.path) === 'SKILL.md').sort((a, b) => a.path.localeCompare(b.path));
  if (!guides.length) throw new Error('There is no SKILL.md there.');
  if (guides.length > 100) throw new Error('There are more than 100 skills there. Point to one of its folders.');
  const wanted = options.only === undefined ? guides : guides.filter(guide => guide.path === (options.only ? `${options.only}/SKILL.md` : 'SKILL.md'));
  const skills = await Promise.all(wanted.map(async guide => {
    const id = guide.path.slice(0, -'/SKILL.md'.length), own = files.filter(file => !id || file.path.startsWith(`${id}/`)).map(file => ({ ...file, path: id ? file.path.slice(id.length + 1) : file.path }));
    const size = own.reduce((sum, file) => sum + file.size, 0), offer: Offer = { id, name: slug(id ? basename(id) : name), description: '', text: '', size, files: own };
    if (guide.size > 1_000_000) return { ...offer, problem: 'Its SKILL.md is larger than 1 MB.' };
    offer.text = (await guide.read()).toString('utf8'); offer.description = describe(offer.text);
    if (!offer.name) offer.problem = 'Its folder needs a name with letters or numbers.';
    else if (!offer.description) offer.problem = NO_DESCRIPTION;
    else if (own.length > MOST_FILES || size > MOST_BYTES) offer.problem = `It is larger than ${MOST_FILES} files or 20 MB.`;
    return offer;
  }));
  return { commit, skills };
}

/** Copies one skill into Pip's own folder, switched off. */
export async function addSkill(store: SessionStore, source: string, id: string, options: Options = {}) {
  const offer = (await lookUp(source, { ...options, only: id })).skills[0];
  if (!offer) throw new Error('That skill is no longer there. Look again.');
  if (offer.problem) throw new Error(offer.problem);
  if ((await findSkills(null, store.directory, [])).some(skill => skill.name.toLowerCase() === offer.name.toLowerCase())) throw new Error(`Pip already has a skill called ${offer.name}.`);
  // Hidden until it is complete, because names with a dot in front are never listed.
  const place = join(store.directory, 'skills'), draft = join(place, `.adding-${randomUUID()}`);
  try {
    await mkdir(draft, { recursive: true, mode: 0o700 });
    for (let index = 0; index < offer.files.length; index += 8) await Promise.all(offer.files.slice(index, index + 8).map(async file => {
      const path = join(draft, file.path);
      if (!inside(draft, path)) throw new Error('That skill has a file that belongs outside its folder, so it was not added.');
      const content = await file.read();
      await mkdir(dirname(path), { recursive: true, mode: 0o700 }); await writeFile(path, content, { mode: file.run ? 0o700 : 0o600 });
    }));
    await rename(draft, join(place, offer.name));
  } catch (error) { await rm(draft, { recursive: true, force: true }); throw error; }
  return offer.name;
}

/** Deletes Pip's own copy. Skills that belong to other tools are not his to delete. */
export async function removeSkill(store: SessionStore, skill: Skill) {
  if (!skill.added || dirname(skill.folder) !== await realpath(join(store.directory, 'skills'))) throw new Error('Pip did not add that skill, so it was left alone.');
  await store.setSkill(skill.path, false); await rm(skill.folder, { recursive: true });
}
