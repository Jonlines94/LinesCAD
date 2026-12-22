// Circuit model + simulator. Modified nodal analysis with Newton–Raphson for the non-linear parts and
// backward-Euler time stepping for anything with memory (capacitors, inductors, 555 timer latch,
// relay contacts, motor speed, lamp filament temperature, oscilloscope history). Part models use
// datasheet-style figures (LED forward voltage + series resistance, diode/transistor/MOSFET ratings,
// battery internal resistance and capacity, incandescent cold/hot resistance, motor back-EMF).

const SI = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9, R: 1 };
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
  for (const [f, p] of [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']]) if (a >= f * 0.9995) { const v = x / f; return `${Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)} ${p}${unit}`; }
  return `${x.toExponential(2)} ${unit}`;
}

// ------------------------------------------------------------------ part library
export const LED_COL = { red: ['#ff2a1f', 2.0], orange: ['#ff8a00', 2.0], yellow: ['#ffd400', 2.1], green: ['#2fd04a', 2.2], blue: ['#1a7dff', 3.2], white: ['#f4f7ff', 3.2], uv: ['#9a4dff', 3.4] };
export const MODELS = {
  diode: {
    '1N4148': { Is: 2.52e-9, n: 1.752, Rs: 0.57, imax: 0.3, vr: 100, desc: 'small-signal' },
    '1N4001': { Is: 14.1e-9, n: 1.984, Rs: 0.034, imax: 1, vr: 50, desc: '1 A rectifier' },
    '1N4007': { Is: 14.1e-9, n: 1.984, Rs: 0.034, imax: 1, vr: 1000, desc: '1 A rectifier, 1000 V' },
    '1N5819': { Is: 3.1e-5, n: 1.25, Rs: 0.05, imax: 1, vr: 40, desc: 'Schottky' },
  },
  zener: {
    '3V3': { Is: 1e-12, n: 1.6, Rs: 1.5, bv: 3.3, pmax: 0.5 }, '5V1': { Is: 1e-12, n: 1.6, Rs: 1.5, bv: 5.1, pmax: 0.5 },
    '9V1': { Is: 1e-12, n: 1.6, Rs: 2, bv: 9.1, pmax: 0.5 }, '12V': { Is: 1e-12, n: 1.6, Rs: 3, bv: 12, pmax: 0.5 },
  },
  npn: {
    '2N2222': { beta: 200, icmax: 0.6, pmax: 0.5, vceo: 40, n: 1 }, 'BC547': { beta: 290, icmax: 0.1, pmax: 0.5, vceo: 45, n: 1 },
    '2N3904': { beta: 150, icmax: 0.2, pmax: 0.625, vceo: 40, n: 1 }, 'TIP120': { beta: 1000, icmax: 5, pmax: 2, vceo: 60, n: 2, darlington: true },
  },
  pnp: {
    '2N3906': { beta: 180, icmax: 0.2, pmax: 0.625, vceo: 40, n: 1 }, 'BC557': { beta: 290, icmax: 0.1, pmax: 0.5, vceo: 45, n: 1 },
    'TIP125': { beta: 1000, icmax: 5, pmax: 2, vceo: 60, n: 2, darlington: true },
  },
  pmos: {
    'BS250': { vth: 2, k: 0.1, idmax: 0.23, pmax: 0.83, vds: 45 }, 'IRLML6402': { vth: 0.8, k: 6, idmax: 3.7, pmax: 1.3, vds: 20 }, 'IRF9540N': { vth: 3, k: 3, idmax: 23, pmax: 2.4, vds: 100 },
  },
  nmos: {
    '2N7000': { vth: 2.1, k: 0.12, idmax: 0.2, pmax: 0.4, vds: 60 }, 'IRLZ44N': { vth: 1.6, k: 12, idmax: 47, pmax: 2.4, vds: 55 }, 'IRF540N': { vth: 3.5, k: 3, idmax: 33, pmax: 2.4, vds: 100 },
  },
};
export const BATTERIES = {
  pp3: { label: '9 V PP3', v: 9, rint: 1.7, mah: 500 }, aa: { label: '1.5 V AA cell', v: 1.5, rint: 0.15, mah: 2500 },
  aa2: { label: '3 V (2 × AA)', v: 3, rint: 0.3, mah: 2500 }, aa4: { label: '6 V (4 × AA)', v: 6, rint: 0.6, mah: 2500 },
  cr2032: { label: '3 V CR2032 coin', v: 3, rint: 15, mah: 220 }, liion: { label: '3.7 V Li-ion 18650', v: 3.7, rint: 0.05, mah: 3000 },
  sla: { label: '12 V lead-acid', v: 12, rint: 0.02, mah: 7000 }, bench: { label: 'Bench supply (ideal)', v: null, rint: 0.001, mah: Infinity },
};
// typical figures from the common datasheets (check the one for the part you buy)
export const REGS = {
  LM7805: { v: 5, drop: 2, iq: 0.005, ilim: 2.2, vmax: 35, desc: '5 V, 1.5 A' }, LM7809: { v: 9, drop: 2, iq: 0.005, ilim: 2.2, vmax: 35, desc: '9 V, 1.5 A' },
  LM7812: { v: 12, drop: 2, iq: 0.005, ilim: 2.2, vmax: 35, desc: '12 V, 1.5 A' }, 'LM1117-3.3': { v: 3.3, drop: 1.1, iq: 0.005, ilim: 1.2, vmax: 15, desc: '3.3 V, 800 mA low-dropout' },
};
export const OPAMPS = {
  LM358: { gain: 1e5, hi: 1.5, lo: 0.02, rq: 7000, ro: 50, vmax: 32, desc: 'single-supply, output down to 0 V' },
  TL072: { gain: 2e5, hi: 1.5, lo: 1.5, rq: 10000, ro: 50, vmax: 36, desc: 'JFET input, ± supplies' },
};
export const BRIDGES = { DB107: { diode: '1N4007', imax: 1, ifsm: 30, vr: 1000, desc: '1 A, 1000 V' }, W04: { diode: '1N4001', imax: 1.5, ifsm: 50, vr: 400, desc: '1.5 A, 400 V' } };
export const WAVES = { sine: 'Sine', square: 'Square', triangle: 'Triangle' };
export const LUX = [[0.1, 'Dark (0.1 lx)'], [1, 'Night light (1 lx)'], [10, 'Dim room (10 lx)'], [100, 'Living room (100 lx)'], [500, 'Office desk (500 lx)'], [10000, 'Daylight (10 000 lx)'], [50000, 'Sunshine (50 000 lx)']];
const RELAYS = { '5V': { vr: 5, rc: 70 }, '12V': { vr: 12, rc: 400 }, '24V': { vr: 24, rc: 1600 } };

export const PARTS = {
  resistor: { label: 'Resistor', cat: 'Passive', prefix: 'R', unit: 'Ω', value: '1k', pins: [[-30, 0, '1'], [30, 0, '2']], extra: { watts: 0.25 } },
  pot: { label: 'Potentiometer', cat: 'Passive', prefix: 'RV', unit: 'Ω', value: '10k', pins: [[-30, 0, '1'], [30, 0, '3'], [0, -30, 'W']], extra: { pos: 0.5 } },
  capacitor: { label: 'Capacitor (ceramic)', cat: 'Passive', prefix: 'C', unit: 'F', value: '100n', pins: [[-30, 0, '1'], [30, 0, '2']], extra: { vmax: 50 } },
  ecap: { label: 'Capacitor (electrolytic)', cat: 'Passive', prefix: 'C', unit: 'F', value: '100u', pins: [[-30, 0, '+'], [30, 0, '−']], extra: { vmax: 16 } },
  inductor: { label: 'Inductor', cat: 'Passive', prefix: 'L', unit: 'H', value: '10m', pins: [[-30, 0, '1'], [30, 0, '2']], extra: { dcr: 0.5 } },
  diode: { label: 'Diode', cat: 'Semiconductor', prefix: 'D', unit: '', value: '1N4001', pins: [[-30, 0, 'A'], [30, 0, 'K']], models: 'diode' },
  zener: { label: 'Zener diode', cat: 'Semiconductor', prefix: 'D', unit: '', value: '5V1', pins: [[-30, 0, 'A'], [30, 0, 'K']], models: 'zener' },
  led: { label: 'LED (5 mm)', cat: 'Semiconductor', prefix: 'LED', unit: '', value: 'red', pins: [[-30, 0, 'A'], [30, 0, 'K']] },
  npn: { label: 'NPN transistor', cat: 'Semiconductor', prefix: 'Q', unit: '', value: '2N2222', pins: [[-30, 0, 'B'], [10, -30, 'C'], [10, 30, 'E']], models: 'npn' },
  nmos: { label: 'N-channel MOSFET', cat: 'Semiconductor', prefix: 'Q', unit: '', value: 'IRLZ44N', pins: [[-30, 0, 'G'], [10, -30, 'D'], [10, 30, 'S']], models: 'nmos' },
  timer: { label: '555 timer', cat: 'Semiconductor', prefix: 'U', unit: '', value: 'NE555', pins: [[-50, -30, 'GND'], [-50, -10, 'TRIG'], [-50, 10, 'OUT'], [-50, 30, 'RESET'], [50, 30, 'CTRL'], [50, 10, 'THR'], [50, -10, 'DIS'], [50, -30, 'VCC']] },
  pnp: { label: 'PNP transistor', cat: 'Semiconductor', prefix: 'Q', unit: '', value: '2N3906', pins: [[-30, 0, 'B'], [10, -30, 'E'], [10, 30, 'C']], models: 'pnp' },
  pmos: { label: 'P-channel MOSFET', cat: 'Semiconductor', prefix: 'Q', unit: '', value: 'IRLML6402', pins: [[-30, 0, 'G'], [10, -30, 'S'], [10, 30, 'D']], models: 'pmos' },
  bridge: { label: 'Bridge rectifier', cat: 'Semiconductor', prefix: 'BR', unit: '', value: 'DB107', pins: [[-30, 0, '~'], [30, 0, '~'], [0, -30, '+'], [0, 30, '−']] },
  reg: { label: 'Voltage regulator', cat: 'Semiconductor', prefix: 'U', unit: '', value: 'LM7805', pins: [[-30, 0, 'IN'], [30, 0, 'OUT'], [0, 30, 'GND']] },
  opamp: { label: 'Op-amp', cat: 'Semiconductor', prefix: 'U', unit: '', value: 'LM358', pins: [[-30, -10, '−'], [-30, 10, '+'], [30, 0, 'OUT'], [0, -30, 'V+'], [0, 30, 'V−']] },
  ldr: { label: 'Light sensor (LDR)', cat: 'Sensors', prefix: 'LDR', unit: 'Ω', value: '10k', pins: [[-30, 0, '1'], [30, 0, '2']], extra: { lux: 100 } },
  ntc: { label: 'Thermistor (NTC)', cat: 'Sensors', prefix: 'TH', unit: 'Ω', value: '10k', pins: [[-30, 0, '1'], [30, 0, '2']], extra: { temp: 25, beta: 3950 } },
  fuse: { label: 'Fuse', cat: 'Passive', prefix: 'F', unit: 'A', value: '500m', pins: [[-30, 0, '1'], [30, 0, '2']] },
  siggen: { label: 'Signal generator', cat: 'Sources', prefix: 'SG', unit: '', value: '', pins: [[0, -30, '+'], [0, 30, '−']], extra: { wave: 'sine', freq: 1, amp: 5, offset: 0 } },
  spdt: { label: 'Changeover switch (SPDT)', cat: 'Controls', prefix: 'SW', unit: '', value: 'SPDT', pins: [[-30, 0, 'COM'], [30, -10, 'A'], [30, 10, 'B']], extra: { on: false } },
  battery: { label: 'Battery', cat: 'Sources', prefix: 'B', unit: 'V', value: '9', pins: [[0, -30, '+'], [0, 30, '−']], extra: { cell: 'pp3' } },
  vcc: { label: 'Supply rail (+V)', cat: 'Sources', prefix: 'VCC', unit: 'V', value: '5', pins: [[0, 10, '+']] },
  ground: { label: 'Ground (0 V)', cat: 'Sources', prefix: 'GND', unit: '', value: '', pins: [[0, 0, '0']], noName: true },
  switch: { label: 'Switch (SPST)', cat: 'Controls', prefix: 'SW', unit: '', value: 'SPST', pins: [[-30, 0, '1'], [30, 0, '2']], extra: { on: false } },
  button: { label: 'Push button', cat: 'Controls', prefix: 'SW', unit: '', value: 'momentary', pins: [[-30, 0, '1'], [30, 0, '2']] },
  relay: { label: 'Relay (SPDT)', cat: 'Controls', prefix: 'K', unit: '', value: '5V', pins: [[-40, -20, 'A1'], [-40, 20, 'A2'], [40, 20, 'COM'], [40, -20, 'NO'], [40, 0, 'NC']] },
  lamp: { label: 'Bulb (incandescent)', cat: 'Outputs', prefix: 'LP', unit: '', value: '12V 5W', pins: [[-30, 0, '1'], [30, 0, '2']] },
  motor: { label: 'DC motor (130 size)', cat: 'Outputs', prefix: 'M', unit: '', value: '6V', pins: [[-30, 0, '+'], [30, 0, '−']] },
  buzzer: { label: 'Buzzer (active)', cat: 'Outputs', prefix: 'BZ', unit: '', value: '5V', pins: [[-30, 0, '+'], [30, 0, '−']] },
  voltmeter: { label: 'Voltmeter', cat: 'Meters', prefix: 'VM', unit: '', value: 'DC V', pins: [[-30, 0, '+'], [30, 0, '−']] },
  ammeter: { label: 'Ammeter', cat: 'Meters', prefix: 'AM', unit: '', value: 'DC A', pins: [[-30, 0, '+'], [30, 0, '−']] },
  scope: { label: 'Oscilloscope probe', cat: 'Meters', prefix: 'CH', unit: '', value: '', pins: [[-30, 0, 'IN']], extra: { span: 2 } },
  ic: { label: 'IC / module', cat: 'Other', prefix: 'U', unit: '', value: 'IC', pins: null, extra: { n: 8, pinNames: '' } },
  header: { label: 'Connector', cat: 'Other', prefix: 'J', unit: '', value: '', pins: null, extra: { n: 2 } },
};
// parts whose state changes with time (the live simulation keeps stepping while any are present)
const DYNAMIC = new Set(['capacitor', 'ecap', 'inductor', 'timer', 'motor', 'lamp', 'relay', 'scope', 'siggen']);

export function partPins(p) {
  const def = PARTS[p.type] || PARTS.resistor;
  if (def.pins) return def.pins;
  const n = Math.max(1, Math.min(40, Math.round(+p.n || def.extra.n)));
  if (p.type === 'header') return Array.from({ length: n }, (_, i) => [-20, Math.round((i - (n - 1) / 2) * 2) * 10, String(i + 1)]);
  const names = String(p.pinNames || '').split(',').map((s) => s.trim());
  const half = Math.ceil(n / 2), out = [];
  for (let i = 0; i < n; i++) { const left = i < half, row = left ? i : n - 1 - i; out.push([left ? -50 : 50, Math.round((row - (half - 1) / 2) * 2) * 10, names[i] || String(i + 1)]); }
  return out;
}
export const rotP = ([x, y], r) => { for (let i = 0; i < ((r % 4) + 4) % 4; i++) [x, y] = [-y, x]; return [x, y]; };
export function pinPos(p) { return partPins(p).map((pin) => { const [x, y] = rotP(pin, p.rot || 0); return [p.x + x, p.y + y]; }); }
export const key = (x, y) => `${Math.round(x)},${Math.round(y)}`;
export function onSeg(p, a, b) {
  if (a[0] === b[0]) return p[0] === a[0] && p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);
  if (a[1] === b[1]) return p[1] === a[1] && p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]);
  const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
  if (t < 0 || t > 1) return false;
  return Math.hypot(a[0] + t * (b[0] - a[0]) - p[0], a[1] + t * (b[1] - a[1]) - p[1]) < 0.5;
}

