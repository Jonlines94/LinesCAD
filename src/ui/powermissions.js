// Panel Academy: guided missions for the Power tab — from a first lighting circuit to a full pump-station
// panel, with fault finding on the way. Pure module (no DOM): the UI (powerui.js) feeds it operations,
// test readings, checks and simulator events; the tests drive the same API through solverApi().
// Every mission: { id, title, kind: 'lesson'|'fix', level 1..5, xp, min, brief, intro, terms,
//   goals: [{ text, why, how: [], check(C), event?, optional? }], learn, actions?: [{ id, label, run(doc, sim), show?(C) }],
//   setup() → doc, solve(R) }
// Behaviour is simulated and every figure is an estimate — these are training exercises, not design tools.
import { PowerSim, powerIssues, operatePart, instrument, pvParams } from './powersim.js';
import { PTYPES, WIRE_IZ, sizeOf } from './powerparts.js';
import { moreMissions } from './powermissions2.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const BRK = ['mcb', 'rcbo', 'rcd', 'mccb', 'mpcb', 'isolator', 'fuse', 'tb'];
const iz = (mm) => WIRE_IZ[mm] || 0;

// ------------------------------------------------------------------ building a mission's panel
function builder() {
  const parts = [], wires = []; let n = 0;
  const P = (type, name, x, y, props = {}) => { const p = { id: `m${n++}`, type, name, x, y, ...clone(PTYPES[type].def), ...props }; parts.push(p); return p; };
  const colOf = (t) => (/^PE|PE'?$/.test(t) ? 'gy' : /^N'?$|^N\d|EPS N/.test(t) ? 'blue' : /−|^-$/.test(t) ? 'black' : /\+/.test(t) ? 'red' : 'brown');
  const W = (a, ta, b, tb, size = 2.5, col) => { const w = { id: `mw${n++}`, a: { p: a.id, t: ta }, b: { p: b.id, t: tb }, size, col: col || colOf(ta) }; wires.push(w); return w; };
  // DIN devices side by side from x0 on a rail at y
  const row = (y, x0, list) => { let x = x0; return list.map(([type, name, props = {}, gap = 0]) => { const tmp = { type, ...clone(PTYPES[type].def), ...props }; const w = sizeOf(tmp).w; x += gap; const p = P(type, name, x + w / 2, y, props); x += w; return p; }); };
  // steel cabinet dressed like a real panel blank (ducts + rails); returns the rail heights
  const cab = (name, x, y, w, h, extra = {}) => {
    P('encl', name, x, y, { kind: 'wall cabinet (steel)', ew: w, eh: h, ed: 250, ...extra });
    const fr = 22, x0 = x - w / 2 + fr + 6, x1 = x + w / 2 - fr - 6, y0 = y - h / 2 + fr + 6, y1 = y + h / 2 - fr - 6;
    const vd = w >= 500 ? 40 : 0, rl = x1 - x0 - 2 * vd - 12, rows = Math.max(1, Math.floor((y1 - y0 - 40) / 170)), st = (y1 - y0 - 40) / rows;
    for (let i = 0; i <= rows; i++) P('duct', `${name}D${i + 1}`, (x0 + x1) / 2, y0 + 20 + i * st, { dir: 'horizontal', len: Math.round(x1 - x0), size: 40 });
    const rails = [];
    for (let i = 0; i < rows; i++) { const ry = y0 + 20 + (i + 0.5) * st; rails.push(ry); P('rail', `${name}R${i + 1}`, (x0 + x1) / 2, ry, { len: Math.round(rl) }); }
    if (vd) [x0 + vd / 2, x1 - vd / 2].forEach((vx, i) => P('duct', `${name}V${i + 1}`, vx, (y0 + y1) / 2, { dir: 'vertical', len: Math.round(y1 - y0 - 80), size: vd }));
    return { rails, x0: x0 + vd + 6, x1: x1 - vd - 6, bottom: y + h / 2 };
  };
  // consumer unit / small board: one rail
  const cu = (name, x, y, w = 360, h = 220) => { P('encl', name, x, y, { kind: 'consumer unit', ew: w, eh: h, ed: 110, ip: 'IP40' }); P('rail', `${name}R1`, x, y, { len: w - 40 }); return { rail: y, x0: x - w / 2 + 24 }; };
  const doc = (env = {}) => ({ parts, wires, env: { time: 12, temp: 20, sun: 'auto', clock: 1, ...env } });
  return { parts, wires, P, W, row, cab, cu, doc };
}

// the DOL starter used by several missions (same layout as the example panel)
function dolPanel(b, o = {}) {
  const { P, W } = b;
  const c = b.cab('ENC1', 0, 0, 600, 600);
  const sup = P('supply', 'SUP', -480, -250, o.sup || {});
  const [q0, q1, f1] = b.row(c.rails[0], -236, [['isolator', 'Q0', { poles: 4, In: 63 }], ['mpcb', 'Q1', { range: '4-6.3', ie: 5 }, 4], ['mcb', 'F1', { curve: 'C', In: 2, poles: 1 }, 4]]);
  const k1 = P('contactor', 'K1', 40, c.rails[0], { amps: 9, coil: '230 V AC' });
  const f2 = P('olr', 'F2', 40, c.rails[0] + 60, { range: '4-6', ie: 4.6, ...(o.olr || {}) });
  const x1 = P('tstrip', 'X1', 140, c.rails[1], { ways: 6 });
  const m = P('motor3', 'M1', 540, 240, { kw: 2.2, ...(o.motor || {}) });
  const s1 = P('pb', 'S1', -120, 420, { col: 'green', contact: 'NO', text: 'START' }), s0 = P('pb', 'S0', -60, 420, { col: 'red', contact: 'NC', text: 'STOP' });
  const ph = o.swapIn ? { L1: '1', L2: '5', L3: '3', N: 'N' } : { L1: '1', L2: '3', L3: '5', N: 'N' };
  for (const [a, t] of Object.entries(ph)) W(sup, a, q0, t, 6, a === 'N' ? 'blue' : { L1: 'brown', L2: 'black', L3: 'grey' }[a]);
  W(q0, '2', q1, '1', 2.5, 'brown'); W(q0, '4', q1, '3', 2.5, 'black'); W(q0, '6', q1, '5', 2.5, 'grey');
  W(q1, '2', k1, '1', 2.5, 'brown'); W(q1, '4', k1, '3', 2.5, 'black'); if (!o.missingL3) W(q1, '6', k1, '5', 2.5, 'grey');
  W(f2, '2', x1, '1', 2.5, 'brown'); W(f2, '4', x1, '2', 2.5, 'black'); W(f2, '6', x1, '3', 2.5, 'grey'); W(sup, 'PE', x1, '4', 6, 'gy');
  W(x1, "1'", m, 'U1', 2.5, 'brown'); W(x1, "2'", m, 'V1', 2.5, 'black'); W(x1, "3'", m, 'W1', 2.5, 'grey'); W(x1, "4'", m, 'PE', 2.5, 'gy');
  W(q0, '2', f1, '1', 1, 'red');
  if (o.control !== 'none') {
    if (o.estop) { const es = P('estop', 'ES1', -200, 420); W(f1, '2', es, '11', 1, 'red'); W(es, '12', f2, '95', 1, 'red'); }
    else W(f1, '2', f2, '95', 1, 'red');
    W(f2, o.wrong96 ? '98' : '96', s0, '11', 1, 'red'); W(s0, '12', s1, '13', 1, 'red'); W(s1, '14', k1, 'A1', 1, 'red'); W(s0, '12', k1, '13', 1, 'red'); W(k1, '14', k1, 'A1', 1, 'red');
    W(k1, 'A2', q0, "N'", 1, 'blue');
  } else if (o.estop) P('estop', 'ES1', -200, 420);
  return { c, sup, q0, q1, f1, k1, f2, x1, m, s1, s0 };
}

