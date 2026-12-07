// Power & control simulator (Electronics → Power). Each step builds the circuit from the parts and
// their state (breaker on/tripped, contactor pulled in, timer running…), solves it twice — a 50 Hz
// phasor solve for the AC side and a DC solve (Newton for PV modules) — then lets the devices react:
// coils pull in or drop out, breakers and fuses heat up and trip, RCDs see residual current, motors
// accelerate, generators regulate, inverters track the maximum power point, batteries charge.
// Wires are ideal inside a net; their currents are recovered afterwards from the terminal currents.
// Everything is an estimate from datasheet-style figures — good for learning, not for certification.
import { PTYPES, termsOf, termPos, coilOf, PV_MODULES, VOLTS, WIRE_IZ, nPoles } from './powerparts.js';

// ================================================================ complex numbers ([re, im])
const cx = (re, im = 0) => [re, im];
const cadd = (a, b) => [a[0] + b[0], a[1] + b[1]];
const csub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const cdiv = (a, b) => { const d = b[0] * b[0] + b[1] * b[1] || 1e-30; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
const cinv = (a) => cdiv([1, 0], a);
const cabs = (a) => Math.hypot(a[0], a[1]);
const cscale = (a, k) => [a[0] * k, a[1] * k];
const cconj = (a) => [a[0], -a[1]];
const polar = (m, deg) => [m * Math.cos(deg * Math.PI / 180), m * Math.sin(deg * Math.PI / 180)];
const cang = (a) => Math.atan2(a[1], a[0]) * 180 / Math.PI;
const A = polar(1, 120), A2 = polar(1, -120);
export { cabs, cang };

const EARTH = 'EARTH';
const RC = 1e-3; // closed contact (Ω)
const YC = [1 / RC, 0];
const RHO = 0.0175 * 1.2; // copper at working temperature, Ω·mm²/m
const PH = [0, -120, 120];
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const cpcOf = (mm2) => (mm2 <= 1.5 ? (mm2 <= 1 ? mm2 : 1) : mm2 <= 2.5 ? 1.5 : mm2 <= 6 ? 2.5 : mm2 <= 10 ? 4 : mm2 <= 16 ? 6 : mm2 <= 35 ? 16 : mm2 / 2);
export const vPair = (v) => VOLTS[v] || VOLTS['230/400'];

// protection curves: time to trip (s) at x = I / setting
const T_MCB = (x) => (x <= 1.13 ? Infinity : 1200 / (x * x - 1.2) ** 2);
const T_FUSE = (x, k = 'gG') => (k === 'aM' ? (x <= 4 ? Infinity : 20 / (x - 4) ** 2) : x <= (k === 'gPV' ? 1.35 : 1.3) ? Infinity : 60 / (x - (k === 'gPV' ? 1.35 : 1.3)) ** 3);
const T_C10 = (x) => (x <= 1.05 ? Infinity : 300 / (x * x - 1.1));
const MAG = { B: 5, C: 10, D: 20 };
export const magOf = (curve) => MAG[curve] || 5;
export { T_MCB, T_FUSE, T_C10 };

// ================================================================ dense LU (complex and real)
function luC(n, Re, Im) {
  const piv = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    let p = k, best = -1;
    for (let i = k; i < n; i++) { const m = Re[i * n + k] ** 2 + Im[i * n + k] ** 2; if (m > best) { best = m; p = i; } }
    piv[k] = p;
    if (p !== k) for (let j = 0; j < n; j++) { const a = k * n + j, b = p * n + j; let t = Re[a]; Re[a] = Re[b]; Re[b] = t; t = Im[a]; Im[a] = Im[b]; Im[b] = t; }
    const dr = Re[k * n + k], di = Im[k * n + k], dd = dr * dr + di * di || 1e-300;
    for (let i = k + 1; i < n; i++) {
      const ar = Re[i * n + k], ai = Im[i * n + k]; if (!ar && !ai) continue;
      const fr = (ar * dr + ai * di) / dd, fi = (ai * dr - ar * di) / dd;
      Re[i * n + k] = fr; Im[i * n + k] = fi;
      for (let j = k + 1; j < n; j++) { const br = Re[k * n + j], bi = Im[k * n + j]; if (!br && !bi) continue; Re[i * n + j] -= fr * br - fi * bi; Im[i * n + j] -= fr * bi + fi * br; }
    }
  }
  return { n, Re, Im, piv };
}
function luCSolve(F, br, bi) {
  const { n, Re, Im, piv } = F; const xr = Float64Array.from(br), xi = Float64Array.from(bi);
  for (let k = 0; k < n; k++) { const p = piv[k]; if (p !== k) { let t = xr[k]; xr[k] = xr[p]; xr[p] = t; t = xi[k]; xi[k] = xi[p]; xi[p] = t; } }
  for (let i = 0; i < n; i++) for (let k = 0; k < i; k++) { const fr = Re[i * n + k], fi = Im[i * n + k]; if (!fr && !fi) continue; xr[i] -= fr * xr[k] - fi * xi[k]; xi[i] -= fr * xi[k] + fi * xr[k]; }
  for (let i = n - 1; i >= 0; i--) {
    let sr = xr[i], si = xi[i];
    for (let j = i + 1; j < n; j++) { const ar = Re[i * n + j], ai = Im[i * n + j]; if (!ar && !ai) continue; sr -= ar * xr[j] - ai * xi[j]; si -= ar * xi[j] + ai * xr[j]; }
    const dr = Re[i * n + i], di = Im[i * n + i], dd = dr * dr + di * di || 1e-300;
    xr[i] = (sr * dr + si * di) / dd; xi[i] = (si * dr - sr * di) / dd;
  }
  return [xr, xi];
}
function luR(n, A) {
  const piv = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    let p = k, best = -1;
    for (let i = k; i < n; i++) { const m = Math.abs(A[i * n + k]); if (m > best) { best = m; p = i; } }
    piv[k] = p;
    if (p !== k) for (let j = 0; j < n; j++) { const t = A[k * n + j]; A[k * n + j] = A[p * n + j]; A[p * n + j] = t; }
    const d = A[k * n + k] || 1e-300;
    for (let i = k + 1; i < n; i++) { const f = A[i * n + k] / d; if (!f) continue; A[i * n + k] = f; for (let j = k + 1; j < n; j++) A[i * n + j] -= f * A[k * n + j]; }
  }
  return { n, A, piv };
}
function luRSolve(F, b) {
  const { n, A, piv } = F; const x = Float64Array.from(b);
  for (let k = 0; k < n; k++) { const p = piv[k]; if (p !== k) { const t = x[k]; x[k] = x[p]; x[p] = t; } }
  for (let i = 0; i < n; i++) for (let k = 0; k < i; k++) x[i] -= A[i * n + k] * x[k];
  for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let j = i + 1; j < n; j++) s -= A[i * n + j] * x[j]; x[i] = s / (A[i * n + i] || 1e-300); }
  return x;
}

// ================================================================ union-find
class UF {
  constructor() { this.p = new Map(); }
  find(a) { let r = a; while (this.p.has(r) && this.p.get(r) !== r) r = this.p.get(r); let x = a; while (this.p.has(x) && this.p.get(x) !== r) { const n = this.p.get(x); this.p.set(x, r); x = n; } if (!this.p.has(r)) this.p.set(r, r); return r; }
  union(a, b) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) { if (rb === EARTH) this.p.set(ra, rb); else this.p.set(rb, ra); } }
}

