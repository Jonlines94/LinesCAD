// LinesCAD — Electron main process.
import { app, BrowserWindow, protocol, ipcMain, dialog, Menu, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.join(__dirname, 'app');

// Privileged scheme so the renderer and its module worker can fetch() the wasm and font
// with a proper origin (file:// would block module workers and fetch).
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// Software WebGL fallback (SwiftShader) for machines without a usable GPU — VMs, Remote
// Desktop, blocklisted drivers. Chromium only uses it when hardware WebGL is unavailable.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.map': 'application/json',
};

function registerAppProtocol() {
  protocol.handle('app', async (req) => {
    const url = new URL(req.url);
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(APP_DIR, rel));
    if (!file.startsWith(APP_DIR + path.sep)) return new Response('Forbidden', { status: 403 });
    try {
      // fs is asar-aware, so this works both unpacked and inside the packaged app.asar
      const data = await fs.readFile(file);
      return new Response(data, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

let win = null;
let dirty = false;
let forceClose = false;
let pendingOpenPath = null; // project path passed on the command line / via file association

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 900, minHeight: 600,
    title: 'LinesCAD',
    backgroundColor: '#1e2126',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.loadURL('app://lcad/index.html');

  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F12') { win.webContents.toggleDevTools(); e.preventDefault(); }
  });
  // Never navigate away from the app; open external links in the browser.
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) { e.preventDefault(); shell.openExternal(url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });

  win.on('close', (e) => {
    if (!dirty || forceClose) return;
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Save', "Don't Save", 'Cancel'], defaultId: 0, cancelId: 2,
      title: 'LinesCAD', message: 'Save changes to this design before closing?',
    });
    if (choice === 1) { forceClose = true; win.close(); }
    else if (choice === 0) win.webContents.send('lcad:request-save-and-close');
  });
  win.on('closed', () => { win = null; });
}

const lcadFilters = [{ name: 'LinesCAD project', extensions: ['lcad'] }];

// ---- recent files + autosave live in the per-user data folder
const userFile = (n) => path.join(app.getPath('userData'), n);
async function readJSON(n, def) { try { return JSON.parse(await fs.readFile(userFile(n), 'utf8')); } catch { return def; } }
async function writeJSON(n, v) { await fs.mkdir(app.getPath('userData'), { recursive: true }); await fs.writeFile(userFile(n), JSON.stringify(v), 'utf8'); }
async function addRecent(p) {
  const list = (await readJSON('recent.json', [])).filter((r) => r.path !== p);
  list.unshift({ path: p, time: Date.now() });
  await writeJSON('recent.json', list.slice(0, 12));
}
ipcMain.handle('lcad:recent', async () => {
  const out = [];
  for (const r of await readJSON('recent.json', [])) {
    try { const st = await fs.stat(r.path); out.push({ ...r, name: path.basename(r.path, '.lcad'), dir: path.dirname(r.path), mtime: st.mtimeMs }); } catch { /* moved or deleted */ }
  }
  return out;
});
ipcMain.handle('lcad:recent-remove', async (_e, p) => { await writeJSON('recent.json', (await readJSON('recent.json', [])).filter((r) => r.path !== p)); });
ipcMain.handle('lcad:autosave', async (_e, data) => {
  if (data == null) { await fs.rm(userFile('autosave.json'), { force: true }); return; }
  const tmp = userFile('autosave.json.tmp');
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(tmp, JSON.stringify({ ...data, time: Date.now() }), 'utf8');
  await fs.rename(tmp, userFile('autosave.json'));
});
ipcMain.handle('lcad:recovery', async () => readJSON('autosave.json', null));

ipcMain.handle('lcad:open', async (_e, filePath) => {
  let p = filePath;
  if (!p) {
    const r = await dialog.showOpenDialog(win, { title: 'Open design', filters: lcadFilters, properties: ['openFile'] });
    if (r.canceled || !r.filePaths.length) return null;
    p = r.filePaths[0];
  }
  const text = await fs.readFile(p, 'utf8');
  addRecent(p).catch(() => {});
  return { path: p, text };
});

ipcMain.handle('lcad:save', async (_e, { path: p, text, saveAs, suggestedName }) => {
  let target = p;
  if (!target || saveAs) {
    const r = await dialog.showSaveDialog(win, { title: 'Save design', defaultPath: suggestedName || 'Untitled.lcad', filters: lcadFilters });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  if (!target.toLowerCase().endsWith('.lcad')) target += '.lcad';
  const tmp = target + '.tmp';
  await fs.writeFile(tmp, text, 'utf8');
  await fs.rename(tmp, target); // atomic-ish: never leave a half-written project
  addRecent(target).catch(() => {});
  return target;
});

ipcMain.handle('lcad:export', async (_e, { suggestedName, ext, data }) => {
  const names = { stl: 'STL mesh', '3mf': '3MF (3D Manufacturing Format)', step: 'STEP (CAD exchange)', png: 'PNG image' };
  const r = await dialog.showSaveDialog(win, { title: 'Export', defaultPath: suggestedName, filters: [{ name: names[ext] || ext, extensions: [ext] }] });
  if (r.canceled || !r.filePath) return null;
  await fs.writeFile(r.filePath, Buffer.from(data));
  return r.filePath;
});

// Open an exported 3MF in the user's slicer: their chosen program, else whatever Windows
// associates with .3mf (Bambu Studio, PrusaSlicer, OrcaSlicer, Cura all register it).
ipcMain.handle('lcad:open-in-slicer', async (_e, { name, data, slicerPath }) => {
  const dir = path.join(os.tmpdir(), 'LinesCAD');
  await fs.mkdir(dir, { recursive: true });
  const safe = String(name || 'part').replace(/[^\w\- .]+/g, '_').slice(0, 80) || 'part';
  const file = path.join(dir, safe + '.3mf');
  await fs.writeFile(file, Buffer.from(data));
  if (slicerPath) {
    await fs.access(slicerPath);
    const child = spawn(slicerPath, [file], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return { file, how: 'program' };
  }
  const err = await shell.openPath(file);
  if (err) throw new Error(err);
  return { file, how: 'default' };
});
ipcMain.handle('lcad:choose-program', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose your slicer program', properties: ['openFile'], filters: process.platform === 'win32' ? [{ name: 'Programs', extensions: ['exe'] }] : [] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.on('lcad:set-dirty', (_e, v) => { dirty = !!v; });
ipcMain.on('lcad:set-title', (_e, t) => { if (win) win.setTitle(String(t)); });
ipcMain.on('lcad:close-now', () => { forceClose = true; if (win) win.close(); });
ipcMain.on('lcad:toggle-devtools', () => { if (win) win.webContents.toggleDevTools(); });
ipcMain.handle('lcad:initial-file', () => { const p = pendingOpenPath; pendingOpenPath = null; return p; });

function fileFromArgv(argv) {
  return argv.slice(1).find((a) => a.toLowerCase().endsWith('.lcad')) || null;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const f = fileFromArgv(argv);
    if (f) win.webContents.send('lcad:open-path', f);
  });
  pendingOpenPath = fileFromArgv(process.argv);
  Menu.setApplicationMenu(null);
  app.whenReady().then(() => {
    registerAppProtocol();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
