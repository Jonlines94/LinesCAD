// Sketch-mode drawing tools. Works in the sketch's local 2D coordinates (u,v) in mm.
// The editor only edits `feature.shapes` and tells the app when something changed;
// exact outlines (text, patterns, booleans) come back from the geometry worker.

export const TOOLS = {
  select: { label: 'Select', hint: 'Click a shape to edit it · drag to move · Ctrl+D duplicates · arrows nudge · Delete removes · middle/right drag pans' },
  poly: { label: 'Polyline', hint: 'Click points · click the first point, double-click or press Enter to close · Esc cancels' },
  rect2: { label: '2-point rect', hint: 'Click the first corner, then the opposite corner' },
  rectc: { label: 'Centre rect', hint: 'Click the centre, then a corner' },
  circle: { label: 'Circle', hint: 'Click the centre, then a point on the circle' },
  polygon: { label: 'Polygon', hint: 'Click the centre, then a vertex' },
  slot: { label: 'Slot', hint: 'Click the first end centre, the second end centre, then the width' },
  text: { label: 'Text', hint: 'Click where the text should be centred' },
};

import { evaluate } from '../core/expr.js';

// Shape values may be parameter expressions; the app keeps this scope current.
let SCOPE = {};
export const setSketchScope = (scope) => { SCOPE = scope || {}; };
export const N = (v, d = 0) => { if (typeof v === 'number') return v; try { return evaluate(v, SCOPE); } catch { return d; } };
const isExpr = (v) => typeof v === 'string';

let idSeq = 0;
export const newId = (p = 's') => p + Date.now().toString(36).slice(-4) + (idSeq++).toString(36) + Math.random().toString(36).slice(2, 5);

