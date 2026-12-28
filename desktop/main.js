import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, Menu, Notification, safeStorage, shell } from 'electron';
import { createServer } from '../src/server.ts';
import { dataDirectory } from '../src/store.ts';
import { checkKey } from '../src/venice.ts';

const data = dataDirectory(), keyFile = join(data, 'venice-key.enc');
let pip, window, leaving = false;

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
// Apps opened from the Dock get a bare PATH, so npm, git and friends would not be found.
function usePathFromShell() {
  if (process.platform !== 'darwin') return;
  const child = execFile(process.env.SHELL || '/bin/sh', ['-ilc', 'printf "<pip>%s</pip>" "$PATH"'], { timeout: 5000 }, (_error, stdout) => {
    const path = /<pip>(.+)<\/pip>/.exec(stdout)?.[1];
    if (path) process.env.PATH = path;
  });
  child.stdin.end();
}
async function chooseFolder() {
  const { canceled, filePaths } = await dialog.showOpenDialog(window, { message: 'Choose a project for Pip', properties: ['openDirectory', 'createDirectory'] });
  return canceled ? null : filePaths[0];
}
const openOutside = url => { if (/^https?:/.test(url)) void shell.openExternal(url); };

const headlines = { write: 'Pip wants to edit a file', command: 'Pip wants to run a command', page: 'Pip wants to open a web page', finished: 'Pip has finished', paused: 'Pip has paused', failed: 'Pip hit a problem' };
const notices = new Map();
function clearNotices() { for (const notice of notices.values()) notice.close(); notices.clear(); }
function showWindow(sessionId) {
  if (!window) return openWindow(sessionId);
  if (window.isMinimized()) window.restore();
  window.show(); window.focus();
  const address = `http://127.0.0.1:${pip.port}/#${sessionId}`;
  // Loading the address it already has would reload the page and lose a half-typed message.
  if (sessionId && window.webContents.getURL() !== address) void window.loadURL(address);
}
function notify({ sessionId, title, kind }) {
  if (window?.isFocused()) return;
  notices.get(sessionId)?.close();
  const notice = new Notification({ title: headlines[kind], body: title });
  notice.on('click', () => { showWindow(sessionId); app.focus({ steal: true }); });
  notice.on('failed', (_event, error) => { console.error('Notification refused:', error); app.dock?.bounce(); });
  notices.set(sessionId, notice); notice.show();
}

function openWindow(sessionId = '') {
  const home = `http://127.0.0.1:${pip.port}`;
  window = new BrowserWindow({ width: 1120, height: 900, minWidth: 680, minHeight: 640, backgroundColor: '#181923', title: 'Agent Pip' });
  window.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (event, url) => { if (new URL(url).origin !== home) { event.preventDefault(); openOutside(url); } });
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  window.on('focus', clearNotices);
  window.on('closed', () => { window = undefined; });
  void window.loadURL(`${home}/#${sessionId}`);
}

app.setPath('userData', join(data, 'desktop'));
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (pip) showWindow(); });
  app.on('activate', () => { if (pip && !window) openWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', event => {
    if (leaving || !pip) return;
    event.preventDefault(); leaving = true;
    // Give a stubborn command the half second it takes to be ended by force.
    pip.engine.stopAll().then(stopped => setTimeout(() => app.quit(), stopped ? 700 : 0), () => app.quit());
  });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []), { role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
    usePathFromShell(); await loadKey();
    pip = await createServer({ port: 0, root: null, chooseFolder, saveKey });
    pip.engine.onNews = notify;
    openWindow();
  }).catch(error => { dialog.showErrorBox('Agent Pip could not start', error.message); app.exit(1); });
}
