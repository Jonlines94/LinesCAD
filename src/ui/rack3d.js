// 3D rack builder (Electronics → Network → Homelab → 3D rack): the homelab as a game. The rack and
// everything in it is drawn in 3D from the same network data the 2D designer edits — rack shelves,
// devices with their real front panels (the 2D "realistic" art used as a texture), patch leads that
// plug into the actual ports, power cords, a desk for the machines that are not in the rack.
// Press the power button and the lab boots: power LEDs, link lights, fans spinning up, live wall
// power, temperatures, fan speeds and noise (labthermal). Drag devices between rack units, drag a
// port to another port to patch a cable, pick parts from the library and click a free slot.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { lookMaterials, environment, railTexture, LabComposer } from './rack3dlook.js';
import { el, isTrackpadPan } from './forms.js';
import { spec, MEDIA, devPorts, rj45, sfpN, NET_TYPES } from './netmodel.js';
import { devGeom, devArt } from './elecart.js';
import { RACKS, rackSize, rackUnits, rackable, rackIssues, autoRack, devDims, isComputer, hardware, UPS_MODELS, CPUS, OSES, osOf } from './homelab.js';
import { labAutoAddress } from './labnet.js';
import { buildClient, tickClient, deskFoot, isClientBuild } from './rack3dpc.js';
import { cableColour, cableNumbers, cableTag } from './cabling.js';
import { LabSim, steady, envOf, ROOMS, LOADS, PANELS, COOLING, noiseWord } from './labthermal.js';

const UH = 44.45; // one rack unit, mm
const RAIL10 = 254, RAIL19 = 482.6;
const DESK_H = 740;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const BODY = { uswitch: '#e6e8eb', switch25: '#e6e8eb', router: '#eef0f2', ap: '#f4f5f6', ap7: '#f4f5f6', modem: '#f1f2f4', pi: '#d8dadd', pi4: '#d8dadd', camera: '#f2f2f2', laptop: '#3b4047', printer: '#d9dcdf', patch10: '#2a2d31', amdmini: '#7a828c', x86sbc: '#2a4a63' };
const heatCol = (t) => { const x = Math.max(0, Math.min(1, (t - 25) / 65)); const c = new THREE.Color(); c.setHSL(0.62 - 0.62 * x, 0.9, 0.5); return c; };

export class Rack3D {
  constructor(E) {
    this.E = E;
    this.sim = new LabSim();
    this.heat = false;
    this.host = el('div', { class: 'lab3d' });
    this.hud = el('div', { class: 'lab3d-hud' });
    this.tele = el('div', { class: 'lab3d-tele' });
    this.tip = el('div', { class: 'lab3d-tip', hidden: true });
    this.hintEl = el('div', { class: 'lab3d-hint' });
    this.teleHead = el('div', { class: 'lab3d-th' }, el('b'), el('small'));
    this.teleHead.addEventListener('click', () => { this.teleMin = !this.teleMin; this.teleUser = true; this.tele.classList.toggle('min', this.teleMin); this._occ = null; this._hudT = 0; this.viewOffset(); });
    this.teleDyn = el('div'); this.teleSets = el('div', { class: 'lab3d-sets' });
    this.tele.append(this.teleHead, this.teleDyn, this.teleSets);
    this.host.append(this.hud, this.tele, this.tip, this.hintEl);
    E.canvasWrap.insertBefore(this.host, E.svg.nextSibling);
    this.objs = new Map(); // device id → {g, box, face, led, links:[], fans:[], ports:[]}
    this.pickables = [];
  }

