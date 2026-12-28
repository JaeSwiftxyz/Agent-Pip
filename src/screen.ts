import { execFile } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
export type Screen = { width: number; height: number };

/** The xdotool arguments for one action. Empty for a look. */
export function screenAction(args: any, { width, height }: Screen): string[] {
  const point = (x: unknown, y: unknown) => {
    if (typeof x !== 'number' || typeof y !== 'number' || !(x >= 0 && x < width && y >= 0 && y < height)) throw new Error(`${args.action} needs x and y inside the screen, which is ${width} by ${height} pixels.`);
    return ['mousemove', String(Math.round(x)), String(Math.round(y))];
  };
  const text = () => { if (typeof args.text !== 'string' || !args.text) throw new Error(`${args.action} needs text.`); return args.text; };
  switch (args.action) {
    case 'look': return [];
    case 'move': return point(args.x, args.y);
    case 'click': return [...point(args.x, args.y), 'click', '1'];
    case 'double_click': return [...point(args.x, args.y), 'click', '--repeat', '2', '--delay', '80', '1'];
    case 'right_click': return [...point(args.x, args.y), 'click', '3'];
    // Programs only notice a drag when the pointer moves while the button is down, and not all at once.
    case 'drag': return [...point(args.x, args.y), 'mousedown', '1', 'sleep', '0.1', ...point((args.x + args.to_x) / 2, (args.y + args.to_y) / 2), 'sleep', '0.1', ...point(args.to_x, args.to_y), 'sleep', '0.1', 'mouseup', '1'];
    case 'scroll': {
      const notches = Math.round(Number(args.notches));
      if (!notches || Math.abs(notches) > 50) throw new Error('scroll needs notches, from 1 to 50 for down or -1 to -50 for up.');
      return [...point(args.x, args.y), 'click', '--repeat', String(Math.abs(notches)), '--delay', '30', notches > 0 ? '5' : '4'];
    }
    case 'type': return ['type', '--delay', '15', '--', text()];
    case 'key': return ['key', '--', ...text().split(/\s+/).filter(Boolean)];
    default: throw new Error('That is not something use_screen can do.');
  }
}

/** Does one thing on the Linux desktop Agent Pip runs on, then takes a picture of the result. */
export async function useScreen(args: any, signal: AbortSignal) {
  const { stdout } = await run('xdotool', ['getdisplaygeometry'], { signal });
  const [width, height] = stdout.trim().split(' ').map(Number), action = screenAction(args, { width, height });
  if (action.length) await run('xdotool', action, { signal, timeout: 60_000 });
  await pause(Math.min(Math.max(Number(args.seconds) || (action.length ? 1 : 0), 0), 30) * 1000, undefined, { signal });
  const file = join(tmpdir(), `agent-pip-screen-${process.pid}-${Date.now()}.jpg`);
  try {
    await run('xfce4-screenshooter', ['--fullscreen', '--mouse', '--save', file], { signal, timeout: 15_000 });
    return { content: `Done. The screenshot that follows is ${width} by ${height} pixels.`, image: await readFile(file) };
  } finally { await rm(file, { force: true }); }
}
