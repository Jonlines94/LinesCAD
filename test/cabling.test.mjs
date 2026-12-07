// Cable management: numbering, colours, tidy right-angled routes, the patch schedule.
import * as C from '../src/ui/cabling.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? '  ok ' : 'FAIL '} ${msg}`); if (!c) fails++; };
const net = { devices: [{ id: 'sw', type: 'switch', name: 'Switch' }, { id: 'pc', type: 'pc', name: 'PC' }, { id: 'ap', type: 'ap', name: 'AP' }, { id: 'ph', type: 'mobile', name: 'Phone' }], links: [] };
net.links.push({ id: 'l1', a: 'sw', b: 'pc', pa: 3, pb: 1, media: 'cat6', len: 5 }, { id: 'l2', a: 'sw', b: 'ap', pa: 4, pb: 1, media: 'cat6a', colour: 'yellow' }, { id: 'l3', a: 'ap', b: 'ph', media: 'wifi' });
const nos = C.cableNumbers(net);
ok(nos.get('l1') === 1 && nos.get('l2') === 2 && !nos.has('l3'), 'wired cables are numbered C1, C2; Wi-Fi is not');
net.links.push({ id: 'l4', a: 'sw', b: 'pc', media: 'cat6' }); net.links.splice(0, 1);
C.cableNumbers(net);
ok(net.links.find((l) => l.id === 'l2').no === 2 && net.links.find((l) => l.id === 'l4').no === 3, 'numbers stay with their cable; a new one takes the next free number');
ok(C.cableTag({ no: 7 }) === 'C7' && C.cableTag({ no: 7, label: 'Office-1' }) === 'Office-1', 'a label replaces the number on the tag');
ok(C.cableColour({ media: 'cat6', colour: 'yellow' }) === '#e8c22c' && C.cableColour({ media: 'cat6' }) !== '#e8c22c', 'colour override');
const rows = C.cableSchedule(net);
ok(rows.length === 2 && rows[0].from === 'Switch · 4' && rows[0].to === 'AP · 1' && rows[0].colour === 'Yellow', `schedule rows: ${JSON.stringify(rows.map((r) => [r.tag, r.from, r.to]))}`);
ok(C.scheduleText(net).split('\n').length === 2 && /^C2\tSwitch · 4\tAP · 1/.test(C.scheduleText(net)), 'copyable list');
C.renumberCables(net); ok(net.links.filter((l) => l.no).map((l) => l.no).join() === '1,2', 'renumber in order');
// routes: every segment horizontal or vertical, ends at the ports, leaves each port in its direction
const axisAligned = (pts) => pts.slice(1).every((p, i) => Math.abs(p[0] - pts[i][0]) < 1e-9 || Math.abs(p[1] - pts[i][1]) < 1e-9);
for (const [a, b, da, db] of [[[0, 0], [200, 300], 1, -1], [[0, 0], [200, 300], 1, 1], [[0, 0], [200, -300], 1, -1], [[0, 0], [10, -300], 1, -1], [[0, 0], [-120, 0], -1, -1]]) {
  const r = C.orthoRoute(a, b, da, db, 2);
  ok(axisAligned(r) && String(r[0]) === String(a) && String(r[r.length - 1]) === String(b) && Math.sign(r[1][1] - a[1]) === da, `route ${JSON.stringify([a, b, da, db])} → ${r.length - 1} straight runs`);
}
const r1 = C.orthoRoute([0, 0], [200, 300], 1, -1, 0), r2 = C.orthoRoute([0, 0], [200, 300], 1, -1, 3);
ok(JSON.stringify(r1) !== JSON.stringify(r2), 'lanes keep parallel cables apart');
ok(/Q/.test(C.roundedPath(r1)) && C.roundedPath(r1).startsWith('M0 0'), 'bends are rounded');
const m = C.midPoint([[0, 0], [0, 100], [100, 100]]); ok(m[0] === 0 && m[1] === 100, 'half way along the route');
console.log(fails ? `\n${fails} cabling test(s) FAILED` : '\nAll cabling tests passed');
process.exit(fails ? 1 : 0);