export function netlist(c) {
  const par = new Map();
  const find = (k) => { if (!par.has(k)) par.set(k, k); while (par.get(k) !== k) { par.set(k, par.get(par.get(k))); k = par.get(k); } return k; };
  const uni = (a, b) => { const x = find(a), y = find(b); if (x !== y) par.set(x, y); };
  const keys = new Set();
  for (const p of c.parts) for (const q of pinPos(p)) { const k = key(...q); find(k); keys.add(k); }
  for (const w of c.wires) for (const q of w.pts) keys.add(key(...q));
  const pts = [...keys].map((k) => k.split(',').map(Number));
  for (const w of c.wires) for (let i = 1; i < w.pts.length; i++) uni(key(...w.pts[i - 1]), key(...w.pts[i]));
  const deg = new Map();
  const bump = (k, n = 1) => deg.set(k, (deg.get(k) || 0) + n);
  for (const p of c.parts) for (const q of pinPos(p)) bump(key(...q));
  for (const w of c.wires) {
    if (w.pts.length < 2) continue;
    bump(key(...w.pts[0])); bump(key(...w.pts[w.pts.length - 1]));
    for (let i = 1; i < w.pts.length - 1; i++) bump(key(...w.pts[i]), 2);
    for (let i = 1; i < w.pts.length; i++) for (const q of pts) {
      const k = key(...q);
      if (k !== key(...w.pts[i - 1]) && k !== key(...w.pts[i]) && onSeg(q, w.pts[i - 1], w.pts[i])) { uni(k, key(...w.pts[i - 1])); bump(k, 2); }
    }
  }
  return { nodeOf: (q) => find(key(...q)), deg };
}

