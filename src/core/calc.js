// Engineering and DIY calculators — pure functions plus a registry (CALCULATORS) the UI renders as forms.
// Every calculator states its method and assumptions. Reference values are typical published figures
// (textbook material properties, BS 7671 tabulated cable data, ISO 286 / ISO 898 tables); they are for
// planning and learning — always check the governing standard / manufacturer data for real work.

const r = (x, d = 2) => (Number.isFinite(x) ? +x.toFixed(d) : x);
const pos = (x, d = 0) => Math.max(d, +x || 0);

// ================================================================== DIY / construction
// grout: manufacturers' formula kg/m² = (L + W) / (L × W) × depth × joint × 1.6 (all mm, 1.6 kg/L density)
export function tiles({ area, tileW = 300, tileH = 600, joint = 3, depth = 8, waste = 10, perBox = 6, adhesive = 4 }) {
  const A = pos(area), tA = (tileW / 1000) * (tileH / 1000);
  const net = A / ((tileW + joint) / 1000 * (tileH + joint) / 1000);
  const n = Math.ceil(net * (1 + waste / 100));
  const grout = (tileW + tileH) / (tileW * tileH) * depth * joint * 1.6 * A;
  return { tiles: n, boxes: Math.ceil(n / Math.max(1, perBox)), tileArea: r(tA, 4), groutKg: r(grout, 1), adhesiveKg: r(A * adhesive, 1) };
}
// paint: wall area minus openings × coats ÷ coverage, then the cheapest mix of tin sizes that covers it
export function paint({ perimeter, height, openings = 0, coats = 2, coverage = 12, tins = [10, 5, 2.5, 1] }) {
  const area = Math.max(0, pos(perimeter) * pos(height) - pos(openings));
  const litres = area * coats / Math.max(0.1, coverage);
  // smallest total volume ≥ litres, ties → fewer tins (exhaustive over small counts)
  const T = [...tins].sort((a, b) => b - a); let best = null;
  const rec = (i, left, pick) => {
    if (i === T.length) { if (left <= 1e-9) { const vol = pick.reduce((s, c, j) => s + c * T[j], 0), cnt = pick.reduce((s, c) => s + c, 0); if (!best || vol < best.vol - 1e-9 || (Math.abs(vol - best.vol) < 1e-9 && cnt < best.cnt)) best = { vol, cnt, pick: [...pick] }; } return; }
    const max = Math.ceil(Math.max(0, left) / T[i]) + (i === T.length - 1 ? 0 : 0);
    for (let c = Math.min(max, 20); c >= 0; c--) { pick.push(c); rec(i + 1, left - c * T[i], pick); pick.pop(); }
  };
  rec(0, litres, []);
  return { area: r(area, 2), litres: r(litres, 2), tins: best ? T.map((s, j) => [s, best.pick[j]]).filter(([, c]) => c) : [], bought: best ? r(best.vol, 2) : 0 };
}
export function flooring({ area, packM2 = 2.2, waste = 8, underlayRoll = 10 }) {
  const need = pos(area) * (1 + waste / 100);
  return { needM2: r(need, 2), packs: Math.ceil(need / packM2), underlayRolls: Math.ceil(pos(area) / underlayRoll) };
}
// plasterboard: sheets by area + waste; screws at ~ 300 mm centres on studs at 600 mm ≈ 28 per 2400 × 1200 sheet
export function boards({ area, sheetW = 1200, sheetH = 2400, waste = 10, screwsPerSheet = 28 }) {
  const sA = sheetW * sheetH / 1e6, n = Math.ceil(pos(area) * (1 + waste / 100) / sA);
  return { sheets: n, screws: n * screwsPerSheet, jointTapeM: r(pos(area) * 1.8, 1) };
}
// studs for a timber wall: at given centres plus one at each end, head and sole plates
export function studWall({ length, height, centres = 600, stock = 2400 }) {
  const L = pos(length), n = Math.floor(L / centres) + 1 + (L % centres ? 1 : 0);
  return { studs: n, studLength: pos(height) - 2 * 47, plateLength: 2 * L, noggins: n - 1 };
}
export function concrete({ length, width, depth, waste = 5, bagYield = 0.011 }) {
  const v = pos(length) * pos(width) * pos(depth) * (1 + waste / 100);
  return { m3: r(v, 3), bags: Math.ceil(v / bagYield), tonnes: r(v * 2.4, 2) };
}
// 1-D cutting list: first-fit decreasing with saw kerf. pieces: [{len, qty, label}]
export function cuttingList({ stock = 2400, kerf = 3, pieces = [] }) {
  const list = []; for (const p of pieces) for (let i = 0; i < (p.qty || 1); i++) list.push({ len: +p.len, label: p.label || `${p.len}` });
  list.sort((a, b) => b.len - a.len);
  const bars = [], tooLong = [];
  for (const p of list) {
    if (p.len > stock) { tooLong.push(p); continue; }
    let bar = bars.find((b) => b.left >= p.len + (b.cuts.length ? kerf : 0));
    if (!bar) { bar = { cuts: [], left: stock }; bars.push(bar); }
    bar.left -= p.len + (bar.cuts.length ? kerf : 0); bar.cuts.push(p);
  }
  const used = list.reduce((s, p) => s + (p.len <= stock ? p.len : 0), 0);
  return { bars: bars.map((b) => ({ cuts: b.cuts.map((c) => c.len), offcut: Math.round(b.left) })), count: bars.length, yield: bars.length ? r(used / (bars.length * stock) * 100, 1) : 0, tooLong: tooLong.map((p) => p.len) };
}
export function budget({ lines = [], vat = 20 }) {
  const net = lines.reduce((s, l) => s + (+l.qty || 0) * (+l.price || 0), 0);
  return { net: r(net), vat: r(net * vat / 100), gross: r(net * (1 + vat / 100)) };
}

