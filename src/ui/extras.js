// v0.2 app features, installed onto App.prototype: display bar, welcome screen + recovery,
// autosave, command palette, shortcuts, settings, parameters, appearance, import, measure,
// section/overhang inspection, on-canvas sketch dimensions, history drag-reorder, image export.
import { el, renderForm } from './forms.js';
import { icon } from './icons.js';
import { fmt } from './expr.js';
import { newId, N, arcPoints } from './sketch.js';
import { CONSTRAINT_INFO } from '../core/solver.js';
import { EXAMPLES } from './examples.js';
import { V } from '../core/build.js';
import { evaluate, isPlainNumber, resolveParams, NAME_RE, isReservedName } from '../core/expr.js';

const $ = (s) => document.querySelector(s);
const clone = (o) => JSON.parse(JSON.stringify(o));
const D2R = Math.PI / 180;
const STYLES = [['shaded-edges', 'Shaded with edges'], ['shaded', 'Shaded'], ['wireframe', 'Wireframe'], ['xray', 'X-ray']];
const SWATCHES = ['#b8c4d0', '#e8e8e8', '#3c3f44', '#d94a4a', '#e8833a', '#f2c94c', '#6fcf97', '#2f9e6e', '#56ccf2', '#2f80ed', '#7f6df2', '#d96fb6', '#d9a066', '#8d6e63', '#7fb3d5', '#9aa6b2'];

