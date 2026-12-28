import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, BrowserWindow, dialog, Menu, safeStorage, shell } from 'electron';
import { createServer } from '../src/server.ts';
import { dataDirectory } from '../src/store.ts';
import { checkKey } from '../src/venice.ts';

const data = dataDirectory(), keyFile = join(data, 'venice-key.enc');
let pip, window, leaving = false;

async function loadKey() {
  const encrypted = await readFile(keyFile).catch(() => null);
  if (!encrypted) return;
  try { process.env.VENICE_API_KEY = (await safeStorage.decryptStringAsync(encrypted)).result; }
  catch (error) { console.error('The saved Venice key could not be unlocked:', error.message); }
}
async function saveKey(key) {
  await checkKey(key);
  if (!await safeStorage.isAsyncEncryptionAvailable()) throw new Error('This computer’s keychain is not available, so the key was not saved.');
  const encrypted = await safeStorage.encryptStringAsync(key);
  await mkdir(data, { recursive: true, mode: 0o700 });
  await writeFile(keyFile, encrypted, { mode: 0o600 });
  process.env.VENICE_API_KEY = key;
}
// Apps opened from the Dock get a bare PATH, so npm, git and friends would not be found.
function usePathFromShell() {
  if (process.platform === 'win32') return;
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

function openWindow() {
  const home = `http://127.0.0.1:${pip.port}`;
  window = new BrowserWindow({ width: 1120, height: 900, minWidth: 680, minHeight: 640, backgroundColor: '#181923', title: 'Agent Pip' });
  window.webContents.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  window.webContents.on('will-navigate', (event, url) => { if (new URL(url).origin !== home) { event.preventDefault(); openOutside(url); } });
  window.webContents.session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  window.on('closed', () => { window = undefined; });
  void window.loadURL(home);
}

app.setPath('userData', join(data, 'desktop'));
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window) { if (window.isMinimized()) window.restore(); window.focus(); } else if (pip) openWindow(); });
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
    openWindow();
  }).catch(error => { dialog.showErrorBox('Agent Pip could not start', error.message); app.exit(1); });
}