const D2R = Math.PI / 180;
const rot = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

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
    case 'poly': return (s.points || []).map((p) => [N(p[0]), N(p[1])]);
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
  }

  get feature() { return this.app.editFeature(); }

  setTool(t) {
    this.tool = t;
    this.pts = [];
    this.vp.setPreview(null);
    this.app.setHint(TOOLS[t].hint);
    this.app.renderRibbon();
  }

  snap(uv, ev) {
    if (!uv) return null;
    if (!this.snapOn || (ev && ev.altKey)) return uv;
    const g = this.gridStep || 1;
    // snap to existing key points (centres, polyline vertices, current points) within 8 px
    const tol = this.vp.cam.unitsPerPixel * 8;
    let best = null, bd = tol;
    const consider = (p) => { const d = Math.hypot(p[0] - uv[0], p[1] - uv[1]); if (d < bd) { bd = d; best = [p[0], p[1]]; } };
    consider([0, 0]);
    for (const s of this.feature.shapes || []) {
      if (s.kind === 'poly') (s.points || []).forEach(consider);
      else consider([N(s.cx), N(s.cy)]);
    }
    this.pts.forEach(consider);
    if (best) return best;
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
      case 'polygon': return `Ø ${(2 * d).toFixed(2)} mm`;
      default: return `${d.toFixed(2)} mm`;
    }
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
      case 'circle': return { kind: 'circle', cx: p0[0], cy: p0[1], d: 2 * Math.hypot(c[0] - p0[0], c[1] - p0[1]) };
      case 'polygon': {
        const r = Math.hypot(c[0] - p0[0], c[1] - p0[1]);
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

  _preview() {
    if (this.tool === 'poly') {
      if (!this.pts.length) { this.vp.setPreview(null); return; }
      const pts = [...this.pts, ...(this.cursor ? [this.cursor] : [])];
      this.vp.setPreview([{ pts, closed: false }]);
      return;
    }
    const d = this._draft();
    this.vp.setPreview(d ? [{ pts: shapeOutline(d), closed: true }] : null);
  }

  _add(shape) {
    const s = { id: newId(), op: this.hole ? 'cut' : 'add', ...shape };
    for (const k of ['cx', 'cy', 'w', 'h', 'd', 'len', 'angle']) if (k in s) s[k] = Math.round(s[k] * 1000) / 1000;
    this.feature.shapes.push(s);
    this.pts = [];
    this.vp.setPreview(null);
    this.app.sketchChanged({ select: this.tool === 'text' ? s.id : null });
    if (this.tool === 'text') { this.setTool('select'); this.select(s.id, true); }
  }

  onClick(ev) {
    const raw = this.vp.planePoint(ev);
    if (!raw) return;
    if (this.tool === 'select') { if (this._justDragged) return; this.select(this.hitTest(raw)); return; }
    const uv = this.snap(raw, ev);
    const t = this.tool;
    if (t === 'poly') {
      if (this.pts.length >= 3) {
        const f = this.pts[0];
        if (Math.hypot(uv[0] - f[0], uv[1] - f[1]) < this.vp.cam.unitsPerPixel * 8) { this.closePoly(); return; }
      }
      const last = this.pts[this.pts.length - 1];
      if (!last || last[0] !== uv[0] || last[1] !== uv[1]) this.pts.push(uv);
      this._preview();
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

  onDblClick() { if (this.tool === 'poly') this.closePoly(); }

  // ---- drag to move (select tool)
  onDown(ev) {
    if (this.tool !== 'select' || ev.button !== 0) return;
    const raw = this.vp.planePoint(ev); if (!raw) return;
    const id = this.hitTest(raw);
    if (!id) return;
    const s = this.feature.shapes.find((x) => x.id === id);
    this._drag = { id, start: raw, orig: JSON.parse(JSON.stringify(s)), moved: false, x: ev.clientX, y: ev.clientY };
  }
  onDragMove(ev) {
    const g = this._drag; if (!g) return false;
    if (!g.moved && Math.hypot(ev.clientX - g.x, ev.clientY - g.y) < 4) return true;
    const s = this.feature.shapes.find((x) => x.id === g.id); if (!s) { this._drag = null; return false; }
    if (!g.moved) {
      if (this._locked(g.orig)) { this._drag = null; this.app.toast('This shape’s position is set by a parameter expression — edit it in the panel', 'warn'); return false; }
      g.moved = true;
      if (this.selected !== g.id) this.select(g.id);
    }
    const raw = this.vp.planePoint(ev); if (!raw) return true;
    let d = [raw[0] - g.start[0], raw[1] - g.start[1]];
    if (this.snapOn && !ev.altKey) { const st = this.gridStep || 1; d = d.map((x) => Math.round(x / st) * st); }
    this._applyOffset(s, g.orig, d);
    this.vp.setPreview([{ pts: shapeOutline(s), closed: true }]);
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
  _locked(s) { return s.kind === 'poly' ? (s.points || []).some((p) => isExpr(p[0]) || isExpr(p[1])) : isExpr(s.cx) || isExpr(s.cy); }
  _applyOffset(s, orig, d) {
    const r = (v) => Math.round(v * 1000) / 1000;
    if (s.kind === 'poly') s.points = orig.points.map((p) => [r(N(p[0]) + d[0]), r(N(p[1]) + d[1])]);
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

  closePoly() {
    const pts = this.pts.filter((p, i, a) => i === 0 || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]);
    if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
    if (pts.length < 3) { this.app.toast('A polyline needs at least 3 points'); return; }
    this._add({ kind: 'poly', points: pts.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]) });
  }

  // Esc: cancel current tool input; returns true if something was cancelled
  cancel() {
    if (this.pts.length) { this.pts = []; this.vp.setPreview(null); return true; }
    if (this.tool !== 'select') { this.setTool('select'); return true; }
    if (this.selected) { this.select(null); return true; }
    return false;
  }

  onKey(e) {
    if (e.key === 'Enter' && this.tool === 'poly' && this.pts.length >= 3) { this.closePoly(); return true; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected && this.tool === 'select') { this.deleteSelected(); return true; }
    if (e.key === 'Backspace' && this.tool === 'poly' && this.pts.length) { this.pts.pop(); this._preview(); return true; }
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
    if (arrows[e.key] && this.selected && this.tool === 'select') {
      const st = (this.gridStep || 1) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1);
      return this.nudge(arrows[e.key][0] * st, arrows[e.key][1] * st);
    }
    return false;
  }

  deleteSelected() {
    const f = this.feature;
    f.shapes = f.shapes.filter((s) => s.id !== this.selected);
    this.selected = null;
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
