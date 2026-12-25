// LinesCAD geometry core — rebuilds a parametric feature history with replicad (OpenCascade).
// Pure module: used by the Web Worker in the app and by Node tests.

const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  dist: (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
};
export { V };

import { evaluate, resolveParams } from './expr.js';
import { solveSketch } from './solver.js';
import { splineBeziers, chainLoops } from './sketchgeo.js';
export { evaluate, resolveParams };

const arr = (v) => (Array.isArray(v) ? v : [v.x, v.y, v.z]);
// Current user-parameter values (set at the start of each rebuild).
let SCOPE = {};
// Numeric field value: a number, or an expression string that may use parameters.
// Invalid expressions throw, so the feature that uses them is flagged with the reason.
const num = (v, d = 0) => {
  if (v == null || v === '') return d;
  if (typeof v === 'number') return Number.isFinite(v) ? v : d;
  if (typeof v === 'string') return evaluate(v, SCOPE);
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

// Standard construction planes: origin, xDir, normal (yDir = normal × xDir)
export const STD_PLANES = {
  XY: { x: [1, 0, 0], n: [0, 0, 1] },
  XZ: { x: [1, 0, 0], n: [0, -1, 0] },
  YZ: { x: [0, 1, 0], n: [1, 0, 0] },
};

export function frameFromNormal(n, offsetPoint) {
  n = V.norm(n);
  let x;
  if (Math.abs(n[2]) > 0.9) x = [1, 0, 0];
  else x = V.norm(V.cross([0, 0, 1], n));
  const d = V.dot(offsetPoint, n);
  return { o: V.mul(n, d), x, n, y: V.cross(n, x) };
}

// Small, fast string hash (cyrb53) used to key the per-feature cache.
export function hashStr(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const D2R = Math.PI / 180;
// Hole presets for 3D printing (mm). Clearance sizes are slightly generous for FDM;
// inserts follow common heat-set brass insert sizes (e.g. M3 = 4.0 × 5.7).
export const HOLE_PRESETS = {
  M2: { clear: 2.4, tap: 1.7, cb: [4.0, 2.2], cs: 4.2, insert: [3.2, 4.0] },
  'M2.5': { clear: 2.9, tap: 2.1, cb: [5.0, 2.7], cs: 5.2, insert: [3.6, 5.0] },
  M3: { clear: 3.4, tap: 2.5, cb: [6.0, 3.2], cs: 6.5, insert: [4.0, 5.7] },
  M4: { clear: 4.5, tap: 3.4, cb: [7.6, 4.2], cs: 8.6, insert: [5.6, 8.1] },
  M5: { clear: 5.5, tap: 4.3, cb: [9.2, 5.2], cs: 10.6, insert: [6.4, 9.5] },
  M6: { clear: 6.6, tap: 5.1, cb: [11.0, 6.2], cs: 12.6, insert: [8.0, 12.7] },
  M8: { clear: 9.0, tap: 6.9, cb: [14.5, 8.2], cs: 16.6, insert: [9.7, 12.7] },
};
// Hex nuts, ISO 4032: s = width across flats, m = thickness (max). Hex-head bolts (ISO 4017) use
// the same s; k = head height. A printed pocket adds a little clearance (`extra`, default 0.3 mm).
export const NUTS = {
  M2: { s: 4, m: 1.6, k: 1.4 }, 'M2.5': { s: 5, m: 2, k: 1.7 }, M3: { s: 5.5, m: 2.4, k: 2 }, M4: { s: 7, m: 3.2, k: 2.8 },
  M5: { s: 8, m: 4.7, k: 3.5 }, M6: { s: 10, m: 5.2, k: 4 }, M8: { s: 13, m: 6.8, k: 5.3 }, M10: { s: 16, m: 8.4, k: 6.4 },
  M12: { s: 18, m: 10.8, k: 7.5 },
};
// Hexagon solid (Create → Hexagon): `hexSize` a NUTS key (the nut's own across-flats width, so the
// piece matches the nut it sits behind) or 'custom' (`hexW`); `hexAdd` grows / shrinks it across the
// flats. Returns { af, corners (across corners), bolt (the size key, for the 'auto' hole) }.
export function hexSolidSpec(f, num) {
  const n = num || ((v, d) => { const x = typeof v === 'number' ? v : Number(v); return Number.isFinite(x) ? x : d; });
  const size = f.hexSize || 'M6';
  let af;
  if (size === 'custom') af = n(f.hexW, 10);
  else { const N = NUTS[size]; if (!N) throw new Error(`Unknown nut size ${size}`); af = N.s; }
  af += n(f.hexAdd, 0);
  if (!(af > 0)) throw new Error('Across-flats size must be greater than zero');
  return { af, corners: af / Math.cos(Math.PI / 6), bolt: size === 'custom' ? null : size };
}
// Clearance hole for a bolt (FDM-friendly, ISO 273 medium for M10 / M12)
export const CLEARANCE = { ...Object.fromEntries(Object.entries(HOLE_PRESETS).map(([k, v]) => [k, v.clear])), M10: 11, M12: 13.5 };
// Hex pocket size: nut | head (bolt head), size key or 'custom' (af, depth). depth 0 / blank = the
// nut thickness (or head height) + 0.2 mm.
export function hexSpec(f, num, keys = {}) {
  const n = num || ((v, d) => { const x = typeof v === 'number' ? v : Number(v); return Number.isFinite(x) ? x : d; });
  const size = f[keys.size || 'nut'], extra = Math.max(0, n(f[keys.extra || 'hexExtra'], 0.3));
  let af, depth = n(f[keys.depth || 'hexDepth'], 0);
  if (size === 'custom') { af = n(f[keys.af || 'hexAF'], 7); if (!(depth > 0)) depth = 3; }
  else {
    const N = NUTS[size]; if (!N) throw new Error(`Unknown nut size ${size}`);
    af = N.s + extra;
    if (!(depth > 0)) depth = (f[keys.for || 'hexFor'] === 'head' ? N.k : N.m) + 0.2;
  }
  if (!(af > 0)) throw new Error('Across-flats size must be greater than zero');
  if (!(depth > 0)) throw new Error('Pocket depth must be greater than zero');
  return { af, depth };
}
// Backing recess over a hex pocket: Ø (0 / blank = none, 'auto' = the pocket's corner Ø + 2 mm) and depth.
export function recessSpec(f, num, af) {
  const n = num || ((v, d) => { const x = typeof v === 'number' ? v : Number(v); return Number.isFinite(x) ? x : d; });
  const depth = Math.max(0, n(f.capDepth, 0));
  if (!(depth > 0)) return { dia: 0, depth: 0 };
  let dia = n(f.capDia, 0);
  if (!(dia > 0)) dia = af / Math.cos(Math.PI / 6) + 2;
  if (dia <= af / Math.cos(Math.PI / 6)) throw new Error(`The backing recess must be wider than the hex pocket's corners (Ø${(af / Math.cos(Math.PI / 6)).toFixed(1)}) — leave Ø at 0 for automatic`);
  return { dia, depth };
}
// Resolve a hole feature to diameters/depths. kind: simple | counterbore | countersink | insert | tap
// ISO metric coarse threads: nominal Ø and pitch
export const THREAD_SIZES = [
  ['M2', 2, 0.4], ['M2.5', 2.5, 0.45], ['M3', 3, 0.5], ['M4', 4, 0.7], ['M5', 5, 0.8], ['M6', 6, 1],
  ['M8', 8, 1.25], ['M10', 10, 1.5], ['M12', 12, 1.75], ['M14', 14, 2], ['M16', 16, 2], ['M20', 20, 2.5],
  ['M24', 24, 3], ['M30', 30, 3.5], ['M36', 36, 4],
].map(([name, d, p]) => ({ name, d, p }));

export function holeSpec(f, num) {
  const n = num || ((v, d) => { const x = typeof v === 'number' ? v : Number(v); return Number.isFinite(x) ? x : d; });
  const P = HOLE_PRESETS[f.size];
  const kind = f.kind || 'simple';
  const out = { kind, dia: n(f.dia, 3.4), depth: n(f.depth, 10), cbDia: 0, cbDepth: 0, csDia: 0, csAngle: 90 };
  if (P && f.size !== 'custom') {
    if (kind === 'insert') { out.dia = P.insert[0]; out.depth = f.depthAuto === false ? out.depth : P.insert[1] + 0.5; }
    else if (kind === 'tap') out.dia = P.tap;
    else out.dia = P.clear;
    if (kind === 'counterbore') { out.cbDia = P.cb[0]; out.cbDepth = P.cb[1]; }
    if (kind === 'countersink') out.csDia = P.cs;
  } else {
    if (kind === 'nut' && !(n(f.dia, 0) > 0)) out.dia = 3.4;
    if (kind === 'counterbore') { out.cbDia = n(f.cbDia, out.dia * 1.8); out.cbDepth = n(f.cbDepth, 3); }
    if (kind === 'countersink') { out.csDia = n(f.csDia, out.dia * 2); }
  }
  if (kind === 'nut') {
    const h = hexSpec({ ...f, nut: f.size === 'custom' || !NUTS[f.size] ? 'custom' : f.size }, n);
    out.hexAF = h.af; out.hexDepth = h.depth;
    const c = recessSpec(f, n, h.af); out.capDia = c.dia; out.capDepth = c.depth;
    if (h.af <= out.dia) throw new Error('The hex pocket must be wider than the hole');
  }
  if (out.dia <= 0) throw new Error('Hole diameter must be greater than zero');
  if (out.depth <= 0) throw new Error('Hole depth must be greater than zero');
  return out;
}

// Countersinking an existing hole. Head Ø for countersunk socket screws, ISO 10642
// (theoretical maximum, 90° head). Smaller screws: use a custom head Ø from the screw's data.
export const CSK_HEADS = { M3: 6.72, M4: 8.96, M5: 11.2, M6: 13.44, M8: 17.92, M10: 22.4 };
export const CSK_ANGLES = [90, 82, 100, 120];
// Head Ø and angle for a hole of radius r. size: 'auto' (largest listed screw that fits the hole),
// a key of CSK_HEADS, or 'custom' (f.csDia, f.angle). Presets add f.extra (default 0.3 mm) so the
// printed head sits flush rather than proud.
export function cskSpec(f, r, num) {
  const n = num || ((v, d) => { const x = typeof v === 'number' ? v : Number(v); return Number.isFinite(x) ? x : d; });
  const size = f.size || 'auto';
  if (size === 'custom') {
    const csDia = n(f.csDia, 2 * r * 2), angle = n(f.angle, 90);
    if (!(angle > 10 && angle < 170)) throw new Error('Countersink angle must be between 10° and 170°');
    return { size, csDia, angle };
  }
  let key = size;
  if (size === 'auto') {
    key = Object.keys(CSK_HEADS).filter((k) => +k.slice(1) <= 2 * r + 0.01).pop();
    if (!key) throw new Error(`No listed screw fits a Ø${(2 * r).toFixed(2)} hole (M3 and up) — choose Custom and type the head Ø`);
  }
  if (!CSK_HEADS[key]) throw new Error(`Unknown screw size ${key}`);
  return { size: key, csDia: CSK_HEADS[key] + Math.max(0, n(f.extra, 0.3)), angle: 90 };
}

export function createBuilder(R, { oc } = {}) {
  const { Plane } = R;
  fastTopology(R, oc || R.getOC());

  // A hexagonal prism (nut / bolt-head pocket): across flats `af`, from `top` going `depth` along
  // `into`; flats parallel to `xdir` (default: a horizontal direction square to `into`).
  function hexPrism(af, depth, top, into, xdir) {
    const n = V.norm(into);
    let x = xdir;
    if (!x) { x = V.cross([0, 0, 1], n); if (V.len(x) < 1e-6) x = [1, 0, 0]; }
    x = V.norm(V.sub(x, V.mul(n, V.dot(x, n))));
    const r = af / 2 / Math.cos(Math.PI / 6);
    return R.drawPolysides(r, 6).rotate(30, [0, 0]).sketchOnPlane(new Plane(top, x, n)).extrude(depth);
  }

  // ---------- 2D sketch shapes ----------
  function baseDrawing(s) {
    const k = s.kind;
    if (k === 'rect') {
      const w = Math.max(num(s.w, 10), 0.01), h = Math.max(num(s.h, 10), 0.01);
      const r = Math.min(Math.max(num(s.r, 0), 0), Math.min(w, h) / 2 - 1e-3);
      let d = r > 0.001 ? R.drawRoundedRectangle(w, h, r) : R.drawRectangle(w, h);
      if (num(s.angle)) d = d.rotate(num(s.angle), [0, 0]);
      return d.translate(num(s.cx), num(s.cy));
    }
    if (k === 'circle') {
      return R.drawCircle(Math.max(num(s.d, 10), 0.01) / 2).translate(num(s.cx), num(s.cy));
    }
    if (k === 'polygon') {
      const sides = Math.max(3, Math.round(num(s.sides, 6)));
      let d = R.drawPolysides(Math.max(num(s.d, 10), 0.01) / 2, sides);
      if (num(s.angle)) d = d.rotate(num(s.angle), [0, 0]);
      return d.translate(num(s.cx), num(s.cy));
    }
    if (k === 'slot') {
      const L = Math.max(num(s.len, 20), 0.02), w = Math.max(num(s.w, 6), 0.01);
      let d;
      if (L <= w + 1e-3) d = R.drawCircle(w / 2);
      else {
        const a = (L - w) / 2, r = w / 2;
        d = R.draw([-a, -r]).lineTo([a, -r]).threePointsArcTo([a, r], [a + r, 0])
          .lineTo([-a, r]).threePointsArcTo([-a, -r], [-a - r, 0]).close();
      }
      if (num(s.angle)) d = d.rotate(num(s.angle), [0, 0]);
      return d.translate(num(s.cx), num(s.cy));
    }
    if (k === 'poly') return polyPen(s, false);
    if (k === 'spline') return splinePen(s, false);
    if (k === 'offset') {
      const src = SHAPES.get(s.src);
      if (!src) throw new Error('The offset source shape was deleted');
      if (src.kind === 'offset' && src.src === s.id) throw new Error('Offset loop');
      const d = num(s.dist, 2);
      if (Math.abs(d) < 1e-6) throw new Error('Offset distance must not be zero');
      const base = src.kind === 'poly' && src.open ? polyPen(src, true) : src.kind === 'spline' && src.open ? splinePen(src, true) : shapeDrawing(src);
      return base.offset(d);
    }
    if (k === 'proj') throw new Error(s.error || 'Projected edge not found on the body');
    if (k === 'text') {
      const size = Math.max(num(s.size, 10), 0.5);
      let d = R.drawText(String(s.text || 'Text'), { startX: 0, startY: 0, fontSize: size, fontFamily: 'default' });
      const bb = d.boundingBox; // centre the text on its anchor
      const w = bb.bounds[1][0] - bb.bounds[0][0], h = bb.bounds[1][1] - bb.bounds[0][1];
      d = d.translate(-bb.bounds[0][0] - w / 2, -bb.bounds[0][1] - h / 2);
      if (num(s.angle)) d = d.rotate(num(s.angle), [0, 0]);
      return d.translate(num(s.cx), num(s.cy));
    }
    throw new Error('Unknown sketch shape: ' + k);
  }

  // Polyline with optional arc segments (s.bulges[i] = bulge of segment i → i+1, i.e.
  // tan(sweep/4), sign = side) and rounded corners (s.radii[i] = fillet radius at vertex i).
  // s.open → an open path (used as a sweep path / construction, never a region).
  function polyPen(s, allowOpen) {
    const pts = (s.points || []).filter(Boolean).map((p) => [num(p[0]), num(p[1])]);
    const open = !!s.open;
    if (open && !allowOpen) throw new Error('An open path is not a closed profile');
    if (pts.length < (open ? 2 : 3)) throw new Error(open ? 'A path needs at least 2 points' : 'A polyline needs at least 3 points');
    const bul = s.bulges || {}, rad = s.radii || {};
    const n = pts.length, segs = open ? n - 1 : n;
    let pen = R.draw(pts[0]);
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % n;
      const b = num(bul[i], 0);
      if (V.dist([...pts[i], 0], [...pts[j], 0]) < 1e-9) continue;
      pen = Math.abs(b) > 1e-6 ? pen.bulgeArcTo(pts[j], b) : pen.lineTo(pts[j]);
      const r = num(rad[j], 0);
      if (r > 1e-6 && (open ? j < n - 1 : j !== 0)) pen = pen.customCorner(r);
    }
    if (open) return pen.done();
    const r0 = num(rad[0], 0);
    return r0 > 1e-6 ? pen.closeWithCustomCorner(r0) : pen.close();
  }

  // Spline through its points (Catmull–Rom → cubic Béziers); open splines are paths.
  function splinePen(s, allowOpen) {
    const pts = (s.points || []).filter(Boolean).map((p) => [num(p[0]), num(p[1])]);
    if (s.open && !allowOpen) throw new Error('An open spline is not a closed profile');
    if (pts.length < (s.open ? 2 : 3)) throw new Error('A spline needs more points');
    let pen = R.draw(pts[0]);
    for (const b of splineBeziers(pts, !s.open)) pen = pen.cubicBezierCurveTo(b.b, b.c1, b.c2);
    return s.open ? pen.done() : pen.close();
  }
  // shapes of the sketch being built (offsets look up their source here)
  let SHAPES = new Map();
  const isOpen = (x) => (x.kind === 'poly' || x.kind === 'spline') && x.open;

  // Body edges projected onto the sketch plane become fixed sketch geometry (re-projected on
  // every rebuild, so they follow the body).
  function resolveProjection(s, body, fr) {
    const base = { id: s.id, op: s.op, construction: s.construction, projected: true, fixed: true, ref: s.ref };
    if (!body) return { ...base, kind: 'proj', error: 'There is no body to project from' };
    const { found } = matchEdges(body, [s.ref]);
    const e = found[0];
    if (!e) return { ...base, kind: 'proj', error: 'The projected edge no longer exists' };
    const loc = (p) => { const d = V.sub(arr(p), fr.o); return [+V.dot(d, fr.x).toFixed(6), +V.dot(d, fr.y).toFixed(6)]; };
    const at = (t) => loc(e.pointAt(t));
    const a = at(0), b = at(1), m = at(0.5);
    const closed = V.dist([...a, 0], [...b, 0]) < 1e-6;
    if (e.geomType === 'LINE') return { ...base, kind: 'poly', open: true, points: [a, b] };
    if (e.geomType === 'CIRCLE') {
      const q = at(0.25), w = at(0.75);
      // centre from three points
      const cc = (p1, p2, p3) => {
        const d = 2 * (p1[0] * (p2[1] - p3[1]) + p2[0] * (p3[1] - p1[1]) + p3[0] * (p1[1] - p2[1]));
        if (Math.abs(d) < 1e-12) return null;
        const s1 = p1[0] ** 2 + p1[1] ** 2, s2 = p2[0] ** 2 + p2[1] ** 2, s3 = p3[0] ** 2 + p3[1] ** 2;
        return [(s1 * (p2[1] - p3[1]) + s2 * (p3[1] - p1[1]) + s3 * (p1[1] - p2[1])) / d, (s1 * (p3[0] - p2[0]) + s2 * (p1[0] - p3[0]) + s3 * (p2[0] - p1[0])) / d];
      };
      const c = cc(a, q, m), c2 = cc(m, w, closed ? q : b);
      const planar = c && c2 && Math.hypot(c[0] - c2[0], c[1] - c2[1]) < 1e-4;
      if (planar && closed) return { ...base, kind: 'circle', cx: +c[0].toFixed(6), cy: +c[1].toFixed(6), d: +(2 * Math.hypot(a[0] - c[0], a[1] - c[1])).toFixed(6) };
      if (planar) {
        const h = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
        const nl = [-(b[1] - a[1]) / (2 * h), (b[0] - a[0]) / (2 * h)];
        const sl = (m[0] - (a[0] + b[0]) / 2) * nl[0] + (m[1] - (a[1] + b[1]) / 2) * nl[1];
        return { ...base, kind: 'poly', open: true, points: [a, b], bulges: { 0: -sl / h } };
      }
    }
    // anything else (or a circle seen at an angle): a spline through samples
    const n = 16, pts = [];
    for (let i = 0; i <= n; i++) pts.push(at(i / n));
    if (closed) pts.pop();
    return { ...base, kind: 'spline', open: !closed, points: pts };
  }

  // The outer edge of a planar body face in sketch coordinates, exactly: a circle, or a closed
  // polyline whose arcs are true arcs (bulges); other curves are sampled.
  function faceOutlineShape(face, fr, id) {
    const loc = (p) => { const d = V.sub(arr(p), fr.o); return [V.dot(d, fr.x), V.dot(d, fr.y)]; };
    const w = face.outerWire();
    const edges = w.edges;
    if (edges.length === 1 && edges[0].geomType === 'CIRCLE') {
      const e = edges[0], a = loc(e.pointAt(0)), b = loc(e.pointAt(0.25)), c = loc(e.pointAt(0.5));
      const ctr = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
      void b;
      return { id, kind: 'circle', cx: ctr[0], cy: ctr[1], d: Math.hypot(a[0] - c[0], a[1] - c[1]) };
    }
    // edges as 2D segments, then chained end to end (the wire's edge list is not in order)
    const segs = edges.map((e) => {
      const n = e.geomType === 'LINE' ? 1 : e.geomType === 'CIRCLE' ? 2 : 16;
      return { arc: e.geomType === 'CIRCLE', pts: Array.from({ length: n + 1 }, (_, i) => loc(e.pointAt(i / n))) };
    });
    const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-5;
    const chain = [segs.shift()];
    while (segs.length) {
      const end = chain[chain.length - 1].pts.at(-1);
      let i = segs.findIndex((g) => near(g.pts[0], end));
      if (i < 0) { i = segs.findIndex((g) => near(g.pts.at(-1), end)); if (i >= 0) segs[i].pts.reverse(); }
      if (i < 0) break; // not one closed loop: use what chains
      chain.push(segs.splice(i, 1)[0]);
    }
    const pts = [], bul = {};
    for (const g of chain) {
      if (g.arc) {
        const [a, m, b] = g.pts, h = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
        pts.push(a);
        if (h > 1e-9) { const nl = [-(b[1] - a[1]) / (2 * h), (b[0] - a[0]) / (2 * h)]; const sl = (m[0] - (a[0] + b[0]) / 2) * nl[0] + (m[1] - (a[1] + b[1]) / 2) * nl[1]; bul[pts.length - 1] = -sl / h; }
      } else pts.push(...g.pts.slice(0, -1));
    }
    return { id, kind: 'poly', points: pts, bulges: bul };
  }
  // `faceoff` {face: ref, dist}: the face's outline offset inwards by dist (SketchUp Offset);
  // it follows the face. Expands to a hidden outline + an offset of it.
  function resolveFaceOffset(s, body, fr) {
    const base = { id: s.id, op: s.op, construction: s.construction };
    let face = null;
    try { face = body && s.face ? matchFace(body, s.face, true) : null; } catch { face = null; }
    if (!face) return [{ ...base, kind: 'proj', projected: true, error: 'The offset face no longer exists' }];
    const src = { ...faceOutlineShape(face, fr, s.id + '~o'), construction: true, hidden: true };
    return [src, { ...base, kind: 'offset', src: src.id, dist: -num(s.dist, 2) }];
  }

  // constraint-solved copy of a sketch's shapes (the doc itself is not modified)
  function solvedShapes(feat, body, fr) {
    const shapes = JSON.parse(JSON.stringify(feat.shapes || [])).flatMap((x) => (x.kind === 'proj' ? [resolveProjection(x, body, fr)] : x.kind === 'faceoff' ? resolveFaceOffset(x, body, fr) : [x]));
    let info = null;
    if ((feat.constraints || []).length) info = solveSketch(shapes, feat.constraints, num);
    return { shapes, info };
  }

  function shapeDrawing(s) {
    const p = s.pattern;
    if (!p || p.type === 'none' || !p.type) return baseDrawing(s);
    let out = null;
    const fuse = (d) => { out = out ? out.fuse(d) : d; };
    if (p.type === 'linear') {
      const nx = Math.max(1, Math.round(num(p.nx, 1))), ny = Math.max(1, Math.round(num(p.ny, 1)));
      if (nx * ny > 400) throw new Error('Pattern too large (max 400 copies)');
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) fuse(baseDrawing(s).translate(i * num(p.dx, 10), j * num(p.dy, 10)));
    } else if (p.type === 'circular') {
      const n = Math.max(1, Math.round(num(p.count, 6)));
      if (n > 400) throw new Error('Pattern too large (max 400 copies)');
      const total = num(p.angle, 360);
      const step = Math.abs(total - 360) < 1e-6 ? total / n : (n > 1 ? total / (n - 1) : 0);
      const c = [num(p.ox, 0), num(p.oy, 0)];
      for (let i = 0; i < n; i++) fuse(baseDrawing(s).rotate(i * step, c));
    }
    return out;
  }

  // Closed loops formed by open paths (e.g. after Trim, or lines joined end to end)
  // Lines drawn by hand often miss each other by a hair (an end a fraction of a millimetre short of
  // another line or arc), and then no area closes. Join open path ends that nearly meet: ends within
  // tol of each other go to their midpoint, a lone end within tol of a line / arc / circle goes onto
  // it. tol scales with the drawing (0.2 % of its size, 0.05…0.5 mm). Returns copies plus the ends
  // that still touch nothing (`open`, sketch-local) so the UI can point at the gap.
  function healGaps(shapes) {
    const P = (q) => [num(q[0]), num(q[1])];
    const paths = shapes.filter((x) => !x.construction && !x.error && x.kind === 'poly' && x.open && (x.points || []).length >= 2)
      .map((x) => ({ x, pts: x.points.map(P), bul: Object.fromEntries(Object.entries(x.bulges || {}).map(([k, v]) => [k, num(v, 0)])) }));
    if (!paths.length) return { shapes, open: [] };
    // straight / arc / circle pieces of every non-construction shape, to land a lone end on
    const segs = [], circles = [];
    for (const x of shapes) {
      if (x.construction || x.error) continue;
      if (x.kind === 'circle') circles.push({ id: x.id, c: [num(x.cx), num(x.cy)], r: Math.max(num(x.d, 10), 0.01) / 2 });
      else if (x.kind === 'poly' && !x.open && (x.points || []).length >= 2) {
        const q = x.points.map(P);
        for (let i = 0; i < q.length; i++) segs.push({ id: x.id, i, a: q[i], b: q[(i + 1) % q.length], k: num((x.bulges || {})[i], 0) });
      } else if (x.kind === 'rect' && !num(x.r, 0)) {
        const w = num(x.w, 10) / 2, h = num(x.h, 10) / 2, an = num(x.angle, 0) * Math.PI / 180, c = Math.cos(an), sn = Math.sin(an);
        const q = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([u, v]) => [num(x.cx) + u * c - v * sn, num(x.cy) + u * sn + v * c]);
        for (let i = 0; i < 4; i++) segs.push({ id: x.id, i, a: q[i], b: q[(i + 1) % 4], k: 0 });
      }
    }
    for (const p of paths) for (let i = 0; i < p.pts.length - 1; i++) segs.push({ id: p.x.id, i, a: p.pts[i], b: p.pts[i + 1], k: p.bul[i] || 0, path: p });
    let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (const g of segs) for (const q of [g.a, g.b]) { lo = [Math.min(lo[0], q[0]), Math.min(lo[1], q[1])]; hi = [Math.max(hi[0], q[0]), Math.max(hi[1], q[1])]; }
    for (const c of circles) { lo = [Math.min(lo[0], c.c[0] - c.r), Math.min(lo[1], c.c[1] - c.r)]; hi = [Math.max(hi[0], c.c[0] + c.r), Math.max(hi[1], c.c[1] + c.r)]; }
    const tol = Math.min(0.5, Math.max(0.05, 0.002 * Math.hypot(hi[0] - lo[0], hi[1] - lo[1])));
    const d2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    // nearest point of a piece to q
    const near = (g, q) => {
      const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1], L = Math.hypot(dx, dy);
      if (L < 1e-12) return g.a;
      if (Math.abs(g.k) < 1e-9) { const t = Math.max(0, Math.min(1, ((q[0] - g.a[0]) * dx + (q[1] - g.a[1]) * dy) / (L * L))); return [g.a[0] + t * dx, g.a[1] + t * dy]; }
      const lx = -dy / L, ly = dx / L, m = [(g.a[0] + g.b[0]) / 2, (g.a[1] + g.b[1]) / 2];
      const f = L * (1 - g.k * g.k) / (4 * g.k), c = [m[0] + lx * f, m[1] + ly * f], r = d2(c, g.a);
      const sag = [m[0] - lx * g.k * L / 2, m[1] - ly * g.k * L / 2];
      const side = (z) => Math.sign(dx * (z[1] - g.a[1]) - dy * (z[0] - g.a[0]));
      const v = d2(q, c) > 1e-12 ? [c[0] + (q[0] - c[0]) * r / d2(q, c), c[1] + (q[1] - c[1]) * r / d2(q, c)] : g.a;
      if (side(v) === side(sag)) return v;
      return d2(q, g.a) < d2(q, g.b) ? g.a : g.b;
    };
    const ends = [];
    for (const p of paths) { ends.push({ p, j: 0 }); ends.push({ p, j: p.pts.length - 1 }); }
    const at = (e) => e.p.pts[e.j];
    // 1. ends that nearly meet → their midpoint
    const done = new Set();
    for (let i = 0; i < ends.length; i++) {
      if (done.has(i)) continue;
      const grp = [i];
      for (let j = i + 1; j < ends.length; j++) if (!done.has(j) && !(ends[j].p === ends[i].p && ends[i].p.pts.length === 2) && d2(at(ends[i]), at(ends[j])) < tol) grp.push(j);
      if (grp.length < 2) continue;
      const m = [0, 1].map((k) => grp.reduce((s, g) => s + at(ends[g])[k], 0) / grp.length);
      for (const g of grp) { ends[g].p.pts[ends[g].j] = m; done.add(g); ends[g].met = true; }
    }
    // 2. a lone end near a line / arc / circle → onto it
    const touches = (q, e) => {
      let best = null, bd = tol;
      for (const g of segs) {
        if (g.path === e.p && (g.i === e.j || g.i === e.j - 1)) continue;
        const v = near(g, q), d = d2(v, q);
        if (d < bd) { bd = d; best = v; }
      }
      for (const c of circles) { const d = Math.abs(d2(q, c.c) - c.r); if (d < bd && d2(q, c.c) > 1e-9) { bd = d; best = [c.c[0] + (q[0] - c.c[0]) * c.r / d2(q, c.c), c.c[1] + (q[1] - c.c[1]) * c.r / d2(q, c.c)]; } }
      return best;
    };
    for (const e of ends) {
      if (e.met) continue;
      const v = touches(at(e), e);
      if (v) { e.p.pts[e.j] = v; e.met = true; }
    }
    // the open path's own two ends meeting (a loop drawn as one chain) count as met
    for (const p of paths) if (p.pts.length > 2 && d2(p.pts[0], p.pts[p.pts.length - 1]) < tol) { const m = [0, 1].map((k) => (p.pts[0][k] + p.pts[p.pts.length - 1][k]) / 2); p.pts[0] = m; p.pts[p.pts.length - 1] = m; for (const e of ends) if (e.p === p) e.met = true; }
    const byId = new Map(paths.map((p) => [p.x.id, p]));
    const out = shapes.map((x) => byId.has(x.id) ? { ...x, points: byId.get(x.id).pts.map((q) => q.slice()) } : x);
    return { shapes: out, open: ends.filter((e) => !e.met).map((e) => at(e).slice()), tol };
  }
  function pathLoops(shapes) {
    const paths = shapes.filter((x) => !x.construction && x.kind === 'poly' && x.open)
      .map((x) => ({ id: x.id, op: x.op, pts: (x.points || []).map((q) => [num(q[0]), num(q[1])]), bulges: Object.fromEntries(Object.entries(x.bulges || {}).map(([k, v]) => [k, num(v, 0)])) }));
    const { loops, ids } = chainLoops(paths);
    const ops = new Map(paths.map((x) => [x.id, x.op]));
    return loops.map((segs, i) => {
      let pen = R.draw(segs[0].a);
      for (const g of segs) pen = Math.abs(g.bulge) > 1e-9 ? pen.bulgeArcTo(g.b, g.bulge) : pen.lineTo(g.b);
      return { drawing: pen.close(), cut: ids[i].every((id) => ops.get(id) === 'cut') };
    });
  }
  function sketchDrawing(feat) {
    const all = feat.shapes || [];
    SHAPES = new Map(all.map((x) => [x.id, x]));
    const shapes = all.filter((s) => !s.construction && !isOpen(s) && s.kind !== 'proj');
    const regions = shapes.map((s) => ({ d: () => shapeDrawing(s), cut: s.op === 'cut' }));
    for (const L of pathLoops(all)) regions.push({ d: () => L.drawing, cut: L.cut });
    const adds = regions.filter((r) => !r.cut), cuts = regions.filter((r) => r.cut);
    if (!adds.length) throw new Error('Sketch has no profile — draw a closed shape');
    let d = null;
    for (const r of adds) d = d ? d.fuse(r.d()) : r.d();
    for (const r of cuts) d = d.cut(r.d());
    return d;
  }

  // ---------- sketch regions (SketchUp-style faces) ----------
  // Every closed area bounded by the sketch's lines — and, for a sketch on a body face, by
  // that face's outline — becomes its own planar face ("cell"), so one can be extruded or
  // pushed/pulled on its own. Exact B-rep faces from OpenCascade's splitter.
  function occList(shapes) {
    const oc = R.getOC(), l = new oc.NCollection_List_TopoDS_Shape();
    for (const x of shapes) l.Append(x.wrapped);
    return l;
  }
  function occBool(kind, a, b) {
    const oc = R.getOC(), op = new oc[kind === 'cut' ? 'BRepAlgoAPI_Cut' : 'BRepAlgoAPI_Common'](a.wrapped, b.wrapped);
    try { if (op.HasErrors() || !op.IsDone()) throw new Error('boolean failed'); return R.cast(op.Shape()); } finally { op.delete(); }
  }
  // the sketch's lines as wires in space (splitter tools)
  function sketchWires(shapes, fr) {
    const tools = [], keep = SHAPES;
    SHAPES = new Map(shapes.map((x) => [x.id, x]));
    try {
      for (const x of shapes) {
        if (x.construction || x.error) continue;
        try {
          const d = x.kind === 'poly' && x.open ? polyPen(x, true) : x.kind === 'spline' && x.open ? splinePen(x, true) : shapeDrawing(x);
          const sk = d.sketchOnPlane(makePlane(fr));
          for (const r of sk.sketches ? sk.sketches : [sk]) { if (r.wire) tools.push(r.wire); else for (const w of r.wires.wires || []) tools.push(w); }
        } catch { /* bad shape: it simply splits nothing */ }
      }
    } finally { SHAPES = keep; }
    return tools;
  }
  // SketchUp: lines drawn on a part's face become edges of the part — every face they lie on is split
  // along them (a loop or an edge-to-edge line makes a new face; the rest stay as lines on the face).
  // The new edges are seams (coplanar faces either side), so later booleans keep them (see bool).
  function imprintBody(body, wires) {
    if (!body || !wires.length) return body;
    const oc = R.getOC(), out = [];
    let changed = false;
    for (const s of solidsOf(body)) {
      const sp = new oc.BRepAlgoAPI_Splitter(), la = occList([s]), lt = occList(wires);
      try {
        sp.SetArguments(la); sp.SetTools(lt); sp.Build();
        if (sp.HasErrors() || !sp.IsDone()) { out.push(s); continue; }
        const rs = solidsOf(R.cast(sp.Shape()));
        if (rs.length === 1 && rs[0].wrapped.ShapeType() === oc.TopAbs_ShapeEnum.TopAbs_SOLID) {
          // lines that split nothing stay as loose edges inside a face (an edge of only one face): split
          // again with just the new edges that do lie between two faces, so the part has no loose
          // edges (those lines are drawn as sketch lines instead and the Eraser takes them out)
          let r0 = rs[0];
          try {
            const faces = r0.faces, fe = faces.map((f) => f.edges);
            const nFaces = (e) => fe.reduce((n, list) => n + (list.some((x) => x.isSame(e)) ? 1 : 0), 0);
            const edges = r0.edges, counts = edges.map(nFaces);
            if (counts.some((c) => c === 1)) {
              const orig = s.edges, ob = orig.map(edgeBox);
              const isOrig = (e) => { let pts; try { pts = [0.25, 0.5, 0.75].map((t) => arr(e.pointAt(t))); } catch { return true; } return orig.some((k, i) => pts.every((q) => onEdge(q, k, ob[i]))); };
              const keepT = edges.filter((e, i) => counts[i] === 2 && !isOrig(e));
              if (!keepT.length) r0 = s;
              else {
                const sp2 = new oc.BRepAlgoAPI_Splitter(), la2 = occList([s]), lt2 = occList(keepT);
                try {
                  sp2.SetArguments(la2); sp2.SetTools(lt2); sp2.Build();
                  if (!sp2.HasErrors() && sp2.IsDone()) { const r2 = solidsOf(R.cast(sp2.Shape())); if (r2.length === 1 && r2[0].wrapped.ShapeType() === oc.TopAbs_ShapeEnum.TopAbs_SOLID) r0 = r2[0]; }
                } finally { sp2.delete(); la2.delete(); lt2.delete(); }
              }
            }
          } catch { /* keep the first split */ }
          out.push(r0); changed = changed || r0 !== s;
        } else out.push(s);
      } catch { out.push(s); } finally { sp.delete(); la.delete(); lt.delete(); }
    }
    return changed ? compound(out) : body;
  }
  // the pieces of an imprinted sketch's lines that did not become edges of the part (they close
  // nothing — SketchUp keeps them as loose lines); measured right after the imprint, so a line
  // later erased from the part does not come back as a drawn line
  function freeLines(out, body, fr) {
    const inPlane = (p) => Math.abs(V.dot(V.sub(p, fr.o), fr.n)) < 1e-4;
    const es = body.edges.filter((e) => { try { return inPlane(arr(e.startPoint)) && inPlane(arr(e.endPoint)) && inPlane(arr(e.pointAt(0.5))); } catch { return false; } });
    const ec = es.length ? R.makeCompound(es) : null;
    for (const sh of out.shapes) {
      const L = sh.lines; sh.allLines = L;
      if (!ec || !L) continue;
      const keep = [];
      for (let k = 0; k + 5 < L.length; k += 6) {
        const q = [(L[k] + L[k + 3]) / 2, (L[k + 1] + L[k + 4]) / 2, (L[k + 2] + L[k + 5]) / 2];
        let d = Infinity; try { d = R.measureDistanceBetween(R.makeVertex(q), ec); } catch { /* keep it */ }
        if (!(d < 0.05)) for (let j = 0; j < 6; j++) keep.push(L[k + j]);
      }
      sh.lines = keep;
    }
  }
  function sketchCells(shapes, drawing, fr, baseFace, extraTools) {
    const oc = R.getOC();
    const plane = () => makePlane(fr);
    const faces = [];
    if (drawing) { const sk = drawing.clone().sketchOnPlane(plane()); for (const r of sk.sketches ? sk.sketches : [sk]) faces.push(r.face()); }
    const tools = sketchWires(shapes, fr);
    // SketchUp: every line lying on a face is an edge of it — lines of earlier sketches on the
    // same face split it too, so a new line that ends on an old circle closes an area with it
    if (baseFace && tools.length && extraTools) tools.push(...extraTools());
    let args = faces;
    if (baseFace) {
      // the body face itself, plus the parts of the sketch that hang over its edge
      args = [baseFace];
      for (const f of faces) {
        try { const out = occBool('cut', f, baseFace); for (const g of out.faces || []) if (R.measureArea(g) > 1e-9) args.push(g); } catch { args.push(f); }
      }
    }
    if (!args.length) return [];
    if (!tools.length) return args.filter((f) => !baseFace || f !== baseFace);
    const sp = new oc.BRepAlgoAPI_Splitter();
    const la = occList(args), lt = occList(tools);
    try {
      sp.SetArguments(la); sp.SetTools(lt); sp.Build();
      if (sp.HasErrors() || !sp.IsDone()) throw new Error('split failed');
      const res = R.cast(sp.Shape());
      const out = (res.faces || []).filter((f) => R.measureArea(f) > 1e-9);
      if (!baseFace) return out;
      // a body face split by nothing is not a region of this sketch
      const whole = R.measureArea(baseFace);
      return out.filter((f) => Math.abs(R.measureArea(f) - whole) > 1e-6 * Math.max(1, whole) || V.dist(arr(f.center), arr(baseFace.center)) > 1e-6);
    } finally { sp.delete(); la.delete(); lt.delete(); }
  }
  // cells containing the given sketch-local points (u, v)
  function cellsAt(cells, fr, pts) {
    const picked = [];
    for (const q of pts || []) {
      const w = V.add(fr.o, V.add(V.mul(fr.x, num(q[0])), V.mul(fr.y, num(q[1]))));
      const vx = R.makeVertex(w);
      let best = null, bd = 1e-4;
      for (const c of cells) {
        let d = Infinity; try { d = R.measureDistanceBetween(vx, c); } catch { /* */ }
        if (d < bd) { bd = d; best = c; }
      }
      if (best && !picked.includes(best)) picked.push(best);
    }
    return picked;
  }
  // drawn: the area lies inside a closed shape of the sketch (shown filled, like a SketchUp face);
  // otherwise it is a piece of the body face the sketch sits on
  function meshCells(cells, drawn) {
    return cells.map((c) => {
      try {
        const m = R.makeCompound([c.clone()]).mesh({ tolerance: 0.02, angularTolerance: 0.1 });
        const tris = Array.from(m.triangles, (i) => [m.vertices[3 * i], m.vertices[3 * i + 1], m.vertices[3 * i + 2]]).flat();
        let isDrawn = !drawn;
        if (drawn && tris.length >= 9) {
          const q = [0, 1, 2].map((k) => (tris[k] + tris[3 + k] + tris[6 + k]) / 3);
          const vx = R.makeVertex(q);
          isDrawn = drawn.some((f) => { try { return R.measureDistanceBetween(vx, f) < 1e-6; } catch { return false; } });
        }
        return { tris, c: arr(c.center), area: R.measureArea(c), drawn: isDrawn };
      } catch { return { tris: [], c: arr(c.center), area: 0, drawn: false }; }
    });
  }
  function drawingFaces(drawing, fr) {
    if (!drawing) return [];
    const sk = drawing.clone().sketchOnPlane(makePlane(fr));
    return (sk.sketches ? sk.sketches : [sk]).map((r) => r.face());
  }

  // ---------- planes ----------
  function resolveFrame(feat, body) {
    const pl = feat.plane || { type: 'std', name: 'XY', offset: 0 };
    if (pl.type === 'face') {
      // Re-find the face on the current body so the sketch follows parametric changes.
      let f = null;
      if (body && pl.ref) f = matchFace(body, pl.ref, true);
      if (f) {
        const n = faceNormal(f) || V.norm(pl.ref.n);
        return { ...frameFromNormal(n, arr(f.center)), attached: true };
      }
      return { ...frameFromNormal(pl.ref.n, pl.ref.p), attached: false };
    }
    const sp = STD_PLANES[pl.name] || STD_PLANES.XY;
    const off = num(pl.offset, 0);
    return { o: V.mul(sp.n, off), x: sp.x, n: sp.n, y: V.cross(sp.n, sp.x), attached: true };
  }
  const makePlane = (fr, shift = 0) => new Plane(V.add(fr.o, V.mul(fr.n, shift)), fr.x, fr.n);

  // ---------- topology matching (points stand in for persistent names) ----------
  // Edges are matched by their midpoint first; when that moved (an earlier dimension changed)
  // by their topology: the type and normal of the two faces they join, plus their own type,
  // then the nearest such edge. This keeps fillets/chamfers attached through resizes.
  function faceSig(f) { return { t: f.geomType, n: f.geomType === 'PLANE' ? faceNormal(f) : null }; }
  // inside (concave) edge: stepping from the edge into one of its faces moves along the other
  // face's normal (the other face looks back at it)
  function edgeFaces(body, e) { return body.faces.filter((f) => f.edges.some((x) => x.isSame(e))); }
  // The rim of a round hole on a flat face, at any angle: an edge between a planar face and a
  // cylinder whose outward normal points at its own axis (material outside: a hole, not a peg).
  // The face may be tilted and the hole may meet it at an angle (the rim is then an ellipse).
  // Returns { c: where the hole's axis meets the face, r, n: hole axis pointing out of the
  // material, cos: |cos| of the angle between hole and face normal }, or null.
  function holeEdge(body, e) {
    const fs = edgeFaces(body, e);
    const flat = fs.find((f) => f.geomType === 'PLANE');
    const wall = fs.find((f) => f !== flat && /^CYLIND/.test(f.geomType)); // replicad says 'CYLINDRE'
    if (!flat || !wall) return null;
    let ci; try { ci = cylinderInfo(wall); } catch { return null; }
    const r = ci.r, a = V.norm(ci.dir), L = ci.loc, n = faceNormal(flat);
    if (!n || !(r > 0)) return null;
    const cosA = V.dot(n, a);
    if (Math.abs(cosA) < 0.26) return null; // hole runs within 15° of the face: not a hole through it
    const up = cosA > 0 ? a : V.mul(a, -1);
    const Q = arr(e.pointAt(0));
    const c = V.add(L, V.mul(a, V.dot(V.sub(Q, L), n) / cosA)); // axis ∩ face plane
    const offAxis = (p) => { const d = V.sub(p, L); return V.len(V.sub(d, V.mul(a, V.dot(d, a)))); };
    const q = arr(e.pointAt(0.25)), foot = V.add(L, V.mul(a, V.dot(V.sub(q, L), a)));
    const nw = faceNormal(wall, q);
    if (!nw || V.dot(nw, V.sub(foot, q)) <= 0) return null; // the wall faces away from the axis: a peg
    // the rim may be split into several edges: together, the face's edges on this hole's wall must
    // go all the way round (a slot's rounded end does not). Rim = ellipse with semi-axes r, r/cos.
    let len = 0;
    for (const x of flat.edges) {
      if ([0, 0.5, 1].every((t) => Math.abs(offAxis(arr(x.pointAt(t))) - r) < 1e-4 && Math.abs(V.dot(V.sub(arr(x.pointAt(t)), c), n)) < 1e-4)) len += R.measureLength(x);
    }
    const A2 = r / Math.abs(cosA), hh = ((A2 - r) / (A2 + r)) ** 2;
    const perim = Math.PI * (A2 + r) * (1 + (3 * hh) / (10 + Math.sqrt(4 - 3 * hh)));
    if (len < perim * 0.99) return null;
    return { c, r, n: up, cos: Math.abs(cosA) };
  }
  function isConcave(body, e, fs) {
    fs = fs || edgeFaces(body, e);
    if (fs.length !== 2) return false;
    try {
      const m = arr(e.pointAt(0.5)), t = V.norm(V.sub(arr(e.pointAt(0.51)), arr(e.pointAt(0.49))));
      const n1 = arr(fs[0].normalAt(m)), n2 = arr(fs[1].normalAt(m));
      let d = V.norm(V.cross(n1, t));
      const eps = Math.max(1e-3, diag(body) * 1e-4), vx = (q) => R.makeVertex(q);
      const da = R.measureDistanceBetween(vx(V.add(m, V.mul(d, eps))), fs[0]), db = R.measureDistanceBetween(vx(V.sub(m, V.mul(d, eps))), fs[0]);
      if (db < da) d = V.mul(d, -1);
      return V.dot(d, n2) > 1e-6;
    } catch { return false; }
  }
  function chainJoin(body, picked) {
    const out = [...picked], seen = (e) => out.some((x) => x.isSame(e));
    const ends = (e) => { try { return [arr(e.startPoint), arr(e.endPoint)]; } catch { return []; } };
    const queue = picked.filter((e) => isConcave(body, e));
    const all = body.edges;
    while (queue.length) {
      const e = queue.shift(), fe = edgeFaces(body, e), pe = ends(e);
      for (const g of all) {
        if (seen(g)) continue;
        const pg = ends(g);
        if (!pe.some((a) => pg.some((b) => V.dist(a, b) < 1e-6))) continue;
        const fg = edgeFaces(body, g);
        if (!fg.some((x) => fe.some((y) => y.isSame(x)))) continue;
        if (!isConcave(body, g, fg)) continue;
        out.push(g); queue.push(g);
      }
    }
    return out;
  }
  // pre (optional, from meshBody): {faces, fEdges, info} so big bodies are walked once
  function edgeAdjacency(body, pre) {
    const map = new Map(); // edge hash → [faceSig]
    const faces = pre ? pre.faces : body.faces;
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      const sig = pre ? { t: pre.info[i].type, n: pre.info[i].planar ? pre.info[i].n : null } : faceSig(f);
      for (const e of pre ? pre.fEdges[i] : f.edges) { const k = e.hashCode; if (!map.has(k)) map.set(k, []); const l = map.get(k); if (!l.some((x) => x === sig)) l.push(sig); }
    }
    return map;
  }
  const sigEq = (a, b) => a.t === b.t && (!a.n || !b.n ? !a.n && !b.n : V.dot(a.n, b.n) > 0.995);
  const adjEq = (A, B) => {
    if (!A || !B || A.length !== B.length) return false;
    if (A.length === 1) return sigEq(A[0], B[0]);
    return (sigEq(A[0], B[0]) && sigEq(A[1], B[1])) || (sigEq(A[0], B[1]) && sigEq(A[1], B[0]));
  };
  function matchEdges(body, refs) {
    const edges = body.edges;
    const mids = edges.map((e) => arr(e.pointAt(0.5)));
    const scale = diag(body);
    let adj = null;
    const found = [], missing = [];
    for (const r of refs || []) {
      let best = -1, bd = Infinity;
      mids.forEach((m, i) => { const d = V.dist(m, r.p); if (d < bd) { bd = d; best = i; } });
      if (best >= 0 && bd < Math.max(0.5, scale * 0.002)) { found.push(edges[best]); continue; }
      if (r.adj && r.adj.length) {
        if (!adj) adj = edgeAdjacency(body);
        let b2 = -1, d2 = Infinity;
        edges.forEach((e, i) => {
          if (r.t && e.geomType !== r.t) return;
          if (!adjEq(adj.get(e.hashCode), r.adj)) return;
          const d = V.dist(mids[i], r.p);
          if (d < d2) { d2 = d; b2 = i; }
        });
        if (b2 >= 0 && d2 < scale * 0.75 + 1) { found.push(edges[b2]); continue; }
      }
      missing.push(r);
    }
    return { found, missing };
  }
  // Face normal that never throws: the centre of mass of e.g. a full cylinder lies on its
  // axis, where projecting onto the surface is undefined and OpenCascade raises.
  function faceNormal(f, c) {
    let n = null;
    try { n = arr(f.normalAt(c || f.center)); } catch { /* fall through */ }
    if (!n || !n.every(Number.isFinite) || V.len(n) < 1e-9) {
      try { n = arr(f.normalAt()); } catch { n = null; }
    }
    return n && V.len(n) > 1e-9 ? V.norm(n) : null;
  }
  function matchFace(body, ref, planarOnly) {
    let best = null, bd = Infinity;
    const cands = [];
    for (const f of body.faces) {
      if (planarOnly && f.geomType !== 'PLANE') continue;
      if (ref.t && f.geomType !== ref.t) continue;
      const c = arr(f.center);
      const n = faceNormal(f);
      if (ref.n && (!n || V.dot(n, V.norm(ref.n)) < 0.999)) continue;
      const d = V.dist(c, ref.p);
      cands.push([f, d]);
      if (d < bd) { bd = d; best = f; }
    }
    // q: a point picked on the face — tells apart faces that share a centre (a disc inside a ring)
    if (ref.q && cands.length > 1) {
      let qb = null, qd = Infinity;
      for (const [f, d] of cands) {
        let g = Infinity; try { g = R.measureDistanceBetween(R.makeVertex(ref.q), f); } catch { /* skip */ }
        if (g < 1e-4 && d < qd) { qd = d; qb = f; }
      }
      if (qb) return qb;
    }
    return best;
  }
  function diag(body) {
    const b = body.boundingBox.bounds;
    return V.dist(b[0], b[1]);
  }

  // A body may hold several solids (a compound): "New body" adds one without merging.
  function solidsOf(shape) {
    if (!shape) return [];
    if (shape.constructor && shape.constructor.name === 'Solid') return [shape];
    try { const s = shape.solids; if (s && s.length) return s; } catch { /* not a compound */ }
    return [shape];
  }
  const compound = (list) => (list.length === 1 ? list[0] : R.makeCompound(list));
  // ---- SketchUp-style seams: lines drawn on a face stay as edges that split it, even after booleans.
  // A seam is an edge between two coplanar faces of the same shape (OpenCascade's clean-up would
  // merge them, so booleans run unsimplified and the clean-up keeps those edges).
  const seamCache = new WeakMap();
  function seamEdges(shape, pre) {
    if (seamCache.has(shape)) return seamCache.get(shape);
    const groups = new Map();
    const faces = pre ? pre.faces : shape.faces;
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      let n, c;
      if (pre) { const fi = pre.info[i]; if (!fi.planar || !fi.n || !fi.c) continue; n = fi.n; c = fi.c; }
      else {
        if (f.geomType !== 'PLANE') continue;
        n = faceNormal(f); if (!n) continue;
        try { c = arr(f.center); } catch { continue; }
      }
      const key = n.map((v) => Math.round(v * 1e5)).join(',') + '|' + Math.round(V.dot(n, c) * 1e4);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(pre ? { f, edges: pre.fEdges[i] } : { f, edges: f.edges });
    }
    // an edge shared by two faces of one coplanar group (hash buckets + isSame: big meshes have 100k edges)
    const out = [];
    for (const fs of groups.values()) {
      if (fs.length < 2) continue;
      const seen = new Map(); // hashCode → [{e, face}]
      const added = new Map();
      fs.forEach((g, i) => {
        for (const e of g.edges) {
          const h = e.hashCode;
          const l = seen.get(h) || [];
          const other = l.find((x) => x.i !== i && x.e.isSame(e));
          if (other) {
            const al = added.get(h) || [];
            if (!al.some((x) => x.isSame(e))) { al.push(e); added.set(h, al); out.push(e); }
          } else if (!l.some((x) => x.i === i && x.e.isSame(e))) { l.push({ e, i }); seen.set(h, l); }
        }
      });
    }
    seamCache.set(shape, out);
    return out;
  }
  // edges of a solid's caps (faces parallel to the sketch plane): the outline of pulled sketch areas
  function capEdges(solid, n) {
    const out = [];
    for (const f of solid.faces) { const fn = f.geomType === 'PLANE' && faceNormal(f); if (fn && Math.abs(V.dot(fn, n)) > 0.999999) out.push(...f.edges); }
    return out;
  }
  function edgeBox(e) { const b = e.boundingBox.bounds; return [b[0].map((v) => v - 1e-4), b[1].map((v) => v + 1e-4)]; }
  const inBox = (p, b) => p.every((v, k) => v >= b[0][k] && v <= b[1][k]);
  function onEdge(p, k, kb) {
    if (!inBox(p, kb)) return false;
    try { return R.measureDistanceBetween(R.makeVertex(p), k) < 1e-5; } catch { return false; }
  }
  function unifyKeeping(shape, keep) {
    const occ = R.getOC();
    const U = new occ.ShapeUpgrade_UnifySameDomain(shape.wrapped, true, true, false);
    const kb = keep.map(edgeBox);
    for (const e of shape.edges) {
      let pts; try { pts = [0, 0.5, 1].map((t) => arr(e.pointAt(t))); } catch { continue; }
      if (keep.some((k, i) => pts.every((p) => onEdge(p, k, kb[i])))) U.KeepShape(e.wrapped);
    }
    U.Build();
    const out = R.cast(U.Shape());
    U.delete();
    return out;
  }
  function bool(a, b, op, extraKeep) {
    const keep = [...seamEdges(a), ...(extraKeep || [])];
    if (!keep.length) return op === 'cut' ? a.cut(b) : op === 'intersect' ? a.intersect(b) : a.fuse(b);
    const raw = op === 'cut' ? a.cut(b, { simplify: false }) : op === 'intersect' ? a.intersect(b, { simplify: false }) : a.fuse(b, { simplify: false });
    try { return unifyKeeping(raw, keep); } catch { return op === 'cut' ? a.cut(b) : op === 'intersect' ? a.intersect(b) : a.fuse(b); }
  }

  // own: (push/pull, op 'auto') new material belongs to the one component it overlaps most;
  // otherwise an explicit Join merges every component it touches.
  // keep: extra edges to keep as seams (the outline of pulled sketch areas)
  // Pipe / duct: straight tube or elbow (smooth, or mitred gores like sheet-metal duct).
  // Built standing: the start face is centred on `position`, running up +Z; an elbow turns
  // towards +X about a centre R to the side. "Lying" turns it so the bend lies flat on the bed.
  function pipeInfo(f) {
    const od = num(f.od, 206), id = num(f.idia, 203);
    if (!(od > 0)) throw new Error('Outer diameter must be greater than zero');
    if (!(id >= 0) || id >= od) throw new Error('Inner diameter must be smaller than the outer diameter (0 = solid bar)');
    const ro = od / 2, ri = id / 2;
    if (f.kind !== 'elbow') {
      const L = num(f.len, 300);
      if (!(L > 0)) throw new Error('Length must be greater than zero');
      return { ro, ri, L };
    }
    const A = num(f.angle, 90), Rb = num(f.radius, od), L0 = num(f.len0, 0), L1 = num(f.len1, 0);
    const N = Math.round(num(f.segments, 0));
    if (!(A > 0 && A <= 180)) throw new Error('Bend angle must be between 0 and 180°');
    if (!(Rb > ro + 1e-6)) throw new Error(`Bend radius must be more than half the outer diameter (over ${+(ro).toFixed(2)} mm), measured to the pipe's centre line`);
    if (L0 < 0 || L1 < 0) throw new Error('Straight lengths cannot be negative');
    if (N !== 0 && (N < 2 || N > 30)) throw new Error('Segments: 0 for a smooth bend, or 2 to 30 pieces');
    if (N && A / (N - 1) > 90 + 1e-9) throw new Error(`${N} pieces is too few for a ${A}° bend: each joint can turn at most 90°. Use ${Math.ceil(A / 90) + 1} or more`);
    return { ro, ri, A, Rb, L0, L1, N };
  }
  function tube(ro, ri, len, p, d) {
    let t = R.makeCylinder(ro, len, p, d);
    if (ri > 0) t = t.cut(R.makeCylinder(ri, len + 2, V.sub(p, d), d));
    return t;
  }
  function makePipe(f) {
    const g = pipeInfo(f);
    let s;
    if (f.kind !== 'elbow') s = tube(g.ro, g.ri, g.L, [0, 0, 0], [0, 0, 1]);
    else {
      const { ro, ri, A, Rb, L0, L1, N } = g;
      const rad = (a) => a * Math.PI / 180;
      const C = [Rb, 0, L0];                                   // bend centre
      const dirAt = (a) => [Math.sin(rad(a)), 0, Math.cos(rad(a))];        // pipe direction
      const ptAt = (a) => [Rb - Rb * Math.cos(rad(a)), 0, L0 + Rb * Math.sin(rad(a))]; // centre line
      const parts = [];
      if (L0 > 0) parts.push(tube(ro, ri, L0, [0, 0, 0], [0, 0, 1]));
      if (!N) {
        let d = R.drawCircle(ro);
        if (ri > 0) d = d.cut(R.drawCircle(ri));
        let el = d.sketchOnPlane(new Plane([0, 0, L0], [1, 0, 0], [0, 0, 1])).revolve([0, 1, 0], { origin: C, angle: A });
        parts.push(el);
      } else {
        const dl = A / (N - 1), big = (Rb + ro) * 3, half = Rb * Math.tan(rad(dl / 2)) + 2 * ro;
        const ray = (a) => [C[0] - big * Math.cos(rad(a)), C[2] + big * Math.sin(rad(a))]; // (x, z)
        for (let k = 0; k < N; k++) {
          const a = k * dl, a0 = Math.max(0, a - dl / 2), a1 = Math.min(A, a + dl / 2);
          const d = dirAt(a), p = ptAt(a);
          const piece = tube(ro, ri, 2 * half, V.sub(p, V.mul(d, half)), d);
          // wedge between the two mitre planes (radial planes through the bend axis)
          const w = R.draw([C[0], C[2]]).lineTo(ray(a0)).lineTo(ray((a0 + a1) / 2)).lineTo(ray(a1)).close()
            .sketchOnPlane(new Plane([0, big, 0], [1, 0, 0], [0, -1, 0])).extrude(2 * big);
          parts.push(piece.intersect(w));
        }
      }
      if (L1 > 0) parts.push(tube(ro, ri, L1, ptAt(A), dirAt(A)));
      s = parts[0];
      for (let i = 1; i < parts.length; i++) s = s.fuse(parts[i]);
    }
    if (f.lay === 'flat') s = s.rotate(-90, [0, 0, 0], [1, 0, 0]).translate([0, 0, g.ro]);
    const p = (f.position || [0, 0, 0]).map((x) => num(x));
    return s.translate(p);
  }

  function combine(body, solid, op, own, keep) {
    if (op === 'new') return body ? compound([...solidsOf(body), ...solidsOf(solid)]) : solid;
    if (op === 'cut' && !body) throw new Error('Nothing to cut — create a body first');
    if (op === 'intersect' && !body) throw new Error('Nothing to intersect');
    if (!body) return solid;
    const parts = solidsOf(body);
    if (parts.length <= 1) {
      const out = bool(body, solid, op === 'cut' || op === 'intersect' ? op : 'fuse', keep);
      // a cut / intersection that leaves nothing must fail, not produce an empty (invisible) body
      if (op !== 'join' && op !== 'fuse') { let v = 1; try { v = R.measureVolume(out); } catch { /* keep */ } if (!(v > 1e-9)) throw new Error(op === 'cut' ? 'That removes the whole part — push less than its thickness' : 'Nothing is left after the intersection'); }
      return out;
    }
    // several components: each keeps its identity — new material joins the component it
    // touches (the one it overlaps most), a cut removes material from every component it reaches
    const touch = (p) => { try { return R.measureDistanceBetween(p, solid) < 1e-6; } catch { return true; } };
    if (op === 'cut' || op === 'intersect') {
      const out = [];
      for (const p of parts) {
        if (op === 'cut' && !touch(p)) { out.push(p); continue; }
        try { out.push(...solidsOf(bool(p, solid, op, keep)).filter((x) => { try { return R.measureVolume(x) > 1e-9; } catch { return true; } })); } catch { out.push(p); }
      }
      if (!out.length) throw new Error(op === 'cut' ? 'The cut removes everything' : 'Nothing is left after the intersection');
      return compound(out);
    }
    // new material joins every component it touches — also for Push/Pull and pulled areas (`own`):
    // a shape drawn across a block and a cylinder standing on it makes them one part, as the user
    // expects. (Before 0.21.20 `own` added it only to the component it overlapped most, so a part
    // made separately stayed separate even with new material bridging the two.)
    {
      const hit = parts.map((p, i) => (touch(p) ? i : -1)).filter((i) => i >= 0);
      if (!hit.length) return compound([...parts, ...solidsOf(solid)]);
      let merged = solid;
      for (const i of hit) merged = bool(parts[i], merged, 'fuse', keep);
      const out = [];
      parts.forEach((p, i) => { if (i === hit[0]) out.push(...solidsOf(merged)); else if (!hit.includes(i)) out.push(p); });
      return compound(out);
    }
  }

  // Join/cut that leaves the body unchanged (the new solid lies inside it / misses it): say so,
  // so an extrude that went the "wrong" way is not silently invisible.
  function combineChecked(body, solid, op, warn, own, keep) {
    const out = combine(body, solid, op, own, keep);
    if (body && (op === 'join' || op === 'cut' || !op)) {
      try {
        const v0 = R.measureVolume(body), v1 = R.measureVolume(out);
        if (Math.abs(v1 - v0) <= Math.max(1e-6, v0 * 1e-7)) {
          warn.push(op === 'cut'
            ? 'Cut does not touch the body — nothing was removed. Try the other direction (negative distance or Flip).'
            : 'Join added nothing — the new shape lies inside the body. To remove material choose Cut, or extrude the other way.');
        }
      } catch { /* volume not measurable: skip the hint */ }
    }
    return out;
  }

  function kernelDetail(e) {
    try {
      if (oc && typeof oc.getExceptionMessage === 'function') {
        const m = oc.getExceptionMessage(e);
        const t = Array.isArray(m) ? m.filter(Boolean).join(': ') : String(m || '');
        if (t) return t;
      }
    } catch { /* not decodable */ }
    return '';
  }
  function wrap(e, hint) {
    if (e instanceof Error) return e.message;
    if (typeof e === 'number' || (e && e.constructor && /Exception/.test(e.constructor.name)) || String(e).includes('WebAssembly')) {
      const d = kernelDetail(e);
      return (hint || 'Geometry kernel could not compute this (try smaller values or different edges)') + (d ? ` [${d}]` : '');
    }
    return String(e);
  }
  const HINTS = {
    shell: 'Shell failed — the wall is probably thicker than a fillet radius or a pocket/feature is thinner than the wall. Try a thinner wall, or move Shell earlier in the history (before fillets and pockets).',
    fillet: 'Fillet failed — the radius is too large for the selected edges, or the edges meet in a way the kernel cannot round. Try a smaller radius or fewer edges.',
    chamfer: 'Chamfer failed — the size is too large for the selected edges. Try a smaller size or fewer edges.',
    extrude: 'Extrude failed — the kernel could not combine this solid with the body. Check the sketch for overlapping or zero-width regions.',
    revolve: 'Revolve failed — the profile must lie entirely on one side of the axis.',
  };

  // ---------- sweep ----------
  // Profile regions → [{outer: wire, inner: [wires]}]
  function profileRegions(sk) {
    const regs = sk.outerSketch ? [sk] : sk.sketches ? sk.sketches : [sk];
    return regs.map((r) => (r.outerSketch ? { outer: r.outerSketch.wire, inner: r.innerSketches.map((x) => x.wire) } : { outer: r.wire, inner: [] }));
  }
  function sweepSolid(pc, pathSk, f, warn) {
    const shapes = (pathSk.shapes || []).filter((x) => x.kind !== 'text');
    let ps = f.pathShape ? shapes.find((x) => x.id === f.pathShape) : null;
    if (!ps) ps = shapes.find((x) => x.kind === 'poly' && x.open) || shapes.find((x) => !x.construction) || shapes[0];
    if (!ps) throw new Error('The path sketch is empty — draw a path (open polyline) in it');
    const pathDrawing = ps.kind === 'poly' ? polyPen(ps, true) : baseDrawing(ps);
    const pathSketch = pathDrawing.sketchOnPlane(makePlane(pathSk.frame));
    const spine = pathSketch.wire;
    if (!spine) throw new Error('The path must be a single connected curve');
    let profile;
    if (f.align === 'inplace') {
      profile = pc.drawing.clone().sketchOnPlane(makePlane(pc.frame));
    } else {
      // place the profile sketch's origin on the path start, perpendicular to the path
      const p0 = arr(spine.startPoint), t = V.norm(arr(spine.tangentAt(1e-9)));
      let up = pathSk.frame.n;
      if (Math.abs(V.dot(up, t)) > 0.999) up = pathSk.frame.x;
      // profile X runs along the path sketch's normal (with it in the path plane, booleans
      // between the walls of a hollow profile fail in OpenCascade)
      profile = pc.drawing.clone().sketchOnPlane(new Plane(p0, V.norm(V.sub(up, V.mul(t, V.dot(up, t)))), t));
    }
    const cfg = { forceProfileSpineOthogonality: f.align !== 'inplace', transitionMode: f.corners === 'round' ? 'round' : 'right' };
    if (pathSketch.baseFace) cfg.support = pathSketch.baseFace.wrapped;
    const one = (w) => R.genericSweep(w, spine, cfg, false);
    let out = null;
    const regs = profileRegions(profile);
    for (const r of regs) {
      let sol = one(r.outer);
      for (const w of r.inner) sol = sol.cut(one(w));
      out = out ? out.fuse(sol) : sol;
    }
    if (!out) throw new Error('The profile sketch has no closed shape');
    try { if (R.measureVolume(out) < 1e-9) throw 0; } catch { throw new Error('Sweep produced no volume — check that the profile is not larger than the path\'s bends'); }
    return out;
  }

  // ---------- joints (assemblies) ----------
  // A connector is a picked face: a flat face gives its centre and normal, a cylindrical face
  // its axis (through the middle of the face). The moving body is the one holding connector
  // `moving`; it is placed so its connector meets connector `fixed`, then turned (revolute) or
  // slid (slider) by the joint value.
  function rotPoint(p, angDeg, axis, origin = [0, 0, 0]) {
    const k = V.norm(axis), t = angDeg * D2R, c = Math.cos(t), sn = Math.sin(t);
    const v = V.sub(p, origin);
    const r = V.add(V.add(V.mul(v, c), V.mul(V.cross(k, v), sn)), V.mul(k, V.dot(k, v) * (1 - c)));
    return V.add(r, origin);
  }
  function connector(body, solids, ref, label) {
    if (!ref || !ref.p) throw new Error(`Pick the ${label} face`);
    let face = null;
    if (ref.t && /CYLI/.test(ref.t)) { const c = findCylinder(body, ref.p.map((x) => num(x))); face = c && c.face; }
    else face = matchFace(body, ref, false);
    if (!face) throw new Error(`The ${label} face no longer exists — pick it again`);
    const si = solids.findIndex((so) => so.faces.some((x) => x.isSame(face)));
    if (si < 0) throw new Error(`The ${label} face is not on a body`);
    if (face.geomType === 'PLANE') return { si, p: arr(face.center), n: faceNormal(face), planar: true };
    if (/CYLI/.test(face.geomType)) {
      const ci = cylinderInfo(face);
      return { si, p: V.add(ci.loc, V.mul(ci.dir, (ci.v1 + ci.v2) / 2)), n: V.norm(ci.dir), planar: false };
    }
    return { si, p: arr(face.center), n: faceNormal(face) || [0, 0, 1], planar: true };
  }
  function jointApply(body, f) {
    const solids = solidsOf(body);
    if (solids.length < 2) throw new Error('Joints connect separate bodies — create a second body with “New body”');
    const M = connector(body, solids, f.moving, 'moving part');
    const T = connector(body, solids, f.fixed, 'fixed part');
    if (M.si === T.si) throw new Error('Both faces are on the same body — pick a face on each of the two parts');
    // align: flat faces meet face to face (normals opposed), axes line up
    let want = M.planar || T.planar ? V.mul(T.n, -1) : T.n;
    if (f.flip) want = V.mul(want, -1);
    let b = solids[M.si].clone();
    let pM = M.p;
    const c = V.dot(M.n, want);
    if (c < 0.999999) {
      const ax = c < -0.999999 ? (Math.abs(M.n[0]) < 0.9 ? V.norm(V.cross(M.n, [1, 0, 0])) : V.norm(V.cross(M.n, [0, 1, 0]))) : V.norm(V.cross(M.n, want));
      const ang = Math.acos(Math.max(-1, Math.min(1, c))) / D2R;
      b = b.rotate(ang, [0, 0, 0], ax);
      pM = rotPoint(pM, ang, ax);
    }
    const target = V.add(T.p, V.mul(T.n, num(f.offset, 0)));
    b = b.translate(V.sub(target, pM));
    const kind = f.kind || 'rigid';
    const lo = num(f.min, kind === 'slider' ? 0 : 0), hi = num(f.max, kind === 'slider' ? 20 : 360);
    let val = num(f.value, 0);
    if (kind !== 'rigid' && f.limits && (val < lo || val > hi)) throw new Error(`The joint value must be between ${lo} and ${hi}`);
    const turn = num(f.angle, 0) + (kind === 'revolute' ? val : 0);
    if (Math.abs(turn) > 1e-9) b = b.rotate(turn, target, T.n);
    if (kind === 'slider' && Math.abs(val) > 1e-9) b = b.translate(V.mul(T.n, val));
    const out = solids.map((x, i) => (i === M.si ? b : x));
    return { body: compound(out), info: { moving: M.si, fixed: T.si, kind, axis: { p: target, n: T.n }, value: kind === 'rigid' ? 0 : val } };
  }

  // Pairs of bodies whose volumes overlap (assembly check).
  // separate components that share a face or overlap (not just a line / point): groups of
  // component indices, so the UI can offer to join parts left separate by older files
  function touchingParts(body, max = 30) {
    const parts = body ? solidsOf(body) : [];
    if (parts.length < 2 || parts.length > max) return [];
    const box = parts.map((x) => { try { return x.boundingBox.bounds; } catch { return null; } });
    const up = parts.map((_, i) => i), find = (i) => (up[i] === i ? i : (up[i] = find(up[i])));
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      if (!box[i] || !box[j]) continue;
      const ov = [0, 1, 2].map((k) => Math.min(box[i][1][k], box[j][1][k]) - Math.max(box[i][0][k], box[j][0][k]));
      if (ov.some((v) => v < -1e-6) || ov.filter((v) => v > 1e-3).length < 2) continue; // apart, or only an edge's worth
      let d = 1; try { d = R.measureDistanceBetween(parts[i], parts[j]); } catch { continue; }
      if (d > 1e-6) continue;
      let one = false; try { one = solidsOf(parts[i].fuse(parts[j])).length === 1; } catch { /* */ }
      if (one) up[find(i)] = find(j);
    }
    const g = new Map(); parts.forEach((_, i) => { const r = find(i); if (!g.has(r)) g.set(r, []); g.get(r).push(i); });
    return [...g.values()].filter((x) => x.length > 1);
  }

  function interference(body) {
    const solids = solidsOf(body);
    const out = [];
    const bbs = solids.map((x) => x.boundingBox.bounds);
    const hit = (a, b) => [0, 1, 2].every((k) => a[0][k] < b[1][k] - 1e-6 && b[0][k] < a[1][k] - 1e-6);
    for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) {
      if (!hit(bbs[i], bbs[j])) continue;
      let v = 0, bb = null;
      try { const x = solids[i].intersect(solids[j]); v = R.measureVolume(x); if (v > 1e-6) bb = x.boundingBox.bounds; } catch { v = 0; }
      if (v > 1e-6) out.push({ a: i, b: j, volume: v, bounds: bb });
    }
    return { count: solids.length, clashes: out };
  }

  // ---------- modelled threads ----------
  function cylinderInfo(face) {
    if (!oc) throw new Error('Threads need the geometry kernel handle');
    const ad = new oc.BRepAdaptor_Surface(face.wrapped, true);
    try {
      const cy = ad.Cylinder(), ax = cy.Axis(), L = ax.Location(), D = ax.Direction();
      const loc = [L.X(), L.Y(), L.Z()], dir = [D.X(), D.Y(), D.Z()];
      const v1 = ad.FirstVParameter(), v2 = ad.LastVParameter();
      const u1 = ad.FirstUParameter(), u2 = ad.LastUParameter();
      const out = { r: cy.Radius(), loc, dir, v1: Math.min(v1, v2), v2: Math.max(v1, v2), full: Math.abs(u2 - u1) >= 2 * Math.PI - 1e-6 };
      cy.delete?.(); ax.delete?.(); L.delete?.(); D.delete?.();
      return out;
    } finally { ad.delete?.(); }
  }
  function findCylinder(body, p) {
    let best = null, bd = Infinity;
    for (const face of body.faces) {
      if (face.geomType !== 'CYLINDRE' && face.geomType !== 'CYLINDER') continue;
      let ci;
      try { ci = cylinderInfo(face); } catch { continue; }
      const rel = V.sub(p, ci.loc), t = V.dot(rel, ci.dir);
      const radial = V.sub(rel, V.mul(ci.dir, t));
      let d = Math.abs(V.len(radial) - ci.r);
      if (t < ci.v1 - 1e-3) d += ci.v1 - t; else if (t > ci.v2 + 1e-3) d += t - ci.v2;
      if (d < bd) { bd = d; best = { face, ...ci, radial }; }
    }
    return bd < 0.5 ? best : null;
  }
  function threadSolid(body, f, warn) {
    if (!f.face || !f.face.p) throw new Error('Pick a cylindrical face (a shaft or a hole)');
    const P0 = f.face.p.map((x) => num(x));
    const cy = findCylinder(body, P0);
    if (!cy) throw new Error('The chosen cylindrical face no longer exists — pick it again');
    // internal (hole) when the face's outward normal points at the axis
    let n = null;
    try { n = arr(cy.face.normalAt(P0)); } catch { n = f.face.n || null; }
    const internal = f.kind === 'internal' ? true : f.kind === 'external' ? false : n ? V.dot(n, cy.radial) < 0 : false;
    const dia = cy.r * 2;
    let preset = THREAD_SIZES.find((t) => t.name === f.size);
    if (!preset) {
      // auto: external → nearest major Ø; internal → nearest tap-drill Ø (major − pitch)
      let bd = Infinity;
      for (const t of THREAD_SIZES) {
        const d = Math.abs((internal ? t.d - t.p : t.d) - dia);
        if (d < bd) { bd = d; preset = t; }
      }
    }
    const P = num(f.pitch, 0) > 0 ? num(f.pitch, 0) : preset.p;
    const c = Math.max(0, num(f.clearance, 0)); // print clearance (mm, radial)
    const tan30 = Math.tan(30 * D2R);
    const h = 0.61343 * P;
    const sized = !!(f.size && f.size !== 'auto');
    const at = (v) => V.add(cy.loc, V.mul(cy.dir, v));
    const ring = (r1, r2, v1, v2) => {
      const t = R.makeCylinder(r2, v2 - v1, at(v1), cy.dir);
      return r1 > 1e-6 ? t.cut(R.makeCylinder(r1, v2 - v1 + 2, at(v1 - 1), cy.dir)) : t;
    };
    // A chosen size sets the bore: a hole bigger than the tap drill (major − pitch) is filled
    // down to it, a shaft bigger than the major Ø is turned down to it — so an M4 is an M4
    // whatever the hole was drawn at.
    let rr = cy.r, resized = null;
    if (sized && internal) {
      const tapR = (preset.d - P) / 2;
      if (cy.r > tapR + 0.1) {
        const sleeve = ring(tapR, cy.r + 0.05, cy.v1, cy.v2);
        body = body.fuse(sleeve);
        rr = tapR; resized = { from: dia, to: tapR * 2 };
      }
    } else if (sized && !internal) {
      const maj = preset.d / 2;
      if (cy.r > maj + 0.1) {
        body = body.cut(ring(maj, cy.r + 0.05, cy.v1, cy.v2));
        rr = maj; resized = { from: dia, to: maj * 2 };
      }
    }
    let tip, base;
    if (internal) {
      const major = sized || preset.d / 2 > rr + 0.1 ? preset.d / 2 : rr + h;
      tip = major + c; base = rr - Math.min(0.3, P * 0.3);
      if (tip <= rr + 0.02) throw new Error(`The hole (Ø${dia.toFixed(2)}) is already as big as an ${preset.name} thread — make it smaller or pick a bigger size`);
    } else {
      tip = rr - h - c; base = rr + Math.min(0.3, P * 0.3);
      if (tip <= 0.05) throw new Error('The shaft is too thin for this pitch');
    }
    // groove profile in the local XZ plane at the helix start (x radial, z along the axis):
    // 60° flanks from a small flat at the tip, widening until the turns would touch. No vertex
    // may sit exactly on the cylinder (coincident geometry makes the boolean silently fail).
    const sgn = internal ? -1 : 1; // direction from the tip towards the open side
    const hwTip = P / 16, lim = P * 0.47;
    const hwBase = Math.min(hwTip + Math.abs(base - tip) * tan30, lim);
    let xk = tip + (sgn * (lim - hwTip)) / tan30;
    const pts = [[tip, -hwTip]];
    if (hwBase >= lim - 1e-9 && Math.abs(xk - tip) < Math.abs(base - tip) - 0.01) {
      if (Math.abs(xk - rr) < 0.01) xk += sgn * 0.02;
      pts.push([xk, -lim], [base, -lim], [base, lim], [xk, lim]);
    } else pts.push([base, -hwBase], [base, hwBase]);
    pts.push([tip, hwTip]);
    const hwR = Math.max(...pts.map((q) => q[1]));
    const faceLen = cy.v2 - cy.v1;
    const full = f.full === true || f.length === 'full' || f.length == null || f.length === '';
    const lenRaw = full ? faceLen : Math.min(num(f.length, faceLen), faceLen);
    if (lenRaw <= 2 * hwR + 1e-3) throw new Error('The thread length is shorter than one thread');
    // An end of the face that opens into air (the mouth of a hole, the free end of a shaft)
    // gets the thread run straight out through it, like a real tap or die — no plain band and
    // no flat groove end just inside. A closed end (blind hole floor, shoulder) keeps the
    // groove half a width inside so it never cuts past the face.
    const ext = 2 * hwR + 0.1;
    const rIn = Math.min(tip, rr), rOut = Math.max(tip, rr);
    const open = (v, d) => {
      try {
        const probe = d > 0 ? ring(rIn, rOut, v + 0.01, v + ext) : ring(rIn, rOut, v - ext, v - 0.01);
        return R.measureVolume(body.intersect(probe)) < 1e-4;
      } catch { return false; }
    };
    const fromEnd = !full && f.start === 'top';
    // a = where the thread starts along the axis, b = where it stops (a < b in axis terms)
    let a = cy.v1, b = cy.v1 + lenRaw;
    if (full) b = cy.v2; else if (fromEnd) { a = cy.v2 - lenRaw; b = cy.v2; }
    const outA = Math.abs(a - cy.v1) < 1e-6 && open(cy.v1, -1);
    const outB = Math.abs(b - cy.v2) < 1e-6 && open(cy.v2, 1);
    let pen = R.draw(pts[0]);
    for (const q of pts.slice(1)) pen = pen.lineTo(q);
    const prof = pen.close().sketchOnPlane('XZ');
    const z = [0, 0, 1], cs = V.dot(z, cy.dir);
    const place = (tool, s0) => {
      // move from the local frame (helix along +Z from the origin) to the face
      if (cs < 0.999999) {
        const axis = cs < -0.999999 ? [1, 0, 0] : V.norm(V.cross(z, cy.dir));
        tool = tool.rotate(Math.acos(Math.max(-1, Math.min(1, cs))) / D2R, [0, 0, 0], axis);
      }
      return tool.translate(at(s0));
    };
    const checkLen = (L) => {
      if (L <= 1e-3) throw new Error('The thread length is shorter than one thread');
      if (L / P > 400) throw new Error('Too many turns (max 400) — shorten the thread or use a bigger pitch');
    };
    // one long sweep (the old way; fine while the groove stays inside the face)
    const makeTool = (s0, s1) => {
      checkLen(s1 - s0);
      const helix = R.makeHelix(P, s1 - s0, rr, [0, 0, 0], [0, 0, 1], f.hand === 'left');
      return place(R.genericSweep(prof.wire, helix, { frenet: true }, false), s0);
    };
    // the same groove as a chain of pieces of at most one turn, end to end: the swept
    // surfaces stay accurate, so cuts through the end faces of the part work every time
    const makeTurns = (s0, s1) => {
      const L = s1 - s0;
      checkLen(L);
      const n = Math.max(1, Math.ceil(L / P - 1e-9)), seg = L / n, turn = (f.hand === 'left' ? -360 : 360) * seg / P;
      const sweep = (w) => R.genericSweep(w, R.makeHelix(P, seg, rr, [0, 0, 0], [0, 0, 1], f.hand === 'left'), { frenet: true }, false);
      let one = sweep(prof.wire);
      // a short sweep can come out inside out (negative volume) for one winding of the
      // profile; then sweep the profile drawn the other way round
      if (R.measureVolume(one) < 0) {
        let pr = R.draw(pts[pts.length - 1]);
        for (const q of pts.slice(0, -1).reverse()) pr = pr.lineTo(q);
        one = sweep(pr.close().sketchOnPlane('XZ').wire);
      }
      const pieces = [];
      for (let i = 0; i < n; i++) pieces.push(place(one.clone().rotate(turn * i, [0, 0, 0], [0, 0, 1]).translate([0, 0, i * seg]), s0));
      one.delete?.();
      return pieces;
    };
    // OpenCascade's cut of a helical sweep through a flat end face fails now and then,
    // depending on where the sweep's ends land: the body comes back untouched, invalid or
    // half cut. Each run-out attempt is checked (valid solid, removed volume within a few %
    // of the groove's expected volume) and the next length tried; the last resort is the
    // groove kept just inside the face, which does not cross the end faces.
    // expected volume per mm of thread: the part of the groove profile inside the material
    // (Pappus: area × 2π × centroid radius per turn, one turn per pitch)
    const clip = (poly) => {
      const inside = (q) => (internal ? q[0] >= rr : q[0] <= rr), res = [];
      for (let i = 0; i < poly.length; i++) {
        const p1 = poly[i], p2 = poly[(i + 1) % poly.length], i1 = inside(p1), i2 = inside(p2);
        if (i1) res.push(p1);
        if (i1 !== i2) { const t = (rr - p1[0]) / (p2[0] - p1[0]); res.push([rr, p1[1] + t * (p2[1] - p1[1])]); }
      }
      return res;
    };
    const cp = clip(pts);
    let A2 = 0, Cx = 0;
    for (let i = 0; i < cp.length; i++) {
      const [x1, y1] = cp[i], [x2, y2] = cp[(i + 1) % cp.length], cr = x1 * y2 - x2 * y1;
      A2 += cr; Cx += (x1 + x2) * cr;
    }
    const perMm = Math.abs(A2) > 1e-12 ? (Math.abs(A2 / 2) * 2 * Math.PI * (Cx / (3 * A2))) / P : 0;
    const valid = (sh) => { try { const an = new oc.BRepCheck_Analyzer(sh.wrapped, true); try { return an.IsValid(); } finally { an.delete?.(); } } catch { return true; } };
    const v0 = R.measureVolume(body);
    const tries = [];
    // [start, stop, runs out?, pieces]
    // turns: 1 = pieces in one cut, 2 = odd and even pieces in two cuts (slower), 0 = one sweep
    if (outA || outB) for (const k of [0, 0.5]) for (const m of [1, 2]) tries.push([outA ? a - ext - k * P : a + hwR, outB ? b + ext + k * P : b - hwR, true, m]);
    tries.push([a + hwR, b - hwR, false, 1], [a + hwR, b - hwR, false, 0]);
    let out = null, lastErr = null;
    for (const [s0, s1, ro, turns] of tries) {
      try {
        let tool, cut;
        if (turns) {
          // neighbouring pieces touch end to end; if the one-cut result comes out short (a
          // piece went missing on a bare shaft), cut the odd and even ones in two passes
          const ps = makeTurns(s0, s1);
          const vt = ps.reduce((t, q) => t + R.measureVolume(q), 0);
          const comp = (l) => (l.length > 1 ? R.makeCompound(l) : l[0]);
          if (turns === 1) cut = body.cut(comp(ps));
          else {
            const odd = ps.filter((_, i) => i % 2), even = ps.filter((_, i) => !(i % 2));
            cut = body.cut(comp(even));
            if (odd.length) cut = cut.cut(comp(odd));
          }
          tool = { vol: vt };
        } else { tool = makeTool(s0, s1); cut = body.cut(tool); tool.vol = R.measureVolume(tool); }
        const gone = v0 - R.measureVolume(cut);
        const inFace = (s0 > a ? 1 : 0) + (s1 < b ? 1 : 0);
        const want = perMm * (Math.min(s1, b) - Math.max(s0, a));
        const tol = 0.05 * want + inFace * perMm * P;
        if (Math.abs(gone - want) <= tol && valid(cut)) { out = { cut, ro }; break; }
        if (!ro && !turns && gone > 0.02 * tool.vol) { out = { cut, ro }; break; } // last resort
      } catch (e) { lastErr = e; if (/shorter than one thread|Too many turns/.test(e.message || '')) throw e; }
    }
    if (!out) throw lastErr || new Error('The thread could not be cut into this face');
    const name = `${preset.name}×${+P.toFixed(3)}`;
    return { body: out.cut, internal, info: { name, internal, length: lenRaw, pitch: P, resized, runout: out.ro ? [outA, outB].filter(Boolean).length : 0 } };
  }

  // ---------- rebuild ----------
  // Per-feature cache: entry i holds the state after feature i, keyed by a hash chained over
  // features[0..i]. Editing feature k only recomputes k..end. Cached bodies are never consumed:
  // replicad's translate/rotate/mirror delete `this`, so those ops always work on a clone.
  let cache = [];
  function clearCache() { cache = []; }

  // Imported STEP/STL bodies, keyed by blob id. Importing is async, so it happens in
  // prepare() before the (synchronous) rebuild.
  const imports = new Map();
  async function prepare(doc) {
    const blobs = doc.blobs || {};
    for (const f of doc.features || []) {
      if (f.type !== 'import' || !f.blob || imports.has(f.blob)) continue;
      const b = blobs[f.blob];
      if (!b) { imports.set(f.blob, { error: 'Imported data is missing from the file' }); continue; }
      try {
        const bytes = typeof b.data === 'string' ? base64ToBytes(b.data) : b.data;
        const blob = new Blob([bytes]);
        let shape = b.format === 'stl' ? stlToSolid(bytes) : b.format === '3mf' ? await threeMFToShape(bytes) : await R.importSTEP(blob);
        if (!shape) throw new Error('No shape found in file');
        imports.set(f.blob, { shape, info: b.format === 'stl' || b.format === '3mf' ? lastMeshInfo : null });
      } catch (e) {
        imports.set(f.blob, { error: 'Could not import ' + (b.name || 'file') + ': ' + wrap(e) });
      }
    }
  }

  function applyFeature(f, st) {
    const warn = [];
    let body = st.body;
    let sketchEntry = null, sketchOut = null;
    if (f.type === 'sketch') {
      const fr = resolveFrame(f, body);
      if (!fr.attached) warn.push('Face not found — sketch kept at its original position');
      const { shapes: shapes0, info } = solvedShapes(f, body, fr);
      // display keeps the lines as drawn; areas, extrudes and imprints use them with hairline gaps closed
      const healed = healGaps(shapes0), shapes = healed.shapes;
      const projErr = shapes.filter((x) => x.projected && x.error).length;
      if (projErr) warn.push(`${projErr} projected edge(s) no longer found on the body`);
      const sf = { ...f, shapes };
      const sfShow = { ...f, shapes: shapes0 };
      if (info && info.conflicting) warn.push('Sketch constraints conflict — some cannot be satisfied');
      if (info && info.bad.length) warn.push(`${info.bad.length} constraint(s) refer to geometry that no longer exists`);
      sketchEntry = { frame: fr, drawing: null, shapes };
      sketchOut = { frame: fr, shapes: sketchShapeLines(sfShow, fr), openEnds: healed.open.map((q) => V.add(fr.o, V.add(V.mul(fr.x, q[0]), V.mul(fr.y, q[1])))), dof: info ? info.dof : undefined, resolved: Object.fromEntries(shapes.filter((x) => x.projected || x.hidden).map((x) => [x.id, x])) };
      st.sketchCache[f.id] = sketchEntry;
      st.sketches[f.id] = sketchOut;
      SHAPES = new Map(shapes.map((x) => [x.id, x]));
      const hasRegion = shapes.some((x) => !x.construction && !isOpen(x) && !x.error) || pathLoops(shapes).length > 0;
      // a sketch holding only paths is fine (it is a sweep path), it just has no profile
      let base = null;
      if (f.plane?.type === 'face' && body && f.plane.ref && fr.attached) { try { base = matchFace(body, f.plane.ref, true); if (base && base.geomType !== 'PLANE') base = null; } catch { base = null; } }
      let drawErr = null;
      if (hasRegion) { try { sketchEntry.drawing = sketchDrawing(sf); } catch (e) { drawErr = e; } }
      if (f.imprint && fr.attached && body) {
        // drawn on the part: the lines are cut into its faces (no separate sketch areas)
        body = imprintBody(body, sketchWires(shapes, fr));
        sketchEntry.cells = []; sketchOut.cells = []; sketchOut.imprint = true;
        freeLines(sketchOut, body, fr);
      } else try {
        const extra = () => {
          const out = [];
          for (const [id, o] of Object.entries(st.sketchCache)) {
            if (id === f.id || !o?.frame || !o.shapes?.length) continue;
            if (Math.abs(Math.abs(V.dot(o.frame.n, fr.n)) - 1) > 1e-6 || Math.abs(V.dot(V.sub(o.frame.o, fr.o), fr.n)) > 1e-5) continue;
            out.push(...sketchWires(o.shapes, o.frame));
          }
          return out;
        };
        sketchEntry.cells = sketchCells(shapes, sketchEntry.drawing, fr, base, extra);
        sketchOut.cells = meshCells(sketchEntry.cells, base ? drawingFaces(sketchEntry.drawing, fr) : null);
      } catch (e) { if (globalThis.LCAD_DEBUG) console.log("cells:", e); sketchEntry.cells = []; sketchOut.cells = []; }
      if (drawErr && !f.imprint) throw drawErr; // display lines already captured
    } else if (f.type === 'extrude') {
      const sc = st.sketchCache[f.sketch];
      if (!sc) throw new Error('Choose a sketch to extrude');
      const useRegions = Array.isArray(f.regions) && f.regions.length > 0;
      if (!sc.drawing && !useRegions) throw new Error('The sketch has no valid profile');
      let solid;
      const d = num(f.distance, 10);
      if (useRegions) {
        const cells = cellsAt(sc.cells || [], sc.frame, f.regions);
        if (!cells.length) throw new Error('The picked area is no longer in the sketch — pick it again');
        if (cells.length < f.regions.length) warn.push(`${f.regions.length - cells.length} picked area(s) no longer found`);
        let start = 0, len;
        if (f.extent === 'all') { const L = body ? diag(body) * 2 + 10 : 1000; start = -L; len = 2 * L; }
        else if (f.direction === 'symmetric') { if (Math.abs(d) < 1e-6) throw new Error('Distance must not be zero'); start = -Math.abs(d) / 2; len = Math.abs(d); }
        else { len = f.direction === 'reverse' ? -d : d; if (Math.abs(len) < 1e-6) throw new Error('Distance must not be zero'); }
        for (const c of cells) {
          let face = c.clone();
          if (start) face = face.translate(V.mul(sc.frame.n, start));
          const s1 = R.basicFaceExtrusion(face, new R.Vector(V.mul(sc.frame.n, len)));
          solid = solid ? solid.fuse(s1) : s1;
        }
      } else if (f.extent === 'all') {
        const L = body ? diag(body) * 2 + 10 : 1000;
        solid = sc.drawing.clone().sketchOnPlane(makePlane(sc.frame, -L)).extrude(2 * L);
      } else if (f.direction === 'symmetric') {
        if (Math.abs(d) < 1e-6) throw new Error('Distance must not be zero');
        solid = sc.drawing.clone().sketchOnPlane(makePlane(sc.frame, -Math.abs(d) / 2)).extrude(Math.abs(d));
      } else {
        const dd = f.direction === 'reverse' ? -d : d;
        if (Math.abs(dd) < 1e-6) throw new Error('Distance must not be zero');
        solid = sc.drawing.clone().sketchOnPlane(makePlane(sc.frame)).extrude(dd);
      }
      let op = f.op || 'join';
      const own = op === 'auto';
      if (op === 'auto') {
        // SketchUp-style: going into the body removes material, going out adds it
        op = 'join';
        if (body) { try { const vs = R.measureVolume(solid), vc = R.measureVolume(body.intersect(solid)); if (vc > 0.5 * vs) op = 'cut'; } catch { /* join */ } }
      }
      body = combineChecked(body, solid, op, warn, own, own ? capEdges(solid, sc.frame.n) : null);
    } else if (f.type === 'pushpull') {
      // Push/Pull a flat face of the body along its normal: positive adds material, negative removes it.
      if (!body) throw new Error('Nothing to push or pull — create a body first');
      if (f.face && /CYLI/.test(f.face.t || '')) {
        // round shaft or hole: change its radius by d (positive = add material, negative = remove)
        const d = num(f.distance, 0);
        if (Math.abs(d) < 1e-6) throw new Error('Distance must not be zero');
        const cyl = findCylinder(body, f.face.p);
        if (!cyl) throw new Error('The round face is no longer on the body — pick it again');
        if (!cyl.full) throw new Error('Only complete round faces (shafts and holes) can be pushed or pulled — change a rounded corner with Fillet');
        let n = null;
        try { n = arr(cyl.face.normalAt(f.face.p)); } catch { /* fall back to the stored normal */ }
        if (!n || !n.every(Number.isFinite)) n = f.face.n || cyl.radial;
        const shaft = V.dot(n, cyl.radial) > 0; // material inside: a shaft; outside: a hole
        const r = cyl.r, r2 = r + (shaft ? d : -d);
        if (shaft && r2 < 0.001) throw new Error(`The shaft is only Ø ${+(2 * r).toFixed(3)} mm — it cannot shrink by that much`);
        const base = V.add(cyl.loc, V.mul(cyl.dir, cyl.v1)), h = cyl.v2 - cyl.v1;
        const big = R.makeCylinder(Math.max(r, r2), h, base, cyl.dir);
        const lo = Math.min(r, r2);
        const ring = lo > 1e-6 ? big.cut(R.makeCylinder(lo, h, base, cyl.dir)) : big;
        const op = f.op && f.op !== 'auto' ? f.op : d > 0 ? 'join' : 'cut';
        body = combineChecked(body, ring, op, warn, true);
        st.pushInfo = { r, r2, shaft };
      } else {
      const face = f.face ? matchFace(body, f.face, true) : null;
      if (!face) throw new Error(f.face ? 'The face is no longer on the body — pick it again' : 'Pick a flat face to push or pull');
      const d = num(f.distance, 0);
      if (Math.abs(d) < 1e-6) throw new Error('Distance must not be zero');
      const n = faceNormal(face) || V.norm(f.face.n);
      const solid = R.basicFaceExtrusion(face, new R.Vector(V.mul(n, d)));
      const op = f.op && f.op !== 'auto' ? f.op : d > 0 ? 'join' : 'cut';
      body = combineChecked(body, solid, op, warn, f.op === 'auto' || !f.op);
      }
    } else if (f.type === 'revolve') {
      const sc = st.sketchCache[f.sketch];
      if (!sc || !sc.drawing) throw new Error('Choose a sketch to revolve');
      const axis = f.axis === 'x' ? sc.frame.x : sc.frame.y;
      const ang = num(f.angle, 360);
      if (Math.abs(ang) < 1e-6) throw new Error('Angle must not be zero');
      const solid = sc.drawing.clone().sketchOnPlane(makePlane(sc.frame)).revolve(axis, { origin: sc.frame.o, angle: ang });
      body = combineChecked(body, solid, f.op || 'join', warn);
    } else if (f.type === 'fillet' || f.type === 'chamfer') {
      if (!body) throw new Error('No body to modify');
      const r = num(f.radius, 1);
      if (r <= 0) throw new Error('Size must be greater than zero');
      let cfg;
      if (f.target === 'all') cfg = r;
      else {
        const { found: picked, missing } = matchEdges(body, f.edges);
        if (!picked.length) throw new Error('Select one or more edges');
        if (missing.length) warn.push(`${missing.length} edge(s) no longer found`);
        // an inside edge (where two pieces join) is rounded all the way round the join, so the
        // corners blend instead of each edge stopping in a square end
        const found = f.chain ? chainJoin(body, picked) : picked;
        // an edge resting on another component is that component's own corner: rounding it eats into it
        // instead of filling the join — say so (Components → Join makes them one part)
        const sols = solidsOf(body);
        if (sols.length > 1) {
          const onOther = picked.filter((e) => { const own = sols.find((so) => so.edges.some((x) => x.isSame(e))); const m = R.makeVertex(arr(e.pointAt(0.5))); return sols.some((so) => so !== own && (() => { try { return R.measureDistanceBetween(m, so) < 1e-6; } catch { return false; } })()); });
          if (onOther.length) warn.push('That edge sits on another component, so it is rounded off instead of filled — join the components first (Components → Join) to round the join between them');
        }
        cfg = (e) => (found.some((x) => x.isSame(e)) ? r : null);
      }
      body = f.type === 'fillet' ? body.fillet(cfg) : body.chamfer(cfg);
    } else if (f.type === 'shell') {
      if (!body) throw new Error('No body to shell');
      const t = num(f.thickness, 2);
      if (t <= 0) throw new Error('Thickness must be greater than zero');
      const refs = f.faces || [];
      const faces = refs.map((ref) => matchFace(body, ref, false)).filter(Boolean);
      if (!faces.length) throw new Error('Select the face(s) to open');
      if (faces.length < refs.length) warn.push(`${refs.length - faces.length} face(s) no longer found`);
      const v0 = R.measureVolume(body);
      const shelled = body.shell(t, (ff) => ff.when(({ element }) => faces.some((x) => x.isSame(element))));
      // OpenCascade sometimes "succeeds" by returning the input unchanged (e.g. opening a face
      // bordered by fillets smaller than the wall). Treat that as the failure it is.
      if (Math.abs(R.measureVolume(shelled) - v0) <= Math.max(1e-6, Math.abs(v0) * 1e-9)) throw new Error(HINTS.shell);
      body = shelled;
    } else if (f.type === 'primitive') {
      const p = (f.position || [0, 0, 0]).map((x) => num(x));
      let solid;
      if (f.shape === 'box') {
        const w = num(f.w, 20), dp = num(f.d, 20), h = num(f.h, 20);
        if (w <= 0 || dp <= 0 || h <= 0) throw new Error('Sizes must be greater than zero');
        solid = R.makeBox([p[0] - w / 2, p[1] - dp / 2, p[2]], [p[0] + w / 2, p[1] + dp / 2, p[2] + h]);
      } else if (f.shape === 'cylinder') {
        if (num(f.dia, 20) <= 0 || num(f.h, 20) <= 0) throw new Error('Sizes must be greater than zero');
        solid = R.makeCylinder(num(f.dia, 20) / 2, num(f.h, 20), p, [0, 0, 1]);
      } else if (f.shape === 'sphere') {
        if (num(f.dia, 20) <= 0) throw new Error('Diameter must be greater than zero');
        solid = R.makeSphere(num(f.dia, 20) / 2).translate(p);
      } else if (f.shape === 'cone') {
        const r1 = num(f.d1, 20) / 2, r2 = num(f.d2, 0) / 2, h = num(f.h, 20);
        if (r1 < 0 || r2 < 0 || h <= 0) throw new Error('Sizes must be greater than zero');
        if (r1 < 1e-3 && r2 < 1e-3) throw new Error('At least one diameter must be greater than zero');
        if (Math.abs(r1 - r2) < 1e-6) throw new Error('Both diameters are the same — that is a cylinder');
        // profile in the XZ plane, turned round the Z axis
        let pen = R.draw([0, 0]);
        if (r1 > 1e-3) pen = pen.lineTo([r1, 0]);
        pen = pen.lineTo([r2 > 1e-3 ? r2 : 0, h]);
        if (r2 > 1e-3) pen = pen.lineTo([0, h]);
        solid = pen.close().sketchOnPlane(new Plane([0, 0, 0], [1, 0, 0], [0, -1, 0])).revolve([0, 0, 1]).translate(p);
      } else if (f.shape === 'hex') {
        // a hexagonal prism standing on its base centre; flats parallel to X, turned by hexRot (°) about Z
        const hs = hexSolidSpec(f, num), h = num(f.h, 5), rot = num(f.hexRot, 0) * Math.PI / 180;
        if (!(h > 0)) throw new Error('Height must be greater than zero');
        solid = hexPrism(hs.af, h, p, [0, 0, 1], [Math.cos(rot), Math.sin(rot), 0]);
      } else throw new Error('Unknown primitive');
      // a hole and / or a hex nut / bolt-head pocket down the middle (cylinder and cone)
      st.primInfo = undefined;
      if (f.shape === 'cylinder' || f.shape === 'cone' || f.shape === 'hex') {
        const isHex = f.shape === 'hex', hs = isHex ? hexSolidSpec(f, num) : null;
        const h = num(f.h, isHex ? 5 : 20), info = isHex ? { solid: { af: hs.af, corners: hs.corners } } : {};
        // a hexagon's narrowest radius is half its width across the flats
        const rMin = isHex ? hs.af / 2 : f.shape === 'cylinder' ? num(f.dia, 20) / 2 : Math.min(num(f.d1, 20), num(f.d2, 0)) / 2;
        const rAt = (z) => isHex || f.shape === 'cylinder' ? rMin : num(f.d1, 20) / 2 + (num(f.d2, 0) / 2 - num(f.d1, 20) / 2) * z / h;
        let tools = null;
        const add = (t) => { tools = tools ? tools.fuse(t) : t; };
        if (f.bore && f.bore !== 'none' && !(f.bore === 'auto' && !hs?.bolt)) {
          // 'auto' (hexagon from a nut size) = the clearance hole for that size's bolt
          const bd = f.bore === 'custom' ? num(f.boreDia, 3.4) : CLEARANCE[f.bore === 'auto' ? hs?.bolt : f.bore];
          if (!(bd > 0)) throw new Error('Unknown hole size');
          info.bore = bd;
          if (bd / 2 >= rMin - 0.2 && rMin > 1e-3) warn.push(`The Ø${bd} hole leaves less than 0.2 mm of wall at the narrow end`);
          add(R.makeCylinder(bd / 2, h + 0.2, [p[0], p[1], p[2] - 0.1], [0, 0, 1]));
        }
        if (f.nut && f.nut !== 'none') {
          const hx = hexSpec(f, num);
          // backing recess: a round (or wider) seat at the mouth, so a disc / plate can be glued in over
          // the nut or bolt head. Both are measured from the surface: the recess does not move the pocket
          const cap = recessSpec(f, num, hx.af), deep = Math.max(hx.depth, cap.depth);
          if (deep >= h) throw new Error(`The ${hx.depth >= cap.depth ? 'hex pocket' : 'backing recess'} (${deep.toFixed(1)} mm deep) is as deep as the part — make it taller or the pocket shallower`);
          const top = f.nutAt === 'top';
          const zFace = top ? h : 0, zIn = top ? h - hx.depth : hx.depth;
          const corner = hx.af / 2 / Math.cos(Math.PI / 6);
          if (isHex) {        // same orientation: it fits when it is narrower across the flats, with some wall left
            if (hx.af > hs.af - 0.8) throw new Error(`A ${hx.af.toFixed(1)} mm hex pocket does not fit in a ${hs.af.toFixed(1)} mm hexagon — make the hexagon wider than ${(hx.af + 0.8).toFixed(1)} mm across the flats (Size: Custom, or a bigger nut size)`);
          } else if (corner >= Math.min(rAt(zFace), rAt(zIn)) - 1e-6) throw new Error(`A ${hx.af.toFixed(1)} mm hex pocket does not fit inside the ${top ? 'top' : 'bottom'} — it needs more than Ø${(2 * corner).toFixed(1)} there`);
          if (cap.depth) {
            if (isHex ? cap.dia > hs.af - 0.8 : cap.dia / 2 >= Math.min(rAt(zFace), rAt(top ? h - cap.depth : cap.depth)) - 0.4) throw new Error(`A Ø${cap.dia.toFixed(1)} backing recess does not fit in the ${top ? 'top' : 'bottom'} — make it smaller or the part wider`);
            info.recess = { dia: cap.dia, depth: cap.depth };
            add(R.makeCylinder(cap.dia / 2, cap.depth + 0.05, [p[0], p[1], p[2] + (top ? h - cap.depth : -0.05)], [0, 0, 1]));
          }
          info.hex = { af: hx.af, depth: hx.depth, at: top ? 'top' : 'bottom' };
          const o = [p[0], p[1], p[2] + (top ? h + 0.05 : -0.05)];
          const rot = isHex ? num(f.hexRot, 0) * Math.PI / 180 : 0;      // a pocket in a hexagon lines up with its flats
          add(hexPrism(hx.af, hx.depth + 0.05, o, top ? [0, 0, -1] : [0, 0, 1], [Math.cos(rot), Math.sin(rot), 0]));
        }
        if (tools) solid = solid.cut(tools);
        if (tools || isHex) st.primInfo = info;
      }
      body = combine(body, solid, f.op || 'join');
    } else if (f.type === 'pipe') {
      body = combine(body, makePipe(f), f.op || 'new');
    } else if (f.type === 'mirror') {
      if (!body) throw new Error('No body to mirror');
      const sp = STD_PLANES[f.plane] || STD_PLANES.YZ;
      const copy = body.clone().mirror(new Plane([0, 0, 0], sp.x, sp.n));
      body = body.fuse(copy);
    } else if (f.type === 'move') {
      st.moveInfo = undefined;
      if (!body) throw new Error('No body to move');
      const all = solidsOf(body);
      // which components: `bodies` [i, …] (tools), else `body` (dialog: index or 'all')
      let pick = Array.isArray(f.bodies) && f.bodies.length ? f.bodies.map((x) => Math.round(num(x, 0))) : null;
      if (!pick) { const bi = f.body == null || f.body === 'all' || f.body === '' ? -1 : Math.round(num(f.body, 0)); pick = bi >= 0 ? [bi] : null; }
      if (pick) for (const i of pick) if (i < 0 || i >= all.length) throw new Error(`There is no component ${i + 1} (the model has ${all.length})`);
      const pv = Array.isArray(f.pivot) ? f.pivot.map((x) => num(x)) : [0, 0, 0];
      const axis = Array.isArray(f.axis) ? f.axis.map((x) => num(x)) : [0, 0, 1];
      const ang = num(f.angle), sc = num(f.scale, 100);
      if (sc <= 0) throw new Error('Scale must be greater than zero');
      if (Math.hypot(...axis) < 1e-12 && ang) throw new Error('The rotation axis has no direction');
      // one step of the transformation (rotations and scale about the pivot, then the move)
      const step = (b) => {
        if (num(f.rz)) b = b.rotate(num(f.rz), [0, 0, 0], [0, 0, 1]);
        if (num(f.rx)) b = b.rotate(num(f.rx), [0, 0, 0], [1, 0, 0]);
        if (num(f.ry)) b = b.rotate(num(f.ry), [0, 0, 0], [0, 1, 0]);
        if (ang) b = b.rotate(ang, pv, axis);
        if (Math.abs(sc - 100) > 1e-9) b = b.scale(sc / 100, pv);
        return b.translate([num(f.dx), num(f.dy), num(f.dz)]);
      };
      const n = Math.max(0, Math.min(200, Math.round(num(f.copies, 0))));
      const sel = pick || all.map((_, i) => i);
      if (n > 0) {
        // copy: originals stay, each copy is one more step along (SketchUp "x5" arrays)
        const out = [...all];
        for (const i of sel) { let b = all[i].clone(); for (let k = 0; k < n; k++) { b = step(b); out.push(b.clone()); } }
        body = compound(out);
      } else {
        const S = new Set(sel);
        const moved = all.map((x, i) => (S.has(i) ? step(x.clone()) : x));
        body = null; // built at the end: making the compound may use up the solids
        // `join` (Move / Rotate / Scale tools): a moved part that now touches or overlaps another part
        // becomes one with it, as a Join would — a cylinder moved onto a block is one solid, not two
        if (f.join && moved.length > 1) {
          const box = moved.map((x) => { try { return x.boundingBox.bounds; } catch { return null; } });
          const near = (i, j) => !box[i] || !box[j] || [0, 1, 2].every((k) => box[i][0][k] <= box[j][1][k] + 1e-6 && box[j][0][k] <= box[i][1][k] + 1e-6);
          const touch = (a, b) => { try { return R.measureDistanceBetween(a, b) < 1e-6; } catch { return false; } };
          const up = moved.map((_, i) => i), find = (i) => (up[i] === i ? i : (up[i] = find(up[i])));
          let pairs = 0;
          for (const i of S) for (let j = 0; j < moved.length; j++) {
            if (j === i || (S.has(j) && j < i) || find(i) === find(j) || !near(i, j) || !touch(moved[i], moved[j])) continue;
            up[find(i)] = find(j); pairs++;
          }
          if (pairs) {
            const groups = new Map(); moved.forEach((_, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
            // the joined part takes the place of the first part in its group that stayed put
            const out = []; let joined = 0;
            moved.forEach((x, i) => {
              const g = groups.get(find(i));
              if (g.length === 1) { out.push(x); return; }
              const lead = g.find((k) => !S.has(k)) ?? g[0];
              if (i !== lead) return;
              let m = moved[lead];
              for (const k of g) if (k !== lead) { try { m = bool(m, moved[k], 'fuse'); } catch { warn.push('A moved part touches another but could not be joined to it'); } }
              out.push(...solidsOf(m)); joined += g.length - 1;
            });
            body = compound(out);
            st.moveInfo = { joined };
          }
        }
        if (!body) body = compound(moved);
      }
    } else if (f.type === 'erase') {
      // SketchUp Eraser on a line lying inside a flat face: the faces on both sides heal into one
      if (!body) throw new Error('Nothing to erase');
      const { found } = matchEdges(body, f.edges || []);
      if (!found.length) throw new Error('The line is no longer on the part');
      const seams = seamEdges(body);
      const gone = found.filter((e) => seams.some((x) => x.isSame(e)));
      if (!gone.length) throw new Error('Only a line lying inside a flat face can be erased — this one is a corner of the part');
      if (gone.length < found.length) warn.push(`${found.length - gone.length} line(s) are corners of the part and stay`);
      body = unifyKeeping(body, seams.filter((x) => !gone.some((g) => g.isSame(x))));
    } else if (f.type === 'delete') {
      if (!body) throw new Error('Nothing to delete');
      const all = solidsOf(body);
      const S = new Set((Array.isArray(f.bodies) ? f.bodies : [f.body]).map((x) => Math.round(num(x, -1))));
      for (const i of S) if (i < 0 || i >= all.length) throw new Error(`There is no component ${i + 1} (the model has ${all.length})`);
      const keep = all.filter((_, i) => !S.has(i));
      body = keep.length ? compound(keep) : null;
    } else if (f.type === 'loft') {
      const ids = (f.sketches || []).filter(Boolean);
      if (ids.length < 2) throw new Error('Choose at least two sketches to loft between');
      const profiles = ids.map((id) => {
        const sc = st.sketchCache[id];
        if (!sc || !sc.drawing) throw new Error('A chosen sketch has no valid profile');
        let sk = sc.drawing.clone().sketchOnPlane(makePlane(sc.frame));
        if (sk.sketches) {
          if (sk.sketches.length > 1) warn.push('Only the first region of each sketch is lofted');
          sk = sk.sketches[0];
        }
        if (!sk.wire) { warn.push('Holes in loft profiles are ignored'); sk = sk.outerSketch; }
        return sk;
      });
      const solid = profiles[0].loftWith(profiles.slice(1), { ruled: !!f.ruled });
      body = combine(body, solid, f.op || 'join');
    } else if (f.type === 'pattern') {
      if (!body) throw new Error('No body to pattern');
      const n = Math.round(num(f.count, 3));
      if (n < 2) throw new Error('Count must be at least 2');
      if (n > 200) throw new Error('Count is limited to 200');
      const ax = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[f.axis] || [1, 0, 0];
      let out = body;
      if (f.kind === 'circular') {
        const total = num(f.angle, 360);
        const step = Math.abs(Math.abs(total) - 360) < 1e-9 ? total / n : total / (n - 1);
        for (let i = 1; i < n; i++) out = out.fuse(body.clone().rotate(step * i, [0, 0, 0], ax));
      } else {
        const d = num(f.spacing, 20);
        for (let i = 1; i < n; i++) out = out.fuse(body.clone().translate(V.mul(ax, d * i)));
      }
      body = out;
    } else if (f.type === 'hole') {
      if (!body) throw new Error('Create a body first, then click flat faces to place holes');
      const pts = (f.points || []).filter((q) => q && q.p && q.n);
      if (!pts.length) throw new Error('Click a flat face to place a hole');
      const spec = holeSpec(f, num);
      const deep = diag(body) * 2 + 10;
      let tools = null;
      for (const q of pts) {
        const n = V.norm(q.n), d = V.mul(n, -1);
        const P = q.p.map((x) => num(x));
        const top = V.add(P, V.mul(n, 0.05));
        const add = (t) => { tools = tools ? tools.fuse(t) : t; };
        const depth = f.through ? deep : spec.depth;
        add(R.makeCylinder(spec.dia / 2, depth + 0.05, top, d));
        if (spec.cbDia > spec.dia && spec.cbDepth > 0) add(R.makeCylinder(spec.cbDia / 2, spec.cbDepth + 0.05, top, d));
        if (spec.capDepth) add(R.makeCylinder(spec.capDia / 2, spec.capDepth + 0.05, top, d));
        if (spec.hexAF) add(hexPrism(spec.hexAF, spec.hexDepth + 0.05, top, d));   // from the surface, like the recess
        if (spec.csDia > spec.dia) {
          const h = (spec.csDia - spec.dia) / 2 / Math.tan((spec.csAngle / 2) * D2R);
          const w1 = R.assembleWire([R.makeCircle(spec.csDia / 2 + 0.05, top, d)]);
          const w2 = R.assembleWire([R.makeCircle(spec.dia / 2, V.add(top, V.mul(d, h + 0.05)), d)]);
          add(R.loft([w1, w2], { ruled: true }));
        }
      }
      body = body.cut(tools);
      st.holeInfo = spec;
    } else if (f.type === 'countersink') {
      if (!body) throw new Error('Create a part with a hole first');
      // each picked edge on its own, so a hole knows which refs are its own (Push/Pull sets
      // `recess` on them: a deeper seat for that one hole)
      const found = [], missing = [];
      (f.edges || []).forEach((ref, k) => { const m = matchEdges(body, [ref]).found[0]; if (m) found.push({ e: m, k }); else missing.push(ref); });
      if (!found.length) throw new Error('Click the round edge where a hole meets a flat face');
      if (missing.length) warn.push(`${missing.length} edge(s) no longer found`);
      let tools = null, skipped = 0, last = null;
      const done = [], sizes = [], holes = [];
      const recessOf = (v) => Math.max(0, num(v, 0));
      for (const { e, k } of found) {
        const h = holeEdge(body, e);
        if (!h) { skipped++; continue; }
        const twin = holes.find((x) => V.dist(x.c, h.c) < 1e-4);
        if (twin) { twin.refs.push(k); continue; } // the other half of a rim already done
        done.push(h.c);
        const ref = f.edges[k];
        const recess = ref.recess != null ? recessOf(ref.recess) : recessOf(f.recess);
        const s = cskSpec(f, h.r, num);
        if (s.csDia <= 2 * h.r + 1e-3) throw new Error(`Head Ø ${s.csDia.toFixed(2)} must be bigger than the hole (Ø${(2 * h.r).toFixed(2)})`);
        const depth = (s.csDia / 2 - h.r) / Math.tan((s.angle / 2) * D2R);
        // On a face at an angle to the hole the screw head (a flat disc square to the hole) cannot be
        // flush all round. 'below' (default): the head sits just below the surface at its lowest
        // point, with a head-Ø recess above it on the high side; 'centre': the head's top is where the
        // hole's axis meets the face (the low side of the head stands proud).
        const R0 = s.csDia / 2, tanA = Math.sqrt(Math.max(0, 1 - h.cos * h.cos)) / h.cos;
        const tilted = tanA > 1e-3;
        const seat = f.seat === 'centre' ? 'centre' : 'below';
        // a recess sinks the whole seat further down the hole, with a head-Ø pocket above it
        const head = V.add(h.c, V.mul(h.n, (tilted && seat === 'below' ? -R0 * tanA : 0) - recess));
        const d = V.mul(h.n, -1), top = V.add(head, V.mul(h.n, 0.05));
        // cone from just above the head plane (head Ø, kept at the cone's slope) down to the hole wall
        const w1 = R.assembleWire([R.makeCircle(R0 + 0.05 * Math.tan((s.angle / 2) * D2R), top, d)]);
        const w2 = R.assembleWire([R.makeCircle(h.r, V.add(head, V.mul(d, depth)), d)]);
        let cone = R.loft([w1, w2], { ruled: true });
        // clear everything above the head plane inside the head Ø, up past the face's highest point
        if (tilted || recess > 1e-6) cone = cone.fuse(R.makeCylinder(R0, 2 * R0 * tanA + recess + 1, head, h.n));
        tools = tools ? tools.fuse(cone) : cone;
        last = { ...s, hole: 2 * h.r, depth, tilt: tilted ? Math.acos(h.cos) / D2R : 0, seat: tilted ? seat : undefined };
        // for Push/Pull: where this hole's countersink is (head plane, axis out of the material)
        holes.push({ c: h.c, head, n: h.n, R: R0, r: h.r, depth, recess, own: ref.recess != null, refs: [k], top: R0 * tanA });
        if (!sizes.some((z) => z.size === s.size && Math.abs(z.hole - last.hole) < 1e-3 && Math.abs(z.tilt - last.tilt) < 0.05)) sizes.push(last);
      }
      if (!tools) throw new Error('That edge is not the rim of a round hole on a flat face — click the circle where the hole meets the face (not a peg or the outside of a cylinder)');
      if (skipped) warn.push(`${skipped} picked edge(s) are not hole rims on a flat face and were left alone`);
      body = body.cut(tools);
      st.cskInfo = { ...last, count: done.length, sizes, holes, recessed: holes.filter((x) => x.recess > 1e-6).length };
    } else if (f.type === 'place') {
      if (!body) throw new Error('No body to place');
      let b = body.clone();
      if (f.face && f.face.n) {
        const face = matchFace(body, f.face, true);
        if (!face) throw new Error('The chosen face no longer exists — pick it again');
        const n = V.norm(faceNormal(face)), down = [0, 0, -1];
        const c = V.dot(n, down);
        if (c < 0.999999) {
          const axis = c < -0.999999 ? [1, 0, 0] : V.norm(V.cross(n, down));
          b = b.rotate(Math.acos(Math.max(-1, Math.min(1, c))) / D2R, [0, 0, 0], axis);
        }
      }
      const bb = b.boundingBox.bounds;
      const t = [f.center === false ? 0 : -(bb[0][0] + bb[1][0]) / 2, f.center === false ? 0 : -(bb[0][1] + bb[1][1]) / 2, -bb[0][2]];
      body = b.translate(t);
    } else if (f.type === 'split') {
      if (!body) throw new Error('No body to split');
      const k = { x: 0, y: 1, z: 2 }[f.axis] ?? 2;
      const off = num(f.offset, 0);
      const bb = body.boundingBox.bounds;
      if (off <= bb[0][k] + 1e-6 || off >= bb[1][k] - 1e-6) throw new Error(`The split plane misses the body — use an offset between ${bb[0][k].toFixed(1)} and ${bb[1][k].toFixed(1)} mm`);
      const big = diag(body) * 2 + 20;
      const half = (lo) => {
        const mn = [-big, -big, -big], mx = [big, big, big];
        if (lo) mx[k] = off; else mn[k] = off;
        return R.makeBox(mn, mx);
      };
      const keep = f.keep || 'both';
      if (keep === 'below') body = body.intersect(half(true));
      else if (keep === 'above') body = body.intersect(half(false));
      else {
        // both halves ready to print: a horizontal cut puts the upper half beside the lower one,
        // on the same bed level; a vertical cut just opens a gap
        const gap = num(f.gap, 10);
        const t = [0, 0, 0];
        if (k === 2) { t[0] = bb[1][0] - bb[0][0] + gap; t[2] = -(off - bb[0][2]); } else t[k] = gap;
        const lo = body.intersect(half(true)), hi = body.intersect(half(false)).translate(t);
        body = compound([...solidsOf(lo), ...solidsOf(hi)]); // two separate printable parts
      }
    } else if (f.type === 'sweep') {
      const pc = st.sketchCache[f.profile];
      if (!pc || !pc.drawing) throw new Error('Choose a profile sketch (a closed shape)');
      const pathSk = st.sketchCache[f.path];
      if (!pathSk) throw new Error('Choose a path sketch');
      body = combine(body, sweepSolid(pc, pathSk, f, warn), f.op || 'join');
    } else if (f.type === 'thread') {
      if (!body) throw new Error('Create a body first, then pick a cylindrical face');
      const r = threadSolid(body, f, warn);
      body = r.body;
      st.threadInfo = r.info;
    } else if (f.type === 'combine') {
      // join components into one; remembers the parts so Explode can separate them again
      if (!body) throw new Error('No components to join');
      const parts = solidsOf(body);
      const listed = typeof f.bodies === 'string' ? f.bodies.split(/[\s,;]+/).filter(Boolean).map((x) => Math.round(num(x)) - 1) : Array.isArray(f.bodies) ? f.bodies.map((x) => Math.round(num(x))) : [];
      const pick = (listed.length ? listed : parts.map((_, i) => i)).filter((i, k, a) => i >= 0 && i < parts.length && a.indexOf(i) === k).sort((a, b) => a - b);
      if (pick.length < 2) throw new Error('Pick at least two components to join');
      let fused = parts[pick[0]];
      for (const i of pick.slice(1)) fused = fused.fuse(parts[i]);
      const pieces = solidsOf(fused);
      if (pieces.length > 1) warn.push('Some of these components do not touch, so they stay separate pieces');
      const out = [];
      parts.forEach((p, i) => { if (i === pick[0]) out.push(...pieces); else if (!pick.includes(i)) out.push(p); });
      (st.joins || (st.joins = [])).push({ id: f.id, parts: pick.map((i) => parts[i]) });
      body = compound(out);
    } else if (f.type === 'explode') {
      // split a joined component back into the components it was joined from (later changes
      // are shared out by where they lie)
      if (!body) throw new Error('Nothing to explode');
      const parts = solidsOf(body);
      const i = Math.round(num(f.body, 0));
      const S = parts[i];
      if (!S) throw new Error(`There is no component ${i + 1}`);
      const vS = R.measureVolume(S);
      let src = null;
      for (const J of [...(st.joins || [])].reverse()) {
        let v = 0;
        for (const q of J.parts) { try { v += R.measureVolume(S.intersect(q)); } catch { /* */ } }
        if (v > 0.5 * vS) { src = J; break; }
      }
      if (!src) throw new Error('This component was not made by joining others, so there is nothing to explode');
      const pieces = [];
      let prev = null;
      for (const q of src.parts) {
        let piece = S.intersect(q);
        if (prev) piece = piece.cut(prev);
        prev = prev ? prev.fuse(q) : q;
        for (const x of solidsOf(piece)) { try { if (R.measureVolume(x) > 1e-9) pieces.push(x); } catch { /* */ } }
      }
      // material added after the join that lies outside every part goes to the nearest piece
      try {
        const rest = S.cut(prev);
        for (const x of solidsOf(rest)) {
          if (!(R.measureVolume(x) > 1e-9)) continue;
          let k = 0, bd = Infinity;
          pieces.forEach((p, j) => { let d = Infinity; try { d = R.measureDistanceBetween(p, x); } catch { /* */ } if (d < bd) { bd = d; k = j; } });
          if (pieces.length) { const m = solidsOf(pieces[k].fuse(x)); pieces.splice(k, 1, ...m); } else pieces.push(x);
        }
      } catch { /* keep the pieces */ }
      if (pieces.length < 2) throw new Error('Nothing to separate');
      const out = [];
      parts.forEach((p, j) => { if (j === i) out.push(...pieces); else out.push(p); });
      body = compound(out);
    } else if (f.type === 'joint') {
      if (!body) throw new Error('A joint needs two bodies');
      const r = jointApply(body, f);
      body = r.body;
      st.jointInfo = r.info;
    } else if (f.type === 'import') {
      const imp = imports.get(f.blob);
      if (!imp) throw new Error('Imported data is missing');
      if (imp.error) throw new Error(imp.error);
      body = combine(body, imp.shape.clone(), f.op || 'join');
      st.importInfo = imp.info || undefined;
    } else {
      throw new Error('Unknown feature type ' + f.type);
    }
    st.body = body;
    return { ok: true, warning: warn.join('; ') || undefined, info: f.type === 'countersink' ? st.cskInfo : f.type === 'thread' ? st.threadInfo : f.type === 'joint' ? st.jointInfo : f.type === 'primitive' ? st.primInfo : f.type === 'hole' ? st.holeInfo : f.type === 'move' ? st.moveInfo : f.type === 'import' ? st.importInfo : undefined };
  }

  // opts.cache (default true) reuses unchanged leading features from the previous rebuild.
  function rebuild(doc, opts = {}) {
    const useCache = opts.cache !== false;
    const feats = doc.features || [];
    const stop = doc.rollback == null ? feats.length : Math.max(0, Math.min(feats.length, doc.rollback));
    const st = { body: null, sketchCache: {}, sketches: {} };
    const results = {};
    const { scope, errors: paramErrors } = resolveParams(doc.params);
    SCOPE = scope;
    let key = hashStr('root|' + JSON.stringify(scope));
    let reused = 0;
    let valid = useCache; // cache entries still match while true

    for (let i = 0; i < stop; i++) {
      const f = feats[i];
      key = hashStr(key + '|' + JSON.stringify(f));
      const c = cache[i];
      if (valid && c && c.key === key) {
        st.body = c.body;
        if (c.sketchEntry) { st.sketchCache[f.id] = c.sketchEntry; st.sketches[f.id] = c.sketchOut; }
        if (c.join) (st.joins || (st.joins = [])).push(c.join);
        results[f.id] = c.result;
        reused++;
        continue;
      }
      if (valid) { valid = false; if (useCache) cache.length = i; }
      if (f.suppressed) {
        results[f.id] = { ok: true, suppressed: true };
      } else {
        try {
          results[f.id] = applyFeature(f, st);
        } catch (e) {
          results[f.id] = { ok: false, error: wrap(e, HINTS[f.type]) };
        }
      }
      if (useCache) {
        const sk = st.sketchCache[f.id];
        cache[i] = { key, body: st.body, result: results[f.id], sketchEntry: f.type === 'sketch' ? sk || null : null, sketchOut: f.type === 'sketch' ? st.sketches[f.id] || null : null, join: f.type === 'combine' ? (st.joins || []).find((j) => j.id === f.id) || null : null };
      }
    }
    for (let i = stop; i < feats.length; i++) results[feats[i].id] = { ok: true, rolledBack: true };
    return { body: st.body, results, sketches: st.sketches, key, reused, params: scope, paramErrors };
  }

  // Outline lines for each sketch shape, in world coords, for display/picking.
  function sketchShapeLines(feat, fr) {
    const out = [];
    SHAPES = new Map((feat.shapes || []).map((x) => [x.id, x]));
    for (const s of feat.shapes || []) {
      if (s.hidden) continue;
      try {
        if (s.kind === 'spline' && s.open) {
          const m = splinePen(s, true).sketchOnPlane(makePlane(fr)).wire.meshEdges({ tolerance: 0.02, angularTolerance: 0.1 });
          out.push({ id: s.id, lines: m.lines });
          continue;
        }
        // A drawing can become a Sketch (one wire), a CompoundSketch (outer + holes) or
        // Sketches (several disjoint regions, e.g. text). Mesh every wire of every region.
        const d = s.kind === 'poly' && s.open ? polyPen(s, true) : shapeDrawing(s);
        const sk = d.sketchOnPlane(makePlane(fr));
        const regions = sk.sketches ? sk.sketches : [sk];
        let lines = [];
        for (const r of regions) {
          const w = r.wire ? r.wire : r.wires; // `wires` is a one-shot getter: read once
          const m = w.meshEdges({ tolerance: 0.02, angularTolerance: 0.1 });
          lines = lines.concat(m.lines);
        }
        out.push({ id: s.id, lines });
      } catch (e) {
        out.push({ id: s.id, lines: [], error: wrap(e) });
      }
    }
    return out;
  }

  // STL → B-rep solid: one planar face per triangle, sewn into a shell, made solid, then
  // coplanar triangles merged so the result can be filleted/cut like any other body.
  function stlToSolid(bytes) { return trisToSolid(parseSTL(bytes), 'STL'); }
  // 3MF: one solid per mesh part; several parts → a compound (separate components)
  async function threeMFToShape(bytes) {
    const { parts } = await parse3MF(bytes);
    const total = parts.reduce((s, x) => s + x.tris.length / 9, 0);
    if (total > MESH_LIMIT) throw new Error(`The model has ${total.toLocaleString()} triangles; the limit for conversion to solids is ${MESH_LIMIT.toLocaleString()}`);
    const sum = { parts: 0, hollows: 0, patched: 0, skipped: 0 };
    const solids = parts.flatMap((x, i) => { const sh = trisToSolid(x.tris, '3MF' + (parts.length > 1 ? ` part ${i + 1}${x.name ? ' (' + x.name + ')' : ''}` : '')); for (const k in sum) sum[k] += lastMeshInfo[k]; return solidsOf(sh); });
    lastMeshInfo = sum;
    return solids.length === 1 ? solids[0] : R.makeCompound(solids);
  }
  // Mesh → solid(s). Real-world STL / 3MF files often hold several closed bodies in one mesh,
  // hollows (a closed shell inside another), and small gaps. So: weld vertices, split the triangles
  // into connected pieces, patch each piece's open boundary loops with a fan, make one solid per
  // piece, cut pieces that sit inside another out of it (hollows), and return one solid or a
  // compound of separate parts. `lastMeshInfo` tells the import what was done.
  let lastMeshInfo = null;
  function meshPieces(tris) {
    const n = tris.length / 9;
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < tris.length; k += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], tris[k + a]); hi[a] = Math.max(hi[a], tris[k + a]); }
    const q = Math.max(Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 1e-7, 1e-6);
    const ids = new Map(), P = [];
    const vid = (k) => { const key = Math.round(tris[k] / q) + ',' + Math.round(tris[k + 1] / q) + ',' + Math.round(tris[k + 2] / q); let v = ids.get(key); if (v == null) { v = P.length; ids.set(key, v); P.push([tris[k], tris[k + 1], tris[k + 2]]); } return v; };
    const T = [];
    for (let t = 0; t < n; t++) {
      const a = vid(t * 9), b = vid(t * 9 + 3), c = vid(t * 9 + 6);
      if (a === b || b === c || a === c) continue;
      if (V.len(V.cross(V.sub(P[b], P[a]), V.sub(P[c], P[a]))) < 1e-12) continue; // degenerate
      T.push([a, b, c]);
    }
    // connected pieces over shared edges
    const up = T.map((_, i) => i), find = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    const edgeOwner = new Map();
    T.forEach((t, i) => { for (let e = 0; e < 3; e++) { const u = t[e], v = t[(e + 1) % 3], k = u < v ? u + ',' + v : v + ',' + u; const o = edgeOwner.get(k); if (o == null) edgeOwner.set(k, i); else up[find(i)] = find(o); } });
    const groups = new Map(); T.forEach((t, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(t); });
    let patched = 0;
    const pieces = [...groups.values()].filter((g) => g.length >= 4).map((g) => {
      // boundary = directed edges whose reverse is missing; chain them into loops and fan-fill each
      const dir = new Map(), cnt = new Map();
      for (const t of g) for (let e = 0; e < 3; e++) { const u = t[e], v = t[(e + 1) % 3]; dir.set(u + ',' + v, (dir.get(u + ',' + v) || 0) + 1); const k = u < v ? u + ',' + v : v + ',' + u; cnt.set(k, (cnt.get(k) || 0) + 1); }
      const next = new Map();
      for (const t of g) for (let e = 0; e < 3; e++) { const u = t[e], v = t[(e + 1) % 3], k = u < v ? u + ',' + v : v + ',' + u; if (cnt.get(k) === 1) next.set(v, u); } // fill runs v→u
      const tri = g.map((t) => t.map((v) => P[v]));
      const seen = new Set();
      for (const s0 of next.keys()) {
        if (seen.has(s0)) continue;
        const loop = []; let v = s0, ok = false;
        for (let guard = 0; guard <= next.size; guard++) { if (seen.has(v)) { ok = v === s0; break; } seen.add(v); loop.push(v); v = next.get(v); if (v == null) break; }
        if (!ok || loop.length < 3) continue;
        const c = [0, 1, 2].map((a) => loop.reduce((sum, w) => sum + P[w][a], 0) / loop.length);
        for (let m = 0; m < loop.length; m++) tri.push([P[loop[m]], P[loop[(m + 1) % loop.length]], c]);
        patched++;
      }
      return tri;
    });
    return { pieces, patched };
  }
  function signedVolume(tri) { let v = 0; for (const [a, b, c] of tri) v += V.dot(a, V.cross(b, c)) / 6; return v; }
  function pointInMesh(p, tri) { // ray along +X (slightly skewed), count crossings
    const d = V.norm([1, 0.000123, 0.000457]); let hits = 0;
    for (const [a, b, c] of tri) {
      const e1 = V.sub(b, a), e2 = V.sub(c, a), h = V.cross(d, e2), det = V.dot(e1, h);
      if (Math.abs(det) < 1e-15) continue;
      const f = 1 / det, s = V.sub(p, a), u = f * V.dot(s, h); if (u < 0 || u > 1) continue;
      const qv = V.cross(s, e1), w = f * V.dot(d, qv); if (w < 0 || u + w > 1) continue;
      if (f * V.dot(e2, qv) > 1e-9) hits++;
    }
    return hits % 2 === 1;
  }
  function trisToSolid(tris, what) {
    const n = tris.length / 9;
    if (!n) throw new Error(`The ${what} file has no triangles`);
    if (n > MESH_LIMIT) throw new Error(`The mesh has ${n.toLocaleString()} triangles; the limit for conversion to a solid is ${MESH_LIMIT.toLocaleString()}`);
    const { pieces, patched } = meshPieces(tris);
    const made = [], failed = [];
    for (const tri of pieces) {
      const faces = tri.map((t) => R.makePolygon(t));
      let solid = null;
      try { solid = R.makeSolid(faces); } catch { failed.push(tri.length); continue; }
      let v = 0; try { v = R.measureVolume(solid); } catch { /* */ }
      if (!(Math.abs(v) > 1e-9)) { failed.push(tri.length); continue; }
      made.push({ solid, tri, vol: Math.abs(signedVolume(tri)) || Math.abs(v) });
    }
    if (!made.length) throw new Error(`The ${what} mesh has holes or overlapping triangles that could not be repaired, so it cannot become a solid — try repairing it in your slicer (e.g. "Fix model") and import it again`);
    // hollows: a piece inside a bigger one is cut out of it
    made.sort((a, b) => b.vol - a.vol);
    const out = [], voids = [];
    for (const m of made) {
      const host = out.find((o) => pointInMesh(V.mul(V.add(V.add(m.tri[0][0], m.tri[0][1]), m.tri[0][2]), 1 / 3), o.tri));
      if (host) { try { host.solid = host.solid.cut(m.solid); voids.push(m); continue; } catch { /* keep as its own part */ } }
      out.push(m);
    }
    const solids = out.map((o) => { try { const s2 = o.solid.simplify(); return s2 || o.solid; } catch { return o.solid; } });
    lastMeshInfo = { parts: solids.length, hollows: voids.length, patched, skipped: failed.length };
    return solids.length === 1 ? solids[0] : R.makeCompound(solids);
  }

  // ---------- meshing for display ----------
  // Display mesh of the whole body. With several components each solid is meshed on its own and cached
  // (hash + isSame), so an edit that changes one component of a big import does not re-mesh the rest.
  // Face / edge indices in the result are display-only (the kernel matches refs by geometry).
  let meshCache = [], meshCacheNext = [];
  function meshBody(body) {
    const s = Math.max(diag(body), 1);
    // display tessellation: fine enough that round parts read as round (≈4.6° per facet)
    const tol = Math.min(Math.max(s * 0.0002, 0.002), 0.1);
    const sols = solidsOf(body);
    if (sols.length <= 1) return meshOne(body, tol);
    meshCacheNext = [];
    const parts = sols.map((so) => {
      const h = so.hashCode;
      let hit = meshCache.find((c) => c.h === h && c.tol === tol && c.solid.isSame(so)) || meshCacheNext.find((c) => c.h === h && c.tol === tol && c.solid.isSame(so));
      if (!hit) hit = { h, tol, solid: so, data: meshOne(so, tol) };
      if (!meshCacheNext.includes(hit)) meshCacheNext.push(hit);
      return hit.data;
    });
    meshCache = meshCacheNext; // keep only what the current body uses
    const sum = (k) => parts.reduce((n, p) => n + p[k].length, 0);
    const vertices = new Float32Array(sum('vertices')), normals = new Float32Array(sum('normals')), triangles = new Uint32Array(sum('triangles')), lines = new Float32Array(sum('lines'));
    const faceGroups = [], edgeGroups = [], faceInfo = [], edgeInfo = [], bodies = [];
    const nF = parts.reduce((n, p) => n + p.faceInfo.length, 0), nE = parts.reduce((n, p) => n + p.edgeInfo.length, 0);
    const faceBody = new Int32Array(nF), edgeBody = new Int32Array(nE);
    let vo = 0, to = 0, lo = 0, fo = 0, eo = 0, volume = 0;
    parts.forEach((p, bi) => {
      vertices.set(p.vertices, vo * 3); normals.set(p.normals, vo * 3);
      for (let i = 0; i < p.triangles.length; i++) triangles[to + i] = p.triangles[i] + vo;
      for (const g of p.faceGroups) faceGroups.push({ start: g.start + to, count: g.count, face: g.face < 0 ? -1 : g.face + fo });
      lines.set(p.lines, lo * 3);
      for (const g of p.edgeGroups) edgeGroups.push({ start: g.start + lo, count: g.count, edge: g.edge < 0 ? -1 : g.edge + eo });
      for (const fi of p.faceInfo) faceInfo.push({ ...fi, edges: (fi.edges || []).map((k) => k + eo) });
      for (const ei of p.edgeInfo) edgeInfo.push(ei);
      faceBody.fill(bi, fo, fo + p.faceInfo.length); edgeBody.fill(bi, eo, eo + p.edgeInfo.length);
      bodies.push(p.bodies[0]);
      volume += p.volume;
      vo += p.vertices.length / 3; to += p.triangles.length; lo += p.lines.length / 3; fo += p.faceInfo.length; eo += p.edgeInfo.length;
    });
    return { bodies, faceBody, edgeBody, vertices, normals, triangles, faceGroups, lines, edgeGroups, faceInfo, edgeInfo, bounds: body.boundingBox.bounds, volume };
  }
  function meshOne(body, tol) {
    const m = body.mesh({ tolerance: tol, angularTolerance: 0.08 });
    const e = body.meshEdges({ tolerance: tol, angularTolerance: 0.08 });
    const faces = body.faces, edges = body.edges;
    const fIdx = new Map(faces.map((f, i) => [f.hashCode, i]));
    const eIdx = new Map(edges.map((x, i) => [x.hashCode, i]));
    const safe = (fn, d = null) => { try { return fn(); } catch { return d; } };
    // centre and area from one surface-properties pass (two separate ones cost ~40 % of meshing a big mesh import)
    const OCk = oc || R.getOC();
    const centreArea = (f) => {
      const pr = new OCk.GProp_GProps();
      try { OCk.BRepGProp.SurfaceProperties(f.wrapped, pr, 1e-7, true); const p = pr.CentreOfMass(); const c = [p.X(), p.Y(), p.Z()]; p.delete?.(); return [c, pr.Mass()]; }
      finally { pr.delete(); }
    };
    const faceInfo = faces.map((f) => {
      let c, area;
      try { [c, area] = centreArea(f); } catch { c = arr(f.center); area = safe(() => R.measureArea(f), 0); }
      const t = f.geomType;
      const info = { c, n: faceNormal(f, c), planar: t === 'PLANE', type: t, area };
      // centres of the openings in a flat face (a hex / square pocket or a hole): something to start a
      // circle or line from, like SketchUp's centre inference (circles also have their own centre)
      if (info.planar) {
        const holes = safe(() => f.clone().innerWires().map((w) => { // innerWires() deletes its face: use a clone
          let sum = [0, 0, 0], L = 0;
          for (const e of w.edges) {
            const l = R.measureLength(e); if (!(l > 0)) continue;
            for (let k = 0; k < 16; k++) { const q = arr(e.pointAt((k + 0.5) / 16)); sum = V.add(sum, V.mul(q, l / 16)); }
            L += l;
          }
          return L > 0 ? V.mul(sum, 1 / L).map((v) => Math.round(v * 1e6) / 1e6) : null;
        }).filter(Boolean), []);
        if (holes.length) info.holes = holes;
      }
      return info;
    });
    const fEdges = faces.map((f) => safe(() => f.edges, []));
    const pre = { faces, fEdges, info: faceInfo };
    const adjacency = safe(() => edgeAdjacency(body, pre), new Map());
    const seams = safe(() => seamEdges(body, pre), []);
    const seamHash = new Map(); for (const y of seams) { const l = seamHash.get(y.hashCode) || []; l.push(y); seamHash.set(y.hashCode, l); }
    faces.forEach((f, i) => { faceInfo[i].edges = safe(() => [...new Set(fEdges[i].map((x) => eIdx.get(x.hashCode)).filter((x) => x != null))], []); });
    const edgeInfo = edges.map((x) => {
      const a = safe(() => arr(x.startPoint)), b = safe(() => arr(x.endPoint)), m = arr(x.pointAt(0.5));
      const info = { m, a, b, len: safe(() => R.measureLength(x), 0), type: x.geomType, adj: adjacency.get(x.hashCode) || [] };
      if (seamHash.get(x.hashCode)?.some((y) => y.isSame(x))) info.seam = true; // a drawn line inside a flat face (erasable)
      if (x.geomType === 'CIRCLE') {
        // radius from three points on the arc
        const p = safe(() => arr(x.pointAt(0.25))), q = safe(() => arr(x.pointAt(0.75)));
        if (p && q) {
          const A = V.dist(p, m), B = V.dist(m, q), C = V.dist(p, q);
          const s2 = (A + B + C) / 2, area = Math.sqrt(Math.max(0, s2 * (s2 - A) * (s2 - B) * (s2 - C)));
          if (area > 1e-9) {
            info.r = (A * B * C) / (4 * area);
            // centre: circumcentre of the three points (snap target for measuring)
            const u = V.sub(m, p), w = V.sub(q, p), nn = V.cross(u, w), n2 = V.dot(nn, nn);
            if (n2 > 1e-18) info.ax = V.norm(nn);
            if (n2 > 1e-18) info.c = V.add(p, V.mul(V.add(V.mul(V.cross(nn, u), V.dot(w, w)), V.mul(V.cross(w, nn), V.dot(u, u))), 1 / (2 * n2)));
          }
        }
      }
      return info;
    });
    // soft edges (SketchUp "soften"): between two triangles of an imported mesh that meet at a shallow
    // angle — the facets of a curved surface. Not drawn and not pickable, so round parts read as round.
    const eFaces = edges.map(() => []);
    faceInfo.forEach((fi, i) => { for (const k of fi.edges || []) eFaces[k].push(i); });
    let nSoft = 0;
    eFaces.forEach((fl, k) => {
      // the seam of a round face (cylinder, cone, sphere: the face meets itself along it) is not an
      // edge anyone would pick or want drawn
      if (fl.length === 1 && !faceInfo[fl[0]].planar && edgeInfo[k].adj?.length !== 2) { edgeInfo[k].soft = true; nSoft++; return; }
      if (fl.length !== 2) return;
      const A = faceInfo[fl[0]], B = faceInfo[fl[1]];
      // facets: triangles, or strips of two merged triangles (quads) along a round
      // (exactly coplanar faces are a drawn line on a face — a seam that stays; facets that are only
      // nearly coplanar, which the import's face merging left apart, are soft)
      if (!A.planar || !B.planar || !A.n || !B.n || A.edges.length > 4 || B.edges.length > 4) return;
      const d = V.dot(A.n, B.n);
      if (d > (A.edges.length + B.edges.length === 6 ? 0.866 : 0.94) && d < 1 - 1e-12) { edgeInfo[k].soft = true; nSoft++; }
    });
    let lines = e.lines, edgeGroups = e.edgeGroups.map((g) => ({ start: g.start, count: g.count, edge: eIdx.get(g.edgeId) ?? -1 }));
    if (nSoft) {
      const keep = edgeGroups.filter((g) => g.edge < 0 || !edgeInfo[g.edge].soft);
      const out = new Float32Array(keep.reduce((n, g) => n + g.count * 3, 0));
      let o = 0;
      edgeGroups = keep.map((g) => { out.set(e.lines.subarray ? e.lines.subarray(g.start * 3, (g.start + g.count) * 3) : e.lines.slice(g.start * 3, (g.start + g.count) * 3), o * 3); const ng = { start: o, count: g.count, edge: g.edge }; o += g.count; return ng; });
      lines = out;
    }
    const bb = body.boundingBox.bounds;
    let volume = 0;
    try { volume = R.measureVolume(body); } catch { /* */ }
    // separate bodies (solids of a compound) and which body each face belongs to
    const sols = solidsOf(body);
    const faceBody = new Int32Array(faces.length).fill(0);
    const edgeBody = new Int32Array(edges.length).fill(0);
    const bodies = sols.map((so, bi) => {
      if (sols.length > 1) {
        for (const f of so.faces) { const i = fIdx.get(f.hashCode); if (i != null) faceBody[i] = bi; }
        for (const x of so.edges) { const i = eIdx.get(x.hashCode); if (i != null) edgeBody[i] = bi; }
      }
      return { volume: safe(() => R.measureVolume(so), 0), bounds: safe(() => so.boundingBox.bounds, bb), area: safe(() => R.measureArea(so), 0) };
    });
    return {
      bodies, faceBody, edgeBody,
      vertices: new Float32Array(m.vertices),
      normals: new Float32Array(m.normals),
      triangles: new Uint32Array(m.triangles),
      faceGroups: m.faceGroups.map((g) => ({ start: g.start, count: g.count, face: fIdx.get(g.faceId) ?? -1 })),
      lines: new Float32Array(lines),
      edgeGroups,
      faceInfo, edgeInfo, bounds: bb, volume,
    };
  }

  // ---------- export ----------
  // opts.body: index of one body to export (default: all)
  function pickBody(body, opts = {}) {
    if (opts.body == null || opts.body === 'all') return body;
    const all = solidsOf(body);
    const b = all[opts.body];
    if (!b) throw new Error(`There is no body ${Number(opts.body) + 1}`);
    return b;
  }
  function exportSTL(body, opts) {
    body = pickBody(body, opts);
    const s = Math.max(diag(body), 1);
    const m = body.mesh({ tolerance: Math.min(Math.max(s * 0.0002, 0.002), 0.05), angularTolerance: 0.1 });
    const nTri = m.triangles.length / 3;
    const buf = new ArrayBuffer(84 + nTri * 50);
    const dv = new DataView(buf);
    const hdr = 'LinesCAD binary STL';
    for (let i = 0; i < hdr.length; i++) dv.setUint8(i, hdr.charCodeAt(i));
    dv.setUint32(80, nTri, true);
    const P = m.vertices, T = m.triangles;
    let o = 84;
    for (let t = 0; t < nTri; t++) {
      const a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
      const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]];
      const v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
      const n = V.norm(V.cross(u, v));
      for (const x of n) { dv.setFloat32(o, x, true); o += 4; }
      for (const idx of [a, b, c]) for (let k = 0; k < 3; k++) { dv.setFloat32(o, P[idx + k], true); o += 4; }
      dv.setUint16(o, 0, true); o += 2;
    }
    return buf;
  }

  // Each body becomes its own 3MF object, so slicers list them as separate parts.
  function export3MF(body, opts = {}) {
    body = pickBody(body, opts);
    const s = Math.max(diag(body), 1);
    const tol = Math.min(Math.max(s * 0.0002, 0.002), 0.05);
    const parts = solidsOf(body);
    const names = opts.names || [];
    const esc = (t) => String(t).replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch]));
    let objs = '', items = '';
    parts.forEach((part, pi) => {
      const m = part.mesh({ tolerance: tol, angularTolerance: 0.1 });
      // weld vertices so slicers see a closed manifold
      const key = (i) => `${m.vertices[i * 3].toFixed(5)},${m.vertices[i * 3 + 1].toFixed(5)},${m.vertices[i * 3 + 2].toFixed(5)}`;
      const map = new Map(); const verts = []; const remap = [];
      for (let i = 0; i < m.vertices.length / 3; i++) {
        const k = key(i);
        if (!map.has(k)) { map.set(k, verts.length); verts.push(k); }
        remap.push(map.get(k));
      }
      const vx = [], tx = [];
      for (const k of verts) { const [x, y, z] = k.split(','); vx.push(`<vertex x="${x}" y="${y}" z="${z}"/>`); }
      for (let t = 0; t < m.triangles.length; t += 3) {
        const a = remap[m.triangles[t]], b = remap[m.triangles[t + 1]], c = remap[m.triangles[t + 2]];
        if (a === b || b === c || a === c) continue;
        tx.push(`<triangle v1="${a}" v2="${b}" v3="${c}"/>`);
      }
      const id = pi + 1;
      const nm = names[pi] || (parts.length > 1 ? `Body ${id}` : 'Body');
      objs += `<object id="${id}" name="${esc(nm)}" type="model"><mesh><vertices>${vx.join('')}</vertices><triangles>${tx.join('')}</triangles></mesh></object>`;
      items += `<item objectid="${id}"/>`;
    });
    const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">LinesCAD</metadata><resources>${objs}</resources><build>${items}</build></model>`;
    const types = `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
    const rels = `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
    return zipStore([['[Content_Types].xml', types], ['_rels/.rels', rels], ['3D/3dmodel.model', model]]);
  }

  async function exportSTEP(body, opts) {
    return await pickBody(body, opts).blobSTEP().arrayBuffer();
  }

  return { rebuild, prepare, clearCache, meshBody, exportSTL, export3MF, exportSTEP, sketchDrawing, faceNormal, solidsOf, interference, touchingParts, cylinderAt: (body, p) => { const c = findCylinder(body, p); return c && { r: c.r, loc: c.loc, dir: c.dir, v1: c.v1, v2: c.v2 }; } };
}

