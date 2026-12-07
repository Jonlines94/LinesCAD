// Power simulator: switchboards and control cabinets (AC phasor + DC solve, protection, motors,
// control logic, generators, solar). Results are checked against hand calculations within tolerance.
import { PowerSim, powerIssues, plcCompile, plcScan, T_MCB, T_FUSE } from '../src/ui/powersim.js';
import { PTYPES, CATALOG, catalogTree, countTree, makePart, termsOf } from '../src/ui/powerparts.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? '  ok ' : 'FAIL '} ${msg}`); if (!c) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
function mk(env = { time: 12, temp: 20, sun: 'auto' }) {
  let n = 0; const doc = { parts: [], wires: [], env };
  const P = (type, name, props = {}) => { const p = { id: 'p' + (n++), type, name, x: n * 400, y: 0, ...JSON.parse(JSON.stringify(PTYPES[type].def)), ...props }; doc.parts.push(p); return p; };
  const W = (a, ta, b, tb, size = 2.5, col = 'brown') => { const w = { id: 'w' + (n++), a: { p: a.id, t: ta }, b: { p: b.id, t: tb }, size, col }; doc.wires.push(w); return w; };
  return { doc, P, W };
}

// ---------------------------------------------------------------- catalogue
{
  ok(Object.keys(PTYPES).length >= 70 && CATALOG.length >= 240, `catalogue: ${Object.keys(PTYPES).length} types, ${CATALOG.length} presets`);
  ok(CATALOG.every((e) => PTYPES[e.type]), 'every preset names a known type');
  const tree = catalogTree('');
  ok(countTree(tree) === CATALOG.length, 'folder tree holds every preset');
  ok(countTree(catalogTree('solar')) > 5 && countTree(catalogTree('generator')) > 3, 'search finds solar and generators');
  ok(CATALOG.some((e) => /1000/.test(JSON.stringify(e.props))), 'sources up to 1000 V');
  let bad = 0;
  for (const e of CATALOG) { const p = makePart(e, 0, 0); const t = termsOf(p); if (new Set(t.map((x) => x[0])).size !== t.length) bad++; }
  ok(!bad, 'terminal names are unique on every preset');
  ok(near(T_MCB(3), 1200 / (9 - 1.2) ** 2, 1e-9) && T_FUSE(1.2) === Infinity || T_FUSE(1.2) > 1e6, 'curve helpers');
}

// ---------------------------------------------------------------- heater, loop impedance, short-circuit trip
{
  const { doc, P, W } = mk();
  const sup = P('supply', 'SUP', { phases: 1 }), f = P('mcb', 'F1', { In: 16 }), h = P('heater1', 'E1', { kw: 3 });
  W(sup, 'L', f, '1'); W(f, '2', h, 'L'); W(sup, 'N', h, 'N', 2.5, 'blue'); W(sup, 'PE', h, 'PE', 2.5, 'gy');
  const S = new PowerSim(doc); S.run(0.2);
  const s = S.state(h.id);
  ok(near(s.V, 223.5, 4) && near(s.I, 12.7, 0.4), `3 kW heater: ${s.V.toFixed(1)} V, ${s.I.toFixed(2)} A`);
  ok(doc.wires.slice(0, 2).every((w) => near(S.wireAmps(w.id), s.I, 0.05)), 'wire currents follow the load');
  const lp = S.loop(`${h.id}#L`, `${h.id}#PE`);
  ok(lp.z > 0.3 && lp.z < 1 && lp.ipf > 200, `loop Zs ${lp.z.toFixed(3)} Ω, PFC ${lp.ipf.toFixed(0)} A`);
  ok(powerIssues(doc, S).length === 0, 'a correct circuit has no issues');
  h.fault = 'L-PE short'; S.run(0.1);
  ok(S.state(f.id).trip && /magnetic/.test(S.state(f.id).why) && !f.on, 'L-PE short trips the B16 magnetically');
}

