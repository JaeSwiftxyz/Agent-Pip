import type { Message, Session } from './types.ts';

// shortcut: four characters per token is a rough guess, use the provider's reported usage if the threshold ever needs to be exact.
const tokensIn = (value: unknown) => Math.ceil(JSON.stringify(value).length / 4);
const KEEP_TOKENS = 20_000;
export const COMPACT_AT_TOKENS = 150_000;

/** What the model is sent for this session, and where the next compaction would cut it. */
export function contextOf(session: Session) {
  const compacted = session.events.findLast(event => event.type === 'compact' && event.text);
  const from: number = compacted ? (compacted.data as any).from : 0;
  const summary: Message[] = compacted ? [{ role: 'user', content: `Summary of our earlier conversation:\n\n${compacted.text}` }] : [];
  const messages = [...summary, ...session.messages.slice(from)];
  let cut = session.messages.length;
  for (let index = cut - 1, size = 0; index >= from; index--) {
    size += tokensIn(session.messages[index]);
    if (size > KEEP_TOKENS && cut < session.messages.length) break;
    // Tool results must stay with the message that asked for them.
    if (session.messages[index].role !== 'tool') cut = index;
  }
  return { messages, cut, tokens: tokensIn(messages), canCompact: cut > from };
}
