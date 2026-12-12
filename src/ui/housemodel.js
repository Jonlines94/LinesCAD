// House plan: rooms drawn on a floor plan (mm, y down), devices placed in them, cable runs measured
// from the plan and an estimated Wi-Fi signal that loses strength through walls and floors.
// Data lives on the network: net.house = { floors: [{id, name}], rooms: [{id, name, kind, floor, x, y, w, h, pts?}], floorH }
// (a room drawn wall by wall keeps its corners in `pts` [[x, y]…]; x, y, w, h are then its bounding box)
// and on each placed device: d.hx, d.hy (mm), d.hf (floor id), d.mount (floor/desk/shelf/wall/ceiling), d.hz (mm above
// the floor). Rack-mounted kit sits where the rack is (net.house.rack).
import { spec } from './netmodel.js';

export const ROOM_KINDS = {
  living: { label: 'Living room', fill: '#f4d9a8', env: 'living' },
  kitchen: { label: 'Kitchen', fill: '#cfe7c4' },
  bedroom: { label: 'Bedroom', fill: '#d8d0f0', env: 'bedroom' },
  office: { label: 'Office / study', fill: '#c6dcf5', env: 'office' },
  bathroom: { label: 'Bathroom', fill: '#c4e6ec' },
  hall: { label: 'Hall / landing', fill: '#e8e1d6' },
  utility: { label: 'Utility', fill: '#dfe3e8' },
  cupboard: { label: 'Cupboard', fill: '#d9d2c5', env: 'cupboard' },
  garage: { label: 'Garage', fill: '#d4d6d9', env: 'garage' },
  loft: { label: 'Loft', fill: '#eadcc8', env: 'loft' },
  garden: { label: 'Garden / outside', fill: '#bfe0b0', outside: true },
};
export const GRID = 100; // snap: 10 cm
export const snap = (v, g = GRID) => Math.round(v / g) * g;

let k = 0;
const uid = (p) => `${p}${Date.now().toString(36)}${(k++).toString(36)}`;
export function houseOf(net) {
  const h = net.house ||= {};
  if (!h.floors?.length) h.floors = [{ id: 'f0', name: 'Ground floor' }];
  h.rooms ||= [];
  h.floorH ||= 2600;
  return h;
}
export function addFloor(net) {
  const h = houseOf(net), n = h.floors.length;
  const f = { id: uid('f'), name: n === 1 ? 'First floor' : n === 2 ? 'Second floor' : `Floor ${n}` };
  h.floors.push(f); return f;
}
export function addRoom(net, r) {
  const h = houseOf(net);
  const kind = ROOM_KINDS[r.kind] ? r.kind : 'living';
  const same = h.rooms.filter((x) => x.kind === kind).length;
  const room = { id: uid('rm'), floor: r.floor || h.floors[0].id, kind, name: r.name || (same ? `${ROOM_KINDS[kind].label} ${same + 1}` : ROOM_KINDS[kind].label), x: r.x, y: r.y, w: Math.max(GRID * 5, r.w || 0), h: Math.max(GRID * 5, r.h || 0) };
  if (r.pts?.length >= 3) setRoomPts(room, r.pts);
  h.rooms.push(room); return room;
}
export const floorIndex = (h, id) => Math.max(0, h.floors.findIndex((f) => f.id === id));
export const roomsOn = (h, floor) => h.rooms.filter((r) => r.floor === floor);

