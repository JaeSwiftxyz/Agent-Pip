(() => {
  const $ = selector => document.querySelector(selector);
  let current = null, lastEvent = 0, busy = false, rendered = '', defaultRoot = '';
  const folderName = root => root.split('/').filter(Boolean).at(-1) || root;
  const commandText = argv => argv.map(part => /^[^\s"'\\]+$/.test(part) ? part : JSON.stringify(part)).join(' ');
  const report = error => window.pipRoom.toast(error.message);
  async function api(path, options = {}) {
    const response = await fetch(path, { ...options, headers: { 'content-type': 'application/json', ...options.headers } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function renderSessions(sessions) {
    const list = $('.session-list'); list.replaceChildren();
    for (const session of sessions) {
      const button = element('button', `session${session.id === current?.id ? ' active' : ''}`);
      button.type = 'button'; button.dataset.id = session.id;
      button.append(element('strong', '', session.title), element('span', '', `${folderName(session.root)} · ${new Date(session.updatedAt).toLocaleDateString()}`));
      button.addEventListener('click', () => openSession(session.id)); list.append(button);
    }
    if (!sessions.length) list.append(element('span', 'rail-label', 'No workshops found.'));
  }
  async function refreshSessions(query = '') { renderSessions(await api(`/api/sessions?query=${encodeURIComponent(query)}`)); }
  function diffView(diff) {
    const pre = element('pre');
    diff.split('\n').forEach((line, index) => pre.append(element('span', index < 2 ? '' : { '+': 'add', '-': 'remove' }[line[0]] || '', `${line}\n`)));
    return pre;
  }
  function callSummary(call) {
    try {
      const args = JSON.parse(call.function.arguments);
      return Array.isArray(args.argv) ? commandText(args.argv) : [args.query, args.path].filter(Boolean).join(' in ');
    } catch { return call.function.arguments; }
  }
  function messageView(message) {
    const article = element('article', `message ${message.role}`);
    const meta = element('div', 'message-meta');
    meta.append(element('strong', '', message.role === 'user' ? 'You' : message.role === 'tool' ? 'Workshop' : 'Pip'));
    if (message.role === 'tool') meta.append(element('span', '', message.name || 'Tool result'));
    article.append(meta, element('p', '', message.content || (message.tool_calls?.length ? 'Using a tool…' : '')));
    if (message.tool_calls) for (const call of message.tool_calls) {
      const tool = element('div', 'tool-call');
      tool.append(element('div', 'tool-call-head', call.function.name), element('pre', '', callSummary(call))); article.append(tool);
    }
    return article;
  }
  function approvalView(event) {
    const data = event.data;
    const box = element('div', 'tool-call approval');
    box.append(element('div', 'tool-call-head', `Approve ${data.kind === 'write' ? 'file edit' : 'command'}?`));
    box.append(data.kind === 'write' ? diffView(data.diff) : element('pre', '', commandText(data.args.argv)));
    const controls = element('div', 'approval-controls');
    for (const [label, allow] of [['Allow', true], ['Deny', false]]) {
      const button = element('button', 'rail-button', label); button.type = 'button';
      button.addEventListener('click', async () => {
        const buttons = [...controls.children]; buttons.forEach(b => { b.disabled = true; });
        try { await api(`/api/approvals/${data.id}`, { method: 'POST', body: JSON.stringify({ allow }) }); await loadEvents(); }
        catch (error) { buttons.forEach(b => { b.disabled = false; }); report(error); }
      });
      controls.append(button);
    }
    box.append(controls); return box;
  }
  function statusText(session) {
    if (!session.busy) return 'Review every edit and command';
    const last = session.events.findLast(e => ['permission', 'approval', 'tool', 'message'].includes(e.type));
    if (last?.type === 'permission') return 'Waiting for your answer';
    const request = last?.type === 'approval' && last.data.allow && session.events.find(e => e.type === 'permission' && e.data.id === last.data.id);
    if (request && request.data.kind === 'command') return `Running ${commandText(request.data.args.argv)} · ${Math.max(0, Math.round((Date.now() - Date.parse(last.createdAt)) / 1000))}s`;
    return 'Pip is working…';
  }
  const writes = session => Map.groupBy(session.events.filter(e => e.type === 'tool' && e.data.tool === 'write_file'), e => e.data.args.path);
  function renderSession(session) {
    const switched = session.id !== current?.id;
    current = session; busy = session.busy;
    $('.send').textContent = busy ? 'Stop' : 'Send ↗';
    $('#composer-hint').textContent = $('#composer-hint').title = statusText(session);
    // Rebuilding on every poll would swallow clicks on the approval buttons.
    const key = `${session.id} ${session.events.length} ${session.busy}`;
    if (key === rendered) return;
    rendered = key;
    const views = session.messages.filter(m => m.content || m.tool_calls).map(messageView);
    const resolved = new Set(session.events.filter(e => e.type === 'approval').map(e => e.data?.id));
    if (busy) views.push(...session.events.filter(e => e.type === 'permission' && !resolved.has(e.data?.id)).map(approvalView));
    const list = $('#messages'), atEnd = switched || list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.replaceChildren(...views);
    if (atEnd) list.scrollTop = list.scrollHeight;
    const files = writes(session).size;
    $('#changes').hidden = !files; $('#changes').textContent = `Changes (${files})`;
    $('.project-name').textContent = folderName(session.root); $('.project-name').title = session.root;
    document.title = `${session.title} · Agent Pip`;
    document.querySelectorAll('.session').forEach(button => button.classList.toggle('active', button.dataset.id === session.id));
  }
  async function openSession(id) {
    try {
      const session = await api(`/api/sessions/${id}`);
      lastEvent = session.events.at(-1)?.id || 0; renderSession(session);
      window.pipRoom.setAction(busy ? session.events.findLast(e => e.type === 'activity')?.text || 'tea' : 'idle');
    } catch (error) { report(error); }
  }
  async function loadEvents() {
    const id = current.id;
    try {
      const session = await api(`/api/sessions/${id}`);
      // Polls can finish out of order, or after another session was opened.
      if (current.id !== id || session.events.length < current.events.length) return;
      const fresh = session.events.filter(event => event.id > lastEvent), wasBusy = busy;
      lastEvent = session.events.at(-1)?.id || 0;
      const activity = fresh.findLast(event => event.type === 'activity'), failure = fresh.findLast(event => event.type === 'error');
      if (activity) window.pipRoom.setAction(activity.text);
      if (failure) window.pipRoom.toast(failure.text);
      renderSession(session);
      if (wasBusy && !busy) await refreshSessions();
    } catch (error) { report(error); }
  }
  $('#composer').addEventListener('submit', async event => {
    event.preventDefault();
    const text = $('#prompt').value.trim();
    if (!current) { if (text) openPicker(); return; }
    if (!busy && !text) return;
    $('.send').disabled = true;
    try {
      if (busy) await api(`/api/sessions/${current.id}/stop`, { method: 'POST', body: '{}' });
      else { await api(`/api/sessions/${current.id}/prompt`, { method: 'POST', body: JSON.stringify({ text }) }); $('#prompt').value = ''; }
      await loadEvents(); await refreshSessions();
    } catch (error) { report(error); }
    finally { $('.send').disabled = false; }
  });
  async function startSession(root) {
    $('#project-error').textContent = '';
    try {
      const session = await api('/api/sessions', { method: 'POST', body: JSON.stringify({ root }) });
      lastEvent = 0; renderSession(session); window.pipRoom.setAction('idle');
      $('#project-dialog').close(); $('#project-path').value = ''; $('#prompt').focus();
      await refreshSessions();
    } catch (error) { $('#project-error').textContent = error.message; }
  }
  async function openPicker() {
    try {
      const recent = [...new Set((await api('/api/sessions')).map(session => session.root))].slice(0, 6);
      $('#recent-projects').replaceChildren(...[...new Set([...recent, defaultRoot])].map(root => {
        const button = element('button', 'project-option'); button.type = 'button'; button.title = root;
        button.append(element('strong', '', folderName(root)), element('span', '', root));
        button.addEventListener('click', () => startSession(root)); return button;
      }));
      $('#project-error').textContent = ''; $('#project-dialog').showModal();
    } catch (error) { report(error); }
  }
  $('#new-session').addEventListener('click', openPicker);
  $('#project-form').addEventListener('submit', event => { event.preventDefault(); startSession($('#project-path').value); });
  $('#choose-folder').addEventListener('click', async () => {
    $('#choose-folder').disabled = true; $('#project-error').textContent = '';
    try { const { root } = await api('/api/choose-folder', { method: 'POST', body: '{}' }); if (root) await startSession(root); }
    catch (error) { $('#project-error').textContent = error.message; }
    finally { $('#choose-folder').disabled = false; }
  });
  $('#changes').addEventListener('click', () => {
    $('#changes-list').replaceChildren(...[...writes(current)].map(([path, edits]) => {
      const file = element('details', 'tool-call'); file.open = true;
      file.append(element('summary', 'tool-call-head', edits.length > 1 ? `${path} · ${edits.length} edits` : path));
      for (const edit of edits) file.append(edit.data.diff ? diffView(edit.data.diff) : element('pre', '', 'Written before Agent Pip kept diffs.'));
      return file;
    }));
    $('#changes-dialog').showModal();
  });
  $('#home').addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));
  $('#search').addEventListener('click', () => { const query = prompt('Search your workshops'); if (query !== null) refreshSessions(query).catch(report); });
  $('#reset').addEventListener('click', () => { if (busy) { window.pipRoom.toast('Pip is still working. Stop the reply first.'); return; } window.pipRoom.setAction('idle'); window.pipRoom.toast('Rest time. Your session is unchanged.'); });
  setInterval(() => { if (current && busy) loadEvents(); }, 700);
  (async () => {
    try {
      const config = await api('/api/config');
      defaultRoot = config.root; $('#choose-folder').hidden = !config.canChooseFolder;
      $('#provider-status').textContent = config.configured ? config.model : 'Venice key needed';
      if (!config.configured) window.pipRoom.toast('Set VENICE_API_KEY where you start Agent Pip.');
      const sessions = await api('/api/sessions'); renderSessions(sessions);
      if (sessions[0]) await openSession(sessions[0].id);
    } catch (error) { report(error); }
  })();
})();
