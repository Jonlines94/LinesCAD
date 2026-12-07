// Application shell: left navigation rail with eight sections (Home, Design Studio, Build & Plan,
// Engineering Lab, Academy, Product Library, My Projects, Settings), full-window section pages,
// the Home dashboard, calculator pages and the Create & Learn / Professional experience modes.
// Installed onto App.prototype. Design Studio and the Engineering Lab tools are the existing
// workspaces; the other sections are pages drawn over them in #page.
import { el } from './forms.js';
import { icon } from './icons.js';
import { CALCULATORS, runCalc } from '../core/calc.js';
import { MISSIONS, loadProgress, progressInfo } from './labmissions.js';
import { POWER_MISSIONS, loadPowerProgress, powerLevel } from './powermissions.js';
import { CATALOG } from './powerparts.js';
import { EXAMPLES } from './examples.js';
import { CAD_LESSONS } from './cadlessons.js';
import { SOURCES, importCatalogue } from '../core/products.js';
import { makeLibrary } from './productsrc.js';
import { projectBom, bomCSV } from './projectbom.js';
import { ensureProject } from '../core/project.js';

const $ = (s) => document.querySelector(s);
export const SECTIONS = [
  ['home', 'Home', 'home'], ['design', 'Design Studio', 'design'], ['plan', 'Build & Plan', 'floorplan'], ['lab', 'Engineering Lab', 'lab'],
  ['academy', 'Academy', 'academy'], ['library', 'Product Library', 'library'], ['projects', 'My Projects', 'folder'], ['settings', 'Settings', 'settings'],
];
// one learner level across every academy track (XP from all tracks added together)
export const TIERS = [[0, 'Explorer'], [400, 'Apprentice'], [1500, 'Builder'], [3500, 'Specialist'], [7000, 'Professional']];
export function tierOf(xp) { let i = 0; while (i + 1 < TIERS.length && xp >= TIERS[i + 1][0]) i++; return { i, name: TIERS[i][1], base: TIERS[i][0], next: TIERS[i + 1]?.[0] ?? null }; }