// ------------------------------------------------------------------ room shapes
// every room as its corners, clockwise on screen (y down); a plain rectangle has four
export const roomPts = (r) => (r.pts?.length >= 3 ? r.pts : [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]]);
export function setRoomPts(r, pts) {
  r.pts = pts.map(([x, y]) => [Math.round(x), Math.round(y)]);
  const xs = r.pts.map((p) => p[0]), ys = r.pts.map((p) => p[1]);
  r.x = Math.min(...xs); r.y = Math.min(...ys); r.w = Math.max(...xs) - r.x; r.h = Math.max(...ys) - r.y;
}
export function polyArea(pts) { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a) / 2; }
export const roomArea = (r) => (r.pts?.length >= 3 ? polyArea(r.pts) : r.w * r.h);
export function inRoom(r, x, y) {
  if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) return false;
  if (!(r.pts?.length >= 3)) return true;
  let inside = false; const P = r.pts;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i], [xj, yj] = P[j];
    // on an edge counts as inside (like the rectangle test)
    const cr = (xj - xi) * (y - yi) - (yj - yi) * (x - xi);
    if (Math.abs(cr) < 1e-6 * Math.hypot(xj - xi, yj - yi) + 1e-9 && x >= Math.min(xi, xj) - 1e-6 && x <= Math.max(xi, xj) + 1e-6 && y >= Math.min(yi, yj) - 1e-6 && y <= Math.max(yi, yj) + 1e-6) return true;
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// walls of a room: [{a, b, len}] from corner i to corner i+1
export function roomWalls(r) { const P = roomPts(r); return P.map((a, i) => { const b = P[(i + 1) % P.length]; return { i, a, b, len: Math.hypot(b[0] - a[0], b[1] - a[1]) }; }); }
// change one wall's length the way a builder would: everything beyond the wall's end slides along
// the wall's direction, so square corners stay square (an L-shaped room stays an L)
export function setWallLength(r, i, len) {
  const P = roomPts(r).map((p) => [...p]), n = P.length, a = P[i], b = P[(i + 1) % n];
  const L0 = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!(L0 > 0) || !(len > 0)) return false;
  const ux = (b[0] - a[0]) / L0, uy = (b[1] - a[1]) / L0, d = len - L0, cut = (b[0] - a[0]) * ux + (b[1] - a[1]) * uy - 1;
  for (let k = 0; k < n; k++) {
    if (k === i) continue;
    const pr = (P[k][0] - a[0]) * ux + (P[k][1] - a[1]) * uy;
    if (pr >= cut) { P[k][0] += ux * d; P[k][1] += uy * d; }
  }
  setRoomPts(r, P); return true;
}
// a point on a wall becomes a new corner (to make an L or a bay)
export function splitWall(r, i, at = 0.5) {
  const P = roomPts(r).map((p) => [...p]), a = P[i], b = P[(i + 1) % P.length];
  P.splice(i + 1, 0, [snap(a[0] + (b[0] - a[0]) * at), snap(a[1] + (b[1] - a[1]) * at)]);
  setRoomPts(r, P);
}
export function removeCorner(r, i) { const P = roomPts(r); if (P.length <= 3) return false; setRoomPts(r, P.filter((_, k) => k !== i)); return true; }
export function moveRoom(r, dx, dy) { r.x += dx; r.y += dy; if (r.pts) r.pts = r.pts.map(([x, y]) => [x + dx, y + dy]); }
// a point inside the room for its label (the centre of the bounding box if that is inside, else the
// middle of the widest horizontal run through the room)
export function roomLabelAt(r) {
  const c = [r.x + r.w / 2, r.y + r.h / 2]; if (inRoom(r, c[0], c[1])) return c;
  let best = c, bw = -1;
  for (let t = 0.1; t < 1; t += 0.1) {
    const y = r.y + r.h * t; let run = null;
    for (let x = r.x; x <= r.x + r.w; x += Math.max(50, r.w / 80)) {
      if (inRoom(r, x, y)) { run ||= [x, x]; run[1] = x; if (run[1] - run[0] > bw) { bw = run[1] - run[0]; best = [(run[0] + run[1]) / 2, y]; } } else run = null;
    }
  }
  return best;
}
// the smallest room under a point (a cupboard drawn inside a bedroom wins)
export function roomAt(h, floor, x, y) {
  let best = null, ba = 0;
  for (const r of roomsOn(h, floor)) if (inRoom(r, x, y)) { const a = roomArea(r); if (!best || a < ba) { best = r; ba = a; } }
  return best;
}