// ------------------------------------------------------------------ device equations
const VT = 0.025852;
const expL = (x) => (x < 80 ? Math.exp(x) : Math.exp(80) * (1 + x - 80)); // linear beyond e^80 (no overflow)
const dexpL = (x) => Math.exp(Math.min(x, 80));
function diodeModel(p) {
  if (p.type === 'led') { const vf = (LED_COL[p.value] || LED_COL.red)[1], n = 2, Rs = vf > 2.8 ? 15 : 10; return { n, Rs, Is: 0.02 / Math.exp((vf - 0.02 * Rs) / (n * VT)), imax: 0.03, vr: 5 }; }
  if (p.type === 'zener') return MODELS.zener[p.value] || MODELS.zener['5V1'];
  return MODELS.diode[p.value] || MODELS.diode['1N4148'];
}
// junction current at junction voltage vd (zener: plus reverse breakdown)
function junction(m, vd) {
  const nVt = m.n * VT;
  let i = m.Is * (expL(vd / nVt) - 1), g = m.Is * dexpL(vd / nVt) / nVt;
  if (m.bv) { const x = (-vd - m.bv) / nVt; i -= m.Is * 1e9 * expL(x); g += m.Is * 1e9 * dexpL(x) / nVt; }
  return [i, g + 1e-12];
}
// terminal I–V of junction + series resistance: solve vd + Rs·I(vd) = V
function diodeIV(m, V, st) {
  if (!m.Rs) { const [i, g] = junction(m, V); return { i, g }; }
  // f(vd) = vd + Rs·I(vd) − V is monotonic with its root between 0 and V: safeguarded Newton
  let lo = Math.min(0, V), hi = Math.max(0, V), vd = Math.min(hi, Math.max(lo, st.vd ?? 0));
  let fPrev = Infinity;
  for (let k = 0; k < 200; k++) {
    const [i, g] = junction(m, vd), f = vd + m.Rs * i - V;
    if (f > 0) hi = vd; else lo = vd;
    let nx = vd - f / (1 + m.Rs * g);
    if (!(nx > lo && nx < hi) || Math.abs(f) > 0.5 * fPrev) nx = (lo + hi) / 2;
    fPrev = Math.abs(f);
    if (Math.abs(nx - vd) < 1e-13 || hi - lo < 1e-13) { vd = nx; break; }
    vd = nx;
  }
  st.vd = vd;
  const [i, g] = junction(m, vd);
  return { i, g: g / (1 + m.Rs * g) };
}
function lampSpec(p) { const m = String(p.value).match(/([\d.]+)\s*V\s*([\d.]+)\s*W/i); if (m) { const V = +m[1], W = +m[2]; return { V, W, Rh: V * V / W }; } const R = parseSI(p.value) || 24; return { V: 12, W: 144 / R, Rh: R }; }
function motorSpec(p) { const v = parseSI(String(p.value).replace(/V$/i, '')) || 6, s = v / 6; return { R: 2.7 * s, k: 0.00605 * s, Tf: 4e-4, b: 2.2e-7, J: 2e-6, vr: v }; }
// LDR: resistance at 10 lux = value, falls as light rises (γ ≈ 0.7), about 1 MΩ in the dark
export function ldrR(p) { const R10 = parseSI(p.value) > 0 ? parseSI(p.value) : 1e4, lux = Math.max(0.01, +(p.lux ?? 100)); return Math.max(50, Math.min(1e6, R10 * Math.pow(lux / 10, -0.7))); }
// NTC: R = R25 · e^(B (1/T − 1/298.15))
export function ntcR(p) { const R25 = parseSI(p.value) > 0 ? parseSI(p.value) : 1e4, B = +(p.beta ?? 3950) || 3950, T = Math.max(-55, Math.min(150, +(p.temp ?? 25))) + 273.15; return R25 * Math.exp(B * (1 / T - 1 / 298.15)); }
export function fuseSpec(p) { const In = parseSI(String(p.value).replace(/A$/i, '')) > 0 ? parseSI(String(p.value).replace(/A$/i, '')) : 0.5; return { In, r: 0.15 / In }; }
export function wave(p, t) {
  const A = +(p.amp ?? 5) || 0, o = +(p.offset ?? 0) || 0, f = Math.max(0, +(p.freq ?? 1) || 0), ph = (f * t) % 1;
  if (p.wave === 'square') return o + (ph < 0.5 ? A : -A);
  if (p.wave === 'triangle') return o + A * (ph < 0.25 ? 4 * ph : ph < 0.75 ? 2 - 4 * ph : 4 * ph - 4);
  return o + A * Math.sin(2 * Math.PI * ph);
}
const regSpec = (p) => REGS[p.value] || REGS.LM7805, opSpec = (p) => OPAMPS[p.value] || OPAMPS.LM358, brSpec = (p) => BRIDGES[p.value] || BRIDGES.DB107;
function relaySpec(p) { return RELAYS[p.value] || RELAYS['5V']; }
function batterySpec(p) { const b = BATTERIES[p.cell] || BATTERIES.bench; return { ...b, v: isFinite(parseSI(p.value)) ? parseSI(p.value) : b.v ?? 0 }; }

function solveLinear(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let piv = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-20) return null;
    [A[c], A[piv]] = [A[piv], A[c]]; [b[c], b[piv]] = [b[piv], b[c]];
    for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; if (!f) continue; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / A[r][r]; }
  return x;
}

// ------------------------------------------------------------------ compile → step
// The compiled form maps every part to node indices once; the state object carries everything that
// evolves with time, so the live view can step it many times per frame.
export function compile(c) {
  const { nodeOf } = netlist(c);
  const pins = new Map(c.parts.map((p) => [p.id, pinPos(p).map(nodeOf)]));
  let ref = null;
  const gnds = c.parts.filter((p) => p.type === 'ground');
  if (gnds.length) ref = pins.get(gnds[0].id)[0];
  else { const b = c.parts.find((p) => p.type === 'battery'); if (b) ref = pins.get(b.id)[1]; }
  if (ref == null) return { ok: false, error: c.parts.length ? 'Add a ground (0 V) or a battery to simulate' : '' };
  const alias = new Map(); for (const g of gnds) alias.set(pins.get(g.id)[0], ref);
  const nd = (k) => alias.get(k) ?? k;
  const idx = new Map(); let n = 0;
  const I = (k) => { const kk = nd(k); if (kk === ref) return -1; if (!idx.has(kk)) idx.set(kk, n++); return idx.get(kk); };
  const els = [];
  let nv = 0;
  for (const p of c.parts) {
    const k = pins.get(p.id).map(I);
    const val = parseSI(p.value);
    switch (p.type) {
      case 'resistor': els.push({ t: 'R', p, a: k[0], b: k[1], r: () => Math.max(1e-3, isFinite(val) ? val : 1e3) }); break;
      case 'ldr': els.push({ t: 'R', p, a: k[0], b: k[1], r: () => ldrR(p) }); break;
      case 'ntc': els.push({ t: 'R', p, a: k[0], b: k[1], r: () => ntcR(p) }); break;
      case 'fuse': { const f = fuseSpec(p); els.push({ t: 'R', p, a: k[0], b: k[1], r: (st) => (st.fuse.get(p.id) ? 1e9 : f.r), part: 'fuse', f }); break; }
      case 'spdt': els.push({ t: 'S', p, a: k[0], b: k[1], on: () => !p.on, part: 'a' }, { t: 'S', p, a: k[0], b: k[2], on: () => !!p.on, part: 'b' }); break;
      case 'siggen': els.push({ t: 'V', p, a: k[0], b: k[1], v: (st, dt) => wave(p, st.t + (dt || 0)), rs: 1, j: nv++ }); break;
      case 'pnp': els.push({ t: 'Q', p, B: k[0], E: k[1], C: k[2], pol: -1, m: MODELS.pnp[p.value] || MODELS.pnp['2N3906'], vbe: 0, vbc: 0 }); break;
      case 'pmos': { const m = MODELS.pmos[p.value] || MODELS.pmos.IRLML6402; els.push({ t: 'M', p, G: k[0], S: k[1], D: k[2], pol: -1, m, vgs: 0, vds: 0 }, { t: 'D', p, a: k[2], b: k[1], m: MODELS.diode['1N4001'], st: {}, part: 'body' }); break; }
      case 'bridge': { const b = brSpec(p), m = MODELS.diode[b.diode]; els.push({ t: 'D', p, a: k[0], b: k[2], m, st: {}, part: 'br1' }, { t: 'D', p, a: k[1], b: k[2], m, st: {}, part: 'br2' }, { t: 'D', p, a: k[3], b: k[0], m, st: {}, part: 'br3' }, { t: 'D', p, a: k[3], b: k[1], m, st: {}, part: 'br4' }); break; }
      case 'reg': { const s = regSpec(p); els.push({ t: 'R', p, a: k[0], b: k[2], r: () => (s.v + s.drop) / s.iq, part: 'iq' }, { t: 'REG', p, I: k[0], O: k[1], G: k[2], s, mode: 'reg' }); break; }
      case 'opamp': { const s = opSpec(p); els.push({ t: 'R', p, a: k[3], b: k[4], r: () => s.rq, part: 'iq' }, { t: 'OPA', p, M: k[0], P: k[1], O: k[2], VP: k[3], VN: k[4], s, src: -1, mode: 'lin' }); break; }
      case 'pot': { const R = Math.max(1e-3, isFinite(val) ? val : 1e4); els.push({ t: 'R', p, a: k[0], b: k[2], r: () => Math.max(0.5, R * Math.min(1, Math.max(0, +(p.pos ?? 0.5)))), part: 'a' }, { t: 'R', p, a: k[2], b: k[1], r: () => Math.max(0.5, R * (1 - Math.min(1, Math.max(0, +(p.pos ?? 0.5))))), part: 'b' }); break; }
      case 'capacitor': case 'ecap': els.push({ t: 'C', p, a: k[0], b: k[1], C: isFinite(val) && val > 0 ? val : 1e-7 }); break;
      case 'inductor': els.push({ t: 'L', p, a: k[0], b: k[1], L: isFinite(val) && val > 0 ? val : 1e-2, dcr: Math.max(1e-3, +(p.dcr ?? 0.5)) }); break;
      case 'switch': els.push({ t: 'S', p, a: k[0], b: k[1], on: () => !!p.on }); break;
      case 'button': els.push({ t: 'S', p, a: k[0], b: k[1], on: (st) => st.pressed.has(p.id) }); break;
      case 'voltmeter': case 'scope': els.push({ t: 'R', p, a: k[0], b: k[1] ?? -1, r: () => 1e7 }); break;
      case 'buzzer': els.push({ t: 'R', p, a: k[0], b: k[1], r: () => (parseSI(String(p.value).replace(/V$/i, '')) || 5) / 0.025 }); break;
      case 'lamp': els.push({ t: 'LAMP', p, a: k[0], b: k[1], s: lampSpec(p) }); break;
      case 'motor': els.push({ t: 'MOT', p, a: k[0], b: k[1], s: motorSpec(p) }); break;
      case 'relay': { const s = relaySpec(p); els.push({ t: 'R', p, a: k[0], b: k[1], r: () => s.rc, part: 'coil' }, { t: 'S', p, a: k[2], b: k[3], on: (st) => !!st.relay.get(p.id), part: 'no' }, { t: 'S', p, a: k[2], b: k[4], on: (st) => !st.relay.get(p.id), part: 'nc' }); break; }
      case 'battery': { const s = batterySpec(p); els.push({ t: 'V', p, a: k[0], b: k[1], v: s.v, rs: s.rint, j: nv++ }); break; }
      case 'vcc': els.push({ t: 'V', p, a: k[0], b: -1, v: isFinite(val) ? val : 0, rs: 0, j: nv++ }); break;
      case 'ammeter': els.push({ t: 'V', p, a: k[0], b: k[1], v: 0, rs: 0.01, j: nv++ }); break;
      case 'diode': case 'led': case 'zener': els.push({ t: 'D', p, a: k[0], b: k[1], m: diodeModel(p), st: {} }); break;
      case 'npn': els.push({ t: 'Q', p, B: k[0], C: k[1], E: k[2], m: MODELS.npn[p.value] || MODELS.npn['2N2222'], vbe: 0, vbc: 0 }); break;
      case 'nmos': { const m = MODELS.nmos[p.value] || MODELS.nmos['2N7000']; els.push({ t: 'M', p, G: k[0], D: k[1], S: k[2], m, vgs: 0, vds: 0 }, { t: 'D', p, a: k[2], b: k[1], m: MODELS.diode['1N4001'], st: {}, part: 'body' }); break; }
      case 'timer': {
        // GND, TRIG, OUT, RESET, CTRL, THR, DIS, VCC
        const [g, tr, out, rst, cv, thr, dis, vcc] = k;
        els.push({ t: 'R', p, a: vcc, b: g, r: () => 3300, part: 'iq' }, { t: 'R', p, a: vcc, b: cv, r: () => 5000, part: 'div' }, { t: 'R', p, a: cv, b: g, r: () => 10000, part: 'div' });
        els.push({ t: 'T555', p, g, tr, out, rst, cv, thr, dis, vcc });
        break;
      }
      default: break;
    }
  }
  const dyn = c.parts.some((p) => DYNAMIC.has(p.type));
  return { ok: true, n, nv, els, ref, idx, alias, nd, pins, dyn, parts: c.parts };
}