// ------------------------------------------------------------------ the mission run (state + evaluation)
const LOG_MAX = 600;
export class MissionRun {
  constructor(m, doc) {
    this.m = m; this.doc = doc; this.log = []; this.seq = 0; this.cache = new Map();
    doc.mission ||= { id: m.id, done: [], hints: 0, complete: false, flags: {} };
    doc.mission.flags ||= {};
  }
  get state() { return this.doc.mission; }
  record(e) {
    // a live voltmeter re-reads every frame: keep one entry per reading that changes
    const last = this.log[this.log.length - 1];
    if (e.type === 'test' && last?.type === 'test' && last.r.inst === e.r.inst && last.keys.join() === e.keys.join() && JSON.stringify(roundR(last.r)) === JSON.stringify(roundR(e.r))) return;
    this.log.push({ ...e, i: this.seq++ });
    if (this.log.length > LOG_MAX) this.log.splice(0, this.log.length - LOG_MAX);
  }
  opEvent(p, op, down = true) { this.record({ type: 'op', name: p.name, ptype: p.type, op, down, on: p.on, at: p.at, lock: !!p.lock, isDown: !!p.down }); }
  testEvent(r, keys) {
    const names = keys.map((k) => { const [pid, t] = String(k).split('|'); const p = this.doc.parts.find((x) => x.id === pid); return p ? `${p.name}|${t}` : (this.doc.wires.some((w) => w.id === k) ? `wire:${k}` : '?'); });
    this.record({ type: 'test', r: { ...r }, keys: names });
  }
  action(id, sim) {
    const a = (this.m.actions || []).find((x) => x.id === id); if (!a) return;
    a.run(this.doc, sim); this.record({ type: 'action', id });
    if (sim) { sim.step(0.001); sim.run(0.3); }
  }
  // a stable key for the design: volatile values (tank level, fuel) and the clock don't count
  docKey() {
    return JSON.stringify([this.doc.parts.map((p) => { const { level, fuel, ...r } = p; return r; }), this.doc.wires.map((w) => [w.a, w.b, w.size, w.col])]);
  }
  // functional check on a copy of the design with a fresh simulator (cached until the design changes)
  trial(id, fn, env) {
    const key = `${id}|${this._key}`;
    if (this.cache.has(key)) return this.cache.get(key);
    let ok = false;
    try { const d = clone({ parts: this.doc.parts, wires: this.doc.wires }); d.env = { time: 12, temp: 20, sun: 'auto', clock: 1, ...(env || {}) }; ok = !!fn(trialApi(d)); } catch (e) { ok = false; if (typeof process !== 'undefined' && process.env?.MIS_DEBUG) console.warn('trial', id, e); }
    if (this.cache.size > 400) this.cache.clear();
    this.cache.set(key, ok);
    return ok;
  }
  evaluate(sim) {
    const m = this.m, st = this.state; this._key = this.docKey();
    const C = ctx(this, sim);
    const done = new Set(st.done);
    const goals = m.goals.map((g, i) => {
      let ok = done.has(i);
      if (!ok) { this._g = i; try { ok = !!g.check(C); } catch (e) { ok = false; if (typeof process !== 'undefined' && process.env?.MIS_DEBUG) console.warn('check', m.id, i, e); } if (ok && g.event) done.add(i); }
      return { ...g, ok, how: g.how || [] };
    });
    st.done = [...done];
    const complete = st.complete || goals.every((g) => g.ok || g.optional);
    const newly = complete && !st.complete;
    if (newly) st.complete = true;
    return { m, goals, complete, newly, C };
  }
}
const roundR = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * (Math.abs(v) < 10 ? 10 : 1)) : v]));

function ctx(run, sim) {
  const doc = run.doc, parts = doc.parts;
  const byName = new Map(parts.map((p) => [p.name, p]));
  const P = (n) => (typeof n === 'string' ? byName.get(n) : n);
  let iss = null;
  const C = {
    doc, sim, run, log: run.log, flags: run.state.flags,
    P, of: (t) => parts.filter((p) => p.type === t),
    S: (n) => { const p = P(n); return p ? sim.state(p.id) : {}; },
    k: (n, t) => `${P(n)?.id}|${t}`,
    net: (n, t) => (P(n) ? sim.B?.net.get(`${P(n).id}|${t}`) : undefined),
    same: (a, ta, b, tb) => { const x = C.net(a, ta), y = C.net(b, tb); return x !== undefined && x === y; },
    V: (a, ta, b, tb) => sim.measure(C.k(a, ta), C.k(b, tb)).ac,
    live: (n, t) => !!P(n) && sim.live(C.k(n, t)),
    wiresAt: (n, t) => { const p = P(n); return p ? doc.wires.filter((w) => (w.a.p === p.id && w.a.t === t) || (w.b.p === p.id && w.b.t === t)) : []; },
    issues: () => (iss ||= powerIssues(doc, sim)),
    errs: () => C.issues().filter((i) => i.lvl === 'err'),
    colourOk: () => !C.issues().some((i) => /green \/ yellow|neutral should be blue/.test(i.msg)),
    ev: (type, pred) => run.log.some((e) => e.type === type && (!pred || pred(e))),
    evs: (type, pred) => run.log.filter((e) => e.type === type && (!pred || pred(e))),
    tests: (inst, pred) => run.log.filter((e) => e.type === 'test' && e.r.inst === inst && !e.r.warn && (!pred || pred(e.r, e))),
    tested: (inst, pred) => C.tests(inst, pred).length > 0,
    on: (e, name) => e.keys.some((k) => k.startsWith(`${name}|`)),
    ops: (name, pred) => run.log.filter((e) => e.type === 'op' && e.name === name && (!pred || pred(e))),
    acted: (id) => run.log.some((e) => e.type === 'action' && e.id === id),
    // remembers that something was seen once (kept in the document)
    ever: (key, cond) => { if (C.flags[key]) return true; if (cond) { C.flags[key] = true; return true; } return false; },
    trial: (fn, env, tag = '') => run.trial(`${run.m.id}:${run._g}:${tag}`, fn, env),
    lit: (n) => (C.S(n).lit || 0) > 0.5,
  };
  return C;
}

