// SketchUp / Fusion 360 style modelling tools, installed onto App.prototype:
// keymap presets, Select (click, double-click, window / crossing box, Delete, Ctrl+A),
// Orbit / Pan / Zoom tools, point-to-point Move / Copy (with arrays), Rotate (protractor),
// Scale, Eraser and Offset. Move, Rotate and Scale write ordinary `move` features, so they
// stay parametric and can be edited later in the history.
import * as THREE from 'three';
import { el } from './forms.js';
import { fmt } from './expr.js';
import { newId } from './sketch.js';
import { V } from '../core/build.js';

const $ = (s) => document.querySelector(s);
const D2R = Math.PI / 180;
const AX = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const AXNAME = ['red', 'green', 'blue'];
const AXCOL = [0xd94a4a, 0x2f9e6e, 0x2f80ed];
const r6 = (x) => Math.round(x * 1e6) / 1e6;

// ---------------------------------------------------------------- keymaps
// Model view. Keys are lower-case; 'shift+x' for shifted letters; ' ' is Space.
export const KEYMAPS = {
  sketchup: {
    label: 'SketchUp',
    model: {
      ' ': 'select', l: 'line', r: 'rect', c: 'circle', a: 'arc', p: 'pushpull', m: 'move', q: 'rotate', s: 'scale', f: 'offset',
      e: 'eraser', t: 'tape', o: 'orbit', h: 'pan', z: 'zoom', 'shift+z': 'extents', k: 'sketch', 'shift+e': 'extrude', 'shift+f': 'fillet',
      'shift+h': 'hole', j: 'joint', 'shift+p': 'params', delete: 'delete', g: 'join',
    },
    // sketch mode: letter → sketch tool (or an action)
    sketch: { l: 'poly', r: 'rect2', c: 'circle', a: 'arc', g: 'polygon', t: 'text', o: 'path', n: 'spline', f: 'offset', e: 'trim', x: 'trim', j: 'project', d: '@dimension', h: '@hole', p: '@pushpull', ' ': 'select' },
    mouse: 'Middle drag orbits · Shift + middle drag pans · wheel zooms at the cursor · double-click the wheel to centre the view there',
  },
  fusion: {
    label: 'Fusion 360',
    model: {
      s: 'palette', e: 'extrude', q: 'pushpull', f: 'fillet', h: 'hole', j: 'joint', m: 'move', i: 'tape', l: 'line', r: 'rect', c: 'circle', a: 'arc',
      d: 'sketch', 'shift+p': 'params', delete: 'delete', 'shift+r': 'rotate', 'shift+s': 'scale', o: 'offset', 'shift+z': 'extents',
    },
    sketch: { l: 'poly', r: 'rect2', c: 'circle', a: 'arc', p: 'project', o: 'offset', t: 'trim', x: 'trim', n: 'spline', g: 'polygon', d: '@dimension', h: '@hole', e: '@extrude', q: '@pushpull', s: '@palette' },
    mouse: 'Middle drag pans · Shift + middle drag orbits · wheel zooms at the cursor · double-click the wheel to fit the view',
  },
};
const ACTION_LABEL = {
  select: 'Select', line: 'Line on a face', rect: 'Rectangle on a face', circle: 'Circle on a face', arc: 'Arc on a face', pushpull: 'Push/Pull', move: 'Move / Copy', rotate: 'Rotate',
  scale: 'Scale', offset: 'Offset a face outline', eraser: 'Eraser (lines on faces, guides, measurements)', tape: 'Tape measure / guides', orbit: 'Orbit', pan: 'Pan', zoom: 'Zoom', extents: 'Zoom extents',
  sketch: 'Sketch', extrude: 'Extrude', fillet: 'Fillet', hole: 'Hole', joint: 'Joint', params: 'Parameters', delete: 'Delete selected parts / history item', palette: 'Command search', join: 'Join components',
};

// a 4×4 matrix for one step of a move feature (same order as the kernel: rotate, scale, translate)
export function stepMatrix(f) {
  const m = new THREE.Matrix4();
  const T = (v) => new THREE.Matrix4().makeTranslation(v[0], v[1], v[2]);
  const pv = f.pivot || [0, 0, 0];
  if (f.angle) {
    const ax = new THREE.Vector3(...(f.axis || [0, 0, 1])).normalize();
    m.premultiply(T(pv.map((x) => -x))).premultiply(new THREE.Matrix4().makeRotationAxis(ax, f.angle * D2R)).premultiply(T(pv));
  }
  if (f.scale && Math.abs(f.scale - 100) > 1e-9) {
    const k = f.scale / 100;
    m.premultiply(T(pv.map((x) => -x))).premultiply(new THREE.Matrix4().makeScale(k, k, k)).premultiply(T(pv));
  }
  if (f.dx || f.dy || f.dz) m.premultiply(T([f.dx || 0, f.dy || 0, f.dz || 0]));
  return m;
}

// SketchUp's measurements box: "x5" / "5x" / "*5" (array), "/5" (divide), "10,20,0" (vector), a number
export function parseVCB(s) {
  s = String(s || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return null;
  let m;
  if ((m = s.match(/^(?:[x*](\d+)|(\d+)[x*])$/))) return { kind: 'array', n: +(m[1] || m[2]) };
  if ((m = s.match(/^\/(\d+)$/))) return { kind: 'divide', n: +m[1] };
  if ((m = s.match(/^\[?(-?[\d.]+),(-?[\d.]+)(?:,(-?[\d.]+))?\]?$/))) return { kind: 'vector', v: [+m[1], +m[2], +(m[3] || 0)] };
  if ((m = s.match(/^(-?[\d.]+)%$/))) return { kind: 'percent', v: +m[1] };
  if ((m = s.match(/^(-?[\d.]+)(mm|cm|m|in|")$/))) return { kind: 'length', v: +m[1] * ({ mm: 1, cm: 10, m: 1000, in: 25.4, '"': 25.4 })[m[2]] };
  if ((m = s.match(/^(-?[\d.]+)(°|deg)?$/))) return { kind: 'number', v: +m[1] };
  return null;
}

// outer boundary of a mesh face, as a closed list of 3D points (counter-clockwise about the face normal)
export function faceOutline(md, face) {
  const P = md.vertices, key = (t) => `${Math.round(P[3 * t] * 1e4)},${Math.round(P[3 * t + 1] * 1e4)},${Math.round(P[3 * t + 2] * 1e4)}`;
  const pt = new Map(), cnt = new Map(), dir = [];
  for (const g of md.faceGroups) {
    if (g.face !== face) continue;
    for (let i = g.start; i + 2 < g.start + g.count; i += 3) {
      const k = [0, 1, 2].map((j) => { const t = md.triangles[i + j], kk = key(t); pt.set(kk, [P[3 * t], P[3 * t + 1], P[3 * t + 2]]); return kk; });
      for (let j = 0; j < 3; j++) {
        const a = k[j], b = k[(j + 1) % 3]; if (a === b) continue;
        const u = a < b ? a + '|' + b : b + '|' + a;
        cnt.set(u, (cnt.get(u) || 0) + 1); dir.push([a, b, u]);
      }
    }
  }
  const next = new Map();
  for (const [a, b, u] of dir) if (cnt.get(u) === 1) next.set(a, b);
  const loops = [], used = new Set();
  for (const s of next.keys()) {
    if (used.has(s)) continue;
    const loop = []; let c = s, guard = 0;
    while (c != null && !used.has(c) && guard++ < 100000) { used.add(c); loop.push(pt.get(c)); c = next.get(c); }
    if (loop.length >= 3) loops.push(loop);
  }
  if (!loops.length) return null;
  const n = md.faceInfo[face].n;
  const area = (L) => { let a = [0, 0, 0]; for (let i = 0; i < L.length; i++) a = V.add(a, V.cross(L[i], L[(i + 1) % L.length])); return V.dot(a, n) / 2; };
  loops.sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
  let L = loops[0];
  if (area(L) < 0) L = L.reverse();
  // drop points on straight runs
  const out = [];
  for (let i = 0; i < L.length; i++) {
    const a = L[(i + L.length - 1) % L.length], b = L[i], c = L[(i + 1) % L.length];
    const cr = V.len(V.cross(V.sub(b, a), V.sub(c, b)));
    if (cr > 1e-7 * Math.max(1, V.dist(a, b) * V.dist(b, c))) out.push(b);
  }
  return out.length >= 3 ? out : L;
}

// does a screen triangle overlap the rectangle [x0,x1]×[y0,y1]?
function triRect(t, x0, y0, x1, y1) {
  if (t.some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)) return true;
  const xs = t.map((p) => p[0]), ys = t.map((p) => p[1]);
  if (Math.max(...xs) < x0 || Math.min(...xs) > x1 || Math.max(...ys) < y0 || Math.min(...ys) > y1) return false;
  const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTri = (p) => { const d1 = cr(t[0], t[1], p), d2 = cr(t[1], t[2], p), d3 = cr(t[2], t[0], p); return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0)); };
  const R = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  if (R.some(inTri)) return true;
  const segX = (a, b, c, d) => cr(a, b, c) * cr(a, b, d) < 0 && cr(c, d, a) * cr(c, d, b) < 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) if (segX(t[i], t[(i + 1) % 3], R[j], R[(j + 1) % 4])) return true;
  return false;
}

// polygon (uv, CCW) offset inwards by d (mitred corners) — preview only; the kernel does the real offset
function insetUV(pts, d) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
    const e1 = [b[0] - a[0], b[1] - a[1]], e2 = [c[0] - b[0], c[1] - b[1]];
    const l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1;
    const n1 = [-e1[1] / l1, e1[0] / l1], n2 = [-e2[1] / l2, e2[0] / l2]; // left normals = inwards for CCW
    const bis = [n1[0] + n2[0], n1[1] + n2[1]], bl = Math.hypot(...bis) || 1;
    const k = d / Math.max(0.2, (bis[0] * n1[0] + bis[1] * n1[1]) / bl);
    out.push([b[0] + bis[0] / bl * k, b[1] + bis[1] / bl * k]);
  }
  return out;
}

