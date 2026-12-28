import { randomUUID } from 'node:crypto';
import { SessionStore } from './store.ts';
import { streamVenice } from './venice.ts';
import { executePrepared, prepareTool, toolDefinitions, type PreparedTool } from './tools.ts';
import type { Message } from './types.ts';

type Transport = typeof streamVenice;
type Approval = { id: string; kind: 'write' | 'command'; prepared: PreparedTool; diff?: string; settle: (allow: boolean) => void };
type Run = { controller: AbortController; approvals: Map<string, Approval>; busy: Promise<void> };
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
  private async activity(id: string, name: string) { await this.store.append(id, { type: 'activity', text: name }); }
  async prompt(sessionId: string, text: string, options: { approveWrites?: boolean; approveCommands?: boolean; interactive?: boolean } = {}) {
    if (this.runs.has(sessionId)) throw new Error('Session is already working.');
    if (!text.trim()) throw new Error('Prompt must not be empty.');
    const run: Run = { controller: new AbortController(), approvals: new Map(), busy: Promise.resolve() };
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
    let streamed = '';
    try {
      await this.activity(sessionId, 'tea');
      await this.store.append(sessionId, { type: 'message', data: { role: 'user', content: text } satisfies Message });
      for (let iteration = 0; iteration < 12; iteration++) {
        if (signal.aborted) break;
        const session = await this.store.get(sessionId);
        streamed = '';
        const assistant = await this.transport([{ role: 'system', content: system }, ...session.messages], toolDefinitions, signal, event => {
          streamed += event.text;
          // Deltas stay ephemeral; final assistant messages are durable and replayable.
        });
        await this.store.append(sessionId, { type: 'message', data: { role: 'assistant', content: assistant.content, ...(assistant.tool_calls ? { tool_calls: assistant.tool_calls } : {}) } satisfies Message });
        if (!assistant.tool_calls?.length) break;
        for (const call of assistant.tool_calls) {
          try {
            const prepared = await prepareTool(call, session.root, signal);
            const activity = prepared.name === 'write_file' ? 'build' : prepared.name === 'run_command' ? 'test' : 'read';
            await this.activity(sessionId, activity);
            if (prepared.approval) {
              const automatic = prepared.approval === 'write' ? options.approveWrites : options.approveCommands;
              const interactive = options.interactive !== false;
              let allowed = automatic === true;
              if (!automatic && interactive) {
                const id = randomUUID();
                const approval: Approval = { id, kind: prepared.approval, prepared, diff: prepared.diff, settle: () => {} };
                const decision = new Promise<boolean>(resolve => { approval.settle = resolve; });
                run.approvals.set(id, approval);
                await this.store.append(sessionId, { type: 'permission', data: { id, kind: prepared.approval, tool: prepared.name, args: prepared.args, diff: prepared.diff } });
                allowed = await decision;
                run.approvals.delete(id);
                await this.store.append(sessionId, { type: 'approval', data: { id, allow: allowed }, text: allowed ? 'approved' : 'denied' });
              }
              if (!allowed) {
                await this.store.append(sessionId, { type: 'message', data: { role: 'tool', tool_call_id: call.id, name: call.function.name, content: 'Permission denied; tool was not executed.' } satisfies Message });
                continue;
              }
            }
            const result = await executePrepared(prepared, signal);
            await this.store.append(sessionId, { type: 'tool', data: { tool: prepared.name, args: prepared.args, diff: prepared.diff, result: result.content } });
            await this.store.append(sessionId, { type: 'message', data: { role: 'tool', tool_call_id: call.id, name: call.function.name, content: result.content } satisfies Message });
          } catch (error) {
            const message = error.name === 'AbortError' ? 'Cancelled by user.' : error instanceof Error ? error.message : String(error);
            await this.store.append(sessionId, { type: 'message', data: { role: 'tool', tool_call_id: call.id, name: call.function.name, content: message } satisfies Message });
          }
        }
        if (iteration === 11) await this.store.append(sessionId, { type: 'message', data: { role: 'assistant', content: 'Stopped at the 12-step tool loop limit.' } satisfies Message });
      }
      if (signal.aborted) await this.store.append(sessionId, { type: 'message', data: { role: 'assistant', content: `${streamed ? `${streamed}\n` : ''}Response stopped by user.` } satisfies Message });
      await this.store.append(sessionId, { type: 'done' });
      await this.activity(sessionId, 'idle');
      if (signal.aborted) {
        for (const approval of run.approvals.values()) approval.settle(false);
        run.approvals.clear();
      }
    } catch (error) {
      if (error.name === 'AbortError') await this.store.append(sessionId, { type: 'message', data: { role: 'assistant', content: `${streamed ? `${streamed}\n` : ''}Response stopped by user.` } satisfies Message });
      else await this.store.append(sessionId, { type: 'error', text: error instanceof Error ? error.message : String(error) });
      await this.store.append(sessionId, { type: 'done' });
      await this.activity(sessionId, 'idle');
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
