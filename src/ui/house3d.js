// The house plan in 3D: rooms of any shape become floors and walls, storeys stack up by the floor
// height, and every placed device stands where it will be fitted (on the floor, desk, shelf, wall or
// ceiling at its height) with its cable runs along the skirting and up the risers. For planning an
// install before drilling a single hole. Drag a device to move it; click a room or device to edit it
// in the side panel. Built from the same net.house data as the 2D plan.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { el } from './forms.js';
import { spec, MEDIA } from './netmodel.js';
import { devDims } from './homelab.js';
import { ROOM_KINDS, roomsOn, roomPts, roomAt, placeOf, placeable, floorIndex, mountOf, bestSignal, signalWord, snap, roomLabelAt } from './housemodel.js';
import { cableColour } from './cabling.js';

const QCOL = ['#d94a3a', '#e8833a', '#e7c23c', '#8ccf4d', '#2fae5a'];
const WALL_T = 100, OUT_T = 250, SKIRT = 60;

// a text label that keeps its size on screen
function label(text, { size = 26, col = '#1d2530', bg = 'rgba(255,255,255,.88)', h = 0.017 } = {}) {
  const c = document.createElement('canvas'), x = c.getContext('2d');
  x.font = `600 ${size}px system-ui, "Segoe UI", sans-serif`;
  const lines = String(text).split('\n'), w = Math.ceil(Math.max(...lines.map((l) => x.measureText(l).width)) + 20), H = Math.ceil(size * 1.3 * lines.length + 10);
  c.width = w; c.height = H;
  x.font = `600 ${size}px system-ui, "Segoe UI", sans-serif`;
  if (bg) { x.fillStyle = bg; x.beginPath(); x.roundRect(0, 0, w, H, 8); x.fill(); }
  x.fillStyle = col; x.textBaseline = 'top';
  lines.forEach((l, i) => { x.font = `${i ? 500 : 600} ${i ? size * 0.85 : size}px system-ui, "Segoe UI", sans-serif`; x.fillText(l, 10, 5 + i * size * 1.3); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, sizeAttenuation: false, depthTest: false, transparent: true }));
  const sh = h * lines.length; s.scale.set(sh * w / H, sh, 1); s.renderOrder = 10;
  return s;
}

// room edges on one floor without doubles: a wall shared by two rooms (or part of one) is built once
export function floorWalls(h, floor) {
  const segs = [];
  const rooms = roomsOn(h, floor).filter((r) => !ROOM_KINDS[r.kind]?.outside);
  for (const r of rooms) {
    const P = roomPts(r);
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue;
      const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      let free = [[0, L]];
      for (const s of segs) {
        if (Math.abs(u[0] * s.u[1] - u[1] * s.u[0]) > 1e-3) continue; // not parallel
        if (Math.abs((s.a[0] - a[0]) * u[1] - (s.a[1] - a[1]) * u[0]) > 2) continue; // not on the same line
        const t0 = (s.a[0] - a[0]) * u[0] + (s.a[1] - a[1]) * u[1], t1 = (s.b[0] - a[0]) * u[0] + (s.b[1] - a[1]) * u[1];
        const lo = Math.min(t0, t1), hi = Math.max(t0, t1);
        free = free.flatMap(([p, q]) => (hi <= p + 1 || lo >= q - 1 ? [[p, q]] : [[p, Math.min(q, lo)], [Math.max(p, hi), q]].filter(([x, y]) => y - x > 5)));
      }
      for (const [p, q] of free) segs.push({ a: [a[0] + u[0] * p, a[1] + u[1] * p], b: [a[0] + u[0] * q, a[1] + u[1] * q], u, len: q - p });
    }
  }
  // an outside wall has no room (or only the garden) on one side
  for (const s of segs) {
    const m = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2], n = [-s.u[1], s.u[0]];
    const side = (k) => { const r = roomAt(h, floor, m[0] + n[0] * 180 * k, m[1] + n[1] * 180 * k); return r && !ROOM_KINDS[r.kind]?.outside; };
    s.outer = !side(1) || !side(-1);
  }
  return segs;
}

