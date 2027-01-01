import { mkdir, open, unlink } from 'node:fs/promises';
import { dirname, relative } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { contained, definition, schema, type PreparedTool } from './tools.ts';
import { veniceKey } from './venice.ts';

export type MediaKind = 'image' | 'video';
/** An empty list means the model leaves no choice. `prices` are US dollars for one image, by 'size/quality', 'size' or ''. Videos have a quote instead. */
export type MediaModel = { id: string; name: string; private: boolean; shapes: string[]; sizes: string[]; qualities: string[]; lengths: string[]; usual: { shape: string; size: string; quality: string; length: string }; prices: Record<string, number>; longest: number; pixels?: true; sound?: true; retires?: string };
/** What the user picked. `ask` is whether each image needs a yes; videos always do. `blur` is Venice's filter for adult images. */
export type MediaChoice = { model: MediaModel; count: number; shape: string; size: string; quality: string; length: string; sound: boolean; blur: boolean; ask: boolean };
type Wanted = Pick<MediaChoice, 'count' | 'shape' | 'size' | 'quality' | 'length' | 'sound'>;
/** A video that is paid for and not saved yet. Venice keeps it for a day. */
export type VideoJob = { id: string; session: string; model: string; path: string; price: number; createdAt: string; url?: string };

const API = 'https://api.venice.ai/api/v1', DAY = 86_400_000;
// Models without shapes of their own take pixels: at most 1,280, in steps of 16.
const PIXELS: Record<string, [number, number]> = { '1:1': [1024, 1024], '4:3': [1152, 864], '3:2': [1248, 832], '16:9': [1280, 720], '3:4': [864, 1152], '2:3': [832, 1248], '9:16': [720, 1280] };

export const DEFAULT_MEDIA: Record<MediaKind, MediaChoice> = {
  image: { count: 1, shape: '1:1', size: '', quality: '', length: '', sound: false, blur: true, ask: true, model: { id: 'z-image-turbo', name: 'Z-Image Turbo', private: true, shapes: Object.keys(PIXELS), sizes: [], qualities: [], lengths: [], usual: { shape: '1:1', size: '', quality: '', length: '' }, prices: { '': 0.01 }, longest: 7500, pixels: true } },
  video: { count: 1, shape: '16:9', size: '720p', quality: '', length: '5s', sound: false, blur: true, ask: true, model: { id: 'longcat-distilled-text-to-video', name: 'Longcat Distilled', private: true, shapes: ['16:9', '9:16', '1:1'], sizes: ['720p'], qualities: [], lengths: ['5s', '10s', '15s', '20s', '30s'], usual: { shape: '16:9', size: '720p', quality: '', length: '5s' }, prices: {}, longest: 2500 } },
};