// ================================================================== mechanical
// typical room-temperature values (E in GPa, density kg/m³, yield / tensile strength MPa, α µm/m·K)
export const MATERIALS = {
  'Steel S275': { E: 210, rho: 7850, fy: 275, alpha: 12 },
  'Steel S355': { E: 210, rho: 7850, fy: 355, alpha: 12 },
  'Stainless 304': { E: 193, rho: 8000, fy: 215, alpha: 17.3 },
  'Aluminium 6061-T6': { E: 69, rho: 2700, fy: 276, alpha: 23.6 },
  'Aluminium 6082-T6': { E: 70, rho: 2700, fy: 260, alpha: 23.4 },
  'Brass CZ121': { E: 97, rho: 8470, fy: 250, alpha: 20.5 },
  'Oak (along grain)': { E: 11, rho: 750, fy: 40, alpha: 5 },
  'Softwood C24': { E: 11, rho: 420, fy: 24, alpha: 5 },
  'PLA (printed, along layers)': { E: 3.5, rho: 1240, fy: 50, alpha: 68 },
  'PETG (printed)': { E: 2.1, rho: 1270, fy: 45, alpha: 68 },
  'ABS (printed)': { E: 2.2, rho: 1040, fy: 35, alpha: 90 },
  'Nylon PA12': { E: 1.7, rho: 1010, fy: 48, alpha: 100 },
};
// section properties: rect (b × h), circle (d), tube (D, t), rhs (b, h, t). Returns I (mm⁴), Z (mm³), A (mm²)
export function section({ shape = 'rect', b = 20, h = 40, d = 20, D = 40, t = 3 }) {
  if (shape === 'circle') { const I = Math.PI * d ** 4 / 64; return { I, Z: I / (d / 2), A: Math.PI * d * d / 4 }; }
  if (shape === 'tube') { const di = D - 2 * t, I = Math.PI * (D ** 4 - di ** 4) / 64; return { I, Z: I / (D / 2), A: Math.PI * (D * D - di * di) / 4 }; }
  if (shape === 'rhs') { const I = (b * h ** 3 - (b - 2 * t) * (h - 2 * t) ** 3) / 12; return { I, Z: I / (h / 2), A: b * h - (b - 2 * t) * (h - 2 * t) }; }
  const I = b * h ** 3 / 12; return { I, Z: I / (h / 2), A: b * h };
}
// beam formulas (Euler–Bernoulli, linear elastic, small deflection). L mm, P N, w N/mm, E GPa
export function beam({ support = 'simply supported', load = 'point at centre', L = 1000, P = 1000, w = 1, material = 'Steel S275', ...sec }) {
  const m = MATERIALS[material] || MATERIALS['Steel S275'], E = m.E * 1000, S = section(sec);
  let M, d;
  if (support === 'cantilever') { if (load === 'uniform') { M = w * L * L / 2; d = w * L ** 4 / (8 * E * S.I); } else { M = P * L; d = P * L ** 3 / (3 * E * S.I); } }
  else if (load === 'uniform') { M = w * L * L / 8; d = 5 * w * L ** 4 / (384 * E * S.I); }
  else { M = P * L / 4; d = P * L ** 3 / (48 * E * S.I); }
  const sigma = M / S.Z, sf = m.fy / sigma, mass = S.A * L * m.rho / 1e9;
  return { M: r(M / 1000, 2), deflection: r(d, 3), stress: r(sigma, 1), safety: r(sf, 2), spanRatio: r(L / Math.max(d, 1e-9), 0), mass: r(mass, 3), I: r(S.I, 0) };
}
// ISO 898-1 metric coarse: tensile stress area As (mm²), proof stress Sp (MPa) per class
export const BOLT_AS = { M3: 5.03, M4: 8.78, M5: 14.2, M6: 20.1, M8: 36.6, M10: 58.0, M12: 84.3, M14: 115, M16: 157, M20: 245, M24: 353, M30: 561 };
export const BOLT_CLASS = { '4.6': { Sp: 225, Rm: 400 }, '5.8': { Sp: 380, Rm: 500 }, '8.8': { Sp: 580, Rm: 800 }, '10.9': { Sp: 830, Rm: 1040 }, '12.9': { Sp: 970, Rm: 1220 } };
// preload 75 % of proof load; torque T = K · F · d (nut factor K ≈ 0.2 dry steel, 0.15 lubricated)
export function bolt({ size = 'M8', cls = '8.8', K = 0.2, load = 0 }) {
  const As = BOLT_AS[size] || 36.6, c = BOLT_CLASS[cls] || BOLT_CLASS['8.8'], d = +String(size).slice(1);
  const proof = As * c.Sp, F = 0.75 * proof;
  return { As, proofKN: r(proof / 1000, 2), preloadKN: r(F / 1000, 2), torqueNm: r(K * F * d / 1000, 1), breakKN: r(As * c.Rm / 1000, 1), utilisation: load ? r(load * 1000 / F * 100, 0) : 0 };
}
// rolling bearing basic rating life (ISO 281): L10 = (C / P)^p million revolutions, p = 3 ball, 10/3 roller
export function bearingLife({ C = 10, P = 1, rpm = 1500, kind = 'ball' }) {
  const p = kind === 'roller' ? 10 / 3 : 3, L10 = (C / Math.max(P, 1e-6)) ** p;
  return { L10mrev: r(L10, 1), hours: r(L10 * 1e6 / (60 * Math.max(rpm, 1e-6)), 0) };
}
export function motorDrive({ kw = 0.75, rpm = 1450, ratio = 1, eff = 95 }) {
  const T = kw * 1000 / (2 * Math.PI * rpm / 60);
  return { motorNm: r(T, 2), outRpm: r(rpm / ratio, 1), outNm: r(T * ratio * eff / 100, 2) };
}
export function expansion({ material = 'Aluminium 6061-T6', L = 1000, dT = 40 }) { const m = MATERIALS[material]; return { dL: r(m.alpha * 1e-6 * L * dT, 3) }; }
// ISO 286 fits for 0–120 mm: IT6 / IT7 (µm) and the shaft fundamental deviations for g, h, k, p
const FIT_R = [3, 6, 10, 18, 30, 50, 80, 120], IT6 = [6, 8, 9, 11, 13, 16, 19, 22], IT7 = [10, 12, 15, 18, 21, 25, 30, 35];
const DEV = { g6: [-2, -4, -5, -6, -7, -9, -10, -12], h6: [0, 0, 0, 0, 0, 0, 0, 0], k6: [0, 1, 1, 1, 2, 2, 2, 3], p6: [6, 12, 15, 18, 22, 26, 32, 37] };
export function fit({ size = 20, shaft = 'g6' }) {
  const i = FIT_R.findIndex((x) => size <= x); if (i < 0) return { error: 'Sizes up to 120 mm' };
  const H = [0, IT7[i]], dv = DEV[shaft][i], s = shaft === 'g6' || shaft === 'h6' ? [dv - IT6[i], dv] : [dv, dv + IT6[i]];
  const maxC = H[1] - s[0], minC = H[0] - s[1];
  return { hole: `+0 / +${H[1]} µm`, shaft: `${s[0] >= 0 ? '+' : ''}${s[0]} / ${s[1] >= 0 ? '+' : ''}${s[1]} µm`, maxClearance: maxC, minClearance: minC, kind: minC >= 0 ? 'clearance' : maxC <= 0 ? 'interference' : 'transition' };
}

