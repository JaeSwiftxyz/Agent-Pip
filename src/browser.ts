import { setTimeout as pause } from 'node:timers/promises';
import { launch } from './commands.ts';
import { movePointer } from './screen.ts';

// The service in pc/ gives every Chromium window on Pip's computer this port. Only programs on that computer can reach it, and Chromium refuses web pages.
const BROWSER = 'http://127.0.0.1:9222/json';
const PAGE_LIMIT = 12_000;
type Tab = { id: string; type: string; title: string; url: string; webSocketDebuggerUrl: string };
/** What Pip was last shown. Its numbers only mean something on that page. */
let shown: { tab: string; loader: string; tabs: string[] } | null = null;

/** Open tabs, the one in front first. */
async function openTabs(signal: AbortSignal): Promise<Tab[]> {
  const all: Tab[] = await (await fetch(`${BROWSER}/list`, { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) })).json();
  // Titles come escaped for HTML.
  const plain = (title: string) => title.replace(/&(#39|quot|lt|gt|amp);/g, (_, name) => ({ '#39': "'", quot: '"', lt: '<', gt: '>', amp: '&' } as Record<string, string>)[name]);
  return all.filter(tab => tab.type === 'page' && !tab.url.startsWith('devtools:')).map(tab => ({ ...tab, title: plain(tab.title) }));
}
async function newTab(signal: AbortSignal): Promise<Tab> { return (await fetch(`${BROWSER}/new`, { method: 'PUT', signal })).json(); }
async function frontTab(signal: AbortSignal) {
  try { return (await openTabs(signal))[0] || await newTab(signal); }
  catch (error) { if (signal.aborted) throw error; }
  launch(['chromium', '--start-maximized', 'about:blank'], process.env.HOME || '/', () => {});
  for (let tries = 0; tries < 40; tries++) {
    await pause(500, undefined, { signal });
    const [tab] = await openTabs(signal).catch(() => []);
    if (tab) return tab;
  }
  throw new Error('The browser did not start in a way that can be controlled. Close every Chromium window (pkill chromium) and try again.');
}

type Page = Awaited<ReturnType<typeof connect>>;
/** Something only the user or use_screen can get past, so there is no page to show. */
class Blocked extends Error {}
async function connect(tab: Tab, signal: AbortSignal) {
  const socket = new WebSocket(tab.webSocketDebuggerUrl), waiting = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void }>();
  let last = 0, failure: Error | null = null;
  const fail = (error: Error) => { failure ||= error; for (const { reject } of waiting.values()) reject(failure); waiting.clear(); };
  const abort = () => { fail(signal.reason); socket.close(); };
  const page = {
    tab, loading: false,
    send(method: string, params: object = {}): Promise<any> {
      if (failure) return Promise.reject(failure);
      return new Promise((resolve, reject) => {
        const id = ++last, timer = setTimeout(() => { waiting.delete(id); reject(new Blocked('The browser did not answer in time. Look at it with use_screen: something may be covering the page.')); }, 20_000);
        waiting.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    async value(expression: string) { return (await page.send('Runtime.evaluate', { expression, returnByValue: true })).result.value; },
    close() { signal.removeEventListener('abort', abort); socket.close(); },
  };
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data);
    if (id) { const call = waiting.get(id); waiting.delete(id); if (error) call?.reject(new Error(error.message)); else call?.resolve(result); }
    // A tab's main frame has the same id as the tab.
    else if (params?.frameId === tab.id && method === 'Page.frameStartedLoading') page.loading = true;
    else if (params?.frameId === tab.id && method === 'Page.frameStoppedLoading') page.loading = false;
    else if (method === 'Page.javascriptDialogOpening') fail(new Blocked(`The page is showing a message and waits for an answer: "${params.message.slice(0, 1000)}". Answer it with use_screen, with the key Return for OK or Escape for Cancel, then go on.`));
  };
  socket.onclose = () => fail(new Error('That tab was closed.'));
  signal.addEventListener('abort', abort, { once: true });
  await new Promise<void>((resolve, reject) => { socket.onopen = () => resolve(); socket.onerror = () => reject(signal.aborted ? signal.reason : new Error('The browser tab could not be reached.')); });
  await page.send('Page.enable');
  return page;
}

/** Waits for whatever an action set off, longest after the last one, then gives the page that is now in front. */
async function settle(page: Page, last: boolean, signal: AbortSignal): Promise<Page> {
  await pause(last ? 400 : 100, undefined, { signal });
  const [front] = await openTabs(signal);
  if (front && front.id !== page.tab.id) { page.close(); page = await connect(front, signal); }
  // Slow pages are shown as far as they have got.
  for (let tries = 0; tries < 40; tries++) {
    if (!page.loading && await page.value('document.readyState').catch(error => { if (error instanceof Blocked || signal.aborted) throw error; }) === 'complete') break;
    await pause(250, undefined, { signal });
  }
  if (last) await pause(300, undefined, { signal });
  return page;
}

const CONTROLS = new Set(['link', 'button', 'textbox', 'searchbox', 'combobox', 'listbox', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'slider', 'spinbutton', 'treeitem', 'DisclosureTriangle']);
const INLINE = new Set(['StaticText', 'link', 'strong', 'emphasis', 'code', 'generic', 'none', 'superscript', 'subscript', 'mark', 'time', 'Abbr', 'image', 'insertion', 'deletion']);
/** A page's accessibility tree as text, its main part before the menus around it. Links read [number name] and other controls [number kind name]. */
export function pageText(nodes: any[]) {
  const byId = new Map(nodes.map(node => [node.nodeId, node])); let text = '';
  const add = (piece: string) => { if (piece) text += (/[\s([“‘]$|^$/.test(text) || /^[\s.,;:!?)\]”’]/.test(piece) ? '' : ' ') + piece; };
  const newLine = () => { text = text.trimEnd(); if (text) text += '\n'; };
  const visit = (node: any) => {
    const role: string = node.role?.value || '', name = String(node.name?.value ?? '').replace(/\s+/g, ' ').trim(), children = () => { for (const id of node.childIds || []) if (byId.has(id)) visit(byId.get(id)); };
    if (node.ignored) return children();
    if (role === 'StaticText') return add(name);
    if (role === 'InlineTextBox' || role === 'ListMarker') return;
    if (role === 'LineBreak') return newLine();
    if (role === 'image') return add(name && `(picture: ${name})`);
    if (CONTROLS.has(role)) {
      const state = Object.fromEntries((node.properties || []).map((property: any) => [property.name, property.value?.value])), value = String(node.value?.value ?? '');
      const notes = [value && `= ${value.slice(0, 500)}`, ...['checked', 'selected', 'expanded', 'disabled'].filter(key => String(state[key]) === 'true').map(key => `(${key})`)];
      add(`[${[node.backendDOMNodeId, role === 'link' ? '' : role, name.slice(0, 300), ...notes].filter(Boolean).join(' ')}]`);
      // The choices in a list; anything else says what it is in its name.
      if (['combobox', 'listbox'].includes(role)) children();
      return;
    }
    if (INLINE.has(role)) return children();
    newLine();
    if (role === 'heading') text += '# ';
    if (role === 'listitem') text += '- ';
    children(); newLine();
  };
  const main = nodes.find(node => !node.ignored && node.role?.value === 'main');
  if (main) { visit(main); byId.delete(main.nodeId); newLine(); text += '\nAround the main part:\n'; }
  if (nodes[0] && nodes[0] !== main) visit(nodes[0]);
  return text.replace(/^(?:#|-) *\n/gm, '').trim();
}

/** Describes the page in front and remembers which page its numbers belong to. */
async function show(page: Page, signal: AbortSignal, from: number) {
  const { frameTree } = await page.send('Page.getFrameTree'), frames: any[] = [];
  const collect = (tree: any) => { for (const child of tree.childFrames || []) { frames.push(child.frame); collect(child); } };
  collect(frameTree);
  let text = pageText((await page.send('Accessibility.getFullAXTree')).nodes);
  for (const frame of frames.slice(0, 10)) {
    const inner = await page.send('Accessibility.getFullAXTree', { frameId: frame.id }).then(({ nodes }) => pageText(nodes), () => '');
    if (inner) text += `\n\nInside a frame on the page:\n${inner}`;
  }
  const tabs = await openTabs(signal), here = tabs.find(tab => tab.id === page.tab.id) || page.tab;
  shown = { tab: page.tab.id, loader: frameTree.frame.loaderId, tabs: tabs.map(tab => tab.id) };
  const part = text.slice(from, from + PAGE_LIMIT), number = (value: number) => value.toLocaleString('en-GB');
  return [
    `Page: ${here.title}\nAddress: ${here.url}`,
    tabs.length > 1 ? `Tabs, this one first: ${tabs.map((tab, index) => `${index + 1} ${(tab.title || tab.url).slice(0, 60)}`).join(' | ')}` : '',
    `\n${part || '(No text here.)'}`,
    text.length > from + part.length ? `\n[Characters ${number(from)} to ${number(from + part.length)} of ${number(text.length)}. To go on, read from ${from + part.length}.]` : '',
  ].filter(Boolean).join('\n');
}

/** Checks one action without doing it. */
export function checkBrowserAction({ action, url, ref, text, pages, tab }: any) {
  const need = (fine: boolean, what: string) => { if (!fine) throw new Error(`${action} needs ${what}.`); };
  if (action === 'open') need(URL.canParse(url) && /^(https?|file):/i.test(url), 'a full address starting with http://, https:// or file://');
  else if (['click', 'type', 'select'].includes(action)) { need(Number.isInteger(ref), 'ref, the number of something on the page'); if (action !== 'click') need(typeof text === 'string', 'text'); }
  else if (action === 'scroll') need(Number.isFinite(pages) && pages !== 0 && Math.abs(pages) <= 20, 'pages, from 1 to 20 for down or -1 to -20 for up');
  else if (action === 'tab') need(Number.isInteger(tab), 'tab, a number from the list of tabs');
  else if (!['read', 'back'].includes(action)) throw new Error('That is not something use_browser can do.');
}

/** Moves the pointer on the screen to a spot in the page, so whoever is watching can follow. The click itself does not depend on it. */
async function pointTo(page: Page, x: number, y: number, signal: AbortSignal) {
  try { const [left, top] = await page.value('[screenX + (outerWidth - innerWidth) / 2, screenY + outerHeight - innerHeight]'); await movePointer(left + x, top + y, signal); }
  catch (error) { if (error instanceof Blocked || signal.aborted) throw error; }
}
async function press(page: Page, key: object) { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, ...key }); }
/** Scrolls something into view and moves the pointer to it. */
async function pointToNode(page: Page, backendNodeId: number, signal: AbortSignal) {
  await page.send('DOM.scrollIntoViewIfNeeded', { backendNodeId }).catch(error => { if (error instanceof Blocked || signal.aborted) throw error; });
  await pause(150, undefined, { signal });
  const quads: number[][] = await page.send('DOM.getContentQuads', { backendNodeId }).then(result => result.quads, error => { if (error instanceof Blocked || signal.aborted) throw error; return []; });
  if (!quads.length) throw new Error(`${backendNodeId} is not visible on the page.`);
  // A link over two lines has two boxes, and the middle of them together can be outside both.
  const [quad] = quads, x = (quad[0] + quad[2] + quad[4] + quad[6]) / 4, y = (quad[1] + quad[3] + quad[5] + quad[7]) / 4;
  await pointTo(page, x, y, signal);
  return { x, y };
}
async function click(page: Page, ref: number, signal: AbortSignal) {
  const { x, y } = await pointToNode(page, ref, signal);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
}
const choose = `function (wanted) {
  const options = [...(this.options || [])], option = options.find(o => o.label.trim() === wanted.trim()) || options.find(o => o.label.toLowerCase().includes(wanted.trim().toLowerCase()));
  if (!option) return false;
  this.value = option.value; this.dispatchEvent(new Event('input', { bubbles: true })); this.dispatchEvent(new Event('change', { bubbles: true })); return true;
}`;

async function act(page: Page, args: any, signal: AbortSignal): Promise<Page> {
  const { action, ref, text } = args;
  if (action === 'open') {
    // A tab the user has open is left as it is.
    if (page.tab.id !== shown?.tab && !/^(about:blank|chrome:\/\/new-?tab)/.test(page.tab.url)) { const tab = await newTab(signal); page.close(); page = await connect(tab, signal); }
    const { errorText } = await page.send('Page.navigate', { url: args.url });
    if (errorText) throw new Error(`The page did not open: ${errorText}.`);
  } else if (action === 'tab') {
    const tab = (await openTabs(signal)).find(({ id }) => id === shown?.tabs[args.tab - 1]);
    if (!tab) throw new Error('That tab is no longer there.');
    page.close(); page = await connect(tab, signal); await page.send('Page.bringToFront');
  } else if (action === 'back') {
    const { currentIndex, entries } = await page.send('Page.getNavigationHistory');
    if (!currentIndex) throw new Error('There is no page to go back to.');
    await page.send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id });
  } else if (action === 'scroll') {
    const [width, height] = await page.value('[innerWidth, innerHeight]');
    await page.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: width / 2, y: height / 2, deltaX: 0, deltaY: args.pages * height * 0.85 });
  } else if (action !== 'read') {
    // Numbers can come round again on another page, where they would be something else.
    const { frameTree } = await page.send('Page.getFrameTree');
    if (shown?.tab !== page.tab.id || shown.loader !== frameTree.frame.loaderId) throw new Error('The page has changed since you saw it, so its numbers have too. This is how it is now.');
    if (action === 'select') {
      await pointToNode(page, ref, signal);
      const { object } = await page.send('DOM.resolveNode', { backendNodeId: ref });
      if (!(await page.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: choose, arguments: [{ value: text }], returnByValue: true })).result.value) throw new Error(`${ref} has no choice called ${text}. If it is not a plain list, click it instead.`);
    } else await click(page, ref, signal);
    if (action === 'type') {
      await page.send('DOM.focus', { backendNodeId: ref });
      await press(page, { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2, commands: ['selectAll'] });
      if (text) await page.send('Input.insertText', { text });
      else await press(page, { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 });
      if (args.enter) await press(page, { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
    }
  }
  return page;
}

