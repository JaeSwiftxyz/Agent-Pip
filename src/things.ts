import { randomUUID } from 'node:crypto';
import { LOGOS } from './logos.ts';
import { definition, schema } from './tools.ts';
import type { Message, Session } from './types.ts';

/** A pixel picture. Each character of a row is a colour in the palette, or a dot for nothing. `glow` is the colour of its light in the evening. */
export type Art = { palette: Record<string, string>; rows: string[]; glow?: string };
export const PLACES = { rail: 'Curtain rail', lights: 'Fairy lights', wall: 'Wall', top: 'Top shelf', shelf: 'Middle shelf', lamp: 'Beside the lamp' } as const;
export type Place = keyof typeof PLACES;
/** Something Pip made to remember a project by. Without a place it is in his box. One the user binned keeps only what stops him making it again. `scrapped` is for a project the user gave up on; without art, he had not made anything for it. */
export type Thing = { scrapped?: true; id: string; project: string; session: string; from: string; createdAt: string; state: 'offered' | 'kept' | 'binned'; name: string; about: string; place: Place | null; pinned: boolean; art?: Art };

const isPlace = (value: unknown): value is Place => typeof value === 'string' && Object.hasOwn(PLACES, value);
const isColour = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const OUTLINE = '#2b1a1e', LARGEST = 28;

/** The same dark line around everything, so it all looks at home in the room. */
export function outlined({ palette, rows, glow }: Art): Art {
  const mark = [...'#@%&*'].find(letter => !(letter in palette))!, width = rows[0].length, solid = (x: number, y: number) => (rows[y]?.[x] ?? '.') !== '.';
  const next = Array.from({ length: rows.length + 2 }, (_, down) => Array.from({ length: width + 2 }, (_, along) => {
    const x = along - 1, y = down - 1;
    return solid(x, y) ? rows[y][x] : solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1) ? mark : '.';
  }).join(''));
  return { palette: { ...palette, [mark]: OUTLINE }, rows: next, ...(glow ? { glow } : {}) };
}

/** Reads the art a model drew, refusing what could not be shown. */
export function readArt(input: any): Art {
  const palette = Object.fromEntries(Object.entries(input?.palette || {}).filter(([letter, colour]) => letter.length === 1 && letter !== '.' && isColour(colour))) as Record<string, string>;
  if (!Array.isArray(input?.rows) || !input.rows.length || input.rows.length > 100 || input.rows.some((row: unknown) => typeof row !== 'string' || row.length > 100)) throw new Error('Pip’s drawing did not come out.');
  let rows: string[] = input.rows.map((row: string) => [...row].map(letter => Object.hasOwn(palette, letter) ? letter : '.').join(''));
  const width = Math.max(...rows.map(row => row.length)); rows = rows.map(row => row.padEnd(width, '.'));
  const used = rows.flatMap((row, y) => /[^.]/.test(row) ? [y] : []), columns = Array.from({ length: width }, (_, x) => x).filter(x => rows.some(row => row[x] !== '.'));
  rows = rows.slice(used[0], used.at(-1)! + 1).map(row => row.slice(columns[0], columns.at(-1)! + 1));
  if (used.length < 6 || columns.length < 4 || rows.length > LARGEST || rows[0].length > LARGEST) throw new Error('Pip’s drawing did not come out.');
  return { palette, rows, ...(isColour(input.glow) ? { glow: input.glow.toLowerCase() } : {}) };
}