// ================================================================== electrical (BS 7671 reference data)
// copper thermoplastic 70 °C: twin & earth (6242Y) reference method C current ratings (A) and voltage drop (mV/A/m)
export const TE_IZ_C = { 1: 16, 1.5: 20, 2.5: 27, 4: 37, 6: 47, 10: 64, 16: 85 };
export const TE_MVAM = { 1: 44, 1.5: 29, 2.5: 18, 4: 11, 6: 7.3, 10: 4.4, 16: 2.8 };
// multicore armoured (SWA) 70 °C, 3/4-core, method C: rating (A) and 3-phase voltage drop (mV/A/m)
export const SWA_IZ_C = { 1.5: 19.5, 2.5: 26, 4: 35, 6: 44, 10: 60, 16: 80, 25: 105, 35: 128, 50: 154, 70: 194, 95: 233 };
export const SWA_MVAM3 = { 1.5: 25, 2.5: 15, 4: 9.5, 6: 6.4, 10: 3.8, 16: 2.4, 25: 1.5, 35: 1.1, 50: 0.81, 70: 0.57, 95: 0.43 };
// maximum earth fault loop impedance Zs (Ω) for 0.4 s, Cmin 0.95 (BS 7671 Table 41.3)
export const ZS_MAX = {
  B: { 6: 7.28, 10: 4.37, 16: 2.73, 20: 2.19, 25: 1.75, 32: 1.37, 40: 1.09, 50: 0.87, 63: 0.69 },
  C: { 6: 3.64, 10: 2.19, 16: 1.37, 20: 1.09, 25: 0.87, 32: 0.68, 40: 0.55, 50: 0.44, 63: 0.35 },
  D: { 6: 1.82, 10: 1.09, 16: 0.68, 20: 0.55, 25: 0.44, 32: 0.34, 40: 0.27, 50: 0.22, 63: 0.17 },
};
const MCB = [6, 10, 16, 20, 25, 32, 40, 50, 63];
export function loadCurrent({ kw, volts = 230, pf = 1, phases = 1 }) { return phases === 3 ? kw * 1000 / (Math.sqrt(3) * volts * pf) : kw * 1000 / (volts * pf); }
// cable selection: Ib → In (next standard MCB) → smallest cable with Iz·Ca·Cg·Ci ≥ In and volt drop within limit
export function cableSize({ kw = 3, phases = 1, pf = 1, length = 20, kind = 'auto', limit = 5, Ca = 1, Cg = 1, Ci = 1, curve = 'B' }) {
  const V = phases === 3 ? 400 : 230, Ib = loadCurrent({ kw, volts: V, pf, phases });
  const In = MCB.find((x) => x >= Ib);
  const type = kind === 'auto' ? (phases === 3 ? 'SWA' : 'T&E') : kind;
  const IZ = type === 'SWA' ? SWA_IZ_C : TE_IZ_C, MV = type === 'SWA' ? (phases === 3 ? SWA_MVAM3 : Object.fromEntries(Object.entries(SWA_MVAM3).map(([k, v]) => [k, v * 2 / Math.sqrt(3)]))) : TE_MVAM;
  const k = Ca * Cg * Ci;
  if (!In) return { Ib: r(Ib, 1), error: 'Load above 63 A — needs an MCCB / fuse and a design by a qualified engineer' };
  for (const [s, iz] of Object.entries(IZ)) {
    const vd = MV[s] * Ib * length / 1000, pct = vd / V * 100;
    if (iz * k >= In && pct <= limit) return { Ib: r(Ib, 1), In, curve, cable: `${s} mm² ${type}`, mm2: +s, Iz: r(iz * k, 1), vdV: r(vd, 2), vdPct: r(pct, 2), zsMax: ZS_MAX[curve]?.[In] };
  }
  return { Ib: r(Ib, 1), In, error: 'No cable in the table meets both current and voltage drop — shorten the run, split the load or use a larger supply cable' };
}
export function voltDrop({ mm2 = 2.5, kind = 'T&E', amps = 16, length = 20, phases = 1 }) {
  const mv = kind === 'SWA' ? (phases === 3 ? SWA_MVAM3[mm2] : SWA_MVAM3[mm2] * 2 / Math.sqrt(3)) : TE_MVAM[mm2];
  if (!mv) return { error: 'Size not in table' };
  const V = phases === 3 ? 400 : 230, vd = mv * amps * length / 1000;
  return { mvam: r(mv, 2), vdV: r(vd, 2), vdPct: r(vd / V * 100, 2), atLoad: r(V - vd, 1) };
}
export function ohm({ V, I, R, P }) {
  V = +V || 0; I = +I || 0; R = +R || 0; P = +P || 0;
  if (V && I) return { V, I, R: r(V / I, 4), P: r(V * I, 3) };
  if (V && R) return { V, I: r(V / R, 4), R, P: r(V * V / R, 3) };
  if (I && R) return { V: r(I * R, 3), I, R, P: r(I * I * R, 3) };
  if (P && V) return { V, I: r(P / V, 4), R: r(V * V / P, 3), P };
  if (P && I) return { V: r(P / I, 3), I, R: r(P / (I * I), 4), P };
  return { error: 'Give any two of V, I, R, P' };
}
export function ledResistor({ supply = 5, vf = 2, ma = 20 }) {
  const R = (supply - vf) / (ma / 1000), E12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
  let best = null; for (let dec = 1; dec <= 1e5; dec *= 10) for (const e of E12) { const v = e * dec; if (v >= R && (!best || v < best)) best = v; }
  return { exact: r(R, 1), e12: best, watts: r((ma / 1000) ** 2 * best, 3), actualMa: r((supply - vf) / best * 1000, 1) };
}

