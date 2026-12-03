// Electronics workspace: a network designer (routers, switches, access points, end devices,
// cabling, IP plan, PoE budget, path trace, bill of materials) and a circuit designer
// (schematic capture with a live DC simulation: modified nodal analysis + Newton–Raphson for
// diodes, LEDs and NPN transistors). Both live in doc.electronics, so they are saved with the
// design and share its undo history.
import { el } from './forms.js';
import { icon } from './icons.js';

// ================================================================ shared helpers
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let idn = 0;
const nid = (p) => `${p}${Date.now().toString(36)}${(idn++).toString(36)}`;
const clone = (o) => JSON.parse(JSON.stringify(o));

const SI = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9, R: 1 };
// "4k7" → 4700, "2.2u" → 2.2e-6, "10M" → 1e7, "0.5" → 0.5
export function parseSI(v) {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').trim().replace(/\s*(ohms?|Ω|F|H|V|A|W)$/i, '');
  let m = s.match(/^([-+]?\d*\.?\d+)([pnuµmkKMGR])(\d*)$/);
  if (m) return parseFloat(m[1] + (m[3] ? '.' + m[3] : '')) * SI[m[2]];
  m = s.match(/^([-+]?\d*\.?\d+(?:e[-+]?\d+)?)$/i);
  return m ? parseFloat(m[1]) : NaN;
}
export function fmtSI(x, unit = '') {
  if (!isFinite(x)) return '—';
  const a = Math.abs(x);
  if (a < 1e-15) return `0 ${unit}`;
  const steps = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
  for (const [f, p] of steps) if (a >= f * 0.9995) { const v = x / f; return `${Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)} ${p}${unit}`; }
  return `${x.toExponential(2)} ${unit}`;
}

const THEME = {
  light: { bg: '#f6f8fb', dot: '#cfd7e2', dot2: '#b2bdcb', fg: '#1c2430', fg2: '#5a6676', card: '#ffffff', cardLine: '#c9d2dd', wire: '#1f6fd6', sel: '#2f8cff', hot: '#ff9f1a', link: '#5c6b7e', err: '#d93a37', warn: '#c98a0c', ok: '#2e9d44', sym: '#253041', pin: '#d93a37', junction: '#1f6fd6' },
  dark: { bg: '#1d2127', dot: '#323943', dot2: '#46505d', fg: '#e3e7ec', fg2: '#a9b2bd', card: '#262b33', cardLine: '#3d4652', wire: '#6fb0ff', sel: '#4f9dff', hot: '#ffb547', link: '#8794a5', err: '#f0524f', warn: '#e3a21a', ok: '#3fb950', sym: '#d6dde6', pin: '#ff7b78', junction: '#6fb0ff' },
};

// ================================================================ network model
// glyphs: 24×24 stroke paths drawn white on the device tile
const G = {
  cloud: 'M7 18h10a4 4 0 00.6-7.95A6 6 0 006.2 9.5 4.3 4.3 0 007 18z',
  modem: 'M4 14h16v5H4z M7 16.5h.01 M10 16.5h.01 M8 14l-2-6 M16 14l2-6',
  router: 'M4 13h16v6H4z M7 16h.01 M10 16h.01 M12 13V9 M8.5 7.5a5 5 0 017 0 M6.3 5.3a8 8 0 0111.4 0',
  firewall: 'M3 6h18v12H3z M3 10h18 M3 14h18 M9 6v4 M15 10v4 M9 14v4',
  switch: 'M3 9h18v7H3z M6 12.5h2 M10 12.5h2 M14 12.5h2 M18 12.5h.01 M7 6l-3 3 M17 6l3 3 M7 19l-3-3 M17 19l3-3',
  ap: 'M6 17h12v3H6z M12 17v-4 M9 10a4.2 4.2 0 016 0 M6.6 7.6a7.6 7.6 0 0110.8 0 M12 13h.01',
  patch: 'M3 9h18v6H3z M6 12h.01 M9 12h.01 M12 12h.01 M15 12h.01 M18 12h.01',
  server: 'M5 3h14v6H5z M5 9h14v6H5z M5 15h14v6H5z M8 6h.01 M8 12h.01 M8 18h.01 M12 6h4 M12 12h4 M12 18h4',
  nas: 'M6 3h12v18H6z M9 7h6 M9 11h6 M12 17h.01',
  pc: 'M3 4h18v12H3z M8 20h8 M12 16v4',
  laptop: 'M5 5h14v10H5z M2 19h20l-2-4H4z',
  printer: 'M7 3h10v5H7z M4 8h16v8H4z M7 13h10v8H7z M17 11h.01',
  camera: 'M3 8h13v8H3z M16 11l5-3v8l-5-3 M7 12h.01',
  phone: 'M5 4h5v16H5z M12 6h7v12h-7z M14 9h3 M14 12h3 M14 15h3',
  tv: 'M3 5h18v12H3z M8 21h8',
  iot: 'M8 8h8v8H8z M10 4v4 M14 4v4 M10 16v4 M14 16v4 M4 10h4 M4 14h4 M16 10h4 M16 14h4',
  phoneMobile: 'M8 3h8v18H8z M11 18h2',
};
export const NET_TYPES = {
  internet: { label: 'Internet', cat: 'WAN', color: '#4c7de8', glyph: 'cloud', ports: Infinity, noIp: true },
  modem: { label: 'Modem / ONT', cat: 'WAN', color: '#4c7de8', glyph: 'modem', ports: 2, noIp: true },
  router: { label: 'Router', cat: 'Core', color: '#2f80ed', glyph: 'router', ports: 5, l3: true, wifi: true, ip: '192.168.1.1' },
  firewall: { label: 'Firewall', cat: 'Core', color: '#d24a4a', glyph: 'firewall', ports: 8, l3: true, ip: '10.0.0.1' },
  switch: { label: 'Switch', cat: 'Core', color: '#2e9d6e', glyph: 'switch', ports: 24, managed: true },
  poeswitch: { label: 'PoE switch', cat: 'Core', color: '#1c7f55', glyph: 'switch', ports: 16, managed: true, poeBudget: 150 },
  ap: { label: 'Wi-Fi access point', cat: 'Core', color: '#7f6df2', glyph: 'ap', ports: 1, wifi: true, poeDraw: 13 },
  patch: { label: 'Patch panel', cat: 'Core', color: '#6b7787', glyph: 'patch', ports: 24, passive: true, noIp: true },
  server: { label: 'Server', cat: 'Devices', color: '#3d4b5e', glyph: 'server', ports: 2, static: true },
  nas: { label: 'NAS', cat: 'Devices', color: '#3d4b5e', glyph: 'nas', ports: 2, static: true },
  pc: { label: 'Desktop PC', cat: 'Devices', color: '#56657a', glyph: 'pc', ports: 1 },
  laptop: { label: 'Laptop', cat: 'Devices', color: '#56657a', glyph: 'laptop', ports: 1, client: true },
  mobile: { label: 'Phone / tablet', cat: 'Devices', color: '#56657a', glyph: 'phoneMobile', ports: 0, client: true },
  printer: { label: 'Printer', cat: 'Devices', color: '#8a6d3b', glyph: 'printer', ports: 1, static: true },
  camera: { label: 'IP camera', cat: 'Devices', color: '#8a6d3b', glyph: 'camera', ports: 1, poeDraw: 6.5, static: true },
  voip: { label: 'VoIP phone', cat: 'Devices', color: '#8a6d3b', glyph: 'phone', ports: 2, poeDraw: 5 },
  tv: { label: 'Smart TV', cat: 'Devices', color: '#56657a', glyph: 'tv', ports: 1, client: true },
  iot: { label: 'IoT device', cat: 'Devices', color: '#56657a', glyph: 'iot', ports: 1, client: true },
};
const MEDIA = { cat6: { label: 'Cat6 copper', max: 100, speed: '1 Gb/s' }, cat6a: { label: 'Cat6a copper', max: 100, speed: '10 Gb/s' }, cat5e: { label: 'Cat5e copper', max: 100, speed: '1 Gb/s' }, fibre: { label: 'Fibre (OM4)', max: 400, speed: '10 Gb/s' }, wifi: { label: 'Wi-Fi', max: 50, speed: 'up to 1.2 Gb/s' } };
const VLAN_COL = ['#5c6b7e', '#2f80ed', '#2e9d6e', '#d9822b', '#9b59b6', '#d24a4a', '#16a3b8', '#b8860b'];

const ipToInt = (s) => { const p = String(s || '').trim().split('.'); if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || +x > 255)) return null; return ((+p[0] << 24) >>> 0) + (+p[1] << 16) + (+p[2] << 8) + +p[3]; };
const intToIp = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255].join('.');
const maskOf = (prefix) => (prefix <= 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0);
const sameNet = (a, b, prefix) => ((ipToInt(a) & maskOf(prefix)) >>> 0) === ((ipToInt(b) & maskOf(prefix)) >>> 0);

const DEV_W = 96, DEV_H = 74;

function netAdj(net) {
  const adj = new Map(net.devices.map((d) => [d.id, []]));
  for (const l of net.links) { if (adj.has(l.a) && adj.has(l.b)) { adj.get(l.a).push([l.b, l]); adj.get(l.b).push([l.a, l]); } }
  return adj;
}
function netPath(net, a, b) {
  const adj = netAdj(net), prev = new Map([[a, null]]), q = [a];
  while (q.length) { const c = q.shift(); if (c === b) break; for (const [n, l] of adj.get(c) || []) if (!prev.has(n)) { prev.set(n, [c, l]); q.push(n); } }
  if (!prev.has(b)) return null;
  const devs = [b], links = [];
  for (let c = b; prev.get(c); c = prev.get(c)[0]) { links.push(prev.get(c)[1].id); devs.push(prev.get(c)[0]); }
  return { devs: devs.reverse(), links: links.reverse() };
}
export function portsUsed(net, d) { return net.links.filter((l) => (l.a === d.id || l.b === d.id) && l.media !== 'wifi').length; }
const devPorts = (d) => (d.ports ?? NET_TYPES[d.type]?.ports ?? 1);

