// 2D sketch constraint solver (pure JS; used by the geometry core and the sketch editor).
//
// Unknowns are the free numbers of the sketch: polyline vertices, shape centres and sizes.
// A value written as an expression (e.g. "W/2") is driven by a parameter and stays fixed.
// Constraints become residual equations; Levenberg–Marquardt with a small pull towards the
// current values solves them, which keeps under-constrained sketches from jumping around.
//
// References:
//   point   {s: shapeId, p: index | 'c'}      polyline vertex, or a shape's centre
//   edge    {s: shapeId, e: index}             polyline segment i → i+1
//   size    {s: shapeId}                       circle / polygon diameter
// Constraint types:
//   coincident {a, b}   horizontal {e} | {a, b}   vertical {e} | {a, b}
//   parallel {e1, e2}   perpendicular {e1, e2}    equal {e1, e2} | {s1, s2}
//   length {e, value}   distance {a, b, value}    hdistance / vdistance {a, b, value}
//   angle {e1, e2, value (deg)}   fix {a, x, y}   midpoint {a, e}   radius-like: diameter {s, value}

const SIZE_KEY = { circle: 'd', polygon: 'd' };

export const CONSTRAINT_INFO = {
  coincident: { label: 'Coincident', glyph: '●', needs: ['point', 'point'] },
  horizontal: { label: 'Horizontal', glyph: 'H', needs: ['edge'] },
  vertical: { label: 'Vertical', glyph: 'V', needs: ['edge'] },
  parallel: { label: 'Parallel', glyph: '∥', needs: ['edge', 'edge'] },
  perpendicular: { label: 'Perpendicular', glyph: '⊥', needs: ['edge', 'edge'] },
  equal: { label: 'Equal', glyph: '=', needs: ['edge', 'edge'] },
  midpoint: { label: 'Midpoint', glyph: '◇', needs: ['point', 'edge'] },
  fix: { label: 'Fix', glyph: '🔒', needs: ['point'] },
  length: { label: 'Length', glyph: '↔', needs: ['edge'] },
  distance: { label: 'Distance', glyph: '↔', needs: ['point', 'point'] },
  hdistance: { label: 'Horizontal distance', glyph: '↔', needs: ['point', 'point'] },
  vdistance: { label: 'Vertical distance', glyph: '↕', needs: ['point', 'point'] },
  angle: { label: 'Angle', glyph: '∠', needs: ['edge', 'edge'] },
  tangent: { label: 'Tangent', glyph: 'T', needs: ['edge|size', 'edge|size'] },
  concentric: { label: 'Concentric', glyph: '◎', needs: ['size', 'size'] },
  diameter: { label: 'Diameter', glyph: 'Ø', needs: ['size'] },
};

// ---- variable table
function buildVars(shapes, num) {
  const vars = []; // {get, set, v, fixed}
  const slot = new Map(); // key → index into vars, or a constant {c}
  let fixed = false; // projected geometry: constant, never moved by the solver
  const add = (key, raw, write) => {
    if (fixed || typeof raw === 'string') { slot.set(key, { c: num(raw, 0) }); return; }
    slot.set(key, vars.length);
    vars.push({ v: Number(raw) || 0, write });
  };
  for (const s of shapes) {
    fixed = !!s.fixed;
    if (s.kind === 'offset' || s.kind === 'proj' || s.kind === 'faceoff') continue;
    if (s.kind === 'poly' || s.kind === 'spline') {
      (s.points || []).forEach((pt, i) => {
        add(`${s.id}:${i}:x`, pt[0], (v) => { pt[0] = v; });
        add(`${s.id}:${i}:y`, pt[1], (v) => { pt[1] = v; });
      });
      // arc segments: their bulge is free too (so tangency can bend an arc)
      for (const k of Object.keys(s.bulges || {})) add(`${s.id}:b:${k}`, s.bulges[k], (v) => { s.bulges[k] = v; });
    } else {
      add(`${s.id}:c:x`, s.cx ?? 0, (v) => { s.cx = v; });
      add(`${s.id}:c:y`, s.cy ?? 0, (v) => { s.cy = v; });
      const k = SIZE_KEY[s.kind];
      if (k) add(`${s.id}:size`, s[k] ?? 10, (v) => { s[k] = v; });
    }
  }
  return { vars, slot };
}