// the API checks get inside a trial: a copy of the design with its own simulator
function trialApi(d) {
  const S = new PowerSim(d); S.step(0.001);
  const P = (n) => d.parts.find((p) => p.name === n);
  const T = {
    S, doc: d, P, of: (t) => d.parts.filter((p) => p.type === t),
    st: (n) => (P(n) ? S.state(P(n).id) : {}),
    set: (n, props) => { const p = P(n); if (p) Object.assign(p, props); return T; },
    run: (sec) => { S.run(sec, 4000); return T; },
    down: (n) => { const p = P(n); if (p) S.press(p.id, true); return T; },
    up: (n) => { const p = P(n); if (p) S.press(p.id, false); return T; },
    press: (n, sec = 0.4) => { T.down(n).run(sec).up(n).run(0.3); return T; },
    k: (n, t) => `${P(n)?.id}|${t}`,
    V: (a, ta, b, tb) => S.measure(T.k(a, ta), T.k(b, tb)).ac,
    Vd: (a, ta, b, tb) => S.measure(T.k(a, ta), T.k(b, tb)).dc,
    live: (n, t) => S.live(T.k(n, t)),
    lit: (n) => (T.st(n).lit || 0) > 0.5,
    en: (n) => !!T.st(n).en && !T.st(n).blocked,
    rpm: (n) => T.st(n).rpm || 0,
    // every protective device and switch-disconnector closed, supplies on
    allOn: () => { for (const p of d.parts) { if (BRK.includes(p.type) && !p.lock) p.on = true; if (p.type === 'supply') p.on = true; } return T; },
    // every operator set to run: selectors to AUTO / ON, drives' RUN keys pressed, generators started
    startAll: () => { for (const p of d.parts) { if (p.type === 'selector') p.at = +p.pos === 3 ? 2 : 1; if (p.type === 'vfd') p.kp = 1; if (p.type === 'generator') S.state(p.id).manual = true; } return T; },
    time: (h) => { d.env.time = h; return T; },
  };
  return T;
}

// what the tests (and a future "show me" button) use to play a mission like a user would
export function solverApi(run, sim) {
  const doc = run.doc; let n = 0;
  const P = (name) => { const p = doc.parts.find((x) => x.name === name); if (!p) throw new Error(`no part ${name}`); return p; };
  const R = {
    sim, doc, P,
    W: (a, ta, b, tb, size = 2.5, col = 'brown') => { doc.wires.push({ id: `sw${n++}`, a: { p: P(a).id, t: ta }, b: { p: P(b).id, t: tb }, size, col }); sim.step(0.001); return R; },
    unW: (a, ta, b, tb) => { const A = P(a).id, B = P(b).id; const i = doc.wires.findIndex((w) => (w.a.p === A && w.a.t === ta && w.b.p === B && w.b.t === tb) || (w.b.p === A && w.b.t === ta && w.a.p === B && w.a.t === tb)); if (i < 0) throw new Error(`no wire ${a}:${ta}-${b}:${tb}`); doc.wires.splice(i, 1); sim.step(0.001); return R; },
    add: (type, name, props = {}, x = 0, y = 0) => { doc.parts.push({ id: `sp${n++}`, type, name, x, y, ...clone(PTYPES[type].def), ...props }); sim.step(0.001); return R; },
    set: (name, props) => { Object.assign(P(name), props); sim.step(0.001); return R; },
    op: (name, op, down = true) => { const p = P(name); operatePart(sim, p, op, down); run.opEvent(p, op, down); run.evaluate(sim); return R; },
    press: (name, sec = 0.4) => { R.op(name, 'press', true); sim.run(sec, 4000); R.op(name, 'press', false); sim.run(0.3); return R; },
    test: (inst, probes, o) => { const keys = probes.map(([nm, t]) => `${P(nm).id}|${t}`); const r = instrument(sim, inst, keys, o); run.testEvent(r, keys); run.evaluate(sim); return r; },
    check: () => { run.record({ type: 'check', issues: powerIssues(doc, sim) }); run.evaluate(sim); return R; },
    action: (id) => { run.action(id, sim); run.evaluate(sim); return R; },
    run: (sec) => { for (let t = 0; t < sec; t += 1) { sim.run(Math.min(1, sec - t), 20000); run.evaluate(sim); } return R; },
    eval: () => run.evaluate(sim),
  };
  return R;
}

// ------------------------------------------------------------------ progress (localStorage)
const KEY = 'linescad.powerProgress';
export const PANEL_LEVELS = [[0, 'Apprentice'], [300, 'Improver'], [800, 'Electrician'], [1600, 'Approved electrician'], [2600, 'Panel builder'], [3800, 'Controls engineer'], [5200, 'Commissioning engineer']];
export function loadPowerProgress() { try { return JSON.parse(localStorage.getItem(KEY)) || { done: {}, xp: 0 }; } catch { return { done: {}, xp: 0 }; } }
export function savePowerProgress(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage off */ } }
export function powerLevel(xp) {
  let i = 0; while (i + 1 < PANEL_LEVELS.length && xp >= PANEL_LEVELS[i + 1][0]) i++;
  return { level: i + 1, name: PANEL_LEVELS[i][1], xp, base: PANEL_LEVELS[i][0], next: PANEL_LEVELS[i + 1]?.[0] || null };
}
// XP for a finished mission: full marks without hints, a little less for each hint used
export function awardXp(m, hints) { return Math.max(Math.round(m.xp * 0.5), m.xp - (hints || 0) * Math.round(m.xp * 0.1)); }

export function startPowerMission(doc, id) {
  const m = POWER_MISSIONS.find((x) => x.id === id); if (!m) return null;
  const d = m.setup();
  doc.parts = d.parts; doc.wires = d.wires; doc.env = d.env;
  doc.mission = { id, done: [], hints: 0, complete: false, flags: {} };
  return m;
}
export const powerMissionById = (id) => POWER_MISSIONS.find((m) => m.id === id);
export const PANEL_LEVEL_NAMES = { 1: 'Apprentice', 2: 'Electrician', 3: 'Panel builder', 4: 'Controls engineer', 5: 'Professional' };

// ================================================================== missions
const at = (C, i) => C.log.findIndex((e) => e.i === i);
const breakersOn = (T) => T.allOn();
const M = [];

