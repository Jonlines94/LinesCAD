// Sketch-mode drawing tools. Works in the sketch's local 2D coordinates (u,v) in mm.
// The editor only edits `feature.shapes` and tells the app when something changed;
// exact outlines (text, patterns, booleans) come back from the geometry worker.

export const TOOLS = {
  select: { label: 'Select', hint: 'Click a shape to edit it · drag to move · Ctrl+D duplicates · arrows nudge · Delete removes · middle/right drag pans' },
  poly: { label: 'Polyline', hint: 'Click points · A switches the next segment between line and tangent arc · click the first point, double-click or Enter closes · Esc cancels' },
  path: { label: 'Path', hint: 'Open path for sweeps: click points · A toggles tangent arcs · double-click or Enter finishes · Esc cancels' },
  spline: { label: 'Spline', hint: 'Click points the curve passes through · click the first point to close it · double-click or Enter leaves it open · Esc cancels' },
  offset: { label: 'Offset', hint: 'Click a shape to add an outline offset from it (distance in the panel; negative = inwards). It follows the original.' },
  trim: { label: 'Trim', hint: 'Click the piece of a curve to remove, up to where other curves cross it. Pieces that join end to end still form a profile.' },
  extend: { label: 'Extend', hint: 'Click near the end of an open path to extend it to the next curve' },
  project: { label: 'Project', hint: 'Click edges of the body to bring them into the sketch. Projected geometry follows the body when it changes.' },
  corner: { label: 'Round corner', hint: 'Click a polyline corner to round it with the radius set in the panel (click again to remove)' },
  constrain: { label: 'Constrain', hint: 'Pick the geometry for the constraint' },
  arc: { label: 'Arc', hint: 'Click the start, then the end, then pull out the bulge (type nothing — click). Arcs join lines end to end into closed shapes.' },
  rect2: { label: '2-point rect', hint: 'Click the first corner, then the opposite corner' },
  rectc: { label: 'Centre rect', hint: 'Click the centre, then a corner' },
  circle: { label: 'Circle', hint: 'Click the centre, then a point on the circle' },
  polygon: { label: 'Polygon', hint: 'Click the centre, then a vertex' },
  slot: { label: 'Slot', hint: 'Click the first end centre, the second end centre, then the width' },
  text: { label: 'Text', hint: 'Click where the text should be centred' },
};

import { evaluate } from '../core/expr.js';
import { solveSketch, CONSTRAINT_INFO } from '../core/solver.js';
import { splinePoints, trimShape, extendPath } from '../core/sketchgeo.js';

// constraint buttons in the ribbon (the smart "Dimension" picks length / distance / diameter)
export const CONSTRAINT_TOOLS = {
  coincident: { label: 'Coincident', hint: 'Click two points (vertices or centres) to join them' },
  horizontal: { label: 'Horizontal', hint: 'Click a line, or two points, to make it horizontal' },
  vertical: { label: 'Vertical', hint: 'Click a line, or two points, to make it vertical' },
  parallel: { label: 'Parallel', hint: 'Click two lines' },
  perpendicular: { label: 'Perpendicular', hint: 'Click two lines' },
  equal: { label: 'Equal', hint: 'Click two lines (equal length) or two circles/polygons (equal size)' },
  midpoint: { label: 'Midpoint', hint: 'Click a point, then the line it should sit in the middle of' },
  fix: { label: 'Fix', hint: 'Click a point to lock it where it is' },
  dimension: { label: 'Dimension', hint: 'Click a line (length), a circle (diameter) or two points (distance) — then type the value' },
  angle: { label: 'Angle', hint: 'Click two lines — then type the angle' },
  tangent: { label: 'Tangent', hint: 'Click a line and a circle, two circles, or a line and an arc that meet' },
  concentric: { label: 'Concentric', hint: 'Click two circles (or their centres)' },
};

// Shape values may be parameter expressions; the app keeps this scope current.
let SCOPE = {};
export const setSketchScope = (scope) => { SCOPE = scope || {}; };
export const N = (v, d = 0) => { if (typeof v === 'number') return v; try { return evaluate(v, SCOPE); } catch { return d; } };
const isExpr = (v) => typeof v === 'string';

let idSeq = 0;
export const newId = (p = 's') => p + Date.now().toString(36).slice(-4) + (idSeq++).toString(36) + Math.random().toString(36).slice(2, 5);

const D2R = Math.PI / 180;
const rot = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

// Points along a bulge arc from a to b (excluding a). Bulge = tan(sweep/4); positive turns left
// (the arc lies to the right of the chord), matching replicad's bulgeArcTo.
// bulge of the arc from a to b whose sagitta reaches the point c (SketchUp's 2-point arc)
export function bulge3(a, b, c) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (L < 1e-9) return 0;
  const s = (dx * (c[1] - a[1]) - dy * (c[0] - a[0])) / L; // + when c is left of a→b
  return -s / (L / 2);
}
export function arcPoints(a, b, bulge, n = 24) {
  if (!bulge || Math.abs(bulge) < 1e-6) return [b];
  const th = 4 * Math.atan(bulge); // signed sweep
  const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
  if (L < 1e-12) return [b];
  const r = L / (2 * Math.sin(Math.abs(th) / 2));
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const nl = [-dy / L, dx / L];
  const dc = r * Math.cos(th / 2) * Math.sign(th); // centre lies to the left for a left turn
  const c = [m[0] + nl[0] * dc, m[1] + nl[1] * dc];
  const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
  const out = [];
  for (let i = 1; i <= n; i++) { const t = a0 + (th * i) / n; out.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
  out[out.length - 1] = [b[0], b[1]];
  return out;
}
// polyline / path outline including arc segments
export function polyOutline(s) {
  const pts = (s.points || []).map((p) => [N(p[0]), N(p[1])]);
  if (!pts.length) return [];
  const out = [pts[0]], segs = s.open ? pts.length - 1 : pts.length;
  for (let i = 0; i < segs; i++) out.push(...arcPoints(pts[i], pts[(i + 1) % pts.length], N((s.bulges || {})[i], 0), 16));
  if (!s.open) out.pop();
  return out;
}
// tangent-arc bulge from a start point with incoming direction t to an end point
export function tangentBulge(a, t, b) {
  const c = [b[0] - a[0], b[1] - a[1]];
  if (!t || Math.hypot(...t) < 1e-9) return 1;
  const phi = Math.atan2(t[0] * c[1] - t[1] * c[0], t[0] * c[0] + t[1] * c[1]);
  if (Math.abs(phi) < 1e-4 || Math.abs(Math.abs(phi) - Math.PI) < 1e-4) return Math.abs(phi) < 1e-4 ? 0 : 1;
  return Math.tan(phi / 2);
}

// Approximate outline of a shape in local coords (used for rubber-band previews).
export function shapeOutline(s) {
  const c = [N(s.cx) || 0, N(s.cy) || 0];
  const a = (N(s.angle) || 0) * D2R;
  const tr = (pts) => pts.map((p) => { const q = rot(p, a); return [q[0] + c[0], q[1] + c[1]]; });
  const circ = (r, n = 64, cx = 0, cy = 0, a0 = 0, a1 = Math.PI * 2) => {
    const out = [];
    for (let i = 0; i <= n; i++) { const t = a0 + (a1 - a0) * (i / n); out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); }
    return out;
  };
  switch (s.kind) {
    case 'rect': { const w = N(s.w) / 2, h = N(s.h) / 2; return tr([[-w, -h], [w, -h], [w, h], [-w, h]]); }
    case 'circle': return tr(circ(N(s.d) / 2)).slice(0, -1);
    case 'polygon': {
      const n = Math.max(3, Math.round(N(s.sides, 6) || 6)), r = N(s.d) / 2, out = [];
      for (let i = 0; i < n; i++) { const t = (2 * Math.PI * i) / n; out.push([r * Math.cos(t), r * Math.sin(t)]); }
      return tr(out);
    }
    case 'slot': {
      const L = N(s.len), w = N(s.w), r = w / 2, h = Math.max(0, (L - w) / 2);
      return tr([...circ(r, 24, h, 0, -Math.PI / 2, Math.PI / 2), ...circ(r, 24, -h, 0, Math.PI / 2, 1.5 * Math.PI)]);
    }
    case 'poly': return polyOutline(s);
    case 'spline': return splinePoints((s.points || []).map((p) => [N(p[0]), N(p[1])]), !s.open, 12);
    case 'text': { const w = (String(s.text || '').length || 1) * (N(s.size) || 10) * 0.35, h = (N(s.size) || 10) * 0.37; return tr([[-w, -h], [w, -h], [w, h], [-w, h]]); }
  }
  return [];
}