export function netIssues(net) {
  const out = [];
  const byId = new Map(net.devices.map((d) => [d.id, d]));
  const T = (d) => NET_TYPES[d.type] || {};
  for (const d of net.devices) {
    const used = portsUsed(net, d), ports = devPorts(d);
    if (used > ports) out.push({ level: 'err', msg: `${d.name} needs ${used} ports but has ${ports}`, ids: [d.id] });
    if (!net.links.some((l) => l.a === d.id || l.b === d.id)) out.push({ level: 'warn', msg: `${d.name} is not connected`, ids: [d.id] });
  }
  for (const l of net.links) {
    const a = byId.get(l.a), b = byId.get(l.b); if (!a || !b) continue;
    const m = MEDIA[l.media] || MEDIA.cat6;
    if (l.media === 'wifi' && !T(a).wifi && !T(b).wifi) out.push({ level: 'err', msg: `Wi-Fi link ${a.name} – ${b.name}: neither end is an access point or Wi-Fi router`, ids: [l.id] });
    if (l.media !== 'wifi' && (T(a).ports === 0 || T(b).ports === 0)) out.push({ level: 'err', msg: `${T(a).ports === 0 ? a.name : b.name} has no Ethernet port — use Wi-Fi`, ids: [l.id] });
    if ((+l.len || 0) > m.max) out.push({ level: 'warn', msg: `${a.name} – ${b.name}: ${l.len} m is over the ${m.max} m limit for ${m.label}`, ids: [l.id] });
  }
  // IP plan
  const seen = new Map();
  for (const d of net.devices) {
    if (T(d).noIp || !d.ip) continue;
    if (ipToInt(d.ip) == null) { out.push({ level: 'err', msg: `${d.name}: "${d.ip}" is not a valid IPv4 address`, ids: [d.id] }); continue; }
    if (seen.has(d.ip)) out.push({ level: 'err', msg: `IP ${d.ip} is used by ${seen.get(d.ip).name} and ${d.name}`, ids: [d.id, seen.get(d.ip).id] }); else seen.set(d.ip, d);
    const pre = +d.prefix || 24;
    if (d.gw && ipToInt(d.gw) != null && !sameNet(d.ip, d.gw, pre)) out.push({ level: 'err', msg: `${d.name}: gateway ${d.gw} is outside its subnet ${intToIp(ipToInt(d.ip) & maskOf(pre))}/${pre}`, ids: [d.id] });
    if (!T(d).l3 && !d.gw && net.devices.some((x) => T(x).l3)) out.push({ level: 'warn', msg: `${d.name} has no default gateway`, ids: [d.id] });
  }
  for (const d of net.devices) if (!T(d).noIp && !T(d).passive && !d.ip && !T(d).managed) out.push({ level: 'info', msg: `${d.name} has no IP address (Auto IP fills these in)`, ids: [d.id] });
  // PoE
  const adj = netAdj(net);
  for (const d of net.devices) {
    const draw = T(d).poeDraw; if (!draw || d.powered === 'adapter') continue;
    const up = (adj.get(d.id) || []).filter(([, l]) => l.media !== 'wifi' && !l.media?.startsWith('fibre')).map(([n]) => byId.get(n));
    if (up.length && !up.some((u) => (u.poeBudget ?? T(u).poeBudget))) out.push({ level: 'warn', msg: `${d.name} needs PoE (${draw} W) but ${up[0].name} has none — use a PoE switch or injector`, ids: [d.id] });
  }
  for (const s of net.devices) {
    const budget = s.poeBudget ?? T(s).poeBudget; if (!budget) continue;
    const load = (adj.get(s.id) || []).filter(([, l]) => l.media !== 'wifi').map(([n]) => byId.get(n)).filter((x) => x && T(x).poeDraw && x.powered !== 'adapter').reduce((a, x) => a + T(x).poeDraw, 0);
    if (load > budget) out.push({ level: 'err', msg: `${s.name}: PoE load ${load} W is over its ${budget} W budget`, ids: [s.id] });
  }
  // internet reachability
  const wan = net.devices.filter((d) => d.type === 'internet');
  if (wan.length) {
    const reach = new Set(); const q = wan.map((w) => w.id); q.forEach((x) => reach.add(x));
    while (q.length) { const c = q.shift(); for (const [n] of adj.get(c) || []) if (!reach.has(n)) { reach.add(n); q.push(n); } }
    const cut = net.devices.filter((d) => !reach.has(d.id) && net.links.some((l) => l.a === d.id || l.b === d.id));
    if (cut.length) out.push({ level: 'warn', msg: `${cut.length} device${cut.length > 1 ? 's' : ''} cannot reach the Internet`, ids: cut.map((d) => d.id) });
  }
  return out;
}

// Assign addresses: each router/firewall serves the devices behind it (not through another L3 box).
export function autoAddress(net) {
  const byId = new Map(net.devices.map((d) => [d.id, d])), adj = netAdj(net);
  const T = (d) => NET_TYPES[d.type] || {};
  let n = 0;
  for (const r of net.devices.filter((d) => T(d).l3)) {
    if (ipToInt(r.ip) == null) r.ip = T(r).ip || '192.168.1.1';
    const pre = +r.prefix || 24; r.prefix = pre;
    const base = (ipToInt(r.ip) & maskOf(pre)) >>> 0, size = 2 ** (32 - pre);
    const used = new Set(net.devices.filter((d) => d.ip && sameNet(d.ip, r.ip, pre)).map((d) => d.ip));
    const next = (from) => { for (let i = from; i < size - 1; i++) { const ip = intToIp(base + i); if (!used.has(ip)) { used.add(ip); return ip; } } return null; };
    const seen = new Set([r.id]), q = [r.id], lan = [];
    while (q.length) {
      const c = q.shift();
      for (const [m] of adj.get(c) || []) {
        if (seen.has(m)) continue; seen.add(m);
        const d = byId.get(m); if (!d || T(d).l3 || T(d).noIp && d.type !== 'patch') continue;
        if (d.type === 'internet' || d.type === 'modem') continue;
        lan.push(d); q.push(m);
      }
    }
    for (const d of lan) {
      if (T(d).noIp || T(d).passive) continue;
      const ok = d.ip && ipToInt(d.ip) != null && sameNet(d.ip, r.ip, pre) && net.devices.filter((x) => x.ip === d.ip).length === 1;
      if (!ok) { if (d.ip) used.delete(d.ip); d.ip = next(T(d).managed || d.type === 'ap' ? 2 : T(d).static ? 10 : 100); n++; }
      d.prefix = pre; d.gw = r.ip;
    }
  }
  return n;
}

// ================================================================ circuit model
// Symbols are drawn in local coordinates (grid 10) — pins listed as [x, y, name].
const LED_COL = { red: ['#ff3b30', 1.9], orange: ['#ff9500', 2.0], yellow: ['#ffd60a', 2.1], green: ['#34c759', 2.2], blue: ['#0a84ff', 3.0], white: ['#f5f7ff', 3.0] };
export const PARTS = {
  resistor: { label: 'Resistor', cat: 'Passive', prefix: 'R', unit: 'Ω', value: '1k', pins: [[-30, 0, '1'], [30, 0, '2']] },
  pot: { label: 'Potentiometer', cat: 'Passive', prefix: 'RV', unit: 'Ω', value: '10k', pins: [[-30, 0, '1'], [30, 0, '3'], [0, -30, 'W']], extra: { pos: 0.5 } },
  capacitor: { label: 'Capacitor', cat: 'Passive', prefix: 'C', unit: 'F', value: '100n', pins: [[-30, 0, '1'], [30, 0, '2']] },
  inductor: { label: 'Inductor', cat: 'Passive', prefix: 'L', unit: 'H', value: '10m', pins: [[-30, 0, '1'], [30, 0, '2']] },
  diode: { label: 'Diode', cat: 'Semiconductor', prefix: 'D', unit: '', value: '1N4148', pins: [[-30, 0, 'A'], [30, 0, 'K']] },
  led: { label: 'LED', cat: 'Semiconductor', prefix: 'LED', unit: '', value: 'red', pins: [[-30, 0, 'A'], [30, 0, 'K']] },
  npn: { label: 'NPN transistor', cat: 'Semiconductor', prefix: 'Q', unit: '', value: '2N2222', pins: [[-30, 0, 'B'], [10, -30, 'C'], [10, 30, 'E']], extra: { beta: 150 } },
  battery: { label: 'Battery / DC supply', cat: 'Sources', prefix: 'B', unit: 'V', value: '9', pins: [[0, -30, '+'], [0, 30, '−']] },
  vcc: { label: 'Supply rail (+V)', cat: 'Sources', prefix: 'VCC', unit: 'V', value: '5', pins: [[0, 10, '+']] },
  ground: { label: 'Ground', cat: 'Sources', prefix: 'GND', unit: '', value: '', pins: [[0, 0, '0']], noName: true },
  switch: { label: 'Switch', cat: 'Controls', prefix: 'SW', unit: '', value: 'SPST', pins: [[-30, 0, '1'], [30, 0, '2']], extra: { on: false } },
  button: { label: 'Push button', cat: 'Controls', prefix: 'SW', unit: '', value: 'momentary', pins: [[-30, 0, '1'], [30, 0, '2']] },
  lamp: { label: 'Lamp', cat: 'Outputs', prefix: 'LP', unit: 'Ω', value: '24', pins: [[-30, 0, '1'], [30, 0, '2']] },
  motor: { label: 'DC motor', cat: 'Outputs', prefix: 'M', unit: 'Ω', value: '10', pins: [[-30, 0, '+'], [30, 0, '−']] },
  buzzer: { label: 'Buzzer', cat: 'Outputs', prefix: 'BZ', unit: 'Ω', value: '100', pins: [[-30, 0, '+'], [30, 0, '−']] },
  voltmeter: { label: 'Voltmeter', cat: 'Meters', prefix: 'VM', unit: '', value: 'DC V', pins: [[-30, 0, '+'], [30, 0, '−']] },
  ammeter: { label: 'Ammeter', cat: 'Meters', prefix: 'AM', unit: '', value: 'DC A', pins: [[-30, 0, '+'], [30, 0, '−']] },
  ic: { label: 'IC / module', cat: 'Other', prefix: 'U', unit: '', value: 'IC', pins: null, extra: { n: 8, pinNames: '' } },
  header: { label: 'Connector', cat: 'Other', prefix: 'J', unit: '', value: '', pins: null, extra: { n: 2 } },
};
function partPins(p) {
  const def = PARTS[p.type];
  if (def.pins) return def.pins;
  const n = Math.max(1, Math.min(40, Math.round(+p.n || def.extra.n)));
  if (p.type === 'header') return Array.from({ length: n }, (_, i) => [-20, (i - (n - 1) / 2) * 20, String(i + 1)].map((v, k) => (k === 1 ? Math.round(v / 10) * 10 : v)));
  const names = String(p.pinNames || '').split(',').map((s) => s.trim());
  const half = Math.ceil(n / 2), out = [];
  for (let i = 0; i < n; i++) {
    const left = i < half, row = left ? i : n - 1 - i;
    out.push([left ? -50 : 50, (row - (half - 1) / 2) * 20, names[i] || String(i + 1)].map((v, k) => (k === 1 ? Math.round(v / 10) * 10 : v)));
  }
  return out;
}
const rotP = ([x, y], r) => { for (let i = 0; i < ((r % 4) + 4) % 4; i++) [x, y] = [-y, x]; return [x, y]; };
export function pinPos(p) { return partPins(p).map((pin) => { const [x, y] = rotP(pin, p.rot || 0); return [p.x + x, p.y + y]; }); }
const key = (x, y) => `${Math.round(x)},${Math.round(y)}`;
function onSeg(p, a, b) {
  if (a[0] === b[0]) return p[0] === a[0] && p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);
  if (a[1] === b[1]) return p[1] === a[1] && p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]);
  const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
  if (t < 0 || t > 1) return false;
  return Math.hypot(a[0] + t * (b[0] - a[0]) - p[0], a[1] + t * (b[1] - a[1]) - p[1]) < 0.5;
}

