(() => {
  const $ = selector => document.querySelector(selector);
  let current = null, lastEvent = 0, busy = false, rendered = '', defaultRoot = null, live = {}, polling = false, config = null, attached = [], mode = 'build', commands = [], focusOn = false, sending = null;
  const FACTORY_SETTINGS = { sendOnEnter: true, composerHints: true, thinking: 'collapsed', toolCalls: 'collapsed', submitScroll: 'bottom', animations: true, fontSize: 'normal', notifications: true, sound: false, defaultMode: 'build', autoEdits: false, maxSteps: 0, compactionAuto: true, compactionBuffer: 15, things: true, instructions: '', permissions: [] };
  let settings = structuredClone(FACTORY_SETTINGS), toggles = new Map(), wasAsking = false;
  let availableUpdate = null, updateDismissed = null;
  const folderName = root => root.split('/').filter(Boolean).at(-1) || root;
  const projectLabel = root => root && config && root === config.home ? 'Home' : folderName(root);
  const isMac = navigator.platform.startsWith('Mac'), isApp = navigator.userAgent.includes('Electron/');
  const commandText = argv => argv.map(part => /^[^\s"'\\]+$/.test(part) ? part : JSON.stringify(part)).join(' ');
  const report = error => window.pipRoom.toast(error.message);
  async function api(path, options = {}) {
    const response = await fetch(path, { ...options, headers: { 'content-type': 'application/json', ...options.headers } });
    // While Pip is restarting, the web server in front of his PC answers with a page of its own.
    const data = await response.json().catch(() => { throw new Error('Pip isn’t answering just now. He may be restarting, so try again in a moment.'); });
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  /** A click on the darkened background closes a window. Both ends of the click must be out there, so selecting text past the edge does not. */
  function closeOutside(page) {
    let pressed = null;
    const outside = ({ target, clientX, clientY }) => { if (target.tagName !== 'DIALOG') return null; const { left, right, top, bottom } = target.getBoundingClientRect(); return clientX < left || clientX > right || clientY < top || clientY > bottom ? target : null; };
    page.addEventListener('pointerdown', event => { pressed = outside(event); });
    page.addEventListener('click', event => { const dialog = outside(event); if (dialog && dialog === pressed) dialog.close(); pressed = null; });
  }
  closeOutside(document);
  const showsTab = tab => $('#settings-dialog').open && !$(`#${tab}-panel`).hidden;
  function showTab(tab) {
    document.querySelectorAll('#settings-dialog [role=tab]').forEach(button => { const on = button.dataset.tab === tab; button.setAttribute('aria-selected', String(on)); button.tabIndex = on ? 0 : -1; $(`#${button.dataset.tab}-panel`).hidden = !on; if (on) button.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    $('#settings-status').textContent = $('#settings-error').textContent = ''; $('#settings-dialog').scrollTop = 0;
    if (!$('#settings-dialog').open) $('#settings-dialog').showModal();
  }
  function renderSessions(sessions) {
    currentSessions = sessions;
    const list = $('.session-list'); list.replaceChildren();
    for (const session of sessions) {
      const button = element('button', `session${session.id === current?.id ? ' active' : ''}`);
      button.type = 'button'; button.dataset.id = session.id;
      const about = element('span'); about.dataset.about = `${projectLabel(session.root)} · ${new Date(session.updatedAt).toLocaleDateString()}`;
      button.append(element('strong', '', session.title), about);
      button.addEventListener('click', () => openSession(session.id));
      const row = element('div', 'session-row'), options = element('button', 'session-options', '⋯'); options.type = 'button';
      options.title = 'Rename, scrap or delete'; options.setAttribute('aria-label', `Rename, scrap or delete ${session.title}`);
      options.addEventListener('click', () => openSessionOptions(session)); row.append(button, options); list.append(row);
    }
    if (!sessions.length) list.append(element('span', 'rail-label', 'No workshops found.'));
    renderStates();
  }
  let states = {};
  function renderStates() {
    document.querySelectorAll('.session').forEach(button => {
      const about = button.querySelector('[data-about]'), state = states[button.dataset.id] || '', text = { waiting: 'Waiting for you', working: 'Working…' }[state] || about.dataset.about;
      if (about.textContent !== text) { about.textContent = text; button.dataset.state = state; }
    });
  }
  async function refreshStates() {
    // Failures are reported by the calls the user is waiting for; this one just tries again.
    try { states = await api('api/states'); renderStates(); } catch {}
  }
  let chosen = null;
  function openSessionOptions(session) {
    chosen = session; $('#session-name').value = session.title; $('#session-error').textContent = '';
    $('#delete-session').textContent = 'Delete session…'; $('#scrap-session').textContent = scrappedFor(session) ? 'Give it another go' : 'Scrap this project'; $('#session-dialog').showModal();
  }
  $('#scrap-session').addEventListener('click', async () => {
    const scrapped = scrappedFor(chosen);
    try { await changeRoom('api/things', scrapped ? { action: 'revive', id: scrapped.id } : { action: 'scrap', session: chosen.id }); $('#session-dialog').close(); window.pipRoom.toast(scrapped ? 'Dusted off, and ready for another go.' : 'It’s in the scrap box, on his gallery floor.'); }
    catch (error) { $('#session-error').textContent = error.message; }
  });
  async function changeSession(action, body) {
    try { await api(`api/sessions/${chosen.id}/${action}`, { method: 'POST', body: JSON.stringify(body) }); $('#session-dialog').close(); return true; }
    catch (error) { $('#session-error').textContent = error.message; return false; }
  }
  $('#rename-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!await changeSession('rename', { title: $('#session-name').value })) return;
    if (chosen.id === current?.id) document.title = `${$('#session-name').value.trim()} · Agent Pip`;
    refreshSessions().catch(report);
  });
  $('#delete-session').addEventListener('click', async () => {
    if ($('#delete-session').textContent === 'Delete session…') { $('#delete-session').textContent = 'Yes, delete it for good'; return; }
    if (!await changeSession('delete', {})) return;
    if (chosen.id === current?.id) { history.replaceState(null, '', location.pathname); location.reload(); } else refreshSessions().catch(report);
  });
  async function refreshSessions(query = $('#session-search').value) { renderSessions(await api(`api/sessions?query=${encodeURIComponent(query)}`)); }
  function diffView(diff) {
    const pre = element('pre');
    diff.split('\n').forEach((line, index) => pre.append(element('span', index < 2 ? '' : { '+': 'add', '-': 'remove' }[line[0]] || '', `${line}\n`)));
    return pre;
  }
  function inlineView(node) {
    if (node.type === 'text') return document.createTextNode(node.text);
    if (node.type === 'code') return element('code', '', node.text);
    const view = element(node.type === 'link' ? 'a' : node.type);
    if (node.type === 'link') { view.href = node.href; view.target = '_blank'; view.rel = 'noreferrer'; }
    view.append(...node.children.map(inlineView)); return view;
  }
  function blockView(block) {
    if (block.type === 'rule') return element('hr');
    if (block.type === 'code') return element('pre', '', block.text);
    if (block.type === 'list') {
      const list = element(block.ordered ? 'ol' : 'ul'); if (block.ordered) list.start = block.start;
      list.append(...block.items.map(item => { const view = element('li'); view.append(...item.children.map(inlineView), ...item.lists.map(blockView)); return view; }));
      return list;
    }
    if (block.type === 'table') {
      const box = element('div', 'table'), table = element('table');
      const row = (cells, tag) => { const view = element('tr'); view.append(...cells.map((cell, column) => { const item = element(tag); item.style.textAlign = block.align[column]; item.append(...cell.map(inlineView)); return item; })); return view; };
      const head = element('thead'), body = element('tbody'); head.append(row(block.head, 'th')); body.append(...block.rows.map(cells => row(cells, 'td')));
      table.append(head, body); box.append(table); return box;
    }
    const view = element(block.type === 'heading' ? 'h3' : 'p'); view.append(...block.children.map(inlineView)); return view;
  }
  function markdownView(text) {
    const view = element('div', 'markdown'); view.append(...window.pipMarkdown.parse(text).map(blockView)); return view;
  }
  const actionText = ({ action, x, y, to_x, to_y, text, url }) => [action.replace('_', ' '), x === undefined ? '' : `at ${x}, ${y}`, to_x === undefined ? '' : `to ${to_x}, ${to_y}`, text, url].filter(Boolean).join(' ');
  function callSummary(call) {
    try {
      const args = JSON.parse(call.function.arguments);
      return call.function.name.startsWith('mcp__') ? JSON.stringify(args, null, 1).replace(/\n\s*/g, ' ') : Array.isArray(args.argv) ? `${commandText(args.argv)}${args.background ? ' (in the background)' : ''}` : args.actions || args.action ? (args.actions || [args]).map(actionText).join(', ') : args.id ? `Command ${args.id}` : [args.prompt, args.query, args.path, args.file, call.function.name === 'read_output' ? args.find || 'the rest of a long output' : args.name, args.url, args.title].filter(Boolean).join(' in ');
    } catch { return call.function.arguments; }
  }
  const toolName = name => name === 'ask_helper' ? 'ask Squeak' : name.startsWith('mcp__') ? name.slice(5).replace('__', ': ') : name;
  /** A line that opens to show the rest. Whatever you choose for it wins over the default until you close or reopen it. */
  function foldedView(id, title, defaultOpen, ...content) {
    const box = element('details', 'tool-call thinking'), key = `${current.id} ${id}`;
    box.open = toggles.has(key) ? toggles.get(key) : defaultOpen;
    box.addEventListener('toggle', () => toggles.set(key, box.open));
    box.append(element('summary', 'tool-call-head', title), ...content);
    return box;
  }
  function imagesView(names) {
    const images = element('div', 'images');
    images.append(...names.map(name => { const image = element('img'); image.src = name.startsWith('data:') ? name : `api/images/${name}`; image.alt = 'Attached image'; return image; }));
    return images;
  }
  function pendingView(message) {
    const article = element('article', 'message user pending'), meta = element('div', 'message-meta'), button = element('button', '', 'Take back'); button.type = 'button';
    button.addEventListener('click', () => { button.disabled = true; takeBack(message.id).catch(report); });
    meta.append(element('strong', '', 'You'), element('span', '', message.id ? 'Pending · Pip reads this at his next step' : 'Sending…'), ...(message.id ? [button] : []));
    article.append(meta, ...(message.text ? [element('p', '', message.text)] : []), ...(message.images?.length ? [imagesView(message.images)] : []));
    return article;
  }
  /** What Squeak sent back, folded away because Pip tells the user what matters. */
  function reportView(event) {
    const article = element('article', 'message report'), meta = element('div', 'message-meta'), [head, ...rest] = event.data.content.split('\n\n');
    meta.append(element('strong', '', 'Squeak'));
    article.append(meta, foldedView(event.id, head.replace(/ \(helper [\w-]+\)/, '').replace(/[.:]$/, ''), false, ...(rest.length ? [markdownView(rest.join('\n\n'))] : []), readChat(event.data.from)));
    return article;
  }
  function readChat(id) {
    const button = element('button', 'rail-button read-chat', 'Read his chat'); button.type = 'button';
    button.addEventListener('click', () => openHelper(id).catch(report)); return button;
  }
  /** `calls` collects the box of each tool call, for its result to go in. */
  function messageView(event, calls, names) {
    const message = event.data;
    if (message.from) return reportView(event);
    const article = element('article', `message ${message.role}`);
    const meta = element('div', 'message-meta');
    meta.append(element('strong', '', names[message.role] || 'Workshop'));
    if (message.mode === 'plan') meta.append(element('span', '', 'Plan'));
    if (message.role === 'tool') meta.append(element('span', '', toolName(message.name || 'Tool result')));
    article.append(meta, ...(event.text && settings.thinking !== 'hidden' ? [foldedView(event.id, 'Thinking', settings.thinking === 'expanded', element('pre', '', event.text))] : []));
    if (message.content) article.append(message.role === 'assistant' ? markdownView(message.content) : element('p', '', message.content));
    // His own screenshots are for him; his desktop is right there to watch.
    if (message.images && message.role === 'user') article.append(imagesView(message.images));
    if (settings.toolCalls !== 'hidden') (message.tool_calls || []).forEach((call, index) => {
      const summary = callSummary(call), tool = foldedView(`${event.id} ${index}`, [toolName(call.function.name), summary].filter(Boolean).join(' · '), settings.toolCalls === 'expanded', ...(summary ? [element('pre', '', summary)] : []));
      calls.set(call.id, tool); article.append(tool);
    });
    return article;
  }
  function chatViews(events, names = { user: 'You', assistant: 'Pip' }) {
    const views = [], calls = new Map();
    for (const e of events) {
      if (e.type === 'tool' && e.data.made) views.push(madeView(e));
      if (e.type === 'compact') views.push(compactView(e));
      if (e.type !== 'message' || !(e.data.content || e.data.tool_calls || e.data.images || e.text)) continue;
      if (settings.toolCalls === 'hidden' && (e.data.role === 'tool' || e.data.from)) continue;
      const call = e.data.role === 'tool' && calls.get(e.data.tool_call_id);
      // With what he did hidden, a step may leave nothing but his name.
      if (!call) { const view = messageView(e, calls, names); if (view.childElementCount > 1) views.push(view); continue; }
      call.append(element('pre', '', e.data.content));
      const helper = e.data.name === 'ask_helper' && /^Squeak has started \(helper ([\w-]+)\)/.exec(e.data.content);
      if (helper) call.append(readChat(helper[1]));
    }
    return views;
  }
  const madeViews = new Map();
  function madeMedia({ id, data }, path, item) {
    const isVideo = path.endsWith('.mp4'), media = element(isVideo ? 'video' : 'img'); media.src = `api/sessions/${current.id}/made?event=${id}&item=${item}`;
    media.addEventListener('error', () => media.replaceWith(element('p', 'gone', 'This file has been moved or deleted.')));
    if (isVideo) { media.controls = true; media.preload = 'metadata'; } else media.alt = data.args.prompt || path; return media;
  }
  /** Images and videos Pip made. Kept, so a video is not loaded again with every new message. */
  function madeView({ id, data }) {
    const key = `${current.id} ${id}`; if (madeViews.has(key)) return madeViews.get(key);
    const view = element('article', 'message made'), meta = element('div', 'message-meta'), box = element('div', 'images'); meta.append(element('strong', '', 'Made by Pip'), element('span', '', data.args.model || ''));
    box.append(...data.made.map((path, item) => {
      const figure = element('figure'), media = madeMedia({ id, data }, path, item), link = element('a', '', path); link.href = media.src; link.target = '_blank'; link.rel = 'noreferrer';
      figure.append(media, link); return figure;
    }));
    view.append(meta, box); madeViews.set(key, view); return view;
  }
  const madeDetails = ({ model, private: isPrivate, count, shape, size, quality, length, sound }) => [`${model} (${isPrivate ? 'private' : 'anonymised'})`, count && `${count} image${count === 1 ? '' : 's'}`, length, shape, size, quality && `${quality} quality`, sound === undefined ? '' : sound ? 'with sound' : 'no sound'].filter(Boolean).join(' · ');
  function compactView(event) {
    if (!event.text) return element('p', 'compacted', 'Pip couldn’t compact the conversation, so he is carrying on with all of it.');
    const box = element('details', 'tool-call thinking compacted');
    box.append(element('summary', 'tool-call-head', 'Compacted here · Pip now works from this summary and your recent messages'), markdownView(event.text));
    return box;
  }
  function continueView(note) {
    const box = element('div', 'continue'), button = element('button', 'send', 'Continue'); button.type = 'button';
    if (note) box.append(element('p', '', note));
    button.addEventListener('click', () => { button.disabled = true; sendPrompt('Continue from where you stopped.').catch(error => { button.disabled = false; report(error); }); });
    box.append(button); return box;
  }
  const cents = amount => `$${amount < .1 && Math.round(amount * 1000) % 10 ? amount.toFixed(3) : amount.toFixed(2)}`;
  const dollars = amount => `$${amount.toFixed(2)}`;
  let roomNow = { jar: null, things: [] };
  const pictures = new Map();
  // Something Pip never got round to making is a crumpled page of plans.
  const PAPER = { palette: { o: '#4a3a33', w: '#efe3c8', s: '#cdbb98', d: '#a8926f', i: '#7f95a6' }, rows: ['....ooooo.......', '..oowwwwsooo....', '.owwswwswwwwoo..', '.owwwsswwwiiwso.', 'owswwwdswiwwwwso', 'owwswwwdwwwwswso', 'owiiswwdwwwswwdo', 'oswwisdswwswwwdo', 'owwwwdswwsdwwsdo', '.oswdwwwswwdwso.', '.osdwwiiswwwddo.', '..ooswwwwisddo..', '....oosssdoo....', '......oooo......'] };
  function pictureOf({ id, art = PAPER }) {
    if (!pictures.has(id)) {
      const picture = element('canvas'), ctx = picture.getContext('2d'); picture.width = art.rows[0].length; picture.height = art.rows.length;
      art.rows.forEach((row, y) => [...row].forEach((letter, x) => { if (letter !== '.') { ctx.fillStyle = art.palette[letter]; ctx.fillRect(x, y, 1, 1); } })); pictures.set(id, picture);
    }
    return pictures.get(id);
  }
  /** Another copy, since a page element can only be in one place. */
  function pictureView(thing) { const from = pictureOf(thing), view = element('canvas', 'thing-picture'); view.width = from.width; view.height = from.height; view.getContext('2d').drawImage(from, 0, 0); return view; }
  function jarText({ budget, credit }) { return [budget ? `${dollars(Math.abs(budget.left))} ${budget.left < 0 ? 'over' : 'left of'} a budget of ${dollars(budget.amount)}.` : 'No budget set.', credit ? `Venice credit: ${dollars(credit.now)}.` : ''].filter(Boolean).join(' '); }
  function showRoom(next) {
    roomNow = next; const { jar, things } = next, seen = thing => ({ ...thing, glow: thing.art?.glow, picture: pictureOf(thing), says: aboutThing(thing) }), kept = things.filter(thing => thing.state === 'kept').map(seen).reverse(), offer = things.find(thing => thing.state === 'offered');
    window.pipRoom.setRoom({ jar: jar && { fill: jar.fill, low: jar.low, about: jarText(jar) }, things: kept.filter(thing => thing.place), gallery: { shelf: kept.filter(thing => !thing.scrapped), scrap: kept.filter(thing => thing.scrapped) }, offer: offer ? seen(offer) : null, weather: next.weather, news: next.news && { ...next.news, picture: pictureOf({ id: `news ${next.news.day}`, art: next.news.art }) }, diary: next.diary && { unread: next.diary > (localStorage.getItem('pip-diary-read') || '') } });
    $('#open-news').hidden = !next.news;
    renderOffer(offer); renderNote(); renderBudget(); if (showsTab('things')) renderThings(); if (current) renderSession(current);
  }
  /** What Pip says about a thing when it is pointed at in the gallery. */
  function aboutThing({ about, from, createdAt, scrapped, art, gone }) {
    const date = new Date(createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    if (gone) return `${date}. I remember this one, but the chat’s gone.`;
    return [`${date}.`, scrapped ? art ? `We gave up on ${from}.` : 'We never finished this one.' : `From ${from}.`, about].filter(Boolean).join(' ');
  }
  window.pipRoom.onProject = async thing => {
    if (thing.gone) { window.pipRoom.toast('That chat was deleted, so there is nothing to open.'); return; }
    if (await openSession(thing.session, true)) window.pipRoom.showWall(0);
  };
  const scrappedFor = session => session && roomNow.things.find(thing => thing.scrapped && [session.root, session.id].includes(thing.project));
  let redraw = null, kept = null;
  const DAYS_KEPT = ['christmas', 'halloween', 'aprilFools'];
  /** A line above the message box: this project is in the scrap box, its drawing was just binned or kept, or he would like to know which days to dress up for. */
  function renderNote() {
    const box = $('#note'), scrapped = scrappedFor(current), again = !scrapped && redraw && redraw === current?.id, show = !scrapped && !again && kept && kept === current?.id, days = !scrapped && !again && !show && config && !settings.daysAsked && settings.daysAsked !== undefined && !busy && !roomNow.things.some(thing => thing.state === 'offered') && current?.events.some(event => event.type === 'done'), key = scrapped ? scrapped.id : again ? 'again' : show ? 'show' : days ? 'days' : '';
    box.hidden = !key; if (box.dataset.key === key) return; box.dataset.key = key; box.replaceChildren(); if (!key) return;
    const line = element('div', '', scrapped ? 'This project is in the scrap box.' : again ? 'Binned. Shall Pip draw something else for it?' : show ? 'Kept. Would you like a picture of it to share?' : 'Pip likes dressing up. Which days do you celebrate?');
    const buttons = (scrapped ? [['Give it another go', () => changeRoom('api/things', { action: 'revive', id: scrapped.id })]] : show ? [['Show and tell', async () => { kept = null; openShow(current); }], ['No thanks', async () => { kept = null; }]] : days ? [['Choose…', async () => { await saveSettingsPatch({ daysAsked: true }); openSettings('days'); }], ['None', () => saveSettingsPatch({ daysAsked: true })]] : [['Draw another', async () => { line.textContent = 'Pip is thinking of something, then drawing it. This can take a minute…'; try { await changeRoom('api/things', { action: 'make', session: redraw }); redraw = null; } catch (error) { line.textContent = 'That one didn’t come out. Shall Pip try again?'; throw error; } }], ['No thanks', async () => { redraw = null; }]]).map(([label, go]) => {
      const button = element('button', 'send', label); button.type = 'button';
      button.addEventListener('click', async () => { buttons.forEach(each => { each.disabled = true; }); try { await go(); } catch (error) { report(error); } finally { buttons.forEach(each => { each.disabled = false; }); renderNote(); } }); return button;
    });
    box.append(line, ...buttons);
  }
  async function refreshRoom(fresh = false) { try { showRoom(await api(`api/room${fresh ? '?fresh' : ''}`)); } catch { /* It asks again in a moment. */ } }
  const changeRoom = async (path, change) => showRoom(await api(path, { method: 'POST', body: JSON.stringify(change) }));
  function renderOffer(thing) {
    const box = $('#offer'); box.hidden = !thing; if (box.dataset.id === (thing?.id || '')) return; box.dataset.id = thing?.id || ''; box.replaceChildren(); if (!thing) return;
    const about = element('div', '', `Pip made something: ${thing.name}`), buttons = [['Keep it', 'keep'], ['Bin it', 'bin']].map(([label, action]) => {
      const button = element('button', 'send', label); button.type = 'button';
      button.addEventListener('click', async () => {
        buttons.forEach(each => { each.disabled = true; });
        try { await changeRoom('api/things', { action, id: thing.id }); if (action === 'keep') { const { place } = roomNow.things.find(({ id }) => id === thing.id); window.pipRoom.toast(place ? `It’s in his room now: ${places[place].toLowerCase()}.` : 'Everything in the room is pinned, so it’s in his box.'); kept = thing.session; renderNote(); } else { redraw = thing.session; renderNote(); } }
        catch (error) { buttons.forEach(each => { each.disabled = false; }); report(error); }
      });
      return button;
    });
    about.append(element('small', '', `${thing.about} (${thing.from})`)); box.append(pictureView(thing), about, ...buttons);
  }
  function renderBudget() {
    const { jar } = roomNow; $('#budget-now').textContent = jar ? jarText(jar) : 'Pip can’t see your Venice credit just now.';
    $('#budget-add').hidden = $('#budget-remove').hidden = !jar?.budget; $('#budget-set').textContent = jar?.budget ? 'Start again with this' : 'Set budget';
  }
  function openBudget() { $('#budget-error').textContent = ''; $('#budget-amount').value = ''; renderBudget(); showTab('budget'); refreshRoom(true); }
  async function changeBudget(change) { $('#budget-error').textContent = ''; try { await changeRoom('api/budget', change); $('#budget-amount').value = ''; } catch (error) { $('#budget-error').textContent = error.message; } }
  window.pipRoom.onJar = openBudget;
  $('#budget-form').addEventListener('submit', event => { event.preventDefault(); changeBudget({ action: event.submitter?.value === 'add' ? 'add' : 'set', amount: Number($('#budget-amount').value) }); });
  $('#budget-remove').addEventListener('click', () => changeBudget({ action: 'remove' }));
  /** Where he stopped because the jar was nearly empty. */
  function budgetView() {
    const { jar } = roomNow; if (!jar?.budget || !jar.low) return continueView('Pip paused for his budget. He can go on now.');
    const box = element('form', 'continue budget'), field = element('input'), empty = jar.budget.left <= 0, fill = element('button', 'send', 'Add and continue'), on = element('button', 'send', 'Carry on anyway');
    field.type = 'number'; field.min = '0.01'; field.max = '100000'; field.step = '0.01'; field.required = true; field.placeholder = '5'; field.setAttribute('aria-label', 'US dollars to add'); on.type = 'button';
    const go = async change => {
      fill.disabled = on.disabled = true;
      try { await changeRoom('api/budget', change); if (!roomNow.jar.low) await sendPrompt('Continue from where you stopped.'); } catch (error) { report(error); } finally { fill.disabled = on.disabled = false; }
    };
    box.addEventListener('submit', event => { event.preventDefault(); go({ action: 'add', amount: Number(field.value) }); }); on.addEventListener('click', () => go({ action: 'carry-on' }));
    box.append(element('p', '', `Pip paused because his jar is ${empty ? 'empty' : 'nearly empty'}: ${jarText({ budget: jar.budget })}${empty ? '' : ' If he carries on, he stops again when it is empty.'}`), field, fill, ...(empty ? [] : [on])); return box;
  }
  /** The day a page or a story is from, in the user's own words for dates. */
  const dayName = day => new Date(`${day}T12:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  async function openDiary() {
    $('#diary-pages').replaceChildren(); $('#diary-status').textContent = 'Finding his diary…'; $('#settings-dialog').close(); if (!$('#diary-dialog').open) $('#diary-dialog').showModal();
    try { showDiary(await api('api/diary')); } catch (error) { $('#diary-status').textContent = error.message; }
  }
  function showDiary(pages) {
    $('#diary-status').textContent = pages.length ? '' : settings.diary ? 'Nothing yet. He writes about a day the next time you open him after it.' : 'Nothing here, and his diary is switched off in Settings, under His days.';
    if (pages.length) { localStorage.setItem('pip-diary-read', pages[0].day); refreshRoom(); }
    $('#diary-pages').replaceChildren(...pages.map(({ day, text }) => {
      const page = element('article', 'diary-page'), tear = element('button', 'rail-button', 'Tear out'); tear.type = 'button'; tear.setAttribute('aria-label', `Tear out ${dayName(day)}`);
      tear.addEventListener('click', async () => { if (tear.textContent === 'Tear out') { tear.textContent = 'Yes, for good'; return; } try { showDiary(await api('api/diary', { method: 'POST', body: JSON.stringify({ tear: day }) })); } catch (error) { $('#diary-status').textContent = error.message; } });
      page.append(element('h3', '', dayName(day)), element('p', '', text), tear); return page;
    }));
  }
  window.pipRoom.onDiary = openDiary; $('#open-diary').addEventListener('click', openDiary);
  function openNews() {
    const { news } = roomNow; if (!news) return;
    const link = element('a', '', news.title); link.href = news.url; link.target = '_blank'; link.rel = 'noreferrer';
    const story = element('p', '', 'The story: '); story.append(link, ' (Wikipedia)');
    $('#news-about').replaceChildren(pictureView({ id: `news ${news.day}`, art: news.art }), element('p', 'news-line', `“${news.line}”`), story); $('#settings-dialog').close(); $('#news-dialog').showModal();
  }
  window.pipRoom.onNews = openNews; $('#open-news').addEventListener('click', openNews);

  let showing = null, showKind = 'picture', filming = false;
  /** Makes a picture of a project: what Pip made for it, when, what it cost and how hard it was on him. */
  async function openShow(session) {
    try {
      const { events, cost, root, id, title, updatedAt } = session.events ? session : await api(`api/sessions/${session.id}`), thing = roomNow.things.findLast(({ project, state, art }) => art && state === 'kept' && [root, id].includes(project)), was = window.pipGallery.history(events), paid = (cost?.usd || 0) + (cost?.diem || 0);
      showing = { worn: window.pipGallery.wornBy(was.worst), offer: thing ? { picture: pictureOf(thing) } : null, date: new Date(thing?.createdAt || updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }), font: getComputedStyle(document.body).fontFamily };
      $('#show-name').value = (root === config.home ? title : projectLabel(root)).replace(/[-_]+/g, ' ').replace(/^./, letter => letter.toUpperCase()).slice(0, 80); $('#show-line').value = window.pipShow.lineFor(was, paid ? paid < .01 ? 'under $0.01' : dollars(paid) : ''); $('#show-status').textContent = '';
      document.querySelector('[data-show-kind=clip]').hidden = !window.pipShow.clipType(); setShowKind('picture'); $('#session-dialog').close(); $('#settings-dialog').close(); $('#show-dialog').showModal(); requestAnimationFrame(paintShow);
    } catch (error) { report(error); }
  }
  const drawShow = (t, ms) => window.pipShow.draw($('#show-view').getContext('2d'), t, { ...showing, ...window.pipRoom.look(), title: $('#show-name').value, line: $('#show-line').value }, ms);
  function paintShow(t) {
    if (!$('#show-dialog').open) return;
    if (!filming) drawShow(t, showKind === 'clip' ? settings.animations ? t % window.pipShow.LENGTH : window.pipShow.LENGTH : null);
    requestAnimationFrame(paintShow);
  }
  function setShowKind(kind) { showKind = kind; document.querySelectorAll('[data-show-kind]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.showKind === kind))); $('#show-save').textContent = `Save ${kind}`; }
  document.querySelectorAll('[data-show-kind]').forEach(button => button.addEventListener('click', () => { if (!filming) setShowKind(button.dataset.showKind); }));
  $('#show-save').addEventListener('click', async () => {
    const button = $('#show-save'), clip = showKind === 'clip'; button.disabled = filming = true; $('#show-status').textContent = clip ? 'Filming. This takes seven seconds…' : '';
    try {
      if (!clip) drawShow(performance.now(), null);
      const file = clip ? await window.pipShow.film($('#show-view'), ms => drawShow(performance.now(), ms)) : await window.pipShow.picture($('#show-view')), link = element('a'), ending = { 'video/mp4': 'mp4', 'video/webm': 'webm' }[file.type] || 'png';
      link.href = URL.createObjectURL(file); link.download = `${$('#show-name').value.replace(/[^\p{L}\p{N} -]/gu, '').trim() || 'Agent Pip'}.${ending}`; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
      $('#show-status').textContent = `Your ${showKind} is ready to save.`;
    } catch (error) { $('#show-status').textContent = error.message; } finally { button.disabled = filming = false; }
  });
  $('#show-session').addEventListener('click', () => openShow(chosen));

  /** The His days tab: where the user lives, and when their birthday is. */
  function renderDays() {
    const { town, birthday = '' } = settings, [month, day] = birthday.split('-');
    $('#town-now').textContent = town ? `His window shows the weather in ${town.name}.` : 'It always rains outside his window. Tell him your town, and he’ll have the same weather as you.'; $('#town-remove').hidden = !town;
    if (!$('#birthday-month').options.length) {
      const option = (value, label) => { const node = element('option', '', label); node.value = value; return node; }, two = number => String(number).padStart(2, '0');
      $('#birthday-day').append(option('', 'Day'), ...Array.from({ length: 31 }, (_, i) => option(two(i + 1), i + 1))); $('#birthday-month').append(option('', 'Month'), ...Array.from({ length: 12 }, (_, i) => option(two(i + 1), new Date(2024, i, 1).toLocaleDateString(undefined, { month: 'long' }))));
    }
    // One of the two may be chosen and the other not yet.
    if (birthday) { $('#birthday-day').value = day; $('#birthday-month').value = month; }
  }
  for (const id of ['#birthday-day', '#birthday-month']) $(id).addEventListener('change', () => {
    const day = $('#birthday-day').value, month = $('#birthday-month').value;
    if (day && month) saveSettingsPatch({ birthday: `${month}-${day}`, daysAsked: true }); else if (settings.birthday) { $('#birthday-day').value = $('#birthday-month').value = ''; saveSettingsPatch({ birthday: '' }); }
  });
  const moveTo = async town => { $('#town-list').replaceChildren(); $('#town-status').textContent = ''; await saveSettingsPatch({ town }); $('#town-name').value = ''; await refreshRoom(); setTimeout(refreshRoom, 2500); };
  $('#town-form').addEventListener('submit', async event => {
    event.preventDefault(); const find = $('#town-form button'); find.disabled = true; $('#town-list').replaceChildren(); $('#town-status').textContent = 'Looking…';
    try {
      const towns = await api(`api/towns?name=${encodeURIComponent($('#town-name').value.trim())}`); $('#town-status').textContent = towns.length ? 'Which one?' : 'No town has that name. Try the nearest bigger one, without the county or postcode.';
      $('#town-list').replaceChildren(...towns.map(town => { const button = element('button', 'rail-button', town.name); button.type = 'button'; button.addEventListener('click', () => moveTo(town)); return button; }));
    } catch (error) { $('#town-status').textContent = error.message; } finally { find.disabled = false; }
  });
  $('#town-remove').addEventListener('click', () => moveTo(null));
  const places = { rail: 'Curtain rail', lights: 'Fairy lights', wall: 'Wall', top: 'Top shelf', shelf: 'Middle shelf', lamp: 'Beside the lamp' };
  let pickedThing = null;
  const changeThing = async change => { $('#things-status').textContent = ''; try { await changeRoom('api/things', change); } catch (error) { $('#things-status').textContent = error.message; } };
  function thingTile(thing) {
    const tile = element('button', 'thing-tile'); tile.type = 'button'; tile.draggable = true; tile.dataset.id = thing.id; tile.setAttribute('aria-pressed', String(thing.id === pickedThing));
    tile.append(pictureView(thing), element('span', '', `${thing.name}${thing.pinned ? ' · pinned' : ''}`));
    tile.addEventListener('click', () => { pickedThing = pickedThing === thing.id ? null : thing.id; renderThings(); $('#things-panel').querySelector(`[data-id="${thing.id}"]`)?.focus({ preventScroll: true }); $('#thing-about').scrollIntoView({ block: 'nearest' }); });
    tile.addEventListener('dragstart', event => { event.dataTransfer.setData('text/plain', thing.id); event.dataTransfer.effectAllowed = 'move'; });
    return tile;
  }
  function takesThings(node, place) {
    node.addEventListener('dragover', event => { event.preventDefault(); node.classList.add('over'); });
    node.addEventListener('dragleave', event => { if (!node.contains(event.relatedTarget)) node.classList.remove('over'); });
    node.addEventListener('drop', event => { event.preventDefault(); node.classList.remove('over'); const id = event.dataTransfer.getData('text/plain'); if (roomNow.things.some(thing => thing.id === id)) changeThing({ action: 'move', id, place }); });
  }
  function renderThings() {
    const all = roomNow.things.filter(thing => thing.state === 'kept'), kept = all.filter(thing => !thing.scrapped), scrapped = all.filter(thing => thing.scrapped), boxed = kept.filter(thing => !thing.place), chosenThing = all.find(thing => thing.id === pickedThing);
    $('#things-scrapped').hidden = !scrapped.length; $('#things-scrapped .things-grid').replaceChildren(...scrapped.map(thing => { const tile = thingTile(thing); tile.draggable = false; return tile; }));
    $('#things-room').replaceChildren(...Object.entries(places).map(([place, label]) => {
      const slot = element('div', 'thing-slot'), thing = kept.find(thing => thing.place === place); slot.append(element('small', '', label), thing ? thingTile(thing) : element('span', 'thing-empty', 'Empty')); takesThings(slot, place); return slot;
    }));
    $('#things-box').replaceChildren(...boxed.map(thingTile), ...(boxed.length ? [] : [element('span', 'thing-empty', 'Nothing in the box.')]));
    const box = $('#thing-about'); box.hidden = !chosenThing; box.replaceChildren(); $('#set-things').checked = settings.things; $('#make-thing').disabled = !current;
    if (!chosenThing) return;
    const { id, name, about, from, createdAt, place, pinned } = chosenThing, choice = element('select'), pin = element('button', 'rail-button', pinned ? 'Unpin' : 'Pin'), bin = element('button', 'rail-button', 'Throw away');
    choice.setAttribute('aria-label', `Where ${name} goes`); choice.append(...Object.entries({ ...places, '': 'In the box' }).map(([value, label]) => { const option = element('option', '', label); option.value = value; return option; })); choice.value = place || '';
    choice.addEventListener('change', () => changeThing({ action: 'move', id, place: choice.value || null })); pin.type = bin.type = 'button';
    pin.addEventListener('click', () => changeThing({ action: 'pin', id, pinned: !pinned })); bin.addEventListener('click', () => { if (bin.textContent === 'Throw away') bin.textContent = 'Yes, for good'; else changeThing({ action: 'bin', id }); });
    const again = element('button', 'rail-button', 'Give it another go'); again.type = 'button'; again.addEventListener('click', () => changeThing({ action: 'revive', id }));
    const show = element('button', 'rail-button', 'Show and tell…'); show.type = 'button'; show.addEventListener('click', () => openShow({ id: chosenThing.session }));
    const controls = element('div', 'skill-controls'); controls.append(...(chosenThing.scrapped ? [again] : [choice, pin]), ...(chosenThing.art && !chosenThing.gone ? [show] : []), bin);
    box.append(element('strong', '', name), element('p', '', `${about} From ${from}, ${new Date(createdAt).toLocaleDateString()}.`.trim()), controls);
  }
  takesThings($('#things-box'), null);
  function openThings(id = null) { pickedThing = id; $('#things-status').textContent = ''; renderThings(); showTab('things'); }
  window.pipRoom.onThing = openThings;
  $('#set-things').addEventListener('change', () => saveSettingsPatch({ things: $('#set-things').checked }));
  $('#make-thing').addEventListener('click', async () => {
    const button = $('#make-thing'); button.disabled = true; $('#things-status').textContent = 'Pip is thinking of something, then drawing it. This can take a minute…';
    try { await changeRoom('api/things', { action: 'make', session: current.id }); $('#settings-dialog').close(); $('#marketplace-dialog').close(); } catch (error) { $('#things-status').textContent = error.message; } finally { button.disabled = false; }
  });
  setInterval(() => { if (!document.hidden) refreshRoom(); }, 10_000);
  function approvalView(event) {
    const data = event.data;
    const box = element('div', 'tool-call approval'), price = data.args.price === undefined ? '' : cents(data.args.price);
    box.append(element('div', 'tool-call-head', `${data.helper ? 'Squeak asks: approve' : 'Approve'} ${{ write: 'file edit', command: data.args.background ? 'command, to keep running in the background' : 'command', page: 'opening this web page', mcp: `using ${data.mcp?.tool} from ${data.mcp?.server}`, image: `making ${data.args.count === 1 ? 'an image' : `${data.args.count} images`} for about ${price}`, video: `making a video for about ${price}` }[data.kind]}?`));
    box.append(data.kind === 'write' ? diffView(data.diff) : element('pre', '', data.mcp ? JSON.stringify(data.args, null, 2) : data.args.price !== undefined ? `${data.args.prompt}\n\n${madeDetails(data.args)}\nSaved as ${data.args.path}` : data.args.url || commandText(data.args.argv)));
    const controls = element('div', 'approval-controls');
    for (const [label, answer] of [['Allow', { allow: true }], ...(['page', 'video'].includes(data.kind) ? [] : [[data.mcp ? 'Always allow this tool' : data.kind === 'image' ? 'Always allow images' : data.kind === 'write' ? 'Allow all edits' : 'Always allow', { allow: true, always: true }]]), ['Deny', { allow: false }]]) {
      const button = element('button', 'rail-button', label); button.type = 'button';
      if (answer.always) button.title = data.mcp ? 'Use this tool for anything, in every project, without asking from now on. You can change it in Settings, under MCP.' : data.kind === 'image' ? 'Make images in every project without asking from now on. You can change it with the image models.' : data.kind === 'write' ? 'Write this and every later edit in this session without asking. Commands still ask.' : `Run exactly this command in ${folderName(current.root)} without asking from now on`;
      button.addEventListener('click', async () => {
        const buttons = [...controls.children]; buttons.forEach(b => { b.disabled = true; });
        try { await api(`api/approvals/${data.id}`, { method: 'POST', body: JSON.stringify(answer) }); await loadEvents(); }
        catch (error) { buttons.forEach(b => { b.disabled = false; }); report(error); }
      });
      controls.append(button);
    }
    box.append(controls); return box;
  }
  const lastStep = session => session.events.findLast(e => ['permission', 'approval', 'tool', 'message'].includes(e.type));
  /** What he was allowed to do and is doing now. */
  function allowedRequest(session) { const last = lastStep(session); return last?.type === 'approval' && last.data.allow ? session.events.find(e => e.type === 'permission' && e.data.id === last.data.id) || last : null; }
  function statusText(session) {
    if (live.hook) return `Running your hook: ${live.hook}`;
    if (live.starting) return 'Getting your MCP servers ready…';
    if (live.compacting) return `Compacting the conversation… · ${live.seconds}s`;
    const last = lastStep(session);
    if (last?.type === 'permission') return 'Waiting for your answer';
    const request = allowedRequest(session);
    if (request && request.data.kind === 'command') return `Running ${commandText(request.data.args.argv)} · ${Math.max(0, Math.round((Date.now() - Date.parse(last.createdAt)) / 1000))}s`;
    if (['image', 'video'].includes(request?.data.kind)) return `Making ${request.data.kind === 'video' ? 'the video, which takes a few minutes' : request.data.args.count === 1 ? 'the image' : 'the images'} · ${Math.max(0, Math.round((Date.now() - Date.parse(last.createdAt)) / 1000))}s`;
    if (request && request.data.mcp) return `Using ${request.data.mcp.tool} from ${request.data.mcp.server} · ${Math.max(0, Math.round((Date.now() - Date.parse(last.createdAt)) / 1000))}s`;
    const waited = live.seconds ? ` · ${live.seconds}s` : '';
    if (live.tool) return `Preparing ${toolName(live.tool.name)}…${waited}`;
    if (live.text) return `Writing a reply…${waited}`;
    if (live.reasoning) return `Thinking…${waited}`;
    return `Waiting for Venice…${waited}`;
  }
  const liveView = element('article', 'message assistant progress');
  const liveParts = Object.fromEntries(['reasoning', 'text', 'tool', 'output'].map(name => {
    const part = element(name === 'text' ? 'div' : 'details', name === 'text' ? '' : 'tool-call'), body = element(name === 'text' ? 'div' : 'pre');
    const head = element('summary', 'tool-call-head', { reasoning: 'Thinking', output: 'Command output' }[name] || '');
    part.append(...(name === 'text' ? [body] : [head, body])); liveView.append(part);
    return [name, { part, head, body }];
  }));
  const pendingList = element('div');
  const atEnd = list => list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  let revealed = '', revealFrame = 0, lastTick = 0, lastPaint = 0;
  function paintText(text) {
    const list = $('#messages'), follow = atEnd(list);
    if (liveParts.text.body.dataset.painted !== text) { liveParts.text.body.replaceChildren(markdownView(text)); liveParts.text.body.dataset.painted = text; }
    liveParts.text.part.hidden = !(live.text || text);
    liveParts.text.part.classList.toggle('streaming', Boolean(busy && live.text && settings.animations));
    if (follow) list.scrollTop = list.scrollHeight;
  }
  function revealTick(now) {
    revealFrame = 0;
    const dt = lastTick ? Math.min(now - lastTick, 100) : 16, target = live.text || ''; lastTick = now;
    const length = window.pipStream.advance(revealed.length, target.length, dt);
    revealed = target.slice(0, length);
    if (now - lastPaint >= 30 || length >= target.length) { lastPaint = now; paintText(revealed); }
    if (length < target.length) revealFrame = requestAnimationFrame(revealTick);
  }
  function resetReveal() { if (revealFrame) cancelAnimationFrame(revealFrame); revealFrame = 0; lastTick = 0; revealed = ''; delete liveParts.text.body.dataset.painted; }
  function renderLive() {
    const list = $('#messages'), follow = atEnd(list);
    // The arguments arrive as unfinished JSON, so this is a readable preview rather than a parsed value.
    const preview = live.tool?.arguments.replaceAll('\\n', '\n').replaceAll('\\"', '"');
    if (live.tool) liveParts.tool.head.textContent = `Preparing ${toolName(live.tool.name)}`;
    for (const name of ['reasoning', 'tool', 'output']) {
      const text = { reasoning: live.reasoning, tool: preview, output: live.output }[name], { part, body } = liveParts[name];
      part.hidden = !text || settings[name === 'reasoning' ? 'thinking' : 'toolCalls'] === 'hidden';
      if (part.shown === text) continue;
      part.shown = text; body.textContent = text || ''; body.scrollTop = body.scrollHeight;
    }
    const target = live.text || '';
    if (!target.startsWith(revealed)) resetReveal();
    if (!settings.animations || !target) { if (revealFrame) cancelAnimationFrame(revealFrame); revealFrame = 0; revealed = target; paintText(target); }
    else if (!revealFrame) revealFrame = requestAnimationFrame(revealTick);
    liveView.hidden = !busy || !(live.text || ((live.tool || live.output) && settings.toolCalls !== 'hidden') || (live.reasoning && settings.thinking !== 'hidden'));
    const arrived = sending && (current?.id !== sending.session || (sending.sent && !busy) || current.events.slice(sending.after).some(e => e.type === 'message' && e.data.role === 'user' && !e.data.from) || live.pending?.length > sending.pending);
    if (arrived) sending = null;
    const pending = [...(live.pending || []), ...(sending ? [sending] : [])], waiting = pending.map(message => message.id || 'sending').join();
    if (pendingList.shown !== waiting) { pendingList.shown = waiting; pendingList.replaceChildren(...pending.map(pendingView)); }
    $('#working').hidden = !busy;
    if (busy) { const status = statusText(current); $('#working-text').textContent = status; $('#working').title = status; $('#working').classList.toggle('waiting', status === 'Waiting for your answer'); }
    renderHelper();
    const sendKey = settings.sendOnEnter ? 'Enter' : `${isMac ? 'Cmd' : 'Ctrl'}+Enter`;
    $('#composer-hint').textContent = `${sendKey} to send · @ to point at a file${current?.instructions.length ? ' · following AGENTS.md' : ''}`; $('#composer-hint').title = (current?.instructions || []).join('\n');
    if (follow) list.scrollTop = list.scrollHeight;
    if (live.output) renderWork();
  }
  const doings = { tea: 'thinking', read: 'reading', web: 'looking things up', build: 'editing a file', run: 'running a command', test: 'running the tests', passed: 'the tests pass', failed: 'some tests failed' };
  const helperText = helper => `${helper.question ? 'needs your answer' : doings[helper.doing] || 'working'} · ${helper.seconds}s`;
  function renderHelper() {
    const { helper } = live, line = $('#helper');
    line.hidden = !helper; line.classList.toggle('waiting', Boolean(helper?.question));
    if (helper) line.textContent = `Squeak · ${helper.title} · ${helperText(helper)}`;
    window.pipRoom.setHelper(helper && { model: helper.model, doing: helper.doing, asking: Boolean(helper.question) });
  }
  let helperChat = null;
  async function openHelper(id) {
    helperChat = { id, shown: '' }; $('#helper-title').textContent = 'Squeak’s chat'; $('#helper-about').textContent = ''; $('#helper-messages').replaceChildren();
    if (!$('#helper-dialog').open) $('#helper-dialog').showModal();
    await refreshHelperChat();
  }
  async function refreshHelperChat() {
    const chat = helperChat; if (!chat || chat.busy) return;
    chat.busy = true;
    try {
      const session = await api(`api/sessions/${chat.id}`), working = live.helper?.id === chat.id;
      if (helperChat !== chat) return;
      chat.working = working;
      $('#helper-title').textContent = `Squeak’s chat: ${session.title}`;
      $('#helper-about').textContent = working ? `He is on this now: ${helperText(live.helper)}. Pip gave him the job, and gets his last message as the report.` : 'Pip gave him the job, and got his last message as the report.';
      if (chat.shown === session.events.length) return;
      const box = $('#helper-dialog'), follow = !chat.shown ? working : atEnd(box);
      chat.shown = session.events.length; $('#helper-messages').replaceChildren(...chatViews(session.events, { user: 'Pip', assistant: 'Squeak' }));
      if (follow) box.scrollTop = box.scrollHeight;
    } finally { chat.busy = false; }
  }
  $('#helper').addEventListener('click', () => { if (live.helper) openHelper(live.helper.id).catch(report); });
  $('#helper-dialog').addEventListener('close', () => { helperChat = null; });
  setInterval(() => { if (helperChat?.working !== false) refreshHelperChat().catch(() => {}); }, 1000);
  function writes(session) {
    const undone = new Set(session.events.filter(e => e.type === 'undo').map(e => e.data.event));
    return Map.groupBy(session.events.filter(e => e.type === 'tool' && ['write_file', 'edit_file'].includes(e.data.tool) && !undone.has(e.id)), e => e.data.path ?? e.data.args.path);
  }
  function setMode(next) {
    mode = next;
    document.querySelectorAll('[data-mode]').forEach(button => { button.setAttribute('aria-pressed', String(button.dataset.mode === mode)); button.disabled = busy; });
    $('#prompt').placeholder = busy ? 'Tell Pip something while he works…' : mode === 'plan' ? 'Ask Pip to plan something…' : 'Ask Pip to make something…';
  }
  document.querySelectorAll('[data-mode]').forEach(button => button.addEventListener('click', () => { setMode(button.dataset.mode); $('#prompt').focus(); }));
  function renderSession(session) {
    const switched = session.id !== current?.id;
    if (switched) history.replaceState(null, '', `#${session.id}`);
    current = session; busy = session.busy; if (switched || !busy) live = { helper: session.helper, version: session.version };
    if (switched || !busy) resetReveal();
    if (switched) seenEvents = session.events.length; renderNote();
    setMode(switched ? session.events.findLast(e => e.type === 'message' && e.data.mode)?.data.mode || settings.defaultMode : mode);
    $('#stop').hidden = !busy && !live.helper;
    renderLive();
    $('#auto-edits').hidden = config.ownComputer; $('#auto-edits').setAttribute('aria-checked', String(Boolean(session.autoEdits)));
    $('#build-note').textContent = config.ownComputer ? 'does it all, on his own computer' : session.autoEdits ? 'edits freely, asks before commands' : 'makes changes, with your approval';
    const { usd = 0, diem = 0 } = session.cost || {}; $('#cost').hidden = !usd && !diem;
    $('#cost').textContent = [...(usd || !diem ? [usd < .001 ? 'under $0.001' : `$${usd.toFixed(usd < .1 ? 3 : 2)}`] : []), ...(diem ? [`${diem.toFixed(3)} Diem`] : [])].join(' + ');
    $('#allowed').hidden = !session.allowed.length; $('#allowed').textContent = `Always allowed (${session.allowed.length})`;
    const resolved = new Set(session.events.filter(e => e.type === 'approval').map(e => e.data?.id)), questions = busy ? session.events.filter(e => e.type === 'permission' && !resolved.has(e.data?.id)) : [];
    window.pipRoom.setAsking(questions.length > 0);
    if (live.helper?.question) questions.push({ data: { ...live.helper.question, helper: true } });
    if (!switched && questions.length && !wasAsking) alertMe(`${questions[0].data.helper ? 'Squeak' : 'Pip'} needs your approval`, session.title);
    wasAsking = questions.length > 0;
    // Rebuilding when nothing changed would swallow clicks on the approval buttons.
    const key = `${session.id} ${session.events.length} ${session.busy} ${live.helper?.question?.id} ${settings.thinking} ${settings.toolCalls} ${roomNow.jar?.low} ${Boolean(roomNow.jar?.budget)}`;
    if (switched) { commands = []; pageNow = null; workPicked = false; shownWork = null; renderCommands(); refreshCommands(); refreshWork(); }
    renderWork(); if (key === rendered) return;
    rendered = key; if (!switched) refreshWork();
    window.pipRoom.setStrain(window.pipGallery.strain(session.events), switched);
    const views = chatViews(session.events);
    views.push(...questions.map(approvalView));
    if (!busy && session.events.findLast(e => e.type === 'done')?.text === 'limit') views.push(continueView());
    else if (!busy && session.events.findLast(e => e.type === 'done')?.text === 'budget') views.push(budgetView());
    else if (!busy && !['idle', undefined].includes(session.events.findLast(e => e.type === 'activity')?.text)) views.push(continueView('This reply was cut short, probably because Pip was closed.'));
    const list = $('#messages'), follow = switched || atEnd(list);
    list.replaceChildren(...views, liveView, pendingList);
    if (follow) list.scrollTop = list.scrollHeight;
    renderLatest();
    const files = writes(session).size;
    $('#changes').hidden = !files; $('#changes').textContent = `Changes (${files})`;
    $('#compact').hidden = busy || !session.canCompact; $('#compact').title = `About ${Math.round(session.tokens / 1000)}k tokens are sent with each step. Compacting replaces the older part with a summary; your chat stays here.`;
    $('.project-name').textContent = projectLabel(session.root); $('.project-name').title = session.root;
    document.title = `${session.title} · Agent Pip`;
    document.querySelectorAll('.session').forEach(button => button.classList.toggle('active', button.dataset.id === session.id));
    if (focusOn) renderTabs(currentSessions);
  }
  /** Opens a chat at its newest message, or where it began. Says whether it could. */
  async function openSession(id, atStart = false) {
    try {
      const session = await api(`api/sessions/${id}?after=0`);
      lastEvent = session.events.at(-1)?.id || 0; renderSession(session); if (atStart) { $('#messages').scrollTop = 0; renderLatest(); }
      window.pipRoom.setAction(busy ? session.events.findLast(e => e.type === 'activity')?.text || 'tea' : 'idle');
      return true;
    } catch (error) { report(error); return false; }
  }
  let seenEvents = 0;
  /** The way back to the end of a chat, while the end is out of sight. */
  function renderLatest() {
    const list = $('#messages'), end = atEnd(list); if (end) seenEvents = current?.events.length || 0;
    $('#latest').hidden = end;
    if (!end) $('#latest span').textContent = current.events.slice(seenEvents).some(event => event.type === 'message' && event.data.role === 'assistant' && event.data.content) ? 'New reply' : 'Latest';
  }
  $('#messages').addEventListener('scroll', renderLatest, { passive: true });
  $('#latest').addEventListener('click', () => { const list = $('#messages'); list.scrollTop = list.scrollHeight; renderLatest(); $('#prompt').focus({ preventScroll: true }); });
  async function loadEvents() {
    const id = current.id, known = current.events;
    try {
      const session = await api(`api/sessions/${id}?after=${known.length}`);
      session.events = [...known, ...session.events];
      // Polls can finish out of order, or after another session was opened.
      if (current.id !== id || session.events.length < current.events.length) return;
      const fresh = session.events.filter(event => event.id > lastEvent), wasWorking = busy || Boolean(live.helper);
      lastEvent = session.events.at(-1)?.id || 0;
      const activity = fresh.findLast(event => event.type === 'activity'), failure = fresh.findLast(event => event.type === 'error');
      if (activity) window.pipRoom.setAction(activity.text);
      if (fresh.some(event => event.type === 'tool' && event.data.tool === 'put_in_room')) refreshRoom();
      if (failure) window.pipRoom.toast(failure.text);
      renderSession(session);
      if (wasWorking && !busy && !live.helper) { alertMe(fresh.findLast(event => event.type === 'done')?.text === 'budget' ? 'Pip has paused' : 'Pip has finished', session.title); refreshRoom(true); await refreshSessions(); await refreshCommands(); }
    } catch (error) { report(error); }
  }
  function renderAttached() {
    $('#attachments').hidden = !attached.length;
    $('#attachments').replaceChildren(...attached.map(data => {
      const button = element('button'), image = element('img'); button.type = 'button'; button.title = 'Remove image';
      image.src = data; image.alt = 'Remove attached image';
      button.addEventListener('click', () => { attached = attached.filter(other => other !== data); renderAttached(); $('#prompt').focus(); });
      button.append(image, element('span', '', '×')); return button;
    }));
  }
  async function attach(files) {
    const { name, images } = config.model;
    for (const file of files) {
      if (!images) { window.pipRoom.toast(`${name} can’t see images. Choose another model below the message box.`); break; }
      if (attached.length >= images) { window.pipRoom.toast(`${name} takes ${images} image${images === 1 ? '' : 's'} at most.`); break; }
      try {
        const bitmap = await createImageBitmap(file), scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
        const canvas = element('canvas'), context = canvas.getContext('2d');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        // JPEG has no transparency, and would show it as black.
        context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        attached.push(canvas.toDataURL('image/jpeg', .9));
      } catch { window.pipRoom.toast(`${file.name} couldn’t be opened as an image.`); }
    }
    renderAttached(); $('#prompt').focus();
  }
  $('#attach').addEventListener('click', () => $('#image-files').click());
  $('#image-files').addEventListener('change', async event => { const files = [...event.target.files]; event.target.value = ''; await attach(files); });
  $('#prompt').addEventListener('paste', event => {
    const { files, types } = event.clipboardData;
    // Word processors put a picture of the text beside the text itself; there the text is what was meant.
    if (!files.length || (types.includes('text/plain') && types.includes('text/html'))) return;
    event.preventDefault(); attach([...files]);
  });
  document.addEventListener('dragover', event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); });
  document.addEventListener('drop', event => { if (event.dataTransfer.files.length) { event.preventDefault(); attach([...event.dataTransfer.files]); } });
  async function sendPrompt(text, images = []) {
    sending = { text, images, session: current.id, after: current.events.length, pending: live.pending?.length || 0 }; renderLive();
    if (settings.submitScroll === 'bottom') $('#messages').scrollTop = $('#messages').scrollHeight;
    try { await api(`api/sessions/${current.id}/prompt`, { method: 'POST', body: JSON.stringify({ text, images, mode }) }); }
    catch (error) { sending = null; renderLive(); throw error; }
    if (sending) sending.sent = true;
    // Pip has the message by now, so a failed refresh must not look like a failed send.
    await loadEvents(); await refreshSessions().catch(report);
  }
  async function takeBack(id) {
    for (const message of await api(`api/sessions/${current.id}/withdraw`, { method: 'POST', body: JSON.stringify({ id }) })) {
      $('#prompt').value = [$('#prompt').value, message.text].filter(Boolean).join('\n\n');
      for (const name of message.images || []) {
        const image = await (await fetch(`api/images/${name}`)).blob(), reader = new FileReader();
        attached.push(await new Promise(resolve => { reader.onload = () => resolve(reader.result); reader.readAsDataURL(image); }));
      }
    }
    renderAttached(); $('#prompt').focus();
  }
  $('#stop').addEventListener('click', async () => {
    $('#stop').disabled = true;
    try { await takeBack(); await api(`api/sessions/${current.id}/stop`, { method: 'POST', body: '{}' }); await loadEvents(); }
    catch (error) { report(error); }
    finally { $('#stop').disabled = false; }
  });
  $('#composer').addEventListener('submit', async event => {
    event.preventDefault();
    const text = $('#prompt').value.trim(), images = attached, empty = !text && !images.length;
    if (!current) { if (!empty) openPicker(); return; }
    if (empty) return;
    $('#send').disabled = true;
    try { $('#prompt').value = ''; attached = []; renderAttached(); await sendPrompt(text, images); }
    catch (error) { if (!$('#prompt').value && !attached.length) { $('#prompt').value = text; attached = images; renderAttached(); } report(error); }
    finally { $('#send').disabled = false; }
  });
  let files = [], picked = 0, lookup = 0;
  const mention = () => { const { value, selectionStart: at, selectionEnd: end } = $('#prompt'); return current && at === end && /(?:^|\s)@([^\s@"]*)$/.exec(value.slice(0, at)); };
  function showFiles(next) {
    files = next; picked = Math.min(picked, Math.max(files.length - 1, 0));
    $('#file-list').hidden = !files.length;
    $('#file-list').replaceChildren(...files.map((path, index) => {
      const option = element('div', '', path); option.id = `file-${index}`; option.setAttribute('role', 'option'); option.setAttribute('aria-selected', String(index === picked));
      // Clicking must not take the cursor out of the message box.
      option.addEventListener('mousedown', event => event.preventDefault()); option.addEventListener('click', () => addFile(path)); return option;
    }));
    if (files.length) $('#prompt').setAttribute('aria-activedescendant', `file-${picked}`); else $('#prompt').removeAttribute('aria-activedescendant');
  }
  const hideFiles = () => { lookup++; showFiles([]); };
  function addFile(path) {
    const at = $('#prompt').selectionStart, found = mention();
    if (found) $('#prompt').setRangeText(`@${/\s/.test(path) ? `"${path}"` : path} `, at - found[1].length - 1, at, 'end');
    hideFiles();
  }
  $('#prompt').addEventListener('input', async () => {
    const found = mention(), turn = ++lookup;
    if (!found) return hideFiles();
    try { const next = await api(`api/sessions/${current.id}/files?query=${encodeURIComponent(found[1])}`); if (turn === lookup && mention()) { picked = 0; showFiles(next); } }
    catch (error) { report(error); }
  });
  $('#prompt').addEventListener('blur', hideFiles);
  function chime() {
    if (!settings.sound) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      chime.context ||= new Audio();
      const context = chime.context; if (context.state === 'suspended') context.resume();
      const now = context.currentTime;
      [660, 880].forEach((freq, index) => {
        const tone = context.createOscillator(), volume = context.createGain(), start = now + index * 0.13;
        tone.type = 'sine'; tone.frequency.value = freq;
        volume.gain.setValueAtTime(0, start); volume.gain.linearRampToValueAtTime(0.06, start + 0.02); volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.38);
        tone.connect(volume).connect(context.destination); tone.start(start); tone.stop(start + 0.42);
      });
    } catch {}
  }
  function alertMe(title, text) {
    chime();
    if (!settings.notifications || isApp || !('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
    try { new Notification(title, { body: text || '' }); } catch {}
  }
  $('#prompt').addEventListener('keydown', event => {
    if (files.length && !event.isComposing) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (move) { event.preventDefault(); picked = (picked + move + files.length) % files.length; return showFiles(files); }
      if (event.key === 'Escape') { event.preventDefault(); return hideFiles(); }
      if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) { event.preventDefault(); return addFile(files[picked]); }
    }
    if (event.key !== 'Enter' || event.isComposing) return;
    const send = settings.sendOnEnter ? !event.shiftKey : event.metaKey || event.ctrlKey;
    if (!send) return;
    event.preventDefault();
    if (!$('#send').disabled) $('#composer').requestSubmit();
  });
  async function startSession(root) {
    $('#project-error').textContent = '';
    try {
      const session = await api('api/sessions', { method: 'POST', body: JSON.stringify({ root }) });
      lastEvent = 0; renderSession(session); window.pipRoom.setAction('idle');
      $('#project-dialog').close(); $('#project-path').value = ''; $('#prompt').focus();
      await refreshSessions();
    } catch (error) { $('#project-error').textContent = error.message; }
  }
  async function openPicker() {
    try {
      const recent = [...new Set((await api('api/sessions')).map(session => session.root))].slice(0, 6);
      $('#recent-projects').replaceChildren(...[...new Set([...recent, defaultRoot].filter(Boolean))].map(root => {
        const button = element('button', 'project-option'); button.type = 'button'; button.title = root;
        button.append(element('strong', '', projectLabel(root)), element('span', '', root));
        button.addEventListener('click', () => startSession(root)); return button;
      }));
      $('#project-error').textContent = ''; $('#project-dialog').showModal();
    } catch (error) { report(error); }
  }
  $('#new-session').addEventListener('click', openPicker);
  document.querySelector('.project-name').addEventListener('click', openPicker);
  $('#project-form').addEventListener('submit', event => { event.preventDefault(); startSession($('#project-path').value); });
  $('#choose-folder').addEventListener('click', async () => {
    $('#choose-folder').disabled = true; $('#project-error').textContent = '';
    try { const { root } = await api('api/choose-folder', { method: 'POST', body: '{}' }); if (root) await startSession(root); }
    catch (error) { $('#project-error').textContent = error.message; }
    finally { $('#choose-folder').disabled = false; }
  });
  $('#compact').addEventListener('click', async () => {
    try { await api(`api/sessions/${current.id}/compact`, { method: 'POST', body: '{}' }); await loadEvents(); }
    catch (error) { report(error); }
  });
  /** Where a server he started can be opened. Only on this computer, and never Pip himself. */
  function addressIn({ output }) {
    for (const [found] of output.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?[^\s"'<>)]*/g)) {
      const link = found.replace(/\/\/(0\.0\.0\.0|\[::1?\])/, '//localhost'); if (!URL.canParse(link)) continue;
      const { hostname, port } = new URL(link); if (['localhost', '127.0.0.1'].includes(hostname) && port !== location.port) return link;
    }
  }
  let workThere = false, workTab = 'console', workPicked = false, shownWork = null, shownRun = 0, loadedWork = '', shownConsole = '', lookingAtWork = false, pageNow = null;
  /** The commands of this chat, as a terminal would show them. */
  function consoleEntries() {
    const entries = current.events.filter(e => e.type === 'tool' && e.data.tool === 'run_command').slice(-30).map(({ data }) => {
      const id = /^Background command (\d+) /.exec(data.result)?.[1], running = id && commands.find(command => command.id === Number(id) && commandText(command.argv) === commandText(data.args.argv));
      return { title: commandText(data.args.argv), state: running ? running.status || 'Running' : '', output: running ? running.output : data.result };
    });
    const request = busy && allowedRequest(current);
    if (request && request.data.kind === 'command') entries.push({ title: commandText(request.data.args.argv), state: 'Running', output: live.output || '', now: true });
    return entries;
  }
  /** What he is building: a server he left running, or the newest of a page he wrote and images or videos he made. */
  function previewNow() {
    const server = commands.findLast(command => command.status === null && addressIn(command));
    // A plain server does not refresh the page by itself, so this does after each edit.
    if (server) { const url = addressIn(server); return { key: url, url, name: url, version: [...writes(current).values()].flat().length }; }
    const made = current.events.findLast(e => e.type === 'tool' && e.data.made);
    if (made && !(pageNow?.event > made.id)) return { key: `made ${made.id}`, made, name: made.data.made.join(', '), version: 0 };
    return pageNow && { key: pageNow.url, url: pageNow.url, name: pageNow.path, version: pageNow.version, blocked: pageNow.blocked };
  }
  function showWork(tab, picked = false) { workTab = tab; workPicked ||= picked; renderWork(); }
  function renderWork() {
    if (!current || config?.ownComputer) return;
    const entries = consoleEntries(), preview = previewNow(), news = preview && `${preview.key} ${preview.version}`, there = Boolean(preview || entries.length), run = entries.at(-1)?.now ? current.events.length : 0;
    // Once for each, or a server that is still starting would take turns with its own output.
    if (!workPicked) { if (news && news !== shownWork) workTab = 'preview'; else if (run && run !== shownRun) workTab = 'console'; }
    shownWork = news; if (run) shownRun = run; if (!preview) workTab = 'console';
    if (there !== workThere) { workThere = there; return applyView(); }
    if ($('.workspace').dataset.view === 'pip') return;
    for (const button of document.querySelectorAll('[data-work]')) { const on = button.dataset.work === workTab; button.setAttribute('aria-selected', String(on)); button.tabIndex = on ? 0 : -1; $(`#${button.dataset.work}-panel`).hidden = !on; }
    $('#preview-tab').disabled = !preview; $('#preview-tab').title = preview ? '' : 'There is no page to show yet.';
    const isPage = workTab === 'preview' && preview.url; $('#work-name').textContent = $('#work-name').title = workTab === 'preview' ? preview.name : '';
    $('#work-reload').hidden = $('#work-open').hidden = !isPage; if (isPage) $('#work-open').href = preview.url;
    if (workTab === 'console') {
      const text = JSON.stringify(entries); if (text === shownConsole) return; shownConsole = text;
      const box = $('#console-panel'), follow = atEnd(box) || !box.childElementCount;
      box.replaceChildren(...entries.map(({ title, state, output }) => { const row = element('div', 'ran'); row.append(element('strong', '', `$ ${title}`), ...(state ? [element('small', '', state)] : []), element('pre', '', output)); return row; }));
      if (follow) box.scrollTop = box.scrollHeight; return;
    }
    $('#work-blocked').hidden = !preview.blocked?.length; if (preview.blocked?.length) $('#work-blocked span').textContent = $('#work-blocked').title = `Blocked: ${preview.blocked.join(', ')}. With the internet, this page could also send out project files.`;
    $('#preview').hidden = !preview.url; $('#preview-made').hidden = Boolean(preview.url); fitPreview();
    // Only loaded once it is on show.
    if (loadedWork === news) return; loadedWork = news;
    if (preview.url) { $('#preview').src = preview.url; $('#preview-made').replaceChildren(); } else { $('#preview').removeAttribute('src'); $('#preview-made').replaceChildren(...preview.made.data.made.map((path, item) => madeMedia(preview.made, path, item))); }
  }
  /** Shown as it would be on a 1,280 pixel wide screen, made smaller to fit. */
  function fitPreview() {
    const { clientWidth: width, clientHeight: height } = $('#preview-box'), scale = Math.min(1, width / 1280); if (!width) return;
    Object.assign($('#preview').style, { width: `${width / scale}px`, height: `${height / scale}px`, transform: `scale(${scale})` });
  }
  new ResizeObserver(fitPreview).observe($('#preview-box'));
  async function refreshWork() {
    if (!current || !config || config.ownComputer || lookingAtWork) return;
    const { id } = current; lookingAtWork = true; let page = null;
    try { page = await api(`api/sessions/${id}/preview`); } catch {} finally { lookingAtWork = false; }
    if (current.id !== id) return refreshWork();
    pageNow = page; renderWork();
  }
  for (const button of document.querySelectorAll('[data-work]')) {
    button.addEventListener('click', () => showWork(button.dataset.work, true));
    button.addEventListener('keydown', event => { if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return; const other = [...document.querySelectorAll('[data-work]')].find(one => one !== button); if (!other.disabled) { other.click(); other.focus(); } });
  }
  $('#work-reload').addEventListener('click', () => { loadedWork = ''; renderWork(); });
  $('#work-internet').addEventListener('click', async () => { try { pageNow = await api(`api/sessions/${current.id}/preview`, { method: 'POST', body: '{}' }); renderWork(); } catch (error) { report(error); } });
  setInterval(() => { if (!document.hidden && (busy || live.helper || ($('.workspace').dataset.view !== 'pip' && workTab === 'preview'))) refreshWork(); }, 2000);
  const commandRows = new Map();
  function commandRow({ id, argv }) {
    const row = element('div', 'tool-call'), status = element('span'), head = element('div', 'tool-call-head', commandText(argv)), output = element('pre'), controls = element('div', 'approval-controls');
    const link = element('a', '', 'Open in browser'), button = element('button', 'send', 'Stop'); link.target = '_blank'; link.rel = 'noreferrer'; button.type = 'button';
    button.addEventListener('click', async () => {
      button.disabled = true; $('#commands-error').textContent = '';
      try { await api(`api/sessions/${current.id}/end-command`, { method: 'POST', body: JSON.stringify({ id }) }); await refreshCommands(); }
      catch (error) { button.disabled = false; $('#commands-error').textContent = error.message; }
    });
    head.append(status); controls.append(button, link); row.append(head, output, controls);
    return { row, status, output, controls, link };
  }
  function renderCommands() {
    const running = commands.filter(command => command.status === null).length;
    $('#commands').hidden = !running; $('#commands').textContent = `Running (${running})`;
    if (!commands.length) commandRows.clear();
    for (const command of commands) {
      if (!commandRows.has(command.id)) commandRows.set(command.id, commandRow(command));
      const { status, output, controls, link } = commandRows.get(command.id), follow = atEnd(output);
      status.textContent = command.status || 'Running'; controls.hidden = command.status !== null;
      const address = addressIn(command);
      link.hidden = !address; if (address) { link.href = address; link.title = address; }
      if (output.textContent !== command.output) { output.textContent = command.output; if (follow) output.scrollTop = output.scrollHeight; }
      output.hidden = !command.output;
    }
    const rows = commands.map(command => commandRows.get(command.id).row).reverse(), list = $('#commands-list');
    // Moving rows that are already in place would swallow a click on Stop.
    if (rows.length !== list.children.length || rows.some((row, index) => row !== list.children[index])) list.replaceChildren(...rows);
  }
  async function refreshCommands() {
    const id = current.id;
    try { const latest = await api(`api/sessions/${id}/commands`); if (current.id === id) { commands = latest; renderCommands(); renderWork(); } }
    catch (error) { report(error); }
  }
  $('#commands').addEventListener('click', () => { $('#commands-error').textContent = ''; renderCommands(); $('#commands-dialog').showModal(); });
  function undoButton(edit) {
    const button = element('button', 'send', 'Undo'); button.type = 'button';
    button.addEventListener('click', async () => {
      button.disabled = true; $('#changes-error').textContent = '';
      try {
        await api(`api/sessions/${current.id}/undo`, { method: 'POST', body: JSON.stringify({ event: edit.id }) });
        await loadEvents(); renderChanges();
        if (!writes(current).size) $('#changes-dialog').close();
      } catch (error) { button.disabled = false; $('#changes-error').textContent = error.message; }
    });
    return button;
  }
  function renderChanges() {
    $('#changes-error').textContent = '';
    $('#changes-list').replaceChildren(...[...writes(current)].map(([path, edits]) => {
      const file = element('details', 'tool-call'); file.open = true;
      file.append(element('summary', 'tool-call-head', edits.length > 1 ? `${path} · ${edits.length} edits` : path));
      for (const edit of edits) file.append(edit.data.diff ? diffView(edit.data.diff) : element('pre', '', 'Written before Agent Pip kept diffs.'));
      if (edits.at(-1).data.after) { const controls = element('div', 'approval-controls'); controls.append(undoButton(edits.at(-1))); file.append(controls); }
      return file;
    }));
  }
  function renderAllowed() {
    $('#allowed-list').replaceChildren(...current.allowed.map(argv => {
      const row = element('div', 'allowed-row'), button = element('button', 'send', 'Remove'); button.type = 'button';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try { await api(`api/sessions/${current.id}/disallow`, { method: 'POST', body: JSON.stringify({ argv }) }); await loadEvents(); renderAllowed(); if (!current.allowed.length) $('#allowed-dialog').close(); }
        catch (error) { button.disabled = false; $('#allowed-error').textContent = error.message; }
      });
      row.append(element('code', '', commandText(argv)), button); return row;
    }));
  }
  $('#allowed').addEventListener('click', () => { $('#allowed-error').textContent = ''; renderAllowed(); $('#allowed-dialog').showModal(); });
  $('#auto-edits').addEventListener('click', async () => {
    try { await api(`api/sessions/${current.id}/auto-edits`, { method: 'POST', body: JSON.stringify({ on: !current.autoEdits }) }); await loadEvents(); }
    catch (error) { report(error); }
  });
  $('#changes').addEventListener('click', () => { renderChanges(); $('#changes-dialog').showModal(); });
  $('#home').addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));
  $('#search').addEventListener('click', () => {
    const field = $('#session-search'); field.hidden = !field.hidden;
    if (field.hidden) { field.value = ''; refreshSessions().catch(report); } else field.focus();
  });
  $('#session-search').addEventListener('input', () => refreshSessions().catch(report));
  let layout = { stage: null, share: 0.5, focusChat: 0 };
  function focusChatWidth() {
    const widest = Math.max(230, Math.min(document.querySelector('.workspace').clientWidth * 0.5, 600));
    return Math.round(window.pipLayout.clamp(layout.focusChat || widest, 230, widest));
  }
  function applyFocusWidth() { document.body.style.setProperty('--focus-chat-w', `${focusChatWidth()}px`); applyLayout(); }
  function renderTabs(sessions) {
    const tabs = $('.rail-tabs'); if (!focusOn || !tabs) return;
    // The search box lives here in Focus view, and the rest of the page needs it, so only the buttons are redrawn.
    const strip = $('#session-search'); if (strip.parentElement !== tabs) tabs.append(strip);
    tabs.querySelectorAll('button').forEach(button => button.remove());
    strip.before(...sessions.slice(0, 6).map(session => {
      const button = element('button', `tab-button${session.id === current?.id ? ' active' : ''}`); button.type = 'button'; button.textContent = session.title; button.title = session.title;
      button.addEventListener('click', () => openSession(session.id)); return button;
    }));
    for (const [label, onClick] of [['+ New', openPicker], ['Search', () => { const field = $('#session-search'); field.hidden = !field.hidden; if (field.hidden) { field.value = ''; refreshSessions().catch(report); } else field.focus(); }], ['Home', () => scrollTo({ top: 0, behavior: 'smooth' })], ['Marketplace', () => $('#marketplace').click()], ['Settings', () => openSettings()], ['Normal view', () => setFocus(false)]]) {
      const button = element('button', 'tab-action', label); button.type = 'button'; button.addEventListener('click', onClick); strip.before(button);
    }
  }
  function setFocus(on) {
    focusOn = on;
    document.body.classList.toggle('focus', on);
    if (on && !$('.rail-tabs')) { const tabs = element('div', 'rail-tabs'); document.querySelector('.app').prepend(tabs); }
    if (!on) $('.session-rail .rail-nav').append($('#session-search'));
    document.querySelector('#focus-view').setAttribute('aria-pressed', String(on));
    localStorage.setItem('pip-focus', on ? '1' : '0');
    renderTabs(currentSessions || []); applyFocusWidth(); if (current) refreshSessions().catch(report);
  }
  let currentSessions = [];
  dragSeparator($('#split-focus'), focusChatWidth, (start, dx) => { layout.focusChat = start - dx; saveLayout(); applyFocusWidth(); });
  $('#split-focus').addEventListener('dblclick', () => { layout.focusChat = 0; saveLayout(); applyFocusWidth(); });
  $('#split-focus').addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home') return;
    event.preventDefault(); layout.focusChat = event.key === 'Home' ? 0 : focusChatWidth() + (event.key === 'ArrowLeft' ? 16 : -16); saveLayout(); applyFocusWidth();
  });
  $('#focus-view').addEventListener('click', () => setFocus(!focusOn));
  layout = { stage: null, share: 0.5, focusChat: 0 };
  try { const saved = JSON.parse(localStorage.getItem('pip-layout') || '{}'); if (Number.isFinite(saved.share)) layout.share = window.pipLayout.clamp(saved.share, 0.3, 0.7); if (Number.isFinite(saved.stage)) layout.stage = saved.stage; if (Number.isFinite(saved.focusChat)) layout.focusChat = saved.focusChat; } catch {}
  function saveLayout() { try { localStorage.setItem('pip-layout', JSON.stringify(layout)); } catch {} }
  /** How tall the picture above the chat may be, so both panes fit across and the chat keeps room to talk in. */
  /** How much taller than the picture's own height the larger pane is, once the line between them is dragged. */
  const tallest = () => document.querySelector('.workspace').dataset.view === 'both' ? Math.max(...Object.values(window.pipLayout.paneHeights(layout.share))) : 1;
  function stageBounds() {
    const ws = document.querySelector('.workspace'), css = getComputedStyle(ws), both = ws.dataset.view === 'both';
    // Width over height: the two panes together, the workshop, or one of the panes.
    const shape = both ? 3.2 : ws.dataset.view === 'pip' && !$('.room-wrap').classList.contains('webcam') ? 2.4 : 1.6;
    if (focusOn) {
      const available = ws.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - (both ? 14 : 0);
      const max = Math.max(100, Math.floor(available / shape)); return { min: 100, max, usual: max };
    }
    const fits = width => Math.floor((width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - (both ? 14 : 0)) / shape);
    const extras = ['.room-bottom', '.activity', '.conversation-head', '.composer'].reduce((sum, selector) => sum + (document.querySelector(selector)?.offsetHeight || 0), 0);
    const leaving = (chat, width) => Math.max(100, Math.min(fits(width), Math.floor((ws.clientHeight - extras - chat) / tallest())));
    // At first the picture is as wide as the chat, which keeps 220 pixels. Dragged further down, it may use the empty space at the sides.
    return { min: 100, max: leaving(100, ws.parentElement.clientWidth - $('.session-rail').offsetWidth), usual: leaving(220, ws.clientWidth) };
  }
  function applyLayout() {
    // The line that sets the height is hidden in Focus view, so there the picture fills its side.
    const ws = document.querySelector('.workspace'), bounds = stageBounds();
    const height = window.pipLayout.dragStage((focusOn ? null : layout.stage) ?? bounds.usual, 0, bounds), panes = window.pipLayout.paneHeights(layout.share);
    ws.style.setProperty('--stage-h', `${height}px`);
    ws.style.setProperty('--web-h', String(panes.web));
    ws.style.setProperty('--desk-h', String(panes.desk));
    ws.style.setProperty('--tallest', String(tallest()));
  }
  /** `size` gives the size when the drag starts. Moves count from there, so the line stays under the mouse. */
  function dragSeparator(handle, size, onMove) {
    handle.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault(); handle.focus(); try { handle.setPointerCapture(event.pointerId); } catch {} handle.classList.add('dragging');
      const start = size(), startX = event.clientX, startY = event.clientY;
      const move = next => onMove(start, next.clientX - startX, next.clientY - startY);
      const done = next => {
        handle.classList.remove('dragging');
        handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', done); handle.removeEventListener('pointercancel', done);
        try { handle.releasePointerCapture(next.pointerId); } catch {}
      };
      handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', done); handle.addEventListener('pointercancel', done);
    });
  }
  const currentStage = () => { const raw = parseFloat(getComputedStyle(document.querySelector('.workspace')).getPropertyValue('--stage-h')); return Number.isFinite(raw) && raw > 0 ? raw : stageBounds().max; };
  dragSeparator($('#split-stage'), currentStage, (start, _dx, dy) => { layout.stage = window.pipLayout.dragStage(start, dy / tallest(), stageBounds()); saveLayout(); applyLayout(); });
  dragSeparator($('#split-panes'), () => layout.share, (start, dx) => { layout.share = window.pipLayout.dragShare(start, dx, currentStage()); saveLayout(); applyLayout(); });
  $('#split-stage').addEventListener('dblclick', () => { layout.stage = null; saveLayout(); applyLayout(); });
  $('#split-panes').addEventListener('dblclick', () => { layout.share = 0.5; saveLayout(); applyLayout(); });
  $('#split-stage').addEventListener('keydown', event => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown' && event.key !== 'Home') return;
    event.preventDefault(); layout.stage = event.key === 'Home' ? null : window.pipLayout.dragStage(currentStage(), event.key === 'ArrowDown' ? 16 : -16, stageBounds()); saveLayout(); applyLayout();
  });
  $('#split-panes').addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home') return;
    event.preventDefault(); layout.share = event.key === 'Home' ? 0.5 : window.pipLayout.clamp(layout.share + (event.key === 'ArrowLeft' ? 0.02 : -0.02), 0.3, 0.7); saveLayout(); applyLayout();
  });
  addEventListener('resize', applyFocusWidth); window.pipRoom.onPicture = applyLayout;
  // A chat at its newest message stays there when a phone's keyboard opens.
  let chatHeight = 0;
  new ResizeObserver(([{ target: list }]) => { if (list.scrollHeight - list.scrollTop - chatHeight < 40) list.scrollTop = list.scrollHeight; chatHeight = list.clientHeight; }).observe($('#messages'));
  let chosenView = 'both';
  function showView(view) { chosenView = view; localStorage.setItem('pip-view', view); applyView(); }
  /** Pip has the whole picture until there is something to show beside him. */
  function applyView() {
    const own = config.ownComputer, view = own || workThere ? chosenView : 'pip';
    $('#views').hidden = !own && !workThere; if (view !== $('.workspace').dataset.view) { $('.workspace').dataset.view = view; window.pipRoom.setView(view); }
    document.querySelectorAll('[data-show]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.show === view)));
    applyLayout(); if (!own) return renderWork();
    // Loaded when first wanted, then kept, so switching back is instant. pc/nginx.conf serves it beside this page.
    if (view !== 'pip' && !$('#desktop').src) $('#desktop').src = '../desktop/';
  }
  document.querySelectorAll('[data-show]').forEach(button => button.addEventListener('click', () => showView(button.dataset.show)));
  // The desktop, or a page in the preview, can take the keyboard whenever it loads. Only a click on it should.
  addEventListener('blur', () => setTimeout(() => { if (document.activeElement?.tagName === 'IFRAME' && !document.activeElement.matches(':hover')) $('#prompt').focus(); }));
  $('#full-screen').addEventListener('click', () => $('#screen').requestFullscreen().catch(report));
  function showUpdate(update) {
    $('#update-title').textContent = `Agent Pip ${update.version} is ready`;
    $('#update-about').textContent = `${config?.ownComputer ? 'Pip’s PC has' : 'You have'} ${update.current}. ${update.prerelease ? 'This is an early prerelease.' : 'A new release is available.'} Nothing is downloaded or changed until you choose it.`;
    $('#update-notes').replaceChildren(markdownView(update.notes || 'See the release page for what changed.'));
    $('#update-how').textContent = config?.ownComputer ? 'On Pip’s PC, update the server with the Docker command in the guide. The app itself only opens the release page.' : 'Download the update, then install it as you did before. The Mac app is unsigned, so macOS may ask you to choose Open Anyway. Your chats and settings stay on this computer.';
    $('#update-link').href = update.url;
    // The downloads are for this computer, and cannot update Pip's PC.
    const suffix = config?.ownComputer ? null : /Mac/.test(navigator.platform) ? '-arm64.dmg' : /Linux/.test(navigator.platform) ? '-linux-x86_64.AppImage' : null;
    const asset = suffix && update.assets?.find(asset => asset.name.endsWith(suffix));
    $('#update-download').hidden = !asset;
    if (asset) { $('#update-download').href = asset.url; $('#update-download').textContent = `Download ${asset.name}`; }
    if (!$('#update-dialog').open) $('#update-dialog').showModal();
    $('#update-notes').scrollTop = $('#update-dialog').scrollTop = 0;
  }
  /** `asked` is when the user clicked for it, so the answer is always shown. */
  async function checkForUpdate(asked = false) {
    const button = $('#version'), say = (text, kind = '') => { $('#version-state').textContent = text; button.className = kind; };
    button.disabled = true; say('Checking…');
    try {
      const { current: now, update, unavailable } = await api('api/update'), whose = config?.ownComputer ? 'Pip’s PC has' : 'You have';
      $('#version-now').textContent = now; availableUpdate = update && { ...update, current: now };
      button.title = update ? `${whose} ${now}. See what is new in ${update.version}.` : `${whose} ${now}. Click to look for a newer version.`;
      if (unavailable) { say('Couldn’t check'); if (asked) window.pipRoom.toast('GitHub didn’t answer. Try again in a while.'); }
      else if (!update) { say('Up to date', 'current'); if (asked) window.pipRoom.toast(`${now} is the newest version.`); }
      else {
        say(`${update.version} available`, 'update');
        // Do not cover the first-run key dialog or a dialog the user is already using.
        if (asked || (updateDismissed !== update.version && !document.querySelector('dialog[open]'))) showUpdate(availableUpdate);
      }
    } catch (error) { say('Couldn’t check'); if (asked) report(error); }
    finally { button.disabled = false; }
  }
  $('#version').addEventListener('click', () => checkForUpdate(true));
  $('#update-dismiss').addEventListener('click', () => { if (availableUpdate) { updateDismissed = availableUpdate.version; try { localStorage.setItem('pip-update-dismissed', updateDismissed); } catch {} } $('#update-dialog').close(); });
  try { updateDismissed = localStorage.getItem('pip-update-dismissed'); } catch {}
  setInterval(() => checkForUpdate(), 24 * 60 * 60 * 1000);
  async function showProvider() {
    config = await api('api/config');
    if (config.settings) { settings = { ...settings, ...config.settings }; applySettings(); }
    defaultRoot = config.root; $('#choose-folder').hidden = !config.canChooseFolder; $('#change-key').hidden = !config.canSaveKey; $('#provider').disabled = false;
    $('#this-computer').setAttribute('aria-pressed', String(!config.ownComputer)); $('#pips-pc').setAttribute('aria-pressed', String(config.ownComputer));
    window.pipRoom.setModel(config.model.name); renderModelRows();
    $('#provider-status').textContent = config.configured ? config.model.name : 'Venice key needed';
    $('#footer-note').textContent = `${config.model.name} through Venice · your key is only ever sent to Venice.`;
  }
  function openKey() { $('#key-error').textContent = ''; $('#key-dialog').showModal(); }
  let models = [], forHelper = false, modelKind = 'chat', mediaNow = null, mediaModels = [];
  const mediaText = ({ model, count, shape, size, quality, length }, kind) => [model.name, kind === 'image' && `${count} image${count === 1 ? '' : 's'}`, length, shape, size, quality && `${quality} quality`].filter(Boolean).join(' · ');
  function renderModelRows() {
    const helper = config.helper.name || { same: 'The same as Pip', off: 'No helper' }[config.helper];
    $('#model-rows').replaceChildren(...[['Chat', config.model.name, () => openModels()], ['Squeak, his helper', helper, () => openModels(true)], ['Images', mediaText(config.image, 'image'), () => openModels(false, 'image')], ['Videos', mediaText(config.video, 'video'), () => openModels(false, 'video')]].map(([label, now, open]) => {
      const row = element('div', 'setting-row'), about = element('span', '', label), button = element('button', 'rail-button', 'Change…'); button.type = 'button'; button.setAttribute('aria-label', `Change: ${label}`);
      about.append(element('small', '', now)); button.addEventListener('click', open); row.append(about, button); return row;
    }));
  }
  async function saveMedia(change) {
    const kind = modelKind; $('#model-error').textContent = '';
    try { const next = await api(`api/media/${kind}`, { method: 'POST', body: JSON.stringify(change) }); if (kind === modelKind) { mediaNow = next; renderModels(); } await showProvider(); }
    catch (error) { $('#model-error').textContent = error.message; if (kind === modelKind) renderMediaOptions(); }
  }
  function renderMediaOptions() {
    const box = $('#media-options'); box.replaceChildren(); if (!mediaNow) return;
    const { choice, price } = mediaNow, { model } = choice, isImage = modelKind === 'image', focused = document.activeElement?.id, picks = element('div', 'media-picks');
    const pick = (name, label, list) => {
      if (list.length < 2) return;
      const field = element('label', '', label), select = element('select'); select.id = `media-${name}`; select.append(...list.map(value => { const option = element('option', '', value); option.value = value; return option; })); select.value = choice[name];
      select.addEventListener('change', () => saveMedia({ [name]: name === 'count' ? Number(select.value) : select.value })); field.append(select); picks.append(field);
    };
    if (isImage) pick('count', 'How many', [1, 2, 3, 4]);
    pick('length', 'Length', model.lengths); pick('shape', 'Shape', model.shapes); pick('size', 'Resolution', model.sizes); pick('quality', 'Quality', model.qualities);
    const tick = (name, label, about) => {
      const row = element('label', 'setting-row'), text = element('span', '', label), input = element('input'); input.type = 'checkbox'; input.id = `media-${name}`; input.checked = choice[name]; text.append(element('small', '', about));
      input.addEventListener('change', () => saveMedia({ [name]: input.checked })); row.append(text, input); return row;
    };
    box.append(element('strong', '', model.name), element('span', 'media-price', price === null ? 'Venice gives no price just now.' : isImage ? `About ${cents(price)} each time` : `About ${cents(price)} a video`), picks,
      ...(isImage ? [tick('ask', 'Ask before making images', config.ownComputer ? 'On his own computer he never asks.' : 'Shows you the price and the description first.'), tick('blur', 'Blur adult images', 'Venice’s own filter.')] : [...(model.sound ? [tick('sound', 'With sound', 'Usually costs more.')] : []), element('small', '', 'Pip always shows the price and asks before he makes a video.')]));
    if (focused?.startsWith('media-')) document.getElementById(focused)?.focus();
  }
  function renderMedia() {
    renderMediaOptions();
    const words = $('#model-search').value.toLowerCase().split(/\s+/), found = mediaModels.filter(model => words.every(word => `${model.name} ${model.id} ${model.private ? 'private' : 'anonymised'}`.toLowerCase().includes(word)));
    $('#model-list').replaceChildren(...found.map(model => {
      const button = element('button', 'project-option'), chosen = model.id === mediaNow?.choice.model.id, prices = Object.values(model.prices), low = Math.min(...prices), high = Math.max(...prices); button.type = 'button'; button.title = model.id; if (chosen) button.setAttribute('aria-current', 'true');
      button.append(element('strong', '', chosen ? `${model.name} · in use` : model.name), element('span', '', [model.private ? 'Private' : 'Anonymised', ...(prices.length ? [`${cents(low)}${high > low ? ` to ${cents(high)}` : ''} an image`] : []), ...(model.lengths.length ? [model.lengths.length > 1 ? `${model.lengths[0]} to ${model.lengths.at(-1)}` : model.lengths[0]] : []), ...(model.sizes.length ? [model.sizes.join(', ')] : []), ...(model.sound ? ['sound on or off'] : []), ...(model.retires ? [`ends ${new Date(model.retires).toLocaleDateString()}`] : [])].join(' · ')));
      button.addEventListener('click', () => saveMedia({ id: model.id })); return button;
    }));
    if (!found.length && mediaModels.length) $('#model-list').append(element('span', 'rail-label', 'No models found.'));
  }
  function renderModels() {
    $('#media-options').hidden = modelKind === 'chat'; if (modelKind !== 'chat') return renderMedia();
    const words = $('#model-search').value.toLowerCase().split(/\s+/);
    const offered = forHelper ? models.filter(model => !model.chatOnly) : models, inUse = forHelper ? config.helper.id || config.helper : config.model.id;
    const found = offered.filter(model => words.every(word => `${model.name} ${model.id} ${model.private ? 'private' : 'anonymised'}`.toLowerCase().includes(word)));
    $('#model-list').replaceChildren(...found.map(model => {
      const button = element('button', 'project-option'), chosen = model.id === inUse; button.type = 'button'; button.title = model.id;
      if (chosen) button.setAttribute('aria-current', 'true');
      const size = model.context >= 1e6 ? `${Math.round(model.context / 1e5) / 10}M` : `${Math.round(model.context / 1000)}k`;
      button.append(element('strong', '', chosen ? `${model.name} · in use` : model.name), element('span', '', [model.private ? model.enclave ? 'Private, secure hardware' : 'Private' : 'Anonymised', ...(model.chatOnly ? ['chat only'] : []), model.images ? 'sees images' : 'no images', `${size} context`, `$${model.price.map(price => Number(price.toFixed(2)) || price).join(' in, $')} out`, ...(model.retires ? [`ends ${new Date(model.retires).toLocaleDateString()}`] : [])].join(' · ')));
      button.addEventListener('click', async () => {
        try { await api('api/model', { method: 'POST', body: JSON.stringify({ id: model.id, helper: forHelper }) }); await showProvider(); $('#model-dialog').close(); $('#prompt').focus(); if (model.chatOnly) window.pipRoom.toast(`${model.name} can only chat. It can’t read, edit or run anything.`); }
        catch (error) { $('#model-error').textContent = error.message; }
      });
      return button;
    }));
    if (forHelper) $('#model-list').prepend(...[['same', 'Same as Pip', 'Whichever model Pip is using'], ['off', 'No helper', 'Pip does everything himself']].map(([id, name, about]) => {
      const button = element('button', 'project-option'); button.type = 'button'; if (id === inUse) button.setAttribute('aria-current', 'true');
      button.append(element('strong', '', id === inUse ? `${name} · in use` : name), element('span', '', about));
      button.addEventListener('click', async () => {
        try { await api('api/model', { method: 'POST', body: JSON.stringify({ id, helper: true }) }); await showProvider(); $('#model-dialog').close(); }
        catch (error) { $('#model-error').textContent = error.message; }
      });
      return button;
    }));
    if (!found.length && models.length) $('#model-list').append(element('span', 'rail-label', 'No models found.'));
  }
  async function openModels(helper = false, kind = 'chat') {
    forHelper = helper; modelKind = kind; mediaNow = null; mediaModels = []; $('#model-kinds').hidden = helper;
    document.querySelectorAll('[data-kind]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.kind === kind)));
    $('#model-about').textContent = { chat: 'Prices are for a million tokens, roughly 750,000 words. Your choice applies to every session from your next message.', image: 'Ask Pip for an image in Build and he uses these choices, unless you ask for something else.', video: 'Ask Pip for a video in Build and he uses these choices, unless you ask for something else.' }[kind]; $('#helper-note').hidden = !helper; $('#model-title').textContent = kind === 'image' ? 'How should Pip make images?' : kind === 'video' ? 'How should Pip make videos?' : `Which model should ${helper ? 'Squeak' : 'Pip'} use?`;
    $('#model-error').textContent = ''; $('#model-search').value = ''; renderModels(); if (!$('#model-dialog').open) $('#model-dialog').showModal();
    try {
      if (kind !== 'chat') {
        const [now, list] = await Promise.all([api(`api/media/${kind}`), api(`api/media/${kind}/models`)]); if (modelKind !== kind) return;
        mediaNow = now; mediaModels = list; renderModels(); $('#model-list [aria-current]')?.scrollIntoView({ block: 'nearest' }); $('#model-dialog').scrollTop = 0; return;
      }
      models = await api('api/models'); if (modelKind !== kind) return; renderModels(); $('#model-list [aria-current]')?.scrollIntoView({ block: 'center' }); }
    catch (error) { $('#model-error').textContent = error.message; }
  }
  document.querySelectorAll('[data-kind]').forEach(button => button.addEventListener('click', () => openModels(false, button.dataset.kind)));
  $('#model-search').addEventListener('input', () => { renderModels(); $('#model-list').scrollTop = 0; });
  $('#provider').addEventListener('click', () => { if (!config.configured && config.canSaveKey) openKey(); else openModels(); });
  $('#change-key').addEventListener('click', () => { $('#model-dialog').close(); openKey(); });
  $('#key-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#key-form').querySelector('button'); button.disabled = true; $('#key-error').textContent = '';
    try {
      await api('api/key', { method: 'POST', body: JSON.stringify({ key: $('#key-input').value }) });
      $('#key-input').value = ''; $('#key-dialog').close(); await showProvider();
    } catch (error) { $('#key-error').textContent = error.message; }
    finally { button.disabled = false; }
  });
  $('#pc-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = $('#pc-form').querySelector('button'); button.disabled = true; $('#pc-error').textContent = '';
    // The app opens Pip's PC in this window once the details are right.
    try { await api('api/pc', { method: 'POST', body: JSON.stringify({ address: $('#pc-address').value, user: $('#pc-user').value, password: $('#pc-password').value }) }); }
    catch (error) { $('#pc-error').textContent = error.message; }
    finally { button.disabled = false; }
  });
  // Only the desktop app can switch. It watches for these addresses, as Pip's PC is another site and cannot call the app.
  if (navigator.userAgent.includes('Electron/')) {
    $('#where').hidden = false; if (navigator.platform.startsWith('Mac')) $('#this-computer').textContent = 'This Mac';
    $('#this-computer').addEventListener('click', () => { if (config?.ownComputer) location.href = 'agent-pip:this-computer'; });
    $('#pips-pc').addEventListener('click', () => { if (!config?.ownComputer) location.href = 'agent-pip:pc'; });
  }
  async function poll() {
    if (!(busy || live.helper) || polling) return;
    polling = true;
    const id = current.id;
    try {
      const state = await api(`api/sessions/${id}/live`);
      if (current.id !== id) return;
      const changed = state.busy !== busy || state.version !== live.version || state.helper?.id !== live.helper?.id || state.helper?.question?.id !== live.helper?.question?.id;
      live = state;
      if (changed) await loadEvents(); else renderLive();
    } catch (error) { report(error); }
    finally { polling = false; }
  }
  function applySettings() {
    document.body.classList.toggle('size-small', settings.fontSize === 'small');
    document.body.classList.toggle('size-large', settings.fontSize === 'large');
    document.body.classList.toggle('no-motion', !settings.animations);
    window.pipRoom?.setAnimations?.(settings.animations); window.pipRoom?.setDays?.(settings);
    liveParts.reasoning.part.open = settings.thinking === 'expanded';
    liveParts.tool.part.open = settings.toolCalls === 'expanded';
    $('#composer-hint').hidden = !settings.composerHints;
    rendered = '';
    if (current) renderSession(current); else renderLive();
  }
  let saveChain = Promise.resolve(), instructionTimer = 0;
  function saveSettingsPatch(patch) {
    $('#settings-status').textContent = 'Saving…'; $('#settings-error').textContent = '';
    saveChain = saveChain.then(() => api('api/settings', { method: 'POST', body: JSON.stringify(patch) })).then(saved => {
      settings = saved; applySettings(); fillSettingsValues(); renderPermRules(); renderHooks(); $('#settings-status').textContent = 'Saved';
    }).catch(error => { $('#settings-error').textContent = $('#hooks-error').textContent = error.message; fillSettingsValues(); renderPermRules(); renderHooks(); });
    return saveChain;
  }
  function fillSettingsValues() {
    for (const key of ['sendOnEnter', 'composerHints', 'animations', 'notifications', 'sound', 'compactionAuto', 'autoEdits', ...DAYS_KEPT, 'news', 'diary']) document.querySelector(`#set-${key}`).checked = Boolean(settings[key]);
    for (const key of ['thinking', 'toolCalls', 'submitScroll', 'fontSize', 'defaultMode']) document.querySelector(`#set-${key}`).value = settings[key];
    for (const id of ['#set-maxSteps', '#set-compactionBuffer', '#set-instructions']) {
      // Never overwrite a box the user is in the middle of typing into.
      if (document.activeElement !== document.querySelector(id)) document.querySelector(id).value = settings[id.slice(5)];
    }
    renderDays(); $('#settings-key').hidden = !config?.canSaveKey;
    $('#auto-edits-setting').title = config?.ownComputer ? 'On Pip’s PC he never asks, whatever this says.' : '';
  }
  function renderPermRules() {
    $('#perm-rules').replaceChildren(...settings.permissions.map((rule, index) => {
      const row = element('div', 'perm-row'), effect = element('select'), remove = element('button', 'rail-button', 'Remove');
      effect.setAttribute('aria-label', `Effect for ${rule.pattern}`);
      for (const name of ['allow', 'ask', 'deny']) { const option = element('option', '', { allow: 'Allow', ask: 'Ask', deny: 'Deny' }[name]); option.value = name; effect.append(option); }
      effect.value = rule.effect;
      effect.addEventListener('change', () => { const next = settings.permissions.map((r, i) => i === index ? { ...r, effect: effect.value } : r); saveSettingsPatch({ permissions: next }); });
      remove.type = 'button'; remove.addEventListener('click', () => saveSettingsPatch({ permissions: settings.permissions.filter((_, i) => i !== index) }));
      row.append(element('code', '', rule.pattern), effect, remove); return row;
    }));
  }
  let skills = [];
  const skillsQuery = extra => new URLSearchParams({ ...(current ? { session: current.id } : {}), ...extra });
  function renderSkillsCost() {
    const on = skills.filter(skill => skill.on), tokens = Math.round(on.reduce((sum, skill) => sum + skill.name.length + skill.description.length + 4, 0) / 4);
    $('#skills-cost').textContent = config?.model.chatOnly ? `${config.model.name} can only chat, so it can’t use skills.` : on.length ? `${on.length} on, adding about ${tokens.toLocaleString()} tokens to each message.` : 'None switched on.';
  }
  function skillRow(skill) {
    const row = element('div', 'skill-row'), head = element('label', 'setting-row'), about = element('span', '', skill.name), box = element('input'), controls = element('div', 'skill-controls');
    about.append(element('small', '', skill.problem || skill.description), element('small', 'skill-folder', skill.folder)); box.type = 'checkbox'; box.checked = skill.on; box.disabled = Boolean(skill.problem);
    head.append(about, box);
    const view = element('details'), text = element('pre'); view.append(element('summary', '', 'View'), text);
    view.addEventListener('toggle', async () => {
      if (!view.open || text.textContent) return;
      try { text.textContent = (await api(`api/skills?${skillsQuery({ path: skill.path })}`)).text; } catch (error) { text.textContent = error.message; }
    });
    const use = element('button', 'rail-button', 'Use now'); use.type = 'button'; use.hidden = !skill.on;
    use.addEventListener('click', () => { const prompt = $('#prompt'); prompt.value = `Use the ${skill.name} skill: ${prompt.value}`; $('#settings-dialog').close(); $('#marketplace-dialog').close(); prompt.focus(); prompt.setSelectionRange(prompt.value.length, prompt.value.length); });
    box.addEventListener('change', async () => {
      box.disabled = true; $('#skills-error').textContent = '';
      try { await api('api/skills', { method: 'POST', body: JSON.stringify({ path: skill.path, on: box.checked, session: current?.id }) }); skill.on = box.checked; use.hidden = !skill.on; renderSkillsCost(); }
      catch (error) { box.checked = skill.on; $('#skills-error').textContent = error.message; }
      finally { box.disabled = false; }
    });
    controls.append(view, use);
    if (skill.added) {
      const remove = element('button', 'rail-button', 'Remove'); remove.type = 'button'; controls.append(remove);
      remove.addEventListener('click', async () => {
        if (remove.textContent === 'Remove') { remove.textContent = 'Yes, remove it'; return; }
        try { await api('api/skills/remove', { method: 'POST', body: JSON.stringify({ path: skill.path }) }); await loadSkills(); } catch (error) { $('#skills-error').textContent = error.message; }
      });
    }
    row.append(head, controls); return row;
  }
  function renderSkills() {
    const words = $('#skill-search').value.toLowerCase().split(/\s+/), found = skills.filter(skill => words.every(word => `${skill.name} ${skill.description}`.toLowerCase().includes(word)));
    $('#skills-list').replaceChildren(...[['project', 'In this project'], ['personal', 'Yours, for every project']].flatMap(([where, title]) => {
      const rows = found.filter(skill => skill.where === where).map(skillRow); return rows.length ? [element('h3', '', title), ...rows] : [];
    }));
    if (!found.length) $('#skills-list').append(element('p', '', skills.length ? 'No skills match.' : 'No skills found. Put a folder with a SKILL.md in ~/.agents/skills on the computer Pip is using, or in .agents/skills in the project.'));
    renderSkillsCost();
  }
  async function loadSkills() { skills = await api(`api/skills?${skillsQuery()}`); renderSkills(); }
  const clearOffers = () => { $('#offer-list').replaceChildren(); $('#add-skill-status').textContent = ''; };
  async function openSkills() {
    $('#skills-error').textContent = ''; $('#skill-search').value = ''; $('#skill-source').value = ''; $('#add-skill').open = false; clearOffers(); $('#skill-folder').hidden = !config?.canChooseFolder;
    showTab('skills');
    try { await loadSkills(); } catch (error) { $('#skills-error').textContent = error.message; }
  }
  function offerRow(offer, source, commit) {
    const row = element('div', 'skill-row'), about = element('div', 'offer-about', offer.name), controls = element('div', 'skill-controls'), view = element('details'), add = element('button', 'send', 'Add'); add.type = 'button';
    about.append(element('small', '', offer.problem || offer.description), element('small', '', `${offer.files} file${offer.files === 1 ? '' : 's'}, ${Math.max(1, Math.round(offer.size / 1000)).toLocaleString()} kB`));
    view.append(element('summary', '', 'View'), element('pre', '', offer.text)); controls.append(view); if (!offer.problem) controls.append(add);
    add.addEventListener('click', async () => {
      add.disabled = true; add.textContent = 'Adding…'; $('#add-skill-status').textContent = '';
      try { const { name } = await api('api/skills/add', { method: 'POST', body: JSON.stringify({ source, commit, id: offer.id }) }); add.textContent = 'Added'; await loadSkills(); $('#add-skill-status').textContent = `Added ${name}. It is switched off until you turn it on below.`; }
      catch (error) { add.disabled = false; add.textContent = 'Add'; $('#add-skill-status').textContent = error.message; }
    });
    row.append(about, controls); return row;
  }
  $('#add-skill-form').addEventListener('submit', async event => {
    event.preventDefault(); clearOffers();
    const source = $('#skill-source').value.trim(); $('#skill-look').disabled = true; $('#add-skill-status').textContent = 'Looking…';
    try {
      const found = await api('api/skills/look', { method: 'POST', body: JSON.stringify({ source }) });
      $('#offer-list').replaceChildren(...found.skills.map(offer => offerRow(offer, source, found.commit)));
      $('#add-skill-status').textContent = `Found ${found.skills.length} skill${found.skills.length === 1 ? '' : 's'}. Read one before you add it.`;
    } catch (error) { $('#add-skill-status').textContent = error.message; }
    finally { $('#skill-look').disabled = false; }
  });
  $('#skill-folder').addEventListener('click', async () => {
    try { const { root } = await api('api/choose-folder', { method: 'POST', body: JSON.stringify({ for: 'skill' }) }); if (root) { $('#skill-source').value = root; $('#add-skill-form').requestSubmit(); } }
    catch (error) { $('#add-skill-status').textContent = error.message; }
  });
  const hookEvents = { 'after-tool': ['After a tool', 'Pip sees what it prints. For example: npx prettier --write "$PIP_FILE"'], 'before-tool': ['Before a tool', 'If it fails, the tool does not run. $PIP_FILE and $PIP_COMMAND say what Pip is about to change or run.'], 'session-start': ['When a session starts', 'Pip sees what it prints. For example: git status --short'], 'before-compaction': ['Before compacting', 'What it prints is added to the request for a summary.'] };
  const hookTools = { edits: 'Edits', commands: 'Commands', any: 'Any tool' }, isToolHook = event => event.endsWith('-tool');
  const options = names => Object.entries(names).map(([value, name]) => { const option = element('option', '', name); option.value = value; return option; });
  $('#hook-event').append(...options(Object.fromEntries(Object.entries(hookEvents).map(([event, [name]]) => [event, name])))); $('#hook-tools').append(...options(hookTools));
  function showHookEvent() { const event = $('#hook-event').value; $('#hook-tools-row').hidden = !isToolHook(event); $('#hook-about').textContent = hookEvents[event][1]; }
  $('#hook-event').addEventListener('change', showHookEvent); showHookEvent();
  const saveHooks = hooks => { $('#hooks-error').textContent = ''; return saveSettingsPatch({ hooks }); };
  function renderHooks() {
    const hooks = settings.hooks || [];
    $('#hooks-list').replaceChildren(...hooks.map((hook, index) => {
      const row = element('div', 'skill-row'), head = element('label', 'setting-row'), about = element('span', '', hookEvents[hook.event][0] + (isToolHook(hook.event) ? ` · ${hookTools[hook.tools]}` : '')), box = element('input'), controls = element('div', 'skill-controls'), remove = element('button', 'rail-button', 'Remove');
      box.type = 'checkbox'; box.checked = hook.on; box.setAttribute('aria-label', `On: ${hook.command}`); remove.type = 'button';
      box.addEventListener('change', () => saveHooks(hooks.map((other, at) => at === index ? { ...other, on: box.checked } : other)));
      remove.addEventListener('click', () => saveHooks(hooks.filter((_, at) => at !== index)));
      head.append(about, box); controls.append(element('code', '', hook.command), remove); row.append(head, controls); return row;
    }));
    if (!hooks.length) $('#hooks-list').append(element('p', '', 'No hooks yet.'));
  }
  function openHooks() { $('#hooks-error').textContent = ''; renderHooks(); showTab('hooks'); }
  $('#hook-form').addEventListener('submit', async event => {
    event.preventDefault();
    const command = $('#hook-command').value.trim(), moment = $('#hook-event').value; if (!command) return;
    await saveHooks([...(settings.hooks || []), { event: moment, tools: isToolHook(moment) ? $('#hook-tools').value : 'any', command, on: true }]);
    if (!$('#hooks-error').textContent) $('#hook-command').value = '';
  });
  let market = [];
  function marketRow(item) {
    const row = element('div', 'skill-row'), about = element('div', 'offer-about', item.title), maker = element('small', '', 'By '), link = element('a', '', item.by), controls = element('div', 'skill-controls'), add = element('button', 'send', item.added ? 'Added' : item.kind === 'mcp' ? 'Add and start' : 'Add');
    link.href = item.link; link.target = '_blank'; link.rel = 'noreferrer'; maker.append(link); add.type = 'button'; add.disabled = item.added;
    const state = item.line = element('small', item.failed ? 'market-state failed' : 'market-state', item.state || ''), manage = element('button', 'rail-button', 'Settings'); state.setAttribute('role', 'status'); manage.type = 'button'; manage.hidden = !item.added; manage.setAttribute('aria-label', `Settings for ${item.title}`);
    // Opens on top, so closing it comes back here.
    manage.addEventListener('click', item.kind === 'mcp' ? openMcp : openSkills);
    about.append(element('small', '', item.description), maker, ...(item.needs ? [element('small', '', `Needs: ${item.needs}`)] : []));
    const keys = [];
    if (item.kind === 'mcp') {
      about.append(element('code', '', item.command));
      if (!item.added) for (const key of item.keys) {
        const label = element('label', 'field', key.name), box = element('div'), input = element('input'); input.type = 'password'; input.autocomplete = 'off'; keys.push([key.name, input]);
        label.append(element('small', '', key.about)); box.append(input); label.append(box); about.append(label);
      }
      controls.append(element('span', 'spacer'));
    } else {
      const view = element('details'), text = element('pre'); view.append(element('summary', '', 'View'), text); controls.append(view);
      view.addEventListener('toggle', async () => {
        if (!view.open || text.textContent) return;
        text.textContent = 'Loading…';
        try { const [found] = (await api('api/skills/look', { method: 'POST', body: JSON.stringify({ source: item.source, commit: item.commit, id: item.id }) })).skills; text.textContent = found.text; about.append(element('small', '', `${found.files} file${found.files === 1 ? '' : 's'}, ${Math.max(1, Math.round(found.size / 1000)).toLocaleString()} kB`)); }
        catch (error) { text.textContent = ''; view.open = false; $('#market-status').textContent = error.message; }
      });
    }
    add.addEventListener('click', async () => {
      const label = add.textContent; add.disabled = true; add.textContent = 'Adding…'; $('#market-status').textContent = '';
      try {
        if (item.kind === 'skill') { const { name } = await api('api/skills/add', { method: 'POST', body: JSON.stringify({ source: item.source, commit: item.commit, id: item.id }) }); item.state = state.textContent = `Added ${name}, switched off. Switch it on in Settings when you want Pip to use it.`; }
        else {
          const known = await api('api/mcp', { method: 'POST', body: JSON.stringify({ action: 'add', name: item.name, command: item.command, env: keys.filter(([, input]) => input.value.trim()).map(([name, input]) => `${name}=${input.value.trim()}`).join('\n') }) });
          watchStart(item, known).catch(() => { item.state = item.line.textContent = 'Added. Settings shows whether it is running.'; });
        }
        item.added = true; add.textContent = 'Added'; manage.hidden = false;
      } catch (error) { add.disabled = false; add.textContent = label; $('#market-status').textContent = error.message; }
    });
    controls.append(manage, add); row.append(about, state, controls); return row;
  }
  /** Says how a server that was just added is getting on, until it runs or fails. */
  async function watchStart(item, known) {
    const say = (text, failed = false) => { item.state = item.line.textContent = text; item.failed = failed; item.line.classList.toggle('failed', failed); };
    for (let looks = 0;; looks++, known = await api('api/mcp')) {
      const server = known.find(({ name }) => name === item.name); if (!server) return say('');
      if (server.status === 'ready') return say(`Running, with ${server.tools.length} tool${server.tools.length === 1 ? '' : 's'}.`);
      // It may not have begun yet at the first looks.
      if (server.status !== 'starting' && (server.status !== 'stopped' || looks > 2)) return say('Added, but it isn’t running. Settings shows why.', true);
      say('Added. Starting…'); await new Promise(resolve => setTimeout(resolve, 700));
    }
  }
  let veniceOpen = false;
  /** Venice has more on the list than everyone else together, so its items fold away. */
  function veniceGroup(items, searching) {
    const group = element('details', 'market-group'), title = element('summary', '', 'Venice MCP and skills '); title.append(element('small', '', `${items.length} item${items.length === 1 ? '' : 's'}`));
    group.open = searching || veniceOpen; group.append(title, ...items.map(marketRow));
    title.addEventListener('click', () => { if (!searching) veniceOpen = !group.open; }); return group;
  }
  function renderMarket() {
    const words = $('#market-search').value.toLowerCase().split(/\s+/), found = market.filter(item => words.every(word => `${item.title} ${item.description} ${item.by}`.toLowerCase().includes(word)));
    const isVenice = item => item.by === 'Venice AI', venice = found.filter(isVenice).sort((a, b) => (b.kind === 'mcp') - (a.kind === 'mcp'));
    $('#market-list').replaceChildren(...(venice.length ? [veniceGroup(venice, words.some(Boolean))] : []), ...[['mcp', 'MCP servers'], ['skill', 'Skills']].flatMap(([kind, title]) => { const rows = found.filter(item => item.kind === kind && !isVenice(item)).map(marketRow); return rows.length ? [element('h3', '', title), ...rows] : []; }));
    if (!found.length && market.length) $('#market-list').append(element('p', '', 'Nothing matches.'));
  }
  $('#market-search').addEventListener('input', renderMarket);
  async function openMarket() {
    $('#settings-dialog').close(); if ($('#marketplace-dialog').open) return;
    market = []; $('#market-search').value = ''; renderMarket(); $('#market-status').textContent = 'Loading…'; $('#marketplace-dialog').showModal();
    try { const { online, items } = await api('api/marketplace'); market = items; renderMarket(); $('#market-status').textContent = online ? '' : 'The newest list couldn’t be reached, so this is the one that came with this version of Pip.'; }
    catch (error) { $('#market-status').textContent = error.message; }
  }
  for (const button of [$('#marketplace'), ...document.querySelectorAll('[data-market]')]) button.addEventListener('click', openMarket);
  // Something on the list may have been removed in Settings.
  $('#settings-dialog').addEventListener('close', async () => {
    if (!$('#marketplace-dialog').open) return;
    try { const { items } = await api('api/marketplace'), added = list => JSON.stringify(list.filter(item => item.added).map(item => item.title)); if (added(items) !== added(market)) { market = items; renderMarket(); } } catch {}
  });
  let servers = [], shownServers = '';
  const openServers = new Set(), serverStates = { off: 'Off', starting: 'Starting…', ready: 'Running', failed: 'Couldn’t start', stopped: 'Not running' };
  const showServers = latest => { servers = latest; renderServers(); };
  async function changeServer(body, control) {
    $('#mcp-error').textContent = ''; if (control) control.disabled = true;
    try { showServers(await api('api/mcp', { method: 'POST', body: JSON.stringify(body) })); return true; }
    catch (error) { $('#mcp-error').textContent = error.message; shownServers = ''; renderServers(); return false; }
  }
  /** Without a tool, the row for all of them. */
  function toolRow(server, tool) {
    const row = element('label', 'setting-row'), about = element('span', '', tool ? tool.name : 'All tools'), choice = element('select'), shown = ({ rule }) => config.ownComputer && rule === 'allow' ? 'ask' : rule;
    // On his own computer he never asks.
    choice.append(...options(config.ownComputer ? { ask: 'On', plan: 'On, Plan too', off: 'Off' } : { ask: 'Ask', allow: 'Allow', plan: 'Allow, Plan too', off: 'Off' })); 
    const rules = new Set((tool ? [tool] : server.tools).map(shown));
    if (rules.size > 1) { const mixed = element('option', '', 'Mixed'); mixed.value = ''; mixed.disabled = true; choice.prepend(mixed); }
    choice.value = rules.size > 1 ? '' : [...rules][0];
    choice.addEventListener('change', () => changeServer({ action: 'tool', name: server.name, tool: tool?.name, rule: choice.value }, choice));
    if (tool) about.append(element('small', '', tool.description)); row.append(about, choice); return row;
  }
  function serverRow(server) {
    const row = element('div', 'skill-row'), head = element('label', 'setting-row'), about = element('span', '', `${server.name} · ${serverStates[server.status]}`), box = element('input'), controls = element('div', 'skill-controls'), remove = element('button', 'rail-button', 'Remove');
    about.append(element('small', 'skill-folder', server.command)); if (server.env.length) about.append(element('small', '', `Keys: ${server.env.join(', ')}`));
    box.type = 'checkbox'; box.checked = server.on; box.addEventListener('change', () => changeServer({ action: 'set', name: server.name, on: box.checked }, box)); head.append(about, box);
    if (server.tools.length) {
      const tools = element('details'), off = server.tools.filter(tool => tool.rule === 'off').length; tools.open = openServers.has(server.name);
      tools.addEventListener('toggle', () => openServers[tools.open ? 'add' : 'delete'](server.name));
      tools.append(element('summary', '', `${server.tools.length} tool${server.tools.length === 1 ? '' : 's'}${off ? `, ${off} off` : ''}`), ...(server.tools.length > 1 ? [toolRow(server)] : []), ...server.tools.map(tool => toolRow(server, tool))); controls.append(tools);
    } else controls.append(element('span', 'spacer', server.status === 'ready' ? 'It offers no tools.' : ''));
    if (server.status === 'failed') { const again = element('button', 'rail-button', 'Try again'); again.type = 'button'; again.addEventListener('click', () => changeServer({ action: 'start', name: server.name }, again)); controls.append(again); }
    remove.type = 'button'; remove.addEventListener('click', () => { if (remove.textContent === 'Remove') remove.textContent = 'Yes, remove it'; else changeServer({ action: 'remove', name: server.name }, remove); });
    controls.append(remove); row.append(head, ...(server.error ? [element('pre', 'mcp-error', server.error)] : []), controls); return row;
  }
  function renderServers() {
    // Redrawing when nothing changed would close a list someone is choosing from.
    const state = JSON.stringify(servers); if (state === shownServers) return; shownServers = state;
    const tools = servers.flatMap(server => server.tools).filter(tool => tool.rule !== 'off'), tokens = Math.round(tools.reduce((sum, tool) => sum + tool.size, 0) / 4);
    $('#mcp-cost').textContent = config?.model.chatOnly ? `${config.model.name} can only chat, so it can’t use tools.` : tools.length ? `${tools.length} tool${tools.length === 1 ? '' : 's'} ready, adding about ${tokens.toLocaleString()} tokens to each message in Build. Switch off any you don’t need.` : '';
    $('#mcp-list').replaceChildren(...servers.map(serverRow)); if (!servers.length) $('#mcp-list').append(element('p', '', 'No servers yet.'));
  }
  const isServerJson = () => /^\s*(\{|"[^"]*"\s*:)/.test($('#mcp-command').value), showServerFields = () => { $('#mcp-more').hidden = isServerJson(); $('#mcp-name').required = !isServerJson(); };
  $('#mcp-command').addEventListener('input', showServerFields);
  async function openMcp() {
    $('#mcp-form').reset(); showServerFields(); $('#add-mcp').open = false; openServers.clear(); shownServers = '';
    $('#mcp-asks').textContent = config?.ownComputer ? 'On his own computer he uses them without asking.' : 'Pip asks before using a tool until you set it to Allow.'; $('#mcp-asks').textContent += ' In Plan he only has tools you set to work there too.';
    showTab('mcp'); await changeServer({ action: 'start' });
  }
  $('#mcp-form').addEventListener('submit', async event => {
    event.preventDefault(); const button = $('#mcp-form').querySelector('button'); button.disabled = true;
    if (await changeServer({ action: 'add', name: $('#mcp-name').value, command: $('#mcp-command').value, env: $('#mcp-env').value })) { $('#mcp-form').reset(); showServerFields(); $('#add-mcp').open = false; }
    button.disabled = false;
  });
  setInterval(() => { if (showsTab('mcp') && servers.some(server => server.status === 'starting')) api('api/mcp').then(showServers).catch(() => {}); }, 700);
  $('#skill-search').addEventListener('input', renderSkills);
  const openPreferences = tab => { fillSettingsValues(); renderPermRules(); showTab(tab); };
  const openers = { pip: () => openPreferences('pip'), chat: () => openPreferences('chat'), models: () => { fillSettingsValues(); renderModelRows(); showTab('models'); }, skills: openSkills, mcp: openMcp, hooks: openHooks, budget: openBudget, things: () => openThings(), days: () => openPreferences('days') };
  /** Opens at the tab that was last used. */
  const openSettings = (tab = $('#settings-dialog [role=tab][aria-selected=true]').dataset.tab) => openers[tab]();
  $('#settings').addEventListener('click', () => openSettings());
  const tabButtons = [...document.querySelectorAll('#settings-dialog [role=tab]')];
  tabButtons.forEach((button, index) => {
    button.addEventListener('click', () => openSettings(button.dataset.tab));
    button.addEventListener('keydown', event => {
      const to = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabButtons.length - 1 }[event.key]; if (to === undefined) return;
      event.preventDefault(); const next = tabButtons.at(to % tabButtons.length); next.focus(); next.click();
    });
  });
  addEventListener('keydown', event => { if ((event.metaKey || event.ctrlKey) && event.key === ',') { event.preventDefault(); openSettings(); } });
  for (const key of ['sendOnEnter', 'composerHints', 'animations', 'notifications', 'sound', 'compactionAuto', 'autoEdits', ...DAYS_KEPT, 'news', 'diary']) {
    document.querySelector(`#set-${key}`).addEventListener('change', async () => {
      const field = document.querySelector(`#set-${key}`);
      if (key === 'notifications' && field.checked && !isApp && 'Notification' in window && Notification.permission === 'default') {
        try { await Notification.requestPermission(); } catch {}
      }
      saveSettingsPatch({ [key]: field.checked, ...(DAYS_KEPT.includes(key) ? { daysAsked: true } : {}) }).then(() => { if (key === 'sound' && field.checked) chime(); });
    });
  }
  for (const key of ['thinking', 'toolCalls', 'submitScroll', 'fontSize', 'defaultMode']) {
    document.querySelector(`#set-${key}`).addEventListener('change', event => saveSettingsPatch({ [key]: event.target.value }));
  }
  $('#set-maxSteps').addEventListener('change', () => saveSettingsPatch({ maxSteps: Number($('#set-maxSteps').value) }));
  $('#set-compactionBuffer').addEventListener('change', () => saveSettingsPatch({ compactionBuffer: Number($('#set-compactionBuffer').value) }));
  $('#set-instructions').addEventListener('input', () => {
    clearTimeout(instructionTimer); const text = $('#set-instructions').value;
    instructionTimer = setTimeout(() => saveSettingsPatch({ instructions: text }), 500);
  });
  $('#set-instructions').addEventListener('blur', () => { if ($('#set-instructions').value !== settings.instructions) saveSettingsPatch({ instructions: $('#set-instructions').value }); });
  $('#perm-form').addEventListener('submit', event => {
    event.preventDefault();
    const pattern = $('#perm-pattern').value.trim(), effect = $('#perm-effect').value;
    if (!pattern) return;
    if (settings.permissions.length >= 100) { $('#settings-error').textContent = 'That is 100 rules, the most there is room for.'; return; }
    $('#perm-pattern').value = ''; saveSettingsPatch({ permissions: [...settings.permissions, { pattern, effect }] });
  });
  $('#settings-reset').addEventListener('click', () => saveSettingsPatch(structuredClone(FACTORY_SETTINGS)).then(() => window.pipRoom.toast('Settings reset to defaults.')));
  $('#settings-key').addEventListener('click', openKey);

  addEventListener('hashchange', () => openSession(location.hash.slice(1)));
  setInterval(poll, 150);
  setInterval(refreshStates, 1500);
  setInterval(() => { if (current && (busy || live.helper || commands.some(command => command.status === null))) refreshCommands(); }, 2000);
  (async () => {
    try {
      await showProvider();
      setMode(settings.defaultMode);
      chosenView = localStorage.getItem('pip-view') || (innerWidth > 650 ? 'both' : 'pip'); $(config.ownComputer ? '#desktop' : '#work').hidden = false; if (!config.ownComputer) $('#show-screen').textContent = 'His work'; applyView();
      if (config.ownComputer) { $('#focus-view').hidden = false; if (localStorage.getItem('pip-focus') === '1') setFocus(true); }
      if (location.search === '?pc') { history.replaceState(null, '', location.pathname + location.hash); $('#pc-dialog').showModal(); }
      else if (!config.configured) { if (config.canSaveKey) openKey(); else window.pipRoom.toast('Set VENICE_API_KEY where you start Agent Pip.'); }
      refreshRoom();
      void checkForUpdate();
      const sessions = await api('api/sessions'); renderSessions(sessions);
      const wanted = sessions.find(session => session.id === location.hash.slice(1)) || sessions[0];
      if (wanted) await openSession(wanted.id);
    } catch (error) { report(error); }
  })();
})();
