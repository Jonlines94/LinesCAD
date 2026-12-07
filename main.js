// LinesCAD — Electron main process.
import { app, BrowserWindow, protocol, ipcMain, dialog, Menu, shell, net, safeStorage } from 'electron';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { createWriteStream } from 'node:fs';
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
    backgroundColor: '#eef2f6',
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
  // the page never navigates away from the app; https links open in the browser after the user agrees
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://lcad/')) { e.preventDefault(); askOpenLink(url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { askOpenLink(url); return { action: 'deny' }; });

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
  openedPaths.add(path.resolve(p));
  addRecent(p).catch(() => {});
  return { path: p, text };
});

// ---- backups. Before a save overwrites a project, the old file is copied to userData/backups
// (last BACKUPS_PER_FILE per project). When an older file format is upgraded on open, the original
// is copied next to it once (only for files the user opened in this session).
const openedPaths = new Set();
const BACKUPS_PER_FILE = 10;
const backupDir = () => userFile('backups');
const backupKey = (p) => path.basename(p, path.extname(p)).replace(/[^\w .()-]+/g, '_').slice(0, 80);
async function rollingBackup(target) {
  try { await fs.access(target); } catch { return null; }
  await fs.mkdir(backupDir(), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(backupDir(), `${backupKey(target)} ${stamp}.lcad`);
  await fs.copyFile(target, dest);
  const mine = (await fs.readdir(backupDir())).filter((f) => f.startsWith(backupKey(target) + ' ') && f.endsWith('.lcad')).sort();
  for (const f of mine.slice(0, Math.max(0, mine.length - BACKUPS_PER_FILE))) await fs.rm(path.join(backupDir(), f), { force: true });
  return dest;
}
ipcMain.handle('lcad:backups', async () => {
  let files = [];
  try { files = await fs.readdir(backupDir()); } catch { return []; }
  const out = [];
  for (const f of files.filter((x) => x.endsWith('.lcad'))) { try { const st = await fs.stat(path.join(backupDir(), f)); out.push({ name: f.replace(/\.lcad$/, ''), path: path.join(backupDir(), f), mtime: st.mtimeMs, size: st.size }); } catch { /* gone */ } }
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, 100);
});
ipcMain.handle('lcad:backup-original', async (_e, p, from) => {
  const src = path.resolve(String(p || ''));
  if (!openedPaths.has(src) || !/\.lcad$/i.test(src) || !Number.isInteger(from) || from < 0 || from > 99) return null;
  const dest = src.replace(/\.lcad$/i, '') + ` (format ${from} backup).lcad`;
  try { await fs.access(dest); return dest; } catch { /* not made yet */ }
  await fs.copyFile(src, dest);
  return dest;
});