export function installTools(App) {
  Object.assign(App.prototype, {
    // ======================================================== presets
    keyPreset() { return KEYMAPS[this.settings.keys] ? this.settings.keys : 'sketchup'; },
    keymap() { return KEYMAPS[this.keyPreset()]; },
    keyFor(action) { const m = this.keymap().model; const k = Object.keys(m).find((x) => m[x] === action); return k ? (k === ' ' ? 'Space' : k.replace('shift+', 'Shift+').replace(/(^|\+)([a-z])$/, (_, p, c) => p + c.toUpperCase()).replace('delete', 'Delete')) : ''; },
    applyNavSettings() {
      const cam = this.vp.cam;
      cam.preset = this.settings.mouse || (this.keyPreset() === 'fusion' ? 'fusion' : 'sketchup');
      if (this.mode !== 'sketch') cam.leftButtonNav = !!this.settings.leftOrbit;
      if (!cam.onDoubleMiddle) cam.onDoubleMiddle = (e) => this.doubleMiddle(e);
    },
    doubleMiddle(e) {
      const cam = this.vp.cam;
      if (cam.preset === 'fusion' || this.mode === 'sketch') { this.mode === 'sketch' ? this.fitSketch() : cam.fit(this.vp.meshData?.bounds); return; }
      const h = this.vp.pick(e, { edges: false });
      if (h) cam.animateTo({ target: h.point });
      else cam.fit(this.vp.meshData?.bounds);
    },
    // run a keymap action from the model view (ends whatever tool is active first)
    runAction(a, e) {
      if (!a) return false;
      if (a === 'orbit' || a === 'pan' || a === 'zoom') { this.setNavTool(this.vp.cam.navTool === a ? null : a); return true; }
      if (a === 'extents') { this.vp.cam.fit(this.vp.meshData?.bounds); return true; }
      if (a === 'palette') { this.palette(); return true; }
      if (a === 'delete') { this.deleteSelection(); return true; }
      this.leaveTools();
      if (a === 'select') { this.setNavTool(null); this.setHint(this.selectHint()); return true; }
      this.setNavTool(null);
      if (this.mode !== 'model') return true;
      const draw = { line: 'poly', rect: 'rect2', circle: 'circle', arc: 'arc' };
      if (draw[a]) { this.startDraw(draw[a]); return true; }
      switch (a) {
        case 'pushpull': this.startPushPull(); break;
        case 'move': case 'rotate': case 'scale': this.startXform(a); break;
        case 'offset': this.startOffset(); break;
        case 'eraser': this.startEraser(); break;
        case 'tape': this.startMeasure(); break;
        case 'sketch': this.startSketch(); break;
        case 'extrude': case 'fillet': case 'hole': case 'joint': this.startFeature(a); break;
        case 'params': this.paramsDialog(); break;
        case 'join': this.joinComponents(); break;
        default: return false;
      }
      return true;
    },
    // end the model-view tools that switch freely (SketchUp: picking a tool drops the previous one)
    leaveTools() {
      if (this.mode === 'pushpull') this.endPushPull();
      else if (this.mode === 'measure') this.endMeasure();
      else if (this.mode === 'draw') this.endDraw();
      else if (this.mode === 'tool') this.endTool();
    },
    actionKey(e) {
      const k = e.key === ' ' ? ' ' : e.key.toLowerCase();
      const map = this.keymap().model;
      return map[(e.shiftKey && k.length === 1 && k !== ' ' ? 'shift+' : '') + k] || (e.shiftKey ? null : map[k]) || null;
    },
    setNavTool(t) {
      this.vp.cam.navTool = t;
      this.vp.dom.style.cursor = t === 'orbit' ? 'grab' : t === 'pan' ? 'move' : t === 'zoom' ? 'zoom-in' : '';
      if (t) this.setHint(`${{ orbit: 'Orbit', pan: 'Pan', zoom: 'Zoom' }[t]}: drag in the view${t === 'zoom' ? ' (up = in)' : ''} · ${this.keyFor('select') || 'Esc'} or Esc returns to Select`);
      this.renderViewButtons?.();
    },
    selectHint() {
      return this.keyPreset() === 'fusion'
        ? 'Select: click a face or edge · double-click a part for all of it · drag a box (→ inside only, ← touching) · Ctrl/Shift adds · Delete removes parts'
        : 'Select: click a face or edge · double-click a part for all of it · drag a box (→ window, ← crossing) · Ctrl adds, Shift toggles · Delete removes parts';
    },

    // ======================================================== selection
    // parts (component indices) the current selection touches; whole = only parts selected entirely
    selParts(whole = false) {
      const md = this.vp.meshData; if (!md) return [];
      const S = new Set(), F = new Set(this.sel.faces);
      for (const f of this.sel.faces) S.add(md.faceBody[f]);
      for (const x of this.sel.edges) if (md.edgeBody) S.add(md.edgeBody[x]);
      for (const b of this.bodySel || []) S.add(b);
      let out = [...S].filter((b) => b >= 0 && b < md.bodies.length);
      if (whole) out = out.filter((b) => (this.bodySel || []).includes(b) || [...md.faceBody].every((x, k) => x !== b || F.has(k)));
      return out.sort((a, b) => a - b);
    },
    selectParts(parts, add = false) {
      const md = this.vp.meshData; if (!md) return;
      const S = new Set(parts);
      const faces = [...md.faceBody].map((x, k) => (S.has(x) ? k : -1)).filter((k) => k >= 0);
      if (add) { const F = new Set(this.sel.faces); faces.forEach((f) => F.add(f)); this.sel = { faces: [...F], edges: this.sel.edges }; } else this.sel = { faces, edges: [] };
      this.bodySel = [...new Set([...(add ? this.bodySel || [] : []), ...parts])];
      this.updateHighlight(); this.renderBodies?.(); this.updateSelHint();
    },
    selectAll() { const md = this.vp.meshData; if (md) this.selectParts(md.bodies.map((_, i) => i)); },
    partsHint() {
      const parts = this.selParts(true); if (!parts.length) return '';
      const names = this.doc.bodyNames || [];
      return `${parts.length === 1 ? names[parts[0]] || `Part ${parts[0] + 1}` : `${parts.length} parts`} selected — ${this.keyFor('move') || 'M'} Move · ${this.keyFor('rotate') || 'Q'} Rotate · ${this.keyFor('scale') || 'S'} Scale · Delete removes`;
    },
    deleteSelection() {
      if (this.mode !== 'model') return;
      if (this.treeSel && !this.sel.faces.length && !this.sel.edges.length && !(this.bodySel || []).length) { this.deleteFeature(this.treeSel); return; }
      const parts = this.selParts(true);
      if (!parts.length) {
        if (this.treeSel) { this.deleteFeature(this.treeSel); return; }
        if (this.sel.faces.length || this.sel.edges.length) this.toast('Delete removes whole parts — double-click a part (or drag a box round it) to select all of it');
        return;
      }
      const f = { id: newId('f'), type: 'delete', name: this.nextName('delete'), bodies: parts };
      this.insertFeature(f); this.sel = { faces: [], edges: [] }; this.bodySel = []; this.setHint(''); this.commit();
      this.toast(`Deleted ${parts.length} part${parts.length > 1 ? 's' : ''} — Ctrl+Z to undo`);
    },
    // double-click: select the whole part under the cursor (SketchUp / Fusion)
    dblSelect(e) {
      const p = this.vp.pick(e, { edges: false });
      if (!p) return;
      const b = this.vp.meshData.faceBody[p.index];
      this.selectParts([b], e.ctrlKey || e.metaKey || e.shiftKey);
      this.setHint(this.partsHint());
    },
    // ---- window / crossing selection box
    boxDown(e) {
      if (this.mode !== 'model' || e.button !== 0 || this.vp.cam.leftButtonNav || this.vp.cam.navTool) return;
      this._box = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, on: false, add: e.ctrlKey || e.metaKey, toggle: e.shiftKey };
    },
    boxMove(e) {
      const b = this._box; if (!b) return false;
      b.x1 = e.clientX; b.y1 = e.clientY;
      if (!b.on && Math.hypot(b.x1 - b.x0, b.y1 - b.y0) < 5) return true;
      b.on = true;
      if (!this._boxEl) { this._boxEl = el('div', { class: 'selbox' }); this.vp.container.append(this._boxEl); }
      const r = this.vp.container.getBoundingClientRect(), cross = b.x1 < b.x0;
      Object.assign(this._boxEl.style, { display: 'block', left: `${Math.min(b.x0, b.x1) - r.left}px`, top: `${Math.min(b.y0, b.y1) - r.top}px`, width: `${Math.abs(b.x1 - b.x0)}px`, height: `${Math.abs(b.y1 - b.y0)}px` });
      this._boxEl.classList.toggle('cross', cross);
      return true;
    },
    boxUp() {
      const b = this._box; this._box = null;
      if (this._boxEl) this._boxEl.style.display = 'none';
      if (!b || !b.on) return false;
      this._boxJust = true; setTimeout(() => (this._boxJust = false), 0);
      const r = this.vp.container.getBoundingClientRect();
      const x0 = Math.min(b.x0, b.x1) - r.left, x1 = Math.max(b.x0, b.x1) - r.left, y0 = Math.min(b.y0, b.y1) - r.top, y1 = Math.max(b.y0, b.y1) - r.top;
      const cross = b.x1 < b.x0;
      const tris = this.vp.faceScreenTris(); if (!tris) return true;
      const inside = ([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
      const hit = [];
      for (const [f, arr] of tris) {
        if (!arr.length) continue;
        // window: every corner inside · crossing: any triangle overlapping the box
        if (cross ? arr.some((t) => triRect(t, x0, y0, x1, y1)) : arr.every((t) => t.every(inside))) hit.push(f);
      }
      let F = new Set(b.add || b.toggle ? this.sel.faces : []);
      for (const f of hit) { if (b.toggle && F.has(f)) F.delete(f); else F.add(f); }
      this.sel = { faces: [...F], edges: b.add || b.toggle ? this.sel.edges : [] };
      this.bodySel = this.selParts(true);
      this.updateHighlight(); this.renderBodies?.();
      const whole = this.partsHint();
      if (whole) this.setHint(whole); else this.updateSelHint();
      return true;
    },

    // ======================================================== Move / Rotate / Scale
    startXform(kind) {
      if (this.mode !== 'model' && this.mode !== 'tool') return;
      if (this.mode === 'tool') this.endTool();
      if (!this.vp.meshData) { this.toast('There is nothing to move yet — draw something and Push/Pull it'); return; }
      const parts = this.selParts(true);
      const pre = parts.length ? parts : this.selParts(false);
      this.mode = 'tool';
      this.xf = { kind, bodies: pre.length ? pre : null, step: 0, copy: false, lock: null, pts: [], last: null };
      this.vp.cam.leftButtonNav = false;
      this.showVCB();
      this.renderRibbon();
      this.xfHint();
    },
    xfHint() {
      const x = this.xf; if (!x) return;
      const pick = x.bodies ? '' : ' (on the part to move)';
      const arrows = 'arrow keys lock an axis (→ red X, ← green Y, ↑ blue Z)';
      const copy = `Ctrl toggles copy${x.copy ? ' (ON)' : ''}`;
      const t = {
        move: ['Move: click the point to move from' + pick, `Move: click where it goes · ${arrows} · ${copy} · type a distance or x,y,z`],
        rotate: [`Rotate: click the centre of rotation${pick} · axis ${x.lock == null ? 'follows the face under the cursor' : `locked to ${'XYZ'[x.lock]}`} (buttons or ${arrows})${x.bodies ? ' · or type an angle to turn it about its own centre' : ''}`, `Rotate: click the start of the angle · axis ${'XYZ'[x.lock] || 'from the face'} — change it with the X / Y / Z buttons or arrow keys`, `Rotate: click the end of the angle · snaps to 15° (Alt: free) · X / Y / Z buttons or arrows change the axis · ${copy} · type an angle`],
        scale: ['Scale: click the point that stays put' + pick, 'Scale: click a reference point to drag', 'Scale: click to finish · type a factor (2, 50%) or a length (40mm)'],
      }[x.kind];
      this.setHint(`${t[Math.min(x.step, t.length - 1)]}${x.last ? ' · after a copy: type x5 for 5 copies or /5 to divide' : ''} · Esc cancels`);
      if (this._vcb) this._vcb.label.textContent = { move: 'Distance', rotate: 'Angle', scale: 'Scale' }[x.kind] + (x.last ? ' / copies' : '');
      this.axisButtons();
    },
    // X / Y / Z (and Auto) buttons next to the measurements box while rotating or moving
    axisButtons() {
      const x = this.xf, vcb = this._vcb?.box;
      if (!vcb) return;
      let bar = vcb.querySelector('.vcb-axes');
      if (!x || (x.kind !== 'rotate' && x.kind !== 'move')) { bar?.remove(); return; }
      if (!bar) { bar = el('span', { class: 'vcb-axes' }); vcb.prepend(bar); }
      bar.innerHTML = '';
      const opts = [[null, x.kind === 'rotate' ? 'Auto' : 'Free'], [0, 'X'], [1, 'Y'], [2, 'Z']];
      for (const [v, t] of opts) {
        const b = el('button', { class: `ax${v == null ? '' : ' ax' + 'xyz'[v]}${x.lock === v ? ' on' : ''}`, text: t, title: v == null ? (x.kind === 'rotate' ? 'Axis from the face under the cursor (flat ground: Z)' : 'No axis lock') : `${x.kind === 'rotate' ? 'Rotate about' : 'Move along'} the ${'XYZ'[v]} axis` });
        b.addEventListener('pointerdown', (ev) => ev.preventDefault());
        b.addEventListener('click', (ev) => { ev.stopPropagation(); this.setAxisLock(v); });
        bar.append(b);
      }
    },
    setAxisLock(v) {
      const x = this.xf; if (!x) return;
      x.lock = v;
      // rotating: the axis can change after the centre is clicked — the angle restarts on the new plane
      if (x.kind === 'rotate' && x.step >= 1) {
        x.axis = v == null ? x.axis0 || x.axis : AX[v];
        if (x.step === 2 && x.ref) { const d = V.sub(x.ref, V.mul(x.axis, V.dot(x.ref, x.axis))); if (V.len(d) > 1e-6) x.ref = V.norm(d); else x.step = 1; }
        if (x.bodies) this.vp.setBodyMotion(x.bodies, null); this.vp.setGhostCopies(null); x.moved = false; x.angle = 0;
      }
      this.toast(v == null ? (x.kind === 'rotate' ? 'Axis: from the face under the cursor' : 'Axis unlocked') : `${x.kind === 'rotate' ? 'Rotating about' : 'Locked to'} the ${AXNAME[v]} axis (${'XYZ'[v]})`);
      this.xfHint();
      if (this._lastXfEv) this.xfMove(this._lastXfEv);
      else if (x.kind === 'rotate' && x.step >= 1) this.xfProtractor(x.pts[0], x.axis, x.ref || null);
    },
    // centre (bottom centre for `bottom`) of the bounding box of some parts
    partsAnchor(parts, bottom) {
      const md = this.vp.meshData; let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const b of parts) { const bb = md?.bodies?.[b]?.bounds; if (!bb) continue; lo = lo.map((v, i) => Math.min(v, bb[0][i])); hi = hi.map((v, i) => Math.max(v, bb[1][i])); }
      if (!isFinite(lo[0])) return null;
      const c = lo.map((v, i) => (v + hi[i]) / 2); if (bottom) c[2] = lo[2];
      return c.map(r6);
    },
    // ---- copy / paste parts (Ctrl+C / Ctrl+V): a paste is a Move copy that follows the cursor
    copyParts() {
      if (this.mode !== 'model' && this.mode !== 'tool') return;
      const md = this.vp.meshData;
      let parts = this.selParts(true); if (!parts.length) parts = this.selParts(false);
      if (!md || !parts.length) { this.toast('Select the parts to copy first — double-click a part, drag a box or press Ctrl+A — then Ctrl+C'); return; }
      this._clip = { parts: parts.map((b) => ({ i: b, sig: this.partSig(b) })) };
      this.toast(`Copied ${parts.length} part${parts.length > 1 ? 's' : ''} — Ctrl+V pastes a copy you place with a click`);
    },
    partSig(b) { const B = this.vp.meshData?.bodies?.[b]; return B ? [B.volume, ...B.bounds.flat()].map((v) => Math.round(v * 1000) / 1000).join(',') : ''; },
    pasteParts() {
      if (this.mode !== 'model' && this.mode !== 'tool') return;
      const md = this.vp.meshData, clip = this._clip;
      if (!clip) { this.toast('Nothing copied yet — select parts and press Ctrl+C'); return; }
      // the copied parts are found again by shape and place (indices change when parts are added or deleted)
      const found = [];
      for (const c of clip.parts) {
        let i = md && this.partSig(c.i) === c.sig ? c.i : -1;
        if (i < 0 && md) i = md.bodies.findIndex((_, k) => this.partSig(k) === c.sig);
        if (i >= 0 && !found.includes(i)) found.push(i);
      }
      if (!found.length) { this.toast('The copied part has changed or was deleted — select it and copy it again', 'warn'); return; }
      if (this.mode === 'tool') this.endTool();
      this.startXform('move');
      const x = this.xf; x.bodies = found; x.copy = true; x.paste = true;
      x.pts = [this.partsAnchor(found, true)]; x.step = 1;
      this.selectParts(found);
      this.xfHint();
      this.setHint(`Paste: the copy follows the cursor (by its bottom centre) — click to place it · type x,y,z for an exact offset · ${found.length < clip.parts.length ? 'some copied parts no longer exist · ' : ''}Esc cancels`);
    },
    endTool() {
      if (this.mode !== 'tool') return;
      const x = this.xf, er = this.eraser, of = this.offsetT;
      if (x?.bodies && !x.committed) { this.vp.setBodyMotion(x.bodies, null); }
      this.vp.setGhostCopies(null);
      this.vp.setMeasure(null); this.vp.setLabels([]); this.vp.setCursorPoint(null);
      this.xf = null; this.eraser = null; this.offsetT = null;
      this.mode = 'model';
      this.vp.cam.leftButtonNav = !!this.settings.leftOrbit;
      this.vp.dom.style.cursor = '';
      this.hideVCB();
      this.hover = { face: -1, edge: -1 }; this.updateHighlight();
      this.setHint(''); this.renderRibbon();
      void er; void of;
    },
    // the part under the cursor when nothing was selected (SketchUp moves what you click on)
    xfPickBodies(e) {
      const p = this.vp.pick(e, { edges: true });
      if (!p) return null;
      const md = this.vp.meshData;
      const b = p.kind === 'face' ? md.faceBody[p.index] : md.edgeBody ? md.edgeBody[p.index] : 0;
      return [b];
    },
    // inference point with SketchUp's axis snapping: locked axis, else on-axis within 10 px
    xfPoint(e, from) {
      const x = this.xf;
      // restore the moving parts so the cursor does not snap to the moving copy itself
      if (x.moved) { this.vp.setBodyMotion(x.bodies, null); x.moved = false; }
      if (from && x.lock != null) return { point: this.vp.snapPoint(e, { axis: { o: from, n: AX[x.lock] } }).point, snap: `on ${AXNAME[x.lock]} axis`, axis: x.lock };
      const h = this.vp.snapPoint(e, { from }); if (!h) return null;
      if (from && !/corner|midpoint|centre|marker|guide/.test(h.snap || '')) {
        const r = this.vp.dom.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        let best = null, bd = 12;
        for (let k = 0; k < 3; k++) {
          const t = this.vp.axisParam(e, from, AX[k]); if (t == null) continue;
          const q = V.add(from, V.mul(AX[k], t)), [sx, sy] = this.vp.toScreen(q), d = Math.hypot(sx - mx, sy - my);
          if (d < bd) { bd = d; best = { point: q.map(r6), snap: `on ${AXNAME[k]} axis`, axis: k }; }
        }
        if (best) return best;
      }
      return h;
    },
    xfMove(e) {
      const x = this.xf; if (!x) return;
      this._lastXfEv = e;
      const a = x.pts[0];
      if (x.step === 0) {
        const h = this.xfPoint(e, null);
        this.vp.setCursorPoint(h?.point || null);
        this.vp.setLabels(h ? [{ p: h.point, text: h.snap, cls: 'meas live' }] : []);
        if (x.kind === 'rotate' && h) this.xfProtractor(h.point, this.xfAxisAt(e), null);
        if (!x.bodies) { const p = this.vp.pick(e, { edges: false }); const f = p ? p.index : -1; if (f !== this.hover.face) { this.hover = { face: f, edge: -1 }; this.updateHighlight(); } }
        this.vp.dom.style.cursor = 'crosshair';
        return;
      }
      if (x.kind === 'move') {
        const h = this.xfPoint(e, a); if (!h) return;
        x.cur = h.point; x.curSnap = h.snap;
        this.xfPreview({ dx: h.point[0] - a[0], dy: h.point[1] - a[1], dz: h.point[2] - a[2] }, [a, h.point], h.axis);
        const d = V.dist(a, h.point);
        this.vp.setLabels([{ p: h.point, text: `${fmt(d, 2)} mm · ${h.snap}`, cls: 'meas live' }]);
        this.setVCB(fmt(d, 2));
        return;
      }
      if (x.kind === 'rotate') {
        const hit = this.vp.rayPlane(e, a, x.axis); if (!hit) return;
        let p = hit.point;
        // corners and edges of other geometry still count when they lie on the protractor plane
        const s = this.vp.snapPoint(e, {}); if (s && /corner|midpoint|centre/.test(s.snap) && Math.abs(V.dot(V.sub(s.point, a), x.axis)) < 1e-6 * Math.max(1, V.len(a))) p = s.point;
        const dir = V.sub(p, a); const dd = V.sub(dir, V.mul(x.axis, V.dot(dir, x.axis)));
        if (V.len(dd) < 1e-9) return;
        if (x.step === 1) { x.cur = p; this.xfProtractor(a, x.axis, dd); this.vp.setLabels([{ p, text: 'start of the angle', cls: 'meas live' }]); return; }
        const r0 = x.ref, r1 = V.norm(dd);
        let ang = Math.atan2(V.dot(x.axis, V.cross(r0, r1)), V.dot(r0, r1)) / D2R;
        if (!e.altKey) { const sn = Math.round(ang / 15) * 15; if (Math.abs(sn - ang) < 3) ang = sn; }
        ang = Math.round(ang * 100) / 100;
        x.angle = ang;
        this.xfProtractor(a, x.axis, r0, r1);
        this.xfPreview({ pivot: a, axis: x.axis, angle: ang }, null);
        this.vp.setLabels([{ p, text: `${fmt(ang, 2)}°`, cls: 'meas live' }]);
        this.setVCB(fmt(ang, 2));
        return;
      }
      if (x.kind === 'scale') {
        if (x.step === 1) {
          const h = this.xfPoint(e, a); if (!h) return;
          x.cur = h.point;
          this.vp.setMeasure({ points: [a, h.point], live: [a, h.point] });
          this.vp.setLabels([{ p: h.point, text: `reference ${fmt(V.dist(a, h.point), 2)} mm · ${h.snap}`, cls: 'meas live' }]);
          return;
        }
        const ref = x.pts[1], L = V.dist(a, ref), n = V.norm(V.sub(ref, a));
        const t = this.vp.axisParam(e, a, n); if (t == null) return;
        let k = t / L; if (!e.altKey) k = Math.round(k * 100) / 100;
        if (k <= 0.001) k = 0.01;
        x.factor = k;
        const q = V.add(a, V.mul(n, t));
        this.xfPreview({ pivot: a, scale: k * 100 }, [a, q]);
        this.vp.setLabels([{ p: q, text: `× ${fmt(k, 3)}  (${fmt(L * k, 2)} mm)`, cls: 'meas live' }]);
        this.setVCB(fmt(k, 3));
      }
    },
    xfAxisAt(e) {
      const x = this.xf;
      if (x.lock != null) return AX[x.lock];
      const p = this.vp.pick(e, { edges: false });
      if (p && p.kind === 'face') { const fi = this.vp.meshData.faceInfo[p.index]; if (fi.planar && fi.n) return fi.n; }
      return [0, 0, 1];
    },
    // protractor: a circle on the rotation plane, plus the start and current spokes
    xfProtractor(c, n, r0, r1) {
      const k = this.vp.cam.unitsPerPixel * 55;
      const u = V.norm(Math.abs(n[2]) < 0.9 ? V.cross(n, [0, 0, 1]) : V.cross(n, [1, 0, 0])), w = V.cross(n, u);
      const ring = [];
      for (let i = 0; i <= 48; i++) { const t = (i / 48) * 2 * Math.PI; ring.push(V.add(c, V.add(V.mul(u, Math.cos(t) * k), V.mul(w, Math.sin(t) * k)))); }
      const lines = [];
      for (let i = 0; i < 24; i++) { const t = (i / 24) * 2 * Math.PI, d = V.add(V.mul(u, Math.cos(t)), V.mul(w, Math.sin(t))); lines.push([V.add(c, V.mul(d, k * 0.86)), V.add(c, V.mul(d, k))]); }
      if (r0) lines.push([c, V.add(c, V.mul(V.norm(r0), k * 1.6))]);
      if (r1) lines.push([c, V.add(c, V.mul(r1, k * 1.6))]);
      const ai = n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs)));
      this.vp.setMeasure({ points: [c], live: ring, lines, liveColor: Math.abs(n[ai]) > 0.999 ? AXCOL[ai] : undefined });
    },
    // preview one step (and copies) of the transformation
    xfPreview(step, rubber, axis) {
      const x = this.xf;
      const m = stepMatrix(step);
      x.stepNow = step;
      if (x.copy) {
        this.vp.setBodyMotion(x.bodies, null); x.moved = false;
        const mats = []; let acc = new THREE.Matrix4();
        for (let i = 0; i < (x.arr || 1); i++) { acc = m.clone().multiply(acc); mats.push(acc.clone()); }
        this.vp.setGhostCopies(x.bodies, mats);
      } else {
        this.vp.setGhostCopies(null);
        this.vp.setBodyMotion(x.bodies, m); x.moved = true;
      }
      if (rubber) this.vp.setMeasure({ points: rubber, live: rubber, liveColor: axis != null ? AXCOL[axis] : undefined });
    },
    xfClick(e) {
      const x = this.xf; if (!x) return;
      if (x.step === 0) {
        if (!x.bodies) {
          x.bodies = this.xfPickBodies(e);
          if (!x.bodies) { this.toast('Click on a part — or select parts first (click, double-click or drag a box)'); return; }
          this.selectParts(x.bodies);
        }
        const h = this.xfPoint(e, null); if (!h) return;
        x.pts = [h.point]; x.step = 1; x.last = null;
        if (x.kind === 'rotate') { x.axis = V.norm(this.xfAxisAt(e)); x.axis0 = x.axis; }
        this.hover = { face: -1, edge: -1 }; this.updateHighlight();
        this.xfHint(); this.xfMove(e);
        return;
      }
      if (x.kind === 'move') { if (x.stepNow) this.xfCommit(x.stepNow); return; }
      if (x.kind === 'rotate') {
        if (x.step === 1) { const d = V.sub(x.cur || x.pts[0], x.pts[0]); const dd = V.sub(d, V.mul(x.axis, V.dot(d, x.axis))); if (V.len(dd) < 1e-9) return; x.ref = V.norm(dd); x.step = 2; this.xfHint(); return; }
        if (x.angle) this.xfCommit({ pivot: x.pts[0].map(r6), axis: x.axis.map(r6), angle: x.angle });
        return;
      }
      if (x.kind === 'scale') {
        if (x.step === 1) { if (!x.cur || V.dist(x.cur, x.pts[0]) < 1e-6) return; x.pts.push(x.cur); x.step = 2; this.xfHint(); return; }
        if (x.factor && Math.abs(x.factor - 1) > 1e-9) this.xfCommit({ pivot: x.pts[0].map(r6), scale: r6(x.factor * 100) });
      }
    },
    // press-drag-release works like click-click (both SketchUp and Fusion allow it)
    xfDown(e) { if (this.xf && e.button === 0) this._xfDown = { x: e.clientX, y: e.clientY, step: this.xf.step }; },
    xfUp(e) {
      const d = this._xfDown; this._xfDown = null;
      if (!d || !this.xf || e.button !== 0) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 && this.xf.step === d.step + 1) { this._xfSkipClick = true; setTimeout(() => (this._xfSkipClick = false), 0); this.xfClick(e); }
    },
    xfCommit(step) {
      const x = this.xf;
      const f = { id: newId('f'), type: 'move', name: this.nextName('move'), bodies: [...x.bodies], dx: r6(step.dx || 0), dy: r6(step.dy || 0), dz: r6(step.dz || 0) };
      if (step.angle) Object.assign(f, { pivot: step.pivot, axis: step.axis, angle: step.angle });
      if (step.scale) Object.assign(f, { pivot: step.pivot, scale: step.scale });
      if (x.copy) f.copies = x.arr || 1; else f.join = true;
      f.name = x.copy ? `${{ move: 'Copy', rotate: 'Rotate copy', scale: 'Scale copy' }[x.kind]} ${this.doc.features.filter((g) => g.type === 'move').length + 1}` : `${{ move: 'Move', rotate: 'Rotate', scale: 'Scale' }[x.kind]} ${this.doc.features.filter((g) => g.type === 'move').length + 1}`;
      this.insertFeature(f);
      this._xfPending = { bodies: x.bodies };
      this.vp.setMeasure(null); this.vp.setLabels([]);
      const copy = x.copy, nb = this.vp.meshData?.bodies?.length || 0;
      this.commit();
      // stay in the tool (SketchUp): the moved parts stay selected for the next move; copies can become arrays
      this.xf = { kind: x.kind, bodies: copy ? null : x.bodies, step: 0, copy: false, lock: null, pts: [], last: copy ? { id: f.id, nb, n: f.copies } : null };
      if (copy) this.sel = { faces: [], edges: [] }, this.bodySel = [];
      this.setVCB('');
      this.xfHint();
      this.toast(copy ? 'Copied — type x5 and Enter for 5 copies, or /5 to divide the distance' : `${{ move: 'Moved', rotate: 'Rotated', scale: 'Scaled' }[x.kind]} — it is a ${TYPE('move')} step in the history you can edit`);
    },
    xfAfterRebuild() {
      const p = this._xfPending; this._xfPending = null;
      if (this.vp._motion && this.vp._motion.md === this.vp.meshData) this.vp.setBodyMotion(this.vp._motion.body, null);
      this.vp.setGhostCopies(null);
      const last = this.doc.features[this.doc.features.length - 1], j = last?.type === 'move' && last.join ? this.results[last.id]?.info?.joined : 0;
      if (p && j) {
        // the moved part became one with what it now touches: indices changed, so select nothing
        if (this.xf) this.xf.bodies = null;
        this.bodySel = []; this.sel = { faces: [], edges: [] }; this.updateHighlight(); this.renderBodies?.(); this.updateSelHint();
        this.toast(`Joined to the part it now touches${j > 1 ? ` (${j} joins)` : ''}`, 'info', 7000, { label: 'Keep separate', fn: () => {
          const f = this.doc.features.find((g) => g.id === last.id); if (!f || !f.join) return;
          delete f.join; this.commit(); this.toast('Kept as separate parts');
        } });
        return;
      }
      if (p && this.xf && this.xf.bodies) this.selectParts(this.xf.bodies);
    },
    // typed value (measurements box)
    xfTyped(s) {
      const x = this.xf; if (!x) return false;
      const v = parseVCB(s);
      if (!v) { this.toast(`“${s}” is not a value I understand — e.g. 25, 10,0,5, x4, /4, 2, 50%`); return false; }
      if ((v.kind === 'array' || v.kind === 'divide') && x.last) {
        const f = this.doc.features.find((g) => g.id === x.last.id); if (!f) return false;
        const n = Math.max(1, Math.min(200, v.n));
        if (v.kind === 'divide') { const k = (f.copies || 1) / n; for (const q of ['dx', 'dy', 'dz']) f[q] = r6((f[q] || 0) * k); if (f.angle) f.angle = r6(f.angle * k); }
        f.copies = n; x.last.n = n;
        this.commit(); this.toast(`${n} cop${n > 1 ? 'ies' : 'y'}`);
        return true;
      }
      if (x.step === 0 && x.kind === 'move' && v.kind === 'vector' && (x.bodies || this.selParts(true).length)) {
        x.bodies = x.bodies || this.selParts(true);
        this.xfCommit({ dx: v.v[0], dy: v.v[1], dz: v.v[2] }); return true;
      }
      if (x.kind === 'move' && x.step === 1) {
        if (v.kind === 'vector') { this.xfCommit({ dx: v.v[0], dy: v.v[1], dz: v.v[2] }); return true; }
        const d = v.kind === 'length' || v.kind === 'number' ? v.v : null;
        const dir = x.cur ? V.sub(x.cur, x.pts[0]) : null;
        if (d == null || !dir || V.len(dir) < 1e-9) { this.toast('Move the mouse to show the direction, then type the distance'); return false; }
        const u = V.mul(V.norm(dir), d);
        this.xfCommit({ dx: u[0], dy: u[1], dz: u[2] }); return true;
      }
      if (x.kind === 'rotate' && x.step === 0 && v.kind === 'number' && (x.bodies || this.selParts(true).length)) {
        x.bodies = x.bodies || this.selParts(true);
        const c = this.partsAnchor(x.bodies, false), ax = x.lock == null ? [0, 0, 1] : AX[x.lock];
        this.xfCommit({ pivot: c, axis: ax, angle: v.v }); return true;
      }
      if (x.kind === 'rotate' && x.step === 2 && (v.kind === 'number')) { this.xfCommit({ pivot: x.pts[0].map(r6), axis: x.axis.map(r6), angle: v.v }); return true; }
      if (x.kind === 'scale' && x.step === 2) {
        const L = V.dist(x.pts[0], x.pts[1]);
        const k = v.kind === 'percent' ? v.v / 100 : v.kind === 'length' ? v.v / L : v.kind === 'number' ? v.v : null;
        if (!k || k <= 0) { this.toast('Type a scale factor (2), a percentage (50%) or the new length (40mm)'); return false; }
        this.xfCommit({ pivot: x.pts[0].map(r6), scale: r6(k * 100) }); return true;
      }
      this.toast(x.step === 0 ? 'Click the first point, then type the value' : 'Finish the clicks first — then type the value');
      return false;
    },
    toolKey(e) {
      const k = e.key;
      if (this.xf) {
        const x = this.xf;
        const arrows = { ArrowRight: 0, ArrowLeft: 1, ArrowUp: 2 };
        if (k in arrows) { this.setAxisLock(x.lock === arrows[k] ? null : arrows[k]); return true; }
        if (k === 'ArrowDown') { this.setAxisLock(null); return true; }
        if (k === 'Control') { x.copy = !x.copy; this.xfHint(); if (this._lastXfEv && x.step) this.xfMove(this._lastXfEv); return true; }
        if (k === 'Escape') {
          if (x.paste) { this.endTool(); return true; }
          if (x.step > 0) { if (x.bodies) this.vp.setBodyMotion(x.bodies, null); this.vp.setGhostCopies(null); this.vp.setMeasure(null); this.vp.setLabels([]); x.step = 0; x.pts = []; x.moved = false; this.xfHint(); return true; }
          this.endTool(); return true;
        }
      }
      if (this.eraser && k === 'Escape') { this.endTool(); return true; }
      if (this.offsetT && k === 'Escape') { this.offsetT.step ? this.offsetCancel() : this.endTool(); return true; }
      // digits, comma, x, /, % go to the measurements box (like SketchUp's VCB)
      if (this._vcb && !e.ctrlKey && !e.metaKey && /^[0-9.,\-/*%x"\[\]]$/i.test(k) && (this.xf || this.offsetT?.step)) {
        if (k.toLowerCase() === 'x' && !(this.xf?.last)) return false;
        const i = this._vcb.input; i.focus(); i.value = ''; return false; // the key lands in the box
      }
      return false;
    },

    // ---- the measurements box (bottom right of the view)
    showVCB() {
      if (!this._vcb) {
        const label = el('span', { class: 'lb', text: 'Distance' });
        const input = el('input', { type: 'text', spellcheck: 'false', placeholder: '' });
        const box = el('div', { class: 'vcb', title: 'Measurements: type a value and press Enter (like SketchUp)' }, label, input);
        input.addEventListener('keydown', (ev) => {
          ev.stopPropagation();
          if (ev.key === 'Enter' && this.mode === 'measure' && this.measure) { ev.preventDefault(); this.measure.typed = input.value.trim(); input.value = ''; input.blur(); if (this.measure.typed) this.tapeTyped(); return; }
          if (ev.key === 'Enter') { ev.preventDefault(); const s = input.value; if (this.mode === 'tool' && (this.offsetT ? this.offsetTyped(s) : this.xfTyped(s))) input.value = ''; input.blur(); this.vp.dom.focus?.(); }
          if (ev.key === 'Escape') { input.value = ''; input.blur(); }
        });
        this._vcb = { box, label, input };
      }
      this.vp.container.append(this._vcb.box);
      this._vcb.box.hidden = false;
    },
    hideVCB() { if (this._vcb) { this._vcb.box.hidden = true; this._vcb.box.querySelector('.vcb-axes')?.remove(); } },
    setVCB(t) { if (this._vcb && document.activeElement !== this._vcb.input) this._vcb.input.value = t; },

    // ======================================================== Eraser
    startEraser() {
      if (this.mode !== 'model') return;
      this.clearSel();
      this.mode = 'tool'; this.eraser = { down: false, marked: new Set(), skMarks: [] };
      this.renderRibbon();
      this.setHint('Eraser: click (or drag over) lines you have drawn to remove them, one segment at a time — lines on a solid\'s face heal it into one flat face · also guides and measurements · whole parts: select and press Delete · Esc to finish');
      this.vp.dom.style.cursor = 'not-allowed';
      this.renderAnnotations();
    },
    eraserAt(e) {
      const id = this.vp.annoHit?.(e, 8);
      if (id && id !== '__preview') { this.removeAnnotation(id); return true; }
      return false;
    },
    // a drawn sketch line (shown in the model) under the cursor: {fid, sid, a, b, used}
    eraserSketchHit(e) {
      const r = this.vp.dom.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
      const consumed = this.consumedSketches();
      const refd = new Set(this.doc.features.filter((f) => !f.suppressed).flatMap((f) => [f.sketch, f.profile, f.path, ...(f.sketches || [])]).filter(Boolean));
      const me = this.vp.camera.matrixWorld.elements, view = [-me[8], -me[9], -me[10]], cam = [me[12], me[13], me[14]];
      const fh = this.vp.pick(e, { edges: false });
      const faceDepth = fh?.kind === 'face' ? V.dot(V.sub(fh.point, cam), view) : Infinity;
      let best = null, bd = 8;
      for (const f of this.doc.features) {
        if (f.type !== 'sketch' || f.suppressed || consumed.has(f.id)) continue;
        const sd = this.sketchData[f.id]; if (!sd) continue;
        for (const sh of sd.shapes) {
          const L = sh.lines; if (!L) continue;
          if (f.shapes.find((x) => x.id === sh.id)?.noLine) continue;
          for (let k = 0; k + 5 < L.length; k += 6) {
            const a = [L[k], L[k + 1], L[k + 2]], b = [L[k + 3], L[k + 4], L[k + 5]];
            const [ax, ay] = this.vp.toScreen(a), [bx, by] = this.vp.toScreen(b);
            const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
            const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((mx - ax) * dx + (my - ay) * dy) / l2)) : 0;
            const d = Math.hypot(ax + dx * t - mx, ay + dy * t - my); if (d >= bd) continue;
            const q = V.add(a, V.mul(V.sub(b, a), t));
            if (V.dot(V.sub(q, cam), view) > faceDepth + 0.5) continue; // behind the part
            bd = d; best = { fid: f.id, sid: sh.id, a, b, q, used: refd.has(f.id) };
          }
        }
      }
      return best;
    },
    // remove the segment of a drawn shape that passes through world point q (SketchUp erases one line at a time)
    eraseSketchSegment(fid, sid, q) {
      const f = this.doc.features.find((x) => x.id === fid); if (!f) return false;
      const i0 = f.shapes.findIndex((x) => x.id === sid); if (i0 < 0) return false;
      const sh = f.shapes[i0], fr = this.sketchFrame(f), rel = V.sub(q, fr.o), uv = [V.dot(rel, fr.x), V.dot(rel, fr.y)];
      const num = (v) => (typeof v === 'number' ? v : Number(v));
      let pts = null, closed = false, bul = {};
      if (sh.kind === 'poly' && (sh.points || []).every((p) => Number.isFinite(num(p[0])) && Number.isFinite(num(p[1])))) {
        pts = sh.points.map((p) => [num(p[0]), num(p[1])]); closed = !sh.open; bul = sh.bulges || {};
      } else if (sh.kind === 'rect' && !(num(sh.r) > 0) && [sh.cx, sh.cy, sh.w, sh.h].every((v) => Number.isFinite(num(v)))) {
        const cx = num(sh.cx), cy = num(sh.cy), w = num(sh.w) / 2, h = num(sh.h) / 2, an = (num(sh.angle) || 0) * Math.PI / 180, c = Math.cos(an), sn = Math.sin(an);
        pts = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => [cx + x * c - y * sn, cy + x * sn + y * c]); closed = true;
      }
      const dropC = () => { if (f.constraints) f.constraints = f.constraints.filter((c) => !JSON.stringify(c).includes(`"${sid}"`)); };
      if (!pts || pts.length < 2) { f.shapes.splice(i0, 1); dropC(); return true; }
      const n = pts.length, segs = closed ? n : n - 1;
      let si = 0, sd = Infinity;
      for (let i = 0; i < segs; i++) {
        const a = pts[i], b = pts[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
        const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((uv[0] - a[0]) * dx + (uv[1] - a[1]) * dy) / l2)) : 0;
        const d = Math.hypot(a[0] + dx * t - uv[0], a[1] + dy * t - uv[1]) - (bul[i] ? 1e-6 : 0);
        if (d < sd) { sd = d; si = i; }
      }
      const base = { ...sh }; delete base.radii; delete base.bulges; delete base.w; delete base.h; delete base.r; delete base.angle; delete base.cx; delete base.cy;
      const mk = (P, B) => ({ ...base, id: newId(), kind: 'poly', open: true, points: P.map((p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]), ...(Object.keys(B).length ? { bulges: B } : {}) });
      const out = [];
      if (closed) {
        const order = [...Array(n)].map((_, k) => (si + 1 + k) % n), B = {};
        for (let k = 0; k < n - 1; k++) if (bul[order[k]]) B[k] = bul[order[k]];
        out.push(mk(order.map((k) => pts[k]), B));
      } else {
        const L = pts.slice(0, si + 1), R = pts.slice(si + 1), BL = {}, BR = {};
        for (const [k, v] of Object.entries(bul)) { if (+k < si) BL[k] = v; else if (+k > si) BR[+k - si - 1] = v; }
        if (L.length >= 2) out.push(mk(L, BL)); if (R.length >= 2) out.push(mk(R, BR));
      }
      f.shapes.splice(i0, 1, ...out); dropC();
      return true;
    },
    // body edge under the cursor (index, and whether it is a drawn line inside a flat face)
    eraserEdge(e) {
      const h = this.vp.pick(e, { faces: true, edges: true });
      if (h?.kind !== 'edge') return null;
      const info = this.vp.meshData?.edgeInfo[h.index];
      return info ? { index: h.index, seam: !!info.seam } : null;
    },
    eraserMarkSketch(sk) {
      const E = this.eraser; if (!sk) return;
      const key = `${sk.sid}:${sk.q.map((v) => v.toFixed(3)).join()}`;
      // a line of a drawing already built into the part goes as a whole shape (it is hidden, see eraserUp)
      if (sk.used && E.skMarks.some((m) => m.used && m.fid === sk.fid && m.sid === sk.sid)) return;
      if (E.skMarks.some((m) => m.sid === sk.sid && V.dist(m.a, sk.a) < 1e-6 && V.dist(m.b, sk.b) < 1e-6)) return;
      E.skMarks.push({ ...sk, key }); this.eraserShowMarks();
    },
    eraserShowMarks(hover) {
      const E = this.eraser, live = [];
      for (const m of [...E.skMarks, ...(hover ? [hover] : [])]) {
        if (!m.used) { live.push(m.a, m.b); continue; }
        const L = this.sketchData[m.fid]?.shapes?.find((x) => x.id === m.sid)?.lines; if (!L) continue;
        for (let k = 0; k + 5 < L.length; k += 6) live.push([L[k], L[k + 1], L[k + 2]], [L[k + 3], L[k + 4], L[k + 5]]);
      }
      this.vp.setMeasure(live.length ? { live, liveColor: 0xe5484d } : null);
    },
    eraserMove(e) {
      const E = this.eraser;
      const id = this.vp.annoHit?.(e, 8);
      const sk = id ? null : this.eraserSketchHit(e);
      const ed = id ? null : this.eraserEdge(e);
      this.vp.dom.style.cursor = id || sk || ed?.seam ? 'pointer' : 'not-allowed';
      this.eraserShowMarks(sk);
      if (E.down && sk) this.eraserMarkSketch(sk);
      const he = ed ? ed.index : -1;
      if (he !== this.hover.edge) { this.hover = { face: -1, edge: he }; this.updateHighlight(); }
      if (E.down && id) this.eraserAt(e);
      if (E.down && ed?.seam && !E.marked.has(ed.index)) { E.marked.add(ed.index); this.sel.edges = [...E.marked]; this.updateHighlight(); }
    },
    eraserDown(e) {
      const E = this.eraser; E.down = true;
      const ann = this.vp.annoHit?.(e, 8);
      const sk = ann ? null : this.eraserSketchHit(e);
      const ed = ann ? null : this.eraserEdge(e);
      E.pressEdge = ed; E.pressSketch = sk;
      if (sk) this.eraserMarkSketch(sk);
      if (ed?.seam) { E.marked.add(ed.index); this.sel.edges = [...E.marked]; this.updateHighlight(); }
    },
    eraserUp() {
      const E = this.eraser; E.down = false;
      const marks = E.skMarks; E.skMarks = [];
      this.vp.setMeasure(null);
      let nSk = 0;
      // drawn lines first (one segment each), then lines in the part's faces — one undo step for all of it
      // SketchUp: once a drawing is pushed / pulled its lines are the part's — here the part is rebuilt from
      // that drawing, so its line is hidden (the part stays exactly as it is) rather than taken out
      let nHid = 0;
      for (const m of marks) {
        if (m.used) {
          const sh = this.doc.features.find((x) => x.id === m.fid)?.shapes?.find((x) => x.id === m.sid);
          if (sh && !sh.noLine) { sh.noLine = true; nHid++; }
        } else if (this.eraseSketchSegment(m.fid, m.sid, m.q)) nSk++;
      }
      nSk += nHid;
      if (nSk) {
        // a sketch with nothing left in it and nothing built from it goes too
        const refd = new Set(this.doc.features.filter((f) => !f.suppressed).flatMap((f) => [f.sketch, f.profile, f.path, ...(f.sketches || [])]).filter(Boolean));
        this.doc.features = this.doc.features.filter((f) => !(f.type === 'sketch' && !f.shapes.length && !refd.has(f.id)));
      }
      if (E.marked.size) {
        const edges = [...E.marked].map((i) => this.edgeRef(i)).filter(Boolean);
        E.marked = new Set(); this.sel.edges = [];
        const f = { id: newId('f'), type: 'erase', name: this.nextName('erase'), edges };
        this.insertFeature(f); this.commit();
        this.toast(edges.length + nSk > 1 ? `${edges.length + nSk} lines erased` : 'Line erased — the face is one flat face again');
      } else if (nSk) {
        this.commit(); this.renderSketchLines();
        this.toast(nSk > 1 ? `${nSk} lines erased` : 'Line erased');
      } else if (E.pressEdge && !E.pressEdge.seam) {
        this.toast('That line is a corner of the part, not a line drawn on a face — it cannot be erased (Push/Pull the face instead)');
      }
      E.pressEdge = null; E.pressSketch = null;
    },

    // ======================================================== Offset (F): inset a face's outline into a sketch on it
    startOffset() {
      if (this.mode !== 'model') return;
      if (!this.vp.meshData) { this.toast('Offset works on a flat face of a part — make one first'); return; }
      this.mode = 'tool'; this.offsetT = { step: 0 };
      this.showVCB(); this._vcb.label.textContent = 'Offset';
      this.renderRibbon();
      this.setHint('Offset: click a flat face, move inwards (or out) and click — or type the distance · the outline and its offset are drawn on the face, ready for Push/Pull · Esc cancels');
    },
    offsetMove(e) {
      const o = this.offsetT;
      if (o.step === 0) {
        const p = this.vp.pick(e, { edges: false, planarOnly: true });
        const f = p ? p.index : -1; if (f !== this.hover.face) { this.hover = { face: f, edge: -1 }; this.updateHighlight(); }
        this.vp.dom.style.cursor = p ? 'crosshair' : 'not-allowed';
        return;
      }
      const hit = this.vp.rayPlane(e, o.fr.o, o.fr.n); if (!hit) return;
      const uv = this.uvOf(o.fr, hit.point);
      // signed distance from the outline (positive = inside)
      let best = Infinity;
      const P = o.uv;
      for (let i = 0; i < P.length; i++) {
        const a = P[i], b = P[(i + 1) % P.length], d = [b[0] - a[0], b[1] - a[1]], L2 = d[0] * d[0] + d[1] * d[1] || 1;
        const t = Math.max(0, Math.min(1, ((uv[0] - a[0]) * d[0] + (uv[1] - a[1]) * d[1]) / L2));
        best = Math.min(best, Math.hypot(uv[0] - a[0] - d[0] * t, uv[1] - a[1] - d[1] * t));
      }
      let inside = false;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > uv[1]) !== (P[j][1] > uv[1]) && uv[0] < ((P[j][0] - P[i][0]) * (uv[1] - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0]) inside = !inside;
      let d = inside ? best : -best;
      if (!e.altKey) { const st = [0.1, 0.5, 1, 5].find((s) => s >= this.vp.cam.unitsPerPixel * 4) || 5; d = Math.round(d / st) * st; }
      o.d = d;
      this.offsetPreview(d);
      this.setVCB(fmt(d, 2));
    },
    uvOf(fr, p) { const r = V.sub(p, fr.o); return [V.dot(r, fr.x), V.dot(r, fr.y)]; },
    offsetPreview(d) {
      const o = this.offsetT;
      const toW = (q) => V.add(o.fr.o, V.add(V.mul(o.fr.x, q[0]), V.mul(o.fr.y, q[1])));
      const ins = insetUV(o.uv, d).map(toW);
      this.vp.setMeasure({ live: [...ins, ins[0]], points: [] });
      this.vp.setLabels([{ p: ins[0], text: `offset ${fmt(d, 2)} mm`, cls: 'meas live' }]);
    },
    offsetClick(e) {
      const o = this.offsetT;
      if (o.step === 0) {
        const p = this.vp.pick(e, { edges: false, planarOnly: true });
        if (!p) { this.toast('Click a flat face'); return; }
        const md = this.vp.meshData, fi = md.faceInfo[p.index];
        const loop = faceOutline(md, p.index);
        if (!loop) { this.toast('Could not find that face’s outline'); return; }
        const n = V.norm(fi.n), x = V.norm(Math.abs(n[2]) < 0.9 ? V.cross([0, 0, 1], n) : V.cross(n, [1, 0, 0]).map((v) => -v)), y = V.cross(n, x);
        o.fr = { o: loop[0], n, x, y }; o.face = p.index;
        o.uv = loop.map((q) => this.uvOf(o.fr, q));
        o.step = 1; this.hover = { face: -1, edge: -1 }; this.updateHighlight();
        this.offsetMove(e);
        return;
      }
      if (o.d) this.offsetCommit(o.d);
    },
    offsetTyped(s) {
      const v = parseVCB(s);
      if (!v || (v.kind !== 'number' && v.kind !== 'length')) { this.toast('Type the offset distance (positive = inwards)'); return false; }
      this.offsetCommit(v.v); return true;
    },
    offsetCancel() { this.offsetT = { step: 0 }; this.vp.setMeasure(null); this.vp.setLabels([]); },
    offsetCommit(d) {
      const o = this.offsetT; if (!o?.fr) return;
      const face = o.face;
      this.endTool();
      // a sketch on that face holding the outline and an offset of it (SketchUp's offset leaves a ring area and an inner area)
      this.createSketchOnFace(face, { keepView: true, imprint: true });
      if (!this.session || !this.frame) return;
      // exact: the kernel offsets the face's real edges (arcs stay arcs) and it follows the face
      const f = this.editFeature();
      f.shapes.push({ id: newId(), kind: 'faceoff', face: this.faceRef(face), dist: r6(d), op: 'add' });
      this.session.quick = true;
      this.editor.setTool('select');
      this.editor.solve?.();
      this.sketchChanged();
      this.setHint(`Offset ${fmt(d, 2)} mm drawn on the face · Enter or P to Push/Pull it · Esc to finish`);
    },

    // ======================================================== viewport routing for mode 'tool'
    toolMove(e) {
      if (this.xf) this.xfMove(e);
      else if (this.eraser) this.eraserMove(e);
      else if (this.offsetT) this.offsetMove(e);
    },
    toolClick(e) {
      if (this._xfSkipClick) return;
      if (this.xf) this.xfClick(e);
      else if (this.eraser) this.eraserAt(e);
      else if (this.offsetT) this.offsetClick(e);
    },
    toolDown(e) {
      if (this.xf) this.xfDown(e);
      if (this.eraser && e.button === 0) this.eraserDown(e);
    },
    toolUp(e) {
      if (this.xf) this.xfUp(e);
      if (this.eraser && this.eraser.down) this.eraserUp(e);
    },
  });
  // feature-type name lookup used in toasts
  function TYPE() { return 'Move'; }
}

// keyboard-sheet rows for the active preset
export function presetRows(preset) {
  const K = KEYMAPS[preset] || KEYMAPS.sketchup;
  const fmtKey = (k) => (k === ' ' ? 'Space' : k === 'delete' ? 'Delete' : k.replace('shift+', 'Shift+').replace(/(^|\+)([a-z])$/, (_, p, c) => p + c.toUpperCase()));
  const model = Object.entries(K.model).map(([k, a]) => [fmtKey(k), ACTION_LABEL[a] || a]);
  return { model, mouse: K.mouse, label: K.label };
}