// ---------- minimal ZIP (store, no compression) ----------
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function zipStore(files) {
  const enc = new TextEncoder();
  const parts = []; const central = []; let offset = 0;
  for (const [name, content] of files) {
    const nb = enc.encode(name); const data = typeof content === 'string' ? enc.encode(content) : content;
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(8, 0, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, nb.length, true);
    parts.push(new Uint8Array(lh.buffer), nb, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, nb.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), nb);
    offset += 30 + nb.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out.buffer;
}

function base64ToBytes(b64) {
  if (typeof atob === 'function') {
    const bin = atob(b64); const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

// Binary or ASCII STL → flat array of triangle vertex coordinates (9 per triangle).
export function parseSTL(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length >= 84) {
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === u8.length) {
      const out = new Float64Array(n * 9);
      for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) out[t * 9 + k] = dv.getFloat32(84 + t * 50 + 12 + k * 4, true);
      return out;
    }
  }
  const text = new TextDecoder().decode(u8);
  const nums = [];
  const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g;
  let m;
  while ((m = re.exec(text))) nums.push(+m[1], +m[2], +m[3]);
  if (!nums.length) throw new Error('Not a valid STL file');
  return Float64Array.from(nums.slice(0, nums.length - (nums.length % 9)));
}

// replicad lists sub-shapes (shape.faces / .edges / .wires / .solids) by comparing each one found with
// every one before it — quadratic, minutes for an imported mesh with tens of thousands of faces.
// Same result (TopExp_Explorer order, first of each IsSame group) with hash buckets.
let fastTopoDone = false;
function fastTopology(R, oc) {
  if (fastTopoDone || !oc || !R.Shape?.prototype) return;
  fastTopoDone = true;
  const ta = oc.TopAbs_ShapeEnum;
  const kinds = { edges: [ta.TopAbs_EDGE, (x) => oc.TopoDS.Edge(x), R.Edge], faces: [ta.TopAbs_FACE, (x) => oc.TopoDS.Face(x), R.Face], wires: [ta.TopAbs_WIRE, (x) => oc.TopoDS.Wire(x), R.Wire], solids: [ta.TopAbs_SOLID, (x) => oc.TopoDS.Solid(x), R.Solid] };
  const HMAX = R.HASH_CODE_MAX || 100000000;
  const list = (shape, type, cast, Cls) => {
    const ex = new oc.TopExp_Explorer(shape, type, ta.TopAbs_SHAPE);
    const out = [], buckets = new Map();
    try {
      for (; ex.More(); ex.Next()) {
        const item = ex.Current();
        const h = oc.ReplicadShapeHasher.HashCode(item, HMAX);
        const b = buckets.get(h);
        if (b) { if (b.some((x) => x.IsSame(item))) continue; b.push(item); } else buckets.set(h, [item]);
        out.push(new Cls(cast(item)));
      }
    } finally { ex.delete(); }
    return out;
  };
  for (const [name, [type, cast, Cls]] of Object.entries(kinds)) {
    if (!Cls) continue;
    const owner = [R.Shape.prototype, R._3DShape?.prototype, R.Solid?.prototype, R.Compound?.prototype].find((pr) => pr && Object.getOwnPropertyDescriptor(pr, name));
    if (!owner) continue;
    Object.defineProperty(owner, name, { configurable: true, get() { return list(this.wrapped, type, cast, Cls); } });
  }
}