// ---------------------------------------------------------------- DOL motor and rotation
{
  const { doc, P, W } = mk();
  const sup = P('supply', 'SUP'), q = P('mpcb', 'Q1', { ie: 5 }), m = P('motor3', 'M1', { kw: 2.2 });
  W(sup, 'L1', q, '1'); W(sup, 'L2', q, '3'); W(sup, 'L3', q, '5');
  W(q, '2', m, 'U1'); W(q, '4', m, 'V1'); W(q, '6', m, 'W1'); W(sup, 'PE', m, 'PE', 2.5, 'gy');
  const S = new PowerSim(doc); S.run(0.25);
  const Ist = S.state(m.id).I, Ir = S.state(m.id).Ir;
  ok(Ist / Ir > 5 && Ist / Ir < 8, `DOL starting current ${(Ist / Ir).toFixed(1)} × rated`);
  S.run(1.5);
  ok(S.state(m.id).rpm > 1400 && near(S.state(m.id).I, Ir, 0.8) && !S.state(q.id).trip, `runs at ${S.state(m.id).rpm.toFixed(0)} rpm, ${S.state(m.id).I.toFixed(1)} A`);
  doc.wires[0].b.t = '3'; doc.wires[1].b.t = '1'; S.run(3);
  ok(S.state(m.id).rpm < -1400, 'swapping two phases reverses the motor');
}

// ---------------------------------------------------------------- start/stop latch
{
  const { doc, P, W } = mk();
  const sup = P('supply', 'SUP'), q = P('mpcb', 'Q1', { ie: 6 }), k = P('contactor', 'K1'), o = P('olr', 'F2', { ie: 4.6 }), m = P('motor3', 'M1', { kw: 2.2 });
  const fc = P('mcb', 'F3', { poles: 1, curve: 'C', In: 2 }), st = P('pb', 'S1', { col: 'green', contact: 'NO' }), sp = P('pb', 'S2', { col: 'red', contact: 'NC' }), h = P('pilot', 'H1');
  W(sup, 'L1', q, '1'); W(sup, 'L2', q, '3'); W(sup, 'L3', q, '5'); W(q, '2', k, '1'); W(q, '4', k, '3'); W(q, '6', k, '5'); W(k, '2', o, '1'); W(k, '4', o, '3'); W(k, '6', o, '5');
  W(o, '2', m, 'U1'); W(o, '4', m, 'V1'); W(o, '6', m, 'W1'); W(sup, 'PE', m, 'PE', 2.5, 'gy');
  W(sup, 'L1', fc, '1', 1); W(fc, '2', o, '95', 1); W(o, '96', sp, '11', 1); W(sp, '12', st, '13', 1); W(st, '14', k, 'A1', 1); W(sp, '12', k, '13', 1); W(k, '14', k, 'A1', 1); W(k, 'A2', sup, 'N', 1, 'blue');
  W(k, '14', h, 'X1', 1); W(h, 'X2', sup, 'N', 1, 'blue');
  const S = new PowerSim(doc); S.run(0.5);
  ok(!S.state(k.id).en, 'contactor idle at power-up');
  S.press(st.id, true); S.run(0.2); S.press(st.id, false); S.run(2);
  ok(S.state(k.id).en && S.state(m.id).rpm > 1400 && S.state(h.id).lit > 0.8, 'start latches, motor runs, pilot lit');
  S.press(sp.id, true); S.run(0.1); S.press(sp.id, false); S.run(0.5);
  ok(!S.state(k.id).en, 'stop drops the latch');
}

// ---------------------------------------------------------------- PV + grid-tie inverter
{
  const { doc, P, W } = mk();
  const sup = P('supply', 'SUP', { phases: 1 }), f = P('mcb', 'F1', { In: 32 }), inv = P('inverter', 'INV'), pv = P('pvstring', 'PV1', { n: 10 }), iso = P('isolator', 'Q2', { poles: 2, In: 32, style: 'pv dc' });
  W(sup, 'L', f, '1'); W(f, '2', inv, 'L'); W(sup, 'N', inv, 'N', 2.5, 'blue'); W(sup, 'PE', inv, 'PE', 2.5, 'gy');
  W(pv, '+', iso, '1', 4, 'red'); W(iso, '2', inv, 'PV+', 4, 'red'); W(pv, '−', iso, '3', 4, 'black'); W(iso, '4', inv, 'PV−', 4, 'black');
  const S = new PowerSim(doc); S.run(30);
  const s = S.state(inv.id), pmax = S.state(pv.id).pv.pmax;
  ok(s.pdc > 0.95 * pmax, `MPPT tracks ${s.pdc.toFixed(0)} W of ${pmax.toFixed(0)} W`);
  ok(S.state(sup.id).P < -0.9 * s.pdc * 0.9, 'surplus exported to the grid');
  sup.on = false; S.run(1);
  ok(/anti-islanding/.test(S.state(inv.id).status), 'inverter stops on loss of grid (anti-islanding)');
  pv.n = 18;
  ok(powerIssues(doc, S).some((x) => /cold|Voc/i.test(x.msg)), 'long string flagged for cold Voc');
}

