// House plan: rooms drawn on a floor plan (mm, y down), devices placed in them, cable runs measured
// from the plan and an estimated Wi-Fi signal that loses strength through walls and floors.
// Data lives on the network: net.house = { floors: [{id, name}], rooms: [{id, name, kind, floor, x, y, w, h}], floorH }
// and on each placed device: d.hx, d.hy (mm), d.hf (floor id). Rack-mounted kit sits where the rack is (net.house.rack).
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
  const room = { id: uid('rm'), floor: r.floor || h.floors[0].id, kind, name: r.name || (same ? `${ROOM_KINDS[kind].label} ${same + 1}` : ROOM_KINDS[kind].label), x: r.x, y: r.y, w: Math.max(GRID * 5, r.w), h: Math.max(GRID * 5, r.h) };
  h.rooms.push(room); return room;
}
export const floorIndex = (h, id) => Math.max(0, h.floors.findIndex((f) => f.id === id));
export const roomsOn = (h, floor) => h.rooms.filter((r) => r.floor === floor);
export const inRoom = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
// the smallest room under a point (a cupboard drawn inside a bedroom wins)
export function roomAt(h, floor, x, y) {
  let best = null;
  for (const r of roomsOn(h, floor)) if (inRoom(r, x, y) && (!best || r.w * r.h < best.w * best.h)) best = r;
  return best;
}
// where a device is on the plan: its own spot, or the rack's spot for rack-mounted kit
export function placeOf(net, d) {
  const h = net.house; if (!h) return null;
  if (d.rackU && net.rack?.model && h.rack && d.hx == null) return { x: h.rack.x, y: h.rack.y, floor: h.rack.floor, rack: true };
  if (d.hx == null || d.hy == null) return null;
  return { x: +d.hx, y: +d.hy, floor: d.hf || h.floors?.[0]?.id };
}
export function roomOfDev(net, d) { const p = placeOf(net, d); return p ? roomAt(net.house, p.floor, p.x, p.y) : null; }
export const placeable = (d) => !spec(d).wan || d.type === 'modem';

// ------------------------------------------------------------------ cables
// Cables follow the walls (so along x then y, not straight through rooms), go up a floor height
// between storeys, and get 1 m slack for the drops at each end. Rounded up to the whole metre.
export function cableRun(net, l) {
  const by = (id) => net.devices.find((d) => d.id === id);
  const a = by(l.a), b = by(l.b); if (!a || !b) return null;
  const pa = placeOf(net, a), pb = placeOf(net, b); if (!pa || !pb) return null;
  const h = net.house, floors = Math.abs(floorIndex(h, pa.floor) - floorIndex(h, pb.floor));
  if (pa.rack && pb.rack) return 1; // patch lead inside the rack
  const mm = Math.abs(pa.x - pb.x) + Math.abs(pa.y - pb.y) + floors * h.floorH;
  return Math.max(1, Math.ceil(mm / 1000 + 1));
}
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
  const dz = floors * h.floorH;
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
