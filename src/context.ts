import type { Message, Model, Session } from './types.ts';

// shortcut: four characters per token is a rough guess, use the provider's reported usage if the threshold ever needs to be exact.
const IMAGE_TOKENS = 1_500;
const tokensIn = (messages: Message[]) => Math.ceil(JSON.stringify(messages).length / 4) + IMAGE_TOKENS * messages.flatMap(message => message.images || []).length;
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
    size += tokensIn([session.messages[index]]);
    if (size > KEEP_TOKENS && cut < session.messages.length) break;
    // Tool results must stay with the message that asked for them.
    if (session.messages[index].role !== 'tool') cut = index;
  }
  return { messages, cut, tokens: tokensIn(messages), canCompact: cut > from };
}

// Each screenshot costs thousands of tokens at every step, and old ones show a screen that has changed.
const KEEP_SCREENSHOTS = 3;
/** Puts the images themselves into the messages, newest first until the model has no room for more. The mode is for the page only. */
export async function withImages(messages: Message[], model: Model, readImage: (name: string) => Promise<Buffer>) {
  let room = model.images, screenshots = KEEP_SCREENSHOTS;
  const sent: any[] = [];
  for (const { images, mode, ...message } of messages.toReversed()) {
    if (!images) { sent.unshift(message); continue; }
    if (message.role === 'tool') {
      const data = room > 0 && screenshots > 0 ? await readImage(images[0]).catch(() => null) : null;
      // Models read a picture inside a tool result as text, so it follows the results as a message of its own.
      if (data) {
        room--; screenshots--;
        const after = sent.findIndex(({ role }) => role !== 'tool');
        sent.splice(after < 0 ? sent.length : after, 0, { role: 'user', content: [{ type: 'text', text: 'Screenshot from use_screen:' }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${data.toString('base64')}` } }] });
      }
      sent.unshift(message); continue;
    }
    const parts: unknown[] = [];
    for (const name of images.toReversed()) {
      const data = room > 0 ? await readImage(name).catch(() => null) : null;
      if (data) room--;
      parts.unshift(data ? { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${data.toString('base64')}` } } : { type: 'text', text: '[An image was attached here. It is no longer included.]' });
    }
    sent.unshift({ ...message, content: [...(message.content ? [{ type: 'text', text: message.content }] : []), ...parts] });
  }
  return sent;
}