function ago(t) {
  if (!t) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 90) return 'just now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  const d = Math.round(s / 86400); return d < 30 ? `${d} d ago` : new Date(t).toLocaleDateString();
}
const fmtNum = (v) => (typeof v === 'number' ? (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-GB') : String(+v.toFixed(3))) : v);
function fmtOut(v, unit) {
  if (v == null || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) {
    if (!v.length) return 'none';
    if (Array.isArray(v[0])) return v.map((r) => `${r[1]} × ${r[0]}${unit ? ` ${unit}` : ''}`).join(' + ');
    if (typeof v[0] === 'object') return null; // drawn as a table
    return v.map(fmtNum).join(', ');
  }
  return `${fmtNum(v)}${unit ? ` ${unit}` : ''}`;
}

// learner statistics and achievements from the progress each track keeps
export function academyStats() {
  const lp = loadProgress(), li = progressInfo(lp);
  const pp = loadPowerProgress(), pi = powerLevel(pp.xp || 0);
  const labDone = Object.keys(lp.done || {}), pwDone = Object.keys(pp.done || {});
  const cad = (() => { try { return JSON.parse(localStorage.getItem('linescad.cadProgress')) || { done: {} }; } catch { return { done: {} }; } })();
  const cadXp = Object.values(cad.done || {}).reduce((s, x) => s + (+x || 0), 0);
  const xp = li.xp + (pp.xp || 0) + cadXp;
  const kinds = (k) => labDone.filter((id) => MISSIONS.find((m) => m.id === id)?.kind === k).length;
  const stars = Object.values(lp.stars || {}).reduce((s, x) => s + x, 0);
  const A = [
    ['first-step', 'First step', 'Finish any mission', labDone.length + pwDone.length + Object.keys(cad.done || {}).length >= 1],
    ['homelabber', 'Homelabber', 'Finish 5 Homelab lessons', kinds('lesson') >= 5],
    ['fixer', 'Fixer', 'Solve 3 break / fix scenarios', kinds('fix') >= 3],
    ['on-site', 'On site', 'Complete an installer job', kinds('job') >= 1],
    ['budget', 'On budget', 'Earn 6 challenge stars', stars >= 6],
    ['sparky', 'Sparky', 'Finish a Panel Academy mission', pwDone.length >= 1],
    ['panel-pro', 'Panel builder', 'Finish 5 Panel Academy missions', pwDone.length >= 5],
    ['maker', 'Maker', 'Finish a CAD lesson', Object.keys(cad.done || {}).length >= 1],
    ['all-rounder', 'All-rounder', 'Missions in three academies', [labDone.length, pwDone.length, Object.keys(cad.done || {}).length].every((n) => n > 0)],
    ['k1', '1 000 XP', 'Earn 1 000 XP in total', xp >= 1000],
    ['k5', '5 000 XP', 'Earn 5 000 XP in total', xp >= 5000],
  ];
  return { xp, tier: tierOf(xp), lab: { ...li, done: labDone, total: MISSIONS.length }, power: { ...pi, done: pwDone, total: POWER_MISSIONS.length }, cad: { xp: cadXp, done: Object.keys(cad.done || {}) }, achievements: A };
}

export function installShell(App) {
  const P = App.prototype;
  const origWs = P.setWorkspace;
  P.setWorkspace = function (ws, tab) { origWs.call(this, ws, tab); if (!this._pageOpen) { this.section = ws === 'design' ? 'design' : 'lab'; this.renderNav?.(); } };
  P.showWelcome = function (recovery) { if (recovery) this._recovery = recovery; this.nav('home'); };

  Object.assign(P, {
    get library() { return (this._lib ||= makeLibrary()); },

    initShell() {
      if ($('#nav')) return;
      this.installFileDrop?.();
      document.body.classList.add('has-nav');
      const nav = el('nav', { id: 'nav', 'aria-label': 'Sections' });
      const page = el('section', { id: 'page', hidden: true });
      document.body.append(nav, page);
      this.makeResizable($('#browser'), 'right', 'browser', 170, 480);
      this.makeResizable($('#panel'), 'left', 'panel', 240, 560);
      // keys typed on a page never reach the CAD / electronics shortcuts underneath
      page.addEventListener('keydown', (e) => { if (!(e.ctrlKey || e.metaKey) || /^[1-8]$/.test(e.key)) e.stopPropagation(); if (e.key === 'Escape' && !e.target.closest('input,textarea,select')) this.nav(this._lastWs || 'design'); });
      window.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && /^[1-8]$/.test(e.key) && !$('#modal-root').children.length) { e.preventDefault(); e.stopPropagation(); this.nav(SECTIONS[+e.key - 1][0]); return; }
        if (this._pageOpen && !page.contains(e.target) && !(e.ctrlKey || e.metaKey) && !$('#modal-root').children.length) e.stopPropagation();
      }, true);
      // people who used LinesCAD before the modes existed keep every tool (Professional)
      if (!this.settings.experience) { let had = false; try { had = !!localStorage.getItem('lcad.settings'); } catch { /* none */ } this.settings.experience = had ? 'pro' : 'learn'; this.saveSettings(); }
      this.applyExperience();
      this.section = 'design';
      this.renderNav();
    },

    applyExperience() {
      const learn = (this.settings.experience || 'learn') === 'learn';
      document.body.classList.toggle('exp-learn', learn);
      document.body.classList.toggle('exp-pro', !learn);
    },
    setExperience(v) { this.settings.experience = v; this.saveSettings(); this.applyExperience(); this.renderRibbon(); if (this._pageOpen) this.renderPage(); this.toast(v === 'learn' ? 'Create & Learn: guided, with explanations and fewer advanced tools' : 'Professional: every tool, denser panels'); },

    renderNav() {
      const nav = $('#nav'); if (!nav) return;
      nav.innerHTML = '';
      nav.append(el('div', { class: 'nav-logo', title: 'LinesCAD', text: 'L' }));
      SECTIONS.forEach(([id, label, ic], i) => {
        if (id === 'settings') nav.append(el('div', { class: 'grow' }));
        const b = el('button', { class: 'nav-b' + (this.section === id ? ' on' : ''), title: `${label} (Ctrl+${i + 1})`, 'aria-label': label, 'aria-current': this.section === id ? 'page' : null }, el('span', { html: icon(ic, 22) }), el('small', { text: label.replace('Product ', '').replace('Engineering ', '').replace('Design ', '') }));
        b.addEventListener('click', () => this.nav(id));
        nav.append(b);
      });
    },

    // drag the edge of a side panel to resize it; double-click resets. Width remembered per panel.
    makeResizable(box, edge, key, min, max) {
      if (!box) return;
      const K = `lcad.panelW.${key}`;
      try { const w = +localStorage.getItem(K); if (w >= min && w <= max) box.style.width = `${w}px`; } catch { /* storage off */ }
      const h = el('div', { class: `rz rz-${edge}`, title: 'Drag to resize · double-click to reset' });
      box.style.position ||= 'relative'; box.append(h);
      h.addEventListener('pointerdown', (e) => {
        e.preventDefault(); h.setPointerCapture(e.pointerId);
        const x0 = e.clientX, w0 = box.getBoundingClientRect().width;
        const move = (ev) => { const d = (ev.clientX - x0) * (edge === 'right' ? 1 : -1); box.style.width = `${Math.round(Math.min(max, Math.max(min, w0 + d)))}px`; };
        const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); try { localStorage.setItem(K, parseInt(box.style.width, 10)); } catch { /* storage off */ } };
        h.addEventListener('pointermove', move); h.addEventListener('pointerup', up);
      });
      h.addEventListener('dblclick', () => { box.style.width = ''; try { localStorage.removeItem(K); } catch { /* storage off */ } });
    },

    // go to a section. 'design' and 'lab' tools are workspaces; everything else is a page
    nav(id, opts = {}) {
      if (id === 'design') { this.closePage(); this.section = 'design'; this.setWorkspace('design'); this.renderNav(); return; }
      if (id === 'workspace') { this.closePage(); this.renderNav(); return; }
      if (this.session && id !== this.section) this.endSession?.(false);
      if (!this._pageOpen) this._lastWs = this.workspace === 'electronics' ? 'lab-ws' : 'design';
      this.section = id; this.pageState = opts.state || (this._pageId === id ? this.pageState : {});
      this._pageId = id; this._pageOpen = true;
      const page = $('#page'); page.hidden = false; document.body.classList.add('page-on');
      this.hideWelcome?.();
      this.renderNav(); this.renderPage();
    },
    closePage() { const p = $('#page'); if (p) { p.hidden = true; p.innerHTML = ''; } this._pageOpen = false; document.body.classList.remove('page-on'); this.vp?.resize?.(); },
    // open an Engineering Lab / Build & Plan tool (an existing workspace)
    openTool(tab, after) {
      const sec = this.section;
      this.closePage();
      this.setWorkspace('electronics', tab);
      if (tab && this.elec.tab !== tab) this.elec.setTab(tab);
      this.section = sec === 'plan' ? 'plan' : 'lab'; this.renderNav();
      after?.();
    },

    renderPage() {
      const page = $('#page'); page.innerHTML = '';
      const id = this.section;
      const r = { home: this.pageHome, plan: this.pagePlan, lab: this.pageLab, academy: this.pageAcademy, library: this.pageLibrary, projects: this.pageProjects, settings: this.pageSettings }[id];
      const body = el('div', { class: 'pg' });
      page.append(body);
      try { r.call(this, body); } catch (e) { console.error(e); body.append(el('div', { class: 'pg-err', text: `This page could not be drawn: ${e.message}` })); }
    },

    // ------------------------------------------------------------------ helpers
    pgHead(title, sub, ...right) { return el('div', { class: 'pg-head' }, el('div', {}, el('h1', { text: title }), sub ? el('p', { text: sub }) : null), el('div', { class: 'grow' }), ...right); },
    card(ic, title, sub, fn, extra) { const b = el('button', { class: 'pg-card' + (extra?.cls ? ` ${extra.cls}` : '') }, el('span', { class: 'pg-ic', html: icon(ic, 26) }), el('div', {}, el('b', { text: title }), el('small', { text: sub }))); b.addEventListener('click', fn); return b; },
    bar(v, max) { const w = max ? Math.max(0, Math.min(100, (v / max) * 100)) : 100; return el('div', { class: 'pg-bar' }, el('i', { style: { width: `${w}%` } })); },

    // ------------------------------------------------------------------ HOME
    async pageHome(B) {
      const learn = (this.settings.experience || 'learn') === 'learn';
      const h = new Date().getHours();
      const modeSeg = el('div', { class: 'seg' }, ...[['learn', 'Create & Learn'], ['pro', 'Professional']].map(([k, l]) => { const b = el('button', { class: (this.settings.experience || 'learn') === k ? 'on' : '', text: l }); b.addEventListener('click', () => this.setExperience(k)); return b; }));
      B.append(this.pgHead(h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening', 'Design, plan, simulate and learn — all in one place.', modeSeg));
      const rec = this._recovery || await this.host.recovery?.().catch(() => null);
      if (rec?.doc && (rec.doc.features?.length || rec.doc.electronics)) {
        const yes = el('button', { class: 'primary', text: 'Recover' }), no = el('button', { text: 'Discard' });
        yes.addEventListener('click', () => { this.loadDoc(rec.doc, rec.path || null); this.savedJSON = ''; this.updateTitle(); this._recovery = null; this.toast('Recovered — save to keep it'); this.nav('design'); });
        no.addEventListener('click', () => { this.host.autosave(null); this._recovery = null; this.renderPage(); });
        B.append(el('div', { class: 'pg-recover' }, el('span', { html: icon('warn', 20) }), el('div', { class: 'grow' }, el('b', { text: 'Unsaved work was found' }), el('div', { text: `“${rec.name || 'Untitled'}”, autosaved ${ago(rec.time)}` })), no, yes));
      }
      const start = el('div', { class: 'pg-grid four' },
        this.card('new', 'New 3D design', 'Parts for 3D printing and making', () => this.newProject('design')),
        this.card('network', 'New network or homelab', 'Devices, cables, servers and racks', () => this.newProject('network')),
        this.card('bolt', 'New electrical panel', 'Switchboards and control cabinets', () => this.newProject('power')),
        this.card('open', 'Open…', 'A .lcad project from disk', () => this.open()),
        this.card('import', 'Import a 3D file', '3MF, STL or STEP — or drag it onto the window', () => this.importFile()));
      const cur = this.projectSummary();
      if (cur.any) start.prepend(this.card('versions', `Continue: ${this.docName || 'Untitled'}`, cur.text, () => this.continueProject(), { cls: 'accent' }));
      const S = academyStats();
      const nextLab = MISSIONS.find((m) => m.kind === 'lesson' && !S.lab.done.includes(m.id));
      const nextPw = POWER_MISSIONS.find((m) => !S.power.done.includes(m.id));
      const nextCad = CAD_LESSONS.find((L) => !S.cad.done.includes(L.id));
      const learnBox = el('div', { class: 'pg-box' }, el('h3', { text: 'Your learning' }),
        el('div', { class: 'pg-tier' }, el('b', { text: S.tier.name }), el('span', { text: `${S.xp} XP${S.tier.next ? ` · ${S.tier.next - S.xp} to ${TIERS[S.tier.i + 1][1]}` : ''}` })), this.bar(S.xp - S.tier.base, (S.tier.next ?? S.xp) - S.tier.base),
        el('div', { class: 'pg-rows' },
          el('div', {}, el('span', { text: 'Homelab Academy' }), el('small', { text: `${S.lab.done.length}/${S.lab.total} · ${S.lab.name}` })),
          el('div', {}, el('span', { text: 'Panel Academy' }), el('small', { text: `${S.power.done.length}/${S.power.total} · ${S.power.name}` })),
          el('div', {}, el('span', { text: '3D design lessons' }), el('small', { text: `${S.cad.done.length}/${CAD_LESSONS.length} · ${S.cad.xp} XP` }))),
        el('h4', { text: 'Recommended next' }),
        ...[nextCad && ['box', `3D design: ${nextCad.title}`, () => this.startCadLesson(nextCad.id)], nextLab && ['academy', `Homelab: ${nextLab.title}`, () => this.startLabMission(nextLab.id)], nextPw && ['bolt', `Panels: ${nextPw.title}`, () => this.startPanelMission(nextPw.id)]].filter(Boolean).map(([ic, t, fn]) => { const b = el('button', { class: 'pg-link' }, el('span', { html: icon(ic, 16) }), t); b.addEventListener('click', fn); return b; }),
        Object.assign(el('button', { class: 'pg-more', text: 'Open the Academy →' }), { onclick: () => this.nav('academy') }));
      const recent = await this.host.recent?.().catch(() => []) || [];
      const recBox = el('div', { class: 'pg-box' }, el('h3', { text: 'Recent projects' }));
      if (!recent.length) recBox.append(el('div', { class: 'pg-empty', text: this.host.browser ? 'Recent files are listed in the desktop app.' : 'Projects you open or save appear here.' }));
      for (const r of recent.slice(0, 6)) { const b = el('button', { class: 'pg-item', title: r.path }, el('span', { html: icon('file', 16) }), el('div', { class: 'grow' }, el('b', { text: r.name }), el('small', { text: r.dir })), el('small', { text: ago(r.mtime || r.time) })); b.addEventListener('click', async () => { await this.open(r.path); this.continueProject(); }); recBox.append(b); }
      recBox.append(Object.assign(el('button', { class: 'pg-more', text: 'All projects →' }), { onclick: () => this.nav('projects') }));
      const quick = el('div', { class: 'pg-box' }, el('h3', { text: 'Quick tools' }), el('div', { class: 'pg-chips' }, ...['cable', 'subnet', 'tiles', 'paint', 'beam', 'ohm', 'poe', 'cutting'].map((id) => { const c = CALCULATORS.find((x) => x.id === id); const b = el('button', { class: 'pg-chip', text: c.title }); b.addEventListener('click', () => this.nav(c.area === 'plan' ? 'plan' : 'lab', { state: { calc: id } })); return b; })));
      const L = this.library, prods = [...new Set([...L.data.saved, ...L.data.recent])].map((id) => L.get(id)).filter(Boolean).slice(0, 6);
      const prodBox = el('div', { class: 'pg-box' }, el('h3', { text: 'Recent & saved products' }));
      if (!prods.length) prodBox.append(el('div', { class: 'pg-empty', text: 'Products you open or save in the Product Library appear here.' }));
      for (const p of prods) { const b = el('button', { class: 'pg-item' }, el('span', { html: icon(L.isSaved(p.id) ? 'fix' : 'box', 16) }), el('div', { class: 'grow' }, el('b', { text: p.name }), el('small', { text: p.cat.join(' › ') }))); b.addEventListener('click', () => this.nav('library', { state: { open: p.id } })); prodBox.append(b); }
      B.append(el('h2', { text: 'Start' }), start, el('div', { class: 'pg-cols' }, ...(learn ? [learnBox, recBox] : [recBox, learnBox])), el('div', { class: 'pg-cols' }, quick, prodBox));
    },

    projectSummary() {
      const d = this.doc, e = d.electronics || {};
      const parts = [];
      if (d.features?.length) parts.push(`${d.features.length} design steps`);
      if (e.network?.devices?.length) parts.push(`${e.network.devices.length} network devices`);
      if (e.circuit?.parts?.length) parts.push(`${e.circuit.parts.length} circuit parts`);
      if (e.power?.parts?.length) parts.push(`${e.power.parts.length} panel parts`);
      return { any: parts.length > 0, text: parts.join(' · ') || 'Empty project' };
    },
    continueProject() {
      const e = this.doc.electronics || {};
      if (this.doc.features?.length || !(e.network?.devices?.length || e.power?.parts?.length || e.circuit?.parts?.length)) return this.nav('design');
      this.openTool(e.power?.parts?.length && !e.network?.devices?.length ? 'power' : e.network?.devices?.length ? 'network' : 'circuit');
    },
    async newProject(kind) {
      if (this.projectSummary().any) { const before = this.doc; await this.newDoc(); if (this.doc === before) return; }
      if (kind === 'design') this.nav('design'); else this.openTool(kind);
    },
    startLabMission(id) { this.openTool('network', () => { this.elec.openMissions(); this.elec.startMission(id); }); },
    startPanelMission(id) { this.openTool('power', () => { this.elec.pw.openMissions(id); }); },

    // ------------------------------------------------------------ BUILD & PLAN
    pagePlan(B) {
      B.append(this.pgHead('Build & Plan', 'Plan rooms, racks and DIY jobs — quantities and costs worked out for you.'));
      B.append(el('div', { class: 'pg-grid three' },
        this.card('floorplan', 'House & room plan', 'Rooms, floors, cable runs and Wi-Fi coverage', () => this.openTool('network', () => { if (!this.elec.isHouse) this.elec.toggleHouse(); })),
        this.card('rack', 'Server room & 3D rack', 'Fill a rack, patch it, power it on', () => this.openTool('network', () => { if (!this.elec.is3d) this.elec.toggle3d(); })),
        this.card('bolt', 'Rack power & costs', 'Power draw, UPS runtime, running cost and shopping list', () => this.openTool('network', () => this.elec.rackView()))));
      this.calcSection(B, 'plan');
    },
    // ---------------------------------------------------------- ENGINEERING LAB
    pageLab(B) {
      B.append(this.pgHead('Engineering Lab', 'Simulators and engineering calculators. Every result shows its method and assumptions.'));
      B.append(el('div', { class: 'pg-grid three' },
        this.card('network', 'Network designer', 'Devices, cabling, VLANs, homelab servers and a terminal', () => this.openTool('network')),
        this.card('circuit', 'Circuit simulator', 'Breadboard electronics with live simulation and a scope', () => this.openTool('circuit')),
        this.card('bolt', 'Power & control panels', 'Switchboards and control cabinets up to 1000 V, generators and solar', () => this.openTool('power'))));
      this.calcSection(B, 'lab');
    },
    calcSection(B, area) {
      const list = CALCULATORS.filter((c) => c.area === area);
      const st = this.pageState;
      const cur = list.find((c) => c.id === st.calc) || null;
      const wrap = el('div', { class: 'calc' });
      const side = el('div', { class: 'calc-list' });
      let g = '';
      for (const c of list) {
        if (c.group !== g) { g = c.group; side.append(el('h4', { text: g })); }
        const b = el('button', { class: 'calc-b' + (cur === c ? ' on' : ''), text: c.title });
        b.addEventListener('click', () => { st.calc = c.id; this.renderPage(); $('#page .calc-form')?.scrollIntoView({ block: 'nearest' }); });
        side.append(b);
      }
      const main = el('div', { class: 'calc-main' });
      if (!cur) main.append(el('div', { class: 'pg-empty big', text: 'Choose a calculator on the left.' }));
      else this.calcForm(main, cur);
      B.append(el('h2', { text: area === 'plan' ? 'DIY & construction calculators' : 'Engineering calculators' }), wrap);
      wrap.append(side, main);
    },
    calcForm(main, c) {
      this._calcVals ||= {};
      const vals = (this._calcVals[c.id] ||= Object.fromEntries(c.inputs.map((i) => [i.k, i.def])));
      const out = el('div', { class: 'calc-out' });
      const form = el('div', { class: 'calc-form' });
      const run = () => {
        out.innerHTML = '';
        const r = runCalc(c.id, vals);
        if (r.error) { out.append(el('div', { class: 'calc-err', text: r.error })); return; }
        const t = el('table', { class: 'calc-tab' });
        const tables = [];
        for (const [k, l, u] of c.out) {
          const v = r[k]; const s = fmtOut(v, u);
          if (s === null) { tables.push([l, v]); continue; }
          t.append(el('tr', {}, el('th', { text: l }), el('td', { text: s })));
        }
        out.append(t);
        for (const [l, rows] of tables) {
          const keys = Object.keys(rows[0]).filter((k) => k !== 'i');
          out.append(el('h4', { text: l }), el('table', { class: 'calc-tab wide' }, el('tr', {}, ...keys.map((k) => el('th', { text: k }))), ...rows.map((row) => el('tr', {}, ...keys.map((k) => el('td', { text: Array.isArray(row[k]) ? row[k].join(', ') : fmtNum(row[k]) }))))));
        }
        const copy = el('button', { class: 'small', text: 'Copy results' });
        copy.addEventListener('click', () => { const txt = [c.title, ...c.inputs.map((i) => `${i.l}: ${vals[i.k]}${i.u ? ` ${i.u}` : ''}`), '', ...c.out.map(([k, l, u]) => `${l}: ${fmtOut(r[k], u) ?? JSON.stringify(r[k])}`)].join('\n'); navigator.clipboard?.writeText(txt).then(() => this.toast('Copied'), () => this.toast('Copy is not available here', 'warn')); });
        out.append(el('div', { class: 'calc-act' }, copy));
      };
      for (const i of c.inputs) {
        let inp;
        if (i.t === 'sel') { inp = el('select', {}, ...i.o.map((o) => el('option', { value: o, text: o, selected: String(vals[i.k]) === String(o) }))); }
        else if (i.t === 'list') { inp = el('textarea', { rows: 4, spellcheck: 'false' }); inp.value = vals[i.k]; }
        else { inp = el('input', { type: i.t === 'num' ? 'number' : 'text', step: 'any', value: vals[i.k] }); }
        inp.addEventListener('input', () => { vals[i.k] = inp.value; run(); });
        form.append(el('label', { class: 'calc-in' + (i.t === 'list' ? ' wide' : '') }, el('span', { text: i.l }), el('div', { class: 'calc-v' }, inp, i.u ? el('small', { text: i.u }) : null)));
      }
      const learn = (this.settings.experience || 'learn') === 'learn';
      const how = el('details', { class: 'calc-how', open: learn }, el('summary', { text: 'Method and assumptions' }), el('p', { text: c.method || '' }), el('p', { class: 'calc-note', text: 'Results are calculations from the stated method, for planning and learning. They are not a certified design: check against the standards, manufacturer data and a competent person for real installations.' }));
      main.append(el('h3', { text: c.title }), form, out, how);
      run();
    },

    // ----------------------------------------------------------------- ACADEMY
    pageAcademy(B) {
      const S = academyStats();
      B.append(this.pgHead('Academy', 'Learn by doing: guided missions, break / fix scenarios and real-world jobs.'));
      B.append(el('div', { class: 'pg-tierbar' },
        el('div', { class: 'tiers' }, ...TIERS.map(([x, n], i) => el('div', { class: 'tier' + (i < S.tier.i ? ' done' : i === S.tier.i ? ' on' : '') }, el('b', { text: n }), el('small', { text: `${x}+ XP` })))),
        el('div', { class: 'pg-tier' }, el('b', { text: `${S.xp} XP` }), el('span', { text: S.tier.next ? `${S.tier.next - S.xp} XP to ${TIERS[S.tier.i + 1][1]}` : 'Top tier reached' })), this.bar(S.xp - S.tier.base, (S.tier.next ?? S.xp) - S.tier.base)));
      const track = (ic, title, sub, done, total, level, fn, extra) => el('div', { class: 'pg-track' }, el('span', { class: 'pg-ic', html: icon(ic, 28) }), el('div', { class: 'grow' }, el('b', { text: title }), el('small', { text: sub }), this.bar(done, total), el('small', { text: `${done} of ${total} finished · ${level}` })), extra || null, Object.assign(el('button', { class: 'primary', text: done ? 'Continue' : 'Start' }), { onclick: fn }));
      const labLessons = MISSIONS.filter((m) => m.kind !== 'job');
      const jobs = MISSIONS.filter((m) => m.kind === 'job');
      B.append(el('h2', { text: 'Learning paths' }), el('div', { class: 'pg-tracks' },
        this.cadTrack ? this.cadTrack(track) : null,
        track('network', 'Homelab Academy', 'Servers, VMs, Docker, DNS, NAS, UPS, VLANs and remote access — plus break / fix scenarios and budget challenges.', labLessons.filter((m) => S.lab.done.includes(m.id)).length, labLessons.length, S.lab.name, () => this.openTool('network', () => this.elec.openMissions())),
        track('camera', 'Network installer jobs', 'On-site jobs from apprentice to professional: cabling, PoE, cameras, Wi-Fi surveys and fault finding.', jobs.filter((m) => S.lab.done.includes(m.id)).length, jobs.length, S.lab.name, () => this.openTool('network', () => this.elec.openMissions())),
        track('bolt', 'Panel Academy', 'Electrical panels: isolation, protection, testing, motor control, generators, solar and fault finding (simulated).', S.power.done.length, S.power.total, S.power.name, () => this.openTool('power', () => this.elec.pw.showMissions()))));
      B.append(el('h2', { text: 'Achievements' }), el('div', { class: 'pg-badges' }, ...S.achievements.map(([, n, d, got]) => el('div', { class: 'badge' + (got ? ' got' : ''), title: d }, el('span', { html: icon(got ? 'fix' : 'info', 22) }), el('b', { text: n }), el('small', { text: d })))));
      B.append(el('p', { class: 'pg-note', text: 'Progress is stored on this computer. Simulated equipment behaves like the real thing in the ways each mission teaches, but it is a simulation: figures are estimates and nothing here is a qualification.' }));
    },

    // --------------------------------------------------------- PRODUCT LIBRARY
    pageLibrary(B) {
      const L = this.library, st = this.pageState;
      st.q ??= ''; st.cat ??= []; st.source ??= ''; st.cmp ??= []; st.sort ??= 'relevance';
      const imp = el('button', { text: 'Import catalogue or shared pack…' }); imp.addEventListener('click', () => this.importSupplier());
      const share = el('button', { text: 'Share my products…', title: 'Save the products you entered as a file others can import (offline, no account needed)' });
      share.addEventListener('click', async () => {
        const mine = L.data.user || [];
        if (!mine.length) { this.toast('Add your own products first — built-in items are already in everyone\'s library'); return; }
        const pack = { format: 'linescad-products', version: 1, made: new Date().toISOString(), note: 'User-entered products shared from LinesCAD. Importing labels them as supplier/user data, never verified.', products: mine.map(({ id, ...p }) => p) };
        const f = await this.host.exportFile({ suggestedName: 'my-linescad-products.json', ext: 'json', data: JSON.stringify(pack, null, 1) });
        if (f) this.toast(`Shared ${mine.length} product${mine.length > 1 ? 's' : ''}`);
      });
      const add = el('button', { class: 'primary', text: '+ Add a product' }); add.addEventListener('click', () => this.editProduct());
      B.append(this.pgHead('Product Library', 'Parts and equipment with specifications, power, rack space, weight and cost — ready to place into a design.', share, imp, add));
      B.append(el('div', { class: 'lib-legend' }, ...Object.entries(SOURCES).map(([k, s]) => el('span', { class: `src src-${k}`, title: s.note, text: s.label })), el('small', { text: 'Hover a label for what it means. Built-in parts are generic with typical figures; real products come from supplier catalogues you import or from datasheets you enter.' })));
      const q = el('input', { type: 'search', placeholder: 'Search products, makers, specs…', value: st.q });
      const results = el('div', { class: 'lib-res' });
      const src = el('select', {}, el('option', { value: '', text: 'All sources' }), ...Object.entries(SOURCES).map(([k, s]) => el('option', { value: k, text: s.label, selected: st.source === k })));
      const sort = el('select', {}, ...[['relevance', 'Best match'], ['name', 'Name'], ['price', 'Price'], ['power', 'Power']].map(([k, l]) => el('option', { value: k, text: `Sort: ${l}`, selected: st.sort === k })));
      const rack = el('label', { class: 'chk' }, Object.assign(el('input', { type: 'checkbox' }), { checked: !!st.rackOnly }), ' Rack-mount only');
      const saved = el('label', { class: 'chk' }, Object.assign(el('input', { type: 'checkbox' }), { checked: !!st.saved }), ' Saved only');
      const tree = el('div', { class: 'lib-tree' });
      const drawTree = () => {
        tree.innerHTML = '';
        const node = (n, path, depth) => {
          for (const k of n.kids.values()) {
            const p = [...path, k.name]; const on = st.cat.length >= p.length && p.every((x, i) => st.cat[i] === x);
            const b = el('button', { class: 'lib-cat' + (on && st.cat.length === p.length ? ' on' : ''), style: { paddingLeft: `${8 + depth * 12}px` } }, el('span', { text: k.name }), el('small', { text: k.n }));
            b.addEventListener('click', () => { st.cat = on && st.cat.length === p.length ? path : p; drawTree(); draw(); });
            tree.append(b);
            if (on && depth < 3) node(k, p, depth + 1);
          }
        };
        const all = el('button', { class: 'lib-cat' + (!st.cat.length ? ' on' : '') }, el('span', { text: 'All products' }), el('small', { text: L.all().length }));
        all.addEventListener('click', () => { st.cat = []; drawTree(); draw(); });
        tree.append(all); node(L.categories(), [], 0);
      };
      const draw = () => {
        results.innerHTML = '';
        const list = L.search({ q: st.q, cat: st.cat, source: st.source, rackOnly: st.rackOnly, saved: st.saved, sort: st.sort });
        results.append(el('div', { class: 'lib-count', text: `${list.length} product${list.length === 1 ? '' : 's'}${st.cmp.length ? ` · ${st.cmp.length} to compare` : ''}` }));
        if (st.cmp.length) { const c = el('button', { class: 'primary small', text: `Compare ${st.cmp.length}` }); c.addEventListener('click', () => this.compareProducts(st.cmp)); const x = el('button', { class: 'small', text: 'Clear' }); x.addEventListener('click', () => { st.cmp = []; draw(); }); results.lastChild.append(' ', c, ' ', x); }
        for (const p of list.slice(0, 200)) results.append(this.productRow(p, draw));
        if (list.length > 200) results.append(el('div', { class: 'pg-empty', text: `Showing the first 200 — search or pick a category to narrow it down.` }));
      };
      q.addEventListener('input', () => { st.q = q.value; draw(); });
      src.addEventListener('change', () => { st.source = src.value; draw(); });
      sort.addEventListener('change', () => { st.sort = sort.value; draw(); });
      rack.querySelector('input').addEventListener('change', (e) => { st.rackOnly = e.target.checked; draw(); });
      saved.querySelector('input').addEventListener('change', (e) => { st.saved = e.target.checked; draw(); });
      B.append(el('div', { class: 'lib' }, tree, el('div', { class: 'lib-main' }, el('div', { class: 'lib-filters' }, q, src, sort, rack, saved), results)));
      drawTree(); draw();
      setTimeout(() => q.focus(), 0);
      if (st.open) { const id = st.open; st.open = null; const p = L.get(id); if (p) this.productDetail(p); }
    },
    productRow(p, redraw) {
      const L = this.library, st = this.pageState;
      const facts = [p.priceGBP != null && `£${p.priceGBP.toFixed(0)}`, p.powerW != null && `${+p.powerW.toFixed(1)} W`, p.rackU && `${p.rackU} U`, p.weightKg != null && `${p.weightKg} kg`].filter(Boolean);
      const star = el('button', { class: 'icon-b' + (L.isSaved(p.id) ? ' on' : ''), title: L.isSaved(p.id) ? 'Saved — click to remove' : 'Save', text: L.isSaved(p.id) ? '★' : '☆' });
      star.addEventListener('click', (e) => { e.stopPropagation(); L.toggleSaved(p.id); redraw(); });
      const cmp = Object.assign(el('input', { type: 'checkbox', title: 'Compare' }), { checked: st.cmp.includes(p.id) });
      cmp.addEventListener('click', (e) => e.stopPropagation());
      cmp.addEventListener('change', () => { st.cmp = cmp.checked ? [...st.cmp, p.id].slice(-4) : st.cmp.filter((x) => x !== p.id); redraw(); });
      const row = el('div', { class: 'lib-row', tabindex: 0 }, cmp, el('div', { class: 'grow' }, el('b', { text: p.name }), el('small', { text: [p.maker !== 'Generic' && p.maker, p.model, p.cat.slice(1).join(' › ')].filter(Boolean).join(' · ') })), el('span', { class: 'lib-facts', text: facts.join(' · ') }), el('span', { class: `src src-${p.source}`, title: SOURCES[p.source].note, text: SOURCES[p.source].label }), star);
      row.addEventListener('click', () => this.productDetail(p));
      row.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.productDetail(p); });
      return row;
    },
    async productDetail(p) {
      const L = this.library; L.touch(p.id);
      const facts = [['Data source', `${SOURCES[p.source].label} — ${SOURCES[p.source].note}`], ['Category', p.cat.join(' › ')], p.maker && ['Maker', p.maker], p.model && ['Model', p.model], p.supplier && ['Supplier', p.supplier], p.sku && ['Supplier code', p.sku],
        ['Price', p.priceGBP != null ? `£${p.priceGBP.toFixed(2)}${p.source === 'estimate' ? ' (typical UK street price, estimate)' : ''}` : 'not known'], ['Power', p.powerW != null ? `${+p.powerW.toFixed(1)} W typical${p.powerMaxW != null ? `, ${+p.powerMaxW.toFixed(1)} W max` : ''}` : 'not known'],
        p.rackU && ['Rack space', `${p.rackU} U`], ['Weight', p.weightKg != null ? `${p.weightKg} kg` : 'not known'], p.dims && ['Size (W × H × D)', `${p.dims.join(' × ')} mm`], p.checked && ['Checked against datasheet', p.checked]].filter(Boolean);
      const box = el('div', { class: 'prod' }, p.desc ? el('p', { text: p.desc }) : null,
        el('table', { class: 'calc-tab' }, ...facts.map(([k, v]) => el('tr', {}, el('th', { text: k }), el('td', { text: v })))),
        p.specs.length ? el('h4', { text: 'Specifications' }) : null,
        p.specs.length ? el('table', { class: 'calc-tab' }, ...p.specs.map(([k, v, u]) => el('tr', {}, el('th', { text: k }), el('td', { text: `${v}${u ? ` ${u}` : ''}` })))) : null);
      if (p.datasheet) { const a = el('button', { class: 'small', text: 'Open datasheet in browser' }); a.addEventListener('click', () => this.host.openLink ? this.host.openLink(p.datasheet) : window.open(p.datasheet, '_blank', 'noopener')); box.append(a); }
      const btns = [{ label: 'Close', value: null, cancel: true }];
      if (p.provider === 'user') btns.unshift({ label: 'Delete', value: 'del', danger: true }, { label: 'Edit', value: 'edit' });
      btns.push({ label: L.isSaved(p.id) ? 'Unsave' : 'Save', value: 'save' });
      if (p.place) btns.push({ label: 'Place in design', value: 'place', primary: true });
      const v = await this.modal(p.name, box, btns);
      if (v === 'place') this.placeProduct(p);
      else if (v === 'save') { L.toggleSaved(p.id); if (this.section === 'library') this.renderPage(); }
      else if (v === 'edit') this.editProduct(p);
      else if (v === 'del') { L.removeUser(p.id); this.renderPage(); }
    },
    placeProduct(p) {
      const k = p.place?.kind;
      if (!k) return this.toast('This product has no drawing symbol yet — add it to the project BOM from My Projects', 'warn');
      if (k === 'net' || k === 'circuit') {
        this.openTool(k === 'net' ? 'network' : 'circuit', () => {
          const E = this.elec; E.place = { kind: k === 'net' ? 'dev' : 'part', type: p.place.type, rot: 0 }; E.tool = 'select'; E.sel.clear(); E.renderLib(); E.render(); E.renderHint();
        });
      } else if (k === 'power') {
        const hits = CATALOG.filter((e) => e.label === p.place.type); const it = hits[(p.place.n || 1) - 1] || hits[0];
        if (!it) return this.toast('That catalogue part is no longer available', 'warn');
        this.openTool('power', () => { const W = this.elec.pw; W.place = { entry: it }; W.tool = 'select'; W.wiring = null; W.renderLib(); W.render(); W.renderHint(); });
      }
      this.toast(`Click in the drawing to place: ${p.name}`);
    },
    async compareProducts(ids) {
      const { products, rows } = this.library.compare(ids);
      const t = el('table', { class: 'calc-tab wide cmp' }, el('tr', {}, el('th', {}), ...products.map((p) => el('th', { text: p.name }))), ...rows.map((r) => el('tr', { class: new Set(r.slice(1)).size > 1 ? 'diff' : '' }, el('th', { text: r[0] }), ...r.slice(1).map((x) => el('td', { text: x })))));
      await this.modal('Compare products', el('div', { class: 'prod wide' }, el('p', { class: 'pg-note', text: 'Rows that differ are highlighted.' }), t), [{ label: 'Close', value: null, primary: true, cancel: true }]);
    },
    async editProduct(p = {}) {
      const f = { name: p.name || '', maker: p.maker || '', model: p.model || '', cat: (p.cat || ['My products']).join('/'), price: p.priceGBP ?? '', power: p.powerW ?? '', weight: p.weightKg ?? '', rackU: p.rackU ?? '', w: p.dims?.[0] ?? '', h: p.dims?.[1] ?? '', d: p.dims?.[2] ?? '', datasheet: p.datasheet || '', checked: p.checked || '', verified: p.source === 'verified', desc: p.desc || '', specs: (p.specs || []).map((s) => s.join(' | ')).join('\n') };
      const F = [['name', 'Name *'], ['maker', 'Maker'], ['model', 'Model'], ['cat', 'Category (use / for sub-folders)'], ['price', 'Price (£)', 'number'], ['power', 'Power, typical (W)', 'number'], ['weight', 'Weight (kg)', 'number'], ['rackU', 'Rack units (U)', 'number'], ['w', 'Width (mm)', 'number'], ['h', 'Height (mm)', 'number'], ['d', 'Depth (mm)', 'number'], ['datasheet', 'Datasheet link (https://…)'], ['checked', 'Checked against datasheet on (YYYY-MM-DD)']];
      const box = el('div', { class: 'prod-form' });
      for (const [k, l, t] of F) { const i = el('input', { type: t || 'text', value: f[k], step: 'any' }); i.addEventListener('input', () => { f[k] = i.value; }); box.append(el('label', {}, el('span', { text: l }), i)); }
      const ver = Object.assign(el('input', { type: 'checkbox' }), { checked: f.verified }); ver.addEventListener('change', () => { f.verified = ver.checked; });
      const sp = el('textarea', { rows: 4, placeholder: 'One per line: label | value | unit' }); sp.value = f.specs; sp.addEventListener('input', () => { f.specs = sp.value; });
      const ds = el('textarea', { rows: 2 }); ds.value = f.desc; ds.addEventListener('input', () => { f.desc = ds.value; });
      box.append(el('label', { class: 'wide chk' }, ver, ' I checked these figures against the manufacturer datasheet (needs the link and date)'), el('label', { class: 'wide' }, el('span', { text: 'Specifications' }), sp), el('label', { class: 'wide' }, el('span', { text: 'Notes' }), ds));
      for (;;) {
        const v = await this.modal(p.id ? 'Edit product' : 'Add a product', box, [{ label: 'Cancel', value: null, cancel: true }, { label: 'Save', value: 'ok', primary: true }]);
        if (!v) return;
        const r = this.library.addUser({ id: p.id, name: f.name, maker: f.maker, model: f.model, cat: f.cat, price: f.price, power: f.power, weight: f.weight, rackU: f.rackU, w: f.w, h: f.h, d: f.d, datasheet: f.datasheet, checked: f.checked, desc: f.desc, source: f.verified ? 'verified' : 'user', specs: f.specs.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter((s) => s[0]) });
        if (r.errors) { this.toast(r.errors[0], 'warn'); continue; }
        this.toast(`Saved “${r.product.name}” to your library`); if (this.section === 'library') this.renderPage(); return;
      }
    },
    async importSupplier() {
      const name = el('input', { type: 'text', placeholder: 'Supplier name' });
      const file = el('input', { type: 'file', accept: '.csv,.json,text/csv,application/json' });
      const L = this.library;
      const list = el('div', { class: 'pg-rows' }, ...Object.entries(L.data.suppliers).map(([n, ps]) => { const x = el('button', { class: 'small', text: 'Remove' }); x.addEventListener('click', () => { L.removeSupplier(n); x.parentElement.remove(); }); return el('div', {}, el('span', { text: `${n} — ${ps.length} products` }), x); }));
      const box = el('div', { class: 'prod' }, el('p', { text: 'Import a product list your supplier gives you (CSV or JSON). Use only data you have the right to use. Columns: name, maker, model, category, price, power, weight, rackU, w, h, d, datasheet, sku, description.' }), el('label', { class: 'prod-l' }, 'Supplier ', name), el('label', { class: 'prod-l' }, 'File ', file), el('p', { class: 'pg-note', text: 'Imported items are labelled “Supplier”. Each row is checked; rows with bad values are skipped and listed.' }), list);
      const v = await this.modal('Import a supplier catalogue', box, [{ label: 'Cancel', value: null, cancel: true }, { label: 'Import', value: 'ok', primary: true }]);
      if (!v || !file.files[0]) return;
      if (file.files[0].size > 20e6) return this.toast('That file is larger than 20 MB', 'warn');
      try {
        const res = importCatalogue(await file.files[0].text(), name.value || file.files[0].name.replace(/\.\w+$/, ''));
        const n = L.addSupplier(res);
        this.toast(`Imported ${n} products from ${res.supplier}${res.rejected.length ? ` · ${res.rejected.length} rows skipped (first: row ${res.rejected[0].row}: ${res.rejected[0].errors[0]})` : ''}`, res.rejected.length ? 'warn' : 'info');
        if (this.section === 'library') this.renderPage();
      } catch (e) { this.toast(`Could not read that file: ${e.message}`, 'error'); }
    },

    // ------------------------------------------------------------- MY PROJECTS
    async pageProjects(B) {
      const save = el('button', { text: 'Save' }); save.addEventListener('click', () => this.save(false));
      const saveAs = el('button', { text: 'Save as…' }); saveAs.addEventListener('click', () => this.save(true));
      const open = el('button', { class: 'primary', text: 'Open…' }); open.addEventListener('click', async () => { await this.open(); this.renderPage(); });
      B.append(this.pgHead('My Projects', 'One project file holds the 3D design, network, circuit and electrical panel together.', open));
      const s = this.projectSummary();
      const cur = el('div', { class: 'pg-box' }, el('h3', { text: 'Current project' }), el('div', { class: 'pg-tier' }, el('b', { text: this.docName || 'Untitled' }), el('span', { text: this.dirty ? 'unsaved changes' : this.filePath ? 'saved' : 'not saved yet' })),
        el('div', { class: 'pg-empty', text: this.filePath || 'Not saved to a file yet.' }), el('p', { text: s.text }),
        el('div', { class: 'pg-btns' }, Object.assign(el('button', { class: 'primary', text: 'Continue working' }), { onclick: () => this.continueProject() }), save, saveAs, Object.assign(el('button', { text: 'Versions…' }), { onclick: () => this.versionsDialog?.() })));
      const bomBox = el('div', { class: 'pg-box' }, this.projectBomBox());
      const details = this.projectDetailsBox(), backups = await this.backupsBox();
      const recent = await this.host.recent?.().catch(() => []) || [];
      const rb = el('div', { class: 'pg-box' }, el('h3', { text: 'Recent' }));
      if (!recent.length) rb.append(el('div', { class: 'pg-empty', text: this.host.browser ? 'Recent files are listed in the desktop app.' : 'Projects you open or save appear here.' }));
      for (const r of recent.slice(0, 20)) {
        const b = el('div', { class: 'pg-item', title: r.path }, el('span', { html: icon('file', 16) }), el('div', { class: 'grow' }, el('b', { text: r.name }), el('small', { text: r.dir })), el('small', { text: ago(r.mtime || r.time) }));
        const o = el('button', { class: 'small', text: 'Open' }); o.addEventListener('click', async () => { await this.open(r.path); this.continueProject(); });
        const x = el('button', { class: 'small', title: 'Remove from this list (the file is not deleted)', text: '✕' }); x.addEventListener('click', () => { this.host.recentRemove?.(r.path); b.remove(); });
        b.append(o, x); rb.append(b);
      }
      const ex = el('div', { class: 'pg-grid four' }, ...EXAMPLES.map((e) => this.card('box', e.name, e.blurb || '3D design example', async () => { await this.openExample(e); this.nav('design'); })),
        this.card('network', 'Homelab example', 'A full homelab network with servers and apps', () => this.openTool('network', () => this.elec.exampleHomelab())),
        this.card('bolt', 'Panel example', 'A small distribution board and motor starter', () => this.openTool('power', () => this.elec.pw.example())));
      B.append(el('div', { class: 'pg-cols' }, cur, rb), bomBox, el('div', { class: 'pg-cols' }, details, backups), el('h2', { text: 'Examples' }), ex,
        el('p', { class: 'pg-note', text: 'Work is autosaved every few seconds to this computer while it has unsaved changes, and offered back after a crash. Saving writes a single .lcad file you can copy, back up or share.' }));
    },

    projectDetailsBox() {
      const P = ensureProject(this.doc);
      const box = el('div', { class: 'pg-box' }, el('h3', { text: 'Project details' }));
      const field = (k, label, ph, multi) => {
        const i = el(multi ? 'textarea' : 'input', { value: k === 'tags' ? P.tags.join(', ') : P[k] || '', placeholder: ph, rows: multi ? 3 : undefined });
        if (multi) i.value = P[k] || '';
        i.addEventListener('change', () => {
          const p = ensureProject(this.doc);
          if (k === 'tags') p.tags = i.value.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 20).map((t) => t.slice(0, 40));
          else p[k] = i.value.slice(0, k === 'notes' ? 5000 : 200);
          this.commit(); this.updateTitle();
        });
        return el('label', { class: 'prj-f' }, el('span', { text: label }), i);
      };
      box.append(el('div', { class: 'prj-form' }, field('title', 'Title', this.docName), field('client', 'Client / for', 'e.g. Smith kitchen'), field('site', 'Site / address', ''), field('tags', 'Tags', 'comma separated'), field('notes', 'Notes', 'Anything to remember about this job', true)),
        el('small', { class: 'pg-note', text: `Created ${new Date(P.created).toLocaleString()} · saved in the project file` }));
      return box;
    },
    projectBomBox() {
      const bom = projectBom(this.doc, this.library), t = bom.totals;
      const box = el('div', { class: 'prj-bom' }, el('h3', { text: 'Parts list (whole project)' }));
      if (!bom.sections.length) { box.append(el('div', { class: 'pg-empty', text: 'No network, panel or circuit parts yet. 3D printed parts are listed in the Design Studio (print estimate).' })); return box; }
      const money = (v) => `£${v.toFixed(2)}`;
      for (const s of bom.sections) {
        const tb = el('table', { class: 'calc-t' }, el('tr', {}, ...['Item', 'Qty', 'Each', 'Line', 'Source'].map((h) => el('th', { text: h }))));
        for (const l of s.lines) {
          const p = l.product;
          const nm = el('td', { title: l.refs.join(', ') }, p ? Object.assign(el('button', { class: 'linkish', text: l.name }), { onclick: () => this.productDetail(p) }) : l.name);
          tb.append(el('tr', {}, nm, el('td', { text: String(l.qty) }), el('td', { text: p?.priceGBP != null ? money(p.priceGBP) : '—' }), el('td', { text: p?.priceGBP != null ? money(p.priceGBP * l.qty) : '—' }),
            el('td', {}, p ? el('span', { class: `src ${p.source}`, text: SOURCES[p.source]?.label || p.source }) : el('small', { text: 'not in library' }))));
        }
        box.append(el('details', { open: bom.sections.length < 3 }, el('summary', { text: `${s.title} · ${s.lines.reduce((a, l) => a + l.qty, 0)} items` }), tb));
      }
      box.append(el('div', { class: 'pg-rows' },
        el('div', {}, el('span', { text: 'Priced total' }), el('b', { text: money(t.price) })),
        t.unpriced ? el('div', {}, el('span', { text: 'Items without a price' }), el('b', { text: String(t.unpriced) })) : null,
        t.watts ? el('div', {}, el('span', { text: 'Typical power (devices + loads)' }), el('b', { text: t.watts >= 1000 ? `${(t.watts / 1000).toFixed(2)} kW` : `${t.watts} W` })) : null,
        t.rackU ? el('div', {}, el('span', { text: 'Rack space' }), el('b', { text: `${t.rackU} U` })) : null));
      box.append(el('p', { class: 'pg-note', text: `Prices and power are ${t.sources.estimate ? 'mostly built-in estimates (typical UK prices for a generic product), ' : ''}from the Product Library — check real quotes before buying. Add supplier catalogues or your own products in the Library to replace estimates.` }));
      const csv = el('button', { text: 'Export CSV…' });
      csv.addEventListener('click', async () => { const p = await this.host.exportFile({ suggestedName: `${this.docName} parts list.csv`, ext: 'csv', data: bomCSV(bom) }); if (p) this.toast('Parts list exported'); });
      box.append(el('div', { class: 'pg-btns' }, csv));
      return box;
    },
    async backupsBox() {
      const box = el('div', { class: 'pg-box' }, el('h3', { text: 'Backups' }));
      if (!this.host.backups) { box.append(el('div', { class: 'pg-empty', text: 'Backups are kept by the desktop app.' })); return box; }
      const list = await this.host.backups().catch(() => []);
      box.append(el('p', { class: 'pg-note', text: 'Before each save overwrites a project, the previous file is copied here (last 10 per project). Older files upgraded to the new format also keep their original next to them.' }));
      if (!list.length) box.append(el('div', { class: 'pg-empty', text: 'No backups yet.' }));
      for (const b of list.slice(0, 15)) {
        const o = el('button', { class: 'small', text: 'Open' }); o.addEventListener('click', async () => { await this.open(b.path); this.filePath = null; this.savedJSON = ''; this.updateTitle(); this.toast('Opened a backup copy — use Save as to keep it'); this.renderPage(); });
        box.append(el('div', { class: 'pg-item' }, el('span', { html: icon('file', 16) }), el('div', { class: 'grow' }, el('b', { text: b.name.replace(/ \d{4}-\d\d-\d\dT.*$/, '') }), el('small', { text: `${ago(b.mtime)} · ${(b.size / 1024).toFixed(0)} KB` })), o));
      }
      return box;
    },

    // ----------------------------------------------------------------- SETTINGS
    pageSettings(B) {
      B.append(this.pgHead('Settings', 'How LinesCAD looks and behaves on this computer.'));
      const seg = (cur, opts, fn) => el('div', { class: 'seg' }, ...opts.map(([k, l]) => { const b = el('button', { class: cur === k ? 'on' : '', text: l }); b.addEventListener('click', () => fn(k)); return b; }));
      const row = (t, sub, ctl) => el('div', { class: 'set-row' }, el('div', { class: 'grow' }, el('b', { text: t }), el('small', { text: sub })), ctl);
      const all = el('button', { text: 'All settings…' }); all.addEventListener('click', () => this.settingsDialog());
      const keys = el('button', { text: 'Keyboard shortcuts' }); keys.addEventListener('click', () => this.shortcuts?.());
      const upd = el('button', { text: 'Check for updates' }); upd.addEventListener('click', () => this.checkForUpdates?.(true));
      B.append(el('div', { class: 'pg-box' },
        row('Experience', 'Create & Learn: guided, explanations open, advanced tools tucked away. Professional: every tool, denser panels.', seg(this.settings.experience || 'learn', [['learn', 'Create & Learn'], ['pro', 'Professional']], (k) => this.setExperience(k))),
        row('Theme', 'Light, dark, or follow Windows.', seg(this.settings.theme || 'light', [['light', 'Light'], ['dark', 'Dark'], ['system', 'System']], (k) => { this.settings.theme = k; this.saveSettings(); this.applyTheme(); this.renderPage(); })),
        row('Open Home at startup', 'Show the Home dashboard when LinesCAD starts.', (() => { const c = Object.assign(el('input', { type: 'checkbox' }), { checked: this.settings.showWelcome !== false }); c.addEventListener('change', () => { this.settings.showWelcome = c.checked; this.saveSettings(); }); return c; })()),
        this.aiSettingsRow ? this.aiSettingsRow(row) : null,
        row('More', 'Units, print bed, filament, mouse and keyboard presets, autosave, graphics.', el('div', { class: 'pg-btns' }, all, keys, upd))));
      B.append(el('div', { class: 'pg-box' }, el('h3', { text: 'Where your data lives' }), el('p', { text: 'Projects are .lcad files you save. Settings, learning progress and your product library are stored in this app’s local storage on this computer. Autosave and the recent-files list are in the app’s data folder. LinesCAD sends nothing anywhere unless you use a feature that says it goes online (update checks, and the AI assistant if you add a key).' })));
    },
  });
}
