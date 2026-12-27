(() => {
  const $ = selector => document.querySelector(selector);
  let current = null, lastEvent = 0, busy = false;
  const pending = new Set();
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
      button.append(element('strong', '', session.title), element('span', '', new Date(session.updatedAt).toLocaleDateString()));
      button.addEventListener('click', () => openSession(session.id)); list.append(button);
    }
    if (!sessions.length) list.append(element('span', 'rail-label', 'No workshops found.'));
  }
  async function refreshSessions(query = '') { renderSessions(await api(`/api/sessions?query=${encodeURIComponent(query)}`)); }
  function messageView(message) {
    const article = element('article', `message ${message.role === 'user' ? 'user' : ''}`);
    const meta = element('div', 'message-meta');
    meta.append(element('strong', '', message.role === 'user' ? 'You' : message.role === 'tool' ? 'Workshop' : 'Pip'));
    if (message.role === 'tool') meta.append(element('span', '', message.name || 'Tool result'));
    article.append(meta, element('p', '', message.content || (message.tool_calls?.length ? 'Using a tool…' : '')));
    if (message.tool_calls) for (const call of message.tool_calls) {
      const tool = element('div', 'tool-call');
      const head = element('div', 'tool-call-head', `${call.function.name} · reviewed before running`);
      tool.append(head, element('pre', '', call.function.arguments)); article.append(tool);
    }
    return article;
  }
  function approvalView(event) {
    const data = event.data;
    if (pending.has(data.id)) return null;
    const box = element('div', 'tool-call approval');
    box.append(element('div', 'tool-call-head', `Approve ${data.kind === 'write' ? 'file edit' : 'command'}?`));
    if (data.diff) box.append(element('pre', '', data.diff));
    else box.append(element('pre', '', Array.isArray(data.args.argv) ? data.args.argv.join(' ') : JSON.stringify(data.args)));
    const controls = element('div', 'approval-controls');
    for (const [label, allow] of [['Allow', true], ['Deny', false]]) {
      const button = element('button', 'rail-button', label); button.type = 'button';
      button.addEventListener('click', async () => {
        button.disabled = true; pending.add(data.id);
        try { await api(`/api/approvals/${data.id}`, { method: 'POST', body: JSON.stringify({ allow }) }); pending.delete(data.id); await loadEvents(); }
        catch (error) { pending.delete(data.id); button.disabled = false; window.pipRoom.toast(error.message); }
      });
      controls.append(button);
    }
    box.append(controls); return box;
  }
  function renderSession(session) {
    current = session;
    const views = session.messages.filter(m => m.content || m.tool_calls).map(messageView);
    const resolved = new Set(session.events.filter(e => e.type === 'approval').map(e => e.data?.id));
    for (const event of session.events.filter(e => e.type === 'permission' && !resolved.has(e.data?.id))) {
      const approval = approvalView(event); if (approval) views.push(approval);
    }
    $('#messages').replaceChildren(...views);
    $('#working-label').textContent = 'In your workshop';
    $('.project-name').textContent = session.root;
    document.title = `${session.title} · Agent Pip`;
    document.querySelectorAll('.session').forEach(button => button.classList.toggle('active', button.dataset.id === session.id));
  }
  async function openSession(id) {
    try { renderSession(await api(`/api/sessions/${id}`)); lastEvent = current.events.at(-1)?.id || 0; await loadEvents(); }
    catch (error) { window.pipRoom.toast(error.message); }
  }
  async function loadEvents() {
    if (!current) return;
    try {
      const session = await api(`/api/sessions/${current.id}`);
      const fresh = session.events.filter(event => event.id > lastEvent);
      for (const event of fresh) {
        if (event.type === 'activity') window.pipRoom.setAction(event.text);
        if (event.type === 'error') window.pipRoom.toast(event.text);
        if (typeof event.id === 'number') lastEvent = Math.max(lastEvent, event.id);
      }
      renderSession(session);
      if (!pending.size) { $('#toast').textContent = ''; $('#toast').classList.remove('show'); }
      const lastUser = session.messages.findLastIndex(m => m.role === 'user');
      const lastActivity = session.events.findLast(e => e.type === 'activity');
      const lastMessageEvent = lastActivity ? session.events.findLastIndex(e => e.type === 'message') : -1;
      if (lastUser >= 0 && lastMessageEvent < lastActivity?.id && lastActivity) window.pipRoom.setAction(lastActivity.text);
      busy = session.events.at(-1)?.type !== 'done' && lastUser >= 0 && lastMessageEvent > lastUser;
      $('.send').textContent = busy ? 'Stop' : 'Send ↗';
    } catch (error) { window.pipRoom.toast(error.message); }
  }
  $('#composer').addEventListener('submit', async event => {
    event.preventDefault();
    if (!current) await createSession();
    if (busy) { await api(`/api/sessions/${current.id}/stop`, { method: 'POST', body: '{}' }); busy = false; return; }
    const text = $('#prompt').value.trim(); if (!text) return;
    $('.send').disabled = true;
    try {
      busy = true; $('.send').textContent = 'Stop';
      await api(`/api/sessions/${current.id}/prompt`, { method: 'POST', body: JSON.stringify({ text }) });
      $('#prompt').value = ''; await loadEvents(); await refreshSessions();
    } catch (error) { busy = false; window.pipRoom.toast(error.message); }
    finally { $('.send').disabled = false; }
  });
  async function createSession() {
    const session = await api('/api/sessions', { method: 'POST', body: '{}' });
    lastEvent = 0; pending.clear(); renderSession(session); await refreshSessions(); window.pipRoom.setAction('idle');
  }
  $('#new-session').addEventListener('click', () => createSession().catch(error => window.pipRoom.toast(error.message)));
  $('#home').addEventListener('click', () => scrollTo({ top: 0, behavior: 'smooth' }));
  $('#search').addEventListener('click', () => { const query = prompt('Search your workshops'); if (query !== null) refreshSessions(query).catch(error => window.pipRoom.toast(error.message)); });
  $('#reset').addEventListener('click', () => { if (busy) { window.pipRoom.toast('Pip is still working. Stop the reply first.'); return; } window.pipRoom.setAction('idle'); window.pipRoom.toast('Rest time. Your session is unchanged.'); });
  setInterval(() => { if (current && busy) loadEvents(); }, 700);
  (async () => {
    try {
      const config = await api('/api/config');
      $('#provider-status').textContent = config.configured ? config.model : 'Venice key needed';
      if (!config.configured) window.pipRoom.toast('Set VENICE_API_KEY where you start Agent Pip.');
      await refreshSessions();
      const sessions = await api('/api/sessions'); if (sessions[0]) await openSession(sessions[0].id);
    } catch (error) { window.pipRoom.toast(error.message); }
  })();
})();
