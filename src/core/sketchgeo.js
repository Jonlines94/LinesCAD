// Pure 2D sketch geometry shared by the geometry core and the sketch editor:
// splines (Catmull–Rom through the points → cubic Béziers), chaining open paths into closed
// loops, analytic segments of every shape kind, intersections, trim and extend.
//
// Segment forms (local sketch coordinates, mm):
//   {t:'line', a, b}
//   {t:'arc', a, b, bulge}    bulge = tan(sweep/4), positive turns left (replicad's bulgeArcTo)
//   {t:'circle', c, r}

const TAU = Math.PI * 2;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const mul = (a, k) => [a[0] * k, a[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const crs = (a, b) => a[0] * b[1] - a[1] * b[0];
const len = (a) => Math.hypot(a[0], a[1]);
export const same = (a, b, tol = 1e-4) => Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol;

// ---------- splines
// Catmull–Rom (uniform, tension ½) through all points; returns cubic Bézier pieces.
export function splineBeziers(pts, closed) {
  const n = pts.length;
  if (n < 2) return [];
  const P = (i) => (closed ? pts[((i % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const out = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    out.push({ a: p1, c1: add(p1, mul(sub(p2, p0), 1 / 6)), c2: sub(p2, mul(sub(p3, p1), 1 / 6)), b: p2 });
  }
  return out;
}
export function splinePoints(pts, closed, per = 16) {
  const bz = splineBeziers(pts, closed);
  if (!bz.length) return pts.slice();
  const out = [bz[0].a];
  for (const { a, c1, c2, b } of bz) {
    for (let k = 1; k <= per; k++) {
      const t = k / per, u = 1 - t;
      out.push([u * u * u * a[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * b[0], u * u * u * a[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * b[1]]);
    }
  }
  if (closed) out.pop();
  return out;
}

// ---------- arcs
export function arcCenter(a, b, bulge) {
  const th = 4 * Math.atan(bulge);
  const d = sub(b, a), L = len(d);
  const r = L / (2 * Math.sin(Math.abs(th) / 2));
  const m = mul(add(a, b), 0.5), nl = [-d[1] / L, d[0] / L];
  const dc = r * Math.cos(th / 2) * Math.sign(th);
  return { c: add(m, mul(nl, dc)), r, th };
}
// point on a segment at parameter t ∈ [0,1]
export function segPoint(s, t) {
  if (s.t === 'line') return add(s.a, mul(sub(s.b, s.a), t));
  if (s.t === 'circle') return [s.c[0] + s.r * Math.cos(t * TAU), s.c[1] + s.r * Math.sin(t * TAU)];
  const { c, r, th } = arcCenter(s.a, s.b, s.bulge);
  const a0 = Math.atan2(s.a[1] - c[1], s.a[0] - c[0]);
  return [c[0] + r * Math.cos(a0 + th * t), c[1] + r * Math.sin(a0 + th * t)];
}
// parameter of the point on a segment nearest to p
export function segParam(s, p) {
  if (s.t === 'line') { const d = sub(s.b, s.a), l2 = dot(d, d); return l2 ? Math.max(0, Math.min(1, dot(sub(p, s.a), d) / l2)) : 0; }
  if (s.t === 'circle') { let a = Math.atan2(p[1] - s.c[1], p[0] - s.c[0]) / TAU; if (a < 0) a += 1; return a; }
  const { c, th } = arcCenter(s.a, s.b, s.bulge);
  const a0 = Math.atan2(s.a[1] - c[1], s.a[0] - c[0]);
  let da = Math.atan2(p[1] - c[1], p[0] - c[0]) - a0;
  // bring into the arc's sweep direction
  if (th > 0) { while (da < 0) da += TAU; while (da > TAU) da -= TAU; } else { while (da > 0) da -= TAU; while (da < -TAU) da += TAU; }
  const t = da / th;
  if (t <= 1) return t;
  // outside the arc: nearest end
  return len(sub(p, s.a)) < len(sub(p, s.b)) ? 0 : 1;
}
export function segDist(s, p) { return len(sub(p, segPoint(s, segParam(s, p)))); }
// sub-segment between parameters t0 < t1
export function subSeg(s, t0, t1) {
  const a = segPoint(s, t0), b = segPoint(s, t1);
  if (s.t === 'line') return { t: 'line', a, b };
  const th = s.t === 'circle' ? TAU * (t1 - t0) : 4 * Math.atan(s.bulge) * (t1 - t0);
  return { t: 'arc', a, b, bulge: Math.tan(th / 4) };
}

// ---------- segments of each shape kind (num resolves expression values)
export function shapeSegments(s, num) {
  const N = (v, d = 0) => num(v, d);
  const c = [N(s.cx), N(s.cy)], ang = (N(s.angle) * Math.PI) / 180;
  const T = (p) => { const q = [p[0] * Math.cos(ang) - p[1] * Math.sin(ang), p[0] * Math.sin(ang) + p[1] * Math.cos(ang)]; return add(q, c); };
  const loop = (pts, bul = {}) => pts.map((p, i) => { const b = bul[i] || 0; const q = pts[(i + 1) % pts.length]; return b ? { t: 'arc', a: p, b: q, bulge: b } : { t: 'line', a: p, b: q }; });
  switch (s.kind) {
    case 'circle': return [{ t: 'circle', c, r: N(s.d, 10) / 2 }];
    case 'rect': { const w = N(s.w, 10) / 2, h = N(s.h, 10) / 2; return loop([[-w, -h], [w, -h], [w, h], [-w, h]].map(T)); }
    case 'polygon': {
      const n = Math.max(3, Math.round(N(s.sides, 6))), r = N(s.d, 10) / 2, pts = [];
      for (let i = 0; i < n; i++) pts.push(T([r * Math.cos((TAU * i) / n), r * Math.sin((TAU * i) / n)]));
      return loop(pts);
    }
    case 'slot': {
      const L = N(s.len, 20), w = N(s.w, 6), r = w / 2, h = Math.max(0, (L - w) / 2);
      if (h < 1e-9) return [{ t: 'circle', c, r }];
      return loop([[-h, -r], [h, -r], [h, r], [-h, r]].map(T), { 1: 1, 3: 1 });
    }
    case 'poly': {
      const pts = (s.points || []).map((p) => [N(p[0]), N(p[1])]);
      const segs = [];
      const n = pts.length, m = s.open ? n - 1 : n;
      for (let i = 0; i < m; i++) { const b = N((s.bulges || {})[i], 0); segs.push(b ? { t: 'arc', a: pts[i], b: pts[(i + 1) % n], bulge: b } : { t: 'line', a: pts[i], b: pts[(i + 1) % n] }); }
      return segs;
    }
    case 'spline': {
      const pts = (s.points || []).map((p) => [N(p[0]), N(p[1])]);
      const sp = splinePoints(pts, !s.open, 12);
      return sp.slice(0, s.open ? -1 : undefined).map((p, i) => ({ t: 'line', a: p, b: sp[(i + 1) % sp.length], approx: true }));
    }
  }
  return [];
}

// ---------- intersections (returns parameters on segment s)
function circleOf(s) { if (s.t === 'circle') return { c: s.c, r: s.r }; const { c, r } = arcCenter(s.a, s.b, s.bulge); return { c, r }; }
function onSeg(s, p, tol = 1e-7) { const t = segParam(s, p); return len(sub(segPoint(s, t), p)) < Math.max(tol, 1e-6) ? t : null; }
function pointsOf(s, o) {
  if (s.t === 'line' && o.t === 'line') {
    const d1 = sub(s.b, s.a), d2 = sub(o.b, o.a), den = crs(d1, d2);
    if (Math.abs(den) < 1e-12) return [];
    const t = crs(sub(o.a, s.a), d2) / den, u = crs(sub(o.a, s.a), d1) / den;
    return t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? [add(s.a, mul(d1, t))] : [];
  }
  if (s.t !== 'line' && o.t === 'line') return pointsOf(o, s);
  if (s.t === 'line') { // line × circle/arc
    const { c, r } = circleOf(o), d = sub(s.b, s.a), f = sub(s.a, c);
    const A = dot(d, d), B = 2 * dot(f, d), C = dot(f, f) - r * r, D = B * B - 4 * A * C;
    if (D < 0 || A < 1e-18) return [];
    const q = Math.sqrt(D), out = [];
    for (const t of D < 1e-14 ? [-B / (2 * A)] : [(-B - q) / (2 * A), (-B + q) / (2 * A)]) if (t >= -1e-9 && t <= 1 + 1e-9) out.push(add(s.a, mul(d, t)));
    return out.filter((p) => o.t === 'circle' || onSeg(o, p, 1e-6) != null);
  }
  // circle/arc × circle/arc
  const A = circleOf(s), B = circleOf(o), d = len(sub(B.c, A.c));
  if (d < 1e-12 || d > A.r + B.r + 1e-9 || d < Math.abs(A.r - B.r) - 1e-9) return [];
  const a = (A.r * A.r - B.r * B.r + d * d) / (2 * d), h = Math.sqrt(Math.max(0, A.r * A.r - a * a));
  const u = mul(sub(B.c, A.c), 1 / d), m = add(A.c, mul(u, a)), nrm = [-u[1], u[0]];
  const pts = h < 1e-12 ? [m] : [add(m, mul(nrm, h)), sub(m, mul(nrm, h))];
  return pts.filter((p) => (s.t === 'circle' || onSeg(s, p, 1e-6) != null) && (o.t === 'circle' || onSeg(o, p, 1e-6) != null));
}
export function intersectParams(s, o) {
  return pointsOf(s, o).map((p) => segParam(s, p)).filter((t) => t != null);
}

// ---------- open paths → closed loops
// paths: [{id, pts:[[x,y]...], bulges:{i:b}}] (open). Returns {loops:[[{a,b,bulge}...]], ids:[[pathId...] per loop], used:Set(ids)}.
export function chainLoops(paths, tol = 1e-3) {
  const segsOf = (p) => p.pts.slice(0, -1).map((a, i) => ({ a, b: p.pts[i + 1], bulge: (p.bulges || {})[i] || 0 }));
  const rev = (segs) => segs.slice().reverse().map((s) => ({ a: s.b, b: s.a, bulge: -s.bulge }));
  const items = paths.filter((p) => p.pts.length >= 2).map((p) => ({ id: p.id, segs: segsOf(p) }));
  const loops = [], used = new Set(), ids = [];
  const free = new Set(items.map((_, i) => i));
  // a single path whose ends meet is already a loop
  for (const i of [...free]) { const s = items[i].segs; if (same(s[0].a, s[s.length - 1].b, tol)) { loops.push(s); ids.push([items[i].id]); used.add(items[i].id); free.delete(i); } }
  for (const start of [...free]) {
    if (!free.has(start)) continue;
    // depth-first chain from `start` until it closes
    const chain = [start];
    let segs = items[start].segs.slice();
    const pool = new Set(free); pool.delete(start);
    let closed = false;
    for (let guard = 0; guard < 400 && !closed; guard++) {
      const end = segs[segs.length - 1].b;
      let next = -1, flip = false;
      for (const j of pool) {
        const s = items[j].segs;
        if (same(s[0].a, end, tol)) { next = j; break; }
        if (same(s[s.length - 1].b, end, tol)) { next = j; flip = true; break; }
      }
      if (next < 0) break;
      pool.delete(next); chain.push(next);
      segs = segs.concat(flip ? rev(items[next].segs) : items[next].segs);
      if (same(segs[0].a, segs[segs.length - 1].b, tol)) closed = true;
    }
    if (closed) { loops.push(segs); ids.push(chain.map((k) => items[k].id)); for (const k of chain) { free.delete(k); used.add(items[k].id); } }
  }
  return { loops, used, ids };
}

// ---------- trim / extend (operate on shape data; return replacement shapes)
// Shapes become polylines/paths so pieces can be removed. Circles turn into arcs.
export function asPathData(s, num) {
  const segs = shapeSegments(s, num);
  if (s.kind === 'spline' || s.kind === 'text') return null;
  if (segs.length === 1 && segs[0].t === 'circle') return { closed: true, circle: segs[0], segs };
  return { closed: !(s.kind === 'poly' && s.open), segs };
}
function pathFromSegs(segs, base) {
  const pts = [segs[0].a, ...segs.map((s) => s.b)];
  const bulges = {};
  segs.forEach((s, i) => { if (s.t === 'arc' && Math.abs(s.bulge) > 1e-9) bulges[i] = +s.bulge.toFixed(9); });
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  return { ...base, kind: 'poly', open: true, points: pts.map((p) => [r6(p[0]), r6(p[1])]), ...(Object.keys(bulges).length ? { bulges } : {}) };
}
// Remove the piece of shape `s` under point p, bounded by its intersections with `others`
// (and itself). Returns {shapes: [...replacement shapes]} or {error}.
export function trimShape(s, p, others, num) {
  const data = asPathData(s, num);
  if (!data) return { error: 'Splines and text cannot be trimmed' };
  const base = { id: s.id, op: s.op === 'cut' ? 'cut' : 'add', ...(s.construction ? { construction: true } : {}) };
  const segs = data.segs;
  // segment nearest the click
  let k = 0, bd = Infinity;
  segs.forEach((sg, i) => { const d = segDist(sg, p); if (d < bd) { bd = d; k = i; } });
  const sg = segs[k];
  const cutters = [];
  for (const o of others) cutters.push(...shapeSegments(o, num));
  segs.forEach((o, i) => { if (i !== k) cutters.push(o); });
  let ts = [];
  for (const o of cutters) ts.push(...intersectParams(sg, o));
  const t0 = segParam(sg, p);
  if (sg.t === 'circle') {
    ts = [...new Set(ts.map((t) => +t.toFixed(9)))].sort((a, b) => a - b);
    if (ts.length < 2) return { shapes: [] }; // nothing crosses it: delete the circle
    // the removed interval contains t0 (wrapping): keep the rest as one arc
    let lo = ts[ts.length - 1] - 1, hi = ts[0];
    for (let i = 0; i < ts.length - 1; i++) if (t0 >= ts[i] && t0 <= ts[i + 1]) { lo = ts[i]; hi = ts[i + 1]; }
    const keepFrom = hi, keepTo = lo + 1; // keep [hi, lo+1]
    const arc = subSeg(sg, keepFrom, keepTo);
    if ((keepTo - keepFrom) > 0.5) {
      // bulge for > 180° stays finite; split into two arcs for a clean drawing anyway
      const mid = (keepFrom + keepTo) / 2;
      return { shapes: [pathFromSegs([subSeg(sg, keepFrom, mid), subSeg(sg, mid, keepTo)], base)] };
    }
    return { shapes: [pathFromSegs([arc], base)] };
  }
  ts = ts.filter((t) => t > 1e-7 && t < 1 - 1e-7);
  let lo = 0, hi = 1;
  for (const t of ts) { if (t < t0 && t > lo) lo = t; if (t > t0 && t < hi) hi = t; }
  const before = segs.slice(0, k), after = segs.slice(k + 1);
  const headPiece = lo > 1e-7 ? [subSeg(sg, 0, lo)] : [];
  const tailPiece = hi < 1 - 1e-7 ? [subSeg(sg, hi, 1)] : [];
  if (data.closed) {
    // the loop opens: one path from the cut end round to the cut start
    const chain = [...tailPiece, ...after, ...before, ...headPiece];
    return { shapes: chain.length ? [pathFromSegs(chain, base)] : [] };
  }
  const out = [];
  const A = [...before, ...headPiece], B = [...tailPiece, ...after];
  if (A.length) out.push(pathFromSegs(A, base));
  if (B.length) out.push(pathFromSegs(B, { ...base, id: base.id + '_b' }));
  return { shapes: out };
}
// Extend the end of an open path nearest p (straight end segments only) to the closest crossing.
export function extendPath(s, p, others, num) {
  if (s.kind !== 'poly' || !s.open) return { error: 'Extend works on the ends of open paths' };
  const pts = s.points.map((q) => [num(q[0]), num(q[1])]);
  const n = pts.length;
  const atEnd = len(sub(p, pts[n - 1])) < len(sub(p, pts[0]));
  const i0 = atEnd ? n - 2 : 1, i1 = atEnd ? n - 1 : 0;
  if ((s.bulges || {})[atEnd ? n - 2 : 0]) return { error: 'Only straight end segments can be extended' };
  const A = pts[i0], B = pts[i1], d = sub(B, A), L = len(d);
  if (L < 1e-9) return { error: 'Zero-length end segment' };
  const ray = { t: 'line', a: B, b: add(B, mul(d, 1e5 / L)) };
  let best = null;
  for (const o of others) for (const sg of shapeSegments(o, num)) for (const t of intersectParams(ray, sg)) if (t > 1e-9 && (best == null || t < best)) best = t;
  if (best == null) return { error: 'Nothing to extend to in that direction' };
  const q = segPoint(ray, best);
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  const points = s.points.map((x) => x.slice());
  points[i1] = [r6(q[0]), r6(q[1])];
  return { shape: { ...s, points } };
}