// ---------- 3MF import ----------
// most triangles a mesh import (STL / 3MF, all parts together) may have: converting is ~0.4 ms per triangle
const MESH_LIMIT = 250000;
// Read a zip (stored or deflated entries) → Map(name → Uint8Array). Uses the central directory, so
// entries written with data descriptors work too. Deflate via DecompressionStream('deflate-raw').
export async function unzip(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a 3MF (zip) file');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map();
  const dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Damaged 3MF (zip) file');
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (name.endsWith('/')) continue;
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    const raw = u8.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) {
      if (typeof DecompressionStream !== 'function') throw new Error('Compressed 3MF needs a newer runtime');
      const s = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      data = new Uint8Array(await new Response(s).arrayBuffer());
    } else continue; // other compression: skip (thumbnails etc. are irrelevant)
    out.set(name.replace(/^\/+/, ''), data);
  }
  return out;
}

const UNIT_MM = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
const attrsOf = (s) => { const a = {}; const re = /([\w:]+)\s*=\s*"([^"]*)"/g; let m; while ((m = re.exec(s))) a[m[1]] = m[2]; return a; };
const ID3 = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const parseT = (s) => { if (!s) return ID3; const v = s.trim().split(/\s+/).map(Number); return v.length === 12 && v.every(Number.isFinite) ? v : ID3; };
// row-vector 3MF transforms: p' = p·A then ·B  →  A then B
const mulT = (A, B) => {
  const r = new Array(12);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j] + (i === 3 ? B[9 + j] : 0);
  return r;
};