// ------------------------------------------------------------------ 1 · Apprentice
M.push({
  id: 'first-light', title: 'Your first circuit: a light and a switch', kind: 'lesson', level: 1, xp: 60, min: 5,
  brief: 'A garage needs four LED battens on a switch. Wire the supply through a 6 A breaker and a one-way switch to the lights.',
  intro: 'Every circuit has three jobs: the line (brown) brings the energy, the neutral (blue) takes it back, and the protective earth (green / yellow) keeps metal parts safe. A breaker at the start protects the cable, and the switch always breaks the line — never the neutral — so the light fitting is dead when it is off.',
  terms: [['Line (L)', 'The live conductor, brown. 230 V to earth.'], ['Neutral (N)', 'The return conductor, blue. Close to 0 V, but it carries the full current.'], ['Protective earth (PE)', 'Green / yellow. Connects metal parts to earth so a fault trips the breaker.'], ['MCB', 'Miniature circuit breaker. Trips on overload or short circuit to protect the cable.'], ['B6', 'A type-B breaker rated 6 A — typical for lighting.']],
  setup() {
    const b = builder(), c = b.cu('CU1', 0, 0, 260, 200);
    b.P('supply', 'SUP', -380, -40, { phases: 1 });
    b.P('mcb', 'F1', -40, c.rail, { curve: 'B', In: 6, on: false });
    b.P('switch1', 'S1', 300, -120); b.P('lights', 'E1', 330, 100, { n: 4, w: 18, cable: 1.5, len: 8 });
    return b.doc();
  },
  goals: [
    { text: 'Feed the breaker: SUP L → F1 terminal 1', why: 'Breakers are fed at the top (1) and the circuit leaves from the bottom (2). The breaker sits first so it protects everything after it.', how: ['Press W (Wire tool), click the supply\'s L terminal, then F1\'s top terminal 1.', 'The wire colour follows the terminal: brown for a line.'], check: (C) => C.same('SUP', 'L', 'F1', '1') },
    { text: 'F1 terminal 2 → switch S1 COM', why: 'The switch is fed from the protected side of the breaker.', how: ['Wire from F1 bottom terminal 2 to S1 COM.'], check: (C) => C.same('F1', '2', 'S1', 'COM') },
    { text: 'Switched line: S1 L1 → lights E1 L', why: 'Switching the line means the lamp holder is dead when the switch is off. Switching the neutral would leave the fitting live — a shock risk when changing a tube.', how: ['Wire S1 L1 to the L terminal of E1.'], check: (C) => C.same('S1', 'L1', 'E1', 'L') && !C.same('SUP', 'N', 'S1', 'COM') },
    { text: 'Neutral: SUP N → E1 N (blue)', why: 'The current has to get back to the supply. Without the neutral nothing flows.', how: ['Wire SUP N to E1 N. Auto colour makes it blue.'], check: (C) => C.same('SUP', 'N', 'E1', 'N') && C.colourOk() },
    { text: 'Earth: SUP PE → E1 PE (green / yellow)', why: 'The batten has a metal body. Earthing it means a fault to the case trips F1 instead of making the case live.', how: ['Wire SUP PE to E1 PE. Green / yellow is only ever used for earth.'], check: (C) => C.same('SUP', 'PE', 'E1', 'PE') && C.colourOk() },
    { text: 'Switch on F1 and S1 — the lights come on', why: 'The final functional test: does it do what it should?', how: ['Click F1\'s lever to switch it on, then click the switch rocker.', 'Simulate → Live must be on (it is by default).'], event: true, check: (C) => C.lit('E1') },
    { text: 'Run Check: no problems found', why: 'Check looks for wrong colours, undersized cable, missing protection — the things an inspector looks for.', how: ['Ribbon Panel → Check.'], optional: true, event: true, check: (C) => C.ev('check', (e) => !e.issues.some((i) => i.lvl === 'err')) },
  ],
  learn: 'Line through the breaker and the switch, neutral straight back, earth to every metal part. That pattern is in every circuit you will ever wire.',
  solve(R) { R.W('SUP', 'L', 'F1', '1').W('F1', '2', 'S1', 'COM', 1.5).W('S1', 'L1', 'E1', 'L', 1.5).W('SUP', 'N', 'E1', 'N', 1.5, 'blue').W('SUP', 'PE', 'E1', 'PE', 1.5, 'gy').op('F1', 'toggle').op('S1', 'toggle').run(0.5).check(); },
});

M.push({
  id: 'earth-fault', title: 'Why earth matters', kind: 'lesson', level: 1, xp: 60, min: 4,
  brief: 'This heater was wired without an earth. Simulate a fault, see the danger, then fit the earth and watch the breaker do its job.',
  intro: 'When a line conductor touches a metal case, the case becomes live. If the case is earthed, a huge fault current flows down the earth wire and the breaker trips magnetically in a few milliseconds. With no earth, nothing trips: the case just sits at 230 V waiting for someone to touch it.',
  terms: [['Touch voltage', 'The voltage between an exposed metal part and true earth during a fault.'], ['Fault current', 'The current that flows during a short circuit or earth fault — hundreds of amps.'], ['Magnetic trip', 'The instant trip of a breaker when the current is several times its rating (3–5 × for type B).']],
  actions: [{ id: 'fault', label: '⚡ Simulate: element touches the metal case', run: (d) => { d.parts.find((p) => p.name === 'E1').fault = 'L-PE short'; } }, { id: 'repair', label: '🔧 Repair the heater', run: (d) => { d.parts.find((p) => p.name === 'E1').fault = 'none'; } }],
  setup() {
    const b = builder(), c = b.cu('CU1', 0, 0, 260, 200);
    const sup = b.P('supply', 'SUP', -380, -40, { phases: 1 }), f = b.P('mcb', 'F1', -40, c.rail, { curve: 'B', In: 16 }), h = b.P('heater1', 'E1', 320, 60, { kw: 3, cable: 2.5, len: 6 });
    b.W(sup, 'L', f, '1'); b.W(f, '2', h, 'L'); b.W(sup, 'N', h, 'N');
    return b.doc();
  },
  goals: [
    { text: 'Simulate the fault with no earth wire: the case goes live', why: 'See for yourself: no current flows, so nothing trips — but the case is now at mains voltage.', how: ['Press "Simulate: element touches the metal case" in this panel.', 'Run Check: it lists the shock hazard. The heater card shows the touch voltage.'], event: true, check: (C) => C.P('E1')?.fault === 'L-PE short' && C.S('E1').touch > 100 },
    { text: 'Repair the heater, then fit the earth: SUP PE → E1 PE', why: 'Now a fault has a low-resistance path back to the supply.', how: ['Press "Repair the heater".', 'Wire SUP PE to E1 PE (green / yellow).'], check: (C) => C.same('SUP', 'PE', 'E1', 'PE') && C.colourOk() },
    { text: 'Simulate the fault again: F1 trips in milliseconds', why: 'Hundreds of amps flow down the earth wire and the breaker trips magnetically before anyone can touch the case.', how: ['Press "Simulate: element touches the metal case" again and watch F1.'], event: true, check: (C) => C.same('SUP', 'PE', 'E1', 'PE') && C.ev('trip', (e) => e.part === C.P('F1')?.id) },
    { text: 'Repair, reset F1 and switch on: the heater works again', why: 'Never reset a breaker until you know why it tripped. Here the fault is repaired first.', how: ['Press "Repair the heater".', 'Click F1 once to reset, again to switch it on.'], check: (C) => C.ev('trip', (e) => e.part === C.P('F1')?.id) && C.P('E1')?.fault === 'none' && C.P('F1')?.on && C.S('E1').P > 2500 },
  ],
  learn: 'An earth wire turns a lethal case into a tripped breaker. That is why every metal part is earthed and why the earth must never be left off.',
  solve(R) { R.action('fault').run(0.3).action('repair').W('SUP', 'PE', 'E1', 'PE', 2.5, 'gy').action('fault').run(0.2).action('repair').op('F1', 'toggle').op('F1', 'toggle').run(0.3); },
});