// ------------------------------------------------------------------ mounting
// how each kind of equipment is usually fitted, and at what height (mm above the floor)
export const MOUNTS = {
  floor: { label: 'On the floor', z: 0 },
  desk: { label: 'On a desk / table', z: 740 },
  shelf: { label: 'On a shelf / TV unit', z: 450 },
  wall: { label: 'On the wall', z: 1500 },
  ceiling: { label: 'On the ceiling', z: null },
};
const MOUNT_DEF = {
  ap: ['ceiling'], ap7: ['ceiling'], domecam: ['ceiling'], apout: ['wall', 2500], camera: ['wall', 2400], ptzcam: ['wall', 2700], doorbell: ['wall', 1300],
  tv: ['wall', 1100], thermostat: ['wall', 1500], wallport: ['wall', 300], alarm: ['wall', 1600], evcharger: ['wall', 1100], solar: ['wall', 1300], voip: ['desk'],
  ups: ['floor'], upsdc: ['shelf'], server: ['floor'], rackserver: ['floor'], storage4u: ['floor'], aitower: ['floor'], nas6: ['floor'], printer3d: ['desk'],
  satdish: ['wall', 4500], cellwan: ['shelf', 1600], ont10g: ['shelf', 1000], router7: ['shelf', 1000], mgig8: ['shelf', 1000],
  router: ['shelf', 1000], modem: ['shelf', 1000], mesh: ['shelf', 1000], hub: ['shelf', 1000], speaker: ['shelf', 1000], console: ['shelf'], streamer: ['shelf'], soundbar: ['shelf'],
  switch8m: ['shelf', 1000], poe8: ['shelf', 1000], uswitch: ['shelf', 1000], nas: ['shelf', 1000], nas2: ['shelf', 1000], plug: ['wall', 300],
};
export function mountOf(net, d) {
  const def = MOUNT_DEF[d.type] || ['desk'], mount = MOUNTS[d.mount] ? d.mount : def[0];
  const H = net.house?.floorH || 2600;
  const z0 = mount === 'ceiling' ? H - 60 : mount === def[0] && def[1] != null ? def[1] : MOUNTS[mount].z;
  const z = d.hz != null && d.hz !== '' && Number.isFinite(+d.hz) ? Math.max(0, Math.min(H, +d.hz)) : z0;
  return { mount, z, label: MOUNTS[mount].label };
}
// where a device is on the plan: its own spot, or the rack's spot for rack-mounted kit
export function placeOf(net, d) {
  const h = net.house; if (!h) return null;
  if (d.rackU && net.rack?.model && h.rack && d.hx == null) return { x: h.rack.x, y: h.rack.y, z: 1000, floor: h.rack.floor, rack: true, mount: 'rack' };
  if (d.hx == null || d.hy == null) return null;
  const m = mountOf(net, d);
  return { x: +d.hx, y: +d.hy, z: m.z, mount: m.mount, floor: d.hf || h.floors?.[0]?.id };
}
export function roomOfDev(net, d) { const p = placeOf(net, d); return p ? roomAt(net.house, p.floor, p.x, p.y) : null; }
export const placeable = (d) => !spec(d).wan || d.type === 'modem' || !!spec(d).ont || !!spec(d).physical;

// ------------------------------------------------------------------ cables
// Cables follow the walls (so along x then y, not straight through rooms), go up a floor height
// between storeys, drop from each end's mounting height to the skirting (a ceiling access point's
// cable runs in the ceiling void, so only a short drop), plus 1 m slack. Rounded up to the whole metre.
export function cableRun(net, l) {
  const by = (id) => net.devices.find((d) => d.id === id);
  const a = by(l.a), b = by(l.b); if (!a || !b) return null;
  const pa = placeOf(net, a), pb = placeOf(net, b); if (!pa || !pb) return null;
  const h = net.house, floors = Math.abs(floorIndex(h, pa.floor) - floorIndex(h, pb.floor));
  if (pa.rack && pb.rack) return 1; // patch lead inside the rack
  const mm = Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y) + floors * h.floorH + dropOf(h, pa) + dropOf(h, pb);
  return Math.max(1, Math.ceil(mm / 1000 + 1));
}
// vertical run from a device to where the cable runs (skirting, or the ceiling void for ceiling kit)
export const dropOf = (h, p) => (p.rack ? 1000 : p.mount === 'ceiling' ? 300 : Math.max(0, p.z || 0));
// set every wired cable's length from the plan; returns the links that changed
export function applyCableLengths(net) {
  const changed = [];
  for (const l of net.links) {
    if (l.media === 'wifi') continue;
    const m = cableRun(net, l); if (m == null) continue;
    if (+l.len !== m) { l.len = m; changed.push(l); }
  }
  return changed;
}

