import { access, mkdir, open, readFile, readdir, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { resolve, join } from 'node:path';
import { realpath } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { changeBudget, noteCredit, type Budget, type CreditHistory } from './jar.ts';
import type { McpServer } from './mcp.ts';
import { DEFAULT_MEDIA, isFresh, type MediaChoice, type MediaKind, type VideoJob } from './media.ts';
import type { DiaryPage } from './diary.ts';
import type { News } from './news.ts';
import type { Thing } from './things.ts';
import type { Cost, Model, Session, SessionEvent } from './types.ts';
import { DEFAULT_MODEL, HELPER_MODEL } from './venice.ts';
import { cleanSettings, DEFAULT_SETTINGS, type Settings } from './settings.ts';

export const sameCommand = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);
export const fingerprint = (text: string | Buffer) => createHash('sha256').update(text).digest('hex');

export function dataDirectory(platform = process.platform as string, env: NodeJS.ProcessEnv = process.env, home = homedir()) {
  if (env.AGENT_PIP_DATA_DIR) return env.AGENT_PIP_DATA_DIR;
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'agent-pip');
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'agent-pip');
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'agent-pip');
}

export class SessionStore {
  readonly directory: string;
  private queues = new Map<string, Promise<void>>();
  private allowing: Promise<void> = Promise.resolve();
  private savingSettings: Promise<unknown> = Promise.resolve();
  private savingSkills: Promise<void> = Promise.resolve();
  private savingMcp: Promise<void> = Promise.resolve();
  private savingRoom: Promise<unknown> = Promise.resolve();
  constructor(directory = dataDirectory()) {
    this.directory = directory;
  }
  private file(id: string) { return join(this.directory, 'sessions', `${id}.json`); }
  private async write(path: string, text: string | Buffer) {
    const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
    const handle = await open(temporary, 'wx', 0o600);
    try { await handle.writeFile(text); await handle.sync(); }
    finally { await handle.close(); }
    await rename(temporary, path);
  }
  private save(session: Session) { return this.write(this.file(session.id), JSON.stringify(session)); }
  /** Keeps a file's earlier content so an edit can be undone. Returns the name to read it back with. */
  async saveBackup(text: string): Promise<string> {
    const directory = join(this.directory, 'backups'), name = fingerprint(text);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await this.write(join(directory, name), text);
    return name;
  }
  /** Keeps an attached JPEG. Returns the name to read it back with. */
  async saveImage(image: Buffer): Promise<string> {
    const directory = join(this.directory, 'images'), name = `${fingerprint(image)}.jpg`;
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await this.write(join(directory, name), image);
    return name;
  }
  readImage(name: string) { return readFile(join(this.directory, 'images', name)); }
  /** The model Pip uses everywhere: VENICE_MODEL if set, otherwise the last one chosen. */
  async model(): Promise<Model> {
    const fixed = process.env.VENICE_MODEL;
    if (fixed) return { ...DEFAULT_MODEL, id: fixed, name: fixed };
    try { return JSON.parse(await readFile(join(this.directory, 'model.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return DEFAULT_MODEL; throw error; }
  }
  async saveModel(model: Model) {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    await this.write(join(this.directory, 'model.json'), JSON.stringify(model, null, 2));
  }
  /** The helper's model: one of its own, 'same' as Pip's, or 'off' for no helper. */
  async helperChoice(): Promise<Model | 'same' | 'off'> {
    try { return JSON.parse(await readFile(join(this.directory, 'helper-model.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return HELPER_MODEL; throw error; }
  }
  async helperModel(): Promise<Model | null> {
    const choice = await this.helperChoice();
    return choice === 'off' ? null : choice === 'same' ? this.model() : choice;
  }
  async saveHelperChoice(choice: Model | 'same' | 'off') {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    await this.write(join(this.directory, 'helper-model.json'), JSON.stringify(choice, null, 2));
  }
  private get allowedFile() { return join(this.directory, 'allowed-commands.json'); }
  private async allAllowed(): Promise<Record<string, string[][]>> {
    try { return JSON.parse(await readFile(this.allowedFile, 'utf8')); }
    // An unreadable list only means Pip asks again.
    catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return {}; throw error; }
  }
  /** Commands the user always allows in one project folder, as exact argument lists. */
  async allowedCommands(root: string) { return (await this.allAllowed())[root] || []; }
  allowCommand(root: string, argv: string[]) { return this.changeAllowed(root, argv, true); }
  disallowCommand(root: string, argv: string[]) { return this.changeAllowed(root, argv, false); }
  private changeAllowed(root: string, argv: string[], allow: boolean) {
    const change = this.allowing.then(async () => {
      const all = await this.allAllowed();
      const others = (all[root] || []).filter(known => !sameCommand(known, argv));
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      await this.write(this.allowedFile, JSON.stringify({ ...all, [root]: allow ? [...others, argv] : others }, null, 2));
    });
    this.allowing = change.catch(() => {});
    return change;
  }
  /** Preferences and behaviour settings, kept in one file for this data folder. */
  async settings(): Promise<Settings> {
    try { return cleanSettings(JSON.parse(await readFile(join(this.directory, 'settings.json'), 'utf8'))); }
    catch { return structuredClone(DEFAULT_SETTINGS); }
  }
  saveSettings(patch: any): Promise<Settings> {
    const next = this.savingSettings.then(async () => {
      const settings = cleanSettings(patch, await this.settings());
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      await this.write(join(this.directory, 'settings.json'), JSON.stringify(settings, null, 2));
      return settings;
    });
    this.savingSettings = next.catch(() => {});
    return next;
  }
  /** The SKILL.md files the user switched on, by their real paths. */
  async enabledSkills(): Promise<string[]> {
    try { const paths = JSON.parse(await readFile(join(this.directory, 'skills.json'), 'utf8')); return Array.isArray(paths) ? paths : []; }
    // An unreadable list only means they are all off.
    catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return []; throw error; }
  }
  setSkill(path: string, on: boolean) {
    const change = this.savingSkills.then(async () => {
      const others = (await this.enabledSkills()).filter(other => other !== path);
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      await this.write(join(this.directory, 'skills.json'), JSON.stringify(on ? [...others, path] : others, null, 2));
    });
    this.savingSkills = change.catch(() => {});
    return change;
  }
  /** Whether nobody has started a session or chosen MCP servers here yet. */
  async isNew() {
    const there = await Promise.all(['sessions', 'mcp.json'].map(name => access(join(this.directory, name)).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; })));
    return !there.includes(true);
  }
  /** The user's MCP servers. The file holds any keys they were given. */
  async mcpServers(): Promise<McpServer[]> {
    try { return JSON.parse(await readFile(join(this.directory, 'mcp.json'), 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return [];
      // Unlike the other lists, treating it as empty would lose keys at the next change.
      throw error instanceof SyntaxError ? new Error(`${join(this.directory, 'mcp.json')} has a mistake in it. Correct it, or delete it to start again.`) : error;
    }
  }
  changeMcpServers(edit: (servers: McpServer[]) => void) {
    const change = this.savingMcp.then(async () => {
      const servers = await this.mcpServers(); edit(servers);
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      await this.write(join(this.directory, 'mcp.json'), JSON.stringify(servers, null, 2));
    });
    this.savingMcp = change.catch(() => {});
    return change;
  }
  private async readRoom<T>(name: string, empty: T): Promise<T> {
    try { return JSON.parse(await readFile(join(this.directory, name), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return empty; throw error instanceof SyntaxError ? new Error(`${join(this.directory, name)} has a mistake in it. Correct it, or delete it to start again.`) : error; }
  }
  /** `edit` returns what to keep. Changes are made one at a time. */
  private changeRoom<T>(name: string, empty: T, edit: (known: T) => T): Promise<T> {
    const change = this.savingRoom.then(async () => {
      const known = await this.readRoom(name, empty), before = JSON.stringify(known), next = edit(known), text = JSON.stringify(next);
      if (text !== before) { await mkdir(this.directory, { recursive: true, mode: 0o700 }); await this.write(join(this.directory, name), text); }
      return next;
    });
    this.savingRoom = change.catch(() => {});
    return change;
  }
  /** What the user put in Pip's jar, for every chat together, or null for no limit. */
  budget() { return this.readRoom<Budget | null>('budget.json', null); }
  changeBudget(action: unknown, amount?: unknown) { return this.changeRoom<Budget | null>('budget.json', null, budget => changeBudget(budget, action, amount)); }
  /** Notes the credit there is now. Returns the highest it has been in the last 30 days. */
  async noteCredit(key: string, now: number) { return Math.max(...Object.values((await this.changeRoom<CreditHistory | null>('credit.json', null, history => noteCredit(history, key, now)))!.highest)); }
  /** What Pip made for his room, oldest first. */
  things() { return this.readRoom<Thing[]>('things.json', []); }
  changeThings(edit: (things: Thing[]) => void) { return this.changeRoom<Thing[]>('things.json', [], things => { edit(things); return things; }); }
  /** His diary, oldest page first. */
  diary() { return this.readRoom<DiaryPage[]>('diary.json', []); }
  changeDiary(edit: (pages: DiaryPage[]) => DiaryPage[]) { return this.changeRoom<DiaryPage[]>('diary.json', [], edit); }
  /** What he made of the news on the last day he looked. */
  news() { return this.readRoom<News | null>('news.json', null); }
  saveNews(news: News) { return this.changeRoom<News | null>('news.json', null, () => news); }
  /** The model and options the user picked for images, or for videos. */
  media(kind: MediaKind) { return this.readRoom<MediaChoice>(`${kind}-model.json`, DEFAULT_MEDIA[kind]); }
  changeMedia(kind: MediaKind, edit: (choice: MediaChoice) => MediaChoice) { return this.changeRoom<MediaChoice>(`${kind}-model.json`, DEFAULT_MEDIA[kind], edit); }
  /** Videos that are paid for and not saved yet. Venice deletes them after a day. */
  async videos(session: string) { return (await this.readRoom<VideoJob[]>('videos.json', [])).filter(job => job.session === session && isFresh(job)); }
  addVideo(job: VideoJob) { return this.changeRoom<VideoJob[]>('videos.json', [], jobs => [...jobs.filter(isFresh), job]); }
  removeVideo(id: string) { return this.changeRoom<VideoJob[]>('videos.json', [], jobs => jobs.filter(job => job.id !== id)); }
  readBackup(name: string) { return readFile(join(this.directory, 'backups', name), 'utf8'); }
  async snapshot(id: string): Promise<Session> {
    await this.queues.get(id);
    return this.get(id);
  }
  async create(root: string, helper?: { title: string; parent: string }): Promise<Session> {
    await mkdir(join(this.directory, 'sessions'), { recursive: true, mode: 0o700 });
    const now = new Date().toISOString();
    const session: Session = { id: randomUUID(), title: 'New workshop', root: await realpath(resolve(root)), createdAt: now, updatedAt: now, messages: [], events: [], ...helper };
    await this.save(session);
    return session;
  }
  async get(id: string): Promise<Session> {
    try { return JSON.parse(await readFile(this.file(id), 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') throw new Error('Session not found.');
      if (error instanceof SyntaxError) throw new Error(`Invalid session JSON for ${id}.`);
      throw error;
    }
  }
  has(id: string) { return access(this.file(id)).then(() => true, () => false); }
  /** The user's own chats. Those of helpers stay out of sight. */
  async list(query = ''): Promise<Session[]> { return (await this.all(query)).filter(session => !session.parent); }
  private async all(query = ''): Promise<Session[]> {
    const entries = await readdir(join(this.directory, 'sessions'), { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return []; throw error;
    });
    const sessions = (await Promise.all(entries.filter(e => e.isFile() && e.name.endsWith('.json')).map(e => this.get(e.name.slice(0, -5)).catch(() => null)))).filter(Boolean);
    const needle = query.toLowerCase();
    return sessions.filter(s => !needle || s.title.toLowerCase().includes(needle) || s.messages.some(m => m.content.toLowerCase().includes(needle))).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  async append(id: string, entry: Partial<SessionEvent> & { type: SessionEvent['type'] }): Promise<SessionEvent> {
    let event!: SessionEvent;
    await this.change(id, latest => {
      event = { ...entry, id: latest.events.length + 1, createdAt: new Date().toISOString() };
      latest.events.push(event); latest.updatedAt = event.createdAt;
      if (event.type === 'message' && event.data && typeof event.data === 'object' && 'role' in event.data) {
        latest.messages.push(event.data as never);
        const first = latest.messages.find(m => m.role === 'user');
        if (first && latest.title === 'New workshop') latest.title = first.content.slice(0, 60) || 'Image';
      }
    });
    return event;
  }
  rename(id: string, title: string) { return this.change(id, session => { session.title = title; }); }
  setAutoEdits(id: string, on: boolean) { return this.change(id, session => { session.autoEdits = on; }); }
  /** Adds to what a chat has cost, and takes it out of the jar. */
  /** Takes something out of the jar that no chat asked for. */
  spend({ usd, diem }: Cost) { return this.changeRoom<Budget | null>('budget.json', null, budget => budget && { ...budget, left: budget.left - usd - diem }); }
  async addCost(id: string, { usd, diem }: Cost) {
    await this.spend({ usd, diem });
    return this.change(id, session => { session.cost = { usd: (session.cost?.usd || 0) + usd, diem: (session.cost?.diem || 0) + diem }; });
  }
  async remove(id: string) {
    for (const helper of (await this.all()).filter(session => session.parent === id)) await this.remove(helper.id);
    await this.queues.get(id); await unlink(this.file(id));
  }
  private async change(id: string, edit: (session: Session) => void) {
    const previous = this.queues.get(id) || Promise.resolve();
    const next = previous.then(async () => {
      const session = await this.get(id);
      const lock = join(this.directory, 'sessions', `${id}.lock`);
      let handle;
      let owned = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        try { handle = await open(lock, 'wx', 0o600); await handle.writeFile(String(process.pid)); owned = true; break; }
        catch (error) {
          if (error.code !== 'EEXIST') throw error;
          try {
            const owner = Number(await readFile(lock, 'utf8'));
            if (Number.isInteger(owner) && owner > 0) process.kill(owner, 0);
            throw new Error('Session is busy in another client.');
          } catch (probe) {
            if (probe.code === 'ESRCH') { await unlink(lock).catch(() => {}); continue; }
            if (probe.code === 'EPERM') throw new Error('Session is busy in another client.');
            if (probe.code === 'ENOENT') continue;
            throw probe;
          }
        }
      }
      if (!owned || !handle) throw new Error('Session is busy in another client.');
      try {
        const latest = await this.get(id);
        edit(latest);
        await this.save(latest);
      } finally { await handle.close(); await unlink(lock); }
    });
    this.queues.set(id, next);
    try { await next; }
    finally { if (this.queues.get(id) === next) this.queues.delete(id); }
  }
}
