// Electronics → Power: switchboards and control cabinets. A folder-tree library of real parts, a panel
// drawn to scale in millimetres (DIN rails, ducts, enclosures), terminal-to-terminal wiring with real
// wire sizes and colours, a live AC/DC simulation (protection trips, contactors pull in, motors spin,
// generators start, solar feeds in), operable devices (levers, buttons, e-stops, selectors, RCD test),
// electrician's test instruments and design checks. Stored in doc.electronics.power.
import { el, isTrackpadPan } from './forms.js';
import { icon } from './icons.js';
import { PTYPES, CATALOG, catalogTree, countTree, makePart, sizeOf, termsOf, termPos, WIRE_MM2, WIRE_IZ, WIRE_COLS, M as MOD, coilOf, PV_MODULES } from './powerparts.js';
import { PowerSim, powerIssues, plcCompile } from './powersim.js';
import { ART_DEFS, partSvg, termsSvg, wireSvg, wireRoute, autoColour, isControlTerm, live, fmtAmp, wireHex } from './powerart.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let idn = 0;
const nid = (p) => `${p}${Date.now().toString(36)}${(idn++).toString(36)}`;
const clone = (o) => JSON.parse(JSON.stringify(o));
const LAYER = (p) => (p.type === 'encl' ? 0 : p.type === 'rail' || p.type === 'duct' ? 1 : p.type === 'note' ? 4 : 2);
const DC_TYPES = new Set(['psu', 'plc', 'pvmod', 'pvstring', 'battery', 'mppt', 'prox']);

export const INSTRUMENTS = {
  volt: { label: 'Multimeter (voltage)', probes: 2, hint: 'Touch the red and black probes on two terminals — AC and DC volts read live' },
  clamp: { label: 'Clamp meter (current)', probes: 0, hint: 'Click a wire to clamp it — reads the current through that conductor' },
  ohm: { label: 'Continuity / resistance', probes: 2, hint: 'Isolate first! Then probe two terminals — beeps below 2 Ω' },
  ir: { label: 'Insulation tester (500 V)', probes: 2, hint: 'Dead test: probe L or N and PE, press TEST — want > 1 MΩ. Disconnect electronics and SPDs first' },
  loop: { label: 'Loop tester (Zs / PFC)', probes: 2, hint: 'Live test: probe line and PE (Zs) or line and N, press TEST' },
  rcd: { label: 'RCD tester', probes: 2, hint: 'Live test: probe line and PE downstream of the RCD, pick ½× / 1× / 5×, press TEST' },
  rot: { label: 'Phase rotation tester', probes: 3, hint: 'Probe L1, L2 and L3 — shows the phase sequence' },
};