export function newState() { return { t: 0, x: null, vC: new Map(), iL: new Map(), w: new Map(), ang: new Map(), theta: new Map(), relay: new Map(), latch: new Map(), hist: new Map(), fuse: new Map(), fheat: new Map(), pressed: new Set() }; }
// regulator: which way it is working — regulating, in dropout, current-limited or off. From 'off' or
// 'lim' it always tries regulating first (going straight from one to the other never settles).
function regMode(e, v, cur = e.mode) {
  const vin = v(e.I) - v(e.G), vo = v(e.O) - v(e.G), T = Math.min(e.s.v, vin - e.s.drop), i = 10 * (T - vo);
  const on = e.s.v <= vin - e.s.drop ? 'reg' : 'drop';
  if (cur === 'off') return i > 0 ? on : 'off';
  if (cur === 'lim') return i < e.s.ilim ? on : 'lim';
  return i < 0 ? 'off' : i > e.s.ilim ? 'lim' : on;
}
// op-amp: linear (mid-rail + gain·(IN+ − IN−)) until the output would pass a rail, then pinned to that rail.
// Returns the target as a linear function of node voltages: T = Σ d·v + c.
function opRails(e, v) { return { hi: v(e.VP) - e.s.hi, lo: v(e.VN) + e.s.lo }; }
function opMode(e, v, cur = e.mode) {
  const { hi, lo } = opRails(e, v), lin = (hi + lo) / 2 + e.s.gain * (v(e.P) - v(e.M));
  if (hi <= lo) return 'lo';
  if (cur === 'hi') return lin < hi - 1e-9 ? 'lin' : 'hi';
  if (cur === 'lo') return lin > lo + 1e-9 ? 'lin' : 'lo';
  return lin > hi ? 'hi' : lin < lo ? 'lo' : 'lin';
}
function opTarget(e, v) {
  const g = e.s.gain, { hi, lo } = opRails(e, v);
  if (e.mode === 'hi') return { T: hi, ks: [[e.VP, 1]], c: -e.s.hi };
  if (e.mode === 'lo') return { T: lo, ks: [[e.VN, 1]], c: e.s.lo };
  return { T: (hi + lo) / 2 + g * (v(e.P) - v(e.M)), ks: [[e.VP, 0.5], [e.VN, 0.5], [e.P, g], [e.M, -g]], c: (e.s.lo - e.s.hi) / 2 };
}

// one Newton solve: dt = null → DC operating point (C open, L short, state from st)
export function solveStep(cp, st, dt) {
  const n = cp.n, N = n + cp.nv;
  let x = st.x && st.x.length === N ? st.x.slice() : new Array(N).fill(0);
  const v = (i) => (i < 0 ? 0 : x[i]);
  const gmin = 1e-12;
  let conv = false, it = 0;
  for (; it < 200 && !conv; it++) {
    const A = Array.from({ length: N }, () => new Float64Array(N)), b = new Float64Array(N);
    const G = (a, c, g) => { if (a >= 0) A[a][a] += g; if (c >= 0) A[c][c] += g; if (a >= 0 && c >= 0) { A[a][c] -= g; A[c][a] -= g; } };
    const Ieq = (a, c, i) => { if (a >= 0) b[a] -= i; if (c >= 0) b[c] += i; }; // element current a→c = g·v + i
    for (let i = 0; i < n; i++) A[i][i] += gmin;
    for (const e of cp.els) {
      switch (e.t) {
        case 'R': G(e.a, e.b, 1 / e.r(st)); break;
        case 'S': G(e.a, e.b, e.on(st) ? 20 : 1e-11); break;
        case 'C': if (dt) { const g = e.C / dt, vp = st.vC.get(e.p.id) || 0; G(e.a, e.b, g); Ieq(e.a, e.b, -g * vp); } else G(e.a, e.b, 1e-11); break;
        case 'L': if (dt) { const g = 1 / (e.dcr + e.L / dt), ip = st.iL.get(e.p.id) || 0; G(e.a, e.b, g); Ieq(e.a, e.b, ip * (e.L / dt) * g); } else G(e.a, e.b, 1 / e.dcr); break;
        case 'LAMP': { const th = st.theta.get(e.p.id) ?? 0, R = e.s.Rh * (0.1 + 0.9 * th); G(e.a, e.b, 1 / R); break; }
        case 'MOT': { const w = st.w.get(e.p.id) || 0, g = 1 / e.s.R; G(e.a, e.b, g); Ieq(e.a, e.b, -g * e.s.k * w); break; }
        case 'V': { const r = n + e.j; if (e.a >= 0) { A[e.a][r] += 1; A[r][e.a] += 1; } if (e.b >= 0) { A[e.b][r] -= 1; A[r][e.b] -= 1; } A[r][r] -= e.rs; b[r] = typeof e.v === 'function' ? e.v(st, dt) : e.v; break; }
        case 'D': { const V = v(e.a) - v(e.b), { i, g } = diodeIV(e.m, V, e.st); G(e.a, e.b, g); Ieq(e.a, e.b, i - g * V); break; }
        case 'Q': {
          const m = e.m, nVt = m.n * VT, Is = 1e-14, bf = m.beta, br = 1;
          const ebe = expL(e.vbe / nVt), ebc = expL(e.vbc / nVt);
          const If = Is * (ebe - 1), Ir = Is * (ebc - 1), gf = Is * ebe / nVt, gr = Is * ebc / nVt;
          const Ic = If - Ir * (1 + 1 / br), Ib = If / bf + Ir / br;
          const pol = e.pol || 1; // PNP: the same equations on reversed voltages and currents
          const st2 = (row, i0, dbe, dbc) => { if (row < 0) return; if (e.B >= 0) A[row][e.B] += dbe + dbc; if (e.E >= 0) A[row][e.E] -= dbe; if (e.C >= 0) A[row][e.C] -= dbc; b[row] -= pol * i0 - dbe * pol * e.vbe - dbc * pol * e.vbc; };
          st2(e.C, Ic, gf, -gr * (1 + 1 / br)); st2(e.B, Ib, gf / bf, gr / br); st2(e.E, -(Ic + Ib), -(gf + gf / bf), -(-gr * (1 + 1 / br) + gr / br));
          G(e.B, e.E, gmin); G(e.B, e.C, gmin); G(e.C, e.E, gmin);
          break;
        }
        case 'M': {
          const { id, gm, gds } = mosId(e.m, e.vgs, e.vds);
          // current D→S = id + gm·(vgs−vgs0) + gds·(vds−vds0)
          const i0 = id - gm * e.vgs - gds * e.vds;
          const row = (r, s) => { if (r < 0) return; if (e.G >= 0) A[r][e.G] += s * gm; if (e.S >= 0) A[r][e.S] -= s * (gm + gds); if (e.D >= 0) A[r][e.D] += s * gds; b[r] -= s * (e.pol || 1) * i0; };
          row(e.D, 1); row(e.S, -1);
          G(e.D, e.S, 1e-9); G(e.G, e.S, 1e-12);
          break;
        }
        case 'REG': {
          const s = e.s, Go = 10;
          if (e.mode === 'reg') { // I(IN→OUT) = Go·(V − (vO − vG))
            if (e.I >= 0) { if (e.O >= 0) A[e.I][e.O] -= Go; if (e.G >= 0) A[e.I][e.G] += Go; b[e.I] -= Go * s.v; }
            if (e.O >= 0) { A[e.O][e.O] += Go; if (e.G >= 0) A[e.O][e.G] -= Go; b[e.O] += Go * s.v; }
          } else if (e.mode === 'drop') { G(e.I, e.O, Go); Ieq(e.I, e.O, -Go * s.drop); }
          else if (e.mode === 'lim') { G(e.I, e.O, 1e-9); Ieq(e.I, e.O, s.ilim); }
          else G(e.I, e.O, 1e-9);
          break;
        }
        case 'OPA': {
          const o = opTarget(e, v), Go = 1 / e.s.ro, i = Go * (o.T - v(e.O));
          e.src = i >= 0 ? e.VP : e.VN; // sourcing from V+, sinking into V−
          const ks = o.ks, c0 = o.c;
          for (const [r, sg] of [[e.src, 1], [e.O, -1]]) {
            if (r < 0) continue;
            for (const [k, d] of ks) if (k >= 0) A[r][k] += sg * Go * d;
            if (e.O >= 0) A[r][e.O] -= sg * Go;
            b[r] -= sg * Go * c0;
          }
          break;
        }
        case 'T555': {
          const hi = !!st.latch.get(e.p.id) && (v(e.rst) - v(e.g)) > 0.7;
          if (hi) { G(e.out, e.vcc, 0.1); Ieq(e.vcc, e.out, -0.1 * 1.7); } else { G(e.out, e.g, 0.1); }
          G(e.dis, e.g, hi ? 1e-11 : 0.1);
          G(e.tr, e.g, 1e-9); G(e.thr, e.g, 1e-9); G(e.rst, e.g, 1e-9);
          break;
        }
        default: break;
      }
    }
    const xn = solveLinear(A.map((r) => Array.from(r)), Array.from(b));
    if (!xn) return { ok: false, error: 'The circuit could not be solved — is there a loop of ideal supplies or a supply shorted by a switch?' };
    let dmax = 0; for (let i = 0; i < N; i++) dmax = Math.max(dmax, Math.abs(xn[i] - x[i]));
    x = xn;
    conv = dmax < 1e-7 && it > 0;
    for (const e of cp.els) {
      if (e.t === 'Q') {
        const nVt = e.m.n * VT, pol = e.pol || 1, nbe = pol * (v(e.B) - v(e.E)), nbc = pol * (v(e.B) - v(e.C));
        const lbe = pnjlim(nbe, e.vbe, nVt), lbc = pnjlim(nbc, e.vbc, nVt);
        if (Math.abs(lbe - nbe) > 1e-9 || Math.abs(lbc - nbc) > 1e-9 || Math.abs(lbe - e.vbe) > 1e-7 || Math.abs(lbc - e.vbc) > 1e-7) conv = false;
        e.vbe = lbe; e.vbc = lbc;
      } else if (e.t === 'M') {
        const pol = e.pol || 1, ngs = pol * (v(e.G) - v(e.S)), nds = pol * (v(e.D) - v(e.S));
        const lgs = e.vgs + Math.max(-1, Math.min(1, ngs - e.vgs)), lds = e.vds + Math.max(-4, Math.min(4, nds - e.vds));
        if (Math.abs(lgs - e.vgs) > 1e-8 || Math.abs(lds - e.vds) > 1e-8) conv = false;
        e.vgs = lgs; e.vds = lds;
      } else if (e.t === 'REG') { const m = regMode(e, v); if (m !== e.mode) { conv = false; e.mode = m; } }
      else if (e.t === 'OPA') {
        const m = opMode(e, v); if (m !== e.mode) { conv = false; e.mode = m; }
        const i = (opTarget(e, v).T - v(e.O)) / e.s.ro; if ((i >= 0 ? e.VP : e.VN) !== e.src && Math.abs(i) > 1e-6) conv = false;
      }
    }
  }
  st.x = x;
  return { ok: true, x, conv, it };
}
function pnjlim(vnew, vold, nVt) {
  const vcrit = nVt * Math.log(nVt / (Math.SQRT2 * 1e-14));
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * nVt) {
    if (vold > 0) { const arg = 1 + (vnew - vold) / nVt; vnew = arg > 0 ? vold + nVt * Math.log(arg) : vcrit; } else vnew = nVt * Math.log(vnew / nVt);
  }
  return vnew;
}
function mosId(m, vgs, vds) {
  const lam = 0.01;
  if (vds < 0) { const r = mosId(m, vgs - vds, -vds); return { id: -r.id, gm: -r.gm, gds: r.gm + r.gds }; } // source/drain swap
  const ov = vgs - m.vth;
  if (ov <= 0) { const sub = 1e-9 * Math.exp(Math.max(-40, ov / 0.08)); return { id: sub * (1 - Math.exp(-vds / VT)), gm: sub / 0.08, gds: 1e-12 }; }
  if (vds < ov) { const id = m.k * (ov * vds - vds * vds / 2) * (1 + lam * vds); return { id, gm: m.k * vds * (1 + lam * vds), gds: m.k * (ov - vds) * (1 + lam * vds) + m.k * (ov * vds - vds * vds / 2) * lam }; }
  const id = m.k / 2 * ov * ov * (1 + lam * vds);
  return { id, gm: m.k * ov * (1 + lam * vds), gds: m.k / 2 * ov * ov * lam };
}