const cut = (text: string, most: number) => text.length > most ? `${text.slice(0, most)}…` : text;
/** Asks for one object to remember a project by. Only a sketch of the chat is sent, so it costs little whatever the chat's length. */
export function thingRequest(session: Session, others: Thing[], asked: boolean): Message[] {
  const said = (role: string) => session.messages.filter(message => message.role === role && !message.from && message.content.trim()), summary = session.events.findLast(event => event.type === 'compact' && event.text)?.text;
  const files = [...new Set(session.events.filter(event => event.type === 'tool' && ['write_file', 'edit_file'].includes((event.data as any).tool)).map(event => (event.data as any).path ?? (event.data as any).args.path))];
  return [{ role: 'system', content: `You are Pip, a ginger kitten who builds software with the user from a cosy pixel-art workshop. After finishing something together you make one small object for your room to remember it by: something a visitor would connect with that project straight away. A bakery website gets a loaf, a weather app a little cloud, work on Solana the Solana logo as a lamp.

Reply with JSON only, no other text:
{"ready": true, "about": "one or two short plain sentences to the user on what the two of you made", "name": "two to four words for the object", "place": "rail", "logo": null, "glow": null, "palette": {"a": "#c98a4b"}, "rows": ["....aaaa....", "..."]}

ready: ${asked ? 'always true; the user asked for one now.' : 'true only if something was made and works, or a clear stage of it is finished. If the work is still under way, broken, or was only questions and small chores, reply {"ready": false} and nothing else.'}
place: rail (hangs in front of the window), lights (hangs from the fairy lights), wall (hangs on the wall), top or shelf (stands on a bookshelf), lamp (stands beside a lamp).
logo: if the project is really about one of these, give its name and leave out palette and rows: ${Object.keys(LOGOS).join(', ')}. A project that merely uses a tool is not about it. Prefer what the project is for.
glow: a #rrggbb colour if the object is a light, otherwise null.
palette and rows: pixel art of the object, 18 to 24 rows of 18 to 24 characters, all the same length. Each character is a one-letter palette key, or a dot for empty. Use 4 to 10 warm, slightly muted colours, with a lighter one where light falls from the top left and a darker one at the bottom right. Draw one object, large, centred, with a clear shape and few details. No outline (one is added), no background, no words.` },
  { role: 'user', content: [`Project: ${session.root.split(/[\\/]/).at(-1)}`, `Chat: ${session.title}`, ...(summary ? [`Earlier summary:\n${cut(summary, 2500)}`] : []),
    `What the user asked for:\n${said('user').slice(-10).map(message => `- ${cut(message.content, 400)}`).join('\n')}`, ...(files.length ? [`Files changed: ${files.slice(-30).join(', ')}`] : []),
    `Your last reply:\n${cut(said('assistant').at(-1)?.content || '', 1500)}`, ...(others.length ? [`Already made, so choose something different: ${others.map(thing => thing.name).join(', ')}`] : [])].join('\n\n') }];
}

/** Lets him put something in his own room when the user asks for it in a chat. He draws it himself, so it costs no more than the reply. */
export function roomTool(things: Thing[]) {
  const there = (place: string) => things.find(thing => thing.state === 'kept' && thing.place === place);
  return definition('put_in_room', `Make a small pixel-art object and put it in your own room: the cosy workshop where the user watches you, a ginger kitten, on your webcam. This is the only way to add to your room, and the way to do it whenever the user asks for something for your room, shelf, wall, window or lamp. Files, pictures, wallpaper and a computer's desktop are not your room. Only use it when the user asks. What is in each place now: ${Object.entries(PLACES).map(([place, label]) => { const thing = there(place); return `${place} (${label.toLowerCase()}): ${thing ? `${thing.name}${thing.pinned ? ', pinned by the user' : ''}` : 'empty'}`; }).join('; ')}. Use the place the user names. Otherwise choose an empty one, and never one that is pinned. Whatever was there goes in your box.`, schema({
    name: { type: 'string', description: 'Two to four words.' }, about: { type: 'string', description: 'One or two short plain sentences to the user on what it is and why you chose it.' },
    place: { type: 'string', enum: Object.keys(PLACES), description: 'rail and lights hang, wall hangs flat, and top, shelf and lamp stand.' },
    glow: { type: 'string', description: 'A #rrggbb colour, only if it is a light.' },
    palette: { type: 'object', additionalProperties: { type: 'string' }, description: 'One-letter keys with #rrggbb colours, such as {"a": "#c98a4b"}. Use 4 to 10 warm, slightly muted ones.' },
    rows: { type: 'array', items: { type: 'string' }, description: '18 to 24 strings of 18 to 24 characters, all the same length. Each character is a palette key, or a dot for empty. One object, large and centred, with a clear shape and few details, lighter at the top left and darker at the bottom right. No outline (one is added), no background, no words.' },
  }, ['name', 'about', 'place', 'palette', 'rows']));
}
/** Puts it where he was asked to, and says so. */
export function putInRoom(things: Thing[], input: any, about: Pick<Thing, 'project' | 'session' | 'from'>) {
  if (!isPlace(input.place)) throw new Error(`place must be one of: ${Object.keys(PLACES).join(', ')}.`);
  let made; try { made = readThing(JSON.stringify({ ...input, ready: true, logo: null }))!; } catch { throw new Error(`The drawing could not be used, so nothing was added. It needs a name, a palette of one-letter keys with #rrggbb colours, and 18 to 24 rows of up to ${LARGEST} characters made of those keys and dots.`); }
  const there = things.find(thing => thing.state === 'kept' && thing.place === input.place), thing: Thing = { id: randomUUID(), ...about, createdAt: new Date().toISOString(), state: 'kept', pinned: false, ...made, place: null };
  things.push(thing); changeThing(things, thing.id, { action: 'move', place: input.place });
  return `${thing.name} is in your room now, where the user can see it on your webcam: ${PLACES[input.place].toLowerCase()}.${there ? ` ${there.name} was there, and is in your box now.` : ''} The user can click it to move it, pin it or bin it.`;
}

