// 3D cabinet view (Electronics → Power → 3D cabinet): the enclosure, mounting plate, DIN rails,
// ducts, devices and wiring built from the same panel data as the 2D drawing. Device fronts are the
// 2D artwork rendered to textures and refreshed when their live state changes, so breakers show
// ON / TRIPPED, lamps light and contactors pull in. Click a device to operate it (as in 2D); Shift +
// click for its second action (RCD test button, overload reset). The door opens and closes.
// Build mode: pick a part in the library tree and click in the cabinet to fit it — DIN devices only
// clip onto the DIN rails (shown green while placing), plate devices go on the mounting plate, door
// devices on the closed door; drag a device to move it, Delete removes it. Same rules as the 2D editor.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { el } from './forms.js';
import { PTYPES, sizeOf, termPos, makePart } from './powerparts.js';
import { mountProblem } from './panelmount.js';
import { ART_DEFS, partSvg, live, wireHex, wireDia } from './powerart.js';

const DEPTH = { din: 68, plate: 85, door: 28 };
const OP = { mcb: 'toggle', rcbo: 'toggle', rcd: 'toggle', mccb: 'toggle', mpcb: 'toggle', isolator: 'toggle', fuse: 'toggle', tb: 'toggle', changeover: 'cycle', selector: 'cycle', pb: 'press', estop: 'estop', olr: 'reset', switch1: 'toggle', modcont: 'override', pot: 'pot', vfd: 'run', generator: 'genstart' };
const OP2 = { rcd: 'test', rcbo: 'test', mccb: 'test', olr: 'reset', vfd: 'stop', generator: 'genstop' };

export class Cabinet3D {
  constructor(pw) {
    this.pw = pw; this.isOpen = false; this.doorOpen = true; this.mode = 'operate'; this.tex = new Map(); this.sig = new Map(); this.pending = new Set();
    this.host = el('div', { class: 'cab3d', hidden: true });
    this.bar = el('div', { class: 'cab3d-bar' });
    this.tip = el('div', { class: 'cab3d-tip', hidden: true });
    this.empty = el('div', { class: 'cab3d-empty', hidden: true });
    this.host.append(this.bar, this.tip, this.empty);
    pw.canvasWrap.append(this.host);
  }
  open() {
    this.isOpen = true; this.host.hidden = false;
    if (!this.renderer) this.init();
    this.build(); this.fitView(); this.drawBar(); this.loop();
  }
  close() { this.isOpen = false; this.host.hidden = true; cancelAnimationFrame(this._raf); this._raf = null; this.pw.app.renderRibbon(); }
  toggle() { if (this.isOpen) this.close(); else this.open(); this.pw.app.renderRibbon(); }

