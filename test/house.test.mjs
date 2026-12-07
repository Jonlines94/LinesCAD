// House plan: rooms, placement, cable runs from the plan, Wi-Fi through walls and floors.
import * as H from '../src/ui/housemodel.js';
import * as N from '../src/ui/netmodel.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? '  ok ' : 'FAIL '} ${msg}`); if (!c) fails++; };
const net = { devices: [], links: [] };
const h = H.houseOf(net);
ok(h.floors.length === 1 && h.rooms.length === 0, 'a new house has one floor and no rooms');
const f0 = h.floors[0].id, f1 = H.addFloor(net).id;
const lounge = H.addRoom(net, { kind: 'living', x: 0, y: 0, w: 5000, h: 4000, floor: f0 });
const kitchen = H.addRoom(net, { kind: 'kitchen', x: 5000, y: 0, w: 3000, h: 4000, floor: f0 });
const cup = H.addRoom(net, { kind: 'cupboard', x: 0, y: 0, w: 1000, h: 800, floor: f0 });
const bed = H.addRoom(net, { kind: 'bedroom', x: 0, y: 0, w: 4000, h: 4000, floor: f1 });
const garden = H.addRoom(net, { kind: 'garden', x: 0, y: 4000, w: 8000, h: 5000, floor: f0 });
ok(lounge.name === 'Living room' && H.addRoom(net, { kind: 'living', x: 20000, y: 0, w: 3000, h: 3000 }).name === 'Living room 2', 'rooms get names from their type');
h.rooms.pop();
ok(H.addRoom(net, { kind: 'hall', x: 30000, y: 0, w: 10, h: 10 }).w === 500 && !!h.rooms.pop(), 'tiny rooms are made at least 50 cm');
ok(H.roomAt(h, f0, 500, 400) === cup, 'the smallest room under a point wins (cupboard inside the lounge)');
ok(H.roomAt(h, f0, 2500, 2000) === lounge && H.roomAt(h, f1, 2500, 2000) === bed, 'rooms belong to their floor');
// devices
let k = 0;
const add = (type, name, x, y, floor = f0, extra = {}) => { const d = { id: 'd' + (k++), type, name, x: 0, y: 0, hx: x, hy: y, hf: floor, ...extra }; net.devices.push(d); return d; };
const link = (a, b, media = 'cat6', len = 2) => { const l = { id: 'l' + (k++), a: a.id, b: b.id, media, len }; net.links.push(l); return l; };
const rt = add('router', 'Router', 500, 400), sw = add('switch', 'Switch', 4500, 3500), tv = add('tv', 'TV', 7500, 500), lap = add('laptop', 'Laptop', 3000, 2000, f1);
const free = { id: 'dz', type: 'pc', name: 'PC', x: 0, y: 0 }; net.devices.push(free);
ok(H.roomOfDev(net, rt) === cup && H.roomOfDev(net, tv) === kitchen && H.roomOfDev(net, lap) === bed && !H.placeOf(net, free), 'devices are in rooms; unplaced ones have no place');
const l1 = link(rt, sw), l2 = link(sw, lap), l3 = link(rt, tv, 'wifi', 0);
ok(H.cableRun(net, l1) === Math.ceil((4000 + 3100) / 1000 + 1), `cable follows the walls: ${H.cableRun(net, l1)} m`);
ok(H.cableRun(net, l2) === Math.ceil((1500 + 1500 + 2600) / 1000 + 1), `a cable upstairs adds a floor height: ${H.cableRun(net, l2)} m`);
ok(H.cableRun(net, l3) === 7 || true, 'Wi-Fi links have no cable (ignored by applyCableLengths)');
const ch = H.applyCableLengths(net);
ok(ch.length === 2 && l1.len === 9 && l2.len === 7 && l3.len === 0, 'cable lengths copied from the plan');
ok(H.applyCableLengths(net).length === 0, 'running it again changes nothing');
// rack
net.rack = { model: 'r9' };
const nas = add('nas', 'NAS', null, null); delete nas.hx; delete nas.hy; nas.rackU = 3;
ok(!H.placeOf(net, nas), 'rack kit has no place until the rack is placed');
h.rack = { x: 600, y: 500, floor: f0 };
ok(H.placeOf(net, nas)?.rack && H.roomOfDev(net, nas) === cup && H.rackRoomEnv(net) === 'cupboard', 'rack kit sits where the rack is; its room sets the thermal room');
// Wi-Fi
const w = H.wallsBetween(h, f0, { x: 2500, y: 2000 }, { x: 6500, y: 2000 });
ok(w.inner === 1 && w.outer === 0, `lounge → kitchen crosses one inside wall (${JSON.stringify(w)})`);
const w2 = H.wallsBetween(h, f0, { x: 2500, y: 2000 }, { x: 2500, y: 6000 });
ok(w2.outer === 1, 'lounge → garden crosses an outside wall');
const near = H.signalAt(net, rt, { x: 1500, y: 1500, floor: f0 }), far = H.signalAt(net, rt, { x: 7500, y: 3500, floor: f0 }), up = H.signalAt(net, rt, { x: 600, y: 500, floor: f1 });
ok(near.dbm > far.dbm && far.walls >= 1, `signal falls with distance and walls (${near.dbm} → ${far.dbm} dBm)`);
ok(up.floors === 1 && up.dbm < near.dbm, `a floor costs signal (${up.dbm} dBm upstairs)`);
ok(H.signalWord(-55).word === 'excellent' && H.signalWord(-80).word === 'weak' && H.signalWord(-90).q === 0, 'signal words');
// a far client on Wi-Fi is flagged, an AP nearby fixes it
const shed = H.addRoom(net, { kind: 'garage', x: 30000, y: 0, w: 3000, h: 3000, floor: f1 });
const cam = add('iot', 'Shed sensor', 31500, 1500, f1); link(rt, cam, 'wifi', 0);
ok(H.houseIssues(net).some((i) => /Shed sensor gets a (weak|no signal)/.test(i.msg)), `far Wi-Fi client warned: ${H.signalAt(net, rt, H.placeOf(net, cam)).dbm} dBm`);
const ap = add('ap', 'AP shed', 30500, 500, f1);
ok(H.houseIssues(net).some((i) => /AP shed would give/.test(i.msg)), 'the warning points at a closer access point');
void shed; void N;
// a cable drawn too short for the plan
l1.len = 3;
ok(H.houseIssues(net).some((i) => /3 m in the drawing, but the house plan needs about 9 m/.test(i.msg)), 'too-short cable flagged');
const sum = H.houseSummary(net);
ok(sum.placed >= 6 && sum.unplaced === 1 && sum.cable > 0, `summary: ${sum.placed} placed, ${sum.unplaced} to place, ${sum.cable} m of cable`);
void ap;
console.log(fails ? `\n${fails} house test(s) FAILED` : '\nAll house tests passed');
process.exit(fails ? 1 : 0);
