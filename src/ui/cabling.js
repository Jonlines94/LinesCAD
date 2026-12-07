// Cable management shared by the 2D drawing, the 3D rack and the cable list: numbering, colour
// coding, tidy right-angled routes with rounded bends, and the patch schedule.
import { MEDIA, portName, devPorts, linkSpeed, fmtSpeed } from './netmodel.js';

// colours sold for patch leads; '' = the type's own colour
export const CABLE_COLOURS = {
  '': 'Standard for the type', blue: 'Blue', yellow: 'Yellow', green: 'Green', red: 'Red', orange: 'Orange',
  purple: 'Purple', white: 'White', grey: 'Grey', black: 'Black', pink: 'Pink',
};
const HEX = { blue: '#2f6fd0', yellow: '#e8c22c', green: '#2f9e57', red: '#d23a32', orange: '#e8822c', purple: '#7c4fd0', white: '#e9ecef', grey: '#8d969f', black: '#25282c', pink: '#e77bb0' };
export const cableColour = (l) => HEX[l.colour] || MEDIA[l.media]?.colour || '#2f6fd0';

// every wired cable gets a number that stays with it (C1, C2…); new cables take the next free one
export function cableNumbers(net) {
  const wired = net.links.filter((l) => l.media !== 'wifi');
  let next = wired.reduce((m, l) => Math.max(m, +l.no || 0), 0);
  const seen = new Set();
  for (const l of wired) { if (!+l.no || seen.has(+l.no)) l.no = ++next; seen.add(+l.no); }
  return new Map(wired.map((l) => [l.id, l.no]));
}
export const cableTag = (l) => (l.label ? String(l.label) : `C${l.no || '?'}`);
export function renumberCables(net) { let n = 0; for (const l of net.links) if (l.media !== 'wifi') l.no = ++n; }

// the patch schedule: one row per cable, ends named by device and port
export function cableSchedule(net) {
  cableNumbers(net);
  const by = new Map(net.devices.map((d) => [d.id, d]));
  const end = (d, p) => (d ? `${d.name}${p && devPorts(d) ? ` · ${portName(d, p)}` : ''}` : '?');
  return net.links.filter((l) => l.media !== 'wifi').sort((x, y) => x.no - y.no).map((l) => {
    const a = by.get(l.a), b = by.get(l.b), sp = linkSpeed(net, l);
    return { l, no: l.no, tag: cableTag(l), from: end(a, l.pa), to: end(b, l.pb), type: MEDIA[l.media]?.label || l.media, colour: CABLE_COLOURS[l.colour] ? (l.colour ? CABLE_COLOURS[l.colour] : '') : '', hex: cableColour(l), len: l.len, speed: sp.mbps ? `${fmtSpeed(sp.mbps)}b/s` : 'no link', vlan: +l.vlan > 1 ? +l.vlan : '' };
  });
}
export function scheduleText(net) {
  return cableSchedule(net).map((r) => [r.tag, r.from, r.to, r.type + (r.colour ? ` (${r.colour})` : ''), r.len ? `${r.len} m` : '', r.speed, r.vlan ? `VLAN ${r.vlan}` : ''].filter(Boolean).join('\t')).join('\n');
}

// ------------------------------------------------------------------ 2D tidy routes
// Right-angled route between two ports that face up (-1) or down (+1). `lane` staggers parallel
// cables so they run side by side instead of on top of each other.
export function orthoRoute(a, b, da, db, lane = 0) {
  const L = (lane % 6), lead = 16 + L * 5;
  const A1 = [a[0], a[1] + da * lead], B1 = [b[0], b[1] + db * lead];
  let pts;
  if (da === db) {
    const cy = da > 0 ? Math.max(A1[1], B1[1]) : Math.min(A1[1], B1[1]);
    pts = [a, [a[0], cy], [b[0], cy], b];
  } else if ((da > 0 && B1[1] >= A1[1]) || (da < 0 && B1[1] <= A1[1])) {
    const lo = Math.min(A1[1], B1[1]), hi = Math.max(A1[1], B1[1]);
    const cy = Math.max(lo, Math.min(hi, (A1[1] + B1[1]) / 2 + (L - 2.5) * 5));
    pts = [a, [a[0], cy], [b[0], cy], b];
  } else {
    let mx = (a[0] + b[0]) / 2 + (L - 2.5) * 6;
    if (Math.abs(a[0] - b[0]) < 40) mx = Math.max(a[0], b[0]) + 70 + L * 6;
    pts = [a, A1, [mx, A1[1]], [mx, B1[1]], B1, b];
  }
  return dedupe(pts);
}
const dedupe = (pts) => pts.filter((p, i) => !i || Math.abs(p[0] - pts[i - 1][0]) + Math.abs(p[1] - pts[i - 1][1]) > 0.01);
// polyline → SVG path with rounded corners
export function roundedPath(pts, r = 10) {
  if (pts.length < 2) return '';
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], a = pts[i - 1], b = pts[i + 1];
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]), l2 = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const rr = Math.min(r, l1 / 2, l2 / 2);
    if (rr < 0.5) { d += `L${p[0]} ${p[1]}`; continue; }
    const s = [p[0] - (p[0] - a[0]) / l1 * rr, p[1] - (p[1] - a[1]) / l1 * rr], e = [p[0] + (b[0] - p[0]) / l2 * rr, p[1] + (b[1] - p[1]) / l2 * rr];
    d += `L${s[0].toFixed(1)} ${s[1].toFixed(1)}Q${p[0]} ${p[1]} ${e[0].toFixed(1)} ${e[1].toFixed(1)}`;
  }
  const z = pts[pts.length - 1];
  return d + `L${z[0]} ${z[1]}`;
}
// the point half way along a polyline (for the speed tag)
export function midPoint(pts) {
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let t = seg.reduce((s, x) => s + x, 0) / 2;
  for (let i = 0; i < seg.length; i++) { if (t <= seg[i]) { const f = seg[i] ? t / seg[i] : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; } t -= seg[i]; }
  return pts[pts.length - 1];
}