export class PowerUI {
  constructor(E) {
    this.E = E; this.app = E.app;
    this.view = { x: 0, y: 0, k: 1.4, init: false };
    this.sel = new Set(); this.tool = 'select'; this.place = null; this.liveOn = true; this.speed = 1;
    this.prefs = { real: true, labels: true, wires: 1, trainer: false, flow: true };
    try { Object.assign(this.prefs, JSON.parse(localStorage.getItem('linescad.powerPrefs') || '{}')); } catch { /* defaults */ }
    this.wireSize = 'auto'; this.wireCol = 'auto';
    this.inst = 'volt'; this.probes = []; this.reading = null; this.rcdMult = 1;
    this.ang = new Map(); this.folders = new Set(['Power sources', 'Protection']);
    this.root = el('div', { class: 'pw-root', hidden: true });
    this.lib = el('aside', { class: 'el-lib pw-lib' });
    this.props = el('aside', { class: 'el-props pw-props' });
    this.canvasWrap = el('section', { class: 'el-canvas pw-canvas' });
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'el-svg pw-svg');
    this.hint = el('div', { class: 'el-hint' });
    this.meter = el('div', { class: 'pw-meter', hidden: true });
    this.status = el('div', { class: 'pw-status' });
    this.canvasWrap.append(this.svg, this.status, this.meter, this.hint);
    this.root.append(this.lib, this.canvasWrap, this.props);
    E.root.append(this.root);
    this._bind();
    this._tick = (t) => this.tick(t);
  }

  // ------------------------------------------------------------ data / sim
  get doc() {
    const e = this.E.data;
    if (!e.power) e.power = { parts: [], wires: [], env: { time: 12, temp: 20, sun: 'auto', clock: 1 } };
    const d = e.power; d.parts ||= []; d.wires ||= []; d.env ||= { time: 12, temp: 20, sun: 'auto', clock: 1 };
    return d;
  }
  get sim() {
    const d = this.doc;
    if (!this._sim || this._sim.doc !== d) {
      this._sim = new PowerSim(d);
      this._sim.onEvent = (e) => this.onSimEvent(e);
      this._sim.step(0.001);
    }
    return this._sim;
  }
  get active() { return !this.root.hidden; }
  byId(id) { return this.doc.parts.find((p) => p.id === id); }
  savePrefs() { try { localStorage.setItem('linescad.powerPrefs', JSON.stringify(this.prefs)); } catch { /* storage off */ } }
  commit() { this._noRender = true; this.app.commit(); this._noRender = false; this.sim.step(0.001); this.render(); this.renderProps(); }

  activate() {
    this.root.hidden = false; this.E.root.classList.add('pw-on');
    this.renderLib(); this.sim; this.render(); this.renderProps();
    if (!this.view.init) requestAnimationFrame(() => this.fit());
    this.ensureLoop();
  }
  deactivate() { this.root.hidden = true; this.E.root.classList.remove('pw-on'); this.mis?.close?.(); this.c3d?.close?.(); }
  refresh() { if (!this.active || this._noRender) return; this.sim; this.sim.step(0.001); this.render(); this.renderProps(); }

  onSimEvent(e) {
    const p = this.byId(e.part); if (!p) return;
    const msg = { trip: `${p.name} tripped${e.why ? ` — ${e.why}` : ''}`, blow: `${p.name}: fuse blew`, cutout: 'Supply cut-out fuse blew', genstart: `${p.name} starting…`, overflow: `${p.name} is overflowing!`, motorburn: `${p.name} burnt out` }[e.type];
    if (msg) this.app.toast(msg, e.type === 'genstart' ? 'info' : 'warn');
    this._dirtyProps = true;
    this.mis?.onEvent?.(e);
  }

  // ------------------------------------------------------------ live loop
  ensureLoop() { if (this._raf || !this.active || !this.liveOn) return; this._last = performance.now(); this._raf = requestAnimationFrame(this._tick); }
  tick(now) {
    this._raf = null;
    if (!this.active || !this.liveOn || this.E.app.workspace !== 'electronics') return;
    const dt = Math.min(0.1, Math.max(0, (now - this._last) / 1000)); this._last = now;
    try { this.sim.run(dt * this.speed, 120); } catch (e) { console.warn('power sim', e); }
    for (const p of this.doc.parts) if (p.type === 'motor3' || p.type === 'motor1') this.ang.set(p.id, ((this.ang.get(p.id) || 0) + (this.sim.state(p.id).rpm || 0) / 60 * 360 * dt * Math.min(this.speed, 1) * 0.15) % 360);
    if (now - (this._lr || 0) > 70) { this._lr = now; this.render(); this.c3d?.sync?.(); }
    if (now - (this._lp || 0) > 400 || this._dirtyProps) { this._lp = now; this._dirtyProps = false; this.updateLive(); }
    this.mis?.tick?.();
    this._raf = requestAnimationFrame(this._tick);
  }
  setLive(on) { this.liveOn = on; if (on) this.ensureLoop(); this.app.renderRibbon(); this.render(); }

  // ------------------------------------------------------------ ribbon
  ribbon(r, btn, group) {
    const t = (name, label, tool, title, ic) => btn(ic || name, label, () => this.setTool(tool), { on: this.tool === tool && !this.place, title });
    r.append(
      group('Tools', t('select', 'Select', 'select', 'Select, move and operate (Esc). Click levers, buttons and switches to work them. Drag from a terminal to wire.'),
        t('wire', 'Wire', 'wire', 'Wire (W): click a terminal, then another. Size and colour from the Wire menu (auto picks the colour from the terminal).', 'poly'),
        btn('wire', `${this.wireSize === 'auto' ? 'Auto' : this.wireSize + ' mm²'} · ${this.wireCol === 'auto' ? 'auto' : WIRE_COLS[this.wireCol][1].split(' (')[0]}`, (e) => this.wireMenu(e.currentTarget), { title: 'Wire size and colour for new wires' }),
        t('measure', 'Test', 'meter', 'Test instruments (M): multimeter, clamp, insulation, loop, RCD and phase rotation testers', 'measure')),
      group('Simulate', btn('run', this.liveOn ? 'Live: on' : 'Live: off', () => this.setLive(!this.liveOn), { on: this.liveOn, icon: 'bolt', title: 'Live simulation (F5): time runs, breakers trip, motors spin, generators start' }),
        btn('clock', `Speed ${this.speed}×`, (e) => this.speedMenu(e.currentTarget), { title: 'Simulation speed' }),
        btn('undo', 'Restart', () => this.restart(), { title: 'Reset the simulation: everything de-energised, trips cleared, motors stopped' }),
        btn('shade', 'Environment', (e) => this.envMenu(e.currentTarget), { title: 'Time of day, sunshine and temperature (for solar and twilight switches)' })),
      group('Panel', btn('interference', 'Check', () => this.showIssues(), { title: 'Check the design: cable sizes, colours, protection, earthing, PV voltages, faults' }),
        btn('home', 'Missions', () => this.openMissions(), { on: !!this.mis?.isOpen, title: 'Panel Academy: guided training from first circuit to a full factory panel, with fault finding' }),
        btn('rack', '3D cabinet', () => this.open3d(), { on: !!this.c3d?.isOpen, title: 'See the cabinet in 3D: open the door, operate devices' }),
        btn('path', 'Wire list', () => this.wireList(), { title: 'Wire schedule and bill of materials' })),
      group('View', btn(this.prefs.real ? 'render' : 'design', this.prefs.real ? 'Realistic' : 'Schematic', () => { this.prefs.real = !this.prefs.real; this.savePrefs(); this.renderLib(); this.render(); this.app.renderRibbon(); }, { on: this.prefs.real, title: 'Realistic devices or plain schematic boxes' }),
        btn('eye', this.prefs.wires === 1 ? 'Wires' : this.prefs.wires ? 'Wires dim' : 'Wires off', () => { this.prefs.wires = this.prefs.wires === 1 ? 0.3 : this.prefs.wires ? 0 : 1; this.savePrefs(); this.render(); this.app.renderRibbon(); }, { icon: 'xray', title: 'Show, dim or hide wires (to see the devices behind)' })),
      group('Edit', btn('cancel', 'Delete', () => this.del(), { disabled: !this.sel.size, title: 'Delete the selection (Del)' }), btn('fit', 'Fit', () => this.fit(), { title: 'Fit all (F)' })),
      group('Output', btn('export', 'Export', (e) => this.exportMenu(e.currentTarget), { title: 'SVG / PNG drawing, bill of materials and wire schedule (CSV)' })),
    );
  }
  setTool(t) { this.tool = t; this.place = null; this.wiring = null; if (t !== 'meter') { this.meter.hidden = true; this.probes = []; } else this.renderMeter(); this.renderLib(); this.render(); this.app.renderRibbon(); }
  speedMenu(a) { const b = a.getBoundingClientRect(); this.app.contextMenu(b.left, b.bottom + 4, [0.1, 1, 5, 20, 60].map((v) => [`${this.speed === v ? '✓ ' : ''}${v}×${v === 1 ? ' real time' : v === 60 ? ' (1 min / s)' : ''}`, () => { this.speed = v; this.app.renderRibbon(); }])); }
  wireMenu(a) {
    const b = a.getBoundingClientRect();
    const items = [[`${this.wireSize === 'auto' ? '✓ ' : ''}Size: auto (1 mm² control, 2.5 mm² power)`, () => { this.wireSize = 'auto'; this.app.renderRibbon(); }],
      ...WIRE_MM2.filter((x) => x <= 240).map((s) => [`${this.wireSize === s ? '✓ ' : ''}${s} mm² (${WIRE_IZ[s]} A)`, () => { this.wireSize = s; this.app.renderRibbon(); }]),
      [`${this.wireCol === 'auto' ? '✓ ' : ''}Colour: auto from terminal`, () => { this.wireCol = 'auto'; this.app.renderRibbon(); }],
      ...Object.entries(WIRE_COLS).map(([k, [, l]]) => [`${this.wireCol === k ? '✓ ' : ''}${l}`, () => { this.wireCol = k; this.app.renderRibbon(); }])];
    this.app.contextMenu(b.left, b.bottom + 4, items);
  }
  envMenu(a) {
    const env = this.doc.env, b = a.getBoundingClientRect();
    const box = el('div', { class: 'ctx pw-env', style: { left: b.left + 'px', top: b.bottom + 4 + 'px' } });
    const row = (label, input, out) => el('label', { class: 'pw-env-row' }, el('span', { text: label }), input, out || '');
    const tm = el('input', { type: 'range', min: 0, max: 23.75, step: 0.25, value: env.time ?? 12 }), tmo = el('b', {});
    const sun = el('select', {}, ...[['auto', 'From time of day'], [1000, 'Full sun 1000 W/m²'], [600, 'Hazy 600 W/m²'], [250, 'Overcast 250 W/m²'], [50, 'Dull 50 W/m²'], [0, 'Dark']].map(([v, l]) => el('option', { value: v, text: l, selected: String(env.sun) === String(v) ? true : null })));
    const tp = el('input', { type: 'range', min: -20, max: 45, step: 1, value: env.temp ?? 20 }), tpo = el('b', {});
    const ck = el('select', {}, ...[[1, 'Clock: real time'], [60, 'Clock: 1 min per second'], [600, 'Clock: 10 min per second'], [0, 'Clock: stopped']].map(([v, l]) => el('option', { value: v, text: l, selected: +env.clock === v ? true : null })));
    const upd = () => { tmo.textContent = `${String(Math.floor(env.time)).padStart(2, '0')}:${String(Math.round((env.time % 1) * 60)).padStart(2, '0')}`; tpo.textContent = `${env.temp} °C`; };
    tm.addEventListener('input', () => { env.time = +tm.value; upd(); this.sim.step(0.001); this.render(); });
    sun.addEventListener('change', () => { env.sun = sun.value === 'auto' ? 'auto' : +sun.value; this.sim.step(0.001); this.render(); });
    tp.addEventListener('input', () => { env.temp = +tp.value; upd(); });
    ck.addEventListener('change', () => { env.clock = +ck.value; });
    upd();
    box.append(el('div', { class: 'pw-env-t', text: 'Environment' }), row('Time', tm, tmo), row('Sun', sun), row('Air', tp, tpo), row('Clock', ck), el('p', { class: 'note', text: 'Sunshine drives the PV output (with module temperature); twilight switches and time switches follow the clock.' }));
    document.querySelector('.ctx')?.remove(); document.body.append(box);
    const off = (ev) => { if (!box.contains(ev.target)) { box.remove(); document.removeEventListener('pointerdown', off, true); } };
    setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
  }
  restart() {
    for (const p of this.doc.parts) { if (['mcb', 'rcbo', 'rcd', 'mccb', 'mpcb'].includes(p.type) && this.sim.state(p.id).trip) p.on = true; if (p.type === 'estop') p.down = false; }
    this._sim = null; this.ang.clear(); this.reading = null; this.app.toast('Simulation restarted');
    this.refresh();
  }

  // ------------------------------------------------------------ library (folder tree)
  renderLib() {
    const L = this.lib; L.innerHTML = '';
    const search = el('input', { type: 'search', placeholder: `Search ${CATALOG.length} parts`, class: 'el-search', value: this._q || '' });
    L.append(el('div', { class: 'pane-title', html: `Parts <small>${CATALOG.length} in ${Object.keys(PTYPES).length} kinds</small>` }), search);
    const list = el('div', { class: 'el-items pw-tree' }); L.append(list);
    const fill = () => {
      list.innerHTML = '';
      const q = (this._q = search.value).trim();
      const tree = catalogTree(q);
      const walk = (node, depth, path) => {
        for (const f of node.folders.values()) {
          const key = path ? `${path}/${f.name}` : f.name, open = !!q || this.folders.has(key);
          const head = el('button', { class: `pw-fold${open ? ' open' : ''}`, style: { paddingLeft: 6 + depth * 12 + 'px' }, html: `<span class="car">▸</span>${esc(f.name)}<small>${countTree(f)}</small>` });
          head.addEventListener('click', () => { if (this.folders.has(key)) this.folders.delete(key); else this.folders.add(key); fill(); });
          list.append(head);
          if (open) walk(f, depth + 1, key);
        }
        for (const it of node.items) {
          const on = this.place?.entry === it;
          const b = el('button', { class: `pw-item${on ? ' on' : ''}`, style: { paddingLeft: 10 + depth * 12 + 'px' }, title: `${PTYPES[it.type].label} — click, then click on the drawing to place` });
          b.innerHTML = `<span class="ic">${this.thumb(it)}</span><span class="lb">${esc(it.label)}</span>`;
          b.addEventListener('click', () => { this.place = { entry: it }; this.tool = 'select'; this.wiring = null; this.renderLib(); this.render(); this.renderHint(); this.svg.focus?.(); });
          list.append(b);
        }
      };
      walk(tree, 0, '');
      if (!countTree(tree)) list.append(el('p', { class: 'note', text: 'Nothing matches.' }));
    };
    search.addEventListener('input', fill);
    search.addEventListener('keydown', (e) => e.stopPropagation());
    fill();
  }
  thumb(it) {
    const p = makePart(it, 0, 0); p.name = ''; p.id = 'thumb';
    const { w, h } = sizeOf(p), s = Math.max(w, h);
    if (p.type === 'encl') return `<svg viewBox="-12 -12 24 24" width="26" height="26"><rect x="-9" y="-11" width="18" height="22" rx="2" fill="#d7d9d6" stroke="#888"/><rect x="-6" y="-8" width="12" height="16" fill="#e8eae8" stroke="#aaa" stroke-width=".5"/></svg>`;
    return `<svg viewBox="${-s / 2 - 2} ${-s / 2 - 2} ${s + 4} ${s + 4}" width="26" height="26">${partSvg(p, {}, { real: true, lib: true })}</svg>`;
  }

  renderHint() {
    let h;
    if (this.place) h = `Click to place ${this.place.entry.label} · DIN devices snap onto rails · Shift keeps placing · Esc cancels`;
    else if (this.wiring) h = 'Click the terminal to wire to · Esc cancels';
    else if (this.tool === 'wire') h = 'Click a terminal to start a wire';
    else if (this.tool === 'meter') h = INSTRUMENTS[this.inst].hint;
    else h = 'Pick a part in the tree and click to place · drag a terminal to another to wire · click levers, buttons and switches to operate · drag empty space to pan · wheel zooms · Shift+drag selects';
    this.hint.textContent = h;
  }

  // ------------------------------------------------------------ geometry
  toWorld(ev) { const r = this.svg.getBoundingClientRect(), v = this.view; return [(ev.clientX - r.left - v.x) / v.k, (ev.clientY - r.top - v.y) / v.k]; }
  bounds() {
    const ps = this.doc.parts; if (!ps.length) return null;
    let a = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of ps) { const { w, h } = sizeOf(p); a = [Math.min(a[0], p.x - w / 2), Math.min(a[1], p.y - h / 2 - 12), Math.max(a[2], p.x + w / 2), Math.max(a[3], p.y + h / 2 + 12)]; }
    return a;
  }
  fit() {
    const r = this.svg.getBoundingClientRect(), v = this.view, W = r.width || 900, H = r.height || 600;
    const b = this.bounds() || [-300, -200, 300, 200];
    v.k = Math.min(4, Math.max(0.15, Math.min(W / (b[2] - b[0] + 80), H / (b[3] - b[1] + 80))));
    v.x = W / 2 - (b[0] + b[2]) / 2 * v.k; v.y = H / 2 - (b[1] + b[3]) / 2 * v.k; v.init = true;
    this.render();
  }
  termDir(p, n) { const t = termsOf(p).find((x) => x[0] === n); return t && t[2] < 0 ? -1 : 1; }
  wirePts(w, k) {
    const A = this.byId(w.a.p), B = this.byId(w.b.p); if (!A || !B) return null;
    const a = termPos(A, w.a.t), b = termPos(B, w.b.t); if (!a || !b) return null;
    if (w.pts?.length) return [a, ...w.pts, b];
    const da = this.termDir(A, w.a.t), db = this.termDir(B, w.b.t);
    return this.ductRoute(A, B, a, b, da, db, k) || wireRoute(a, b, da, db, k);
  }
  // panel wiring runs in the slotted duct: out of the terminal into the nearest duct, along it, down a
  // vertical duct if the other end is on another rail, and out through the gland plate to field devices
  ductRoute(A, B, a, b, da, db, k) {
    if (A === B) return null;
    const ps = this.doc.parts, encl = (p) => ps.find((e) => e.type === 'encl' && Math.abs(p.x - e.x) < e.ew / 2 && Math.abs(p.y - e.y) < e.eh / 2 && PTYPES[p.type].mount !== 'door' && PTYPES[p.type].mount !== 'field');
    const Ea = encl(A), Eb = encl(B); if (!Ea && !Eb) return null;
    const off = ((k % 9) - 4) * 2;
    const inE = (E, d) => Math.abs(d.x - E.x) < E.ew / 2 && Math.abs(d.y - E.y) < E.eh / 2;
    const hd = (E, p, d) => { let best = null; for (const q of ps) if (q.type === 'duct' && q.dir !== 'vertical' && inE(E, q) && p[0] > q.x - q.len / 2 - 5 && p[0] < q.x + q.len / 2 + 5 && (d < 0 ? q.y < p[1] : q.y > p[1]) && (!best || Math.abs(q.y - p[1]) < Math.abs(best.y - p[1]))) best = q; return best; };
    const vd = (E, x) => { let best = null; for (const q of ps) if (q.type === 'duct' && q.dir === 'vertical' && inE(E, q) && (!best || Math.abs(q.x - x) < Math.abs(best.x - x))) best = q; return best; };
    const clampOff = (d) => Math.max(-(+d.size || 40) / 2 + 3, Math.min((+d.size || 40) / 2 - 3, off));
    if (Ea && Ea === Eb) {
      const Ha = hd(Ea, a, da), Hb = hd(Ea, b, db); if (!Ha || !Hb) return null;
      if (Ha === Hb) { const y = Ha.y + clampOff(Ha); return [a, [a[0], y], [b[0], y], b]; }
      const V = vd(Ea, (a[0] + b[0]) / 2), x = V ? V.x + clampOff(V) : Ea.x + (a[0] + b[0] > 2 * Ea.x ? 1 : -1) * (Ea.ew / 2 - 16);
      return [a, [a[0], Ha.y + clampOff(Ha)], [x, Ha.y + clampOff(Ha)], [x, Hb.y + clampOff(Hb)], [b[0], Hb.y + clampOff(Hb)], b];
    }
    // one end in the cabinet, the other outside (or in another cabinet): leave through the bottom gland plate
    const [P, Q, p, q, dp, dq, E] = Ea ? [A, B, a, b, da, db, Ea] : [B, A, b, a, db, da, Eb];
    const H = hd(E, p, dp); if (!H) return null;
    const V = vd(E, q[0]), x = V ? V.x + clampOff(V) : E.x + (q[0] > E.x ? 1 : -1) * (E.ew / 2 - 16);
    const gy = E.y + E.eh / 2 + 12 + (k % 6) * 3;
    const tail = q[1] + dq * (7 + (k % 6) * 2.5);
    const path = [p, [p[0], H.y + clampOff(H)], [x, H.y + clampOff(H)], [x, gy]];
    if (Math.abs(tail - gy) < 1 || (dq < 0 && tail > gy) || (dq > 0 && tail < gy)) path.push([q[0], gy]);
    else path.push([q[0] + (q[0] > x ? -1 : 1) * 0, gy], [q[0], gy]);
    path.push(q);
    return Ea ? path : path.reverse();
  }
  // snapping: DIN parts onto rails at half-module pitch; overload relays plug under contactors; combs onto breaker tops
  snapPart(p, x, y) {
    const T = PTYPES[p.type], { w } = sizeOf(p), others = this.doc.parts.filter((q) => q !== p && !this.sel.has(q.id));
    if (p.type === 'olr') { const c = others.find((q) => q.type === 'contactor' && Math.abs(q.x - x) < 25 && y - q.y > 25 && y - q.y < 100); if (c) return [c.x, c.y + 60]; }
    if (p.type === 'comb') {
      const tops = []; for (const q of others) if (['mcb', 'rcbo', 'rcd', 'isolator', 'fuse', 'spd'].includes(q.type)) for (const [n, tx, ty] of termsOf(q)) if (ty < 0 && !/N/.test(n)) tops.push([q.x + tx, q.y + ty]);
      const pins = termsOf(p); let best = null;
      for (const [px0, py0] of tops) for (const [, ox, oy] of pins) { const d = Math.hypot(px0 - (x + ox), py0 - (y + oy)); if (d < 14 && (!best || d < best[0])) best = [d, px0 - ox, py0 - oy]; }
      if (best) return [best[1], best[2]];
    }
    if (T.mount === 'din') {
      const rail = others.find((q) => q.type === 'rail' && Math.abs(q.y - y) < 30 && x > q.x - q.len / 2 - 10 && x < q.x + q.len / 2 + 10);
      if (rail) { const x0 = rail.x - rail.len / 2; return [x0 + Math.round((x - w / 2 - x0) / (MOD / 4)) * (MOD / 4) + w / 2, rail.y]; }
    }
    const g = p.type === 'encl' ? 10 : 2.5;
    return [Math.round(x / g) * g, Math.round(y / g) * g];
  }

  // ------------------------------------------------------------ rendering
  render() {
    if (!this.active || this._noRender) return;
    const v = this.view, S = this.sim, real = this.prefs.real, doc = this.doc;
    const g = MOD * v.k, big = g * 5;
    const dark = document.documentElement.dataset.theme === 'dark';
    const T = this.E.T;
    const parts = [...doc.parts].sort((a, b) => LAYER(a) - LAYER(b));
    let body = '', terms = '';
    for (const p of parts) {
      const s = S.state(p.id), L = LAYER(p);
      const inner = partSvg(p, s, { real, sel: this.sel.has(p.id), pressed: S.pressed.has(p.id), ang: this.ang.get(p.id) || 0, T, hour: doc.env.time });
      body += `<g data-kind="part" data-id="${p.id}" class="pw-part${L < 2 ? ' back' : ''}" transform="translate(${p.x} ${p.y})">${inner}</g>`;
      if (termsOf(p).length) terms += `<g transform="translate(${p.x} ${p.y})">${termsSvg(p, { labels: this.prefs.labels && v.k > 1.1, hot: this.hoverT?.p === p.id ? this.hoverT.t : null })}</g>`;
    }
    let wires = '';
    if (this.prefs.wires) doc.wires.forEach((w, i) => {
      const pts = this.wirePts(w, i); if (!pts) return;
      const amps = S.wireAmps(w.id), iz = WIRE_IZ[w.size] || 24;
      wires += wireSvg(w, pts, { real, sel: this.sel.has(w.id), amps, over: amps > iz * 1.05, flow: this.prefs.flow && this.liveOn });
    });
    let over = '';
    if (this.wiring && this.mouse) {
      const a = termPos(this.byId(this.wiring.a.p), this.wiring.a.t), m = this.hoverT ? termPos(this.byId(this.hoverT.p), this.hoverT.t) : this.mouse;
      if (a) over += `<path d="M${a[0]} ${a[1]} L${m[0]} ${m[1]}" stroke="${wireHex(this.newWireCol(this.byId(this.wiring.a.p), this.wiring.a.t))}" stroke-width="${2 / Math.max(0.5, v.k) + 1.5}" stroke-dasharray="4 2" fill="none" pointer-events="none"/>`;
    }
    if (this.place && this.mouse) {
      const p = { ...makePart(this.place.entry, 0, 0), id: 'ghost', name: '…' }; const [x, y] = this.snapPart(p, this.mouse[0], this.mouse[1]); p.x = x; p.y = y;
      over += `<g opacity=".6" pointer-events="none" transform="translate(${x} ${y})">${partSvg(p, {}, { real, T })}</g>`;
    }
    if (this.tool === 'meter') this.probes.forEach((k, i) => { const [pid, tn] = k.split('|'); const q = this.byId(pid); const pos = q && termPos(q, tn); if (pos) over += `<g pointer-events="none"><circle cx="${pos[0]}" cy="${pos[1]}" r="4" fill="none" stroke="${['#e0302a', '#1d1f22', '#2366c9'][i]}" stroke-width="1.6"/><path d="M${pos[0]} ${pos[1]} l12 -18" stroke="${['#e0302a', '#1d1f22', '#2366c9'][i]}" stroke-width="2.4" stroke-linecap="round"/><text x="${pos[0] + 14}" y="${pos[1] - 19}" font-size="5" font-weight="800" fill="${['#e0302a', '#1d1f22', '#2366c9'][i]}">${['A', 'B', 'C'][i]}</text></g>`; });
    if (this.clampWire) { const w = doc.wires.find((x) => x.id === this.clampWire), pts = w && this.wirePts(w, doc.wires.indexOf(w)); if (pts) { const m = pts[Math.floor(pts.length / 2) - 1], n = pts[Math.floor(pts.length / 2)]; const cx = (m[0] + n[0]) / 2, cy = (m[1] + n[1]) / 2; over += `<g pointer-events="none"><circle cx="${cx}" cy="${cy}" r="9" fill="none" stroke="#f2c21b" stroke-width="3"/><circle cx="${cx}" cy="${cy}" r="9" fill="none" stroke="#222" stroke-width=".6"/></g>`; } }
    const empty = !doc.parts.length ? `<text x="0" y="0" text-anchor="middle" font-size="9" fill="${T.fg2}">Pick an enclosure or a mains supply from the tree on the left — or open Missions to learn step by step</text>` : '';
    this.svg.innerHTML = `<defs>${ART_DEFS}<pattern id="pwg" width="${g}" height="${g}" patternUnits="userSpaceOnUse" x="${v.x}" y="${v.y}"><circle cx="0.8" cy="0.8" r="${v.k > 0.5 ? 0.8 : 0}" fill="${T.dot}"/></pattern><pattern id="pwG" width="${big}" height="${big}" patternUnits="userSpaceOnUse" x="${v.x}" y="${v.y}"><circle cx="1" cy="1" r="1.2" fill="${T.dot2}"/></pattern></defs>
      <rect width="100%" height="100%" fill="${dark ? '#1b1f24' : '#eef1f4'}"/><rect width="100%" height="100%" fill="url(#pwg)"/><rect width="100%" height="100%" fill="url(#pwG)"/>
      <g transform="translate(${v.x} ${v.y}) scale(${v.k})" class="${this.prefs.labels ? '' : 'nolab'}">${body}<g opacity="${this.prefs.wires}">${wires}</g>${terms}${over}${empty}</g>
      ${this.band ? `<rect x="${Math.min(this.band.a[0], this.band.b[0])}" y="${Math.min(this.band.a[1], this.band.b[1])}" width="${Math.abs(this.band.b[0] - this.band.a[0])}" height="${Math.abs(this.band.b[1] - this.band.a[1])}" fill="#2f8cff22" stroke="#2f8cff" stroke-dasharray="4 3"/>` : ''}`;
    this.renderStatus();
    this.renderHint();
    if (this.tool === 'meter') this.renderMeter(true);
  }
  renderStatus() {
    const env = this.doc.env, S = this._sim; if (!S) return;
    const hh = `${String(Math.floor(env.time ?? 12)).padStart(2, '0')}:${String(Math.floor(((env.time ?? 12) % 1) * 60)).padStart(2, '0')}`;
    const sup = this.doc.parts.filter((p) => p.type === 'supply' || p.type === 'generator' || p.type === 'inverter' || p.type === 'hybrid');
    let P = 0; for (const p of sup) { const s = S.state(p.id); P += p.type === 'supply' ? s.P || 0 : 0; }
    const sun = S.env.sun === 'auto' ? '' : '';
    this.status.innerHTML = `<span class="${this.liveOn ? 'on' : ''}">● ${this.liveOn ? 'LIVE' : 'PAUSED'}</span><span>t = ${S.t.toFixed(1)} s</span><span>🕑 ${hh}</span><span>☀ ${Math.round(sunNow(S))} W/m²</span><span>${env.temp ?? 20} °C</span>${sup.some((p) => p.type === 'supply') ? `<span>Grid ${P >= 0 ? '↓' : '↑'} ${(Math.abs(P) / 1000).toFixed(2)} kW</span>` : ''}${S.warnings.length ? `<span class="warn">⚠ ${S.warnings.length}</span>` : ''}${sun}`;
  }

  // ------------------------------------------------------------ input
  _bind() {
    const s = this.svg;
    s.setAttribute('tabindex', '0');
    s.addEventListener('contextmenu', (e) => { e.preventDefault(); this.ctxMenu(e); });
    s.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = s.getBoundingClientRect(), v = this.view, mx = e.clientX - r.left, my = e.clientY - r.top;
      if (isTrackpadPan(e)) { v.x -= e.deltaX; v.y -= e.deltaY; v.init = true; this.render(); return; }
      const k = Math.min(12, Math.max(0.08, v.k * Math.exp(-e.deltaY * 0.0015)));
      v.x = mx - (mx - v.x) * k / v.k; v.y = my - (my - v.y) * k / v.k; v.k = k; v.init = true; this.render();
    }, { passive: false });
    s.addEventListener('pointerdown', (e) => this.down(e));
    s.addEventListener('pointermove', (e) => this.move(e));
    s.addEventListener('pointerup', (e) => this.up(e));
    s.addEventListener('pointercancel', (e) => this.up(e));
    s.addEventListener('dblclick', (e) => this.dbl(e));
    s.addEventListener('pointerleave', () => { this.mouse = null; if (this.place || this.wiring) this.render(); });
  }
  hitTerm(e) { const g = e.target.closest?.('[data-kind="term"]'); return g ? { p: g.dataset.id, t: g.dataset.t } : null; }
  down(e) {
    this.svg.focus(); const w = this.toWorld(e); this.mouse = w;
    if (e.button === 1 || e.button === 2 || this.space) { this.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y }; this.svg.setPointerCapture(e.pointerId); return; }
    if (this.place) { this.placeAt(w, e.shiftKey); return; }
    const term = this.hitTerm(e), opEl = e.target.closest?.('[data-op]'), partEl = e.target.closest?.('[data-kind="part"]'), wireEl = e.target.closest?.('[data-kind="wire"]');
    if (this.tool === 'meter') {
      if (term) { this.addProbe(`${term.p}|${term.t}`); return; }
      if (wireEl && this.inst === 'clamp') { this.clampWire = wireEl.dataset.id; this.renderMeter(); this.render(); return; }
    }
    if (opEl && partEl && this.tool !== 'wire' && !e.shiftKey) { this.operate(partEl.dataset.id, opEl.dataset.op, true); this.svg.setPointerCapture(e.pointerId); this.drag = { kind: 'op', id: partEl.dataset.id, op: opEl.dataset.op }; return; }
    if (term && this.tool !== 'meter') {
      if (this.wiring) { this.finishWire(term); return; }
      this.wiring = { a: term, sx: e.clientX, sy: e.clientY, moved: false }; this.svg.setPointerCapture(e.pointerId); this.render(); return;
    }
    if (this.wiring) { this.wiring = null; this.render(); return; }
    if (wireEl && this.tool !== 'meter') { const id = wireEl.dataset.id; if (e.shiftKey) { if (this.sel.has(id)) this.sel.delete(id); else this.sel.add(id); } else this.sel = new Set([id]); this.render(); this.renderProps(); this.app.renderRibbon(); return; }
    if (partEl && this.tool !== 'meter') {
      const id = partEl.dataset.id, p = this.byId(id);
      if (e.shiftKey) { if (this.sel.has(id)) this.sel.delete(id); else this.sel.add(id); }
      else if (!this.sel.has(id)) this.sel = new Set([id]);
      // dragging an enclosure carries everything inside it
      const ids = new Set(this.sel); if (p.type === 'encl') for (const q of this.doc.parts) if (Math.abs(q.x - p.x) < p.ew / 2 && Math.abs(q.y - p.y) < p.eh / 2) ids.add(q.id);
      this.drag = { kind: 'move', id, ids, start: w, orig: new Map([...ids].map((k) => { const q = this.byId(k); return [k, q ? [q.x, q.y] : null]; })), moved: false };
      this.svg.setPointerCapture(e.pointerId); this.render(); this.renderProps(); this.app.renderRibbon(); return;
    }
    if (e.shiftKey) { const r = this.svg.getBoundingClientRect(); this.band = { a: [e.clientX - r.left, e.clientY - r.top], b: [e.clientX - r.left, e.clientY - r.top] }; this.svg.setPointerCapture(e.pointerId); return; }
    this.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y, click: true }; this.svg.setPointerCapture(e.pointerId);
  }
  move(e) {
    const w = this.toWorld(e); this.mouse = w;
    const d = this.drag;
    if (d?.kind === 'pan') { const dx = e.clientX - d.sx, dy = e.clientY - d.sy; if (Math.abs(dx) + Math.abs(dy) > 3) d.click = false; this.view.x = d.vx + dx; this.view.y = d.vy + dy; this.view.init = true; this.render(); return; }
    if (d?.kind === 'move') {
      const dx = w[0] - d.start[0], dy = w[1] - d.start[1];
      if (!d.moved && Math.hypot(dx, dy) * this.view.k < 3) return;
      d.moved = true;
      const lead = this.byId(d.id), o = d.orig.get(d.id);
      const [sx, sy] = this.snapPart(lead, o[0] + dx, o[1] + dy), ddx = sx - o[0], ddy = sy - o[1];
      for (const [k, oo] of d.orig) { const q = this.byId(k); if (q && oo) { q.x = oo[0] + ddx; q.y = oo[1] + ddy; } }
      this.render(); return;
    }
    if (this.band) { const r = this.svg.getBoundingClientRect(); this.band.b = [e.clientX - r.left, e.clientY - r.top]; this.render(); return; }
    const ht = this.hitTerm(e);
    if (String(ht?.p + ht?.t) !== String(this.hoverT?.p + this.hoverT?.t)) { this.hoverT = ht; if (this.wiring || this.tool !== 'select' || true) this.render(); }
    if (this.wiring) { if (Math.hypot(e.clientX - this.wiring.sx, e.clientY - this.wiring.sy) > 4) this.wiring.moved = true; this.render(); return; }
    if (this.place) this.render();
    this.tip(e);
  }
  up(e) {
    const d = this.drag; this.drag = null;
    try { this.svg.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (d?.kind === 'op') { this.operate(d.id, d.op, false); return; }
    if (d?.kind === 'move') { if (d.moved) this.commit(); return; }
    if (d?.kind === 'pan' && d.click && this.sel.size) { this.sel.clear(); this.render(); this.renderProps(); this.app.renderRibbon(); return; }
    if (this.band) {
      const v = this.view, b = this.band, x0 = (Math.min(b.a[0], b.b[0]) - v.x) / v.k, x1 = (Math.max(b.a[0], b.b[0]) - v.x) / v.k, y0 = (Math.min(b.a[1], b.b[1]) - v.y) / v.k, y1 = (Math.max(b.a[1], b.b[1]) - v.y) / v.k;
      for (const p of this.doc.parts) if (p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1 && p.type !== 'encl') this.sel.add(p.id);
      this.band = null; this.render(); this.renderProps(); this.app.renderRibbon(); return;
    }
    if (this.wiring) {
      const t = this.hitTerm(e) || (document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-kind="term"]') && this.hitTerm({ target: document.elementFromPoint(e.clientX, e.clientY) }));
      if (this.wiring.moved && t && !(t.p === this.wiring.a.p && t.t === this.wiring.a.t)) this.finishWire(t);
      else if (this.wiring.moved) { this.wiring = null; this.render(); }
    }
  }
  dbl(e) {
    const g = e.target.closest?.('[data-kind="part"]'); if (!g) return;
    this.sel = new Set([g.dataset.id]); this.renderProps(); const i = this.props.querySelector('input[type=text],input[type=number]'); i?.focus(); i?.select();
  }
  tip(e) {
    const g = e.target.closest?.('[data-kind="wire"]');
    if (!g) { this.svg.removeAttribute('title'); return; }
    const w = this.doc.wires.find((x) => x.id === g.dataset.id); if (!w) return;
    const A = this.byId(w.a.p), B = this.byId(w.b.p), I = this.sim.wireAmps(w.id);
    this.svg.setAttribute('title', `${A?.name}:${w.a.t} → ${B?.name}:${w.b.t} · ${w.size} mm² ${WIRE_COLS[w.col]?.[1] || w.col} · ${fmtAmp(I)} (max ${WIRE_IZ[w.size]} A)`);
  }
  onKey(e) {
    const k = e.key.toLowerCase();
    if (e.target?.closest?.('input,textarea,select')) return false;
    if (e.key === ' ') { this.space = true; window.addEventListener('keyup', (x) => { if (x.key === ' ') this.space = false; }, { once: true }); e.preventDefault(); return true; }
    if (e.key === 'Escape') {
      if (this.wiring) { this.wiring = null; this.render(); return true; }
      if (this.place) { this.place = null; this.renderLib(); this.render(); return true; }
      if (this.tool !== 'select') { this.setTool('select'); return true; }
      this.sel.clear(); this.render(); this.renderProps(); this.app.renderRibbon(); return true;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { this.del(); return true; }
    if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); this.duplicate(); return true; }
    if ((e.ctrlKey || e.metaKey) && k === 'a') { e.preventDefault(); this.sel = new Set(this.doc.parts.filter((p) => p.type !== 'encl').map((p) => p.id)); this.render(); this.renderProps(); return true; }
    if (e.ctrlKey || e.metaKey) return false;
    if (e.key.startsWith('Arrow') && this.sel.size) {
      const st = e.shiftKey ? 1 : MOD / 2, dx = { ArrowLeft: -st, ArrowRight: st }[e.key] || 0, dy = { ArrowUp: -st, ArrowDown: st }[e.key] || 0;
      for (const id of this.sel) { const p = this.byId(id); if (p) { p.x += dx; p.y += dy; } }
      this.commit(); return true;
    }
    if (e.key === 'F6' || k === 'f') { this.fit(); return true; }
    if (e.key === 'F5') { e.preventDefault(); this.setLive(!this.liveOn); return true; }
    if (k === 'w') { this.setTool('wire'); return true; }
    if (k === 'm') { this.setTool('meter'); return true; }
    if (k === 's' && !this.sel.size) { this.setTool('select'); return true; }
    return false;
  }
  ctxMenu(e) {
    const g = e.target.closest?.('[data-kind="part"],[data-kind="wire"]'); if (!g) return;
    const id = g.dataset.id; if (!this.sel.has(id)) { this.sel = new Set([id]); this.render(); this.renderProps(); }
    const items = [['Delete', () => this.del()], ['Duplicate (Ctrl+D)', () => this.duplicate()]];
    const p = this.byId(id);
    if (p && PTYPES[p.type].mount !== 'deco') items.unshift(['Wire everything touching this away', () => { this.doc.wires = this.doc.wires.filter((w) => w.a.p !== id && w.b.p !== id); this.commit(); }]);
    this.app.contextMenu(e.clientX, e.clientY, items);
  }

  // ------------------------------------------------------------ edits
  nextName(prefix) { const used = new Set(this.doc.parts.map((p) => p.name)); for (let i = 1; ; i++) if (!used.has(`${prefix}${i}`)) return `${prefix}${i}`; }
  addPart(entry, x, y, extra = {}) {
    const p = makePart(entry, x, y); p.id = nid('p'); p.name = this.nextName(PTYPES[p.type].prefix); Object.assign(p, extra);
    const [sx, sy] = this.snapPart(p, x, y); p.x = sx; p.y = sy;
    this.doc.parts.push(p);
    if (p.type === 'encl' && /steel|distribution|consumer/.test(p.kind) && !extra.bare) this.dressEnclosure(p);
    return p;
  }
  // a new cabinet comes with DIN rails and slotted duct between them, like a real panel blank
  dressEnclosure(e) {
    const fr = /steel/.test(e.kind) ? 22 : 14, x0 = e.x - e.ew / 2 + fr + 6, x1 = e.x + e.ew / 2 - fr - 6, y0 = e.y - e.eh / 2 + fr + 6, y1 = e.y + e.eh / 2 - fr - 6;
    const vd = e.ew >= 500 ? 40 : 0, rl = x1 - x0 - 2 * vd - 12;
    const add = (type, props) => { const p = { id: nid('p'), type, name: this.nextName(PTYPES[type].prefix), ...clone(PTYPES[type].def), ...props }; this.doc.parts.push(p); return p; };
    const rows = Math.max(1, Math.floor((y1 - y0 - 40) / 170));
    for (let i = 0; i <= rows; i++) add('duct', { dir: 'horizontal', len: Math.round(x1 - x0), size: 40, x: (x0 + x1) / 2, y: y0 + 20 + i * ((y1 - y0 - 40) / rows) });
    for (let i = 0; i < rows; i++) add('rail', { len: Math.round(rl), x: (x0 + x1) / 2, y: y0 + 20 + (i + 0.5) * ((y1 - y0 - 40) / rows) });
    if (vd) for (const x of [x0 + vd / 2, x1 - vd / 2]) add('duct', { dir: 'vertical', len: Math.round(y1 - y0 - 80), size: vd, x, y: (y0 + y1) / 2 });
  }
  placeAt(w, keep) {
    const p = this.addPart(this.place.entry, w[0], w[1]);
    if (!keep) { this.place = null; this.renderLib(); }
    this.sel = new Set([p.id]); this.commit(); this.app.renderRibbon();
  }
  newWireCol(p, t) {
    if (this.wireCol !== 'auto') return this.wireCol;
    const ctrl = isControlTerm(p, t), dc = DC_TYPES.has(p.type) || coilOf(p.coil).dc;
    return autoColour(t, { control: ctrl && !/^(L|N|L1|L2|L3|PE|1|2|3|4|5|6)$/.test(t) ? true : ctrl && ['pb', 'estop', 'selector', 'pilot', 'relay', 'timer', 'plc'].includes(p.type), dc });
  }
  finishWire(b) {
    const a = this.wiring.a; this.wiring = null;
    if (a.p === b.p && a.t === b.t) { this.render(); return; }
    if (this.doc.wires.some((w) => (w.a.p === a.p && w.a.t === a.t && w.b.p === b.p && w.b.t === b.t) || (w.b.p === a.p && w.b.t === a.t && w.a.p === b.p && w.a.t === b.t))) { this.app.toast('Those two terminals are already wired', 'warn'); this.render(); return; }
    const A = this.byId(a.p), B = this.byId(b.p);
    const ctrl = isControlTerm(A, a.t) && isControlTerm(B, b.t);
    let size = this.wireSize === 'auto' ? (ctrl ? 1 : 2.5) : this.wireSize;
    if (this.wireSize === 'auto' && !ctrl) { // follow the bigger cable already on either terminal
      const on = this.doc.wires.filter((w) => [w.a, w.b].some((x) => (x.p === a.p && x.t === a.t) || (x.p === b.p && x.t === b.t)));
      if (on.length) size = Math.max(...on.map((w) => +w.size));
    }
    let col = this.newWireCol(A, a.t);
    if (this.wireCol === 'auto' && (col === 'red' || col === 'dblue')) { const cb = this.newWireCol(B, b.t); if (cb === 'gy' || cb === 'blue') col = cb; }
    const w = { id: nid('w'), a: { p: a.p, t: a.t }, b: { p: b.p, t: b.t }, size, col };
    this.doc.wires.push(w);
    const n = (x) => this.doc.wires.filter((q) => (q.a.p === x.p && q.a.t === x.t) || (q.b.p === x.p && q.b.t === x.t)).length;
    if (n(a) > 2 || n(b) > 2) this.app.toast('More than two wires in one terminal — use a terminal block or busbar', 'warn');
    this.commit();
  }
  del() {
    if (!this.sel.size) return;
    const ids = this.sel;
    this.doc.parts = this.doc.parts.filter((p) => !ids.has(p.id));
    this.doc.wires = this.doc.wires.filter((w) => !ids.has(w.id) && this.byId(w.a.p) && this.byId(w.b.p));
    this.sel = new Set(); this.commit(); this.app.renderRibbon();
  }
  duplicate() {
    const map = new Map(), out = new Set();
    for (const id of this.sel) { const p = this.byId(id); if (!p) continue; const q = clone(p); q.id = nid('p'); q.name = this.nextName(PTYPES[q.type].prefix); q.y += sizeOf(p).h + 20; this.doc.parts.push(q); map.set(p.id, q.id); out.add(q.id); }
    for (const w of [...this.doc.wires]) if (map.has(w.a.p) && map.has(w.b.p)) { const q = clone(w); q.id = nid('w'); q.a.p = map.get(w.a.p); q.b.p = map.get(w.b.p); this.doc.wires.push(q); }
    this.sel = out; this.commit();
  }

  // ------------------------------------------------------------ operating devices
  operate(id, op, down) {
    const p = this.byId(id); if (!p) return;
    const S = this.sim, s = S.state(id);
    if (op === 'press') { S.press(id, down); this.render(); return; }
    if (!down) return;
    const BRK = ['mcb', 'rcbo', 'rcd', 'mccb', 'mpcb', 'isolator'];
    if (op === 'toggle') {
      if (BRK.includes(p.type)) {
        if (s.trip && !s.destroyed) { s.trip = false; s.why = ''; p.on = false; this.app.toast(`${p.name} reset — switch it on again once the fault is cleared`); }
        else if (s.destroyed) { this.app.toast(`${p.name} is destroyed (fault above its breaking capacity) — replace it`, 'error'); }
        else if (p.lock) this.app.toast(`${p.name} is locked off — remove the lock in its properties first`, 'warn');
        else p.on = !p.on;
      } else if (p.type === 'fuse' || p.type === 'tb') {
        p.on = p.on === false; if (p.on && s.blown?.some?.((x) => x)) { s.blown = []; s.fz = []; this.app.toast(`${p.name}: fuse replaced`); }
      } else if (['supply', 'offinv', 'switch1'].includes(p.type)) p.on = p.on === false ? true : p.type === 'switch1' ? !p.on : false;
      else if (['limitsw', 'prox'].includes(p.type)) p.act = !p.act;
      else if (p.type === 'impulse') s.on = !s.on;
    }
    else if (op === 'reset') { if (s.trip) { s.trip = false; s.cool = 0; this.app.toast(`${p.name} reset`); } }
    else if (op === 'test') {
      if (p.type === 'mccb') { if (p.on) { s.trip = true; s.why = 'push-to-trip test'; p.on = false; this.app.toast(`${p.name} tripped by its test button`); } }
      else if (p.on) { s.test = true; setTimeout(() => { s.test = false; }, 400); }
    }
    else if (op === 'estop') { p.down = !p.down; this.app.toast(p.down ? `${p.name} pressed — latched in. Twist to release.` : `${p.name} released`); }
    else if (op === 'cycle') { if (p.type === 'selector') p.at = ((+p.at || 0) + 1) % (+p.pos === 3 ? 3 : 2); else if (p.type === 'changeover') p.pos = [1, 0, 2, 0][([1, 0, 2, 0].indexOf(+p.pos) + 1) % 4] ?? 0; }
    else if (op === 'pot') p.pos = ((+p.pos || 0) + 25) % 125;
    else if (op === 'override') p.override = { auto: 'on', on: 'off', off: 'auto' }[p.override] || 'auto';
    else if (op === 'run') p.kp = 1;
    else if (op === 'stop') { p.kp = 0; if (s.fault) { s.fault = null; s.oc = 0; s.ol = 0; this.app.toast(`${p.name}: fault reset`); } }
    else if (op === 'genstart') { s.manual = true; }
    else if (op === 'genstop') { s.manual = false; if (s.fault) { s.fault = null; } }
    else if (op === 'genbrk') { s.brk = !s.brk; if (s.brk) { s.fault = null; if (s.bs) s.bs.trip = false; } }
    this.sim.step(0.001); this.render(); this._dirtyProps = true;
    this.mis?.onOperate?.(p, op);
  }

  // ------------------------------------------------------------ properties
  renderProps() {
    if (!this.active || this._noRender) return;
    const P = this.props; P.innerHTML = '';
    const sel = [...this.sel];
    if (sel.length === 1) {
      const p = this.byId(sel[0]); if (p) return this.partProps(P, p);
      const w = this.doc.wires.find((x) => x.id === sel[0]); if (w) return this.wireProps(P, w);
    }
    if (sel.length > 1) {
      P.append(el('div', { class: 'pane-title', text: `${sel.length} selected` }));
      P.append(el('div', { class: 'el-actions' }, el('button', { class: 'danger', text: 'Delete', onclick: () => this.del() }), el('button', { text: 'Duplicate', onclick: () => this.duplicate() })));
      return;
    }
    this.summaryProps(P);
  }
  updateLive() {
    if (!this.active) return;
    const box = this.props.querySelector('.pw-live'); if (box) { const p = this.byId(box.dataset.id); if (p) box.replaceWith(this.liveBox(p)); else this.renderProps(); }
    else if (!this.sel.size) { const w = this.props.querySelector('.pw-warn'); if (w) w.replaceWith(this.warnBox()); }
  }
  partProps(P, p) {
    const T = PTYPES[p.type];
    P.append(el('div', { class: 'pane-title', html: `${esc(p.name)} <small>${esc(p.preset || T.label)}</small>` }));
    const done = () => this.commit();
    const row = (label, input, unit) => el('div', { class: 'row' }, el('label', { text: label }), input, el('span', { class: 'unit', text: unit || '' }));
    if (!T.noName) { const i = el('input', { type: 'text', value: p.name }); i.addEventListener('change', () => { const v = i.value.trim(); if (v && !this.doc.parts.some((q) => q !== p && q.name === v)) { p.name = v; done(); } else { this.app.toast('Names must be unique', 'warn'); i.value = p.name; } }); P.append(row('Name', i)); }
    for (const f of T.props) {
      if (f.trainer && !this.prefs.trainer) continue;
      if (f.show && !f.show(p)) continue;
      let inp;
      if (f.t === 'sel') {
        inp = el('select', {}, ...f.o.map((o) => el('option', { value: String(o), text: f.names?.[o] ?? String(o), selected: String(p[f.k]) === String(o) ? true : null })));
        inp.addEventListener('change', () => { const o = f.o.find((x) => String(x) === inp.value); p[f.k] = o; done(); });
      } else if (f.t === 'num') {
        inp = el('input', { type: 'number', min: f.min, max: f.max, step: f.step, value: p[f.k] ?? '' });
        inp.addEventListener('change', () => { let v = +inp.value; if (!Number.isFinite(v)) return; v = Math.min(f.max, Math.max(f.min, v)); p[f.k] = v; done(); });
      } else if (f.t === 'bool') {
        inp = el('input', { type: 'checkbox', checked: p[f.k] ? true : null }); inp.addEventListener('change', () => { p[f.k] = inp.checked; done(); });
      } else if (f.t === 'area') {
        inp = el('textarea', { rows: 7, class: 'pw-code', spellcheck: 'false' }); inp.value = p[f.k] || '';
        inp.addEventListener('keydown', (e) => e.stopPropagation());
        inp.addEventListener('change', () => { p[f.k] = inp.value; done(); });
        P.append(el('h4', { text: f.l }), inp);
        const c = plcCompile(p[f.k] || '');
        P.append(el('p', { class: `note ${c.errors.length ? 'warn' : 'ok'}`, text: c.errors.length ? c.errors.join(' · ') : `${c.lines.length} rung${c.lines.length === 1 ? '' : 's'} OK — inputs I1–I8, outputs Q1–Q4, markers M1–M16. & AND · | OR · ! NOT · ^ XOR · TON(x, s) TOF(x, s) TP(x, s) BLINK(s) RISE(x) FALL(x) RS(set, reset) CTU(x, n)` }));
        continue;
      } else { inp = el('input', { type: 'text', value: p[f.k] ?? '' }); inp.addEventListener('keydown', (e) => e.stopPropagation()); inp.addEventListener('change', () => { p[f.k] = inp.value; done(); }); }
      P.append(row(f.l, inp, f.u));
    }
    P.append(this.liveBox(p));
    const acts = el('div', { class: 'el-actions' });
    const s = this.sim.state(p.id);
    if (s.trip || s.blown?.some?.((x) => x) || s.fault) acts.append(el('button', { text: 'Reset / replace', onclick: () => { s.trip = false; s.blown = []; s.fz = []; s.fault = null; s.destroyed = false; if ('on' in p) p.on = false; this.app.toast(`${p.name} reset`); this.refresh(); } }));
    acts.append(el('button', { text: 'Duplicate', onclick: () => this.duplicate() }), el('button', { class: 'danger', text: 'Delete', onclick: () => this.del() }));
    P.append(acts);
    const wires = this.doc.wires.filter((w) => w.a.p === p.id || w.b.p === p.id);
    if (wires.length) {
      P.append(el('h4', { text: `Wires (${wires.length})` }));
      const ul = el('ul', { class: 'el-list pw-wl' });
      for (const w of wires) {
        const [me, other] = w.a.p === p.id ? [w.a, w.b] : [w.b, w.a];
        const li = el('li', { html: `<i style="background:${wireHex(w.col)}"></i><b>${esc(me.t)}</b> → ${esc(this.byId(other.p)?.name)}:${esc(other.t)} <small>${w.size} mm² · ${fmtAmp(this.sim.wireAmps(w.id))}</small>` });
        li.addEventListener('click', () => { this.sel = new Set([w.id]); this.render(); this.renderProps(); });
        ul.append(li);
      }
      P.append(ul);
    }
    if (T.mount === 'field' && p.len !== undefined) P.append(el('p', { class: 'note', text: `The supply cable (${p.cable} mm², ${p.len} m) to this load is included in the simulation — its resistance sets the voltage drop and the fault loop impedance.` }));
  }
  liveBox(p) {
    const s = this.sim.state(p.id), box = el('div', { class: 'pw-live', 'data-id': p.id }), rows = [];
    const add = (k, v, cls = '') => rows.push(`<tr class="${cls}"><td>${esc(k)}</td><td>${esc(v)}</td></tr>`);
    const L = live(p, s);
    if (L.txt) add('State', L.txt, L.err ? 'err' : L.on ? 'ok' : '');
    if (s.why) add('Why', s.why, 'err');
    if (s.I !== undefined && !['battery'].includes(p.type)) add('Current', fmtAmp(s.I || 0));
    if (s.V !== undefined && typeof s.V === 'number') add('Voltage', `${s.V.toFixed(1)} V`);
    if (s.P !== undefined && Math.abs(s.P) > 0.5) add('Power', `${(s.P / 1000).toFixed(2)} kW`);
    if (s.status) add('Status', s.status);
    if (p.type === 'motor3' || p.type === 'motor1') { add('Speed', `${Math.abs(s.rpm || 0).toFixed(0)} rpm ${s.dir < 0 ? '(reverse)' : ''}`); add('Rated current', fmtAmp(s.Ir || 0)); add('Winding temp.', `${Math.round(40 + (s.th || 0) * 60)} °C`, (s.th || 0) > 1.2 ? 'err' : ''); if (s.unbal > 0.05) add('Unbalance', `${(s.unbal * 100).toFixed(0)} %`, 'err'); }
    if (p.type === 'battery') { add('Charge', `${(s.soc ?? +p.soc).toFixed(1)} %`); add('Current', `${(s.I || 0).toFixed(1)} A ${(s.I || 0) < 0 ? 'charging' : 'discharging'}`); }
    if (p.type === 'pvstring' || p.type === 'pvmod') { const m = PV_MODULES[p.mod] || PV_MODULES.m410, n = p.type === 'pvstring' ? +p.n : 1; add('Rated', `${(n * m.w / 1000).toFixed(2)} kWp, Voc ${(n * m.voc).toFixed(0)} V`); if (s.pdc) add('Output now', `${(s.pdc / 1000).toFixed(2)} kW at ${(s.vdc || 0).toFixed(0)} V`); }
    if (p.type === 'generator') { add('Phase', s.ph || 'off'); add('Output', `${(s.V || 0).toFixed(0)} V ${(s.f || 0).toFixed(1)} Hz`); add('Load', `${((s.P || 0) / 1000).toFixed(1)} kW of ${(p.kva * 0.8).toFixed(0)} kW`); if (s.fault) add('Fault', s.fault, 'err'); add('Fuel', `${(+p.fuel || 0).toFixed(1)} L`); }
    if (p.type === 'tank') add('Level', `${(+p.level).toFixed(1)} %`);
    if (p.type === 'rcd' || p.type === 'rcbo') add('Residual', `${((s.res || 0) * 1000).toFixed(1)} mA`);
    if (p.type === 'contactor' || p.type === 'relay' || p.type === 'modcont') add('Coil', s.en ? 'energised' : 'off', s.en ? 'ok' : '');
    if (p.type === 'supply') { add('Earthing', p.earthing); add('Ze (approx.)', `${(s.Ze ?? (p.earthing === 'TT' ? 21 : p.earthing === 'TN-S' ? 0.8 : 0.35)).toFixed(2)} Ω`); }
    if (s.touch > 25) add('Case voltage', `${s.touch.toFixed(0)} V to earth`, 'err');
    box.innerHTML = rows.length ? `<h4>Live readings</h4><table class="el-table">${rows.join('')}</table>` : '';
    return box;
  }
  wireProps(P, w) {
    const A = this.byId(w.a.p), B = this.byId(w.b.p), I = this.sim.wireAmps(w.id), iz = WIRE_IZ[w.size] || 24;
    P.append(el('div', { class: 'pane-title', html: `Wire <small>${esc(A?.name)}:${esc(w.a.t)} → ${esc(B?.name)}:${esc(w.b.t)}</small>` }));
    const row = (label, input, unit) => el('div', { class: 'row' }, el('label', { text: label }), input, el('span', { class: 'unit', text: unit || '' }));
    const sz = el('select', {}, ...WIRE_MM2.map((s) => el('option', { value: s, text: `${s} mm²`, selected: +w.size === s ? true : null })));
    sz.addEventListener('change', () => { w.size = +sz.value; this.commit(); });
    const col = el('select', {}, ...Object.entries(WIRE_COLS).map(([k, [, l]]) => el('option', { value: k, text: l, selected: w.col === k ? true : null })));
    col.addEventListener('change', () => { w.col = col.value; this.commit(); });
    P.append(row('Size', sz, `carries ${iz} A`), row('Colour', col));
    const len = this.wireLen(w);
    P.append(el('div', { class: 'pw-live', html: `<h4>Live</h4><table class="el-table"><tr class="${I > iz ? 'err' : ''}"><td>Current</td><td>${fmtAmp(I)}</td></tr><tr><td>Loading</td><td>${(I / iz * 100).toFixed(0)} %</td></tr><tr><td>Length</td><td>${(len / 1000).toFixed(2)} m</td></tr></table>` }));
    P.append(el('div', { class: 'el-actions' }, el('button', { text: 'Swap ends', onclick: () => { [w.a, w.b] = [w.b, w.a]; this.commit(); } }), el('button', { class: 'danger', text: 'Delete', onclick: () => this.del() })));
  }
  wireLen(w) { const pts = this.wirePts(w, this.doc.wires.indexOf(w)) || []; let L = 0; for (let i = 1; i < pts.length; i++) L += Math.abs(pts[i][0] - pts[i - 1][0]) + Math.abs(pts[i][1] - pts[i - 1][1]); return L * 1.15 + 60; }
  summaryProps(P) {
    const d = this.doc;
    P.append(el('div', { class: 'pane-title', html: `Power panel <small>${d.parts.length} parts · ${d.wires.length} wires</small>` }));
    if (!d.parts.length) {
      P.append(el('p', { class: 'note', text: 'Build switchboards and control cabinets: pick an enclosure (it comes with DIN rails and wiring duct), a supply — mains, generator or solar — then protection, control gear and loads. Wire terminal to terminal; the simulation runs live.' }));
      P.append(el('div', { class: 'el-actions' }, el('button', { text: 'Open Missions', onclick: () => this.openMissions() }), el('button', { text: 'Example panel', onclick: () => this.example() })));
    }
    P.append(this.warnBox());
    P.append(el('h4', { text: 'Wiring colours (IEC 60445)' }));
    P.append(el('div', { class: 'pw-legend', html: Object.entries(WIRE_COLS).map(([k, [hx, l]]) => `<span><i style="background:${hx}${k === 'gy' ? ';background-image:repeating-linear-gradient(90deg,#3aa846 0 4px,#f2d21b 4px 8px)' : ''}"></i>${esc(l)}</span>`).join('') }));
    const tr = el('label', { class: 'row' }, el('span', { text: 'Trainer mode' }), (() => { const i = el('input', { type: 'checkbox', checked: this.prefs.trainer ? true : null }); i.addEventListener('change', () => { this.prefs.trainer = i.checked; this.savePrefs(); }); return i; })(), el('span', { class: 'unit', text: 'shows hidden faults' }));
    P.append(tr);
    P.append(el('p', { class: 'note', text: 'All behaviour is simulated and all figures are estimates for learning. Real electrical work must follow your local wiring regulations and be done or checked by a qualified person.' }));
  }
  warnBox() {
    const S = this.sim, box = el('div', { class: 'pw-warn' });
    if (!S.warnings.length && !S.hot.size) return box;
    box.append(el('h4', { text: 'Simulation messages' }));
    const ul = el('ul', { class: 'el-issues' });
    for (const m of [...S.hot].slice(-8)) ul.append(el('li', { class: 'warn', text: '🔥 ' + m }));
    for (const m of S.warnings.slice(-10).reverse()) ul.append(el('li', { class: 'warn', text: '⚠ ' + m }));
    box.append(ul);
    return box;
  }
  showIssues() {
    const iss = powerIssues(this.doc, this.sim);
    const P = this.props; this.sel.clear(); this.render(); P.innerHTML = '';
    P.append(el('div', { class: 'pane-title', html: `Check <small>${iss.length ? `${iss.length} issue${iss.length === 1 ? '' : 's'}` : 'all good'}</small>` }));
    if (!iss.length) P.append(el('p', { class: 'note ok', text: '✓ No problems found: cable sizes, protection, colours, earthing and voltages look right.' }));
    const ul = el('ul', { class: 'el-issues' });
    for (const i of iss) { const li = el('li', { class: i.lvl === 'err' ? 'err' : 'warn', text: `${i.lvl === 'err' ? '✗' : '⚠'} ${i.msg}` }); li.addEventListener('click', () => { this.sel = new Set(i.ids || []); this.render(); }); ul.append(li); }
    P.append(ul);
    P.append(el('div', { class: 'el-actions' }, el('button', { text: 'Back', onclick: () => this.renderProps() })));
    this.mis?.onCheck?.(iss);
  }

  // ------------------------------------------------------------ test instruments
  addProbe(k) {
    const need = INSTRUMENTS[this.inst].probes; if (!need) return;
    if (this.probes.length >= need) this.probes = [];
    this.probes.push(k); this.reading = null;
    if (this.probes.length === need && ['volt', 'ohm', 'rot'].includes(this.inst)) this.runTest();
    this.renderMeter(); this.render();
  }
  runTest() {
    const S = this.sim, [a, b, c] = this.probes, r = (this.reading = { inst: this.inst });
    if (!a || (!b && this.inst !== 'clamp')) return;
    if (this.inst === 'volt') { const m = S.measure(a, b); Object.assign(r, { ac: m.ac, dc: m.dc }); }
    else if (this.inst === 'ohm') {
      const live = Math.max(Math.hypot(...S.V(a)), Math.hypot(...S.V(b)), Math.abs(S.Vd(a)), Math.abs(S.Vd(b)));
      if (live > 25) Object.assign(r, { warn: `LIVE ${live.toFixed(0)} V — isolate before a resistance test!` });
      else { const x = S.resistance(a, b); Object.assign(r, { ohms: x.ohms, elec: x.elec }); }
    } else if (this.inst === 'ir') { const x = S.insulation(a, b); Object.assign(r, x.live ? { warn: `Circuit is LIVE (${x.v.toFixed(0)} V) — the tester refuses. Isolate and prove dead first.` } : { mohm: x.mohm, elec: x.elec, spd: x.spd }); }
    else if (this.inst === 'loop') { const x = S.loop(a, b); Object.assign(r, x.dead ? { warn: 'No voltage — a loop test needs the circuit live' } : { z: x.z, ipf: x.ipf, v: x.v }); }
    else if (this.inst === 'rcd') { const x = S.rcdTest(a, b, this.rcdIdn || 30, this.rcdMult); Object.assign(r, x.dead ? { warn: 'No voltage — an RCD test needs the circuit live' } : { ms: x.ms, part: x.part, mult: this.rcdMult }); this.refresh(); }
    else if (this.inst === 'rot') { const x = S.rotation(a, b, c); Object.assign(r, x.dead ? { warn: 'One or more probes on a dead conductor' } : { seq: x.seq, ok: x.ok }); }
    this.mis?.onTest?.(r, this.probes.slice());
  }
  renderMeter(soft) {
    const m = this.meter; m.hidden = this.tool !== 'meter';
    if (m.hidden) return;
    const I = INSTRUMENTS[this.inst], S = this.sim;
    if (this.inst === 'volt' && this.probes.length === 2) this.runTest();
    let disp = '- - - -', sub = I.hint, cls = '';
    const r = this.reading;
    if (this.inst === 'clamp') { if (this.clampWire) { const A = S.wireAmps(this.clampWire), w = S.wire(this.clampWire); disp = A >= 1 ? `${A.toFixed(2)} A` : `${(A * 1000).toFixed(0)} mA`; sub = w.dc && Math.abs(w.dc) > Math.abs(w.ac) ? 'DC' : 'AC ~'; } }
    else if (r?.warn) { disp = '!! ! !!'; sub = r.warn; cls = 'bad'; }
    else if (r && this.inst === 'volt') { const dc = Math.abs(r.dc) > 0.5 && Math.abs(r.dc) > r.ac; disp = dc ? `${r.dc.toFixed(1)} V` : `${r.ac.toFixed(1)} V`; sub = dc ? 'DC ⎓' : 'AC ~ 50 Hz'; }
    else if (r && this.inst === 'ohm') { disp = r.ohms > 2e7 ? 'O.L' : r.ohms < 1000 ? `${r.ohms.toFixed(2)} Ω` : r.ohms < 1e6 ? `${(r.ohms / 1000).toFixed(2)} kΩ` : `${(r.ohms / 1e6).toFixed(2)} MΩ`; sub = r.ohms < 2 ? '♪ beep — continuity' : r.elec ? 'electronics on this circuit may affect the reading' : 'no continuity'; }
    else if (r && this.inst === 'ir') { disp = r.mohm > 299 ? '>299 MΩ' : `${r.mohm.toFixed(2)} MΩ`; sub = r.mohm >= 1 ? '✓ PASS (≥ 1 MΩ at 500 V)' : '✗ FAIL — insulation fault'; cls = r.mohm >= 1 ? 'good' : 'bad'; if (r.spd) sub += ' · SPD connected — remove it for the test'; else if (r.elec) sub += ' · electronic equipment connected'; }
    else if (r && this.inst === 'loop') { disp = `${r.z.toFixed(2)} Ω`; sub = `PFC ${r.ipf >= 1000 ? `${(r.ipf / 1000).toFixed(2)} kA` : `${r.ipf.toFixed(0)} A`} at ${r.v.toFixed(0)} V`; }
    else if (r && this.inst === 'rcd') { disp = r.ms ? `${r.ms} ms` : '>500 ms'; const p = r.part && this.byId(r.part); sub = r.ms ? `${p?.name || 'RCD'} tripped at ${r.mult}× IΔn${r.mult >= 1 ? (r.ms <= (r.mult >= 5 ? 40 : 300) ? ' ✓ PASS' : ' ✗ too slow') : ' ✗ should NOT trip at ½×'}` : r.mult < 1 ? 'no trip at ½× ✓ correct' : 'no trip ✗ — RCD faulty or not on this circuit'; cls = (r.ms && r.mult >= 1) || (!r.ms && r.mult < 1) ? 'good' : 'bad'; }
    else if (r && this.inst === 'rot') { disp = r.ok ? '1-2-3 ↻' : '1-3-2 ↺'; sub = r.seq; cls = r.ok ? 'good' : 'bad'; }
    if (soft && this._meterKey === `${this.inst}|${disp}|${sub}|${this.probes.join()}`) return;
    this._meterKey = `${this.inst}|${disp}|${sub}|${this.probes.join()}`;
    const btnRow = ['ir', 'loop', 'rcd'].includes(this.inst) ? `<div class="pw-m-btns">${this.inst === 'rcd' ? [0.5, 1, 5].map((x) => `<button data-mult="${x}" class="${this.rcdMult === x ? 'on' : ''}">${x === 0.5 ? '½' : x}×</button>`).join('') + `<select data-idn>${[10, 30, 100, 300].map((x) => `<option ${(this.rcdIdn || 30) === x ? 'selected' : ''}>${x}</option>`).join('')}</select>mA` : ''}<button class="test" data-test ${this.probes.length < 2 ? 'disabled' : ''}>TEST</button></div>` : '';
    m.innerHTML = `<div class="pw-m-body ${this.inst}"><div class="pw-m-top"><select data-inst>${Object.entries(INSTRUMENTS).map(([k, x]) => `<option value="${k}" ${k === this.inst ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select><button class="x" data-close title="Put the tester away">✕</button></div>
      <div class="pw-m-lcd ${cls}"><b>${esc(disp)}</b><small>${esc(sub)}</small></div>${btnRow}
      <div class="pw-m-probes">${Array.from({ length: I.probes }, (_, i) => `<span class="p${i}">${['A', 'B', 'C'][i]}: ${esc(this.probeName(this.probes[i]))}</span>`).join('')}${this.inst === 'clamp' ? `<span>${this.clampWire ? 'clamped on a wire' : 'click a wire'}</span>` : ''}</div></div>`;
    m.querySelector('[data-inst]').addEventListener('change', (e) => { this.inst = e.target.value; this.probes = []; this.reading = null; this.clampWire = null; this.renderMeter(); this.render(); });
    m.querySelector('[data-close]').addEventListener('click', () => this.setTool('select'));
    m.querySelector('[data-test]')?.addEventListener('click', () => { this.runTest(); this.renderMeter(); });
    m.querySelectorAll('[data-mult]').forEach((b) => b.addEventListener('click', () => { this.rcdMult = +b.dataset.mult; this.renderMeter(); }));
    m.querySelector('[data-idn]')?.addEventListener('change', (e) => { this.rcdIdn = +e.target.value; });
  }
  probeName(k) { if (!k) return '—'; const [pid, t] = k.split('|'); return `${this.byId(pid)?.name || '?'}:${t}`; }

  // ------------------------------------------------------------ outputs
  wireList() {
    const d = this.doc, rows = d.wires.map((w, i) => ({ n: i + 1, a: `${this.byId(w.a.p)?.name}:${w.a.t}`, b: `${this.byId(w.b.p)?.name}:${w.b.t}`, size: w.size, col: WIRE_COLS[w.col]?.[1] || w.col, len: this.wireLen(w) / 1000 }));
    const bom = this.bom();
    const box = el('div', { class: 'el-cables' });
    box.append(el('h4', { text: `Wire schedule (${rows.length})` }));
    box.append(el('div', { class: 'el-cables-wrap', html: `<table class="el-cables-t"><tr><th>#</th><th>From</th><th>To</th><th>Size</th><th>Colour</th><th>Length</th></tr>${rows.map((r) => `<tr><td>${r.n}</td><td>${esc(r.a)}</td><td>${esc(r.b)}</td><td>${r.size} mm²</td><td>${esc(r.col)}</td><td>${r.len.toFixed(2)} m</td></tr>`).join('')}</table>` }));
    box.append(el('h4', { text: 'Bill of materials' }));
    box.append(el('div', { class: 'el-cables-wrap', html: `<table class="el-cables-t"><tr><th>Qty</th><th>Item</th><th>Refs</th></tr>${bom.map((b) => `<tr><td>${b.qty}</td><td>${esc(b.item)}</td><td>${esc(b.refs)}</td></tr>`).join('')}</table>` }));
    this.app.modal('Wire list & materials', box, [{ label: 'Export CSV', value: 'csv' }, { label: 'Close', value: null, primary: true, cancel: true }]).then((v) => { if (v === 'csv') this.exportCsv(); });
  }
  bom() {
    const m = new Map();
    for (const p of this.doc.parts) {
      if (p.type === 'note') continue;
      const T = PTYPES[p.type], key = `${p.preset || T.label}${p.type === 'rail' || p.type === 'duct' ? ` ${p.len} mm` : ''}`;
      const e = m.get(key) || { qty: 0, item: key, refs: [] }; e.qty++; if (!T.noName && p.type !== 'rail' && p.type !== 'duct') e.refs.push(p.name); m.set(key, e);
    }
    const wl = new Map(); for (const w of this.doc.wires) { const k = `Wire ${w.size} mm² ${WIRE_COLS[w.col]?.[1].split(' (')[0] || w.col} (m)`; wl.set(k, (wl.get(k) || 0) + this.wireLen(w) / 1000); }
    const out = [...m.values()].map((e) => ({ ...e, refs: e.refs.join(' ') }));
    for (const [k, v] of wl) out.push({ qty: Math.ceil(v * 10) / 10, item: k, refs: '' });
    const fer = this.doc.wires.length * 2; if (fer) out.push({ qty: fer, item: 'Bootlace ferrules (assorted)', refs: '' });
    return out;
  }
  exportCsv() {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const lines = ['Bill of materials', 'Qty,Item,Refs', ...this.bom().map((b) => [b.qty, q(b.item), q(b.refs)].join(',')), '', 'Wire schedule', 'No,From,To,Size mm2,Colour,Length m',
      ...this.doc.wires.map((w, i) => [i + 1, q(`${this.byId(w.a.p)?.name}:${w.a.t}`), q(`${this.byId(w.b.p)?.name}:${w.b.t}`), w.size, q(WIRE_COLS[w.col]?.[1] || w.col), (this.wireLen(w) / 1000).toFixed(2)].join(','))];
    this.download(new Blob([lines.join('\r\n')], { type: 'text/csv' }), `${this.app.docName}-panel.csv`);
  }
  standaloneSvg() {
    const b = this.bounds() || [-100, -100, 100, 100], pad = 30, S = this.sim;
    let body = '';
    for (const p of [...this.doc.parts].sort((a, c) => LAYER(a) - LAYER(c))) body += `<g transform="translate(${p.x} ${p.y})">${partSvg(p, S.state(p.id), { real: this.prefs.real, T: this.E.T })}${termsSvg(p)}</g>`;
    this.doc.wires.forEach((w, i) => { const pts = this.wirePts(w, i); if (pts) body += wireSvg(w, pts, { real: this.prefs.real }); });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b[0] - pad} ${b[1] - pad} ${b[2] - b[0] + 2 * pad} ${b[3] - b[1] + 2 * pad}" width="${(b[2] - b[0] + 2 * pad) * 2}" height="${(b[3] - b[1] + 2 * pad) * 2}"><defs>${ART_DEFS}</defs><rect x="${b[0] - pad}" y="${b[1] - pad}" width="100%" height="100%" fill="#fff"/>${body}</svg>`;
  }
  exportMenu(a) {
    const r = a.getBoundingClientRect();
    this.app.contextMenu(r.left, r.bottom + 4, [
      ['SVG drawing', () => this.download(new Blob([this.standaloneSvg()], { type: 'image/svg+xml' }), `${this.app.docName}-panel.svg`)],
      ['PNG image', () => this.exportPng()],
      ['Bill of materials + wire schedule (CSV)', () => this.exportCsv()],
    ]);
  }
  exportPng() {
    const svg = this.standaloneSvg(), img = new Image();
    img.onload = () => { const c = document.createElement('canvas'); c.width = Math.min(8000, img.width); c.height = Math.min(8000, img.height); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); c.toBlob((b) => this.download(b, `${this.app.docName}-panel.png`)); };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }
  download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }

  // ------------------------------------------------------------ example
  example() {
    const d = this.doc; if (d.parts.length && !confirm('Replace the current panel with the example?')) return;
    const doc = examplePanel(); d.parts = doc.parts; d.wires = doc.wires; d.env = doc.env;
    this._sim = null; this.sel.clear(); this.commit(); this.fit();
  }
  open3d() { this.app.toast('3D cabinet view: coming in the next step', 'info'); }
  openMissions() { this.app.toast('Panel Academy missions: coming in the next step', 'info'); }
}
const sunNow = (S) => { try { const e = S.env; if (e.sun !== 'auto') return +e.sun; const h = e.time ?? 12; return Math.max(0, Math.sin((h - 6) / 12 * Math.PI)) * 1000; } catch { return 0; } };