// ---------------------------------------------------------------- RCD + insulation tests
{
  const { doc, P, W } = mk();
  const sup = P('supply', 'SUP', { phases: 1 }), r = P('rcd', 'RCD1'), f = P('mcb', 'F1', { In: 20 }), so = P('socket', 'SKT', { leak: 2 });
  W(sup, 'L', r, '1'); W(sup, 'N', r, 'N', 16, 'blue'); W(r, '2', f, '1'); W(f, '2', so, 'L'); W(r, "N'", so, 'N', 2.5, 'blue'); W(sup, 'PE', so, 'PE', 2.5, 'gy');
  const S = new PowerSim(doc); S.run(0.3);
  ok(near(S.state(r.id).res * 1000, 2, 0.3), 'RCD sees the 2 mA appliance leakage');
  const t1 = S.rcdTest(`${so.id}#L`, `${so.id}#PE`, 30, 1);
  ok(t1.ms > 15 && t1.ms < 40, `RCD trips in ${t1.ms} ms at 1 × IΔn`);
  r.on = true; S.state(r.id).trip = false; S.run(0.1);
  ok(S.rcdTest(`${so.id}#L`, `${so.id}#PE`, 30, 0.5).ms === null, 'RCD holds at ½ × IΔn');
  ok(S.insulation(`${so.id}|L`, `${so.id}|PE`).live, 'insulation tester refuses a live circuit');
  r.on = false; S.run(0.1);
  ok(S.insulation(`${so.id}|L`, `${so.id}|PE`).mohm > 1, 'dead circuit insulation > 1 MΩ');
}

// ---------------------------------------------------------------- generator and ATS
{
  const { doc, P, W } = mk();
  const g = P('generator', 'G1', { kva: 10 }), m = P('motor3', 'M1', { kw: 5.5, link: 'delta (Δ)', volts: '400Δ/690Y' }), k = P('isolator', 'Q1', { poles: 3, In: 32, on: false });
  W(g, 'L1', k, '1'); W(g, 'L2', k, '3'); W(g, 'L3', k, '5'); W(k, '2', m, 'U1'); W(k, '4', m, 'V1'); W(k, '6', m, 'W1'); W(g, 'PE', m, 'PE', 2.5, 'gy');
  const S = new PowerSim(doc); S.state(g.id).manual = true; S.run(8);
  ok(S.state(g.id).ph === 'run' && near(S.state(g.id).V, 230, 5) && near(S.state(g.id).f, 50, 0.3), 'generator runs up to 230 V 50 Hz');
  k.on = true; S.run(4);
  ok(/trip/.test(S.state(g.id).fault || ''), 'a 10 kVA set cannot DOL-start a 5.5 kW motor');
}
{
  const { doc, P, W } = mk();
  const sup = P('supply', 'SUP'), g = P('generator', 'G1', { kva: 30, mode: 'auto (remote start S1-S2)' }), a = P('ats', 'ATS', { tStart: 2, tBack: 5 }), l = P('load3', 'K', { kw: 10 });
  for (const n of ['L1', 'L2', 'L3', 'N']) { const c = n === 'N' ? 'blue' : 'brown'; W(sup, n, a, `I ${n}`, 10, c); W(g, n, a, `II ${n}`, 10, c); W(a, n, l, n, 10, c); }
  W(a, 'S1', g, 'S1', 1, 'red'); W(a, 'S2', g, 'S2', 1, 'red'); W(sup, 'PE', l, 'PE', 6, 'gy'); W(sup, 'PE', g, 'PE', 6, 'gy');
  const S = new PowerSim(doc); S.run(1);
  ok(near(S.state(l.id).V, 226, 6), 'ATS feeds the load from mains');
  sup.on = false; S.run(12);
  ok(S.state(g.id).ph === 'run' && near(S.state(l.id).V, 229, 6), 'mains failure: generator starts and takes the load');
  sup.on = true; S.run(30);
  ok(/mains/i.test(S.state(a.id).status) && S.state(g.id).ph === 'off', 'returns to mains and the generator stops');
}