M.push({
  id: 'cable-size', title: 'Breaker, cable and load must match', kind: 'lesson', level: 1, xp: 70, min: 5,
  brief: 'A previous installer guessed the ratings. Fix the socket circuit and the electric shower so every cable is protected and nothing trips in normal use.',
  intro: 'Three numbers have to line up: the design current of the load (Ib), the breaker rating (In) and what the cable can carry (Iz). The rule is Ib ≤ In ≤ Iz. A breaker bigger than the cable lets the cable overheat; a breaker smaller than the load trips every time it is used.',
  terms: [['Ib', 'Design current: what the load draws. P ÷ V — 8.5 kW ÷ 230 V ≈ 37 A.'], ['In', 'The breaker rating.'], ['Iz', 'Current-carrying capacity of the cable as installed (shown with each size here).'], ['Radial', 'A circuit that runs out from the board and ends — 2.5 mm² on 20 A is the common socket radial.']],
  setup() {
    const b = builder(), c = b.cu('CU1', 0, 0, 300, 200);
    const sup = b.P('supply', 'SUP', -400, -40, { phases: 1, fuse: 100 });
    const [f1, f2, f3] = b.row(c.rail, -80, [['mcb', 'F1', { curve: 'B', In: 32 }], ['mcb', 'F2', { curve: 'B', In: 6 }], ['mcb', 'F3', { curve: 'B', In: 32 }]]);
    const sk = b.P('socket', 'SKT1', 320, -160, { kw: 2, kind: 'radial 20 A', cable: 1.5, len: 15 }), e1 = b.P('lights', 'E1', 340, 0, { n: 6, w: 10, cable: 1, len: 12 }), e2 = b.P('heater1', 'E2', 330, 160, { kw: 8.5, cable: 6, len: 10, what: 'Electric shower' });
    b.W(sup, 'L', f1, '1', 16); b.W(f1, '1', f2, '1', 10); b.W(f2, '1', f3, '1', 10);
    b.W(f1, '2', sk, 'L', 1.5); b.W(f2, '2', e1, 'L', 1); b.W(f3, '2', e2, 'L', 6);
    for (const p of [sk, e1, e2]) { b.W(sup, 'N', p, 'N', p === e2 ? 6 : 1.5, 'blue'); b.W(sup, 'PE', p, 'PE', p === e2 ? 6 : 1.5, 'gy'); }
    return b.doc();
  },
  goals: [
    { text: 'Socket circuit: the breaker must not be bigger than the cable', why: '1.5 mm² cable carries about 17.5 A; on a 32 A breaker it could cook in the wall without anything tripping.', how: ['Either drop F1 to B16 / B20 and make SKT1\'s cable 2.5 mm² (24 A), or make the cable 4 mm² (32 A) for a 32 A radial.', 'The tail wire F1 → SKT1 must be at least the same size: select it and change Size.'], check: (C) => { const f = C.P('F1'), s = C.P('SKT1'); return f && s && +f.In <= iz(+s.cable) && C.wiresAt('F1', '2').every((w) => iz(w.size) >= +f.In) && +f.In >= 16; } },
    { text: 'Shower: the breaker must carry the load (8.5 kW ≈ 37 A) and the cable must carry the breaker', why: 'A 32 A breaker on a 37 A shower trips part-way through every shower. Go up to 40 A — and check the 6 mm² cable (41 A) can take it.', how: ['Select F3 and set Rating to 40 A.', '6 mm² carries 41 A, so the cable can stay.'], check: (C) => { const f = C.P('F3'), e = C.P('E2'); return f && e && +f.In >= 8500 / 230 && +f.In <= iz(+e.cable) && C.wiresAt('F3', '2').every((w) => iz(w.size) >= +f.In); } },
    { text: 'Run Check: no cable or breaker errors', why: 'Check compares every breaker with every cable it feeds.', how: ['Ribbon Panel → Check.'], event: true, check: (C) => C.ev('check', (e) => !e.issues.some((i) => i.lvl === 'err')) },
    { text: 'Everything on: the shower runs at full power', why: 'Prove it works under load.', how: ['Make sure F1, F2 and F3 are on (click the levers).'], check: (C) => +C.P('F3')?.In >= 40 && C.P('F3')?.on && C.S('E2').P > 7000 && C.S('SKT1').V > 200 },
  ],
  learn: 'Ib ≤ In ≤ Iz. Size the breaker for the load, then the cable for the breaker — never the other way round.',
  solve(R) { R.set('F1', { In: 20 }).set('SKT1', { cable: 2.5 }); R.doc.wires.find((w) => w.a.p === R.P('F1').id && w.a.t === '2').size = 2.5; R.set('F3', { In: 40 }).run(0.3).check().run(0.5); },
});