// connectivity: union-find over pin positions and wire vertices (T-junctions on wire segments too)
export function netlist(c) {
  const par = new Map();
  const find = (k) => { if (!par.has(k)) par.set(k, k); while (par.get(k) !== k) { par.set(k, par.get(par.get(k))); k = par.get(k); } return k; };
  const uni = (a, b) => { const x = find(a), y = find(b); if (x !== y) par.set(x, y); };
  const pts = [];
  for (const p of c.parts) for (const q of pinPos(p)) { find(key(...q)); pts.push(q); }
  for (const w of c.wires) for (const q of w.pts) pts.push(q);
  for (const w of c.wires) for (let i = 1; i < w.pts.length; i++) uni(key(...w.pts[i - 1]), key(...w.pts[i]));
  for (const w of c.wires) for (let i = 1; i < w.pts.length; i++) for (const q of pts) if (onSeg(q, w.pts[i - 1], w.pts[i])) uni(key(...q), key(...w.pts[i - 1]));
  // count connections per point (for junction dots and unconnected pins)
  const deg = new Map();
  const bump = (k) => deg.set(k, (deg.get(k) || 0) + 1);
  for (const p of c.parts) for (const q of pinPos(p)) bump(key(...q));
  for (const w of c.wires) {
    bump(key(...w.pts[0])); bump(key(...w.pts[w.pts.length - 1]));
    for (let i = 1; i < w.pts.length - 1; i++) { bump(key(...w.pts[i])); bump(key(...w.pts[i])); }
    for (let i = 1; i < w.pts.length; i++) for (const k of new Set(pts.map((q) => key(...q)))) { const q = k.split(',').map(Number); if (k !== key(...w.pts[i - 1]) && k !== key(...w.pts[i]) && onSeg(q, w.pts[i - 1], w.pts[i])) { bump(k); bump(k); } }
  }
  const nodeOf = (q) => find(key(...q));
  return { nodeOf, deg };
}