ipcMain.handle('lcad:save', async (_e, { path: p, text, saveAs, suggestedName }) => {
  let target = p;
  if (!target || saveAs) {
    const r = await dialog.showSaveDialog(win, { title: 'Save design', defaultPath: suggestedName || 'Untitled.lcad', filters: lcadFilters });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  if (!target.toLowerCase().endsWith('.lcad')) target += '.lcad';
  await rollingBackup(target).catch(() => null);
  const tmp = target + '.tmp';
  await fs.writeFile(tmp, text, 'utf8');
  await fs.rename(tmp, target); // atomic-ish: never leave a half-written project
  addRecent(target).catch(() => {});
  return target;
});

ipcMain.handle('lcad:export', async (_e, { suggestedName, ext, data }) => {
  const names = { stl: 'STL mesh', '3mf': '3MF (3D Manufacturing Format)', step: 'STEP (CAD exchange)', png: 'PNG image', csv: 'CSV spreadsheet', json: 'JSON file' };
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
// any other https link (e.g. a product datasheet a user typed in): validated, then shown to the user
// in a native dialog before the OS browser opens it
function askOpenLink(raw) {
  let u; try { u = new URL(String(raw)); } catch { return; }
  if (u.protocol !== 'https:' || u.username || u.password || String(raw).length > 2048) return;
  const w = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  const r = dialog.showMessageBoxSync(w, { type: 'question', buttons: ['Open in browser', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Open link', message: 'Open this link in your web browser?', detail: u.href });
  if (r === 0) shell.openExternal(u.href);
}
ipcMain.on('lcad:open-link', (_e, url) => askOpenLink(url));

// ---- AI design assistant (optional). The user's Anthropic API key is encrypted with the OS
// (safeStorage: DPAPI on Windows) into userData/ai-key.bin and never sent to the renderer.
// Requests go from this process to the Claude API only when the user presses Ask.
const AI_KEY_FILE = () => userFile('ai-key.bin');
const fromApp = (e) => String(e.senderFrame?.url || '').startsWith('app://lcad/');
let aiMod = null;
const ai = () => (aiMod ||= createRequire(import.meta.url)(path.join(APP_DIR, 'ai-main.cjs')));
async function readKey() {
  try { const b = await fs.readFile(AI_KEY_FILE()); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : null; } catch { return null; }
}
ipcMain.handle('lcad:ai-status', async (e) => {
  if (!fromApp(e)) return null;
  const key = await readKey();
  return { hasKey: !!key, canStore: safeStorage.isEncryptionAvailable(), hint: key ? `…${key.slice(-4)}` : null, model: 'claude-opus-5-5' };
});
ipcMain.handle('lcad:ai-set-key', async (e, key) => {
  if (!fromApp(e)) return { ok: false, error: 'Not allowed' };
  const k = String(key || '').trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,250}$/.test(k)) return { ok: false, error: 'That does not look like an Anthropic API key (it starts with sk-ant-).' };
  if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'This computer cannot encrypt the key, so it is not stored.' };
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(AI_KEY_FILE(), safeStorage.encryptString(k), { mode: 0o600 });
  return { ok: true };
});
ipcMain.handle('lcad:ai-clear-key', async (e) => { if (!fromApp(e)) return false; await fs.rm(AI_KEY_FILE(), { force: true }); return true; });
ipcMain.handle('lcad:ai-ask', async (e, req) => {
  if (!fromApp(e)) return { ok: false, error: 'Not allowed' };
  const prompt = String(req?.prompt || '').slice(0, 4000).trim();
  const summary = String(req?.summary || '').slice(0, 200000);
  const history = Array.isArray(req?.history) ? req.history.slice(-8).map((h) => ({ role: h?.role === 'assistant' ? 'assistant' : 'user', text: String(h?.text || '').slice(0, 4000) })) : [];
  if (!prompt) return { ok: false, error: 'Type what you want to change.' };
  const apiKey = await readKey();
  if (!apiKey) return { ok: false, error: 'No API key set. Add one in Settings → AI assistant.' };
  try { return await ai().askDesign({ apiKey, prompt, summary, history }); } catch (err) { return { ok: false, error: String(err?.message || err) }; }
});
ipcMain.on('lcad:open-external', (_e, url) => { if (/^https:\/\/(github\.com|raw\.githubusercontent\.com)\//.test(String(url))) shell.openExternal(String(url)); });
ipcMain.handle('lcad:initial-file', () => { const p = pendingOpenPath; pendingOpenPath = null; return p; });

// ---- updates
// The feed is a small JSON file published next to the EXE in the GitHub repo:
//   { "version": "0.6.0", "url": "https://…/LinesCAD-0.6.0-portable.exe", "sha256": "…", "size": 123, "notes": "…" }
// LCAD_UPDATE_FEED overrides it (testing / a different download host).
const UPDATE_FEED = process.env.LCAD_UPDATE_FEED || 'https://raw.githubusercontent.com/Jonlines94/LinesCAD/main/download/latest.json';
let update = null; // { info, file } once downloaded

function newerThan(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => parseInt(x, 10) || 0), pb = String(b).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0; }
  return false;
}
const portableExe = () => process.env.PORTABLE_EXECUTABLE_FILE || null;

ipcMain.handle('lcad:update-check', async () => {
  const current = app.getVersion();
  const res = await net.fetch(UPDATE_FEED + (UPDATE_FEED.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
  if (!res.ok) throw new Error(`update server answered ${res.status}`);
  const info = await res.json();
  if (!info || typeof info.version !== 'string' || typeof info.url !== 'string' || !/^https?:\/\//.test(info.url)) throw new Error('the update feed is not valid');
  return { current, version: info.version, notes: info.notes || '', available: newerThan(info.version, current), canInstall: !!portableExe(), page: info.page || null };
});

ipcMain.handle('lcad:update-download', async (e) => {
  const res0 = await net.fetch(UPDATE_FEED + (UPDATE_FEED.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
  if (!res0.ok) throw new Error(`update server answered ${res0.status}`);
  const info = await res0.json();
  if (!/^[0-9a-f]{64}$/i.test(info.sha256 || '')) throw new Error('the update feed has no checksum');
  const res = await net.fetch(info.url, { cache: 'no-store' });
  if (!res.ok || !res.body) throw new Error(`download failed (${res.status})`);
  const total = Number(info.size) || Number(res.headers.get('content-length')) || 0;
  const dir = path.join(app.getPath('temp'), 'linescad-update');
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `LinesCAD-${String(info.version).replace(/[^\w.-]/g, '')}.exe.part`);
  const hash = crypto.createHash('sha256');
  const out = createWriteStream(file);
  let got = 0, lastSent = 0;
  try {
    for await (const chunk of res.body) {
      const buf = Buffer.from(chunk);
      hash.update(buf); got += buf.length;
      if (!out.write(buf)) await new Promise((r) => out.once('drain', r));
      const now = Date.now();
      if (now - lastSent > 150) { lastSent = now; e.sender.send('lcad:update-progress', { got, total }); }
    }
  } finally { await new Promise((r) => out.end(r)); }
  e.sender.send('lcad:update-progress', { got, total: total || got });
  const sum = hash.digest('hex');
  if (sum.toLowerCase() !== info.sha256.toLowerCase()) { await fs.rm(file, { force: true }); throw new Error('the download was damaged (checksum mismatch) — try again'); }
  if (info.size && got !== Number(info.size)) { await fs.rm(file, { force: true }); throw new Error('the download is incomplete — try again'); }
  update = { info, file };
  return { ok: true, version: info.version, bytes: got };
});

// Swap the portable EXE: the running one is locked until this process and the portable launcher exit,
// so a small detached script waits for the lock, puts the new EXE in place and starts it.
ipcMain.handle('lcad:update-install', async () => {
  const exe = portableExe();
  if (!update) throw new Error('nothing downloaded yet');
  if (!exe || process.platform !== 'win32') throw new Error('automatic install only works in the portable Windows EXE');
  const dir = path.dirname(exe), base = path.basename(exe);
  // versioned name (as downloaded) → new versioned name next to it; renamed by the user → replaced in place
  const versioned = /^LinesCAD-[\d.]+-portable\.exe$/i.test(base);
  const target = versioned ? path.join(dir, `LinesCAD-${update.info.version}-portable.exe`) : exe;
  const q = (p) => '"' + p.replace(/%/g, '%%') + '"';
  const script = path.join(path.dirname(update.file), 'apply-update.cmd');
  const lines = ['@echo off', 'setlocal', 'set n=0', ':wait', 'ping -n 2 127.0.0.1 >nul', 'set /a n+=1'];
  if (versioned) {
    lines.push(`copy /Y ${q(update.file)} ${q(target)} >nul 2>&1 || goto retry`);
    lines.push(`del /F /Q ${q(exe)} >nul 2>&1`, `if exist ${q(exe)} goto retry`);
  } else {
    lines.push(`copy /Y ${q(update.file)} ${q(target)} >nul 2>&1 || goto retry`);
  }
  lines.push('goto done', ':retry', 'if %n% lss 90 goto wait', ':done', `if exist ${q(target)} start "" ${q(target)}`, `del /F /Q ${q(update.file)} >nul 2>&1`, '(goto) 2>nul & del "%~f0"');
  await fs.writeFile(script, lines.join('\r\n') + '\r\n', 'utf8');
  // check we can write next to the EXE before quitting
  const probe = path.join(dir, `.linescad-write-test-${process.pid}`);
  try { await fs.writeFile(probe, ''); await fs.rm(probe, { force: true }); } catch { throw new Error(`cannot write to ${dir} — move LinesCAD to a folder you own (e.g. Documents) or download the new version manually`); }
  spawn('cmd.exe', ['/d', '/c', script], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  forceClose = true;
  setTimeout(() => app.quit(), 100);
  return { ok: true, target };
});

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