// ================================================================== networking
const ip2n = (s) => s.split('.').reduce((a, o) => a * 256 + (+o & 255), 0);
const n2ip = (n) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');
export function subnet({ cidr = '192.168.1.0/24' }) {
  const m = String(cidr).trim().match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/); if (!m || +m[2] > 32) return { error: 'Write it like 192.168.10.0/24' };
  const p = +m[2], size = 2 ** (32 - p), net = Math.floor(ip2n(m[1]) / size) * size;
  const hosts = p >= 31 ? (p === 31 ? 2 : 1) : size - 2;
  return { network: n2ip(net), mask: n2ip(2 ** 32 - size), broadcast: n2ip(net + size - 1), first: n2ip(p >= 31 ? net : net + 1), last: n2ip(p >= 31 ? net + size - 1 : net + size - 2), hosts };
}
// split a block into the smallest subnets that hold each requested number of hosts (VLSM, largest first)
export function vlsm({ cidr = '10.0.0.0/22', needs = [] }) {
  const base = subnet({ cidr }); if (base.error) return base;
  const m = cidr.match(/\/(\d+)$/), end = ip2n(base.network) + 2 ** (32 - +m[1]);
  let at = ip2n(base.network); const out = [];
  for (const nd of [...needs].map((x, i) => ({ ...x, i })).sort((a, b) => b.hosts - a.hosts)) {
    let p = 30; while (p > 0 && 2 ** (32 - p) - 2 < nd.hosts) p--;
    const sz = 2 ** (32 - p); at = Math.ceil(at / sz) * sz;
    if (at + sz > end) { out.push({ ...nd, error: 'does not fit' }); continue; }
    out.push({ ...nd, cidr: `${n2ip(at)}/${p}`, ...subnet({ cidr: `${n2ip(at)}/${p}` }) }); at += sz;
  }
  return { subnets: out.sort((a, b) => a.i - b.i) };
}
export const POE = { '802.3af (PoE)': { pse: 15.4, pd: 12.95 }, '802.3at (PoE+)': { pse: 30, pd: 25.5 }, '802.3bt Type 3': { pse: 60, pd: 51 }, '802.3bt Type 4': { pse: 90, pd: 71.3 } };
export function poeBudget({ budget = 120, devices = [] }) {
  const used = devices.reduce((s, d) => s + (+d.w || 0) * (+d.qty || 1), 0);
  return { used: r(used, 1), spare: r(budget - used, 1), ok: used <= budget };
}
// rack heat: 1 W = 3.412 BTU/h; air needed to carry it at ΔT: V = P / (ρ · cp · ΔT), ρ = 1.2 kg/m³, cp = 1005 J/kg·K
export function rackHeat({ watts = 1000, dT = 10 }) {
  const m3s = watts / (1.2 * 1005 * Math.max(dT, 0.1));
  return { btuh: r(watts * 3.412, 0), m3h: r(m3s * 3600, 0), cfm: r(m3s * 2118.88, 0) };
}
export function upsRuntime({ wh = 600, load = 200, eff = 90, dod = 90 }) { return { minutes: r(wh * dod / 100 * eff / 100 / Math.max(load, 1) * 60, 0) }; }