  init() {
    const R = this.renderer = new THREE.WebGLRenderer({ antialias: true });
    R.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.0;
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
    this.host.prepend(R.domElement);
    const S = this.scene = new THREE.Scene();
    S.background = new THREE.Color(0x2a2f36);
    const pm = new THREE.PMREMGenerator(R); S.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(600, 900, 1400); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900, near: 10, far: 4000 }); key.shadow.bias = -0.0004;
    S.add(key, new THREE.HemisphereLight(0xffffff, 0x445566, 0.5));
    this.cam = new THREE.PerspectiveCamera(35, 1, 5, 20000);
    this.ctl = new OrbitControls(this.cam, R.domElement); this.ctl.enableDamping = true; this.ctl.screenSpacePanning = true;
    this.ray = new THREE.Raycaster(); this.mouse = new THREE.Vector2();
    this.root = new THREE.Group(); S.add(this.root);
    const ro = new ResizeObserver(() => this.resize()); ro.observe(this.host);
    R.domElement.addEventListener('pointerdown', (e) => this.down(e), { capture: true });
    R.domElement.addEventListener('pointerleave', () => { this.tip.hidden = true; this.setGhost(null); });
    R.domElement.addEventListener('pointerup', (e) => this.up(e));
    R.domElement.addEventListener('pointermove', (e) => this.hover(e));
    this.M = {
      steel: new THREE.MeshStandardMaterial({ color: 0xd9dcdf, roughness: 0.55, metalness: 0.15 }),
      plate: new THREE.MeshStandardMaterial({ color: 0xc9a86a, roughness: 0.45, metalness: 0.55 }),
      rail: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.3, metalness: 0.85 }),
      duct: new THREE.MeshStandardMaterial({ color: 0x8c9196, roughness: 0.7 }),
      body: new THREE.MeshStandardMaterial({ color: 0xeceae4, roughness: 0.6 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x33373c, roughness: 0.55 }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0xbfd8e8, roughness: 0.05, transmission: 0.0, transparent: true, opacity: 0.18 }),
      floor: new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.9 }),
      railOk: new THREE.MeshStandardMaterial({ color: 0x9fe8b0, roughness: 0.3, metalness: 0.4, emissive: 0x1f9d45, emissiveIntensity: 0.6 }),
      ghostOk: new THREE.MeshStandardMaterial({ color: 0x33d457, transparent: true, opacity: 0.45, depthWrite: false }),
      ghostBad: new THREE.MeshStandardMaterial({ color: 0xe0302a, transparent: true, opacity: 0.45, depthWrite: false }),
    };
    this.ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.M.ghostOk); this.ghost.visible = false; this.ghost.renderOrder = 5; S.add(this.ghost);
  }
  resize() { if (!this.renderer) return; const w = this.host.clientWidth || 800, h = this.host.clientHeight || 600; this.renderer.setSize(w, h, false); this.renderer.domElement.style.width = '100%'; this.renderer.domElement.style.height = '100%'; this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.dirty = true; }

  // ------------------------------------------------------------------ scene
  encl() { return this.pw.doc.parts.find((p) => p.type === 'encl') || null; }
  build() {
    const doc = this.pw.doc, root = this.root;
    for (const c of [...root.children]) { root.remove(c); c.traverse?.((o) => { if (o.geometry) o.geometry.dispose(); }); }
    this.pick = []; this.faces = new Map(); this.sig.clear(); this.rails = [];
    const E = this.encl();
    this.empty.hidden = !!E;
    this.empty.textContent = 'No cabinet yet. Switch to 🔧 Build, pick an enclosure in the tree on the left (Enclosures & mounting) and click here — it comes with DIN rails and duct.';
    const ew = E ? +E.ew || 600 : 800, eh = E ? +E.eh || 800 : 600, ed = E ? +E.ed || 250 : 250;
    const cx = E ? E.x : 0, cy = E ? E.y : 0;
    this.box = { cx, cy, ew, eh, ed, real: !!E };
    const inside = (p) => Math.abs(p.x - cx) <= ew / 2 + 1 && Math.abs(p.y - cy) <= eh / 2 + 1;
    const X = (x) => x - cx, Y = (y) => -(y - cy);
    // floor shadow catcher
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), this.M.floor); fl.rotation.x = -Math.PI / 2; fl.position.y = -eh / 2 - 200; fl.receiveShadow = true; root.add(fl);
    // enclosure: back, sides, top, bottom (steel, 1.5 mm shown as 3 mm), mounting plate
    const t = 3, add = (g, m, x, y, z, cast = true) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; root.add(o); return o; };
    if (!E) { this.door = null; this.dirty = true; return; }
    add(new THREE.BoxGeometry(ew, eh, t), this.M.steel, 0, 0, -t / 2);
    add(new THREE.BoxGeometry(t, eh, ed), this.M.steel, -ew / 2 - t / 2, 0, ed / 2 - t);
    add(new THREE.BoxGeometry(t, eh, ed), this.M.steel, ew / 2 + t / 2, 0, ed / 2 - t);
    add(new THREE.BoxGeometry(ew + 2 * t, t, ed), this.M.steel, 0, eh / 2 + t / 2, ed / 2 - t);
    add(new THREE.BoxGeometry(ew + 2 * t, t, ed), this.M.steel, 0, -eh / 2 - t / 2, ed / 2 - t);
    add(new THREE.BoxGeometry(ew - 40, eh - 40, 2.5), this.M.plate, 0, 0, 1.5);
    // door on a hinge at the left edge
    this.door = new THREE.Group(); this.door.position.set(-ew / 2 - t, 0, ed);
    const dm = new THREE.Mesh(new THREE.BoxGeometry(ew + 2 * t, eh + 2 * t, 2.5), this.M.steel); dm.position.set(ew / 2 + t, 0, 1.25); dm.castShadow = true; this.door.add(dm);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(16, 90, 22), this.M.dark); handle.position.set(ew + t - 30, 0, 12); this.door.add(handle);
    root.add(this.door); this.setDoor(this.doorOpen, true);
    // contents
    const doorParts = [];
    for (const p of doc.parts) {
      const T = PTYPES[p.type]; if (!T) continue;
      if (T.mount === 'door') { doorParts.push(p); continue; }
      if (p.type === 'encl' || p.type === 'note' || !inside(p)) continue;
      const { w, h } = sizeOf(p);
      if (p.type === 'rail') { const o = add(new THREE.BoxGeometry(+p.len || w, 35, 7.5), this.M.rail, X(p.x), Y(p.y), 2.5 + 3.75); o.userData.part = p.id; this.pick.push(o); this.rails.push(o); this.outline(p, o); continue; }
      if (p.type === 'duct') { const v = p.dir === 'vertical', sz = +p.size || 40, ln = +p.len || 500; const o = add(new THREE.BoxGeometry(v ? sz : ln, v ? ln : sz, 60), this.M.duct, X(p.x), Y(p.y), 2.5 + 30); o.userData.part = p.id; this.pick.push(o); this.outline(p, o); continue; }
      const d = DEPTH[T.mount] || 60, z0 = T.mount === 'din' ? 10 : 2.5;
      this.device(p, w, h, d, X(p.x), Y(p.y), z0, root);
    }
    // door devices: their own positions if drawn on the cabinet, else a neat row low on the door
    let rowX = 60;
    for (const p of doorParts) {
      const { w, h } = sizeOf(p);
      let x, y;
      if (inside(p)) { x = X(p.x) + ew / 2 + t; y = Y(p.y); } else { x = rowX + w / 2; y = -eh / 2 + 110; rowX += w + 25; }
      this.device(p, w, h, DEPTH.door, x, y, 2.5, this.door);
    }
    this.buildWires(inside, X, Y);
    this.dirty = true;
  }
  device(p, w, h, d, x, y, z0, parent) {
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(2, w / 8, h / 8));
    const o = new THREE.Mesh(g, parent === this.door ? this.M.dark : this.M.body); o.position.set(x, y, z0 + d / 2); o.castShadow = true; o.receiveShadow = true;
    o.userData.part = p.id; parent.add(o); this.pick.push(o); this.outline(p, o);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, transparent: true, alphaTest: 0.02 }));
    face.position.set(x, y, z0 + d + 0.3); face.userData.part = p.id; parent.add(face); this.pick.push(face);
    this.faces.set(p.id, face);
    this.refreshFace(p);
  }
  // a yellow frame round selected parts; a red one round DIN devices that are not on a rail
  outline(p, o) {
    const bad = mountProblem(this.pw.doc.parts, p), sel = this.pw.sel.has(p.id);
    if (!bad && !sel) return;
    const ln = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry), new THREE.LineBasicMaterial({ color: sel ? 0xffd23f : 0xff3b30 }));
    ln.position.copy(o.position); ln.scale.setScalar(1.02); ln.userData.part = p.id; o.parent.add(ln);
  }
  buildWires(inside, X, Y) {
    const pw = this.pw, doc = pw.doc;
    const zFront = (p) => { const T = PTYPES[p.type]; return (T.mount === 'din' ? 10 : 2.5) + (DEPTH[T.mount] || 60) + 1; };
    doc.wires.forEach((w, k) => {
      const A = pw.byId(w.a.p), B = pw.byId(w.b.p); if (!A || !B) return;
      if (!inside(A) || !inside(B) || PTYPES[A.type].mount === 'door' || PTYPES[B.type].mount === 'door') return;
      const pts = pw.wirePts(w, k); if (!pts || pts.length < 2) return;
      const za = zFront(A), zb = zFront(B), zd = 40 + (k % 5) * 3;
      const P3 = [new THREE.Vector3(X(pts[0][0]), Y(pts[0][1]), za)];
      pts.slice(1, -1).forEach((q) => P3.push(new THREE.Vector3(X(q[0]), Y(q[1]), zd)));
      P3.push(new THREE.Vector3(X(pts[pts.length - 1][0]), Y(pts[pts.length - 1][1]), zb));
      if (P3.length === 2) P3.splice(1, 0, new THREE.Vector3((P3[0].x + P3[1].x) / 2, (P3[0].y + P3[1].y) / 2, zd));
      const path = new THREE.CurvePath();
      for (let i = 0; i < P3.length - 1; i++) path.add(new THREE.LineCurve3(P3[i], P3[i + 1]));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(8, P3.length * 6), wireDia(w.size) / 2, 6, false), new THREE.MeshStandardMaterial({ color: new THREE.Color(wireHex(w.col)), roughness: 0.45 }));
      tube.castShadow = true; this.root.add(tube);
    });
  }
  // device front = the 2D artwork, redrawn only when what it shows changes
  refreshFace(p) {
    const face = this.faces.get(p.id); if (!face) return;
    const s = this.pw.sim.state(p.id) || {};
    const sig = JSON.stringify([live(p, s), p.on, p.down, p.at, p.pos, p.override, s.en, s.trip, s.lit > 0.2]);
    if (this.sig.get(p.id) === sig || this.pending.has(p.id)) return;
    this.sig.set(p.id, sig); this.pending.add(p.id);
    const { w, h } = sizeOf(p), sc = Math.max(3, Math.min(8, 900 / Math.max(w, h)));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * sc)}" height="${Math.round(h * sc)}" viewBox="${-w / 2} ${-h / 2} ${w} ${h}"><defs>${ART_DEFS}</defs>${partSvg(p, s, { lib: true })}</svg>`;
    const img = new Image();
    img.onload = () => {
      this.pending.delete(p.id);
      const old = face.material.map; const tx = new THREE.Texture(img); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; tx.needsUpdate = true;
      face.material.map = tx; face.material.needsUpdate = true; old?.dispose(); this.dirty = true;
      const lit = live(p, s); face.material.emissive = new THREE.Color(lit.on && (p.type === 'pilot' || p.type === 'lamp') ? 0x555555 : 0x000000); face.material.emissiveMap = lit.on && (p.type === 'pilot' || p.type === 'lamp') ? tx : null;
    };
    img.onerror = () => this.pending.delete(p.id);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
  sync() { if (!this.isOpen) return; for (const p of this.pw.doc.parts) if (this.faces.has(p.id)) this.refreshFace(p); }
  // the panel was edited (parts / wires): rebuild when the structure changed
  refresh() { if (!this.isOpen) return; const k = JSON.stringify([this.pw.doc.parts.map((p) => [p.id, p.type, p.x, p.y, p.ew, p.eh, p.ed, p.len, p.dir, p.size, p.poles, p.ways, p.amps]), this.pw.doc.wires.length, [...this.pw.sel]]); if (k !== this._key) { const had = !!this.box?.real; this._key = k; this.build(); if (!had && this.box.real) this.fitView(); } }

  setDoor(open, now) { this.doorOpen = open; this._doorT = open ? -1.95 : 0; if (now && this.door) this.door.rotation.y = this._doorT; this.dirty = true; }
  fitView() {
    const { ew, eh, ed } = this.box, r = Math.max(ew, eh) * 1.25;
    this.cam.position.set(ew * 0.35, eh * 0.12, ed + r * 1.6); this.ctl.target.set(0, 0, ed / 2); this.ctl.update(); this.dirty = true;
  }
  drawBar() {
    const b = this.bar; b.innerHTML = '';
    const B = (t, fn, on) => { const x = el('button', { class: on ? 'on' : '', text: t }); x.addEventListener('click', fn); b.append(x); };
    B('👆 Operate', () => this.setMode('operate'), this.mode === 'operate');
    B('🔧 Build', () => this.setMode('build'), this.mode === 'build');
    B(this.doorOpen ? '🚪 Close door' : '🚪 Open door', () => { this.setDoor(!this.doorOpen); this.drawBar(); });
    B('⟲ Reset view', () => this.fitView());
    B('✕ Back to 2D', () => this.close());
    const place = this.pw.place?.entry;
    b.append(el('span', { class: 'cab3d-hint', text: this.mode === 'operate' ? 'Click a device to operate it · Shift+click: test / reset · drag to orbit · right-drag to pan'
      : place ? `Placing ${place.label}: ${this.placeRule(place)} · Shift+click keeps placing · Esc stops`
        : 'Pick a part in the tree on the left, then click in the cabinet · click a device to select it, drag to move it, Delete removes it · drag empty space to orbit' }));
  }
  setMode(m) { this.mode = m; if (m === 'operate') { this.pw.place = null; this.pw.renderLib(); this.setGhost(null); } this.drawBar(); this.dirty = true; }
  placeRule(entry) {
    const m = PTYPES[entry.type].mount;
    return { din: 'clip it onto a DIN rail (green)', plate: 'click on the mounting plate', door: 'close the door and click on it', deco: 'click on the mounting plate', field: 'this sits outside the cabinet — place it in the 2D drawing', encl: 'click anywhere' }[m] || '';
  }

  // ------------------------------------------------------------------ building in 3D
  // where on the cabinet the pointer is, in panel millimetres, for a part of this mount type
  panelPoint(e, mount) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.mouse, this.cam);
    const z = mount === 'door' ? this.box.ed + 2.5 : mount === 'din' ? 10 : 2.5;
    const hit = this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), new THREE.Vector3());
    return hit ? { x: hit.x + this.box.cx, y: this.box.cy - hit.y, z } : null;
  }
  // can p go where it is? null = yes, else why not
  fitProblem(p) {
    const T = PTYPES[p.type], { ew, eh, cx, cy, real } = this.box, { w, h } = sizeOf(p);
    if (T.mount === 'field') return `${T.label} sits outside the cabinet — place it in the 2D drawing`;
    if (p.type === 'encl') return real ? `This 3D view builds inside ${this.encl().name}; draw a second cabinet in 2D` : null;
    if (!real) return 'Fit an enclosure first: pick one in the tree under Enclosures & mounting';
    if (T.mount === 'door' && this.doorOpen) return 'Close the door to fit door devices (push buttons, lamps, meters)';
    const m = T.mount === 'door' ? 4 : 20, inX = Math.abs(p.x - cx) + w / 2 <= ew / 2 - m + 0.5, inY = Math.abs(p.y - cy) + h / 2 <= eh / 2 - m + 0.5;
    if (!inX || !inY) return T.mount === 'door' ? 'That is off the edge of the door' : 'That is off the mounting plate';
    if (T.mount === 'plate') {
      // a plate device needs clear plate: not over a DIN rail or another device (ducts can be cut back)
      const a = this.rectOf(p);
      for (const q of this.pw.doc.parts) {
        if (q === p || q.id === p.id || this._drag?.ids.has(q.id)) continue;
        const M = PTYPES[q.type]?.mount; if (!M || ['door', 'field', 'encl'].includes(M) || q.type === 'duct' || q.type === 'note') continue;
        const b = this.rectOf(q);
        if (Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0.5 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.5) return `No room there: ${q.type === 'rail' ? 'a DIN rail' : q.name} is in the way`;
      }
    }
    return mountProblem(this.pw.doc.parts, p);
  }
  rectOf(p) { const { w, h } = sizeOf(p); return [p.x - w / 2, p.y - h / 2, p.x + w / 2, p.y + h / 2]; }
  setGhost(p, bad) {
    const g = this.ghost; if (!g) return;
    if (!p) { if (g.visible) { g.visible = false; this.dirty = true; } this.railGlow(false); return; }
    const T = PTYPES[p.type], { w, h } = sizeOf(p), d = T.mount === 'door' ? 30 : DEPTH[T.mount] || (p.type === 'rail' ? 7.5 : 60);
    const z0 = T.mount === 'door' ? this.box.ed + 2.5 : T.mount === 'din' ? 10 : 2.5;
    g.scale.set(w, h, d); g.position.set(p.x - this.box.cx, this.box.cy - p.y, z0 + d / 2); g.material = bad ? this.M.ghostBad : this.M.ghostOk; g.visible = true;
    this.railGlow(T.mount === 'din'); this.dirty = true;
  }
  railGlow(on) { for (const o of this.rails || []) { const m = on ? this.M.railOk : this.M.rail; if (o.material !== m) { o.material = m; this.dirty = true; } } }
  ghostAt(e) {
    const entry = this.pw.place?.entry; if (!entry) { this.setGhost(null); return null; }
    const T = PTYPES[entry.type], pt = this.panelPoint(e, T.mount); if (!pt) { this.setGhost(null); return null; }
    const p = { ...makePart(entry, 0, 0), id: 'ghost', name: '…' };
    if (p.type === 'encl') { this.setGhost(null); this.tipText(e, this.fitProblem(p) || `Click to fit ${entry.label}`); return { p }; }
    const [x, y] = this.pw.snapPart(p, pt.x, pt.y, new Set()); p.x = x; p.y = y;
    const why = this.fitProblem(p);
    this.setGhost(T.mount === 'field' ? null : p, !!why); this.tipText(e, why || `${entry.label} — click to fit`);
    return { p, why };
  }
  tipText(e, text) {
    const r = this.host.getBoundingClientRect(); this.tip.textContent = text; this.tip.style.left = `${e.clientX - r.left + 14}px`; this.tip.style.top = `${e.clientY - r.top + 10}px`; this.tip.hidden = false;
  }
  placeHere(e) {
    const pw = this.pw, g = this.ghostAt(e); if (!g) return;
    if (g.p.type === 'encl') {
      const why = this.fitProblem(g.p); if (why) { pw.app.toast(why, 'warn'); return; }
      // a new cabinet goes to the right of anything already drawn in 2D
      const xs = pw.doc.parts.map((q) => q.x + sizeOf(q).w / 2), x = xs.length ? Math.ceil((Math.max(...xs) + 100 + g.p.ew / 2) / 10) * 10 : 0;
      const p = pw.addPart(pw.place.entry, x, 0); pw.sel = new Set([p.id]);
      if (!e.shiftKey) { pw.place = null; pw.renderLib(); }
      pw.commit(); this.build(); this.fitView(); this.drawBar(); return;
    }
    if (g.why) { pw.app.toast(g.why, 'warn'); return; }
    const p = pw.addPart(pw.place.entry, g.p.x, g.p.y);
    p.x = g.p.x; p.y = g.p.y;
    const why = this.fitProblem(p);
    if (why) { pw.doc.parts.splice(pw.doc.parts.indexOf(p), 1); pw.app.toast(why, 'warn'); return; }
    pw.sel = new Set([p.id]);
    if (!e.shiftKey) { pw.place = null; pw.renderLib(); this.setGhost(null); }
    pw.commit(); pw.app.renderRibbon(); this.drawBar();
  }
  // drag a device (and what it carries: devices on a moved rail, the overload relay under a contactor)
  dragStart(e, p) {
    const T = PTYPES[p.type], pt = this.panelPoint(e, T.mount);
    if (!pt || p.type === 'encl') return;
    if (T.mount === 'door' && this.doorOpen) { this.pw.app.toast('Close the door to move door devices', 'info'); return; }
    const ids = this.pw.carried(new Set([p.id]), p);
    this.pw.sel = new Set([p.id]); this.pw.render(); this.pw.renderProps(); this.pw.app.renderRibbon();
    this._drag = { id: p.id, mount: T.mount, start: pt, ids, orig: new Map([...ids].map((k) => { const q = this.pw.byId(k); return [k, q ? [q.x, q.y] : null]; })), moved: false };
    this.ctl.enabled = false;
    // the meshes that move with it (moved directly while dragging; the wiring is redrawn on release)
    this._drag.objs = [];
    for (const g of [this.root, this.door]) if (g) for (const c of g.children) if (ids.has(c.userData.part)) this._drag.objs.push([c, c.position.clone()]);
  }
  dragMove(e) {
    const d = this._drag, pt = this.panelPoint(e, d.mount); if (!pt) return;
    const lead = this.pw.byId(d.id), o = d.orig.get(d.id), dx = pt.x - d.start.x, dy = pt.y - d.start.y;
    if (!d.moved && Math.hypot(e.clientX - this._dn[0], e.clientY - this._dn[1]) < 4) return;
    d.moved = true;
    const [sx, sy] = this.pw.snapPart(lead, o[0] + dx, o[1] + dy, d.ids), ddx = sx - o[0], ddy = sy - o[1];
    for (const [k, oo] of d.orig) { const q = this.pw.byId(k); if (q && oo) { q.x = oo[0] + ddx; q.y = oo[1] + ddy; } }
    const why = this.fitProblem(lead); this.tipText(e, why || `${lead.name} — release to fit here`);
    for (const [c, b] of d.objs) c.position.set(b.x + ddx, b.y - ddy, b.z);
    this.setGhost(lead, !!why); this.ghost.visible = !!why; this.railGlow(d.mount === 'din'); this.dirty = true;
  }
  dragEnd() {
    const d = this._drag; this._drag = null; this.ctl.enabled = true; this.setGhost(null); this.tip.hidden = true; if (!d?.moved) return false;
    const lead = this.pw.byId(d.id), why = lead && this.fitProblem(lead);
    if (why) { for (const [k, o] of d.orig) { const q = this.pw.byId(k); if (q && o) { q.x = o[0]; q.y = o[1]; } } this.pw.app.toast(why, 'warn'); this.build(); this.pw.render(); return true; }
    if (!this.pw.revertIfLoose(d.orig)) this.pw.commit();
    this.build();
    return true;
  }

  // ------------------------------------------------------------------ input
  hit(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.mouse, this.cam);
    const h = this.ray.intersectObjects(this.pick, false)[0];
    return h ? this.pw.byId(h.object.userData.part) : null;
  }
  down(e) {
    this._dn = [e.clientX, e.clientY];
    if (e.button !== 0) return;
    if (this.mode === 'build') { if (this.pw.place) { this.ctl.enabled = false; return; } const p = this.hit(e); if (p) this.dragStart(e, p); return; }
    const p = this.hit(e); if (p && OP[p.type] === 'press') { this._press = p; this.ctl.enabled = false; this.pw.operate(p.id, 'press', true); }
  }
  up(e) {
    if (this._drag) { if (this.dragEnd()) return; }
    this.ctl.enabled = true;
    if (this.mode === 'build') {
      if (!this._dn || Math.hypot(e.clientX - this._dn[0], e.clientY - this._dn[1]) > 4 || e.button !== 0) return;
      if (this.pw.place) { this.placeHere(e); return; }
      const p = this.hit(e), pw = this.pw;
      pw.sel = p ? new Set([p.id]) : new Set(); pw.render(); pw.renderProps(); pw.app.renderRibbon(); this.refresh();
      return;
    }
    if (this._press) { this.pw.operate(this._press.id, 'press', false); this._press = null; return; }
    if (!this._dn || Math.hypot(e.clientX - this._dn[0], e.clientY - this._dn[1]) > 4 || e.button !== 0) return;
    const p = this.hit(e); if (!p) return;
    const op = (e.shiftKey && OP2[p.type]) || OP[p.type];
    if (op && op !== 'press') { this.pw.operate(p.id, op, true); this.pw.operate(p.id, op, false); }
    else this.pw.app.toast(`${p.name}: ${PTYPES[p.type].label}`);
  }
  hover(e) {
    if (this._drag) { this.dragMove(e); return; }
    if (this.mode === 'build' && this.pw.place) { if (!e.buttons) this.ghostAt(e); return; }
    this.setGhost(null);
    if (e.buttons) { this.tip.hidden = true; return; }
    const p = this.hit(e);
    this.renderer.domElement.style.cursor = p && (this.mode === 'build' ? p.type !== 'encl' : OP[p.type]) ? (this.mode === 'build' ? 'grab' : 'pointer') : '';
    if (!p) { this.tip.hidden = true; return; }
    const s = this.pw.sim.state(p.id) || {}, l = live(p, s);
    this.tip.textContent = `${p.name} · ${PTYPES[p.type].label}${l.txt ? ` · ${l.txt}` : ''}`;
    const r = this.host.getBoundingClientRect(); this.tip.style.left = `${e.clientX - r.left + 14}px`; this.tip.style.top = `${e.clientY - r.top + 10}px`; this.tip.hidden = false;
  }
  loop() {
    if (!this.isOpen) return;
    this._raf = requestAnimationFrame(() => this.loop());
    const pl = this.pw.place?.entry || null;
    if (pl !== this._pl) { this._pl = pl; if (pl && this.mode !== 'build') this.mode = 'build'; if (!pl) this.setGhost(null); this.drawBar(); }
    const d = this.door; if (d) { const tgt = this._doorT ?? 0; if (Math.abs(d.rotation.y - tgt) > 0.002) { d.rotation.y += (tgt - d.rotation.y) * 0.18; this.dirty = true; } }
    if (this.ctl.update() || this.dirty) { this.dirty = false; this.renderer.render(this.scene, this.cam); }
  }
}

export function installCabinet3D(PowerUI) {
  const P = PowerUI.prototype;
  P.open3d = function () { this.c3d ||= new Cabinet3D(this); this.c3d.toggle(); };
}
