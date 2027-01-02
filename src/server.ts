import { execFile } from 'node:child_process';
import { createServer as createHttpServer, type Server } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addSkill, isLink, lookUp, removeSkill } from './add-skill.ts';
import { contextOf } from './context.ts';
import { AgentEngine, nameOf, projectOf } from './engine.ts';
import { addFirstServers, itemName, marketplace } from './marketplace.ts';
import { isLow, jarFill } from './jar.ts';
import { fitChoice, listMedia, priceOf, type MediaChoice, type MediaKind } from './media.ts';
import { Previews, sendFile, types } from './preview.ts';
import { isServerJson, readKeys, readServers } from './mcp.ts';
import { loadInstructions } from './instructions.ts';
import { findSkills, skillText } from './skills.ts';
import { SessionStore } from './store.ts';
import { changeThing, keepThing, reviveProject, scrapProject } from './things.ts';
import { contained, findFiles } from './tools.ts';
import type { Model, Session } from './types.ts';
import { listModels, readCredit } from './venice.ts';
import { lookForUpdate, type Update } from './updates.ts';
import { dayOf } from './diary.ts';
import { findTowns, readWeather, type Town, type Weather } from './weather.ts';
import packageJson from '../package.json' with { type: 'json' };

const publicDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const json = (response: any, status: number, value: unknown) => {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(value));
};
async function body(request: any, limit = 1_000_000) {
  let text = '';
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of request) { const buffer = Buffer.from(chunk); size += buffer.length; if (size > limit) throw new Error('Request body is too large.'); chunks.push(buffer); }
  text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  try { return JSON.parse(text); }
  catch { throw new Error('Request body must be valid JSON.'); }
}
async function projectRoot(input: string) {
  const path = input.trim().replace(/^~(?=\/|$)/, homedir());
  if (!isAbsolute(path)) throw new Error('Use the full path to the folder, starting with / or ~.');
  const info = await stat(path).catch(error => { throw error.code === 'ENOENT' ? new Error(`Folder not found: ${path}`) : error; });
  if (!info.isDirectory()) throw new Error('That is a file. Choose a folder.');
  return path;
}
function chooseFolderOnMac(message: string): Promise<string | null> {
  const script = ['-e', 'tell me to activate', '-e', `POSIX path of (choose folder with prompt "${message}")`];
  return new Promise((resolveChoice, reject) => execFile('/usr/bin/osascript', script, { timeout: 300_000 }, (error, stdout, stderr) => {
    if (!error) resolveChoice(stdout.replace(/\n$/, ''));
    else if (error.killed || stderr.includes('-128')) resolveChoice(null);
    else reject(new Error('The folder chooser could not open. Type the path instead.'));
  }));
}

