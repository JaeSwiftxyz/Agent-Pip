import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, Menu, Notification, safeStorage, shell } from 'electron';
import { createServer } from '../src/server.ts';
import { dataDirectory } from '../src/store.ts';
import { checkKey } from '../src/venice.ts';

const data = dataDirectory(), keyFile = join(data, 'venice-key.enc');
let pip, window, leaving = false;
const thisComputer = process.platform === 'darwin' ? 'This Mac' : 'This computer';

// shortcut: Windows and Linux have no keychain here, so their key is only as safe as your user account until there is one.
const plainKeyFile = join(data, 'venice-key.txt');
async function loadKey() {
  if (process.platform !== 'darwin') {
    const plain = await readFile(plainKeyFile, 'utf8').catch(() => '');
    if (plain.trim()) process.env.VENICE_API_KEY = plain.trim();
    return;
  }
  const encrypted = await readFile(keyFile).catch(() => null);
  if (!encrypted) return;
  try { process.env.VENICE_API_KEY = (await safeStorage.decryptStringAsync(encrypted)).result; }
  catch (error) { console.error('The saved Venice key could not be unlocked:', error.message); }
}
async function saveKey(key) {
  await checkKey(key);
  await mkdir(data, { recursive: true, mode: 0o700 });
  if (process.platform === 'darwin') {
    if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error('This computer’s keychain is not available, so the key was not saved.');
    await writeFile(keyFile, await safeStorage.encryptStringAsync(key), { mode: 0o600 });
  } else await writeFile(plainKeyFile, key, { mode: 0o600 });
  process.env.VENICE_API_KEY = key;
}

