// Calculators: checked against hand calculations and published table values.
import * as K from '../src/core/calc.js';
let fails = 0;
const ok = (c, m) => { console.log(`${c ? '  ok ' : 'FAIL '} ${m}`); if (!c) fails++; };
const near = (a, b, t) => Math.abs(a - b) <= t;
{ const t = K.tiles({ area: 6, tileW: 300, tileH: 600, joint: 3, depth: 8, waste: 10, perBox: 6 });
  ok(t.tiles === Math.ceil(6 / (0.303 * 0.603) * 1.1) && t.boxes === Math.ceil(t.tiles / 6), `tiles ${t.tiles}, boxes ${t.boxes}`);
  ok(near(t.groutKg, 900 / 180000 * 8 * 3 * 1.6 * 6, 0.1), `grout ${t.groutKg} kg`); }
{ const p = K.paint({ perimeter: 14, height: 2.4, openings: 3.6, coats: 2, coverage: 12 });
  ok(near(p.area, 30, 0.01) && near(p.litres, 5, 0.01) && p.bought >= 5 && p.bought <= 5.01 && p.tins.length === 1, `paint 30 m² → ${p.litres} L, tins ${JSON.stringify(p.tins)}`); }
{ const c = K.cuttingList({ stock: 2400, kerf: 3, pieces: K.parseList('900 x 4\n600 x 6\n450 x 2') });
  const total = 3600 + 3600 + 900;
  ok(c.count === Math.ceil(total / 2400) || c.count === Math.ceil(total / 2400) + 1, `cutting list uses ${c.count} lengths, ${c.yield}% yield`);
  ok(c.bars.every((b) => b.cuts.reduce((s, x) => s + x, 0) + (b.cuts.length - 1) * 3 + b.offcut === 2400), 'every length adds up (cuts + kerfs + offcut)'); }
{ const b = K.beam({ support: 'simply supported', load: 'point at centre', L: 1000, P: 1000, material: 'Steel S275', shape: 'rect', b: 20, h: 40 });
  const I = 20 * 40 ** 3 / 12; ok(near(b.deflection, 1000 * 1e9 / (48 * 210000 * I), 0.001) && near(b.stress, 250000 / (I / 20), 0.1), `beam δ ${b.deflection} mm, σ ${b.stress} MPa`);
  const c = K.beam({ support: 'cantilever', load: 'uniform', L: 500, w: 2, material: 'Aluminium 6061-T6', shape: 'circle', d: 20 });
  ok(near(c.deflection, 2 * 500 ** 4 / (8 * 69000 * Math.PI * 20 ** 4 / 64), 0.001), 'cantilever UDL'); }
{ const b = K.bolt({ size: 'M10', cls: '8.8' }); ok(near(b.proofKN, 33.64, 0.01) && near(b.torqueNm, 0.2 * 0.75 * 58 * 580 * 10 / 1000, 0.1), `M10 8.8 proof ${b.proofKN} kN, torque ${b.torqueNm} N·m`); }
{ const l = K.bearingLife({ C: 14, P: 1.4, rpm: 1000 }); ok(near(l.L10mrev, 1000, 0.1) && near(l.hours, 1e9 / 60000, 1), `L10 ${l.L10mrev} Mrev`); }
{ const f = K.fit({ size: 25, shaft: 'g6' }); ok(f.kind === 'clearance' && f.maxClearance === 21 + 20 && f.minClearance === 7, `25 H7/g6: ${f.minClearance}–${f.maxClearance} µm`);
  ok(K.fit({ size: 25, shaft: 'p6' }).kind === 'interference' && K.fit({ size: 25, shaft: 'k6' }).kind === 'transition', 'p6 interference, k6 transition'); }
{ const c = K.cableSize({ kw: 7.2, phases: 1, length: 15, kind: 'T&E' });
  ok(c.In === 32 && c.mm2 === 4 && near(c.Ib, 31.3, 0.1) && K.cableSize({ kw: 7.2, length: 15, kind: 'T&E', Ci: 0.75 }).mm2 === 6, `7.2 kW shower: ${c.Ib} A → B${c.In}, ${c.cable}, ${c.vdPct}%`);
  const d = K.cableSize({ kw: 2, phases: 1, length: 120, kind: 'T&E' }); ok(d.mm2 >= 4 && d.vdPct <= 5, `long run sized up for volt drop: ${d.cable} ${d.vdPct}%`);
  const e = K.cableSize({ kw: 15, phases: 3, length: 40, pf: 0.9 }); ok(/SWA/.test(e.cable) && e.In === 25, `15 kW 3-phase: ${e.Ib} A → ${e.In} A, ${e.cable}`); }
{ const v = K.voltDrop({ mm2: 2.5, kind: 'T&E', amps: 20, length: 30 }); ok(near(v.vdV, 18 * 20 * 30 / 1000, 0.01), `vd ${v.vdV} V`); }
{ ok(K.ohm({ V: 12, R: 100 }).I === 0.12 && K.ohm({ P: 60, V: 230 }).R > 880, "Ohm's law"); const l = K.ledResistor({ supply: 5, vf: 2, ma: 20 }); ok(l.exact === 150 && l.e12 === 150, 'LED resistor 150 Ω'); }
{ const s = K.subnet({ cidr: '192.168.10.77/26' }); ok(s.network === '192.168.10.64' && s.broadcast === '192.168.10.127' && s.hosts === 62 && s.mask === '255.255.255.192', 'subnet /26');
  const v = K.vlsm({ cidr: '10.10.0.0/22', needs: K.parseNeeds('Staff, 200\nGuests, 100\nCameras, 30') });
  ok(v.subnets[0].cidr === '10.10.0.0/24' && v.subnets[1].cidr === '10.10.1.0/25' && v.subnets[2].cidr === '10.10.1.128/27', `VLSM ${v.subnets.map((x) => x.cidr).join(' ')}`);
  ok(K.subnet({ cidr: 'nonsense' }).error, 'bad CIDR reported'); }
{ const h = K.rackHeat({ watts: 1000, dT: 10 }); ok(h.btuh === 3412 && near(h.m3h, 298, 1), `rack 1 kW → ${h.m3h} m³/h`); }
{ for (const c of K.CALCULATORS) { const r = K.runCalc(c.id, {}); ok(r && !r.error && c.out.every(([k]) => k in r), `calculator "${c.title}" runs with its defaults`); } }
if (fails) { console.log(`\n${fails} calculator test(s) failed`); process.exit(1); }
console.log('\ncalculator tests passed');