  // ------------------------------------------------------------------ lifecycle
  get net() { return this.E.net; }
  open() {
    if (!this.renderer) this.init();
    this.host.hidden = false; this.E.svg.style.visibility = 'hidden'; this.E.hint.hidden = true;
    this.rebuild(true); this.resize();
    this.last = performance.now();
    const loop = (t) => { if (this.host.hidden) { this.raf = null; return; } this.raf = requestAnimationFrame(loop); this.frame(t); };
    if (!this.raf) this.raf = requestAnimationFrame(loop);
  }
  close() { if (this.seat) { this.seat = null; this.fly = null; this.controls.enabled = true; this.host.classList.remove('seated'); this.E.leaveDesktop?.(); } this.host.hidden = true; this.E.svg.style.visibility = ''; this.E.hint.hidden = false; if (this.raf) cancelAnimationFrame(this.raf); this.raf = null; }
  get isOpen() { return !!this.renderer && !this.host.hidden; }
  init() {
    const R = this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    R.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap;
    R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.0;
    this.host.prepend(R.domElement);
    R.domElement.className = 'lab3d-c';
    const S = this.scene = new THREE.Scene();
    S.background = new THREE.Color('#1a1e23');
    S.fog = new THREE.Fog('#1a1e23', 7000, 16000);
    this.M = lookMaterials();
    S.environment = environment(R); S.environmentIntensity = 0.55;
    this.cam = new THREE.PerspectiveCamera(36, 1, 10, 30000);
    S.add(new THREE.HemisphereLight('#e6eefa', '#4a3b2c', 0.55));
    // warm key light from the window side, cool fill, soft shadows
    const key = this.key = new THREE.DirectionalLight('#fff1df', 2.1);
    key.position.set(-1600, 2800, 2000); key.castShadow = true;
    key.shadow.mapSize.set(4096, 4096);
    Object.assign(key.shadow.camera, { left: -2200, right: 2200, top: 2200, bottom: -1200, near: 100, far: 9000 });
    key.shadow.bias = -0.0002; key.shadow.normalBias = 1.2; key.shadow.radius = 4;
    S.add(key, key.target);
    const fill = new THREE.DirectionalLight('#a9c2e6', 0.5); fill.position.set(2200, 1400, 1800); S.add(fill);
    const rim = new THREE.DirectionalLight('#ffffff', 0.35); rim.position.set(0, 1800, -2500); S.add(rim);
    this.quality = (() => { try { return localStorage.getItem('linescad.rack3dQuality') || 'high'; } catch { return 'high'; } })();
    this.setQuality(this.quality, true);
    this.world = new THREE.Group(); S.add(this.world);
    const C = this.controls = new OrbitControls(this.cam, R.domElement);
    C.enableDamping = true; C.dampingFactor = 0.12; C.maxPolarAngle = Math.PI * 0.53; C.minDistance = 250; C.maxDistance = 9000;
    C.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };
    C.screenSpacePanning = true; C.keyPanSpeed = 24;
    // trackpad two-finger scroll pans, pinch (ctrl + wheel) and a mouse wheel zoom
    R.domElement.addEventListener('wheel', (e) => {
      if (!isTrackpadPan(e)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      C._pan(-e.deltaX, -e.deltaY); C.update();
    }, { capture: true, passive: false });
    // arrow keys pan while the 3D view is open (not while typing in a field)
    window.addEventListener('keydown', (e) => {
      if (!this.isOpen || e.ctrlKey || e.altKey || e.metaKey || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '') || document.activeElement?.isContentEditable) return;
      if (document.activeElement?.closest?.('.lab-term, .lab-web')) return;
      if (this.seat) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.standUp(); } return; }
      const k = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [1, 0], ArrowRight: [-1, 0] }[e.key]; if (!k) return;
      e.preventDefault(); e.stopPropagation(); C._pan(k[0] * 40, k[1] * 40); C.update();
    }, true);
    this.ray = new THREE.Raycaster();
    // my pointer handlers run before OrbitControls' (registered on the canvas first via capture)
    R.domElement.addEventListener('pointerdown', (e) => this.down(e), { capture: true });
    window.addEventListener('pointermove', (e) => this.move(e));
    window.addEventListener('pointerup', (e) => this.up(e));
    R.domElement.addEventListener('pointerleave', () => { this.tip.hidden = true; this.hover = null; this.hoverPort = null; });
    R.domElement.addEventListener('dblclick', (e) => { const h = this.pick(e); if (h?.dev) this.focus(h.dev); });
    new ResizeObserver(() => this.resize()).observe(this.host);
    this.texCache = new Map();
  }
  // 'high' = ambient occlusion + LED bloom + 4k shadows, 'fast' = plain render for slow graphics
  setQuality(q, init) {
    this.quality = q; try { localStorage.setItem('linescad.rack3dQuality', q); } catch { /* storage off */ }
    this.composer?.dispose(); this.composer = null;
    if (q === 'high') { try { this.composer = new LabComposer(this.renderer, this.scene, this.cam); } catch (e) { console.warn('3D effects off:', e); this.composer = null; } }
    this.renderer.setPixelRatio(Math.min(q === 'high' ? 2 : 1.5, window.devicePixelRatio || 1));
    const sm = q === 'high' ? 4096 : 2048;
    if (this.key.shadow.mapSize.x !== sm) { this.key.shadow.mapSize.set(sm, sm); this.key.shadow.map?.dispose(); this.key.shadow.map = null; }
    if (!init) this.resize();
  }
  resize() {
    if (!this.renderer) return;
    const w = this.host.clientWidth || 800, h = this.host.clientHeight || 600;
    this.renderer.setSize(w, h, false); this.cam.aspect = w / h;
    this.composer?.setSize(w, h, this.renderer.getPixelRatio());
    this._vw = w; this._occ = null; this.viewOffset();
  }
  // keep the scene centred in the part of the view the missions and telemetry panels leave free
  viewOffset() {
    const w = this._vw || this.host.clientWidth, h = this.host.clientHeight;
    const mis = this.E._mis?.box, misOn = !!mis && !mis.hidden;
    // narrow view with the missions panel open: fold the telemetry away until asked for
    if (misOn && w < 1150 && !this.teleUser && !this.teleMin) { this.teleMin = true; this.tele.classList.add('min'); this._hudT = 0; }
    if (!misOn && !this.teleUser && this.teleMin) { this.teleMin = false; this.tele.classList.remove('min'); this._hudT = 0; }
    this.E.canvasWrap.style.setProperty('--hud-h', `${this.hud.offsetHeight || 32}px`);
    const right = this.teleMin ? 0 : (this.tele.offsetWidth || 0) + 10;
    const left = misOn ? mis.offsetWidth + 14 : 0;
    const key = `${w}|${h}|${left}|${right}`;
    if (key === this._occ) return; this._occ = key;
    const shift = (right - left) / 2;
    if (Math.abs(shift) > 1 && w > left + right + 200) this.cam.setViewOffset(w, h, shift, 0, w, h); else this.cam.clearViewOffset();
    this.cam.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ scene
  layout() {
    const net = this.net, r = net.rack?.model ? RACKS[net.rack.model] : null;
    const ten = r?.w === 10;
    const small = !r || r.u <= 12;
    const railW = ten ? RAIL10 : RAIL19, inner = ten ? 222 : 450, outer = ten ? 290 : 600;
    const depth = r ? (ten ? r.depth : r.depth) : 0;
    const base = small ? DESK_H : 0;
    const plinth = r ? (ten ? 18 : 60) : 0;
    const H = r ? r.u * UH + plinth * 2 : 0;
    const deskX0 = small ? -Math.max(450, outer / 2 + 150) : outer / 2 + 250;
    const deskW = small ? 2600 : 2000;
    return { r, ten, railW, inner, outer, depth, base, plinth, H, deskX0, deskW, deskZ0: 250, deskD: 750, small };
  }
  slotY(u) { const L = this.L; return L.base + L.plinth + (u - 1) * UH; }

  rebuild(fitCam) {
    if (!this.renderer) return;
    const net = this.net;
    for (const o of this.world.children.slice()) { this.world.remove(o); o.traverse((m) => { if (m.geometry) m.geometry.dispose(); if (m.material && !m.material.userData?.keep) [].concat(m.material).forEach((x) => x.dispose()); }); }
    this.objs.clear(); this.pickables = []; this.cables = []; this.portHits = [];
    this.S = steady(net); this.peak = steady(net, { load: 'stress' });
    const L = this.L = this.layout();
    // plan the desk first (rows of off-rack gear; a desktop's keyboard sits in front of it), then size the desk to fit
    const off = net.devices.filter((d) => !(d.rackU && L.r) && d.type !== 'internet');
    const x0 = L.small ? L.outer / 2 + 200 : L.deskX0 + 160, deskEnd = L.deskX0 + L.deskW - 120;
    let dx = x0, z0 = L.deskZ0 - 50, rowDep = 0, back = z0;
    const plan = [];
    for (const d of off) {
      const [w0, , dep] = this.size(d, false), w = deskFoot(d, w0), lead = d.type === 'pc' ? 230 : 60;
      if (dx + w > deskEnd && dx > x0) { dx = x0; z0 -= rowDep + 60; rowDep = 0; }
      plan.push([d, { x: dx + w / 2, z: z0 - lead, y: DESK_H }]);
      rowDep = Math.max(rowDep, lead + Math.min(dep, 520)); back = Math.min(back, z0 - rowDep);
      dx += w + 70;
    }
    L.deskD = Math.max(750, L.deskZ0 - back + 60);
    this.buildRoom(L);
    if (L.r) this.buildRack(L);
    for (const d of net.devices) {
      if (d.type === 'internet') { this.addDevice(d, { wall: true }); continue; }
      if (d.rackU && L.r) { this.addDevice(d, { rack: true }); continue; }
    }
    for (const [d, at] of plan) this.addDevice(d, at);
    this.buildCables();
    this.buildPower();
    if (fitCam || !this._camSet) this.fitCamera();
    this.applySel();
  }
  buildRoom(L) {
    const M = this.M, W = this.world;
    const add = (geo, mat, x, y, z, o = {}) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (o.rx) m.rotation.x = o.rx; if (o.ry) m.rotation.y = o.ry; m.castShadow = o.cast ?? true; m.receiveShadow = o.recv ?? true; W.add(m); return m; };
    const floor = add(new THREE.PlaneGeometry(20000, 20000), M.floor, 0, 0, 0, { rx: -Math.PI / 2, cast: false });
    M.floor.map.repeat.set(14, 14); M.floor.roughnessMap.repeat.set(14, 14); void floor;
    this.wallZ = Math.min(-Math.max(L.depth, 600) - 450, L.deskZ0 - L.deskD - 120);
    add(new THREE.PlaneGeometry(20000, 6000), M.wall, 0, 3000, this.wallZ, { cast: false });
    add(new THREE.BoxGeometry(20000, 90, 16), M.skirting, 0, 45, this.wallZ + 8, { cast: false });
    // window: frame, cross bars and a bright sky behind
    const wx = L.small ? L.deskX0 - 900 : -L.outer / 2 - 1500, wy = 1500;
    add(new THREE.PlaneGeometry(1300, 1300), M.sky, wx, wy, this.wallZ + 2, { cast: false, recv: false });
    for (const [w, h, x, y] of [[1400, 60, 0, 680], [1400, 60, 0, -680], [60, 1420, -680, 0], [60, 1420, 680, 0], [1300, 30, 0, 0], [30, 1300, 0, 0]]) add(new THREE.BoxGeometry(w, h, 50), M.frame, wx + x, wy + y, this.wallZ + 25);
    add(new THREE.BoxGeometry(1500, 30, 160), M.frame, wx, wy - 700, this.wallZ + 80);
    // desk: solid wood top on steel legs
    const dx = L.deskX0 + L.deskW / 2, dz = L.deskZ0 - L.deskD / 2;
    add(new RoundedBoxGeometry(L.deskW, 34, L.deskD, 3, 6), M.desk, dx, DESK_H - 17, dz);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) add(new THREE.CylinderGeometry(22, 22, DESK_H - 34, 20), M.deskLeg, dx + sx * (L.deskW / 2 - 60), (DESK_H - 34) / 2, dz + sz * (L.deskD / 2 - 60));
      add(new THREE.BoxGeometry(40, 30, L.deskD - 120), M.deskLeg, dx + sx * (L.deskW / 2 - 60), DESK_H - 50, dz);
    }
    add(new THREE.BoxGeometry(L.deskW - 120, 30, 30), M.deskLeg, dx, DESK_H - 50, dz - L.deskD / 2 + 60);
    // rug in front of a floor rack
    if (!L.small && L.r) add(new THREE.PlaneGeometry(2200, 1500), M.rug, 0, 1.5, 300, { rx: -Math.PI / 2, cast: false });
    // a plant by the wall
    const px = L.small ? L.deskX0 + L.deskW + 450 : L.outer / 2 + 650, pz = this.wallZ + 380;
    add(new THREE.CylinderGeometry(150, 115, 320, 28), M.pot, px, 160, pz);
    add(new THREE.CylinderGeometry(140, 140, 8, 28), M.rubber, px, 318, pz, { cast: false });
    const R = (k) => ((Math.sin(k * 12.9898) * 43758.5453) % 1 + 1) % 1;
    for (let k = 0; k < 16; k++) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), M.leaf);
      const a = k * 2.4, tilt = 0.35 + R(k) * 0.7, len = 260 + R(k + 3) * 260;
      leaf.scale.set(55, len, 8); leaf.position.set(px + Math.cos(a) * len * 0.45 * Math.sin(tilt), 330 + len * 0.85 * Math.cos(tilt), pz + Math.sin(a) * len * 0.45 * Math.sin(tilt));
      leaf.rotation.set(Math.sin(a) * tilt, a, -Math.cos(a) * tilt); leaf.castShadow = true; W.add(leaf);
    }
    // power strip with a lit switch, wall socket
    this.stripPos = new THREE.Vector3(L.small ? L.deskX0 + 260 : -L.outer / 2 - 300, L.small ? DESK_H + 20 : 20, L.small ? L.deskZ0 - L.deskD + 80 : -150);
    add(new RoundedBoxGeometry(340, 40, 58, 2, 8), M.plastic, this.stripPos.x, this.stripPos.y, this.stripPos.z);
    for (let k = 0; k < 5; k++) add(new THREE.BoxGeometry(34, 2, 30), M.rubber, this.stripPos.x - 110 + k * 50, this.stripPos.y + 20.5, this.stripPos.z, { cast: false });
    this.stripSwitch = add(new THREE.BoxGeometry(26, 8, 20), new THREE.MeshStandardMaterial({ color: '#7a1712', emissive: '#000', emissiveIntensity: 3 }), this.stripPos.x + 145, this.stripPos.y + 22, this.stripPos.z, { cast: false });
    const sock = add(new RoundedBoxGeometry(146, 86, 12, 2, 4), M.plastic, this.stripPos.x - 400, 300, this.wallZ + 6);
    for (const k of [-1, 1]) add(new THREE.BoxGeometry(30, 34, 2), M.rubber, sock.position.x + k * 34, 300, this.wallZ + 13, { cast: false });
    this.sockPos = sock.position.clone();
    W.add(this.tube([this.stripPos.clone().add(new THREE.Vector3(-170, 0, 0)), new THREE.Vector3(this.stripPos.x - 260, 5, this.stripPos.z), new THREE.Vector3(this.sockPos.x, 5, this.wallZ + 30), this.sockPos.clone().add(new THREE.Vector3(-34, 0, 14))], 4, '#1a1c1f'));
  }
  buildRack(L) {
    const g = new THREE.Group(), M = this.M;
    const H = L.H, D = L.depth, ow = L.outer, P = L.ten ? 18 : 40; // post size
    const add = (geo, mat, x, y, z, o = {}) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = o.cast ?? true; m.receiveShadow = true; if (o.noPick) m.userData.noPick = true; g.add(m); return m; };
    // four corner posts, top and bottom frames (rounded powder-coated steel)
    for (const x of [-ow / 2 + P / 2, ow / 2 - P / 2]) for (const z of [-P / 2, -D + P / 2]) add(new RoundedBoxGeometry(P, H, P, 2, 3), M.rackSteel, x, L.base + H / 2, z);
    const plateH = L.ten ? 14 : 24;
    for (const y of [L.base + plateH / 2, L.base + H - plateH / 2]) {
      for (const z of [-P / 2, -D + P / 2]) add(new RoundedBoxGeometry(ow, plateH, P, 2, 3), M.rackSteel, 0, y, z);
      for (const x of [-ow / 2 + P / 2, ow / 2 - P / 2]) add(new RoundedBoxGeometry(P, plateH, D, 2, 3), M.rackSteel, x, y, -D / 2);
    }
    // top: perforated plate on mini racks, solid roof with a cable brush on cabinets
    const env = envOf(this.net);
    if (L.ten) add(new THREE.BoxGeometry(ow - 4, 3, D - 4), M.rackSteel, 0, L.base + H + 1.5, -D / 2);
    else if (env.panels !== 'open' || !L.r.open) add(new THREE.BoxGeometry(ow, 4, D), M.rackSteel, 0, L.base + H + 2, -D / 2);
    // feet: rubber pads (mini racks) or levelling feet + casters (floor racks)
    for (const x of [-ow / 2 + P, ow / 2 - P]) for (const z of [-P, -D + P]) {
      if (L.small) add(new THREE.CylinderGeometry(12, 14, 6, 16), M.rubber, x, L.base - 3, z);
      else { add(new THREE.CylinderGeometry(6, 6, 40, 10), M.chrome, x, 20, z); add(new THREE.CylinderGeometry(22, 22, 8, 18), M.rubber, x, 4, z); }
    }
    // front (and rear) rails: zinc-plated, square holes, U numbers
    this._rails ||= {};
    const railMat = this._rails[L.r.u] ||= Object.assign(new THREE.MeshStandardMaterial({ map: railTexture(L.r.u), roughness: 0.35, metalness: 0.85, envMapIntensity: 1.2 }), { userData: { keep: true } });
    const railH = L.r.u * UH, railW = L.ten ? 16 : 26;
    for (const s of [-1, 1]) for (const z of [2, -Math.min(D - 40, L.ten ? D - 30 : 740)]) {
      const rail = add(new THREE.BoxGeometry(railW, railH, 2.5), [M.rackSilver, M.rackSilver, M.rackSilver, M.rackSilver, railMat, M.rackSilver], s * (L.railW / 2 - railW / 2 + (L.ten ? 0 : 4)), L.base + L.plinth + railH / 2, z, { cast: false });
      if (s > 0) rail.scale.x = -1;
      const flange = add(new THREE.BoxGeometry(2.5, railH, 30), M.rackSilver, s * (L.railW / 2 - railW + 1 + (L.ten ? 0 : 4)), L.base + L.plinth + railH / 2, z - 15, { cast: false }); void flange;
    }
    // panels: perforated steel sides, a glass door with a frame on closed cabinets
    if (env.panels !== 'open') {
      for (const s of [-1, 1]) { const p = add(new THREE.PlaneGeometry(D - P, H - plateH * 2), M.perf, s * (ow / 2 + 1), L.base + H / 2, -D / 2, { cast: false, noPick: true }); p.rotation.y = Math.PI / 2; }
      if (env.panels === 'closed') {
        add(new THREE.PlaneGeometry(ow - 30, H - 30), M.glass, 0, L.base + H / 2, 96, { cast: false, noPick: true });
        for (const [w, h, x, y] of [[ow, 22, 0, H / 2 - 11], [ow, 22, 0, -H / 2 + 11], [22, H, -ow / 2 + 11, 0], [22, H, ow / 2 - 11, 0]]) add(new THREE.BoxGeometry(w, h, 8), M.rackSteel, x, L.base + H / 2 + y, 96, { noPick: true });
        add(new RoundedBoxGeometry(14, Math.min(160, H * 0.3), 22, 2, 4), M.chrome, ow / 2 - 30, L.base + H / 2, 110, { noPick: true });
        // door hinges / side returns between the frame and the door
        for (const sx of [-1, 1]) add(new THREE.BoxGeometry(6, H, 96), M.rackSteel, sx * (ow / 2 - 3), L.base + H / 2, 48, { noPick: true });
        const back = add(new THREE.PlaneGeometry(ow - 2 * P, H - plateH * 2), M.perf, 0, L.base + H / 2, -D, { cast: false, noPick: true }); back.rotation.y = Math.PI;
      }
    }
    this.rackGroup = g; this.world.add(g);
  }
  // physical box of a device: [w, h, d]
  size(d, inRack) {
    const L = this.L;
    let [w, h, dep] = devDims(d);
    const rs = rackSize(d);
    if (inRack && rs.u) { w = L.ten ? 222 : 440; h = rs.u * UH - 1.5; dep = Math.min(dep || 300, L.depth - 40); }
    if (inRack && rs.shelf) h = Math.min(h, rs.shelf * UH - 6);
    if (d.type === 'internet') return [140, 140, 30];
    return [Math.max(30, w), Math.max(10, h), Math.max(10, dep)];
  }
  faceTexture(d) {
    const key = `${d.type}|${d.ports ?? ''}|${d.model ?? ''}|${this.usedPorts(d).join(',')}`;
    if (this.texCache.has(key)) return this.texCache.get(key);
    const g = devGeom(d), rail = !!rackSize(d).u && d.type !== 'uswitch';
    const ex = rail ? 9 : 0, w = g.w + ex * 2, h = g.h;
    const ports = new Map(this.usedPorts(d).map((p) => [p, { mbps: 1000 }]));
    const k = Math.min(10, 4096 / w, 2048 / h); // texels per drawing unit (sharp up close)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * k)}" height="${Math.round(h * k)}" viewBox="${-g.w / 2 - ex} ${-h / 2} ${w} ${h}">${devArt(d, { ports })}</svg>`;
    const cv = document.createElement('canvas'); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const img = new Image();
    img.onload = () => { const c = cv.getContext('2d'); c.drawImage(img, 0, 0, cv.width, cv.height); tex.needsUpdate = true; };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    const out = { tex, g, ex, vw: w, vh: h, rail };
    this.texCache.set(key, out);
    return out;
  }
  usedPorts(d) { return this.net.links.flatMap((l) => (l.media === 'wifi' ? [] : [l.a === d.id ? l.pa : null, l.b === d.id ? l.pb : null])).filter(Boolean); }

  addDevice(d, at) {
    const L = this.L, grp = new THREE.Group();
    const inRack = !!at.rack;
    const [w, h, dep] = this.size(d, inRack);
    const o = { d, g: grp, ports: [], fans: [], leds: [], inRack, w, h, dep };
    let x = 0, y = 0, zFront = 0;
    if (at.rack) {
      const n = rackUnits(d), top = +d.rackU, y0 = this.slotY(top - n + 1);
      if (rackSize(d).u) { y = y0 + 0.75; zFront = 0; }
      else { // shelf
        // cantilever shelf: vented tray, ears on the front rails
        const sd = Math.min(L.depth - 40, L.ten ? 250 : 420);
        const sh = new THREE.Mesh(new THREE.BoxGeometry(L.inner + 30, 3, sd), this.M.shelf);
        sh.position.set(0, y0 + 1.5, -sd / 2 - 2); sh.castShadow = sh.receiveShadow = true; grp.add(sh);
        const lip = new THREE.Mesh(new THREE.BoxGeometry(L.railW, 16, 2.5), this.M.shelf);
        lip.position.set(0, y0 + 8, 1.5); lip.castShadow = true; grp.add(lip);
        for (const sx of [-1, 1]) { const sc = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 3, 12), this.M.chrome); sc.rotation.x = Math.PI / 2; sc.position.set(sx * (L.railW / 2 - (L.ten ? 8 : 9)), y0 + 8, 3.5); grp.add(sc); }
        y = y0 + 3; zFront = -12;
      }
    } else if (at.wall) { x = (this.sockPos?.x ?? -800) - 300; y = 220; zFront = this.wallZ + 30; }
    else { x = at.x; y = at.y; zFront = at.z; }
    const bodyCol = BODY[d.type] || (d.type === 'nas' || d.type === 'ups' ? '#1d2024' : '#2c3036');
    const light = !!BODY[d.type] && d.type !== 'laptop' && d.type !== 'patch10' && d.type !== 'x86sbc';
    // light gear = glossy plastic, dark gear = powder-coated steel
    const sideMat = light ? new THREE.MeshPhysicalMaterial({ color: bodyCol, roughness: 0.4, metalness: 0, clearcoat: 0.4, clearcoatRoughness: 0.35 })
      : new THREE.MeshPhysicalMaterial({ color: bodyCol, roughness: 0.5, metalness: 0.45, clearcoat: 0.15, clearcoatRoughness: 0.6 });
    if (!inRack && !at.wall && isClientBuild(d) && buildClient(this, d, { x, y, z: zFront }, o, sideMat)) { this.world.add(grp); this.objs.set(d.id, o); return; }
    const ft = d.type === 'internet' ? null : this.faceTexture(d);
    const faceMat = new THREE.MeshStandardMaterial({ map: ft?.tex || null, color: ft ? '#ffffff' : bodyCol, roughness: 0.5, metalness: 0.15, alphaTest: 0.35, envMapIntensity: 0.7 });
    const rackGear = inRack && !!rackSize(d).u;
    const rad = d.type === 'internet' ? 0 : rackGear ? 1.2 : Math.max(0.5, Math.min(6, h / 6, w / 12));
    const box = new THREE.Mesh(rad ? new RoundedBoxGeometry(w, h, dep, 2, rad) : new THREE.BoxGeometry(w, h, dep), d.type === 'internet' ? faceMat : sideMat);
    box.position.set(x, y + h / 2, zFront - dep / 2); box.castShadow = box.receiveShadow = true;
    box.userData = { dev: d.id };
    grp.add(box); this.pickables.push(box);
    o.box = box; o.mats = [sideMat, faceMat]; o.front = zFront; o.cx = x; o.y = y;
    // front panel (the drawn face, with ears beyond the body for rail gear)
    let fw = w;
    if (ft?.rail && inRack) fw = L.railW; else if (ft?.rail) fw = w * (ft.vw / ft.g.w);
    if (ft) { const face = new THREE.Mesh(new THREE.PlaneGeometry(fw, h), faceMat); face.position.set(x, y + h / 2, zFront + 0.4); face.userData = { dev: d.id }; face.receiveShadow = true; grp.add(face); this.pickables.push(face); }
    // vented lid on rack gear
    if (rackGear && dep > 100) { const lid = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.7, dep * 0.5), this.lidMat ||= Object.assign(new THREE.MeshStandardMaterial({ color: '#000', transparent: true, opacity: 0.55, alphaMap: this.M.lid, depthWrite: false }), { userData: { keep: true } })); lid.rotation.x = -Math.PI / 2; lid.position.set(x, y + h + 0.3, zFront - dep * 0.35); lid.userData.noPick = true; grp.add(lid); }
    // ports (hit targets + world positions)
    if (ft && ft.g.port) {
      for (let p = 1; p <= devPorts(d); p++) {
        const [px, py] = ft.g.port(p);
        const X = x + ((px - (-ft.g.w / 2 - ft.ex)) / ft.vw - 0.5) * fw, Y = y + h / 2 - ((py + ft.vh / 2) / ft.vh - 0.5) * h;
        const pos = new THREE.Vector3(X, Y, zFront + 1);
        o.ports[p] = pos;
        const hit = new THREE.Mesh(new THREE.BoxGeometry(Math.max(10, fw / ft.vw * 12), Math.max(9, h / ft.vh * 11), 6), new THREE.MeshBasicMaterial({ color: '#39d0ff', transparent: true, opacity: 0, depthWrite: false }));
        hit.position.copy(pos).add(new THREE.Vector3(0, 0, 3)); hit.userData = { dev: d.id, port: p };
        grp.add(hit); this.portHits.push(hit);
      }
    }
    // power LED
    if (d.type !== 'internet' && !(d.type === 'patch' || d.type === 'patch10')) {
      const led = new THREE.Mesh(new THREE.SphereGeometry(2.4, 14, 10), new THREE.MeshStandardMaterial({ color: '#222', emissive: '#000', emissiveIntensity: 7, roughness: 0.2 }));
      led.position.set(x + (ft?.rail ? fw / 2 - 22 : w / 2 - 10), y + h - Math.min(9, h * 0.25), zFront + 1.5); grp.add(led); o.led = led;
    }
    // link lights over used ports
    for (const p of this.usedPorts(d)) {
      if (!o.ports[p]) continue;
      const m = new THREE.Mesh(new THREE.BoxGeometry(3, 2, 1.2), new THREE.MeshStandardMaterial({ color: '#111', emissive: '#000', emissiveIntensity: 6 }));
      m.position.copy(o.ports[p]).add(new THREE.Vector3(3.5, 6.5, 0.5)); grp.add(m); o.leds.push(m);
    }
    // fans: rear grilles (top for a Pi's active cooler)
    const cool = COOLING[d.type] || (spec(d).poe && rackSize(d).u ? { fans: [[40], [40]] } : d.type === 'ups' ? { fans: [[60]] } : spec(d).fan ? { fans: [[d.type === 'fan10' ? 80 : 120], [d.type === 'fan10' ? 80 : 120]], front: true } : null);
    if (cool && cool.fans.length) {
      const n = Math.min(cool.fans.length, 3), mm = Math.min(cool.fans[0][0], h - 4, w / n - 6);
      for (let i = 0; i < n; i++) {
        const fg = new THREE.Group();
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(mm * 0.17, mm * 0.17, 3, 14), new THREE.MeshStandardMaterial({ color: '#15171a' }));
        hub.rotation.x = Math.PI / 2; fg.add(hub);
        for (let b = 0; b < 5; b++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(mm * 0.42, mm * 0.14, 1), new THREE.MeshStandardMaterial({ color: '#202327' })); bl.position.x = mm * 0.25; const piv = new THREE.Group(); piv.rotation.z = b * Math.PI * 2 / 5; bl.rotation.x = 0.35; piv.add(bl); fg.add(piv); }
        const ring = new THREE.Mesh(new THREE.TorusGeometry(mm * 0.48, 1.4, 6, 24), new THREE.MeshStandardMaterial({ color: '#3a3f46', metalness: 0.5 })); fg.add(ring);
        if (d.type === 'pi') { fg.rotation.x = -Math.PI / 2; fg.position.set(x, y + h + 2, zFront - dep / 2); }
        else if (cool.front) { fg.position.set(x + (i - (n - 1) / 2) * (w / n), y + h / 2, zFront + 2); }
        else { fg.rotation.y = Math.PI; fg.position.set(x + (i - (n - 1) / 2) * (w / n), y + h / 2, zFront - dep - 1.5); }
        grp.add(fg); o.fans.push(fg);
      }
    }
    o.rear = new THREE.Vector3(x, y + h * 0.5, zFront - dep);
    this.world.add(grp);
    this.objs.set(d.id, o);
  }

  tube(pts, r, col, seg = 48) {
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const len = curve.getLength();
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(seg, Math.min(240, Math.round(len / 6))), r, 12, false), new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 }));
    m.castShadow = true; return m;
  }
  // a cable along right-angled waypoints with rounded bends (how dressed cables look)
  dressedTube(pts, r, col, bend = 14) {
    const V = (p) => p.clone();
    const P = pts.filter((p, i) => !i || p.distanceTo(pts[i - 1]) > 0.05);
    const path = new THREE.CurvePath();
    let cur = V(P[0]);
    for (let i = 1; i < P.length - 1; i++) {
      const p = P[i], din = p.clone().sub(P[i - 1]), dout = P[i + 1].clone().sub(p);
      const l1 = din.length(), l2 = dout.length(); din.normalize(); dout.normalize();
      const rr = Math.min(bend, l1 / 2, l2 / 2);
      if (rr < 0.3 || din.dot(dout) > 0.999) { if (p.distanceTo(cur) > 0.05) path.add(new THREE.LineCurve3(cur, V(p))); cur = V(p); continue; }
      const a = p.clone().addScaledVector(din, -rr), b = p.clone().addScaledVector(dout, rr);
      if (a.distanceTo(cur) > 0.05) path.add(new THREE.LineCurve3(cur, a));
      path.add(new THREE.QuadraticBezierCurve3(a, V(p), b)); cur = b;
    }
    const z = P[P.length - 1]; if (z.distanceTo(cur) > 0.05) path.add(new THREE.LineCurve3(cur, V(z)));
    const len = path.getLength();
    const m = new THREE.Mesh(new THREE.TubeGeometry(path, Math.max(24, Math.min(600, Math.round(len / 4))), r, 10, false), new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.45 }));
    m.castShadow = true; return m;
  }
  // Dressed cabling, like a finished install: every lead leaves its port straight, turns down under the
  // port row, runs along to the side of the rack and down a vertical channel held by velcro ties; leads
  // between neighbouring ports (patch panel → switch) are short tidy loops; runs to the desk go down the
  // channel, along the floor in a bundle, up the back of the desk and along a tray at its back edge.
  buildCables() {
    if (this.E.looks?.cables === 'curved') return this.buildCablesLoose();
    const L = this.L, V3 = (x, y, z) => new THREE.Vector3(x, y, z);
    cableNumbers(this.net);
    const towardDesk = L.deskX0 + L.deskW / 2 >= 0 ? 1 : -1;
    const floorY = 9, deskY = DESK_H + 6, zBack = L.deskZ0 - L.deskD;
    const verts = { '-1': [], 1: [] };
    let k = 0;
    for (const l of this.net.links) {
      if (l.media === 'wifi') continue;
      const A = this.objs.get(l.a), B = this.objs.get(l.b); if (!A || !B) continue;
      const pa = A.ports[l.pa] || V3(A.cx, A.y + A.h / 2, A.front), pb = B.ports[l.pb] || V3(B.cx, B.y + B.h / 2, B.front);
      const lz = (k % 5) * 5.5, lx = (Math.floor(k / 5) % 4) * 5.5; k++;
      const fibre = MEDIA[l.media]?.kind === 'fibre', rad = fibre ? 1.6 : 2.5;
      const zr = 44 + lz, zb = zBack + 45 + lz, zbh = zBack - 16 - lz;
      const chanX = (s) => s * (L.railW / 2 + 12 + lx);
      // port → down under the port row → along to the side channel
      const rackOut = (p, s) => { const y = p.y - 9, x = chanX(s); return [p.clone().setZ(p.z + 30), V3(p.x, p.y, zr), V3(p.x, y, zr), V3(x, y, zr)]; };
      let pts;
      if (A.inRack && B.inRack) {
        if (Math.abs(pa.x - pb.x) < 70 && Math.abs(pa.y - pb.y) < 4 * UH) {
          const z = Math.max(pa.z, pb.z) + 34 + lz * 0.5;
          pts = [pa.clone().setZ(pa.z + 30), V3(pa.x, pa.y, z), V3(pb.x, pb.y, z), pb.clone().setZ(pb.z + 30)];
        } else {
          const s = (pa.x + pb.x) / 2 >= 0 ? 1 : -1, x = chanX(s);
          const a = rackOut(pa, s), b = rackOut(pb, s);
          verts[s].push({ x, z: zr, y0: Math.min(pa.y, pb.y) - 9, y1: Math.max(pa.y, pb.y) - 9, r: rad });
          pts = [...a, ...b.reverse()];
        }
      } else {
        // each end walks to a trunk point on the desk tray or the floor
        const leg = (o, p) => {
          if (o.inRack) {
            const s = towardDesk, x = chanX(s), out = s * (L.outer / 2 + 26 + lx);
            const bottom = L.small ? deskY : floorY;
            verts[s].push({ x, z: zr, y0: bottom, y1: p.y - 9, r: rad });
            const pts0 = [...rackOut(p, s), V3(x, bottom, zr), V3(out, bottom, zr)];
            if (L.small) pts0.push(V3(out, deskY, zb));
            return { pts: pts0, lvl: L.small ? 'desk' : 'floor' };
          }
          if (o.d.type === 'internet') return { pts: [p.clone().setZ(p.z + 30), V3(p.x, p.y, p.z + 46 + lz), V3(p.x, floorY, p.z + 46 + lz)], lvl: 'floor' };
          const zd = p.z + 46 + lz;
          return { pts: [p.clone().setZ(p.z + 30), V3(p.x, p.y, zd), V3(p.x, deskY, zd), V3(p.x, deskY, zb)], lvl: 'desk' };
        };
        const ea = leg(A, pa), eb = leg(B, pb);
        // a desk end that must reach the floor: along the tray to the end of the desk, over the back edge, down
        const down = (e, toward) => {
          const t = e.pts[e.pts.length - 1];
          const cx = toward >= 0 ? L.deskX0 + L.deskW - 40 - lx : L.deskX0 + 40 + lx;
          e.pts.push(V3(cx, deskY, t.z), V3(cx, deskY, zbh), V3(cx, floorY, zbh)); e.lvl = 'floor';
        };
        if (ea.lvl !== eb.lvl) { const e = ea.lvl === 'desk' ? ea : eb, o = ea.lvl === 'desk' ? eb : ea; down(e, (o.pts[o.pts.length - 1].x) - L.deskX0 - L.deskW / 2); }
        const ta = ea.pts[ea.pts.length - 1], tb = eb.pts[eb.pts.length - 1];
        const mid = ea.lvl === 'floor' ? [V3(ta.x, floorY, tb.z)] : (Math.abs(ta.z - tb.z) > 0.5 ? [V3(ta.x, deskY, tb.z)] : []);
        pts = [...ea.pts, ...mid, ...eb.pts.reverse()];
      }
      const col = cableColour(l);
      const t = this.dressedTube(pts, rad, col, fibre ? 18 : 14);
      t.userData = { link: l.id, a: l.a, b: l.b }; this.world.add(t); this.pickables.push(t); this.cables.push(t);
      for (const [p, end, no] of [[pa, A, l.pa], [pb, B, l.pb]]) {
        const sfp = !!no && no > rj45(end.d);
        const plug = this.plug(col, sfp || fibre);
        plug.position.copy(p); plug.traverse((m) => { m.userData = { link: l.id }; if (m.isMesh) this.pickables.push(m); });
        this.world.add(plug);
        // printed label sleeve just behind the boot
        const sl = new THREE.Mesh(new THREE.CylinderGeometry(rad + 1.1, rad + 1.1, 9, 14), this.sleeveMat ||= Object.assign(new THREE.MeshStandardMaterial({ color: '#f3f1ea', roughness: 0.7 }), { userData: { keep: true } }));
        sl.rotation.x = Math.PI / 2; sl.position.copy(p).add(V3(0, 0, Math.min(40, 30 + (zr - 30) / 2))); sl.userData = { link: l.id }; this.pickables.push(sl); this.world.add(sl);
      }
    }
    this.buildTies(verts);
  }
  // velcro ties every ~16 cm around each vertical bundle, on a lacing bar when the rack has room
  buildTies(verts) {
    const L = this.L, mat = this.tieMat ||= Object.assign(new THREE.MeshStandardMaterial({ color: '#1b1d21', roughness: 0.95 }), { userData: { keep: true } });
    for (const [side, vs] of Object.entries(verts)) {
      if (!vs.length) continue;
      const s = +side, y0 = Math.min(...vs.map((v) => v.y0)), y1 = Math.max(...vs.map((v) => v.y1));
      if (!L.ten && L.r) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(36, Math.max(40, y1 - y0 + 60), 3), mat);
        bar.position.set(s * (L.railW / 2 + 22), (y0 + y1) / 2, 36); bar.castShadow = true; this.world.add(bar);
      }
      for (let y = y0 + 50; y < y1 - 10; y += 160) {
        const here = vs.filter((v) => y >= v.y0 && y <= v.y1); if (!here.length) continue;
        const pad = 3.6, xs = here.map((v) => v.x), zs = here.map((v) => v.z);
        const x0 = Math.min(...xs) - pad - 2.5, x1 = Math.max(...xs) + pad + 2.5, z0 = Math.min(Math.min(...zs) - pad - 2.5, 38), z1 = Math.max(...zs) + pad + 2.5;
        const ring = new THREE.Group(), h = 10, t = 1.6;
        for (const [w, d, x, z] of [[x1 - x0, t, (x0 + x1) / 2, z1], [x1 - x0, t, (x0 + x1) / 2, z0], [t, z1 - z0, x0, (z0 + z1) / 2], [t, z1 - z0, x1, (z0 + z1) / 2]]) {
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = true; ring.add(m);
        }
        this.world.add(ring);
      }
    }
  }
  // the old look: leads that sag between the ports
  buildCablesLoose() {
    for (const l of this.net.links) {
      if (l.media === 'wifi') continue;
      const A = this.objs.get(l.a), B = this.objs.get(l.b); if (!A || !B) continue;
      const pa = A.ports[l.pa] || new THREE.Vector3(A.cx, A.y + A.h / 2, A.front), pb = B.ports[l.pb] || new THREE.Vector3(B.cx, B.y + B.h / 2, B.front);
      const out = (p) => p.clone().add(new THREE.Vector3(0, -10, 62));
      const tail = (p) => p.clone().add(new THREE.Vector3(0, 0, 32));
      const pts = [tail(pa), out(pa)];
      const dist = pa.distanceTo(pb);
      if (A.inRack && B.inRack) {
        const mid = pa.clone().lerp(pb, 0.5); mid.z = Math.min(mid.z + 55 + dist * 0.05, 84); mid.y = Math.min(pa.y, pb.y) - 20 - dist * 0.12;
        const side = (Math.abs(pa.x - pb.x) < 60 ? 1 : 0) * (this.L.railW / 2 - 30) * (pa.x < 0 ? -1 : 1);
        if (side) mid.x = side;
        pts.push(mid);
      } else {
        const low = (p, o) => new THREE.Vector3(p.x, (o.inRack ? this.L.base : DESK_H) + 6, Math.max(p.z + 40, this.L.deskZ0 - 120));
        const ra = low(pa, A), rb = low(pb, B);
        if (A.inRack && !this.L.small) ra.y = 6; if (B.inRack && !this.L.small) rb.y = 6;
        pts.push(ra, rb);
      }
      pts.push(out(pb), tail(pb));
      const col = cableColour(l);
      const t = this.tube(pts, l.media === 'os2' || l.media === 'fibre' ? 1.6 : 2.6, col);
      t.userData = { link: l.id, a: l.a, b: l.b }; this.world.add(t); this.pickables.push(t); this.cables.push(t);
      const fibre = MEDIA[l.media]?.kind === 'fibre';
      for (const [p, end, no] of [[pa, A, l.pa], [pb, B, l.pb]]) {
        const sfp = !!no && no > rj45(end.d);
        const plug = this.plug(col, sfp || fibre);
        plug.position.copy(p); plug.traverse((m) => { m.userData = { link: l.id }; if (m.isMesh) this.pickables.push(m); });
        this.world.add(plug);
      }
    }
  }
  // RJ45 plug (clear 8P8C body with gold contacts, coloured boot with strain relief) or an LC duplex
  // fibre connector in an SFP module
  plug(col, sfp) {
    const g = new THREE.Group();
    const bootMat = new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.35, clearcoat: 0.5, transparent: true, opacity: 0.94 });
    if (sfp) {
      const mod = new THREE.Mesh(new THREE.BoxGeometry(13, 8.5, 16), this.M.chrome); mod.position.z = 6; g.add(mod);
      const pull = new THREE.Mesh(new THREE.BoxGeometry(13, 3, 10), new THREE.MeshStandardMaterial({ color: '#2f7be0', roughness: 0.5 })); pull.position.set(0, -4, 16); g.add(pull);
      for (const x of [-3, 3]) { const lc = new THREE.Mesh(new THREE.BoxGeometry(4.8, 4.8, 14), bootMat); lc.position.set(x, 0, 20); g.add(lc); }
    } else {
      const clear = new THREE.Mesh(new RoundedBoxGeometry(11.6, 8, 13, 2, 0.8), this.clearMat ||= Object.assign(new THREE.MeshPhysicalMaterial({ color: '#e8f1f7', roughness: 0.1, transmission: 0.6, thickness: 4, transparent: true, opacity: 0.55 }), { userData: { keep: true } }));
      clear.position.z = 4; g.add(clear);
      const pins = new THREE.Mesh(new THREE.BoxGeometry(8, 1, 6), this.M.copper); pins.position.set(0, 3.2, 1.5); g.add(pins);
      const boot = new THREE.Mesh(new RoundedBoxGeometry(12.5, 9.5, 16, 2, 2.5), bootMat); boot.position.z = 17; g.add(boot);
      const relief = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4.6, 10, 14), bootMat); relief.rotation.x = Math.PI / 2; relief.position.z = 29; g.add(relief);
    }
    g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    return g;
  }
  // power cords from the back of each device to its UPS or the power strip
  buildPower() {
    this._pl = 0;
    for (const o of this.objs.values()) {
      const d = o.d;
      const t = spec(d); if (d.type === 'internet' || t.passive || (t.pd && d.powered !== 'adapter') || ['mobile', 'laptop'].includes(d.type)) continue;
      const ups = d.ups && this.objs.get(d.ups);
      const to = ups ? ups.rear.clone().add(new THREE.Vector3(0, -ups.h * 0.2, 0)) : this.stripPos.clone().add(new THREE.Vector3(80 - 40 * (this._pc = ((this._pc || 0) + 1) % 5), 22, -10));
      const from = o.rear.clone();
      if (this.E.looks?.cables === 'curved') {
        const a = from.clone().add(new THREE.Vector3(0, -10, -30)), b = to.clone().add(new THREE.Vector3(0, 0, -30));
        const floorY = Math.min(a.y, b.y) - 40;
        const m1 = a.clone(); m1.y = floorY; const m2 = b.clone(); m2.y = floorY;
        this.world.add(this.tube([from, a, m1, m2, b, to], 2.4, '#141618', 40)); continue;
      }
      // dressed: straight back, across to the rear corner opposite the data cables, down that channel, across to the outlet
      const L = this.L, V3 = (x, y, z) => new THREE.Vector3(x, y, z), lane = (this._pl = ((this._pl || 0) + 1)) % 6;
      const fy = (L.small ? DESK_H : 0) + 9 + lane * 1.5;
      const back = Math.min(from.z, to.z) - 34 - lane * 5;
      const away = L.deskX0 + L.deskW / 2 >= 0 ? -1 : 1, cx = away * (L.railW / 2 + 14 + lane * 5);
      let pts;
      if (o.inRack && ups?.inRack) pts = [from, V3(from.x, from.y, back), V3(cx, from.y, back), V3(cx, to.y, back), V3(to.x, to.y, back), to];
      else if (o.inRack) pts = [from, V3(from.x, from.y, back), V3(cx, from.y, back), V3(cx, fy, back), V3(to.x, fy, back), V3(to.x, fy, to.z), to];
      else { const zb = L.deskZ0 - L.deskD - 20 - lane * 5; pts = [from, V3(from.x, from.y, zb), V3(from.x, fy, zb), V3(to.x, fy, zb), V3(to.x, fy, to.z), to]; }
      this.world.add(this.dressedTube(pts, 2.4, '#141618', 16));
    }
  }

  fitCamera() {
    const L = this.L;
    const cy = L.r ? L.base + L.H / 2 + (L.small ? 40 : 0) : DESK_H + 150;
    const tx = L.r ? (L.small ? 90 : 250) : L.deskX0 + 1000;
    this.controls.target.set(tx, cy, -120);
    const span = L.r ? Math.max(L.H * 1.35, L.small ? 820 : 1200) : 1300;
    this.cam.position.set(tx + span * 0.42, cy + span * 0.42, span * 2.05);
    this.controls.update(); this._camSet = true;
  }
  focus(id) {
    const o = this.objs.get(id); if (!o) return;
    const c = new THREE.Vector3(o.cx, o.y + o.h / 2, o.front - o.dep / 2);
    const off = this.cam.position.clone().sub(this.controls.target).setLength(Math.max(450, o.w * 2.2));
    this.controls.target.copy(c); this.cam.position.copy(c).add(off); this.controls.update();
  }

  // ------------------------------------------------------------------ sitting at a computer
  // a desktop PC or laptop: the camera moves in front of its screen and its desktop opens on it
  seatable(id) { const d = this.net.devices.find((x) => x.id === id); return !!d && ['pc', 'laptop'].includes(d.type) && !!this.objs.get(id)?.screen?.mesh; }
  sitAt(id) {
    const m = this.objs.get(id)?.screen?.mesh; if (!m) return;
    if (!this.seat) this.seat = { back: { pos: this.cam.position.clone(), tgt: this.controls.target.clone() } };
    this.seat.id = id;
    const { c, n } = this.screenFrame(m), g = m.geometry.parameters;
    const w = this._vw || this.host.clientWidth || 800, h = this.host.clientHeight || 600, mis = this.E._mis?.box;
    const free = Math.max(300, w - (mis && !mis.hidden ? mis.offsetWidth + 14 : 0) - 30), t = Math.tan(THREE.MathUtils.degToRad(this.cam.fov) / 2);
    const dist = Math.max(g.height / 0.8 / 2 / t, g.width / 0.94 / 2 / t * (h / free));
    this.controls.enabled = false; this.host.classList.add('seated'); this._occ = null;
    this.tip.hidden = true; this.E.leaveDesktop?.();
    this.flyTo(c.clone().addScaledVector(n, dist), c, () => this.E.useDesktop?.(id));
    this.hint();
  }
  standUp() {
    if (!this.seat) return;
    const b = this.seat.back; this.seat = null;
    this.E.leaveDesktop?.(); this.host.classList.remove('seated'); this._occ = null;
    this.flyTo(b.pos, b.tgt, () => { this.controls.enabled = true; });
    this.hint();
  }
  screenFrame(m) {
    m.updateWorldMatrix(true, false);
    const c = new THREE.Vector3().setFromMatrixPosition(m.matrixWorld);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(m.getWorldQuaternion(new THREE.Quaternion())).normalize();
    return { c, n };
  }
  flyTo(pos, tgt, done) { this.fly = { p0: this.cam.position.clone(), q0: this.controls.target.clone(), p1: pos, q1: tgt.clone(), t: 0, done }; }
  // the seated computer's screen in canvas-wrap pixels
  screenRect() {
    const m = this.objs.get(this.seat?.id)?.screen?.mesh; if (!m || this.fly) return null;
    m.updateWorldMatrix(true, false);
    const g = m.geometry.parameters, r = this.renderer.domElement.getBoundingClientRect(), wr = this.E.canvasWrap.getBoundingClientRect();
    const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector3(x * g.width / 2, y * g.height / 2, 0).applyMatrix4(m.matrixWorld).project(this.cam));
    const xs = P.map((p) => (p.x + 1) / 2 * r.width + r.left - wr.left), ys = P.map((p) => (1 - p.y) / 2 * r.height + r.top - wr.top);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }

  // ------------------------------------------------------------------ interaction
  ndc(e) { const r = this.renderer.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); }
  pick(e) {
    this.ray.setFromCamera(this.ndc(e), this.cam);
    const hp = this.ray.intersectObjects(this.portHits, false)[0];
    const hits = this.ray.intersectObjects(this.pickables, false).filter((h) => !h.object.userData.noPick);
    const h = hits[0];
    if (hp && (!h || hp.distance <= h.distance + 8)) return { dev: hp.object.userData.dev, port: hp.object.userData.port, point: hp.point };
    if (!h) return null;
    return { dev: h.object.userData.dev, link: h.object.userData.link, point: h.point };
  }
  // the rack unit under the pointer (on the plane of the rack front)
  slotAt(e) {
    const L = this.L; if (!L.r) return null;
    this.ray.setFromCamera(this.ndc(e), this.cam);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), p)) return null;
    if (Math.abs(p.x) > L.outer / 2 + 120) return { out: true, p };
    const u = Math.floor((p.y - L.base - L.plinth) / UH) + 1;
    return { u: Math.max(1, Math.min(L.r.u, u)), p, inside: u >= 1 && u <= L.r.u };
  }
  fits(d, top) {
    const prev = d.rackU; d.rackU = top;
    const errs = rackIssues(this.net).filter((i) => i.ids?.includes(d.id));
    if (prev === undefined) delete d.rackU; else d.rackU = prev;
    return errs;
  }
  down(e) {
    if (e.button !== 0) return;
    const E = this.E;
    // placing a part from the library
    if (E.place?.kind === 'dev' || (E.place && !E.place.kind)) {
      e.stopImmediatePropagation(); e.preventDefault();
      const s = this.slotAt(e), type = E.place.type;
      const d = E.addDevice(type, [Math.round(Math.random() * 400), Math.round(Math.random() * 300)]);
      if (s && s.inside && rackable(d)) {
        const n = rackUnits(d), top = Math.min(this.L.r.u, s.u + n - 1);
        const errs = this.fits(d, top);
        if (errs.length) { E.app.toast(errs[0].msg, 'warn'); } else d.rackU = top;
      }
      E.sel = new Set([d.id]); if (!e.shiftKey) { E.place = null; E.renderLib(); }
      E.commit();
      return;
    }
    if (this.panMode || e.shiftKey || e.ctrlKey) return; // OrbitControls pans
    const h = this.pick(e);
    if (!h) return; // orbit
    e.stopImmediatePropagation(); e.preventDefault();
    this.downAt = [e.clientX, e.clientY];
    if (h.port) { this.wire = { dev: h.dev, port: h.port, from: this.objs.get(h.dev).ports[h.port] }; return; }
    if (h.link) { E.sel = new Set([h.link]); E.renderProps(); E.app.renderRibbon(); this.applySel(); return; }
    if (h.dev) {
      E.sel = new Set([h.dev]); E.renderProps(); E.app.renderRibbon(); this.applySel();
      if (this.seatable(h.dev) && this.seat?.id !== h.dev) this.sitClick = h.dev;
      const d = this.net.devices.find((x) => x.id === h.dev);
      if (d && rackable(d) && this.L.r) this.drag = { d, start: d.rackU, moved: false };
    }
  }
  move(e) {
    if (!this.isOpen) return;
    if (this.wire) { this.drawWire(e); return; }
    if (this.drag) {
      if (!this.drag.moved && Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) < 5) return;
      this.drag.moved = true;
      const s = this.slotAt(e); this.showGhost(this.drag.d, s); return;
    }
    if (e.target !== this.renderer.domElement) return;
    if (this.E.place) { const s = this.slotAt(e); this.showGhost({ type: this.E.place.type, id: '_new' }, s && s.inside ? s : null); this.hint(`Click a free rack unit to install the ${NET_TYPES[this.E.place.type]?.label || 'part'} — or anywhere else to put it on the desk`); return; }
    const h = this.pick(e);
    this.hover = h; this.hoverPort = h?.port ? h : null;
    this.renderer.domElement.style.cursor = h?.port ? 'crosshair' : h?.dev || h?.link ? 'pointer' : 'grab';
    this.showTip(e, h);
  }
  up(e) {
    if (!this.isOpen) return;
    if (this.sitClick) {
      const id = this.sitClick; this.sitClick = null;
      if (this.downAt && Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) < 6) { this.sitAt(id); return; }
    }
    if (this.wire) {
      const h = this.pick(e), W = this.wire; this.wire = null; this.clearWire();
      if (h?.port && h.dev !== W.dev) this.patch(W.dev, W.port, h.dev, h.port);
      else if (h?.port && h.dev === W.dev && h.port !== W.port) this.E.app.toast('Looping a device back into itself does nothing', 'warn');
      return;
    }
    if (this.drag) {
      const D = this.drag; this.drag = null; this.clearGhost();
      if (!D.moved) return;
      const s = this.slotAt(e), d = D.d;
      if (!s || s.out) { if (d.rackU) { delete d.rackU; this.E.app.toast(`${d.name} taken out of the rack`, 'info'); this.E.commit(); } return; }
      const n = rackUnits(d), top = Math.min(this.L.r.u, s.u + n - 1);
      const errs = this.fits(d, top);
      if (errs.length) { this.E.app.toast(errs[0].msg, 'warn'); return; }
      if (d.rackU !== top) { d.rackU = top; this.E.commit(); }
    }
  }
  patch(a, pa, b, pb) {
    const net = this.net, E = this.E;
    const taken = (id, p) => net.links.some((l) => l.media !== 'wifi' && ((l.a === id && l.pa === p) || (l.b === id && l.pb === p)));
    const A = net.devices.find((x) => x.id === a), B = net.devices.find((x) => x.id === b);
    if (taken(a, pa) || taken(b, pb)) { E.app.toast('That port already has a cable — unplug it first (click the cable, Delete)', 'warn'); return; }
    if (net.links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) { E.app.toast(`${A.name} and ${B.name} are already connected`, 'warn'); return; }
    const kA = pa <= rj45(A) ? 'rj45' : 'sfp', kB = pb <= rj45(B) ? 'rj45' : 'sfp';
    let media = kA === 'sfp' && kB === 'sfp' ? 'fibre' : (spec(A).speed || 1000) >= 10000 && (spec(B).speed || 1000) >= 10000 ? 'cat6a' : 'cat6';
    if ((kA === 'sfp') !== (kB === 'sfp')) media = 'cat6a'; // SFP+ to RJ45 module
    if (A.type === 'modem' && pa > rj45(A)) media = 'os2';
    const l = { id: `l${Date.now().toString(36)}`, a, b, media, pa, pb, len: this.L.small ? 0.5 : 1 };
    net.links.push(l); labAutoAddress(net); E.sel = new Set([l.id]); E.commit();
    E.app.toast(`Patched ${A.name} port ${pa} → ${B.name} port ${pb}`, 'info');
  }
  drawWire(e) {
    this.clearWire();
    this.ray.setFromCamera(this.ndc(e), this.cam);
    const p = new THREE.Vector3(); const W = this.wire;
    const h = this.pick(e);
    const end = h?.port ? this.objs.get(h.dev).ports[h.port] : (this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -(W.from.z + 40)), p) ? p : W.from);
    const mid = W.from.clone().lerp(end, 0.5); mid.z += 50; mid.y -= 30;
    this.wireMesh = this.tube([W.from, W.from.clone().add(new THREE.Vector3(0, 0, 30)), mid, end.clone().add(new THREE.Vector3(0, 0, 30)), end], 2.6, h?.port && h.dev !== W.dev ? '#2fd27a' : '#2f6fd0', 32);
    this.world.add(this.wireMesh);
    this.hint(h?.port && h.dev !== W.dev ? `Release to patch into ${this.net.devices.find((x) => x.id === h.dev)?.name} port ${h.port}` : 'Drag to a free port on another device');
  }
  clearWire() { if (this.wireMesh) { this.world.remove(this.wireMesh); this.wireMesh.geometry.dispose(); this.wireMesh = null; } }
  showGhost(d, s) {
    this.clearGhost();
    const L = this.L; if (!s || !L.r) return;
    if (s.out) { this.hint('Release to take it out of the rack (it goes on the desk)'); return; }
    const n = rackUnits(d) || 1, top = Math.min(L.r.u, s.u + n - 1);
    const real = this.net.devices.find((x) => x.id === d.id);
    const errs = real ? this.fits(real, top) : (rackable(d) ? this.fitsNew(d, top) : [{ msg: 'Not a rack-mount part — it goes on the desk' }]);
    const g = new THREE.Mesh(new THREE.BoxGeometry(L.railW, n * UH - 2, 40), new THREE.MeshBasicMaterial({ color: errs.length ? '#ff4d4d' : '#3ddc84', transparent: true, opacity: 0.32, depthWrite: false }));
    g.position.set(0, this.slotY(top - n + 1) + (n * UH) / 2, 25); this.world.add(g); this.ghost = g;
    this.hint(errs.length ? `✗ ${errs[0].msg}` : `U${top - n + 1}${n > 1 ? `–U${top}` : ''}: release to install here`);
  }
  fitsNew(d, top) { const tmp = { ...d, id: '_new', name: NET_TYPES[d.type]?.label || 'Part' }; this.net.devices.push(tmp); const e = this.fits(tmp, top); this.net.devices.pop(); return e; }
  clearGhost() { if (this.ghost) { this.world.remove(this.ghost); this.ghost.geometry.dispose(); this.ghost = null; } }
  showTip(e, h) {
    if (!h || this.drag || this.wire) { this.tip.hidden = true; if (!this.wire && !this.drag) this.hint(); return; }
    const r = this.host.getBoundingClientRect();
    let html = '';
    if (h.link) { const l = this.net.links.find((x) => x.id === h.link); const A = this.net.devices.find((x) => x.id === l?.a), B = this.net.devices.find((x) => x.id === l?.b); html = `<b>${l ? esc(cableTag(l)) + ' · ' : ''}${MEDIA[l?.media]?.label || 'Cable'}</b>${l?.len ? ` · ${l.len} m` : ''}<br>${esc(A?.name)} ${l?.pa ? `#${l.pa}` : ''} ↔ ${esc(B?.name)} ${l?.pb ? `#${l.pb}` : ''}<br><small>Click to select · Delete unplugs it</small>`; }
    else {
      const d = this.net.devices.find((x) => x.id === h.dev); if (!d) return;
      const s = this.sim.st.get(d.id), st = this.lastS?.devs.get(d.id);
      html = `<b>${esc(d.name)}</b> <small>${esc(NET_TYPES[d.type]?.label || '')}</small>`;
      if (h.port) html += `<br>Port ${h.port}${this.usedPorts(d).includes(h.port) ? ' (in use)' : ' — drag to another port to patch a cable'}`;
      if (isComputer(d)) { const hw = hardware(d); html += `<br><small>${esc(CPUS[hw.cpu]?.label)} · ${hw.ram} GB · ${esc(OSES[osOf(d)]?.label || 'no OS')}</small>`; }
      if (!h.port && this.seatable(d.id) && this.seat?.id !== d.id) html += '<br><small><b>Click to sit at it</b> — use its browser and terminal</small>';
      if (this.sim.on && s) html += `<br>${phaseText(s)} · ${Math.round(s.wall)} W${isComputer(d) ? ` · CPU ${Math.round(s.temp)} °C · fan ${Math.round(s.fan * 100)} %` : ''}`;
      else if (st && st.kind !== 'off') html += `<br><small>At this load: ${Math.round(st.wall)} W${isComputer(d) ? `, CPU ≈ ${Math.round(st.temp)} °C` : ''}</small>`;
      if (!h.port) html += `<br><small>${d.rackU ? `U${d.rackU} · drag up/down to move, out to the side to unrack` : rackable(d) && this.L.r ? 'Drag into the rack to install it' : ''}</small>`;
    }
    this.tip.innerHTML = html; this.tip.hidden = false;
    this.tip.style.left = `${Math.min(r.width - 260, e.clientX - r.left + 16)}px`; this.tip.style.top = `${e.clientY - r.top + 14}px`;
  }
  hint(t) { this.hintEl.textContent = t || (this.seat ? `Sitting at ${this.net.devices.find((d) => d.id === this.seat.id)?.name || 'the computer'} — use its browser and terminal on the screen · click another computer to move to it · Esc or Stand up to leave` : this.L?.r ? 'Drag to orbit · right-drag, Shift+drag, two-finger scroll or arrow keys pan · wheel / pinch zooms · drag a device to another U · drag from a port to another port to patch · pick a part on the left and click a free U' : 'Choose a rack (top bar) to start building — or browse the desk'); }
  applySel() {
    for (const o of this.objs.values()) { const s = this.E.sel.has(o.d.id); o.mats[0].emissive?.set(s ? '#1d4fa0' : '#000000'); o.mats[0].emissiveIntensity = s ? 0.55 : 1; }
    // a selected cable, or every cable of a selected device, glows so you can follow it
    for (const c of this.cables || []) { const u = c.userData, s = this.E.sel.has(u.link) || this.E.sel.has(u.a) || this.E.sel.has(u.b); c.material.emissive.set(s ? '#ffd33a' : '#000'); c.material.emissiveIntensity = s ? 0.55 : 1; }
    this.renderHud();
  }

  // ------------------------------------------------------------------ frame
  frame(t) {
    const dt = Math.min(0.5, (t - this.last) / 1000); // up to 0.5 s a frame: slow graphics do not slow the lab's clock
    this.last = t;
    if (this.fly) {
      const F = this.fly; F.t = Math.min(1, F.t + dt / 0.75); const k = F.t * F.t * (3 - 2 * F.t);
      this.cam.position.lerpVectors(F.p0, F.p1, k); this.controls.target.lerpVectors(F.q0, F.q1, k);
      if (F.t >= 1) { this.fly = null; F.done?.(); }
    }
    this.controls.update();
    const S = this.sim.step(this.net, dt, this.S || (this.S = steady(this.net)));
    this.lastS = S;
    this.stripSwitch?.material.emissive.set(this.sim.on ? '#ff3a2a' : '#000');
    const blink = (hz) => Math.floor(t / 1000 * hz) % 2 === 0;
    for (const o of this.objs.values()) {
      const s = this.sim.st.get(o.d.id); if (!s) continue;
      if (o.led) {
        const ph = s.phase, m = o.led.material;
        const c = ph === 'off' ? null : ph === 'running' || ph === 'on' ? (s.throttle > 0.02 && blink(2) ? '#ff9a2a' : '#35f07a') : ph === 'post' || ph === 'boot' ? (blink(3) ? '#ffb23a' : null) : (blink(1.5) ? '#ff3b30' : null);
        m.color.set(c || '#222'); m.emissive.set(c || '#000');
      }
      const live = s.phase === 'running' || s.phase === 'on' || s.phase === 'boot';
      for (const m of o.leds) { const on = live && (Math.random() < 0.7 || !this.sim.on); m.material.emissive.set(on ? '#3dff7a' : '#000'); m.material.color.set(on ? '#3dff7a' : '#111'); }
      for (const f of o.fans) f.children.forEach((c, i) => { if (i > 0 && c.type === 'Group') c.rotation.z += s.fan * dt * 40; });
      if (o.screen || o.glow) tickClient(o, s);
      // heat view: whole case glows at CPU / board temperature
      const tint = this.heat && s ? heatCol(s.temp) : null;
      if (!this.E.sel.has(o.d.id)) { o.mats[0].emissive.set(tint || '#000'); o.mats[0].emissiveIntensity = tint ? 0.65 : 1; }
      o.mats[1].emissive.set(tint || '#000'); o.mats[1].emissiveIntensity = tint ? 0.35 : 1;
    }
    if (this.composer) { try { this.composer.render(); } catch (e) { console.warn('3D effects off:', e); this.composer = null; this.renderer.render(this.scene, this.cam); } } else this.renderer.render(this.scene, this.cam);
    if (!this._hudT || t - this._hudT > 250) { this._hudT = t; this.renderTele(S); this.viewOffset(); if (this.seat) this.E.deskTick?.(); }
  }

  // ------------------------------------------------------------------ HUD
  renderHud() {
    const net = this.net, E = this.E, env = envOf(net);
    const setEnv = (k, v) => { net.env = { ...(net.env || {}), [k]: v }; E.commit(); };
    const sel = (opts, val, on, title) => { const s = el('select', { title }); for (const [k, l] of opts) s.append(el('option', { value: k, text: l, selected: String(k) === String(val) })); s.addEventListener('change', () => on(s.value)); s.addEventListener('keydown', (e) => e.stopPropagation()); return s; };
    const b = (t, fn, cls = '', title = '') => { const x = el('button', { class: `lab3d-b ${cls}`, text: t, title }); x.addEventListener('click', fn); return x; };
    this.hud.innerHTML = '';
    const pw = b(this.sim.on ? '⏻  Power off' : '⏻  Power on', () => { this.sim.power(!this.sim.on); this.renderHud(); }, this.sim.on ? 'on' : 'go', 'Switch the whole lab on or off (wall switch on the power strip)');
    this.hud.append(pw,
      sel([['', 'Choose a rack…'], ...Object.entries(RACKS).map(([k, r]) => [k, `${r.label} · £${r.price}`])], net.rack?.model || '', (v) => { net.rack = { ...(net.rack || {}), model: v || undefined }; if (!v) for (const d of net.devices) delete d.rackU; this._camSet = false; E.commit(); }, 'Rack'),
      sel(Object.entries(LOADS).map(([k, x]) => [k, `Load: ${x.label}`]), env.load, (v) => setEnv('load', v), 'How hard the machines work'),
      sel(Object.entries(ROOMS).map(([k, x]) => [k, `Room: ${x.label}`]), env.room, (v) => setEnv('room', v), 'Where the lab lives'));
    if (net.rack?.model) this.hud.append(sel(Object.entries(PANELS).map(([k, x]) => [k, x.label]), env.panels, (v) => setEnv('panels', v), 'Rack panels: closed cabinets are quieter but hotter'));
    this.hud.append(
      b(this.heat ? 'Heat view: on' : 'Heat view', () => { this.heat = !this.heat; this.renderHud(); }, this.heat ? 'on' : '', 'Colour every device by its temperature'),
      b('Auto-place', () => { const n = autoRack(net); E.app.toast(n ? `Installed ${n} device${n > 1 ? 's' : ''}` : 'Nothing else fits in the rack', n ? 'info' : 'warn'); if (n) E.commit(); }, '', 'Put every rackable device in the rack'),
      b('Auto-cable', () => this.autoCable(), '', 'Patch every unconnected machine into a switch'),
      b(this.panMode ? '✋ Pan: on' : '✋ Pan', () => { this.panMode = !this.panMode; this.controls.mouseButtons.LEFT = this.panMode ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE; this.renderHud(); }, this.panMode ? 'on' : '', 'Left-drag pans instead of orbiting (also: right-drag, Shift+drag, two-finger scroll or the arrow keys)'),
      b('Reset view', () => this.fitCamera(), '', 'Back to the starting view'),
      b(this.quality === 'high' ? 'Graphics: high' : 'Graphics: fast', () => { this.setQuality(this.quality === 'high' ? 'fast' : 'high'); this.renderHud(); }, '', 'High = soft shadows, ambient occlusion and glowing LEDs; Fast = for slower graphics cards'),
      b('✕ 2D', () => E.toggle3d(false), '', 'Back to the 2D network diagram'));
    // settings (built once per HUD render so typing is not interrupted)
    const num = (label, val, on2, step, title) => { const i = el('input', { type: 'number', value: val, step, title }); i.addEventListener('change', () => on2(+i.value)); i.addEventListener('keydown', (e) => e.stopPropagation()); return el('label', { class: 'lab3d-set' }, el('span', { text: label }), i); };
        this.teleSets.innerHTML = ''; this.teleSets.append(
      num('Listen from (m)', env.dist, (v) => setEnv('dist', Math.max(0.3, v || 1)), 0.5, 'How far away you stand when judging the noise'),
      num('£ per kWh', net.kwh ?? 0.25, (v) => { net.kwh = Math.max(0, v); this.E.commit(); }, 0.01, 'What one kWh costs you'),
      num('Fans quiet below °C', env.fanLow, (v) => setEnv('fanLow', v), 1, 'Fan curve: fans idle below this temperature'),
      num('Fans full above °C', env.fanHigh, (v) => setEnv('fanHigh', v), 1, 'Fan curve: fans at full speed above this temperature'));
    this.hint();
  }
  autoCable() {
    const net = this.net, E = this.E;
    const sw = net.devices.filter((d) => spec(d).managed || d.type === 'uswitch' || d.type === 'switch25').sort((a, b) => (b.rackU ? 1 : 0) - (a.rackU ? 1 : 0));
    if (!sw.length) { E.app.toast('Add a switch first', 'warn'); return; }
    let n = 0;
    for (const d of net.devices) {
      if (sw.includes(d) || !devPorts(d) || spec(d).passive || spec(d).wan || net.links.some((l) => l.a === d.id || l.b === d.id)) continue;
      for (const s of sw) {
        if (net.links.some((l) => (l.a === s.id && l.b === d.id) || (l.a === d.id && l.b === s.id))) break;
        const l = { id: `l${Date.now().toString(36)}${n}`, a: s.id, b: d.id, media: E.pickMedia(s, d), len: 1 };
        if (l.media === 'wifi') l.media = 'cat6';
        E.assignPorts(l);
        if (l.pa && l.pb) { net.links.push(l); n++; break; }
      }
    }
    // uplink: a switch with nothing above it goes to the router
    const rt = net.devices.find((d) => spec(d).l3 && spec(d).nat);
    for (const s of sw) {
      if (!rt || net.links.some((l) => (l.a === s.id && sw.concat(rt).some((x) => x.id === l.b && x !== s)) || (l.b === s.id && sw.concat(rt).some((x) => x.id === l.a && x !== s)))) continue;
      const l = { id: `l${Date.now().toString(36)}u${n}`, a: rt.id, b: s.id, media: 'cat6', len: 1 };
      E.assignPorts(l); if (l.pa && l.pb) { net.links.push(l); n++; }
    }
    E.app.toast(n ? `Patched ${n} cable${n > 1 ? 's' : ''}` : 'Nothing left to cable', n ? 'info' : 'warn');
    if (n) { labAutoAddress(net); E.commit(); }
  }
  renderTele(S) {
    const net = this.net, env = S.env, on = this.sim.on;
    const st = this.S; // what it settles at (also when off)
    const T = this.teleDyn; T.innerHTML = '';
    const big = (label, val, sub, cls = '') => el('div', { class: `lab3d-k ${cls}` }, el('small', { text: label }), el('b', { text: val }), sub ? el('span', { text: sub }) : '');
    const wall = on ? S.wall : 0;
    const H0 = this.teleHead;
    H0.title = this.teleMin ? 'Show telemetry' : 'Collapse telemetry';
    H0.children[0].textContent = on ? (S.booting ? 'Booting…' : 'Live readings') : 'Lab is off';
    H0.children[1].textContent = this.teleMin ? `${Math.round(wall)} W ▾` : on ? 'telemetry ▴' : `would draw ${Math.round(st.wall)} W ▴`;
    if (this.teleMin) return;
    // sparkline
    const cv = el('canvas', { width: 260, height: 54, class: 'lab3d-spark' });
    const c = cv.getContext('2d'), H = this.sim.hist, mx = Math.max(10, ...H.map((x) => x.w)) * 1.15;
    c.strokeStyle = '#3ddc84'; c.lineWidth = 2; c.beginPath();
    H.forEach((x, i) => { const X = 260 - (this.sim.t - x.t) / 30 * 260, Y = 52 - x.w / mx * 48; i ? c.lineTo(X, Y) : c.moveTo(X, Y); }); c.stroke();
    c.fillStyle = '#7d8a99'; c.font = '10px Segoe UI'; c.fillText(`${Math.round(mx)} W`, 4, 11); c.fillText('last 30 s', 210, 11);
    T.append(el('div', { class: 'lab3d-grid' },
      big('Wall power', `${Math.round(wall)} W`, `flat out ${Math.round(this.peak.wall)} W`),
      big('Cost / month', `£${(st.wall * 24 * 30.4 / 1000 * (net.kwh ?? 0.25)).toFixed(2)}`, `at £${(net.kwh ?? 0.25).toFixed(2)}/kWh`),
      big('Room air', `${(on ? S.roomAir : ROOMS[env.room].t).toFixed(1)} °C`, ROOMS[env.room].label),
      big('Rack air', S.rackAir != null ? `${(on ? S.rackAir : ROOMS[env.room].t).toFixed(1)} °C` : '—', net.rack?.model ? PANELS[env.panels].label : 'no rack'),
      big('Hottest CPU', on && S.hot ? `${Math.round(this.sim.st.get(S.hot.d.id)?.temp ?? S.hot.temp)} °C` : '—', S.hot ? S.hot.d.name : '', S.throttled.length && on ? 'bad' : ''),
      big(`Noise at ${env.dist} m`, on && isFinite(S.noise) ? `${Math.round(S.noise)} dB(A)` : '—', on && isFinite(S.noise) ? noiseWord(S.noise) : '', on && S.noise > 40 && ROOMS[env.room].quiet ? 'bad' : '')), cv,
      el('div', { class: 'lab3d-bar' }, el('small', { text: `Socket load ${Math.round(wall / 2990 * 100)} % of a 13 A plug` }), el('i', { style: `width:${Math.min(100, wall / 2990 * 100)}%` })));
    if (on && S.throttled.length) T.append(el('p', { class: 'lab3d-warn', text: `⚠ Thermal throttling: ${S.throttled.map((x) => `${x.d.name} (−${Math.round(x.throttle * 100)} % speed)`).join(', ')} — the cooler can't keep up. Lower the load, a cooler room, open panels or a bigger cooler.` }));
    const errs = [...this.sim.st.entries()].filter(([, s]) => s.phase === 'noos' || s.phase === 'fail');
    for (const [id, s] of errs) T.append(el('p', { class: 'lab3d-warn', text: `✗ ${net.devices.find((d) => d.id === id)?.name}: ${s.why}` }));
    // per device
    const tb = el('table', { class: 'lab3d-t' });
    tb.append(el('tr', {}, el('th', { text: 'Device' }), el('th', { text: 'State' }), el('th', { text: '°C' }), el('th', { text: 'Fan' }), el('th', { text: 'W' })));
    for (const d of net.devices) {
      const s = this.sim.st.get(d.id); if (!s || d.type === 'internet') continue;
      const comp = isComputer(d);
      const tr = el('tr', { class: this.E.sel.has(d.id) ? 'sel' : '' }, el('td', { text: d.name }), el('td', { text: on ? phaseText(s) : 'off' }), el('td', { text: on && (comp || s.phase !== 'off') ? Math.round(s.temp) : '' }), el('td', { text: on && st.devs.get(d.id)?.fans && s.phase !== 'off' ? `${Math.round(s.fan * 100)}%` : '' }), el('td', { text: on ? Math.round(s.wall) : '' }));
      if (s.throttle > 0.02) tr.classList.add('hot');
      tr.addEventListener('click', () => { this.E.sel = new Set([d.id]); this.E.renderProps(); this.applySel(); });
      tb.append(tr);
    }
    T.append(tb);
  }
}
function phaseText(s) {
  return { off: 'off', post: 'POST', boot: 'booting', running: s.throttle > 0.02 ? 'throttling' : 'running', on: 'on', noos: 'no boot disk', fail: "won't boot" }[s.phase] || s.phase;
}