/** Null when he thinks it is too early. */
export function readThing(reply: string): Pick<Thing, 'name' | 'about' | 'place' | 'art'> | null {
  let input: any;
  try { input = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1)); } catch { throw new Error('Pip’s drawing did not come out.'); }
  if (input?.ready === false) return null;
  if (typeof input?.name !== 'string' || !input.name.trim() || typeof input.about !== 'string') throw new Error('Pip’s drawing did not come out.');
  const art = typeof input.logo === 'string' && Object.hasOwn(LOGOS, input.logo) ? LOGOS[input.logo] : readArt(input);
  return { name: input.name.trim().slice(0, 60), about: input.about.trim().slice(0, 400), place: isPlace(input.place) ? input.place : null, art: outlined(art) };
}

/** Puts a new thing where it was meant to go, or in any empty place. In a full room it takes the place of the one whose project was left alone longest, unless that is pinned. */
export function keepThing(things: Thing[], id: string, lastWorked: Map<string, string>) {
  const thing = things.find(thing => thing.id === id && thing.state === 'offered'); if (!thing) throw new Error('Thing not found.');
  const shown = things.filter(other => other.state === 'kept' && other.place), free = (Object.keys(PLACES) as Place[]).filter(place => !shown.some(other => other.place === place));
  thing.state = 'kept';
  if (thing.place && free.includes(thing.place)) return;
  if (free.length) { thing.place = free[0]; return; }
  const when = (other: Thing) => lastWorked.get(other.project) || '';
  const [oldest] = shown.filter(other => !other.pinned).sort((a, b) => when(a).localeCompare(when(b)) || a.createdAt.localeCompare(b.createdAt));
  thing.place = oldest?.place ?? null; if (oldest) oldest.place = null;
}

export function changeThing(things: Thing[], id: string, { action, place, pinned }: any) {
  const thing = things.find(thing => thing.id === id && thing.state !== 'binned'); if (!thing) throw new Error('Thing not found.');
  if (action === 'bin') { thing.state = 'binned'; thing.place = null; thing.pinned = false; delete thing.art; return; }
  if (thing.state !== 'kept') throw new Error('Keep it first.');
  if (thing.scrapped) throw new Error('Give the project another go first.');
  if (action === 'pin' && typeof pinned === 'boolean') { thing.pinned = pinned; return; }
  if (action !== 'move' || !(place === null || isPlace(place))) throw new Error('There is nothing like that to do with it.');
  // Whatever was there goes to where this one came from.
  const there = place && things.find(other => other !== thing && other.state === 'kept' && other.place === place);
  if (there) there.place = thing.place;
  thing.place = place;
}

/** Puts everything made for a project in the scrap box. A project he made nothing for gets an entry without art. */
export function scrapProject(things: Thing[], about: Pick<Thing, 'project' | 'session' | 'from' | 'createdAt'>) {
  const made = things.filter(thing => thing.project === about.project && thing.state !== 'binned');
  if (!made.length) things.push(made[0] = { id: randomUUID(), ...about, state: 'kept', name: about.from, about: '', place: null, pinned: false });
  for (const thing of made) Object.assign(thing, { state: 'kept', place: null, pinned: false, scrapped: true });
}
/** Takes a project out of the scrap box. What he made goes back on the gallery's shelves. */
export function reviveProject(things: Thing[], id: string) {
  const found = things.find(thing => thing.id === id && thing.scrapped); if (!found) throw new Error('Thing not found.');
  for (const thing of things.filter(thing => thing.project === found.project && thing.scrapped)) if (thing.art) delete thing.scrapped; else things.splice(things.indexOf(thing), 1);
}