// ------------------------------------------------------------------ Wi-Fi (estimate)
// Log-distance path loss at 5 GHz: ~46 dB at 1 m, exponent 2.2 indoors, plus ~4 dB for each inside
// wall, ~10 dB for an outside wall and ~15 dB per floor. Real walls vary a lot (brick, foil-backed
// plasterboard, glass), so treat the result as a rough guide.
export const WIFI = { tx: 20, at1m: 46, n: 2.2, wall: 4, outer: 10, floor: 15 };
// walls between two points on one floor: count each time the room under the line changes
export function wallsBetween(h, floor, p, q) {
  const len = Math.hypot(q.x - p.x, q.y - p.y), n = Math.max(1, Math.ceil(len / 100));
  let inner = 0, outer = 0, prev = roomAt(h, floor, p.x, p.y);
  for (let i = 1; i <= n; i++) {
    const t = i / n, r = roomAt(h, floor, p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
    if (r !== prev) {
      const out = !r || !prev || ROOM_KINDS[r.kind]?.outside || ROOM_KINDS[prev.kind]?.outside;
      if (out) outer++; else inner++;
      prev = r;
    }
  }
  return { inner, outer };
}
export function signalAt(net, ap, at) {
  const h = net.house, pa = placeOf(net, ap); if (!pa) return null;
  const floors = Math.abs(floorIndex(h, pa.floor) - floorIndex(h, at.floor));
  const dz = floors * h.floorH + (at.z ?? 1000) - (pa.z ?? 1000);
  const d = Math.max(1, Math.hypot(at.x - pa.x, at.y - pa.y, dz) / 1000);
  // walls are counted on the receiver's floor along the straight line
  const w = wallsBetween(h, at.floor, { x: pa.x, y: pa.y }, at);
  const loss = WIFI.at1m + 10 * WIFI.n * Math.log10(d) + w.inner * WIFI.wall + w.outer * WIFI.outer + floors * WIFI.floor;
  return { dbm: Math.round(WIFI.tx - loss), m: d, walls: w.inner + w.outer, floors };
}
export const accessPoints = (net) => net.devices.filter((d) => spec(d).ap && placeOf(net, d) && d.wifiOff !== true);
export function bestSignal(net, at) {
  let best = null;
  for (const ap of accessPoints(net)) { const s = signalAt(net, ap, at); if (s && (!best || s.dbm > best.dbm)) best = { ...s, ap }; }
  return best;
}
export function signalWord(dbm) {
  if (dbm == null) return { word: 'no signal', q: 0 };
  if (dbm >= -60) return { word: 'excellent', q: 4 };
  if (dbm >= -67) return { word: 'good', q: 3 };
  if (dbm >= -75) return { word: 'fair', q: 2 };
  if (dbm >= -85) return { word: 'weak', q: 1 };
  return { word: 'no signal', q: 0 };
}

// ------------------------------------------------------------------ checks
export function houseIssues(net) {
  const h = net.house; if (!h?.rooms?.length) return [];
  const out = [], by = new Map(net.devices.map((d) => [d.id, d]));
  for (const l of net.links) {
    if (l.media !== 'wifi') continue;
    const a = by.get(l.a), b = by.get(l.b); if (!a || !b) continue;
    const ap = spec(a).ap ? a : b, cl = ap === a ? b : a;
    const pc = placeOf(net, cl); if (!pc || !placeOf(net, ap)) continue;
    const s = signalAt(net, ap, pc), best = bestSignal(net, pc);
    if (s.dbm < -75) {
      const better = best && best.ap !== ap && best.dbm >= -67 ? ` — ${best.ap.name} would give ${best.dbm} dBm` : ' — move the access point closer or add one in that part of the house';
      out.push({ level: 'warn', msg: `${cl.name} gets a ${signalWord(s.dbm).word} Wi-Fi signal from ${ap.name} (about ${s.dbm} dBm through ${s.walls} wall${s.walls === 1 ? '' : 's'}${s.floors ? ` and ${s.floors} floor${s.floors > 1 ? 's' : ''}` : ''})${better}`, ids: [cl.id, l.id] });
    }
  }
  for (const l of net.links) {
    if (l.media === 'wifi') continue;
    const m = cableRun(net, l);
    if (m != null && l.len && m > +l.len + 2) out.push({ level: 'warn', msg: `The cable ${by.get(l.a)?.name} ↔ ${by.get(l.b)?.name} is ${l.len} m in the drawing, but the house plan needs about ${m} m`, ids: [l.id] });
  }
  return out;
}
// the room the rack (or the busiest machine) is in sets the thermal room, when its kind has one
export function rackRoomEnv(net) {
  const h = net.house; if (!h?.rack) return null;
  const r = roomAt(h, h.rack.floor, h.rack.x, h.rack.y);
  return r ? ROOM_KINDS[r.kind]?.env || null : null;
}
export function houseSummary(net) {
  const h = net.house; if (!h) return null;
  const placed = net.devices.filter((d) => placeable(d) && placeOf(net, d));
  const rooms = h.rooms.map((r) => ({ r, devs: placed.filter((d) => roomOfDev(net, d) === r) }));
  const cable = net.links.reduce((s, l) => s + (l.media !== 'wifi' ? cableRun(net, l) || 0 : 0), 0);
  return { rooms, placed: placed.length, unplaced: net.devices.filter((d) => placeable(d) && !placeOf(net, d)).length, cable };
}