/** Does some things in a row in the browser on Pip's desktop, then describes the page as text. */
export async function useBrowser(args: any, signal: AbortSignal) {
  const { actions } = args;
  if (!Array.isArray(actions) || !actions.length || actions.length > 20) throw new Error('use_browser takes from 1 to 20 actions.');
  actions.forEach(checkBrowserAction);
  let page = await connect(await frontTab(signal), signal), from = 0; const seen: string[] = [];
  try {
    for (const [index, action] of actions.entries()) {
      try {
        // What was read is given before going on, so several parts or pages can be read in one call.
        if (actions[index - 1]?.action === 'read') seen.push(await show(page, signal, from));
        page = await act(page, action, signal);
        page = await settle(page, index === actions.length - 1, signal);
        await pause(Math.min(Math.max(Number(action.seconds) || 0, 0), 30) * 1000, undefined, { signal });
        from = action.action === 'read' ? Math.max(Math.floor(Number(action.from) || 0), 0) : 0;
      } catch (error) {
        if (error instanceof Blocked || signal.aborted) throw error;
        // The page as it is now shows what the actions before this one did.
        seen.push(`Stopped at action ${index + 1} of ${actions.length}, ${action.action}: ${error.message}`); from = 0;
        break;
      }
    }
    return { content: [...seen, await show(page, signal, from)].join('\n\n') };
  } finally { page.close(); }
}