function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}
function b64FromBytes(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function dataUrlBytes(url) {
  const bin = atob(url.split(',')[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function installExtras(App, { host, VERSION }) {
  Object.assign(App.prototype, {
    // ======================================================== settings
    applySettings() {
      const s = this.settings;
      this.applyTheme();
      this.vp.setBed(s.showBed ? s.bed : null);
      this.vp.setPerspective(!!s.perspective);
      this.vp.setStyle(s.style || 'shaded-edges');
    },
    applyTheme() {
      const pref = this.settings.theme || 'light';
      const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
      if (mq && !this._themeMq) { this._themeMq = mq; mq.addEventListener?.('change', () => { if ((this.settings.theme || 'light') === 'system') this.applyTheme(); }); }
      const t = pref === 'system' ? (mq && mq.matches ? 'dark' : 'light') : pref;
      document.documentElement.dataset.theme = t;
      this.vp.setTheme(t);
    },
    saveSettings() {
      try { localStorage.setItem('lcad.settings', JSON.stringify(this.settings)); } catch { /* not persisted */ }
      this.applySettings();
    },

    async settingsDialog() {
      const s = clone(this.settings);
      const box = el('div', { class: 'form settings' });
      if (s.showWelcome == null) s.showWelcome = true;
      renderForm(box, s, [
        { k: 'theme', label: 'Theme', type: 'seg', options: [['light', 'Light'], ['dark', 'Dark'], ['system', 'Follow Windows']] },
                { k: 'bed.w', label: 'Bed width (X)', type: 'num', unit: 'mm', min: 10 },
        { k: 'bed.d', label: 'Bed depth (Y)', type: 'num', unit: 'mm', min: 10 },
        { k: 'bed.h', label: 'Max height (Z)', type: 'num', unit: 'mm', min: 10, help: 'Used for the bed outline and the “fits bed” check in the status bar. Common: 220×220×250 (Ender 3), 256×256×256 (Bambu X1/P1), 180×180×180 (A1 mini), 250×210×220 (Prusa MK4).' },
        { k: 'showBed', label: 'Show print bed', type: 'check' },
        { k: 'overhangAngle', label: 'Overhang limit', type: 'num', unit: '°', min: 1, max: 89, help: 'Faces leaning further than this from vertical are shown red by Overhangs.' },
        { k: 'perspective', label: 'Perspective camera', type: 'check' },
        { k: 'style', label: 'Visual style', type: 'select', options: STYLES },
        { k: 'filament.density', label: 'Filament density', type: 'num', unit: 'g/cm³', min: 0.5, max: 3, help: 'PLA 1.24 · PETG 1.27 · ABS 1.04 · ASA 1.07 · TPU 1.21' },
        { k: 'filament.price', label: 'Filament price per kg', type: 'num', min: 0 },
        { k: 'filament.currency', label: 'Currency symbol', type: 'text' },
        { k: 'filament.walls', label: 'Wall lines', type: 'num', int: true, min: 1, max: 10 },
        { k: 'filament.infill', label: 'Infill', type: 'num', unit: '%', min: 0, max: 100 },
        { k: 'filament.flow', label: 'Printing speed', type: 'num', unit: 'mm³/s', min: 1, max: 60, help: 'Average volumetric flow for the time estimate: ~8 for a stock bed-slinger, 15–25 for a fast CoreXY.' },
        { k: 'slicerPath', label: 'Slicer program', type: 'text', help: 'Leave empty to use the program Windows opens .3mf files with. Or paste the path to e.g. bambu-studio.exe, prusa-slicer.exe, orca-slicer.exe.' },
        { k: 'autosave', label: 'Autosave for crash recovery', type: 'check' },
        { k: 'showWelcome', label: 'Show welcome screen at startup', type: 'check' },
        { k: 'autoUpdate', label: 'Check for updates automatically', type: 'check', help: 'Looks for a newer LinesCAD at startup and every few hours; nothing is installed until you click Install & restart.' },
      ], () => {}, { numbersOnly: true });
      if (host.chooseProgram) {
        const pick = el('button', { class: 'mini', text: 'Browse for slicer…' });
        pick.addEventListener('click', async () => { const f = await host.chooseProgram(); if (f) { s.slicerPath = f; const inp = [...box.querySelectorAll('.row')].find((r) => /Slicer program/.test(r.textContent))?.querySelector('input'); if (inp) inp.value = f; } });
        box.append(el('div', { class: 'btnrow' }, pick));
      }
      const ok = await this.modal('Settings', box, [{ label: 'Cancel', value: false, cancel: true }, { label: 'Save', value: true, primary: true }]);
      if (!ok) return;
      this.settings = s;
      this.saveSettings();
      this.renderViewButtons();
      this.requestRebuild();
    },

    // ======================================================== view bar (bottom centre)
    renderViewButtons() {
      const v = $('#viewbtns');
      v.innerHTML = '';
      const cam = this.vp.cam;
      const b = (name, label, fn, on) => { const x = el('button', { title: label, class: on ? 'on' : '', html: icon(name, 18) }); x.addEventListener('click', fn); return x; };
      const fit = () => { if (this.mode === 'sketch') this.fitSketch(); else cam.fit(this.vp.meshData?.bounds); };
      v.append(
        b('home', 'Home view', () => { if (this.mode === 'sketch') { cam.animateTo({ az: -60 * D2R, el: 30 * D2R }); setTimeout(fit, 300); } else this.homeView(); }),
        b('fit', 'Fit all (F6)', fit),
      );
      if (this.mode === 'sketch') v.append(b('sketch', 'Look at sketch', () => this.lookAtSketch()));
      v.append(el('span', { class: 'sep' }));
      const st = this.vp.style;
      v.append(b(st === 'wireframe' ? 'wire' : st === 'xray' ? 'xray' : 'shade', 'Visual style', (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        this.contextMenu(r.left, r.top - 4 - 36 * STYLES.length, STYLES.map(([k, l]) => [(k === this.vp.style ? '● ' : '○ ') + l, () => { this.settings.style = k; this.saveSettings(); this.renderViewButtons(); }]));
      }));
      v.append(b(cam.perspective ? 'persp' : 'ortho', cam.perspective ? 'Perspective (click for orthographic)' : 'Orthographic (click for perspective)', () => { this.settings.perspective = !cam.perspective; this.saveSettings(); this.renderViewButtons(); }, cam.perspective));
      v.append(b('grid', 'Grid and print bed', () => { this._gridOff = !this._gridOff; this.vp.showGrid(!this._gridOff && this.mode !== 'sketch'); this.renderViewButtons(); }, !this._gridOff));
      v.append(b('camera', 'Save image (PNG)', () => this.saveImage()));
    },
    renderDisplayBar() { /* merged into renderViewButtons */ },

    // ======================================================== welcome + recovery
    async startup() {
      let rec = null;
      try { rec = await host.recovery(); } catch { /* none */ }
      if (rec && rec.doc && Array.isArray(rec.doc.features) && rec.doc.features.length) this.showWelcome(rec);
      else if (this.settings.showWelcome !== false) this.showWelcome();
    },
    hideWelcome() { $('#welcome')?.remove(); this.welcomeOpen = false; },
    showWelcome(recovery) {
      this.hideWelcome();
      this.welcomeOpen = true;
      const w = el('div', { id: 'welcome' });
      const card = el('div', { class: 'wcard' });
      w.append(card);
      w.addEventListener('pointerdown', (e) => { if (e.target === w) this.hideWelcome(); });
      $('#viewport').append(w);
      this._welcomeRecovery = recovery;
      this.renderWelcome();
    },
    async renderWelcome() {
      const card = $('#welcome .wcard'); if (!card) return;
      card.innerHTML = '';
      const rec = this._welcomeRecovery;
      card.append(el('div', { class: 'whead' }, el('div', { class: 'logo big', text: 'L' }), el('div', {}, el('h2', { text: 'LinesCAD' }), el('div', { class: 'sub', text: `Parametric CAD for 3D printing · v${VERSION}` })),
        el('div', { class: 'grow' }), Object.assign(el('button', { class: 'x', title: 'Close (Esc)', text: '×' }), { onclick: () => this.hideWelcome() })));
      if (rec) {
        const bar = el('div', { class: 'recover' }, el('span', { html: icon('warn', 18) }), el('div', { class: 'grow' }, el('b', { text: 'Unsaved work was found' }), el('div', { text: `“${rec.name || 'Untitled'}”, autosaved ${ago(rec.time)}. LinesCAD may have closed unexpectedly.` })));
        const yes = el('button', { class: 'primary', text: 'Recover' });
        yes.addEventListener('click', () => {
          this.loadDoc(rec.doc, rec.path || null);
          this.savedJSON = ''; // recovered work is unsaved
          this.updateTitle();
          this.toast('Recovered — save to keep it');
        });
        const no = el('button', { text: 'Discard' });
        no.addEventListener('click', () => { host.autosave(null); this._welcomeRecovery = null; this.renderWelcome(); });
        bar.append(no, yes);
        card.append(bar);
      }
      const left = el('div', { class: 'wcol' });
      const act = (ic, label, sub, fn) => { const b = el('button', { class: 'wact' }, el('span', { html: icon(ic, 22) }), el('div', {}, el('b', { text: label }), el('small', { text: sub }))); b.addEventListener('click', fn); return b; };
      left.append(el('h4', { text: 'Start' }),
        act('new', 'New design', 'Empty design, millimetres, Z up', () => { this.hideWelcome(); if (this.doc.features.length) this.newDoc(); }),
        act('open', 'Open…', 'A .lcad design from disk', () => this.open()),
        act('import', 'Import STEP or STL…', 'Start from another CAD file or a mesh', () => { this.hideWelcome(); this.importFile(); }));
      const recent = await host.recent().catch(() => []);
      left.append(el('h4', { text: 'Recent' }));
      const rl = el('div', { class: 'recent' });
      if (!recent.length) rl.append(el('div', { class: 'empty', text: host.browser ? 'Recent files are available in the desktop app.' : 'Designs you open or save appear here.' }));
      for (const r of recent.slice(0, 8)) {
        const b = el('button', { class: 'ritem', title: r.path }, el('span', { html: icon('file', 16) }), el('div', { class: 'grow' }, el('b', { text: r.name }), el('small', { text: r.dir })), el('small', { class: 't', text: ago(r.mtime || r.time) }));
        b.addEventListener('click', () => this.open(r.path));
        rl.append(b);
      }
      left.append(rl);
      const right = el('div', { class: 'wcol' }, el('h4', { text: 'Examples' }));
      const grid = el('div', { class: 'examples' });
      for (const ex of EXAMPLES) {
        const b = el('button', { class: 'excard' }, el('div', { class: 'exic', html: icon({ box: 'shell', vase: 'loft', coaster: 'cylinder', bracket: 'extrude' }[ex.id] || 'box', 30) }), el('b', { text: ex.name }), el('small', { text: ex.blurb }));
        b.addEventListener('click', () => this.openExample(ex));
        grid.append(b);
      }
      right.append(grid, el('div', { class: 'tips' },
        el('b', { text: 'Getting around' }),
        el('div', { text: 'Left-drag rotates · right-drag pans · wheel zooms · click the ViewCube for standard views.' }),
        el('div', { text: 'Ctrl+K searches every command. Press ? for all shortcuts.' })));
      card.append(el('div', { class: 'wbody' }, left, right));
      const cb = el('input', { type: 'checkbox', checked: this.settings.showWelcome !== false });
      cb.addEventListener('change', () => { this.settings.showWelcome = cb.checked; this.saveSettings(); });
      card.append(el('label', { class: 'wfoot' }, cb, ' Show this screen at startup'));
    },
    async openExample(ex) {
      if (this.session) this.endSession(false);
      if (!(await this.confirmDiscard())) return;
      const doc = clone(ex.doc);
      if (ex.appearance) doc.appearance = clone(ex.appearance);
      this.loadDoc(doc, null);
      this.savedJSON = JSON.stringify(this.doc); // an untouched example is not "unsaved work"
      this.filePath = null;
      this._exampleName = ex.name;
      this.updateTitle();
      this.toast(`Opened example: ${ex.name}`);
    },

    scheduleAutosave() {
      if (this.settings.autosave === false) return;
      clearTimeout(this._autosaveT);
      this._autosaveT = setTimeout(() => {
        if (!this.dirty || !this.doc.features.length) return;
        host.autosave({ doc: this.doc, path: this.filePath, name: this.docName }).catch(() => {});
      }, 2000);
    },

    // ======================================================== updates
    // Checks the published feed (main process) at startup and from Help; downloads, verifies and
    // swaps the portable EXE, then restarts into the new version.
    async checkForUpdates(manual = false) {
      if (!host.updateCheck) { if (manual) this.toast('Updates are checked by the desktop app'); return; }
      if (this._updBusy) return;
      let info;
      try { info = await host.updateCheck(); } catch (e) { if (manual) this.toast('Could not check for updates: ' + (e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'warn'); return; }
      if (!info.available) { if (manual) this.toast(`You have the latest version (${info.current})`); return; }
      if (!manual && this.settings.skipVersion === info.version) return;
      this.showUpdateBanner(info);
    },
    showUpdateBanner(info) {
      $('#update-banner')?.remove();
      const msg = el('div', { class: 'umsg' }, el('b', { text: `LinesCAD ${info.version} is available` }), el('span', { text: ` — you have ${info.current}` }));
      const notes = info.notes ? el('div', { class: 'unotes', text: info.notes }) : null;
      const bar = el('div', { class: 'ubar' }, el('i'));
      const go = el('button', { class: 'primary', text: info.canInstall ? 'Install & restart' : 'Download page' });
      const later = el('button', { text: 'Later' });
      const skip = el('button', { class: 'link', text: 'Skip this version' });
      const box = el('div', { id: 'update-banner' }, msg, ...(notes ? [notes] : []), bar, el('div', { class: 'ubtns' }, skip, el('div', { class: 'grow' }), later, go));
      document.body.append(box);
      later.addEventListener('click', () => box.remove());
      skip.addEventListener('click', () => { this.settings.skipVersion = info.version; this.saveSettings(); box.remove(); });
      go.addEventListener('click', async () => {
        if (!info.canInstall) { host.openExternal?.(info.page || 'https://github.com/Jonlines94/LinesCAD/tree/main/download'); box.remove(); return; }
        if (this.mode !== 'model' || this.session) { this.toast('Finish or cancel the current command first', 'warn'); return; }
        if (!(await this.confirmDiscard())) return;
        this._updBusy = true; go.disabled = later.disabled = skip.disabled = true;
        box.classList.add('busy'); go.textContent = 'Downloading…';
        const off = host.onUpdateProgress?.((p) => { const k = p.total ? p.got / p.total : 0; bar.firstChild.style.width = (k * 100).toFixed(1) + '%'; go.textContent = p.total ? `Downloading ${Math.round(k * 100)}%` : `Downloading ${(p.got / 1e6).toFixed(1)} MB`; });
        try {
          await host.updateDownload();
          go.textContent = 'Restarting…';
          host.autosave?.(null);
          await host.updateInstall();
        } catch (e) {
          this._updBusy = false; go.disabled = later.disabled = skip.disabled = false; box.classList.remove('busy');
          go.textContent = 'Try again';
          this.toast('Update failed: ' + String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error');
        }
        if (typeof off === 'function') off();
      });
    },
    scheduleUpdateChecks() {
      if (!host.updateCheck) return;
      const run = () => { if (this.settings.autoUpdate !== false) this.checkForUpdates(false); };
      setTimeout(run, 5000);
      setInterval(run, 6 * 3600 * 1000);
    },

    // ======================================================== menus, palette, shortcuts
    dropMenu(anchor, items) {
      const r = anchor.getBoundingClientRect();
      this.contextMenu(r.left, r.bottom + 2, items);
    },
    exportMenu(anchor) {
      const nb = this.vp.meshData?.bodies?.length || 1;
      this.dropMenu(anchor, [
        ['STL — mesh for any slicer', () => this.exportAs('stl')],
        ...(nb > 1 ? [[`STL — each of the ${nb} bodies as its own file`, async () => { for (let i = 0; i < nb; i++) await this.exportAs('stl', { body: i }); }]] : []),
        [nb > 1 ? `3MF — ${nb} bodies as separate parts` : '3MF — best for modern slicers', () => this.exportAs('3mf')],
        ['STEP — exact geometry for other CAD', () => this.exportAs('step')],
        ['PNG image of the view', () => this.saveImage()],
      ]);
    },
    helpMenu(anchor) {
      this.dropMenu(anchor, [
        ['Command search…   Ctrl+K', () => this.palette()],
        ['Keyboard shortcuts   ?', () => this.shortcuts()],
        ['Welcome screen and examples', () => this.showWelcome()],
        ['Check for updates…', () => this.checkForUpdates(true)],
        ['About LinesCAD', () => this.about()],
      ]);
    },

    commands() {
      const m = this.mode === 'model';
      const C = (label, fn, keys = '', ok = true, group = '') => ({ label, fn, keys, ok, group });
      return [
        C('New design', () => this.newDoc(), 'Ctrl+N', true, 'File'), C('Open…', () => this.open(), 'Ctrl+O', true, 'File'), C('Save', () => this.save(), 'Ctrl+S', true, 'File'), C('Save as…', () => this.save(true), 'Ctrl+Shift+S', true, 'File'),
        C('Undo', () => this.undo(), 'Ctrl+Z', true, 'Edit'), C('Redo', () => this.redo(), 'Ctrl+Y', true, 'Edit'),
        C('Sketch', () => this.startSketch(), 'S', m, 'Create'), C('Extrude', () => this.startFeature('extrude'), 'E', m, 'Create'), C('Revolve', () => this.startFeature('revolve'), '', m, 'Create'), C('Loft', () => this.startFeature('loft'), '', m, 'Create'),
        C('Box', () => this.startFeature('primitive', { shape: 'box' }), '', m, 'Create'), C('Cylinder', () => this.startFeature('primitive', { shape: 'cylinder' }), '', m, 'Create'), C('Sphere', () => this.startFeature('primitive', { shape: 'sphere' }), '', m, 'Create'),
        C('Fillet', () => this.startFeature('fillet'), 'F', m, 'Modify'), C('Chamfer', () => this.startFeature('chamfer'), '', m, 'Modify'), C('Shell', () => this.startFeature('shell'), '', m, 'Modify'),
        C('Pattern (linear / circular)', () => this.startFeature('pattern'), '', m, 'Modify'), C('Mirror', () => this.startFeature('mirror'), '', m, 'Modify'), C('Move / rotate / scale', () => this.startFeature('move'), '', m, 'Modify'),
        C('Import STEP or STL…', () => this.importFile(), '', m, 'Insert'),
        C('Hole (clearance, counterbore, countersink, insert, tapped)', () => this.startFeature('hole'), 'H', m, 'Modify'), C('Split body with a plane', () => this.startFeature('split'), '', m, 'Modify'),
        C('Sweep a profile along a path', () => this.startFeature('sweep'), '', m, 'Create'), C('Thread (modelled ISO metric)', () => this.startFeature('thread'), '', m, 'Modify'),
        C('Joint (rigid / revolute / slider) between bodies', () => this.startFeature('joint'), 'J', m, 'Assemble'), C('Check interference between bodies', () => this.checkInterference(), '', m, 'Assemble'),
        ...(this.mode === 'sketch' ? [['spline', 'Spline'], ['offset', 'Offset'], ['trim', 'Trim'], ['extend', 'Extend'], ['project', 'Project body edges']].map(([t, l]) => C(`Sketch: ${l}`, () => this.editor.setTool(t), '', true, 'Sketch'))
          .concat([['tangent', 'Tangent'], ['concentric', 'Concentric']].map(([t, l]) => C(`Constraint: ${l}`, () => this.editor.setConstraintTool(t), '', true, 'Sketch'))) : []),
        C('Lay flat on bed', () => this.startFeature('place'), '', m, 'Print'), C('Open in slicer', () => this.sendToSlicer(), '', m, 'Print'), C('Versions…', () => this.versionsDialog(), '', m, 'Manage'),
        C('Measure', () => this.startMeasure(), 'M', m, 'Inspect'), C('Section view', () => this.toggleSection(), '', m || this.mode === 'measure', 'Inspect'), C('Overhang analysis', () => this.toggleOverhang(), '', true, 'Inspect'),
        C('Parameters…', () => this.paramsDialog(), 'P', m, 'Manage'), C('Appearance / colour…', () => this.appearanceDialog(), '', m, 'Manage'),
        C('Export STL', () => this.exportAs('stl'), '', m, 'Export'), C('Export 3MF', () => this.exportAs('3mf'), '', m, 'Export'), C('Export STEP', () => this.exportAs('step'), '', m, 'Export'), C('Save image (PNG)', () => this.saveImage(), '', true, 'Export'),
        C('Home view', () => this.homeView(), '', true, 'View'), C('Fit all', () => this.vp.cam.fit(this.vp.meshData?.bounds), 'F6', true, 'View'),
        C('Top view', () => this.vp.cam.viewFrom([0, 0, 1], [0, 1, 0]), '', true, 'View'), C('Front view', () => this.vp.cam.viewFrom([0, -1, 0]), '', true, 'View'), C('Right view', () => this.vp.cam.viewFrom([1, 0, 0]), '', true, 'View'),
        C('Toggle perspective / orthographic', () => { this.settings.perspective = !this.settings.perspective; this.saveSettings(); this.renderViewButtons(); }, '', true, 'View'),
        ...STYLES.map(([k, l]) => C(`Visual style: ${l}`, () => { this.settings.style = k; this.saveSettings(); this.renderViewButtons(); }, '', true, 'View')),
        C('Settings…', () => this.settingsDialog(), '', true, 'App'), C('Keyboard shortcuts', () => this.shortcuts(), '?', true, 'App'), C('Welcome screen and examples', () => this.showWelcome(), '', true, 'App'), C('About LinesCAD', () => this.about(), '', true, 'App'), C('Check for updates', () => this.checkForUpdates(true), '', true, 'App'),
        ...EXAMPLES.map((ex) => C(`Open example: ${ex.name}`, () => this.openExample(ex), '', true, 'Examples')),
      ];
    },

    palette() {
      if ($('.palette')) return;
      const cmds = this.commands();
      const back = el('div', { class: 'modal-back palette-back' });
      const box = el('div', { class: 'palette' });
      const input = el('input', { type: 'text', placeholder: 'Type a command…  (e.g. fillet, export, top view)', spellcheck: 'false' });
      const list = el('div', { class: 'plist' });
      box.append(input, list); back.append(box);
      let shown = [], sel = 0;
      const score = (label, q) => {
        if (!q) return 1;
        const L = label.toLowerCase(); q = q.toLowerCase();
        if (L.startsWith(q)) return 100;
        const at = L.indexOf(q); if (at >= 0) return 60 - at;
        let i = 0; for (const c of L) if (c === q[i]) i++;
        return i === q.length ? 10 : 0;
      };
      const draw = () => {
        const q = input.value.trim();
        shown = cmds.map((c) => ({ c, s: score(c.label + ' ' + c.group, q) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || 0).map((x) => x.c);
        sel = Math.min(sel, Math.max(0, shown.length - 1));
        list.innerHTML = '';
        shown.forEach((c, i) => {
          const r = el('div', { class: 'pitem' + (i === sel ? ' sel' : '') + (c.ok ? '' : ' off') }, el('span', { class: 'g', text: c.group }), el('span', { class: 'grow', text: c.label }), c.keys ? el('kbd', { text: c.keys }) : null);
          r.addEventListener('pointerdown', (e) => { e.preventDefault(); run(c); });
          list.append(r);
        });
        if (!shown.length) list.append(el('div', { class: 'pempty', text: 'No matching command' }));
        list.children[sel]?.scrollIntoView({ block: 'nearest' });
      };
      const close = () => { back.remove(); };
      const run = (c) => {
        if (!c.ok) { this.toast('Finish or cancel the current command first', 'warn'); return; }
        close(); setTimeout(() => c.fn(), 0);
      };
      input.addEventListener('input', () => { sel = 0; draw(); });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, shown.length - 1); draw(); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); draw(); e.preventDefault(); }
        else if (e.key === 'Enter') { if (shown[sel]) run(shown[sel]); e.preventDefault(); }
        else if (e.key === 'Escape') { close(); e.preventDefault(); }
        e.stopPropagation();
      });
      back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
      $('#modal-root').append(back);
      draw();
      input.focus();
    },

    shortcuts() {
      const rows = [
        ['General', [['Ctrl+K', 'Command search'], ['Ctrl+N / O / S', 'New / open / save'], ['Ctrl+Shift+S', 'Save as'], ['Ctrl+Z / Ctrl+Y', 'Undo / redo'], ['F6', 'Fit all'], ['?', 'This sheet'], ['F12', 'Developer tools']]],
        ['Modelling', [['S', 'Sketch (on a selected flat face, or pick a plane)'], ['E', 'Extrude'], ['F', 'Fillet'], ['M', 'Measure'], ['H', 'Hole'], ['J', 'Joint'], ['P', 'Parameters'], ['Double-click face', 'Sketch on that face'], ['Double-click history', 'Edit feature'], ['Delete', 'Delete selected history item'], ['Enter / Esc', 'OK / cancel a dialog']]],
        ['Sketch', [['L R C P T', 'Polyline, rectangle, circle, polygon, text'], ['O', 'Path (open, for sweeps)'], ['N', 'Spline'], ['Shift+O', 'Offset'], ['X', 'Trim'], ['J', 'Project body edges'], ['A', 'Line / tangent arc while drawing'], ['D', 'Dimension constraint'], ['Drag a vertex', 'Reshape (respects constraints)'], ['H', 'Toggle hole / profile'], ['Drag', 'Move a shape (Alt: no snap)'], ['Arrows', 'Nudge by grid (Shift ×10, Alt ×0.1)'], ['Ctrl+D', 'Duplicate shape'], ['Click a dimension', 'Edit it in place'], ['Enter', 'Finish sketch'], ['Esc', 'Cancel tool / deselect / finish']]],
        ['Measure (M)', [['T', 'Switch Tape / Object'], ['Click', 'Add a point (snaps to corners, midpoints, centres, faces, grid)'], ['Type + Enter', 'Measure out an exact length'], ['Shift', 'Lock to the nearest axis'], ['X / Y / Z', 'Lock to an axis'], ['Alt', 'Free point (no grid snap)'], ['Backspace', 'Undo point'], ['Esc', 'Clear / finish']]],
        ['Mouse', [['Left drag', 'Rotate (pan in sketches)'], ['Right / middle drag', 'Pan'], ['Shift + right drag', 'Rotate'], ['Wheel', 'Zoom at cursor']]],
        ['Fields', [['Expressions', 'Any number field: 20/2+3, 1in, W*2, sqrt(…)'], ['Up / Down', 'Step value (Shift ×10, Alt ×0.1)']]],
      ];
      const c = el('div', { class: 'keys' });
      for (const [g, list] of rows) {
        const t = el('table', {}, el('caption', { text: g }));
        for (const [k, d] of list) t.append(el('tr', {}, el('td', {}, el('kbd', { text: k })), el('td', { text: d })));
        c.append(t);
      }
      this.modal('Keyboard shortcuts', c, [{ label: 'Close', value: true, primary: true, cancel: true }]);
    },

    // ======================================================== parameters
    async paramsDialog() {
      if (this.mode !== 'model') return;
      const rows = clone(this.doc.params || []).map((p) => ({ ...p, _orig: p.name }));
      const wrap = el('div', { class: 'params' });
      const draw = () => {
        wrap.innerHTML = '';
        const { scope, errors } = resolveParams(rows);
        const t = el('table', {}, el('tr', {}, el('th', { text: 'Name' }), el('th', { text: 'Expression' }), el('th', { text: 'Value' }), el('th', { text: 'Comment' }), el('th', {})));
        rows.forEach((r, i) => {
          const name = el('input', { type: 'text', value: r.name, spellcheck: 'false', class: 'pname' });
          const expr = el('input', { type: 'text', value: r.expr, spellcheck: 'false' });
          const note = el('input', { type: 'text', value: r.comment || '' });
          const err = errors[r.name] || (!r.name ? 'Name required' : rows.findIndex((x) => x.name === r.name) !== i ? 'Duplicate name' : '');
          const val = el('td', { class: 'pval' + (err ? ' err' : ''), text: err || (r.name in scope ? fmt(scope[r.name], 4) : ''), title: err || '' });
          name.addEventListener('change', () => { r.name = name.value.trim(); draw(); });
          expr.addEventListener('change', () => { r.expr = expr.value.trim(); draw(); });
          note.addEventListener('input', () => { r.comment = note.value; });
          const del = el('button', { class: 'mini', text: '×', title: 'Delete parameter' });
          del.addEventListener('click', () => { rows.splice(i, 1); draw(); });
          name.classList.toggle('bad', !!err && err !== errors[r.name]);
          expr.classList.toggle('bad', !!errors[r.name]);
          t.append(el('tr', {}, el('td', {}, name), el('td', {}, expr), val, el('td', {}, note), el('td', {}, del)));
        });
        wrap.append(t);
        if (!rows.length) wrap.append(el('p', { class: 'note', text: 'No parameters yet. Parameters are named values (e.g. wall = 2) that any dimension can use — type wall or wall*2 into a field. Change the parameter and the whole design updates.' }));
        const add = el('button', { class: 'mini', text: '+ Add parameter' });
        add.addEventListener('click', () => {
          let n = 1; while (rows.some((x) => x.name === 'p' + n)) n++;
          rows.push({ name: 'p' + n, expr: '10', comment: '' }); draw();
          setTimeout(() => wrap.querySelectorAll('input.pname')[rows.length - 1]?.select(), 0);
        });
        wrap.append(el('div', { class: 'btnrow' }, add, el('span', { class: 'help', text: 'Units: mm by default; 1in, 2cm work. Functions: sqrt, min, max, round, sin/cos (degrees)…' })));
      };
      draw();
      const ok = await this.modal('Parameters', wrap, [{ label: 'Cancel', value: false, cancel: true }, { label: 'OK', value: true, primary: true }]);
      if (!ok) return;
      // renames: update every expression that used the old name
      const renames = rows.filter((r) => r._orig && r._orig !== r.name && NAME_RE.test(r.name) && !isReservedName(r.name)).map((r) => [r._orig, r.name]);
      const swap = (v) => {
        if (typeof v === 'string') { for (const [a, b] of renames) v = v.replace(new RegExp(`\\b${a}\\b`, 'g'), b); return v; }
        if (Array.isArray(v)) return v.map(swap);
        if (v && typeof v === 'object') { for (const k of Object.keys(v)) if (!['id', 'name', 'text', 'type', 'kind', 'sketch', 'blob', 'op'].includes(k)) v[k] = swap(v[k]); return v; }
        return v;
      };
      const clean = rows.filter((r) => r.name).map(({ _orig, ...r }) => ({ ...r, expr: r.expr || '0' }));
      if (renames.length) { for (const f of this.doc.features) swap(f); for (const r of clean) r.expr = swap(r.expr); }
      this.doc.params = clean;
      this.commit();
      const { errors } = resolveParams(clean);
      if (Object.keys(errors).length) this.toast('Some parameters have errors — see the status bar', 'warn');
    },

    // ======================================================== appearance
    async appearanceDialog() {
      if (this.mode !== 'model') return;
      const before = this.doc.appearance?.color || '#b8c4d0';
      let cur = before;
      const preview = (c) => { cur = c; this.vp.setBodyColor(parseInt(c.slice(1), 16)); for (const s of sw.children) s.classList.toggle('on', s.dataset.c === c); input.value = c; };
      const sw = el('div', { class: 'swatches' });
      for (const c of SWATCHES) { const b = el('button', { class: 'sw', 'data-c': c, style: { background: c }, title: c }); b.addEventListener('click', () => preview(c)); sw.append(b); }
      const input = el('input', { type: 'color', value: before });
      input.addEventListener('input', () => preview(input.value));
      const box = el('div', {}, el('p', { class: 'note', text: 'Body colour — saved with the design and used for the view and screenshots (STL has no colour).' }), sw, el('div', { class: 'row' }, el('label', { text: 'Custom' }), input));
      preview(before);
      const ok = await this.modal('Appearance', box, [{ label: 'Cancel', value: false, cancel: true }, { label: 'OK', value: true, primary: true }]);
      if (!ok) { this.vp.setBodyColor(parseInt(before.slice(1), 16)); return; }
      this.doc.appearance = { ...(this.doc.appearance || {}), color: cur };
      this.commit();
    },

    // ======================================================== import
    importFile() {
      if (this.mode !== 'model') return;
      const i = el('input', { type: 'file', accept: '.step,.stp,.stl' });
      i.onchange = async () => {
        const f = i.files[0]; if (!f) return;
        const ext = f.name.split('.').pop().toLowerCase();
        const format = ext === 'stl' ? 'stl' : 'step';
        if (f.size > 60e6) { this.toast('That file is too large to import (60 MB limit)', 'error'); return; }
        const bytes = new Uint8Array(await f.arrayBuffer());
        const id = newId('b');
        this.doc.blobs = this.doc.blobs || {};
        const orig = this.hist[this.hIdx];
        this.doc.blobs[id] = { format, name: f.name, data: b64FromBytes(bytes) };
        this.hideWelcome();
        this.startFeature('import', { blob: id, name: f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Import' }, orig);
        if (this.mode !== 'dialog') { delete this.doc.blobs[id]; return; }
        if (format === 'stl') this.toast('Meshes import as faceted solids — fine to cut, join and export; fillets on them may fail', 'warn');
      };
      i.click();
    },

    // ======================================================== image
    async saveImage() {
      const url = this.vp.screenshot(2);
      try {
        const p = await host.exportFile({ suggestedName: `${this.docName}.png`, ext: 'png', data: dataUrlBytes(url) });
        if (p) this.toast(`Saved ${String(p).split(/[\\/]/).pop()}`);
      } catch (e) { this.toast('Could not save the image: ' + e.message, 'error'); }
    },

    // ======================================================== measure
    startMeasure() {
      if (this.mode !== 'model') return;
      this.clearSel();
      this.mode = 'measure';
      const mode = this._measureMode || 'tape';
      this.measure = { mode: this.vp.meshData ? mode : 'tape', picks: [], mesh: this.vp.meshData, pts: [], markers: [], hover: null, lock: null, typed: '' };
      this.renderRibbon();
      this.measureHint();
      this.refreshMeasure();
    },
    measureHint() {
      const m = this.measure; if (!m) return;
      this.setHint(m.mode === 'tape'
        ? 'Tape: click points anywhere — corners, edge midpoints, circle centres, faces or the grid · type a length + Enter to measure out · Shift / X Y Z lock to an axis · Backspace undo · Esc clear'
        : 'Object: click a vertex, edge or face · click a second one for the distance between them · Esc to finish');
    },
    setMeasureMode(mode) {
      const m = this.measure; if (!m) return;
      if (mode === 'object' && !this.vp.meshData) { this.toast('Object measuring needs a body — use Tape to measure in space'); return; }
      m.mode = this._measureMode = mode;
      m.picks = []; m.hover = null; m.typed = ''; m.lock = null;
      this.vp.setCursorPoint(null);
      this.measureHint(); this.refreshMeasure(); this.updateHighlight();
    },
    endMeasure() {
      this.measure = null;
      if (this.mode === 'measure') this.mode = 'model';
      this.vp.setMeasure(null); this.vp.setLabels([]); this.vp.setCursorPoint(null);
      this.hidePanel(); this.setHint(''); this.renderRibbon(); this.updateHighlight();
    },
    // ---- tape
    tapeAxis(ev) {
      const m = this.measure, last = m.pts[m.pts.length - 1]?.p;
      if (!last) return null;
      let k = m.lock;
      if (k == null && ev?.shiftKey && m.hover) {
        const d = V.sub(m.hover.free || m.hover.point, last).map(Math.abs);
        k = d.indexOf(Math.max(...d));
      }
      return k == null ? null : { k, o: last, n: [0, 1, 2].map((i) => (i === k ? 1 : 0)) };
    },
    tapeSnap(ev) {
      const m = this.measure, last = m.pts[m.pts.length - 1]?.p || null;
      const free = this.vp.snapPoint(ev, { from: last, markers: m.markers });
      m.hover = free ? { ...free, free: free.point } : null;
      const ax = this.tapeAxis(ev);
      if (ax && free) {
        const a = this.vp.snapPoint(ev, { axis: ax });
        // a snapped feature off the axis is projected onto it (so “up to that corner” still works)
        const t = V.dot(V.sub(free.point, ax.o), ax.n);
        const loose = (q) => q === 'ground' || q === 'level' || q === 'space' || /^grid/.test(q);
        const onAxis = !loose(free.snap) ? V.add(ax.o, V.mul(ax.n, t)) : a.point;
        m.hover = { point: onAxis, snap: !loose(free.snap) ? `${free.snap} on ${'XYZ'[ax.k]}` : `${'XYZ'[ax.k]} axis`, free: free.point, axis: ax.k };
      }
      return m.hover;
    },
    tapeHover(ev) {
      const m = this.measure; if (!m || m.mode !== 'tape') return;
      this.tapeSnap(ev);
      this.vp.setCursorPoint(m.hover ? m.hover.point : null);
      this.drawTape();
    },
    tapeClick(ev) {
      const m = this.measure;
      const h = this.tapeSnap(ev);
      if (!h) return;
      m.pts.push({ p: h.point, snap: h.snap });
      m.typed = '';
      this.refreshMeasure();
    },
    tapeMeasureOut() {
      const m = this.measure, last = m.pts[m.pts.length - 1]?.p;
      const len = Number(String(m.typed).replace(',', '.'));
      if (!last) { this.toast('Click a start point first'); return; }
      if (!Number.isFinite(len) || len === 0) { this.toast('Type a length in mm, e.g. 25.4'); return; }
      let dir = null;
      if (m.lock != null) { dir = [0, 1, 2].map((i) => (i === m.lock ? 1 : 0)); if (m.hover && V.dot(V.sub(m.hover.point, last), dir) < 0) dir = V.mul(dir, -1); }
      else if (m.hover && V.len(V.sub(m.hover.point, last)) > 1e-9) dir = V.norm(V.sub(m.hover.point, last));
      if (!dir) { this.toast('Move the cursor to show the direction, then press Enter'); return; }
      const p = V.add(last, V.mul(dir, len));
      m.pts.push({ p, snap: 'measured out' });
      m.markers.push(p);
      m.typed = '';
      this.refreshMeasure();
    },
    drawTape() {
      const m = this.measure; if (!m || m.mode !== 'tape') return;
      const pts = m.pts.map((q) => q.p);
      const lines = [], labels = [];
      for (let i = 1; i < pts.length; i++) { lines.push([pts[i - 1], pts[i]]); labels.push({ p: V.mul(V.add(pts[i - 1], pts[i]), 0.5), text: `${fmt(V.dist(pts[i - 1], pts[i]), 2)} mm`, cls: 'meas' }); }
      let live = null, liveColor;
      const last = pts[pts.length - 1];
      if (last && m.hover) {
        live = [last, m.hover.point];
        liveColor = m.hover.axis != null ? [0xe5484d, 0x3fb950, 0x3d8bfd][m.hover.axis] : undefined;
        const d = V.dist(last, m.hover.point);
        labels.push({ p: m.hover.point, text: `${m.typed ? m.typed + ' ↵' : fmt(d, 2) + ' mm'}${m.hover.snap ? ' · ' + m.hover.snap : ''}`, cls: 'meas live' });
      } else if (m.hover && m.hover.snap) labels.push({ p: m.hover.point, text: m.hover.snap, cls: 'meas live' });
      this.vp.setMeasure({ points: [...pts, ...m.markers], lines, live, liveColor });
      this.vp.setLabels(labels);
      const lv = document.getElementById('m-live');
      if (lv) {
        if (last && m.hover) { const d = V.sub(m.hover.point, last); lv.textContent = `${fmt(V.len(d), 3)} mm  (Δ ${d.map((x) => fmt(x, 2)).join(', ')})`; }
        else lv.textContent = last ? 'Move the cursor…' : 'Click the first point';
      }
    },
    measureKey(e) {
      const m = this.measure; if (!m) return false;
      const k = e.key;
      if (k === 't' || k === 'T') { this.setMeasureMode(m.mode === 'tape' ? 'object' : 'tape'); return true; }
      if (m.mode !== 'tape') return false;
      if (/^[0-9.,]$/.test(k) || (k === '-' && !m.typed)) { m.typed += k; this.drawTape(); this.refreshTyped(); return true; }
      if (k === 'Backspace') { if (m.typed) m.typed = m.typed.slice(0, -1); else { const q = m.pts.pop(); if (q && q.snap === 'measured out') m.markers = m.markers.filter((x) => x !== q.p); } this.refreshMeasure(); return true; }
      if (k === 'Enter') { if (m.typed) this.tapeMeasureOut(); return true; }
      if (/^[xyzXYZ]$/.test(k)) { const i = 'xyz'.indexOf(k.toLowerCase()); m.lock = m.lock === i ? null : i; this.refreshMeasure(); return true; }
      if (k === 'Escape') {
        if (m.typed) { m.typed = ''; this.drawTape(); this.refreshTyped(); return true; }
        if (m.lock != null) { m.lock = null; this.refreshMeasure(); return true; }
        if (m.pts.length || m.markers.length) { m.pts = []; m.markers = []; this.refreshMeasure(); return true; }
        return false;
      }
      return false;
    },
    refreshTyped() { const t = document.getElementById('m-typed'); if (t) t.value = this.measure?.typed || ''; },
    onMeasurePick(e) {
      const m = this.measure;
      if (m.mode === 'tape') { this.tapeClick(e); return; }
      const p = this.vp.pick(e, { vertices: true });
      if (!p) { m.picks = []; }
      else {
        if (m.picks.length >= 2) m.picks = [];
        const same = m.picks.findIndex((q) => q.kind === p.kind && (p.kind === 'vertex' ? V.dist(q.point, p.point) < 1e-6 : q.index === p.index));
        if (same >= 0) m.picks.splice(same, 1); else m.picks.push(p);
      }
      this.refreshMeasure();
      this.updateHighlight();
    },
    refreshMeasure() {
      const m = this.measure; if (!m) return;
      const md = this.vp.meshData;
      if (md !== m.mesh) { m.picks = []; m.mesh = md; }
      const p = this.showPanel('Measure', m.mode === 'tape' ? 'Tape — distances anywhere' : 'Object — sizes of the part');
      const seg = el('div', { class: 'seg mseg' });
      for (const [k, l, t] of [['tape', 'Tape', 'Point-to-point distances anywhere, measure out lengths (T)'], ['object', 'Object', 'Edge lengths, diameters, face areas, angles (T)']]) {
        const b = el('button', { type: 'button', class: m.mode === k ? 'on' : '', text: l, title: t });
        b.addEventListener('click', () => this.setMeasureMode(k)); seg.append(b);
      }
      p.append(el('div', { class: 'section' }, seg));
      if (m.mode === 'tape') { this.renderTapePanel(p); return; }
      const out = el('div', { class: 'measure' });
      const rows = [];
      const R = (k, v, strong) => rows.push(el('div', { class: 'mrow' + (strong ? ' strong' : '') }, el('span', { text: k }), el('b', { text: v })));
      const desc = (q) => {
        if (q.kind === 'vertex') return 'Vertex';
        if (q.kind === 'edge') { const e = md.edgeInfo[q.index]; return e.r ? (Math.abs(e.len - 2 * Math.PI * e.r) < 1e-3 * e.len ? 'Circular edge' : 'Arc edge') : e.type === 'LINE' ? 'Straight edge' : 'Curved edge'; }
        const f = md.faceInfo[q.index]; return f.planar ? 'Planar face' : ({ CYLINDRE: 'Cylindrical face', CYLINDER: 'Cylindrical face', CONE: 'Conical face', SPHERE: 'Spherical face', TORUS: 'Toroidal face' }[f.type] || 'Curved face');
      };
      const pt = (q) => (q.kind === 'vertex' ? q.point : q.kind === 'edge' ? md.edgeInfo[q.index].m : md.faceInfo[q.index].c);
      const mm = (v) => `${fmt(v, 3)} mm`;
      const labels = [], points = [], lines = [];
      m.picks.forEach((q, i) => {
        rows.push(el('h4', { text: `${i + 1}. ${desc(q)}` }));
        if (q.kind === 'vertex') R('Position', q.point.map((x) => fmt(x, 3)).join(', '));
        if (q.kind === 'edge') {
          const e = md.edgeInfo[q.index];
          R('Length', mm(e.len), m.picks.length === 1);
          if (e.r) { R('Radius', mm(e.r)); R('Diameter', mm(2 * e.r), m.picks.length === 1); }
          if (e.type === 'LINE') { const d = V.sub(e.b, e.a); R('Δx, Δy, Δz', d.map((x) => fmt(x, 3)).join(', ')); }
          if (m.picks.length === 1) labels.push({ p: e.m, text: e.r ? `Ø ${fmt(2 * e.r, 2)}` : fmt(e.len, 2), cls: 'meas' });
        }
        if (q.kind === 'face') {
          const f = md.faceInfo[q.index];
          R('Area', `${fmt(f.area, 2)} mm²`, m.picks.length === 1);
          if (f.planar) R('Normal', f.n.map((x) => fmt(x, 3)).join(', '));
          if (m.picks.length === 1) labels.push({ p: f.c, text: `${fmt(f.area, 1)} mm²`, cls: 'meas' });
        }
        points.push(pt(q));
      });
      if (m.picks.length === 2) {
        const [a, b] = m.picks;
        const pa = pt(a), pb = pt(b);
        const d = V.sub(pb, pa);
        const fa = a.kind === 'face' && md.faceInfo[a.index], fb = b.kind === 'face' && md.faceInfo[b.index];
        rows.push(el('h4', { text: 'Between' }));
        let main = null;
        if (fa?.planar && fb?.planar) {
          const c = Math.abs(V.dot(fa.n, fb.n));
          if (c > 0.9999) { main = Math.abs(V.dot(V.sub(fb.c, fa.c), fa.n)); R('Distance (parallel faces)', mm(main), true); }
          else R('Angle', `${fmt(Math.acos(Math.min(1, c)) / D2R, 2)}°`, true);
        } else if ((fa?.planar && b.kind === 'vertex') || (fb?.planar && a.kind === 'vertex')) {
          const f = fa?.planar ? fa : fb, v = fa?.planar ? pb : pa;
          main = Math.abs(V.dot(V.sub(v, f.c), f.n)); R('Distance to plane', mm(main), true);
        }
        const ea = a.kind === 'edge' && md.edgeInfo[a.index], eb = b.kind === 'edge' && md.edgeInfo[b.index];
        if (ea?.type === 'LINE' && eb?.type === 'LINE') {
          const c = Math.abs(V.dot(V.norm(V.sub(ea.b, ea.a)), V.norm(V.sub(eb.b, eb.a))));
          R('Angle between edges', `${fmt(Math.acos(Math.min(1, c)) / D2R, 2)}°`, main == null);
        }
        const what = a.kind === 'vertex' && b.kind === 'vertex' ? 'Point to point' : 'Centre to centre';
        R(what, mm(V.len(d)), main == null && !(ea?.type === 'LINE' && eb?.type === 'LINE'));
        R('Δx, Δy, Δz', d.map((x) => fmt(x, 3)).join(', '));
        lines.push([pa, pb]);
        labels.push({ p: V.mul(V.add(pa, pb), 0.5), text: fmt(main ?? V.len(d), 2) + ' mm', cls: 'meas' });
      }
      if (!m.picks.length) rows.push(el('p', { class: 'note', text: 'Click a vertex, edge or face in the view. Vertices are picked when the cursor is close to a corner (a yellow dot shows).' }));
      out.append(...rows);
      p.append(out);
      const foot = el('div', { class: 'foot' }, el('div', { class: 'grow' }));
      const clr = el('button', { text: 'Clear' }); clr.addEventListener('click', () => { m.picks = []; this.refreshMeasure(); this.updateHighlight(); });
      const done = el('button', { class: 'primary', text: 'Done' }); done.addEventListener('click', () => this.endMeasure());
      foot.append(clr, done); p.append(foot);
      this.vp.setMeasure({ points, lines });
      this.vp.setLabels(labels);
    },

    renderTapePanel(p) {
      const m = this.measure;
      const out = el('div', { class: 'measure' });
      const R = (k, v, strong) => out.append(el('div', { class: 'mrow' + (strong ? ' strong' : '') }, el('span', { text: k }), el('b', { text: v })));
      const pts = m.pts.map((q) => q.p);
      out.append(el('h4', { text: 'Live' }), el('div', { id: 'm-live', class: 'mlive' }));
      const typed = el('input', { id: 'm-typed', type: 'text', value: m.typed, placeholder: pts.length ? 'Type a length, Enter' : 'Click a start point first', disabled: !pts.length });
      typed.addEventListener('input', () => { m.typed = typed.value.trim(); this.drawTape(); });
      typed.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); m.typed = typed.value.trim(); this.tapeMeasureOut(); } });
      out.append(el('div', { class: 'mrow' }, el('span', { text: 'Measure out' }), el('div', { class: 'mtyped' }, typed, el('span', { class: 'unit', text: 'mm' }))));
      const lockSeg = el('div', { class: 'seg mseg small' });
      for (const [i, l] of [[null, 'Free'], [0, 'X'], [1, 'Y'], [2, 'Z']]) {
        const b = el('button', { type: 'button', class: (m.lock === i ? 'on' : '') + (i != null ? ` ax${i}` : ''), text: l, title: i == null ? 'Any direction (hold Shift for the nearest axis)' : `Lock to the ${l} axis (${l} key)` });
        b.addEventListener('click', () => { m.lock = i; this.refreshMeasure(); }); lockSeg.append(b);
      }
      out.append(el('div', { class: 'mrow' }, el('span', { text: 'Direction' }), lockSeg));
      if (pts.length > 1) {
        out.append(el('h4', { text: `Segments (${pts.length - 1})` }));
        let total = 0;
        for (let i = 1; i < pts.length; i++) {
          const d = V.sub(pts[i], pts[i - 1]), L = V.len(d); total += L;
          R(`${i} → ${i + 1}`, `${fmt(L, 3)} mm`, pts.length === 2);
          out.append(el('div', { class: 'mrow sub' }, el('span', { text: 'Δx, Δy, Δz' }), el('b', { text: d.map((x) => fmt(x, 3)).join(', ') })));
        }
        if (pts.length > 2) {
          R('Total (path)', `${fmt(total, 3)} mm`, true);
          R('First → last (straight)', `${fmt(V.dist(pts[0], pts[pts.length - 1]), 3)} mm`);
        }
      }
      if (pts.length) {
        out.append(el('h4', { text: 'Points' }));
        m.pts.forEach((q, i) => out.append(el('div', { class: 'mrow sub' }, el('span', { text: `${i + 1}. ${q.snap}` }), el('b', { text: q.p.map((x) => fmt(x, 2)).join(', ') }))));
      } else out.append(el('p', { class: 'note', text: 'Click anywhere: corners, edge midpoints and circle centres snap (yellow dot); faces give the exact point clicked; empty space uses the grid (or the level of the previous point). Keep clicking to chain distances. To measure out a length, click a start point, point the cursor in the direction, type the length and press Enter — a marker is placed exactly there.' }));
      p.append(out);
      const foot = el('div', { class: 'foot' }, el('div', { class: 'grow' }));
      const undo = el('button', { text: 'Undo point', disabled: !pts.length }); undo.addEventListener('click', () => this.measureKey({ key: 'Backspace' }));
      const clr = el('button', { text: 'Clear' }); clr.addEventListener('click', () => { m.pts = []; m.markers = []; m.typed = ''; this.refreshMeasure(); });
      const done = el('button', { class: 'primary', text: 'Done' }); done.addEventListener('click', () => this.endMeasure());
      foot.append(undo, clr, done); p.append(foot);
      this.drawTape();
    },

    // ======================================================== section + overhang
    toggleSection() {
      if (this.sectionState) { this.sectionState = null; this.vp.setSection(null); }
      else {
        const b = this.vp.meshData?.bounds;
        this.sectionState = { axis: 'y', offset: b ? (b[0][1] + b[1][1]) / 2 : 0, flip: false };
        this.vp.setSection(this.sectionState);
      }
      this.renderInspect(); this.renderRibbon();
    },
    toggleOverhang() {
      this.overhangOn = !this.overhangOn;
      this.vp.setOverhang(this.overhangOn ? { angle: this.settings.overhangAngle || 45 } : null);
      this.renderInspect(); this.renderRibbon();
    },
    renderInspect() {
      let box = $('#inspect');
      if (!this.sectionState && !this.overhangOn) { box?.remove(); return; }
      if (!box) { box = el('div', { id: 'inspect' }); $('#viewport').append(box); }
      box.innerHTML = '';
      const s = this.sectionState;
      if (s) {
        const b = this.vp.meshData?.bounds || [[-50, -50, -50], [50, 50, 50]];
        const k = { x: 0, y: 1, z: 2 }[s.axis];
        const lo = b[0][k] - 1, hi = b[1][k] + 1;
        const head = el('div', { class: 'ihead' }, el('b', { text: 'Section' }), el('div', { class: 'grow' }));
        const close = el('button', { class: 'x', text: '×', title: 'Close section' }); close.addEventListener('click', () => this.toggleSection());
        head.append(close);
        const seg = el('div', { class: 'seg' });
        for (const ax of ['x', 'y', 'z']) {
          const btn = el('button', { class: s.axis === ax ? 'on' : '', text: ax.toUpperCase() });
          btn.addEventListener('click', () => { s.axis = ax; const kk = { x: 0, y: 1, z: 2 }[ax]; s.offset = (b[0][kk] + b[1][kk]) / 2; this.vp.setSection(s); this.renderInspect(); });
          seg.append(btn);
        }
        const val = el('span', { class: 'ival', text: fmt(s.offset, 2) + ' mm' });
        const range = el('input', { type: 'range', min: lo, max: hi, step: Math.max(0.01, (hi - lo) / 400), value: Math.min(hi, Math.max(lo, s.offset)) });
        range.addEventListener('input', () => { s.offset = Number(range.value); val.textContent = fmt(s.offset, 2) + ' mm'; this.vp.setSection(s); });
        const flip = el('button', { class: 'mini', text: 'Flip', title: 'Keep the other side' });
        flip.addEventListener('click', () => { s.flip = !s.flip; this.vp.setSection(s); });
        box.append(head, el('div', { class: 'irow' }, el('span', { text: 'Plane' }), seg, flip), el('div', { class: 'irow' }, range, val));
      }
      if (this.overhangOn) {
        const head = el('div', { class: 'ihead' }, el('b', { text: 'Overhangs' }), el('div', { class: 'grow' }));
        const close = el('button', { class: 'x', text: '×', title: 'Close overhang analysis' }); close.addEventListener('click', () => this.toggleOverhang());
        head.append(close);
        const a = this.settings.overhangAngle || 45;
        box.append(head, el('div', { class: 'legend' }, el('span', { class: 'chip red' }), ` Needs support (over ${a}° from vertical)`), el('div', { class: 'legend' }, el('span', { class: 'chip amber' }), ' Close to the limit'),
          el('div', { class: 'help', text: 'Faces resting on the bed are ignored. Change the limit in Settings.' }));
      }
    },

    // ======================================================== sketch dimensions on canvas
    renderSketchDims() {
      if (this.mode !== 'sketch' || this._dimEditing) { if (this.mode !== 'sketch') this.vp.setLabels([]); return; }
      const f = this.editFeature();
      const s = f?.shapes.find((x) => x.id === this.editor.selected);
      if (!this.frame || !f) { this.vp.setLabels([]); return; }
      const CL = this.constraintLabels(f);
      if (!s) { this.vp.setLabels(CL); return; }
      const off = this.vp.cam.unitsPerPixel * 16;
      const a = N(s.angle) * D2R, c = [N(s.cx), N(s.cy)];
      const at = (x, y) => { const q = [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]; return this.vp.toWorld(c[0] + q[0], c[1] + q[1]); };
      const L = [];
      const dim = (key, p, prefix = '', unit = '') => {
        const raw = s[key];
        const v = N(raw);
        const expr = typeof raw === 'string';
        L.push({ p, text: `${prefix}${expr ? raw + ' = ' : ''}${fmt(v, 2)}${unit}`, cls: 'dim' + (expr ? ' expr' : ''), title: 'Click to edit (expressions and parameters allowed)', onClick: (e, node) => this.editDim(s, key, node) });
      };
      switch (s.kind) {
        case 'rect': dim('w', at(0, -N(s.h) / 2 - off)); dim('h', at(N(s.w) / 2 + off * 1.6, 0)); if (N(s.r) > 0) dim('r', at(N(s.w) / 2, N(s.h) / 2 + off), 'R '); break;
        case 'circle': dim('d', at(0, N(s.d) / 2 + off), 'Ø '); break;
        case 'polygon': dim('d', at(0, N(s.d) / 2 + off), 'Ø '); dim('sides', at(0, 0), '', ' sides'); break;
        case 'slot': dim('len', at(0, -N(s.w) / 2 - off)); dim('w', at(N(s.len) / 2 + off * 1.6, 0)); break;
        case 'text': dim('size', at(0, -N(s.size) * 0.6 - off), 'H '); break;
        case 'poly': {
          const pts = (s.points || []).map((q) => [N(q[0]), N(q[1])]);
          pts.forEach((q, i) => {
            if (s.open && i === pts.length - 1) return;
            const r = pts[(i + 1) % pts.length];
            const len = Math.hypot(r[0] - q[0], r[1] - q[1]);
            if (len > 0) L.push({ p: this.vp.toWorld((q[0] + r[0]) / 2, (q[1] + r[1]) / 2), text: fmt(len, 2), cls: 'dim ro' });
          });
          break;
        }
      }
      if (s.kind !== 'poly') L.push({ p: s.kind === 'rect' || s.kind === 'slot' ? at(-(N(s.kind === 'rect' ? s.w : s.len) / 2) - off * 2.6, 0) : at(0, -(N(s.d ?? s.size) || 0) / 2 - off), text: `${fmt(c[0], 2)}, ${fmt(c[1], 2)}`, cls: 'dim pos', title: 'Centre — click to type a position', onClick: (e, node) => this.editPos(s, node) });
      this.vp.setLabels([...L, ...CL]);
    },
    // glyphs for geometric constraints (click removes) and values for dimensional ones (click edits)
    constraintLabels(f) {
      const cons = f.constraints || [];
      if (!cons.length) return [];
      const shapes = new Map(f.shapes.map((x) => [x.id, x]));
      const upp = this.vp.cam.unitsPerPixel;
      const pt = (r) => { const sh = r && shapes.get(r.s); if (!sh) return null; if (r.p === 'c') return [N(sh.cx), N(sh.cy)]; const q = sh.points?.[r.p]; return q ? [N(q[0]), N(q[1])] : null; };
      const mid = (r) => {
        const sh = r && shapes.get(r.s); if (!sh || !sh.points) return null;
        const P = sh.points.map((q) => [N(q[0]), N(q[1])]), a = P[r.e], b = P[(r.e + 1) % P.length];
        if (!a || !b) return null;
        const arc = arcPoints(a, b, N((sh.bulges || {})[r.e], 0), 2);
        return arc.length > 1 ? arc[0] : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      };
      const size = (r) => { const sh = r && shapes.get(r.s); return sh ? [N(sh.cx), N(sh.cy) + N(sh.d) / 2] : null; };
      const used = new Map(); // stack labels that share an anchor
      const out = [];
      cons.forEach((c, i) => {
        let at = null;
        if (c.e) at = mid(c.e); else if (c.e1) at = mid(c.e1); else if (c.s) at = size(c.s); else if (c.s1) at = size(c.s1);
        else if (c.a && c.b) { const A = pt(c.a), B = pt(c.b); at = A && B ? [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2] : A || B; } else if (c.a) at = pt(c.a);
        if (!at) return;
        const k = `${Math.round(at[0] / (upp * 14))},${Math.round(at[1] / (upp * 14))}`;
        const n = used.get(k) || 0; used.set(k, n + 1);
        const p = this.vp.toWorld(at[0] + upp * (12 + n * 20), at[1] + upp * 12);
        const info = CONSTRAINT_INFO[c.type] || { glyph: '?', label: c.type };
        if ('value' in c) {
          const expr = typeof c.value === 'string';
          const pv = this.vp.toWorld(at[0], at[1] - upp * (16 + n * 18));
          out.push({ p: pv, text: `${expr ? c.value + ' = ' : ''}${fmt(N(c.value), 2)}${c.type === 'angle' ? '°' : ''}`, cls: 'cdim', ci: i, title: `${info.label} — click to edit`, onClick: (e, node) => this.editConstraintValue(i, node) });
          // also allow removing a dimension by its glyph
          out.push({ p: this.vp.toWorld(at[0] - upp * 30, at[1] - upp * (16 + n * 18)), text: info.glyph, cls: 'cglyph', title: `${info.label} — click to remove`, onClick: () => this.editor.removeConstraint(i) });
        } else out.push({ p, text: info.glyph, cls: 'cglyph', title: `${info.label} — click to remove`, onClick: () => this.editor.removeConstraint(i) });
      });
      return out;
    },
    editConstraintValue(i, node) {
      const f = this.editFeature(); const c = f?.constraints?.[i]; if (!c) return;
      if (!node) {
        // find its label (or the list entry) to edit in place
        this.renderSketchDims();
        const L = (this.vp.labels || []).find((x) => x.ci === i && x.el);
        node = L?.el || document.querySelector(`#panel ul.cons li[data-ci="${i}"] span:nth-child(2)`);
        if (!node) return;
      }
      this._dimEditing = true;
      const raw = c.value;
      const input = el('input', { type: 'text', value: typeof raw === 'string' ? raw : fmt(N(raw), 3), spellcheck: 'false', class: 'dimedit' });
      node.replaceChildren(input); node.classList?.add('editing');
      input.focus(); input.select();
      let done = false;
      const finish = (ok) => {
        if (done) return; done = true; this._dimEditing = false;
        if (ok) {
          let v;
          try { v = evaluate(input.value, this.scope); } catch (err) { this.toast(err.message, 'error'); this.sketchChanged(); return; }
          if (c.type !== 'angle' && v <= 0) { this.toast('Must be greater than zero', 'error'); this.sketchChanged(); return; }
          const before = JSON.stringify(f.shapes), old = c.value;
          c.value = isPlainNumber(input.value) ? v : input.value.trim();
          const r = this.editor.solve();
          if (!r.ok) { c.value = old; f.shapes = JSON.parse(before); this.editor.solve(); this.toast('That value cannot be satisfied with the other constraints', 'warn'); }
        }
        this.sketchChanged();
        this.renderSketchDims();
      };
      input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
      input.addEventListener('blur', () => finish(true));
      input.addEventListener('pointerdown', (e) => e.stopPropagation());
      input.addEventListener('click', (e) => e.stopPropagation());
    },
    editDim(s, key, node) {
      this._dimEditing = true;
      const raw = s[key];
      const input = el('input', { type: 'text', value: typeof raw === 'string' ? raw : fmt(N(raw), 3), spellcheck: 'false', class: 'dimedit' });
      node.replaceChildren(input);
      node.classList.add('editing');
      input.focus(); input.select();
      let done = false;
      const finish = (ok) => {
        if (done) return; done = true;
        this._dimEditing = false;
        if (ok) {
          let v;
          try { v = evaluate(input.value, this.scope); } catch (err) { this.toast(err.message, 'error'); this.renderSketchDims(); return; }
          const min = key === 'sides' ? 3 : key === 'r' ? 0 : 0.01;
          if (v < min) { this.toast(`Must be at least ${min}`, 'error'); this.renderSketchDims(); return; }
          s[key] = key === 'sides' ? Math.round(v) : isPlainNumber(input.value) ? v : input.value.trim();
          this.sketchChanged();
        }
        this.renderSketchDims();
      };
      input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
      input.addEventListener('blur', () => finish(true));
      input.addEventListener('pointerdown', (e) => e.stopPropagation());
    },
    editPos(s, node) {
      this._dimEditing = true;
      const show = (v) => (typeof v === 'string' ? v : fmt(N(v), 3));
      const input = el('input', { type: 'text', value: `${show(s.cx)}, ${show(s.cy)}`, spellcheck: 'false', class: 'dimedit wide' });
      node.replaceChildren(input); node.classList.add('editing');
      input.focus(); input.select();
      let done = false;
      const finish = (ok) => {
        if (done) return; done = true; this._dimEditing = false;
        if (ok) {
          const parts = input.value.split(/[,;]/).map((x) => x.trim());
          try {
            if (parts.length !== 2) throw new Error('Type the position as x, y');
            const vals = parts.map((x) => evaluate(x, this.scope));
            s.cx = isPlainNumber(parts[0]) ? vals[0] : parts[0];
            s.cy = isPlainNumber(parts[1]) ? vals[1] : parts[1];
            this.sketchChanged();
          } catch (err) { this.toast(err.message, 'error'); }
        }
        this.renderSketchDims();
      };
      input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
      input.addEventListener('blur', () => finish(true));
      input.addEventListener('pointerdown', (e) => e.stopPropagation());
    },

    // ======================================================== history drag-reorder
    bindTreeDrag() {
      const tree = $('#tree');
      let drag = null;
      tree.addEventListener('pointerdown', (e) => {
        const li = e.target.closest('li.feat');
        if (!li || e.button !== 0 || this.mode !== 'model') return;
        drag = { id: li.dataset.id, y: e.clientY, moving: false, li };
      });
      window.addEventListener('pointermove', (e) => {
        if (!drag) return;
        if (!drag.moving && Math.abs(e.clientY - drag.y) < 6) return;
        if (!drag.moving) { drag.moving = true; drag.li.classList.add('dragging'); document.body.classList.add('dragging-feature'); }
        const items = [...tree.querySelectorAll('li.feat')];
        let at = items.length;
        for (let i = 0; i < items.length; i++) { const r = items[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { at = i; break; } }
        drag.at = at;
        tree.querySelector('.dropline')?.remove();
        const line = el('li', { class: 'dropline' });
        if (at < items.length) items[at].before(line); else items[items.length - 1]?.after(line);
      });
      window.addEventListener('pointerup', () => {
        const d = drag; drag = null;
        if (!d) return;
        tree.querySelector('.dropline')?.remove();
        document.body.classList.remove('dragging-feature');
        d.li.classList.remove('dragging');
        if (!d.moving || d.at == null) return;
        this.moveFeature(d.id, d.at);
      });
    },
    moveFeature(id, at) {
      const feats = this.doc.features;
      const from = feats.findIndex((f) => f.id === id);
      if (from < 0) return;
      const order = feats.slice();
      const [f] = order.splice(from, 1);
      const to = at > from ? at - 1 : at;
      if (to === from) return;
      order.splice(to, 0, f);
      // a feature must come after the sketches it uses
      const pos = new Map(order.map((x, i) => [x.id, i]));
      for (const x of order) {
        const deps = [x.sketch, ...(x.sketches || [])].filter(Boolean);
        const bad = deps.find((d) => pos.has(d) && pos.get(d) > pos.get(x.id));
        if (bad) { this.toast(`“${x.name}” uses “${order[pos.get(bad)].name}”, so it has to stay below it`, 'warn'); this.renderTree(); return; }
      }
      this.doc.features = order;
      this.commit();
      this.toast(`Moved “${f.name}” — everything after it was rebuilt`);
    },

    // ======================================================== hole placement
    pickHolePoint(ft, p, e) {
      const md = this.vp.meshData;
      const fi = md.faceInfo[p.index];
      if (!fi?.planar) return;
      // snap to full-circle edge centres on this face, then the face centre, within 14 px
      const rect = this.vp.dom.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      const onPlane = (q) => Math.abs(V.dot(V.sub(q, fi.c), fi.n)) < 1e-3;
      const cands = [];
      for (const ed of md.edgeInfo) if (ed.r && ed.a && ed.b && V.dist(ed.a, ed.b) < 1e-6) { const c = V.mul(V.add(ed.a, ed.m), 0.5); if (onPlane(c)) cands.push(c); }
      cands.push(fi.c);
      let pt = p.point, bd = 14;
      for (const c of cands) { const [sx, sy] = this.vp.toScreen(c); const d = Math.hypot(sx - mx, sy - my); if (d < bd) { bd = d; pt = c; } }
      const r3 = (x) => Math.round(x * 1000) / 1000;
      pt = pt.map(r3);
      const list = ft.points || (ft.points = []);
      const tol = this.vp.cam.unitsPerPixel * 10;
      const i = list.findIndex((q) => V.dist(q.p, pt) < tol);
      if (i >= 0) list.splice(i, 1); else list.push({ p: pt, n: fi.n.map(r3) });
      this.sessionChanged(); this.renderDialog(); this.updateHighlight();
    },

    // ======================================================== print estimate
    renderEstimate(md) {
      const F = this.settings.filament;
      const area = md.faceInfo.reduce((a, f) => a + (f.area || 0), 0);
      const vol = md.volume;
      // walls/top/bottom ≈ area × shell thickness, the rest is infill
      const shellT = Math.max(F.walls * 0.45, 0.8);
      const shell = Math.min(vol, area * shellT);
      const printed = shell + (vol - shell) * (F.infill / 100);
      const grams = (printed / 1000) * F.density;
      const cost = (grams / 1000) * F.price;
      const secs = (printed / F.flow) * 1.3 + 120; // travel/accel overhead + warm-up
      const h = Math.floor(secs / 3600), m = Math.round((secs % 3600) / 60);
      const el2 = $('#st-mass');
      el2.textContent = `≈ ${fmt(grams, 1)} g · ${F.currency}${cost.toFixed(2)} · ${h ? `${h} h ${m} min` : `${m} min`}`;
      el2.title = `Rough print estimate: ${F.walls} walls, ${F.infill}% infill, ${F.density} g/cm³, ${F.currency}${F.price}/kg, ${F.flow} mm³/s. Solid: ${fmt((vol / 1000) * F.density, 1)} g. Your slicer has the final word — change these in Settings.`;
    },

    // ======================================================== send to slicer
    async sendToSlicer() {
      if (this.mode !== 'model') { this.toast('Finish the current command first', 'warn'); return; }
      if (!this.vp.meshData) { this.toast('Nothing to print — create a body first'); return; }
      $('#busy').hidden = false; $('#busy-text').textContent = 'Preparing 3MF…';
      try {
        const r = await this.kernel.call({ type: 'export', doc: clone(this.doc), format: '3mf' });
        if (host.openInSlicer) {
          const res = await host.openInSlicer({ name: this.docName, data: r.data, slicerPath: this.settings.slicerPath || '' });
          this.toast(res.how === 'program' ? 'Opened in your slicer' : 'Opened with the program set for .3mf files — choose a slicer in Settings if that is not right');
        } else {
          await host.exportFile({ suggestedName: `${this.docName}.3mf`, ext: '3mf', data: r.data });
          this.toast('Downloaded a 3MF — open it in your slicer (the desktop app opens it directly)');
        }
      } catch (e) {
        this.toast('Could not open the slicer: ' + e.message + ' — check the slicer path in Settings', 'error');
      } finally { $('#busy').hidden = true; $('#busy-text').textContent = 'Rebuilding…'; }
    },

    // ======================================================== named versions
    async versionsDialog() {
      if (this.mode !== 'model') return;
      this.versions = this.versions || [];
      const box = el('div', { class: 'versions' });
      let close;
      const draw = () => {
        box.innerHTML = '';
        box.append(el('p', { class: 'note', text: 'Snapshots of the whole design, stored inside the .lcad file. Restoring is undoable.' }));
        const row = el('div', { class: 'vsave' });
        const name = el('input', { type: 'text', placeholder: `Version ${this.versions.length + 1}`, spellcheck: 'false' });
        const save = el('button', { class: 'primary', text: 'Save version' });
        const doSave = () => {
          this.versions.unshift({ name: name.value.trim() || `Version ${this.versions.length + 1}`, time: Date.now(), features: this.doc.features.length, doc: clone(this.doc) });
          this._versionsDirty = true; this.updateTitle(); draw();
          this.toast('Version saved — it is kept in the file when you save');
        };
        save.addEventListener('click', doSave);
        name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); doSave(); } });
        row.append(name, save);
        box.append(row);
        const list = el('div', { class: 'vlist' });
        if (!this.versions.length) list.append(el('div', { class: 'empty', text: 'No versions yet.' }));
        this.versions.forEach((v, i) => {
          const restore = el('button', { class: 'mini', text: 'Restore' });
          restore.addEventListener('click', () => {
            this.doc = clone(v.doc); this.clearSel(); this.commit(); close?.();
            this.toast(`Restored “${v.name}” — Ctrl+Z to go back`);
          });
          const del = el('button', { class: 'mini', text: 'Delete' });
          del.addEventListener('click', () => { this.versions.splice(i, 1); this._versionsDirty = true; this.updateTitle(); draw(); });
          list.append(el('div', { class: 'vitem' }, el('div', { class: 'grow' }, el('b', { text: v.name }), el('small', { text: `${new Date(v.time).toLocaleString()} · ${v.features} features` })), restore, del));
        });
        box.append(list);
      };
      draw();
      const p = this.modal('Versions', box, [{ label: 'Close', value: true, cancel: true }]);
      close = () => document.querySelector('.modal-back .modal .foot button')?.click();
      setTimeout(() => box.querySelector('input')?.focus(), 0);
      await p;
    },
  });
}