// ---------------------------------------------------------------- DC simulation
const VT = 0.025852;
function diodeModel(p) {
  if (p.type === 'led') { const vf = (LED_COL[p.value] || LED_COL.red)[1]; const n = 2; return { n, Is: 0.02 / Math.exp(vf / (n * VT)) }; }
  return { n: 1.8, Is: 0.005 / Math.exp(0.7 / (1.8 * VT)) }; // ≈0.7 V at 5 mA
}
function pnjlim(vnew, vold, nVt) {
  const vcrit = nVt * Math.log(nVt / (Math.SQRT2 * 1e-14));
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * nVt) {
    if (vold > 0) { const arg = 1 + (vnew - vold) / nVt; vnew = arg > 0 ? vold + nVt * Math.log(arg) : vcrit; } else vnew = nVt * Math.log(vnew / nVt);
  }
  return vnew;
}
function solveLinear(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-18) return null;
    [A[c], A[piv]] = [A[piv], A[c]]; [b[c], b[piv]] = [b[piv], b[c]];
    for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; if (!f) continue; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / A[r][r]; }
  return x;
}
// → {ok, V: Map node→volts, parts: Map id→{i, v, p}, nodeOfPin(part, k), warnings, error}
export function simulate(c, pressed = new Set()) {
  const { nodeOf } = netlist(c);
  const pins = new Map(c.parts.map((p) => [p.id, pinPos(p).map(nodeOf)]));
  // reference node: grounds, else the − of the first battery
  let ref = null;
  const gnds = c.parts.filter((p) => p.type === 'ground');
  if (gnds.length) ref = pins.get(gnds[0].id)[0];
  else { const b = c.parts.find((p) => p.type === 'battery'); if (b) ref = pins.get(b.id)[1]; }
  if (ref == null) return { ok: false, error: c.parts.length ? 'Add a ground or a battery to simulate' : '', V: new Map(), parts: new Map(), warnings: [] };
  const alias = new Map();
  for (const g of gnds) alias.set(pins.get(g.id)[0], ref);
  const nd = (k) => alias.get(k) ?? k;
  const idx = new Map(); let n = 0;
  for (const p of c.parts) for (const k of pins.get(p.id)) { const kk = nd(k); if (kk !== ref && !idx.has(kk)) idx.set(kk, n++); }
  const I = (k) => { const kk = nd(k); return kk === ref ? -1 : idx.get(kk); };
  const vsrc = []; // {p, a, b, v}
  const lin = []; // {a, b, g, p}
  const nl = []; // nonlinear
  for (const p of c.parts) {
    const k = pins.get(p.id), val = parseSI(p.value);
    switch (p.type) {
      case 'resistor': case 'lamp': case 'motor': case 'buzzer': lin.push({ a: I(k[0]), b: I(k[1]), g: 1 / Math.max(1e-3, isFinite(val) ? val : 1e3), p }); break;
      case 'pot': { const R = Math.max(1e-3, isFinite(val) ? val : 1e4), t = Math.min(1, Math.max(0, +(p.pos ?? 0.5))); lin.push({ a: I(k[0]), b: I(k[2]), g: 1 / Math.max(1e-3, R * t), p, part: 'a' }); lin.push({ a: I(k[2]), b: I(k[1]), g: 1 / Math.max(1e-3, R * (1 - t)), p, part: 'b' }); break; }
      case 'capacitor': lin.push({ a: I(k[0]), b: I(k[1]), g: 1e-12, p }); break;
      case 'inductor': lin.push({ a: I(k[0]), b: I(k[1]), g: 1e3, p }); break;
      case 'switch': lin.push({ a: I(k[0]), b: I(k[1]), g: p.on ? 1e3 : 1e-12, p }); break;
      case 'button': lin.push({ a: I(k[0]), b: I(k[1]), g: pressed.has(p.id) ? 1e3 : 1e-12, p }); break;
      case 'voltmeter': lin.push({ a: I(k[0]), b: I(k[1]), g: 1e-7, p }); break;
      case 'battery': vsrc.push({ p, a: I(k[0]), b: I(k[1]), v: isFinite(val) ? val : 0, rs: 0.05 }); break;
      case 'vcc': vsrc.push({ p, a: I(k[0]), b: -1, v: isFinite(val) ? val : 0, rs: 0 }); break;
      case 'ammeter': vsrc.push({ p, a: I(k[0]), b: I(k[1]), v: 0, rs: 0 }); break;
      case 'diode': case 'led': nl.push({ p, a: I(k[0]), b: I(k[1]), m: diodeModel(p), vd: 0 }); break;
      case 'npn': nl.push({ p, npn: true, B: I(k[0]), C: I(k[1]), E: I(k[2]), beta: +(p.beta || 150), vbe: 0, vbc: 0 }); break;
      default: break;
    }
  }
  const N = n + vsrc.length;
  let x = new Array(N).fill(0);
  const v = (i) => (i < 0 ? 0 : x[i]);
  const gmin = 1e-12;
  let iter = 0, conv = false;
  for (; iter < 300 && !conv; iter++) {
    const A = Array.from({ length: N }, () => new Array(N).fill(0)), b = new Array(N).fill(0);
    const G = (a, c2, g) => { if (a >= 0) A[a][a] += g; if (c2 >= 0) A[c2][c2] += g; if (a >= 0 && c2 >= 0) { A[a][c2] -= g; A[c2][a] -= g; } };
    const Ieq = (a, c2, i) => { if (a >= 0) b[a] -= i; if (c2 >= 0) b[c2] += i; }; // current i flowing a→c2 through the element
    for (let i = 0; i < n; i++) A[i][i] += gmin;
    for (const e of lin) G(e.a, e.b, e.g);
    vsrc.forEach((s, j) => { const r = n + j; if (s.a >= 0) { A[s.a][r] += 1; A[r][s.a] += 1; } if (s.b >= 0) { A[s.b][r] -= 1; A[r][s.b] -= 1; } A[r][r] -= s.rs; b[r] = s.v; });
    for (const d of nl) {
      if (!d.npn) {
        const { n: nn, Is } = d.m, nVt = nn * VT;
        const vd = d.vd, ex = Math.exp(Math.min(vd / nVt, 80));
        const id = Is * (ex - 1), gd = Is * ex / nVt + gmin;
        G(d.a, d.b, gd); Ieq(d.a, d.b, id - gd * vd);
      } else {
        const Is = 1e-14, bf = d.beta, br = 1;
        const ebe = Math.exp(Math.min(d.vbe / VT, 80)), ebc = Math.exp(Math.min(d.vbc / VT, 80));
        const If = Is * (ebe - 1), Ir = Is * (ebc - 1), gf = Is * ebe / VT, gr = Is * ebc / VT;
        // terminal currents (into the device): Ic = If - Ir - Ir/br ; Ib = If/bf + Ir/br ; Ie = -(Ic+Ib)
        const Ic = If - Ir * (1 + 1 / br), Ib = If / bf + Ir / br;
        // linearise: Ic(vbe, vbc), Ib(vbe, vbc)
        const dIc_dvbe = gf, dIc_dvbc = -gr * (1 + 1 / br), dIb_dvbe = gf / bf, dIb_dvbc = gr / br;
        const stamp = (row, i0, dvbe, dvbc) => {
          // current i0 + dvbe*(Vb-Ve - vbe) + dvbc*(Vb-Vc - vbc) leaves node `row` into the device
          const cst = i0 - dvbe * d.vbe - dvbc * d.vbc;
          if (row < 0) return;
          if (d.B >= 0) A[row][d.B] += dvbe + dvbc;
          if (d.E >= 0) A[row][d.E] -= dvbe;
          if (d.C >= 0) A[row][d.C] -= dvbc;
          b[row] -= cst;
        };
        stamp(d.C, Ic, dIc_dvbe, dIc_dvbc);
        stamp(d.B, Ib, dIb_dvbe, dIb_dvbc);
        stamp(d.E, -(Ic + Ib), -(dIc_dvbe + dIb_dvbe), -(dIc_dvbc + dIb_dvbc));
        for (const [p1, p2] of [[d.B, d.E], [d.B, d.C], [d.C, d.E]]) G(p1, p2, gmin);
      }
    }
    const xn = solveLinear(A, b);
    if (!xn) return { ok: false, error: 'The circuit could not be solved (a loop of ideal sources or switches?)', V: new Map(), parts: new Map(), warnings: [] };
    let dmax = 0;
    for (let i = 0; i < N; i++) dmax = Math.max(dmax, Math.abs(xn[i] - x[i]));
    x = xn;
    conv = dmax < 1e-7 && iter > 0;
    for (const d of nl) {
      if (!d.npn) { const nv = v(d.a) - v(d.b), nVt = d.m.n * VT; const lim = pnjlim(nv, d.vd, nVt); if (Math.abs(lim - nv) > 1e-9) conv = false; d.vd = lim; }
      else {
        const nbe = v(d.B) - v(d.E), nbc = v(d.B) - v(d.C);
        const lbe = pnjlim(nbe, d.vbe, VT), lbc = pnjlim(nbc, d.vbc, VT);
        if (Math.abs(lbe - nbe) > 1e-9 || Math.abs(lbc - nbc) > 1e-9) conv = false;
        d.vbe = lbe; d.vbc = lbc;
      }
    }
  }
  const V = new Map([[ref, 0]]);
  for (const [k, i] of idx) V.set(k, x[i]);
  for (const [a, r] of alias) V.set(a, V.get(r) ?? 0);
  const res = new Map();
  const warnings = [];
  for (const e of lin) {
    const vv = v(e.a) - v(e.b), i = vv * e.g;
    const prev = res.get(e.p.id);
    if (e.p.type === 'pot') { const r = prev || { i: 0, v: 0, p: 0 }; r.p += vv * i; if (e.part === 'a') { r.i = i; } r.v = v(I(pins.get(e.p.id)[0])) - v(I(pins.get(e.p.id)[1])); res.set(e.p.id, r); }
    else res.set(e.p.id, { i, v: vv, p: vv * i });
  }
  vsrc.forEach((s, j) => { const i = -x[n + j]; const vv = v(s.a) - v(s.b); res.set(s.p.id, { i, v: vv, p: vv * i }); });
  for (const d of nl) {
    if (!d.npn) { const vv = v(d.a) - v(d.b), i = d.m.Is * (Math.exp(Math.min(vv / (d.m.n * VT), 80)) - 1); res.set(d.p.id, { i, v: vv, p: vv * i }); }
    else {
      const Is = 1e-14, vbe = v(d.B) - v(d.E), vbc = v(d.B) - v(d.C);
      const If = Is * (Math.exp(Math.min(vbe / VT, 80)) - 1), Ir = Is * (Math.exp(Math.min(vbc / VT, 80)) - 1);
      const ic = If - 2 * Ir, ib = If / d.beta + Ir, vce = v(d.C) - v(d.E);
      res.set(d.p.id, { i: ic, ib, v: vce, p: ic * vce + ib * vbe, sat: vce < 0.25 && ic > 1e-4 });
    }
  }
  // warnings
  for (const p of c.parts) {
    const r = res.get(p.id); if (!r) continue;
    if (p.type === 'battery' && Math.abs(r.i) > 5) warnings.push({ level: 'err', msg: `Short circuit across ${p.name} (${fmtSI(Math.abs(r.i), 'A')})`, ids: [p.id] });
    if (p.type === 'vcc' && Math.abs(r.i) > 5) warnings.push({ level: 'err', msg: `Short circuit on ${p.name} rail`, ids: [p.id] });
    if (p.type === 'led' && r.i > 0.03) warnings.push({ level: 'err', msg: `${p.name} would burn out: ${fmtSI(r.i, 'A')} (max ≈ 20 mA) — add a series resistor`, ids: [p.id] });
    if (p.type === 'led' && r.v < -5) warnings.push({ level: 'warn', msg: `${p.name} is reverse-biased by ${fmtSI(-r.v, 'V')} (max ≈ 5 V)`, ids: [p.id] });
    if ((p.type === 'resistor' || p.type === 'pot') && Math.abs(r.p) > (+p.watts || 0.25)) warnings.push({ level: 'warn', msg: `${p.name} dissipates ${fmtSI(Math.abs(r.p), 'W')} — more than its ${+p.watts || 0.25} W rating`, ids: [p.id] });
    if (p.type === 'npn' && r.i > 0.6) warnings.push({ level: 'err', msg: `${p.name} collector current ${fmtSI(r.i, 'A')} is over its 600 mA limit`, ids: [p.id] });
  }
  return { ok: true, conv, iter, V, parts: res, warnings, pinNode: (p, k) => nd(pins.get(p.id)?.[k]) };
}

export function circuitIssues(c) {
  const out = [];
  const { deg } = netlist(c);
  for (const p of c.parts) {
    if (p.type === 'ground' || p.type === 'ic' || p.type === 'header') continue;
    const pp = pinPos(p), names = partPins(p);
    const open = pp.map((q, i) => ((deg.get(key(...q)) || 0) < 2 ? names[i][2] : null)).filter(Boolean);
    if (open.length) out.push({ level: 'warn', msg: `${p.name}: pin${open.length > 1 ? 's' : ''} ${open.join(', ')} not connected`, ids: [p.id] });
  }
  return out;
}

export function spiceNetlist(c, title) {
  const { nodeOf } = netlist(c);
  const gnds = new Set(c.parts.filter((p) => p.type === 'ground').map((p) => nodeOf(pinPos(p)[0])));
  const names = new Map(); let k = 1;
  const N = (q) => { const n = nodeOf(q); if (gnds.has(n)) return '0'; if (!names.has(n)) names.set(n, String(k++)); return names.get(n); };
  const lines = [`* ${title} — exported from LinesCAD`];
  let models = new Set();
  for (const p of c.parts) {
    const q = pinPos(p).map(N), nm = String(p.name || p.id).replace(/\s+/g, '_');
    switch (p.type) {
      case 'resistor': case 'lamp': case 'motor': case 'buzzer': lines.push(`R${nm} ${q[0]} ${q[1]} ${p.value}`); break;
      case 'pot': { const R = parseSI(p.value), t = +(p.pos ?? 0.5); lines.push(`R${nm}a ${q[0]} ${q[2]} ${Math.max(1e-3, R * t)}`, `R${nm}b ${q[2]} ${q[1]} ${Math.max(1e-3, R * (1 - t))}`); break; }
      case 'capacitor': lines.push(`C${nm} ${q[0]} ${q[1]} ${p.value}`); break;
      case 'inductor': lines.push(`L${nm} ${q[0]} ${q[1]} ${p.value}`); break;
      case 'diode': lines.push(`D${nm} ${q[0]} ${q[1]} D1N4148`); models.add('.model D1N4148 D(Is=2.52n Rs=0.568 N=1.752)'); break;
      case 'led': lines.push(`D${nm} ${q[0]} ${q[1]} LED_${p.value}`); models.add(`.model LED_${p.value} D(Is=1e-19 N=2 Rs=2)`); break;
      case 'npn': lines.push(`Q${nm} ${q[1]} ${q[0]} ${q[2]} QNPN`); models.add(`.model QNPN NPN(Is=1e-14 Bf=${+(p.beta || 150)})`); break;
      case 'battery': lines.push(`V${nm} ${q[0]} ${q[1]} DC ${parseSI(p.value)}`); break;
      case 'vcc': lines.push(`V${nm} ${q[0]} 0 DC ${parseSI(p.value)}`); break;
      case 'ammeter': lines.push(`V${nm} ${q[0]} ${q[1]} DC 0`); break;
      case 'switch': lines.push(`R${nm} ${q[0]} ${q[1]} ${p.on ? '1m' : '1T'}`); break;
      case 'button': lines.push(`R${nm} ${q[0]} ${q[1]} 1T`); break;
      default: break;
    }
  }
  return [...lines, ...models, '.op', '.end', ''].join('\n');
}