M.push({
  id: 'rcd-test', title: 'RCD protection and testing', kind: 'lesson', level: 1, xp: 80, min: 6,
  brief: 'Put the socket circuit through the 30 mA RCD, then test it the way an inspector does: the T button, then the RCD tester at ½ ×, 1 × and 5 ×.',
  intro: 'An RCD compares the current going out on the line with the current coming back on the neutral. If more than about 30 mA is missing — leaking to earth, perhaps through a person — it trips in tens of milliseconds. Both the line AND the neutral must go through it; a neutral that bypasses the RCD makes it see the whole load current as "missing" and it trips straight away.',
  terms: [['RCD', 'Residual current device. Trips on an imbalance between line and neutral.'], ['IΔn', 'Rated residual current, usually 30 mA for socket circuits.'], ['½ × test', 'At 15 mA the RCD must NOT trip (it must not nuisance-trip).'], ['1 × test', 'At 30 mA it must trip within 300 ms.'], ['5 × test', 'At 150 mA it must trip within 40 ms.']],
  setup() {
    const b = builder(), c = b.cu('CU1', 0, 0, 300, 200);
    const sup = b.P('supply', 'SUP', -400, -40, { phases: 1 });
    const [r, f] = b.row(c.rail, -100, [['rcd', 'RCD1', { In: 63, idn: 30 }], ['mcb', 'F1', { curve: 'B', In: 20 }, 10]]);
    const s = b.P('socket', 'SKT1', 320, 40, { kw: 1, cable: 2.5, len: 12 });
    b.W(sup, 'L', f, '1'); b.W(f, '2', s, 'L'); b.W(sup, 'N', s, 'N'); b.W(sup, 'PE', s, 'PE');
    return b.doc();
  },
  goals: [
    { text: 'Line through the RCD: SUP L → RCD1 1, RCD1 2 → F1 1', why: 'The RCD sits ahead of the breaker so it protects the whole circuit.', how: ['Select the wire SUP L → F1 1 and press Delete.', 'Wire SUP L → RCD1 1 and RCD1 2 → F1 1.'], check: (C) => C.same('SUP', 'L', 'RCD1', '1') && C.same('RCD1', '2', 'F1', '1') && !C.same('SUP', 'L', 'F1', '1') },
    { text: 'Neutral through the RCD too: SUP N → RCD1 N, RCD1 N′ → SKT1 N', why: 'The RCD measures line minus neutral. A neutral that bypasses it looks like the whole load leaking.', how: ['Delete the wire SUP N → SKT1 N.', 'Wire SUP N → RCD1 N and RCD1 N′ → SKT1 N.'], check: (C) => C.same('SUP', 'N', 'RCD1', 'N') && C.same('RCD1', "N'", 'SKT1', 'N') && !C.same('SUP', 'N', 'SKT1', 'N') },
    { text: 'Switch on: RCD1 and F1 on, the socket is live and nothing trips', why: 'Before testing, the circuit must work normally.', how: ['Click RCD1\'s and F1\'s levers.'], event: true, check: (C) => C.same('RCD1', '2', 'F1', '1') && C.same('RCD1', "N'", 'SKT1', 'N') && C.P('RCD1')?.on && C.P('F1')?.on && C.S('SKT1').V > 200 },
    { text: 'Press the RCD\'s T (test) button — it must trip', why: 'The T button proves the mechanism works. Users should press it every six months.', how: ['Click the small T button on RCD1.'], event: true, check: (C) => C.ev('trip', (e) => e.part === C.P('RCD1')?.id && e.test) },
    { text: 'RCD tester at ½ × IΔn: it must NOT trip', why: 'Proves it will not nuisance-trip on normal small leakages.', how: ['Reset and switch RCD1 back on.', 'Tools → Test (M) → RCD tester, ½ ×, 30 mA. Click SKT1 L, then SKT1 PE, then TEST.'], event: true, check: (C) => C.tested('rcd', (r) => r.mult === 0.5 && !r.ms) },
    { text: 'At 1 × IΔn: trips within 300 ms', why: 'The required disconnection time for a general RCD at its rated current.', how: ['Switch the tester to 1 × and TEST again on SKT1 L–PE.'], event: true, check: (C) => C.tested('rcd', (r) => r.mult === 1 && r.ms && r.ms <= 300) },
    { text: 'At 5 × IΔn: trips within 40 ms', why: 'Fast enough to stop a shock through a person — this is the test that counts for additional protection.', how: ['Reset RCD1, switch it on, set the tester to 5 × and TEST.'], event: true, check: (C) => C.tested('rcd', (r) => r.mult === 5 && r.ms && r.ms <= 40) },
    { text: 'Leave it switched on and working', why: 'Never leave a customer without power after testing.', how: ['Reset RCD1 and switch it on.'], check: (C) => C.tested('rcd', (r) => r.mult === 5 && r.ms) && C.P('RCD1')?.on && C.S('SKT1').V > 200 },
  ],
  learn: 'Line and neutral both through the RCD. Test with the T button, then ½ × (no trip), 1 × (≤ 300 ms) and 5 × (≤ 40 ms).',
  solve(R) {
    R.unW('SUP', 'L', 'F1', '1').unW('SUP', 'N', 'SKT1', 'N').W('SUP', 'L', 'RCD1', '1').W('RCD1', '2', 'F1', '1').W('SUP', 'N', 'RCD1', 'N', 2.5, 'blue').W('RCD1', "N'", 'SKT1', 'N', 2.5, 'blue').run(0.3);
    R.op('RCD1', 'test').run(0.1).op('RCD1', 'toggle').op('RCD1', 'toggle').run(0.2);
    const pr = [['SKT1', 'L'], ['SKT1', 'PE']];
    R.test('rcd', pr, { mult: 0.5 }); R.test('rcd', pr, { mult: 1 }); R.op('RCD1', 'toggle').op('RCD1', 'toggle').run(0.1); R.test('rcd', pr, { mult: 5 }); R.op('RCD1', 'toggle').op('RCD1', 'toggle').run(0.3);
  },
});