// ---------------------------------------------------------------- solar off-grid and hybrid
{
  const { doc, P, W } = mk();
  const pv = P('pvstring', 'PV', { n: 3 }), cc = P('mppt', 'CC'), b = P('battery', 'BAT', { soc: 50 }), inv = P('offinv', 'INV'), l = P('load1', 'K', { kw: 1 });
  W(pv, '+', cc, 'PV+', 6, 'red'); W(pv, '−', cc, 'PV−', 6, 'black'); W(cc, 'BAT+', b, '+', 16, 'red'); W(cc, 'BAT−', b, '−', 16, 'black'); W(b, '+', inv, 'DC+', 35, 'red'); W(b, '−', inv, 'DC−', 35, 'black');
  W(inv, 'L', l, 'L'); W(inv, 'N', l, 'N', 2.5, 'blue'); W(inv, 'PE', l, 'PE', 2.5, 'gy');
  const S = new PowerSim(doc); S.run(20);
  ok(near(S.state(l.id).V, 230, 5) && S.state(cc.id).status && /charg/i.test(S.state(cc.id).status), 'off-grid: MPPT charges and the inverter feeds the load');
}
{
  const { doc, P, W } = mk();
  const sup = P('supply', 'SUP', { phases: 1 }), pv = P('pvstring', 'PV', { n: 10 }), h = P('hybrid', 'INV'), b = P('battery', 'BAT', { soc: 60 }), l = P('load1', 'K', { kw: 1 });
  W(sup, 'L', h, 'L'); W(sup, 'N', h, 'N', 2.5, 'blue'); W(sup, 'PE', h, 'PE', 2.5, 'gy'); W(pv, '+', h, 'PV+', 4, 'red'); W(pv, '−', h, 'PV−', 4, 'black'); W(b, '+', h, 'BAT+', 35, 'red'); W(b, '−', h, 'BAT−', 35, 'black');
  W(h, 'EPS L', l, 'L'); W(h, 'EPS N', l, 'N', 2.5, 'blue'); W(h, 'PE', l, 'PE', 2.5, 'gy');
  const S = new PowerSim(doc); S.run(20);
  ok(S.state(b.id).I < -10, 'hybrid charges the battery from surplus solar');
  sup.on = false; S.run(3);
  ok(near(S.state(l.id).V, 230, 5), 'hybrid backs up the load in a power cut');
  doc.env.time = 22; S.run(3);
  ok(near(S.state(l.id).V, 230, 5) && S.state(b.id).I > 0, 'at night the battery carries the load');
}

