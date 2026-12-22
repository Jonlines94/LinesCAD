// Electronics workspace: a network designer (real hardware specs: port counts and speeds, SFP
// cages, cable length limits, PoE budgets, spanning tree, VLANs, subnets, NAT, Wi-Fi load) and a
// circuit designer (schematic capture with a real-time transient simulation: modified nodal analysis
// + Newton–Raphson with datasheet part models). Both can be drawn as a clean diagram or as the real
// hardware / components. They live in doc.electronics, so they are saved with the design and share
// its undo history.
import { el, isTrackpadPan } from './forms.js';
import { icon } from './icons.js';
import {
  G, NET_TYPES, MEDIA, spec, rj45, sfpN, portName, portKind, portSpeed, portsUsed, devPorts, freePort, linkSpeed,
  spanningTree, netIssues, autoAddress, tracePath, netBom, intToIp, maskOf, fmtSpeed, cableMax, isOnt, futureProof, wanPrio,
} from './netmodel.js';
import {
  parseSI, fmtSI, LED_COL, MODELS, BATTERIES, PARTS, partPins, rotP, pinPos, key, onSeg, netlist, operatingPoint, LiveSim,
  circuitIssues, spiceNetlist, nearestE, batteryLife, REGS, OPAMPS, BRIDGES, WAVES, LUX, ldrR, ntcR,
} from './circmodel.js';
import { installLab } from './labui.js';
import { installPower } from './powerui.js';
import { labIssues, isComputer, osOf, apps as labApps, OSES, isOn } from './homelab.js';
import { labAutoAddress, labNetIssues } from './labnet.js';
import { houseIssues } from './housemodel.js';
import { isCam, factoryReset, needsActivation, FACTORY_IP } from './labscan.js';
import { cableNumbers, cableTag, cableColour, orthoRoute, roundedPath, midPoint, CABLE_COLOURS, cableSchedule, scheduleText, renumberCables } from './cabling.js';
import { devGeom, devArt, cablePath, cableArt, plugArt, partArt, scopeScreen, netColour } from './elecart.js';

// ================================================================ shared helpers
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let idn = 0;
const nid = (p) => `${p}${Date.now().toString(36)}${(idn++).toString(36)}`;
const clone = (o) => JSON.parse(JSON.stringify(o));
export { parseSI, fmtSI };

const THEME = {
  light: { bg: '#f6f8fb', dot: '#cfd7e2', dot2: '#b2bdcb', fg: '#1c2430', fg2: '#5a6676', card: '#ffffff', cardLine: '#c9d2dd', wire: '#1f6fd6', sel: '#2f8cff', hot: '#ff9f1a', link: '#5c6b7e', err: '#d93a37', warn: '#c98a0c', ok: '#2e9d44', sym: '#253041', pin: '#d93a37', junction: '#1f6fd6' },
  dark: { bg: '#1d2127', dot: '#323943', dot2: '#46505d', fg: '#e3e7ec', fg2: '#a9b2bd', card: '#262b33', cardLine: '#3d4652', wire: '#6fb0ff', sel: '#4f9dff', hot: '#ffb547', link: '#8794a5', err: '#f0524f', warn: '#e3a21a', ok: '#3fb950', sym: '#d6dde6', pin: '#ff7b78', junction: '#6fb0ff' },
};

const VLAN_COL = ['#5c6b7e', '#2f80ed', '#2e9d6e', '#d9822b', '#9b59b6', '#d24a4a', '#16a3b8', '#b8860b'];
const DEV_W = 96, DEV_H = 74;

