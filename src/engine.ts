import { randomUUID } from 'node:crypto';
import { SessionStore } from './store.ts';
import { streamVenice } from './venice.ts';
import { executePrepared, prepareTool, toolDefinitions, type PreparedTool } from './tools.ts';
import type { Message } from './types.ts';

type Transport = typeof streamVenice;
type Approval = { id: string; kind: 'write' | 'command'; prepared: PreparedTool; diff?: string; settle: (allow: boolean) => void };
type Run = { controller: AbortController; approvals: Map<string, Approval>; busy: Promise<void>; version: number; live: Live };
// What Pip is doing right now, in memory only. Thinking is saved as the message event's text, outside the message, so it is never sent back to the model.
type Live = { since: number; reasoning: string; text: string; tool: { name: string; arguments: string } | null; output: string };
const quiet = (): Live => ({ since: Date.now(), reasoning: '', text: '', tool: null, output: '' });
const system = `You are Pip, a careful coding companion in Agent Pip. Work inside the approved project. Use the supplied tools when useful. Reads do not need approval; every write and command is reviewed by the user. Never claim a tool ran before its result arrives. Be concise and technically precise.`;

export class AgentEngine {
  private runs = new Map<string, Run>();
  private store: SessionStore;
  private transport: Transport;
  constructor(store: SessionStore, transport: Transport = streamVenice) { this.store = store; this.transport = transport; }
  isBusy(sessionId: string) { return this.runs.has(sessionId); }
  pendingApprovals(sessionId: string) {
    return [...(this.runs.get(sessionId)?.approvals.values() || [])].map(({ id, kind, diff, prepared }) => ({ id, kind, diff, tool: prepared.name, args: prepared.args }));
  }
  live(sessionId: string) {
    const run = this.runs.get(sessionId);
    if (!run) return { busy: false };
    const { since, reasoning, ...rest } = run.live;
    return { busy: true, version: run.version, seconds: Math.round((Date.now() - since) / 1000), reasoning: reasoning.slice(-4000), ...rest };
  }
  async prompt(sessionId: string, text: string, options: { approveWrites?: boolean; approveCommands?: boolean; interactive?: boolean } = {}) {
    if (this.runs.has(sessionId)) throw new Error('Session is already working.');
    if (!text.trim()) throw new Error('Prompt must not be empty.');
    const run: Run = { controller: new AbortController(), approvals: new Map(), busy: Promise.resolve(), version: 0, live: quiet() };
    this.runs.set(sessionId, run);
    run.busy = this.work(sessionId, text, run, options).finally(() => {
      for (const approval of run.approvals.values()) approval.settle(false);
      run.approvals.clear();
      if (this.runs.get(sessionId) === run) this.runs.delete(sessionId);
    });
    return run.busy;
  }
  private async work(sessionId: string, text: string, run: Run, options: { approveWrites?: boolean; approveCommands?: boolean; interactive?: boolean }) {
    const { signal } = run.controller;
    const record = async (entry: Parameters<SessionStore['append']>[1]) => { await this.store.append(sessionId, entry); run.version++; };
    const activity = (name: string) => record({ type: 'activity', text: name });
    const stopped = async () => {
      await record({ type: 'message', text: run.live.reasoning || undefined, data: { role: 'assistant', content: `${run.live.text ? `${run.live.text}\n` : ''}Response stopped by user.` } satisfies Message });
      run.live = quiet();
    };
    try {
      await activity('tea');
      await record({ type: 'message', data: { role: 'user', content: text } satisfies Message });
      for (let iteration = 0; iteration < 12; iteration++) {
        if (signal.aborted) break;
        const session = await this.store.get(sessionId);
        run.live = quiet();
        const assistant = await this.transport([{ role: 'system', content: system }, ...session.messages], toolDefinitions, signal, event => {
          if (event.type === 'tool') run.live.tool = { name: event.name, arguments: event.arguments };
          else run.live[event.type] += event.text;
        });
        await record({ type: 'message', text: run.live.reasoning || undefined, data: { role: 'assistant', content: assistant.content, ...(assistant.tool_calls ? { tool_calls: assistant.tool_calls } : {}) } satisfies Message });
        run.live = quiet();
        if (!assistant.tool_calls?.length) break;
        for (const call of assistant.tool_calls) {
          try {
            const prepared = await prepareTool(call, session.root, signal);
            const spot = prepared.name === 'write_file' ? 'build' : prepared.name === 'run_command' ? 'test' : 'read';
            await activity(spot);
            if (prepared.approval) {
              const automatic = prepared.approval === 'write' ? options.approveWrites : options.approveCommands;
              const interactive = options.interactive !== false;
              let allowed = automatic === true;
              if (!automatic && interactive) {
                const id = randomUUID();
                const approval: Approval = { id, kind: prepared.approval, prepared, diff: prepared.diff, settle: () => {} };
                const decision = new Promise<boolean>(resolve => { approval.settle = resolve; });
                run.approvals.set(id, approval);
                await record({ type: 'permission', data: { id, kind: prepared.approval, tool: prepared.name, args: prepared.args, diff: prepared.diff } });
                allowed = await decision;
                run.approvals.delete(id);
                await record({ type: 'approval', data: { id, allow: allowed }, text: allowed ? 'approved' : 'denied' });
              }
              if (!allowed) {
                await record({ type: 'message', data: { role: 'tool', tool_call_id: call.id, name: call.function.name, content: 'Permission denied; tool was not executed.' } satisfies Message });
                continue;
              }
            }
            const result = await executePrepared(prepared, signal, text => { run.live.output = (run.live.output + text).slice(-4000); });
            await record({ type: 'tool', data: { tool: prepared.name, args: prepared.args, diff: prepared.diff, result: result.content } });
            await record({ type: 'message', data: { role: 'tool', tool_call_id: call.id, name: call.function.name, content: result.content } satisfies Message });
            run.live = quiet();
          } catch (error) {
            const message = error.name === 'AbortError' ? 'Cancelled by user.' : error instanceof Error ? error.message : String(error);
            await record({ type: 'message', data: { role: 'tool', tool_call_id: call.id, name: call.function.name, content: message } satisfies Message });
          }
        }
        if (iteration === 11) await record({ type: 'message', data: { role: 'assistant', content: 'Stopped at the 12-step tool loop limit.' } satisfies Message });
      }
      if (signal.aborted) await stopped();
      await record({ type: 'done' });
      await activity('idle');
      if (signal.aborted) {
        for (const approval of run.approvals.values()) approval.settle(false);
        run.approvals.clear();
      }
    } catch (error) {
      if (error.name === 'AbortError') await stopped();
      else await record({ type: 'error', text: error instanceof Error ? error.message : String(error) });
      await record({ type: 'done' });
      await activity('idle');
    }
  }
  async respond(approvalId: string, allow: boolean) {
    for (const run of this.runs.values()) {
      const approval = run.approvals.get(approvalId);
      if (approval) { approval.settle(allow); run.approvals.delete(approvalId); return; }
    }
    throw new Error('Approval not found or already answered.');
  }
  async stop(sessionId: string) {
    const run = this.runs.get(sessionId);
    if (!run) return;
    run.controller.abort(new DOMException('Stopped by user.', 'AbortError'));
    for (const approval of run.approvals.values()) approval.settle(false);
  }
  async stopAll() {
    await Promise.all([...this.runs].map(async ([id, run]) => { await this.stop(id); await run.busy; }));
  }
}
