import type { AssistantMessage, Cost, Model, ToolCall } from './types.ts';

export type VeniceEvent = { type: 'text' | 'reasoning'; text: string } | { type: 'tool'; name: string; arguments: string } | { type: 'cost' } & Cost;

export const DEFAULT_MODEL: Model = { id: 'arlen-1', name: 'Arlen', images: 10, context: 1_000_000, private: true };
/** What the helper uses until the user chooses. */
export const HELPER_MODEL: Model = { id: 'deepseek-v4-1-flash-1214-unrestricted', name: 'DeepSeek V4.1 Flash 1214 Unrestricted', images: 10, context: 1_000_000, private: true };

/** Every text model Venice is running, whatever this account may use: Venice says so itself when a model is refused. */
export async function listModels(fetchImpl: typeof fetch = fetch): Promise<Model[]> {
  const response = await fetchImpl('https://api.venice.ai/api/v1/models?type=text')
    .catch(() => { throw new Error('Could not reach Venice for the list of models. Try again when you are online.'); });
  if (!response.ok) throw new Error(`Venice could not list its models just now (${response.status}).`);
  const { data } = await response.json();
  return data.filter(({ model_spec }: any) => !model_spec.offline)
    .map(({ id, model_spec: { name, privacy, availableContextTokens, pricing, deprecation, capabilities: can } }: any) => ({
      id, name, images: !can.supportsVision ? 0 : can.supportsMultipleImages ? can.maxImages || 1 : 1,
      context: availableContextTokens, private: privacy === 'private', price: [pricing.input.usd, pricing.output.usd],
      ...(can.supportsFunctionCalling ? {} : { chatOnly: true }), ...(can.supportsE2EE || can.supportsTeeAttestation ? { enclave: true } : {}), ...(deprecation ? { retires: deprecation.date } : {}),
    }))
    .sort((a: Model, b: Model) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

export async function checkKey(key: string, fetchImpl: typeof fetch = fetch) {
  const response = await fetchImpl('https://api.venice.ai/api/v1/api_keys/rate_limits', { headers: { Authorization: `Bearer ${key}` } })
    .catch(() => { throw new Error('Could not reach Venice to check the key. Try again when you are online.'); });
  if (response.status === 401 || response.status === 403) throw new Error('Venice did not accept that key.');
  if (!response.ok) throw new Error(`Venice could not check the key just now (${response.status}).`);
}

/** What is left to spend on this key, in US dollars: bought credit, bundled credit and Diem, each worth a dollar. */
export async function readCredit(key: string, fetchImpl: typeof fetch = fetch): Promise<number> {
  const response = await fetchImpl('https://api.venice.ai/api/v1/api_keys/rate_limits', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Venice could not give the balance just now (${response.status}).`);
  const { USD = 0, DIEM = 0, BUNDLED_CREDITS = 0 } = (await response.json()).data.balances;
  return Math.max(0, USD) + Math.max(0, DIEM) + Math.max(0, BUNDLED_CREDITS);
}

export function veniceKey() {
  const key = process.env.VENICE_API_KEY;
  if (!key) throw new Error('Set VENICE_API_KEY in the environment before starting Agent Pip.');
  return key;
}

export const WEB_COST: Cost = { usd: 0.01, diem: 0 };
/** Searches the web or reads one page through Venice, for WEB_COST a call. */
export async function askWeb(action: 'search' | 'scrape', request: object, signal: AbortSignal) {
  const response = await fetch(`https://api.venice.ai/api/v1/augment/${action}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${veniceKey()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
  });
  if (!response.ok) throw new Error(`Venice returned ${response.status}: ${(await response.text()).slice(0, 500)}`);
  return response.json();
}

export async function streamVenice(
  messages: unknown[],
  tools: unknown[],
  signal: AbortSignal,
  onEvent: (event: VeniceEvent) => void,
  model = DEFAULT_MODEL.id,
  fetchImpl: typeof fetch = fetch,
): Promise<AssistantMessage> {
  if (signal.aborted) throw signal.reason;
  const key = veniceKey();
  const response = await fetchImpl('https://api.venice.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, ...(tools.length ? { tools } : {}), stream: true, stream_options: { include_usage: true } }),
    signal,
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Venice returned ${response.status}: ${detail.slice(0, 1000)}`);
  }
  if (!response.body) throw new Error('Venice returned an empty stream.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', content = '';
  const calls = new Map<number, ToolCall>();
  const consume = (block: string) => {
    const data = block.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trim()).join('\n');
    if (!data || data === '[DONE]') return;
    const payload = JSON.parse(data);
    if (payload.cost) onEvent({ type: 'cost', usd: payload.cost.usd || 0, diem: payload.cost.diem || 0 });
    const delta = payload.choices?.[0]?.delta;
    const reasoning = delta?.reasoning || delta?.reasoning_content;
    if (typeof reasoning === 'string' && reasoning) onEvent({ type: 'reasoning', text: reasoning });
    if (typeof delta?.content === 'string' && delta.content) {
      content += delta.content;
      onEvent({ type: 'text', text: delta.content });
    }
    for (const part of delta?.tool_calls || []) {
      const call = calls.get(part.index) || { id: '', type: 'function' as const, function: { name: '', arguments: '' } };
      if (part.id) call.id = part.id;
      if (part.type) call.type = part.type;
      if (part.function?.name) call.function.name += part.function.name;
      if (part.function?.arguments) call.function.arguments += part.function.arguments;
      calls.set(part.index, call);
      onEvent({ type: 'tool', ...call.function });
    }
  };
  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    let boundary;
    while ((boundary = buffer.indexOf('\n\n')) >= 0) {
      consume(buffer.slice(0, boundary)); buffer = buffer.slice(boundary + 2);
    }
    if (done) break;
  }
  if (buffer.trim()) consume(buffer);
  const tool_calls = [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call);
  for (const call of tool_calls) JSON.parse(call.function.arguments || '{}');
  return { content, ...(tool_calls.length ? { tool_calls } : {}) };
}
