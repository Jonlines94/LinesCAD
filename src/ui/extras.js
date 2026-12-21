// v0.2 app features, installed onto App.prototype: display bar, welcome screen + recovery,
// autosave, command palette, shortcuts, settings, parameters, appearance, import, measure,
// section/overhang inspection, on-canvas sketch dimensions, history drag-reorder, image export.
import { el, renderForm } from './forms.js';
import { icon } from './icons.js';
import { fmt } from './expr.js';
import { newId, N, arcPoints } from './sketch.js';
import { CONSTRAINT_INFO } from '../core/solver.js';
import { EXAMPLES } from './examples.js';
import { MATERIALS, renderImage } from './render.js';
import { V } from '../core/build.js';
import { evaluate, isPlainNumber, resolveParams, NAME_RE, isReservedName } from '../core/expr.js';
import { presetRows, KEYMAPS } from './tools.js';
const TOOL_HINT = { arc: 'Click the end of the arc, then pull out the bulge', poly: 'Click points along the face · click the first point to close', rect2: 'Click the opposite corner (or type sizes in the panel)', circle: 'Click a point on the circle' };

const $ = (s) => document.querySelector(s);
const clone = (o) => JSON.parse(JSON.stringify(o));
const D2R = Math.PI / 180;
const STYLES = [['shaded-edges', 'Shaded with edges'], ['shaded', 'Shaded'], ['wireframe', 'Wireframe'], ['xray', 'X-ray']];
const SWATCHES = ['#b8c4d0', '#e8e8e8', '#3c3f44', '#d94a4a', '#e8833a', '#f2c94c', '#6fcf97', '#2f9e6e', '#56ccf2', '#2f80ed', '#7f6df2', '#d96fb6', '#d9a066', '#8d6e63', '#7fb3d5', '#9aa6b2'];

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16), f = (c) => Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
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
      if (this.vp.realistic !== (s.realistic !== false)) this.vp.setRealistic(s.realistic !== false);
      this.applyNavSettings?.();
      if (this.doc) this.renderAnnotations();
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
        { k: 'keys', label: 'Keyboard shortcuts', type: 'seg', options: [['sketchup', 'SketchUp'], ['fusion', 'Fusion 360']], help: 'Which program’s single-key shortcuts to use. Press ? for the full list.' },
        { k: 'mouse', label: 'Mouse buttons', type: 'seg', options: [['sketchup', 'SketchUp'], ['fusion', 'Fusion 360']], help: 'SketchUp: middle drag orbits, Shift + middle pans. Fusion 360: middle drag pans, Shift + middle orbits. Right drag always pans; Shift + right drag orbits.' },
        { k: 'leftOrbit', label: 'Left drag orbits', type: 'check', help: 'Off (like SketchUp and Fusion): left drag draws a selection box. On: left drag orbits (old LinesCAD behaviour) — handy without a middle button. The Orbit / Pan / Zoom tools in the bar below the view also work with the left button.' },
                { k: 'bed.w', label: 'Bed width (X)', type: 'num', unit: 'mm', min: 10 },
        { k: 'bed.d', label: 'Bed depth (Y)', type: 'num', unit: 'mm', min: 10 },
        { k: 'bed.h', label: 'Max height (Z)', type: 'num', unit: 'mm', min: 10, help: 'Used for the bed outline and the “fits bed” check in the status bar. Common: 220×220×250 (Ender 3), 256×256×256 (Bambu X1/P1), 180×180×180 (A1 mini), 250×210×220 (Prusa MK4).' },
        { k: 'showBed', label: 'Show print bed', type: 'check' },
        { k: 'overhangAngle', label: 'Overhang limit', type: 'num', unit: '°', min: 1, max: 89, help: 'Faces leaning further than this from vertical are shown red by Overhangs.' },
        { k: 'perspective', label: 'Perspective camera', type: 'check' },
        { k: 'realistic', label: 'Realistic graphics', type: 'check', help: 'Real materials, studio reflections and ambient occlusion. Turn off on slow PCs.' },
        { k: 'style', label: 'Visual style', type: 'select', options: STYLES },
        { k: 'filament.density', label: 'Filament density', type: 'num', unit: 'g/cm³', min: 0.5, max: 3, help: 'PLA 1.24 · PETG 1.27 · ABS 1.04 · ASA 1.07 · TPU 1.21' },
        { k: 'filament.price', label: 'Filament price per kg', type: 'num', min: 0 },
        { k: 'filament.currency', label: 'Currency symbol', type: 'text' },
        { k: 'filament.walls', label: 'Wall lines', type: 'num', int: true, min: 1, max: 10 },
        { k: 'filament.infill', label: 'Infill', type: 'num', unit: '%', min: 0, max: 100 },
        { k: 'filament.flow', label: 'Printing speed', type: 'num', unit: 'mm³/s', min: 1, max: 60, help: 'Average volumetric flow for the time estimate: ~8 for a stock bed-slinger, 15–25 for a fast CoreXY.' },
        { k: 'slicerPath', label: 'Slicer program', type: 'text', help: 'Leave empty to use the program Windows opens .3mf files with. Or paste the path to e.g. bambu-studio.exe, prusa-slicer.exe, orca-slicer.exe.' },
        { k: 'autosave', label: 'Autosave for crash recovery', type: 'check' },
        { k: 'showWelcome', label: 'Open Home at startup', type: 'check' },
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
      if (this.mode !== 'sketch') {
        const nt = cam.navTool, tog = (t) => () => this.setNavTool(cam.navTool === t ? null : t);
        v.append(el('span', { class: 'sep' }),
          b('orbit', `Orbit (${this.keyFor('orbit') || 'middle drag'}): left drag orbits until you pick another tool`, tog('orbit'), nt === 'orbit'),
          b('pan', `Pan (${this.keyFor('pan') || 'right drag'}): left drag pans`, tog('pan'), nt === 'pan'),
          b('zoom', `Zoom (${this.keyFor('zoom') || 'wheel'}): drag up / down`, tog('zoom'), nt === 'zoom'));
      }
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
        act('import', 'Import STEP, STL or 3MF…', 'Start from another CAD file or a mesh', () => { this.hideWelcome(); this.importFile(); }));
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
        ['Render view (live, orbit around)', () => this.toggleRenderView(true)],
        ['Photo-realistic render (save image)…', () => this.renderImageDialog()],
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
        C('Box', () => this.startFeature('primitive', { shape: 'box' }), '', m, 'Create'), C('Cylinder', () => this.startFeature('primitive', { shape: 'cylinder' }), '', m, 'Create'), C('Sphere', () => this.startFeature('primitive', { shape: 'sphere' }), '', m, 'Create'), C('Cone', () => this.startFeature('primitive', { shape: 'cone' }), '', m, 'Create'), C('Hexagon (nut-sized)', () => this.startFeature('primitive', { shape: 'hex' }), '', m, 'Create'), C('Hex nut pocket (hole)', () => this.startFeature('hole', { kind: 'nut' }), '', m, 'Create'), C('Pipe / elbow', () => this.startFeature('pipe'), '', m, 'Create'),
        C('Fillet', () => this.startFeature('fillet'), 'F', m, 'Modify'), C('Chamfer', () => this.startFeature('chamfer'), '', m, 'Modify'), C('Shell', () => this.startFeature('shell'), '', m, 'Modify'),
        C('Pattern (linear / circular)', () => this.startFeature('pattern'), '', m, 'Modify'), C('Mirror', () => this.startFeature('mirror'), '', m, 'Modify'), C('Move / rotate / scale', () => this.startFeature('move'), '', m, 'Modify'),
        C('Import STEP, STL or 3MF…', () => this.importFile(), '', m, 'Insert'),
        C('Hole (clearance, counterbore, countersink, insert, tapped)', () => this.startFeature('hole'), 'H', m, 'Modify'), C('Countersink existing holes (flat-head screws)', () => this.startFeature('countersink'), '', m, 'Modify'), C('Split body with a plane', () => this.startFeature('split'), '', m, 'Modify'),
        C('Sweep a profile along a path', () => this.startFeature('sweep'), '', m, 'Create'), C('Thread (modelled ISO metric)', () => this.startFeature('thread'), '', m, 'Modify'),
        C('Joint (rigid / revolute / slider) between bodies', () => this.startFeature('joint'), 'J', m, 'Assemble'), C('Check interference between bodies', () => this.checkInterference(), '', m, 'Assemble'),
        ...(this.mode === 'sketch' ? [['spline', 'Spline'], ['offset', 'Offset'], ['trim', 'Trim'], ['extend', 'Extend'], ['project', 'Project body edges']].map(([t, l]) => C(`Sketch: ${l}`, () => this.editor.setTool(t), '', true, 'Sketch'))
          .concat([['tangent', 'Tangent'], ['concentric', 'Concentric']].map(([t, l]) => C(`Constraint: ${l}`, () => this.editor.setConstraintTool(t), '', true, 'Sketch'))) : []),
        C('Lay flat on bed', () => this.startFeature('place'), '', m, 'Print'), C('Open in slicer', () => this.sendToSlicer(), '', m, 'Print'), C('Versions…', () => this.versionsDialog(), '', m, 'Manage'),
        C('Measure / tape', () => this.startMeasure(), 'M', m, 'Inspect'), C('Push/Pull', () => this.startPushPull(), 'P', m, 'Create'), C('Draw a rectangle on a face', () => this.startDraw('rect2'), 'R', m, 'Draw'), C('Draw a circle on a face', () => this.startDraw('circle'), 'C', m, 'Draw'), C('Draw lines on a face', () => this.startDraw('poly'), 'L', m, 'Draw'), C('Join components', () => this.joinComponents(), '', m, 'Assemble'), C('Explode component', () => this.explodeComponent(), '', m, 'Assemble'),
        C('Delete all guides', () => this.editAnnotations((B) => { B.guides = []; B.dims.forEach((d) => delete d.gp); }), '', m && !!this.doc.annotations?.guides?.length, 'Inspect'),
        C(this.settings.showGuides === false ? 'Show guides and measurements' : 'Hide guides and measurements', () => { this.settings.showGuides = this.settings.showGuides === false; this.saveSettings(); this.renderAnnotations(); }, '', true, 'Inspect'), C('Section view', () => this.toggleSection(), '', m || this.mode === 'measure', 'Inspect'), C('Overhang analysis', () => this.toggleOverhang(), '', true, 'Inspect'),
        C('Parameters…', () => this.paramsDialog(), 'Shift+P', m, 'Manage'), C('Appearance / colour…', () => this.appearanceDialog(), '', m, 'Manage'),
        C('Export STL', () => this.exportAs('stl'), '', m, 'Export'), C('Export 3MF', () => this.exportAs('3mf'), '', m, 'Export'), C('Export STEP', () => this.exportAs('step'), '', m, 'Export'), C('Save image (PNG)', () => this.saveImage(), '', true, 'Export'),
        C('Home view', () => this.homeView(), '', true, 'View'), C('Fit all', () => this.vp.cam.fit(this.vp.meshData?.bounds), 'F6', true, 'View'),
        C('Top view', () => this.vp.cam.viewFrom([0, 0, 1], [0, 1, 0]), '', true, 'View'), C('Front view', () => this.vp.cam.viewFrom([0, -1, 0]), '', true, 'View'), C('Right view', () => this.vp.cam.viewFrom([1, 0, 0]), '', true, 'View'),
        C('Toggle perspective / orthographic', () => { this.settings.perspective = !this.settings.perspective; this.saveSettings(); this.renderViewButtons(); }, '', true, 'View'),
        ...STYLES.map(([k, l]) => C(`Visual style: ${l}`, () => { this.settings.style = k; this.saveSettings(); this.renderViewButtons(); }, '', true, 'View')),
        C('Render view (live photo-real view you can orbit)', () => this.toggleRenderView(), '', m, 'Render'),
        C('Render (save photo-realistic image)…', () => this.renderImageDialog(), '', m, 'Render'),
        C('Workspace: Design (3D parts)', () => this.setWorkspace('design'), '', true, 'Workspace'),
        C('Workspace: Electronics — network designer', () => this.setWorkspace('electronics', 'network'), '', true, 'Workspace'),
        C('Workspace: Electronics — circuit designer', () => this.setWorkspace('electronics', 'circuit'), '', true, 'Workspace'),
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
        [`Modelling — ${presetRows(this.keyPreset()).label} keys (change in Settings)`, [...presetRows(this.keyPreset()).model, ['Ctrl+A', 'Select all parts'], ['Ctrl+C / Ctrl+V', 'Copy selected parts / paste a copy (click to place, or type x,y,z)'], ['Delete', 'Delete selected parts'], ['Rotate: X / Y / Z buttons or ← → ↑', 'Rotate about the X / Y / Z axis — or type an angle to turn the selected part about its centre'], ['Double-click a part', 'Select the whole part'], ['Drag a box', '→ window (inside only) · ← crossing (touching)'], ['Double-click history', 'Edit feature'], ['Enter / Esc', 'OK / cancel a dialog']]],
        ['Move · Rotate · Scale', [['Click, click', 'From point, to point (or press, drag, release)'], ['→ ← ↑', 'Lock to the red X / green Y / blue Z axis (↓ unlocks)'], ['Ctrl (tap)', 'Copy instead of move'], ['Type + Enter', 'Distance · x,y,z · angle · scale factor, 50% or 40mm'], ['x5 / /5 after a copy', '5 copies at that spacing / 5 copies dividing it'], ['Alt', 'No angle / scale snapping'], ['Esc', 'Cancel the operation, then the tool']]],
        ['Sketch', [...Object.entries(KEYMAPS[this.keyPreset()].sketch).filter(([k]) => k !== ' ').map(([k, t]) => [k.toUpperCase(), { '@dimension': 'Dimension', '@hole': 'Toggle hole / profile', '@pushpull': 'Finish and Push/Pull', '@extrude': 'Finish and Extrude', '@palette': 'Command search', poly: 'Line / polyline', rect2: 'Rectangle', circle: 'Circle', arc: 'Arc (start, end, bulge)', polygon: 'Polygon', text: 'Text', path: 'Path (open, for sweeps)', spline: 'Spline', offset: 'Offset', trim: 'Trim', project: 'Project body edges' }[t] || t]), ['A while drawing a line', 'Switch to tangent arcs'], ['Drag a vertex', 'Reshape (respects constraints)'], ['Drag', 'Move a shape (Alt: no snap)'], ['Arrows', 'Nudge by grid (Shift ×10, Alt ×0.1)'], ['Ctrl+D', 'Duplicate shape'], ['Click a dimension', 'Edit it in place'], ['Enter', 'Finish sketch'], ['Esc', 'Cancel tool / deselect / finish']]],
        ['Measure (M)', [['T / D', 'Switch Tape / Object · Dimension'], ['Ctrl (tap)', 'Tape: guides on / measure only'], ['Drag a guide or dimension', 'Move it (snaps); type a number after for an exact move'], ['Click', 'Add a point (snaps to corners, midpoints, centres, faces, grid)'], ['Type + Enter', 'Guide point at an exact length'], ['→ ← ↑', 'Lock to X / Y / Z'], ['Shift', 'Lock to the nearest axis'], ['X / Y / Z', 'Lock to an axis'], ['Alt', 'Free point (no grid snap)'], ['Backspace', 'Undo point'], ['Esc', 'Clear / finish']]],
        ['Electronics', [['N / C', 'Network / circuit designer'], ['W', 'Connect devices (network) · draw wires (circuit)'], ['T', 'Trace the path between two devices'], ['R', 'Rotate part (also while placing)'], ['/', 'Flip the bend of the wire being drawn'], ['F5', 'Live simulation on / off'], ['Click a switch', 'Toggle it (hold a push button)'], ['Shift + place', 'Keep placing the same part'], ['Ctrl+D / Ctrl+A', 'Duplicate / select all'], ['Space or right drag', 'Pan']]],
        ['Mouse', [['Middle drag', this.vp.cam.preset === 'fusion' ? 'Pan (Shift: orbit)' : 'Orbit (Shift: pan)'], ['Right drag', 'Pan (Shift: orbit)'], ['Left drag', this.settings.leftOrbit ? 'Orbit (Shift: pan)' : 'Selection box (Orbit / Pan / Zoom tools: navigate)'], ['Wheel', 'Zoom at cursor'], ['Double-click wheel', this.vp.cam.preset === 'fusion' ? 'Fit all' : 'Centre the view there']]],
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
      const before = { color: this.doc.appearance?.color || '#b8c4d0', material: this.doc.appearance?.material || 'pla' };
      let cur = { ...before };
      const show = () => {
        this.vp.setMaterial(cur.material); this.vp.setBodyColor(parseInt(cur.color.slice(1), 16));
        for (const s2 of sw.children) s2.classList.toggle('on', s2.dataset.c === cur.color);
        for (const m of mats.children) m.classList.toggle('on', m.dataset.k === cur.material);
        input.value = cur.color;
      };
      const mats = el('div', { class: 'mats' });
      for (const [k, m] of Object.entries(MATERIALS)) {
        const c = m.color || cur.color;
        const metal = m.metalness > 0.5;
        const ball = el('span', { class: 'ball', style: { background: `radial-gradient(circle at 32% 28%, #fff ${metal ? 2 : 0}%, ${c} ${metal ? 22 : 38}%, ${shade(c, metal ? -0.55 : -0.35)} 100%)`, opacity: m.opacity ? 0.6 : 1 } });
        const b = el('button', { class: 'mat', 'data-k': k, title: m.label }, ball, el('span', { text: m.label }));
        b.addEventListener('click', () => { cur.material = k; if (m.color) cur.color = m.color; show(); });
        mats.append(b);
      }
      const sw = el('div', { class: 'swatches' });
      for (const c of SWATCHES) { const b = el('button', { class: 'sw', 'data-c': c, style: { background: c }, title: c }); b.addEventListener('click', () => { cur.color = c; show(); }); sw.append(b); }
      const input = el('input', { type: 'color', value: before.color });
      input.addEventListener('input', () => { cur.color = input.value; show(); });
      const box = el('div', {}, el('p', { class: 'note', text: 'Material and colour — saved with the design and used for the view, screenshots and renders (STL has no colour).' }), mats,
        el('div', { class: 'sub', text: 'Colour' }), sw, el('div', { class: 'row' }, el('label', { text: 'Custom' }), input));
      show();
      const ok = await this.modal('Material', box, [{ label: 'Cancel', value: false, cancel: true }, { label: 'OK', value: true, primary: true }]);
      if (!ok) { this.vp.setMaterial(before.material); this.vp.setBodyColor(parseInt(before.color.slice(1), 16)); return; }
      this.doc.appearance = { ...(this.doc.appearance || {}), color: cur.color, material: cur.material };
      this.commit();
    },

    // ======================================================== render
    renderTo(opts) { return renderImage(this.vp, opts); },
    // Render view: the main view becomes a live photo-real render you can orbit, pan and zoom
    toggleRenderView(on = !this.vp.renderView) {
      const vp = this.vp;
      if (on) {
        if (this.mode !== 'model' || !vp.meshData) { this.toast('Make a part first — then Render', 'warn'); return false; }
        const o = this._rvOpts || (this._rvOpts = { background: 'studio', edges: false });
        if (!vp.setRenderView(true, { ...o })) { this.toast('Render view is not available on this graphics card', 'error'); return false; }
        this.clearSel?.();
        this.showRenderBar();
      } else {
        if (vp.renderView) vp.setRenderView(false);
        this._rvBar?.remove(); this._rvBar = null;
      }
      this.renderRibbon();
      return vp.renderView;
    },
    showRenderBar() {
      const vp = this.vp;
      this._rvBar?.remove();
      const o = this._rvOpts;
      const prog = el('span', { class: 'rv-prog', text: 'Rendering…' });
      const bg = el('select', { title: 'Background' }, ...[['studio', 'Studio'], ['white', 'White'], ['grey', 'Grey'], ['dark', 'Dark']].map(([v, t]) => el('option', { value: v, text: t, selected: o.background === v })));
      bg.addEventListener('change', () => { o.background = bg.value; vp.setRenderView(true, { ...o }); });
      const ed = el('label', { class: 'rv-chk', title: 'Show the part\'s edges' }, el('input', { type: 'checkbox', checked: !!o.edges }), el('span', { text: 'Edges' }));
      ed.firstChild.addEventListener('change', (e) => { o.edges = e.target.checked; vp.setRenderView(true, { ...o }); });
      const save = el('button', { class: 'btn', text: 'Save image…', title: 'Render a high-resolution PNG of this view' });
      save.addEventListener('click', () => this.renderImageDialog());
      const exit = el('button', { class: 'btn primary', text: 'Exit render', title: 'Back to modelling (Esc)' });
      exit.addEventListener('click', () => this.toggleRenderView(false));
      const bar = this._rvBar = el('div', { class: 'rv-bar' }, el('b', { text: 'Render view' }), el('span', { class: 'rv-hint', text: 'Drag to orbit · scroll to zoom' }), prog, bg, ed, save, exit);
      for (const ev of ['pointerdown', 'wheel', 'dblclick']) bar.addEventListener(ev, (e) => e.stopPropagation());
      vp.container.append(bar);
      vp.onRenderProgress = (n, max) => {
        if (!this._rvBar) return;
        if (n < 0) { this.toggleRenderView(false); return; }
        prog.textContent = n >= max ? 'Done' : `Refining ${Math.round(n / max * 100)}%`;
        prog.classList.toggle('done', n >= max);
      };
    },
    async renderImageDialog() {
      if (this.vp.renderView) {
        // the offline render sets the scene up itself: step out of the live view while it runs
        this.vp.setRenderView(false);
        try { return await this.renderImageDialog(); } finally { if (this._rvBar && this.mode === 'model' && this.vp.meshData) this.vp.setRenderView(true, { ...this._rvOpts }); }
      }
      if (this.mode !== 'model' || !this.vp.meshData) { this.toast('Make a part first — then Render', 'warn'); return; }
      const o = this._renderOpts || (this._renderOpts = { size: 'fhd', quality: 'high', background: 'studio', shadows: true, edges: false });
      const fields = [
        { k: 'size', label: 'Size', type: 'select', options: [['view', 'Same as view (×2)'], ['fhd', '1920 × 1080'], ['qhd', '2560 × 1440'], ['uhd', '3840 × 2160 (4K)'], ['sq', '2048 × 2048 square']] },
        { k: 'quality', label: 'Quality', type: 'seg', options: [['draft', 'Draft'], ['high', 'High'], ['best', 'Best']] },
        { k: 'background', label: 'Background', type: 'select', options: [['studio', 'Studio (light)'], ['white', 'White'], ['grey', 'Grey'], ['dark', 'Dark'], ['transparent', 'Transparent (PNG)']] },
        { k: 'shadows', label: 'Soft shadows', type: 'check' },
        { k: 'edges', label: 'Show edges', type: 'check' },
      ];
      const box = el('div', {}, el('p', { class: 'note', text: 'Renders the current view with soft area-light shadows, ambient occlusion, studio reflections and anti-aliasing. Change the material with Manage → Material.' }));
      renderForm(box, o, fields, () => {});
      const go = await this.modal('Render', box, [{ label: 'Cancel', value: false, cancel: true }, { label: 'Render', value: true, primary: true }]);
      if (!go) return;
      const vw = this.vp.container.clientWidth, vh = this.vp.container.clientHeight;
      const [W, H] = { view: [vw * 2, vh * 2], fhd: [1920, 1080], qhd: [2560, 1440], uhd: [3840, 2160], sq: [2048, 2048] }[o.size] || [1920, 1080];
      const samples = { draft: 16, high: 64, best: 160 }[o.quality] || 64;
      $('#busy').hidden = false; $('#busy-text').textContent = 'Rendering…';
      let canvas = null;
      const t0 = performance.now();
      try {
        canvas = await renderImage(this.vp, { width: Math.round(W), height: Math.round(H), samples, background: o.background, shadows: o.shadows, edges: o.edges,
          onProgress: (i, n) => { $('#busy-text').textContent = `Rendering… ${Math.round(i / n * 100)}%`; } });
      } catch (e) { this.toast('Render failed: ' + e.message, 'error'); return; } finally { $('#busy').hidden = true; $('#busy-text').textContent = 'Rebuilding…'; }
      if (!canvas) return;
      const url = canvas.toDataURL('image/png');
      this._lastRender = url;
      const img = el('img', { class: 'render-out', src: url, alt: 'Render' });
      const info = el('p', { class: 'note', text: `${canvas.width} × ${canvas.height} px · ${samples} samples · ${((performance.now() - t0) / 1000).toFixed(1)} s` });
      const save = await this.modal('Render', el('div', {}, img, info), [{ label: 'Close', value: false, cancel: true }, { label: 'Render again…', value: 'again' }, { label: 'Save PNG', value: true, primary: true }]);
      if (save === 'again') return this.renderImageDialog();
      if (!save) return;
      try {
        const p = await host.exportFile({ suggestedName: `${this.docName} render.png`, ext: 'png', data: dataUrlBytes(url) });
        if (p) this.toast(`Saved ${String(p).split(/[\\/]/).pop()}`);
      } catch (e) { this.toast('Could not save the image: ' + e.message, 'error'); }
    },

    // ======================================================== import
    importFile() {
      if (!this.readyToImport()) return;
      const i = el('input', { type: 'file', accept: '.3mf,.stl,.step,.stp' });
      i.onchange = () => { const f = i.files[0]; if (f) this.importBlobFile(f); };
      i.click();
    },
    // the Design Studio must be showing and idle (tools are left; a sketch or dialog must be finished first)
    readyToImport() {
      if (this.section !== 'design' || this._pageOpen || this.workspace !== 'design') this.nav('design');
      this.leaveTools?.();
      if (this.mode !== 'model') { this.toast(this.mode === 'sketch' ? 'Finish the sketch first, then import' : 'Finish (OK) or cancel the open dialog first, then import', 'warn'); return false; }
      return true;
    },
    async importBlobFile(f) {
      const ext = f.name.split('.').pop().toLowerCase();
      const format = { stl: 'stl', '3mf': '3mf', step: 'step', stp: 'step' }[ext];
      if (!format) { this.toast(ext === 'lcad' ? 'That is a LinesCAD project — use Open (Ctrl+O)' : 'Import takes 3MF, STL or STEP files', 'error'); return; }
      if (f.size > 60e6) { this.toast('That file is too large to import (60 MB limit)', 'error'); return; }
      if (!this.readyToImport()) return;
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (this.mode !== 'model') return;
      const id = newId('b');
      this.doc.blobs = this.doc.blobs || {};
      const orig = this.hist[this.hIdx];
      this.doc.blobs[id] = { format, name: f.name, data: b64FromBytes(bytes) };
      this.hideWelcome();
      this.startFeature('import', { blob: id, name: f.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Import' }, orig);
      if (this.mode !== 'dialog') { delete this.doc.blobs[id]; return; }
      if (format !== 'step') this.toast('Meshes (3MF / STL) import as faceted solids — fine to cut, join and export; fillets on them may fail' + (f.size > 1e6 ? '. A detailed mesh like this one takes a minute or two to convert.' : ''), 'warn');
    },
    // drag a 3MF / STL / STEP file onto the window to import it
    installFileDrop() {
      const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
      window.addEventListener('dragover', (e) => { if (!files(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; document.body.classList.add('file-drag'); });
      window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('file-drag'); });
      window.addEventListener('drop', (e) => {
        if (!files(e)) return;
        e.preventDefault(); document.body.classList.remove('file-drag');
        const f = e.dataTransfer.files[0]; if (f) this.importBlobFile(f);
      });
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
    // Tape (SketchUp-style): click two points → the length shows in the measurements box (nothing kept; a free
    // end leaves a guide point unless Ctrl switched to measure only); click an edge, the X/Y
    // axis, a bed edge or a guide and move away → a parallel guide line follows the cursor (click or type
    // the offset + Enter). Guides and kept measurements live in doc.annotations, so they are saved,
    // undoable and used as snap points by the tape and the sketch tools.
    startMeasure() {
      if (this.mode !== 'model') return;
      this.clearSel();
      this.mode = 'measure';
      const mode = this._measureMode || 'tape';
      this.measure = { mode: this.vp.meshData ? mode : 'tape', picks: [], mesh: this.vp.meshData, start: null, hover: null, lock: null, typed: '', last: null, hot: null, guidePrev: null, gmode: 'line', woke: [] };
      this.showVCB(); this._vcb.label.textContent = 'Length'; this.setVCB('');
      this.renderRibbon();
      this.measureHint();
      this.refreshMeasure();
      this.renderAnnotations();
    },
    measureHint() {
      const m = this.measure; if (!m) return;
      if (m.mode === 'object') { this.setHint('Object: click a vertex, edge or face · click a second one for the distance between them · Esc to finish'); return; }
      if (m.mode === 'dim') {
        this.setHint(m.da && m.db ? 'Move to place the dimension line — click, or type the offset + Enter · Esc cancel'
          : m.da ? 'Click the second point · Esc cancel'
            : 'Dimension: click an edge (whole edge) or two points, then move out and click to place the dimension line · drag a dimension or guide to move it');
        return;
      }
      const g = m.gmode !== 'measure';
      const next = { line: 'guide points', point: 'measure only', measure: 'guide lines' }[m.gmode];
      const ctrl = `Ctrl = ${next} (now: ${{ line: 'guide lines', point: 'guide points', measure: 'measure only' }[m.gmode]})`;
      if (m.start?.src) this.setHint(g ? `Guide line parallel to the ${m.start.src.what}: move away and click — or type the distance + Enter · ${ctrl} · Esc cancel` : `Measuring from the ${m.start.src.what}: move to a point and click · ${ctrl} · Esc cancel`);
      else if (m.start) this.setHint(g ? `Move in any direction (it locks onto the red / green / blue axis when lined up) and click — ${m.gmode === 'line' ? 'a guide line is laid through both points' : 'a guide point is placed'} unless you end on a corner or edge · type a distance + Enter · arrows lock an axis · ${ctrl} · Esc cancel` : `Click the second point — the length shows in the Length box · arrows lock an axis · ${ctrl} · Esc cancel`);
      else this.setHint(g ? `Tape (${m.gmode === 'line' ? 'guide lines' : 'guide points'}): start on any point — a corner, a guide, a guide crossing, a face, anywhere — or on an edge and move away for a parallel guide · ${ctrl} · hover a guide + Delete removes it` : `Tape (measure only): click two points — nothing is added to the model · ${ctrl}`);
    },
    setMeasureMode(mode) {
      const m = this.measure; if (!m) return;
      if (mode === 'object' && !this.vp.meshData) { this.toast('Object measuring needs a body — use Tape to measure in space'); return; }
      m.mode = this._measureMode = mode;
      m.picks = []; m.hover = null; m.typed = ''; m.lock = null; m.start = null; m.guidePrev = null; m.hot = null; m.da = null; m.db = null; m.offPrev = null;
      this.vp.setCursorPoint(null); this.vp.setMeasure(null); this.vp.setLabels([]);
      this.measureHint(); this.refreshMeasure(); this.updateHighlight(); this.renderAnnotations();
    },
    endMeasure() {
      this.measure = null; this.hideVCB();
      if (this.mode === 'measure') this.mode = 'model';
      this.vp.setMeasure(null); this.vp.setLabels([]); this.vp.setCursorPoint(null);
      this.hidePanel(); this.setHint(''); this.renderRibbon(); this.updateHighlight(); this.renderAnnotations();
    },

    // ---- guides + kept measurements (doc.annotations)
    renderAnnotations(preview) {
      const A = this.doc.annotations || {};
      const guides = [...(A.guides || [])];
      const dims = (A.dims || []).map((d) => ({ ...d, text: `${fmt(V.dist(d.a, d.b), 2)} mm` }));
      if (preview?.kind === 'dim') dims.push({ ...preview, id: '__preview', text: `${fmt(V.dist(preview.a, preview.b), 2)} mm` });
      else if (preview) guides.push({ ...preview, id: '__preview' });
      const show = this.settings.showGuides !== false || this.mode === 'measure';
      this.vp.setAnnotations({ guides, dims, hot: preview ? '__preview' : this.measure?.hot || null, show });
    },
    editAnnotations(fn) {
      const A = this.doc.annotations || {};
      const B = { guides: (A.guides || []).map((g) => ({ ...g })), dims: (A.dims || []).map((d) => ({ ...d })) };
      const r = fn(B);
      if (!B.guides.length && !B.dims.length) delete this.doc.annotations; else this.doc.annotations = B;
      this.commit();
      return r;
    },
    removeAnnotation(id) {
      this.editAnnotations((B) => { B.guides = B.guides.filter((g) => g.id !== id); B.dims = B.dims.filter((d) => d.id !== id && d.gp !== id); });
      if (this.measure) { this.measure.hot = null; if (this.measure.last?.id === id) this.measure.last = null; }
    },
    describeGuide(g) {
      const f2 = (v) => fmt(v, 2);
      if (g.kind === 'point') return `Guide point  ${g.p.map(f2).join(', ')}`;
      const ax = g.d.map(Math.abs), k = ax.indexOf(Math.max(...ax));
      if (ax[k] > 0.999999) {
        const other = [0, 1, 2].filter((i) => i !== k).map((i) => `${'xyz'[i]} = ${f2(g.p[i])}`).join(', ');
        return `Guide ∥ ${'XYZ'[k]}  (${other})`;
      }
      return `Guide line through ${g.p.map(f2).join(', ')}`;
    },

    // ---- tape
    tapeStep() { return [0.1, 0.5, 1, 5, 10, 50, 100].find((x) => x >= this.vp.cam.unitsPerPixel * 6) || 100; },
    tapeLoose(q) { return !q || q === 'ground' || q === 'level' || q === 'space' || q === 'face' || q === 'typed' || /^grid|axis|^on /.test(q); },
    tapeAxis(ev) {
      const m = this.measure, last = m.start?.p;
      if (!last || m.start.src) return null;
      let k = m.lock;
      if (k == null && ev?.shiftKey && m.hover) {
        const d = V.sub(m.hover.free || m.hover.point, last).map(Math.abs);
        k = d.indexOf(Math.max(...d));
      }
      return k == null ? null : { k, o: last, n: [0, 1, 2].map((i) => (i === k ? 1 : 0)) };
    },
    tapeSnap(ev) {
      const m = this.measure, last = m.start?.p || null;
      const markers = (this.doc.annotations?.dims || []).flatMap((d) => [d.a, d.b]);
      const free = this.vp.snapPoint(ev, { from: last, markers, centres: m.woke });
      // SketchUp: hovering a circle's edge wakes up its centre, which then snaps from further away
      const e = free?.snap === 'edge' && free.index != null ? this.vp.meshData?.edgeInfo[free.index] : null;
      if (e?.c && e.r && !m.woke.some((c) => V.dist(c, e.c) < 1e-6)) { m.woke = [e.c, ...m.woke].slice(0, 4); }
      // drawn lines and circles (sketches not yet built into the part) snap too, as in the draw tools
      const both = this.pickSnap(ev, free);
      let h = both ? { ...both, free: (free || both).point } : null;
      const ax = this.tapeAxis(ev);
      if (ax && h) {
        const free = h;
        const a = this.vp.snapPoint(ev, { axis: ax });
        const loose = (q) => q === 'ground' || q === 'level' || q === 'space' || /^grid/.test(q);
        const t = V.dot(V.sub(free.point, ax.o), ax.n);
        const onAxis = !loose(free.snap) ? V.add(ax.o, V.mul(ax.n, t)) : a.point;
        h = { point: onAxis, snap: !loose(free.snap) ? `${free.snap} on ${'XYZ'[ax.k]}` : `${'XYZ'[ax.k]} axis`, free: free.point, axis: ax.k };
      }
      return h;
    },
    // a straight line the pointer is on that a parallel guide can be offset from: body edge, guide, X/Y axis, bed edge
    tapeSource(h, ev) {
      if (!h) return null;
      const md = this.vp.meshData;
      if (h.snap === 'on line' && h.dir) return h.circle ? { d: h.dir, what: 'circle' } : { d: h.dir, what: 'edge' };
      if (h.snap === 'edge' && md && h.index != null) {
        const e = md.edgeInfo[h.index];
        if (e?.type === 'LINE' && V.dist(e.a, e.b) > 1e-6) return { d: V.norm(V.sub(e.b, e.a)), what: 'edge' };
        // a circle / arc: the guide runs along its tangent at the clicked point (SketchUp's circles are
        // polygons, so this is the segment you clicked), offset at 90° from it
        if (e?.c && e.ax && h.point) {
          const rad = V.sub(h.point, e.c);
          const t = V.cross(e.ax, rad);
          if (V.len(t) > 1e-9) return { d: V.norm(t), what: 'circle' };
        }
        return null;
      }
      if (h.snap === 'on guide' && h.guide) { const g = (this.doc.annotations?.guides || []).find((x) => x.id === h.guide); if (g?.kind === 'line') return { d: g.d, what: 'guide' }; }
      if (!/^grid|ground|level/.test(h.snap)) return null;
      const P = this.vp.rayPlane(ev, [0, 0, 0], [0, 0, 1]); if (!P) return null;
      const lines = [{ o: [0, 0, 0], d: [1, 0, 0], what: 'X axis' }, { o: [0, 0, 0], d: [0, 1, 0], what: 'Y axis' }];
      const bed = this.settings.showBed !== false && !this._gridOff ? this.settings.bed : null;
      if (bed) {
        const w = bed.w / 2, dd = bed.d / 2;
        lines.push({ o: [0, -dd, 0], d: [1, 0, 0], what: 'bed edge' }, { o: [0, dd, 0], d: [1, 0, 0], what: 'bed edge' }, { o: [-w, 0, 0], d: [0, 1, 0], what: 'bed edge' }, { o: [w, 0, 0], d: [0, 1, 0], what: 'bed edge' });
      }
      const [cx, cy] = this.vp.toScreen(P.point);
      let best = null, bd = 8;
      for (const L of lines) {
        const t = V.dot(V.sub(P.point, L.o), L.d);
        const q0 = V.add(L.o, V.mul(L.d, t));
        const [sx, sy] = this.vp.toScreen(q0), dist = Math.hypot(sx - cx, sy - cy);
        let q = q0;
        if (!ev.altKey) { const st = this.tapeStep(); q = q.map((v, k) => (L.d[k] ? Math.round(v / st) * st : v)); }
        if (dist < bd) { bd = dist; best = { d: L.d, what: L.what, point: q.map((v) => Math.round(v * 1e6) / 1e6) }; }
      }
      return best;
    },
    tapeHover(ev) {
      const m = this.measure; if (!m || m.mode !== 'tape') return;
      if (!m.start) {
        const h = this.tapeSnap(ev);
        const src = this.tapeSource(h, ev);
        if (h && src?.point) { h.point = src.point; h.snap = `on ${src.what}`; }
        m.hover = h ? { ...h, src } : null;
        const hot = this.vp.annoHit(ev);
        if (hot !== m.hot) { m.hot = hot; this.renderAnnotations(); }
      } else if (m.start.src || m.start.srcSaved) {
        // started on an edge / guide: moving away from it = parallel guide; moving along it = a plain
        // tape from the clicked point (guide line through both points)
        const S = m.start.src || m.start.srcSaved;
        const h0 = this.tapeSnap(ev);
        if (h0) {
          const v = V.sub(h0.point, m.start.p), al = Math.abs(V.dot(v, S.d)), pe = V.len(V.sub(v, V.mul(S.d, V.dot(v, S.d))));
          const along = al > 1e-6 && pe < 0.35 * al;
          if (along && m.start.src) { m.start.srcSaved = m.start.src; m.start.src = null; m.guidePrev = null; }
          else if (!along && !m.start.src) { m.start.src = m.start.srcSaved; m.start.srcSaved = null; }
        }
        if (!m.start.src) { m.hover = this.tapeSnap(ev); this.vp.setCursorPoint(m.hover ? m.hover.point : null); this.drawTape(); return; }
        const h = this.tapeSnap(ev);
        m.hover = h;
        const o = m.start.p, d = m.start.src.d;
        if (h) {
          const v = V.sub(h.point, o), perp = V.sub(v, V.mul(d, V.dot(v, d)));
          let dist = V.len(perp);
          const dir = dist > 1e-9 ? V.norm(perp) : m.guidePrev?.dir || null;
          if (this.tapeLoose(h.snap) && !ev.altKey) { const st = this.tapeStep(); dist = Math.round(dist / st) * st; }
          m.guidePrev = dir ? { dir, dist, p: V.add(o, V.mul(dir, dist)), d } : { dir: null, dist: 0, p: o, d };
        }
      } else m.hover = this.tapeSnap(ev);
      this.vp.setCursorPoint(m.hover ? m.hover.point : null);
      this.drawTape();
    },
    tapeClick(ev) {
      const m = this.measure;
      this.tapeHover(ev);
      if (!m.start) {
        if (m.hot && !m.hover) return;
        if (!m.hover) return;
        m.start = { p: m.hover.point, snap: m.hover.snap, src: m.hover.src || null, face: m.hover.snap === 'face' ? m.hover.index : null }; m.result = null;
        m.typed = ''; m.last = null; m.guidePrev = null; m.lock = m.start.src ? null : m.lock;
        if (m.hot) { m.hot = null; this.renderAnnotations(); }
        this.measureHint(); this.refreshMeasure();
        return;
      }
      this.tapeFinish();
    },
    tapeFinish() {
      const m = this.measure, st = m.start; if (!st) return;
      if (st.src && m.gmode === 'measure') {
        const g = m.guidePrev; if (!g) return;
        this.showResult(g.dist, `from the ${st.src.what}`);
      } else if (st.src) {
        const g = m.guidePrev; if (!g) return;
        const p = g.p.map((v) => Math.round(v * 1e6) / 1e6);
        const id = newId('g');
        this.editAnnotations((B) => B.guides.push({ id, kind: 'line', p, d: g.d }));
        m.last = g.dir ? { kind: 'guide', id, o: st.p, dir: g.dir } : null;
        this.toast(`Guide line placed ${fmt(g.dist, 2)} mm from the ${st.src.what}`);
      } else {
        const end = m.hover?.point; if (!end) return;
        if (V.dist(st.p, end) < 1e-6) { m.start = null; this.measureHint(); this.refreshMeasure(); return; }
        // SketchUp: measuring leaves nothing behind — the length goes to the measurements box;
        // ending in free space (with guides on) places a guide point there
        const a = st.p.map((v) => Math.round(v * 1e6) / 1e6), b = end.map((v) => Math.round(v * 1e6) / 1e6);
        const dist = V.dist(a, b);
        if (m.gmode !== 'measure') {
          // guide lines: a dashed line through the end point at 90° to the tape (SketchUp), plus a guide point
          // there when it ends in free space; guide points: just the point, with a leader back to the start
          const id = newId('g'), dir = V.norm(V.sub(b, a)), loose = this.tapeLoose(m.hover.snap);
          const pd = m.gmode === 'line' ? this.perpGuideDir(st, b).map((v) => Math.round(v * 1e9) / 1e9) : null;
          const lid = pd && !this.lineExists(b, V.add(b, pd)) ? newId('g') : null;
          const pid = loose || m.gmode === 'point' ? id : null;
          if (lid || pid) this.editAnnotations((B) => {
            if (lid) B.guides.push({ id: lid, kind: 'line', p: b, d: pd });
            if (pid) B.guides.push({ id, kind: 'point', p: b, ...(m.gmode === 'point' ? { from: a } : {}) });
          });
          m.last = { kind: 'gpoint', id: pid, lid, a, dir, pd };
          this.showResult(dist, lid ? '— guide line placed at 90° (type a length + Enter to move it)' : pid ? '— guide point placed (type a length + Enter to move it)' : '', loose ? null : V.sub(b, a));
        } else { m.last = null; this.showResult(dist, '', V.sub(b, a)); }
      }
      m.start = null; m.typed = ''; m.guidePrev = null; m.lock = null;
      this.vp.setMeasure(null);
      this.measureHint(); this.refreshMeasure(); this.renderAnnotations();
    },
    // Enter after typing: exact offset / length now, or resize the one just made (SketchUp's VCB)
    // SketchUp tape from a point: the guide goes through the end point at 90° to the tape — parallel to a
    // straight line of the part (or a guide) through the start that is square to the tape, else in the start
    // face, else along the axis square to the tape that shows best on screen
    perpGuideDir(st, b) {
      const a = st.p, dir = V.norm(V.sub(b, a));
      const me = this.vp.camera.matrixWorld.elements, view = V.norm([-me[8], -me[9], -me[10]]);
      const square = (u) => { const w = V.sub(u, V.mul(dir, V.dot(u, dir))); return V.len(w) > 0.95 ? V.norm(w) : null; };
      const vis = (u) => 1 - Math.abs(V.dot(u, view));
      let best = null, bs = -1;
      const onSeg = (q, e) => { const L = V.dist(e.a, e.b); if (L < 1e-9) return false; const u = V.norm(V.sub(e.b, e.a)), w = V.sub(q, e.a), t = V.dot(w, u); return t > -1e-5 && t < L + 1e-5 && V.len(V.sub(w, V.mul(u, t))) < 1e-4; };
      for (const e of this.vp.meshData?.edgeInfo || []) {
        if (e.type !== 'LINE' || !e.a || !e.b || !onSeg(a, e)) continue;
        const u = square(V.norm(V.sub(e.b, e.a))); if (u && vis(u) + 1 > bs) { bs = vis(u) + 1; best = u; }
      }
      for (const g of this.doc.annotations?.guides || []) {
        if (g.kind !== 'line') continue;
        const w = V.sub(a, g.p); if (V.len(V.sub(w, V.mul(g.d, V.dot(w, g.d)))) > 1e-4) continue;
        const u = square(g.d); if (u && vis(u) + 1 > bs) { bs = vis(u) + 1; best = u; }
      }
      if (best) return best;
      const fn = st.face != null ? this.vp.meshData?.faceInfo[st.face]?.n : null;
      if (fn && Math.abs(V.dot(fn, dir)) < 0.9) { const u = V.cross(fn, dir); if (V.len(u) > 1e-6) return V.norm(u); }
      for (const ax of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) { const u = square(ax); if (u && vis(u) > bs) { bs = vis(u); best = u; } }
      if (best) return best;
      const u = V.cross(dir, Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
      return V.norm(u);
    },
    // is there already a guide line through both points? (then a second one would be invisible)
    lineExists(a, b) {
      const d = V.norm(V.sub(b, a));
      const onLine = (o, u, q) => { const w = V.sub(q, o); return V.len(V.sub(w, V.mul(u, V.dot(w, u)))) < 1e-5; };
      return (this.doc.annotations?.guides || []).some((g) => g.kind === 'line' && Math.abs(Math.abs(V.dot(g.d, d)) - 1) < 1e-6 && onLine(g.p, g.d, a));
    },
    tapeTyped() {
      const m = this.measure;
      const len = Number(String(m.typed).replace(',', '.'));
      if (!Number.isFinite(len)) { this.toast('Type a distance in mm, e.g. 25.4'); return; }
      if (m.mode === 'dim' && m.da && m.db) {
        const dir = m.offPrev?.dir;
        if (!dir) { this.toast('Move the cursor to the side the dimension should go, then press Enter'); return; }
        m.offPrev = { dir, len: Math.abs(len), off: V.mul(dir, len) };
        this.dimFinish(); return;
      }
      if (m.start?.src) {
        const g = m.guidePrev;
        if (!g?.dir) { this.toast('Move the cursor to the side the guide should go, then press Enter'); return; }
        m.guidePrev = { ...g, dist: Math.abs(len), p: V.add(m.start.p, V.mul(V.mul(g.dir, Math.sign(len) || 1), Math.abs(len))) };
        this.tapeFinish(); return;
      }
      if (m.start && m.gmode === 'measure') { this.toast('Measure only: Ctrl switches guides back on to place a point at a typed distance'); m.typed = ''; return; }
      if (m.start) {
        if (len === 0) { this.toast('Type a length other than 0'); return; }
        const last = m.start.p;
        let dir = null;
        if (m.lock != null) { dir = [0, 1, 2].map((i) => (i === m.lock ? 1 : 0)); if (m.hover && V.dot(V.sub(m.hover.point, last), dir) < 0) dir = V.mul(dir, -1); }
        else if (m.hover && V.len(V.sub(m.hover.point, last)) > 1e-9) dir = V.norm(V.sub(m.hover.point, last));
        if (!dir) { this.toast('Move the cursor to show the direction, then press Enter'); return; }
        m.hover = { point: V.add(last, V.mul(dir, len)), snap: 'typed' };
        this.tapeFinish(); return;
      }
      const L = m.last;
      if (!L) { this.toast('Click a start point first'); return; }
      if (L.kind === 'moved') {
        // exact distance for the drag just made: from where the item was, along the drag direction
        this.editAnnotations((B) => {
          const g = B.guides.find((x) => x.id === L.id), d = B.dims.find((x) => x.id === L.id);
          if (g) g.p = V.add(L.from, V.mul(L.dir, len)).map((v) => Math.round(v * 1e6) / 1e6);
          if (d) d.off = V.add(L.from, V.mul(L.dir, len)).map((v) => Math.round(v * 1e6) / 1e6);
        });
        this.toast(`Moved ${fmt(len, 2)} mm`); m.typed = ''; this.refreshMeasure(); return;
      }
      if (L.kind === 'dimoff') {
        this.editAnnotations((B) => { const d = B.dims.find((x) => x.id === L.id); if (d) d.off = V.mul(L.dir, len).map((v) => Math.round(v * 1e6) / 1e6); });
        this.toast(`Dimension line set ${fmt(len, 2)} mm out`); m.typed = ''; this.refreshMeasure(); return;
      }
      if (L.kind === 'gpoint') {
        if (len === 0) return;
        const p = V.add(L.a, V.mul(L.dir, len)).map((v) => Math.round(v * 1e6) / 1e6);
        this.editAnnotations((B) => { for (const g of B.guides) if (g.id === L.id || g.id === L.lid) g.p = p; });
        this.showResult(Math.abs(len), L.lid ? '— guide line moved' : '— guide point moved'); m.typed = ''; this.refreshMeasure(); return;
      }
      if (L.kind === 'guide') {
        const p = V.add(L.o, V.mul(L.dir, len)).map((v) => Math.round(v * 1e6) / 1e6);
        this.editAnnotations((B) => { const g = B.guides.find((x) => x.id === L.id); if (g) g.p = p; });
        this.toast(`Guide moved to ${fmt(len, 2)} mm`);
      } else {
        if (len === 0) return;
        const b = V.add(L.a, V.mul(L.dir, len)).map((v) => Math.round(v * 1e6) / 1e6);
        this.editAnnotations((B) => { const d = B.dims.find((x) => x.id === L.id); if (d) d.b = b; const g = L.gp && B.guides.find((x) => x.id === L.gp); if (g) g.p = b; });
        this.toast(`Measurement changed to ${fmt(len, 2)} mm`);
      }
      m.typed = ''; this.refreshMeasure();
    },
    drawTape() {
      const m = this.measure; if (!m || m.mode !== 'tape') return;
      const labels = [];
      let live = null, liveColor, points = [];
      const st = m.start;
      if (st?.src) {
        const g = m.guidePrev;
        points = [st.p];
        if (g) {
          live = [st.p, g.p];
          this.renderAnnotations({ kind: 'line', p: g.p, d: g.d });
          labels.push({ p: g.p, text: m.typed ? `${m.typed} ↵` : `${fmt(g.dist, 2)} mm`, cls: 'meas live' });
        }
      } else if (st) {
        points = [st.p];
        if (m.hover && m.gmode === 'line' && V.dist(st.p, m.hover.point) > 1e-6) this.renderAnnotations({ kind: 'line', p: m.hover.point, d: this.perpGuideDir(st, m.hover.point) });
        if (m.hover) {
          live = [st.p, m.hover.point];
          liveColor = m.hover.axis != null ? [0xe5484d, 0x3fb950, 0x3d8bfd][m.hover.axis] : undefined;
          labels.push({ p: m.hover.point, text: `${m.typed ? m.typed + ' ↵' : fmt(V.dist(st.p, m.hover.point), 2) + ' mm'}${m.hover.snap ? ' · ' + m.hover.snap : ''}`, cls: 'meas live' });
        }
      } else if (m.hover && m.hover.snap) {
        labels.push({ p: m.hover.point, text: m.hover.src ? `${m.hover.snap} — click, move away: guide` : m.hover.snap, cls: 'meas live' });
      }
      if (m.result && !st) labels.push({ p: m.result.p, text: m.result.text, cls: 'meas' });
      for (const c of m.woke) points.push(c);
      this.vp.setMeasure({ points, live, liveColor, dashed: true });
      this.vp.setLabels(labels);
      if (st?.src && m.guidePrev) this.setVCB(m.typed || fmt(m.guidePrev.dist, 2));
      else if (st && m.hover) this.setVCB(m.typed || fmt(V.dist(st.p, m.hover.point), 2));
      else if (m.typed) this.setVCB(m.typed);
      const lv = document.getElementById('m-live');
      if (lv) {
        if (st?.src) lv.textContent = m.guidePrev ? `Offset ${fmt(m.guidePrev.dist, 3)} mm from the ${st.src.what}` : 'Move away from the line…';
        else if (st && m.hover) { const d = V.sub(m.hover.point, st.p); lv.textContent = `${fmt(V.len(d), 3)} mm  (Δ ${d.map((x) => fmt(x, 2)).join(', ')})`; }
        else lv.textContent = st ? 'Move the cursor…' : 'Click a point or a line to start';
      }
    },
    // the length of a finished measurement: measurements box + a label at the end point
    showResult(dist, note, delta) {
      const m = this.measure; if (!m) return;
      this.setVCB(fmt(dist, 2));
      const end = m.hover?.point || m.guidePrev?.p;
      m.result = end ? { p: end, text: `${fmt(dist, 2)} mm` } : null;
      const d = delta ? `  (Δ ${delta.map((x) => fmt(x, 2)).join(', ')})` : '';
      this.toast(`Length ${fmt(dist, 2)} mm${d} ${note || ''}`.trim());
    },
    toggleTapeGuides() {
      const m = this.measure; if (!m || m.mode !== 'tape') return;
      m.gmode = { line: 'point', point: 'measure', measure: 'line' }[m.gmode] || 'line';
      this.toast({ line: 'Tape: guide lines — from a point a guide line runs through both points (Ctrl: guide points)', point: 'Tape: guide points only (Ctrl: measure only)', measure: 'Tape: measure only — nothing is added (Ctrl: guide lines)' }[m.gmode]);
      this.measureHint(); this.refreshMeasure();
    },
    measureKey(e) {
      const m = this.measure; if (!m) return false;
      const k = e.key;
      if (m.mode === 'tape' && !m.typed) {
        const ax = { ArrowRight: 0, ArrowLeft: 1, ArrowUp: 2 }[k];
        if (ax != null && m.start && !m.start.src) { m.lock = m.lock === ax ? null : ax; this.refreshMeasure(); return true; }
        if (k === 'ArrowDown' && m.lock != null) { m.lock = null; this.refreshMeasure(); return true; }
      }
      if (k === 't' || k === 'T') { this.setMeasureMode(m.mode === 'tape' ? 'object' : 'tape'); return true; }
      if (k === 'd' || k === 'D') { this.setMeasureMode(m.mode === 'dim' ? 'tape' : 'dim'); return true; }
      if (m.mode === 'object') return false;
      if (m.mode === 'dim' && !m.da && (k === 'Delete' || k === 'Backspace') && m.hot) { this.removeAnnotation(m.hot); return true; }
      if (m.mode === 'dim') {
        if (/^[0-9.,]$/.test(k) || (k === '-' && !m.typed)) { m.typed += k; this.drawDim(); this.refreshTyped(); return true; }
        if (k === 'Backspace') { if (m.typed) m.typed = m.typed.slice(0, -1); this.drawDim(); this.refreshTyped(); return true; }
        if (k === 'Enter') { if (m.typed) this.tapeTyped(); return true; }
        if (k === 'Escape') {
          if (m.typed) { m.typed = ''; this.drawDim(); this.refreshTyped(); return true; }
          if (m.da) { m.da = m.db = null; m.offPrev = null; this.renderAnnotations(); this.measureHint(); this.refreshMeasure(); return true; }
          return false;
        }
        return false;
      }
      if ((k === 'Delete' || (k === 'Backspace' && !m.typed && !m.start)) && m.hot) { this.removeAnnotation(m.hot); return true; }
      if (/^[0-9.,]$/.test(k) || (k === '-' && !m.typed)) { m.typed += k; this.drawTape(); this.refreshTyped(); return true; }
      if (k === 'Backspace') { if (m.typed) m.typed = m.typed.slice(0, -1); else if (m.start) { m.start = null; m.guidePrev = null; this.measureHint(); } this.refreshMeasure(); return true; }
      if (k === 'Enter') { if (m.typed) this.tapeTyped(); return true; }
      if (/^[xyzXYZ]$/.test(k)) { const i = 'xyz'.indexOf(k.toLowerCase()); m.lock = m.lock === i ? null : i; this.refreshMeasure(); return true; }
      if (k === 'Escape') {
        if (m.typed) { m.typed = ''; this.drawTape(); this.refreshTyped(); return true; }
        if (m.start) { m.start = null; m.guidePrev = null; m.lock = null; this.renderAnnotations(); this.measureHint(); this.refreshMeasure(); return true; }
        return false;
      }
      return false;
    },
    // ---- dimension mode (SketchUp's Dimension tool): edge or two points, then drag out the dimension line
    dimHover(ev) {
      const m = this.measure;
      if (m.da && m.db) {
        const h = this.vp.snapPoint(ev, { from: m.da });
        if (h) {
          const ab = V.norm(V.sub(m.db, m.da)), v = V.sub(h.point, m.da);
          const perp = V.sub(v, V.mul(ab, V.dot(v, ab)));
          let len = V.len(perp);
          const dir = len > 1e-9 ? V.norm(perp) : m.offPrev?.dir || null;
          if (this.tapeLoose(h.snap) && !ev.altKey) { const st = this.tapeStep(); len = Math.round(len / st) * st; }
          m.offPrev = dir ? { dir, len, off: V.mul(dir, len) } : null;
        }
        m.hover = h;
      } else {
        const h = this.tapeSnap(ev);
        m.hover = h;
        m.dimEdge = null;
        if (!m.da && h?.snap === 'edge' && h.index != null) {
          const e = this.vp.meshData?.edgeInfo[h.index];
          if (e?.type === 'LINE') m.dimEdge = [e.a, e.b];
        }
        if (!m.da) { const hot = this.vp.annoHit(ev); if (hot !== m.hot) { m.hot = hot; this.renderAnnotations(); } }
      }
      this.vp.setCursorPoint(m.hover && !(m.da && m.db) ? m.hover.point : null);
      this.drawDim();
    },
    dimClick(ev) {
      const m = this.measure;
      this.dimHover(ev);
      if (m.da && m.db) { this.dimFinish(); return; }
      if (!m.hover) return;
      if (!m.da && m.dimEdge) { [m.da, m.db] = m.dimEdge; m.offPrev = null; }
      else if (!m.da) m.da = m.hover.point;
      else { if (V.dist(m.da, m.hover.point) < 1e-6) return; m.db = m.hover.point; }
      if (m.hot) { m.hot = null; this.renderAnnotations(); }
      m.typed = ''; this.measureHint(); this.refreshMeasure();
    },
    dimFinish() {
      const m = this.measure, o = m.offPrev;
      if (!m.da || !m.db) return;
      const id = newId('m'), r6 = (p) => p.map((v) => Math.round(v * 1e6) / 1e6);
      const off = o ? r6(o.off) : [0, 0, 0];
      this.editAnnotations((B) => B.dims.push({ id, a: r6(m.da), b: r6(m.db), off }));
      m.last = o?.dir ? { kind: 'dimoff', id, dir: o.dir } : null;
      m.da = m.db = null; m.offPrev = null; m.typed = '';
      this.vp.setMeasure(null); this.vp.setLabels([]);
      this.measureHint(); this.refreshMeasure(); this.renderAnnotations();
    },
    drawDim() {
      const m = this.measure; if (!m || m.mode !== 'dim') return;
      const labels = [];
      let live = null;
      if (m.da && m.db) {
        const off = m.typed && m.offPrev?.dir ? V.mul(m.offPrev.dir, Number(m.typed) || 0) : m.offPrev?.off || [0, 0, 0];
        this.renderAnnotations({ kind: 'dim', a: m.da, b: m.db, off });
        const mid = V.add(V.mul(V.add(m.da, m.db), 0.5), off);
        labels.push({ p: mid, text: m.typed ? `offset ${m.typed} ↵` : `offset ${fmt(V.len(off), 2)} mm`, cls: 'meas live' });
        this.vp.setMeasure(null);
      } else if (m.da && m.hover) {
        live = [m.da, m.hover.point];
        labels.push({ p: m.hover.point, text: `${fmt(V.dist(m.da, m.hover.point), 2)} mm${m.hover.snap ? ' · ' + m.hover.snap : ''}`, cls: 'meas live' });
        this.vp.setMeasure({ points: [m.da], live });
      } else {
        if (m.dimEdge) this.vp.setMeasure({ points: m.dimEdge, live: m.dimEdge });
        else this.vp.setMeasure(null);
        if (m.hover?.snap) labels.push({ p: m.hover.point, text: m.dimEdge ? `edge ${fmt(V.dist(...m.dimEdge), 2)} mm — click to dimension it` : m.hover.snap, cls: 'meas live' });
      }
      this.vp.setLabels(labels);
      const lv = document.getElementById('m-live');
      if (lv) lv.textContent = m.da && m.db ? `${fmt(V.dist(m.da, m.db), 3)} mm — place the dimension line` : m.da ? 'Click the second point' : 'Click an edge or the first point';
    },

    // ---- drag a guide or a kept measurement / dimension (measure mode, nothing in progress)
    annoDragStart(e) {
      const m = this.measure;
      if (!m || m.mode === 'object' || m.start || m.da || !m.hot) return false;
      const A = this.doc.annotations || {};
      const id = m.hot, g = (A.guides || []).find((x) => x.id === id), d = (A.dims || []).find((x) => x.id === id);
      if (!g && !d) return false;
      const ref = g ? g.p : d.a;
      const q0 = this.vp.snapPoint(e, { from: ref, exclude: id })?.point || ref;
      const orig = g ? { p: [...g.p] } : { off: [...(d.off || [0, 0, 0])] };
      const dom = this.vp.dom;
      const drag = { id, moved: false, x: e.clientX, y: e.clientY };
      try { dom.setPointerCapture(e.pointerId); } catch { /* */ }
      const move = (ev) => {
        if (!drag.moved && Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 4) return;
        drag.moved = true;
        const h = this.vp.snapPoint(ev, { from: ref, exclude: id }); if (!h) return;
        const exact = !this.tapeLoose(h.snap) || ev.altKey, st = this.tapeStep();
        const rnd = (v) => { const L = V.len(v); if (exact || L < 1e-12) return v; return V.mul(V.norm(v), Math.round(L / st) * st); };
        let label;
        if (g && g.kind === 'line') {
          // move sideways only: a guide keeps its direction; snapping to a point makes it pass through it
          const perp = (v) => V.sub(v, V.mul(g.d, V.dot(v, g.d)));
          const mv = exact ? perp(V.sub(h.point, orig.p)) : rnd(perp(V.sub(h.point, q0)));
          g.p = V.add(orig.p, mv); drag.dir = V.len(mv) > 1e-9 ? V.norm(mv) : drag.dir; label = `moved ${fmt(V.len(mv), 2)} mm`;
        } else if (g) {
          g.p = [...h.point];
          const mv = V.sub(g.p, orig.p); drag.dir = V.len(mv) > 1e-9 ? V.norm(mv) : drag.dir; label = `moved ${fmt(V.len(mv), 2)} mm`;
          for (const dd of A.dims || []) if (dd.gp === id) dd.b = g.p;
        } else {
          const ab = V.norm(V.sub(d.b, d.a)), v = V.sub(h.point, d.a);
          const off = rnd(V.sub(v, V.mul(ab, V.dot(v, ab))));
          d.off = off; drag.dir = V.len(off) > 1e-9 ? V.norm(off) : drag.dir; label = `offset ${fmt(V.len(off), 2)} mm`;
        }
        this.renderAnnotations();
        this.vp.setLabels([{ p: g ? g.p : V.add(V.mul(V.add(d.a, d.b), 0.5), d.off), text: label, cls: 'meas live' }]);
      };
      const up = (ev) => {
        dom.removeEventListener('pointermove', move); dom.removeEventListener('pointerup', up); dom.removeEventListener('pointercancel', up);
        try { dom.releasePointerCapture(ev.pointerId); } catch { /* */ }
        this.vp.setLabels([]);
        if (!drag.moved) return;
        this.vp.cam._suppressClick = true; setTimeout(() => (this.vp.cam._suppressClick = false), 0);
        // record the move as one undo step
        this.doc.annotations = { guides: (A.guides || []).map((x) => ({ ...x })), dims: (A.dims || []).map((x) => ({ ...x })) };
        if (g) m.last = drag.dir ? { kind: 'moved', id, from: orig.p, dir: drag.dir } : null;
        else m.last = drag.dir ? { kind: 'dimoff', id, dir: drag.dir } : null;
        this.commit(); this.refreshMeasure();
      };
      dom.addEventListener('pointermove', move); dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up);
      return true;
    },
    refreshTyped() { const t = document.getElementById('m-typed'); if (t) t.value = this.measure?.typed || ''; },
    onMeasurePick(e) {
      const m = this.measure;
      if (m.mode === 'tape') { this.tapeClick(e); return; }
      if (m.mode === 'dim') { this.dimClick(e); return; }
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
      for (const [k, l, t] of [['tape', 'Tape', 'Distances and guide lines that stay on the drawing (T)'], ['dim', 'Dimension', 'Dimension lines: an edge or two points, placed out to the side (D)'], ['object', 'Object', 'Edge lengths, diameters, face areas, angles (T)']]) {
        const b = el('button', { type: 'button', class: m.mode === k ? 'on' : '', text: l, title: t });
        b.addEventListener('click', () => this.setMeasureMode(k)); seg.append(b);
      }
      p.append(el('div', { class: 'section' }, seg));
      if (m.mode === 'tape' || m.mode === 'dim') { this.renderTapePanel(p); return; }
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
      const m = this.measure, A = this.doc.annotations || {};
      const guides = A.guides || [], dims = A.dims || [];
      const out = el('div', { class: 'measure' });
      out.append(el('div', { id: 'm-live', class: 'mlive' }));
      const dimMode = m.mode === 'dim';
      const can = !!(m.start || m.last || (m.da && m.db));
      const typed = el('input', { id: 'm-typed', type: 'text', value: m.typed, disabled: !can,
        placeholder: dimMode && m.db ? 'Offset, Enter' : m.start?.src ? 'Offset, Enter' : m.start ? 'Length, Enter' : m.last ? 'Type to change the last one' : 'Click a start point first' });
      typed.addEventListener('input', () => { m.typed = typed.value.trim(); this.drawTape(); });
      typed.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); m.typed = typed.value.trim(); this.tapeTyped(); } });
      out.append(el('div', { class: 'mrow' }, el('span', { text: 'Distance' }), el('div', { class: 'mtyped' }, typed, el('span', { class: 'unit', text: 'mm' }))));
      if (!dimMode) {
        const gSeg = el('div', { class: 'seg mseg small' });
        for (const [g, l, t] of [['line', 'Guide line', 'Every measurement leaves a dashed guide line (default)'], ['point', 'Guide point', 'Leaves only a guide point at the end'], ['measure', 'Nothing', 'Measure only — nothing is added']]) {
          const b = el('button', { type: 'button', class: m.gmode === g ? 'on' : '', text: l, title: `${t} · tap Ctrl to cycle` });
          b.addEventListener('click', () => { m.gmode = g; this.measureHint(); this.refreshMeasure(); }); gSeg.append(b);
        }
        out.append(el('div', { class: 'mrow' }, el('span', { text: 'Leaves' }), gSeg));
      }
      if (!m.start?.src && !dimMode) {
        const lockSeg = el('div', { class: 'seg mseg small' });
        for (const [i, l] of [[null, 'Free'], [0, 'X'], [1, 'Y'], [2, 'Z']]) {
          const b = el('button', { type: 'button', class: (m.lock === i ? 'on' : '') + (i != null ? ` ax${i}` : ''), text: l, title: i == null ? 'Any direction (hold Shift for the nearest axis)' : `Lock to the ${l} axis (${l} key)` });
          b.addEventListener('click', () => { m.lock = i; this.refreshMeasure(); }); lockSeg.append(b);
        }
        out.append(el('div', { class: 'mrow' }, el('span', { text: 'Direction' }), lockSeg));
      }
      if (dimMode) out.append(el('ul', { class: 'mhelp' },
        el('li', { text: 'Click an edge to dimension it, or click two points.' }),
        el('li', { text: 'Move out to the side and click to place the dimension line — or type how far out + Enter.' }),
        el('li', { text: 'Drag any dimension (or tape measurement) to move its line; type a number straight after for an exact offset.' })));
      else out.append(el('ul', { class: 'mhelp' },
        el('li', { text: 'Click a point, then another: the length shows in the Length box at the bottom right — nothing is added to the model (like SketchUp). Hover a circle to make its centre snap.' }),
        el('li', { text: 'Start anywhere — a corner, an edge, a face, the ground, a guide point or crossing in mid-air — and move out: a dashed guide line appears where you stop, at 90° to the tape (parallel to the line you measured from). Type a length + Enter to set it exactly. Tap Ctrl to cycle guide lines → guide points → measure only.' }),
        el('li', { text: 'Moving in line with the red / green / blue axis snaps to it ("on blue axis" goes straight up). Arrow keys lock it: → X, ← Y, ↑ Z, ↓ unlock. Kept dimensions are made with Dimension (D).' }),
        el('li', { text: 'Click an edge, the red/green axis, a bed edge or a guide, move away: a parallel guide line follows — click, or type the offset + Enter.' }),
        el('li', { text: 'Double-click an edge for a guide right on it. Typing right after changes the last one.' }),
        el('li', { text: 'Drag a guide or measurement to move it (it snaps); type a number straight after for an exact move.' }),
        el('li', { text: 'Line / Rectangle / Circle snap to guides, their crossings and where they meet the part — even in mid-air: start on a crossing and the shape is drawn on the axis plane through it, then Push/Pull it.' })));
      const item = (id, text, title) => {
        const x = el('button', { class: 'mini x', text: '×', title: 'Delete' });
        x.addEventListener('click', () => this.removeAnnotation(id));
        const row = el('div', { class: 'mrow sub anno' + (m.hot === id ? ' hot' : '') }, el('span', { text, title: title || text }), x);
        row.addEventListener('mouseenter', () => { m.hot = id; this.renderAnnotations(); });
        row.addEventListener('mouseleave', () => { if (m.hot === id) { m.hot = null; this.renderAnnotations(); } });
        return row;
      };
      out.append(el('h4', { text: `Measurements (${dims.length})` }));
      if (!dims.length) out.append(el('p', { class: 'note', text: 'None yet.' }));
      dims.forEach((d) => { const v = V.sub(d.b, d.a); out.append(item(d.id, `${fmt(V.len(v), 3)} mm`, `Δ ${v.map((x) => fmt(x, 3)).join(', ')}`)); });
      out.append(el('h4', { text: `Guides (${guides.length})` }));
      if (!guides.length) out.append(el('p', { class: 'note', text: 'None yet.' }));
      guides.forEach((g) => out.append(item(g.id, this.describeGuide(g))));
      const show = el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: this.settings.showGuides !== false }), ' Show guides and measurements when not measuring');
      show.querySelector('input').addEventListener('change', (ev) => { this.settings.showGuides = ev.target.checked; this.saveSettings(); });
      out.append(show);
      const delG = el('button', { class: 'mini', text: 'Delete all guides', disabled: !guides.length });
      delG.addEventListener('click', () => { this.editAnnotations((B) => { B.guides = []; B.dims.forEach((d) => delete d.gp); }); m.last = null; m.hot = null; });
      const delM = el('button', { class: 'mini', text: 'Delete all measurements', disabled: !dims.length });
      delM.addEventListener('click', () => { const gps = new Set(dims.map((d) => d.gp).filter(Boolean)); this.editAnnotations((B) => { B.dims = []; B.guides = B.guides.filter((g) => !gps.has(g.id)); }); m.last = null; m.hot = null; });
      out.append(el('div', { class: 'btnrow' }, delG, delM));
      p.append(out);
      const foot = el('div', { class: 'foot' }, el('div', { class: 'grow' }));
      const done = el('button', { class: 'primary', text: 'Done' }); done.addEventListener('click', () => this.endMeasure());
      foot.append(done); p.append(foot);
      if (dimMode) this.drawDim(); else this.drawTape();
    },

    // ======================================================== push / pull
    // Hover a flat face (or a closed sketch), drag it — or click, move, click. The live preview is the
    // face swept along its normal; corners snap the height; type a number + Enter for an exact value
    // (also right after, to change the last one); double-click a face repeats the last distance.
    startPushPull() {
      if (this.mode !== 'model') return;
      const hasSketch = this.doc.features.some((f) => f.type === 'sketch');
      if (!this.vp.meshData && !hasSketch) { this.toast('Push/Pull works on a body’s flat faces or on a sketch — draw a sketch (S) or add a Box first'); return; }
      this.clearSel();
      this.mode = 'pushpull';
      // a fresh Push/Pull: typing a number must not change something made long ago (double-click still repeats the last distance)
      this.pp = { active: null, d: 0, typed: '', last: null, lastD: this.pp?.lastD || 0, hoverFace: -1, hoverSketch: null, pending: false };
      this.renderRibbon();
      this.ppHint();
      this.ppGaps(true);
    },
    // line ends of visible drawings that meet nothing: an outline with a gap has no area to pull
    ppGaps(tell) {
      const P = this.pp; if (!P) return;
      const used = this.consumedSketches(), pts = [];
      let noArea = false;
      const until = this.doc.rollback == null ? this.doc.features.length : this.doc.rollback;
      for (const f of this.doc.features.slice(0, until)) {
        if (f.type !== 'sketch' || f.suppressed || (used.has(f.id) && !f.show)) continue;
        const sd = this.sketchData[f.id]; if (!sd?.openEnds?.length || sd.imprint) continue;
        pts.push(...sd.openEnds);
        if (!sd.cells?.length) noArea = true;
      }
      P.gaps = pts.length;
      this.vp.setGapMarks(pts);
      if (tell && noArea) this.toast('Your drawing isn’t closed yet, so there is no area to pull. The red dots are line ends that don’t meet another line: draw from one red dot to the next (or drag the end onto the line) to close it.', 'warn', 9000);
    },
    ppHint() {
      const P = this.pp; if (!P) return;
      if (P.active) this.setHint(`${P.typed ? `${/^Ø/.test(P.typed) ? 'Diameter' : 'Distance'}: ${P.typed} — Enter` : `Move to set the distance — click (or release) to finish · type a number + Enter for exact${P.active.curved ? ' · D then a number = diameter' : ''}`} · corners snap · Alt = no snapping · Esc cancel`);
      else this.setHint(`Push/Pull${P.newComp ? ' (NEW COMPONENT — N to switch off)' : ' · N = make a new component'}: drag a flat face, an area of a sketch (lines split areas), a round shaft or hole — or click, move, click · type + Enter for an exact distance${P.last ? ' (now: changes the last one)' : ''} · double-click a face repeats ${P.lastD ? fmt(P.lastD, 2) + ' mm' : 'the last distance'} · Esc / P to finish${P.gaps ? ' · red dots = line ends that meet nothing (no area closes there)' : ''}`);
    },
    endPushPull() {
      if (this.mode !== 'pushpull') return;
      this.mode = 'model';
      if (this.pp?.active?.csk) { this.ppCskSet(this.pp.active, this.pp.active.base, true); this.requestRebuild(); }
      if (this.pp) { this.pp.active = null; this.pp.hoverSketch = null; this.pp.hoverCell = null; this.pp.hoverCellKey = null; this.pp.typed = ''; }
      this.vp.setPushPreview(null); this.vp.setManipulator(null); this.vp.setGapMarks(null);
      this.vp.dom.style.cursor = '';
      this.hover = { face: -1, edge: -1 };
      this.setHint(''); this.renderRibbon(); this.updateHighlight(); this.renderSketchLines();
    },
    // what is under the pointer: a flat body face or the inside of a visible closed sketch (nearest wins)
    ppPick(e) {
      const md = this.vp.meshData;
      let best = null;
      if (md) {
        const f = this.vp.pick(e, { edges: false });
        const fi = f && md.faceInfo[f.index];
        const ck = fi && !fi.planar ? this.ppCskAt(f.point) : null;
        if (ck) best = { kind: 'csk', index: f.index, point: f.point, ...ck, dist: V.dist(f.point, this.vp.ray.ray.origin.toArray()) };
        else if (fi && (fi.planar || /CYLI/.test(fi.type || ''))) best = { kind: 'face', index: f.index, point: f.point, normal: f.normal, curved: !fi.planar, dist: V.dist(f.point, this.vp.ray.ray.origin.toArray()) };
      }
      const used = this.consumedSketches();
      const until = this.doc.rollback == null ? this.doc.features.length : this.doc.rollback;
      for (const f of this.doc.features.slice(0, until)) {
        if (f.type !== 'sketch' || f.suppressed || (used.has(f.id) && !f.show)) continue;
        const sd = this.sketchData[f.id]; if (!sd?.frame || sd.imprint) continue; // drawn into the part: its faces are picked
        const hit = this.vp.rayPlane(e, sd.frame.o, sd.frame.n); if (!hit) continue;
        // a sketch lying on a face wins over that face
        if (best && hit.dist > best.dist + 1e-4 * Math.max(1, best.dist)) continue;
        if (sd.cells?.length) {
          const uv = this.sketchUV(sd, hit.point), ci = this.cellIndexAt(sd, uv);
          if (ci < 0) continue;
          if (this.cellUsed(f.id, sd, ci)) continue;
          best = { kind: 'cell', id: f.id, cell: ci, uv, point: hit.point, dist: hit.dist, n: sd.frame.n, tris: sd.cells[ci].tris };
          continue;
        }
        const fr = sd.frame, rel = V.sub(hit.point, fr.o), u = V.dot(rel, fr.x), v = V.dot(rel, fr.y);
        let crossings = 0;
        for (const sh of sd.shapes) {
          const def = f.shapes.find((x) => x.id === sh.id);
          if (!def || def.construction || def.open || !sh.lines) continue;
          const L = sh.lines;
          for (let i = 0; i + 5 < L.length; i += 6) {
            const a = [L[i], L[i + 1], L[i + 2]], b = [L[i + 3], L[i + 4], L[i + 5]];
            const ar = V.sub(a, fr.o), br = V.sub(b, fr.o);
            const au = V.dot(ar, fr.x), av = V.dot(ar, fr.y), bu = V.dot(br, fr.x), bv = V.dot(br, fr.y);
            if ((av > v) !== (bv > v) && u < au + ((v - av) * (bu - au)) / (bv - av)) crossings++;
          }
        }
        if (crossings % 2 === 1) best = { kind: 'sketch', id: f.id, point: hit.point, dist: hit.dist };
      }
      return best;
    },
    ppMove(e) {
      const P = this.pp; if (!P) return;
      const a = P.active;
      if (!a) {
        const h = this.ppPick(e);
        const face = h?.kind === 'face' || h?.kind === 'csk' ? h.index : -1, sk = h?.kind === 'sketch' ? h.id : null;
        if (h?.kind === 'csk') this.setHint(`Countersink (${h.feat.name}): drag in to recess the screw head deeper, out to bring it back · or type the recess in mm + Enter`);
        else if (!P.typed) this.ppHint();
        if (face !== this.hover.face) { this.hover = { face, edge: -1 }; this.updateHighlight(); }
        if (sk !== P.hoverSketch) { P.hoverSketch = sk; this.renderSketchLines(); }
        const ck = h?.kind === 'cell' ? `${h.id}:${h.cell}` : null;
        if (ck !== P.hoverCellKey) { P.hoverCellKey = ck; P.hoverCell = h?.kind === 'cell' ? h : null; this.renderRegions(); }
        this.vp.dom.style.cursor = h ? 'pointer' : '';
        return;
      }
      if (P.mode === 'press' && Math.hypot(e.clientX - a.x, e.clientY - a.y) > 4) P.mode = 'drag';
      const t = this.vp.axisParam(e, a.o, a.n); if (t == null) return;
      let d = t - a.t0, snap = '';
      const v = a.csk ? null : this.vp.pick(e, { faces: false, edges: false, vertices: true });
      if (v?.kind === 'vertex') { const dv = V.dot(V.sub(v.point, a.o), a.n); if (Math.abs(dv) > 1e-6) { d = dv; snap = 'to corner'; } }
      if (!snap && !a.curved && !a.csk) {
        // on face: hovering a flat face parallel to the one being pushed takes its level (e.g. push right through)
        const fh = this.vp.pick(e, { edges: false });
        const fi = fh?.kind === 'face' && fh.index !== a.face ? this.vp.meshData?.faceInfo[fh.index] : null;
        if (fi?.planar && fi.n && Math.abs(Math.abs(V.dot(fi.n, a.n)) - 1) < 1e-6) {
          const dv = V.dot(V.sub(fh.point, a.o), a.n);
          if (Math.abs(dv) > 1e-6) { d = dv; snap = 'to face'; }
        }
      }
      if (!snap) {
        const step = e.altKey ? 0.001 : [0.1, 0.5, 1, 5, 10].find((x) => x >= this.vp.cam.unitsPerPixel * 4) || 10;
        d = Math.round(d / step) * step;
      }
      P.d = Math.round(d * 1000) / 1000; P.snap = snap;
      this.ppDraw();
    },
    ppDraw() {
      const P = this.pp, a = P?.active; if (!a) return;
      if (a.csk) {
        const typedV = P.typed ? Number(P.typed) : NaN;
        const rc = Number.isFinite(typedV) ? Math.max(0, typedV) : Math.max(0, Math.round((a.base - P.d) * 1000) / 1000);
        this.ppCskSet(a, rc); // live: the part rebuilds with the new seat while you drag
        this.vp.setPushPreview(null);
        this.vp.setManipulator({ o: a.o, n: a.n, value: P.d, hot: true, label: P.typed ? `Recess ${P.typed} mm ↵` : `Recess ${fmt(rc, 2)} mm${rc === 0 ? ' (flush)' : ''} · head Ø ${fmt(2 * a.R, 2)}` });
        return;
      }
      const fi = this.vp.meshData?.faceInfo[a.face];
      this.vp.setPushPreview(a.cell ? { tris: a.cell.tris, n: a.n, d: P.d } : { face: a.face, d: P.d, curved: !!a.curved });
      const d = P.d;
      const dia = a.curved && a.r ? ` · Ø ${fmt(2 * a.r, 2)} → Ø ${fmt(2 * (a.r + a.s * d), 2)}` : '';
      this.vp.setManipulator({ o: a.curved || a.cell || !fi ? a.o : fi.c, n: a.n, value: d, hot: true,
        label: P.typed ? `${P.typed}${/^Ø/.test(P.typed) ? '' : ' mm'} ↵` : `${fmt(d, 2)} mm${dia}${P.snap ? ' · ' + P.snap : ''} · ${d >= 0 ? (P.newComp ? 'New component' : 'Pull (add)') : 'Push (remove)'}` });
    },
    ppDown(e) {
      const P = this.pp; if (!P) return false;
      if (P.active) { if (P.mode === 'click') this.ppCommit(); return true; }
      const h = this.ppPick(e); if (!h) return false;
      if (h.kind === 'sketch') { this.ppSketch(h, e); return true; }
      P.active = this.ppTarget(h);
      if (h.kind === 'cell') { P.hoverCell = null; P.hoverCellKey = null; this.renderRegions(); }
      Object.assign(P.active, { t0: this.vp.axisParam(e, h.point, P.active.n) ?? 0, x: e.clientX, y: e.clientY, pid: e.pointerId });
      P.d = 0; P.mode = 'press'; P.typed = ''; P.snap = '';
      try { this.vp.dom.setPointerCapture(e.pointerId); } catch { /* */ }
      this.hover = { face: h.kind === 'face' ? h.index : -1, edge: -1 }; this.updateHighlight();
      this.ppHint(); this.ppDraw();
      return true;
    },
    // face to push/pull: flat (prism along its normal) or round (shaft/hole radius); r and s give the diameter readout
    ppTarget(h) {
      if (h.kind === 'csk') return { csk: true, face: h.index, fid: h.feat.id, refs: h.hole.refs, n: h.hole.n, o: h.point, R: h.hole.R, base: h.hole.recess, orig: h.hole.refs.map((k) => h.feat.edges[k]?.recess) };
      if (h.kind === 'cell') return { face: -1, cell: { id: h.id, uv: h.uv, tris: h.tris }, n: h.n, o: h.point };
      const md = this.vp.meshData, fi = md.faceInfo[h.index];
      if (!h.curved) return { face: h.index, ref: { ...this.faceRef(h.index), q: h.point.map((v) => Math.round(v * 1e4) / 1e4) }, n: fi.n, o: h.point };
      const n = V.norm(h.normal || [0, 0, 1]);
      const ce = (fi.edges || []).map((i) => md.edgeInfo[i]).find((x) => x && x.r && x.c);
      const r = ce ? ce.r : null, s = ce ? (V.dot(n, V.sub(h.point, ce.c)) >= 0 ? 1 : -1) : 1;
      return { face: h.index, curved: true, r, s, n, o: h.point, ref: { p: h.point.map((v) => Math.round(v * 1e4) / 1e4), n: n.map((v) => Math.round(v * 1e6) / 1e6), t: fi.type } };
    },
    // a countersink under the pointer: a point on a countersink's cone or recess pocket (from the
    // kernel's per-hole info of each countersink step)
    ppCskAt(p) {
      const until = this.doc.rollback == null ? this.doc.features.length : this.doc.rollback;
      for (const f of this.doc.features.slice(0, until)) {
        if (f.type !== 'countersink' || f.suppressed) continue;
        const r = this.results[f.id]; if (!r || r.ok === false || !r.info?.holes) continue;
        for (const h of r.info.holes) {
          const rel = V.sub(p, h.head), s = V.dot(rel, h.n), rad = V.len(V.sub(rel, V.mul(h.n, s)));
          if (s >= -h.depth - 0.02 && s <= h.top + h.recess + 0.05 && rad <= h.R + 0.05 && rad >= h.r - 0.05) return { feat: f, hole: h };
        }
      }
      return null;
    },
    // set this hole's own recess on its edge refs (restore = put back what they had)
    ppCskSet(a, rc, quiet) {
      const f = this.feat(a.fid); if (!f) return;
      if (a._live === rc && !quiet) return;
      a.refs.forEach((k, i) => { const ref = f.edges[k]; if (!ref) return; if (quiet && rc === a.base && a.orig[i] === undefined) delete ref.recess; else ref.recess = rc; });
      a._live = rc;
      if (!quiet) this.requestRebuild();
    },
    ppUp(e) {
      const P = this.pp; if (!P?.active) return;
      try { this.vp.dom.releasePointerCapture(e.pointerId); } catch { /* */ }
      if (P.mode === 'drag') this.ppCommit();
      else if (P.mode === 'press') P.mode = 'click';
    },
    ppDbl(e) {
      const P = this.pp; if (!P || P.active || !P.lastD) return;
      const h = this.ppPick(e); if (h?.kind !== 'face' && h?.kind !== 'cell') return;
      P.active = { ...this.ppTarget(h), t0: 0 };
      this.ppCommit(P.lastD);
    },
    ppCommit(value) {
      const P = this.pp, a = P?.active; if (!a) return;
      if (a.csk) {
        const rc = value != null ? Math.max(0, value) : Math.max(0, Math.round((a.base - P.d) * 1000) / 1000);
        P.active = null; P.typed = ''; P.mode = null; this.vp.setManipulator(null);
        this.ppCskSet(a, a.base, true); // back to how it was, so undo has the old value
        if (Math.abs(rc - a.base) < 1e-6) { this.requestRebuild(); this.ppHint(); return; }
        this.ppCskSet(a, rc, true);
        P.last = null; P.lastD = 0;
        this.commit();
        this.toast(`${this.feat(a.fid)?.name || 'Countersink'}: ${rc > 0 ? `head recessed ${fmt(rc, 2)} mm` : 'head flush again'}`);
        this.ppHint();
        return;
      }
      const d = Math.round((value ?? P.d) * 1000) / 1000;
      P.active = null; P.typed = ''; P.mode = null;
      if (Math.abs(d) < 1e-6) { this.vp.setPushPreview(null); this.vp.setManipulator(null); this.ppHint(); return; }
      const f = a.cell
        ? { id: newId('f'), type: 'extrude', name: this.nextName('extrude'), sketch: a.cell.id, regions: [a.cell.uv.map((v) => Math.round(v * 1e4) / 1e4)], extent: 'distance', distance: d, direction: 'normal', op: 'auto' }
        : { id: newId('f'), type: 'pushpull', name: this.nextName('pushpull'), face: a.ref, distance: d, op: 'auto' };
      if (P.newComp && d > 0) f.op = 'new';
      this.insertFeature(f);
      P.prev = { last: P.last, d: P.lastD };
      P.last = { id: f.id, curved: !!a.curved, r: a.r, s: a.s }; P.lastD = d; P.pending = true;
      this.commit(); P.histAt = this.hIdx;
      this.ppHint();
    },
    // the new mesh arrived: drop the client-side preview
    ppAfterRebuild() {
      const P = this.pp; P.pending = false;
      if (!P.active) { this.vp.setPushPreview(null); this.vp.setManipulator(null); }
      const r = P.last && this.results[P.last.id];
      if (r && !r.ok) {
        // SketchUp never leaves a broken push/pull behind: take the step back (and out of redo)
        if (P.histAt === this.hIdx && this.hIdx > 0 && !this.session) {
          this.hIdx--; this.hist.length = this.hIdx + 1; this.doc = JSON.parse(this.hist[this.hIdx]);
          P.last = P.prev?.last ?? null; P.lastD = P.prev?.d || 0; P.histAt = null; this.afterChange();
          this.toast(`Push/Pull not done: ${r.error}`, 'error');
        } else this.toast(`Push/Pull failed: ${r.error}`, 'error');
      }
      else if (r?.warning) this.toast(r.warning, 'warn');
    },
    // ---- SketchUp-style drawing straight onto a face (or the ground) from the model view
    startDraw(tool) {
      if (this.mode === 'pushpull') this.endPushPull();
      if (this.mode !== 'model' && this.mode !== 'draw') return;
      this.clearSel();
      this.mode = 'draw'; this.draw = { tool };
      this.renderRibbon();
      const what = { arc: 'Arc: click the start', poly: 'Line: click the first point', rect2: 'Rectangle: click the first corner', circle: 'Circle: click the centre' }[tool];
      this.setHint(`${what} on any flat face of a part — or on the ground. It is drawn on that face; then P to Push/Pull it · Esc cancels`);
    },
    endDraw() {
      if (this.mode !== 'draw') return;
      this.vp.setLabels([]); if (this.draw?.p1) this.vp.setMeasure(null);
      this.mode = 'model'; this.draw = null;
      this.vp.dom.style.cursor = ''; this.hover = { face: -1, edge: -1 }; this.updateHighlight();
      this.vp.setCursorPoint(null);
      this.setHint(''); this.renderRibbon();
    },
    drawHover(e) {
      if (this.draw?.p1) {
        // a Line started on the ground / in space: rubber band with axis inference until the second point
        const h = this.lineSecond(e);
        this.vp.setCursorPoint(h?.point || null);
        this.vp.setMeasure(h ? { live: [this.draw.p1, h.point] } : null);
        this.vp.setLabels(h ? [{ p: h.point, text: `${h.snap} · ${fmt(V.dist(this.draw.p1, h.point), 2)} mm`, cls: 'meas live' }] : []);
        this.vp.dom.style.cursor = 'crosshair';
        return;
      }
      const p = this.vp.pick(e, { edges: false, planarOnly: true });
      const face = p?.kind === 'face' ? p.index : -1;
      if (face !== this.hover.face) { this.hover = { face, edge: -1 }; this.updateHighlight(); }
      const g = face < 0 ? this.vp.rayPlane(e, [0, 0, 0], [0, 0, 1]) : null;
      const sn = this.drawSnap(e, p);
      this.vp.setCursorPoint(sn?.point || p?.point || g?.point || null);
      this.vp.setLabels(sn ? [{ p: sn.point, text: sn.snap, cls: 'meas live' }] : []);
      this.vp.dom.style.cursor = 'crosshair';
    },
    // inference for the first point: a snap of the 3D tools that lies on the face (or the ground) clicked
    // SketchUp: lines already drawn are edges like any other — their ends and corners, a circle's
    // centre and quarter points, and any point along them snap the line / shape tools
    sketchSnap(e) {
      const r = this.vp.dom.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const consumed = this.consumedSketches();
      const me = this.vp.camera.matrixWorld.elements, view = [-me[8], -me[9], -me[10]], cam = [me[12], me[13], me[14]];
      const fh = this.vp.pick(e, { edges: false });
      const faceDepth = fh?.kind === 'face' ? V.dot(V.sub(fh.point, cam), view) : Infinity;
      const hidden = (q) => V.dot(V.sub(q, cam), view) > faceDepth + 0.5;
      const until = this.doc.rollback == null ? this.doc.features.length : this.doc.rollback;
      let key = null, kd = 10, on = null, od = 5;
      const pt = (q, snap) => { if (hidden(q)) return; const [sx, sy] = this.vp.toScreen(q); const d = Math.hypot(sx - mx, sy - my); if (d < kd) { kd = d; key = { point: q, snap, d }; } };
      for (const f of this.doc.features.slice(0, until)) {
        if (f.type !== 'sketch' || f.suppressed || (consumed.has(f.id) && !f.show)) continue;
        if (this.session && this.session.id === f.id) continue;
        const sd = this.sketchData[f.id]; if (!sd?.frame) continue;
        const fr = sd.frame, W = (u, v) => V.add(fr.o, V.add(V.mul(fr.x, u), V.mul(fr.y, v)));
        for (const sh of sd.shapes || []) {
          const def = (f.shapes || []).find((x) => x.id === sh.id);
          if (!def || def.construction || def.noLine) continue;
          let circ = null;
          if (def.kind === 'circle') {
            const cx = Number(def.cx), cy = Number(def.cy), rr = Number(def.d) / 2;
            if ([cx, cy, rr].every(Number.isFinite)) { circ = { c: W(cx, cy), r: rr }; pt(circ.c, 'centre'); for (const [du, dv] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) pt(W(cx + du * rr, cy + dv * rr), 'quadrant'); }
          }
          const L = sh.lines; if (!L) continue;
          for (let k = 0; k + 5 < L.length; k += 6) {
            const a = [L[k], L[k + 1], L[k + 2]], b = [L[k + 3], L[k + 4], L[k + 5]];
            // ends of the chain and sharp turns are the shape's corners
            const prev = k >= 6 ? [L[k - 6], L[k - 5], L[k - 4]] : null, pe = k >= 6 ? [L[k - 3], L[k - 2], L[k - 1]] : null;
            const joined = pe && V.dist(pe, a) < 1e-6;
            if (!joined || V.dot(V.norm(V.sub(a, prev)), V.norm(V.sub(b, a))) < 0.94) pt(a, 'endpoint');
            const nx = k + 11 < L.length ? [L[k + 6], L[k + 7], L[k + 8]] : null;
            if (!nx || V.dist(nx, b) > 1e-6) pt(b, 'endpoint');
            const [ax, ay] = this.vp.toScreen(a), [bx, by] = this.vp.toScreen(b);
            const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
            const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((mx - ax) * dx + (my - ay) * dy) / l2)) : 0;
            const d = Math.hypot(ax + dx * t - mx, ay + dy * t - my); if (d >= od) continue;
            let q = V.add(a, V.mul(V.sub(b, a), t));
            if (hidden(q)) continue;
            let dir = V.len(V.sub(b, a)) > 1e-9 ? V.norm(V.sub(b, a)) : null;
            // a circle's facet → exactly onto the circle, direction along its tangent there
            if (circ) { const rv = V.sub(q, circ.c), l = V.len(rv); if (l > 1e-9) { q = V.add(circ.c, V.mul(rv, circ.r / l)); const tg = V.cross(fr.n, rv); if (V.len(tg) > 1e-9) dir = V.norm(tg); } }
            od = d; on = { point: q, snap: 'on line', d, dir, circle: !!circ };
          }
        }
      }
      const best = key || on;
      return best && { ...best, point: best.point.map((v) => Math.round(v * 1e6) / 1e6) };
    },
    // the part's own snap vs a drawn line's: a point (corner / end / centre) beats a line, then the nearer one
    pickSnap(e, h) {
      const ss = this.sketchSnap(e); if (!ss) return h;
      if (!h) return ss;
      const pointish = (s) => /corner|midpoint|centre|center|origin|endpoint|quadrant|guide point|crossing|marker/.test(s.snap || '');
      if (pointish(ss) !== pointish(h)) return pointish(ss) ? ss : h;
      const r = this.vp.dom.getBoundingClientRect(), [sx, sy] = this.vp.toScreen(h.point);
      const hd = Math.hypot(sx - (e.clientX - r.left), sy - (e.clientY - r.top));
      return ss.d < hd ? ss : h;
    },
    drawSnap(e, p) {
      let h = this.pickSnap(e, this.vp.snapPoint(e, {}));
      // on a face: guide crossings projected onto it (guides made from any corner, in front of or behind it)
      if (p) {
        const fn = this.vp.meshData?.faceInfo[p.index]?.n;
        if (fn) {
          const r = this.vp.dom.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
          let gb = null, gd = 12;
          for (const q of this.planeGuidePoints(p.point, fn)) { const [sx, sy] = this.vp.toScreen(q); const d = Math.hypot(sx - mx, sy - my); if (d < gd) { gd = d; gb = q; } }
          const hd = h && /corner|midpoint|centre|center/.test(h.snap || '') ? (() => { const [sx, sy] = this.vp.toScreen(h.point); return Math.hypot(sx - mx, sy - my); })() : Infinity;
          if (gb && gd <= hd) return { point: gb, snap: 'guide crossing' };
        }
      }
      if (!h || !/corner|midpoint|centre|center|edge|guide|marker|origin|endpoint|quadrant|on line/.test(h.snap || '')) return null;
      if (h.face != null) return h; // the centre of an opening lies on its own face, whatever is under the pointer
      // a guide point / crossing / guide line in space: draw there even off any face (SketchUp)
      if (/guide/.test(h.snap) && (!p || !this.onFacePlane(h.point, p))) return { ...h, space: true };
      const md = this.vp.meshData;
      const n = p ? md.faceInfo[p.index].n : [0, 0, 1], o = p ? p.point : [0, 0, 0];
      return Math.abs(V.dot(V.sub(h.point, o), n)) < 1e-4 ? h : null;
    },
    // guide references on a plane (o, n): crossings of the guides parallel to it (projected onto it) and the
    // points where other guides pass through it
    planeGuidePoints(o, n) {
      const G = (this.doc.annotations?.guides || []).filter((g) => g.kind === 'line');
      const par = [], out = [];
      for (const g of G) {
        const dn = V.dot(g.d, n), off = V.dot(V.sub(g.p, o), n);
        if (Math.abs(dn) < 1e-6) par.push({ p: V.sub(g.p, V.mul(n, off)), d: g.d });
        else out.push(V.add(g.p, V.mul(g.d, -off / dn)));
      }
      for (let i = 0; i < par.length; i++) for (let j = i + 1; j < par.length; j++) {
        const a = par[i], b = par[j], c = V.cross(a.d, b.d), c2 = V.dot(c, c); if (c2 < 1e-12) continue;
        const t = V.dot(V.cross(V.sub(b.p, a.p), b.d), c) / c2;
        out.push(V.add(a.p, V.mul(a.d, t)));
      }
      return out.map((q) => q.map((v) => Math.round(v * 1e6) / 1e6));
    },
    onFacePlane(q, p) {
      const fi = this.vp.meshData?.faceInfo[p.index]; if (!fi?.n) return false;
      return Math.abs(V.dot(V.sub(q, p.point), fi.n)) < 1e-4;
    },
    // the axis plane to draw on at a point in space: it must contain the guides met there, and of those
    // planes the one facing the camera most (ground-parallel when nothing decides)
    spacePlane(sn) {
      const G = (this.doc.annotations?.guides || []).filter((g) => (sn.guides || [sn.guide]).includes(g.id) && g.kind === 'line');
      const me = this.vp.camera.matrixWorld.elements, view = [-me[8], -me[9], -me[10]];
      const cands = [{ name: 'XY', n: [0, 0, 1], off: sn.point[2] }, { name: 'XZ', n: [0, -1, 0], off: -sn.point[1] }, { name: 'YZ', n: [1, 0, 0], off: sn.point[0] }];
      let best = null, bs = -1;
      for (const c of cands) {
        if (G.some((g) => Math.abs(V.dot(g.d, c.n)) > 1e-6)) continue;
        const sc = Math.abs(V.dot(view, c.n)) + (c.name === 'XY' ? 0.15 : 0);
        if (sc > bs) { bs = sc; best = c; }
      }
      return best || cands[0];
    },
    // the flat face of the part that contains a point (on its plane and inside its outline), or null
    faceAtPoint(q) {
      const md = this.vp.meshData; if (!md) return null;
      const P = md.vertices, T = md.triangles, vx = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
      for (const g of md.faceGroups) {
        const fi = md.faceInfo[g.face]; if (g.face < 0 || !fi?.planar || !fi.n) continue;
        if (Math.abs(V.dot(V.sub(q, fi.c), fi.n)) > 1e-4) continue;
        for (let k = g.start; k + 2 < g.start + g.count; k += 3) {
          const A = vx(T[k]), B = vx(T[k + 1]), C = vx(T[k + 2]);
          const s1 = V.dot(V.cross(V.sub(B, A), V.sub(q, A)), fi.n), s2 = V.dot(V.cross(V.sub(C, B), V.sub(q, B)), fi.n), s3 = V.dot(V.cross(V.sub(A, C), V.sub(q, C)), fi.n);
          if ((s1 >= -1e-9 && s2 >= -1e-9 && s3 >= -1e-9) || (s1 <= 1e-9 && s2 <= 1e-9 && s3 <= 1e-9)) return g.face;
        }
      }
      return null;
    },
    // second point of a Line started off any face: snaps like the Tape (axes, guides, crossings, the part)
    lineSecond(e) {
      const D = this.draw, h = this.pickSnap(e, this.vp.snapPoint(e, { from: D.p1 }));
      if (!h) return null;
      return { ...h, point: h.point.map((v) => Math.round(v * 1e6) / 1e6) };
    },
    // the axis plane through two points: it must hold the segment and any guide lines met at either end;
    // of those, the one facing the camera most (the ground plane wins a tie)
    linePlane(a, b, guides) {
      const d = V.sub(b, a); if (V.len(d) < 1e-9) return null;
      const dn = V.norm(d);
      const G = (this.doc.annotations?.guides || []).filter((g) => g.kind === 'line' && guides.includes(g.id));
      const me = this.vp.camera.matrixWorld.elements, view = [-me[8], -me[9], -me[10]];
      const cands = [{ name: 'XY', n: [0, 0, 1], off: a[2] }, { name: 'XZ', n: [0, -1, 0], off: -a[1] }, { name: 'YZ', n: [1, 0, 0], off: a[0] }];
      let best = null, bs = -1;
      for (const c of cands) {
        if (Math.abs(V.dot(dn, c.n)) > 1e-6) continue;
        const sc = Math.abs(V.dot(view, c.n)) + (c.name === 'XY' ? 0.15 : 0) + (G.every((g) => Math.abs(V.dot(g.d, c.n)) < 1e-6) ? 1 : 0);
        if (sc > bs) { bs = sc; best = c; }
      }
      return best;
    },
    drawClick(e) {
      const tool = this.draw?.tool || 'rect2';
      if (this.draw?.p1) {
        const h = this.lineSecond(e); if (!h) return;
        const a = this.draw.p1; let b = h.point;
        if (V.dist(a, b) < 1e-6) return;
        // a flat face of the part that holds the start point and the cursor wins (the line is drawn on it)
        const md = this.vp.meshData, pf = this.vp.pick(e, { edges: false, planarOnly: true });
        let face = null;
        for (const fi of [this.faceAtPoint(V.mul(V.add(a, b), 0.5)), pf?.kind === 'face' ? pf.index : null, this.draw.face1]) {
          if (fi == null || !md?.faceInfo[fi]?.n) continue;
          const n = md.faceInfo[fi].n, o = fi === pf?.index ? pf.point : this.draw.p1;
          if (Math.abs(V.dot(V.sub(a, o), n)) > 1e-4) continue;
          if (Math.abs(V.dot(V.sub(b, a), n)) > 1e-4) { if (fi !== pf?.index) continue; b = pf.point; const sn = this.drawSnap(e, pf); if (sn && !sn.space) b = sn.point; }
          face = fi; break;
        }
        this.vp.setMeasure(null);
        if (face != null) {
          this.mode = 'model'; this.draw = null; this.vp.setCursorPoint(null); this.vp.setLabels([]); this.hover = { face: -1, edge: -1 };
          const same = this.lastImprintSketch(md.faceInfo[face].n, a);
          if (same) this.enterSketch(same, false, undefined, { keepView: true });
          else this.createSketchOnFace(face, { keepView: true, imprint: true });
          if (!this.session) return;
          this.session.quick = true;
          this.editor.setTool('poly');
          const fr = this.frame, uv = (q) => { const rel = V.sub(q, fr.o); return [V.dot(rel, fr.x), V.dot(rel, fr.y)]; };
          this.editor.onClick(e, uv(a)); this.editor.onClick(e, uv(b));
          this.setHint(`${TOOL_HINT.poly} · end on an edge or line to finish it · Enter or P when done → Push/Pull it · Esc to finish`);
          return;
        }
        const pl = this.linePlane(a, b, [...(this.draw.g1 || []), ...(h.guides || (h.guide ? [h.guide] : []))]);
        if (!pl) { this.toast('That line is not flat on any axis plane — follow a red / green / blue axis or end on a guide, then go on from there'); return; }
        this.mode = 'model'; this.draw = null; this.vp.setCursorPoint(null); this.vp.setLabels([]); this.hover = { face: -1, edge: -1 };
        const same = this.coplanarSketch(pl.n, a);
        if (same) this.enterSketch(same, false, undefined, { keepView: true });
        else this.createSketchOnPlane(pl.name, Math.round(pl.off * 1e6) / 1e6, { keepView: true });
        if (!this.session) return;
        this.session.quick = true;
        this.editor.setTool('poly');
        const fr = this.frame, uv = (q) => { const rel = V.sub(q, fr.o); return [V.dot(rel, fr.x), V.dot(rel, fr.y)]; };
        this.editor.onClick(e, uv(a)); this.editor.onClick(e, uv(b));
        this.setHint(`${TOOL_HINT.poly} · guides and their crossings snap · Enter or P when done → Push/Pull it · Esc to finish`);
        return;
      }
      let p0 = this.vp.pick(e, { edges: false, planarOnly: true });
      const sn0 = this.drawSnap(e, p0);
      // a snap that belongs to a face (the centre of a pocket's opening) puts the drawing on that face, not
      // on the pocket floor or the ground seen through the hole
      if (sn0?.face != null) p0 = { kind: 'face', index: sn0.face, point: sn0.point };
      const onEdge = sn0 && !sn0.space && /corner|edge|midpoint|centre|center|origin/.test(sn0.snap || '');
      if (tool === 'poly' && (sn0?.space || onEdge || (!p0 && this.vp.rayPlane(e, [0, 0, 0], [0, 0, 1])))) {
        // SketchUp: a line's plane is only known once its second point is — wait for it (a point on an edge
        // or corner belongs to several faces: the second point says which one is being drawn on)
        const at = sn0 ? sn0.point : this.vp.snapPoint(e, {})?.point;
        if (!at) return;
        this.draw.p1 = at.map((v) => Math.round(v * 1e6) / 1e6); this.draw.g1 = sn0?.guides || (sn0?.guide ? [sn0.guide] : []);
        this.draw.face1 = p0?.kind === 'face' ? p0.index : null;
        this.setHint('Line: click the next point — follow a red / green / blue axis, a guide or a crossing · Esc cancels');
        return;
      }
      if (sn0?.space) {
        // start on a guide in space: sketch on the axis plane through it
        const pl = this.spacePlane(sn0), at = sn0.point;
        this.mode = 'model'; this.draw = null; this.vp.setCursorPoint(null); this.vp.setLabels([]); this.hover = { face: -1, edge: -1 };
        const same = this.coplanarSketch(pl.n, at);
        if (same) this.enterSketch(same, false, undefined, { keepView: true });
        else this.createSketchOnPlane(pl.name, Math.round(pl.off * 1e6) / 1e6, { keepView: true });
        if (!this.session) return;
        this.session.quick = true;
        this.editor.setTool(tool);
        const fr = this.frame, rel = V.sub(at, fr.o);
        this.editor.onClick(e, [V.dot(rel, fr.x), V.dot(rel, fr.y)]);
        this.setHint(`${TOOL_HINT[tool]} · guides and their crossings snap · Enter or P when done → Push/Pull it · Esc to finish`);
        return;
      }
      const p = p0;
      if (!p) {
        const any = this.vp.pick(e, { edges: false });
        if (any) { this.toast('That face is curved — draw on a flat face (or use Push/Pull on round shafts and holes)'); return; }
        if (!this.vp.rayPlane(e, [0, 0, 0], [0, 0, 1])) return;
      }
      // where the click landed, in world space (entering the sketch opens a panel and resizes the view);
      // a corner / midpoint / circle centre / edge of the part on that face wins, like SketchUp's inference
      let at = p ? p.point : this.vp.rayPlane(e, [0, 0, 0], [0, 0, 1]).point;
      const sn = this.drawSnap(e, p);
      if (sn) at = sn.point;
      this.mode = 'model'; this.draw = null; this.vp.setCursorPoint(null); this.vp.setLabels([]); this.hover = { face: -1, edge: -1 };
      // SketchUp-style: everything drawn on the same surface belongs together, so a shape drawn
      // where a visible sketch already lies is added to it (it splits that sketch's areas)
      const n = p ? this.vp.meshData.faceInfo[p.index].n : [0, 0, 1];
      const same = p ? this.lastImprintSketch(n, at) : this.coplanarSketch(n, at);
      if (same) this.enterSketch(same, false, undefined, { keepView: true });
      else if (p) this.createSketchOnFace(p.index, { keepView: true, imprint: true });
      else this.createSketchOnPlane('XY', 0, { keepView: true });
      if (!this.session) return;
      this.session.quick = true;
      this.editor.setTool(tool);
      const fr = this.frame, rel = V.sub(at, fr.o);
      this.editor.onClick(e, [V.dot(rel, fr.x), V.dot(rel, fr.y)]); // the click that picked the face is also the first point
      this.setHint(`${TOOL_HINT[tool]} · Enter or P when done → Push/Pull it · Esc to finish`);
    },

    // drawing on the part: the lines go into it at the end of the history (SketchUp has no history —
    // what is drawn now acts on the part as it is now); only the drawing just made is added to
    lastImprintSketch(n, at) {
      const until = this.doc.rollback == null ? this.doc.features.length : this.doc.rollback;
      const f = this.doc.features[until - 1];
      if (!f || f.type !== 'sketch' || !f.imprint || f.suppressed) return null;
      const fr = this.sketchData[f.id]?.frame; if (!fr) return null;
      if (Math.abs(Math.abs(V.dot(fr.n, n)) - 1) > 1e-6) return null;
      if (Math.abs(V.dot(V.sub(at, fr.o), fr.n)) > 1e-4 * Math.max(1, V.len(at))) return null;
      return f.id;
    },
    coplanarSketch(n, at) {
      // only a drawing nothing has been made from yet: once an area is pulled into a solid, new
      // lines belong on that solid's face (SketchUp), and must not reshuffle the old drawing's areas
      const used = new Set(this.doc.features.filter((f) => !f.suppressed).flatMap((f) => [f.sketch, f.profile, f.path, ...(f.sketches || [])]).filter(Boolean));
      const until = this.doc.rollback == null ? this.doc.features.length : this.doc.rollback;
      const tol = 1e-4 * Math.max(1, V.len(at));
      for (const f of this.doc.features.slice(0, until).reverse()) {
        if (f.type !== 'sketch' || f.suppressed || (used.has(f.id) && !f.show)) continue;
        const sd = this.sketchData[f.id]; if (!sd?.frame) continue;
        const fr = sd.frame;
        if (Math.abs(Math.abs(V.dot(fr.n, n)) - 1) > 1e-6) continue;
        if (Math.abs(V.dot(V.sub(at, fr.o), fr.n)) > tol) continue;
        return f.id;
      }
      return null;
    },

    // ---- sketch areas (cells): the separate regions the sketch's lines enclose
    sketchUV(sd, p) { const fr = sd.frame, r = V.sub(p, fr.o); return [V.dot(r, fr.x), V.dot(r, fr.y)]; },
    cellIndexAt(sd, uv) {
      const fr = sd.frame; let best = -1, ba = Infinity;
      (sd.cells || []).forEach((c, ci) => {
        if (!c._uv) { const T = c.tris, o = []; for (let i = 0; i + 2 < T.length; i += 3) { const r = [T[i] - fr.o[0], T[i + 1] - fr.o[1], T[i + 2] - fr.o[2]]; o.push(V.dot(r, fr.x), V.dot(r, fr.y)); } c._uv = o; }
        const U = c._uv, [x, y] = uv;
        for (let i = 0; i + 5 < U.length; i += 6) {
          const d1 = (x - U[i + 2]) * (U[i + 1] - U[i + 3]) - (U[i] - U[i + 2]) * (y - U[i + 3]);
          const d2 = (x - U[i + 4]) * (U[i + 3] - U[i + 5]) - (U[i + 2] - U[i + 4]) * (y - U[i + 5]);
          const d3 = (x - U[i]) * (U[i + 5] - U[i + 1]) - (U[i + 4] - U[i]) * (y - U[i + 1]);
          const neg = d1 < -1e-9 || d2 < -1e-9 || d3 < -1e-9, pos = d1 > 1e-9 || d2 > 1e-9 || d3 > 1e-9;
          if (!(neg && pos)) { if (c.area < ba) { ba = c.area; best = ci; } break; }
        }
      });
      return best;
    },
    // already extruded / pushed by another feature (the one being edited does not count)
    cellUsed(sketchId, sd, ci) {
      const skip = this.mode === 'dialog' ? this.session?.id : null;
      for (const f of this.doc.features) {
        if (f.suppressed || f.id === skip || f.type !== 'extrude' || f.sketch !== sketchId || !f.regions?.length) continue;
        if (f.regions.some((q) => this.cellIndexAt(sd, q) === ci)) return true;
      }
      return false;
    },
    renderRegions() {
      const items = [];
      if (this.mode === 'pushpull' && this.pp?.hoverCell && !this.pp.active) items.push({ tris: this.pp.hoverCell.tris, kind: 'hover' });
      if (this.mode === 'dialog') {
        const f = this.editFeature();
        const sd = f?.type === 'extrude' && this.sketchData[f.sketch];
        if (sd?.cells) {
          const picked = new Set((f.regions || []).map((q) => this.cellIndexAt(sd, q)).filter((i) => i >= 0));
          for (const i of picked) items.push({ tris: sd.cells[i].tris, kind: 'picked' });
          if (this._regionHover != null && !picked.has(this._regionHover) && sd.cells[this._regionHover]) items.push({ tris: sd.cells[this._regionHover].tris, kind: 'hover' });
        }
      }
      this.vp.setRegions(items);
    },
    regionAt(e, f) {
      const sd = f?.sketch && this.sketchData[f.sketch]; if (!sd?.cells?.length) return null;
      const hit = this.vp.rayPlane(e, sd.frame.o, sd.frame.n); if (!hit) return null;
      const uv = this.sketchUV(sd, hit.point), ci = this.cellIndexAt(sd, uv);
      return ci >= 0 ? { sd, ci, uv } : null;
    },
    regionHover(e) {
      const h = this.regionAt(e, this.editFeature());
      const ci = h ? h.ci : null;
      this.vp.dom.style.cursor = h ? 'pointer' : '';
      if (ci !== this._regionHover) { this._regionHover = ci; this.renderRegions(); }
    },
    regionPick(e) {
      const f = this.editFeature(), h = this.regionAt(e, f); if (!h) return;
      const list = f.regions || (f.regions = []);
      const inCell = list.filter((q) => this.cellIndexAt(h.sd, q) === h.ci);
      if (inCell.length) f.regions = list.filter((q) => !inCell.includes(q));
      else {
        if (this.cellUsed(f.sketch, h.sd, h.ci)) this.toast('That area is already used by another feature', 'warn');
        list.push(h.uv.map((v) => Math.round(v * 1e4) / 1e4));
      }
      this.sessionChanged(); this.renderDialog(); this.renderRegions();
    },
    // a sketch: extrude it with the drag (the Extrude panel stays open for an exact value)
    ppSketch(h, e) {
      this.endPushPull();
      this.startFeature('extrude', { sketch: h.id });
      const f = this.editFeature(); if (!f || f.type !== 'extrude') return;
      f.distance = 1; f.direction = 'normal';
      this.sessionChanged(true); this.renderDialog();
      this.startManipDrag(e);
      this.setHint('Drag to set the height · then type an exact distance in the panel if you like · Enter (or OK) to finish');
    },
    ppKey(e) {
      const P = this.pp; if (!P) return false;
      const k = e.key;
      if (/^[0-9.,]$/.test(k) || (k === '-' && !P.typed)) { P.typed += k === ',' ? '.' : k; P.active ? this.ppDraw() : null; this.ppHint(); return true; }
      if ((k === 'n' || k === 'N') && !P.typed) { P.newComp = !P.newComp; this.toast(P.newComp ? 'New component: what you pull now becomes a separate part (N to switch back)' : 'Adds to the part it touches again'); this.ppHint(); if (P.active) this.ppDraw(); return true; }
      if (/^[dDØø]$/.test(k) && !P.typed) { P.typed = 'Ø'; P.active ? this.ppDraw() : null; this.ppHint(); return true; }
      if (k === 'Backspace') { if (P.typed) { P.typed = P.typed.slice(0, -1); if (P.active) this.ppDraw(); this.ppHint(); } return true; }
      if (k === 'Enter') {
        if (!P.typed) { if (P.active) this.ppCommit(); return true; }
        const dia = /^Ø/.test(P.typed);
        const v = Number(P.typed.replace(/^Ø/, '')); P.typed = '';
        if (!Number.isFinite(v) || (dia && v <= 0)) { this.toast(dia ? 'Type a diameter in mm, e.g. Ø 6.4' : 'Type a distance in mm, e.g. 12.5'); return true; }
        if (P.active?.csk) { if (dia || v < 0) { this.toast('Type the recess depth in mm, e.g. 2'); return true; } this.ppCommit(v); return true; }
        const target = P.active || P.last;
        if (dia && !(target?.curved && target.r)) { this.toast('A diameter (Ø) can only be typed for a round shaft or hole'); this.ppHint(); return true; }
        const fromDia = (t) => Math.round(t.s * (v / 2 - t.r) * 1000) / 1000;
        if (P.active) { this.ppCommit(dia ? fromDia(P.active) : (P.d < 0 ? -1 : 1) * v); return true; }
        const f = P.last && this.feat(P.last.id);
        if (!f) { this.toast('Pick a face first'); this.ppHint(); return true; }
        f.distance = dia ? fromDia(P.last) : (N(f.distance, 0) < 0 ? -1 : 1) * v;
        if (Math.abs(f.distance) < 1e-6) { this.toast('Distance must not be zero'); return true; }
        P.prev = { last: P.last, d: P.lastD };
        P.lastD = f.distance; P.pending = true;
        this.commit(); P.histAt = this.hIdx; this.toast(`${f.name} changed to ${fmt(f.distance, 2)} mm`); this.ppHint();
        return true;
      }
      if (k === 'Escape') {
        if (P.typed) { P.typed = ''; if (P.active) this.ppDraw(); this.ppHint(); return true; }
        if (P.active) { if (P.active.csk) { this.ppCskSet(P.active, P.active.base, true); this.requestRebuild(); } P.active = null; this.vp.setPushPreview(null); this.vp.setManipulator(null); this.ppHint(); return true; }
        this.endPushPull(); return true;
      }
      return false;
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