// Pip's PC is another computer running Agent Pip, set up with the files in pc/. The window shows its page instead of the one served here.
const pcFile = join(data, 'pc.json');
let pc = null, lastSignIn = 0;
async function loadPc() {
  const saved = await readFile(pcFile, 'utf8').catch(() => null);
  if (!saved) return;
  try {
    pc = JSON.parse(saved);
    if (process.platform === 'darwin') pc.password = (await safeStorage.decryptStringAsync(Buffer.from(pc.password, 'base64'))).result;
  } catch (error) { pc = null; console.error('The sign-in for Pip’s PC could not be unlocked:', error.message); }
}
async function keepPc(next) {
  // Like the Venice key, this is only encrypted where there is a keychain.
  const password = process.platform === 'darwin' ? (await safeStorage.encryptStringAsync(next.password)).toString('base64') : next.password;
  await mkdir(data, { recursive: true, mode: 0o700 });
  await writeFile(pcFile, JSON.stringify({ ...next, password }), { mode: 0o600 });
  pc = next; showMenu();
}
async function savePc({ address, user, password }) {
  const typed = String(address || '').trim(), link = typed.includes('://') ? typed : `https://${typed}`;
  if (!URL.canParse(link) || new URL(link).protocol !== 'https:') throw new Error('Type the address of Pip’s PC, starting with https://.');
  const { origin } = new URL(link);
  const response = await fetch(`${origin}/chat/api/config`, { headers: { Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` }, redirect: 'error', signal: AbortSignal.timeout(15_000) })
    .catch(() => { throw new Error('Nothing answered at that address. Check it, and that you are online.'); });
  if (response.status === 401) throw new Error('Pip’s PC did not accept that username and password.');
  if (!(await response.json().catch(() => null))?.ownComputer) throw new Error('Something answered at that address, but it is not Pip’s PC.');
  await keepPc({ address: origin, user, password, use: true });
  void window?.loadURL(start());
}
async function usePc(use) {
  if (!window) openWindow();
  if (use && !pc) { showMenu(); return askForPc(); }
  if (pc) await keepPc({ ...pc, use });
  void window.loadURL(start());
}
const switchTo = use => usePc(use).catch(error => dialog.showErrorBox('That could not be saved', error.message));
const home = () => `http://127.0.0.1:${pip.port}`;
const start = () => pc?.use ? `${pc.address}/chat/` : `${home()}/`;
const askForPc = () => { void window.loadURL(`${home()}/?pc`); };
function showMenu() {
  const choose = (label, use) => ({ label, type: 'radio', checked: Boolean(pc?.use) === use, click: () => switchTo(use) });
  Menu.setApplicationMenu(Menu.buildFromTemplate([...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []), { role: 'fileMenu' }, { role: 'editMenu' },
    { label: 'Pip', submenu: [choose(thisComputer, false), choose('Pip’s PC', true), { type: 'separator' }, { label: 'Sign in to Pip’s PC…', click: () => { if (!window) openWindow(); askForPc(); } }] },
    { role: 'viewMenu' }, { role: 'windowMenu' }]));
}

// Apps opened from the Dock get a bare PATH, so npm, git and friends would not be found.
function usePathFromShell() {
  if (process.platform !== 'darwin') return;
  const child = execFile(process.env.SHELL || '/bin/sh', ['-ilc', 'printf "<pip>%s</pip>" "$PATH"'], { timeout: 5000 }, (_error, stdout) => {
    const path = /<pip>(.+)<\/pip>/.exec(stdout)?.[1];
    if (path) process.env.PATH = path;
  });
  child.stdin.end();
}
async function chooseFolder(message) {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, { message, properties: ['openDirectory', 'createDirectory'] });
  return canceled ? null : filePaths[0];
}
const openOutside = url => { if (/^https?:/.test(url)) void shell.openExternal(url); };

const headlines = { write: 'Pip wants to edit a file', command: 'Pip wants to run a command', page: 'Pip wants to open a web page', mcp: 'Pip wants to use an MCP tool', image: 'Pip wants to make an image', video: 'Pip wants to make a video', finished: 'Pip has finished', paused: 'Pip has paused', failed: 'Pip hit a problem' };
const notices = new Map();
function clearNotices() { for (const notice of notices.values()) notice.close(); notices.clear(); }
function showWindow(sessionId) {
  if (!window) return openWindow(sessionId);
  if (window.isMinimized()) window.restore();
  window.show(); window.focus();
  const address = `${home()}/#${sessionId}`;
  // Loading the address it already has would reload the page and lose a half-typed message.
  if (sessionId && window.webContents.getURL() !== address) void window.loadURL(address);
}
let settingsAt = 0, notifyOn = true;
async function notify({ sessionId, title, kind }) {
  if (window?.isFocused() || !pip) return;
  if (Date.now() - settingsAt > 5000) {
    settingsAt = Date.now();
    notifyOn = await fetch(`http://127.0.0.1:${pip.port}/api/settings`).then(reply => reply.json()).then(settings => settings.notifications !== false).catch(() => true);
  }
  if (!notifyOn || window?.isFocused()) return;
  notices.get(sessionId)?.close();
  const notice = new Notification({ title: headlines[kind], body: title });
  notice.on('click', () => { showWindow(sessionId); app.focus({ steal: true }); });
  notice.on('failed', (_event, error) => { console.error('Notification refused:', error); app.dock?.bounce(); });
  notices.set(sessionId, notice); notice.show();
}

function openWindow(sessionId = '') {
  window = new BrowserWindow({ width: pc?.use ? 1400 : 1120, height: 900, minWidth: 680, minHeight: 640, backgroundColor: '#181923', title: 'Agent Pip' });
  window.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('agent-pip:')) { event.preventDefault(); return switchTo(url === 'agent-pip:pc'); }
    if (new URL(url).origin !== new URL(window.webContents.getURL()).origin) { event.preventDefault(); openOutside(url); }
  });
  window.webContents.session.setPermissionRequestHandler((_contents, permission, answer) => answer(permission === 'fullscreen'));
  window.webContents.on('did-navigate', (_event, url, status) => { if (status === 401 && pc && url.startsWith(pc.address)) askForPc(); });
  window.webContents.on('did-fail-load', async (_event, code, _reason, url, isPage) => {
    // -3 is a page being replaced by another, which is no failure.
    if (!isPage || code === -3 || !pc || !url.startsWith(pc.address)) return;
    const { response } = await dialog.showMessageBox(window, { type: 'warning', message: 'Pip’s PC is not answering', detail: 'You may be offline, or it may be restarting.', buttons: ['Try again', `Use ${thisComputer.toLowerCase().replace('mac', 'Mac')} for now`] });
    // Not saved, so the next start tries Pip's PC again.
    if (response === 1) { pc.use = false; showMenu(); }
    void window?.loadURL(start());
  });
  window.on('focus', clearNotices);
  window.on('closed', () => { window = undefined; });
  void window.loadURL(sessionId ? `${home()}/#${sessionId}` : start());
}

app.setPath('userData', join(data, 'desktop'));
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (pip) showWindow(); });
  app.on('login', (event, _contents, _details, { isProxy, host }, answer) => {
    if (!pc || isProxy || host !== new URL(pc.address).hostname) return;
    event.preventDefault();
    // Asked again straight away means it was refused; answering the same again would go round for ever.
    if (Date.now() - lastSignIn < 5000) return answer();
    lastSignIn = Date.now(); answer(pc.user, pc.password);
  });
  app.on('activate', () => { if (pip && !window) openWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', event => {
    if (leaving || !pip) return;
    event.preventDefault(); leaving = true;
    // Give a stubborn command the half second it takes to be ended by force.
    pip.engine.stopAll().then(stopped => setTimeout(() => app.quit(), stopped ? 700 : 0), () => app.quit());
  });
  app.whenReady().then(async () => {
    usePathFromShell(); await loadKey(); await loadPc(); showMenu();
    // The same port each time, as the page's layout is kept by address. Any other will do if it is taken.
    const open = port => createServer({ port, root: null, chooseFolder, saveKey, savePc });
    pip = await open(47173).catch(error => { if (error.code !== 'EADDRINUSE') throw error; return open(0); });
    pip.engine.onNews = notify;
    openWindow();
  }).catch(error => { dialog.showErrorBox('Agent Pip could not start', error.message); app.exit(1); });
}