M.push({
  id: 'split-load', title: 'Split-load consumer unit', kind: 'lesson', level: 1, xp: 80, min: 6,
  brief: 'Finish the house board: main switch to two RCDs, each RCD feeding one lighting and one socket circuit, so one fault never plunges the whole house into darkness.',
  intro: 'A split-load board has a main switch feeding two RCDs. Each RCD protects half the circuits. Put the upstairs lights on one RCD and the downstairs lights on the other, and a leaky washing machine only darkens half the house. Each RCD needs its own neutral bar — the neutrals of its circuits must return through it.',
  terms: [['Main switch', 'Double-pole isolator that switches off the whole installation.'], ['Neutral bar', 'Brass bar that collects the neutrals of the circuits behind one RCD.'], ['Split load', 'Circuits divided between two (or more) RCDs.']],
  actions: [{ id: 'leak', label: '💧 Plug in a leaky washing machine downstairs', run: (d) => { d.parts.find((p) => p.name === 'SKT2').leak = 40; } }, { id: 'fix', label: '🔌 Unplug it', run: (d) => { d.parts.find((p) => p.name === 'SKT2').leak = 0; } }],
  setup() {
    const b = builder(), c = b.cu('CU1', 0, 0, 480, 260);
    const sup = b.P('supply', 'SUP', -520, -60, { phases: 1 });
    const [q0, r1, f1, f2, r2, f3, f4] = b.row(c.rail - 30, -216, [['isolator', 'Q0', { poles: 2, In: 100 }], ['rcd', 'RCD1', { In: 63 }, 6], ['mcb', 'F1', { In: 6 }], ['mcb', 'F2', { In: 20 }], ['rcd', 'RCD2', { In: 63 }, 6], ['mcb', 'F3', { In: 6 }], ['mcb', 'F4', { In: 20 }]]);
    const n1 = b.P('nbar', 'NB1', -110, 90, {}), n2 = b.P('nbar', 'NB2', 60, 90, {}), eb = b.P('ebar', 'EB1', 170, -110, {});
    const e1 = b.P('lights', 'E1', 420, -200, { n: 8, w: 8, cable: 1.5, len: 15, what: 'Lights upstairs' }), s1 = b.P('socket', 'SKT1', 420, -70, { kw: 1.5, cable: 2.5, len: 18 });
    const e2 = b.P('lights', 'E2', 420, 70, { n: 8, w: 8, cable: 1.5, len: 12 }), s2 = b.P('socket', 'SKT2', 420, 200, { kw: 1.5, cable: 2.5, len: 14 });
    b.W(sup, 'L', q0, '1', 16); b.W(sup, 'N', q0, '3', 16, 'blue'); b.W(sup, 'PE', eb, 'PE1', 16, 'gy');
    b.W(f1, '1', f2, '1', 10); b.W(f3, '1', f4, '1', 10);
    b.W(f1, '2', e1, 'L', 1.5); b.W(f2, '2', s1, 'L'); b.W(f3, '2', e2, 'L', 1.5); b.W(f4, '2', s2, 'L');
    b.W(n1, 'N2', e1, 'N', 1.5); b.W(n1, 'N3', s1, 'N'); b.W(n2, 'N2', e2, 'N', 1.5); b.W(n2, 'N3', s2, 'N');
    [e1, s1, e2, s2].forEach((p, i) => b.W(eb, `PE${i + 2}`, p, 'PE', 1.5));
    return b.doc();
  },
  goals: [
    { text: 'Main switch to both RCDs: Q0 2 → RCD1 1 and RCD2 1, Q0 4 → RCD1 N and RCD2 N', why: 'The main switch must be able to switch off everything, so both RCDs are fed from its outgoing side.', how: ['Q0 is double-pole: line in 1 → out 2, neutral in 3 → out 4.', 'Two wires under one screw is the most allowed — exactly what is needed here.'], check: (C) => C.same('Q0', '2', 'RCD1', '1') && C.same('Q0', '4', 'RCD1', 'N') && C.same('Q0', '2', 'RCD2', '1') && C.same('Q0', '4', 'RCD2', 'N') },
    { text: 'RCD1 feeds F1 / F2 and neutral bar NB1', why: 'The upstairs circuits\' line goes out through RCD1 and their neutrals come back through it.', how: ['Wire RCD1 2 → F1 1 (F1 and F2 are already linked).', 'Wire RCD1 N′ → NB1 N1.'], check: (C) => C.same('RCD1', '2', 'F1', '1') && C.same('RCD1', "N'", 'NB1', 'N1') },
    { text: 'RCD2 feeds F3 / F4 and neutral bar NB2', why: 'Same for downstairs. Mixing a circuit\'s line on one RCD and its neutral on the other trips both.', how: ['Wire RCD2 2 → F3 1 and RCD2 N′ → NB2 N1.'], check: (C) => C.same('RCD2', '2', 'F3', '1') && C.same('RCD2', "N'", 'NB2', 'N1') },
    { text: 'Everything on: all four circuits work and nothing trips', why: 'A swapped neutral shows up as an RCD that will not stay in.', how: ['Switch on Q0, both RCDs and all four breakers.'], check: (C) => C.trial((T) => { T.allOn().run(0.5); return T.lit('E1') && T.lit('E2') && T.st('SKT1').V > 200 && T.st('SKT2').V > 200 && !T.st('RCD1').trip && !T.st('RCD2').trip; }) },
    { text: 'Try it: a leaky machine downstairs trips only RCD2 — the upstairs lights stay on', why: 'That is the point of a split-load board.', how: ['Press "Plug in a leaky washing machine downstairs" and watch the board.', 'Then "Unplug it", reset RCD2 and switch it back on.'], event: true, check: (C) => C.acted('leak') && C.ev('trip', (e) => e.part === C.P('RCD2')?.id) && C.lit('E1') },
    { text: 'Unplug the machine and restore power to the whole house', why: 'Leave the installation working.', how: ['Press "Unplug it", click RCD2 to reset, then again to switch on.'], check: (C) => +C.P('SKT2')?.leak === 0 && C.lit('E1') && C.lit('E2') && C.S('SKT2').V > 200 },
  ],
  learn: 'Main switch → RCDs → breakers, and every circuit\'s neutral back through its own RCD\'s neutral bar. Split the lighting so a fault never leaves the house in the dark.',
  solve(R) {
    R.W('Q0', '2', 'RCD1', '1', 16).W('Q0', '4', 'RCD1', 'N', 16, 'blue').W('Q0', '2', 'RCD2', '1', 16).W('Q0', '4', 'RCD2', 'N', 16, 'blue');
    R.W('RCD1', '2', 'F1', '1', 10).W('RCD1', "N'", 'NB1', 'N1', 10, 'blue').W('RCD2', '2', 'F3', '1', 10).W('RCD2', "N'", 'NB2', 'N1', 10, 'blue').run(0.5);
    R.action('leak').run(0.5).action('fix').op('RCD2', 'toggle').op('RCD2', 'toggle').run(0.5);
  },
});

M.push({
  id: 'two-way', title: 'Two-way lighting for a staircase', kind: 'lesson', level: 1, xp: 70, min: 5,
  brief: 'Wire the landing light so it can be switched from the bottom and the top of the stairs.',
  intro: 'A two-way switch has a common (COM) and two way terminals (L1, L2). Feed the line into the COM of the first switch, run two "strappers" between the L1s and the L2s of the two switches, and take the switched line from the COM of the second switch. Flipping either switch changes the state of the light.',
  terms: [['Two-way switch', 'A changeover: COM connects to L1 or to L2.'], ['Strappers', 'The two wires between the switches.'], ['Switch line', 'The wire from the last switch to the lamp.']],
  setup() {
    const b = builder(), c = b.cu('CU1', -40, 0, 220, 200);
    const sup = b.P('supply', 'SUP', -420, -40, { phases: 1 }), f = b.P('mcb', 'F1', -60, c.rail, { In: 6 });
    b.P('switch1', 'S1', 220, 170, { way: 'two-way' }); b.P('switch1', 'S2', 220, -170, { way: 'two-way' });
    const e = b.P('lights', 'E1', 420, 0, { n: 1, w: 12, cable: 1.5, len: 8, what: 'Landing light' });
    b.W(sup, 'L', f, '1'); b.W(sup, 'N', e, 'N', 1.5); b.W(sup, 'PE', e, 'PE', 1.5);
    return b.doc();
  },
  goals: [
    { text: 'Feed the bottom switch: F1 2 → S1 COM', why: 'The line goes into the common terminal of the first switch.', how: ['Wire F1 terminal 2 to S1 COM.'], check: (C) => C.same('F1', '2', 'S1', 'COM') },
    { text: 'Two strappers: S1 L1 → S2 L1 and S1 L2 → S2 L2', why: 'Each switch chooses one of the two strappers; the light is on only when both choose the same one.', how: ['Wire S1 L1 to S2 L1, then S1 L2 to S2 L2. Use 1.5 mm² brown (or grey).'], check: (C) => (C.same('S1', 'L1', 'S2', 'L1') && C.same('S1', 'L2', 'S2', 'L2')) || (C.same('S1', 'L1', 'S2', 'L2') && C.same('S1', 'L2', 'S2', 'L1')) },
    { text: 'Switch line: S2 COM → E1 L', why: 'The second switch\'s common is the switched line to the lamp.', how: ['Wire S2 COM to E1 L.'], check: (C) => C.same('S2', 'COM', 'E1', 'L') },
    { text: 'Either switch turns the light on and off', why: 'The truth table of two-way switching: flipping any switch toggles the light.', how: ['If one switch does nothing, check you fed COM and not a way terminal.'], check: (C) => C.trial((T) => { const r = []; for (const [a, b] of [[false, false], [true, false], [false, true], [true, true]]) { T.allOn().set('S1', { on: a }).set('S2', { on: b }).run(0.2); r.push(T.lit('E1')); } return r[0] !== r[1] && r[0] !== r[2] && r[3] !== r[1]; }) },
    { text: 'Walk the stairs: switch it on at one end and off at the other', why: 'Try it live.', how: ['Click S1\'s rocker, then S2\'s.'], event: true, check: (C) => C.ops('S1').length > 0 && C.ops('S2').length > 0 && C.ever('2way-on', C.lit('E1')) && C.ever('2way-off', C.ops('S2').length > 0 && !C.lit('E1') && C.P('F1')?.on) },
  ],
  learn: 'Line to the first COM, two strappers, switch line from the second COM. Add intermediate switches in the strappers for a third position.',
  solve(R) { R.W('F1', '2', 'S1', 'COM', 1.5).W('S1', 'L1', 'S2', 'L1', 1.5).W('S1', 'L2', 'S2', 'L2', 1.5, 'grey').W('S2', 'COM', 'E1', 'L', 1.5); R.op('S1', 'toggle').run(0.2).eval(); R.op('S2', 'toggle').run(0.2).eval(); R.op('S1', 'toggle').run(0.2); },
});