// update the time-dependent state after a converged step of length dt
function advance(cp, st, dt) {
  const x = st.x, v = (i) => (i < 0 ? 0 : x[i]);
  for (const e of cp.els) {
    const id = e.p.id;
    if (e.t === 'C') st.vC.set(id, v(e.a) - v(e.b));
    else if (e.t === 'L') { const ip = st.iL.get(id) || 0, g = 1 / (e.dcr + e.L / dt); st.iL.set(id, g * (v(e.a) - v(e.b)) + ip * (e.L / dt) * g); }
    else if (e.t === 'MOT') {
      const s = e.s, w = st.w.get(id) || 0, i = (v(e.a) - v(e.b) - s.k * w) / s.R, T = s.k * i;
      let wn;
      if (Math.abs(w) < 1e-3 && Math.abs(T) <= s.Tf) wn = 0; // static friction: stalled
      else wn = w + dt * (T - Math.sign(w || T) * s.Tf - s.b * w) / s.J;
      if (w !== 0 && Math.sign(wn) !== Math.sign(w) && Math.abs(T) <= s.Tf) wn = 0;
      st.w.set(id, wn); st.ang.set(id, ((st.ang.get(id) || 0) + wn * dt) % (2 * Math.PI));
    } else if (e.t === 'LAMP') {
      const th = st.theta.get(id) ?? 0, R = e.s.Rh * (0.1 + 0.9 * th), V = v(e.a) - v(e.b), P = V * V / R;
      const target = Math.min(1.6, Math.pow(P / e.s.W, 0.6)); // filament heats toward the power share
      st.theta.set(id, th + (target - th) * Math.min(1, dt / 0.06));
    } else if (e.t === 'R' && e.part === 'fuse' && !st.fuse.get(id)) {
      // fuse element heats with (I/In)² above 1.5 × rating: 2 × In blows in ≈ 0.6 s, 10 × In in ≈ 10 ms
      const I = Math.abs(v(e.a) - v(e.b)) / e.f.r, h = (st.fheat.get(id) || 0) + dt * Math.max(0, (I / e.f.In) ** 2 - 2.25) - dt * 0.05;
      st.fheat.set(id, Math.max(0, h));
      if (h > 1) st.fuse.set(id, I);
    } else if (e.t === 'T555') {
      const g = v(e.g), cv = v(e.cv) - g, trig = v(e.tr) - g, thr = v(e.thr) - g, rst = v(e.rst) - g;
      let q = !!st.latch.get(id);
      if (rst < 0.7) q = false; else if (trig < cv / 2) q = true; else if (thr > cv) q = false;
      st.latch.set(id, q);
    }
  }
  updateRelays(cp, st);
  st.t += dt;
  for (const p of cp.parts) if (p.type === 'scope') {
    const k = cp.pins.get(p.id)[0], kk = cp.nd(k), i = kk === cp.ref ? -1 : cp.idx.get(kk);
    const h = st.hist.get(p.id) || []; h.push([st.t, i == null ? 0 : v(i)]);
    const span = Math.max(0.001, +p.span || 2);
    while (h.length > 2 && h[0][0] < st.t - span * 1.05) h.shift();
    if (h.length > 4000) h.splice(0, h.length - 4000);
    st.hist.set(p.id, h);
  }
}
function updateRelays(cp, st, dc = false) {
  const x = st.x, v = (i) => (i < 0 ? 0 : x[i]);
  let changed = false;
  // steady state: a fuse carrying more than 1.5 × its rating blows (it would, given time)
  if (dc) for (const e of cp.els) if (e.part === 'fuse' && !st.fuse.get(e.p.id)) { const I = Math.abs(v(e.a) - v(e.b)) / e.f.r; if (I > 1.5 * e.f.In) { st.fuse.set(e.p.id, I); changed = true; } }
  for (const e of cp.els) if (e.t === 'R' && e.part === 'coil') {
    const s = relaySpec(e.p), V = Math.abs(v(e.a) - v(e.b)), on = !!st.relay.get(e.p.id);
    const nxt = on ? V > 0.1 * s.vr : V >= 0.75 * s.vr; // pull-in 75 %, drop-out 10 % of the rated coil voltage
    if (nxt !== on) { st.relay.set(e.p.id, nxt); changed = true; }
  }
  return changed;
}

// Steady state for a circuit without time-dependent parts (relays settle by fixed-point iteration).
export function operatingPoint(c, pressed = new Set()) {
  const cp = compile(c); if (!cp.ok) return { ok: false, error: cp.error, V: new Map(), parts: new Map(), warnings: [] };
  const st = newState(); st.pressed = pressed;
  let r;
  for (let k = 0; k < 8; k++) { r = solveStep(cp, st, null); if (!r.ok) break; if (!updateRelays(cp, st, true)) break; }
  if (!r.ok) return { ok: false, error: r.error, V: new Map(), parts: new Map(), warnings: [] };
  return results(cp, st, c);
}

// Live simulator: steps the circuit in (scaled) real time.
export class LiveSim {
  constructor(c) { this.c = c; this.cp = compile(c); this.st = newState(); }
  get dynamic() { return this.cp.ok && this.cp.dyn; }
  // keep the physical state (charge, current, speed, latches, scope history) across an edit
  adopt(o) { const st = this.st; for (const k of ['vC', 'iL', 'w', 'ang', 'theta', 'relay', 'latch', 'hist', 'fuse', 'fheat']) if (o[k]) st[k] = o[k]; st.t = o.t; st.x = null; }
  run(seconds, pressed) {
    const cp = this.cp; if (!cp.ok) return { ok: false, error: cp.error, V: new Map(), parts: new Map(), warnings: [] };
    this.st.pressed = pressed || new Set();
    if (cp.dyn && !(seconds > 0)) {
      // no time passes: just solve the present state (capacitors hold their charge)
      if (!this.st.x || this._stale) { const r = solveStep(cp, this.st, 1e-7); if (!r.ok) return { ok: false, error: r.error, V: new Map(), parts: new Map(), warnings: [] }; updateRelays(cp, this.st); }
      this._stale = false;
      return results(cp, this.st, this.c);
    }
    if (!cp.dyn) {
      let r; for (let k = 0; k < 8; k++) { r = solveStep(cp, this.st, null); if (!r.ok) break; if (!updateRelays(cp, this.st, true)) break; }
      if (!r.ok) return { ok: false, error: r.error, V: new Map(), parts: new Map(), warnings: [] };
      return results(cp, this.st, this.c);
    }
    // time step: at most 0.5 ms and at least 60 steps per frame-chunk, with a cap on work per call
    const fmax = Math.max(0, ...this.c.parts.filter((q) => q.type === 'siggen').map((q) => +q.freq || 0)); // ≥ 40 steps per generator cycle
    const steps = Math.min(fmax > 0 ? 1600 : 400, Math.max(8, Math.ceil(seconds / 5e-4), Math.ceil(seconds * fmax * 40)));
    const dt = seconds / steps;
    for (let i = 0; i < steps; i++) {
      const r = solveStep(cp, this.st, dt);
      if (!r.ok) return { ok: false, error: r.error, V: new Map(), parts: new Map(), warnings: [] };
      advance(cp, this.st, dt);
    }
    return results(cp, this.st, this.c);
  }
}
// convenience for tests: simulate `seconds` of time
export function transient(c, seconds, pressed) { const s = new LiveSim(c); let r; const chunk = 0.02; for (let t = 0; t < seconds - 1e-12; t += chunk) r = s.run(Math.min(chunk, seconds - t), pressed); return { ...r, sim: s }; }
export const simulate = (c, pressed) => operatingPoint(c, pressed);