// ================================================================ workspace UI
const fmtLux = (l) => `${+l >= 1000 ? `${+l / 1000}k` : +l} lx`;
export class Electronics {
  constructor(app, mount) {
    this.app = app;
    this.tab = 'network';
    this.sel = new Set();
    this.tool = 'select';
    this.place = null; // {kind:'dev'|'part', type, rot}
    this.views = { network: { x: 0, y: 0, k: 1, init: false }, circuit: { x: 0, y: 0, k: 1.6, init: false } };
    this.sim = true;
    this.speed = 1; // simulated seconds per real second
    this.looks = { network: 'real', circuit: 'real' };
    try { Object.assign(this.looks, JSON.parse(localStorage.getItem('linescad.elecLooks') || '{}')); } catch { /* defaults */ }
    this.pressed = new Set();
    this.trace = null;
    this.root = el('div', { id: 'elec', hidden: true });
    this.lib = el('aside', { class: 'el-lib' });
    this.props = el('aside', { class: 'el-props' });
    this.canvasWrap = el('section', { class: 'el-canvas' });
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'el-svg');
    this.hint = el('div', { class: 'el-hint' });
    this.canvasWrap.append(this.svg, this.hint);
    this.root.append(this.lib, this.canvasWrap, this.props);
    mount.append(this.root);
    this._bind();
  }

  get active() { return !this.root.hidden; }
  get data() {
    const d = this.app.doc;
    if (!d.electronics) d.electronics = {};
    const e = d.electronics;
    if (!e.network) e.network = { devices: [], links: [] };
    if (!e.circuit) e.circuit = { parts: [], wires: [] };
    return e;
  }
  get net() { return this.data.network; }
  get circ() { return this.data.circuit; }
  get view() { return this.views[this.tab]; }
  get T() { return THEME[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light']; }

  show(on, tab) {
    if (tab) this.tab = tab;
    this.root.hidden = !on;
    document.getElementById('main').classList.toggle('elec-on', on);
    this.sel.clear(); this.place = null; this.tool = 'select'; this.drag = null; this.trace = null;
    if (on) { this.renderLib(); this.refresh(); if (!this.view.init) this.fit(); }
  }
  setTab(t) { if (t === this.tab) return; this.tab = t; this.sel.clear(); this.place = null; this.tool = 'select'; this.trace = null; this.renderLib(); this.refresh(); if (!this.view.init) this.fit(); this.app.renderRibbon(); }
  commit() { this.app.commit(); }
  refresh() { if (!this.active) return; this._simCache = null; this.render(); this.renderProps(); this.app.renderRibbon(); }

  // ------------------------------------------------------------ ribbon
  ribbon(r, btn, group) {
    const net = this.tab === 'network';
    const t = (name, label, tool, title, ic) => btn(ic || name, label, () => this.setTool(tool), { on: this.tool === tool && !this.place, title });
    r.append(
      group('Electronics', btn('network', 'Network', () => this.setTab('network'), { on: net, title: 'Network designer: routers, switches, Wi-Fi, devices, cabling and IP plan' }),
        btn('circuit', 'Circuit', () => this.setTab('circuit'), { on: !net, title: 'Circuit designer: schematic with a live DC simulation' }),
        btn('bolt', 'Power', () => this.setTab('power'), { title: 'Power & control panels (P): switchboards and control cabinets up to 1000 V — mains, generators and solar' })),
    );
    if (net) {
      r.append(
        group('Tools', t('select', 'Select', 'select', 'Select and move (Esc)', 'select'), t('connect', 'Connect', 'connect', 'Connect two devices with a cable (W) — or drag from a device\'s blue dot'),
          t('trace', 'Trace', 'trace', 'Trace the path between two devices (T)', 'measure')),
        group('Plan', btn('params', 'Auto IP', () => this.autoIp(), { title: 'Give every device behind a router an address, mask and gateway' }),
          btn('path', 'Cables', () => this.cableList(), { title: 'Cable list: every patch lead numbered, where both ends are plugged in, colours, lengths and speeds' }),
          btn('interference', 'Check', () => this.showIssues(), { title: 'Check ports, cabling limits, PoE budget, IP plan and Internet reachability' })),
        group('Homelab', btn('rack', '3D rack', () => this.toggle3d(), { on: this.is3d, title: 'Build it for real: a 3D rack you fill with parts, patch with cables and power on — watch power, temperatures, fans and noise' }),
          btn('floorplan', 'House plan', () => this.toggleHouse(), { on: this.isHouse, title: 'Draw your house: rooms and floors, then drag your equipment into each room — see cable runs and Wi-Fi coverage' }),
          btn('home', 'Missions', () => this.openMissions(), { on: !!this._mis && !this._mis.box.hidden, title: 'Homelab Academy: guided lessons and break/fix scenarios with XP' }),
          btn('terminal', 'Terminal', () => this.openTerminalFor(), { title: 'Open a terminal on the selected machine (or the first one): ping, ssh, docker, apt, qm, nslookup…' }),
          btn('search', 'Browser', () => this.openBrowser(this.net.devices.find((x) => this.sel.has(x.id) && ['pc', 'laptop'].includes(x.type))?.id), { title: 'A web browser on your desktop PC (or the selected laptop / PC): Proxmox, Pi-hole, TrueNAS, router admin… as served over your simulated network' }),
          btn('bolt', 'Rack & power', () => this.rackView(), { title: 'Rack layout, power draw, UPS runtime, running cost and a priced shopping list' })),
      );
    } else {
      r.append(
        group('Tools', t('select', 'Select', 'select', 'Select and move (Esc). Drag from a pin to draw a wire.', 'select'), t('wire', 'Wire', 'wire', 'Draw wires (W): click points, click a pin or double-click to finish, / flips the bend', 'poly'),
          btn('move', 'Rotate', () => this.rotate(), { disabled: !this.sel.size && !this.place, title: 'Rotate the selection 90° (R)' })),
        group('Simulate', btn('run', this.sim ? 'Live: on' : 'Live: off', () => { this.sim = !this.sim; this.refresh(); this.app.renderRibbon(); }, { on: this.sim, icon: 'circuit', title: 'Live simulation (F5): runs the circuit in real time — capacitors charge, timers oscillate, motors spin up, LEDs and bulbs light; click switches and buttons to operate them' }),
          btn('clock', `Speed ${this.speed >= 1 ? this.speed : this.speed.toString().replace(/^0/, '')}×`, (e) => this.speedMenu(e.currentTarget), { title: 'Simulation speed: real time, slow motion (to watch fast circuits) or fast-forward' }),
          btn('undo', 'Restart', () => this.resetSim(), { title: 'Discharge everything and restart the simulation from t = 0' })),
      );
    }
    r.append(group('View', btn(this.real ? 'render' : 'design', this.real ? 'Realistic' : net ? 'Diagram' : 'Schematic', () => this.setLook(this.real ? 'plain' : 'real'), { on: this.real, title: net ? 'Realistic: front panels with real ports, LEDs and patch leads · Diagram: clean topology tiles' : 'Realistic: the actual components and jumper wires · Schematic: standard circuit symbols' })));
    r.append(
      group('Edit', btn('cancel', 'Delete', () => this.del(), { disabled: !this.sel.size, title: 'Delete the selection (Del)' }), btn('fit', 'Fit', () => this.fit(), { title: 'Fit all (F6)' })),
      group('Output', btn('export', 'Export', (e) => this.exportMenu(e.currentTarget), { title: net ? 'PNG / SVG drawing, bill of materials (CSV)' : 'PNG / SVG schematic, bill of materials (CSV), SPICE netlist' })),
    );
  }
  openTerminalFor() {
    const d = this.net.devices.find((x) => this.sel.has(x.id) && (isComputer(x) || x.ip)) || this.net.devices.find((x) => isComputer(x)) || this.net.devices.find((x) => x.ip);
    if (!d) { this.app.toast('Add a computer (mini PC, server, PC, Raspberry Pi…) first', 'warn'); return; }
    this.openTerminal(d.id);
  }
  speedMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    this.app.contextMenu(r.left, r.bottom + 4, [[0.01, '0.01× (slow motion)'], [0.1, '0.1×'], [1, '1× real time'], [10, '10× fast-forward']].map(([v, l]) => [`${this.speed === v ? '✓ ' : ''}${l}`, () => { this.speed = v; this.app.renderRibbon(); }]));
  }
  resetSim() { this.live = null; this._simCache = null; this.render(); this.renderProps(); }
  setTool(t) { this.tool = t; this.place = null; this.wire = null; this.conn = null; if (t !== 'trace') this.trace = null; this.render(); this.renderHint(); this.app.renderRibbon(); }

  // ------------------------------------------------------------ library
  renderLib() {
    const L = this.lib; L.innerHTML = '';
    const net = this.tab === 'network';
    const search = el('input', { type: 'search', placeholder: net ? 'Search devices' : 'Search parts', class: 'el-search' });
    L.append(el('div', { class: 'pane-title', text: net ? 'Devices' : 'Parts' }), search);
    const list = el('div', { class: 'el-items' }); L.append(list);
    const fill = () => {
      list.innerHTML = '';
      const q = search.value.trim().toLowerCase();
      const src = net ? NET_TYPES : PARTS;
      const cats = {};
      for (const [k, d] of Object.entries(src)) if (!q || d.label.toLowerCase().includes(q) || k.includes(q)) (cats[d.cat] ||= []).push([k, d]);
      for (const [cat, items] of Object.entries(cats)) {
        list.append(el('div', { class: 'el-cat', text: cat }));
        const grid = el('div', { class: 'el-grid' });
        for (const [k, d] of items) {
          const b = el('button', { class: 'el-tile' + (this.place?.type === k ? ' on' : ''), title: `${d.label} — click, then click on the drawing to place` });
          b.innerHTML = net ? `<svg viewBox="0 0 40 40" width="34" height="34"><rect x="2" y="2" width="36" height="36" rx="9" fill="${d.color}"/><g transform="translate(8 8)" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${G[d.glyph]}"/></g></svg>`
            : `<svg viewBox="${k === 'timer' || k === 'relay' ? '-55 -50 110 100' : '-40 -40 80 80'}" width="40" height="34">${this.real ? partArt({ type: k, x: 0, y: 0, rot: 0, value: d.value, ...(d.extra || {}) }, { lib: true }) : this.symbol({ type: k, x: 0, y: 0, rot: 0, value: d.value, ...(d.extra || {}) }, { col: 'currentColor', lib: true })}</svg>`;
          b.append(el('span', { text: d.label }));
          b.addEventListener('click', () => { this.place = { kind: net ? 'dev' : 'part', type: k, rot: 0 }; this.tool = 'select'; this.sel.clear(); this.renderLib(); this.render(); this.renderHint(); this.svg.focus?.(); });
          grid.append(b);
        }
        list.append(grid);
      }
    };
    search.addEventListener('input', fill);
    search.addEventListener('keydown', (e) => e.stopPropagation());
    fill();
  }

  renderHint() {
    const net = this.tab === 'network';
    let h;
    if (this.place) h = `Click to place ${(net ? NET_TYPES : PARTS)[this.place.type].label}${net ? '' : ' · R rotates'} · Shift keeps placing · Esc cancels`;
    else if (this.tool === 'connect') h = this.conn ? 'Click the device to connect to · Esc cancels' : 'Click the first device';
    else if (this.tool === 'trace') h = this.traceA ? 'Click the destination device' : 'Click the source device';
    else if (this.tool === 'wire') h = this.wire ? 'Click to add a bend · click a pin or double-click to finish · / flips the bend · Esc ends' : 'Click a pin (or anywhere) to start a wire';
    else h = net ? 'Pick a device on the left and click to place it · drag a device\'s blue dot onto another to cable them · drag empty space (or two-finger scroll) to pan · wheel / pinch zooms · Shift+drag selects'
      : 'Pick a part on the left and click to place it · drag from a pin (red) to wire · double-click a part to change its value · drag empty space to pan · wheel zooms · Shift+drag selects';
    this.hint.textContent = h;
  }

  // ------------------------------------------------------------ geometry / view
  toWorld(ev) { const r = this.svg.getBoundingClientRect(), v = this.view; return [(ev.clientX - r.left - v.x) / v.k, (ev.clientY - r.top - v.y) / v.k]; }
  snap(p) { const g = this.tab === 'network' ? 10 : 10; return [Math.round(p[0] / g) * g, Math.round(p[1] / g) * g]; }
  bounds() {
    const xs = [], ys = [];
    if (this.tab === 'network') for (const d of this.net.devices) { const b = this.devBox(d); xs.push(d.x - b.w / 2 - 12, d.x + b.w / 2 + 12); ys.push(d.y - b.h / 2 - b.top, d.y + b.h / 2 + 30); }
    else {
      for (const p of this.circ.parts) { for (const q of pinPos(p)) { xs.push(q[0] - 30, q[0] + 30); ys.push(q[1] - 30, q[1] + 30); } if (p.type === 'scope') { xs.push(p.x - 30, p.x + 130); ys.push(p.y - 130); } }
      for (const w of this.circ.wires) for (const q of w.pts) { xs.push(q[0]); ys.push(q[1]); }
    }
    if (!xs.length) return null;
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  fit() {
    const r = this.svg.getBoundingClientRect(), v = this.view;
    let W = r.width || 800; const H = r.height || 600;
    // keep the drawing clear of the floating mission panel (it sits over the canvas's left edge)
    const mp = (this.canvasWrap || this.svg.parentElement)?.querySelector(':scope > .lab-mis:not([hidden])')?.getBoundingClientRect();
    const left = mp && mp.width && mp.right > r.left && W - (mp.right - r.left) > 320 ? mp.right - r.left + 6 : 0; W -= left;
    const b = this.bounds() || [-200, -150, 200, 150];
    const k = Math.min(3, Math.max(0.2, Math.min(W / (b[2] - b[0] + 120), H / (b[3] - b[1] + 120))));
    v.k = this.tab === 'circuit' && !this.bounds() ? 1.6 : k; v.x = left + W / 2 - (b[0] + b[2]) / 2 * v.k; v.y = H / 2 - (b[1] + b[3]) / 2 * v.k; v.init = true;
    this.render();
  }

  // ------------------------------------------------------------ rendering
  render() {
    if (!this.active) return;
    const T = this.T, v = this.view;
    const g = 10 * v.k, big = g * (this.tab === 'network' ? 10 : 5);
    const pat = `<defs><pattern id="elg" width="${g}" height="${g}" patternUnits="userSpaceOnUse" x="${v.x}" y="${v.y}"><circle cx="0.8" cy="0.8" r="${v.k > 0.6 ? 0.9 : 0}" fill="${T.dot}"/></pattern>
      <pattern id="elG" width="${big}" height="${big}" patternUnits="userSpaceOnUse" x="${v.x}" y="${v.y}"><circle cx="1" cy="1" r="1.3" fill="${T.dot2}"/></pattern>
      <radialGradient id="glow"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <filter id="shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1.5" stdDeviation="2" flood-opacity="0.18"/></filter></defs>`;
    const body = this.tab === 'network' ? this.netMarkup({ T, sel: this.sel, live: true }) : this.circMarkup({ T, sel: this.sel, live: true });
    this.svg.innerHTML = `${pat}<rect width="100%" height="100%" fill="${T.bg}"/><rect width="100%" height="100%" fill="url(#elg)"/><rect width="100%" height="100%" fill="url(#elG)"/>
      <g transform="translate(${v.x} ${v.y}) scale(${v.k})">${body}</g>${this.band ? `<rect x="${Math.min(this.band.a[0], this.band.b[0])}" y="${Math.min(this.band.a[1], this.band.b[1])}" width="${Math.abs(this.band.b[0] - this.band.a[0])}" height="${Math.abs(this.band.b[1] - this.band.a[1])}" fill="${T.sel}22" stroke="${T.sel}" stroke-dasharray="4 3"/>` : ''}`;
    this.renderHint();
    this.applyFocus();
  }
  // hovering a device or a cable lights up only its cables (and the devices at their other ends)
  hoverFocus(e) {
    const t = this.tab === 'network' && !e.buttons ? e.target.closest?.('[data-kind="link"],[data-kind="dev"]') : null;
    const f = t ? `${t.dataset.kind}:${t.dataset.id}` : null;
    if (f === this._focus) return;
    this._focus = f; this.applyFocus();
  }
  applyFocus() {
    const s = this.svg; s.classList.remove('el-focus'); for (const x of s.querySelectorAll('.hot')) x.classList.remove('hot');
    if (!this._focus || this.tab !== 'network') return;
    const [kind, id] = this._focus.split(':'), q = (sel) => [...s.querySelectorAll(sel)];
    const links = kind === 'link' ? q(`[data-kind="link"][data-id="${id}"]`) : q(`[data-kind="link"][data-a="${id}"],[data-kind="link"][data-b="${id}"]`);
    if (!links.length && kind === 'dev') return;
    const devs = new Set(kind === 'dev' ? [id] : []);
    for (const l of links) { l.classList.add('hot'); devs.add(l.dataset.a); devs.add(l.dataset.b); }
    for (const d of devs) for (const x of q(`[data-kind="dev"][data-id="${d}"]`)) x.classList.add('hot');
    s.classList.add('el-focus');
  }

  get real() { return this.looks[this.tab] === 'real'; }
  setLook(v) { this.looks[this.tab] = v; try { localStorage.setItem('linescad.elecLooks', JSON.stringify(this.looks)); } catch { /* storage off */ } this.renderLib(); this.render(); this.app.renderRibbon(); }
  // device footprint for hit-testing / bounds in the current look
  devBox(d) { if (!this.real) return { w: DEV_W, h: DEV_H, top: 0 }; const g = devGeom(d); return { w: g.w, h: g.h, top: g.top || 0 }; }
  // where a link attaches to a device: [x, y, dir, kind]
  linkEnd(d, port) {
    if (!this.real) return [d.x, d.y, 0, null];
    const g = devGeom(d);
    if (port && g.port) { const [x, y, dir, kind] = g.port(port); return [d.x + x, d.y + y, dir, kind]; }
    return [d.x, d.y, 1, null];
  }

  netMarkup({ T, sel, live }) {
    const net = this.net, out = [], real = this.real;
    const byId = new Map(net.devices.map((d) => [d.id, d]));
    const issues = live ? this.allIssues() : [];
    const bad = new Set(issues.filter((i) => i.level === 'err').flatMap((i) => i.ids));
    const tr = this.trace;
    const stp = spanningTree(net);
    const speeds = new Map(net.links.map((l) => [l.id, linkSpeed(net, l)]));
    const font = 'font-family="Segoe UI, sans-serif"';
    const pill = (x, y, s, col) => `<g pointer-events="none"><rect x="${x - (s.length * 2.9 + 5)}" y="${y - 7}" width="${s.length * 5.8 + 10}" height="13" rx="6.5" fill="${T.card}" stroke="${col}" stroke-width="1"/><text x="${x}" y="${y + 3}" font-size="8.5" font-weight="600" text-anchor="middle" fill="${col}" ${font}>${esc(s)}</text></g>`;
    // per-device port state (lit LEDs, PoE)
    const portState = new Map(net.devices.map((d) => [d.id, new Map()]));
    for (const l of net.links) {
      if (l.media === 'wifi') continue;
      const a = byId.get(l.a), b = byId.get(l.b); if (!a || !b) continue;
      const sp = speeds.get(l.id).mbps, blocked = stp.blocked.has(l.id);
      if (l.pa) portState.get(a.id).set(l.pa, sp ? { mbps: sp, poe: !!spec(a).poe && !!spec(b).pd && b.powered !== 'adapter', blocked } : null);
      if (l.pb) portState.get(b.id).set(l.pb, sp ? { mbps: sp, poe: !!spec(b).poe && !!spec(a).pd && a.powered !== 'adapter', blocked } : null);
    }
    const devs = [], links = [], plugs = [], labels = [];
    cableNumbers(net);
    const tidy = this.looks.cables !== 'curved';
    let lane = 0;
    // links
    for (const l of net.links) {
      const a = byId.get(l.a), b = byId.get(l.b); if (!a || !b) continue;
      const on = sel.has(l.id), traced = tr?.links?.includes(l.id), blocked = stp.blocked.has(l.id);
      const wifi = l.media === 'wifi', sp = speeds.get(l.id);
      const hi = traced ? T.hot : on ? T.sel : null;
      if (real) {
        if (wifi) {
          const ap = spec(a).ap ? a : b, cl = ap === a ? b : a;
          const d = `M${ap.x} ${ap.y}L${cl.x} ${cl.y}`;
          links.push(`<g data-kind="link" data-id="${l.id}" data-a="${l.a}" data-b="${l.b}"><path d="${d}" stroke="transparent" stroke-width="12"/><path d="${d}" stroke="${hi || (bad.has(l.id) ? T.err : '#8f7ff5')}" stroke-width="${hi ? 3 : 2}" stroke-dasharray="1 6" stroke-linecap="round" fill="none" opacity="0.9"/>
            ${[10, 16, 22].map((r, i) => { const ang = Math.atan2(ap.y - cl.y, ap.x - cl.x) * 180 / Math.PI; return `<path d="M${r} ${-r * 0.6}A${r} ${r} 0 0 1 ${r} ${r * 0.6}" transform="translate(${cl.x} ${cl.y}) rotate(${ang})" stroke="#8f7ff5" stroke-width="1.6" fill="none" opacity="${0.9 - i * 0.25}"/>`; }).join('')}</g>`);
          if (live) links.push(pill((a.x + b.x) / 2, (a.y + b.y) / 2, `Wi-Fi ${fmtSpeed(sp.mbps)}`, '#7f6df2'));
          continue;
        }
        const [ax, ay, ad, ak] = this.linkEnd(a, l.pa), [bx, by, bd, bk] = this.linkEnd(b, l.pb);
        const da = ad || (by >= ay ? 1 : -1), db = bd || (ay >= by ? 1 : -1);
        const route = tidy ? orthoRoute([ax, ay], [bx, by], da, db, lane++) : null;
        const d = tidy ? roundedPath(route, 9) : cablePath([ax, ay], [bx, by], da, db);
        // numbered tags at both ends (like labelled patch leads); the port name shows while it is in focus
        const tag = cableTag(l), tw = tag.length * 5.4 + 8;
        const stag = (lane - 1) % 3, endTag = (x, y, dir, d0, p) => { const ty = y + dir * (28 + stag * 15), pn = p && devPorts(d0) ? portName(d0, p) : '', pl = pn ? (/^\d+$/.test(pn) ? `port ${pn}` : pn) : ''; return `<g class="el-ctag" pointer-events="none"><rect x="${x - tw / 2}" y="${ty - 6.5}" width="${tw}" height="13" rx="2.5" fill="#fbfbf7" stroke="#9aa3ad" stroke-width="0.8"/><text x="${x}" y="${ty + 3}" font-size="8.5" font-weight="700" text-anchor="middle" fill="#2a3038" ${font}>${esc(tag)}</text>${pl ? `<g class="el-cpn"><rect x="${x + tw / 2 + 2}" y="${ty - 6.5}" width="${pl.length * 5.3 + 10}" height="13" rx="2.5" fill="${T.sel}"/><text x="${x + tw / 2 + 7}" y="${ty + 3}" font-size="8.5" font-weight="600" fill="#fff" ${font}>${esc(pl)}</text></g>` : ''}</g>`; };
        links.push(`<g data-kind="link" data-id="${l.id}" data-a="${l.a}" data-b="${l.b}" class="${on || sel.has(l.a) || sel.has(l.b) ? 'on' : ''}"><path d="${d}" stroke="transparent" stroke-width="14" fill="none"/>${cableArt(d, l.media, { hi, blocked, bad: bad.has(l.id) || !sp.mbps, col: cableColour(l) })}${live ? endTag(ax, ay, da, a, l.pa) + endTag(bx, by, db, b, l.pb) : ''}</g>`);
        if (ak) plugs.push(plugArt(ax, ay, da, l.media, ak)); if (bk) plugs.push(plugArt(bx, by, db, l.media, bk));
        // speed tag half way along the lead
        let mx, my;
        if (tidy) [mx, my] = midPoint(route);
        else { const s1 = Math.max(26, Math.min(140, Math.hypot(bx - ax, by - ay) * 0.35)), sag = Math.min(60, Math.hypot(bx - ax, by - ay) * 0.12); mx = (ax + bx) / 2; my = (ay + 3 * (ay + da * s1 + sag) + 3 * (by + db * s1 + sag) + by) / 8; }
        if (live || blocked) links.push(pill(mx, my, blocked ? 'STP blocked' : sp.mbps ? `${fmtSpeed(sp.mbps)}${l.len ? ` · ${l.len} m` : ''}` : 'no link', blocked ? '#d9822b' : !sp.mbps ? T.err : sp.mbps >= 1000 ? T.ok : '#c98a0c'));
        continue;
      }
      // diagram look
      const fibre = MEDIA[l.media]?.kind === 'fibre';
      const col = hi || (bad.has(l.id) || !sp.mbps ? T.err : fibre ? '#18a5b4' : VLAN_COL[(+l.vlan || 1) % VLAN_COL.length] || T.link);
      links.push(`<g data-kind="link" data-id="${l.id}" data-a="${l.a}" data-b="${l.b}"><line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="transparent" stroke-width="12"/>
        <line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${col}" stroke-width="${hi ? 3.5 : sp.mbps >= 10000 ? 3.4 : 2.2}" ${wifi ? 'stroke-dasharray="3 5" stroke-linecap="round"' : blocked ? 'stroke-dasharray="8 5"' : ''}/></g>`);
      const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      const off = Math.min(L / 2 - 6, 62);
      if (!wifi) for (const [d, port, sg] of [[a, l.pa, 1], [b, l.pb, -1]]) {
        if (!port || devPorts(d) <= 2) continue;
        const px = d.x + ux * off * sg, py = d.y + uy * off * sg, nm = portName(d, port), wd = Math.max(18, nm.length * 6 + 6);
        links.push(`<g pointer-events="none"><rect x="${px - wd / 2}" y="${py - 7}" width="${wd}" height="14" rx="3" fill="${T.card}" stroke="${col}" stroke-width="1"/><text x="${px}" y="${py + 3.5}" font-size="9" text-anchor="middle" fill="${T.fg2}" ${font}>${esc(nm)}</text></g>`);
      }
      if (live || l.len) links.push(`<text x="${(a.x + b.x) / 2 - uy * 11}" y="${(a.y + b.y) / 2 + ux * 11 + 3}" font-size="9.5" text-anchor="middle" fill="${blocked ? '#d9822b' : T.fg2}" pointer-events="none" ${font}>${esc(blocked ? 'STP blocked' : [sp.mbps ? fmtSpeed(sp.mbps) + 'b/s' : 'no link', l.len ? `${l.len} m` : ''].filter(Boolean).join(' · '))}</text>`);
    }
    if (this.conn?.a && this.conn.to) { const a = byId.get(this.conn.a); if (a) links.push(`<line x1="${a.x}" y1="${a.y}" x2="${this.conn.to[0]}" y2="${this.conn.to[1]}" stroke="${T.sel}" stroke-width="2" stroke-dasharray="5 4" pointer-events="none"/>`); }
    // UPS power cords (dashed amber)
    const cords = [];
    for (const d of net.devices) {
      const u = d.ups && byId.get(d.ups); if (!u) continue;
      cords.push(`<path d="M${u.x} ${u.y}L${d.x} ${d.y}" stroke="#e0a526" stroke-width="1.6" stroke-dasharray="2 4" fill="none" opacity="0.75" pointer-events="none"/>`);
    }
    // devices
    for (const d of net.devices) {
      const t = spec(d), on = sel.has(d.id), traced = tr?.devs?.includes(d.id);
      const osk = isComputer(d) ? osOf(d) : null, nw = isComputer(d) ? labApps(d).length : 0;
      const sub2 = isComputer(d) ? (!isOn(d) ? 'powered off' : osk ? `${OSES[osk].label.replace(/ (CE|VE|SCALE|Server|Pro|OS Lite)\b.*$/, '').replace(/ \d.*$/, '')}${nw ? ` · ${nw} running` : ''}` : 'no OS') : '';
      const box = this.devBox(d);
      const ports = devPorts(d), used = portsUsed(net, d);
      const stroke = traced ? T.hot : on ? T.sel : bad.has(d.id) ? T.err : null;
      const sub = t.wan ? `${d.isp ?? t.isp} Mb/s plan` : d.ip ? `${d.ip}/${d.prefix || 24}` : ports > 2 ? `${used}/${ports} ports` : t.label;
      const handle = live ? `<circle data-kind="handle" data-id="${d.id}" cx="${d.x + box.w / 2 + (real ? 6 : 0)}" cy="${d.y}" r="5.5" fill="${T.sel}" stroke="${T.card}" stroke-width="2" style="cursor:crosshair" class="el-handle"/>` : '';
      if (real) {
        devs.push(`<g data-kind="dev" data-id="${d.id}" ${live ? 'style="cursor:move"' : ''}>
          <rect x="${d.x - box.w / 2 - 12}" y="${d.y - box.h / 2 - 6 - box.top}" width="${box.w + 24}" height="${box.h + 34 + box.top}" fill="${on || traced ? (stroke + '18') : 'transparent'}" rx="8" ${stroke ? `stroke="${stroke}" stroke-width="1.6" stroke-dasharray="${on || traced ? '0' : '4 3'}"` : ''}/>
          <g transform="translate(${d.x} ${d.y})" filter="url(#shadow)">${devArt(d, { ports: portState.get(d.id) })}</g>${handle}</g>`);
        // labels go on top of the patch leads, with a halo so they stay readable
        labels.push(`<g pointer-events="none" stroke="${T.bg}" stroke-width="3.5" stroke-linejoin="round" paint-order="stroke"><text x="${d.x}" y="${d.y + box.h / 2 + 14}" font-size="11" font-weight="600" text-anchor="middle" fill="${T.fg}" ${font}>${esc(d.name)}</text>
          <text x="${d.x}" y="${d.y + box.h / 2 + 25}" font-size="9" text-anchor="middle" fill="${T.fg2}" ${font}>${esc(sub)}${+d.vlan > 1 ? ` · VLAN ${+d.vlan}` : ''}</text>${sub2 ? `<text x="${d.x}" y="${d.y + box.h / 2 + 36}" font-size="9" font-weight="600" text-anchor="middle" fill="${osk && isOn(d) ? '#2e8bd8' : T.warn}" ${font}>${esc(sub2)}</text>` : ''}</g>`);
        continue;
      }
      const x = d.x - DEV_W / 2, y = d.y - DEV_H / 2;
      devs.push(`<g data-kind="dev" data-id="${d.id}" ${live ? 'style="cursor:move"' : ''}>
        <rect x="${x}" y="${y}" width="${DEV_W}" height="${DEV_H}" rx="10" fill="${T.card}" stroke="${stroke || T.cardLine}" stroke-width="${on || traced ? 2.4 : 1.2}" filter="url(#shadow)"/>
        <rect x="${d.x - 17}" y="${y + 8}" width="34" height="34" rx="8" fill="${t.color}"/>
        <g transform="translate(${d.x - 12} ${y + 13})" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${G[t.glyph]}"/></g>
        <text x="${d.x}" y="${y + 55}" font-size="11" font-weight="600" text-anchor="middle" fill="${T.fg}" ${font}>${esc(d.name)}</text>
        <text x="${d.x}" y="${y + 68}" font-size="9.5" text-anchor="middle" fill="${T.fg2}" ${font}>${esc(sub)}</text>
        ${ports > 2 && d.ip ? `<text x="${x + DEV_W - 6}" y="${y + 14}" font-size="8.5" text-anchor="end" fill="${T.fg2}" ${font}>${used}/${ports}</text>` : ''}
        ${+d.vlan > 1 ? `<rect x="${x + 5}" y="${y + 5}" width="22" height="12" rx="3" fill="${VLAN_COL[+d.vlan % VLAN_COL.length]}"/><text x="${x + 16}" y="${y + 14}" font-size="8" text-anchor="middle" fill="#fff" ${font}>V${+d.vlan}</text>` : ''}
        ${sub2 ? `<text x="${d.x}" y="${y + DEV_H + 12}" font-size="9" font-weight="600" text-anchor="middle" fill="${osk && isOn(d) ? '#2e8bd8' : T.warn}" ${font}>${esc(sub2)}</text>` : ''}
        ${handle}</g>`);
    }
    if (live && this.place && this.mouse) {
      const t = NET_TYPES[this.place.type], [px, py] = this.snap(this.mouse);
      if (real) out.push(`<g opacity="0.6" pointer-events="none" transform="translate(${px} ${py})">${devArt({ type: this.place.type, id: 'ghost' })}</g>`);
      else out.push(`<g opacity="0.55" pointer-events="none"><rect x="${px - DEV_W / 2}" y="${py - DEV_H / 2}" width="${DEV_W}" height="${DEV_H}" rx="10" fill="${T.card}" stroke="${T.sel}" stroke-dasharray="4 3"/><rect x="${px - 17}" y="${py - DEV_H / 2 + 8}" width="34" height="34" rx="8" fill="${t.color}"/></g>`);
    }
    // real look: hardware under the leads, plugs on top; diagram: lines under the tiles
    return (real ? [...cords, ...devs, ...links, ...plugs, ...labels] : [...cords, ...links, ...devs]).join('') + out.join('');
  }

  // part symbol in its own coordinates (rotated by the caller's transform)
  symbol(p, { col, lib, r, T }) {
    const s = `stroke="${col}" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"`;
    const lead = (a, b) => `<path d="M${a} 0H${b}" ${s}/>`;
    const ur = -((p.rot || 0) * 90), cy0 = (y, size) => y - size * 0.35; // keep letters upright inside rotated symbols
    const txt = (x, y, t, size = 10, anchor = 'middle', fill = col) => `<text ${ur ? `transform="rotate(${ur} ${x} ${cy0(y, size)})"` : ''} x="${x}" y="${y}" font-size="${size}" text-anchor="${anchor}" fill="${fill}" stroke="none" font-family="Segoe UI, sans-serif">${esc(t)}</text>`;
    const I = r?.i ?? 0;
    switch (p.type) {
      case 'resistor': return `${lead(-30, -18)}<path d="M-18 0l3-7 6 14 6-14 6 14 6-14 6 14 3-7" ${s}/>${lead(18, 30)}`;
      case 'pot': return `${lead(-30, -18)}<path d="M-18 0l3-7 6 14 6-14 6 14 6-14 6 14 3-7" ${s}/>${lead(18, 30)}<path d="M0 -30V-12 M-4 -17l4 5 4-5" ${s}/>`;
      case 'capacitor': return `${lead(-30, -4)}<path d="M-4 -12V12 M4 -12V12" ${s} stroke-width="2.6"/>${lead(4, 30)}`;
      case 'ecap': return `${lead(-30, -4)}<path d="M-4 -12V12" ${s} stroke-width="2.6"/><path d="M8 -12q-6 12 0 24" ${s} stroke-width="2.4"/>${lead(5, 30)}${txt(-12, -8, '+', 10)}`;
      case 'zener': return `${lead(-30, -8)}<path d="M-8 -9V9L8 0Z" ${s} fill="${col}"/><path d="M4 -12L8 -9V9L12 12" ${s}/>${lead(8, 30)}`;
      case 'nmos': return `${lead(-30, -10)}<circle cx="2" cy="0" r="18" ${s} stroke-width="1.5"/><path d="M-10 -10V10 M-5 -12V-6 M-5 -3V3 M-5 6V12 M-5 -9H10V-30 M-5 9H10V30 M-5 0H10V9" ${s}/><path d="M-5 0l6 -3v6z" fill="${col}" stroke="none"/>`;
      case 'timer': {
        let m = `<rect x="-34" y="-44" width="68" height="88" rx="3" ${s} fill="${lib ? 'none' : (T?.card || 'none')}"/>${lib ? '' : txt(0, -30, '555', 11)}`;
        for (const [x, y, nm] of partPins(p)) { m += `<path d="M${x} ${y}H${x < 0 ? -34 : 34}" ${s}/>`; if (!lib) m += txt(x < 0 ? -30 : 30, y + 3.5, nm, 7, x < 0 ? 'start' : 'end'); }
        return m;
      }
      case 'relay': {
        const on = r?.on && !lib;
        return `<path d="M-40 -20H-24V-12 M-40 20H-24V12" ${s}/><rect x="-30" y="-12" width="12" height="24" ${s}/><path d="M-30 8L-18 -8" ${s} stroke-width="1.2"/>
          <path d="M-18 0H-2" ${s} stroke-dasharray="2 3"/><path d="M40 20H20V12 M40 -20H26 M40 0H26" ${s}/><path d="M20 12L${on ? '26 -18' : '26 2'}" ${s}/><circle cx="26" cy="-20" r="1.8" fill="${col}"/><circle cx="26" cy="0" r="1.8" fill="${col}"/>`;
      }
      case 'scope': return `${lead(-30, -12)}<path d="M-12 -6h18l6 6 -6 6h-18z" ${s}/><path d="M-8 2l3 -5 3 5 3 -5" ${s} stroke-width="1.2"/>`;
      case 'inductor': return `${lead(-30, -20)}<path d="M-20 0a5 5 0 0110 0a5 5 0 0110 0a5 5 0 0110 0a5 5 0 0110 0" ${s}/>${lead(20, 30)}`;
      case 'diode': return `${lead(-30, -8)}<path d="M-8 -9V9L8 0Z" ${s} fill="${col}"/><path d="M8 -9V9" ${s}/>${lead(8, 30)}`;
      case 'led': {
        const [c] = LED_COL[p.value] || LED_COL.red;
        const lit = r && !lib ? Math.max(0, Math.min(1, I / 0.015)) : 0;
        const burnt = r && I > 0.03;
        return `${lit > 0.02 ? `<circle r="${12 + lit * 6}" fill="${c}" opacity="${0.2 + lit * 0.45}"/><circle r="${10}" fill="url(#glow)" opacity="${lit}"/>` : ''}
          ${lead(-30, -8)}<path d="M-8 -9V9L8 0Z" ${s} fill="${lit > 0.02 ? c : lib ? 'none' : (T?.bg || 'none')}"/><path d="M8 -9V9" ${s}/>${lead(8, 30)}
          <path d="M1 -12l6 -7 M5 -19h2v2 M6 -9l6 -7 M10 -16h2v2" ${s} stroke-width="1.4"/>${burnt ? txt(0, 26, '✕ burnt', 9, 'middle', '#d93a37') : ''}`;
      }
      case 'pnp': return `${lead(-30, -6)}<circle cx="2" cy="0" r="17" ${s} stroke-width="1.5"/><path d="M-6 -11V11 M-6 -5L10 -15V-30 M-6 5L10 15V30" ${s}/><path d="M-6 -5l7 -1 -3 5z" fill="${col}" stroke="none"/>`;
      case 'pmos': return `${lead(-30, -10)}<circle cx="2" cy="0" r="18" ${s} stroke-width="1.5"/><path d="M-10 -10V10 M-5 -12V-6 M-5 -3V3 M-5 6V12 M-5 -9H10V-30 M-5 9H10V30 M-5 0H10V-9" ${s}/><path d="M4 0l-6 -3v6z" fill="${col}" stroke="none"/>`;
      case 'bridge': return `<path d="M-30 0H-14 M30 0H14 M0 -30V-14 M0 30V14" ${s}/><path d="M0 -14L14 0 0 14 -14 0Z" ${s} stroke-width="1.5"/>
          ${[[-7, -7, 45], [7, -7, 135], [-7, 7, -45], [7, 7, -135]].map(([x, y, a]) => `<g transform="translate(${x} ${y}) rotate(${a})"><path d="M-3 -3.5V3.5L3 0Z" fill="${col}" stroke="none"/><path d="M3 -3.5V3.5" ${s} stroke-width="1.4"/></g>`).join('')}${lib ? '' : txt(8, -18, '+', 10) + txt(8, 26, '−', 10)}`;
      case 'reg': return `<path d="M-30 0H-20 M30 0H20 M0 30V14" ${s}/><rect x="-20" y="-14" width="40" height="28" rx="2" ${s} fill="${lib ? 'none' : (T?.card || 'none')}"/>${lib ? '' : txt(0, -1, p.value.replace(/^LM/, ''), 8) + txt(-12, 10, 'in', 6.5, 'middle') + txt(12, 10, 'out', 6.5, 'middle')}`;
      case 'opamp': return `<path d="M-30 -10H-16 M-30 10H-16 M30 0H18 M0 -30V-9 M0 30V9" ${s}/><path d="M-16 -20V20L18 0Z" ${s} fill="${lib ? 'none' : (T?.card || 'none')}"/>${txt(-11, -6.5, '−', 10)}${txt(-11, 13.5, '+', 10)}`;
      case 'ldr': return `${lead(-30, -14)}<circle r="15" ${s} stroke-width="1.4"/><rect x="-11" y="-5" width="22" height="10" ${s}/>${lead(14, 30)}<path d="M-14 -26l7 7 M-11 -19h4v-4 M-4 -28l7 7 M-1 -21h4v-4" ${s} stroke-width="1.4"/>`;
      case 'ntc': return `${lead(-30, -12)}<rect x="-12" y="-6" width="24" height="12" ${s}/>${lead(12, 30)}<path d="M-14 12L14 -12H20" ${s} stroke-width="1.4"/>${lib ? '' : txt(-14, 20, '−t°', 8, 'middle')}`;
      case 'fuse': { const bl = r?.blown && !lib; return `${lead(-30, -12)}<rect x="-12" y="-5" width="24" height="10" rx="2" ${s}/>${lead(12, 30)}${bl ? `<path d="M-12 0H-3 M3 0H12 M-3 0l2 -3 M3 0l-2 3" ${s} stroke="#d93a37"/>${txt(0, 20, '✕ blown', 9, 'middle', '#d93a37')}` : `<path d="M-12 0H12" ${s} stroke-width="1.2"/>`}`; }
      case 'siggen': return `<path d="M0 -30V-14 M0 14V30" ${s}/><circle r="14" ${s}/><path d="${p.wave === 'square' ? 'M-8 4V-4H0V4H8V-4' : p.wave === 'triangle' ? 'M-9 3L-4.5 -4 0 3 4.5 -4 9 3' : 'M-9 0C-6 -9 -3 -9 0 0S6 9 9 0'}" ${s} stroke-width="1.5"/>${txt(-9, -17, '+', 10)}`;
      case 'spdt': { const b = !!p.on; return `${lead(-30, -12)}<circle cx="-12" r="2.5" ${s}/><circle cx="12" cy="-10" r="2.5" ${s}/><circle cx="12" cy="10" r="2.5" ${s}/><path d="M12 -10H30 M12 10H30" ${s}/><path d="${b ? 'M-10 1L11 9' : 'M-10 -1L11 -9'}" ${s}/>${lib ? '' : txt(20, -14, 'A', 7) + txt(20, 20, 'B', 7)}`; }
      case 'npn': return `${lead(-30, -6)}<circle cx="2" cy="0" r="17" ${s} stroke-width="1.5"/><path d="M-6 -11V11 M-6 -5L10 -15V-30 M-6 5L10 15V30" ${s}/><path d="M10 15l-7 -1 3 -5z" fill="${col}" stroke="none"/>`;
      case 'battery': return `<path d="M0 -30V-5 M0 5V30 M-14 -5H14 M-7 5H7" ${s}/><path d="M-7 5H7" ${s} stroke-width="4"/>${txt(-14, -12, '+', 12)}`;
      case 'vcc': return `<path d="M0 10V-6 M-10 -6H10" ${s}/>${lib ? '' : txt(0, -11, `${p.value} V`, 10)}`;
      case 'ground': return `<path d="M0 0V8 M-12 8H12 M-7 13H7 M-2 18H2" ${s}/>`;
      case 'switch': return `${lead(-30, -12)}<circle cx="-12" r="2.5" ${s}/><circle cx="12" r="2.5" ${s}/>${lead(12, 30)}<path d="${p.on ? 'M-10 -1L11 -2' : 'M-10 -1L10 -14'}" ${s}/>`;
      case 'button': { const dn = this.pressed?.has(p.id) && !lib; return `${lead(-30, -12)}<circle cx="-12" r="2.5" ${s}/><circle cx="12" r="2.5" ${s}/>${lead(12, 30)}<path d="M-13 ${dn ? -3 : -9}H13 M0 ${dn ? -3 : -9}V${dn ? -14 : -20} M-5 ${dn ? -14 : -20}H5" ${s}/>`; }
      case 'lamp': {
        const lit = r && !lib ? r.glow || 0 : 0;
        return `${lit > 0.02 ? `<circle r="${14 + lit * 14}" fill="#ffd34d" opacity="${0.2 + lit * 0.6}"/>` : ''}${lead(-30, -12)}<circle r="12" ${s} ${lit > 0.02 ? 'fill="#fff4c2"' : ''}/><path d="M-8.5 -8.5L8.5 8.5 M-8.5 8.5L8.5 -8.5" ${s}/>${lead(12, 30)}`;
      }
      case 'motor': {
        const rpm = r && !lib ? r.rpm || 0 : 0, spin = Math.abs(rpm) > 30;
        return `${lead(-30, -13)}<circle r="13" ${s}/>${txt(0, 4.5, 'M', 13)}${lead(13, 30)}${spin ? `<g transform="rotate(${(r.ang || 0).toFixed(1)})"><path d="M0 -18a18 18 0 0 1 16 9" ${s} stroke-width="1.5"/><path d="M16 -9l-1-5 M16 -9l-5 0" ${s} stroke-width="1.5"/></g>` : ''}`;
      }
      case 'buzzer': { const on = r && !lib && Math.abs(I) > 0.005; return `${lead(-30, -10)}<path d="M-10 -10H10V10H-10Z" ${s}/><path d="M-6 -10a6 6 0 0 1 12 0" ${s}/>${lead(10, 30)}${on ? `<path d="M14 -14q4 4 0 8 M18 -18q7 8 0 16" ${s} stroke-width="1.4"><animate attributeName="opacity" values="1;0.2;1" dur="0.3s" repeatCount="indefinite"/></path>` : ''}`; }
      case 'voltmeter': case 'ammeter': {
        const V = p.type === 'voltmeter';
        return `${lead(-30, -14)}<circle r="14" ${s}/>${txt(0, 5, V ? 'V' : 'A', 14)}${lead(14, 30)}${txt(-22, -6, '+', 10)}`;
      }
      case 'ic': case 'header': {
        const pins = partPins(p), hw = p.type === 'ic' ? 30 : 0;
        const ys = pins.map((q) => q[1]), y0 = Math.min(...ys) - 15, y1 = Math.max(...ys) + 15;
        let m = p.type === 'ic' ? `<rect x="-30" y="${y0}" width="60" height="${y1 - y0}" rx="3" ${s} fill="${lib ? 'none' : col === 'currentColor' ? 'none' : (T?.card || 'none')}"/>` : `<rect x="-10" y="${y0 + 5}" width="14" height="${y1 - y0 - 10}" rx="2" ${s}/>`;
        for (const [x, y, nm] of pins) {
          m += `<path d="M${x} ${y}H${x < 0 ? -hw || -10 : hw}" ${s}/>`;
          if (p.type === 'ic' && !lib) m += txt(x < 0 ? -26 : 26, y + 3.5, nm, 8, x < 0 ? 'start' : 'end');
          else if (p.type === 'header') m += `<circle cx="-3" cy="${y}" r="2.5" fill="${col}" stroke="none"/>`;
        }
        return m;
      }
      default: return `<circle r="10" ${s}/>`;
    }
  }

  circMarkup({ T, sel, live }) {
    const c = this.circ, out = [];
    const sim = live && this.sim ? this.simResult() : null;
    const { deg, nodeOf } = netlist(c);
    let vmax = 0; if (sim?.ok) for (const x of sim.V.values()) vmax = Math.max(vmax, Math.abs(x));
    const vcol = (q) => { if (!sim?.ok || vmax < 1e-6) return T.wire; const vv = sim.V.get(nodeOf(q)) ?? 0; const t = Math.max(0, Math.min(1, vv / vmax)); return `hsl(${Math.round(220 - 220 * t)} 75% ${document.documentElement.dataset.theme === 'dark' ? 62 : 45}%)`; };
    const bad = new Set((sim?.warnings || []).filter((w) => w.level === 'err').flatMap((w) => w.ids));
    const real = this.real;
    // realistic look: jumper wire colour per net (+ supply red, 0 V black, others from a wire kit)
    const netKind = new Map();
    if (real) {
      for (const p of c.parts) {
        const pp = pinPos(p);
        if (p.type === 'vcc' || p.type === 'battery') netKind.set(nodeOf(pp[0]), 'pos');
        if (p.type === 'ground' || (p.type === 'battery' && !c.parts.some((g) => g.type === 'ground'))) netKind.set(nodeOf(p.type === 'ground' ? pp[0] : pp[1]), 'gnd');
      }
      for (const p of c.parts) if (p.type === 'ground') netKind.set(nodeOf(pinPos(p)[0]), 'gnd');
    }
    const kitIdx = new Map();
    const wireCol = (q) => { const n = nodeOf(q), k = netKind.get(n); if (k) return netColour(k); if (!kitIdx.has(n)) kitIdx.set(n, kitIdx.size); return netColour('sig', kitIdx.get(n)); };
    // wires
    for (const w of c.wires) {
      const on = sel.has(w.id), d = 'M' + w.pts.map((q) => q.join(' ')).join('L');
      if (real) {
        const wc = wireCol(w.pts[0]);
        out.push(`<g data-kind="wire" data-id="${w.id}"><path d="${d}" stroke="transparent" stroke-width="12" fill="none"/><path d="${d}" stroke="${on ? T.sel : '#000'}" stroke-opacity="${on ? 1 : 0.35}" stroke-width="${on ? 6.5 : 5.2}" fill="none" stroke-linejoin="round" stroke-linecap="round"/>
          <path d="${d}" stroke="${wc}" stroke-width="3.8" fill="none" stroke-linejoin="round" stroke-linecap="round"/><path d="${d}" stroke="#fff" stroke-opacity="0.35" stroke-width="1" fill="none" stroke-linejoin="round" transform="translate(-0.7 -0.9)"/></g>`);
      } else out.push(`<g data-kind="wire" data-id="${w.id}"><path d="${d}" stroke="transparent" stroke-width="10" fill="none"/><path d="${d}" stroke="${on ? T.sel : vcol(w.pts[0])}" stroke-width="${on ? 3 : 2}" fill="none" stroke-linejoin="round" stroke-linecap="round"/></g>`);
    }
    // junction dots (solder blobs in the realistic look)
    for (const [k, n] of deg) if (n >= 3) { const [x, y] = k.split(',').map(Number); out.push(real ? `<circle cx="${x}" cy="${y}" r="3.6" fill="#c9ced4" stroke="#7d858e" stroke-width="0.8" pointer-events="none"/>` : `<circle cx="${x}" cy="${y}" r="3.4" fill="${vcol([x, y])}" pointer-events="none"/>`); }
    // parts
    for (const p of c.parts) {
      const on = sel.has(p.id), r = sim?.ok ? sim.parts.get(p.id) : null;
      const col = on ? T.sel : bad.has(p.id) ? T.err : T.sym;
      const def = PARTS[p.type];
      const rot = (p.rot || 0) * 90;
      const pins = pinPos(p);
      const pp = partPins(p);
      const ys = pp.map((q) => rotP(q, p.rot || 0)[1]), xs = pp.map((q) => rotP(q, p.rot || 0)[0]);
      const vertical = (p.rot || 0) % 2 === 1;
      const flat = !vertical && !['npn', 'nmos', 'pnp', 'pmos', 'siggen', 'opamp', 'bridge', 'battery', 'vcc', 'ground', 'ic', 'header', 'timer', 'relay', 'scope'].includes(p.type);
      // label placement: above for horizontal parts, to the right for vertical ones
      const boxed = p.type === 'ic' || p.type === 'timer' || p.type === 'relay';
      const lx = flat ? p.x : p.x + (boxed ? 0 : Math.max(...xs, 0) + 18), ly = flat ? p.y - (real ? 24 : 20) : boxed ? p.y + Math.min(...ys) - (p.type === 'ic' ? 22 : 34) : p.y - 4;
      const anchor = flat || boxed ? 'middle' : 'start';
      const t = (x, y, s, size, fill, w = 400) => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" text-anchor="${anchor}" fill="${fill}" font-family="Segoe UI, sans-serif" pointer-events="none">${esc(s)}</text>`;
      out.push(`<g data-kind="part" data-id="${p.id}" ${live ? 'style="cursor:move"' : ''}>`);
      // hit area
      const hb = [Math.min(...xs, 0) - 8, Math.min(...ys, 0) - 14, Math.max(...xs, 0) + 8, Math.max(...ys, 0) + 14];
      out.push(`<rect x="${p.x + hb[0]}" y="${p.y + hb[1]}" width="${hb[2] - hb[0]}" height="${hb[3] - hb[1]}" fill="${on ? T.sel + '14' : 'transparent'}" rx="4"/>`);
      out.push(`<g transform="translate(${p.x} ${p.y}) rotate(${rot})">${real ? partArt(p, { r: live ? r : null, T, pressed: this.pressed?.has(p.id) }) : this.symbol(p, { col, r: live ? r : null, T })}</g>`);
      if (real && (on || bad.has(p.id))) out.push(`<rect x="${p.x + hb[0] - 3}" y="${p.y + hb[1] - 3}" width="${hb[2] - hb[0] + 6}" height="${hb[3] - hb[1] + 6}" rx="6" fill="none" stroke="${on ? T.sel : T.err}" stroke-width="1.6" stroke-dasharray="${on ? '0' : '4 3'}" pointer-events="none"/>`);
      if (p.type === 'scope') out.push(scopeScreen(p.x - 20, p.y - 124, sim?.hist?.get(p.id), Math.max(0.001, +p.span || 2), { T }));
      if (!def.noName) {
        const val = p.type === 'led' ? `${p.value} LED` : p.type === 'switch' ? (p.on ? 'closed' : 'open') : p.type === 'spdt' ? `to ${p.on ? 'B' : 'A'}` : p.type === 'ldr' ? `${p.value}Ω · ${fmtLux(p.lux ?? 100)}` : p.type === 'ntc' ? `${p.value}Ω · ${p.temp ?? 25} °C` : p.type === 'siggen' ? `${WAVES[p.wave] || 'Sine'} ${fmtSI(+p.freq || 0, 'Hz')} ±${p.amp ?? 5} V` : p.type === 'battery' ? (BATTERIES[p.cell]?.label || `${p.value} V`) : p.type === 'resistor' && (+p.watts || 0.25) !== 0.25 ? `${p.value} Ω ${p.watts} W` : p.type === 'ecap' || p.type === 'capacitor' ? `${p.value}F ${p.vmax || PARTS[p.type].extra.vmax} V` : def.unit && p.value !== '' ? `${p.value}${/[a-zA-Zµ]$/.test(p.value) && def.unit !== 'V' ? '' : ' '}${def.unit}` : p.value;
        out.push(t(lx, ly + (flat ? 0 : -6), p.name, 10.5, T.fg, 600));
        if (p.type !== 'vcc' && p.type !== 'scope' && !boxed) out.push(t(lx, ly + (flat ? (real ? 46 : 40) : 7), val, 9.5, T.fg2));
      }
      // live readings
      if (r && live) {
        let s = null;
        if (p.type === 'voltmeter') s = fmtSI(r.v, 'V');
        else if (p.type === 'ammeter') s = fmtSI(r.i, 'A');
        else if (['resistor', 'led', 'lamp', 'diode', 'zener', 'buzzer', 'battery', 'inductor', 'pot'].includes(p.type)) s = Math.abs(r.i) < 1e-6 ? '0 A' : fmtSI(Math.abs(r.i), 'A');
        else if (p.type === 'motor') s = `${fmtSI(Math.abs(r.i), 'A')} · ${Math.round(Math.abs(r.rpm))} rpm`;
        else if (p.type === 'capacitor' || p.type === 'ecap') s = fmtSI(r.v, 'V');
        else if (p.type === 'npn') s = r.i < 1e-6 ? 'off' : `Ic ${fmtSI(r.i, 'A')}${r.sat ? ' · sat' : ''}`;
        else if (p.type === 'nmos' || p.type === 'pmos') s = r.i < 1e-5 ? 'off' : `Id ${fmtSI(r.i, 'A')}`;
        else if (p.type === 'pnp') s = r.i < 1e-6 ? 'off' : `Ic ${fmtSI(r.i, 'A')}${r.sat ? ' · sat' : ''}`;
        else if (['ldr', 'ntc', 'fuse', 'spdt'].includes(p.type)) s = r.blown ? 'blown · click to replace' : Math.abs(r.i) < 1e-6 ? '0 A' : fmtSI(Math.abs(r.i), 'A');
        else if (p.type === 'reg' || p.type === 'opamp' || p.type === 'bridge' || p.type === 'siggen') s = `${fmtSI(Math.abs(r.v) < 1e-6 ? 0 : r.v, 'V')}${r.sat ? ` · ${r.sat}` : r.mode && r.mode !== 'reg' ? ` · ${{ drop: 'dropout', lim: 'overload', off: 'off' }[r.mode]}` : ''}`;
        if (s) {
          const meter = (p.type === 'voltmeter' || p.type === 'ammeter') && !real;
          const mx = flat ? p.x : lx, my = flat ? p.y + (meter ? -32 : 28) : ly + 20;
          if (meter) out.push(`<rect x="${mx - (anchor === 'middle' ? 30 : 2)}" y="${my - 11}" width="60" height="15" rx="3" fill="#101418"/><text x="${mx + (anchor === 'middle' ? 0 : 28)}" y="${my}" font-size="10" text-anchor="middle" fill="#7dff9a" font-family="Consolas, monospace" pointer-events="none">${esc(s)}</text>`);
          else out.push(`<text x="${mx}" y="${my + (flat ? 14 : 0)}" font-size="9" text-anchor="${anchor}" fill="${T.ok}" font-family="Segoe UI, sans-serif" pointer-events="none">${esc(s)}</text>`);
        }
      }
      // pins: red when unconnected
      if (live) pins.forEach((q, i) => {
        const open = (deg.get(key(...q)) || 0) < 2 && p.type !== 'ground';
        out.push(`<circle data-kind="pin" data-id="${p.id}" data-pin="${i}" cx="${q[0]}" cy="${q[1]}" r="${open ? 3.2 : 2.2}" fill="${open ? T.pin : 'transparent'}" stroke="none" style="cursor:crosshair"/>`);
      });
      out.push('</g>');
    }
    // wire being drawn
    if (live && this.wire) {
      const pts = [...this.wire.pts, ...this.wireTail(this.wire.pts[this.wire.pts.length - 1], this.wire.to)];
      out.push(`<path d="M${pts.map((q) => q.join(' ')).join('L')}" stroke="${T.sel}" stroke-width="2" fill="none" stroke-dasharray="5 3" pointer-events="none"/>`);
    }
    if (live && this.place && this.mouse) {
      const [px, py] = this.snap(this.mouse);
      const ghost = { type: this.place.type, x: 0, y: 0, rot: 0, value: PARTS[this.place.type].value, ...(PARTS[this.place.type].extra || {}) };
      out.push(`<g opacity="0.6" pointer-events="none" transform="translate(${px} ${py}) rotate(${(this.place.rot || 0) * 90})">${real ? partArt(ghost, { lib: true, T }) : this.symbol(ghost, { col: T.sel, lib: true })}</g>`);
    }
    if (live && this.hoverPt) out.push(`<circle cx="${this.hoverPt[0]}" cy="${this.hoverPt[1]}" r="6" fill="none" stroke="${T.hot}" stroke-width="2" pointer-events="none"/>`);
    return out.join('');
  }
  // ------------------------------------------------------------ live simulation
  syncSim() {
    const sig = JSON.stringify(this.circ);
    if (!this.live || sig !== this._sig) { const old = this.live; this.live = new LiveSim(this.circ); if (old) this.live.adopt(old.st); this._sig = sig; this._simCache = null; }
  }
  replaceFuse(id) {
    if (!this.live) return;
    this.live.st.fuse.delete(id); this.live.st.fheat.delete(id); this.live.st.x = null; this._simCache = null;
    this.app.toast?.('Fuse replaced — if the fault is still there it will blow again');
    this.render(); this.renderProps();
  }
  simResult() {
    this.syncSim();
    if (!this._simCache) { this.live._stale = true; this._simCache = this.live.run(0, this.pressed); }
    this.ensureLoop();
    return this._simCache;
  }
  ensureLoop() {
    if (this._raf || !this.active || this.tab !== 'circuit' || !this.sim || !this.live?.dynamic) return;
    this._last = performance.now();
    this._raf = requestAnimationFrame(() => this.tick());
  }
  tick() {
    // this._raf stays set while ticking so render() → simResult() → ensureLoop() cannot start a second loop
    if (!this.active || this.tab !== 'circuit' || !this.sim) { this._raf = null; return; }
    this.syncSim();
    if (!this.live.dynamic) { this._raf = null; this.render(); return; }
    const now = performance.now(), dt = Math.min(0.05, (now - this._last) / 1000); this._last = now;
    if (dt > 0) this._simCache = this.live.run(dt * this.speed, this.pressed);
    if (!this.drag || this.drag.kind === 'button') { this.render(); this.updateLiveProps(); }
    this._raf = requestAnimationFrame(() => this.tick());
  }
  updateLiveProps() {
    const L = this._liveTable; if (!L || !L.el.isConnected) return;
    const now = performance.now(); if (now - (L.at || 0) < 200) return; L.at = now;
    const p = this.circ.parts.find((x) => x.id === L.id), r = this._simCache?.ok ? this._simCache.parts.get(L.id) : null;
    if (!p || !r) return;
    L.el.innerHTML = '';
    for (const [a, b] of this.simRows(p, r)) L.el.append(el('tr', {}, el('td', { text: a }), el('td', { text: b })));
  }
  simRows(p, r) {
    const rows = [];
    const t = this._simCache?.t;
    if (this.live?.dynamic && t != null) rows.push(['Time', `${t.toFixed(t < 10 ? 3 : 1)} s`]);
    switch (p.type) {
      case 'npn': rows.push(['Collector current', fmtSI(r.i, 'A')], ['Base current', fmtSI(r.ib, 'A')], ['V BE', fmtSI(r.vbe, 'V')], ['V CE', fmtSI(r.v, 'V')], ['Dissipation', fmtSI(Math.abs(r.p), 'W')], ['State', r.sat ? 'saturated (switched on)' : r.i > 1e-5 ? 'active (amplifying)' : 'off']); break;
      case 'nmos': rows.push(['Drain current', fmtSI(r.i, 'A')], ['V GS', fmtSI(r.vgs, 'V')], ['V DS', fmtSI(r.v, 'V')], ['Dissipation', fmtSI(Math.abs(r.p), 'W')], ['State', r.on ? 'on' : r.i > 1e-4 ? 'partly on' : 'off']); break;
      case 'timer': rows.push(['Output', r.out ? 'high' : 'low'], ['Supply', fmtSI(r.vcc, 'V')]); break;
      case 'pnp': rows.push(['Collector current', fmtSI(r.i, 'A')], ['Base current', fmtSI(r.ib, 'A')], ['V EB', fmtSI(r.vbe, 'V')], ['V EC', fmtSI(r.v, 'V')], ['Dissipation', fmtSI(Math.abs(r.p), 'W')], ['State', r.sat ? 'saturated (switched on)' : r.i > 1e-5 ? 'active (amplifying)' : 'off']); break;
      case 'pmos': rows.push(['Drain current', fmtSI(r.i, 'A')], ['V SG', fmtSI(r.vgs, 'V')], ['V SD', fmtSI(r.v, 'V')], ['Dissipation', fmtSI(Math.abs(r.p), 'W')], ['State', r.on ? 'on' : r.i > 1e-4 ? 'partly on' : 'off']); break;
      case 'reg': rows.push(['Input', fmtSI(r.vin, 'V')], ['Output', fmtSI(r.v, 'V')], ['Load current', fmtSI(r.i, 'A')], ['Heat in the regulator', fmtSI(Math.abs(r.p), 'W')], ['State', { reg: 'regulating', drop: `dropout — needs ${(r.spec.v + r.spec.drop).toFixed(1)} V in`, lim: 'current-limiting (overload)', off: 'off' }[r.mode]]); break;
      case 'opamp': rows.push(['IN+', fmtSI(r.vp, 'V')], ['IN−', fmtSI(r.vm, 'V')], ['Output', fmtSI(r.v, 'V')], ['Output current', fmtSI(r.i, 'A')], ['Supply', fmtSI(r.sup, 'V')], ['State', r.sat ? `saturated ${r.sat} (output at the rail)` : 'linear']); break;
      case 'bridge': rows.push(['DC out (+ to −)', fmtSI(r.v, 'V')], ['Current out', fmtSI(r.i, 'A')], ['Loss in the diodes', fmtSI(Math.abs(r.p), 'W')]); break;
      case 'siggen': rows.push(['Output now', fmtSI(r.v, 'V')], ['Current', fmtSI(r.i, 'A')], ['Waveform', `${WAVES[p.wave] || 'Sine'}, ${fmtSI(+p.freq || 0, 'Hz')}, ±${p.amp ?? 5} V${+p.offset ? ` about ${p.offset} V` : ''}`]); break;
      case 'fuse': rows.push(['Current', fmtSI(Math.abs(r.i), 'A')], ['Rating', fmtSI(r.rating, 'A')], ['State', r.blown ? `blown (${fmtSI(r.blownAt, 'A')})` : Math.abs(r.i) > r.rating ? 'overloaded — will blow' : 'OK']); break;
      case 'spdt': rows.push(['Position', `COM → ${p.on ? 'B' : 'A'}`], ['Current', fmtSI(Math.abs(r.i || 0), 'A')]); break;
      case 'motor': rows.push(['Voltage', fmtSI(r.v, 'V')], ['Current', fmtSI(r.i, 'A')], ['Speed', `${Math.round(Math.abs(r.rpm))} rpm`], ['Power in', fmtSI(Math.abs(r.p), 'W')]); break;
      case 'lamp': rows.push(['Voltage', fmtSI(r.v, 'V')], ['Current', fmtSI(r.i, 'A')], ['Power', fmtSI(Math.abs(r.p), 'W')], ['Filament', `${Math.round((r.theta || 0) * 100)} % of rated heat`]); break;
      case 'relay': rows.push(['Coil voltage', fmtSI(r.v, 'V')], ['Coil current', fmtSI(r.i, 'A')], ['Contacts', r.on ? 'energised — COM ↔ NO' : 'released — COM ↔ NC']); break;
      case 'battery': {
        rows.push(['Terminal voltage', fmtSI(r.v, 'V')], ['Current', fmtSI(r.i, 'A')], ['Power', fmtSI(Math.abs(r.p), 'W')]);
        const h = batteryLife(p, r.i); if (h) rows.push(['Runtime (approx.)', h > 48 ? `${(h / 24).toFixed(1)} days` : h >= 1 ? `${h.toFixed(1)} h` : `${Math.round(h * 60)} min`]);
        break;
      }
      default: rows.push(['Voltage across', fmtSI(r.v, 'V')], ['Current', fmtSI(r.i, 'A')], ['Power', fmtSI(Math.abs(r.p), 'W')]);
    }
    if (p.type === 'ldr') rows.push(['Light', fmtLux(p.lux ?? 100)], ['Resistance now', fmtSI(ldrR(p), 'Ω')]);
    if (p.type === 'ntc') rows.push(['Temperature', `${p.temp ?? 25} °C`], ['Resistance now', fmtSI(ntcR(p), 'Ω')]);
    if (p.type === 'resistor') rows.push(['Ohm\'s law', `${fmtSI(Math.abs(r.v), 'V')} ÷ ${fmtSI(parseSI(p.value), 'Ω')}`]);
    if (p.type === 'led') rows.push(['Brightness', r.i < 1e-4 ? 'off' : r.i < 0.002 ? 'dim' : r.i < 0.012 ? 'normal' : 'bright']);
    return rows;
  }

  specLine(d) {
    const t = spec(d), bits = [];
    if (rj45(d)) bits.push(`${rj45(d)} × ${fmtSpeed(t.speed || 1000)}b/s RJ45${t.wanPort ? ` (port ${t.wanPort} = WAN)` : ''}`);
    if (sfpN(d) && !t.wan) bits.push(`${sfpN(d)} × ${isOnt(d) ? 'PON fibre' : `${fmtSpeed(t.sfpSpeed)}b/s SFP${t.sfpSpeed >= 10000 ? '+' : ''}`}`);
    if (t.ap) bits.push(`${t.ap} radio (~${t.wifiMbps} Mb/s real throughput)`);
    else if (t.wlan) bits.push('Wi-Fi client');
    if (t.poe) bits.push(`PoE+ ${d.poeBudget ?? t.poe.budget} W budget`);
    if (t.pd) bits.push(`powered by PoE 802.3${t.pd.std} (${t.pd.w} W)`);
    if (t.l3) bits.push(t.nat ? 'routing + NAT + DHCP' : 'routing');
    if (t.managed) bits.push('managed: VLANs, spanning tree');
    if (t.wan) bits.push(`${d.isp ?? t.isp} Mb/s plan`);
    return bits.join(' · ');
  }

  // ------------------------------------------------------------ properties panel
  renderProps() {
    const P = this.props; P.innerHTML = '';
    const net = this.tab === 'network';
    const ids = [...this.sel];
    const field = (label, value, onInput, opts = {}) => {
      let inp;
      if (opts.options) { inp = el('select', {}); for (const [k, l] of opts.options) inp.append(el('option', { value: k, text: l, selected: String(k) === String(value) ? true : null })); }
      else if (opts.check) inp = el('input', { type: 'checkbox', checked: value ? true : null });
      else if (opts.range) inp = el('input', { type: 'range', min: 0, max: 1, step: 0.01, value });
      else inp = el('input', { type: 'text', value: value ?? '', placeholder: opts.ph || '' });
      inp.addEventListener(opts.options || opts.check ? 'change' : 'input', () => { onInput(opts.check ? inp.checked : inp.value); this._simCache = null; this.render(); if (opts.options || opts.check) { this.commit(); if (opts.rerender) this.renderProps(); } });
      // text is saved when you press Enter or leave the box — saving while typing rebuilt the panel
      // and took the cursor away mid-address
      if (!opts.options && !opts.check) inp.addEventListener('change', () => { clearTimeout(this._pt); this.commit(); });
      inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter' && inp.tagName === 'INPUT' && inp.type === 'text') inp.blur(); });
      return el('div', { class: 'row' }, el('label', { text: label }), inp, opts.unit ? el('span', { class: 'unit', text: opts.unit }) : null);
    };
    if (ids.length === 1) {
      const id = ids[0];
      if (net) {
        const d = this.net.devices.find((x) => x.id === id), l = this.net.links.find((x) => x.id === id);
        if (d) {
          const t = spec(d);
          P.append(el('div', { class: 'pane-title', text: t.label }));
          P.append(el('p', { class: 'note', text: this.specLine(d) }));
          P.append(field('Name', d.name, (v) => { d.name = v; }));
          if (!t.noIp && !t.passive) {
            if (!t.l3) P.append(field('Addressing', d.addr === 'manual' ? 'manual' : 'auto', (v) => { if (v === 'manual') d.addr = 'manual'; else delete d.addr; }, { options: [['auto', 'Automatic (DHCP / Auto IP)'], ['manual', 'Static — typed by hand, Auto IP leaves it alone']] }));
            P.append(field('IP address', d.ip, (v) => { d.ip = v.trim(); if (!t.l3 && d.ip) d.addr = 'manual'; }, { ph: 'e.g. 192.168.1.20' }), field('Prefix', d.prefix ?? 24, (v) => { d.prefix = Math.max(8, Math.min(30, +v || 24)); }, { unit: `/${d.prefix || 24} = ${intToIp(maskOf(+d.prefix || 24))}` }));
            if (!t.l3) P.append(field('Gateway', d.gw, (v) => { d.gw = v.trim(); if (d.gw) d.addr = 'manual'; }), field('DNS server', d.dns, (v) => { d.dns = v.trim() || undefined; }, { ph: 'blank = from DHCP' }));
            P.append(field('VLAN', d.vlan ?? 1, (v) => { d.vlan = Math.max(1, Math.min(4094, Math.round(+v) || 1)); }, { unit: 'access VLAN' }));
          }
          if (t.wan) P.append(field('Plan speed', d.isp ?? t.isp, (v) => { d.isp = Math.max(1, +v || t.isp); }, { unit: t.sat || t.backup ? 'Mb/s · typical, varies' : 'Mb/s' }));
          if (t.wan) P.append(field('Line', String(wanPrio(d)), (v) => { d.wanPrio = +v; }, { options: [['1', 'Main line'], ['2', 'Backup line (used when the main one fails)']] }),
            field('Status', d.down ? 'down' : 'up', (v) => { if (v === 'down') d.down = true; else delete d.down; }, { options: [['up', 'Working'], ['down', 'Down — simulate an outage']] }));
          if (t.cgnat) P.append(el('div', { class: 'help', text: 'Shared public IPv4 (CGNAT): devices on this line can reach the Internet, but port forwards on your router cannot be reached from outside. Use a VPN overlay or tunnel, or IPv6, for remote access.' }));
          if (t.managed || d.type === 'uswitch' || d.type === 'patch' || d.type === 'patch10') P.append(field('RJ45 ports', rj45(d), (v) => { d.ports = Math.max(4, Math.min(48, Math.round(+v) || t.ports)); }, { options: [5, 8, 16, 24, 48].map((n) => [n, `${n} × ${fmtSpeed(t.speed || 1000)}b/s${n === t.ports ? ' (default)' : ''}`]), rerender: true }));
          if (t.poe) P.append(field('PoE budget', d.poeBudget ?? t.poe.budget, (v) => { d.poeBudget = Math.max(0, +v || 0); }, { unit: `W · max ${t.poe.perPort} W/port (802.3${t.poe.std})` }));
          if (t.pd) P.append(field('Power', d.powered || 'poe', (v) => { d.powered = v; }, { options: [['poe', `PoE 802.3${t.pd.std} (${t.pd.w} W)`], ['adapter', 'Own power adapter']] }));
          P.append(field('Notes', d.notes, (v) => { d.notes = v; }, { ph: 'location, model, serial…' }));
          this.labProps(P, d);
          const links = this.net.links.filter((x) => x.a === d.id || x.b === d.id);
          if (links.length) {
            P.append(el('h4', { text: 'Connections' }));
            const ul = el('ul', { class: 'el-list' });
            for (const x of links) {
              const o = this.net.devices.find((q) => q.id === (x.a === d.id ? x.b : x.a)), port = x.a === d.id ? x.pa : x.pb, sp = linkSpeed(this.net, x);
              ul.append(el('li', { text: `${port ? `${portName(d, port)} → ` : ''}${o?.name || '?'} · ${MEDIA[x.media]?.label || x.media} · ${sp.mbps ? fmtSpeed(sp.mbps) + 'b/s' : 'no link'}${x.len ? ` · ${x.len} m` : ''}`, onclick: () => { this.sel = new Set([x.id]); this.refresh(); } }));
            }
            P.append(ul);
          }
        } else if (l) {
          const a = this.net.devices.find((x) => x.id === l.a), b = this.net.devices.find((x) => x.id === l.b);
          const sp = linkSpeed(this.net, l);
          P.append(el('div', { class: 'pane-title', text: l.media === 'wifi' ? 'Wi-Fi association' : 'Cable' }), el('p', { class: 'note', text: `${a?.name} ↔ ${b?.name}` }));
          const fix = () => { for (const [end, pk] of [['a', 'pa'], ['b', 'pb']]) { const d = end === 'a' ? a : b, o = end === 'a' ? b : a; if (l[pk] && portKind(d, l[pk]) !== (MEDIA[l.media]?.kind === 'fibre' ? 'sfp' : 'rj45') && !spec(d).wan && d.type !== 'modem') { delete l[pk]; } } this.assignPorts(l); };
          P.append(field('Type', l.media, (v) => { l.media = v; if (v === 'wifi') { delete l.pa; delete l.pb; } else fix(); }, { options: Object.entries(MEDIA).map(([k, m]) => [k, `${m.label} — ${m.note}`]), rerender: true }));
          if (l.media !== 'wifi') {
            const portOpts = (d) => [['', '—'], ...Array.from({ length: devPorts(d) }, (_, i) => i + 1).map((n) => [n, `${portName(d, n)} (${portKind(d, n) === 'sfp' ? (isOnt(d) ? 'PON' : 'SFP') : 'RJ45'} ${fmtSpeed(portSpeed(d, n))})`])];
            if (devPorts(a)) P.append(field(`Port on ${a?.name}`, l.pa ?? '', (v) => { l.pa = Math.round(+v) || undefined; }, { options: portOpts(a) }));
            if (devPorts(b)) P.append(field(`Port on ${b?.name}`, l.pb ?? '', (v) => { l.pb = Math.round(+v) || undefined; }, { options: portOpts(b) }));
            P.append(field('Length', l.len ?? '', (v) => { l.len = v === '' ? undefined : Math.max(0, +v || 0); }, { unit: 'm' }), field('VLAN', l.vlan ?? 1, (v) => { l.vlan = Math.max(1, Math.round(+v) || 1); }, { unit: 'untagged' }));
            cableNumbers(this.net);
            P.append(field('Colour', l.colour || '', (v) => { if (v) l.colour = v; else delete l.colour; }, { options: Object.entries(CABLE_COLOURS).map(([k, x]) => [k, x]) }),
              field('Label', l.label || '', (v) => { if (String(v).trim()) l.label = String(v).trim().slice(0, 12); else delete l.label; }, { unit: `C${l.no}` }));
          }
          const t = el('table', { class: 'el-table' });
          const row = (x, y) => t.append(el('tr', {}, el('td', { text: x }), el('td', { text: y })));
          row('Link speed', sp.mbps ? `${fmtSpeed(sp.mbps)}b/s` : 'no link'); if (sp.why) row('Limited by', sp.why);
          if (spanningTree(this.net).blocked.has(l.id)) row('Spanning tree', 'blocking (backup path)');
          P.append(el('h4', { text: 'Link' }), t);
        }
      } else {
        const p = this.circ.parts.find((x) => x.id === id), w = this.circ.wires.find((x) => x.id === id);
        if (p) {
          const def = PARTS[p.type];
          P.append(el('div', { class: 'pane-title', text: def.label }));
          if (!def.noName) P.append(field('Name', p.name, (v) => { p.name = v; }));
          const mods = def.models && MODELS[def.models];
          if (p.type === 'led') P.append(field('Colour', p.value, (v) => { p.value = v; }, { options: Object.keys(LED_COL).map((k) => [k, `${k === 'uv' ? 'UV' : k[0].toUpperCase() + k.slice(1)} (V F ≈ ${LED_COL[k][1]} V, 20 mA)`]) }));
          else if (mods) P.append(field('Part', p.value, (v) => { p.value = v; }, { options: Object.entries(mods).map(([k, m]) => [k, `${k}${m.desc ? ` — ${m.desc}` : ''}${m.icmax ? ` — ${fmtSI(m.icmax, 'A')}, β≈${m.beta}` : ''}${m.idmax ? ` — ${m.idmax} A, V th ${m.vth} V` : ''}${m.bv ? ` — ${m.bv} V, ${m.pmax} W` : ''}`]), rerender: true }));
          else if (p.type === 'switch') P.append(field('Closed', !!p.on, (v) => { p.on = v; }, { check: true }));
          else if (p.type === 'spdt') P.append(field('Position', p.on ? 'b' : 'a', (v) => { p.on = v === 'b'; }, { options: [['a', 'COM → A'], ['b', 'COM → B']] }), el('p', { class: 'note', text: 'Click it while the simulation runs to flip it.' }));
          else if (p.type === 'reg') P.append(field('Part', p.value, (v) => { p.value = v; }, { options: Object.entries(REGS).map(([k, m]) => [k, `${k} — ${m.desc}, needs ${(m.v + m.drop).toFixed(1)} V in`]), rerender: true }), el('p', { class: 'note', text: 'Linear regulator: input current ≈ output current, so the difference (V in − V out) × I is heat. Fit 0.33 µF on the input and 0.1 µF on the output close to the pins on a real board.' }));
          else if (p.type === 'opamp') P.append(field('Part', p.value, (v) => { p.value = v; }, { options: Object.entries(OPAMPS).map(([k, m]) => [k, `${k} — ${m.desc}`]), rerender: true }), el('p', { class: 'note', text: 'Non-inverting gain = 1 + R feedback ÷ R to ground; inverting = −R feedback ÷ R in. The output cannot go past its supply rails.' }));
          else if (p.type === 'bridge') P.append(field('Part', p.value, (v) => { p.value = v; }, { options: Object.entries(BRIDGES).map(([k, m]) => [k, `${k} — ${m.desc}`]) }));
          else if (p.type === 'fuse') {
            P.append(field('Rating', p.value, (v) => { p.value = v; }, { options: ['100m', '250m', '500m', '1', '2', '3.15', '5', '10'].map((k) => [k, `${fmtSI(parseSI(k), 'A')} quick-blow`]) }));
            if (this.live?.st.fuse.has(p.id)) { const b = el('button', { text: 'Replace fuse' }); b.addEventListener('click', () => this.replaceFuse(p.id)); P.append(el('div', { class: 'el-actions' }, b)); }
          } else if (p.type === 'siggen') {
            P.append(field('Waveform', p.wave || 'sine', (v) => { p.wave = v; }, { options: Object.entries(WAVES) }));
            P.append(field('Frequency', p.freq ?? 1, (v) => { p.freq = Math.max(0.01, Math.min(1000, parseSI(v) || 1)); }, { unit: 'Hz (0.01–1000)' }));
            P.append(field('Amplitude', p.amp ?? 5, (v) => { p.amp = Math.max(0, Math.min(100, +v || 0)); }, { unit: 'V peak' }));
            P.append(field('DC offset', p.offset ?? 0, (v) => { p.offset = +v || 0; }, { unit: 'V' }));
            P.append(el('p', { class: 'note', text: 'Bench signal generator (1 Ω output). Slow signals (under ~5 Hz) are easiest to watch live; add a Scope to see the waveform.' }));
          } else if (p.type === 'ldr' || p.type === 'ntc') {
            P.append(field(p.type === 'ldr' ? 'Resistance at 10 lux' : 'Resistance at 25 °C', p.value, (v) => { p.value = v; }, { unit: 'Ω', ph: '10k' }));
            if (p.type === 'ldr') {
              P.append(field('Light level', p.lux ?? 100, (v) => { p.lux = +v; }, { options: LUX.map(([k, l]) => [k, l]) }));
              P.append(el('p', { class: 'note', text: 'Photoresistor: brighter light, lower resistance (about 1 MΩ in the dark). Put it in a divider with a fixed resistor and feed the middle to a transistor or op-amp.' }));
            } else {
              P.append(field('Temperature', p.temp ?? 25, (v) => { p.temp = Math.max(-55, Math.min(150, +v || 0)); }, { unit: '°C' }));
              P.append(field('B constant', p.beta ?? 3950, (v) => { p.beta = Math.max(1000, Math.min(6000, +v || 3950)); }, { unit: 'K' }));
              P.append(el('p', { class: 'note', text: 'NTC thermistor: resistance falls as it warms (R = R25 · e^(B(1/T − 1/298 K))).' }));
            }
          }
          else if (p.type === 'battery') {
            P.append(field('Cell', p.cell || 'pp3', (v) => { p.cell = v; const b = BATTERIES[v]; if (b.v != null) p.value = String(b.v); }, { options: Object.entries(BATTERIES).map(([k, b]) => [k, `${b.label}${isFinite(b.rint) && b.rint > 0.01 ? ` — ${b.rint} Ω internal` : ''}`]), rerender: true }));
            if ((p.cell || 'pp3') === 'bench') P.append(field('Voltage', p.value, (v) => { p.value = v; }, { unit: 'V' }));
          } else if (p.type === 'relay') P.append(field('Coil', p.value, (v) => { p.value = v; }, { options: [['5V', '5 V DC (70 Ω)'], ['12V', '12 V DC (400 Ω)'], ['24V', '24 V DC (1.6 kΩ)']] }));
          else if (p.type === 'lamp') P.append(field('Rating', p.value, (v) => { p.value = v; }, { options: ['1.5V 0.3W', '3V 0.6W', '6V 1.8W', '12V 5W', '12V 21W', '230V 40W'].map((k) => [k, k.replace('V ', ' V, ') + ' (filament)']) }));
          else if (p.type === 'motor') P.append(field('Rated voltage', p.value, (v) => { p.value = v; }, { options: [['3V', '3 V (130 size)'], ['6V', '6 V (130 size)'], ['12V', '12 V (130 size)']] }));
          else if (p.type === 'timer') P.append(el('p', { class: 'note', text: 'NE555 (bipolar): 4.5–16 V supply; output drops ≈1.7 V when high; threshold at ⅔ V CC, trigger at ⅓ V CC. Astable: f ≈ 1.44 / ((R1 + 2·R2)·C).' }));
          else if (p.type === 'scope') P.append(field('Time span', p.span ?? 2, (v) => { p.span = Math.max(0.001, +v || 2); }, { unit: 's per screen' }));
          else if (!['ground', 'button', 'voltmeter', 'ammeter', 'spdt', 'reg', 'opamp', 'bridge', 'fuse', 'siggen', 'ldr', 'ntc'].includes(p.type)) {
            P.append(field(p.type === 'ic' || p.type === 'header' ? 'Part' : 'Value', p.value, (v) => { p.value = v; }, { unit: def.unit, ph: def.value }));
            const v = parseSI(p.value);
            if (['resistor', 'pot'].includes(p.type) && v > 0) { const e = nearestE(v); if (Math.abs(e / v - 1) > 0.005) P.append(el('p', { class: 'note', text: `Nearest standard (E12) value: ${fmtSI(e, 'Ω').replace('.00 ', ' ')}` })); }
          }
          if (p.type === 'pot') P.append(field('Wiper', p.pos ?? 0.5, (v) => { p.pos = +v; }, { range: true }));
          if (p.type === 'resistor') P.append(field('Power rating', p.watts ?? 0.25, (v) => { p.watts = +v || 0.25; }, { options: [[0.125, '⅛ W'], [0.25, '¼ W (standard)'], [0.5, '½ W'], [1, '1 W'], [2, '2 W'], [5, '5 W (wirewound)']] }));
          if (p.type === 'capacitor' || p.type === 'ecap') P.append(field('Voltage rating', p.vmax ?? def.extra.vmax, (v) => { p.vmax = +v || def.extra.vmax; }, { options: (p.type === 'ecap' ? [6.3, 10, 16, 25, 35, 50, 63, 100] : [16, 25, 50, 100]).map((n) => [n, `${n} V`]) }));
          if (p.type === 'inductor') P.append(field('DC resistance', p.dcr ?? 0.5, (v) => { p.dcr = Math.max(0.001, +v || 0.5); }, { unit: 'Ω' }));
          if (p.type === 'ic' || p.type === 'header') P.append(field('Pins', p.n ?? def.extra.n, (v) => { p.n = Math.max(1, Math.min(40, Math.round(+v) || def.extra.n)); }));
          if (p.type === 'ic') P.append(field('Pin names', p.pinNames || '', (v) => { p.pinNames = v; }, { ph: 'VCC, GND, SDA, SCL…' }));
          const r = this.sim && this.simResult().ok ? this.simResult().parts.get(p.id) : null;
          if (r) {
            P.append(el('h4', { text: 'Simulation' }));
            const t = el('table', { class: 'el-table' });
            for (const [a, b] of this.simRows(p, r)) t.append(el('tr', {}, el('td', { text: a }), el('td', { text: b })));
            P.append(t);
            this._liveTable = { el: t, id: p.id };
          }
        } else if (w) {
          P.append(el('div', { class: 'pane-title', text: 'Wire' }));
          const s = this.sim ? this.simResult() : null;
          if (s?.ok) { const { nodeOf } = netlist(this.circ); P.append(el('p', { class: 'note', text: `Node voltage: ${fmtSI(s.V.get(nodeOf(w.pts[0])) ?? 0, 'V')}` })); }
        }
      }
      if (P.children.length) {
        const del = el('button', { class: 'danger', text: 'Delete' }); del.addEventListener('click', () => this.del());
        P.append(el('div', { class: 'el-actions' }, del));
        return;
      }
    }
    // nothing (or several) selected: summary + issues
    P.append(el('div', { class: 'pane-title', text: ids.length > 1 ? `${ids.length} selected` : net ? 'Network' : 'Circuit' }));
    if (net) this.netSummary(P); else this.circSummary(P);
  }

  allIssues() { const n = this.net; return [...netIssues(n), ...labIssues(n), ...labNetIssues(n), ...houseIssues(n), ...futureProof(n)]; }
  issueList(P, issues) {
    P.append(el('h4', { text: issues.length ? `Checks (${issues.filter((i) => i.level !== 'info').length} issues)` : 'Checks' }));
    if (!issues.length) { P.append(el('p', { class: 'note ok', text: '✓ No problems found' })); return; }
    const ul = el('ul', { class: 'el-issues' });
    for (const i of issues) ul.append(el('li', { class: i.level, text: i.msg, onclick: () => { this.sel = new Set(i.ids); this.refresh(); } }));
    P.append(ul);
  }
  netSummary(P) {
    const net = this.net;
    if (!net.devices.length) { P.append(el('p', { class: 'note', text: 'Pick a device on the left and click in the drawing. Start with Internet → router → switch, then add access points and devices.' })); const b = el('button', { text: 'Small office example' }); b.addEventListener('click', () => this.exampleNetwork()); const b2 = el('button', { text: 'Homelab example' }); b2.addEventListener('click', () => this.exampleHomelab()); P.append(el('div', { class: 'el-actions' }, b, b2)); return; }
    this.issueList(P, this.allIssues());
    this.labSummary(P);
    P.append(el('h4', { text: 'Bill of materials' }));
    const t = el('table', { class: 'el-table' });
    for (const [k, n] of netBom(net)) t.append(el('tr', {}, el('td', { text: k }), el('td', { text: n })));
    P.append(t);
  }
  circSummary(P) {
    const c = this.circ;
    if (!c.parts.length) { P.append(el('p', { class: 'note', text: 'Pick parts on the left, click to place them, then drag from a pin to wire them up. With Live on, the circuit is simulated as you build it.' })); const b = el('button', { text: 'Example: transistor LED switch' }); b.addEventListener('click', () => this.exampleCircuit()); const b2 = el('button', { text: 'Example: 555 LED flasher' }); b2.addEventListener('click', () => this.example555()); P.append(el('div', { class: 'el-actions' }, b, b2)); return; }
    const s = this.sim ? this.simResult() : null;
    if (s && !s.ok && s.error) P.append(el('p', { class: 'note warn', text: s.error }));
    this.issueList(P, [...(s?.warnings || []), ...circuitIssues(c)]);
    if (s?.ok) {
      const pw = [...s.parts.entries()].filter(([id]) => ['battery', 'vcc'].includes(c.parts.find((p) => p.id === id)?.type));
      if (pw.length) {
        P.append(el('h4', { text: 'Supplies' }));
        const t = el('table', { class: 'el-table' });
        for (const [id, r] of pw) { const p = c.parts.find((x) => x.id === id); const h = p.type === 'battery' ? batteryLife(p, r.i) : null; t.append(el('tr', {}, el('td', { text: `${p.name} ${p.type === 'battery' ? BATTERIES[p.cell || 'pp3']?.label || p.value + ' V' : p.value + ' V'}` }), el('td', { text: `${fmtSI(Math.abs(r.i), 'A')} · ${fmtSI(Math.abs(r.p), 'W')}${h ? ` · ≈${h > 48 ? (h / 24).toFixed(1) + ' days' : h >= 1 ? h.toFixed(1) + ' h' : Math.round(h * 60) + ' min'}` : ''}` }))); }
        P.append(t);
      }
    }
    P.append(el('h4', { text: 'Bill of materials' }));
    const t = el('table', { class: 'el-table' });
    for (const [a, b] of this.circBom()) t.append(el('tr', {}, el('td', { text: a }), el('td', { text: b })));
    P.append(t);
  }
  circBom() {
    const g = new Map();
    for (const p of this.circ.parts) {
      if (['ground', 'vcc', 'voltmeter', 'ammeter'].includes(p.type)) continue;
      const def = PARTS[p.type];
      const k = `${def.label} ${p.type === 'led' ? p.value : p.value ? `${p.value}${def.unit && !/[a-zA-Zµ]$/.test(p.value) ? ' ' : ''}${def.unit}` : ''}`.trim();
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(p.name);
    }
    return [...g.entries()].map(([k, v]) => [k, `× ${v.length} (${v.join(', ')})`]);
  }

  // ------------------------------------------------------------ editing actions
  nextName(prefix, list) {
    const used = new Set(list.map((x) => x.name)); let i = 1;
    while (used.has(prefix + i)) i++;
    return prefix + i;
  }
  addDevice(type, at) {
    const t = NET_TYPES[type];
    const d = { id: nid('d'), type, name: this.nextName(t.label.split(/[ /(]/)[0], this.net.devices), x: at[0], y: at[1] };
    if (t.l3) { d.ip = t.ip; d.prefix = 24; }
    if (isCam(d)) factoryReset(d); // out of the box: 192.168.1.64, no password — find it with Device Finder
    this.net.devices.push(d);
    return d;
  }
  assignPorts(l) {
    const A = this.net.devices.find((x) => x.id === l.a), B = this.net.devices.find((x) => x.id === l.b);
    if (!A || !B || l.media === 'wifi') return;
    if (!l.pa && devPorts(A)) l.pa = freePort(this.net, A, l.media, B, l) ?? undefined;
    if (!l.pb && devPorts(B)) l.pb = freePort(this.net, B, l.media, A, l) ?? undefined;
  }
  // the cable a technician would pick for these two ends
  pickMedia(A, B) {
    const ta = spec(A), tb = spec(B);
    const wiredA = devPorts(A) > 0, wiredB = devPorts(B) > 0;
    if ((!wiredA || !wiredB) && ((ta.ap && tb.wlan) || (tb.ap && ta.wlan))) return 'wifi';
    if (ta.wan || tb.wan) return 'os2'; // fibre to the premises
    const copper = freePort(this.net, A, 'cat6', B) && freePort(this.net, B, 'cat6', A);
    if (!copper && freePort(this.net, A, 'fibre', B) && freePort(this.net, B, 'fibre', A)) return 'fibre';
    if (!copper && ((ta.ap && tb.wlan) || (tb.ap && ta.wlan))) return 'wifi';
    return (ta.speed || 1000) >= 10000 && (tb.speed || 1000) >= 10000 ? 'cat6a' : 'cat6';
  }
  connect(a, b) {
    if (a === b) return;
    if (this.net.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) { this.app.toast('Those two are already connected', 'warn'); return; }
    const A = this.net.devices.find((x) => x.id === a), B = this.net.devices.find((x) => x.id === b);
    const l = { id: nid('l'), a, b, media: this.pickMedia(A, B) };
    if (l.media !== 'wifi') {
      this.assignPorts(l);
      if ((devPorts(A) && !l.pa) || (devPorts(B) && !l.pb)) this.app.toast(`No free ${MEDIA[l.media].kind === 'fibre' ? 'SFP' : 'RJ45'} port on ${!l.pa ? A.name : B.name} — add a switch or pick another port`, 'warn');
    }
    this.net.links.push(l);
    this.sel = new Set([l.id]);
    this.commit();
  }
  addPart(type, at, rot = 0) {
    const def = PARTS[type];
    const p = { id: nid('p'), type, name: def.noName ? '' : this.nextName(def.prefix, this.circ.parts), x: at[0], y: at[1], rot, value: def.value, ...(def.extra ? clone(def.extra) : {}) };
    this.circ.parts.push(p);
    return p;
  }
  del() {
    if (!this.sel.size) return;
    if (this.tab === 'network') {
      const n = this.net;
      n.devices = n.devices.filter((d) => !this.sel.has(d.id));
      const alive = new Set(n.devices.map((d) => d.id));
      n.links = n.links.filter((l) => !this.sel.has(l.id) && alive.has(l.a) && alive.has(l.b));
    } else {
      this.circ.parts = this.circ.parts.filter((p) => !this.sel.has(p.id));
      this.circ.wires = this.circ.wires.filter((w) => !this.sel.has(w.id));
    }
    this.sel.clear(); this.trace = null;
    this.commit();
  }
  rotate() {
    if (this.place) { this.place.rot = ((this.place.rot || 0) + 1) % 4; this.render(); return; }
    if (this.tab !== 'circuit' || !this.sel.size) return;
    for (const p of this.circ.parts) if (this.sel.has(p.id)) {
      const before = pinPos(p);
      p.rot = ((p.rot || 0) + 1) % 4;
      this.dragWires(p, before, pinPos(p));
    }
    this.commit();
  }
  duplicate() {
    if (!this.sel.size) return;
    const ns = new Set();
    if (this.tab === 'network') {
      const map = new Map();
      for (const d of this.net.devices.filter((x) => this.sel.has(x.id))) { const c = { ...clone(d), id: nid('d'), name: this.nextName(d.name.replace(/\d+$/, ''), this.net.devices), x: d.x + 40, y: d.y + 40 }; delete c.ip; this.net.devices.push(c); map.set(d.id, c.id); ns.add(c.id); }
      for (const l of this.net.links.filter((x) => map.has(x.a) && map.has(x.b))) { const c = { ...clone(l), id: nid('l'), a: map.get(l.a), b: map.get(l.b) }; this.net.links.push(c); ns.add(c.id); }
    } else {
      for (const p of this.circ.parts.filter((x) => this.sel.has(x.id))) { const c = { ...clone(p), id: nid('p'), name: PARTS[p.type].noName ? '' : this.nextName(PARTS[p.type].prefix, this.circ.parts), x: p.x + 40, y: p.y + 40 }; this.circ.parts.push(c); ns.add(c.id); }
      for (const w of this.circ.wires.filter((x) => this.sel.has(x.id))) { const c = { id: nid('w'), pts: w.pts.map(([x, y]) => [x + 40, y + 40]) }; this.circ.wires.push(c); ns.add(c.id); }
    }
    this.sel = ns; this.commit();
  }
  autoIp() {
    if (!this.net.devices.some((d) => spec(d).l3)) { this.app.toast('Add a router or firewall first — it hands out the addresses', 'warn'); return; }
    const n = labAutoAddress(this.net);
    this.commit();
    this.app.toast(n ? `Assigned ${n} address${n > 1 ? 'es' : ''}` : 'Every device already has a valid address');
  }
  // the patch schedule: every cable with where each end is plugged in
  cableList() {
    const net = this.net, rows = cableSchedule(net);
    const box = el('div', { class: 'el-cables' });
    const close = () => box.closest('.modal')?.querySelector('.foot button.primary')?.click();
    const top = el('div', { class: 'el-cables-top' },
      el('span', { class: 'note', text: rows.length ? `${rows.length} cable${rows.length > 1 ? 's' : ''} · ${rows.reduce((t, r) => t + (+r.len || 0), 0)} m in total. Click a row to find it in the drawing.` : 'No cables yet — drag from a device\'s blue dot onto another.' }));
    const look = el('select', {}, el('option', { value: 'tidy', text: 'Tidy (right angles)' }), el('option', { value: 'curved', text: 'Loose (curves)' }));
    look.value = this.looks.cables === 'curved' ? 'curved' : 'tidy';
    look.addEventListener('change', () => { this.looks.cables = look.value; try { localStorage.setItem('linescad.elecLooks', JSON.stringify(this.looks)); } catch { /* storage off */ } this.render(); });
    top.append(el('label', { class: 'el-cables-look' }, el('span', { text: 'Drawing: ' }), look));
    box.append(top);
    const t = el('table', { class: 'el-cables-t' });
    t.append(el('tr', {}, ...['Cable', 'From', 'To', 'Type', 'Colour', 'Length', 'Speed'].map((h) => el('th', { text: h }))));
    for (const r of rows) {
      const col = el('select', { title: 'Patch lead colour' }); for (const [k, v] of Object.entries(CABLE_COLOURS)) col.append(el('option', { value: k, text: k ? v : 'Standard' }));
      col.value = r.l.colour || ''; col.addEventListener('click', (e) => e.stopPropagation());
      col.addEventListener('change', () => { if (col.value) r.l.colour = col.value; else delete r.l.colour; sw.style.background = cableColour(r.l); this.commit(); this.render(); });
      const sw = el('span', { class: 'el-cables-sw', style: `background:${r.hex}` });
      const tr = el('tr', { title: 'Show this cable' }, el('td', {}, sw, el('b', { text: r.tag })), el('td', { text: r.from }), el('td', { text: r.to }), el('td', { text: r.type }), el('td', {}, col), el('td', { text: r.len ? `${r.len} m` : '—' }), el('td', { text: r.speed + (r.vlan ? ` · VLAN ${r.vlan}` : '') }));
      tr.addEventListener('click', () => { this.sel = new Set([r.l.id]); this.refresh(); close(); });
      t.append(tr);
    }
    box.append(el('div', { class: 'el-cables-wrap' }, t));
    const acts = el('div', { class: 'el-actions' });
    const b = (label, fn, title) => { const x = el('button', { text: label, title }); x.addEventListener('click', fn); return x; };
    acts.append(b('Copy list', () => { navigator.clipboard?.writeText(scheduleText(net)).then(() => this.app.toast('Cable list copied — paste it into a spreadsheet or print labels'), () => this.app.toast('Could not copy', 'warn')); }, 'Tab-separated: cable, from, to, type, length, speed'),
      b('Renumber C1…', () => { renumberCables(net); this.commit(); this.render(); close(); this.cableList(); }, 'Number the cables again in the order they were made'));
    box.append(acts);
    this.app.modal('Cables', box, [{ label: 'Close', primary: true }]);
  }
  showIssues() {
    this.labEvent?.({ type: 'check' });
    const iss = this.tab === 'network' ? this.allIssues() : [...(this.simResult().warnings || []), ...circuitIssues(this.circ)];
    this.sel.clear(); this.refresh();
    const n = iss.filter((i) => i.level !== 'info').length;
    this.app.toast(n ? `${n} issue${n > 1 ? 's' : ''} — listed on the right` : 'No problems found', n ? 'warn' : 'info');
  }

  // move wire ends that sat on a part's pins along with it, keeping wires orthogonal
  dragWires(p, before, after) {
    for (const w of this.circ.wires) {
      for (const end of [0, w.pts.length - 1]) {
        const q = w.pts[end];
        const i = before.findIndex((b) => b[0] === q[0] && b[1] === q[1]);
        if (i < 0) continue;
        const nb = end === 0 ? 1 : w.pts.length - 2;
        const nq = after[i];
        if (w.pts.length >= 3) {
          const o = w.pts[nb];
          if (o[1] === q[1]) o[1] = nq[1]; else if (o[0] === q[0]) o[0] = nq[0];
          w.pts[end] = [...nq];
        } else {
          const o = w.pts[nb];
          w.pts[end] = [...nq];
          if (o[0] !== nq[0] && o[1] !== nq[1]) { const corner = end === 0 ? [o[0], nq[1]] : [nq[0], o[1]]; w.pts.splice(end === 0 ? 1 : w.pts.length - 1, 0, corner); }
        }
      }
      cleanWire(w);
    }
  }

  wireTail(from, to) {
    if (!to) return [];
    const t = this.snapWire(to);
    if (t[0] === from[0] || t[1] === from[1]) return [t];
    return this.wire?.vfirst ? [[from[0], t[1]], t] : [[t[0], from[1]], t];
  }
  // snap to pins and wire points within 8 px, else to the grid
  snapWire(p) {
    const r = 8 / this.view.k;
    let best = null, bd = r;
    for (const part of this.circ.parts) for (const q of pinPos(part)) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; best = q; } }
    for (const w of this.circ.wires) for (const q of w.pts) { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; best = q; } }
    return best ? [...best] : this.snap(p);
  }
  isConnPoint(q, exceptStart) {
    if (exceptStart && q[0] === exceptStart[0] && q[1] === exceptStart[1]) return false;
    for (const part of this.circ.parts) for (const x of pinPos(part)) if (x[0] === q[0] && x[1] === q[1]) return true;
    for (const w of this.circ.wires) for (let i = 1; i < w.pts.length; i++) if (onSeg(q, w.pts[i - 1], w.pts[i])) return true;
    return false;
  }
  finishWire() {
    const w = this.wire; this.wire = null;
    if (w && w.pts.length >= 2) { const nw = { id: nid('w'), pts: w.pts }; cleanWire(nw); if (nw.pts.length >= 2) { this.circ.wires.push(nw); this.commit(); return; } }
    this.render();
  }

  // ------------------------------------------------------------ events
  _bind() {
    const s = this.svg;
    s.setAttribute('tabindex', '0');
    s.addEventListener('contextmenu', (e) => e.preventDefault());
    s.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = s.getBoundingClientRect(), v = this.view, mx = e.clientX - r.left, my = e.clientY - r.top;
      // a trackpad's two-finger scroll pans (pinch arrives as ctrl+wheel and zooms); a mouse wheel zooms
      if (isTrackpadPan(e)) { v.x -= e.deltaX; v.y -= e.deltaY; v.init = true; this.render(); return; }
      const k = Math.min(6, Math.max(0.15, v.k * Math.exp(-e.deltaY * 0.0015)));
      v.x = mx - (mx - v.x) * k / v.k; v.y = my - (my - v.y) * k / v.k; v.k = k; v.init = true;
      this.render();
    }, { passive: false });
    s.addEventListener('pointerdown', (e) => this.down(e));
    s.addEventListener('pointermove', (e) => this.move(e));
    s.addEventListener('pointerup', (e) => this.up(e));
    s.addEventListener('dblclick', (e) => this.dbl(e));
    s.addEventListener('pointerover', (e) => this.hoverFocus(e));
    s.addEventListener('pointerleave', () => { this._focus = null; this.applyFocus(); this.mouse = null; this.hoverPt = null; if (this.place || this.wire) this.render(); });
  }
  hit(e) { const g = e.target.closest?.('[data-kind]'); return g ? { kind: g.dataset.kind, id: g.dataset.id, pin: g.dataset.pin != null ? +g.dataset.pin : null } : null; }

  down(e) {
    this.svg.focus({ preventScroll: true });
    const w = this.toWorld(e);
    if (e.button === 1 || e.button === 2 || (e.button === 0 && this.space)) {
      this.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y };
      this.svg.setPointerCapture(e.pointerId); return;
    }
    if (e.button !== 0) return;
    const h = this.hit(e);
    const net = this.tab === 'network';
    // placing
    if (this.place) {
      const at = this.snap(w);
      if (net) { const d = this.addDevice(this.place.type, at); this.sel = new Set([d.id]); } else { const p = this.addPart(this.place.type, at, this.place.rot); this.sel = new Set([p.id]); }
      if (!e.shiftKey) { this.place = null; this.renderLib(); }
      this.commit(); return;
    }
    if (net) {
      if (this.tool === 'trace') {
        if (h?.kind !== 'dev' && h?.kind !== 'handle') return;
        if (!this.traceA) { this.traceA = h.id; this.trace = { devs: [h.id], links: [] }; this.render(); return; }
        const path = tracePath(this.net, this.traceA, h.id);
        const A = this.net.devices.find((d) => d.id === this.traceA), B = this.net.devices.find((d) => d.id === h.id);
        this.traceA = null;
        if (!path) { this.trace = null; this.app.toast(`No forwarding path from ${A.name} to ${B.name}`, 'error'); this.render(); return; }
        this.trace = path;
        this.labEvent?.({ type: 'trace', from: A.id, to: B.id });
        const names = path.devs.map((id) => this.net.devices.find((d) => d.id === id).name);
        const bn = isFinite(path.bottleneck) ? ` · ${fmtSpeed(path.bottleneck)}b/s max` : '';
        const bad = path.notes.some((n) => /no |cannot|not |does not|different VLAN/.test(n));
        this.app.toast(`${names.join(' → ')} · ${path.links.length} hop${path.links.length !== 1 ? 's' : ''}${bn} · ≈${path.ms < 1 ? path.ms.toFixed(2) : path.ms.toFixed(1)} ms${path.notes.length ? ' · ' + path.notes.join('; ') : ''}`, bad ? 'warn' : 'info');
        this.render(); return;
      }
      if (this.tool === 'connect' || h?.kind === 'handle') {
        if (h?.kind === 'dev' || h?.kind === 'handle') {
          if (this.conn?.a && this.tool === 'connect') { const a = this.conn.a; this.conn = null; this.connect(a, h.id); return; }
          this.conn = { a: h.id, to: w, drag: h.kind === 'handle' };
          this.svg.setPointerCapture(e.pointerId);
          this.render(); return;
        }
        this.conn = null; this.render(); return;
      }
    } else {
      // wire tool / pin drag
      if (this.tool === 'wire' || h?.kind === 'pin') {
        const p = this.snapWire(w);
        if (!this.wire) { this.wire = { pts: [p], to: p, start: p, fromPin: h?.kind === 'pin' }; if (h?.kind === 'pin' && this.tool !== 'wire') this.wire.dragStart = true; this.render(); return; }
        const tail = this.wireTail(this.wire.pts[this.wire.pts.length - 1], p);
        this.wire.pts.push(...tail);
        if (this.isConnPoint(p, this.wire.start) && this.wire.pts.length > 1) { this.finishWire(); return; }
        this.render(); return;
      }
      // switches and buttons are operated by clicking while the simulation runs
      if (this.sim && h?.kind === 'part') {
        const p = this.circ.parts.find((x) => x.id === h.id);
        if (p?.type === 'button') { this.pressed.add(p.id); this._simCache = null; this.render(); this.renderProps(); this.drag = { kind: 'button', id: p.id }; this.svg.setPointerCapture(e.pointerId); return; }
        if (p?.type === 'fuse' && this.live?.st.fuse.has(p.id) && !e.shiftKey) { this.replaceFuse(p.id); return; }
        if ((p?.type === 'switch' || p?.type === 'spdt') && e.altKey === false && this.sel.has(p.id) === false && !e.shiftKey) { this.drag = { kind: 'maybeToggle', id: p.id, sx: e.clientX, sy: e.clientY, w, start: w }; this.svg.setPointerCapture(e.pointerId); return; }
      }
    }
    // select / move
    if (h && (h.kind === 'dev' || h.kind === 'part' || h.kind === 'link' || h.kind === 'wire')) {
      if (e.shiftKey || e.ctrlKey) { this.sel.has(h.id) ? this.sel.delete(h.id) : this.sel.add(h.id); }
      else if (!this.sel.has(h.id)) this.sel = new Set([h.id]);
      if (h.kind === 'dev' || h.kind === 'part' || h.kind === 'wire') this.startMove(w, e);
      this.refresh(); this.app.renderRibbon(); return;
    }
    // empty: drag pans the page (a click clears the selection); Shift / Ctrl + drag = selection box
    if (!e.shiftKey && !e.ctrlKey) {
      this.drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: this.view.x, vy: this.view.y, clear: true };
      this.svg.setPointerCapture(e.pointerId); this.svg.style.cursor = 'grabbing'; return;
    }
    if (!e.shiftKey) this.sel.clear();
    this.drag = { kind: 'band', a: [e.clientX - this.svg.getBoundingClientRect().left, e.clientY - this.svg.getBoundingClientRect().top], w0: w };
    this.band = { a: this.drag.a, b: this.drag.a };
    this.svg.setPointerCapture(e.pointerId);
    this.refresh(); this.app.renderRibbon();
  }
  startMove(w, e) {
    const net = this.tab === 'network';
    const items = net ? this.net.devices.filter((d) => this.sel.has(d.id)) : this.circ.parts.filter((p) => this.sel.has(p.id));
    const wires = net ? [] : this.circ.wires.filter((x) => this.sel.has(x.id));
    this.drag = { kind: 'move', w0: w, orig: items.map((d) => [d, d.x, d.y, net ? null : pinPos(d)]), wires: wires.map((x) => [x, clone(x.pts)]), moved: false, before: JSON.stringify(this.data) };
    this.svg.setPointerCapture(e.pointerId);
  }
  move(e) {
    const w = this.toWorld(e);
    this.mouse = w;
    const d = this.drag;
    if (d?.kind === 'pan') { this.view.x = d.vx + e.clientX - d.sx; this.view.y = d.vy + e.clientY - d.sy; this.view.init = true; this.render(); return; }
    if (d?.kind === 'maybeToggle') { if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 4) { this.sel = new Set([d.id]); this.startMove(d.start, e); this.move(e); } return; }
    if (d?.kind === 'move') {
      let dx = w[0] - d.w0[0], dy = w[1] - d.w0[1];
      const g = 10; dx = Math.round(dx / g) * g; dy = Math.round(dy / g) * g;
      if (!dx && !dy && !d.moved) return;
      d.moved = true;
      if (this.tab === 'circuit') {
        for (const [x, pts] of d.wires) x.pts = pts.map(([a, b]) => [a + dx, b + dy]);
        for (const [p, x0, y0, pins0] of d.orig) { const before = pinPos(p); p.x = x0 + dx; p.y = y0 + dy; if (!d.wires.length) this.dragWires(p, before, pinPos(p)); }
      } else for (const [o, x0, y0] of d.orig) { o.x = x0 + dx; o.y = y0 + dy; }
      this._simCache = null;
      this.render(); return;
    }
    if (d?.kind === 'band') {
      const r = this.svg.getBoundingClientRect();
      this.band = { a: d.a, b: [e.clientX - r.left, e.clientY - r.top] };
      const a = d.w0, b = w, x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      const inside = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
      this.sel = new Set(this.tab === 'network' ? this.net.devices.filter((q) => inside(q.x, q.y)).map((q) => q.id)
        : [...this.circ.parts.filter((q) => inside(q.x, q.y)).map((q) => q.id), ...this.circ.wires.filter((q) => q.pts.every((p) => inside(...p))).map((q) => q.id)]);
      this.render(); return;
    }
    if (this.conn) { this.conn.to = w; this.render(); return; }
    if (this.wire) { this.wire.to = w; const p = this.snapWire(w); this.hoverPt = this.isConnPoint(p) ? p : null; this.render(); return; }
    if (this.place) { this.render(); return; }
    if (this.tab === 'circuit' && (this.tool === 'wire')) { const p = this.snapWire(w); const hp = this.isConnPoint(p) ? p : null; if (String(hp) !== String(this.hoverPt)) { this.hoverPt = hp; this.render(); } }
  }
  up(e) {
    const d = this.drag; this.drag = null;
    try { this.svg.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (d?.kind === 'button') { this.pressed.delete(d.id); this._simCache = null; this.render(); this.renderProps(); return; }
    if (d?.kind === 'maybeToggle') { const p = this.circ.parts.find((x) => x.id === d.id); if (p) { p.on = !p.on; this.sel = new Set([p.id]); this.commit(); } return; }
    if (d?.kind === 'move') { if (d.moved) this.commit(); return; }
    if (d?.kind === 'band') { this.band = null; this.render(); this.renderProps(); this.app.renderRibbon(); return; }
    if (d?.kind === 'pan') {
      this.svg.style.cursor = '';
      if (d.clear && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 4 && this.sel.size) { this.sel.clear(); this.refresh(); this.app.renderRibbon(); }
      return;
    }
    if (this.conn?.drag) {
      const h = this.hit(e);
      const a = this.conn.a; this.conn = null;
      // pointer capture retargets the event; find the device under the cursor by position
      const w = this.toWorld(e);
      const dev = h?.kind === 'dev' && h.id !== a ? h.id : this.net.devices.find((x) => { const b = this.devBox(x); return x.id !== a && Math.abs(x.x - w[0]) < b.w / 2 + 10 && Math.abs(x.y - w[1]) < b.h / 2 + 10; })?.id;
      if (dev) this.connect(a, dev); else this.render();
      return;
    }
    if (this.wire?.dragStart) {
      // dragged out of a pin: finish at the release point if it moved, else keep clicking
      const w = this.toWorld(e), p = this.snapWire(w), st = this.wire.start;
      this.wire.dragStart = false;
      if (Math.hypot(p[0] - st[0], p[1] - st[1]) >= 10) { this.wire.pts.push(...this.wireTail(st, p)); if (this.isConnPoint(p, st)) this.finishWire(); else this.render(); }
    }
  }
  dbl(e) {
    if (this.wire) { this.finishWire(); return; }
    const h = this.hit(e); if (!h) return;
    if (this.tab === 'circuit' && h.kind === 'part') {
      const p = this.circ.parts.find((x) => x.id === h.id);
      if (!p || ['ground', 'switch', 'spdt', 'button', 'led', 'voltmeter', 'ammeter'].includes(p.type)) return;
      this.sel = new Set([p.id]); this.renderProps();
      const inp = this.props.querySelector('input[type=text]:not([value="' + CSS.escape(p.name) + '"])') || this.props.querySelectorAll('input[type=text]')[1];
      inp?.focus(); inp?.select();
    }
    if (this.tab === 'network' && h.kind === 'dev') { this.sel = new Set([h.id]); this.renderProps(); const inp = this.props.querySelector('input'); inp?.focus(); inp?.select(); }
  }
  onKey(e) {
    const k = e.key.toLowerCase();
    if (e.key === ' ') { this.space = true; window.addEventListener('keyup', (x) => { if (x.key === ' ') this.space = false; }, { once: true }); e.preventDefault(); return true; }
    if (e.key === 'Escape') {
      if (this.wire) { this.finishWire(); return true; }
      if (this.place) { this.place = null; this.renderLib(); this.render(); return true; }
      if (this.conn || this.traceA) { this.conn = null; this.traceA = null; this.render(); return true; }
      if (this.tool !== 'select') { this.setTool('select'); return true; }
      this.sel.clear(); this.trace = null; this.refresh(); this.app.renderRibbon(); return true;
    }
    if (e.key === 'Enter' && this.wire) { this.finishWire(); return true; }
    if (e.key === 'Delete' || e.key === 'Backspace') { this.del(); return true; }
    if ((e.ctrlKey || e.metaKey) && k === 'd') { e.preventDefault(); this.duplicate(); return true; }
    if ((e.ctrlKey || e.metaKey) && k === 'a') { e.preventDefault(); this.sel = new Set(this.tab === 'network' ? this.net.devices.map((d) => d.id) : [...this.circ.parts.map((p) => p.id), ...this.circ.wires.map((w) => w.id)]); this.refresh(); return true; }
    if (e.ctrlKey || e.metaKey) return false;
    if (e.key === 'F6' || k === 'f') { this.fit(); return true; }
    if (e.key === 'F5') { e.preventDefault(); this.sim = !this.sim; this.refresh(); this.app.renderRibbon(); return true; }
    if (k === 'r') { this.rotate(); return true; }
    if (k === '/' && this.wire) { this.wire.vfirst = !this.wire.vfirst; this.render(); return true; }
    if (k === 'w') { this.setTool(this.tab === 'network' ? 'connect' : 'wire'); return true; }
    if (k === 't' && this.tab === 'network') { this.setTool('trace'); return true; }
    if (k === 'n') { this.setTab('network'); return true; }
    if (k === 'c' && this.tab === 'network') { this.setTab('circuit'); return true; }
    return false;
  }

  // ------------------------------------------------------------ export
  exportMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    const net = this.tab === 'network';
    this.app.contextMenu(r.left, r.bottom + 4, [
      ['PNG image', () => this.exportImage('png')],
      ['SVG drawing', () => this.exportImage('svg')],
      ['Bill of materials (CSV)', () => this.exportBom()],
      ...(net ? [['IP plan (CSV)', () => this.exportIpPlan()]] : [['SPICE netlist (.cir)', () => this.exportSpice()]]),
    ]);
  }
  standaloneSvg() {
    const b = this.bounds() || [0, 0, 100, 100], pad = 30;
    const T = THEME.light;
    const body = this.tab === 'network' ? this.netMarkup({ T, sel: new Set(), live: false }) : this.circMarkup({ T, sel: new Set(), live: false });
    const W = b[2] - b[0] + pad * 2, H = b[3] - b[1] + pad * 2;
    return { W, H, text: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${b[0] - pad} ${b[1] - pad} ${W} ${H}"><defs><filter id="shadow" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="1.5" stdDeviation="2" flood-opacity="0.18"/></filter><radialGradient id="glow"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect x="${b[0] - pad}" y="${b[1] - pad}" width="${W}" height="${H}" fill="#ffffff"/>${body}</svg>` };
  }
  async exportImage(fmt) {
    if (!this.bounds()) { this.app.toast('Nothing to export yet', 'warn'); return; }
    const { W, H, text } = this.standaloneSvg();
    const name = `${this.app.docName} ${this.tab}`;
    if (fmt === 'svg') return this.save(`${name}.svg`, 'svg', new TextEncoder().encode(text));
    const scale = 3;
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
    await img.decode();
    const cv = document.createElement('canvas'); cv.width = Math.round(W * scale); cv.height = Math.round(H * scale);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    const bytes = Uint8Array.from(atob(cv.toDataURL('image/png').split(',')[1]), (c) => c.charCodeAt(0));
    return this.save(`${name}.png`, 'png', bytes);
  }
  csv(rows) { return rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n') + '\r\n'; }
  exportBom() {
    const rows = this.tab === 'network' ? [['Item', 'Quantity'], ...netBom(this.net)] : [['Part', 'Quantity / references'], ...this.circBom()];
    return this.save(`${this.app.docName} ${this.tab} BOM.csv`, 'csv', new TextEncoder().encode(this.csv(rows)));
  }
  exportIpPlan() {
    const rows = [['Name', 'Type', 'IP', 'Prefix', 'Mask', 'Gateway', 'VLAN', 'Notes']];
    for (const d of this.net.devices) rows.push([d.name, spec(d).label, d.ip || '', d.ip ? d.prefix || 24 : '', d.ip ? intToIp(maskOf(+d.prefix || 24)) : '', d.gw || '', d.vlan || 1, d.notes || '']);
    return this.save(`${this.app.docName} IP plan.csv`, 'csv', new TextEncoder().encode(this.csv(rows)));
  }
  exportSpice() { return this.save(`${this.app.docName}.cir`, 'cir', new TextEncoder().encode(spiceNetlist(this.circ, this.app.docName))); }
  async save(name, ext, data) {
    try { const p = await this.app.host.exportFile({ suggestedName: name, ext, data }); if (p) this.app.toast(`Saved ${String(p).split(/[\\/]/).pop()}`); }
    catch (e) { this.app.toast('Could not save: ' + e.message, 'error'); }
  }

  // ------------------------------------------------------------ examples
  exampleNetwork() {
    const n = this.net; n.devices = []; n.links = [];
    const D = (type, name, x, y, extra = {}) => { const d = { id: nid('d'), type, name, x, y, ...extra }; if (spec(d).l3) { d.ip = spec(d).ip; d.prefix = 24; } n.devices.push(d); return d; };
    const L = (a, b, extra = {}) => { const l = { id: nid('l'), a: a.id, b: b.id, media: this.pickMedia(a, b), ...extra }; this.assignPorts(l); n.links.push(l); return l; };
    const inet = D('internet', 'Internet', 0, -360, { isp: 900 }), ont = D('modem', 'ONT', 0, -250), rt = D('router', 'Router', 0, -150);
    const sw = D('poeswitch', 'Core switch', 0, -30), sw2 = D('uswitch', 'Desk switch', -340, 110);
    const nas = D('nas', 'NAS', -120, 120), pr = D('printer', 'Printer', 40, 120), ap1 = D('ap', 'AP office', 190, 110), cam = D('camera', 'Camera door', 330, 110), ap2 = D('ap', 'AP meeting', 470, 20);
    const pcs = [D('pc', 'PC1', -480, 270), D('pc', 'PC2', -340, 270), D('pc', 'PC3', -200, 270)];
    const lap = D('laptop', 'Laptop1', 150, 270), ph = D('mobile', 'Phone1', 260, 270), tv = D('tv', 'Meeting TV', 470, 160);
    L(inet, ont, { len: 1200 }); L(ont, rt, { len: 2 }); L(rt, sw, { len: 3 });
    L(sw, sw2, { len: 25 }); L(sw, nas, { len: 2 }); L(sw, pr, { len: 15 }); L(sw, ap1, { len: 18 }); L(sw, cam, { len: 40 }); L(sw, ap2, { len: 32 });
    for (const p of pcs) L(sw2, p, { len: 3 });
    L(ap1, lap, { media: 'wifi' }); L(ap1, ph, { media: 'wifi' }); L(ap2, tv, { media: 'wifi' });
    autoAddress(n);
    this.sel.clear(); this.commit(); this.fit();
  }
  exampleCircuit() {
    const c = this.circ; c.parts = []; c.wires = [];
    const P = (type, x, y, extra = {}) => { const p = this.addPart(type, [x, y], extra.rot || 0); Object.assign(p, extra); return p; };
    P('battery', -160, 40, { value: '9' });
    P('switch', -100, -60, { on: true });
    P('resistor', 0, -60, { value: '10k' });
    P('npn', 60, -60 + 60, {});
    P('resistor', 70, -150, { value: '330', rot: 1 });
    P('led', 70, -90 - 0, { value: 'green', rot: 1 });
    P('ground', 70, 80);
    P('ground', -160, 100);
    P('voltmeter', 200, 0, { rot: 1 });
    // wires (pins: battery + at (-160,10), − at (-160,70); switch (-130,-60)-(-70,-60); R1 (-30,-60)-(30,-60);
    // Q B (30,0) C (70,-30) E (70,30); R2 vertical (70,-180)-(70,-120); LED (70,-120)-(70,-60); GND (70,80), (-160,100))
    const W = (...pts) => c.wires.push({ id: nid('w'), pts });
    W([-160, 10], [-160, -60], [-130, -60]);
    W([-70, -60], [-30, -60]);
    W([30, -60], [30, 0]);
    W([70, -60], [70, -30]);
    W([70, 30], [70, 80]);
    W([-160, 70], [-160, 100]);
    W([70, -180], [70, -200], [-160, -200], [-160, -60]);
    W([200, -30], [200, -50], [70, -50]);
    W([200, 30], [200, 50], [70, 50]);
    this.sel.clear(); this.commit(); this.fit();
  }
  // NE555 astable: f ≈ 1.44 / ((R1 + 2·R2)·C) = 1.44 / (21 kΩ · 47 µF) ≈ 1.46 Hz
  example555() {
    const c = this.circ; c.parts = []; c.wires = [];
    const P = (type, x, y, extra = {}) => { const p = this.addPart(type, [x, y], extra.rot || 0); Object.assign(p, extra); return p; };
    P('battery', -220, 0, { value: '9', cell: 'pp3' });
    P('ground', -220, 160);
    P('timer', 0, 0);
    P('resistor', 150, -60, { value: '1k', rot: 1 });
    P('resistor', 150, 30, { value: '10k', rot: 1 });
    P('ecap', 150, 120, { value: '47u', rot: 1, vmax: 16 });
    P('resistor', -160, 40, { value: '470', rot: 1 });
    P('led', -160, 100, { value: 'red', rot: 1 });
    P('scope', 240, 110, { span: 3 });
    const W = (...pts) => c.wires.push({ id: nid('w'), pts });
    W([-220, -30], [-220, -120], [150, -120]);
    W([150, -90], [150, -120]);
    W([50, -30], [80, -30], [80, -120]);
    W([-50, 30], [-100, 30], [-100, -120]);
    W([150, -30], [150, 0]);
    W([50, -10], [150, -10]);
    W([150, 60], [150, 90]);
    W([50, 10], [90, 10], [90, 80], [150, 80]);
    W([-50, -10], [-80, -10], [-80, 80], [90, 80]);
    W([-220, 30], [-220, 160], [150, 160]);
    W([150, 150], [150, 160]);
    W([-50, -30], [-120, -30], [-120, 160]);
    W([-50, 10], [-160, 10]);
    W([-160, 130], [-160, 160]);
    W([210, 110], [210, 80], [150, 80]);
    this.live = null; this.sel.clear(); this.commit(); this.fit();
  }
}

function cleanWire(w) {
  const p = [];
  for (const q of w.pts) { const l = p[p.length - 1]; if (l && l[0] === q[0] && l[1] === q[1]) continue; p.push([q[0], q[1]]); }
  for (let i = p.length - 2; i >= 1; i--) { const a = p[i - 1], b = p[i], c = p[i + 1]; if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) p.splice(i, 1); }
  w.pts = p;
}

installLab(Electronics);
installPower(Electronics);