function compile(shapes, constraints, num) {
  const byId = new Map(shapes.map((s) => [s.id, s]));
  const { vars, slot } = buildVars(shapes, num);
  const term = (key) => {
    const t = slot.get(key);
    if (t == null) return null;
    return typeof t === 'number' ? (x) => x[t] : () => t.c;
  };
  const pt = (r) => {
    if (!r || !byId.has(r.s)) return null;
    const X = term(`${r.s}:${r.p}:x`), Y = term(`${r.s}:${r.p}:y`);
    return X && Y ? (x) => [X(x), Y(x)] : null;
  };
  const edge = (r) => {
    const s = r && byId.get(r.s);
    if (!s || s.kind !== 'poly') return null;
    const n = (s.points || []).length;
    if (r.e < 0 || r.e >= n || (s.open && r.e >= n - 1)) return null;
    const a = pt({ s: r.s, p: r.e }), b = pt({ s: r.s, p: (r.e + 1) % n });
    return a && b ? (x) => { const A = a(x), B = b(x); return [A, B]; } : null;
  };
  // bulge of an edge (0 for a line) and its tangent directions at both ends
  const bulgeOf = (r) => term(`${r.s}:b:${r.e}`) || (() => 0);
  const rot = (d, t) => [d[0] * Math.cos(t) - d[1] * Math.sin(t), d[0] * Math.sin(t) + d[1] * Math.cos(t)];
  const tangents = (e, bu) => (x) => { const [A, B] = e(x); const d = dir([A, B]), h = 2 * Math.atan(bu(x)); return { A, B, t0: rot(d, -h), t1: rot(d, h) }; };
  const centre = (r) => pt({ s: r.s, p: 'c' });
  const size = (r) => (r && byId.has(r.s) ? term(`${r.s}:size`) : null);
  const len = ([A, B]) => Math.hypot(B[0] - A[0], B[1] - A[1]);
  const dir = ([A, B]) => { const l = len([A, B]) || 1e-12; return [(B[0] - A[0]) / l, (B[1] - A[1]) / l]; };

  const eqs = []; // {f(x) → residual, ci}
  const bad = [];
  constraints.forEach((c, ci) => {
    const push = (f) => eqs.push({ f, ci });
    const val = () => num(c.value, 0);
    try {
      switch (c.type) {
        case 'coincident': { const a = pt(c.a), b = pt(c.b); if (!a || !b) throw 0; push((x) => a(x)[0] - b(x)[0]); push((x) => a(x)[1] - b(x)[1]); break; }
        case 'horizontal': case 'vertical': {
          const k = c.type === 'horizontal' ? 1 : 0;
          if (c.e) { const e = edge(c.e); if (!e) throw 0; push((x) => { const [A, B] = e(x); return B[k] - A[k]; }); }
          else { const a = pt(c.a), b = pt(c.b); if (!a || !b) throw 0; push((x) => b(x)[k] - a(x)[k]); }
          break;
        }
        case 'parallel': case 'perpendicular': {
          const e1 = edge(c.e1), e2 = edge(c.e2); if (!e1 || !e2) throw 0;
          push((x) => { const d1 = dir(e1(x)), d2 = dir(e2(x)); return c.type === 'parallel' ? d1[0] * d2[1] - d1[1] * d2[0] : d1[0] * d2[0] + d1[1] * d2[1]; });
          break;
        }
        case 'equal': {
          if (c.e1) { const e1 = edge(c.e1), e2 = edge(c.e2); if (!e1 || !e2) throw 0; push((x) => len(e1(x)) - len(e2(x))); }
          else { const s1 = size(c.s1), s2 = size(c.s2); if (!s1 || !s2) throw 0; push((x) => s1(x) - s2(x)); }
          break;
        }
        case 'length': { const e = edge(c.e); if (!e) throw 0; push((x) => len(e(x)) - val()); break; }
        case 'distance': { const a = pt(c.a), b = pt(c.b); if (!a || !b) throw 0; push((x) => len([a(x), b(x)]) - val()); break; }
        case 'hdistance': { const a = pt(c.a), b = pt(c.b); if (!a || !b) throw 0; push((x) => Math.abs(b(x)[0] - a(x)[0]) - val()); break; }
        case 'vdistance': { const a = pt(c.a), b = pt(c.b); if (!a || !b) throw 0; push((x) => Math.abs(b(x)[1] - a(x)[1]) - val()); break; }
        case 'diameter': { const s = size(c.s); if (!s) throw 0; push((x) => s(x) - val()); break; }
        case 'angle': {
          const e1 = edge(c.e1), e2 = edge(c.e2); if (!e1 || !e2) throw 0;
          push((x) => {
            const d1 = dir(e1(x)), d2 = dir(e2(x));
            const a = Math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1]);
            const t = (val() * Math.PI) / 180;
            return Math.sin(Math.abs(a) - t);
          });
          break;
        }
        case 'concentric': {
          const a = centre(c.s1 || c.a), b = centre(c.s2 || c.b); if (!a || !b) throw 0;
          push((x) => a(x)[0] - b(x)[0]); push((x) => a(x)[1] - b(x)[1]);
          break;
        }
        case 'tangent': {
          // line/arc edge ↔ circle, circle ↔ circle, or two edges meeting at a vertex
          const E = [c.e1, c.e2].filter(Boolean), S = [c.s1, c.s2].filter(Boolean);
          if (E.length === 1 && S.length === 1) {
            const e = edge(E[0]), C = centre(S[0]), d = size(S[0]); if (!e || !C || !d) throw 0;
            push((x) => { const [A, B] = e(x), P = C(x), u = dir([A, B]); return Math.abs(u[0] * (P[1] - A[1]) - u[1] * (P[0] - A[0])) - d(x) / 2; });
          } else if (S.length === 2) {
            const C1 = centre(S[0]), C2 = centre(S[1]), d1 = size(S[0]), d2 = size(S[1]); if (!C1 || !C2 || !d1 || !d2) throw 0;
            push((x) => { const L = len([C1(x), C2(x)]); return c.inside ? L - Math.abs(d1(x) - d2(x)) / 2 : L - (d1(x) + d2(x)) / 2; });
          } else if (E.length === 2) {
            const e1 = edge(E[0]), e2 = edge(E[1]); if (!e1 || !e2) throw 0;
            const T1 = tangents(e1, bulgeOf(E[0])), T2 = tangents(e2, bulgeOf(E[1]));
            // the pair of ends that touch decides which tangents must agree
            const x0 = vars.map((v) => v.v), g1 = T1(x0), g2 = T2(x0);
            const ends = [[g1.B, g2.A, 't1', 't0', 1], [g1.A, g2.B, 't0', 't1', 1], [g1.B, g2.B, 't1', 't1', -1], [g1.A, g2.A, 't0', 't0', -1]];
            let pick = ends[0], bd = Infinity;
            for (const q of ends) { const dd = len([q[0], q[1]]); if (dd < bd) { bd = dd; pick = q; } }
            const [, , k1, k2, sg] = pick;
            if (!(bd < 1e-6)) throw 0; // the two edges must share an end
            void sg;
            push((x) => { const a = T1(x)[k1], b = T2(x)[k2]; return a[0] * b[1] - a[1] * b[0]; });
          } else throw 0;
          break;
        }
        case 'fix': { const a = pt(c.a); if (!a) throw 0; push((x) => a(x)[0] - num(c.x, 0)); push((x) => a(x)[1] - num(c.y, 0)); break; }
        case 'midpoint': {
          const a = pt(c.a), e = edge(c.e); if (!a || !e) throw 0;
          push((x) => { const [A, B] = e(x); return a(x)[0] - (A[0] + B[0]) / 2; });
          push((x) => { const [A, B] = e(x); return a(x)[1] - (A[1] + B[1]) / 2; });
          break;
        }
        default: throw 0;
      }
    } catch { bad.push(ci); }
  });
  return { vars, eqs, bad };
}