M.push({
  id: 'safe-isolation', title: 'Safe isolation: prove it dead', kind: 'lesson', level: 1, xp: 90, min: 6,
  brief: 'A socket needs replacing. Isolate the circuit the way the professionals do: prove, isolate, lock, test, prove again.',
  intro: 'People are killed every year working on circuits they "switched off". The safe isolation procedure removes the guesswork: prove your tester works on something known to be live, switch off and lock off the right breaker, test every combination of conductors at the point of work, then prove the tester again — in case it failed during the test and fooled you.',
  terms: [['Voltage indicator', 'A two-pole tester (here: the multimeter on AC volts).'], ['Proving unit / known source', 'Something known to be live, used to check the tester works.'], ['Lock-off', 'A padlock device on the breaker so nobody can switch it back on while you work.']],
  setup() {
    const b = builder(), c = b.cu('CU1', 0, 0, 280, 200);
    const sup = b.P('supply', 'SUP', -400, -40, { phases: 1 });
    const [f1, f2] = b.row(c.rail, -60, [['mcb', 'F1', { In: 20 }], ['mcb', 'F2', { In: 6 }]]);
    const s = b.P('socket', 'SKT1', 320, -80, { kw: 0, cable: 2.5, len: 14 }), e = b.P('lights', 'E1', 330, 100, { n: 4, w: 10, cable: 1.5 });
    b.W(sup, 'L', f1, '1', 10); b.W(f1, '1', f2, '1', 10); b.W(f1, '2', s, 'L'); b.W(f2, '2', e, 'L', 1.5);
    for (const p of [s, e]) { b.W(sup, 'N', p, 'N', 2.5); b.W(sup, 'PE', p, 'PE', 2.5); }
    return b.doc();
  },
  goals: [
    { text: 'Prove your tester on a known live source: ~230 V', why: 'A tester with a broken lead reads 0 V everywhere — and you would believe it.', how: ['Tools → Test (M), choose Multimeter. Click SUP L then SUP N: it reads about 230 V.'], event: true, check: (C) => { const off = C.ops('F1', (e) => e.on === false)[0]; return C.tests('volt', (r) => r.ac > 200).some((e) => !off || e.i < off.i); } },
    { text: 'Switch off the socket circuit F1', why: 'Identify the right circuit — the board labels (and your test) tell you which one.', how: ['Click F1\'s lever to switch it off.'], event: true, check: (C) => C.ops('F1', (e) => e.on === false).length > 0 },
    { text: 'Lock it off: F1 properties → "Locked off"', why: 'Someone else could switch it back on while your hands are in the box.', how: ['Select F1 and tick "Locked off (lock-off device)". Keep the key in your pocket.'], check: (C) => C.P('F1')?.lock && !C.P('F1')?.on },
    { text: 'Test at the socket: L–N, L–PE and N–PE all read 0 V', why: 'Test every combination: a borrowed neutral or a wrong circuit shows up in one of them.', how: ['With the multimeter, probe SKT1 L and N, then L and PE, then N and PE.'], event: true, check: (C) => { const off = C.ops('F1', (e) => e.on === false)[0]; if (!off) return false; const pairs = new Set(C.tests('volt', (r, e) => e.i > off.i && r.ac < 50 && e.keys.every((k) => k.startsWith('SKT1|'))).map((e) => e.keys.map((k) => k.split('|')[1]).sort().join('-'))); if (['L-N', 'L-PE', 'N-PE'].every((p) => pairs.has(p))) { C.flags.deadAt = C.log[C.log.length - 1].i; return true; } return false; } },
    { text: 'Prove the tester again on the live source', why: 'If the tester failed during the dead test, this is how you find out.', how: ['Probe SUP L and N again: ~230 V.'], event: true, check: (C) => C.flags.deadAt !== undefined && C.tests('volt', (r, e) => e.i > C.flags.deadAt && r.ac > 200).length > 0 },
    { text: 'Now safe to work: insulation-test the circuit L–PE (≥ 1 MΩ)', why: 'Before handing back, prove the new socket\'s wiring is sound.', how: ['Tester → Insulation (500 V). Probe SKT1 L and SKT1 PE, press TEST.'], optional: true, event: true, check: (C) => C.tested('ir', (r, e) => r.mohm >= 1 && C.on(e, 'SKT1')) },
  ],
  learn: 'Prove – isolate – lock – test – prove. Every time, even when you are sure. The one time you skip it is the time the label was wrong.',
  solve(R) { R.test('volt', [['SUP', 'L'], ['SUP', 'N']]); R.op('F1', 'toggle').set('F1', { lock: true }).run(0.1); for (const [a, b] of [['L', 'N'], ['L', 'PE'], ['N', 'PE']]) R.test('volt', [['SKT1', a], ['SKT1', b]]); R.eval(); R.test('volt', [['SUP', 'L'], ['SUP', 'N']]); R.test('ir', [['SKT1', 'L'], ['SKT1', 'PE']]); },
});
M.push(...moreMissions({ builder, dolPanel }));
export const POWER_MISSIONS = M;