function results(cp, st, c) {
  const x = st.x, n = cp.n, v = (i) => (i < 0 ? 0 : x[i]);
  const V = new Map([[cp.ref, 0]]);
  for (const [k, i] of cp.idx) V.set(k, x[i]);
  for (const [a, r] of cp.alias) V.set(a, V.get(r) ?? 0);
  const res = new Map();
  const add = (id, o) => res.set(id, { ...(res.get(id) || {}), ...o });
  for (const e of cp.els) {
    const id = e.p.id;
    switch (e.t) {
      case 'R': {
        const vv = v(e.a) - v(e.b), i = vv / e.r(st);
        if (e.p.type === 'pot') { const r = res.get(id) || { p: 0 }; add(id, { p: r.p + vv * i, ...(e.part === 'a' ? { i } : {}), v: v(cp.pins.get(id).map((k) => (cp.nd(k) === cp.ref ? -1 : cp.idx.get(cp.nd(k))))[0]) - v(cp.pins.get(id).map((k) => (cp.nd(k) === cp.ref ? -1 : cp.idx.get(cp.nd(k))))[1]) }); }
        else if (e.part === 'coil') add(id, { i, v: vv, p: vv * i, on: !!st.relay.get(id) });
        else if (e.part === 'fuse') add(id, { i, v: vv, p: vv * i, blown: st.fuse.has(id), blownAt: st.fuse.get(id), rating: e.f.In });
        else if (e.part === 'iq' && (e.p.type === 'reg' || e.p.type === 'opamp')) add(id, { iq: i });
        else if (!e.part) add(id, { i, v: vv, p: vv * i });
        else if (e.p.type === 'timer' && e.part === 'iq') add(id, { iq: i });
        break;
      }
      case 'S': { const vv = v(e.a) - v(e.b), i = vv * (e.on(st) ? 20 : 1e-11); if (!e.part) add(id, { i, v: vv, p: vv * i }); else if (e.p.type === 'spdt') { if (e.on(st)) add(id, { i, v: vv, p: vv * i, to: e.part.toUpperCase() }); } else add(id, { [e.part + 'I']: i }); break; }
      case 'C': { const vv = v(e.a) - v(e.b); add(id, { v: vv, i: st.t ? (vv - (st.vCprev?.get(id) ?? vv)) : 0, p: 0 }); break; }
      case 'L': { const vv = v(e.a) - v(e.b); add(id, { v: vv, i: st.iL.get(id) ?? vv / e.dcr, p: 0 }); break; }
      case 'LAMP': { const th = st.theta.get(id) ?? 0, R = e.s.Rh * (0.1 + 0.9 * th), vv = v(e.a) - v(e.b), i = vv / R; add(id, { v: vv, i, p: vv * i, glow: Math.min(1, Math.pow(Math.max(0, th), 2.2)), theta: th, rated: e.s }); break; }
      case 'MOT': { const w = st.w.get(id) || 0, vv = v(e.a) - v(e.b), i = (vv - e.s.k * w) / e.s.R; add(id, { v: vv, i, p: vv * i, ang: (st.ang.get(id) || 0) * 180 / Math.PI, rpm: w * 60 / (2 * Math.PI), stall: Math.abs(w) < 1 && Math.abs(i) > 0.05 }); break; }
      case 'V': { const i = -x[n + e.j], vv = v(e.a) - v(e.b); add(id, { i, v: vv, p: vv * i }); break; }
      case 'D': {
        const vv = v(e.a) - v(e.b), { i } = diodeIV(e.m, vv, { vd: e.st.vd });
        if (e.part === 'body') add(id, { ibody: i });
        else if (e.part?.startsWith('br')) { // bridge: DC out, current out of +, worst diode current / reverse voltage
          const P = cp.pins.get(id).map((k) => (cp.nd(k) === cp.ref ? -1 : cp.idx.get(cp.nd(k)))), o = res.get(id) || { p: 0, i: 0, dmax: 0, vrev: 0 };
          add(id, { v: v(P[2]) - v(P[3]), i: o.i + (e.part === 'br1' || e.part === 'br2' ? i : 0), p: o.p + vv * i, dmax: Math.max(o.dmax, i), vrev: Math.max(o.vrev, -vv) });
        } else add(id, { i, v: vv, p: vv * i });
        break;
      }
      case 'Q': {
        const pol = e.pol || 1, Is = 1e-14, nVt = e.m.n * VT, vbe = pol * (v(e.B) - v(e.E)), vbc = pol * (v(e.B) - v(e.C));
        const If = Is * (expL(vbe / nVt) - 1), Ir = Is * (expL(vbc / nVt) - 1);
        const ic = If - 2 * Ir, ib = If / e.m.beta + Ir, vce = pol * (v(e.C) - v(e.E)); // PNP: V EB, V EC, currents out of C
        add(id, { i: ic, ib, vbe, v: vce, p: ic * vce + ib * vbe, sat: vce < 0.3 && ic > 1e-4 });
        break;
      }
      case 'M': { const pol = e.pol || 1, vgs = pol * (v(e.G) - v(e.S)), vds = pol * (v(e.D) - v(e.S)), { id: idd } = mosId(e.m, vgs, vds); add(id, { i: idd, v: vds, vgs, p: idd * vds, on: vgs > e.m.vth + 1 }); break; }
      case 'REG': {
        const vin = v(e.I) - v(e.G), vo = v(e.O) - v(e.G), mode = e.mode;
        const i = mode === 'reg' ? 10 * (e.s.v - vo) : mode === 'drop' ? 10 * (vin - e.s.drop - vo) : mode === 'lim' ? e.s.ilim : 0;
        add(id, { vin, v: vo, i, p: (vin - vo) * i, mode, spec: e.s });
        break;
      }
      case 'OPA': {
        const o = opTarget(e, v), vo = v(e.O), i = (o.T - vo) / e.s.ro;
        add(id, { vp: v(e.P), vm: v(e.M), v: vo, i, sup: v(e.VP) - v(e.VN), sat: e.mode === 'hi' ? 'high' : e.mode === 'lo' ? 'low' : '', p: Math.abs(i) * Math.abs((i >= 0 ? v(e.VP) : v(e.VN)) - vo), spec: e.s });
        break;
      }
      case 'T555': add(id, { out: !!st.latch.get(id) && v(e.rst) - v(e.g) > 0.7, vcc: v(e.vcc) - v(e.g), i: 0 }); break;
      default: break;
    }
  }
  return { ok: true, t: st.t, V, parts: res, warnings: warnings(c, cp, res, st), hist: st.hist, pinNode: (p, k) => cp.nd(cp.pins.get(p.id)?.[k]) };
}

// ------------------------------------------------------------------ checks
const E12 = [1, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.6, 6.8, 8.2];
const E24 = [1, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2, 2.2, 2.4, 2.7, 3, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];
export function nearestE(v, series = E12) {
  if (!(v > 0)) return null;
  const dec = 10 ** Math.floor(Math.log10(v)), m = v / dec;
  const cand = [...series.map((s) => s * dec), 10 * dec];
  return cand.reduce((a, b) => (Math.abs(Math.log(b / v)) < Math.abs(Math.log(a / v)) ? b : a));
}
const isE24 = (v) => v > 0 && Math.abs(nearestE(v, E24) / v - 1) < 0.005;
const fmtR = (v) => fmtSI(v, 'Ω').replace(/\.00 /, ' ');