// Solve linear system A x = b (dense, partial pivoting). A is n×n (array of rows).
function gauss(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (Math.abs(A[p][i]) < 1e-14) continue;
    [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      if (!f) continue;
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    if (Math.abs(A[i][i]) < 1e-14) { x[i] = 0; continue; }
    let s = b[i];
    for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
    x[i] = s / A[i][i];
  }
  return x;
}

function jacobian(eqs, x) {
  const h = 1e-7;
  const J = eqs.map(() => new Array(x.length).fill(0));
  const r0 = eqs.map((e) => e.f(x));
  for (let j = 0; j < x.length; j++) {
    const xj = x[j];
    x[j] = xj + h;
    for (let i = 0; i < eqs.length; i++) J[i][j] = (eqs[i].f(x) - r0[i]) / h;
    x[j] = xj;
  }
  return { J, r0 };
}

// numerical rank of J (row echelon with tolerance)
function rank(J, n) {
  const M = J.map((r) => r.slice());
  let rk = 0;
  for (let c = 0; c < n && rk < M.length; c++) {
    let p = rk;
    for (let r = rk + 1; r < M.length; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-7) continue;
    [M[rk], M[p]] = [M[p], M[rk]];
    for (let r = rk + 1; r < M.length; r++) {
      const f = M[r][c] / M[rk][c];
      if (f) for (let k = c; k < n; k++) M[r][k] -= f * M[rk][k];
    }
    rk++;
  }
  return rk;
}