// ================================================================ PLC language
// Q1 = (I1 | Q1) & !I2   ·   M1 = TON(I3, 5)   ·   Q2 = BLINK(1) & M1   ·   operators ! & | ^ ( )
// also AND OR NOT XOR; functions TON(x, s) TOF(x, s) TP(x, s) BLINK(s) RISE(x) FALL(x) RS(set, reset) CTU(x, n)
const PLC_CACHE = new Map();
export function plcCompile(src) {
  if (PLC_CACHE.has(src)) return PLC_CACHE.get(src);
  const lines = [], errors = [];
  let nid = 0;
  String(src || '').split(/\r?\n/).forEach((raw, li) => {
    const line = raw.replace(/(\/\/|#|;).*$/, '').trim(); if (!line) return;
    const m = line.match(/^([QM]\d{1,2})\s*:?=\s*(.+)$/i);
    if (!m) { errors.push(`line ${li + 1}: write it as Q1 = …`); return; }
    const toks = m[2].replace(/\bAND\b/gi, '&').replace(/\bOR\b/gi, '|').replace(/\bXOR\b/gi, '^').replace(/\bNOT\b/gi, '!').match(/[A-Za-z_]+\d*|\d+(\.\d+)?|[!&|^()~,*+]/g) || [];
    let i = 0;
    const peek = () => toks[i], eat = (t) => { if (toks[i] === t) { i++; return true; } return false; };
    const prim = () => {
      const t = toks[i++];
      if (t === undefined) throw new Error('unexpected end');
      if (t === '(') { const e = or(); if (!eat(')')) throw new Error('missing )'); return e; }
      if (t === '!' || t === '~') return { op: 'not', a: prim() };
      if (/^\d+(\.\d+)?$/.test(t)) return { op: 'num', v: +t };
      const u = t.toUpperCase();
      if (/^(TON|TOF|TP|BLINK|RISE|FALL|RS|CTU)$/.test(u)) {
        if (!eat('(')) throw new Error(`${u} needs ( )`);
        const args = []; if (!eat(')')) { do args.push(or()); while (eat(',')); if (!eat(')')) throw new Error('missing )'); }
        return { op: 'fn', f: u, args, id: nid++ };
      }
      if (/^[IQMT]\d{1,2}$/.test(u)) return { op: 'var', v: u };
      if (u === 'TRUE' || u === '1') return { op: 'num', v: 1 };
      if (u === 'FALSE' || u === '0') return { op: 'num', v: 0 };
      throw new Error(`unknown "${t}"`);
    };
    const and = () => { let a = prim(); while (peek() === '&' || peek() === '*') { i++; a = { op: 'and', a, b: prim() }; } return a; };
    const xor = () => { let a = and(); while (peek() === '^') { i++; a = { op: 'xor', a, b: and() }; } return a; };
    const or = () => { let a = xor(); while (peek() === '|' || peek() === '+') { i++; a = { op: 'or', a, b: xor() }; } return a; };
    try { const e = or(); if (i < toks.length) throw new Error(`unexpected "${toks[i]}"`); lines.push({ t: m[1].toUpperCase(), e }); }
    catch (err) { errors.push(`line ${li + 1}: ${err.message}`); }
  });
  const out = { lines, errors };
  PLC_CACHE.set(src, out);
  return out;
}
export function plcScan(prog, mem, inputs, dt) {
  const fs = (mem.fs ||= {});
  const val = (n) => (n[0] === 'I' ? !!inputs[+n.slice(1) - 1] : !!mem[n]);
  const ev = (x) => {
    switch (x.op) {
      case 'num': return !!x.v;
      case 'var': return val(x.v);
      case 'not': return !ev(x.a);
      case 'and': return ev(x.a) && ev(x.b);
      case 'or': return ev(x.a) || ev(x.b);
      case 'xor': return ev(x.a) !== ev(x.b);
      case 'fn': {
        const s = (fs[x.id] ||= { t: 0, q: false, last: false, n: 0 });
        const a0 = x.args[0], arg = () => (a0 ? ev(a0) : false), num = (k, d) => (x.args[k]?.op === 'num' ? x.args[k].v : d);
        switch (x.f) {
          case 'TON': { const inp = arg(); s.t = inp ? s.t + dt : 0; s.q = inp && s.t >= num(1, 1); return s.q; }
          case 'TOF': { const inp = arg(); if (inp) { s.t = 0; s.q = true; } else if (s.q) { s.t += dt; if (s.t >= num(1, 1)) s.q = false; } return s.q; }
          case 'TP': { const inp = arg(); if (inp && !s.last && !s.q) { s.q = true; s.t = 0; } if (s.q) { s.t += dt; if (s.t >= num(1, 1)) s.q = false; } s.last = inp; return s.q; }
          case 'BLINK': { s.t += dt; const p = x.args[0]?.op === 'num' ? x.args[0].v : 1; return (s.t % (2 * p)) < p; }
          case 'RISE': { const inp = arg(), r = inp && !s.last; s.last = inp; return r; }
          case 'FALL': { const inp = arg(), r = !inp && s.last; s.last = inp; return r; }
          case 'RS': { if (x.args[1] && ev(x.args[1])) s.q = false; else if (arg()) s.q = true; return s.q; }
          case 'CTU': { const inp = arg(); if (inp && !s.last) s.n++; s.last = inp; return s.n >= num(1, 1); }
          default: return false;
        }
      }
      default: return false;
    }
  };
  for (const l of prog.lines) mem[l.t] = ev(l.e);
}

// ================================================================ device models
// Each model adds elements between terminal keys (T('1')) or internal nodes (N('u')):
//   y   {a, b, y:[re,im] (AC), g (DC S)}         admittance / closed contact
//   src {a, b, E:[re,im], z:[re,im], Ed, r}       Norton: V(a)-V(b) = E (AC) / Ed (DC) open-circuit
//   inj {a, b, I:[re,im], Id}                     current injected into a, taken from b
//   xf  {p1, p2, s1, s2, n, z}                    transformer winding pair (AC), winding R on DC
//   pv  {a, b, pv:{…}}                            PV generator (DC, nonlinear)
const contact = (C, a, b, tag) => C.add({ k: 'y', a, b, y: YC, g: 1 / RC, tag });
const loadZ = (P, V, pf = 1) => { const S = P / pf, Z = V * V / Math.max(S, 1e-6); return polar(Z, Math.acos(clamp(pf, 0, 1)) * 180 / Math.PI); };
const yOf = (z) => cinv(z);
const zCable = (mm2, len) => [RHO * len / mm2, 0.00008 * len];
// field cable: terminal → internal node through the cable conductors (CPC for PE)
function cableIn(C, names, p) {
  const len = +p.len || 0, mm2 = +p.cable || 2.5;
  for (const n of names) {
    if (len <= 0.05) { C.tie(C.T(n), C.N(n)); continue; }
    const z = zCable(n === 'PE' ? cpcOf(mm2) : mm2, len);
    C.add({ k: 'y', a: C.T(n), b: C.N(n), y: yOf(z), g: 1 / z[0], tag: `c${n}` });
  }
}
function coil(C, a, b, spec, va = 8) {
  const { v, dc } = coilOf(spec);
  if (dc) { const R = v * v / (va * 0.4); C.add({ k: 'y', a, b, y: yOf([R, R * 0.3]), g: 1 / R, tag: 'coil' }); }
  else { const Z = polar(v * v / va, 70); C.add({ k: 'y', a, b, y: yOf(Z), g: 1 / (cabs(Z) * 0.12), tag: 'coil' }); }
}
// is a coil pulled in? AC coils need AC, DC coils DC; the wrong kind burns or buzzes
function coilLogic(C, a, b, spec, s, dt) {
  const { v, dc } = coilOf(spec);
  const vac = cabs(csub(C.v(a), C.v(b))), vdc = Math.abs(C.vd(a) - C.vd(b));
  if (s.spec !== spec) { if (s.spec !== undefined) { s.burnt = false; s.hot = 0; } s.spec = spec; } // a new coil was fitted
  let eff = dc ? vdc + vac * 0.2 : vac + vdc * 0.0;
  s.buzz = dc ? vac > 0.5 * v && vdc < 0.5 * v : vdc > 0.3 * v && vac < 0.5 * v;
  if (s.burnt) eff = 0;
  else if (dt) {
    const over = (dc ? vdc : vac) > 1.3 * v || (!dc && vdc > 0.5 * v) || (dc && vac > 2.5 * v);
    s.hot = over ? (s.hot || 0) + dt : Math.max(0, (s.hot || 0) - dt);
    if (s.hot > (vdc > 0.5 * v && !dc ? 1.2 : 3)) { s.burnt = true; C.warn(`${C.p.name}: coil burnt out (${dc ? `${v} V DC` : `${v} V AC`} coil on ${vac > vdc ? `${vac.toFixed(0)} V AC` : `${vdc.toFixed(0)} V DC`})`); }
  }
  s.vcoil = dc ? vdc : vac;
  const was = !!s.en;
  if (!was && eff >= 0.85 * v) s.en = true; else if (was && eff < 0.55 * v) s.en = false;
  return was !== !!s.en;
}
const poleList = (poles, names) => names[0].map((t, i) => [t, names[1][i]]);
const mcbPoles = (poles) => ({ 1: [['1', '2']], '1N': [['1', '2'], ['N', 'N\'']], 2: [['1', '2'], ['3', '4']], 3: [['1', '2'], ['3', '4'], ['5', '6']], 4: [['1', '2'], ['3', '4'], ['5', '6'], ['N', 'N\'']] }[poles] || [['1', '2']]);
// overcurrent element: heats with I²t-style curve, trips magnetically above `mag`; returns tripped
function overcurrent(C, s, I, In, curve, mag, dt, label, icn) {
  if (!dt || s.trip || s.destroyed) return false;
  const x = I / Math.max(In, 1e-6);
  if (mag && x >= mag) {
    if (icn && I > icn * 1000) { s.destroyed = true; C.warn(`${C.p.name}: fault current ${(I / 1000).toFixed(1)} kA is above its ${icn} kA breaking capacity — it failed to clear and was destroyed`); C.event({ type: 'explode', part: C.p.id, kA: I / 1000 }); return false; }
    s.trip = true; s.why = `${label}: magnetic trip at ${I < 1000 ? `${I.toFixed(0)} A` : `${(I / 1000).toFixed(2)} kA`} (${x.toFixed(1)} × In)`; s.heat = 0; return true;
  }
  const t = curve(x);
  if (isFinite(t)) s.heat = (s.heat || 0) + dt / t; else s.heat = Math.max(0, (s.heat || 0) - dt / 90);
  if (s.heat >= 1) { s.trip = true; s.why = `${label}: overload trip at ${I.toFixed(1)} A (${x.toFixed(2)} × In)`; s.heat = 0.6; return true; }
  return false;
}
const sunAt = (h) => (h <= 6 || h >= 18 ? 0 : 1000 * Math.sin(Math.PI * (h - 6) / 12) ** 1.25);
export const sunOf = (env) => (env?.sun === undefined || env.sun === 'auto' ? sunAt(env?.time ?? 12) : +env.sun);
// PV generator (simplified explicit single-diode curve), n modules in series
export function pvParams(mod, n, G, T, shade = 0) {
  const m = PV_MODULES[mod] || PV_MODULES.m410;
  const g = Math.max(0, G / 1000 * (1 - shade / 100));
  const Tc = T + 0.03 * G;
  const voc = m.voc * n * (1 + m.tc / 100 * (Tc - 25)) * (g > 0 ? 1 + 0.035 * Math.log(Math.max(g, 1e-3)) : 0);
  const isc = m.isc * g;
  const c2 = (m.vmp / m.voc - 1) / Math.log(1 - m.imp / m.isc), c1 = (1 - m.imp / m.isc) * Math.exp(-m.vmp / (c2 * m.voc));
  return { voc: Math.max(voc, 0), isc, c1, c2, n, m, vmpp: m.vmp / m.voc * Math.max(voc, 0), pmax: m.w * n * g * (1 + m.tc / 100 * (Tc - 25)) };
}
// current out of + at voltage V, and dI/dV
export function pvIV(P, V) {
  if (P.isc <= 0) return [0, 0];
  if (V < 0) { const gb = 30 / P.n; return [P.isc - V * gb, -gb]; } // bypass diodes conduct
  const k = P.c2 * P.voc, Vc = Math.min(V, 1.25 * P.voc), e = Math.exp(Vc / k);
  let I = P.isc * (1 - P.c1 * (e - 1)), dI = -P.isc * P.c1 * e / k;
  if (V > Vc) I += dI * (V - Vc);
  return [I, dI];
}
// nominal motor figures
function motorRated(p) {
  const kw = +p.kw || 1, pf = +p.pf || 0.82, eff = (+p.eff || 85) / 100;
  const vw = p.type === 'motor1' ? 230 : +(String(p.volts || '230Δ/400Y').match(/^(\d+)/)?.[1] || 230);
  const Sin = kw * 1000 / (eff * pf), Iw = p.type === 'motor1' ? Sin / vw : Sin / 3 / vw;
  return { kw, pf, eff, vw, Iw, H: 2.2 * Math.pow(kw / 10, 0.3) };
}
// winding impedance at relative speed s (0 standstill … 1 synchronous) and frequency ratio fr
function motorZ(R, s, loadF, fr) {
  const a = clamp(Math.abs(s), 0, 1), krun = 0.35 + 0.55 * clamp(loadF, 0, 1.6);
  const x = clamp((1 - a) / 0.25, 0, 1) ** 1.5;
  const k = krun + (6.5 - krun) * x;
  const pfRun = 0.25 + (R.pf - 0.25) * Math.sqrt(clamp(loadF, 0.05, 1.2));
  const pf = pfRun + (0.35 - pfRun) * x;
  return polar(R.vw / (R.Iw * k) * Math.max(0.04, fr), Math.acos(clamp(pf, 0.05, 1)) * 180 / Math.PI);
}
// torque vs relative speed (1 = synchronous); below 0 (plugging) gives full starting torque toward synchronous
const motorT = (s) => { const a = s < 0 ? 0 : s; return a >= 1 ? -10 * (a - 1) : a > 0.9 ? 2.8 * (1 - a) / 0.1 : 2.2 + 0.6 * a / 0.9; };

const M = {};
// ---------------------------------------------------------------- sources
M.supply = {
  model(C) {
    const p = C.p, s = C.s, [U0, UL] = vPair(p.volts), ph = +p.phases === 3 ? 3 : 1;
    const kva = +p.kva || 500, Zb = UL * UL / (kva * 1000), zt = [0.01 * Zb, 0.044 * Zb];
    const ze = kva >= 800 ? 0.05 : p.earthing === 'TN-S' ? 0.8 : 0.35;
    const rc = Math.max(0.005, (ze - cabs(zt)) / 2), zl = cadd(zt, [rc, rc * 0.15]);
    const S = C.N('S');
    C.add({ k: 'y', a: S, b: EARTH, y: [p.earthing === 'TT' ? 0.1 : 1, 0], g: p.earthing === 'TT' ? 0.1 : 1, tag: 'star' });
    const lines = ph === 3 ? ['L1', 'L2', 'L3'] : ['L'];
    s.blown ||= [false, false, false];
    lines.forEach((L, i) => {
      if (p.on !== false) C.add({ k: 'src', a: C.N(L), b: S, E: polar(U0, PH[i]), z: zl, r: zl[0], tag: `ph${i}` });
      if (!s.blown[i]) contact(C, C.N(L), C.T(L), `f${i}`);
    });
    C.add({ k: 'y', a: S, b: C.T('N'), y: [1 / rc, 0], g: 1 / rc, tag: 'n' });
    if (p.earthing === 'TN-C-S') contact(C, C.T('N'), C.T('PE'), 'pen');
    else if (p.earthing === 'TN-S') C.add({ k: 'y', a: S, b: C.T('PE'), y: [1 / (rc * 1.6), 0], g: 1 / (rc * 1.6), tag: 'sheath' });
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, lines = +p.phases === 3 ? 3 : 1;
    s.P = 0; s.I = [];
    for (let i = 0; i < lines; i++) {
      const I = cabs(C.i(`f${i}`)); s.I[i] = I;
      const V = C.v(C.T(+p.phases === 3 ? `L${i + 1}` : 'L'));
      s.P += cmul(V, cconj(C.i(`f${i}`)))[0];
      const fs = (s.fz ||= [{}, {}, {}])[i];
      if (!s.blown[i] && overcurrent(C, fs, I, +p.fuse || 100, (x) => T_FUSE(x), 0, dt, 'cut-out fuse')) { s.blown[i] = true; fs.trip = false; C.warn(`${p.name}: the supplier's cut-out fuse (${p.fuse} A) on ${lines === 3 ? `L${i + 1}` : 'L'} has blown — only the network operator may replace it`); C.event({ type: 'cutout', part: p.id }); }
    }
  },
};
M.generator = {
  model(C) {
    const p = C.p, s = C.s, [U0, UL] = vPair(p.volts), ph = +p.phases === 3 ? 3 : 1;
    s.ph ||= 'off'; s.emf ??= 1; s.f ??= +p.hz || 50; s.brk ??= true;
    const kva = +p.kva || 20, Zb = UL * UL / (kva * 1000), zg = [0.03 * Zb * (ph === 1 ? 2 : 1), 0.16 * Zb * (ph === 1 ? 2 : 1)];
    const S = C.N('S'), live = (s.ph === 'run' || (s.ph === 'warm' && s.t > 1)) && s.brk;
    const lines = ph === 3 ? ['L1', 'L2', 'L3'] : ['L'];
    lines.forEach((L, i) => { if (live) C.add({ k: 'src', a: C.T(L), b: S, E: polar(U0 * s.emf * (s.ph === 'warm' ? Math.min(1, s.t / 3) : 1), PH[i]), z: zg, r: zg[0], tag: `ph${i}`, f: s.f, form: true }); });
    contact(C, S, C.T('N'), 'n');
    if (p.neBond) contact(C, C.T('N'), C.T('PE'), 'ne');
    C.add({ k: 'src', a: C.T('S1'), b: C.T('S2'), Ed: 12, r: 1000, tag: 'rs' });
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, [U0] = vPair(p.volts), ph = +p.phases === 3 ? 3 : 1;
    const kva = +p.kva || 20, Ir = kva * 1000 / (ph === 3 ? 3 * U0 : U0);
    const remote = /auto/.test(p.mode || '') && Math.abs(C.id('rs')) > 0.006;
    s.remote = remote;
    const want = s.manual === true || remote;
    s.t = (s.t || 0) + dt;
    if (s.ph === 'off' && want && (p.fuel ?? 1) > 0) { s.ph = 'crank'; s.t = 0; C.event({ type: 'genstart', part: p.id }); }
    else if (s.ph === 'crank' && s.t > 2.5) { s.ph = 'warm'; s.t = 0; s.f = (+p.hz || 50) * 0.9; }
    else if (s.ph === 'warm' && s.t > 3) { s.ph = 'run'; s.t = 0; }
    else if ((s.ph === 'run' || s.ph === 'warm') && !want) { s.ph = 'cool'; s.t = 0; s.brk = false; }
    else if (s.ph === 'cool' && s.t > (remote ? 0 : 3)) { s.ph = 'off'; s.t = 0; s.brk = true; }
    else if (s.ph === 'cool' && want) { s.ph = 'run'; s.brk = true; }
    // output, AVR and governor
    let P = 0, Q = 0, Imax = 0, V = 0;
    for (let i = 0; i < ph; i++) {
      const I = C.i(`ph${i}`), Vt = csub(C.v(C.T(ph === 3 ? `L${i + 1}` : 'L')), C.v(C.T('N')));
      const S = cmul(Vt, cconj(cscale(I, -1))); P += S[0]; Q += S[1]; Imax = Math.max(Imax, cabs(I)); V += cabs(Vt) / ph;
    }
    s.P = Math.max(0, P); s.Q = Q; s.I = Imax; s.V = V;
    if (s.ph === 'run') {
      s.emf = clamp(s.emf + (1 - V / U0) * dt / 0.4, 0.2, 1.6);
      const load = s.P / (kva * 800);
      const fTarget = (+p.hz || 50) * (1 - 0.03 * Math.min(load, 1) - (load > 1.1 ? 0.3 * (load - 1.1) : 0));
      s.f += (fTarget - s.f) * Math.min(1, dt / 0.8);
      if (s.f < 0.85 * (+p.hz || 50)) { s.low = (s.low || 0) + dt; if (s.low > 2) { s.ph = 'off'; s.fault = 'Under-frequency shutdown — the engine is overloaded'; C.warn(`${p.name}: under-frequency shutdown (overloaded)`); s.low = 0; } } else s.low = 0;
      const fuelRate = { petrol: 0.5, diesel: 0.27, gas: 0.3 }[p.fuelType] || 0.27; // L per kWh, plus idle
      p.fuel = Math.max(0, (p.fuel ?? 0) - (s.P / 1000 * fuelRate + kva * 0.008) * dt / 3600);
      if (p.fuel <= 0) { s.ph = 'off'; s.fault = 'Out of fuel'; C.warn(`${p.name}: out of fuel`); }
      s.hours = (s.hours || 0) + dt / 3600;
      const bs = (s.bs ||= {});
      if (s.brk && overcurrent(C, bs, Imax, Ir * 1.1, T_MCB, 3.5, dt, 'generator breaker')) { s.brk = false; bs.trip = false; s.fault = bs.why; C.warn(`${p.name}: output breaker tripped (${bs.why})`); }
    } else if (s.ph === 'warm') s.f += ((+p.hz || 50) - s.f) * Math.min(1, dt);
  },
};
M.pvmod = {
  model(C) {
    const p = C.p, P = pvParams(p.mod, 1, C.sun, C.temp, +p.shade || 0);
    const [a, b] = p.rev ? [C.T('−'), C.T('+')] : [C.T('+'), C.T('−')];
    C.add({ k: 'pv', a, b, pv: P, tag: 'pv' }); C.s.pv = P;
  },
  dyn(C) { const I = -C.id('pv'), V = C.vd(C.T('+')) - C.vd(C.T('−')); C.s.I = I; C.s.V = V; C.s.P = V * I; },
};
M.pvstring = {
  model(C) {
    const p = C.p, P = pvParams(p.mod, +p.n || 1, C.sun, C.temp, +p.shade || 0);
    if (p.fault !== 'open connector') C.add({ k: 'pv', a: C.T('+'), b: C.T('−'), pv: P, tag: 'pv' });
    if (p.fault === 'ground fault') C.add({ k: 'y', a: C.T('−'), b: EARTH, y: [0.02, 0], g: 0.02, tag: 'gf' });
    C.s.pv = P;
  },
  dyn: M.pvmod.dyn,
};
// grid-tie inverter: MPPT on the DC side (perturb & observe), injects in phase on the AC side, only while it sees a live grid
function mpptDyn(C, dt, s, P, opts) {
  const V = C.vd(C.T(opts.p)) - C.vd(C.T(opts.n));
  s.vdc = V;
  if (!s.run) { s.voc = V; return; }
  const I = C.id('dc'), Pdc = V * I;
  s.idc = I; s.pdc = Math.max(0, Pdc);
  const lim = (opts.limit && s.pdc > opts.limit) || (opts.imax && I > opts.imax);
  s.mpDir ||= 1;
  if (lim) s.mpDir = 1; else if (Pdc < (s.mpLast ?? 0) - 0.5) s.mpDir = -s.mpDir;
  s.mpLast = Pdc;
  s.vset = clamp(s.vset + s.mpDir * Math.max(0.5, s.vset * 0.006) * Math.min(4, dt / 0.02), opts.min, Math.min(opts.max, (s.voc || opts.max) * 0.99));
}
M.inverter = {
  model(C) {
    const p = C.p, s = C.s, ph = +p.phases === 3 ? 3 : 1;
    if (s.run && !s.dead) C.add({ k: 'src', a: C.T('PV+'), b: C.T('PV−'), Ed: s.vset, r: 0.05, tag: 'dc', elec: true });
    else C.add({ k: 'y', a: C.T('PV+'), b: C.T('PV−'), g: 1e-6, tag: 'dcw' });
    const lines = ph === 3 ? ['L1', 'L2', 'L3'] : ['L'];
    const n = C.T('N');
    lines.forEach((L, i) => {
      const V = csub(C.v(C.T(L)), C.v(n)), m = cabs(V);
      const Pp = s.run && s.grid ? (s.pac || 0) / ph : 0;
      C.add({ k: 'inj', a: C.T(L), b: n, I: m > 50 ? cconj(cdiv([Pp, 0], cconj(V))) : [0, 0], tag: `ac${i}`, elec: true });
      C.add({ k: 'y', a: C.T(L), b: n, y: [2e-4, 0], tag: `st${i}`, elec: true }); // standby / filter
    });
    C.add({ k: 'y', a: C.T(lines[0]), b: C.T('PE'), y: [1e-6, 3e-6], tag: 'leak' });
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, eta = 0.97;
    const L = C.T(+p.phases === 3 ? 'L1' : 'L');
    s.grid = C.formed(L) && cabs(csub(C.v(L), C.v(C.T('N')))) > 195 && cabs(csub(C.v(L), C.v(C.T('N')))) < 265;
    const vmax = +p.vmax || 600;
    if (!s.run) { const V = C.vd(C.T('PV+')) - C.vd(C.T('PV−')); s.voc = V; if (V > vmax * 1.0 && !s.dead) { s.dead = true; C.warn(`${p.name}: DC input ${V.toFixed(0)} V is above its ${vmax} V maximum — the inverter is destroyed`); C.event({ type: 'invdead', part: p.id }); } if (V < -5) s.status = 'DC polarity reversed'; }
    if (s.dead) { s.status = 'DESTROYED (DC over-voltage)'; s.run = false; s.pac = 0; return; }
    if (!s.grid) { s.run = false; s.wait = 0; s.pac = 0; s.status = 'No grid — off (anti-islanding)'; return; }
    if (!s.run) {
      if (s.voc > (+p.mpMin || 90) + 10) { s.wait = (s.wait || 0) + dt; s.status = `Grid OK, checking (${Math.max(0, 5 - s.wait).toFixed(0)} s)`; if (s.wait > 5) { s.run = true; s.vset = s.voc * 0.8; s.mpLast = 0; } }
      else { s.wait = 0; s.status = s.voc > 5 ? `Waiting — PV ${s.voc.toFixed(0)} V below start voltage` : 'Waiting for PV'; }
      s.pac = 0; return;
    }
    mpptDyn(C, dt, s, p, { p: 'PV+', n: 'PV−', min: +p.mpMin || 90, max: +p.mpMax || 550, imax: +p.imax || 16, limit: (+p.kw || 5) * 1000 / eta });
    s.pac = Math.min((+p.kw || 5) * 1000, s.pdc * eta);
    if (s.vdc < (+p.mpMin || 90) * 0.8 || s.pdc < 1 && C.sun < 5) { s.run = false; s.wait = 0; }
    s.status = `Feeding in ${(s.pac / 1000).toFixed(2)} kW`;
    s.kwh = (s.kwh || 0) + s.pac * dt / 3.6e6;
  },
};
M.hybrid = {
  model(C) {
    const p = C.p, s = C.s;
    if (s.run && !s.dead) C.add({ k: 'src', a: C.T('PV+'), b: C.T('PV−'), Ed: s.vset, r: 0.05, tag: 'dc', elec: true });
    else C.add({ k: 'y', a: C.T('PV+'), b: C.T('PV−'), g: 1e-6, tag: 'dcw' });
    // battery port: charge (+) / discharge (−) as a current
    C.add({ k: 'inj', a: C.T('BAT+'), b: C.T('BAT−'), Id: s.ibat || 0, tag: 'bat', elec: true });
    C.add({ k: 'y', a: C.T('BAT+'), b: C.T('BAT−'), g: 1e-4, tag: 'batw' });
    const L = C.T('L'), N = C.T('N'), EL = C.T('EPS L'), EN = C.T('EPS N');
    if (s.grid) { contact(C, L, EL, 'byp'); contact(C, N, EN, 'bypn'); }
    else if (s.island) { C.add({ k: 'src', a: EL, b: EN, E: [230, 0], z: [0.08, 0.05], r: 0.08, tag: 'eps', form: true, f: 50 }); contact(C, EN, C.T('PE'), 'epsne'); }
    const V = csub(C.v(L), C.v(N));
    C.add({ k: 'inj', a: L, b: N, I: cabs(V) > 50 && s.grid ? cconj(cdiv([s.pgrid || 0, 0], cconj(V))) : [0, 0], tag: 'ac', elec: true });
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, eta = 0.96, kw = (+p.kw || 5) * 1000;
    const L = C.T('L'), N = C.T('N');
    const vg = cabs(csub(C.v(L), C.v(N)));
    const gridNow = C.formed(L, p.id) && vg > 195 && vg < 265;
    if (gridNow !== !!s.grid) { s.grid = gridNow; s.island = !gridNow; }
    const vbat = C.vd(C.T('BAT+')) - C.vd(C.T('BAT−')), batOk = vbat > 40 && vbat < 60;
    s.vbat = vbat;
    // battery state of charge comes from the battery itself (if it is a battery part)
    const vpv = C.vd(C.T('PV+')) - C.vd(C.T('PV−'));
    if (!s.run) { s.voc = vpv; if (vpv > (+p.vmax || 600) && !s.dead) { s.dead = true; C.warn(`${p.name}: PV input above ${p.vmax} V — destroyed`); } }
    if (s.dead) { s.status = 'DESTROYED'; s.run = false; return; }
    if (!s.run && vpv > (+p.mpMin || 120) + 10) { s.run = true; s.vset = vpv * 0.8; s.mpLast = 0; }
    if (s.run) { mpptDyn(C, dt, s, p, { p: 'PV+', n: 'PV−', min: +p.mpMin || 120, max: +p.mpMax || 500, imax: +p.imax || 16, limit: kw / eta }); if (s.vdc < (+p.mpMin || 120) * 0.8) s.run = false; } else s.pdc = 0;
    const ppv = (s.pdc || 0) * eta;
    // what the backup (EPS) side is drawing
    const eps = cmul(csub(C.v(C.T('EPS L')), C.v(C.T('EPS N'))), cconj(s.island ? cscale(C.i('eps'), -1) : C.i('byp')))[0];
    s.peps = Math.max(0, eps);
    const soc = C.batSoc(C.T('BAT+')), reserve = +p.reserve || 20, maxC = 0.5 * 100 * 51.2;
    let pbat = 0, pgrid = 0;
    if (s.grid) {
      // self-consumption: PV covers the backup loads, the rest charges the battery, then exports; at night the battery covers the loads down to the reserve
      const surplus = ppv - s.peps;
      if (surplus >= 0) { pbat = batOk && soc < 99 ? Math.min(surplus, maxC) : 0; pgrid = Math.min(kw, surplus - pbat + s.peps); }
      else { pbat = batOk && soc > reserve ? Math.max(surplus, -kw) : 0; pgrid = Math.min(kw, ppv - pbat); }
      s.status = pbat > 10 ? `Charging battery ${(pbat / 1000).toFixed(2)} kW` : pbat < -10 ? `Battery supplying ${(-pbat / 1000).toFixed(2)} kW` : pgrid > 10 ? `Exporting ${(pgrid / 1000).toFixed(2)} kW` : 'Grid OK, idle';
    } else {
      if (!batOk && ppv < s.peps) { s.island = false; s.status = 'Power cut — no battery, backup off'; }
      else if (s.peps > kw * 1.5) { s.island = false; s.status = 'Backup overload — off'; C.warn(`${p.name}: backup output overloaded`); }
      else { s.island = true; pbat = ppv - s.peps / eta; if (soc <= 5 && pbat < 0) { s.island = false; s.status = 'Battery empty — backup off'; } else s.status = `Power cut — backup on battery${ppv > 50 ? ' + solar' : ''}`; }
      pgrid = 0;
    }
    s.pgrid = pgrid; s.pbat = pbat;
    s.ibat = batOk ? pbat / Math.max(vbat, 40) : 0;
  },
};
M.offinv = {
  model(C) {
    const p = C.p, s = C.s;
    if (s.on && !s.trip) { C.add({ k: 'src', a: C.T('L'), b: C.T('N'), E: [230, 0], z: [0.15 * 3 / (+p.kw || 3), 0.08], r: 0.1, tag: 'ac', form: true, f: 50 }); contact(C, C.T('N'), C.T('PE'), 'ne'); }
    C.add({ k: 'y', a: C.T('DC+'), b: C.T('DC−'), g: Math.max(2e-3, s.gdc || 0), tag: 'dc', elec: true });
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, vn = +p.vdc || 48, v = C.vd(C.T('DC+')) - C.vd(C.T('DC−'));
    s.vdc = v;
    if (s.trip) { s.status = s.trip; s.on = false; s.gdc = 0; return; }
    if (v < -1) { s.status = 'Battery reversed!'; s.on = false; return; }
    if (!s.on && v > vn * 0.92) s.on = true;
    if (s.on && v < vn * 0.86) { s.on = false; s.status = 'Low battery — shut down'; }
    const P = s.on ? Math.max(0, cmul(csub(C.v(C.T('L')), C.v(C.T('N'))), cconj(cscale(C.i('ac'), -1)))[0]) : 0;
    s.pac = P;
    if (P > (+p.kw || 3) * 1000 * (+p.surge || 2)) s.trip = 'Overload — shut down (press reset)';
    else if (P > (+p.kw || 3) * 1000 * 1.05) { s.ol = (s.ol || 0) + dt; if (s.ol > 5) s.trip = 'Overload for 5 s — shut down (press reset)'; } else s.ol = 0;
    s.gdc = s.on ? (P / 0.92 + 15) / Math.max(v * v, 1) : 1e-4;
    if (s.on) s.status = `Inverter on · ${(P / 1000).toFixed(2)} kW`;
  },
};
M.mppt = {
  model(C) {
    const s = C.s;
    if (s.run && !s.dead) C.add({ k: 'src', a: C.T('PV+'), b: C.T('PV−'), Ed: s.vset, r: 0.05, tag: 'dc', elec: true });
    else C.add({ k: 'y', a: C.T('PV+'), b: C.T('PV−'), g: 1e-6, tag: 'dcw' });
    C.add({ k: 'inj', a: C.T('BAT+'), b: C.T('BAT−'), Id: s.run ? s.ichg || 0 : 0, tag: 'chg', elec: true });
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, vb = C.vd(C.T('BAT+')) - C.vd(C.T('BAT−')), vpv = C.vd(C.T('PV+')) - C.vd(C.T('PV−'));
    s.vbat = vb;
    if (!s.run) s.voc = vpv;
    if (!s.dead && vpv > (+p.vpv || 150)) { s.dead = true; C.warn(`${p.name}: PV voltage ${vpv.toFixed(0)} V above its ${p.vpv} V limit — destroyed`); }
    if (s.dead) { s.status = 'DESTROYED (PV over-voltage)'; s.run = false; return; }
    if (vb < 9) { s.run = false; s.status = 'No battery (connect the battery first)'; return; }
    if (!s.run && vpv > vb + 5) { s.run = true; s.vset = Math.max(vb + 2, vpv * 0.8); s.mpLast = 0; }
    if (!s.run) { s.status = 'Night / no PV'; return; }
    const vabs = (vb > 40 ? 57.6 : vb > 20 ? 28.8 : 14.4) * (vb < 13.5 && vb > 11 ? 1 : 1);
    mpptDyn(C, dt, s, p, { p: 'PV+', n: 'PV−', min: vb + 1, max: +p.vpv || 150, limit: (+p.amps || 60) * vb / 0.97 * (vb > vabs * 0.995 ? 0.05 : 1) });
    s.ichg = Math.min(+p.amps || 60, s.pdc * 0.97 / Math.max(vb, 1));
    if (s.vdc < vb + 0.5) s.run = false;
    s.status = vb > vabs * 0.995 ? `Float · ${s.ichg.toFixed(1)} A` : `Bulk charging · ${s.ichg.toFixed(1)} A`;
    s.kwh = (s.kwh || 0) + s.pdc * dt / 3.6e6;
  },
};
M.battery = {
  model(C) {
    const p = C.p, s = C.s, vn = +p.v || 51.2, lfp = p.chem !== 'AGM lead-acid';
    s.soc ??= +(p.soc ?? 80);
    const x = clamp(s.soc / 100, 0, 1);
    const voc = vn * (lfp ? 0.94 + 0.1 * x + (x > 0.97 ? 0.05 * (x - 0.97) / 0.03 : 0) - (x < 0.05 ? 0.1 * (0.05 - x) / 0.05 : 0) : 0.96 + 0.1 * x);
    const r = (vn / 12) * (lfp ? 0.0035 : 0.01) * 100 / Math.max(+p.ah || 100, 1);
    C.add({ k: 'src', a: C.T('+'), b: C.T('−'), Ed: voc, r, tag: 'cell' });
    s.voc = voc;
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, I = -C.id('cell'); // out of +
    s.I = I; s.V = C.vd(C.T('+')) - C.vd(C.T('−'));
    s.soc = clamp(s.soc - I * dt / ((+p.ah || 100) * 36), 0, 100);
    p.soc = Math.round(s.soc * 10) / 10;
    if (Math.abs(I) > (+p.ah || 100) * 3) { s.over = (s.over || 0) + dt; if (s.over > 1 && !s.warned) { s.warned = true; C.warn(`${p.name}: ${Math.abs(I).toFixed(0)} A — far beyond what this battery can deliver (needs a fuse!)`); } } else s.over = 0;
  },
};
M.psu = {
  model(C) {
    const p = C.p, s = C.s;
    C.tie(C.T('+'), C.T('+\'')); C.tie(C.T('−'), C.T('−\''));
    const V = cabs(csub(C.v(C.T('L')), C.v(C.T('N'))));
    C.add({ k: 'y', a: C.T('L'), b: C.T('N'), y: [Math.max(1e-5, (s.pin || 0) / Math.max(V * V, 100)), 0], tag: 'in', elec: true });
    C.add({ k: 'y', a: C.T('L'), b: C.T('PE'), y: [0, 1e-6], tag: 'ycap' });
    s.ok = V > 85;
    if (s.ok) {
      if (s.cl) C.add({ k: 'inj', a: C.T('+'), b: C.T('−'), Id: (+p.amps || 5) * 1.1, tag: 'out' });
      else C.add({ k: 'src', a: C.T('+'), b: C.T('−'), Ed: +p.vout || 24, r: 0.01, tag: 'out' });
    }
  },
  logic(C) {
    const p = C.p, s = C.s; if (!s.ok) { const c = s.cl; s.cl = false; return c; }
    const V = C.vd(C.T('+')) - C.vd(C.T('−')), I = s.cl ? (+p.amps || 5) * 1.1 : -C.id('out');
    const was = !!s.cl;
    if (!s.cl && I > (+p.amps || 5) * 1.15) s.cl = true; else if (s.cl && V > (+p.vout || 24) * 1.0) s.cl = false;
    return was !== s.cl;
  },
  dyn(C) {
    const p = C.p, s = C.s, V = C.vd(C.T('+')) - C.vd(C.T('−'));
    const I = s.ok ? (s.cl ? (+p.amps || 5) * 1.1 : -C.id('out')) : 0;
    s.V = s.ok ? V : 0; s.I = Math.max(0, I); s.pin = s.ok ? s.V * s.I / 0.9 + 2 : 0;
    s.status = !s.ok ? 'No AC input' : s.cl ? `Overloaded — current limit, output ${V.toFixed(1)} V` : `DC OK ${V.toFixed(1)} V · ${s.I.toFixed(2)} A`;
  },
};
M.xfmr1 = {
  model(C) {
    const p = C.p, vp = +p.vp || 400, vs = +p.vs || 24, va = +p.va || 160, Zs = vs * vs / va;
    C.add({ k: 'xf', p1: C.T('P1'), p2: C.T('P2'), s1: C.T('S1'), s2: C.T('S2'), n: vs / vp, z: [0.06 * Zs, 0.04 * Zs], rp: 0.06 * vp * vp / va, rs: 0.06 * Zs, tag: 'x' });
    C.add({ k: 'y', a: C.T('P1'), b: C.T('P2'), y: [0.004 * va / (vp * vp), -0.03 * va / (vp * vp)], tag: 'mag' });
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, I = cabs(C.ixs('x')), Ir = (+p.va || 160) / (+p.vs || 24);
    s.I = I; s.load = I / Ir;
    s.heat = Math.max(0, (s.heat || 0) + dt / 120 * ((I / Ir) ** 2 - 1.1));
    if (s.heat > 1 && !s.burnt) { s.burnt = true; C.warn(`${p.name}: overloaded for too long — the winding overheated (${(s.load * 100).toFixed(0)} % load)`); }
  },
};
M.xfmr3 = {
  model(C) {
    const p = C.p, vp = +p.vp || 690, vs = +p.vs || 400, kva = +p.kva || 100, uk = (+p.uk || 4) / 100;
    const Zb = vs * vs / (kva * 1000), z = [uk * Zb * 0.2, uk * Zb * 0.98], n = (vs / Math.sqrt(3)) / vp;
    const pr = [['U', 'V'], ['V', 'W'], ['W', 'U']], se = ['u', 'v', 'w'];
    pr.forEach(([a, b], i) => C.add({ k: 'xf', p1: C.T(a), p2: C.T(b), s1: C.T(se[i]), s2: C.T('n'), n, z, rp: 0.01 * vp * vp / (kva * 333), rs: z[0], tag: `x${i}` }));
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, Ir = (+p.kva || 100) * 1000 / (Math.sqrt(3) * (+p.vs || 400));
    s.I = Math.max(...[0, 1, 2].map((i) => cabs(C.ixs(`x${i}`)))); s.load = s.I / Ir;
    s.heat = Math.max(0, (s.heat || 0) + dt / 600 * (s.load ** 2 - 1.1));
    if (s.heat > 1 && !s.hotWarn) { s.hotWarn = true; C.warn(`${p.name}: running overloaded (${(s.load * 100).toFixed(0)} %) — winding temperature high`); }
  },
};
// ---------------------------------------------------------------- switching
M.isolator = {
  model(C) { const p = C.p; if (p.on && !p.lock) mcbPoles(+p.poles === 4 ? 4 : +p.poles || 1).forEach(([a, b], i) => contact(C, C.T(a), C.T(b), `p${i}`)); },
  dyn(C) { const p = C.p; C.s.I = Math.max(0, ...mcbPoles(+p.poles === 4 ? 4 : +p.poles || 1).map((_, i) => cabs(C.i(`p${i}`)))); if (C.s.I > (+p.In || 100) * 1.1) C.hot(`${p.name}: ${C.s.I.toFixed(0)} A through a ${p.In} A switch`); },
};
const coPhases = (p) => (+p.phases === 1 ? ['L', 'N'] : ['L1', 'L2', 'L3', 'N']);
M.changeover = {
  model(C) { const p = C.p, pos = +p.pos; if (pos) coPhases(p).forEach((n, i) => contact(C, C.T(`${pos === 1 ? 'I' : 'II'} ${n}`), C.T(n), `p${i}`)); },
};
M.ats = {
  model(C) {
    const p = C.p, s = C.s; s.src ??= 1;
    if (s.src) coPhases(p).forEach((n, i) => contact(C, C.T(`${s.src === 1 ? 'I' : 'II'} ${n}`), C.T(n), `p${i}`));
    if (s.gen) contact(C, C.T('S1'), C.T('S2'), 'gs');
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, ph = coPhases(p), lines = ph.slice(0, -1);
    const ok = (side) => lines.every((L) => { const v = cabs(csub(C.v(C.T(`${side} ${L}`)), C.v(C.T(`${side} N`)))); return v > 195 && v < 265; });
    const m = ok('I'), g = ok('II');
    s.mainsOk = m; s.genOk = g; s.t = (s.t || 0) + dt;
    if (m) { s.failT = 0; s.okT = (s.okT || 0) + dt; } else { s.okT = 0; s.failT = (s.failT || 0) + dt; }
    if (s.src === 1 && !m && s.failT > (+p.tStart || 0)) { s.gen = true; s.src = 0; s.t = 0; C.event({ type: 'ats', to: 'off', part: p.id }); }
    if (s.src === 0 && !m && g && s.t > 0.5) { s.src = 2; C.event({ type: 'ats', to: 'gen', part: p.id }); }
    if (s.src === 0 && m && s.t > 0.5) { s.src = 1; }
    if (s.src === 2 && m && s.okT > (+p.tBack || 20)) { s.src = 0; s.t = 0; C.event({ type: 'ats', to: 'mains', part: p.id }); }
    if (s.src === 2 && !g) { s.genLost = (s.genLost || 0) + dt; if (s.genLost > 2) { s.src = 0; s.t = 0; } } else s.genLost = 0;
    if (s.src === 1 && s.gen && s.okT > (+p.tBack || 20) + 10) s.gen = false; // run-on (cooldown) then stop
    if (s.src === 0 && !m && !s.gen) s.gen = true;
    s.status = s.src === 1 ? `On mains${s.gen ? ' (generator cooling down)' : ''}` : s.src === 2 ? 'On generator' : m ? 'Transferring…' : `Mains failed — ${s.gen ? 'starting generator' : 'waiting'}`;
  },
};
// ---------------------------------------------------------------- protection
M.mcb = {
  model(C) { const p = C.p, s = C.s; if (p.on && !p.lock && (!s.trip || s.destroyed)) mcbPoles(p.poles).forEach(([a, b], i) => contact(C, C.T(a), C.T(b), `p${i}`)); },
  dyn(C, dt) {
    const p = C.p, s = C.s, poles = mcbPoles(p.poles);
    const I = Math.max(0, ...poles.map((_, i) => cabs(C.i(`p${i}`))));
    s.I = I;
    if (overcurrent(C, s, I, +p.In || 16, T_MCB, magOf(p.curve), dt, `${p.curve}${p.In}`, +p.icn || 6)) { p.on = false; C.event({ type: 'trip', part: p.id, why: s.why }); }
  },
};
function residual(C, n) { let r = [0, 0]; for (let i = 0; i < n; i++) r = cadd(r, C.i(`p${i}`)); return cabs(r) + Math.abs([...Array(n).keys()].reduce((a, i) => a + C.id(`p${i}`), 0)); }
function rcdTrip(C, s, res, idn, delayed, dt, type) {
  if (!dt || s.trip) return false;
  const th = idn / 1000 * 0.78;
  if (res >= th) { s.rt = (s.rt || 0) + dt; const need = delayed ? 0.13 : res > idn / 1000 * 4 ? 0.01 : 0.022; if (s.rt >= need) { s.trip = true; s.why = `residual current ${(res * 1000).toFixed(1)} mA (trips at ${idn} mA)`; s.rt = 0; return true; } }
  else s.rt = 0;
  return false;
}
M.rcd = {
  model(C) {
    const p = C.p, s = C.s, poles = +p.poles === 4 ? [['1', '2'], ['3', '4'], ['5', '6'], ['N', 'N\'']] : [['1', '2'], ['N', 'N\'']];
    if (p.on && !s.trip) poles.forEach(([a, b], i) => contact(C, C.T(a), C.T(b), `p${i}`));
    if (s.test) C.add({ k: 'y', a: C.T('2'), b: C.T('N'), y: [(+p.idn || 30) / 1000 * 2.2 / 230, 0], g: 0, tag: 'test' });
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, n = +p.poles === 4 ? 4 : 2;
    s.res = residual(C, n); s.I = Math.max(0, ...[...Array(n).keys()].map((i) => cabs(C.i(`p${i}`))));
    if (rcdTrip(C, s, s.res, +p.idn || 30, /S/.test(p.delay || ''), dt)) { p.on = false; C.event({ type: 'trip', part: p.id, why: s.why, rcd: true, test: !!s.test }); }
    if (s.I > (+p.In || 63) * 1.25) C.hot(`${p.name}: ${s.I.toFixed(0)} A through a ${p.In} A RCD — an RCD has no overload protection of its own`);
  },
};
M.rcbo = {
  model(C) { const p = C.p, s = C.s; if (p.on && !s.trip) { contact(C, C.T('1'), C.T('2'), 'p0'); contact(C, C.T('N'), C.T('N\''), 'p1'); } if (s.test) C.add({ k: 'y', a: C.T('2'), b: C.T('N'), y: [(+p.idn || 30) / 1000 * 2.2 / 230, 0], tag: 'test' }); },
  dyn(C, dt) {
    const p = C.p, s = C.s; s.res = residual(C, 2); s.I = cabs(C.i('p0'));
    if (rcdTrip(C, s, s.res, +p.idn || 30, false, dt) || overcurrent(C, s, s.I, +p.In || 32, T_MCB, magOf(p.curve), dt, `${p.curve}${p.In}`, +p.icn || 6)) { p.on = false; C.event({ type: 'trip', part: p.id, why: s.why, rcd: /residual/.test(s.why || ''), test: !!s.test }); }
  },
};
M.fuse = {
  model(C) { const p = C.p, s = C.s; s.blown ||= []; if (p.on) mcbPoles(+p.poles === 4 ? 4 : +p.poles || 1).forEach(([a, b], i) => { if (!s.blown[i]) contact(C, C.T(a), C.T(b), `p${i}`); }); },
  dyn(C, dt) {
    const p = C.p, s = C.s; s.fz ||= [];
    mcbPoles(+p.poles === 4 ? 4 : +p.poles || 1).forEach((_, i) => {
      const I = cabs(C.i(`p${i}`)) + Math.abs(C.id(`p${i}`)), fs = (s.fz[i] ||= {});
      if (!s.blown[i] && overcurrent(C, fs, I, +p.In || 10, (x) => T_FUSE(x, p.ftype), 0, dt, 'fuse')) {
        if (I > (+p.icn || 120) * 1000) { s.destroyed = true; C.warn(`${p.name}: the fault current exceeds the fuse's breaking capacity — it ruptured`); }
        s.blown[i] = true; fs.trip = false; C.event({ type: 'blow', part: p.id, pole: i }); C.warn(`${p.name}: fuse ${i + 1} (${p.In} A ${p.ftype}) blew at ${I.toFixed(1)} A`);
      }
    });
    s.I = Math.max(0, ...(s.fz || []).map((_, i) => cabs(C.i(`p${i}`))));
  },
};
M.mccb = {
  model(C) { const p = C.p, s = C.s; if (p.on && !p.lock && (!s.trip || s.destroyed)) (+p.poles === 4 ? [['1', '2'], ['3', '4'], ['5', '6'], ['N', 'N\'']] : [['1', '2'], ['3', '4'], ['5', '6']]).forEach(([a, b], i) => contact(C, C.T(a), C.T(b), `p${i}`)); },
  dyn(C, dt) {
    const p = C.p, s = C.s, Ir = (+p.frame || 160) * (+p.ir || 1);
    const I = Math.max(0, ...[0, 1, 2].map((i) => cabs(C.i(`p${i}`)))); s.I = I;
    if (overcurrent(C, s, I, Ir, T_MCB, +p.isd || 10, dt, `Ir ${Ir.toFixed(0)} A`, +p.icn || 36)) { p.on = false; C.event({ type: 'trip', part: p.id, why: s.why }); }
  },
};
const rangeOf = (r) => (String(r || '').split('-').map(Number));
M.mpcb = {
  model(C) { const p = C.p, s = C.s, on = p.on && !p.lock && !s.trip; if (on) [['1', '2'], ['3', '4'], ['5', '6']].forEach(([a, b], i) => contact(C, C.T(a), C.T(b), `p${i}`)); if (on) contact(C, C.T('13'), C.T('14'), 'aux'); },
  dyn(C, dt) {
    const p = C.p, s = C.s, I3 = [0, 1, 2].map((i) => cabs(C.i(`p${i}`))), I = Math.max(...I3), ie = +p.ie || 5;
    s.I = I; s.Is = I3;
    const loss = I > 0.5 * ie && Math.min(...I3) < 0.3 * I;
    if (overcurrent(C, s, I, ie, (x) => T_C10(x) / (loss ? 3 : 1), 13, dt, `Ie ${ie} A`, 50)) { p.on = false; C.event({ type: 'trip', part: p.id, why: s.why }); }
  },
};
M.olr = {
  model(C) {
    const s = C.s;
    [['1', '2'], ['3', '4'], ['5', '6']].forEach(([a, b], i) => contact(C, C.T(a), C.T(b), `p${i}`));
    if (!s.trip) contact(C, C.T('95'), C.T('96'), 'nc'); else contact(C, C.T('97'), C.T('98'), 'no');
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, I3 = [0, 1, 2].map((i) => cabs(C.i(`p${i}`))), I = Math.max(...I3), ie = +p.ie || 7;
    s.I = I; s.Is = I3;
    const loss = I > 0.5 * ie && Math.min(...I3) < 0.3 * I;
    if (overcurrent(C, s, I, ie, (x) => T_C10(x) / (loss ? 3 : 1), 0, dt, loss ? `phase loss, ${I.toFixed(1)} A` : `${I.toFixed(1)} A on a ${ie} A setting`)) { C.event({ type: 'trip', part: p.id, why: s.why, olr: true }); }
    if (s.trip && p.reset === 'auto') { s.cool = (s.cool || 0) + dt; if (s.cool > 60) { s.trip = false; s.cool = 0; } }
  },
};
M.spd = {
  model(C) { const p = C.p; termsOf(p).filter((t) => t[0] !== 'PE').forEach((t, i) => C.add({ k: 'y', a: C.T(t[0]), b: C.T('PE'), y: [1e-7, 0], g: 1e-7, tag: `m${i}`, spd: true })); },
};
M.phrelay = {
  model(C) {
    const s = C.s; C.add({ k: 'y', a: C.T('L1'), b: C.T('L2'), y: [1 / 20000, 0], tag: 'm' });
    if (s.ok) contact(C, C.T('11'), C.T('14'), 'no'); else contact(C, C.T('11'), C.T('12'), 'nc');
  },
  logic(C) {
    const s = C.s, v = ['L1', 'L2', 'L3'].map((n) => C.v(C.T(n)));
    const vll = [cabs(csub(v[0], v[1])), cabs(csub(v[1], v[2])), cabs(csub(v[2], v[0]))];
    const Vp = cabs(cscale(cadd(cadd(v[0], cmul(A, v[1])), cmul(A2, v[2])), 1 / 3)), Vn = cabs(cscale(cadd(cadd(v[0], cmul(A2, v[1])), cmul(A, v[2])), 1 / 3));
    const was = !!s.ok, avg = (vll[0] + vll[1] + vll[2]) / 3;
    s.ok = Math.min(...vll) > 0.8 * avg && avg > 150 && Vp > 3 * Vn && (!/under/.test(C.p.check) || (avg > 360 && avg < 440));
    s.why = avg < 150 ? 'no supply' : Vp <= Vn ? 'wrong phase sequence' : Math.min(...vll) <= 0.8 * avg ? 'phase missing' : !s.ok ? 'voltage out of range' : 'OK';
    return was !== s.ok;
  },
};
// ---------------------------------------------------------------- distribution
M.busbar = { model(C) { const p = C.p; for (const n of ['L1', 'L2', 'L3', 'N']) for (let i = 2; i <= p.ways; i++) C.tie(C.T(`${n}.1`), C.T(`${n}.${i}`)); } };
M.comb = { model(C) { const ts = termsOf(C.p), by = {}; for (const [n] of ts) (by[n.split('.')[0]] ||= []).push(n); for (const l of Object.values(by)) for (let i = 1; i < l.length; i++) C.tie(C.T(l[0]), C.T(l[i])); } };
M.nbar = { model(C) { const ts = termsOf(C.p); for (let i = 1; i < ts.length; i++) C.tie(C.T(ts[0][0]), C.T(ts[i][0])); } };
M.ebar = M.nbar;
M.tb = {
  model(C) {
    const p = C.p, s = C.s;
    if (p.kind === 'fuse 5×20') { s.blown ||= [false]; if (p.on !== false && !s.blown[0]) contact(C, C.T('1'), C.T('2'), 'p0'); }
    else if (p.kind === 'disconnect') { if (p.on !== false) contact(C, C.T('1'), C.T('2'), 'p0'); }
    else C.tie(C.T('1'), C.T('2'));
  },
  dyn(C, dt) {
    const p = C.p, s = C.s; if (p.kind !== 'fuse 5×20' || s.blown?.[0]) return;
    const I = cabs(C.i('p0')) + Math.abs(C.id('p0')), fs = (s.fz ||= {});
    if (overcurrent(C, fs, I, +p.In || 2, (x) => T_FUSE(x) / 4, 0, dt, 'fuse')) { s.blown[0] = true; fs.trip = false; C.event({ type: 'blow', part: p.id }); C.warn(`${p.name}: ${p.In} A terminal fuse blew`); }
  },
};
M.tstrip = { model(C) { for (let i = 1; i <= C.p.ways; i++) C.tie(C.T(`${i}`), C.T(`${i}'`)); } };
// ---------------------------------------------------------------- control
M.contactor = {
  model(C) {
    const p = C.p, s = C.s, on = s.en && !s.blocked;
    if (!s.burnt) coil(C, C.T('A1'), C.T('A2'), p.coil, +p.amps > 40 ? 20 : 8);
    if (on) { [['1', '2'], ['3', '4'], ['5', '6']].forEach(([a, b], i) => contact(C, C.T(a), C.T(b), `p${i}`)); contact(C, C.T('13'), C.T('14'), 'no'); }
    else contact(C, C.T('21'), C.T('22'), 'nc');
  },
  logic(C, dt) {
    const p = C.p, s = C.s;
    let ch = coilLogic(C, C.T('A1'), C.T('A2'), p.coil, s, dt);
    const mate = p.interlock && C.byName(p.interlock);
    const blocked = !!(s.en && mate && C.stateOf(mate).en && !C.stateOf(mate).blocked && (C.stateOf(mate).since ?? 0) <= (s.since ?? 1e9));
    if (ch && s.en) s.since = C.time;
    if (blocked !== !!s.blocked) { s.blocked = blocked; ch = true; }
    if (ch) s.ops = (s.ops || 0) + (s.en ? 1 : 0);
    return ch;
  },
  dyn(C) { const p = C.p, s = C.s; s.I = Math.max(0, ...[0, 1, 2].map((i) => cabs(C.i(`p${i}`)))); if (s.I > (+p.amps || 9) * 1.15) C.hot(`${p.name}: ${s.I.toFixed(1)} A through ${p.amps} A contacts — they will overheat and weld`); },
};
M.modcont = {
  model(C) {
    const p = C.p, s = C.s, on = p.override === 'on' || (p.override !== 'off' && s.en);
    if (!s.burnt) coil(C, C.T('A1'), C.T('A2'), p.coil, 4);
    if (on) (+p.poles === 4 ? [['1', '2'], ['3', '4'], ['5', '6'], ['7', '8']] : [['1', '2'], ['3', '4']]).forEach(([a, b], i) => contact(C, C.T(a), C.T(b), `p${i}`));
  },
  logic(C, dt) { return coilLogic(C, C.T('A1'), C.T('A2'), C.p.coil, C.s, dt); },
};
M.relay = {
  model(C) {
    const p = C.p, s = C.s; if (!s.burnt) coil(C, C.T('A1'), C.T('A2'), p.coil, 0.5);
    contact(C, C.T('11'), C.T(s.en ? '14' : '12'), 'c1');
    if (+p.co === 2) contact(C, C.T('21'), C.T(s.en ? '24' : '22'), 'c2');
  },
  logic(C, dt) { return coilLogic(C, C.T('A1'), C.T('A2'), C.p.coil, C.s, dt); },
};
M.impulse = {
  model(C) { const p = C.p, s = C.s; if (!s.burnt) coil(C, C.T('A1'), C.T('A2'), p.coil, 3); if (s.on) contact(C, C.T('1'), C.T('2'), 'c'); },
  logic(C, dt) { const s = C.s, was = !!s.en, ch = coilLogic(C, C.T('A1'), C.T('A2'), C.p.coil, s, dt); if (ch && s.en && !was) { s.on = !s.on; return true; } return ch; },
};
M.ssr = {
  model(C) { const s = C.s; C.add({ k: 'y', a: C.T('3+'), b: C.T('4−'), g: 1 / 1500, y: [1 / 1500, 0], tag: 'in' }); if (s.on) C.add({ k: 'y', a: C.T('1'), b: C.T('2'), y: [80, 0], g: 80, tag: 'o' }); else C.add({ k: 'y', a: C.T('1'), b: C.T('2'), y: [1 / 230000, 1 / 200000], g: 1e-7, tag: 'o' }); },
  logic(C) { const s = C.s, was = !!s.on, v = C.vd(C.T('3+')) - C.vd(C.T('4−')); s.on = v > 3; return was !== s.on; },
};
const supplyOk = (C, a, b, spec) => { const { v, dc } = coilOf(spec); const vac = cabs(csub(C.v(a), C.v(b))), vdc = Math.abs(C.vd(a) - C.vd(b)); return (v <= 48 ? Math.max(vac, vdc) : dc ? vdc : vac) >= 0.85 * v; };
M.timer = {
  model(C) {
    const p = C.p, s = C.s; coil(C, C.T('A1'), C.T('A2'), p.coil, 1);
    if (p.fn === 'star-delta') { if (s.out === 1) contact(C, C.T('17'), C.T('18'), 'y'); if (s.out === 2) contact(C, C.T('17'), C.T('28'), 'd'); }
    else { C.add({ k: 'y', a: C.T('B1'), b: C.T('A2'), y: [1 / 50000, 0], g: 1 / 50000, tag: 'b1' }); contact(C, C.T('15'), C.T(s.out ? '18' : '16'), 'c'); }
  },
  logic(C, dt) {
    const p = C.p, s = C.s, pw = supplyOk(C, C.T('A1'), C.T('A2'), p.coil), T = +p.t || 1, was = s.out;
    s.pw = pw;
    if (!pw) { s.t = 0; s.out = p.fn === 'off-delay' && s.out && s.trig ? s.out : 0; s.trig = false; }
    if (p.fn === 'on-delay') { if (pw) { s.t = (s.t || 0) + dt; s.out = s.t >= T ? 1 : 0; } }
    else if (p.fn === 'interval') { if (pw) { s.t = (s.t || 0) + dt; s.out = s.t < T ? 1 : 0; } }
    else if (p.fn === 'flasher') { if (pw) { s.t = (s.t || 0) + dt; s.out = Math.floor(s.t / T) % 2 === 0 ? 1 : 0; } else s.out = 0; }
    else if (p.fn === 'off-delay') {
      const trig = pw && Math.max(cabs(csub(C.v(C.T('B1')), C.v(C.T('A2')))), Math.abs(C.vd(C.T('B1')) - C.vd(C.T('A2')))) > 0.6 * coilOf(p.coil).v;
      if (trig) { s.out = 1; s.t = 0; s.trig = true; } else if (s.out && pw) { s.t = (s.t || 0) + dt; if (s.t >= T) { s.out = 0; s.trig = false; } }
      if (!pw) { s.out = 0; s.trig = false; }
    } else if (p.fn === 'star-delta') { if (pw) { s.t = (s.t || 0) + dt; s.out = s.t < T ? 1 : s.t < T + 0.05 ? 0 : 2; } else s.out = 0; }
    s.left = Math.max(0, T - (s.t || 0));
    return was !== s.out;
  },
};
M.timeswitch = {
  model(C) { const s = C.s; C.add({ k: 'y', a: C.T('L'), b: C.T('N'), y: [1 / 26000, 0], tag: 'sup' }); contact(C, C.T('11'), C.T(s.out ? '14' : '12'), 'c'); },
  logic(C) { const p = C.p, s = C.s, h = C.hour, on = +p.on, off = +p.off, pw = cabs(csub(C.v(C.T('L')), C.v(C.T('N')))) > 180; const want = pw && (on <= off ? h >= on && h < off : h >= on || h < off); const was = !!s.out; s.out = want; return was !== want; },
};
M.twilight = {
  model(C) { const s = C.s; C.add({ k: 'y', a: C.T('L'), b: C.T('N'), y: [1 / 26000, 0], tag: 'sup' }); contact(C, C.T('11'), C.T(s.out ? '14' : '12'), 'c'); },
  logic(C) { const s = C.s, pw = cabs(csub(C.v(C.T('L')), C.v(C.T('N')))) > 180, want = pw && C.sun < (+C.p.lux || 40); const was = !!s.out; s.out = want; return was !== want; },
};
M.stair = {
  model(C) { const s = C.s; C.add({ k: 'y', a: C.T('L'), b: C.T('N'), y: [1 / 26000, 0], tag: 'sup' }); C.add({ k: 'y', a: C.T('S'), b: C.T('N'), y: [1 / 100000, 0], tag: 'in' }); if (s.out) contact(C, C.T('L'), C.T('OUT'), 'c'); },
  logic(C, dt) { const s = C.s, pw = cabs(csub(C.v(C.T('L')), C.v(C.T('N')))) > 180, trig = cabs(csub(C.v(C.T('S')), C.v(C.T('N')))) > 150; const was = !!s.out; if (pw && trig) { s.t = +C.p.t || 60; } s.t = Math.max(0, (s.t || 0) - dt); s.out = pw && s.t > 0; return was !== s.out; },
};
M.thermostat = {
  model(C) { contact(C, C.T('C'), C.T(C.s.hot ? 'NO' : 'NC'), 'c'); },
  logic(C) { const s = C.s, t = C.panelTemp(C.p), was = !!s.hot; if (!s.hot && t > (+C.p.set || 35) + 1) s.hot = true; else if (s.hot && t < (+C.p.set || 35) - 1) s.hot = false; return was !== s.hot; },
};
M.plc = {
  model(C) {
    const s = C.s; C.add({ k: 'y', a: C.T('L+'), b: C.T('M'), g: 1 / 240, y: [1 / 240, 0], tag: 'sup' });
    for (let i = 1; i <= 8; i++) C.add({ k: 'y', a: C.T(`I${i}`), b: C.T('M'), g: 1 / 8000, y: [1 / 8000, 0], tag: `i${i}` });
    for (let i = 1; i <= 4; i++) if (s.pw && s.mem?.[`Q${i}`]) contact(C, C.T(`Q${i}a`), C.T(`Q${i}b`), `q${i}`);
  },
  logic(C, dt) {
    const p = C.p, s = C.s, v = C.vd(C.T('L+')) - C.vd(C.T('M')), pw = v > 19;
    s.mem ||= {};
    const before = JSON.stringify([s.pw, [1, 2, 3, 4].map((i) => !!s.mem[`Q${i}`])]);
    s.pw = pw;
    const prog = plcCompile(p.prog); s.err = prog.errors;
    s.in = Array.from({ length: 8 }, (_, i) => pw && C.vd(C.T(`I${i + 1}`)) - C.vd(C.T('M')) > 15);
    if (pw) plcScan(prog, s.mem, s.in, dt); else for (const k of Object.keys(s.mem)) if (k !== 'fs') s.mem[k] = false;
    return before !== JSON.stringify([s.pw, [1, 2, 3, 4].map((i) => !!s.mem[`Q${i}`])]);
  },
};
M.vfd = {
  model(C) {
    const p = C.p, s = C.s, one = +p.inph === 1;
    const ins = one ? ['L', 'N'] : ['L1', 'L2', 'L3'], O = C.N('o'), DC = C.N('dc');
    const pin = (s.pin || 0) + 15;
    if (one) C.add({ k: 'y', a: C.T('L'), b: C.T('N'), y: [pin / (230 * 230), 0], tag: 'in0', elec: true });
    else ins.forEach((n, i) => C.add({ k: 'y', a: C.T(n), b: DC, y: [pin / 3 / (230 * 230), 0], tag: `in${i}`, elec: true }));
    C.add({ k: 'y', a: C.T(ins[0]), b: C.T('PE'), y: [0.0035 / 230, 0], tag: 'emc' });
    contact(C, C.T('PE'), C.T('PE\''), 'pe');
    C.add({ k: 'src', a: C.T('+24'), b: C.T('COM'), Ed: 24, r: 40, tag: 's24' });
    C.add({ k: 'src', a: C.T('+10'), b: C.T('GND'), Ed: 10, r: 50, tag: 's10' });
    C.tie(C.T('COM'), C.T('GND'));
    for (const d of ['DI1', 'DI2']) C.add({ k: 'y', a: C.T(d), b: C.T('COM'), g: 1 / 4700, y: [1 / 4700, 0], tag: d });
    C.add({ k: 'y', a: C.T('AI1'), b: C.T('GND'), g: 1 / 200000, y: [1e-6, 0], tag: 'ai' });
    if (s.ready && !s.fault) contact(C, C.T('RO1'), C.T('RO2'), 'ro');
    if (s.pw && !s.fault && Math.abs(s.f || 0) > 0.05) {
      const U0 = one ? 133 : 230, f = Math.abs(s.f), V = U0 * Math.min(1, (f + 2) / 50) * (s.lim ? 0.9 : 1), dir = s.f >= 0 ? 1 : -1, z = [0.02 * 4 / (+p.kw || 4), 0.02 * 4 / (+p.kw || 4)];
      ['U', 'V', 'W'].forEach((n, i) => C.add({ k: 'src', a: C.T(n), b: O, E: polar(V, dir * PH[i]), z, r: z[0], tag: `o${i}`, f, form: true, elec: true }));
    }
  },
  logic(C) {
    const s = C.s, d1 = C.vd(C.T('DI1')) - C.vd(C.T('COM')) > 12, d2 = C.vd(C.T('DI2')) - C.vd(C.T('COM')) > 12;
    const was = `${s.run}|${s.ready}`;
    s.run = d1 ? 1 : d2 ? -1 : C.p.kp ? 1 : 0; s.ready = !!s.pw; // DI1 forward, DI2 reverse, or the keypad RUN key
    return was !== `${s.run}|${s.ready}`;
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, one = +p.inph === 1;
    const vin = one ? cabs(csub(C.v(C.T('L')), C.v(C.T('N')))) : cabs(csub(C.v(C.T('L1')), C.v(C.T('L2'))));
    s.pw = vin > (one ? 180 : 320);
    if (!s.pw) { s.f = 0; s.status = 'No supply'; s.pin = 0; return; }
    if (s.fault) { s.f = 0; s.status = `FAULT: ${s.fault}`; s.pin = 0; return; }
    const target = s.run * (p.ref === 'fixed' ? +p.fix || 50 : clamp((C.vd(C.T('AI1')) - C.vd(C.T('GND'))) / 10, 0, 1) * (+p.fmax || 50));
    const Ir = (+p.kw || 4) * 1000 / (Math.sqrt(3) * 400 * 0.85) * (one ? 1.73 : 1);
    const Iout = Math.max(...[0, 1, 2].map((i) => cabs(C.i(`o${i}`))));
    s.I = Iout; s.lim = Iout > 1.5 * Ir;
    const rate = (+p.fmax || 50) / Math.max(0.2, target === 0 || Math.abs(target) < Math.abs(s.f || 0) ? +p.dec || 5 : +p.acc || 5);
    if (!s.lim) s.f = (s.f || 0) + clamp(target - (s.f || 0), -rate * dt, rate * dt);
    if (Iout > 2 * Ir) { s.oc = (s.oc || 0) + dt; if (s.oc > 0.5) { s.fault = 'OC — output over-current'; C.warn(`${p.name}: tripped on output over-current (${Iout.toFixed(1)} A)`); } }
    else if (s.lim) { s.ol = (s.ol || 0) + dt; if (s.ol > 6) { s.fault = 'OL — motor overload'; C.warn(`${p.name}: motor overload trip`); } }
    else { s.oc = 0; s.ol = Math.max(0, (s.ol || 0) - dt); }
    // earth fault on the output
    const ires = cabs(cadd(cadd(C.i('o0'), C.i('o1')), C.i('o2')));
    if (ires > 0.3 * Ir + 1) { s.fault = 'GF — earth fault on the motor side'; C.warn(`${p.name}: earth fault on the output`); }
    let Pout = 0; for (let i = 0; i < 3; i++) Pout += cmul(csub(C.v(C.T(['U', 'V', 'W'][i])), C.v(C.N('o'))), cconj(cscale(C.i(`o${i}`), -1)))[0];
    s.pout = Math.max(0, Pout); s.pin = s.pout / 0.97;
    s.status = s.f ? `${s.run < 0 || s.f < 0 ? 'REV' : 'FWD'} ${Math.abs(s.f).toFixed(1)} Hz · ${Iout.toFixed(1)} A${s.lim ? ' (limit)' : ''}` : 'Ready (stopped)';
  },
};
M.soft = {
  model(C) {
    const p = C.p, s = C.s;
    coil(C, C.T('A1'), C.T('A2'), p.coil, 2);
    const ph = [['1', '2'], ['3', '4'], ['5', '6']];
    if (s.byp) ph.forEach(([a, b], i) => contact(C, C.T(a), C.T(b), `p${i}`));
    else if (s.r > 0) { const Zlr = 230 / ((+p.kw || 15) * 1000 / (Math.sqrt(3) * 400 * 0.85) * 6), X = Zlr * (1 / s.r - 1); ph.forEach(([a, b], i) => C.add({ k: 'y', a: C.T(a), b: C.T(b), y: yOf([X * 0.1 + 1e-3, X]), tag: `p${i}` })); }
    if (s.byp) contact(C, C.T('13'), C.T('14'), 'top');
  },
  logic(C, dt) { return coilLogic(C, C.T('A1'), C.T('A2'), C.p.coil, C.s, dt); },
  dyn(C, dt) {
    const p = C.p, s = C.s, v0 = (+p.v0 || 40) / 100;
    if (s.en) { s.r = s.r ? Math.min(1, s.r + (1 - v0) * dt / (+p.ramp || 10)) : v0; if (s.r >= 1 && !s.byp) s.byp = true; }
    else { s.r = 0; s.byp = false; }
    s.status = s.byp ? 'Top of ramp — bypassed' : s.r ? `Ramping ${(s.r * 100).toFixed(0)} %` : 'Stopped';
  },
};
M.capbank = {
  model(C) { const p = C.p, V = +p.volts || 400, y = (+p.kvar || 10) * 1000 / (3 * V * V); [['L1', 'L2'], ['L2', 'L3'], ['L3', 'L1']].forEach(([a, b], i) => C.add({ k: 'y', a: C.T(a), b: C.T(b), y: [y * 0.002, y], tag: `c${i}` })); },
};
// ---------------------------------------------------------------- operator devices
M.pb = {
  model(C) {
    const p = C.p, pr = C.pressed(p.id);
    if (p.contact.includes('NO') && pr) contact(C, C.T('13'), C.T('14'), 'no');
    if (p.contact.includes('NC') && !pr) contact(C, C.T('11'), C.T('12'), 'nc');
    if (p.lit) lampEl(C, 'X1', 'X2', 24, 0.5);
  },
  dyn(C) { if (C.p.lit) lampDyn(C, 24); },
};
M.estop = { model(C) { if (!C.p.down) { contact(C, C.T('11'), C.T('12'), 'c1'); contact(C, C.T('21'), C.T('22'), 'c2'); } } };
M.selector = {
  model(C) { const p = C.p, at = +p.at || 0; if (+p.pos === 3) { if (at === 0) contact(C, C.T('13'), C.T('14'), 'h'); if (at === 2) contact(C, C.T('23'), C.T('24'), 'a'); } else if (at >= 1) contact(C, C.T('13'), C.T('14'), 'c'); },
};
function lampEl(C, a, b, v, w) { const s = C.s; if (s.blown) return; C.add({ k: 'y', a: C.T(a), b: C.T(b), y: [w / (v * v), 0], g: w / (v * v), tag: 'lamp' }); }
function lampDyn(C, v) {
  const s = C.s, a = C.p.type === 'stack' ? null : 'X1';
  const V = a ? Math.max(cabs(csub(C.v(C.T('X1')), C.v(C.T('X2')))), Math.abs(C.vd(C.T('X1')) - C.vd(C.T('X2')))) : 0;
  if (a) { s.lit = s.blown ? 0 : clamp((V - 0.45 * v) / (0.5 * v), 0, 1.2); if (V > 1.6 * v && !s.blown) { s.blown = true; C.warn(`${C.p.name}: ${v} V lamp on ${V.toFixed(0)} V — it burnt out`); } }
}
M.pilot = { model(C) { lampEl(C, 'X1', 'X2', +C.p.v || 230, 1); }, dyn(C) { lampDyn(C, +C.p.v || 230); } };
M.buzzer = { model(C) { lampEl(C, 'X1', 'X2', +C.p.v || 24, 1); }, dyn(C) { lampDyn(C, +C.p.v || 24); } };
M.hourmeter = {
  model(C) { C.add({ k: 'y', a: C.T('+'), b: C.T('−'), y: [0.5 / ((+C.p.v || 230) ** 2), 0], g: 0.5 / ((+C.p.v || 230) ** 2), tag: 'h' }); },
  dyn(C, dt) { const v = Math.max(cabs(csub(C.v(C.T('+')), C.v(C.T('−')))), Math.abs(C.vd(C.T('+')) - C.vd(C.T('−')))); if (v > 0.8 * (+C.p.v || 230)) C.s.h = (C.s.h || 0) + dt / 3600; },
};
M.stack = {
  model(C) { const v = +C.p.v || 24; for (const t of ['R', 'A', 'G']) C.add({ k: 'y', a: C.T(t), b: C.T('0V'), y: [2 / (v * v), 0], g: 2 / (v * v), tag: t }); },
  dyn(C) { const v = +C.p.v || 24; C.s.lit = {}; for (const t of ['R', 'A', 'G']) { const V = Math.max(cabs(csub(C.v(C.T(t)), C.v(C.T('0V')))), Math.abs(C.vd(C.T(t)) - C.vd(C.T('0V')))); C.s.lit[t] = clamp((V - 0.45 * v) / (0.5 * v), 0, 1.2); } },
};
M.pot = { model(C) { const x = clamp((+C.p.pos || 0) / 100, 0.001, 0.999); C.add({ k: 'y', a: C.T('1'), b: C.T('2'), g: 1 / (10000 * (1 - x)), y: [1 / (10000 * (1 - x)), 0], tag: 'a' }); C.add({ k: 'y', a: C.T('2'), b: C.T('3'), g: 1 / (10000 * x), y: [1 / (10000 * x), 0], tag: 'b' }); } };
const ctRatio = (r) => { const m = String(r || '').match(/(\d+)\/(\d+)/); return m ? +m[1] / +m[2] : 1; };
M.ammeter = { model(C) { contact(C, C.T('k'), C.T('l'), 'a'); }, dyn(C) { C.s.read = (cabs(C.i('a')) + Math.abs(C.id('a'))) * ctRatio(C.p.ct); } };
M.voltmeter = { model(C) { C.add({ k: 'y', a: C.T('V1'), b: C.T('V2'), y: [1e-6, 0], g: 1e-6, tag: 'v' }); }, dyn(C) { C.s.read = Math.max(cabs(csub(C.v(C.T('V1')), C.v(C.T('V2')))), Math.abs(C.vd(C.T('V1')) - C.vd(C.T('V2')))); } };
M.meter = {
  model(C) { const ps = +C.p.phases === 3 ? ['L1', 'L2', 'L3', 'N'] : ['L', 'N']; ps.forEach((n, i) => contact(C, C.T(n), C.T(`${n}'`), `p${i}`)); C.add({ k: 'y', a: C.T(ps[0]), b: C.T('N'), y: [2 / (230 * 230), 0], tag: 'own' }); },
  dyn(C, dt) {
    const p = C.p, s = C.s, ps = +p.phases === 3 ? ['L1', 'L2', 'L3'] : ['L'];
    let P = 0; ps.forEach((n, i) => { P += cmul(csub(C.v(C.T(n)), C.v(C.T('N'))), cconj(C.i(`p${i}`)))[0]; });
    s.P = P; if (P > 0) s.imp = (s.imp || 0) + P * dt / 3.6e6; else s.exp = (s.exp || 0) - P * dt / 3.6e6;
  },
};
M.ct = {
  model(C) { const s = C.s; contact(C, C.T('P1'), C.T('P2'), 'pri'); C.add({ k: 'inj', a: C.T('S1'), b: C.T('S2'), I: cscale(s.ip || [0, 0], 1 / ctRatio(C.p.ratio)), tag: 'sec' }); C.add({ k: 'y', a: C.T('S1'), b: C.T('S2'), y: [1 / 2000, 0], g: 1 / 2000, tag: 'sat' }); },
  logic(C) { const s = C.s, ip = C.i('pri'), ch = cabs(csub(ip, s.ip || [0, 0])) > 0.05 * (cabs(ip) + 1); s.ip = ip; return ch && cabs(ip) > 0.5; },
  dyn(C) { const s = C.s, v = cabs(csub(C.v(C.T('S1')), C.v(C.T('S2')))); s.vs = v; if (v > 300 && !s.warned) { s.warned = true; C.warn(`${C.p.name}: CT secondary is open with ${cabs(s.ip || [0, 0]).toFixed(0)} A flowing — dangerous ${v.toFixed(0)} V across S1-S2. Never open-circuit a CT: short it first.`); } },
};
// ---------------------------------------------------------------- sensors
M.limitsw = { model(C) { if (C.p.act) contact(C, C.T('13'), C.T('14'), 'no'); else contact(C, C.T('21'), C.T('22'), 'nc'); } };
M.prox = {
  model(C) { const s = C.s; C.add({ k: 'y', a: C.T('BN'), b: C.T('BU'), g: 1 / 2400, y: [1 / 2400, 0], tag: 'sup' }); if (s.out) C.add({ k: 'y', a: C.T('BN'), b: C.T('BK'), g: 2, y: [2, 0], tag: 'out' }); },
  logic(C) { const s = C.s, pw = C.vd(C.T('BN')) - C.vd(C.T('BU')) > 10, was = !!s.out; s.out = pw && !!C.p.act; return was !== s.out; },
};
M.tank = {
  model(C) { const p = C.p, l = +p.level || 0; if (l >= (+p.lo || 20)) contact(C, C.T('LO1'), C.T('LO2'), 'lo'); if (l >= (+p.hi || 80)) contact(C, C.T('HI1'), C.T('HI2'), 'hi'); },
  dyn(C, dt) {
    const p = C.p, s = C.s, out = C.pumpsFor(p.name);
    const was = [+p.level >= +p.lo, +p.level >= +p.hi];
    p.level = clamp((+p.level || 0) + ((+p.inflow || 0) - out) * dt / 60, 0, 100);
    s.out = out;
    if (p.level >= 100 && !s.over) { s.over = true; C.warn(`${p.name}: tank overflowing!`); C.event({ type: 'overflow', part: p.id }); } else if (p.level < 98) s.over = false;
    if (was[0] !== (+p.level >= +p.lo) || was[1] !== (+p.level >= +p.hi)) C.dirty();
  },
};
M.switch1 = {
  model(C) {
    const p = C.p, on = !!p.on;
    if (p.way === 'two-way') contact(C, C.T('COM'), C.T(on ? 'L2' : 'L1'), 'c');
    else if (p.way === 'intermediate') { if (on) { contact(C, C.T('L1'), C.T('L2\''), 'a'); contact(C, C.T('L2'), C.T('L1\''), 'b'); } else { contact(C, C.T('L1'), C.T('L1\''), 'a'); contact(C, C.T('L2'), C.T('L2\''), 'b'); } }
    else if (on) contact(C, C.T('COM'), C.T('L1'), 'c');
  },
};
M.rod = { model(C) { const r = Math.max(0.1, +C.p.ra || 60); C.add({ k: 'y', a: C.T('E'), b: EARTH, y: [1 / r, 0], g: 1 / r, tag: 'rod' }); } };
// ---------------------------------------------------------------- loads
function faultEls(C, l, n, frame) {
  const f = C.p.fault || 'none';
  if (f === 'L-PE short') C.add({ k: 'y', a: l, b: frame, y: [20, 0], g: 20, tag: 'flt' });
  else if (f === 'L-N short') C.add({ k: 'y', a: l, b: n, y: [20, 0], g: 20, tag: 'flt' });
  else if (f === 'L-PE leak 20 mA') C.add({ k: 'y', a: l, b: frame, y: [0.02 / 230, 0], g: 0.02 / 230, tag: 'flt' });
  else if (f === 'insulation 0.2 MΩ') C.add({ k: 'y', a: l, b: frame, y: [1 / 2e5, 0], g: 1 / 2e5, tag: 'flt' });
}
function zLoad(C, a, b, P, V, pf, tag) { if (P <= 0) return; const z = loadZ(P, V, pf); C.add({ k: 'y', a, b, y: yOf(z), g: 1 / Math.max(z[0], 1e-3), tag }); }
const loadDyn = (lines) => (C) => {
  const s = C.s; let P = 0, I = 0;
  for (const [n, tag] of lines(C.p)) { const i = C.i(tag), v = csub(C.v(C.N(n[0])), C.v(C.N(n[1]))); P += cmul(v, cconj(i))[0]; I = Math.max(I, cabs(i)); }
  s.P = P; s.I = I;
  const v0 = lines(C.p)[0]; s.V = v0 ? cabs(csub(C.v(C.N(v0[0][0])), C.v(C.N(v0[0][1])))) : 0;
  s.touch = cabs(csub(C.v(C.N('PE')), C.v(EARTH)));
};
M.heater1 = {
  model(C) { const p = C.p; cableIn(C, ['L', 'N', 'PE'], p); if (p.fault !== 'open circuit') zLoad(C, C.N('L'), C.N('N'), (+p.kw || 3) * 1000, 230, 1, 'el'); faultEls(C, C.N('L'), C.N('N'), C.N('PE')); },
  dyn: loadDyn(() => [[['L', 'N'], 'el']]),
};
M.heater3 = {
  model(C) { const p = C.p; cableIn(C, ['L1', 'L2', 'L3', 'PE'], p); if (p.fault !== 'open circuit') [['L1', 'L2'], ['L2', 'L3'], ['L3', 'L1']].forEach(([a, b], i) => zLoad(C, C.N(a), C.N(b), (+p.kw || 9) * 1000 / 3, 400, 1, `e${i}`)); faultEls(C, C.N('L1'), C.N('L2'), C.N('PE')); },
  dyn: loadDyn(() => [[['L1', 'L2'], 'e0'], [['L2', 'L3'], 'e1'], [['L3', 'L1'], 'e2']]),
};
M.lights = {
  model(C) { const p = C.p; cableIn(C, ['L', 'N', 'PE'], p); if (p.fault !== 'open circuit') zLoad(C, C.N('L'), C.N('N'), (+p.n || 1) * (+p.w || 10), 230, p.kind === 'LED' ? 0.9 : p.kind === 'fluorescent' ? 0.85 : 1, 'el'); if (p.kind === 'LED') C.add({ k: 'y', a: C.N('L'), b: C.N('PE'), y: [0, (+p.n || 1) * 0.0002 / 230], tag: 'yc' }); faultEls(C, C.N('L'), C.N('N'), C.N('PE')); },
  dyn(C) { loadDyn(() => [[['L', 'N'], 'el']])(C); C.s.lit = clamp((C.s.V - 120) / 100, 0, 1.15); },
};
M.lamp = {
  model(C) { const p = C.p, v = +p.v || 230; if (!C.s.blown) zLoad(C, C.T('L'), C.T('N'), +p.w || 60, v, 1, 'el'); },
  dyn(C) { const p = C.p, v = +p.v || 230, V = Math.max(cabs(csub(C.v(C.T('L')), C.v(C.T('N')))), Math.abs(C.vd(C.T('L')) - C.vd(C.T('N')))); C.s.V = V; C.s.lit = C.s.blown ? 0 : clamp(V / v, 0, 1.3) ** 1.6; if (V > 1.5 * v && !C.s.blown) { C.s.blown = true; C.warn(`${p.name}: ${v} V lamp on ${V.toFixed(0)} V — it blew`); } },
};
M.socket = {
  model(C) { const p = C.p; cableIn(C, ['L', 'N', 'PE'], p); if (p.fault !== 'open circuit') zLoad(C, C.N('L'), C.N('N'), (+p.kw || 0) * 1000, 230, 0.98, 'el'); if (+p.leak) C.add({ k: 'y', a: C.N('L'), b: C.N('PE'), y: [(+p.leak) / 1000 / 230, 0], g: (+p.leak) / 1000 / 230, tag: 'lk' }); faultEls(C, C.N('L'), C.N('N'), C.N('PE')); },
  dyn: loadDyn(() => [[['L', 'N'], 'el']]),
};
M.load1 = {
  model(C) { const p = C.p; cableIn(C, ['L', 'N', 'PE'], p); if (p.fault !== 'open circuit') zLoad(C, C.N('L'), C.N('N'), (+p.kw || 1) * 1000, 230, +p.pf || 1, 'el'); if (+p.leak) C.add({ k: 'y', a: C.N('L'), b: C.N('PE'), y: [(+p.leak) / 1000 / 230, 0], g: (+p.leak) / 1000 / 230, tag: 'lk' }); faultEls(C, C.N('L'), C.N('N'), C.N('PE')); },
  dyn: loadDyn(() => [[['L', 'N'], 'el']]),
};
M.load3 = {
  model(C) { const p = C.p; cableIn(C, ['L1', 'L2', 'L3', 'N', 'PE'], p); if (p.fault !== 'open circuit') ['L1', 'L2', 'L3'].forEach((n, i) => zLoad(C, C.N(n), C.N('N'), (+p.kw || 1) * 1000 / 3, 230, +p.pf || 1, `e${i}`)); if (+p.leak) C.add({ k: 'y', a: C.N('L1'), b: C.N('PE'), y: [(+p.leak) / 1000 / 230, 0], tag: 'lk' }); faultEls(C, C.N('L1'), C.N('N'), C.N('PE')); },
  dyn: loadDyn(() => [[['L1', 'N'], 'e0'], [['L2', 'N'], 'e1'], [['L3', 'N'], 'e2']]),
};
// motors: three windings (U1-U2, V1-V2, W1-W2) whose impedance follows the speed; torque from the
// positive / negative sequence of the winding voltages (so phase order sets the direction and a lost
// phase stalls the motor)
M.motor3 = {
  model(C) {
    const p = C.p, s = C.s, R = motorRated(p);
    cableIn(C, ['U1', 'V1', 'W1', 'W2', 'U2', 'V2', 'PE'], p);
    const link = String(p.link || '');
    if (link.startsWith('star')) { C.tie(C.N('W2'), C.N('U2')); C.tie(C.N('U2'), C.N('V2')); }
    else if (link.startsWith('delta')) { C.tie(C.N('U1'), C.N('W2')); C.tie(C.N('V1'), C.N('U2')); C.tie(C.N('W1'), C.N('V2')); }
    const fr = Math.max(0.02, (s.f ?? 50) / 50), z = motorZ(R, s.relE ?? 0, (+p.load || 0) / 100, fr);
    if (!(p.fault === 'winding open (U)' || s.burnt)) C.add({ k: 'y', a: C.N('U1'), b: C.N('U2'), y: yOf(z), g: 1 / (z[0] * 0.2), tag: 'wu' });
    if (!s.burnt) { C.add({ k: 'y', a: C.N('V1'), b: C.N('V2'), y: yOf(z), g: 1 / (z[0] * 0.2), tag: 'wv' }); C.add({ k: 'y', a: C.N('W1'), b: C.N('W2'), y: yOf(z), g: 1 / (z[0] * 0.2), tag: 'ww' }); }
    if (p.fault === 'L-PE short') C.add({ k: 'y', a: C.N('U1'), b: C.N('PE'), y: [20, 0], g: 20, tag: 'flt' });
    if (p.fault === 'insulation 0.2 MΩ') C.add({ k: 'y', a: C.N('V1'), b: C.N('PE'), y: [1 / 2e5, 0], g: 1 / 2e5, tag: 'flt' });
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, R = motorRated(p);
    const V = [['U1', 'U2'], ['V1', 'V2'], ['W1', 'W2']].map(([a, b]) => csub(C.v(C.N(a)), C.v(C.N(b))));
    const Vp = cabs(cscale(cadd(cadd(V[0], cmul(A, V[1])), cmul(A2, V[2])), 1 / 3)), Vn = cabs(cscale(cadd(cadd(V[0], cmul(A2, V[1])), cmul(A, V[2])), 1 / 3));
    const f = C.freqAt(C.N('U1')) || 50; s.f = f;
    const fr = f / 50, dir = Vp >= Vn ? 1 : -1, Vf = Math.max(Vp, Vn), Vb = Math.min(Vp, Vn);
    const Vref = R.vw * Math.max(0.05, fr), supplied = Vf > 0.1 * Vref;
    const ws = supplied ? dir * fr : 0, w = s.w || 0;
    const rel = ws ? w / ws : 0;
    // slip is constant in absolute speed under V/f, so judge the torque from (ws − w) as if at 50 Hz
    const relE = ws ? 1 - (ws - w) * Math.sign(ws) : 0; s.relE = clamp(relE, 0, 1);
    const Te = supplied ? Math.sign(ws) * motorT(relE) * (Vf * Vf - Vb * Vb) / (Vref * Vref) : 0;
    const lf = (+p.load || 0) / 100, seized = p.fault === 'bearing seized';
    const Tl = seized ? 50 : lf * (p.lt === 'constant (conveyor)' ? 1 : (w / Math.max(fr, 0.05)) ** 2 * 1.06) + 0.04;
    let acc = 0;
    if (Math.abs(w) < 1e-3 && Math.abs(Te) <= Tl) s.w = 0;
    else { acc = (Te - Math.sign(w || Te) * Tl) / R.H; s.w = w + acc * dt; if (w && Math.sign(s.w) !== Math.sign(w) && Math.abs(Te) < Tl) s.w = 0; }
    s.w = clamp(s.w, -1.2, 1.2);
    const Iw = Math.max(cabs(C.i('wu')), cabs(C.i('wv')), cabs(C.i('ww')));
    const line = ['U1', 'V1', 'W1'].map((n) => (p.len > 0.05 ? cabs(C.i(`c${n}`)) : 0));
    s.Iw = Iw; s.I = Math.max(...line, Iw); s.Ir = String(p.link).startsWith('delta') ? R.Iw * Math.sqrt(3) : R.Iw;
    s.rpm = s.w * 6000 / (+p.poles || 4);
    s.running = supplied && Math.abs(rel) > 0.85;
    s.stalled = supplied && Math.abs(rel) < 0.3 && (s.t0 = (s.t0 || 0) + dt) > 3; if (!supplied || Math.abs(rel) >= 0.3) s.t0 = 0;
    s.dir = Math.abs(s.w) > 0.02 ? Math.sign(s.w) : 0;
    s.th = (s.th || 0) + dt / 240 * ((Iw / R.Iw) ** 2 - (s.th || 0));
    if (s.th > 2.2 && !s.burnt) { s.burnt = true; C.warn(`${p.name}: the windings overheated and burnt out — it ran overloaded (${(Iw / R.Iw * 100).toFixed(0)} % current) with no working overload protection`); C.event({ type: 'motorburn', part: p.id }); }
    s.Vw = Vf; s.unbal = Vf > 1 ? Vb / Vf : 0;
    s.pump = p.tank ? Math.max(0, s.w) : 0;
    s.touch = cabs(csub(C.v(C.N('PE')), C.v(EARTH)));
  },
};
M.motor1 = {
  model(C) {
    const p = C.p, s = C.s, R = motorRated(p);
    cableIn(C, ['L', 'N', 'PE'], p);
    const z = motorZ(R, s.w || 0, (+p.load || 0) / 100, 1);
    if (p.fault !== 'open circuit' && !s.burnt) C.add({ k: 'y', a: C.N('L'), b: C.N('N'), y: yOf(z), g: 1 / (z[0] * 0.2), tag: 'w' });
    faultEls(C, C.N('L'), C.N('N'), C.N('PE'));
  },
  dyn(C, dt) {
    const p = C.p, s = C.s, R = motorRated(p), V = cabs(csub(C.v(C.N('L')), C.v(C.N('N'))));
    const sup = V > 23, Te = sup ? motorT(s.w || 0) * (V / R.vw) ** 2 : 0, Tl = (+p.load || 0) / 100 * (s.w || 0) ** 2 + 0.04, w = s.w || 0;
    if (w < 1e-3 && Te <= Tl) s.w = 0; else s.w = clamp(w + (Te - Tl) / R.H * dt, 0, 1.1);
    s.I = cabs(C.i('w')); s.Ir = R.Iw; s.rpm = s.w * 1500 * 0.97; s.running = sup && s.w > 0.85; s.dir = s.w > 0.02 ? 1 : 0;
    s.th = (s.th || 0) + dt / 240 * ((s.I / R.Iw) ** 2 - (s.th || 0));
    if (s.th > 2.2 && !s.burnt) { s.burnt = true; C.warn(`${p.name}: motor burnt out (overloaded with no protection)`); }
    s.pump = p.tank ? s.w : 0; s.touch = cabs(csub(C.v(C.N('PE')), C.v(EARTH)));
  },
};
for (const k of ['encl', 'rail', 'duct', 'note']) M[k] = { model() {} };
export const MODELS = M;

// ================================================================ the simulator
export class PowerSim {
  constructor(doc) {
    this.doc = doc; this.t = 0; this.st = new Map(); this.warnings = []; this.log = []; this.pressed = new Set();
    this.last = { V: new Map(), Vd: new Map(), I: new Map(), Id: new Map(), Ixs: new Map() };
    this.hot = new Set();
    this.extra = [];
  }
  get env() { return (this.doc.env ||= { time: 12, temp: 20, sun: 'auto', clock: 1 }); }
  state(id) { let s = this.st.get(id); if (!s) { s = {}; this.st.set(id, s); } return s; }
  stateByName(n) { const p = this.doc.parts.find((x) => x.name === n); return p ? this.state(p.id) : {}; }
  warn(msg) { if (!this.warnings.includes(msg)) { this.warnings.push(msg); if (this.warnings.length > 60) this.warnings.shift(); this.onWarn?.(msg); } }
  event(e) { this.log.push({ ...e, t: this.t }); if (this.log.length > 500) this.log.shift(); this.onEvent?.(e); }

  // ---------------------------------------------------------------- build
  ctx(p, out) {
    const sim = this, L = this.last, s = this.state(p.id);
    const C = {
      p, s, sim, time: this.t, sun: sunOf(this.env), temp: +(this.env.temp ?? 20), hour: this.env.time ?? 12,
      T: (n) => `${p.id}|${n}`, N: (n) => `${p.id}#${n}`,
      add: (e) => { e.id = `${p.id}:${e.tag}`; e.part = p.id; out.E.push(e); },
      tie: (a, b) => out.ties.push([a, b]),
      v: (k) => L.V.get(L.net?.get(k)) || [0, 0], vd: (k) => L.Vd.get(L.net?.get(k)) || 0,
      i: (tag) => L.I.get(`${p.id}:${tag}`) || [0, 0], id: (tag) => L.Id.get(`${p.id}:${tag}`) || 0, ixs: (tag) => L.Ixs.get(`${p.id}:${tag}`) || [0, 0],
      warn: (m) => sim.warn(m), event: (e) => sim.event(e), hot: (m) => sim.hot.add(m),
      pressed: (id) => sim.pressed.has(id),
      byName: (n) => sim.doc.parts.find((x) => x.name === n),
      stateOf: (q) => sim.state(q.id),
      formed: (k, self) => sim.formed(k, self), freqAt: (k) => sim.freqAt(k),
      batSoc: (k) => sim.batSoc(k), pumpsFor: (n) => sim.pumpsFor(n), panelTemp: (q) => sim.panelTemp(q),
      dirty: () => { sim._dirty = true; },
    };
    return C;
  }
  build() {
    const out = { E: [], ties: [] };
    const parts = this.doc.parts || [];
    for (const p of parts) { const m = M[p.type]; if (!m) continue; try { m.model(this.ctx(p, out)); } catch (e) { console.warn('power model', p.type, e); } }
    for (const e of this.extra) out.E.push(e);
    // nets: wires, plug-in (coincident terminals), internal ties
    const uf = new UF(); uf.find(EARTH);
    for (const w of this.doc.wires || []) uf.union(`${w.a.p}|${w.a.t}`, `${w.b.p}|${w.b.t}`);
    for (const [a, b] of out.ties) uf.union(a, b);
    const at = new Map();
    for (const p of parts) for (const [n, x, y] of termsOf(p)) { const k = `${Math.round((p.x + x) * 2)},${Math.round((p.y + y) * 2)}`; const key = `${p.id}|${n}`; if (at.has(k)) uf.union(at.get(k), key); else at.set(k, key); uf.find(key); }
    const keys = new Set([EARTH]);
    for (const e of out.E) for (const k of [e.a, e.b, e.p1, e.p2, e.s1, e.s2]) if (k) keys.add(k);
    for (const p of parts) for (const [n] of termsOf(p)) keys.add(`${p.id}|${n}`);
    const idx = new Map(), net = new Map(); let n = 0;
    const g = uf.find(EARTH);
    for (const k of keys) { const r = uf.find(k); if (r === g) { net.set(k, -1); continue; } if (!idx.has(r)) idx.set(r, n++); net.set(k, idx.get(r)); }
    out.n = n; out.net = net; out.uf = uf; out.coinc = at;
    return out;
  }
  // ---------------------------------------------------------------- solve
  solveAC(B) {
    const n = B.n, Re = new Float64Array(n * n), Im = new Float64Array(n * n), br = new Float64Array(n), bi = new Float64Array(n);
    const ix = (k) => B.net.get(k) ?? -1;
    const st = (r, c, y) => { if (r < 0 || c < 0) return; Re[r * n + c] += y[0]; Im[r * n + c] += y[1]; };
    const y4 = (a, b, y) => { st(a, a, y); st(b, b, y); st(a, b, cscale(y, -1)); st(b, a, cscale(y, -1)); };
    const rhs = (a, I) => { if (a < 0) return; br[a] += I[0]; bi[a] += I[1]; };
    for (let i = 0; i < n; i++) Re[i * n + i] += 1e-8;
    for (const e of B.E) {
      if (e.k === 'y' && e.y) y4(ix(e.a), ix(e.b), e.y);
      else if (e.k === 'src' && e.z) { const y = cinv(e.z), a = ix(e.a), b = ix(e.b); y4(a, b, y); if (e.E) { const I = cmul(e.E, y); rhs(a, I); rhs(b, cscale(I, -1)); } }
      else if (e.k === 'inj' && e.I) { rhs(ix(e.a), e.I); rhs(ix(e.b), cscale(e.I, -1)); }
      else if (e.k === 'xf') {
        const y = cinv(e.z), nn = e.n, p1 = ix(e.p1), p2 = ix(e.p2), s1 = ix(e.s1), s2 = ix(e.s2), ny = cscale(y, nn), n2y = cscale(y, nn * nn);
        st(s1, s1, y); st(s1, s2, cscale(y, -1)); st(s1, p1, cscale(ny, -1)); st(s1, p2, ny);
        st(s2, s1, cscale(y, -1)); st(s2, s2, y); st(s2, p1, ny); st(s2, p2, cscale(ny, -1));
        st(p1, p1, n2y); st(p1, p2, cscale(n2y, -1)); st(p1, s1, cscale(ny, -1)); st(p1, s2, ny);
        st(p2, p1, cscale(n2y, -1)); st(p2, p2, n2y); st(p2, s1, ny); st(p2, s2, cscale(ny, -1));
      }
    }
    const F = luC(n, Re, Im), [xr, xi] = luCSolve(F, br, bi);
    return { F, xr, xi };
  }
  solveDC(B) {
    const n = B.n, ix = (k) => B.net.get(k) ?? -1;
    const pvs = B.E.filter((e) => e.k === 'pv');
    let x = new Float64Array(n);
    if (this.last.xd && this.last.xd.length === n) x = Float64Array.from(this.last.xd);
    const V = (k) => { const i = ix(k); return i < 0 ? 0 : x[i]; };
    for (let it = 0; it < (pvs.length ? 40 : 1); it++) {
      const Am = new Float64Array(n * n), b = new Float64Array(n);
      for (let i = 0; i < n; i++) Am[i * n + i] += 1e-8;
      const st = (r, c, g) => { if (r >= 0 && c >= 0) Am[r * n + c] += g; };
      const g4 = (a, c, g) => { st(a, a, g); st(c, c, g); st(a, c, -g); st(c, a, -g); };
      const rhs = (a, I) => { if (a >= 0) b[a] += I; };
      for (const e of B.E) {
        if (e.k === 'y' && e.g) g4(ix(e.a), ix(e.b), e.g);
        else if (e.k === 'src' && e.r) { const g = 1 / e.r, a = ix(e.a), c = ix(e.b); g4(a, c, g); if (e.Ed) { rhs(a, e.Ed * g); rhs(c, -e.Ed * g); } }
        else if (e.k === 'inj' && e.Id) { rhs(ix(e.a), e.Id); rhs(ix(e.b), -e.Id); }
        else if (e.k === 'xf') { if (e.rp) g4(ix(e.p1), ix(e.p2), 1 / e.rp); if (e.rs) g4(ix(e.s1), ix(e.s2), 1 / e.rs); }
        else if (e.k === 'pv') {
          const v0 = V(e.a) - V(e.b), [I0, dI] = pvIV(e.pv, v0), gg = Math.max(-dI, 1e-9);
          const a = ix(e.a), c = ix(e.b); g4(a, c, gg); const Is = I0 + gg * v0; rhs(a, Is); rhs(c, -Is);
        }
      }
      const xn = luRSolve(luR(n, Am), b);
      let dmax = 0;
      for (const e of pvs) { const a = ix(e.a), c = ix(e.b), vo = (a < 0 ? 0 : x[a]) - (c < 0 ? 0 : x[c]), vn = (a < 0 ? 0 : xn[a]) - (c < 0 ? 0 : xn[c]); dmax = Math.max(dmax, Math.abs(vn - vo)); }
      // damp big swings on the PV curve
      if (dmax > 20 && pvs.length) { const k = 20 / dmax; for (let i = 0; i < n; i++) x[i] += (xn[i] - x[i]) * k; } else x = xn;
      if (dmax < 1e-4) break;
    }
    return x;
  }
  solve() {
    const B = this.build();
    const ac = this.solveAC(B), xd = this.solveDC(B);
    const L = { V: new Map(), Vd: new Map(), I: new Map(), Id: new Map(), Ixs: new Map(), net: B.net, xd };
    for (let i = 0; i < B.n; i++) { L.V.set(i, [ac.xr[i], ac.xi[i]]); L.Vd.set(i, xd[i]); }
    L.V.set(-1, [0, 0]); L.Vd.set(-1, 0);
    const Va = (k) => L.V.get(B.net.get(k) ?? -1), Vd = (k) => L.Vd.get(B.net.get(k) ?? -1);
    for (const e of B.E) {
      if (e.k === 'y') { L.I.set(e.id, e.y ? cmul(csub(Va(e.a), Va(e.b)), e.y) : [0, 0]); L.Id.set(e.id, e.g ? (Vd(e.a) - Vd(e.b)) * e.g : 0); }
      else if (e.k === 'src') { const y = e.z ? cinv(e.z) : [0, 0]; L.I.set(e.id, e.z ? csub(cmul(csub(Va(e.a), Va(e.b)), y), e.E ? cmul(e.E, y) : [0, 0]) : [0, 0]); L.Id.set(e.id, e.r ? (Vd(e.a) - Vd(e.b) - (e.Ed || 0)) / e.r : 0); }
      else if (e.k === 'inj') { L.I.set(e.id, e.I ? cscale(e.I, -1) : [0, 0]); L.Id.set(e.id, -(e.Id || 0)); }
      else if (e.k === 'pv') { const [I] = pvIV(e.pv, Vd(e.a) - Vd(e.b)); L.Id.set(e.id, -I); L.I.set(e.id, [0, 0]); }
      else if (e.k === 'xf') { const y = cinv(e.z), Vp = csub(Va(e.p1), Va(e.p2)), Vs = csub(Va(e.s1), Va(e.s2)); const Is = cmul(csub(cscale(Vp, e.n), Vs), y); L.Ixs.set(e.id, Is); L.I.set(e.id, cscale(Is, e.n)); }
    }
    this.last = L; this.B = B; this.F = ac.F;
    this._forms = null; this._freq = null;
    return B;
  }
  // nets connected to an energised voltage-forming source through low impedance (≤ 2 Ω)
  formNets(excludePart) {
    const B = this.B; if (!B) return new Map();
    const key = excludePart || '';
    if (this._forms?.has(key)) return this._forms.get(key);
    const adj = new Map(), link = (a, b) => { if (a < 0 || b < 0 || a === b) return; (adj.get(a) || adj.set(a, []).get(a)).push(b); (adj.get(b) || adj.set(b, []).get(b)).push(a); };
    const freq = new Map(), q = [];
    for (const e of B.E) {
      const a = B.net.get(e.a) ?? -1, b = B.net.get(e.b) ?? -1;
      if (e.k === 'y' && e.y && cabs(e.y) >= 0.5) link(a, b);
      else if (e.k === 'xf') { link(B.net.get(e.p1), B.net.get(e.s1)); link(B.net.get(e.p1), B.net.get(e.s2)); link(B.net.get(e.p2), B.net.get(e.s1)); }
      else if (e.k === 'src' && e.E && cabs(e.E) > 1 && e.part !== excludePart) { for (const x of [a, b]) if (x >= 0 && !freq.has(x)) { freq.set(x, e.f || 50); q.push(x); } link(a, b); }
    }
    while (q.length) { const x = q.shift(); for (const y of adj.get(x) || []) if (!freq.has(y)) { freq.set(y, freq.get(x)); q.push(y); } }
    (this._forms ||= new Map()).set(key, freq);
    return freq;
  }
  formed(k, self) { return this.formNets(self).has(this.B?.net.get(k) ?? -2); }
  freqAt(k) { return this.formNets().get(this.B?.net.get(k) ?? -2) || 0; }
  batSoc(k) { const B = this.B; const n = B?.net.get(k); const p = this.doc.parts.find((x) => x.type === 'battery' && B.net.get(`${x.id}|+`) === n); return p ? this.state(p.id).soc ?? +p.soc : 0; }
  pumpsFor(name) { let o = 0; for (const p of this.doc.parts) if ((p.type === 'motor3' || p.type === 'motor1') && p.tank && p.tank === name) o += 60 * Math.max(0, this.state(p.id).pump || 0); return o; }
  panelTemp(q) {
    const enc = this.enclosureOf(q); const t0 = +(this.env.temp ?? 20); if (!enc) return t0;
    return t0 + (this.state(enc.id).rise || 0);
  }
  enclosureOf(q) { return this.doc.parts.find((e) => e.type === 'encl' && Math.abs(q.x - e.x) < +e.ew / 2 && Math.abs(q.y - e.y) < +e.eh / 2); }

  // ---------------------------------------------------------------- step
  step(dt) {
    const env = this.env;
    this.t += dt;
    env.time = ((env.time ?? 12) + dt * (+env.clock || 1) / 3600) % 24;
    this.hot = new Set();
    let changed = true, pass = 0;
    for (; pass < 8 && changed; pass++) {
      this.solve();
      changed = false;
      for (const p of this.doc.parts) { const m = M[p.type]; if (m?.logic) { try { if (m.logic(this.ctx(p, null), pass === 0 ? dt : 0)) changed = true; } catch (e) { console.warn('logic', p.type, e); } } }
    }
    this.chatter = pass >= 8 && changed;
    if (this.chatter) this.warn('Control circuit is oscillating (contactors chattering) — check the latching and interlock contacts');
    this._dirty = false;
    for (const p of this.doc.parts) { const m = M[p.type]; if (m?.dyn) { try { m.dyn(this.ctx(p, null), dt); } catch (e) { console.warn('dyn', p.type, e); } } }
    this.thermal(dt);
    this.solve();
    this.wireCurrents();
  }
  run(seconds, maxSteps = 400) {
    const dt = seconds > 0.5 ? 0.05 : 0.02;
    let n = Math.min(maxSteps, Math.max(1, Math.round(seconds / dt)));
    while (n-- > 0) this.step(dt);
  }
  // enclosure temperature rise from the heat inside it (I²R in devices and wires, PSU losses)
  thermal(dt) {
    for (const e of this.doc.parts.filter((x) => x.type === 'encl')) {
      let W = 0;
      for (const p of this.doc.parts) {
        if (p.type === 'encl' || Math.abs(p.x - e.x) > +e.ew / 2 || Math.abs(p.y - e.y) > +e.eh / 2) continue;
        const s = this.state(p.id);
        if (s.I) W += Math.min(200, s.I * s.I * (p.type === 'contactor' ? 0.0015 : p.type === 'mcb' || p.type === 'rcbo' ? 0.004 : 0.001));
        if (p.type === 'psu') W += (s.pin || 0) * 0.1;
        if (p.type === 'vfd' || p.type === 'soft') W += (s.pin || 0) * 0.03;
      }
      const area = 2 * (+e.ew * +e.eh + +e.ew * +e.ed + +e.eh * +e.ed) / 1e6, fan = this.doc.parts.some((f) => f.type === 'heater1' && false);
      const target = W / (5.5 * Math.max(area, 0.05)) * (fan ? 0.3 : 1);
      const s = this.state(e.id); s.W = W; s.rise = (s.rise || 0) + (target - (s.rise || 0)) * Math.min(1, dt / 300);
    }
  }
  // wire currents: within a net the wires form a tree; a wire carries the sum of what the terminals
  // on its far side draw
  wireCurrents() {
    const B = this.B, L = this.last;
    const inj = new Map(), injd = new Map();
    const addI = (k, I, Id) => { if (!k) return; inj.set(k, cadd(inj.get(k) || [0, 0], I)); injd.set(k, (injd.get(k) || 0) + Id); };
    for (const e of B.E) {
      const I = L.I.get(e.id) || [0, 0], Id = L.Id.get(e.id) || 0;
      if (e.k === 'xf') { const Is = L.Ixs.get(e.id) || [0, 0], Ip = L.I.get(e.id) || [0, 0]; addI(e.p1, Ip, 0); addI(e.p2, cscale(Ip, -1), 0); addI(e.s1, cscale(Is, -1), 0); addI(e.s2, Is, 0); continue; }
      addI(e.a, I, Id); addI(e.b, cscale(I, -1), -Id);
    }
    // graph per net: wires + ties + coincident terminals
    const adj = new Map(), edge = (a, b, id) => { (adj.get(a) || adj.set(a, []).get(a)).push([b, id]); (adj.get(b) || adj.set(b, []).get(b)).push([a, id]); };
    for (const w of this.doc.wires || []) edge(`${w.a.p}|${w.a.t}`, `${w.b.p}|${w.b.t}`, w.id);
    const ties = []; const uf = B.uf;
    // internal ties and coincident terminals: connect each key to its union-find root (zero-current edges)
    for (const k of B.net.keys()) { const r = uf.find(k); if (r !== k) ties.push([k, r]); }
    for (const [a, b] of ties) edge(a, b, null);
    const W = new Map(), seen = new Set();
    for (const start of adj.keys()) {
      if (seen.has(start)) continue;
      // iterative DFS, post-order sums
      const order = [], parent = new Map([[start, null]]), stack = [start]; seen.add(start);
      while (stack.length) { const x = stack.pop(); order.push(x); for (const [y, id] of adj.get(x) || []) if (!seen.has(y)) { seen.add(y); parent.set(y, [x, id]); stack.push(y); } }
      const sum = new Map(), sumd = new Map();
      for (let i = order.length - 1; i >= 0; i--) {
        const x = order[i], s = cadd(sum.get(x) || [0, 0], inj.get(x) || [0, 0]), sd = (sumd.get(x) || 0) + (injd.get(x) || 0);
        const pr = parent.get(x);
        if (pr) { const [px, id] = pr; sum.set(px, cadd(sum.get(px) || [0, 0], s)); sumd.set(px, (sumd.get(px) || 0) + sd); if (id) W.set(id, { ac: cabs(s), dc: Math.abs(sd), dir: s[0] >= 0 ? 1 : -1 }); }
      }
    }
    this.wireI = W;
  }

  // ---------------------------------------------------------------- readings
  V(key) { return this.last.V.get(this.B?.net.get(key) ?? -1) || [0, 0]; }
  Vd(key) { return this.last.Vd.get(this.B?.net.get(key) ?? -1) || 0; }
  wire(id) { return this.wireI?.get(id) || { ac: 0, dc: 0 }; }
  wireAmps(id) { const w = this.wire(id); return Math.hypot(w.ac, w.dc); }
  live(key) { return cabs(this.V(key)) > 50 || Math.abs(this.Vd(key)) > 50; }
  measure(a, b) { return { ac: cabs(csub(this.V(a), this.V(b))), dc: this.Vd(a) - this.Vd(b) }; }
  press(id, on) { if (on) this.pressed.add(id); else this.pressed.delete(id); }

  // ---------------------------------------------------------------- test instruments
  // dead tests: resistance between two points with every source removed (insulation 500 V, continuity)
  resistance(a, b) {
    const B = this.B || this.build(), n = B.n, ix = (k) => B.net.get(k) ?? -1;
    const Am = new Float64Array(n * n), rhs = new Float64Array(n);
    for (let i = 0; i < n; i++) Am[i * n + i] += 1e-13;
    const st = (r, c, g) => { if (r >= 0 && c >= 0) Am[r * n + c] += g; };
    const g4 = (x, y, g) => { st(x, x, g); st(y, y, g); st(x, y, -g); st(y, x, -g); };
    let elec = false, spd = false;
    for (const e of B.E) {
      if (e.k === 'y' && (e.y || e.g)) { if (['emc', 'ycap', 'leak', 'yc', 'lk', 'st0', 'st1', 'st2', 'own', 'sup', 'mag'].includes(e.tag)) continue; const g = e.y ? cabs(e.y) : e.g; g4(ix(e.a), ix(e.b), e.spd ? 1e-9 : g); if (e.elec) elec = true; if (e.spd) spd = true; }
      else if (e.k === 'src' && e.z && e.part && this.doc.parts.find((p) => p.id === e.part)?.type === 'supply') g4(ix(e.a), ix(e.b), 1 / cabs(e.z));
      else if (e.k === 'src' && e.r && e.tag === 'cell') g4(ix(e.a), ix(e.b), 1 / e.r);
      else if (e.k === 'xf') { g4(ix(e.p1), ix(e.p2), 1 / (e.rp || 1)); g4(ix(e.s1), ix(e.s2), 1 / (e.rs || 1)); }
    }
    const ia = ix(a), ib = ix(b);
    if (ia === ib) return { ohms: 0, elec, spd };
    if (ia >= 0) rhs[ia] += 1; if (ib >= 0) rhs[ib] -= 1;
    const x = luRSolve(luR(n, Am), rhs);
    const ohms = (ia >= 0 ? x[ia] : 0) - (ib >= 0 ? x[ib] : 0);
    // which flagged elements sit on the measured nets
    const on = new Set([ia, ib]);
    const touches = B.E.some((e) => e.elec && e.k !== 'inj' && (on.has(ix(e.a)) || on.has(ix(e.b))));
    return { ohms, elec: touches, spd: B.E.some((e) => e.spd && (on.has(ix(e.a)) || on.has(ix(e.b)))) };
  }
  insulation(a, b) {
    const m = this.measure(a, b), live = Math.max(cabs(this.V(a)), cabs(this.V(b)), Math.abs(this.Vd(a)), Math.abs(this.Vd(b)));
    if (live > 50) return { live: true, v: live };
    const r = this.resistance(a, b);
    return { ...r, mohm: r.ohms / 1e6, m };
  }
  // live test: loop impedance between a line and PE (or N) and the prospective fault current
  loop(a, b) {
    const B = this.B, n = B.n, ia = B.net.get(a) ?? -1, ib = B.net.get(b) ?? -1;
    const V = csub(this.V(a), this.V(b)), U = cabs(V);
    if (U < 50) return { dead: true, v: U };
    if (ia === ib) return { z: 0, ipf: Infinity, v: U };
    const br = new Float64Array(n), bi = new Float64Array(n);
    if (ia >= 0) br[ia] += 1; if (ib >= 0) br[ib] -= 1;
    const [xr, xi] = luCSolve(this.F, br, bi);
    const z = [(ia >= 0 ? xr[ia] : 0) - (ib >= 0 ? xr[ib] : 0), (ia >= 0 ? xi[ia] : 0) - (ib >= 0 ? xi[ib] : 0)];
    return { z: cabs(z), zc: z, ipf: U / Math.max(cabs(z), 1e-4), v: U };
  }
  // RCD test: draw mult × IΔn from a line to PE through the tester and run time forward until it trips
  rcdTest(a, pe, idn, mult) {
    const U = cabs(csub(this.V(a), this.V(pe)));
    if (U < 100) return { dead: true };
    const before = new Map(this.doc.parts.filter((p) => p.type === 'rcd' || p.type === 'rcbo').map((p) => [p.id, !!this.state(p.id).trip]));
    const g = (idn / 1000) * mult / U;
    this.extra = [{ k: 'y', a, b: pe, y: [g, 0], g: 0, tag: 'tester', id: 'tester', part: 'tester' }];
    let t = 0, tripped = null;
    for (; t < 0.5 && !tripped; t += 0.005) { this.step(0.005); for (const [id, was] of before) if (!was && this.state(id).trip) { tripped = id; break; } }
    this.extra = [];
    this.solve();
    return { ms: tripped ? Math.round(t * 1000 + 3) : null, part: tripped, mult };
  }
  rotation(a, b, c) {
    const v = [a, b, c].map((k) => this.V(k));
    if (v.some((x) => cabs(x) < 50)) return { dead: true };
    const d = ((cang(v[1]) - cang(v[0]) + 540) % 360) - 180;
    return { seq: d < 0 ? 'L1 → L2 → L3 (clockwise, correct)' : 'L1 → L3 → L2 (anticlockwise — swap two phases)', ok: d < 0 };
  }
}

// ================================================================ checks (the ribbon "Check")
const fmtA = (x) => (x >= 1000 ? `${(x / 1000).toFixed(2)} kA` : `${x.toFixed(1)} A`);
export function powerIssues(doc, sim) {
  const out = [], parts = doc.parts || [], wires = doc.wires || [];
  const add = (lvl, msg, ids = []) => out.push({ lvl, msg, ids });
  const byId = new Map(parts.map((p) => [p.id, p]));
  const B = sim?.B;
  // wire colours by what the net carries
  const role = new Map();
  if (B) for (const p of parts) for (const [n] of termsOf(p)) {
    const net = B.net.get(`${p.id}|${n}`); if (net === undefined) continue;
    const r = /^(PE|E)\b|^PE\d|^PE'/.test(n) || (p.type === 'tb' && p.kind === 'earth (PE)') || (p.type === 'tstrip' && p.kind === 'earth (PE)') ? 'pe' : /^N\d*'?$|N$/.test(n) && !/EPS/.test(n) && p.type !== 'rod' ? 'n' : '';
    if (r && !(r === 'n' && ['xfmr3'].includes(p.type))) role.set(net, role.get(net) === 'pe' ? 'pe' : r);
  }
  for (const w of wires) {
    const pa = byId.get(w.a.p), pb = byId.get(w.b.p);
    if (!pa || !pb) { add('err', 'A wire ends on a part that no longer exists', [w.id]); continue; }
    const r = B ? role.get(B.net.get(`${w.a.p}|${w.a.t}`)) : '';
    if (r === 'pe' && w.col !== 'gy') add('err', `${pa.name} ${w.a.t} → ${pb.name} ${w.b.t}: an earth (PE) conductor must be green / yellow`, [w.id]);
    if (r !== 'pe' && w.col === 'gy') add('err', `${pa.name} ${w.a.t} → ${pb.name} ${w.b.t}: green / yellow may only be used for earth`, [w.id]);
    if (r === 'n' && w.col !== 'blue' && w.col !== 'gy') add('warn', `${pa.name} ${w.a.t} → ${pb.name} ${w.b.t}: a neutral should be blue`, [w.id]);
    const I = sim ? sim.wireAmps(w.id) : 0, iz = WIRE_IZ[w.size] || 24;
    if (I > iz) add('err', `${w.size} mm² wire ${pa.name} ${w.a.t} → ${pb.name} ${w.b.t} carries ${fmtA(I)} — more than its ${iz} A rating (it is overheating)`, [w.id]);
  }
  // more than two conductors under one screw
  const per = new Map(); for (const w of wires) for (const e of [w.a, w.b]) { const k = `${e.p}|${e.t}`; per.set(k, (per.get(k) || 0) + 1); }
  for (const [k, n] of per) if (n > 2) { const [pid, t] = k.split('|'); const p = byId.get(pid); if (p && !['busbar', 'nbar', 'ebar'].includes(p.type)) add('warn', `${p.name} terminal ${t} has ${n} wires under one screw — use a terminal block or busbar (two is the usual maximum)`, [pid]); }
  for (const p of parts) {
    const s = sim?.state(p.id) || {};
    if (s.trip) add('warn', `${p.name} has tripped — ${s.why || 'reset it once the cause is found'}`, [p.id]);
    if (s.destroyed) add('err', `${p.name} was destroyed by a fault current above its breaking capacity`, [p.id]);
    if (s.burnt) add('err', `${p.name} is burnt out`, [p.id]);
    if (s.blown?.some?.((x) => x)) add('warn', `${p.name}: blown fuse — replace it once the fault is found`, [p.id]);
    if (s.touch > 50) add('err', `${p.name}: its metal case is at ${s.touch.toFixed(0)} V — a shock hazard (earth fault without disconnection)`, [p.id]);
    if (s.fault && p.type === 'vfd') add('warn', `${p.name}: ${s.fault}`, [p.id]);
    if (s.dead) add('err', `${p.name}: destroyed — DC input voltage above its rating`, [p.id]);
    if (s.stalled) add('err', `${p.name}: stalled — drawing locked-rotor current`, [p.id]);
    if (p.type === 'motor3' && s.running && s.unbal > 0.3) add('warn', `${p.name}: running on unbalanced / missing phase`, [p.id]);
    if (p.type === 'generator' && !p.neBond && parts.some((r) => r.type === 'rcd' || r.type === 'rcbo')) {
      const viaChangeover = parts.some((q) => q.type === 'changeover' || q.type === 'ats');
      if (!viaChangeover) add('warn', `${p.name}: no neutral–earth link — RCDs fed from it cannot see an earth fault`, [p.id]);
    }
    if (p.type === 'pvstring' || p.type === 'pvmod') {
      const P = pvParams(p.mod, p.type === 'pvstring' ? +p.n || 1 : 1, 1000, -10);
      const pvIn = parts.filter((q) => ['inverter', 'hybrid', 'mppt'].includes(q.type));
      // strings usually pass through a DC isolator, so fall back to the only PV input in the design
      const inv = pvIn.find((q) => B && B.net.get(`${q.id}|PV+`) !== undefined && B.net.get(`${q.id}|PV+`) === B.net.get(`${p.id}|+`)) || (pvIn.length === 1 ? pvIn[0] : null);
      const lim = inv ? +(inv.vmax || inv.vpv) : 1000;
      if (P.voc > lim) add('err', `${p.name}: open-circuit voltage on a cold sunny morning (−10 °C) is ${P.voc.toFixed(0)} V — above the ${lim} V limit of ${inv ? inv.name : 'the system'}`, [p.id]);
    }
    if (p.type === 'contactor' && s.buzz) add('warn', `${p.name}: coil is on the wrong kind of supply (AC/DC) — it buzzes and will not pull in`, [p.id]);
    if (p.type === 'motor3' && +p.kw >= 0.37) {
      const prot = B && parts.some((q) => (q.type === 'olr' || q.type === 'mpcb' || q.type === 'vfd') && B.net.get(`${q.id}|${q.type === 'vfd' ? 'U' : '2'}`) !== undefined && ['U1', 'V1', 'W1'].some((t) => B.net.get(`${p.id}|${t}`) === B.net.get(`${q.id}|${q.type === 'vfd' ? 'U' : '2'}`) || B.net.get(`${p.id}|${t}`) === B.net.get(`${q.id}|${q.type === 'vfd' ? 'V' : '4'}`) || B.net.get(`${p.id}|${t}`) === B.net.get(`${q.id}|${q.type === 'vfd' ? 'W' : '6'}`)));
      if (!prot && B?.net.has(`${p.id}|U1`)) add('warn', `${p.name}: no overload protection (overload relay, motor breaker or drive) — a jammed or overloaded motor will burn out`, [p.id]);
    }
    if ((p.type === 'mcb' || p.type === 'rcbo') && sim) {
      // cable protection: every wire fed from this breaker must carry at least its rating
      const outNet = B?.net.get(`${p.id}|2`);
      for (const w of wires) {
        const nets = [B?.net.get(`${w.a.p}|${w.a.t}`), B?.net.get(`${w.b.p}|${w.b.t}`)];
        if (outNet !== undefined && nets.includes(outNet) && (WIRE_IZ[w.size] || 24) < (+p.In || 16) * 0.999) add('err', `${p.name} (${p.curve}${p.In}) protects ${w.size} mm² wire rated ${WIRE_IZ[w.size]} A — the breaker is too big for the cable`, [p.id, w.id]);
      }
      for (const q of parts.filter((x) => ['heater1', 'lights', 'socket', 'load1', 'motor1'].includes(x.type))) {
        if (B && B.net.get(`${q.id}|L`) === outNet && (WIRE_IZ[q.cable] || 24) < (+p.In || 16)) add('err', `${q.name}: its ${q.cable} mm² cable (${WIRE_IZ[q.cable]} A) is protected by a ${p.In} A breaker — too big for the cable`, [q.id, p.id]);
      }
    }
    if (['heater1', 'lights', 'socket', 'load1', 'load3', 'heater3', 'motor1', 'motor3'].includes(p.type) && sim && s.V) {
      const nom = ['heater3'].includes(p.type) ? 400 : p.type === 'motor3' ? motorRated(p).vw : 230;
      const drop = (1 - s.V / nom) * 100;
      if (s.V > 20 && drop > (p.type === 'lights' ? 3 : 5) + 0.5) add('warn', `${p.name}: voltage drop ${drop.toFixed(1)} % (${s.V.toFixed(0)} V) — over the ${p.type === 'lights' ? 3 : 5} % limit; use a bigger cable`, [p.id]);
    }
  }
  if (sim?.chatter) add('err', 'Control circuit oscillating — contactors chattering');
  for (const m of sim?.hot || []) add('warn', m);
  return out;
}
export { fmtA };

// ================================================================ operating devices and test instruments
// (shared by the UI, the missions and the tests). operatePart returns a message for the user, if any.
const BRK = ['mcb', 'rcbo', 'rcd', 'mccb', 'mpcb', 'isolator'];
export function operatePart(S, p, op, down = true) {
  const s = S.state(p.id); let msg = null, lvl = 'info';
  if (op === 'press') { S.press(p.id, down); return null; }
  if (!down) return null;
  if (op === 'toggle') {
    if (BRK.includes(p.type)) {
      if (s.trip && !s.destroyed) { s.trip = false; s.why = ''; p.on = false; msg = `${p.name} reset — switch it on again once the fault is cleared`; }
      else if (s.destroyed) { msg = `${p.name} is destroyed (fault above its breaking capacity) — replace it`; lvl = 'error'; }
      else if (p.lock) { msg = `${p.name} is locked off — remove the lock in its properties first`; lvl = 'warn'; }
      else p.on = !p.on;
    } else if (p.type === 'fuse' || p.type === 'tb') {
      p.on = p.on === false; if (p.on && s.blown?.some?.((x) => x)) { s.blown = []; s.fz = []; msg = `${p.name}: fuse replaced`; }
    } else if (['supply', 'offinv', 'switch1'].includes(p.type)) p.on = p.on === false ? true : p.type === 'switch1' ? !p.on : false;
    else if (['limitsw', 'prox'].includes(p.type)) p.act = !p.act;
    else if (p.type === 'impulse') s.on = !s.on;
  }
  else if (op === 'reset') { if (s.trip) { s.trip = false; s.cool = 0; msg = `${p.name} reset`; } }
  else if (op === 'test') {
    if (p.type === 'mccb') { if (p.on) { s.trip = true; s.why = 'push-to-trip test'; p.on = false; msg = `${p.name} tripped by its test button`; } }
    else if (p.on) { s.test = true; S.step(0.06); s.test = false; }
  }
  else if (op === 'estop') { p.down = !p.down; msg = p.down ? `${p.name} pressed — latched in. Twist to release.` : `${p.name} released`; }
  else if (op === 'cycle') { if (p.type === 'selector') p.at = ((+p.at || 0) + 1) % (+p.pos === 3 ? 3 : 2); else if (p.type === 'changeover') p.pos = [1, 0, 2, 0][([1, 0, 2, 0].indexOf(+p.pos) + 1) % 4] ?? 0; }
  else if (op === 'pot') p.pos = ((+p.pos || 0) + 25) % 125;
  else if (op === 'override') p.override = { auto: 'on', on: 'off', off: 'auto' }[p.override] || 'auto';
  else if (op === 'run') p.kp = 1;
  else if (op === 'stop') { p.kp = 0; if (s.fault) { s.fault = null; s.oc = 0; s.ol = 0; msg = `${p.name}: fault reset`; } }
  else if (op === 'genstart') { s.manual = true; }
  else if (op === 'genstop') { s.manual = false; if (s.fault) s.fault = null; }
  else if (op === 'genbrk') { s.brk = !s.brk; if (s.brk) { s.fault = null; if (s.bs) s.bs.trip = false; } }
  S.step(0.001);
  return msg ? { msg, lvl } : null;
}
// keys are `${partId}|${terminal}`; returns the reading the tester shows
export function instrument(S, inst, keys, o = {}) {
  const [a, b, c] = keys, r = { inst };
  if (!a || !b) return r;
  const mag = (k) => Math.max(cabs(S.V(k)), Math.abs(S.Vd(k)));
  if (inst === 'volt') { const m = S.measure(a, b); Object.assign(r, { ac: m.ac, dc: m.dc }); }
  else if (inst === 'ohm') {
    const live = Math.max(mag(a), mag(b));
    if (live > 25) Object.assign(r, { warn: `LIVE ${live.toFixed(0)} V — isolate before a resistance test!` });
    else { const x = S.resistance(a, b); Object.assign(r, { ohms: x.ohms, elec: x.elec }); }
  } else if (inst === 'ir') { const x = S.insulation(a, b); Object.assign(r, x.live ? { warn: `Circuit is LIVE (${x.v.toFixed(0)} V) — the tester refuses. Isolate and prove dead first.` } : { mohm: x.mohm, elec: x.elec, spd: x.spd }); }
  else if (inst === 'loop') { const x = S.loop(a, b); Object.assign(r, x.dead ? { warn: 'No voltage — a loop test needs the circuit live' } : { z: x.z, ipf: x.ipf, v: x.v }); }
  else if (inst === 'rcd') { const mult = o.mult ?? 1, x = S.rcdTest(a, b, o.idn || 30, mult); Object.assign(r, x.dead ? { warn: 'No voltage — an RCD test needs the circuit live' } : { ms: x.ms, part: x.part, mult }); }
  else if (inst === 'rot') { if (!c) return r; const x = S.rotation(a, b, c); Object.assign(r, x.dead ? { warn: 'One or more probes on a dead conductor' } : { seq: x.seq, ok: x.ok }); }
  return r;
}