// ------------------------------------------------------------------ a ready-made example: DOL motor starter with start/stop and run lamp
export function examplePanel() {
  const parts = [], wires = []; let n = 0;
  const P = (type, name, x, y, props = {}) => { const p = { id: `e${n++}`, type, name, x, y, ...clone(PTYPES[type].def), ...props }; parts.push(p); return p; };
  const W = (a, ta, b, tb, size, col) => wires.push({ id: `w${n++}`, a: { p: a.id, t: ta }, b: { p: b.id, t: tb }, size, col });
  P('encl', 'ENC1', 0, 0, { kind: 'wall cabinet (steel)', ew: 600, eh: 600, ed: 250 });
  P('duct', 'D1', 0, -230, { dir: 'horizontal', len: 440, size: 40 }); P('duct', 'D2', 0, -10, { dir: 'horizontal', len: 440, size: 40 }); P('duct', 'D3', 0, 230, { dir: 'horizontal', len: 440, size: 40 });
  P('duct', 'D4', -245, 0, { dir: 'vertical', len: 500, size: 40 }); P('duct', 'D5', 245, 0, { dir: 'vertical', len: 500, size: 40 });
  P('rail', 'RL1', 0, -120, { len: 420 }); P('rail', 'RL2', 0, 110, { len: 420 });
  const sup = P('supply', 'SUP1', -480, -250, {});
  const q0 = P('isolator', 'Q0', -200, -120, { poles: 4, In: 63 });
  const q1 = P('mpcb', 'Q1', -130, -120, { range: '4-6.3', ie: 5 });
  const f1 = P('mcb', 'F1', -80, -120, { curve: 'C', In: 2, poles: 1 });
  const k1 = P('contactor', 'K1', 40, -120, { amps: 9, coil: '230 V AC' });
  const f2 = P('olr', 'F2', 40, -60, { range: '4-6', ie: 4.6 });
  const x1 = P('tstrip', 'X1', 120, 110, { ways: 6 });
  const m = P('motor3', 'M1', 520, 240, { kw: 2.2 });
  const s1 = P('pb', 'S1', -120, 420, { col: 'green', contact: 'NO', text: 'START' }), s0 = P('pb', 'S0', -60, 420, { col: 'red', contact: 'NC', text: 'STOP' }), h1 = P('pilot', 'H1', 0, 420, { col: 'green', text: 'RUN' });
  for (const [a, b] of [['L1', '1'], ['L2', '3'], ['L3', '5'], ['N', 'N']]) W(sup, a, q0, b, 6, a === 'N' ? 'blue' : { L1: 'brown', L2: 'black', L3: 'grey' }[a]);
  W(q0, '2', q1, '1', 2.5, 'brown'); W(q0, '4', q1, '3', 2.5, 'black'); W(q0, '6', q1, '5', 2.5, 'grey');
  W(q1, '2', k1, '1', 2.5, 'brown'); W(q1, '4', k1, '3', 2.5, 'black'); W(q1, '6', k1, '5', 2.5, 'grey');
  W(f2, '2', x1, '1', 2.5, 'brown'); W(f2, '4', x1, '2', 2.5, 'black'); W(f2, '6', x1, '3', 2.5, 'grey'); W(sup, 'PE', x1, '4', 6, 'gy');
  W(x1, "1'", m, 'U1', 2.5, 'brown'); W(x1, "2'", m, 'V1', 2.5, 'black'); W(x1, "3'", m, 'W1', 2.5, 'grey'); W(x1, "4'", m, 'PE', 2.5, 'gy');
  W(q0, '2', f1, '1', 1, 'red'); W(f1, '2', f2, '95', 1, 'red'); W(f2, '96', s0, '11', 1, 'red'); W(s0, '12', s1, '13', 1, 'red'); W(s1, '14', k1, 'A1', 1, 'red'); W(s0, '12', k1, '13', 1, 'red'); W(k1, '14', k1, 'A1', 1, 'red');
  W(k1, 'A2', q0, "N'", 1, 'blue'); W(k1, '14', h1, 'X1', 1, 'red'); W(h1, 'X2', q0, "N'", 1, 'blue');
  return { parts, wires, env: { time: 12, temp: 20, sun: 'auto', clock: 1 } };
}

