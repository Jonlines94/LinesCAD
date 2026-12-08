// Z-up turntable camera controller for an orthographic camera.
// View direction is (azimuth, elevation); elevation may reach ±90° so plane-aligned sketch
// views (including bottom faces) are exact. Left = rotate, right = pan, wheel = zoom to cursor.
import * as THREE from 'three';

const DEG = Math.PI / 180;
const FAR = 20000;
const FOV = 30;

export class CameraController {
  constructor(dom, onChange) {
    this.dom = dom;
    this.onChange = onChange;
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -FAR, FAR);
    this.persp = new THREE.PerspectiveCamera(FOV, 1, 0.1, FAR);
    this.perspective = false;
    this.target = new THREE.Vector3(0, 0, 0);
    this.az = -60 * DEG;
    this.el = 30 * DEG;
    this.halfH = 60; // half the visible height, mm
    this.rotateEnabled = true;
    this.leftButtonNav = true; // false in sketch mode: left draws, middle pans
    this.preset = 'sketchup'; // mouse scheme: 'sketchup' (middle orbits) | 'fusion' (middle pans)
    this.navTool = null; // 'orbit' | 'pan' | 'zoom': the left button navigates (Orbit / Pan / Zoom tools)
    this.anim = null;
    this._drag = null;
    this._bind();
    this.resize();
    this.update();
  }

  // camera axes for a given az/el
  static basis(az, el) {
    const back = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)); // target → camera
    const right = new THREE.Vector3(-Math.sin(az), Math.cos(az), 0);
    const up = new THREE.Vector3().crossVectors(back, right); // right-handed: right × up = back
    return { back, right, up };
  }

  resize() {
    const w = this.dom.clientWidth || 1, h = this.dom.clientHeight || 1;
    const old = this.aspect, oldW = this._w;
    this.aspect = w / h; this._w = w;
    // a side panel opening/closing changes only the width: keep the same visible width so the part stays in view
    if (old && oldW && w !== oldW && Math.abs(h - (oldW / old)) < 1) this.halfH = Math.max(0.05, this.halfH * old / this.aspect);
    this.update();
  }

  get camera() { return this.perspective ? this.persp : this.ortho; }
  setPerspective(on) { this.perspective = !!on; this.update(); }

  update() {
    const { back, up } = CameraController.basis(this.az, this.el);
    const c = this.ortho;
    c.position.copy(this.target).addScaledVector(back, FAR / 4);
    c.up.copy(up);
    c.lookAt(this.target);
    c.top = this.halfH; c.bottom = -this.halfH;
    c.left = -this.halfH * this.aspect; c.right = this.halfH * this.aspect;
    c.near = 0; c.far = FAR / 2;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    // perspective: same visible height at the target's depth
    const p = this.persp;
    const dist = this.halfH / Math.tan((FOV * Math.PI) / 360);
    p.position.copy(this.target).addScaledVector(back, dist);
    p.up.copy(up);
    p.lookAt(this.target);
    p.aspect = this.aspect;
    p.near = Math.max(dist / 500, 0.01); p.far = dist * 200 + 2000;
    p.updateProjectionMatrix();
    p.updateMatrixWorld();
    this.onChange && this.onChange();
  }

  // world units per screen pixel
  get unitsPerPixel() { return (2 * this.halfH) / (this.dom.clientHeight || 1); }

  // Set a view direction by the outward normal the camera sits on, with an optional screen-up hint.
  viewFrom(n, upHint, animate = true) {
    n = new THREE.Vector3(...n).normalize();
    const el = Math.asin(Math.max(-1, Math.min(1, n.z)));
    let az;
    if (Math.abs(n.z) > 0.9999) {
      // looking straight along Z: azimuth decides which way is up on screen
      const u = upHint ? new THREE.Vector3(...upHint) : new THREE.Vector3(0, 1, 0);
      az = n.z > 0 ? Math.atan2(-u.y, -u.x) : Math.atan2(u.y, u.x);
    } else az = Math.atan2(n.y, n.x);
    this.animateTo({ az, el }, animate);
  }

  animateTo(goal, animate = true) {
    const from = { az: this.az, el: this.el, halfH: this.halfH, target: this.target.clone() };
    const to = {
      az: goal.az ?? this.az, el: goal.el ?? this.el, halfH: goal.halfH ?? this.halfH,
      target: goal.target ? new THREE.Vector3(...goal.target) : this.target.clone(),
    };
    // shortest way round
    let da = to.az - from.az;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    if (!animate) { this.az = from.az + da; this.el = to.el; this.halfH = to.halfH; this.target.copy(to.target); this.update(); return; }
    const t0 = performance.now(), dur = 280;
    cancelAnimationFrame(this.anim);
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      this.az = from.az + da * e;
      this.el = from.el + (to.el - from.el) * e;
      this.halfH = from.halfH + (to.halfH - from.halfH) * e;
      this.target.lerpVectors(from.target, to.target, e);
      this.update();
      if (k < 1) this.anim = requestAnimationFrame(step);
    };
    this.anim = requestAnimationFrame(step);
  }

  // Fit a world-space box [[x,y,z],[x,y,z]] into view.
  fit(bounds, animate = true) {
    if (!bounds) bounds = [[-50, -50, 0], [50, 50, 20]];
    const box = new THREE.Box3(new THREE.Vector3(...bounds[0]), new THREE.Vector3(...bounds[1]));
    const centre = box.getCenter(new THREE.Vector3());
    const { right, up } = CameraController.basis(this.az, this.el);
    let w = 0, h = 0;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(centre);
      w = Math.max(w, Math.abs(p.dot(right))); h = Math.max(h, Math.abs(p.dot(up)));
    }
    // padLeft: pixels covered by a floating panel on the left (lesson panel) — frame the part in the rest
    const W = this.dom.clientWidth || 1, H = this.dom.clientHeight || 1, P = Math.max(0, Math.min(this.padLeft || 0, W / 2));
    const halfH = Math.max(h, w / ((W - P) / H), 1) * 1.25;
    if (P) centre.addScaledVector(right, -(P / 2) * (2 * halfH / H));
    this.animateTo({ target: centre.toArray(), halfH }, animate);
  }

  // NDC from a pointer event
  ndc(ev) {
    const r = this.dom.getBoundingClientRect();
    return new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  }

  _bind() {
    const d = this.dom;
    d.addEventListener('contextmenu', (e) => e.preventDefault());
    d.addEventListener('pointerdown', (e) => {
      let mode = null;
      const rot = this.rotateEnabled ? 'rotate' : 'pan';
      // middle button: SketchUp orbits (Shift pans); Fusion 360 pans (Shift orbits)
      if (e.button === 1) mode = (this.preset === 'fusion') !== e.shiftKey ? 'pan' : rot;
      else if (e.button === 2) mode = e.shiftKey ? rot : 'pan';
      else if (e.button === 0 && this.navTool) mode = this.navTool === 'orbit' ? (e.shiftKey ? 'pan' : rot) : this.navTool === 'zoom' ? 'zoom' : 'pan';
      else if (e.button === 0 && this.leftButtonNav && this.rotateEnabled) mode = e.shiftKey ? 'pan' : 'rotate';
      if (!mode) return;
      if (e.button === 1) {
        e.preventDefault();
        // double middle-click: SketchUp centres the view on the point, Fusion fits the model
        const now = performance.now();
        if (this._lastMid && now - this._lastMid.t < 350 && Math.hypot(e.clientX - this._lastMid.x, e.clientY - this._lastMid.y) < 6) { this._lastMid = null; this.onDoubleMiddle && this.onDoubleMiddle(e); return; }
        this._lastMid = { t: now, x: e.clientX, y: e.clientY };
      }
      this._drag = { mode, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false, button: e.button, id: e.pointerId };
      d.setPointerCapture(e.pointerId);
    });
    d.addEventListener('pointermove', (e) => {
      const g = this._drag; if (!g) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.moved && Math.hypot(dx, dy) < 3) return;
      g.moved = true; g.x = e.clientX; g.y = e.clientY;
      cancelAnimationFrame(this.anim);
      if (g.mode === 'zoom') {
        // Zoom tool: drag up to zoom in, about where the drag started
        const nh = Math.max(0.05, Math.min(5000, this.halfH * Math.exp(dy * 0.006)));
        if (!g.at) g.at = this.ndc({ clientX: g.x0 ?? e.clientX, clientY: g.y0 ?? e.clientY });
        const { right, up } = CameraController.basis(this.az, this.el);
        const k = 1 - nh / this.halfH;
        this.target.addScaledVector(right, g.at.x * this.halfH * this.aspect * k).addScaledVector(up, g.at.y * this.halfH * k);
        this.halfH = nh;
      } else if (g.mode === 'rotate') {
        this.az -= dx * 0.008;
        this.el = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, this.el + dy * 0.008));
      } else {
        const { right, up } = CameraController.basis(this.az, this.el);
        const k = this.unitsPerPixel;
        this.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
      }
      this.update();
    });
    const end = (e) => {
      const g = this._drag; if (!g) return;
      this._drag = null;
      try { d.releasePointerCapture(g.id); } catch { /* */ }
      // a click without movement falls through to the app's click handler
      if (g.moved) { this._suppressClick = true; setTimeout(() => (this._suppressClick = false), 0); }
    };
    d.addEventListener('pointerup', end);
    d.addEventListener('pointercancel', end);
    d.addEventListener('wheel', (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.anim);
      const f = Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 100) * 0.0015);
      // zoom about the cursor: keep the world point under the cursor fixed
      const p = this.ndc(e);
      const { right, up } = CameraController.basis(this.az, this.el);
      const ox = p.x * this.halfH * this.aspect, oy = p.y * this.halfH;
      const nh = Math.max(0.05, Math.min(5000, this.halfH * f));
      const k = 1 - nh / this.halfH;
      this.target.addScaledVector(right, ox * k).addScaledVector(up, oy * k);
      this.halfH = nh;
      this.update();
    }, { passive: false });
  }

  get dragging() { return !!(this._drag && this._drag.moved) || !!this._suppressClick; }
}
