// Where panel devices may go. DIN devices clip onto a 35 mm DIN rail: they must sit on a rail, wholly
// within its length, and never overlap another device on that rail. Two DIN items ride on other
// devices instead: an overload relay plugs in under a contactor, a comb busbar sits on breaker tops.
// Pure (no DOM) so the 2D editor, the 3D cabinet and the tests share it.
import { PTYPES, sizeOf, termsOf, M } from './powerparts.js';

const EPS = 0.6;
const RIDERS = new Set(['olr', 'comb']);
export const isDin = (p) => PTYPES[p.type]?.mount === 'din';
export const railSpan = (r) => [r.x - (+r.len) / 2, r.x + (+r.len) / 2];

// the rail a DIN device is clipped to (centre line on the rail, body within its length)
export function railOf(parts, p) {
  const { w } = sizeOf(p);
  return parts.find((r) => r.type === 'rail' && r !== p && Math.abs(r.y - p.y) < EPS && p.x - w / 2 >= railSpan(r)[0] - EPS && p.x + w / 2 <= railSpan(r)[1] + EPS) || null;
}
// DIN devices on a rail (riders excluded), optionally leaving some out
export function onRail(parts, rail, skip = new Set()) {
  return parts.filter((q) => isDin(q) && !RIDERS.has(q.type) && !skip.has(q.id) && railOf([rail], q) === rail);
}
const overlaps = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) > EPS;

// an overload relay is fitted under a contactor; a comb sits on the tops of breakers
function riderHost(parts, p) {
  if (p.type === 'olr') return parts.find((c) => c.type === 'contactor' && Math.abs(c.x - p.x) < 1 && Math.abs(p.y - c.y - 60) < 1) || null;
  if (p.type === 'comb') {
    const pins = termsOf(p).map(([, x, y]) => [p.x + x, p.y + y]);
    return parts.find((q) => q !== p && ['mcb', 'rcbo', 'rcd', 'isolator', 'fuse', 'spd'].includes(q.type) && termsOf(q).some(([n, tx, ty]) => ty < 0 && pins.some(([x, y]) => Math.hypot(q.x + tx - x, q.y + ty - y) < 1))) || null;
  }
  return null;
}

// null when p may stay where it is, else a plain-English reason
export function mountProblem(parts, p, skip = new Set()) {
  if (!isDin(p)) return null;
  const T = PTYPES[p.type];
  if (RIDERS.has(p.type)) {
    if (riderHost(parts, p)) return null;
    return p.type === 'olr' ? `${T.label}s plug in under a contactor — drop it just below one` : `A ${T.label.toLowerCase()} sits on the top terminals of a row of breakers — drop it on their tops`;
  }
  const rail = railOf(parts, p);
  if (!rail) {
    const level = parts.find((r) => r.type === 'rail' && Math.abs(r.y - p.y) < EPS && p.x > railSpan(r)[0] - 60 && p.x < railSpan(r)[1] + 60);
    return level ? `${p.name || T.label} would hang off the end of the DIN rail` : `${T.label} is a DIN-rail device — it can only be clipped onto a DIN rail`;
  }
  const { w } = sizeOf(p), a0 = p.x - w / 2, a1 = p.x + w / 2;
  const clash = onRail(parts, rail, skip).some((q) => q !== p && q.id !== p.id && overlaps(a0, a1, q.x - sizeOf(q).w / 2, q.x + sizeOf(q).w / 2));
  if (clash && freeSlot(parts, rail, p, p.x, skip) === null) return `That DIN rail is full — no ${w} mm gap left for ${p.name && p.name !== '…' ? p.name : T.label}. Use another rail or a longer one`;
  for (const q of onRail(parts, rail, skip)) {
    if (q === p || q.id === p.id) continue;
    const qw = sizeOf(q).w;
    if (overlaps(a0, a1, q.x - qw / 2, q.x + qw / 2)) return `No room there: ${q.name} already uses that part of the rail`;
  }
  return null;
}

// nearest x on the quarter-module grid where p fits on the rail without overlapping, or null when full
export function freeSlot(parts, rail, p, x, skip = new Set()) {
  const { w } = sizeOf(p), [r0, r1] = railSpan(rail), step = M / 4;
  const taken = onRail(parts, rail, skip).filter((q) => q !== p && q.id !== p.id).map((q) => { const qw = sizeOf(q).w; return [q.x - qw / 2, q.x + qw / 2]; });
  const fits = (cx) => cx - w / 2 >= r0 - EPS && cx + w / 2 <= r1 + EPS && !taken.some(([b0, b1]) => overlaps(cx - w / 2, cx + w / 2, b0, b1));
  const snap = (cx) => r0 + Math.round((cx - w / 2 - r0) / step) * step + w / 2;
  const c0 = snap(Math.min(Math.max(x, r0 + w / 2), r1 - w / 2));
  // also try flush against each neighbour, so a device slides into a gap that is not on the grid
  const cands = [c0];
  for (let i = 1; i * step <= r1 - r0; i++) cands.push(c0 + i * step, c0 - i * step);
  for (const [b0, b1] of taken) cands.push(b1 + w / 2, b0 - w / 2);
  let best = null;
  for (const c of cands) if (fits(c) && (best === null || Math.abs(c - x) < Math.abs(best - x) - 1e-9)) best = c;
  return best;
}

// the rail nearest to a point for a DIN device (within reach), or null
export function railNear(parts, p, x, y, reach = 30) {
  let best = null, bd = Infinity;
  for (const r of parts) {
    if (r.type !== 'rail') continue;
    const [r0, r1] = railSpan(r), dy = Math.abs(r.y - y), dx = x < r0 ? r0 - x : x > r1 ? x - r1 : 0;
    if (dy < reach && dx < 20 && dy + dx < bd) { bd = dy + dx; best = r; }
  }
  return best;
}

// every DIN device in a panel that is not properly mounted (for checks and tests)
export function mountProblems(parts) {
  const out = [];
  for (const p of parts) { const why = mountProblem(parts, p); if (why) out.push({ id: p.id, name: p.name, why }); }
  return out;
}
