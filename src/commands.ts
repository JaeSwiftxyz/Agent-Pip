import { spawn } from 'node:child_process';
import { setTimeout as pause } from 'node:timers/promises';
import { stripVTControlCharacters } from 'node:util';

/** Starts a command in its own process group, without Agent Pip's keys. `input` is written to its standard input. `ended` gives the exit code, or null if there was none. */
export function launch(argv: string[], root: string, onOutput: (text: string, isError: boolean) => void, options: { env?: Record<string, string>; input?: string } = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^(VENICE_|.*(?:API_KEY|TOKEN|SECRET|PASSWORD|KEY|PAT|CREDENTIAL))/i.test(key) && !/^(PATH|XDG_|HOME|USER|SHELL|TERM)/i.test(key)) delete env[key];
  const child = spawn(argv[0], argv.slice(1), { cwd: root, env: { ...env, ...options.env }, shell: false, detached: true });
  // It may well end without reading it all.
  child.stdin.on('error', () => {}); if (options.input !== undefined) child.stdin.end(options.input);
  const terminate = () => {
    if (!child.pid) return;
    try { process.kill(-child.pid, 'SIGTERM'); } catch {}
    // Not unref'd: a quitting server must live long enough to finish this.
    setTimeout(() => { try { process.kill(-child.pid!, 'SIGKILL'); } catch {} }, 500);
  };
  // Decoded as a stream, or a character split between two chunks would be lost.
  child.stdout.setEncoding('utf8').on('data', text => onOutput(text, false)); child.stderr.setEncoding('utf8').on('data', text => onOutput(text, true));
  const ended = new Promise<number | null>(resolve => {
    child.on('error', error => { onOutput(`\n${error.message}`, true); resolve(null); });
    child.on('exit', code => { child.stdout.destroy(); child.stderr.destroy(); resolve(code); });
  });
  return { terminate, ended, stdin: child.stdin };
}

type Command = { id: number; argv: string[]; since: number; output: string; unread: string; status: string | null; terminate: () => void; ended: Promise<void> };

/** The commands one session left running in the background. In memory only: they end with the app. */
export class BackgroundCommands {
  private all: Command[] = [];
  /** Returns after a few seconds, so a command that fails at once is reported as failed. */
  async start(argv: string[], root: string, signal: AbortSignal) {
    const command: Command = { id: this.all.length + 1, argv, since: Date.now(), output: '', unread: '', status: null, terminate: () => {}, ended: Promise.resolve() };
    const { terminate, ended } = launch(argv, root, text => {
      const plain = stripVTControlCharacters(text);
      command.output = (command.output + plain).slice(-20_000); command.unread = (command.unread + plain).slice(-20_000);
    });
    command.terminate = terminate;
    command.ended = ended.then(code => { command.status ??= code === null ? 'Ended without an exit code' : `Exit code: ${code}`; });
    this.all.push(command);
    try { return await this.check(command.id, 3, signal); }
    catch (error) { await this.stop(command.id); throw error; }
  }
  /** What the command printed since the last check, after waiting for it to end or for `seconds` to pass. */
  async check(id: unknown, seconds: number, signal: AbortSignal) {
    const command = this.find(id);
    if (command.status === null && seconds > 0) await Promise.race([command.ended, pause(Math.min(seconds, 60) * 1000, undefined, { signal, ref: false })]);
    const { argv, status, unread } = command; command.unread = '';
    return `Background command ${command.id} (${argv.join(' ')})\n${status ?? `Still running after ${Math.round((Date.now() - command.since) / 1000)} seconds`}\n\n${unread.trim() || 'No new output.'}`;
  }
  async stop(id: unknown, status = 'Stopped') {
    const command = this.find(id);
    if (command.status !== null) return;
    command.status = status; command.terminate();
    await command.ended;
  }
  async stopAll() {
    const running = this.running();
    await Promise.all(running.map(command => this.stop(command.id)));
    return running.length;
  }
  running() { return this.all.filter(command => command.status === null); }
  list() { return this.all.map(({ id, argv, status, output }) => ({ id, argv, status, output: output.slice(-4000) })); }
  private find(id: unknown) {
    const command = this.all.find(command => command.id === Number(id));
    if (!command) throw new Error(`There is no background command ${id}. They end when Agent Pip closes, so it may need starting again.`);
    return command;
  }
}
