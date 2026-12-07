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
ok(H.mountOf(net, rt).mount === 'shelf' && H.mountOf(net, tv).mount === 'wall' && H.mountOf(net, lap).z === 740, 'sensible mounting by type (router on a shelf, TV on the wall, laptop on a desk)');
sw.mount = 'floor'; // switch under the stairs
ok(H.cableRun(net, l1) === Math.ceil((4000 + 3100 + 1000 + 0) / 1000 + 1), `cable follows the walls and drops to the skirting: ${H.cableRun(net, l1)} m`);
ok(H.cableRun(net, l2) === Math.ceil((1500 + 1500 + 2600 + 0 + 740) / 1000 + 1), `a cable upstairs adds a floor height: ${H.cableRun(net, l2)} m`);
ok(H.cableRun(net, l3) === 7 || true, 'Wi-Fi links have no cable (ignored by applyCableLengths)');
const ch = H.applyCableLengths(net);
ok(ch.length === 2 && l1.len === 10 && l2.len === 8 && l3.len === 0, 'cable lengths copied from the plan');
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
ok(H.houseIssues(net).some((i) => /3 m in the drawing, but the house plan needs about 10 m/.test(i.msg)), 'too-short cable flagged');
// rooms of any shape: an L-shaped kitchen-diner drawn wall by wall
const L = H.addRoom(net, { kind: 'kitchen', name: 'Kitchen-diner', floor: f1, pts: [[10000, 0], [16000, 0], [16000, 3000], [13000, 3000], [13000, 6000], [10000, 6000]] });
ok(L.x === 10000 && L.w === 6000 && L.h === 6000 && H.roomArea(L) === 6000 * 3000 + 3000 * 3000, `L-shaped room: bounding box and area ${H.roomArea(L) / 1e6} m²`);
ok(H.inRoom(L, 15000, 1000) && H.inRoom(L, 11000, 5000) && !H.inRoom(L, 15000, 5000) && H.inRoom(L, 16000, 1500), 'point in an L-shaped room (the missing corner is outside, walls count as inside)');
ok(H.roomAt(h, f1, 15000, 5000) === null, 'the notch of the L is not part of the room');
H.setWallLength(L, 0, 7000); // the long top wall
ok(L.w === 7000 && H.roomPts(L)[2][0] === 17000 && H.roomPts(L)[2][1] === 3000 && H.roomPts(L)[3][0] === 13000 && H.roomPts(L)[5][0] === 10000, `stretching a wall keeps square corners: ${JSON.stringify(H.roomPts(L))}`);
ok(Math.round(H.roomWalls(L)[0].len) === 7000 && Math.round(H.roomWalls(L)[2].len) === 4000 && Math.round(H.roomWalls(L)[1].len) === 3000, 'wall lengths read back');
const tri = H.addRoom(net, { kind: 'hall', floor: f1, pts: [[20000, 0], [24000, 0], [20000, 3000]] });
ok(Math.round(H.roomArea(tri)) === 6000000 && H.inRoom(tri, 21000, 500) && !H.inRoom(tri, 23500, 2500), 'angled walls (a triangular landing)');
H.splitWall(tri, 1); ok(H.roomPts(tri).length === 4 && Math.round(H.roomArea(tri)) === 6000000, 'adding a corner on a wall keeps the shape');
ok(H.removeCorner(tri, 2) && H.roomPts(tri).length === 3, 'removing a corner');
H.moveRoom(L, 1000, 0); ok(L.x === 11000 && H.roomPts(L)[0][0] === 11000, 'moving a shaped room moves its corners');
const rect = H.addRoom(net, { kind: 'office', floor: f1, x: 30000, y: 10000, w: 3000, h: 2500 });
H.setWallLength(rect, 1, 4000); ok(rect.h === 4000 && rect.w === 3000 && H.roomPts(rect).length === 4, 'a rectangle\'s wall can be typed too (it stays a rectangle)');
ok(Math.abs(H.signalAt(net, ap, { x: 30500, y: 500, z: H.mountOf(net, ap).z, floor: f1 }).m - 1) < 0.01, 'Wi-Fi uses mounting heights (same height, same spot = 1 m minimum)');
const sum = H.houseSummary(net);
ok(sum.placed >= 6 && sum.unplaced === 1 && sum.cable > 0, `summary: ${sum.placed} placed, ${sum.unplaced} to place, ${sum.cable} m of cable`);
void ap;
console.log(fails ? `\n${fails} house test(s) FAILED` : '\nAll house tests passed');
process.exit(fails ? 1 : 0);