// 3MF bytes → { parts: [{name, tris: Float64Array (9 per triangle, mm)}] }: one part per mesh instance
// of every build item (components and production-extension object files followed, transforms applied).
export async function parse3MF(bytes) {
  const files = await unzip(bytes);
  const dec = new TextDecoder();
  const text = (n) => (files.has(n) ? dec.decode(files.get(n)) : null);
  let root = null;
  const rels = text('_rels/.rels');
  if (rels) { const m = /Target\s*=\s*"([^"]+\.model)"/i.exec(rels); if (m) root = m[1].replace(/^\/+/, ''); }
  if (!root || !files.has(root)) root = [...files.keys()].find((k) => /\.model$/i.test(k) && /<(\w+:)?build\b/.test(text(k))) || [...files.keys()].find((k) => /\.model$/i.test(k));
  if (!root) throw new Error('No 3D model in the 3MF file');
  const models = new Map();
  const model = (path) => {
    path = path.replace(/^\/+/, '');
    if (models.has(path)) return models.get(path);
    const src = text(path);
    if (src == null) { models.set(path, null); return null; }
    const head = /<(?:\w+:)?model\b([^>]*)>/.exec(src);
    const unit = UNIT_MM[(head && attrsOf(head[1]).unit) || 'millimeter'] || 1;
    const objects = new Map();
    const oRe = /<(?:\w+:)?object\b([^>]*?)(\/>|>([\s\S]*?)<\/(?:\w+:)?object>)/g;
    let m;
    while ((m = oRe.exec(src))) {
      const a = attrsOf(m[1]), body = m[3] || '';
      const o = { name: a.name || '', type: a.type || 'model', verts: null, tris: null, comps: [] };
      const vs = body.match(/<(?:\w+:)?vertices\b[\s\S]*?<\/(?:\w+:)?vertices>/);
      if (vs) {
        const v = []; const vr = /<(?:\w+:)?vertex\b([^>]*)\/?>/g; let q;
        while ((q = vr.exec(vs[0]))) { const t = attrsOf(q[1]); v.push(+t.x * unit, +t.y * unit, +t.z * unit); }
        const t3 = []; const tr = /<(?:\w+:)?triangle\b([^>]*)\/?>/g;
        const ts = body.match(/<(?:\w+:)?triangles\b[\s\S]*?<\/(?:\w+:)?triangles>/);
        if (ts) while ((q = tr.exec(ts[0]))) { const t = attrsOf(q[1]); t3.push(+t.v1, +t.v2, +t.v3); }
        o.verts = v; o.tris = t3;
      }
      const cr = /<(?:\w+:)?component\b([^>]*)\/?>/g; let q;
      while ((q = cr.exec(body))) { const t = attrsOf(q[1]); o.comps.push({ id: t.objectid, path: t['p:path'] || null, T: parseT(t.transform), unitFix: unit }); }
      objects.set(a.id, o);
    }
    const items = [];
    const b = /<(?:\w+:)?build\b[^>]*>([\s\S]*?)<\/(?:\w+:)?build>/.exec(src);
    if (b) { const ir = /<(?:\w+:)?item\b([^>]*)\/?>/g; let q; while ((q = ir.exec(b[1]))) { const t = attrsOf(q[1]); items.push({ id: t.objectid, path: t['p:path'] || null, T: parseT(t.transform) }); } }
    const md = { unit, objects, items };
    models.set(path, md);
    return md;
  };
  const scaleT = (T, k) => (k === 1 ? T : T.map((x, i) => (i >= 9 ? x * k : x)));
  const parts = [];
  const emit = (path, id, T, depth, name, out) => {
    if (depth > 16) return;
    const md = model(path); if (!md) return;
    const o = md.objects.get(id); if (!o) return;
    if (o.type === 'support' || o.type === 'other') return;
    if (o.tris && o.tris.length) {
      const v = o.verts, t = o.tris, n = t.length / 3, tris = new Float64Array(n * 9);
      for (let i = 0; i < t.length; i++) {
        const k = t[i] * 3, x = v[k], y = v[k + 1], z = v[k + 2];
        tris[i * 3] = x * T[0] + y * T[3] + z * T[6] + T[9];
        tris[i * 3 + 1] = x * T[1] + y * T[4] + z * T[7] + T[10];
        tris[i * 3 + 2] = x * T[2] + y * T[5] + z * T[8] + T[11];
      }
      out.push({ name: o.name || name, tris });
    }
    // component translations are in that model's units (already scaled vertices) → scale offsets
    for (const c of o.comps) emit(c.path || path, c.id, mulT(scaleT(c.T, md.unit), T), depth + 1, o.name || name, out);
  };
  const rm = model(root);
  if (!rm) throw new Error('No 3D model in the 3MF file');
  for (const it of rm.items) emit(it.path || root, it.id, scaleT(it.T, rm.unit), 0, '', parts);
  if (!rm.items.length) for (const id of rm.objects.keys()) emit(root, id, ID3, 0, '', parts);
  if (!parts.length) throw new Error('The 3MF file has no meshes');
  return { parts };
}