// ================================================================ workspace UI
export class Electronics {
  constructor(app, mount) {
    this.app = app;
    this.tab = 'network';
    this.sel = new Set();
    this.tool = 'select';
    this.place = null; // {kind:'dev'|'part', type, rot}
    this.views = { network: { x: 0, y: 0, k: 1, init: false }, circuit: { x: 0, y: 0, k: 1.6, init: false } };
    this.sim = true;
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
        btn('circuit', 'Circuit', () => this.setTab('circuit'), { on: !net, title: 'Circuit designer: schematic with a live DC simulation' })),
    );
    if (net) {
      r.append(
        group('Tools', t('select', 'Select', 'select', 'Select and move (Esc)', 'select'), t('connect', 'Connect', 'connect', 'Connect two devices with a cable (W) — or drag from a device\'s blue dot'),
          t('trace', 'Trace', 'trace', 'Trace the path between two devices (T)', 'measure')),
        group('Plan', btn('params', 'Auto IP', () => this.autoIp(), { title: 'Give every device behind a router an address, mask and gateway' }),
          btn('interference', 'Check', () => this.showIssues(), { title: 'Check ports, cabling limits, PoE budget, IP plan and Internet reachability' })),
      );
    } else {
      r.append(
        group('Tools', t('select', 'Select', 'select', 'Select and move (Esc). Drag from a pin to draw a wire.', 'select'), t('wire', 'Wire', 'wire', 'Draw wires (W): click points, click a pin or double-click to finish, / flips the bend', 'poly'),
          btn('move', 'Rotate', () => this.rotate(), { disabled: !this.sel.size && !this.place, title: 'Rotate the selection 90° (R)' })),
        group('Simulate', btn('run', this.sim ? 'Live: on' : 'Live: off', () => { this.sim = !this.sim; this.refresh(); this.app.renderRibbon(); }, { on: this.sim, icon: 'circuit', title: 'Live DC simulation (F5): voltages, currents, LEDs and lamps light up; click switches and buttons to operate them' })),
      );
    }
    r.append(
      group('Edit', btn('cancel', 'Delete', () => this.del(), { disabled: !this.sel.size, title: 'Delete the selection (Del)' }), btn('fit', 'Fit', () => this.fit(), { title: 'Fit all (F6)' })),
      group('Output', btn('export', 'Export', (e) => this.exportMenu(e.currentTarget), { title: net ? 'PNG / SVG drawing, bill of materials (CSV)' : 'PNG / SVG schematic, bill of materials (CSV), SPICE netlist' })),
    );
  }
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
            : `<svg viewBox="-40 -40 80 80" width="40" height="34">${this.symbol({ type: k, x: 0, y: 0, rot: 0, value: d.value, ...(d.extra || {}) }, { col: 'currentColor', lib: true })}</svg>`;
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
    else h = net ? 'Pick a device on the left and click to place it · drag a device\'s blue dot onto another to cable them · wheel zooms, right-drag pans'
      : 'Pick a part on the left and click to place it · drag from a pin (red) to wire · double-click a part to change its value · wheel zooms, right-drag pans';
    this.hint.textContent = h;
  }

  // ------------------------------------------------------------ geometry / view
  toWorld(ev) { const r = this.svg.getBoundingClientRect(), v = this.view; return [(ev.clientX - r.left - v.x) / v.k, (ev.clientY - r.top - v.y) / v.k]; }
  snap(p) { const g = this.tab === 'network' ? 10 : 10; return [Math.round(p[0] / g) * g, Math.round(p[1] / g) * g]; }
  bounds() {
    const xs = [], ys = [];
    if (this.tab === 'network') for (const d of this.net.devices) { xs.push(d.x - DEV_W / 2, d.x + DEV_W / 2); ys.push(d.y - DEV_H / 2, d.y + DEV_H / 2 + 14); }
    else { for (const p of this.circ.parts) for (const q of pinPos(p)) { xs.push(q[0] - 30, q[0] + 30); ys.push(q[1] - 30, q[1] + 30); } for (const w of this.circ.wires) for (const q of w.pts) { xs.push(q[0]); ys.push(q[1]); } }
    if (!xs.length) return null;
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  fit() {
    const r = this.svg.getBoundingClientRect(), v = this.view;
    const W = r.width || 800, H = r.height || 600;
    const b = this.bounds() || [-200, -150, 200, 150];
    const k = Math.min(3, Math.max(0.2, Math.min(W / (b[2] - b[0] + 120), H / (b[3] - b[1] + 120))));
    v.k = this.tab === 'circuit' && !this.bounds() ? 1.6 : k; v.x = W / 2 - (b[0] + b[2]) / 2 * v.k; v.y = H / 2 - (b[1] + b[3]) / 2 * v.k; v.init = true;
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
  }

  netMarkup({ T, sel, live }) {
    const net = this.net, out = [];
    const byId = new Map(net.devices.map((d) => [d.id, d]));
    const issues = live ? netIssues(net) : [];
    const bad = new Set(issues.filter((i) => i.level !== 'info').flatMap((i) => i.ids));
    const tr = this.trace;
    // links
    for (const l of net.links) {
      const a = byId.get(l.a), b = byId.get(l.b); if (!a || !b) continue;
      const on = sel.has(l.id), traced = tr?.links?.includes(l.id);
      const wifi = l.media === 'wifi', fibre = l.media === 'fibre';
      const col = traced ? T.hot : on ? T.sel : bad.has(l.id) ? T.err : fibre ? '#d9822b' : VLAN_COL[(+l.vlan || 1) % VLAN_COL.length] || T.link;
      out.push(`<g data-kind="link" data-id="${l.id}"><line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="transparent" stroke-width="12"/>
        <line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${col}" stroke-width="${on || traced ? 3.5 : fibre ? 3 : 2.2}" ${wifi ? 'stroke-dasharray="3 5" stroke-linecap="round"' : ''}/></g>`);
      // port numbers near each end + length in the middle
      const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
      const off = Math.min(L / 2 - 6, 62);
      if (!wifi) for (const [d, port, s] of [[a, l.pa, 1], [b, l.pb, -1]]) {
        if (!port || NET_TYPES[d.type]?.ports <= 2) continue;
        const px = d.x + ux * off * s, py = d.y + uy * off * s;
        out.push(`<g pointer-events="none"><rect x="${px - 9}" y="${py - 7}" width="18" height="14" rx="3" fill="${T.card}" stroke="${col}" stroke-width="1"/><text x="${px}" y="${py + 3.5}" font-size="9" text-anchor="middle" fill="${T.fg2}" font-family="Segoe UI, sans-serif">${port}</text></g>`);
      }
      if (l.len) out.push(`<text x="${(a.x + b.x) / 2 - uy * 10}" y="${(a.y + b.y) / 2 + ux * 10 + 3}" font-size="9.5" text-anchor="middle" fill="${T.fg2}" pointer-events="none" font-family="Segoe UI, sans-serif">${esc(l.len)} m</text>`);
    }
    if (this.conn?.a && this.conn.to) { const a = byId.get(this.conn.a); if (a) out.push(`<line x1="${a.x}" y1="${a.y}" x2="${this.conn.to[0]}" y2="${this.conn.to[1]}" stroke="${T.sel}" stroke-width="2" stroke-dasharray="5 4" pointer-events="none"/>`); }
    // devices
    for (const d of net.devices) {
      const t = NET_TYPES[d.type] || NET_TYPES.pc, on = sel.has(d.id), traced = tr?.devs?.includes(d.id);
      const x = d.x - DEV_W / 2, y = d.y - DEV_H / 2;
      const ports = devPorts(d), used = portsUsed(net, d);
      const stroke = traced ? T.hot : on ? T.sel : bad.has(d.id) ? T.err : T.cardLine;
      out.push(`<g data-kind="dev" data-id="${d.id}" ${live ? 'style="cursor:move"' : ''}>
        <rect x="${x}" y="${y}" width="${DEV_W}" height="${DEV_H}" rx="10" fill="${T.card}" stroke="${stroke}" stroke-width="${on || traced ? 2.4 : 1.2}" filter="url(#shadow)"/>
        <rect x="${d.x - 17}" y="${y + 8}" width="34" height="34" rx="8" fill="${t.color}"/>
        <g transform="translate(${d.x - 12} ${y + 13})" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${G[t.glyph]}"/></g>
        <text x="${d.x}" y="${y + 55}" font-size="11" font-weight="600" text-anchor="middle" fill="${T.fg}" font-family="Segoe UI, sans-serif">${esc(d.name)}</text>
        <text x="${d.x}" y="${y + 68}" font-size="9.5" text-anchor="middle" fill="${T.fg2}" font-family="Segoe UI, sans-serif">${esc(d.ip ? `${d.ip}/${d.prefix || 24}` : t.ports > 2 && isFinite(ports) ? `${used}/${ports} ports` : t.label)}</text>
        ${isFinite(ports) && ports > 2 && d.ip ? `<text x="${x + DEV_W - 6}" y="${y + 14}" font-size="8.5" text-anchor="end" fill="${used > ports ? T.err : T.fg2}" font-family="Segoe UI, sans-serif">${used}/${ports}</text>` : ''}
        ${+d.vlan > 1 ? `<rect x="${x + 5}" y="${y + 5}" width="22" height="12" rx="3" fill="${VLAN_COL[+d.vlan % VLAN_COL.length]}"/><text x="${x + 16}" y="${y + 14}" font-size="8" text-anchor="middle" fill="#fff" font-family="Segoe UI, sans-serif">V${+d.vlan}</text>` : ''}
        ${live ? `<circle data-kind="handle" data-id="${d.id}" cx="${x + DEV_W}" cy="${d.y}" r="5.5" fill="${T.sel}" stroke="${T.card}" stroke-width="2" style="cursor:crosshair" class="el-handle"/>` : ''}
      </g>`);
    }
    if (live && this.place && this.mouse) {
      const t = NET_TYPES[this.place.type], [px, py] = this.snap(this.mouse);
      out.push(`<g opacity="0.55" pointer-events="none"><rect x="${px - DEV_W / 2}" y="${py - DEV_H / 2}" width="${DEV_W}" height="${DEV_H}" rx="10" fill="${T.card}" stroke="${T.sel}" stroke-dasharray="4 3"/><rect x="${px - 17}" y="${py - DEV_H / 2 + 8}" width="34" height="34" rx="8" fill="${t.color}"/></g>`);
    }
    return out.join('');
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
      case 'inductor': return `${lead(-30, -20)}<path d="M-20 0a5 5 0 0110 0a5 5 0 0110 0a5 5 0 0110 0a5 5 0 0110 0" ${s}/>${lead(20, 30)}`;
      case 'diode': return `${lead(-30, -8)}<path d="M-8 -9V9L8 0Z" ${s} fill="${col}"/><path d="M8 -9V9" ${s}/>${lead(8, 30)}`;
      case 'led': {
        const [c] = LED_COL[p.value] || LED_COL.red;
        const lit = r && !lib ? Math.max(0, Math.min(1, I / 0.012)) : 0;
        const burnt = r && I > 0.03;
        return `${lit > 0.02 ? `<circle r="${12 + lit * 6}" fill="${c}" opacity="${0.2 + lit * 0.45}"/><circle r="${10}" fill="url(#glow)" opacity="${lit}"/>` : ''}
          ${lead(-30, -8)}<path d="M-8 -9V9L8 0Z" ${s} fill="${lit > 0.02 ? c : lib ? 'none' : (T?.bg || 'none')}"/><path d="M8 -9V9" ${s}/>${lead(8, 30)}
          <path d="M1 -12l6 -7 M5 -19h2v2 M6 -9l6 -7 M10 -16h2v2" ${s} stroke-width="1.4"/>${burnt ? txt(0, 26, '✕ burnt', 9, 'middle', '#d93a37') : ''}`;
      }
      case 'npn': return `${lead(-30, -6)}<circle cx="2" cy="0" r="17" ${s} stroke-width="1.5"/><path d="M-6 -11V11 M-6 -5L10 -15V-30 M-6 5L10 15V30" ${s}/><path d="M10 15l-7 -1 3 -5z" fill="${col}" stroke="none"/>`;
      case 'battery': return `<path d="M0 -30V-5 M0 5V30 M-14 -5H14 M-7 5H7" ${s}/><path d="M-7 5H7" ${s} stroke-width="4"/>${txt(-14, -12, '+', 12)}`;
      case 'vcc': return `<path d="M0 10V-6 M-10 -6H10" ${s}/>${lib ? '' : txt(0, -11, `${p.value} V`, 10)}`;
      case 'ground': return `<path d="M0 0V8 M-12 8H12 M-7 13H7 M-2 18H2" ${s}/>`;
      case 'switch': return `${lead(-30, -12)}<circle cx="-12" r="2.5" ${s}/><circle cx="12" r="2.5" ${s}/>${lead(12, 30)}<path d="${p.on ? 'M-10 -1L11 -2' : 'M-10 -1L10 -14'}" ${s}/>`;
      case 'button': { const dn = this.pressed?.has(p.id) && !lib; return `${lead(-30, -12)}<circle cx="-12" r="2.5" ${s}/><circle cx="12" r="2.5" ${s}/>${lead(12, 30)}<path d="M-13 ${dn ? -3 : -9}H13 M0 ${dn ? -3 : -9}V${dn ? -14 : -20} M-5 ${dn ? -14 : -20}H5" ${s}/>`; }
      case 'lamp': {
        const lit = r && !lib ? Math.max(0, Math.min(1, Math.abs(r.p) / 2)) : 0;
        return `${lit > 0.02 ? `<circle r="${14 + lit * 14}" fill="#ffd34d" opacity="${0.2 + lit * 0.6}"/>` : ''}${lead(-30, -12)}<circle r="12" ${s} ${lit > 0.02 ? 'fill="#fff4c2"' : ''}/><path d="M-8.5 -8.5L8.5 8.5 M-8.5 8.5L8.5 -8.5" ${s}/>${lead(12, 30)}`;
      }
      case 'motor': {
        const spin = r && !lib && Math.abs(I) > 0.02;
        return `${lead(-30, -13)}<circle r="13" ${s}/>${txt(0, 4.5, 'M', 13)}${lead(13, 30)}${spin ? `<g><path d="M0 -18a18 18 0 0 1 16 9" ${s} stroke-width="1.5"/><path d="M16 -9l-1-5 M16 -9l-5 0" ${s} stroke-width="1.5"/><animateTransform attributeName="transform" type="rotate" from="0" to="${I > 0 ? 360 : -360}" dur="${Math.max(0.15, 0.06 / Math.abs(I)).toFixed(2)}s" repeatCount="indefinite"/></g>` : ''}`;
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
    // wires
    for (const w of c.wires) {
      const on = sel.has(w.id), d = 'M' + w.pts.map((q) => q.join(' ')).join('L');
      out.push(`<g data-kind="wire" data-id="${w.id}"><path d="${d}" stroke="transparent" stroke-width="10" fill="none"/><path d="${d}" stroke="${on ? T.sel : vcol(w.pts[0])}" stroke-width="${on ? 3 : 2}" fill="none" stroke-linejoin="round" stroke-linecap="round"/></g>`);
    }
    // junction dots
    for (const [k, n] of deg) if (n >= 3) { const [x, y] = k.split(',').map(Number); out.push(`<circle cx="${x}" cy="${y}" r="3.4" fill="${vcol([x, y])}" pointer-events="none"/>`); }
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
      const flat = !vertical && p.type !== 'npn' && p.type !== 'battery' && p.type !== 'vcc' && p.type !== 'ground' && p.type !== 'ic' && p.type !== 'header';
      // label placement: above for horizontal parts, to the right for vertical ones
      const lx = flat ? p.x : p.x + (p.type === 'ic' ? 0 : Math.max(...xs, 0) + 18), ly = flat ? p.y - 20 : p.type === 'ic' ? p.y + Math.min(...ys) - 22 : p.y - 4;
      const anchor = flat || p.type === 'ic' ? 'middle' : 'start';
      const t = (x, y, s, size, fill, w = 400) => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w}" text-anchor="${anchor}" fill="${fill}" font-family="Segoe UI, sans-serif" pointer-events="none">${esc(s)}</text>`;
      out.push(`<g data-kind="part" data-id="${p.id}" ${live ? 'style="cursor:move"' : ''}>`);
      // hit area
      const hb = [Math.min(...xs, 0) - 8, Math.min(...ys, 0) - 14, Math.max(...xs, 0) + 8, Math.max(...ys, 0) + 14];
      out.push(`<rect x="${p.x + hb[0]}" y="${p.y + hb[1]}" width="${hb[2] - hb[0]}" height="${hb[3] - hb[1]}" fill="${on ? T.sel + '14' : 'transparent'}" rx="4"/>`);
      out.push(`<g transform="translate(${p.x} ${p.y}) rotate(${rot})">${this.symbol(p, { col, r, T })}</g>`);
      if (!def.noName) {
        const val = p.type === 'led' ? `${p.value}` : p.type === 'switch' ? (p.on ? 'closed' : 'open') : def.unit && p.value !== '' ? `${p.value}${/[a-zA-Zµ]$/.test(p.value) && def.unit !== 'V' ? '' : ' '}${def.unit}` : p.value;
        out.push(t(lx, ly + (flat ? 0 : -6), p.name, 10.5, T.fg, 600));
        if (p.type !== 'vcc') out.push(t(lx, ly + (flat ? 40 : 7), val, 9.5, T.fg2));
      }
      // live readings
      if (r && live) {
        let s = null;
        if (p.type === 'voltmeter') s = fmtSI(r.v, 'V');
        else if (p.type === 'ammeter') s = fmtSI(r.i, 'A');
        else if (['resistor', 'led', 'lamp', 'motor', 'diode', 'buzzer', 'battery', 'inductor', 'pot'].includes(p.type)) s = Math.abs(r.i) < 1e-6 ? '0 A' : fmtSI(Math.abs(r.i), 'A');
        else if (p.type === 'npn') s = r.i < 1e-6 ? 'off' : `Ic ${fmtSI(r.i, 'A')}${r.sat ? ' · sat' : ''}`;
        if (s) {
          const meter = p.type === 'voltmeter' || p.type === 'ammeter';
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
      out.push(`<g opacity="0.6" pointer-events="none" transform="translate(${px} ${py}) rotate(${(this.place.rot || 0) * 90})">${this.symbol({ type: this.place.type, x: 0, y: 0, rot: 0, value: PARTS[this.place.type].value, ...(PARTS[this.place.type].extra || {}) }, { col: T.sel, lib: true })}</g>`);
    }
    if (live && this.hoverPt) out.push(`<circle cx="${this.hoverPt[0]}" cy="${this.hoverPt[1]}" r="6" fill="none" stroke="${T.hot}" stroke-width="2" pointer-events="none"/>`);
    return out.join('');
  }
  simResult() { if (!this._simCache) this._simCache = simulate(this.circ, this.pressed); return this._simCache; }

  // ------------------------------------------------------------ properties panel
  renderProps() {
    const P = this.props; P.innerHTML = '';
    const net = this.tab === 'network';
    const ids = [...this.sel];
    const commitLater = () => { clearTimeout(this._pt); this._pt = setTimeout(() => this.commit(), 400); };
    const field = (label, value, onInput, opts = {}) => {
      let inp;
      if (opts.options) { inp = el('select', {}); for (const [k, l] of opts.options) inp.append(el('option', { value: k, text: l, selected: String(k) === String(value) ? true : null })); }
      else if (opts.check) inp = el('input', { type: 'checkbox', checked: value ? true : null });
      else if (opts.range) inp = el('input', { type: 'range', min: 0, max: 1, step: 0.01, value });
      else inp = el('input', { type: 'text', value: value ?? '', placeholder: opts.ph || '' });
      inp.addEventListener(opts.options || opts.check ? 'change' : 'input', () => { onInput(opts.check ? inp.checked : inp.value); this._simCache = null; this.render(); if (opts.options || opts.check) { this.commit(); if (opts.rerender) this.renderProps(); } else commitLater(); });
      inp.addEventListener('keydown', (e) => e.stopPropagation());
      return el('div', { class: 'row' }, el('label', { text: label }), inp, opts.unit ? el('span', { class: 'unit', text: opts.unit }) : null);
    };
    if (ids.length === 1) {
      const id = ids[0];
      if (net) {
        const d = this.net.devices.find((x) => x.id === id), l = this.net.links.find((x) => x.id === id);
        if (d) {
          const t = NET_TYPES[d.type];
          P.append(el('div', { class: 'pane-title', text: t.label }));
          P.append(field('Name', d.name, (v) => { d.name = v; }));
          if (!t.noIp && !t.passive) {
            P.append(field('IP address', d.ip, (v) => { d.ip = v.trim(); }, { ph: 'e.g. 192.168.1.20' }), field('Prefix', d.prefix ?? 24, (v) => { d.prefix = +v || 24; }, { unit: `/${d.prefix || 24} = ${intToIp(maskOf(+d.prefix || 24))}` }));
            if (!t.l3) P.append(field('Gateway', d.gw, (v) => { d.gw = v.trim(); }));
            P.append(field('VLAN', d.vlan ?? 1, (v) => { d.vlan = Math.max(1, Math.min(4094, Math.round(+v) || 1)); }));
          }
          if (isFinite(t.ports) && t.ports > 1) P.append(field('Ports', devPorts(d), (v) => { d.ports = Math.max(1, Math.min(96, Math.round(+v) || t.ports)); }, { unit: `${portsUsed(this.net, d)} used` }));
          if (t.poeBudget) P.append(field('PoE budget', d.poeBudget ?? t.poeBudget, (v) => { d.poeBudget = Math.max(0, +v || 0); }, { unit: 'W' }));
          if (t.poeDraw) P.append(field('Power', d.powered || 'poe', (v) => { d.powered = v; }, { options: [['poe', `PoE (${t.poeDraw} W)`], ['adapter', 'Own power adapter']] }));
          P.append(field('Notes', d.notes, (v) => { d.notes = v; }, { ph: 'location, model, serial…' }));
          const links = this.net.links.filter((x) => x.a === d.id || x.b === d.id);
          if (links.length) {
            P.append(el('h4', { text: 'Connections' }));
            const ul = el('ul', { class: 'el-list' });
            for (const x of links) { const o = this.net.devices.find((q) => q.id === (x.a === d.id ? x.b : x.a)); const port = x.a === d.id ? x.pa : x.pb; ul.append(el('li', { text: `${port ? `Port ${port} → ` : ''}${o?.name || '?'} · ${MEDIA[x.media]?.label || x.media}${x.len ? ` · ${x.len} m` : ''}`, onclick: () => { this.sel = new Set([x.id]); this.refresh(); } })); }
            P.append(ul);
          }
        } else if (l) {
          const a = this.net.devices.find((x) => x.id === l.a), b = this.net.devices.find((x) => x.id === l.b);
          P.append(el('div', { class: 'pane-title', text: 'Cable' }), el('p', { class: 'note', text: `${a?.name} ↔ ${b?.name}` }));
          P.append(field('Type', l.media, (v) => { l.media = v; if (v === 'wifi') { delete l.pa; delete l.pb; } else this.assignPorts(l); }, { options: Object.entries(MEDIA).map(([k, m]) => [k, `${m.label} (${m.speed})`]) }));
          if (l.media !== 'wifi') P.append(field(`Port on ${a?.name}`, l.pa ?? '', (v) => { l.pa = Math.round(+v) || undefined; }), field(`Port on ${b?.name}`, l.pb ?? '', (v) => { l.pb = Math.round(+v) || undefined; }));
          P.append(field('Length', l.len ?? '', (v) => { l.len = v === '' ? undefined : Math.max(0, +v || 0); }, { unit: 'm' }), field('VLAN', l.vlan ?? 1, (v) => { l.vlan = Math.max(1, Math.round(+v) || 1); }, { unit: 'untagged' }));
        }
      } else {
        const p = this.circ.parts.find((x) => x.id === id), w = this.circ.wires.find((x) => x.id === id);
        if (p) {
          const def = PARTS[p.type];
          P.append(el('div', { class: 'pane-title', text: def.label }));
          if (!def.noName) P.append(field('Name', p.name, (v) => { p.name = v; }));
          if (p.type === 'led') P.append(field('Colour', p.value, (v) => { p.value = v; }, { options: Object.keys(LED_COL).map((k) => [k, `${k[0].toUpperCase() + k.slice(1)} (≈${LED_COL[k][1]} V)`]) }));
          else if (p.type === 'switch') P.append(field('Closed', !!p.on, (v) => { p.on = v; }, { check: true }));
          else if (!['ground', 'button', 'voltmeter', 'ammeter'].includes(p.type)) P.append(field(p.type === 'ic' || p.type === 'diode' || p.type === 'npn' || p.type === 'header' ? 'Part' : 'Value', p.value, (v) => { p.value = v; }, { unit: def.unit, ph: def.value }));
          if (p.type === 'pot') P.append(field('Wiper', p.pos ?? 0.5, (v) => { p.pos = +v; }, { range: true }));
          if (p.type === 'npn') P.append(field('Gain β', p.beta ?? 150, (v) => { p.beta = Math.max(1, +v || 150); }));
          if (p.type === 'resistor') P.append(field('Power rating', p.watts ?? 0.25, (v) => { p.watts = +v || 0.25; }, { unit: 'W' }));
          if (p.type === 'ic' || p.type === 'header') P.append(field('Pins', p.n ?? def.extra.n, (v) => { p.n = Math.max(1, Math.min(40, Math.round(+v) || def.extra.n)); }));
          if (p.type === 'ic') P.append(field('Pin names', p.pinNames || '', (v) => { p.pinNames = v; }, { ph: 'VCC, GND, SDA, SCL…' }));
          const r = this.sim && this.simResult().ok ? this.simResult().parts.get(p.id) : null;
          if (r) {
            P.append(el('h4', { text: 'Simulation' }));
            const t = el('table', { class: 'el-table' });
            const row = (a, b) => t.append(el('tr', {}, el('td', { text: a }), el('td', { text: b })));
            if (p.type === 'npn') { row('Collector current', fmtSI(r.i, 'A')); row('Base current', fmtSI(r.ib, 'A')); row('V CE', fmtSI(r.v, 'V')); row('State', r.sat ? 'saturated (on)' : r.i > 1e-5 ? 'active' : 'off'); }
            else { row('Voltage across', fmtSI(r.v, 'V')); row('Current', fmtSI(r.i, 'A')); row('Power', fmtSI(Math.abs(r.p), 'W')); }
            if (p.type === 'resistor') row('Ohm\'s law', `${fmtSI(Math.abs(r.v), 'V')} ÷ ${fmtSI(parseSI(p.value), 'Ω')}`);
            P.append(t);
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

  issueList(P, issues) {
    P.append(el('h4', { text: issues.length ? `Checks (${issues.filter((i) => i.level !== 'info').length} issues)` : 'Checks' }));
    if (!issues.length) { P.append(el('p', { class: 'note ok', text: '✓ No problems found' })); return; }
    const ul = el('ul', { class: 'el-issues' });
    for (const i of issues) ul.append(el('li', { class: i.level, text: i.msg, onclick: () => { this.sel = new Set(i.ids); this.refresh(); } }));
    P.append(ul);
  }
  netSummary(P) {
    const net = this.net;
    if (!net.devices.length) { P.append(el('p', { class: 'note', text: 'Pick a device on the left and click in the drawing. Start with Internet → router → switch, then add access points and devices.' })); const b = el('button', { text: 'Load a small office example' }); b.addEventListener('click', () => this.exampleNetwork()); P.append(el('div', { class: 'el-actions' }, b)); return; }
    this.issueList(P, netIssues(net));
    P.append(el('h4', { text: 'Bill of materials' }));
    const t = el('table', { class: 'el-table' });
    for (const [k, n] of this.netBom()) t.append(el('tr', {}, el('td', { text: k }), el('td', { text: n })));
    P.append(t);
  }
  netBom() {
    const net = this.net, rows = [];
    const cnt = {};
    for (const d of net.devices) { const t = NET_TYPES[d.type]; const k = t.label + (isFinite(devPorts(d)) && devPorts(d) > 2 && t.ports > 2 ? ` (${devPorts(d)}-port)` : ''); cnt[k] = (cnt[k] || 0) + 1; }
    for (const [k, n] of Object.entries(cnt)) rows.push([k, `× ${n}`]);
    const cab = {};
    for (const l of net.links) { if (l.media === 'wifi') continue; const c = cab[l.media] ||= { n: 0, len: 0 }; c.n++; c.len += +l.len || 0; }
    for (const [m, c] of Object.entries(cab)) rows.push([`${MEDIA[m]?.label || m} cable`, `× ${c.n}${c.len ? ` · ${c.len} m` : ''}`]);
    const wifi = net.links.filter((l) => l.media === 'wifi').length;
    if (wifi) rows.push(['Wi-Fi clients', `${wifi}`]);
    const ports = net.devices.filter((d) => ['switch', 'poeswitch'].includes(d.type));
    if (ports.length) { const tot = ports.reduce((a, d) => a + devPorts(d), 0), used = ports.reduce((a, d) => a + portsUsed(net, d), 0); rows.push(['Switch ports used', `${used} of ${tot}`]); }
    return rows;
  }
  circSummary(P) {
    const c = this.circ;
    if (!c.parts.length) { P.append(el('p', { class: 'note', text: 'Pick parts on the left, click to place them, then drag from a pin to wire them up. With Live on, the circuit is simulated as you build it.' })); const b = el('button', { text: 'Load an example: transistor LED switch' }); b.addEventListener('click', () => this.exampleCircuit()); P.append(el('div', { class: 'el-actions' }, b)); return; }
    const s = this.sim ? this.simResult() : null;
    if (s && !s.ok && s.error) P.append(el('p', { class: 'note warn', text: s.error }));
    this.issueList(P, [...(s?.warnings || []), ...circuitIssues(c)]);
    if (s?.ok) {
      const pw = [...s.parts.entries()].filter(([id]) => ['battery', 'vcc'].includes(c.parts.find((p) => p.id === id)?.type));
      if (pw.length) {
        P.append(el('h4', { text: 'Supplies' }));
        const t = el('table', { class: 'el-table' });
        for (const [id, r] of pw) { const p = c.parts.find((x) => x.id === id); t.append(el('tr', {}, el('td', { text: `${p.name} ${p.value} V` }), el('td', { text: `${fmtSI(Math.abs(r.i), 'A')} · ${fmtSI(Math.abs(r.p), 'W')}` }))); }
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
    const d = { id: nid('d'), type, name: this.nextName(t.label.split(/[ /]/)[0], this.net.devices), x: at[0], y: at[1] };
    if (t.l3) { d.ip = t.ip; d.prefix = 24; }
    this.net.devices.push(d);
    return d;
  }
  assignPorts(l) {
    for (const [end, pk] of [['a', 'pa'], ['b', 'pb']]) {
      const d = this.net.devices.find((x) => x.id === l[end]); if (!d) continue;
      if (l[pk]) continue;
      const taken = new Set(this.net.links.filter((x) => x !== l && x.media !== 'wifi').flatMap((x) => [x.a === d.id ? x.pa : null, x.b === d.id ? x.pb : null]).filter(Boolean));
      let p = 1; while (taken.has(p)) p++;
      l[pk] = p;
    }
  }
  connect(a, b) {
    if (a === b) return;
    if (this.net.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) { this.app.toast('Those two are already connected', 'warn'); return; }
    const A = this.net.devices.find((x) => x.id === a), B = this.net.devices.find((x) => x.id === b);
    const ta = NET_TYPES[A.type], tb = NET_TYPES[B.type];
    const wifi = (ta.ports === 0 || tb.ports === 0) && (ta.wifi || tb.wifi);
    const fibre = (A.type === 'internet' || B.type === 'internet') ? false : false;
    const l = { id: nid('l'), a, b, media: wifi ? 'wifi' : fibre ? 'fibre' : 'cat6' };
    if (!wifi) this.assignPorts(l);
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
    if (!this.net.devices.some((d) => NET_TYPES[d.type]?.l3)) { this.app.toast('Add a router or firewall first — it hands out the addresses', 'warn'); return; }
    const n = autoAddress(this.net);
    this.commit();
    this.app.toast(n ? `Assigned ${n} address${n > 1 ? 'es' : ''}` : 'Every device already has a valid address');
  }
  showIssues() {
    const iss = this.tab === 'network' ? netIssues(this.net) : [...(this.simResult().warnings || []), ...circuitIssues(this.circ)];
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
      const k = Math.min(6, Math.max(0.15, v.k * Math.exp(-e.deltaY * 0.0015)));
      v.x = mx - (mx - v.x) * k / v.k; v.y = my - (my - v.y) * k / v.k; v.k = k; v.init = true;
      this.render();
    }, { passive: false });
    s.addEventListener('pointerdown', (e) => this.down(e));
    s.addEventListener('pointermove', (e) => this.move(e));
    s.addEventListener('pointerup', (e) => this.up(e));
    s.addEventListener('dblclick', (e) => this.dbl(e));
    s.addEventListener('pointerleave', () => { this.mouse = null; this.hoverPt = null; if (this.place || this.wire) this.render(); });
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
        const path = netPath(this.net, this.traceA, h.id);
        const A = this.net.devices.find((d) => d.id === this.traceA), B = this.net.devices.find((d) => d.id === h.id);
        this.traceA = null;
        if (!path) { this.trace = null; this.app.toast(`No cable path from ${A.name} to ${B.name}`, 'error'); this.render(); return; }
        this.trace = path;
        const names = path.devs.map((id) => this.net.devices.find((d) => d.id === id).name);
        let l3 = '';
        if (A.ip && B.ip) l3 = sameNet(A.ip, B.ip, +A.prefix || 24) ? ' · same subnet' : A.gw ? ` · routed via ${A.gw}` : ' · different subnets and no gateway!';
        this.app.toast(`${names.join(' → ')} · ${path.links.length} hop${path.links.length !== 1 ? 's' : ''}${l3}`);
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
        if (p?.type === 'switch' && e.altKey === false && this.sel.has(p.id) === false && !e.shiftKey) { this.drag = { kind: 'maybeToggle', id: p.id, sx: e.clientX, sy: e.clientY, w, start: w }; this.svg.setPointerCapture(e.pointerId); return; }
      }
    }
    // select / move
    if (h && (h.kind === 'dev' || h.kind === 'part' || h.kind === 'link' || h.kind === 'wire')) {
      if (e.shiftKey || e.ctrlKey) { this.sel.has(h.id) ? this.sel.delete(h.id) : this.sel.add(h.id); }
      else if (!this.sel.has(h.id)) this.sel = new Set([h.id]);
      if (h.kind === 'dev' || h.kind === 'part' || h.kind === 'wire') this.startMove(w, e);
      this.refresh(); this.app.renderRibbon(); return;
    }
    // empty: rubber band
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
    if (this.conn?.drag) {
      const h = this.hit(e);
      const a = this.conn.a; this.conn = null;
      // pointer capture retargets the event; find the device under the cursor by position
      const w = this.toWorld(e);
      const dev = h?.kind === 'dev' && h.id !== a ? h.id : this.net.devices.find((x) => x.id !== a && Math.abs(x.x - w[0]) < DEV_W / 2 && Math.abs(x.y - w[1]) < DEV_H / 2)?.id;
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
      if (!p || ['ground', 'switch', 'button', 'led', 'voltmeter', 'ammeter'].includes(p.type)) return;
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
    const rows = this.tab === 'network' ? [['Item', 'Quantity'], ...this.netBom()] : [['Part', 'Quantity / references'], ...this.circBom()];
    return this.save(`${this.app.docName} ${this.tab} BOM.csv`, 'csv', new TextEncoder().encode(this.csv(rows)));
  }
  exportIpPlan() {
    const rows = [['Name', 'Type', 'IP', 'Prefix', 'Mask', 'Gateway', 'VLAN', 'Notes']];
    for (const d of this.net.devices) rows.push([d.name, NET_TYPES[d.type]?.label, d.ip || '', d.ip ? d.prefix || 24 : '', d.ip ? intToIp(maskOf(+d.prefix || 24)) : '', d.gw || '', d.vlan || 1, d.notes || '']);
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
    const D = (type, name, x, y, extra = {}) => { const d = { id: nid('d'), type, name, x, y, ...extra }; if (NET_TYPES[type].l3) { d.ip = NET_TYPES[type].ip; d.prefix = 24; } n.devices.push(d); return d; };
    const L = (a, b, extra = {}) => { const l = { id: nid('l'), a: a.id, b: b.id, media: 'cat6', ...extra }; if (l.media !== 'wifi') this.assignPorts(l); n.links.push(l); return l; };
    const inet = D('internet', 'Internet', 0, -300), ont = D('modem', 'ONT', 0, -190), rt = D('router', 'Router', 0, -80);
    const sw = D('poeswitch', 'Core switch', 0, 50), sw2 = D('switch', 'Desk switch', -260, 190, { ports: 8 });
    const ap1 = D('ap', 'AP office', 200, 190), ap2 = D('ap', 'AP meeting', 340, 120);
    const srv = D('nas', 'NAS', -140, 190), pr = D('printer', 'Printer', 60, 190), cam = D('camera', 'Camera door', 340, 260);
    const pcs = [D('pc', 'PC1', -380, 320), D('pc', 'PC2', -260, 320), D('pc', 'PC3', -140, 320)];
    const lap = D('laptop', 'Laptop1', 140, 330), ph = D('mobile', 'Phone1', 260, 330);
    L(inet, ont, { media: 'fibre' }); L(ont, rt, { len: 2 }); L(rt, sw, { len: 3 });
    L(sw, sw2, { len: 25 }); L(sw, ap1, { len: 18 }); L(sw, ap2, { len: 32 }); L(sw, srv, { len: 2 }); L(sw, pr, { len: 15 }); L(sw, cam, { len: 40 });
    for (const p of pcs) L(sw2, p, { len: 3 });
    L(ap1, lap, { media: 'wifi' }); L(ap1, ph, { media: 'wifi' });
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
    P('voltmeter', 160, 0, { rot: 1 });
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
    W([160, -30], [160, -50], [70, -50]);
    W([160, 30], [160, 50], [70, 50]);
    this.sel.clear(); this.commit(); this.fit();
  }
}

function cleanWire(w) {
  const p = [];
  for (const q of w.pts) { const l = p[p.length - 1]; if (l && l[0] === q[0] && l[1] === q[1]) continue; p.push([q[0], q[1]]); }
  for (let i = p.length - 2; i >= 1; i--) { const a = p[i - 1], b = p[i], c = p[i + 1]; if ((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1])) p.splice(i, 1); }
  w.pts = p;
}
