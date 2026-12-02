// Sketch-mode drawing tools. Works in the sketch's local 2D coordinates (u,v) in mm.
// The editor only edits `feature.shapes` and tells the app when something changed;
// exact outlines (text, patterns, booleans) come back from the geometry worker.

export const TOOLS = {
  select: { label: 'Select', hint: 'Click a shape to edit it · Delete removes it · drag with middle/right button to pan' },
  poly: { label: 'Polyline', hint: 'Click points · click the first point, double-click or press Enter to close · Esc cancels' },
  rect2: { label: '2-point rect', hint: 'Click the first corner, then the opposite corner' },
  rectc: { label: 'Centre rect', hint: 'Click the centre, then a corner' },
  circle: { label: 'Circle', hint: 'Click the centre, then a point on the circle' },
  polygon: { label: 'Polygon', hint: 'Click the centre, then a vertex' },
  slot: { label: 'Slot', hint: 'Click the first end centre, the second end centre, then the width' },
  text: { label: 'Text', hint: 'Click where the text should be centred' },
};

let idSeq = 0;
export const newId = (p = 's') => p + Date.now().toString(36).slice(-4) + (idSeq++).toString(36) + Math.random().toString(36).slice(2, 5);

const D2R = Math.PI / 180;
const rot = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

// Approximate outline of a shape in local coords (used for rubber-band previews).
export function shapeOutline(s) {
  const c = [+s.cx || 0, +s.cy || 0];
  const a = (+s.angle || 0) * D2R;
  const tr = (pts) => pts.map((p) => { const q = rot(p, a); return [q[0] + c[0], q[1] + c[1]]; });
  const circ = (r, n = 64, cx = 0, cy = 0, a0 = 0, a1 = Math.PI * 2) => {
    const out = [];
    for (let i = 0; i <= n; i++) { const t = a0 + (a1 - a0) * (i / n); out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); }
    return out;
  };
  switch (s.kind) {
    case 'rect': { const w = +s.w / 2, h = +s.h / 2; return tr([[-w, -h], [w, -h], [w, h], [-w, h]]); }
    case 'circle': return tr(circ(+s.d / 2)).slice(0, -1);
    case 'polygon': {
      const n = Math.max(3, Math.round(+s.sides || 6)), r = +s.d / 2, out = [];
      for (let i = 0; i < n; i++) { const t = (2 * Math.PI * i) / n; out.push([r * Math.cos(t), r * Math.sin(t)]); }
      return tr(out);
    }
    case 'slot': {
      const L = +s.len, w = +s.w, r = w / 2, h = Math.max(0, (L - w) / 2);
      return tr([...circ(r, 24, h, 0, -Math.PI / 2, Math.PI / 2), ...circ(r, 24, -h, 0, Math.PI / 2, 1.5 * Math.PI)]);
    }
    case 'poly': return (s.points || []).map((p) => [+p[0], +p[1]]);
    case 'text': { const w = (String(s.text || '').length || 1) * (+s.size || 10) * 0.35, h = (+s.size || 10) * 0.37; return tr([[-w, -h], [w, -h], [w, h], [-w, h]]); }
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
      else consider([+s.cx || 0, +s.cy || 0]);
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
    if (this.tool === 'select') { this.select(this.hitTest(raw)); return; }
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
