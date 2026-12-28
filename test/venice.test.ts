import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkKey, streamVenice } from '../src/venice.ts';

const encoder = new TextEncoder();
function responseFrom(chunks: string[], status = 200) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  }), { status, headers: { 'content-type': 'text/event-stream' } });
}

test('parses split SSE text and indexed tool-call deltas without duplication', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, 'arlen-1');
    assert.equal(body.stream, true);
    return responseFrom([
      'data: {"choices":[{"delta":{"reasoning":"Hmm"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\nda',
      'ta: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"read_file","arguments":"{\\"path\\":\\"a"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"lo","tool_calls":[{"index":0,"function":{"arguments":".txt\\"}"}}]}}]}\n\n',
      'data: [DONE]\n\n',
    ]);
  };
  try {
    const events: unknown[] = [];
    const result = await streamVenice([{ role: 'user', content: 'Hello' }], [], new AbortController().signal, event => events.push(event));
    assert.equal(result.content, 'Hello');
    assert.deepEqual(result.tool_calls, [{ id: 'call_1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }]);
    assert.deepEqual(events.filter(e => e.type === 'text').map(e => e.text), ['Hel', 'lo']);
    assert.deepEqual(events.filter(e => e.type === 'reasoning').map(e => e.text), ['Hmm']);
    assert.deepEqual(events.filter(e => e.type === 'tool').at(-1), { type: 'tool', name: 'read_file', arguments: '{"path":"a.txt"}' });
  } finally { globalThis.fetch = original; }
});

test('reports HTTP errors without exposing the API key', async () => {
  const original = globalThis.fetch;
  const key = process.env.VENICE_API_KEY;
  process.env.VENICE_API_KEY = 'private-test-key';
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'No private-test-key credit' }), { status: 402 });
  try {
    await assert.rejects(streamVenice([], [], new AbortController().signal, () => {}), /No private-test-key credit/);
  } finally { globalThis.fetch = original; if (key === undefined) delete process.env.VENICE_API_KEY; else process.env.VENICE_API_KEY = key; }
});

test('requires a server-side API key', async () => {
  const key = process.env.VENICE_API_KEY;
  delete process.env.VENICE_API_KEY;
  try { await assert.rejects(streamVenice([], [], new AbortController().signal, () => {}), /VENICE_API_KEY/); }
  finally { if (key !== undefined) process.env.VENICE_API_KEY = key; }
});

test('honours an already-aborted signal', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(streamVenice([], [], controller.signal, () => {}), error => error.name === 'AbortError');
});

test('checks a key with Venice before it is kept', async () => {
  const answer = (status: number) => async (_url: any, init: any) => { assert.equal(init.headers.Authorization, 'Bearer k'); return new Response('{}', { status }); };
  await checkKey('k', answer(200) as any);
  await assert.rejects(checkKey('k', answer(401) as any), /did not accept/);
  await assert.rejects(checkKey('k', answer(503) as any), /503/);
  await assert.rejects(checkKey('k', (async () => { throw new TypeError('fetch failed'); }) as any), /Could not reach Venice/);
});
