// Electronics models: network rules (cable limits, ports, PoE, spanning tree, addressing, trace) and
// the circuit simulator (DC operating points and real-time transients against textbook results).
import * as N from '../src/ui/netmodel.js';
import * as C from '../src/ui/circmodel.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? '  ok ' : 'FAIL '} ${msg}`); if (!c) fails++; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---------------------------------------------------------------- network
{
  ok(N.cableMax('cat6', 40).mbps === 10000 && N.cableMax('cat6', 80).mbps === 5000 && N.cableMax('cat6', 120).mbps === 0, 'Cat6: 10G ≤ 55 m, 5G ≤ 100 m, nothing beyond');
  ok(N.cableMax('cat5e', 90).mbps === 2500 && N.cableMax('fibre', 1000).mbps === 1000 && N.cableMax('os2', 9000).mbps === 10000, 'Cat5e 2.5G, OM4 1G past 400 m, OS2 10 km');

  const dev = (id, type, x = {}) => ({ id, type, name: id, x: 0, y: 0, ...x });
  const net = { devices: [dev('isp', 'internet'), dev('ont', 'modem'), dev('rt', 'router'), dev('sw', 'poeswitch'), dev('ap', 'ap'), dev('cam', 'camera'), dev('pc', 'pc')], links: [] };
  const link = (a, b, media, len) => { const A = net.devices.find((d) => d.id === a), B = net.devices.find((d) => d.id === b); const l = { id: `${a}-${b}`, a, b, media, len }; if (media !== 'wifi') { l.pa = N.freePort(net, A, media, B, l); l.pb = N.freePort(net, B, media, A, l); } net.links.push(l); return l; };
  link('isp', 'ont', 'os2', 1500);
  const wan = link('ont', 'rt', 'cat6', 2);
  ok(wan.pb === 5, 'router takes the ONT on its WAN port (5)');
  const up = link('rt', 'sw', 'cat6', 3);
  ok(up.pa !== 5, 'LAN gear never lands on the WAN port');
  link('sw', 'ap', 'cat6', 30); link('sw', 'cam', 'cat6', 60); link('sw', 'pc', 'cat6', 10);
  ok(N.linkSpeed(net, net.links.find((l) => l.b === 'cam')).mbps === 100, 'camera link negotiates down to its 100 Mb/s port');
  ok(N.linkSpeed(net, net.links.find((l) => l.b === 'ap')).mbps === 1000, 'AP (2.5G) on a 1G switch port runs at 1G');
  N.autoAddress(net);
  const pc = net.devices.find((d) => d.id === 'pc');
  ok(pc.ip === '192.168.1.100' && pc.gw === '192.168.1.1', `DHCP-style address for the PC (${pc.ip} via ${pc.gw})`);
  ok(!net.devices.find((d) => d.id === 'ont').ip, 'nothing on the WAN side gets a LAN address');
  let iss = N.netIssues(net);
  ok(!iss.some((i) => i.level === 'err'), 'clean network has no errors: ' + iss.filter((i) => i.level === 'err').map((i) => i.msg).join('; '));
  const tr = N.tracePath(net, 'pc', 'isp');
  ok(tr && tr.devs.join('>') === 'pc>sw>rt>ont>isp' && tr.notes.some((n) => /NAT/.test(n)), 'trace PC → Internet through NAT');
  // PoE: over-budget and over-per-port
  const big = { ...net, devices: [...net.devices, ...Array.from({ length: 12 }, (_, i) => dev(`ap${i}`, 'ap'))], links: [...net.links] };
  for (let i = 0; i < 12; i++) big.links.push({ id: `p${i}`, a: 'sw', b: `ap${i}`, media: 'cat6', pa: 5 + i, pb: 1, len: 10 });
  ok(N.netIssues(big).some((i) => /exceeds its 150 W budget/.test(i.msg)), '13 × 15 W APs + camera exceed a 150 W PoE budget');
  // a loop through an unmanaged switch is a broadcast storm; through managed switches it is blocked
  const loop = { devices: [dev('a', 'switch'), dev('b', 'switch'), dev('c', 'uswitch')], links: [] };
  loop.links.push({ id: 'ab', a: 'a', b: 'b', media: 'cat6', pa: 1, pb: 1 }, { id: 'bc', a: 'b', b: 'c', media: 'cat6', pa: 2, pb: 1 }, { id: 'ca', a: 'c', b: 'a', media: 'cat6', pa: 2, pb: 2 });
  ok(N.netIssues(loop).some((i) => /broadcast storm/.test(i.msg)), 'loop with an unmanaged switch → broadcast storm');
  loop.devices[2].type = 'switch';
  const st = N.spanningTree(loop);
  ok(st.blocked.size === 1 && !st.storms.length, 'all-managed loop → spanning tree blocks one link');
  // cable too long / wrong port kind
  const bad = { devices: [dev('x', 'switch'), dev('y', 'pc')], links: [{ id: 'xy', a: 'x', b: 'y', media: 'cat6', pa: 1, pb: 1, len: 130 }] };
  ok(N.netIssues(bad).some((i) => /no link/.test(i.msg)), '130 m of Cat6 → no link');
  bad.links[0] = { id: 'xy', a: 'x', b: 'y', media: 'fibre', pa: 25, pb: 1, len: 10 };
  ok(N.netIssues(bad).some((i) => /cannot plug into it/.test(i.msg)), 'fibre into a PC\'s RJ45 port is flagged');
}

