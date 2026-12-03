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
// Resolve a hole feature to diameters/depths. kind: simple | counterbore | countersink | insert | tap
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
    if (kind === 'counterbore') { out.cbDia = n(f.cbDia, out.dia * 1.8); out.cbDepth = n(f.cbDepth, 3); }
    if (kind === 'countersink') { out.csDia = n(f.csDia, out.dia * 2); }
  }
  if (out.dia <= 0) throw new Error('Hole diameter must be greater than zero');
  if (out.depth <= 0) throw new Error('Hole depth must be greater than zero');
  return out;
}

export function createBuilder(R, { oc } = {}) {
  const { Plane } = R;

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
    if (k === 'poly') {
      const pts = (s.points || []).filter(Boolean).map((p) => [num(p[0]), num(p[1])]);
      if (pts.length < 3) throw new Error('A polyline needs at least 3 points');
      let pen = R.draw(pts[0]);
      for (let i = 1; i < pts.length; i++) pen = pen.lineTo(pts[i]);
      return pen.close();
    }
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

  function sketchDrawing(feat) {
    const shapes = (feat.shapes || []).filter((s) => !s.construction);
    const adds = shapes.filter((s) => s.op !== 'cut');
    const cuts = shapes.filter((s) => s.op === 'cut');
    if (!adds.length) throw new Error('Sketch has no profile — draw a shape');
    let d = null;
    for (const s of adds) d = d ? d.fuse(shapeDrawing(s)) : shapeDrawing(s);
    for (const s of cuts) d = d.cut(shapeDrawing(s));
    return d;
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
  function matchEdges(body, refs) {
    const edges = body.edges;
    const mids = edges.map((e) => arr(e.pointAt(0.5)));
    const scale = diag(body);
    const found = [], missing = [];
    for (const r of refs || []) {
      let best = -1, bd = Infinity;
      mids.forEach((m, i) => { const d = V.dist(m, r.p); if (d < bd) { bd = d; best = i; } });
      if (best >= 0 && bd < Math.max(0.5, scale * 0.002)) found.push(edges[best]); else missing.push(r);
    }
    return { found, missing };
  }
  // Face normal that never throws: the centre of mass of e.g. a full cylinder lies on its
  // axis, where projecting onto the surface is undefined and OpenCascade raises.
  function faceNormal(f) {
    let n = null;
    try { n = arr(f.normalAt(f.center)); } catch { /* fall through */ }
    if (!n || !n.every(Number.isFinite) || V.len(n) < 1e-9) {
      try { n = arr(f.normalAt()); } catch { n = null; }
    }
    return n && V.len(n) > 1e-9 ? V.norm(n) : null;
  }
  function matchFace(body, ref, planarOnly) {
    let best = null, bd = Infinity;
    for (const f of body.faces) {
      if (planarOnly && f.geomType !== 'PLANE') continue;
      const c = arr(f.center);
      const n = faceNormal(f);
      if (ref.n && (!n || V.dot(n, V.norm(ref.n)) < 0.999)) continue;
      const d = V.dist(c, ref.p);
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }
  function diag(body) {
    const b = body.boundingBox.bounds;
    return V.dist(b[0], b[1]);
  }

  function combine(body, solid, op) {
    if (op === 'cut') { if (!body) throw new Error('Nothing to cut — create a body first'); return body.cut(solid); }
    if (op === 'intersect') { if (!body) throw new Error('Nothing to intersect'); return body.intersect(solid); }
    return body ? body.fuse(solid) : solid;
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
        let shape = b.format === 'stl' ? stlToSolid(bytes) : await R.importSTEP(blob);
        if (!shape) throw new Error('No shape found in file');
        imports.set(f.blob, { shape });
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
      sketchEntry = { frame: fr, drawing: null };
      sketchOut = { frame: fr, shapes: sketchShapeLines(f, fr) };
      st.sketchCache[f.id] = sketchEntry;
      st.sketches[f.id] = sketchOut;
      sketchEntry.drawing = sketchDrawing(f); // may throw; display lines already captured
    } else if (f.type === 'extrude') {
      const sc = st.sketchCache[f.sketch];
      if (!sc) throw new Error('Choose a sketch to extrude');
      if (!sc.drawing) throw new Error('The sketch has no valid profile');
      let solid;
      const d = num(f.distance, 10);
      if (f.extent === 'all') {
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
      body = combine(body, solid, f.op || 'join');
    } else if (f.type === 'revolve') {
      const sc = st.sketchCache[f.sketch];
      if (!sc || !sc.drawing) throw new Error('Choose a sketch to revolve');
      const axis = f.axis === 'x' ? sc.frame.x : sc.frame.y;
      const ang = num(f.angle, 360);
      if (Math.abs(ang) < 1e-6) throw new Error('Angle must not be zero');
      const solid = sc.drawing.clone().sketchOnPlane(makePlane(sc.frame)).revolve(axis, { origin: sc.frame.o, angle: ang });
      body = combine(body, solid, f.op || 'join');
    } else if (f.type === 'fillet' || f.type === 'chamfer') {
      if (!body) throw new Error('No body to modify');
      const r = num(f.radius, 1);
      if (r <= 0) throw new Error('Size must be greater than zero');
      let cfg;
      if (f.target === 'all') cfg = r;
      else {
        const { found, missing } = matchEdges(body, f.edges);
        if (!found.length) throw new Error('Select one or more edges');
        if (missing.length) warn.push(`${missing.length} edge(s) no longer found`);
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
      } else throw new Error('Unknown primitive');
      body = combine(body, solid, f.op || 'join');
    } else if (f.type === 'mirror') {
      if (!body) throw new Error('No body to mirror');
      const sp = STD_PLANES[f.plane] || STD_PLANES.YZ;
      const copy = body.clone().mirror(new Plane([0, 0, 0], sp.x, sp.n));
      body = body.fuse(copy);
    } else if (f.type === 'move') {
      if (!body) throw new Error('No body to move');
      let b = body.clone();
      if (num(f.rz)) b = b.rotate(num(f.rz), [0, 0, 0], [0, 0, 1]);
      if (num(f.rx)) b = b.rotate(num(f.rx), [0, 0, 0], [1, 0, 0]);
      if (num(f.ry)) b = b.rotate(num(f.ry), [0, 0, 0], [0, 1, 0]);
      const sc = num(f.scale, 100);
      if (sc <= 0) throw new Error('Scale must be greater than zero');
      if (Math.abs(sc - 100) > 1e-9) b = b.scale(sc / 100, [0, 0, 0]);
      body = b.translate([num(f.dx), num(f.dy), num(f.dz)]);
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
        if (spec.csDia > spec.dia) {
          const h = (spec.csDia - spec.dia) / 2 / Math.tan((spec.csAngle / 2) * D2R);
          const w1 = R.assembleWire([R.makeCircle(spec.csDia / 2 + 0.05, top, d)]);
          const w2 = R.assembleWire([R.makeCircle(spec.dia / 2, V.add(top, V.mul(d, h + 0.05)), d)]);
          add(R.loft([w1, w2], { ruled: true }));
        }
      }
      body = body.cut(tools);
      st.holeInfo = spec;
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
        body = body.intersect(half(true)).fuse(body.intersect(half(false)).translate(t));
      }
    } else if (f.type === 'import') {
      const imp = imports.get(f.blob);
      if (!imp) throw new Error('Imported data is missing');
      if (imp.error) throw new Error(imp.error);
      body = combine(body, imp.shape.clone(), f.op || 'join');
    } else {
      throw new Error('Unknown feature type ' + f.type);
    }
    st.body = body;
    return { ok: true, warning: warn.join('; ') || undefined };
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
        cache[i] = { key, body: st.body, result: results[f.id], sketchEntry: f.type === 'sketch' ? sk || null : null, sketchOut: f.type === 'sketch' ? st.sketches[f.id] || null : null };
      }
    }
    for (let i = stop; i < feats.length; i++) results[feats[i].id] = { ok: true, rolledBack: true };
    return { body: st.body, results, sketches: st.sketches, key, reused, params: scope, paramErrors };
  }

  // Outline lines for each sketch shape, in world coords, for display/picking.
  function sketchShapeLines(feat, fr) {
    const out = [];
    for (const s of feat.shapes || []) {
      try {
        // A drawing can become a Sketch (one wire), a CompoundSketch (outer + holes) or
        // Sketches (several disjoint regions, e.g. text). Mesh every wire of every region.
        const sk = shapeDrawing(s).sketchOnPlane(makePlane(fr));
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
  function stlToSolid(bytes) {
    const tris = parseSTL(bytes);
    const n = tris.length / 9;
    if (!n) throw new Error('The STL file has no triangles');
    if (n > 60000) throw new Error(`The mesh has ${n.toLocaleString()} triangles; the limit for conversion to a solid is 60,000`);
    const faces = [];
    for (let t = 0; t < n; t++) {
      const a = [tris[t * 9], tris[t * 9 + 1], tris[t * 9 + 2]], b = [tris[t * 9 + 3], tris[t * 9 + 4], tris[t * 9 + 5]], c = [tris[t * 9 + 6], tris[t * 9 + 7], tris[t * 9 + 8]];
      if (V.len(V.cross(V.sub(b, a), V.sub(c, a))) < 1e-12) continue; // degenerate
      faces.push(R.makePolygon([a, b, c]));
    }
    let solid;
    try { solid = R.makeSolid(faces); } catch { throw new Error('The STL mesh is not closed (watertight), so it cannot become a solid'); }
    try { const s2 = solid.simplify(); if (s2) solid = s2; } catch { /* keep triangles */ }
    return solid;
  }

  // ---------- meshing for display ----------
  function meshBody(body) {
    const s = Math.max(diag(body), 1);
    const tol = Math.min(Math.max(s * 0.0004, 0.005), 0.2);
    const m = body.mesh({ tolerance: tol, angularTolerance: 0.15 });
    const e = body.meshEdges({ tolerance: tol, angularTolerance: 0.15 });
    const faces = body.faces, edges = body.edges;
    const fIdx = new Map(faces.map((f, i) => [f.hashCode, i]));
    const eIdx = new Map(edges.map((x, i) => [x.hashCode, i]));
    const safe = (fn, d = null) => { try { return fn(); } catch { return d; } };
    const faceInfo = faces.map((f) => ({ c: arr(f.center), n: faceNormal(f), planar: f.geomType === 'PLANE', type: f.geomType, area: safe(() => R.measureArea(f), 0) }));
    const edgeInfo = edges.map((x) => {
      const a = safe(() => arr(x.startPoint)), b = safe(() => arr(x.endPoint)), m = arr(x.pointAt(0.5));
      const info = { m, a, b, len: safe(() => R.measureLength(x), 0), type: x.geomType };
      if (x.geomType === 'CIRCLE') {
        // radius from three points on the arc
        const p = safe(() => arr(x.pointAt(0.25))), q = safe(() => arr(x.pointAt(0.75)));
        if (p && q) {
          const A = V.dist(p, m), B = V.dist(m, q), C = V.dist(p, q);
          const s2 = (A + B + C) / 2, area = Math.sqrt(Math.max(0, s2 * (s2 - A) * (s2 - B) * (s2 - C)));
          if (area > 1e-9) info.r = (A * B * C) / (4 * area);
        }
      }
      return info;
    });
    const bb = body.boundingBox.bounds;
    let volume = 0;
    try { volume = R.measureVolume(body); } catch { /* */ }
    return {
      vertices: new Float32Array(m.vertices),
      normals: new Float32Array(m.normals),
      triangles: new Uint32Array(m.triangles),
      faceGroups: m.faceGroups.map((g) => ({ start: g.start, count: g.count, face: fIdx.get(g.faceId) ?? -1 })),
      lines: new Float32Array(e.lines),
      edgeGroups: e.edgeGroups.map((g) => ({ start: g.start, count: g.count, edge: eIdx.get(g.edgeId) ?? -1 })),
      faceInfo, edgeInfo, bounds: bb, volume,
    };
  }

  // ---------- export ----------
  function exportSTL(body) {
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

  function export3MF(body) {
    const s = Math.max(diag(body), 1);
    const m = body.mesh({ tolerance: Math.min(Math.max(s * 0.0002, 0.002), 0.05), angularTolerance: 0.1 });
    // weld vertices so slicers see a closed manifold
    const key = (i) => `${m.vertices[i * 3].toFixed(5)},${m.vertices[i * 3 + 1].toFixed(5)},${m.vertices[i * 3 + 2].toFixed(5)}`;
    const map = new Map(); const verts = []; const remap = [];
    for (let i = 0; i < m.vertices.length / 3; i++) {
      const k = key(i);
      if (!map.has(k)) { map.set(k, verts.length); verts.push(k); }
      remap.push(map.get(k));
    }
    let vx = '', tx = '';
    for (const k of verts) { const [x, y, z] = k.split(','); vx += `<vertex x="${x}" y="${y}" z="${z}"/>`; }
    for (let t = 0; t < m.triangles.length; t += 3) {
      const a = remap[m.triangles[t]], b = remap[m.triangles[t + 1]], c = remap[m.triangles[t + 2]];
      if (a === b || b === c || a === c) continue;
      tx += `<triangle v1="${a}" v2="${b}" v3="${c}"/>`;
    }
    const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">LinesCAD</metadata><resources><object id="1" type="model"><mesh><vertices>${vx}</vertices><triangles>${tx}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`;
    const types = `<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
    const rels = `<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
    return zipStore([['[Content_Types].xml', types], ['_rels/.rels', rels], ['3D/3dmodel.model', model]]);
  }

  async function exportSTEP(body) {
    return await body.blobSTEP().arrayBuffer();
  }

  return { rebuild, prepare, clearCache, meshBody, exportSTL, export3MF, exportSTEP, sketchDrawing, faceNormal };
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