// Solve the sketch in place. Returns {ok, dof, residual, bad: [constraint indexes], conflicting}.
// Gauss–Newton with minimum-norm steps (δ = W⁻¹Jᵀ(JW⁻¹Jᵀ + μI)⁻¹(−r)): under-constrained
// geometry moves as little as possible. opts.drag = {s, p, to:[x,y]} moves a point first and
// makes it "heavy", so the rest of the sketch follows it.
export function solveSketch(shapes, constraints, num = (v, d) => (typeof v === 'number' ? v : d), opts = {}) {
  constraints = constraints || [];
  const { vars, eqs, bad } = compile(shapes, constraints, num);
  const n = vars.length;
  if (!n) return { ok: !bad.length, dof: 0, residual: 0, bad, conflicting: false };
  const x = vars.map((v) => v.v);
  const w = new Array(n).fill(1);
  if (opts.drag) {
    const { slot } = buildVars(shapes, num);
    ['x', 'y'].forEach((k, i) => {
      const ix = slot.get(`${opts.drag.s}:${opts.drag.p}:${k}`);
      if (typeof ix === 'number') { x[ix] = opts.drag.to[i]; w[ix] = 1e6; }
    });
  }
  const m = eqs.length;
  const res = (v) => eqs.map((e) => e.f(v));
  const nrm = (r) => Math.sqrt(r.reduce((a, b) => a + b * b, 0));
  let r = res(x);
  for (let it = 0; it < 60 && m; it++) {
    const e0 = nrm(r);
    if (e0 < 1e-11) break;
    const { J } = jacobian(eqs, x);
    const A = Array.from({ length: m }, () => new Array(m).fill(0));
    for (let a = 0; a < m; a++) for (let b = a; b < m; b++) {
      let sum = 0;
      for (let k = 0; k < n; k++) if (J[a][k] && J[b][k]) sum += (J[a][k] * J[b][k]) / w[k];
      A[a][b] = A[b][a] = sum;
    }
    for (let a = 0; a < m; a++) A[a][a] += 1e-10 + 1e-9 * A[a][a];
    const y = gauss(A, r.map((v) => -v));
    const d = new Array(n).fill(0);
    for (let k = 0; k < n; k++) { let sum = 0; for (let a = 0; a < m; a++) sum += J[a][k] * y[a]; d[k] = sum / w[k]; }
    let step = 1, ok = false;
    for (let t = 0; t < 12; t++) {
      const xn = x.map((v, k) => v + step * d[k]);
      const rn = res(xn);
      if (nrm(rn) < e0) { for (let k = 0; k < n; k++) x[k] = xn[k]; r = rn; ok = true; break; }
      step /= 2;
    }
    if (!ok) break;
  }
  const residual = nrm(r);
  const conflicting = residual > 1e-6;
  if (!conflicting || opts.writeAnyway) {
    const r6 = (v) => Math.round(v * 1e6) / 1e6;
    vars.forEach((v, i) => { if (Math.abs(x[i] - v.v) > 1e-9) v.write(r6(x[i])); });
  }
  const dof = m ? n - rank(jacobian(eqs, x).J, n) : n;
  return { ok: !conflicting && !bad.length, dof, residual, bad, conflicting };
}