function warnings(c, cp, res, st) {
  const out = [];
  const W = (level, msg, ids) => out.push({ level, msg, ids });
  const nodeParts = new Map(); // node → [{p, pin}]
  for (const p of c.parts) cp.pins.get(p.id)?.forEach((k, i) => { const kk = cp.nd(k); if (!nodeParts.has(kk)) nodeParts.set(kk, []); nodeParts.get(kk).push({ p, i }); });
  const across = (p, a, b) => { const P = cp.pins.get(p.id); return [cp.nd(P[a]), cp.nd(P[b])]; };
  for (const p of c.parts) {
    const r = res.get(p.id); if (!r) continue;
    const I = Math.abs(r.i ?? 0), P = Math.abs(r.p ?? 0);
    switch (p.type) {
      case 'battery': {
        const s = batterySpec(p);
        if (I > Math.max(1, s.v / s.rint * 0.5)) W('err', `Short circuit on ${p.name}: ${fmtSI(I, 'A')} — the battery heats up and the wires can melt`, [p.id]);
        else if (I > 0.5 && p.cell === 'pp3') W('warn', `${p.name}: a 9 V PP3 delivering ${fmtSI(I, 'A')} sags badly and goes flat in minutes`, [p.id]);
        if (r.i < -0.001 && p.cell !== 'bench') W('warn', `${p.name} is being charged backwards (${fmtSI(-r.i, 'A')} into +)`, [p.id]);
        break;
      }
      case 'vcc': if (I > 3) W('err', `Short circuit on the ${p.name} rail (${fmtSI(I, 'A')})`, [p.id]); break;
      case 'resistor': case 'pot': {
        const w = +p.watts || 0.25;
        if (P > w) W('err', `${p.name} dissipates ${fmtSI(P, 'W')} — over its ${w} W rating, it will burn (use ≥ ${nearestE(P * 2, [1, 2, 3, 5])} W)`, [p.id]);
        else if (P > w * 0.6) W('warn', `${p.name} runs hot: ${fmtSI(P, 'W')} of its ${w} W rating — derate to ≤ 60 %`, [p.id]);
        break;
      }
      case 'led': {
        if (r.i > 0.03) W('err', `${p.name} would burn out: ${fmtSI(r.i, 'A')} (absolute max ≈ 30 mA) — add or increase the series resistor`, [p.id]);
        else if (r.i > 0.021) W('warn', `${p.name}: ${fmtSI(r.i, 'A')} is above the rated 20 mA — shorter life`, [p.id]);
        if (r.v < -5) W('err', `${p.name} is reverse-biased by ${fmtSI(-r.v, 'V')} — LEDs only take about 5 V in reverse`, [p.id]);
        break;
      }
      case 'diode': case 'zener': {
        const m = diodeModel(p);
        if (m.imax && r.i > m.imax) W('err', `${p.name} (${p.value}) carries ${fmtSI(r.i, 'A')} — rated ${fmtSI(m.imax, 'A')}`, [p.id]);
        if (m.vr && -r.v > m.vr) W('err', `${p.name} (${p.value}) sees ${fmtSI(-r.v, 'V')} reverse — rated ${m.vr} V`, [p.id]);
        if (m.pmax && P > m.pmax) W('err', `${p.name} dissipates ${fmtSI(P, 'W')} — a ${m.pmax} W zener; add or increase its series resistor`, [p.id]);
        break;
      }
      case 'capacitor': case 'ecap': {
        const vmax = +p.vmax || PARTS[p.type].extra.vmax;
        if (Math.abs(r.v) > vmax) W('err', `${p.name} has ${fmtSI(Math.abs(r.v), 'V')} across it — rated ${vmax} V`, [p.id]);
        if (p.type === 'ecap' && r.v < -1) W('err', `${p.name} (electrolytic) is connected backwards: ${fmtSI(r.v, 'V')} — it can bulge or burst`, [p.id]);
        break;
      }
      case 'npn': case 'pnp': {
        const m = MODELS[p.type][p.value] || (p.type === 'pnp' ? MODELS.pnp['2N3906'] : MODELS.npn['2N2222']);
        if (r.i > m.icmax) W('err', `${p.name} (${p.value}): collector current ${fmtSI(r.i, 'A')} is over its ${fmtSI(m.icmax, 'A')} limit`, [p.id]);
        if (P > m.pmax) W('err', `${p.name} (${p.value}) dissipates ${fmtSI(P, 'W')} — over ${m.pmax} W; it overheats${r.sat ? '' : ' (not fully switched on — lower the base resistor)'}`, [p.id]);
        if (r.v > m.vceo) W('err', `${p.name}: ${fmtSI(r.v, 'V')} across ${p.type === 'pnp' ? 'emitter–collector' : 'collector–emitter'} — rated ${m.vceo} V`, [p.id]);
        if (r.ib > 0.05 && !m.darlington) W('err', `${p.name}: base current ${fmtSI(r.ib, 'A')} — the base needs a series resistor`, [p.id]);
        if (r.i > 0.005 && !r.sat && r.ib > 0 && P > m.pmax * 0.3) W('warn', `${p.name} is only partly on (V CE ${fmtSI(r.v, 'V')}) — as a switch it should saturate; use a smaller base resistor`, [p.id]);
        break;
      }
      case 'nmos': case 'pmos': {
        const m = MODELS[p.type][p.value] || (p.type === 'pmos' ? MODELS.pmos.IRLML6402 : MODELS.nmos['2N7000']), pm = p.type === 'pmos';
        if (r.i > m.idmax) W('err', `${p.name} (${p.value}): drain current ${fmtSI(r.i, 'A')} over its ${m.idmax} A limit`, [p.id]);
        if (P > m.pmax) W('err', `${p.name} (${p.value}) dissipates ${fmtSI(P, 'W')} — needs a heatsink or more gate voltage`, [p.id]);
        if (Math.abs(r.vgs) > 20) W('err', `${p.name}: gate–source ${fmtSI(r.vgs, 'V')} exceeds ±20 V — the gate oxide breaks down`, [p.id]);
        if (r.v > m.vds) W('err', `${p.name}: ${fmtSI(r.v, 'V')} drain–source — rated ${m.vds} V`, [p.id]);
        const [g] = across(p, 0, 2);
        const onGate = (nodeParts.get(g) || []).filter((x) => x.p !== p);
        if (!onGate.length || onGate.every((x) => ['switch', 'button', 'spdt'].includes(x.p.type))) W('warn', `${p.name}: the gate is floating when nothing drives it — add a 10 kΩ ${pm ? 'pull-up from gate to source' : 'pull-down from gate to source'}`, [p.id]);
        if (r.i > 0.05 && r.vgs < m.vth + 2) W('warn', `${p.name} is barely on (V ${pm ? 'SG' : 'GS'} ${fmtSI(r.vgs, 'V')}, threshold ${m.vth} V) — use a logic-level MOSFET or drive the gate ${pm ? 'lower' : 'higher'}`, [p.id]);
        break;
      }
      case 'fuse': if (r.blown) W('err', `${p.name} has blown: ${fmtSI(r.blownAt, 'A')} through a ${fmtSI(r.rating, 'A')} fuse — find the fault, then Replace fuse`, [p.id]); else if (I > r.rating) W('warn', `${p.name} carries ${fmtSI(I, 'A')}, over its ${fmtSI(r.rating, 'A')} rating — it will blow`, [p.id]); break;
      case 'reg': {
        const sp = r.spec;
        if (r.vin > sp.vmax) W('err', `${p.name} (${p.value}): ${fmtSI(r.vin, 'V')} in — the maximum input is ${sp.vmax} V`, [p.id]);
        if (r.mode === 'lim') W('err', `${p.name} (${p.value}) is overloaded — it is current-limiting at about ${sp.ilim} A and the output has dropped`, [p.id]);
        else if (r.mode === 'drop' && r.vin > 0.5) W('warn', `${p.name} (${p.value}) needs at least ${(sp.v + sp.drop).toFixed(1)} V in to give ${sp.v} V — it only has ${fmtSI(r.vin, 'V')}`, [p.id]);
        if (r.p > 1.5) W('err', `${p.name} turns ${fmtSI(r.p, 'W')} into heat — it needs a heatsink (or use a switching regulator)`, [p.id]);
        else if (r.p > 0.8) W('warn', `${p.name} turns ${fmtSI(r.p, 'W')} into heat — it will get too hot to touch without a heatsink`, [p.id]);
        break;
      }
      case 'opamp': {
        const sp = r.spec;
        if (r.sup > sp.vmax) W('err', `${p.name} (${p.value}): ${fmtSI(r.sup, 'V')} across the supply pins — the maximum is ${sp.vmax} V`, [p.id]);
        else if (r.sup < 3 && st.t >= 0) W('warn', `${p.name} (${p.value}) has only ${fmtSI(r.sup, 'V')} of supply — connect V+ and V−`, [p.id]);
        break;
      }
      case 'bridge': {
        const sp = BRIDGES[p.value] || BRIDGES.DB107;
        // a reservoir capacitor charging gives short peaks well above the average rating; only the surge rating (IFSM) is a hard limit
        if (r.dmax > sp.ifsm) W('err', `${p.name} (${p.value}): ${fmtSI(r.dmax, 'A')} surge through a diode — the surge rating is ${sp.ifsm} A`, [p.id]);
        else if (Math.abs(r.i) > sp.imax && (st.t === 0 || st.t > 0.5)) W('warn', `${p.name} (${p.value}) delivers ${fmtSI(Math.abs(r.i), 'A')} — rated ${sp.imax} A average; use a bigger bridge`, [p.id]);
        if (r.vrev > sp.vr) W('err', `${p.name} (${p.value}): ${fmtSI(r.vrev, 'V')} reverse — rated ${sp.vr} V`, [p.id]);
        break;
      }
      case 'timer': if (r.vcc != null && (r.vcc < 4.5 || r.vcc > 16) && st.t > 0) W('warn', `${p.name} (NE555) supply is ${fmtSI(r.vcc, 'V')} — it needs 4.5–16 V`, [p.id]); break;
      case 'lamp': if (r.theta > 1.25) W('err', `${p.name} is over-driven (${fmtSI(Math.abs(r.v), 'V')} on a ${r.rated.V} V bulb) — the filament will blow`, [p.id]); break;
      case 'motor': { const s = motorSpec(p); if (Math.abs(r.v) > s.vr * 1.5) W('warn', `${p.name}: ${fmtSI(Math.abs(r.v), 'V')} on a ${s.vr} V motor — it overheats`, [p.id]); if (r.stall && st.t > 0.5) W('warn', `${p.name} is stalled, drawing ${fmtSI(Math.abs(r.i), 'A')}`, [p.id]); break; }
      case 'buzzer': if (Math.abs(r.v) < 2 && Math.abs(r.v) > 0.05) W('info', `${p.name} gets only ${fmtSI(r.v, 'V')} — an active buzzer needs about 3 V to sound`, [p.id]); break;
      default: break;
    }
    if (p.type === 'resistor') { const v = parseSI(p.value); if (v > 0 && !isE24(v)) W('info', `${p.name} = ${fmtR(v)} is not a standard value — nearest E12: ${fmtR(nearestE(v))}`, [p.id]); }
  }
  // inductive loads switched by a transistor without a flyback diode
  for (const p of c.parts.filter((x) => x.type === 'relay' || x.type === 'motor' || x.type === 'inductor')) {
    const [a, b] = p.type === 'relay' ? across(p, 0, 1) : across(p, 0, 1);
    const sw = [...(nodeParts.get(a) || []), ...(nodeParts.get(b) || [])].some((x) => ['npn', 'nmos'].includes(x.p.type));
    if (!sw) continue;
    const hasDiode = c.parts.some((d) => (d.type === 'diode' || d.type === 'zener') && (() => { const [da, dk] = across(d, 0, 1); return (da === a && dk === b) || (da === b && dk === a); })());
    if (!hasDiode) W('warn', `${p.name} is switched by a transistor with no flyback diode across it — the voltage spike at switch-off can destroy the transistor (add a 1N4001, cathode to +)`, [p.id]);
  }
  return out;
}