export async function createServer(options: { store?: SessionStore; engine?: AgentEngine; port?: number; host?: string; ownComputer?: boolean; root?: string | null; chooseFolder?: (message: string) => Promise<string | null>; saveKey?: (key: string) => Promise<void>; savePc?: (details: any) => Promise<void>; models?: () => Promise<Model[]>; credit?: (key: string) => Promise<number>; updates?: () => Promise<Update | null>; marketplace?: () => ReturnType<typeof marketplace> } = {}) {
  const store = options.store || new SessionStore();
  if (!options.store) await addFirstServers(store, join(publicDirectory, 'marketplace.json'));
  const engine = options.engine || new AgentEngine(store);
  engine.ownComputer = Boolean(options.ownComputer);
  const previews = new Previews();
  const defaultRoot = options.root === null ? null : await realpath(resolve(options.root || process.cwd()));
  /** Taken before a chat is read. If he finishes in between, the page asks again, rather than stopping without the end of it. */
  const stateOf = (id: string) => ({ busy: engine.isBusy(id), version: engine.version(id), helper: engine.helper(id) });
  const describe = async (session: Session, state: ReturnType<typeof stateOf>) => {
    const { tokens, canCompact } = contextOf(session);
    const [rules, allowed] = await Promise.all([loadInstructions(session.root, store.directory), store.allowedCommands(session.root)]);
    return { ...session, ...state, tokens, canCompact, instructions: rules.map(rule => rule.path), allowed };
  };
  let credit: { now: number; full: number } | null = null, checked = { at: 0, key: '' }, checking: Promise<void> | null = null;
  /** The balance, asked for again once it is `age` old. If Venice does not answer, the last one stands. */
  const creditNow = async (age: number) => {
    const key = process.env.VENICE_API_KEY; if (!key) return null;
    if (key !== checked.key) { credit = null; checked = { at: 0, key }; }
    if (Date.now() - checked.at >= age) checking ||= (async () => {
      checked.at = Date.now();
      try { const now = await (options.credit || readCredit)(key); credit = { now, full: await store.noteCredit(key, now) }; } catch {} finally { checking = null; }
    })();
    await checking; return credit;
  };
  let sky: { town: string; at: number; asked: number; now: Weather | null } = { town: '', at: 0, asked: 0, now: null };
  /** The weather where the user lives, looked up every 15 minutes, which is how often it changes, without keeping the page waiting. One over three hours old is no longer worth showing. */
  const weatherNow = (town: Town | null) => {
    if (!town) return null;
    const place = `${town.latitude},${town.longitude}`; if (sky.town !== place) sky = { town: place, at: 0, asked: 0, now: null };
    const mine = sky, at = Date.now();
    if (at - mine.asked > (mine.now && mine.at === mine.asked ? 900_000 : 60_000)) { mine.asked = at; readWeather(town, engine.fetcher).then(now => { mine.now = now; mine.at = mine.asked; }, () => {}); }
    return mine.now && at - mine.at < 10_800_000 ? { ...mine.now, town: town.name.split(',')[0] } : null;
  };
  /** The jar, the things in his room and what is going on in it, for the page. */
  const room = async (age = 60_000) => {
    const [budget, things, credit, settings, news, diary] = await Promise.all([store.budget(), store.things(), creditNow(age), store.settings(), store.news(), store.diary()]);
    return { weather: weatherNow(settings.town), news: settings.news && news?.line && news.day === dayOf(new Date()) ? news : null, diary: diary.findLast(page => page.text)?.day ?? null, jar: budget || credit ? { fill: jarFill(budget, credit), low: budget ? isLow(budget) : credit!.now < 0.05, budget, credit } : null, things: await Promise.all(things.filter(thing => thing.state !== 'binned').map(async thing => ({ ...thing, gone: !await store.has(thing.session) }))) };
  };
  const readImages = (images: unknown, model: Model) => {
    if (images === undefined) return [];
    if (!Array.isArray(images)) throw new Error('Images must be a list.');
    if (images.length && !model.images) throw new Error(`${model.name} can’t see images. Choose another model first.`);
    if (images.length > model.images) throw new Error(`${model.name} takes ${model.images} image${model.images === 1 ? '' : 's'} at most.`);
    return images.map(image => {
      const data = Buffer.from(/^data:image\/jpeg;base64,(.+)$/.exec(image)?.[1] || '', 'base64');
      if (data.subarray(0, 3).toString('hex') !== 'ffd8ff') throw new Error('Images must be JPEG files.');
      return data;
    });
  };
  /** What the page shows for images or videos. Without a price when Venice does not give one just now. */
  const mediaNow = async (kind: MediaKind, choice: MediaChoice) => ({ choice, price: await priceOf(kind, choice.model, choice, engine.fetcher).catch(() => null) });
  const server: Server = createHttpServer(async (request, response) => {
    try {
      const url = new URL(request.url || '/', `http://${request.headers.host || '127.0.0.1'}`);
      const host = request.headers.host || '', origin = request.headers.origin;
      const localHost = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host);
      if (!localHost || (origin && new URL(origin).host !== host)) return json(response, 403, { error: 'Cross-origin request rejected.' });
      if (request.method === 'POST' && !/^application\/json(?:\s*;|$)/.test(request.headers['content-type'] || '')) return json(response, 415, { error: 'JSON Content-Type required.' });
      if (url.pathname === '/api/config') return json(response, 200, { helper: await store.helperChoice(), image: await store.media('image'), video: await store.media('video'), model: await store.model(), settings: await store.settings(), home: homedir(), configured: Boolean(process.env.VENICE_API_KEY), root: defaultRoot, canChooseFolder: Boolean(options.chooseFolder) || process.platform === 'darwin', canSaveKey: Boolean(options.saveKey), ownComputer: engine.ownComputer });
      if (url.pathname === '/api/models' && request.method === 'GET') return json(response, 200, await (options.models || listModels)());
      if (url.pathname === '/api/model' && request.method === 'POST') {
        const { id, helper } = await body(request);
        if (helper && ['same', 'off'].includes(id)) { await store.saveHelperChoice(id); return json(response, 200, { ok: true }); }
        if (!helper && process.env.VENICE_MODEL) return json(response, 400, { error: 'VENICE_MODEL was set when Pip started, so the model can’t be changed here.' });
        const model = (await (options.models || listModels)()).find(model => model.id === id);
        if (!model) return json(response, 400, { error: 'Venice does not offer that model to Pip.' });
        if (helper && model.chatOnly) return json(response, 400, { error: `${model.name} can only chat, so it can’t help.` });
        await (helper ? store.saveHelperChoice(model) : store.saveModel(model)); return json(response, 200, { ok: true });
      }
      const media = url.pathname.match(/^\/api\/media\/(image|video)(\/models)?$/), kind = media?.[1] as MediaKind;
      if (media && request.method === 'GET') return json(response, 200, media[2] ? await listMedia(kind, engine.fetcher) : await mediaNow(kind, await store.media(kind)));
      if (media && !media[2] && request.method === 'POST') {
        const { id, ...wanted } = await body(request), model = id === undefined ? null : (await listMedia(kind, engine.fetcher)).find(model => model.id === id);
        if (model === undefined) return json(response, 400, { error: `Venice does not offer that ${kind} model to Pip.` });
        return json(response, 200, await mediaNow(kind, await store.changeMedia(kind, choice => fitChoice(model || choice.model, wanted, choice))));
      }
      const image = url.pathname.match(/^\/api\/images\/([0-9a-f]{64}\.jpg)$/);
      if (image && request.method === 'GET') {
        const content = await store.readImage(image[1]);
        response.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' });
        response.end(content); return;
      }
      if (url.pathname === '/api/key' && request.method === 'POST' && options.saveKey) {
        const { key } = await body(request);
        if (typeof key !== 'string' || !key.trim()) return json(response, 400, { error: 'Paste a Venice API key.' });
        await options.saveKey(key.trim()); return json(response, 200, { ok: true });
      }
      if (url.pathname === '/api/pc' && request.method === 'POST' && options.savePc) { await options.savePc(await body(request)); return json(response, 200, { ok: true }); }
      if (url.pathname === '/api/settings' && request.method === 'GET') return json(response, 200, await store.settings());
      if (url.pathname === '/api/settings' && request.method === 'POST') return json(response, 200, await store.saveSettings(await body(request)));
      if (url.pathname === '/api/skills' && ['GET', 'POST'].includes(request.method!)) {
        const { path, on, session } = request.method === 'POST' ? await body(request) : Object.fromEntries(url.searchParams);
        if (session && !/^[0-9a-f-]{36}$/.test(session)) return json(response, 400, { error: 'That is not a session.' });
        const root = session ? (await store.get(session)).root : null;
        const list = async () => findSkills(root, store.directory, await store.enabledSkills());
        const found = await list(), skill = found.find(skill => skill.path === path);
        if (request.method === 'GET' && path === undefined) return json(response, 200, found);
        if (!skill) return json(response, 404, { error: 'That skill is no longer there. Close this and open it again.' });
        if (request.method === 'GET') return json(response, 200, { text: await skillText(skill) });
        if (typeof on !== 'boolean') return json(response, 400, { error: 'On must be true or false.' });
        if (on && skill.problem) return json(response, 400, { error: skill.problem });
        await store.setSkill(skill.path, on); return json(response, 200, await list());
      }
      const change = url.pathname.match(/^\/api\/skills\/(look|add|remove)$/)?.[1];
      if (change && request.method === 'POST') {
        const { source, commit, id, path } = await body(request);
        if (change === 'remove') {
          const skill = (await findSkills(null, store.directory, [])).find(skill => skill.path === path);
          if (!skill) return json(response, 404, { error: 'That skill is no longer there. Close this and open it again.' });
          await removeSkill(store, skill); return json(response, 200, { ok: true });
        }
        if (typeof source !== 'string' || !source.trim()) return json(response, 400, { error: 'Choose a folder, or paste a GitHub link.' });
        const from = isLink(source) ? source : await projectRoot(source);
        if (change === 'look') {
          const found = await lookUp(from, { commit, only: id });
          return json(response, 200, { ...found, skills: found.skills.map(({ files, ...skill }) => ({ ...skill, files: files.length })) });
        }
        if (typeof id !== 'string') return json(response, 400, { error: 'Choose one of the skills.' });
        return json(response, 200, { name: await addSkill(store, from, id, { commit }) });
      }
      if (url.pathname === '/api/marketplace' && request.method === 'GET') {
        const { online, items } = await (options.marketplace || (() => marketplace(join(publicDirectory, 'marketplace.json'))))();
        const [skills, servers] = await Promise.all([findSkills(null, store.directory, []), store.mcpServers()]);
        const added = { skill: skills.map(({ name }) => name.toLowerCase()), mcp: servers.map(({ name }) => name.toLowerCase()) };
        return json(response, 200, { online, items: items.map(item => ({ ...item, added: added[item.kind].includes(itemName(item).toLowerCase()) })) });
      }
      if (url.pathname === '/api/mcp' && request.method === 'GET') return json(response, 200, await engine.mcp.list());
      if (url.pathname === '/api/mcp' && request.method === 'POST') {
        const { action, name, command, env = '', on, tool, rule } = await body(request);
        if (action === 'add') {
          if (typeof command !== 'string' || typeof env !== 'string') return json(response, 400, { error: 'Type the command that starts the server, or paste its JSON.' });
          await engine.mcp.add(isServerJson(command) ? readServers(command) : [{ name, command, env: readKeys(env) }]);
        } else if (action === 'set') {
          if (typeof on !== 'boolean') return json(response, 400, { error: 'On must be true or false.' });
          await engine.mcp.setOn(name, on);
        } else if (action === 'remove') await engine.mcp.remove(name);
        else if (action === 'tool') await engine.mcp.setRule(name, tool, rule);
        else if (action === 'start') await engine.mcp.retry(name);
        else return json(response, 400, { error: 'There is nothing like that to do with an MCP server.' });
        // Starting can take a while, so the page asks how it is going.
        void engine.mcp.ready(new AbortController().signal).catch(() => {});
        return json(response, 200, await engine.mcp.list());
      }
      if (url.pathname === '/api/update' && request.method === 'GET') {
        try { return json(response, 200, { current: packageJson.version, update: await (options.updates || (() => lookForUpdate(packageJson.version)))() }); }
        catch { return json(response, 200, { current: packageJson.version, update: null, unavailable: true }); }
      }
      // After a reply the page wants the new balance soon, but every open page asks, so not more often than this.
      if (url.pathname === '/api/room' && request.method === 'GET' && process.env.VENICE_API_KEY) void engine.daily().catch(() => {});
      if (url.pathname === '/api/room' && request.method === 'GET') return json(response, 200, await room(url.searchParams.has('fresh') ? 5000 : undefined));
      if (url.pathname === '/api/towns' && request.method === 'GET') { const name = (url.searchParams.get('name') || '').trim(); return name ? json(response, 200, await findTowns(name.slice(0, 100), engine.fetcher)) : json(response, 400, { error: 'Type the name of a town.' }); }
      if (url.pathname === '/api/diary' && ['GET', 'POST'].includes(request.method!)) {
        const torn = request.method === 'POST' ? (await body(request)).tear : null;
        const pages = torn === null ? await store.diary() : await store.changeDiary(pages => pages.map(page => page.day === torn ? { ...page, text: '' } : page));
        return json(response, 200, pages.filter(page => page.text).reverse());
      }
      if (url.pathname === '/api/budget' && request.method === 'POST') { const { action, amount } = await body(request); await store.changeBudget(action, amount); return json(response, 200, await room()); }
      if (url.pathname === '/api/things' && request.method === 'POST') {
        const data = await body(request);
        if (data.action === 'make') {
          if (!/^[0-9a-f-]{36}$/.test(data.session)) return json(response, 400, { error: 'That is not a session.' });
          await engine.makeThing(data.session, true); return json(response, 200, await room());
        }
        if (data.action === 'scrap') {
          if (!/^[0-9a-f-]{36}$/.test(data.session)) return json(response, 400, { error: 'That is not a session.' });
          const session = await store.get(data.session), project = await projectOf(session);
          await store.changeThings(things => scrapProject(things, { project, session: session.id, from: nameOf(session, project), createdAt: session.createdAt }));
          return json(response, 200, await room());
        }
        if (data.action === 'revive') { await store.changeThings(things => reviveProject(things, data.id)); return json(response, 200, await room()); }
        const lastWorked = new Map<string, string>();
        // Newest first, so the first chat of a project says when it was last worked on.
        if (data.action === 'keep') for (const session of await store.list()) { const project = await projectOf(session); if (!lastWorked.has(project)) lastWorked.set(project, session.updatedAt); }
        await store.changeThings(things => data.action === 'keep' ? keepThing(things, data.id, lastWorked) : changeThing(things, data.id, data));
        return json(response, 200, await room());
      }
      if (url.pathname === '/api/states' && request.method === 'GET') return json(response, 200, engine.states());
      if (url.pathname === '/api/sessions' && request.method === 'GET') return json(response, 200, (await store.list(url.searchParams.get('query') || '')).map(({ messages, events, ...about }) => about));
      if (url.pathname === '/api/sessions' && request.method === 'POST') {
        const data = await body(request);
        const root = typeof data.root === 'string' ? await projectRoot(data.root) : defaultRoot;
        if (!root) return json(response, 400, { error: 'Choose a project folder.' });
        const created = await store.create(root);
        if ((await store.settings()).autoEdits) await store.setAutoEdits(created.id, true);
        return json(response, 201, await describe(await store.get(created.id), stateOf(created.id)));
      }
      if (url.pathname === '/api/choose-folder' && request.method === 'POST') return json(response, 200, { root: await (options.chooseFolder || chooseFolderOnMac)((await body(request)).for === 'skill' ? 'Choose a skill for Pip' : 'Choose a project for Pip') });
      const match = url.pathname.match(/^\/api\/sessions\/([0-9a-f-]{36})(?:\/(prompt|compact|undo|disallow|withdraw|rename|auto-edits|commands|files|end-command|delete|stop|events|live|made|preview))?$/);
      if (match) {
        const id = match[1], action = match[2];
        if (action === 'live' && request.method === 'GET') return json(response, 200, engine.live(id));
        const state = stateOf(id), session = await store.get(id);
        if (session.parent && request.method === 'POST') return json(response, 400, { error: 'That is the helper’s own chat.' });
        if (!action && request.method === 'GET') {
          const after = url.searchParams.get('after');
          if (after === null) return json(response, 200, await describe(session, state));
          if (!/^\d+$/.test(after)) return json(response, 400, { error: 'After must be a number of events.' });
          // Long chats run to many megabytes, so the page asks only for what it has not seen.
          return json(response, 200, { ...await describe(session, state), messages: undefined, events: session.events.slice(Number(after)) });
        }
        // On his own computer the page shows his screen instead.
        if (action === 'preview' && !options.ownComputer) {
          if (request.method === 'POST') await previews.allowInternet(id);
          return json(response, 200, await previews.page(session));
        }
        if (action === 'made' && request.method === 'GET') {
          // Only files a tool in this chat says it made, and only as what they are.
          const made = (session.events.find(event => event.id === Number(url.searchParams.get('event')) && event.type === 'tool')?.data as any)?.made?.[Number(url.searchParams.get('item'))], type = typeof made === 'string' && types[extname(made)];
          if (!type || !/^(image|video)\//.test(type) || extname(made) === '.svg') return json(response, 404, { error: 'Not found.' });
          return await sendFile(request, response, (await contained(session.root, made)).path, { 'content-type': type, 'cache-control': 'no-cache' });
        }
        if (action === 'prompt' && request.method === 'POST') {
          const data = await body(request, 30_000_000);
          const attached = readImages(data.images, await store.model());
          if (typeof data.text !== 'string' || (!data.text.trim() && !attached.length)) return json(response, 400, { error: 'Prompt must be a non-empty string.' });
          if (![undefined, 'plan', 'build'].includes(data.mode)) return json(response, 400, { error: 'Mode must be plan or build.' });
          const images = await Promise.all(attached.map(image => store.saveImage(image)));
          void engine.send(id, data.text, { images, mode: data.mode }).catch(() => {});
          return json(response, 202, { ok: true });
        }
        if (action === 'compact' && request.method === 'POST') {
          if (engine.isBusy(id)) return json(response, 409, { error: 'Pip is already working in this session.' });
          void engine.compact(id).catch(() => {});
          return json(response, 202, { ok: true });
        }
        if (action === 'undo' && request.method === 'POST') {
          const { event } = await body(request);
          if (!Number.isInteger(event)) return json(response, 400, { error: 'Event must be a number.' });
          await engine.undo(id, event); return json(response, 200, { ok: true });
        }
        if (action === 'disallow' && request.method === 'POST') {
          const { argv } = await body(request);
          if (!Array.isArray(argv)) return json(response, 400, { error: 'Argv must be a list.' });
          await store.disallowCommand(session.root, argv); return json(response, 200, { ok: true });
        }
        if (action === 'files' && request.method === 'GET') return json(response, 200, await findFiles(session.root, url.searchParams.get('query') || ''));
        if (action === 'commands' && request.method === 'GET') return json(response, 200, engine.commands(id).list());
        if (action === 'end-command' && request.method === 'POST') { await engine.commands(id).stop((await body(request)).id, 'Stopped by the user'); return json(response, 200, { ok: true }); }
        if (action === 'withdraw' && request.method === 'POST') return json(response, 200, engine.withdraw(id, (await body(request)).id));
        if (action === 'rename' && request.method === 'POST') {
          const { title } = await body(request);
          if (typeof title !== 'string' || !title.trim()) return json(response, 400, { error: 'Give the session a name.' });
          await store.rename(id, title.trim().slice(0, 100)); return json(response, 200, { ok: true });
        }
        if (action === 'auto-edits' && request.method === 'POST') {
          const { on } = await body(request);
          if (typeof on !== 'boolean') return json(response, 400, { error: 'On must be true or false.' });
          await store.setAutoEdits(id, on); return json(response, 200, { ok: true });
        }
        if (action === 'delete' && request.method === 'POST') {
          if (engine.isBusy(id) || engine.helper(id)) return json(response, 409, { error: 'Pip is still working in this session. Stop him first.' });
          await engine.commands(id).stopAll(); await previews.close(id); await store.remove(id); return json(response, 200, { ok: true });
        }
        if (action === 'stop' && request.method === 'POST') { await engine.stop(id); return json(response, 200, { ok: true }); }
        if (action === 'events' && request.method === 'GET') {
          const after = Math.max(0, Number(request.headers['last-event-id']) || Number(url.searchParams.get('after')) || 0);
          response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
          for (const event of session.events.filter(e => e.id > after)) response.write(`id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
          response.write(': connected\n\n'); response.end(); return;
        }
      }
      const approval = url.pathname.match(/^\/api\/approvals\/([0-9a-f-]{36})$/);
      if (approval && request.method === 'POST') {
        const data = await body(request);
        if (typeof data.allow !== 'boolean') return json(response, 400, { error: 'Allow must be true or false.' });
        await engine.respond(approval[1], data.allow, data.always === true); return json(response, 200, { ok: true });
      }
      if (url.pathname.startsWith('/api/')) return json(response, 404, { error: 'Not found.' });
      if (request.method !== 'GET' && request.method !== 'HEAD') return json(response, 405, { error: 'Method not allowed.' });
      const path = resolve(publicDirectory, `.${url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)}`);
      if (!path.startsWith(`${publicDirectory}/`)) return json(response, 404, { error: 'Not found.' });
      const content = await readFile(path);
      response.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'cache-control': 'no-cache',
        // A page Pip builds is shown in a frame. It may not leave this computer, or put Pip's own page in a frame.
        ...(extname(path) === '.html' ? { 'content-security-policy': "frame-src 'self' http://127.0.0.1:* http://localhost:*; frame-ancestors 'none'" } : {}) });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      json(response, error.code === 'ENOENT' || /not found|Approval/i.test(message) ? 404 : /busy|working/i.test(message) ? 409 : 400, { error: message });
    }
  });
  await new Promise<void>((resolveListen, reject) => { server.once('error', reject); server.listen(options.port ?? 4173, options.host || '127.0.0.1', resolveListen); });
  const address = server.address();
  return { server, engine, port: typeof address === 'object' && address ? address.port : 0, close: async () => { await previews.close(); await new Promise<void>((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose())); } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = await createServer({ root: process.env.AGENT_PIP_ROOT, host: process.env.AGENT_PIP_HOST, ownComputer: process.env.AGENT_PIP_OWN_COMPUTER === '1' });
  console.log(`Agent Pip is awake at http://127.0.0.1:${app.port}`);
  console.log(`Project: ${await realpath(process.env.AGENT_PIP_ROOT || process.cwd())}`);
  if (!process.env.VENICE_API_KEY) console.log('Set VENICE_API_KEY before sending a prompt.');
  // Commands run in their own process groups, so quitting has to stop them explicitly.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, async () => {
    void app.close(); app.server.closeAllConnections();
    const stopped = await app.engine.stopAll();
    // A browser he opened would otherwise keep this running. A stubborn command needs half a second to be ended by force.
    setTimeout(() => process.exit(), stopped ? 700 : 0);
  });
}