// ================================================================== registry for the UI
// inputs: {k, l, u, def, t:'num'|'sel'|'text'|'list', o?}; out: [[key, label, unit]]
const num = (k, l, def, u = '') => ({ k, l, def, u, t: 'num' });
const sel = (k, l, def, o, u = '') => ({ k, l, def, u, t: 'sel', o });
export const CALCULATORS = [
  // build & plan
  { id: 'tiles', area: 'plan', group: 'Floors & walls', title: 'Tiles, grout and adhesive', fn: tiles, inputs: [num('area', 'Area', 6, 'm²'), num('tileW', 'Tile width', 300, 'mm'), num('tileH', 'Tile length', 600, 'mm'), num('joint', 'Joint width', 3, 'mm'), num('depth', 'Tile thickness', 8, 'mm'), num('waste', 'Waste allowance', 10, '%'), num('perBox', 'Tiles per box', 6), num('adhesive', 'Adhesive rate', 4, 'kg/m²')], out: [['tiles', 'Tiles'], ['boxes', 'Boxes'], ['groutKg', 'Grout', 'kg'], ['adhesiveKg', 'Adhesive', 'kg']], method: 'Tiles = area ÷ (tile + joint) area × (1 + waste). Grout kg = (L + W) ÷ (L × W) × depth × joint × 1.6 × area. Adhesive is the rate on your product bag (typically 3–5 kg/m²).' },
  { id: 'paint', area: 'plan', group: 'Floors & walls', title: 'Paint', fn: paint, inputs: [num('perimeter', 'Wall length (all walls)', 14, 'm'), num('height', 'Wall height', 2.4, 'm'), num('openings', 'Doors & windows', 3.5, 'm²'), num('coats', 'Coats', 2), num('coverage', 'Coverage (on the tin)', 12, 'm²/L')], out: [['area', 'Paintable area', 'm²'], ['litres', 'Paint needed', 'L'], ['bought', 'To buy', 'L'], ['tins', 'Tins']], method: 'Area = wall length × height − openings. Litres = area × coats ÷ coverage. The tin mix is the smallest volume (fewest tins on a tie) from 10 / 5 / 2.5 / 1 L tins.' },
  { id: 'flooring', area: 'plan', group: 'Floors & walls', title: 'Laminate / wood flooring', fn: flooring, inputs: [num('area', 'Floor area', 12, 'm²'), num('packM2', 'Pack covers', 2.2, 'm²'), num('waste', 'Waste', 8, '%'), num('underlayRoll', 'Underlay roll covers', 10, 'm²')], out: [['needM2', 'Floor to buy', 'm²'], ['packs', 'Packs'], ['underlayRolls', 'Underlay rolls']], method: 'Area × (1 + waste) ÷ pack coverage, rounded up. 5–10 % waste for straight lay, 10–15 % for diagonal.' },
  { id: 'boards', area: 'plan', group: 'Walls & ceilings', title: 'Plasterboard', fn: boards, inputs: [num('area', 'Wall / ceiling area', 20, 'm²'), num('sheetW', 'Sheet width', 1200, 'mm'), num('sheetH', 'Sheet length', 2400, 'mm'), num('waste', 'Waste', 10, '%'), num('screwsPerSheet', 'Screws per sheet', 28)], out: [['sheets', 'Sheets'], ['screws', 'Screws'], ['jointTapeM', 'Joint tape (approx.)', 'm']], method: 'Sheets = area × (1 + waste) ÷ sheet area. Screws at about 300 mm centres on studs at 600 mm.' },
  { id: 'studs', area: 'plan', group: 'Walls & ceilings', title: 'Stud wall timber', fn: studWall, inputs: [num('length', 'Wall length', 3600, 'mm'), num('height', 'Floor to ceiling', 2400, 'mm'), num('centres', 'Stud centres', 600, 'mm')], out: [['studs', 'Studs'], ['studLength', 'Stud length', 'mm'], ['plateLength', 'Head + sole plate', 'mm'], ['noggins', 'Noggins (one row)']], method: 'Studs at the chosen centres plus one at each end; stud length = height − two 47 mm plates.' },
  { id: 'concrete', area: 'plan', group: 'Groundwork', title: 'Concrete slab / footing', fn: concrete, inputs: [num('length', 'Length', 3, 'm'), num('width', 'Width', 2, 'm'), num('depth', 'Depth', 0.1, 'm'), num('waste', 'Waste', 5, '%'), num('bagYield', 'One bag of premix makes', 0.011, 'm³')], out: [['m3', 'Volume', 'm³'], ['bags', 'Premix bags'], ['tonnes', 'Weight', 't']], method: 'Volume × (1 + waste); 2.4 t/m³. Bag yield is on the bag (about 0.011 m³ for 25 kg).' },
  { id: 'cutting', area: 'plan', group: 'Workshop', title: 'Cutting list (lengths from stock)', fn: (v) => cuttingList({ ...v, pieces: parseList(v.pieces) }), inputs: [num('stock', 'Stock length', 2400, 'mm'), num('kerf', 'Saw kerf', 3, 'mm'), { k: 'pieces', l: 'Pieces (length × qty per line)', def: '900 x 4\n600 x 6\n450 x 2', t: 'list' }], out: [['count', 'Stock lengths'], ['yield', 'Material used', '%'], ['bars', 'Cuts per length'], ['tooLong', 'Longer than stock']], method: 'First-fit decreasing: longest pieces first, each into the first length with room (plus kerf). Near-optimal for typical lists.' },
  { id: 'budget', area: 'plan', group: 'Costs', title: 'Project budget', fn: (v) => budget({ vat: v.vat, lines: parseBudget(v.lines) }), inputs: [num('vat', 'VAT', 20, '%'), { k: 'lines', l: 'Lines (item, qty, unit price)', def: 'Tiles, 12, 18.50\nAdhesive 20 kg, 2, 24\nGrout 5 kg, 1, 12', t: 'list' }], out: [['net', 'Net', '£'], ['vat', 'VAT', '£'], ['gross', 'Total', '£']], method: 'Σ qty × price, plus VAT.' },
  // engineering lab — mechanical
  { id: 'beam', area: 'lab', group: 'Mechanical', title: 'Beam bending and deflection', fn: beam, inputs: [sel('support', 'Support', 'simply supported', ['simply supported', 'cantilever']), sel('load', 'Load', 'point at centre', ['point at centre', 'uniform']), num('L', 'Span', 1000, 'mm'), num('P', 'Point load', 1000, 'N'), num('w', 'Uniform load', 1, 'N/mm'), sel('material', 'Material', 'Steel S275', Object.keys(MATERIALS)), sel('shape', 'Section', 'rect', ['rect', 'circle', 'tube', 'rhs']), num('b', 'Width b', 20, 'mm'), num('h', 'Height h', 40, 'mm'), num('d', 'Diameter d', 20, 'mm'), num('D', 'Outer Ø D', 40, 'mm'), num('t', 'Wall t', 3, 'mm')], out: [['M', 'Max bending moment', 'N·m'], ['stress', 'Max bending stress', 'MPa'], ['safety', 'Factor vs yield'], ['deflection', 'Max deflection', 'mm'], ['spanRatio', 'Span / deflection'], ['mass', 'Beam mass', 'kg']], method: 'Euler–Bernoulli: simply supported centre load δ = PL³/48EI, M = PL/4; UDL δ = 5wL⁴/384EI, M = wL²/8; cantilever end load δ = PL³/3EI; σ = M/Z. Linear elastic, no buckling, no self-weight, typical material values.' },
  { id: 'bolt', area: 'lab', group: 'Mechanical', title: 'Bolt preload and torque', fn: bolt, inputs: [sel('size', 'Size', 'M8', Object.keys(BOLT_AS)), sel('cls', 'Property class', '8.8', Object.keys(BOLT_CLASS)), num('K', 'Nut factor K', 0.2), num('load', 'External load (optional)', 0, 'kN')], out: [['As', 'Stress area', 'mm²'], ['proofKN', 'Proof load', 'kN'], ['preloadKN', 'Preload (75 % proof)', 'kN'], ['torqueNm', 'Tightening torque', 'N·m'], ['breakKN', 'Minimum breaking load', 'kN'], ['utilisation', 'Load / preload', '%']], method: 'ISO 898-1 stress areas and proof stresses. Preload 0.75 × proof load; torque T = K·F·d (K ≈ 0.2 dry, 0.15 lubricated). Use the fastener maker\'s torque table where given.' },
  { id: 'bearing', area: 'lab', group: 'Mechanical', title: 'Bearing life (L10)', fn: bearingLife, inputs: [num('C', 'Dynamic load rating C', 10, 'kN'), num('P', 'Equivalent load P', 1, 'kN'), num('rpm', 'Speed', 1500, 'rpm'), sel('kind', 'Type', 'ball', ['ball', 'roller'])], out: [['L10mrev', 'L10 life', 'million rev'], ['hours', 'L10 life', 'h']], method: 'ISO 281 basic rating life L10 = (C/P)^p, p = 3 for ball and 10/3 for roller bearings (90 % reliability, no life-modification factors).' },
  { id: 'fit', area: 'lab', group: 'Mechanical', title: 'Hole / shaft fit (ISO 286)', fn: fit, inputs: [num('size', 'Nominal size', 20, 'mm'), sel('shaft', 'Shaft (hole H7)', 'g6', ['g6', 'h6', 'k6', 'p6'])], out: [['hole', 'Hole H7'], ['shaft', 'Shaft'], ['maxClearance', 'Max clearance', 'µm'], ['minClearance', 'Min clearance', 'µm'], ['kind', 'Fit']], method: 'ISO 286-2 IT6 / IT7 tolerances and shaft fundamental deviations for 0–120 mm. Negative clearance = interference. For 3D prints add 0.1–0.3 mm to holes.' },
  { id: 'drive', area: 'lab', group: 'Mechanical', title: 'Motor torque and gearing', fn: motorDrive, inputs: [num('kw', 'Motor power', 0.75, 'kW'), num('rpm', 'Motor speed', 1450, 'rpm'), num('ratio', 'Gear ratio', 10, ':1'), num('eff', 'Gearbox efficiency', 95, '%')], out: [['motorNm', 'Motor torque', 'N·m'], ['outRpm', 'Output speed', 'rpm'], ['outNm', 'Output torque', 'N·m']], method: 'T = P / ω; output torque × ratio × efficiency.' },
  { id: 'expansion', area: 'lab', group: 'Mechanical', title: 'Thermal expansion', fn: expansion, inputs: [sel('material', 'Material', 'Aluminium 6061-T6', Object.keys(MATERIALS)), num('L', 'Length', 1000, 'mm'), num('dT', 'Temperature change', 40, 'K')], out: [['dL', 'Change in length', 'mm']], method: 'ΔL = α · L · ΔT with typical expansion coefficients.' },
  // electrical
  { id: 'cable', area: 'lab', group: 'Electrical', title: 'Cable size for a circuit', fn: cableSize, inputs: [num('kw', 'Load', 3, 'kW'), sel('phases', 'Phases (1 = 230 V, 3 = 400 V)', 1, [1, 3]), num('pf', 'Power factor', 1), num('length', 'Cable length', 20, 'm'), sel('kind', 'Cable', 'auto', ['auto', 'T&E', 'SWA']), sel('curve', 'MCB curve', 'B', ['B', 'C', 'D']), num('limit', 'Volt drop limit', 5, '%'), num('Ca', 'Ambient factor Ca', 1), num('Cg', 'Grouping factor Cg', 1), num('Ci', 'Insulation factor Ci', 1)], out: [['Ib', 'Design current Ib', 'A'], ['In', 'Breaker In', 'A'], ['cable', 'Cable'], ['Iz', 'Derated Iz', 'A'], ['vdV', 'Volt drop', 'V'], ['vdPct', 'Volt drop', '%'], ['zsMax', 'Max Zs (Table 41.3)', 'Ω']], method: 'Ib from P ÷ (V·pf) or P ÷ (√3·V·pf); next standard MCB ≥ Ib; smallest cable with Iz × Ca × Cg × Ci ≥ In (reference method C, clipped direct, 70 °C thermoplastic copper) whose tabulated mV/A/m × Ib × L keeps within the limit (3 % lighting, 5 % other). Data from BS 7671 Appendix 4 tables — check the installation method and the current edition.' },
  { id: 'vdrop', area: 'lab', group: 'Electrical', title: 'Voltage drop', fn: voltDrop, inputs: [sel('mm2', 'Cable size', 2.5, [1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95], 'mm²'), sel('kind', 'Cable', 'T&E', ['T&E', 'SWA']), sel('phases', 'Phases (1 = 230 V, 3 = 400 V)', 1, [1, 3]), num('amps', 'Current', 16, 'A'), num('length', 'Length', 20, 'm')], out: [['mvam', 'Tabulated', 'mV/A/m'], ['vdV', 'Volt drop', 'V'], ['vdPct', 'Volt drop', '%'], ['atLoad', 'Voltage at load', 'V']], method: 'Vd = mV/A/m × I × L ÷ 1000 (BS 7671 Appendix 4, 70 °C copper).' },
  { id: 'ohm', area: 'lab', group: 'Electronics', title: "Ohm's law and power", fn: ohm, inputs: [num('V', 'Voltage', 12, 'V'), num('I', 'Current', 0, 'A'), num('R', 'Resistance', 100, 'Ω'), num('P', 'Power', 0, 'W')], out: [['V', 'V', 'V'], ['I', 'I', 'A'], ['R', 'R', 'Ω'], ['P', 'P', 'W']], method: 'V = I·R, P = V·I. Fill in any two, leave the others at 0.' },
  { id: 'led', area: 'lab', group: 'Electronics', title: 'LED series resistor', fn: ledResistor, inputs: [num('supply', 'Supply', 5, 'V'), num('vf', 'LED forward voltage', 2, 'V'), num('ma', 'LED current', 20, 'mA')], out: [['exact', 'Exact', 'Ω'], ['e12', 'Next E12 value', 'Ω'], ['actualMa', 'Current with it', 'mA'], ['watts', 'Resistor power', 'W']], method: 'R = (Vs − Vf) ÷ I, rounded up to the E12 series so the LED current never exceeds the target.' },
  // networking / IT
  { id: 'subnet', area: 'lab', group: 'Networking', title: 'Subnet calculator', fn: subnet, inputs: [{ k: 'cidr', l: 'Network (CIDR)', def: '192.168.10.0/24', t: 'text' }], out: [['network', 'Network'], ['mask', 'Mask'], ['first', 'First host'], ['last', 'Last host'], ['broadcast', 'Broadcast'], ['hosts', 'Usable hosts']], method: 'Standard IPv4 CIDR arithmetic.' },
  { id: 'vlsm', area: 'lab', group: 'Networking', title: 'VLAN address plan (VLSM)', fn: (v) => vlsm({ cidr: v.cidr, needs: parseNeeds(v.needs) }), inputs: [{ k: 'cidr', l: 'Address block', def: '10.10.0.0/22', t: 'text' }, { k: 'needs', l: 'VLANs (name, hosts per line)', def: 'Staff, 200\nGuests, 100\nCameras, 30\nManagement, 10', t: 'list' }], out: [['subnets', 'Subnets']], method: 'Largest requirement first, each in the smallest power-of-two block that holds it (hosts + network + broadcast).' },
  { id: 'poe', area: 'lab', group: 'Networking', title: 'PoE budget', fn: (v) => poeBudget({ budget: v.budget, devices: parseNeeds(v.devices).map((d) => ({ w: d.hosts, qty: d.qty })) }), inputs: [num('budget', 'Switch PoE budget', 120, 'W'), { k: 'devices', l: 'Devices (name, watts, qty)', def: 'Camera, 7, 4\nAccess point, 13, 2\nPhone, 4, 6', t: 'list' }], out: [['used', 'Drawn', 'W'], ['spare', 'Spare', 'W'], ['ok', 'Within budget']], method: 'Σ device class power. Per-port limits: 802.3af 15.4 W, at 30 W, bt 60 / 90 W at the switch.' },
  { id: 'rackheat', area: 'lab', group: 'IT infrastructure', title: 'Rack heat and airflow', fn: rackHeat, inputs: [num('watts', 'IT load', 1500, 'W'), num('dT', 'Allowed air temperature rise', 10, 'K')], out: [['btuh', 'Heat', 'BTU/h'], ['m3h', 'Airflow needed', 'm³/h'], ['cfm', 'Airflow needed', 'CFM']], method: 'All electrical power ends up as heat: 1 W = 3.412 BTU/h. Airflow = P ÷ (ρ·cp·ΔT) with ρ = 1.2 kg/m³, cp = 1005 J/kg·K.' },
  { id: 'ups', area: 'lab', group: 'IT infrastructure', title: 'UPS runtime (estimate)', fn: upsRuntime, inputs: [num('wh', 'Battery energy', 600, 'Wh'), num('load', 'Load', 200, 'W'), num('eff', 'Inverter efficiency', 90, '%'), num('dod', 'Usable depth of discharge', 90, '%')], out: [['minutes', 'Runtime', 'min']], method: 'Wh × DoD × efficiency ÷ load. Lead-acid runtimes fall faster at high load (Peukert) — use the maker\'s runtime chart for real sizing.' },
];
export function parseList(s) { return String(s || '').split(/\n/).map((l) => l.match(/([\d.]+)\s*[x×*,]\s*(\d+)/i)).filter(Boolean).map((m) => ({ len: +m[1], qty: +m[2] })); }
export function parseBudget(s) { return String(s || '').split(/\n/).map((l) => l.split(',').map((x) => x.trim())).filter((a) => a.length >= 3).map(([item, qty, price]) => ({ item, qty: +qty, price: +price })); }
export function parseNeeds(s) { return String(s || '').split(/\n/).map((l) => l.split(',').map((x) => x.trim())).filter((a) => a.length >= 2 && a[0]).map(([name, h, q]) => ({ name, hosts: +h || 0, qty: +q || 1 })); }
export function runCalc(id, values) {
  const c = CALCULATORS.find((x) => x.id === id); if (!c) return { error: 'unknown calculator' };
  const v = {}; for (const i of c.inputs) { const x = values?.[i.k] ?? i.def; v[i.k] = i.t === 'num' || (i.t === 'sel' && typeof i.def === 'number') ? +x : x; }
  try { return c.fn(v); } catch (e) { return { error: e.message }; }
}