export function circuitIssues(c) {
  const out = [];
  const { deg } = netlist(c);
  for (const p of c.parts) {
    if (p.type === 'ground' || p.type === 'ic' || p.type === 'header') continue;
    const pp = pinPos(p), names = partPins(p);
    const open = pp.map((q, i) => ((deg.get(key(...q)) || 0) < 2 ? names[i][2] : null)).filter(Boolean)
      .filter((nm) => !(p.type === 'relay' && (nm === 'NC' || nm === 'NO')) && !(p.type === 'spdt' && (nm === 'A' || nm === 'B')) && !(p.type === 'timer' && nm === 'CTRL') && !(p.type === 'pot' && nm !== 'W' && false));
    if (open.length) out.push({ level: 'warn', msg: `${p.name}: pin${open.length > 1 ? 's' : ''} ${open.join(', ')} not connected`, ids: [p.id] });
    if (p.type === 'timer' && pp[3] && (deg.get(key(...pp[3])) || 0) < 2) out.push({ level: 'warn', msg: `${p.name}: tie RESET (pin 4) to VCC or the 555 may not run`, ids: [p.id] });
  }
  return out;
}

export function batteryLife(p, current) {
  const s = batterySpec(p); if (!isFinite(s.mah) || !(current > 1e-6)) return null;
  const h = s.mah / 1000 / current; return h;
}

export function spiceNetlist(c, title) {
  const { nodeOf } = netlist(c);
  const gnds = new Set(c.parts.filter((p) => p.type === 'ground').map((p) => nodeOf(pinPos(p)[0])));
  const names = new Map(); let k = 1;
  const N = (q) => { const n = nodeOf(q); if (gnds.has(n)) return '0'; if (!names.has(n)) names.set(n, String(k++)); return names.get(n); };
  const lines = [`* ${title} — exported from LinesCAD`];
  const models = new Set();
  let dyn = false;
  for (const p of c.parts) {
    const q = pinPos(p).map(N), nm = String(p.name || p.id).replace(/\s+/g, '_');
    switch (p.type) {
      case 'resistor': lines.push(`R${nm} ${q[0]} ${q[1]} ${p.value}`); break;
      case 'ldr': lines.push(`R${nm} ${q[0]} ${q[1]} ${ldrR(p).toPrecision(4)} ; LDR at ${p.lux ?? 100} lux`); break;
      case 'ntc': lines.push(`R${nm} ${q[0]} ${q[1]} ${ntcR(p).toPrecision(4)} ; NTC at ${p.temp ?? 25} °C`); break;
      case 'fuse': lines.push(`R${nm} ${q[0]} ${q[1]} ${fuseSpec(p).r.toPrecision(3)} ; ${p.value}A fuse`); break;
      case 'spdt': lines.push(`R${nm}a ${q[0]} ${q[1]} ${p.on ? '100G' : '50m'}`, `R${nm}b ${q[0]} ${q[2]} ${p.on ? '50m' : '100G'}`); break;
      case 'siggen': {
        const A = +(p.amp ?? 5), o = +(p.offset ?? 0), f = +(p.freq ?? 1);
        lines.push(p.wave === 'square' ? `V${nm} ${q[0]} ${nm}_o PULSE(${o - A} ${o + A} 0 1u 1u ${1 / f / 2} ${1 / f})` : p.wave === 'triangle' ? `V${nm} ${q[0]} ${nm}_o PULSE(${o - A} ${o + A} 0 ${1 / f / 2} ${1 / f / 2} 0 ${1 / f})` : `V${nm} ${q[0]} ${nm}_o SIN(${o} ${A} ${f})`, `R${nm}_o ${nm}_o ${q[1]} 1`);
        dyn = true; break;
      }
      case 'bridge': { const b = BRIDGES[p.value] || BRIDGES.DB107, m = MODELS.diode[b.diode]; lines.push(`D${nm}1 ${q[0]} ${q[2]} D${b.diode}`, `D${nm}2 ${q[1]} ${q[2]} D${b.diode}`, `D${nm}3 ${q[3]} ${q[0]} D${b.diode}`, `D${nm}4 ${q[3]} ${q[1]} D${b.diode}`); models.add(`.model D${b.diode} D(Is=${m.Is} N=${m.n} Rs=${m.Rs} BV=${m.vr})`); break; }
      case 'reg': lines.push(`* ${nm}: ${p.value} regulator IN=${q[0]} OUT=${q[1]} GND=${q[2]} — use your simulator's ${p.value} model`); break;
      case 'opamp': lines.push(`* ${nm}: ${p.value} op-amp IN-=${q[0]} IN+=${q[1]} OUT=${q[2]} V+=${q[3]} V-=${q[4]} — use your simulator's ${p.value} model`); break;
      case 'buzzer': lines.push(`R${nm} ${q[0]} ${q[1]} ${(parseSI(String(p.value).replace(/V$/i, '')) || 5) / 0.025}`); break;
      case 'lamp': lines.push(`R${nm} ${q[0]} ${q[1]} ${lampSpec(p).Rh.toFixed(2)} ; hot resistance`); break;
      case 'motor': lines.push(`R${nm} ${q[0]} ${q[1]} ${motorSpec(p).R.toFixed(2)} ; armature (stalled)`); break;
      case 'pot': { const R = parseSI(p.value), t = +(p.pos ?? 0.5); lines.push(`R${nm}a ${q[0]} ${q[2]} ${Math.max(0.5, R * t)}`, `R${nm}b ${q[2]} ${q[1]} ${Math.max(0.5, R * (1 - t))}`); break; }
      case 'capacitor': case 'ecap': lines.push(`C${nm} ${q[0]} ${q[1]} ${p.value}`); dyn = true; break;
      case 'inductor': lines.push(`L${nm} ${q[0]} ${q[1]} ${p.value}`); dyn = true; break;
      case 'diode': { const m = MODELS.diode[p.value] || MODELS.diode['1N4148']; lines.push(`D${nm} ${q[0]} ${q[1]} D${p.value}`); models.add(`.model D${p.value} D(Is=${m.Is} N=${m.n} Rs=${m.Rs} BV=${m.vr})`); break; }
      case 'zener': { const m = MODELS.zener[p.value] || MODELS.zener['5V1']; lines.push(`D${nm} ${q[0]} ${q[1]} DZ${p.value}`); models.add(`.model DZ${p.value} D(Is=${m.Is} N=${m.n} Rs=${m.Rs} BV=${m.bv} IBV=5m)`); break; }
      case 'led': { const m = diodeModel(p); lines.push(`D${nm} ${q[0]} ${q[1]} LED_${p.value}`); models.add(`.model LED_${p.value} D(Is=${m.Is.toExponential(3)} N=${m.n} Rs=${m.Rs})`); break; }
      case 'npn': { const m = MODELS.npn[p.value] || MODELS.npn['2N2222']; lines.push(`Q${nm} ${q[1]} ${q[0]} ${q[2]} Q${p.value}`); models.add(`.model Q${p.value} NPN(Is=1e-14 Bf=${m.beta} Br=1${m.n !== 1 ? ` Nf=${m.n}` : ''})`); break; }
      case 'pnp': { const m = MODELS.pnp[p.value] || MODELS.pnp['2N3906']; lines.push(`Q${nm} ${q[2]} ${q[0]} ${q[1]} Q${p.value}`); models.add(`.model Q${p.value} PNP(Is=1e-14 Bf=${m.beta} Br=1${m.n !== 1 ? ` Nf=${m.n}` : ''})`); break; }
      case 'pmos': { const m = MODELS.pmos[p.value] || MODELS.pmos.IRLML6402; lines.push(`M${nm} ${q[2]} ${q[0]} ${q[1]} ${q[1]} M${p.value}`); models.add(`.model M${p.value} PMOS(Vto=-${m.vth} Kp=${m.k} Lambda=0.01)`); break; }
      case 'nmos': { const m = MODELS.nmos[p.value] || MODELS.nmos['2N7000']; lines.push(`M${nm} ${q[1]} ${q[0]} ${q[2]} ${q[2]} M${p.value}`); models.add(`.model M${p.value} NMOS(Vto=${m.vth} Kp=${m.k} Lambda=0.01)`); break; }
      case 'battery': { const s = batterySpec(p); lines.push(`V${nm} ${q[0]} ${nm}_int DC ${s.v}`, `R${nm}_int ${nm}_int ${q[1]} ${s.rint}`); break; }
      case 'vcc': lines.push(`V${nm} ${q[0]} 0 DC ${parseSI(p.value)}`); break;
      case 'ammeter': lines.push(`V${nm} ${q[0]} ${q[1]} DC 0`); break;
      case 'switch': lines.push(`R${nm} ${q[0]} ${q[1]} ${p.on ? '50m' : '100G'}`); break;
      case 'button': lines.push(`R${nm} ${q[0]} ${q[1]} 100G ; open`); break;
      case 'relay': lines.push(`R${nm}_coil ${q[0]} ${q[1]} ${relaySpec(p).rc}`, `R${nm}_nc ${q[2]} ${q[4]} 50m ; de-energised`); break;
      case 'timer': lines.push(`* ${nm}: NE555 ${q.join(' ')} — use your simulator's 555 subcircuit (pins 1..8)`); dyn = true; break;
      default: break;
    }
  }
  return [...lines, ...models, dyn ? '.tran 1m 2' : '.op', '.end', ''].join('\n');
}