export class SketchEditor {
  constructor(app) {
    this.app = app;
    this.vp = app.vp;
    this.tool = 'select';
    this.pts = [];
    this.cursor = null;
    this.selected = null; // shape id
    this.hole = false;
    this.gridStep = 1;
    this.snapOn = true;
    this.arcMode = false; // next polyline/path segment is a tangent arc
    this.bulges = {}; // bulges of the polyline being drawn
    this.cornerR = 2;
    this.offsetDist = 2;
    this.ctype = 'dimension';
    this.cpicks = [];
    this.dof = null;
  }

  // shapes with projected edges replaced by their resolved (fixed) geometry
  geomShapes() {
    const f = this.feature;
    const res = this.app.sketchData?.[this.app.session?.id]?.resolved || {};
    return (f.shapes || []).map((x) => (x.kind === 'proj' ? (res[x.id] && !res[x.id].error ? { ...res[x.id], id: x.id, fixed: true } : null) : x)).filter(Boolean);
  }
  // ---- constraints
  get constraints() { const f = this.feature; if (!f.constraints) f.constraints = []; return f.constraints; }
  // Solve the edited sketch in place; returns the solver report (kept for the status line).
  solve(opts) {
    const f = this.feature;
    if (!f || !(f.constraints || []).length) { this.dof = null; return { ok: true }; }
    const r = solveSketch(this.geomShapes(), f.constraints, N, opts);
    this.dof = r.dof;
    this.lastSolve = r;
    return r;
  }
  setConstraintTool(type) {
    this.ctype = type;
    this.cpicks = [];
    this.tool = 'constrain';
    this.pts = [];
    this.vp.setPreview(null);
    this.app.setHint(CONSTRAINT_TOOLS[type].hint);
    this.app.renderRibbon();
  }
  // add a constraint; rejected (with a message) when it conflicts with the existing ones
  addConstraint(c) {
    const f = this.feature;
    const before = JSON.stringify(f.shapes);
    this.constraints.push(c);
    const r = this.solve();
    if (!r.ok) {
      f.constraints.pop();
      f.shapes = JSON.parse(before);
      this.solve();
      this.app.toast(r.bad?.length ? 'That constraint does not apply to this geometry' : 'That would conflict with the existing constraints (over-constrained)', 'warn');
      return false;
    }
    this.app.sketchChanged();
    return true;
  }
  removeConstraint(i) {
    this.constraints.splice(i, 1);
    this.solve();
    this.app.sketchChanged();
  }
  // geometry under the cursor for constraint picking: {kind:'point'|'edge'|'size', ref, at}
  pickGeom(uv) {
    const tol = this.vp.cam.unitsPerPixel * 9;
    let best = null, bd = tol;
    const shapes = this.geomShapes();
    for (const s of shapes) {
      if (s.kind === 'offset' || s.kind === 'faceoff') continue;
      if (s.kind === 'poly' || s.kind === 'spline') (s.points || []).forEach((p, i) => { const d = Math.hypot(N(p[0]) - uv[0], N(p[1]) - uv[1]); if (d < bd) { bd = d; best = { kind: 'point', ref: { s: s.id, p: i }, at: [N(p[0]), N(p[1])] }; } });
      else if (s.kind !== 'text') { const c = [N(s.cx), N(s.cy)]; const d = Math.hypot(c[0] - uv[0], c[1] - uv[1]); if (d < bd) { bd = d; best = { kind: 'point', ref: { s: s.id, p: 'c' }, at: c }; } }
    }
    if (best) return best;
    bd = tol * 0.8;
    for (const s of shapes) {
      if (s.kind === 'poly') {
        const pts = (s.points || []).map((p) => [N(p[0]), N(p[1])]);
        const segs = s.open ? pts.length - 1 : pts.length;
        for (let i = 0; i < segs; i++) {
          let prev = pts[i];
          for (const q of arcPoints(pts[i], pts[(i + 1) % pts.length], N((s.bulges || {})[i], 0), 12)) {
            const d = segDist(uv, prev[0], prev[1], q[0], q[1]);
            if (d < bd) { bd = d; best = { kind: 'edge', ref: { s: s.id, e: i }, at: uv }; }
            prev = q;
          }
        }
      } else if (s.kind === 'circle' || s.kind === 'polygon') {
        const d = Math.abs(Math.hypot(uv[0] - N(s.cx), uv[1] - N(s.cy)) - N(s.d) / 2);
        if (d < bd) { bd = d; best = { kind: 'size', ref: { s: s.id }, at: uv }; }
      }
    }
    return best;
  }
  _measureRef(g) {
    const f = this.feature;
    const sh = f.shapes.find((x) => x.id === g.ref.s);
    if (g.kind === 'size') return N(sh.d);
    if (g.kind === 'edge') { const P = sh.points, n = P.length, a = P[g.ref.e], b = P[(g.ref.e + 1) % n]; return Math.hypot(N(b[0]) - N(a[0]), N(b[1]) - N(a[1])); }
    return 0;
  }
  _edgeDir(ref) {
    const sh = this.feature.shapes.find((x) => x.id === ref.s), P = sh.points, n = P.length;
    const a = P[ref.e], b = P[(ref.e + 1) % n];
    return [N(b[0]) - N(a[0]), N(b[1]) - N(a[1])];
  }
  _constrainClick(uv) {
    const g = this.pickGeom(uv);
    if (!g) { this.app.toast('Nothing there — click a vertex, a centre, a line or a circle'); return; }
    const t = this.ctype, P = this.cpicks;
    const want = (...kinds) => { if (!kinds.includes(g.kind)) { this.app.toast(`Pick a ${kinds.map((k) => (k === 'size' ? 'circle' : k === 'edge' ? 'line' : 'point')).join(' or ')}`); return false; } return true; };
    const done = (c, edit) => { this.cpicks = []; if (this.addConstraint(c) && edit) this.app.editConstraintValue?.(this.constraints.length - 1); this._preview(); };
    switch (t) {
      case 'horizontal': case 'vertical':
        if (!P.length && g.kind === 'edge') return done({ type: t, e: g.ref });
        if (!want('point')) return;
        if (!P.length) { P.push(g); break; }
        return done({ type: t, a: P[0].ref, b: g.ref });
      case 'fix': if (!want('point')) return; return done({ type: 'fix', a: g.ref, x: +g.at[0].toFixed(4), y: +g.at[1].toFixed(4) });
      case 'coincident':
        if (!want('point')) return;
        if (!P.length) { P.push(g); break; }
        return done({ type: 'coincident', a: P[0].ref, b: g.ref });
      case 'parallel': case 'perpendicular': case 'angle':
        if (!want('edge')) return;
        if (!P.length) { P.push(g); break; }
        if (P[0].ref.s === g.ref.s && P[0].ref.e === g.ref.e) return;
        if (t === 'angle') {
          const d1 = this._edgeDir(P[0].ref), d2 = this._edgeDir(g.ref);
          const a = Math.abs(Math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1])) * 180 / Math.PI;
          return done({ type: 'angle', e1: P[0].ref, e2: g.ref, value: +a.toFixed(2) }, true);
        }
        return done({ type: t, e1: P[0].ref, e2: g.ref });
      case 'equal':
        if (!P.length) { if (!want('edge', 'size')) return; P.push(g); break; }
        if (!want(P[0].kind)) return;
        return done(g.kind === 'edge' ? { type: 'equal', e1: P[0].ref, e2: g.ref } : { type: 'equal', s1: P[0].ref, s2: g.ref });
      case 'midpoint':
        if (!P.length) { if (!want('point')) return; P.push(g); break; }
        if (!want('edge')) return;
        return done({ type: 'midpoint', a: P[0].ref, e: g.ref });
      case 'concentric': {
        const asSize = g.kind === 'point' && g.ref.p === 'c' ? { kind: 'size', ref: { s: g.ref.s }, at: g.at } : g;
        if (asSize.kind !== 'size') { this.app.toast('Pick a circle or its centre'); return; }
        if (!P.length) { P.push(asSize); break; }
        if (P[0].ref.s === asSize.ref.s) return;
        return done({ type: 'concentric', s1: P[0].ref, s2: asSize.ref });
      }
      case 'tangent': {
        if (!want('edge', 'size')) return;
        if (!P.length) { P.push(g); break; }
        const A = P[0], Bq = g;
        const c = { type: 'tangent' };
        if (A.kind === 'edge') c.e1 = A.ref; else c.s1 = A.ref;
        if (Bq.kind === 'edge') c[A.kind === 'edge' ? 'e2' : 'e1'] = Bq.ref; else c[A.kind === 'size' ? 's2' : 's1'] = Bq.ref;
        if (c.s1 && c.s2) {
          const sh = new Map(this.geomShapes().map((x) => [x.id, x])), a = sh.get(c.s1.s), b = sh.get(c.s2.s);
          const L = Math.hypot(N(a.cx) - N(b.cx), N(a.cy) - N(b.cy)), r1 = N(a.d) / 2, r2 = N(b.d) / 2;
          if (Math.abs(L - Math.abs(r1 - r2)) < Math.abs(L - (r1 + r2))) c.inside = true;
        }
        return done(c);
      }
      case 'dimension':
        if (!P.length && g.kind === 'edge') return done({ type: 'length', e: g.ref, value: +this._measureRef(g).toFixed(3) }, true);
        if (!P.length && g.kind === 'size') return done({ type: 'diameter', s: g.ref, value: +this._measureRef(g).toFixed(3) }, true);
        if (!want('point')) return;
        if (!P.length) { P.push(g); break; }
        return done({ type: 'distance', a: P[0].ref, b: g.ref, value: +Math.hypot(g.at[0] - P[0].at[0], g.at[1] - P[0].at[1]).toFixed(3) }, true);
    }
    this._preview();
    this.app.setHint(`${CONSTRAINT_TOOLS[t].label}: now pick the second item`);
  }

  get feature() { return this.app.editFeature(); }

  setTool(t) {
    if (this.tool === 'poly' && t !== 'poly') this.endChain();
    this.tool = t;
    this.pts = []; if (this.typed) { this.typed = ''; this._showTyped(); }
    this.bulges = {};
    this.cpicks = [];
    this.vp.setPreview(null);
    this.app.setHint(TOOLS[t].hint);
    this.app.renderRibbon();
  }

  // grid snap step: the Snap setting, finer when zoomed in — the finest step that is still at
  // least 3 px on screen (0.1 mm at ordinary close-up zooms, down to 0.01 mm)
  snapStep() {
    const upp = this.vp.cam.unitsPerPixel, user = this.gridStep || 1;
    const auto = [0.01, 0.05, 0.1, 0.5, 1, 5, 10, 50, 100].find((x) => x / upp >= 3) || 100;
    return Math.min(user, auto);
  }

  snap(uv, ev) {
    this.snapKind = 'free';
    if (!uv) return null;
    if (!this.snapOn || (ev && ev.altKey)) return uv;
    const g = this.snapStep();
    // snap to existing key points (centres, polyline vertices, current points) within 8 px;
    // onto a line / circle edge only within 5 px, so a point aimed just beside a line stays there
    const tol = this.vp.cam.unitsPerPixel * 8, etol = this.vp.cam.unitsPerPixel * 5;
    let best = null, bd = tol;
    const consider = (p) => { const d = Math.hypot(p[0] - uv[0], p[1] - uv[1]); if (d < bd) { bd = d; best = [p[0], p[1]]; } };
    consider([0, 0]);
    const outlines = [];
    for (const s of this.geomShapes()) {
      if (s.kind === 'poly' || s.kind === 'spline') (s.points || []).forEach((q) => consider([N(q[0]), N(q[1])]));
      else if (s.kind !== 'offset' && s.kind !== 'faceoff') consider([N(s.cx), N(s.cy)]);
      if (s.kind === 'offset' || s.kind === 'faceoff' || s.construction && s.hidden) continue;
      // circle quarter points and rectangle / polygon corners
      if (s.kind === 'circle') { const cx = N(s.cx), cy = N(s.cy), r = N(s.d) / 2, a = (N(s.angle) || 0) * Math.PI / 180; if ([cx, cy, r].every(Number.isFinite)) for (let k = 0; k < 4; k++) consider([cx + r * Math.cos(a + k * Math.PI / 2), cy + r * Math.sin(a + k * Math.PI / 2)]); }
      if (s.kind === 'rect' || s.kind === 'polygon') shapeOutline(s).forEach(consider);
      let o = [];
      try { o = shapeOutline(s); } catch { o = []; }
      if (o.length < 2) continue;
      const open = (s.kind === 'poly' || s.kind === 'spline') && s.open;
      const circle = s.kind === 'circle' ? { c: [N(s.cx), N(s.cy)], r: N(s.d) / 2 } : null;
      outlines.push({ o, open, circle });
    }
    this.pts.forEach(consider);
    // the part's own geometry in this plane (SketchUp inference): corners, line midpoints, circle centres
    const md = this.app.vp.meshData, frB = this.vp.frame;
    const bodyLines = [], bodyArcs = [];
    if (md && frB) {
      const rel = (p) => [p[0] - frB.o[0], p[1] - frB.o[1], p[2] - frB.o[2]];
      const dn = (p) => { const r = rel(p); return r[0] * frB.n[0] + r[1] * frB.n[1] + r[2] * frB.n[2]; };
      const uvOf = (p) => { const r = rel(p); return [r[0] * frB.x[0] + r[1] * frB.x[1] + r[2] * frB.x[2], r[0] * frB.y[0] + r[1] * frB.y[1] + r[2] * frB.y[2]]; };
      const on = (p) => p && Math.abs(dn(p)) < 1e-4;
      md.edgeInfo.forEach((e, i) => {
        if (!on(e.m) || !on(e.a) || !on(e.b)) return;
        consider(uvOf(e.a)); consider(uvOf(e.b));
        if (e.type === 'LINE') consider(uvOf(e.m));
        if (e.c && on(e.c)) consider(uvOf(e.c));
        const sg = this.app.vp._edgeSegs?.get(i);
        const segs = [];
        if (sg) for (let k = 0; k + 5 < sg.length; k += 6) segs.push([uvOf([sg[k], sg[k + 1], sg[k + 2]]), uvOf([sg[k + 3], sg[k + 4], sg[k + 5]])]);
        bodyLines.push(...segs);
        // round edges: remember the true circle so a point on them lands exactly on it
        if (e.c && on(e.c) && e.type !== 'LINE' && segs.length) { const c = uvOf(e.c), a2 = uvOf(e.a), r = Math.hypot(a2[0] - c[0], a2[1] - c[1]); if (r > 1e-9 && segs.every(([p1]) => Math.abs(Math.hypot(p1[0] - c[0], p1[1] - c[1]) - r) < 1e-3 * r + 1e-6)) bodyArcs.push({ c, r, segs }); }
      });
    }
    // guides from the tape measure: guide points, guide crossings and guides piercing the plane snap here;
    // then the nearest point on a guide line lying in the plane
    const G = this.app.doc.annotations?.guides || [], fr = this.vp.frame;
    const gl = [];
    if (fr && G.length) {
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const rel = (p) => [p[0] - fr.o[0], p[1] - fr.o[1], p[2] - fr.o[2]];
      const uvOf = (p) => { const r = rel(p); return [dot(r, fr.x), dot(r, fr.y)]; };
      const tolN = 1e-4;
      for (const q of G) {
        if (q.kind === 'point') { if (Math.abs(dot(rel(q.p), fr.n)) < tolN) consider(uvOf(q.p)); continue; }
        const dn = dot(q.d, fr.n), off = dot(rel(q.p), fr.n);
        // a guide parallel to the plane counts wherever it is: in front of / behind the plane it is projected
        // onto it, so crossings made from any corner of the part are usable on every face and plane
        if (Math.abs(dn) < 1e-6) { const d2 = [dot(q.d, fr.x), dot(q.d, fr.y)], l = Math.hypot(d2[0], d2[1]); if (l > 1e-9) gl.push({ p: uvOf(q.p), d: [d2[0] / l, d2[1] / l] }); }
        else { const t = -off / dn; consider(uvOf(q.p.map((v, k) => v + q.d[k] * t))); }
      }
      const meet = (a, b) => { const den = a.d[0] * b.d[1] - a.d[1] * b.d[0]; if (Math.abs(den) < 1e-9) return null; const t = ((b.p[0] - a.p[0]) * b.d[1] - (b.p[1] - a.p[1]) * b.d[0]) / den; return [a.p[0] + a.d[0] * t, a.p[1] + a.d[1] * t]; };
      for (let i = 0; i < gl.length; i++) {
        for (let j = i + 1; j < gl.length; j++) { const q = meet(gl[i], gl[j]); if (q) consider(q); }
        for (const ax of [{ p: [0, 0], d: [1, 0] }, { p: [0, 0], d: [0, 1] }]) { const q = meet(gl[i], ax); if (q) consider(q); }
      }
    }
    this._bodyLines = bodyLines;
    if (best) { this.snapKind = 'point'; return best; }
    // drawn shapes' own lines (each segment; circles exactly)
    const shapeSegs = [], lineSegs = [];
    for (const { o, open, circle } of outlines) for (let i = 0; i < o.length - (open ? 1 : 0); i++) { const sg = [o[i], o[(i + 1) % o.length]]; shapeSegs.push(sg); if (!circle) lineSegs.push(sg); }
    // SketchUp axis inference: in line with the previous point (horizontal / vertical in the sketch)
    const L = (this.tool === 'poly' || this.tool === 'path' || this.tool === 'arc') && this.pts.length ? this.pts[this.pts.length - 1] : null;
    const ax = L ? (Math.abs(uv[1] - L[1]) < tol ? 1 : Math.abs(uv[0] - L[0]) < tol ? 0 : null) : null;
    if (ax != null) {
      // where that line meets an edge of the part or a guide near the cursor, else grid along it
      let q0 = null, qd = etol;
      const segs = [...bodyLines, ...shapeSegs, ...gl.map((G) => [[G.p[0] - G.d[0] * 1e5, G.p[1] - G.d[1] * 1e5], [G.p[0] + G.d[0] * 1e5, G.p[1] + G.d[1] * 1e5]])];
      for (const [a, b] of segs) {
        const dx = b[0] - a[0], dy = b[1] - a[1];
        if (ax === 1 ? Math.abs(dy) < 1e-12 : Math.abs(dx) < 1e-12) continue;
        const t = ax === 1 ? (L[1] - a[1]) / dy : (L[0] - a[0]) / dx;
        if (t < -1e-9 || t > 1 + 1e-9) continue;
        const q = ax === 1 ? [a[0] + dx * t, L[1]] : [L[0], a[1] + dy * t];
        const d = Math.hypot(q[0] - uv[0], q[1] - uv[1]); if (d < qd) { qd = d; q0 = q; }
      }
      if (q0) { this.snapKind = 'edge'; return q0; }
      this.snapKind = 'grid';
      return ax === 1 ? [Math.round(uv[0] / g) * g, L[1]] : [L[0], Math.round(uv[1] / g) * g];
    }
    // on an edge of the part or a drawn line / circle (nearest point on it)
    {
      let q0 = null, qd = etol;
      for (const { circle } of outlines) {
        if (!circle || !(circle.r > 0)) continue;
        const dx = uv[0] - circle.c[0], dy = uv[1] - circle.c[1], l = Math.hypot(dx, dy);
        if (l < 1e-12) continue;
        const d = Math.abs(l - circle.r); if (d < qd) { qd = d; q0 = [circle.c[0] + dx / l * circle.r, circle.c[1] + dy / l * circle.r]; }
      }
      const segNear = (a, b) => {
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; if (L2 < 1e-18) return null;
        const t = Math.max(0, Math.min(1, ((uv[0] - a[0]) * dx + (uv[1] - a[1]) * dy) / L2));
        const q = [a[0] + dx * t, a[1] + dy * t];
        return { q, d: Math.hypot(q[0] - uv[0], q[1] - uv[1]) };
      };
      // the part's round edges: near one of its facets → exactly onto the circle
      const arcSegs = new Set();
      for (const A of bodyArcs) {
        let near = Infinity;
        for (const sg of A.segs) { arcSegs.add(sg); const h = segNear(sg[0], sg[1]); if (h && h.d < near) near = h.d; }
        if (near >= qd) continue;
        const dx = uv[0] - A.c[0], dy = uv[1] - A.c[1], l = Math.hypot(dx, dy); if (l < 1e-12) continue;
        qd = near; q0 = [A.c[0] + dx / l * A.r, A.c[1] + dy / l * A.r];
      }
      for (const [a, b] of [...bodyLines.filter((sg) => !arcSegs.has(sg)), ...lineSegs]) {
        const h = segNear(a, b);
        if (h && h.d < qd) { qd = h.d; q0 = h.q; }
      }
      if (q0) { this.snapKind = 'edge'; return q0; }
    }
    for (const L of gl) {
      const t = (uv[0] - L.p[0]) * L.d[0] + (uv[1] - L.p[1]) * L.d[1];
      let q = [L.p[0] + L.d[0] * t, L.p[1] + L.d[1] * t];
      if (Math.hypot(q[0] - uv[0], q[1] - uv[1]) >= tol) continue;
      // along an axis-aligned guide keep grid steps in the free direction
      if (Math.abs(L.d[0]) > 0.999999) q = [Math.round(q[0] / g) * g, q[1]];
      else if (Math.abs(L.d[1]) > 0.999999) q = [q[0], Math.round(q[1] / g) * g];
      this.snapKind = 'guide';
      return q;
    }
    this.snapKind = 'grid';
    return [Math.round(uv[0] / g) * g, Math.round(uv[1] / g) * g];
  }

  onMove(ev) {
    const uv = this.snap(this.vp.planePoint(ev), ev);
    this.cursor = uv;
    this.vp.setCursor(this.tool === 'select' ? null : uv);
    this._preview();
    if (uv) this.app.setCoords(uv, this._measure());
  }

  _measure() {
    const p = this.pts, c = this.cursor;
    if (!p.length || !c) return '';
    const d = Math.hypot(c[0] - p[p.length - 1][0], c[1] - p[p.length - 1][1]);
    switch (this.tool) {
      case 'rect2': return `${Math.abs(c[0] - p[0][0]).toFixed(2)} × ${Math.abs(c[1] - p[0][1]).toFixed(2)} mm`;
      case 'rectc': return `${(2 * Math.abs(c[0] - p[0][0])).toFixed(2)} × ${(2 * Math.abs(c[1] - p[0][1])).toFixed(2)} mm`;
      case 'circle': return `Ø ${(2 * d).toFixed(2)} mm`;
      case 'arc': if (p.length === 2) { const L = Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]); return `chord ${L.toFixed(2)} mm · bulge ${(Math.abs(bulge3(p[0], p[1], c)) * L / 2).toFixed(2)} mm`; } return `${d.toFixed(2)} mm`;
      case 'polygon': return `Ø ${(2 * d).toFixed(2)} mm`;
      default: return `${d.toFixed(2)} mm`;
    }
  }

  // a circle / polygon radius: to whole grid steps when the cursor is only on the grid (so a
  // circle drawn on a 0.5 mm grid is 10 mm, not 10.51 from a grid corner off the axis); exact
  // when it snapped to a point or an edge
  _radius(p0, c) {
    const r = Math.hypot(c[0] - p0[0], c[1] - p0[1]);
    if (this.snapKind !== 'grid') return r;
    const g = this.snapStep();
    return Math.max(g, Math.round(r / g) * g);
  }
  _draft() {
    const p = this.pts, c = this.cursor;
    if (!c || !p.length) return null;
    const p0 = p[0];
    switch (this.tool) {
      case 'rect2': {
        const w = Math.abs(c[0] - p0[0]), h = Math.abs(c[1] - p0[1]);
        return { kind: 'rect', cx: (c[0] + p0[0]) / 2, cy: (c[1] + p0[1]) / 2, w, h, r: 0 };
      }
      case 'rectc': return { kind: 'rect', cx: p0[0], cy: p0[1], w: 2 * Math.abs(c[0] - p0[0]), h: 2 * Math.abs(c[1] - p0[1]), r: 0 };
      case 'circle': return { kind: 'circle', cx: p0[0], cy: p0[1], d: 2 * this._radius(p0, c) };
      case 'polygon': {
        const r = this._radius(p0, c);
        return { kind: 'polygon', cx: p0[0], cy: p0[1], d: 2 * r, sides: this.app.prefs.polygonSides || 6, angle: Math.atan2(c[1] - p0[1], c[0] - p0[0]) / D2R };
      }
      case 'slot': {
        const p1 = p.length > 1 ? p[1] : c;
        const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
        let w = this.app.prefs.slotWidth || 6;
        if (p.length > 1) {
          // width from distance of cursor to the centre line
          const dx = p1[0] - p0[0], dy = p1[1] - p0[1], len = Math.hypot(dx, dy) || 1;
          w = Math.max(0.1, 2 * Math.abs(((c[0] - p0[0]) * dy - (c[1] - p0[1]) * dx) / len));
        }
        return { kind: 'slot', cx: (p0[0] + p1[0]) / 2, cy: (p0[1] + p1[1]) / 2, len: L + w, w, angle: Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) / D2R };
      }
    }
    return null;
  }

  // incoming direction at the last drawn point (for tangent arcs)
  _lastTangent() {
    const p = this.pts, n = p.length;
    if (n < 2) return null;
    const a = p[n - 2], b = p[n - 1], bu = this.bulges[n - 2] || 0;
    const d = [b[0] - a[0], b[1] - a[1]];
    if (!bu) return d;
    // tangent at the end of an arc = chord direction rotated by half the sweep
    const h = 2 * Math.atan(bu);
    return [d[0] * Math.cos(h) - d[1] * Math.sin(h), d[0] * Math.sin(h) + d[1] * Math.cos(h)];
  }
  _segBulge(end) {
    if (!this.arcMode || !this.pts.length) return 0;
    return tangentBulge(this.pts[this.pts.length - 1], this._lastTangent(), end);
  }
  _preview() {
    if (this.tool === 'constrain') {
      this.vp.setCursorPoint?.(null);
      const k = this.vp.cam.unitsPerPixel * 5;
      const m = this.cpicks.map((g) => ({ pts: [[g.at[0] - k, g.at[1] - k], [g.at[0] + k, g.at[1] - k], [g.at[0] + k, g.at[1] + k], [g.at[0] - k, g.at[1] + k]], closed: true }));
      this.vp.setPreview(m.length ? m : null);
      return;
    }
    if (this.tool === 'arc') {
      const [a, b] = this.pts, c = this.cursor;
      if (!a || !c) { this.vp.setPreview(null); return; }
      this.vp.setPreview([{ pts: b ? [a, ...arcPoints(a, b, bulge3(a, b, c), 32)] : [a, c], closed: false }]);
      return;
    }
    if (this.tool === 'spline') {
      if (!this.pts.length) { this.vp.setPreview(null); return; }
      const pts = [...this.pts, ...(this.cursor ? [this.cursor] : [])];
      this.vp.setPreview([{ pts: pts.length > 1 ? splinePoints(pts, false, 12) : pts, closed: false }, { pts: pts, closed: false, faint: true }]);
      return;
    }
    if (this.tool === 'poly' || this.tool === 'path') {
      if (!this.pts.length) { this.vp.setPreview(null); return; }
      const out = [this.pts[0]];
      for (let i = 1; i < this.pts.length; i++) out.push(...arcPoints(this.pts[i - 1], this.pts[i], this.bulges[i - 1] || 0, 16));
      if (this.cursor) out.push(...arcPoints(this.pts[this.pts.length - 1], this.cursor, this._segBulge(this.cursor), 16));
      this.vp.setPreview([{ pts: out, closed: false }]);
      return;
    }
    const d = this._draft();
    this.vp.setPreview(d ? [{ pts: shapeOutline(d), closed: true }] : null);
  }

  _add(shape) {
    const s = { id: newId(), op: this.hole ? 'cut' : 'add', ...shape };
    for (const k of ['cx', 'cy', 'w', 'h', 'd', 'len', 'angle']) if (k in s) s[k] = Math.round(s[k] * 1000) / 1000;
    this.feature.shapes.push(s);
    this.pts = []; if (this.typed) { this.typed = ''; this._showTyped(); }
    this.vp.setPreview(null);
    this.app.sketchChanged({ select: this.tool === 'text' ? s.id : null });
    if (this.tool === 'text') { this.setTool('select'); this.select(s.id, true); }
  }

  onClick(ev, rawAt) {
    const raw = rawAt || this.vp.planePoint(ev);
    if (!raw) return;
    if (this.tool === 'select') { if (this._justDragged) return; this.select(this.hitTest(raw)); return; }
    const t = this.tool;
    if (t === 'constrain') { this._constrainClick(raw); return; }
    if (t === 'offset') { this._offsetClick(raw); return; }
    if (t === 'trim') { this._trimClick(raw); return; }
    if (t === 'extend') { this._extendClick(raw); return; }
    if (t === 'project') { this._projectClick(ev); return; }
    if (t === 'corner') { this._cornerClick(raw); return; }
    const uv = this.snap(raw, ev);
    if (t === 'spline') {
      if (this.pts.length >= 3) { const f0 = this.pts[0]; if (Math.hypot(uv[0] - f0[0], uv[1] - f0[1]) < this.vp.cam.unitsPerPixel * 8) { this.finishSpline(true); return; } }
      const last = this.pts[this.pts.length - 1];
      if (!last || last[0] !== uv[0] || last[1] !== uv[1]) this.pts.push(uv);
      this._preview();
      return;
    }
    if (t === 'poly' || t === 'path') {
      if (t === 'poly' && this.pts.length >= 3) {
        const f = this.pts[0];
        if (Math.hypot(uv[0] - f[0], uv[1] - f[1]) < this.vp.cam.unitsPerPixel * 8) { if (this.arcMode) this.bulges[this.pts.length - 1] = this._segBulge(f); this.closePoly(); return; }
      }
      const last = this.pts[this.pts.length - 1];
      if (!last || last[0] !== uv[0] || last[1] !== uv[1]) {
        if (last && this.arcMode) { const b = this._segBulge(uv); if (b) this.bulges[this.pts.length - 1] = +b.toFixed(6); }
        this.pts.push(uv);
        if (t === 'poly' && this.pts.length >= 2 && (this.snapKind === 'edge' || this.snapKind === 'point') && this._onGeom(uv)) { this.endChain(); return; }
      }
      this._preview();
      return;
    }
    if (t === 'arc') {
      const last = this.pts[this.pts.length - 1];
      if (last && last[0] === uv[0] && last[1] === uv[1]) return;
      this.pts.push(uv);
      if (this.pts.length === 3) {
        const [a, b, c] = this.pts, bu = bulge3(a, b, c);
        if (Math.abs(bu) < 1e-4) { this.pts.pop(); this.app.toast('Pull the bulge away from the line'); return; }
        this._add({ kind: 'poly', open: true, op: 'add', points: [a, b].map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]), bulges: { 0: +bu.toFixed(6) } });
      } else this._preview();
      return;
    }
    if (t === 'text') { this._add({ kind: 'text', cx: uv[0], cy: uv[1], text: 'Text', size: 10, angle: 0 }); return; }
    this.pts.push(uv);
    const need = t === 'slot' ? 3 : 2;
    if (this.pts.length >= need) {
      this.cursor = uv;
      const d = this._draft();
      const tiny = (d.kind === 'rect' && (d.w < 0.01 || d.h < 0.01)) || ((d.kind === 'circle' || d.kind === 'polygon') && d.d < 0.01) || (d.kind === 'slot' && d.len - d.w < 0.01);
      if (tiny) { this.pts.pop(); this.app.toast('Too small — click further away'); return; }
      this._add(d);
    } else this._preview();
  }

  onDblClick() { if (this.tool === 'poly') this.closePoly(); else if (this.tool === 'path') this.finishPath(); else if (this.tool === 'spline') this.finishSpline(false); }

  finishSpline(closed) {
    const pts = this.pts.filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
    if (pts.length < (closed ? 3 : 2)) { this.app.toast(closed ? 'A closed spline needs at least 3 points' : 'A spline needs at least 2 points'); return; }
    this._add({ kind: 'spline', ...(closed ? {} : { open: true }), points: pts.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]) });
  }
  _shapeAt(uv) { return this.hitTest(uv); }
  _offsetClick(uv) {
    const id = this.hitTest(uv);
    const s = id && this.feature.shapes.find((x) => x.id === id);
    if (!s) { this.app.toast('Click a shape to offset'); return; }
    if (s.kind === 'text') { this.app.toast('Text cannot be offset'); return; }
    this._add({ kind: 'offset', src: s.id, dist: N(this.offsetDist, 2), op: s.op === 'cut' ? 'cut' : 'add' });
  }
  _replaceShape(s, repl, note) {
    const f = this.feature;
    const i = f.shapes.indexOf(s);
    const fresh = repl.map((x, k) => ({ ...x, id: k === 0 ? s.id : newId() }));
    f.shapes.splice(i, 1, ...fresh);
    // constraints on the changed shape no longer describe it
    const before = (f.constraints || []).length;
    if (f.constraints) f.constraints = f.constraints.filter((c) => !JSON.stringify(c).includes(`"s":"${s.id}"`));
    if (!fresh.length) f.shapes = f.shapes.filter((x) => !(x.kind === 'offset' && x.src === s.id));
    if ((f.constraints || []).length < before) this.app.toast(`${note} — ${before - f.constraints.length} constraint(s) on it were removed`);
    this.selected = fresh[0]?.id || null;
    this.solve();
    this.app.sketchChanged();
  }
  _trimClick(uv) {
    const id = this.hitTest(uv);
    const s = id && this.feature.shapes.find((x) => x.id === id);
    if (!s) { this.app.toast('Click the piece of a curve to remove'); return; }
    if (s.kind === 'proj' || s.kind === 'offset' || s.kind === 'faceoff') { this.app.toast('Projected and offset curves follow their source and cannot be trimmed'); return; }
    if (s.pattern && s.pattern.type && s.pattern.type !== 'none') { this.app.toast('Remove the pattern from this shape before trimming it'); return; }
    const others = this.geomShapes().filter((x) => x.id !== s.id && x.kind !== 'text' && x.kind !== 'offset' && x.kind !== 'faceoff');
    const r = trimShape(s, uv, others, N);
    if (r.error) { this.app.toast(r.error, 'warn'); return; }
    this._replaceShape(s, r.shapes, 'Trimmed');
  }
  _extendClick(uv) {
    const id = this.hitTest(uv);
    const s = id && this.feature.shapes.find((x) => x.id === id);
    if (!s) { this.app.toast('Click near the end of an open path'); return; }
    const others = this.geomShapes().filter((x) => x.id !== s.id && x.kind !== 'text' && x.kind !== 'offset' && x.kind !== 'faceoff');
    const r = extendPath(s, uv, others, N);
    if (r.error) { this.app.toast(r.error, 'warn'); return; }
    Object.assign(s, r.shape);
    this.solve();
    this.app.sketchChanged();
  }
  _projectClick(ev) {
    const p = this.vp.pick(ev, { faces: true, edges: true });
    if (!p) { this.app.toast('Click an edge (or a face, for all its edges) of the body'); return; }
    const md = this.vp.meshData;
    let idx = [];
    if (p.kind === 'edge') idx = [p.index];
    else if (p.kind === 'face') {
      // every edge whose two ends lie on that face's plane loop: use the edges bounding the face
      idx = this.app.faceEdges(p.index);
    }
    const have = new Set(this.feature.shapes.filter((x) => x.kind === 'proj').map((x) => JSON.stringify(x.ref.p)));
    let n = 0;
    for (const i of idx) {
      const ref = this.app.edgeRef(i);
      if (have.has(JSON.stringify(ref.p))) continue;
      this.feature.shapes.push({ id: newId(), kind: 'proj', op: 'add', ref });
      n++;
    }
    if (!n) { this.app.toast('Already projected'); return; }
    this.app.sketchChanged();
    this.app.toast(`Projected ${n} edge${n > 1 ? 's' : ''}`);
  }

  _cornerClick(uv) {
    const g = this.pickGeom(uv);
    if (!g || g.kind !== 'point' || g.ref.p === 'c') { this.app.toast('Click a corner of a polyline'); return; }
    const s = this.feature.shapes.find((x) => x.id === g.ref.s);
    const n = s.points.length;
    if (s.open && (g.ref.p === 0 || g.ref.p === n - 1)) { this.app.toast('The ends of an open path have no corner to round'); return; }
    s.radii = s.radii || {};
    if (s.radii[g.ref.p]) delete s.radii[g.ref.p]; else s.radii[g.ref.p] = N(this.cornerR, 2);
    if (!Object.keys(s.radii).length) delete s.radii;
    this.select(s.id);
    this.app.sketchChanged();
  }
  toggleArc() {
    this.arcMode = !this.arcMode;
    this.app.toast(this.arcMode ? 'Arc: the next segments are tangent arcs (A for lines)' : 'Line segments');
    this._preview();
    this.app.renderRibbon();
  }
  finishPath() {
    const pts = this.pts;
    if (pts.length < 2) { this.app.toast('A path needs at least 2 points'); return; }
    const bul = {}; for (const [k, v] of Object.entries(this.bulges)) if (+k < pts.length - 1 && v) bul[k] = v;
    this._add({ kind: 'poly', open: true, op: 'add', points: pts.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]), ...(Object.keys(bul).length ? { bulges: bul } : {}) });
    this.bulges = {};
  }

  // ---- drag to move (select tool)
  onDown(ev) {
    if (this.tool !== 'select' || ev.button !== 0) return;
    const raw = this.vp.planePoint(ev); if (!raw) return;
    const snap = JSON.parse(JSON.stringify(this.feature.shapes));
    // a polyline vertex (or, in a constrained sketch, a centre) is dragged on its own
    const g = this.pickGeom(raw);
    const gs = g && this.feature.shapes.find((x) => x.id === g.ref.s);
    if (g && g.kind === 'point' && gs && gs.kind !== 'proj' && gs.kind !== 'offset' && gs.kind !== 'faceoff' && (g.ref.p !== 'c' || (this.feature.constraints || []).length)) {
      this._drag = { vertex: g.ref, id: g.ref.s, start: raw, snap, moved: false, x: ev.clientX, y: ev.clientY };
      return;
    }
    const id = this.hitTest(raw);
    if (!id) return;
    const s = this.feature.shapes.find((x) => x.id === id);
    this._drag = { id, start: raw, orig: JSON.parse(JSON.stringify(s)), snap, moved: false, x: ev.clientX, y: ev.clientY };
  }
  _vertexDrag(g, ev) {
    const f = this.feature;
    const raw = this.vp.planePoint(ev); if (!raw) return;
    let to = raw;
    if (this.snapOn && !ev.altKey) { const st = this.snapStep(); to = raw.map((x) => Math.round(x / st) * st); }
    const sh0 = g.snap.find((x) => x.id === g.vertex.s);
    const ptRaw = g.vertex.p === 'c' ? [sh0.cx, sh0.cy] : sh0.points[g.vertex.p];
    if (isExpr(ptRaw[0]) || isExpr(ptRaw[1])) { this._drag = null; this.app.toast('This point is set by a parameter expression', 'warn'); return; }
    f.shapes = JSON.parse(JSON.stringify(g.snap));
    const r3 = (v) => Math.round(v * 1000) / 1000;
    if ((f.constraints || []).length) {
      const r = this.solve({ drag: { ...g.vertex, to } });
      if (!r.ok) { f.shapes = JSON.parse(JSON.stringify(g.lastGood || g.snap)); return; }
      g.lastGood = JSON.parse(JSON.stringify(f.shapes));
    } else {
      const sh = f.shapes.find((x) => x.id === g.vertex.s);
      sh.points[g.vertex.p] = [r3(to[0]), r3(to[1])];
    }
    const sh = f.shapes.find((x) => x.id === g.vertex.s);
    this.vp.setPreview(f.shapes.filter((x) => x.kind === 'poly' || x.kind === 'spline' || x.id === sh.id).map((x) => ({ pts: shapeOutline(x), closed: !((x.kind === 'poly' || x.kind === 'spline') && x.open) })));
    this.app.setCoords(to, `${to[0].toFixed(2)}, ${to[1].toFixed(2)} mm`);
    this.app.sessionChanged(true);
  }
  onDragMove(ev) {
    const g = this._drag; if (!g) return false;
    if (!g.moved && Math.hypot(ev.clientX - g.x, ev.clientY - g.y) < 4) return true;
    const s = this.feature.shapes.find((x) => x.id === g.id); if (!s) { this._drag = null; return false; }
    if (g.vertex) { g.moved = true; this._vertexDrag(g, ev); return true; }
    if (!g.moved) {
      if (this._locked(g.orig)) { this._drag = null; this.app.toast(g.orig.kind === 'offset' || g.orig.kind === 'faceoff' ? 'An offset follows its source — change its distance in the panel' : g.orig.kind === 'proj' ? 'Projected geometry follows the body' : 'This shape’s position is set by a parameter expression — edit it in the panel', 'warn'); return false; }
      g.moved = true;
      if (this.selected !== g.id) this.select(g.id);
    }
    const raw = this.vp.planePoint(ev); if (!raw) return true;
    let d = [raw[0] - g.start[0], raw[1] - g.start[1]];
    if (this.snapOn && !ev.altKey) { const st = this.snapStep(); d = d.map((x) => Math.round(x / st) * st); }
    this._applyOffset(s, g.orig, d);
    if ((this.feature.constraints || []).length) {
      const r = this.solve({ drag: s.kind === 'poly' || s.kind === 'spline' ? { s: s.id, p: 0, to: s.points[0].map(N) } : { s: s.id, p: 'c', to: [N(s.cx), N(s.cy)] } });
      if (!r.ok) { this.feature.shapes = JSON.parse(JSON.stringify(g.snap)); this._drag = null; this.app.toast('The constraints do not allow that move', 'warn'); this.app.sketchChanged(); return true; }
    }
    this.vp.setPreview([{ pts: shapeOutline(s), closed: !((s.kind === 'poly' || s.kind === 'spline') && s.open) }]);
    this.app.setCoords(raw, `move ${d[0].toFixed(2)}, ${d[1].toFixed(2)} mm`);
    this.app.sessionChanged(true);
    return true;
  }
  onUp() {
    const g = this._drag; this._drag = null;
    if (!g || !g.moved) return false;
    this._justDragged = true; setTimeout(() => (this._justDragged = false), 0);
    this.vp.setPreview(null);
    this.app.sketchChanged();
    return true;
  }
  _locked(s) { if (s.kind === 'offset' || s.kind === 'proj' || s.kind === 'faceoff') return true; return s.kind === 'poly' || s.kind === 'spline' ? (s.points || []).some((p) => isExpr(p[0]) || isExpr(p[1])) : isExpr(s.cx) || isExpr(s.cy); }
  _applyOffset(s, orig, d) {
    const r = (v) => Math.round(v * 1000) / 1000;
    if (s.kind === 'poly' || s.kind === 'spline') s.points = orig.points.map((p) => [r(N(p[0]) + d[0]), r(N(p[1]) + d[1])]);
    else { s.cx = r(N(orig.cx) + d[0]); s.cy = r(N(orig.cy) + d[1]); }
  }
  nudge(dx, dy) {
    const s = this.feature.shapes.find((x) => x.id === this.selected); if (!s) return false;
    if (this._locked(s)) { this.app.toast('Position is set by a parameter expression', 'warn'); return true; }
    this._applyOffset(s, JSON.parse(JSON.stringify(s)), [dx, dy]);
    this.app.sketchChanged();
    return true;
  }
  duplicate() {
    const s = this.feature.shapes.find((x) => x.id === this.selected);
    if (!s) { this.app.toast('Select a shape to duplicate'); return; }
    const c = JSON.parse(JSON.stringify(s));
    c.id = newId();
    const off = Math.max(5, (this.gridStep || 1) * 5);
    if (!this._locked(c)) this._applyOffset(c, JSON.parse(JSON.stringify(c)), [off, -off]);
    this.feature.shapes.push(c);
    this.app.sketchChanged({ select: c.id });
    this.app.toast('Duplicated — drag or use the arrow keys to place it');
  }

  // SketchUp: lines are kept as you draw them — a chain that was not closed is saved as an open path
  // (it still splits the face / area it crosses) when you stop: Esc, Enter, another tool, P, finishing
  endChain() {
    if (this.tool !== 'poly' || this.pts.length < 2) return false;
    const pts = this.pts.filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
    if (pts.length < 2) { this.pts = []; this.bulges = {}; this.vp.setPreview(null); return false; }
    const bul = {}; for (const [k, v] of Object.entries(this.bulges)) if (+k < pts.length - 1 && v) bul[k] = v;
    this._add({ kind: 'poly', open: true, points: pts.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]), ...(Object.keys(bul).length ? { bulges: bul } : {}) });
    this.bulges = {};
    return true;
  }
  // does a point lie on an edge of the part in this plane or on another drawn shape? (a line ending there
  // joins it, like SketchUp, so the chain ends and the area it closes can be pulled)
  _onGeom(uv) {
    const near = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; if (L2 < 1e-18) return Math.hypot(uv[0] - a[0], uv[1] - a[1]) < 1e-3; const t = Math.max(0, Math.min(1, ((uv[0] - a[0]) * dx + (uv[1] - a[1]) * dy) / L2)); return Math.hypot(a[0] + dx * t - uv[0], a[1] + dy * t - uv[1]) < 1e-3; };
    for (const [a, b] of this._bodyLines || []) if (near(a, b)) return true;
    for (const sh of this.geomShapes()) {
      if (sh.construction) continue;
      const o = shapeOutline(sh); if (o.length < 2) continue;
      const open = (sh.kind === 'poly' || sh.kind === 'spline') && sh.open;
      for (let i = 0; i < o.length - (open ? 1 : 0); i++) if (near(o[i], o[(i + 1) % o.length])) return true;
    }
    return false;
  }
  closePoly() {
    const pts = this.pts.filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
    if (pts.length < 3) { this.app.toast('A polyline needs at least 3 points'); return; }
    const bul = {}; for (const [k, v] of Object.entries(this.bulges)) if (+k < pts.length && v) bul[k] = v;
    this._add({ kind: 'poly', points: pts.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]), ...(Object.keys(bul).length ? { bulges: bul } : {}) });
    this.bulges = {};
  }

  // Esc: cancel current tool input; returns true if something was cancelled
  cancel() {
    if (this.typed) { this.typed = ''; this._showTyped(); }
    if (this.cpicks.length) { this.cpicks = []; this.vp.setPreview(null); return true; }
    if (this.endChain()) return true;
    if (this.pts.length) { this.pts = []; this.bulges = {}; this.vp.setPreview(null); return true; }
    if (this.tool !== 'select') { this.setTool('select'); return true; }
    if (this.selected) { this.select(null); return true; }
    return false;
  }

  // SketchUp-style measurements: after the first click, type a size and press Enter
  _typedKind() {
    if (!this.pts.length) return null;
    return { rect2: 'Size (w,h)', rectc: 'Size (w,h)', circle: 'Radius', polygon: 'Radius', poly: 'Length', path: 'Length' }[this.tool] || null;
  }
  _showTyped() {
    const A = this.app, lab = this._typedKind();
    if (!this.typed || !lab) { if (this._vcbOn) { A.hideVCB?.(); this._vcbOn = false; } return; }
    A.showVCB?.(); if (A._vcb) { A._vcb.label.textContent = lab; A._vcb.input.value = this.typed; } this._vcbOn = true;
    A.setHint?.(`${lab}: ${this.typed} — Enter to apply, Esc to clear`);
  }
  applyTyped() {
    const nums = this.typed.split(/[,;]/).map((x) => x.trim()).filter(Boolean).map(Number);
    this.typed = ''; this._showTyped();
    if (!nums.length || nums.some((x) => !Number.isFinite(x)) || nums.some((x) => x <= 0 && this.tool !== 'poly' && this.tool !== 'path')) { this.app.toast('Type a size such as 60,40 (rectangle), 5 (radius) or 25 (line length)', 'warn'); return true; }
    const t = this.tool, p0 = this.pts[0], last = this.pts[this.pts.length - 1], c = this.cursor || [last[0] + 1, last[1] + 1];
    const sg = (v) => (v < 0 ? -1 : 1);
    const dirFrom = (o) => { const dx = c[0] - o[0], dy = c[1] - o[1], L = Math.hypot(dx, dy); return L > 1e-9 ? [dx / L, dy / L] : [1, 0]; };
    let end;
    if (t === 'rect2' || t === 'rectc') { const w = nums[0], h = nums[1] ?? nums[0], k = t === 'rectc' ? 0.5 : 1; end = [p0[0] + sg(c[0] - p0[0]) * w * k, p0[1] + sg(c[1] - p0[1]) * h * k]; }
    else if (t === 'circle' || t === 'polygon') { const d = dirFrom(p0); end = [p0[0] + d[0] * nums[0], p0[1] + d[1] * nums[0]]; }
    else if (t === 'poly' || t === 'path') { const d = dirFrom(last); end = [last[0] + d[0] * nums[0], last[1] + d[1] * nums[0]]; end = end.map((v) => Math.round(v * 1000) / 1000); this.pts.push(end); this.cursor = end; this._preview(); return true; }
    else return false;
    this.pts.push(end); this.cursor = end;
    this._add(this._draft());
    return true;
  }

  onKey(e) {
    if (this._typedKind()) {
      if (/^[0-9.,;\-]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) { this.typed = (this.typed || '') + e.key; this._showTyped(); return true; }
      if (this.typed && e.key === 'Backspace') { this.typed = this.typed.slice(0, -1); this._showTyped(); return true; }
      if (this.typed && e.key === 'Escape') { this.typed = ''; this._showTyped(); return true; }
      if (this.typed && e.key === 'Enter') return this.applyTyped();
    } else if (this.typed) { this.typed = ''; this._showTyped(); }
    if (e.key === 'Enter' && this.tool === 'poly' && this.pts.length >= 2) { this.endChain(); return true; }
    if (e.key === 'Enter' && this.tool === 'path' && this.pts.length >= 2) { this.finishPath(); return true; }
    if (e.key === 'Enter' && this.tool === 'spline' && this.pts.length >= 2) { this.finishSpline(false); return true; }
    if ((e.key === 'a' || e.key === 'A') && (this.tool === 'poly' || this.tool === 'path')) { this.toggleArc(); return true; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected && this.tool === 'select') { this.deleteSelected(); return true; }
    if (e.key === 'Backspace' && (this.tool === 'poly' || this.tool === 'path' || this.tool === 'spline') && this.pts.length) { this.pts.pop(); delete this.bulges[this.pts.length - 1]; this._preview(); return true; }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (arrows[e.key] && this.selected && this.tool === 'select') {
      const st = (this.gridStep || 1) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
      return this.nudge(arrows[e.key][0] * st, arrows[e.key][1] * st);
    }
    return false;
  }

  deleteSelected() {
    const f = this.feature;
    const gone = this.selected;
    f.shapes = f.shapes.filter((s) => s.id !== gone && !(s.kind === 'offset' && s.src === gone));
    // drop constraints that referred to the deleted shape
    const refs = (c) => JSON.stringify(c).includes(`"s":"${gone}"`);
    if (f.constraints) f.constraints = f.constraints.filter((c) => !refs(c));
    this.selected = null;
    this.solve();
    this.app.sketchChanged();
  }

  select(id, focus = false) {
    this.selected = id || null;
    this.app.sketchSelectionChanged(focus);
  }

  // nearest shape outline to a local point, within 10 px
  hitTest(uv) {
    const lines = this.app.sketchLocalLines();
    const tol = this.vp.cam.unitsPerPixel * 10;
    let best = null, bd = tol;
    for (const { id, segs } of lines) {
      for (let i = 0; i < segs.length; i += 4) {
        const d = segDist(uv, segs[i], segs[i + 1], segs[i + 2], segs[i + 3]);
        if (d < bd) { bd = d; best = id; }
      }
    }
    if (best) return best;
    // inside a text block / small shape: fall back to approximate outline containment
    for (const s of [...(this.feature.shapes || [])].reverse()) if (pointInPoly(uv, shapeOutline(s))) return s.id;
    return null;
  }
}

function segDist(p, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((p[0] - ax) * dx + (p[1] - ay) * dy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (ax + t * dx), p[1] - (ay + t * dy));
}
function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
