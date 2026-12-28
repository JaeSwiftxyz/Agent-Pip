import { execFile } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
/** The size of the screen, and where the pointer is on it. */
export type Screen = { width: number; height: number; x: number; y: number };

/** Moves the pointer the way a hand does, slow at both ends, so it can be followed by eye and programs notice it passing. */
function glide(fromX: number, fromY: number, toX: number, toY: number) {
  const steps = Math.min(24, Math.ceil(Math.hypot(toX - fromX, toY - fromY) / 20)), moves: string[] = [];
  for (let step = 1; step < steps; step++) {
    const part = step / steps, eased = part * part * (3 - 2 * part);
    moves.push('mousemove', String(Math.round(fromX + (toX - fromX) * eased)), String(Math.round(fromY + (toY - fromY) * eased)), 'sleep', '0.012');
  }
  return [...moves, 'mousemove', String(toX), String(toY)];
}

/** The xdotool runs that make up one action. None for a look. */
export function screenAction(args: any, { width, height, x: atX, y: atY }: Screen): string[][] {
  const point = (x: unknown, y: unknown) => {
    if (typeof x !== 'number' || typeof y !== 'number' || !(x >= 0 && x < width && y >= 0 && y < height)) throw new Error(`${args.action} needs x and y inside the screen, which is ${width} by ${height} pixels.`);
    return [Math.floor(x), Math.floor(y)] as const;
  };
  const move = () => glide(atX, atY, ...point(args.x, args.y));
  const text = () => { if (typeof args.text !== 'string' || !args.text) throw new Error(`${args.action} needs text.`); return args.text as string; };
  switch (args.action) {
    case 'look': return [];
    case 'move': return [move()];
    case 'click': return [[...move(), 'click', '1']];
    case 'double_click': return [[...move(), 'click', '--repeat', '2', '--delay', '80', '1']];
    case 'right_click': return [[...move(), 'click', '3']];
    case 'drag': return [[...move(), 'mousedown', '1', 'sleep', '0.1', ...glide(...point(args.x, args.y), ...point(args.to_x, args.to_y)), 'sleep', '0.1', 'mouseup', '1']];
    case 'scroll': {
      const notches = Math.round(Number(args.notches));
      if (!notches || Math.abs(notches) > 50) throw new Error('scroll needs notches, from 1 to 50 for down or -1 to -50 for up.');
      return [[...move(), 'click', '--repeat', String(Math.abs(notches)), '--delay', '30', notches > 0 ? '5' : '4']];
    }
    // Programs can miss a line break in the middle of fast typing, so each is a press of its own.
    case 'type': return text().split(/\r?\n/).flatMap((line, index) => [...(index ? [['key', 'Return']] : []), ...(line ? [['type', '--delay', '12', '--', line]] : [])]);
    case 'key': return [['key', '--', ...text().split(/\s+/).filter(Boolean)]];
    default: throw new Error('That is not something use_screen can do.');
  }
}

async function currentScreen(signal: AbortSignal): Promise<Screen> {
  const [width, height, x, y] = (await run('xdotool', ['getdisplaygeometry', 'getmouselocation'], { signal })).stdout.match(/\d+/g)!.map(Number);
  return { width, height, x, y };
}
export async function movePointer(x: number, y: number, signal: AbortSignal) {
  for (const step of screenAction({ action: 'move', x, y }, await currentScreen(signal))) await run('xdotool', step, { signal });
}

/** Does some things in a row on the Linux desktop Agent Pip runs on, then takes a picture of the result. */
export async function useScreen(args: any, signal: AbortSignal) {
  // One action may also be given by itself, as it was in older sessions.
  const actions: any[] = Array.isArray(args.actions) ? args.actions : [args];
  if (!actions.length || actions.length > 20) throw new Error('use_screen takes from 1 to 20 actions.');
  // All are checked first, so a mistake in the last does not leave the rest half done.
  const start = await currentScreen(signal); for (const action of actions) screenAction(action, start);
  let acted = false;
  for (const action of actions) {
    // What the last action opened needs a moment before it can take the next.
    if (acted) await pause(300, undefined, { signal });
    for (const step of screenAction(action, await currentScreen(signal))) {
      try { await run('xdotool', step, { signal, timeout: 60_000 }); }
      // Stopped in the middle of a drag, the button would stay down.
      catch (error) { if (step.includes('mousedown')) await run('xdotool', ['mouseup', '1']).catch(() => {}); throw error; }
      acted = true;
    }
    const wait = Math.min(Math.max(Number(action.seconds) || 0, 0), 30);
    if (wait) await pause(wait * 1000, undefined, { signal });
  }
  if (acted && !actions.at(-1).seconds) await pause(700, undefined, { signal });
  const file = join(tmpdir(), `agent-pip-screen-${process.pid}-${Date.now()}.jpg`);
  try {
    await run('xfce4-screenshooter', ['--fullscreen', '--mouse', '--save', file], { signal, timeout: 15_000 });
    return { content: `Done. The screenshot that follows is ${start.width} by ${start.height} pixels.`, image: await readFile(file) };
  } finally { await rm(file, { force: true }); }
}