// ---------------------------------------------------------------- star-delta, VFD, transformers
{
  const { doc, P, W } = mk();
  const sup = P('supply', 'SUP'), km = P('contactor', 'KM', { amps: 25 }), ky = P('contactor', 'KY', { amps: 18, interlock: 'KD' }), kd = P('contactor', 'KD', { amps: 25, interlock: 'KY' }), t = P('timer', 'KT', { fn: 'star-delta', t: 4 }), m = P('motor3', 'M', { kw: 11, volts: '400Δ/690Y', link: 'none (6 wires out)', cable: 4 }), sel = P('selector', 'S');
  W(sup, 'L1', km, '1', 4); W(sup, 'L2', km, '3', 4); W(sup, 'L3', km, '5', 4); W(km, '2', m, 'U1', 4); W(km, '4', m, 'V1', 4); W(km, '6', m, 'W1', 4);
  W(sup, 'L1', kd, '1', 4); W(sup, 'L2', kd, '3', 4); W(sup, 'L3', kd, '5', 4); W(kd, '2', m, 'W2', 4); W(kd, '4', m, 'U2', 4); W(kd, '6', m, 'V2', 4);
  W(m, 'W2', ky, '1', 4); W(m, 'U2', ky, '3', 4); W(m, 'V2', ky, '5', 4); W(ky, '2', ky, '4', 4); W(ky, '4', ky, '6', 4);
  W(sup, 'L1', sel, '13', 1); W(sel, '14', km, 'A1', 1); W(sel, '14', t, 'A1', 1); W(t, 'A2', sup, 'N', 1, 'blue'); W(km, 'A2', sup, 'N', 1, 'blue');
  W(sel, '14', t, '17', 1); W(t, '18', ky, 'A1', 1); W(t, '28', kd, 'A1', 1); W(ky, 'A2', sup, 'N', 1, 'blue'); W(kd, 'A2', sup, 'N', 1, 'blue'); W(sup, 'PE', m, 'PE', 4, 'gy');
  const S = new PowerSim(doc); S.run(0.2); sel.at = 1; S.run(2);
  ok(S.state(ky.id).en && !S.state(kd.id).en, 'star contactor in during the start');
  S.run(4);
  ok(!S.state(ky.id).en && S.state(kd.id).en && S.state(m.id).rpm > 1400, 'changes over to delta and runs');
}
{
  const { doc, P, W } = mk();
  const sup = P('supply', 'SUP'), v = P('vfd', 'U1', { acc: 4 }), m = P('motor3', 'M', { kw: 4, link: 'star (Y)' }), s = P('selector', 'S');
  W(sup, 'L1', v, 'L1'); W(sup, 'L2', v, 'L2'); W(sup, 'L3', v, 'L3'); W(sup, 'PE', v, 'PE', 2.5, 'gy'); W(v, 'U', m, 'U1'); W(v, 'V', m, 'V1'); W(v, 'W', m, 'W1'); W(v, "PE'", m, 'PE', 2.5, 'gy');
  W(v, '+24', s, '13', 1); W(s, '14', v, 'DI1', 1);
  const S = new PowerSim(doc); S.run(0.5); s.at = 1; S.run(2);
  const r1 = S.state(m.id).rpm; S.run(4); const r2 = S.state(m.id).rpm;
  ok(r1 > 300 && r1 < 1000 && r2 > 1300, `VFD ramps the motor forward (${r1.toFixed(0)} → ${r2.toFixed(0)} rpm)`);
  ok(S.wireAmps(doc.wires[0].id) < 10, 'soft current from the supply during the ramp');
}
{
  const { doc, P, W } = mk();
  const sup = P('supply', 'SUP', { volts: '400/690', kva: 1600, earthing: 'TN-S' }), t = P('xfmr3', 'T1'), l = P('load3', 'K', { kw: 30 }), r = P('rod', 'E1', { ra: 5 });
  W(sup, 'L1', t, 'U', 16); W(sup, 'L2', t, 'V', 16); W(sup, 'L3', t, 'W', 16);
  for (const [a, b] of [['u', 'L1'], ['v', 'L2'], ['w', 'L3'], ['n', 'N']]) W(t, a, l, b, 16, a === 'n' ? 'blue' : 'brown');
  W(t, 'n', r, 'E', 16, 'gy'); W(r, 'E', l, 'PE', 16, 'gy');
  const S = new PowerSim(doc); S.run(0.3);
  ok(near(S.state(l.id).V, 228, 6), `690/400 V Dyn11 transformer feeds ${S.state(l.id).V.toFixed(1)} V`);
  ok(S.rotation(`${l.id}|L1`, `${l.id}|L2`, `${l.id}|L3`).ok, 'phase rotation correct through Dyn11');
}
{
  const { doc, P, W } = mk();
  const sup = P('supply', 'SUP'), t = P('xfmr1', 'T1'), psu = P('psu', 'PSU'), plc = P('plc', 'A1'), b = P('pb', 'S1'), l = P('lamp', 'E1', { v: 24, w: 5 });
  W(sup, 'L1', t, 'P1', 1); W(sup, 'L2', t, 'P2', 1); W(t, 'S1', l, 'L', 1); W(t, 'S2', l, 'N', 1);
  W(sup, 'L1', psu, 'L', 1); W(sup, 'N', psu, 'N', 1, 'blue'); W(psu, '+', plc, 'L+', 1, 'dblue'); W(psu, '−', plc, 'M', 1, 'white');
  W(psu, "+'", b, '13', 1, 'dblue'); W(b, '14', plc, 'I1', 1, 'dblue');
  const S = new PowerSim(doc); S.run(0.3);
  ok(near(S.state(l.id).V, 24, 1.5), '400/24 V control transformer');
  S.press(b.id, true); S.run(0.1); S.press(b.id, false); S.run(0.1);
  ok(S.state(plc.id).mem.Q1, 'PLC latch program sets Q1 from I1');
}

// ---------------------------------------------------------------- PLC language
{
  const prog = plcCompile('Q1 = (I1 | Q1) & !I2\nQ2 = TON(I3, 2)\nQ3 = I1 XOR I2');
  ok(!prog.errors.length, 'PLC program compiles');
  const mem = {}; const scan = (i1, i2, i3, dt = 0.1) => plcScan(prog, mem, [i1, i2, i3], dt);
  scan(1, 0, 0); scan(0, 0, 0);
  ok(mem.Q1 && mem.Q3 === false, 'seal-in holds after the start input drops');
  scan(0, 1, 0); ok(!mem.Q1, 'stop input breaks the seal');
  for (let i = 0; i < 15; i++) scan(0, 0, 1); ok(!mem.Q2, 'TON still timing at 1.5 s');
  for (let i = 0; i < 6; i++) scan(0, 0, 1); ok(mem.Q2, 'TON on after 2 s');
  ok(plcCompile('Q1 = (I1 &').errors.length === 1, 'syntax error reported');
}

if (fails) { console.log(`\n${fails} power test(s) failed`); process.exit(1); }
console.log('\npower tests passed');