// ---------------------------------------------------------------- circuits
let X = 0;
function build(spec, nets) {
  const parts = spec.map(([id, type, o]) => ({ id, type, name: id, x: (X += 1000), y: 0, rot: 0, value: C.PARTS[type].value, ...(C.PARTS[type].extra || {}), ...o }));
  const byId = Object.fromEntries(parts.map((p) => [p.id, p])), wires = []; let h = 0;
  for (const list of Object.values(nets)) { h++; const hub = [-50000 - h * 7, 50000 + h * 13]; for (const [id, k] of list) wires.push({ pts: [C.pinPos(byId[id])[k], hub] }); }
  return { parts, wires };
}
{
  // 9 V PP3 + 330 Ω + red LED ≈ (9 − 2.0) / (330 + 1.7 + 10) ≈ 20 mA
  const c = build([['B', 'battery', { cell: 'pp3' }], ['G', 'ground'], ['R', 'resistor', { value: '330' }], ['D', 'led', { value: 'red' }]],
    { p: [['B', 0], ['R', 0]], m: [['R', 1], ['D', 0]], g: [['D', 1], ['B', 1], ['G', 0]] });
  const r = C.simulate(c);
  ok(r.ok && near(r.parts.get('D').i, 0.0206, 0.001), `LED current ${(r.parts.get('D').i * 1e3).toFixed(2)} mA ≈ 20.6 mA`);
  ok(near(r.parts.get('D').v, 2.0, 0.1), `red LED drops ≈ 2.0 V at 20 mA: ${r.parts.get('D').v.toFixed(2)} V`);
  // no resistor: the LED burns and the PP3 is overloaded
  const c2 = build([['B', 'battery', { cell: 'pp3' }], ['G', 'ground'], ['D', 'led', { value: 'red' }]], { p: [['B', 0], ['D', 0]], g: [['D', 1], ['B', 1], ['G', 0]] });
  ok(C.simulate(c2).warnings.some((w) => /burn out/.test(w.msg)), 'LED straight across 9 V → burns out');
  // resistor dissipation over its rating
  const c3 = build([['V', 'vcc', { value: '12' }], ['G', 'ground'], ['R', 'resistor', { value: '100' }]], { p: [['V', 0], ['R', 0]], g: [['R', 1], ['G', 0]] });
  ok(C.simulate(c3).warnings.some((w) => /over its 0.25 W rating/.test(w.msg)), '12 V across 100 Ω (1.44 W) overloads a ¼ W resistor');
  // RC charge: τ = 10 kΩ · 100 µF = 1 s → 63.2 %
  const rc = build([['V', 'vcc', { value: '5' }], ['G', 'ground'], ['R', 'resistor', { value: '10k' }], ['Cx', 'ecap', { value: '100u' }]], { p: [['V', 0], ['R', 0]], m: [['R', 1], ['Cx', 0]], g: [['Cx', 1], ['G', 0]] });
  const t = C.transient(rc, 1);
  ok(near(t.parts.get('Cx').v, 5 * (1 - Math.exp(-1)), 0.02), `RC charge after one τ: ${t.parts.get('Cx').v.toFixed(3)} V ≈ 3.161 V`);
  // 555 astable: f = 1.44 / ((1k + 2·10k)·10µ) = 6.86 Hz
  const a = build([['B', 'battery', {}], ['G', 'ground'], ['U', 'timer'], ['RA', 'resistor', { value: '1k' }], ['RB', 'resistor', { value: '10k' }], ['Ct', 'ecap', { value: '10u' }]],
    { vcc: [['B', 0], ['U', 7], ['U', 3], ['RA', 0]], gnd: [['B', 1], ['G', 0], ['U', 0], ['Ct', 1]], dis: [['U', 6], ['RA', 1], ['RB', 0]], thr: [['U', 5], ['U', 1], ['RB', 1], ['Ct', 0]] });
  const sim = new C.LiveSim(a); let last = null; const rises = []; let vmin = 9, vmax = 0;
  for (let i = 0; i < 200; i++) { const r = sim.run(0.01); const o = r.parts.get('U').out; if (o && last === false) rises.push(r.t); last = o; if (r.t > 0.5) { const v = r.parts.get('Ct').v; vmin = Math.min(vmin, v); vmax = Math.max(vmax, v); } }
  const f = (rises.length - 1) / (rises.at(-1) - rises[0]);
  ok(near(f, 6.86, 0.35), `555 astable runs at ${f.toFixed(2)} Hz (datasheet formula 6.86 Hz)`);
  ok(near(vmin, 3, 0.25) && near(vmax, 6, 0.25), `timing capacitor swings ⅓–⅔ V CC: ${vmin.toFixed(2)}–${vmax.toFixed(2)} V`);
  // NPN switch saturates
  const q = build([['V', 'vcc', { value: '5' }], ['G', 'ground'], ['RB', 'resistor', { value: '1k' }], ['Q', 'npn', {}], ['RC', 'resistor', { value: '220' }], ['D', 'led', { value: 'green' }]],
    { v: [['V', 0], ['RB', 0], ['RC', 0]], b: [['RB', 1], ['Q', 0]], c: [['Q', 1], ['D', 1]], a: [['RC', 1], ['D', 0]], g: [['Q', 2], ['G', 0]] });
  const rq = C.simulate(q).parts.get('Q');
  ok(rq.sat && rq.v < 0.2 && near(rq.vbe, 0.72, 0.08), `2N2222 saturates: V CE ${rq.v.toFixed(3)} V, V BE ${rq.vbe.toFixed(2)} V`);
  // motor spins up to its no-load speed; relay pulls in and lights a bulb
  const m = build([['V', 'vcc', { value: '6' }], ['G', 'ground'], ['M', 'motor', { value: '6V' }]], { v: [['V', 0], ['M', 0]], g: [['M', 1], ['G', 0]] });
  const rm = C.transient(m, 1).parts.get('M');
  ok(rm.rpm > 7000 && rm.rpm < 12000 && rm.i < 0.25, `130 motor at 6 V: ${Math.round(rm.rpm)} rpm, ${(rm.i * 1e3).toFixed(0)} mA no-load`);
  const k = build([['V', 'vcc', { value: '5' }], ['V2', 'vcc', { value: '12' }], ['G', 'ground'], ['K', 'relay', { value: '5V' }], ['L', 'lamp', { value: '12V 5W' }]],
    { v: [['V', 0], ['K', 0]], g: [['K', 1], ['G', 0], ['L', 1]], v12: [['V2', 0], ['K', 2]], no: [['K', 3], ['L', 0]] });
  const rk = C.transient(k, 0.5);
  ok(rk.parts.get('K').on && near(rk.parts.get('L').p, 5, 0.3), `relay energised; 12 V 5 W bulb draws ${rk.parts.get('L').p.toFixed(2)} W`);
  ok(C.spiceNetlist(a, 't').includes('.tran'), 'SPICE export of a timing circuit carries .tran');
  ok(C.nearestE(4600) === 4700 && C.nearestE(1150) === 1200, 'E12 suggestions');
}

if (fails) { console.log(`\n${fails} electronics test(s) failed`); process.exit(1); }
console.log('\nelectronics tests passed');
