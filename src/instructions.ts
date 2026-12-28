import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { inside, readText } from './tools.ts';

const LIMIT = 50_000;
type Instructions = { path: string; text: string };

async function read(folder: string, within?: string): Promise<Instructions[]> {
  const path = join(folder, 'AGENTS.md');
  try {
    const real = await realpath(path);
    // A project must not be able to send files from elsewhere by linking to them.
    if (within && !inside(within, real)) return [];
    const text = (await readText(real)).trim();
    return text ? [{ path, text: text.length > LIMIT ? `${text.slice(0, LIMIT)}\n[Cut short]` : text }] : [];
  } catch { return []; }
}

/** From the top of the repository down to the project folder, or just the project folder outside a repository. */
async function projectFolders(root: string) {
  const folders: string[] = [];
  for (let folder = root; ; folder = dirname(folder)) {
    folders.unshift(folder);
    if (await stat(join(folder, '.git')).catch(() => null)) return folders;
    if (folder === homedir() || folder === dirname(folder)) return [root];
  }
}

export async function loadInstructions(root: string, dataFolder: string): Promise<Instructions[]> {
  const own = await read(dataFolder);
  const personal = own.length ? own : await read(join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode'));
  const folders = await projectFolders(root);
  return [...personal, ...(await Promise.all(folders.map(folder => read(folder, folders[0])))).flat()];
}