function pricesOf({ generation, resolutions = {}, quality = {} }: any): Record<string, number> {
  return Object.fromEntries([...(generation ? [['', generation.usd]] : []), ...Object.entries<any>(resolutions).map(([size, { usd }]) => [size, usd]),
    ...Object.entries<any>(quality).flatMap(([size, levels]) => Object.entries<any>(levels).map(([level, { usd }]) => [`${size}/${level}`, usd]))]);
}
/** The models that make images, or that make videos from a description. */
export async function listMedia(kind: MediaKind, fetcher: typeof fetch = fetch): Promise<MediaModel[]> {
  const response = await fetcher(`${API}/models?type=${kind}`, { signal: AbortSignal.timeout(20_000) }).catch(() => { throw new Error('Could not reach Venice for the list of models. Try again when you are online.'); });
  if (!response.ok) throw new Error(`Venice could not list its models just now (${response.status}).`);
  return (await response.json()).data.filter(({ model_spec: spec }: any) => !spec.offline && (kind === 'image' || spec.constraints?.model_type === 'text-to-video'))
    .map(({ id, model_spec: { name, privacy, pricing, deprecation, constraints: can = {} } }: any): MediaModel => {
      const image = kind === 'image', pixels = image && !can.aspectRatios?.length;
      const shapes = (image ? pixels ? Object.keys(PIXELS) : can.aspectRatios : can.aspect_ratios) || [], sizes = can.resolutions || [], qualities = can.qualities || [], lengths = can.durations || [];
      const first = (list: string[], ...liked: string[]) => liked.find(item => list.includes(item)) ?? list[0] ?? '';
      return { id, name, private: privacy === 'private', shapes, sizes, qualities, lengths, prices: image ? pricesOf(pricing || {}) : {}, longest: (image ? can.promptCharacterLimit : can.prompt_character_limit) || 2500,
        usual: { shape: first(shapes, can.defaultAspectRatio, '16:9'), size: first(sizes, can.defaultResolution, '720p', '768P', '1080p'), quality: first(qualities, can.defaultQuality), length: first(lengths, '5s', '6s') },
        ...(pixels ? { pixels: true } : {}), ...(can.audio_configurable ? { sound: true } : {}), ...(deprecation ? { retires: deprecation.date } : {}) };
    })
    // Background removal is listed with the image models, but has no price for making one.
    .filter((model: MediaModel) => kind === 'video' ? model.lengths.length : Object.keys(model.prices).length)
    .sort((a: MediaModel, b: MediaModel) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

/** The user's choices with this model. Any it does not offer become its usual ones. */
export function fitChoice(model: MediaModel, wanted: any, before: MediaChoice): MediaChoice {
  const all = { ...before, ...wanted }, one = (value: unknown, list: string[], usual: string) => list.includes(value as string) ? value as string : usual;
  return { model, count: Number.isInteger(all.count) && all.count >= 1 && all.count <= 4 ? all.count : 1, shape: one(all.shape, model.shapes, model.usual.shape), size: one(all.size, model.sizes, model.usual.size), quality: one(all.quality, model.qualities, model.usual.quality), length: one(all.length, model.lengths, model.usual.length),
    sound: Boolean(model.sound) && all.sound === true, blur: all.blur !== false, ask: all.ask !== false };
}

const post = (path: string, body: object, signal: AbortSignal, fetcher: typeof fetch, key = true) => fetcher(`${API}/${path}`, { method: 'POST', headers: { ...(key ? { Authorization: `Bearer ${veniceKey()}` } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
const refused = async (response: Response) => new Error(`Venice returned ${response.status}: ${(await response.text()).slice(0, 500)}`);
const videoRequest = (model: MediaModel, { shape, size, length, sound }: Wanted) => ({ model: model.id, duration: length, ...(shape ? { aspect_ratio: shape } : {}), ...(size ? { resolution: size } : {}), ...(model.sound ? { audio: sound } : {}) });
/** What this will cost in US dollars. Asking is free. */
export async function priceOf(kind: MediaKind, model: MediaModel, wanted: Wanted, fetcher: typeof fetch = fetch): Promise<number> {
  if (kind === 'image') {
    const { size, quality, count } = wanted, price = model.prices[`${size}/${quality}`] ?? model.prices[size] ?? model.prices[''];
    if (price === undefined) throw new Error(`Venice gives no price for ${model.name} like that.`);
    return price * count;
  }
  const response = await post('video/quote', videoRequest(model, wanted), AbortSignal.timeout(20_000), fetcher, false);
  if (!response.ok) throw await refused(response);
  const { quote } = await response.json();
  if (typeof quote !== 'number') throw new Error('Venice gave no price for that video, so it was not made.');
  return quote;
}

const offered = (list: string[]) => list.length > 12 ? `${list[0]} to ${list.at(-1)}, such as ${list[1]}` : list.join(', ');
/** Describes the model the user picked, so Pip only asks for what it can do. */
export function mediaTool(kind: MediaKind, { model, count, shape, size, quality, length, sound }: MediaChoice) {
  const option = (name: string, list: string[], usual: string) => list.length > 1 ? { [name]: { type: 'string', description: `One of: ${offered(list)}. The user's choice: ${usual}.` } } : {};
  const shared = { prompt: { type: 'string', description: `What it should show, in detail. At most ${model.longest} characters.` }, path: { type: 'string', description: `Where to save it in the project, without an ending. Otherwise it goes in ${kind}s.` } };
  const leave = 'Leave the other options out unless the user asked for something else, as they have picked what they like.';
  return kind === 'image'
    ? definition('generate_image', `Make images from a description with ${model.name}, and save them in the project. The user sees them in the chat; you do not. It costs money, so only use it when the user wants an image, and once for each request. ${leave}`, schema({ ...shared, count: { type: 'integer', minimum: 1, maximum: 4, description: `How many versions. The user's choice: ${count}.` }, ...option('shape', model.shapes, shape), ...option('size', model.sizes, size), ...option('quality', model.qualities, quality) }, ['prompt']))
    : definition('generate_video', `Make one video from a description with ${model.name}, and save it in the project. It takes minutes and can cost dollars, so only use it when the user asks for a video, never to try something out. The user sees the price first and can refuse. ${leave}`, schema({ ...shared, ...option('shape', model.shapes, shape), ...option('size', model.sizes, size), ...option('length', model.lengths, length), ...(model.sound ? { sound: { type: 'boolean', description: `The user's choice: ${sound}.` } } : {}) }, ['prompt']));
}
/** Only offered while there is something to fetch. */
export const collectTool = definition('collect_video', 'Fetch videos the user already paid for in this chat that were not saved, because waiting for them was cut short. It costs nothing.', schema({}, []));

/** Checks what Pip asked for and prices it, before the user is asked. */
export async function prepareMedia(prepared: PreparedTool, kind: MediaKind, choice: MediaChoice, fetcher: typeof fetch = fetch) {
  const { args } = prepared, model = (await listMedia(kind, fetcher)).find(({ id }) => id === choice.model.id);
  if (!model) throw new Error(`Venice no longer offers ${choice.model.name}. The user can pick another ${kind} model: click the model's name below the message box, then ${kind === 'image' ? 'Images' : 'Videos'}.`);
  if (typeof args.prompt !== 'string' || !args.prompt.trim()) throw new Error(`${prepared.name} needs a prompt.`);
  if (args.prompt.length > model.longest) throw new Error(`${model.name} takes a prompt of at most ${model.longest} characters. This one has ${args.prompt.length}.`);
  const usual = fitChoice(model, {}, choice);
  const pick = (name: 'shape' | 'size' | 'quality' | 'length', list: string[]) => {
    if (args[name] === undefined) return usual[name];
    if (!list.includes(args[name])) throw new Error(list.length ? `${model.name} does not offer the ${name} ${args[name]}. It offers ${list.join(', ')}.` : `${model.name} leaves no choice of ${name}.`);
    return args[name] as string;
  };
  if (args.count !== undefined && !(Number.isInteger(args.count) && args.count >= 1 && args.count <= 4)) throw new Error('count must be from 1 to 4.');
  const wanted: Wanted = { count: kind === 'image' ? args.count ?? usual.count : 1, shape: pick('shape', model.shapes), size: pick('size', model.sizes), quality: pick('quality', model.qualities), length: pick('length', model.lengths), sound: Boolean(model.sound) && (typeof args.sound === 'boolean' ? args.sound : usual.sound) };
  const words = args.prompt.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 5).join('-').slice(0, 60) || kind, typed = typeof args.path === 'string' ? args.path.trim().replace(/\.(png|jpe?g|webp|mp4)$/i, '') : '';
  const { base, path } = await contained(prepared.root, !typed ? `${kind}s/${words}` : typed.endsWith('/') ? typed + words : typed, true), place = relative(base, path);
  if (!place || place.split(/[\\/]/).some(part => part.toLowerCase() === '.git')) throw new Error('Choose a file name somewhere else in the project.');
  prepared.approval = kind; prepared.media = { kind, model, wanted, blur: choice.blur, price: await priceOf(kind, model, wanted, fetcher) };
  // What the user is shown, with nothing left to guess.
  prepared.args = { prompt: args.prompt, path: place, model: model.name, private: model.private, price: prepared.media.price, ...Object.fromEntries(Object.entries(wanted).filter(([name, value]) => name === 'count' ? kind === 'image' : name === 'sound' ? model.sound : value)) };
}
export type PreparedMedia = { kind: MediaKind; model: MediaModel; wanted: Wanted; blur: boolean; price: number };

/** Saves under the first free name, so nothing is ever overwritten. Returns the path within the project. */
async function saveNew(root: string, requested: string, ending: string, content: Buffer | Readable, signal?: AbortSignal) {
  const { base, path } = await contained(root, requested, true); await mkdir(dirname(path), { recursive: true });
  for (let number = 1; ; number++) {
    const file = `${path}${number > 1 ? `-${number}` : ''}.${ending}`, handle = await open(file, 'wx', 0o644).catch(error => { if (error.code === 'EEXIST') return null; throw error; });
    if (!handle) continue;
    try { if (Buffer.isBuffer(content)) await handle.writeFile(content); else await pipeline(content, handle.createWriteStream(), { signal }); }
    catch (error) { await handle.close().catch(() => {}); await unlink(file).catch(() => {}); throw error; }
    await handle.close().catch(() => {}); return relative(base, file);
  }
}
/** Some makers send another format than the one asked for. */
function imageEnding(image: Buffer) {
  const start = image.subarray(0, 12).toString('latin1');
  return start.startsWith('\x89PNG') ? 'png' : start.startsWith('\xff\xd8\xff') ? 'jpg' : start.startsWith('RIFF') && start.endsWith('WEBP') ? 'webp' : null;
}
/** `paid` is called as soon as Venice has charged, before anything is saved. */
export async function makeImages({ root, args, media }: PreparedTool, signal: AbortSignal, paid: (usd: number) => Promise<unknown>, fetcher: typeof fetch = fetch): Promise<string[]> {
  const { model, wanted: { count, shape, size, quality }, blur, price } = media!, [width, height] = PIXELS[shape] || [];
  const response = await post('image/generate', { model: model.id, prompt: args.prompt, variants: count, format: 'png', hide_watermark: true, safe_mode: blur, ...(model.pixels ? { width, height } : shape ? { aspect_ratio: shape } : {}), ...(size ? { resolution: size } : {}), ...(quality ? { quality } : {}) }, AbortSignal.any([signal, AbortSignal.timeout(300_000)]), fetcher);
  if (!response.ok) throw await refused(response);
  if (response.headers.get('x-venice-is-content-violation') === 'true') throw new Error('Venice blocked that image because of its content rules. It was not charged.');
  const { images } = await response.json();
  if (!Array.isArray(images) || !images.length) throw new Error('Venice sent no image back.');
  await paid(price / count * images.length);
  const made: string[] = [];
  for (const image of images) {
    const content = Buffer.from(String(image).replace(/^data:[^,]*,/, ''), 'base64'), ending = imageEnding(content);
    if (!ending) throw new Error('Venice sent something that is not an image, so it was not saved.');
    made.push(await saveNew(root, args.path, ending, content));
  }
  return made;
}

/** Starts a video. Venice charges for it here. */
export async function queueVideo({ args, media }: PreparedTool, session: string, signal: AbortSignal, fetcher: typeof fetch = fetch): Promise<VideoJob> {
  signal.throwIfAborted();
  // Not tied to Stop: once it is sent, the number has to come back or the video is lost.
  const response = await post('video/queue', { ...videoRequest(media!.model, media!.wanted), prompt: args.prompt }, AbortSignal.timeout(120_000), fetcher);
  if (!response.ok) throw await refused(response);
  const { queue_id: id, download_url: url } = await response.json();
  return { id, session, model: media!.model.id, path: args.path, price: media!.price, createdAt: new Date().toISOString(), ...(url ? { url } : {}) };
}
export const isFresh = (job: VideoJob) => Date.now() - Date.parse(job.createdAt) < DAY;
/** The video cannot be had any more. */
export class VideoFailed extends Error { refunded: boolean; constructor(message: string, refunded: boolean) { super(message); this.refunded = refunded; } }
/** Waits for a video and saves it. Any error but VideoFailed leaves it to be fetched later. */
export async function collectVideo(job: VideoJob, root: string, signal: AbortSignal, fetcher: typeof fetch = fetch, every = 5000): Promise<string> {
  const until = Date.now() + 30 * 60_000;
  for (let trouble = 0; trouble < 12 && Date.now() < until; await pause(every, undefined, { signal })) {
    const response = await post('video/retrieve', { model: job.model, queue_id: job.id }, signal, fetcher).catch(error => { if (signal.aborted) throw error; return null; });
    if (response?.ok) {
      if (!response.headers.get('content-type')?.includes('json')) return saveNew(root, job.path, 'mp4', Readable.fromWeb(response.body as any), signal);
      const { status } = await response.json(); trouble = 0;
      if (status !== 'COMPLETED') continue;
      if (!job.url?.startsWith('https://')) throw new VideoFailed('Venice made the video but gave no address to fetch it from.', false);
      const file = await fetcher(job.url, { signal }).catch(error => { if (signal.aborted) throw error; return null; });
      if (file?.ok && file.body) return saveNew(root, job.path, 'mp4', Readable.fromWeb(file.body as any), signal);
      trouble++; continue;
    }
    // Too busy, or the key was refused: the video itself may be fine.
    if (!response || [401, 402, 429, 502, 503, 504].includes(response.status)) { trouble++; continue; }
    const detail = await response.text();
    throw new VideoFailed(`Venice could not make the video (${response.status}): ${detail.slice(0, 500)}`, /"credits_refunded"\s*:\s*true/.test(detail));
  }
  throw new Error('Venice has not sent the video yet.');
}