export class House3D {
  constructor(P) {
    this.P = P; this.on = false;
    this.wallMode = 'cut'; this.floorMode = 'upto'; this.labels = true;
    this.host = el('div', { class: 'house3d', hidden: true });
    this.bar = el('div', { class: 'house3d-bar' });
    this.tip = el('div', { class: 'house-tip', hidden: true });
    this.host.append(this.bar, this.tip);
    P.stage.append(this.host);
  }
  get net() { return this.P.net; }
  get house() { return this.P.house; }
  init() {
    const R = this.renderer = new THREE.WebGLRenderer({ antialias: true });
    R.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
    R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
    this.host.prepend(R.domElement);
    const S = this.scene = new THREE.Scene(); S.background = new THREE.Color('#e4e9ef');
    this.cam = new THREE.PerspectiveCamera(40, 1, 50, 500000);
    this.controls = new OrbitControls(this.cam, R.domElement);
    this.controls.maxPolarAngle = Math.PI * 0.495; this.controls.screenSpacePanning = true;
    this.controls.addEventListener('change', () => { this.dirty = true; });
    S.add(new THREE.HemisphereLight('#ffffff', '#c9bfae', 2.3));
    const sun = this.sun = new THREE.DirectionalLight('#fff6e8', 2.2); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 20;
    S.add(sun, sun.target);
    this.root = new THREE.Group(); S.add(this.root);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(400000, 400000), new THREE.MeshStandardMaterial({ color: '#cfd6cc', roughness: 1 }));
    this.ground.rotation.x = -Math.PI / 2; this.ground.position.y = -6; this.ground.receiveShadow = true; S.add(this.ground);
    this.ray = new THREE.Raycaster();
    const cv = R.domElement;
    cv.addEventListener('pointerdown', (e) => this.down(e), { capture: true });
    cv.addEventListener('pointermove', (e) => this.move(e));
    cv.addEventListener('pointerleave', () => { this.tip.hidden = true; });
    window.addEventListener('pointerup', (e) => this.up(e));
    new ResizeObserver(() => this.resize()).observe(this.host);
  }
  show() {
    if (!this.renderer) this.init();
    this.on = true; this.host.hidden = false; this.resize(); this.update();
    if (!this._fitted) { this.fit(); this._fitted = true; }
    this.loop();
  }
  hide() { this.on = false; this.host.hidden = true; this.pause(); this.tip.hidden = true; }
  pause() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = null; }
  loop() {
    if (this.raf) return;
    const f = () => { if (!this.on || !this.P.isOpen) { this.raf = null; return; } this.raf = requestAnimationFrame(f); if (this.dirty) { this.dirty = false; this.renderer.render(this.scene, this.cam); } };
    this.raf = requestAnimationFrame(f);
  }
  resize() {
    if (!this.renderer) return;
    const w = this.host.clientWidth || 800, h = this.host.clientHeight || 600;
    this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.dirty = true;
  }
  // floor levels: real heights, or pulled apart so every storey can be seen
  levelOf(fid) { const h = this.house, i = floorIndex(h, fid); return i * (h.floorH + 200) + (this.floorMode === 'explode' ? i * 2600 : 0); }
  shownFloors() {
    const h = this.house, ci = floorIndex(h, this.P.floor);
    return h.floors.filter((f, i) => (this.floorMode === 'this' ? i === ci : this.floorMode === 'explode' ? true : i <= ci));
  }
  bounds() {
    const rooms = this.house.rooms.filter((r) => this.shownFloors().some((f) => f.id === r.floor));
    if (!rooms.length) return { x0: 0, y0: 0, x1: 10000, y1: 8000 };
    return rooms.reduce((a, r) => ({ x0: Math.min(a.x0, r.x), y0: Math.min(a.y0, r.y), x1: Math.max(a.x1, r.x + r.w), y1: Math.max(a.y1, r.y + r.h) }), { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 });
  }
  fit() {
    const b = this.bounds(), cx = (b.x0 + b.x1) / 2, cz = (b.y0 + b.y1) / 2, span = Math.max(4000, b.x1 - b.x0, b.y1 - b.y0);
    const top = this.levelOf(this.P.floor);
    this.controls.target.set(cx, top + 600, cz);
    this.cam.position.set(cx + span * 0.55, top + span * 0.95, cz + span * 1.05);
    this.controls.update(); this.dirty = true;
  }

  // ------------------------------------------------------------------ building the scene
  clear() {
    this.root.traverse((o) => { o.geometry?.dispose(); if (o.material) for (const m of [].concat(o.material)) { m.map?.dispose(); m.dispose(); } });
    this.root.clear();
  }
  update() {
    if (!this.renderer || !this.on) return;
    this.clear(); this.renderBar();
    this.picks = []; this.devObjs = new Map();
    const h = this.house, net = this.net, shown = this.shownFloors(), cur = this.P.floor;
    const b = this.bounds(), span = Math.max(4000, b.x1 - b.x0, b.y1 - b.y0), c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
    this.sun.position.set(c[0] - span * 0.6, span * 1.6, c[1] + span * 0.9); this.sun.target.position.set(c[0], 0, c[1]);
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -span * 1.1; sc.right = sc.top = span * 1.1; sc.near = 100; sc.far = span * 5; sc.updateProjectionMatrix();
    for (const f of shown) this.buildFloor(f, f.id === cur);
    this.buildDevices(shown);
    this.buildCables(shown);
    if (this.P.wifi) this.buildHeat(cur);
    this.dirty = true;
  }
  buildFloor(f, current) {
    const h = this.house, base = this.levelOf(f.id), rooms = roomsOn(h, f.id), sel = this.P.sel;
    // wall height: full storey on the floor you are looking at (unless cut away), low on the floors below
    const full = h.floorH, wallH = this.wallMode === 'off' ? 0 : this.wallMode === 'full' && (current || this.floorMode === 'explode') ? full : current ? 1200 : 400;
    for (const r of rooms) {
      const out = ROOM_KINDS[r.kind]?.outside, shape = new THREE.Shape(roomPts(r).map(([x, y]) => new THREE.Vector2(x, -y)));
      const col = new THREE.Color(ROOM_KINDS[r.kind]?.fill || '#ddd');
      if (sel?.room === r.id && current) col.lerp(new THREE.Color('#ffffff'), 0.35);
      // floor slab (outside: just the ground surface)
      const g = out ? new THREE.ShapeGeometry(shape) : new THREE.ExtrudeGeometry(shape, { depth: 180, bevelEnabled: false });
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: col, roughness: 0.9 }));
      m.rotation.x = -Math.PI / 2; m.position.y = out ? base + 4 : base - 180; m.receiveShadow = true;
      m.userData = { room: r.id, floor: f.id }; this.root.add(m); this.picks.push(m);
      if (this.labels && (current || this.floorMode === 'explode')) {
        const [lx, ly] = roomLabelAt(r), s = label(r.name, { size: 22, col: '#45505e', bg: 'rgba(255,255,255,.55)', h: 0.016 });
        s.position.set(lx, base + 30, ly); this.root.add(s);
      }
    }
    if (!wallH) return;
    const wm = new THREE.MeshStandardMaterial({ color: '#fbf8f3', roughness: 0.85 }), om = new THREE.MeshStandardMaterial({ color: '#e8dfd3', roughness: 0.9 });
    const top = new THREE.MeshStandardMaterial({ color: '#8e8a84', roughness: 0.8 });
    for (const s of floorWalls(h, f.id)) {
      const T = s.outer ? OUT_T : WALL_T, L = s.len + T * (s.outer ? 1 : 0.5);
      const g = new THREE.BoxGeometry(L, wallH, T);
      const m = new THREE.Mesh(g, [s.outer ? om : wm, s.outer ? om : wm, top, top, s.outer ? om : wm, s.outer ? om : wm]);
      m.position.set((s.a[0] + s.b[0]) / 2, base + wallH / 2, (s.a[1] + s.b[1]) / 2);
      m.rotation.y = Math.atan2(-s.u[1], s.u[0]); m.castShadow = m.receiveShadow = true;
      m.userData = { wall: true }; this.root.add(m);
    }
    this.walls = this.walls || new Map(); this.walls.set(f.id, floorWalls(h, f.id));
  }
  // the nearest wall to a point (for wall-mounted kit): its foot point and inward normal
  nearestWall(fid, x, y) {
    const W = this.walls?.get(fid) || floorWalls(this.house, fid); let best = null;
    for (const s of W) {
      const t = Math.max(0, Math.min(s.len, (x - s.a[0]) * s.u[0] + (y - s.a[1]) * s.u[1])), p = [s.a[0] + s.u[0] * t, s.a[1] + s.u[1] * t], d = Math.hypot(x - p[0], y - p[1]);
      if (!best || d < best.d) { let n = [-s.u[1], s.u[0]]; if ((x - p[0]) * n[0] + (y - p[1]) * n[1] < 0) n = [-n[0], -n[1]]; best = { d, p, n, T: s.outer ? OUT_T : WALL_T }; }
    }
    return best;
  }
  devPos(d) {
    const net = this.net, p = placeOf(net, d); if (!p) return null;
    const base = this.levelOf(p.floor), m = mountOf(net, d), [w, hh, dp] = devDims(d).map((v) => Math.max(40, v || 0));
    let x = p.x, z = p.y, rot = 0, y = base + m.z;
    if (m.mount === 'ceiling') y = base + this.house.floorH - hh;
    if (m.mount === 'wall') { const wl = this.nearestWall(p.floor, p.x, p.y); if (wl && wl.d < 900) { x = wl.p[0] + wl.n[0] * (wl.T / 2 + dp / 2); z = wl.p[1] + wl.n[1] * (wl.T / 2 + dp / 2); rot = Math.atan2(wl.n[0], wl.n[1]); } }
    return { x, y, z, rot, w, h: hh, dp, base, m };
  }
  buildDevices(shown) {
    const net = this.net, h = this.house, ids = new Set(shown.map((f) => f.id)), sel = this.P.sel;
    if (h.rack && net.rack?.model && ids.has(h.rack.floor)) {
      const n = net.devices.filter((d) => d.rackU), base = this.levelOf(h.rack.floor), RH = 1100;
      const g = new THREE.Group(); g.position.set(h.rack.x, base, h.rack.y);
      const m = new THREE.Mesh(new THREE.BoxGeometry(600, RH, 600), new THREE.MeshStandardMaterial({ color: '#2b3038', roughness: 0.5, metalness: 0.4, emissive: sel?.rack ? '#1d4fa0' : '#000', emissiveIntensity: 0.5 }));
      m.position.y = RH / 2; m.castShadow = true; m.userData = { rack: true }; g.add(m); this.picks.push(m);
      const fr = new THREE.Mesh(new THREE.PlaneGeometry(520, RH - 80), new THREE.MeshStandardMaterial({ color: '#11151a', roughness: 0.3, metalness: 0.2 })); fr.position.set(0, RH / 2, 301); g.add(fr);
      if (this.labels) { const s = label(`Rack\n${n.length} devices`); s.position.set(0, RH + 260, 0); g.add(s); }
      this.root.add(g); this.devObjs.set('rack', { g, fid: h.rack.floor });
    }
    for (const d of net.devices) {
      if (!placeable(d) || d.hx == null) continue;
      const P = this.devPos(d); if (!P || !ids.has(d.hf || h.floors[0].id)) continue;
      const t = spec(d), g = new THREE.Group(); g.position.set(P.x, P.y, P.z); g.rotation.y = P.rot;
      const on = sel?.dev === d.id;
      const mat = new THREE.MeshStandardMaterial({ color: t.color || '#667', roughness: 0.55, metalness: 0.15, emissive: on ? '#1d4fa0' : '#000', emissiveIntensity: on ? 0.6 : 1 });
      const m = new THREE.Mesh(new THREE.BoxGeometry(P.w, P.h, P.dp), mat);
      m.position.y = P.h / 2; m.castShadow = true; m.receiveShadow = true; m.userData = { dev: d.id }; g.add(m); this.picks.push(m);
      if (t.ap) { const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.max(P.w, P.dp) * 0.42, 6, 8, 40), new THREE.MeshStandardMaterial({ color: '#7fd3ff', emissive: '#4ab8ff', emissiveIntensity: 1.5 })); ring.rotation.x = Math.PI / 2; ring.position.y = P.m.mount === 'ceiling' ? -2 : P.h + 2; g.add(ring); }
      // a leader to the floor shows the height of anything off the ground
      if (P.m.z > 150 && P.m.mount !== 'floor') {
        const pts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -(P.y - P.base), 0)];
        const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: '#5b6672', dashSize: 60, gapSize: 50, transparent: true, opacity: 0.7 }));
        ln.computeLineDistances(); g.add(ln);
      }
      if (this.labels) { const s = label(`${d.name}\n${P.m.label.replace(/^On (a |the )?/, '')} · ${(P.m.z / 1000).toFixed(2)} m`); s.position.set(0, P.h + 160, 0); g.add(s); }
      this.root.add(g); this.devObjs.set(d.id, { g, d, fid: d.hf || h.floors[0].id, P });
    }
  }
  // cables along the skirting (or the ceiling void for ceiling kit), up a riser between floors
  buildCables(shown) {
    const net = this.net, h = this.house, ids = new Set(shown.map((f) => f.id)), by = new Map(net.devices.map((d) => [d.id, d]));
    const sel = this.P.sel; let lane = 0;
    for (const l of net.links) {
      const a = by.get(l.a), b = by.get(l.b); if (!a || !b) continue;
      const pa = placeOf(net, a), pb = placeOf(net, b); if (!pa || !pb || !ids.has(pa.floor) || !ids.has(pb.floor)) continue;
      if (pa.rack && pb.rack) continue;
      const end = (d, p) => {
        if (p.rack) { const base = this.levelOf(p.floor); return { at: new THREE.Vector3(p.x, base + 1100, p.y), run: base + SKIRT, out: [p.x, p.y] }; }
        const P = this.devObjs.get(d.id)?.P || this.devPos(d), base = P.base;
        const run = P.m.mount === 'ceiling' ? base + h.floorH - 40 : base + SKIRT;
        return { at: new THREE.Vector3(P.x, P.m.mount === 'ceiling' ? P.y + P.h : P.y + Math.min(P.h, 40), P.z), run, out: [P.x, P.z] };
      };
      if (l.media === 'wifi') {
        const ea = end(a, pa).at, eb = end(b, pb).at;
        const ap = spec(a).ap ? a : b, cl = ap === a ? b : a, s = bestSignal(net, { ...placeOf(net, cl), floor: placeOf(net, cl).floor });
        const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([ea, eb]), new THREE.LineDashedMaterial({ color: QCOL[signalWord(s?.dbm).q], dashSize: 120, gapSize: 90 }));
        ln.computeLineDistances(); this.root.add(ln); continue;
      }
      const A = end(a, pa), B = end(b, pb), o = (lane++ % 8) * 14 - 50;
      const pts = [A.at, new THREE.Vector3(A.out[0] + o, A.at.y, A.out[1] + o), new THREE.Vector3(A.out[0] + o, A.run, A.out[1] + o), new THREE.Vector3(B.out[0] + o, A.run, A.out[1] + o), new THREE.Vector3(B.out[0] + o, A.run, B.out[1] + o)];
      if (Math.abs(A.run - B.run) > 1) pts.push(new THREE.Vector3(B.out[0] + o, B.run, B.out[1] + o));
      pts.push(new THREE.Vector3(B.out[0] + o, B.at.y, B.out[1] + o), B.at);
      const path = new THREE.CurvePath(); for (let i = 1; i < pts.length; i++) if (pts[i].distanceTo(pts[i - 1]) > 1) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
      if (!path.curves.length) continue;
      const hot = sel && (sel.dev === l.a || sel.dev === l.b);
      const m = new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(8, path.curves.length * 4), hot ? 14 : 9, 6, false), new THREE.MeshStandardMaterial({ color: cableColour(l), roughness: 0.5, emissive: hot ? '#ffd33a' : '#000', emissiveIntensity: hot ? 0.5 : 1 }));
      m.castShadow = true; this.root.add(m);
    }
  }
  // the Wi-Fi estimate as coloured tiles on the floor you are looking at
  buildHeat(fid) {
    const net = this.net, h = this.house; if (!net.devices.some((d) => spec(d).ap && placeOf(net, d))) return;
    const base = this.levelOf(fid), step = 500, pos = [], col = [], c = new THREE.Color();
    for (const r of roomsOn(h, fid)) {
      for (let x = r.x; x < r.x + r.w; x += step) for (let y = r.y; y < r.y + r.h; y += step) {
        const w = Math.min(step, r.x + r.w - x), hh = Math.min(step, r.y + r.h - y), m = { x: x + w / 2, y: y + hh / 2, floor: fid };
        if (roomAt(h, fid, m.x, m.y) !== r) continue;
        c.set(QCOL[signalWord(bestSignal(net, m)?.dbm).q]);
        const Y = base + 8;
        pos.push(x, Y, y, x, Y, y + hh, x + w, Y, y + hh, x, Y, y, x + w, Y, y + hh, x + w, Y, y);
        for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
      }
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }));
    m.renderOrder = 2; this.root.add(m);
  }

  // ------------------------------------------------------------------ interaction
  ndc(e) { const r = this.renderer.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
  pick(e) { this.ray.setFromCamera(this.ndc(e), this.cam); return this.ray.intersectObjects(this.picks || [], false)[0] || null; }
  // a screen point → plan coordinates on the floor being edited
  toPlan(cx, cy, fid = this.P.floor) {
    if (!this.renderer) return null;
    this.ray.setFromCamera(this.ndc({ clientX: cx, clientY: cy }), this.cam);
    const p = new THREE.Vector3(); if (!this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.levelOf(fid)), p)) return null;
    return { x: p.x, y: p.z };
  }
  down(e) {
    if (e.button !== 0 || e.shiftKey) return;
    const hit = this.pick(e); if (!hit) return;
    const u = hit.object.userData, P = this.P;
    if (u.room) { P.sel = { room: u.room }; if (u.floor !== P.floor) P.floor = u.floor; this.downAt = [e.clientX, e.clientY]; this.clickOnly = true; return; }
    if (!u.dev && !u.rack) return;
    e.stopImmediatePropagation(); e.preventDefault();
    const o = this.devObjs.get(u.dev || 'rack'); if (!o) return;
    const d = u.dev ? this.net.devices.find((x) => x.id === u.dev) : null, R = this.house.rack;
    P.sel = d ? { dev: d.id } : { rack: true };
    const p0 = this.toPlan(e.clientX, e.clientY, o.fid), start = d ? { x: +d.hx, y: +d.hy } : { x: R.x, y: R.y };
    this.dragDev = { d, o, p0, start, moved: false };
    this.controls.enabled = false;
    P.renderSide(); this.update();
  }
  move(e) {
    const D = this.dragDev;
    if (D) {
      const p = this.toPlan(e.clientX, e.clientY, D.o.fid); if (!p || !D.p0) return;
      const x = snap(D.start.x + p.x - D.p0.x, 50), y = snap(D.start.y + p.y - D.p0.y, 50);
      if (D.d) { D.d.hx = x; D.d.hy = y; } else { this.house.rack.x = x; this.house.rack.y = y; }
      D.moved = true; this.update(); return;
    }
    if (e.buttons) { this.tip.hidden = true; return; }
    const hit = this.pick(e), r = this.host.getBoundingClientRect();
    let txt = '';
    if (hit?.object.userData.dev) { const d = this.net.devices.find((x) => x.id === hit.object.userData.dev), m = mountOf(this.net, d); txt = `${d.name} — ${m.label.toLowerCase()} at ${(m.z / 1000).toFixed(2)} m · drag to move, click to edit`; }
    else if (hit?.object.userData.rack) txt = 'Rack — drag to move it';
    else if (hit?.object.userData.room) {
      const rm = this.house.rooms.find((x) => x.id === hit.object.userData.room), b = this.P.wifi && bestSignal(this.net, { x: hit.point.x, y: hit.point.z, floor: rm.floor });
      txt = `${rm.name}${b ? ` · Wi-Fi ≈ ${b.dbm} dBm (${signalWord(b.dbm).word})` : ''}`;
    }
    this.renderer.domElement.style.cursor = hit?.object.userData.dev || hit?.object.userData.rack ? 'grab' : '';
    this.tip.hidden = !txt; this.tip.textContent = txt;
    this.tip.style.left = `${e.clientX - r.left + 14}px`; this.tip.style.top = `${e.clientY - r.top + 12}px`;
  }
  up(e) {
    if (this.clickOnly) {
      this.clickOnly = false;
      if (this.downAt && Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) < 5) this.P.render(); else this.P.sel = null;
      return;
    }
    const D = this.dragDev; if (!D) return;
    this.dragDev = null; this.controls.enabled = true;
    if (D.moved) { if (!D.d) this.P.syncEnv(); this.P.commit(); }
    this.P.render();
  }
  renderBar() {
    const B = this.bar; B.innerHTML = '';
    const seg = (label, opts, val, fn) => {
      const g = el('div', { class: 'house3d-seg' }, el('span', { text: label }));
      for (const [k, t, title] of opts) { const b = el('button', { class: k === val ? 'on' : '', text: t, title }); b.addEventListener('click', () => { fn(k); this.update(); }); g.append(b); }
      return g;
    };
    B.append(seg('Walls', [['full', 'Full', 'Walls at full height'], ['cut', 'Cut away', 'Walls cut at 1.2 m so you can see in (dolls-house view)'], ['off', 'Off', 'Floor plan only']], this.wallMode, (k) => { this.wallMode = k; }),
      seg('Floors', [['this', 'This', 'Only the floor you are on'], ['upto', 'Up to this', 'This floor and the ones below'], ['explode', 'All apart', 'Every floor, pulled apart']], this.floorMode, (k) => { this.floorMode = k; this.fit(); }),
      seg('Labels', [[true, 'On'], [false, 'Off']], this.labels, (k) => { this.labels = k; }));
    const r = el('button', { class: 'house3d-btn', text: 'Reset view' }); r.addEventListener('click', () => this.fit()); B.append(r);
  }
}