// ------------------------------------------------------------------ install into the Electronics workspace
export function installPower(E) {
  const P = E.prototype;
  const wrap = (name, fn) => { const o = P[name]; P[name] = function (...a) { return fn.call(this, o, ...a); }; };
  Object.defineProperty(P, 'pw', { get() { return (this._pw ||= new PowerUI(this)); } });
  wrap('show', function (o, on, tab) { this.views.power ||= { x: 0, y: 0, k: 1, init: true }; if (!on) this._pw?.deactivate(); o.call(this, on, tab === 'power' ? 'power' : tab); if (on && this.tab === 'power') this.pw.activate(); else this._pw?.deactivate(); });
  wrap('setTab', function (o, t) {
    if (t === this.tab) return;
    if (t === 'power') { this.is3d && this._r3?.close(); this.isHouse && this._house?.close(); this.tab = 'power'; this.sel.clear(); this.pw.activate(); this.app.renderRibbon(); return; }
    if (this.tab === 'power') { this._pw?.deactivate(); this.tab = t; this.renderLib(); this.refresh(); if (!this.view.init) this.fit(); this.app.renderRibbon(); return; }
    o.call(this, t);
  });
  for (const m of ['render', 'renderLib', 'renderProps', 'renderHint', 'applyFocus']) wrap(m, function (o, ...a) { if (this.tab === 'power') return undefined; return o.apply(this, a); });
  wrap('refresh', function (o) { if (this.tab === 'power') { this.pw.refresh(); this.app.renderRibbon(); return; } o.call(this); });
  wrap('fit', function (o) { if (this.tab === 'power') return this.pw.fit(); return o.call(this); });
  wrap('onKey', function (o, e) {
    if (this.tab === 'power' && this.active) { if (this.pw.onKey(e)) return true; const k = e.key.toLowerCase(); if (!e.ctrlKey && !e.metaKey && (k === 'n' || k === 'c')) { this.setTab(k === 'n' ? 'network' : 'circuit'); return true; } return false; }
    if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'p' && !e.target?.closest?.('input,textarea,select')) { this.setTab('power'); return true; }
    return o.call(this, e);
  });
  wrap('ribbon', function (o, r, btn, group) {
    if (this.tab !== 'power') { o.call(this, r, btn, group); return; }
    r.append(group('Electronics', btn('network', 'Network', () => this.setTab('network'), { title: 'Network designer (N)' }), btn('circuit', 'Circuit', () => this.setTab('circuit'), { title: 'Circuit designer (C)' }), btn('bolt', 'Power', () => {}, { on: true, title: 'Power & control panels (P)' })));
    this.pw.ribbon(r, btn, group);
  });
}
