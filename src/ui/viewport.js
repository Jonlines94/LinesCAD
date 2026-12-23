// Three.js viewport: body (studio-lit), edges, grid/axes, print bed, face/edge/vertex picking
// with highlight, section view, overhang analysis, sketch-plane overlay, measurement markers,
// screen-space labels (dimensions/measurements) and a ViewCube.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CameraController } from './camera.js';
import { LiveComposer, LiveRender, studioEnvironment, applyPreset, DEFAULT_MATERIAL } from './render.js';

// per-theme scene colours (COL.measure etc. are updated by setTheme)
const THEMES = {
  light: { bgTop: '#f7f9fc', bgBottom: '#d3dbe5', fade: 0xe6ebf1, minor: 0xc9d2dd, major: 0x8f9eb2, hemiGround: 0xb8c2cd, plate: 0xffffff, plateEdge: 0x2f8cff, shadow: 0.3, measure: 0xd98200, axisDim: 0.35, guide: 0x3f4d61, guideHot: 0x2f8cff },
  dark: { bgTop: '#3a414b', bgBottom: '#1c2026', fade: 0x262b32, minor: 0x353c46, major: 0x4f5a69, hemiGround: 0x3a4450, plate: 0x2b3544, plateEdge: 0x3d8bfd, shadow: 0.45, measure: 0xffd24a, axisDim: 0.3, guide: 0xb4c0ce, guideHot: 0x5aa8ff },
};
const COL = {
  body: 0xb8c4d0, edge: 0x141a21, hover: 0xffb020, sel: 0x2f8cff, selFace: 0x4f9dff,
  sketch: 0x2f8cff, sketchCut: 0xff6b3d, sketchSel: 0xffb020, preview: 0x37d67a, grid: 0x3a4250, gridMajor: 0x4d5868,
  ghost: 0x8fa3b8, cap: 0xe8833a, overhang: 0xf0524f, bed: 0x2f8cff, measure: 0xffd24a,
};

// closest meeting point of two lines {p, d} when they (nearly) intersect, else null
const V3len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function lineLineMeet(a, b) {
  const w = a.p.map((v, k) => v - b.p[k]);
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const A = dot(a.d, a.d), B = dot(a.d, b.d), C = dot(b.d, b.d), D = dot(a.d, w), E = dot(b.d, w);
  const den = A * C - B * B;
  if (den < 1e-9) return null; // parallel
  const s = (B * E - C * D) / den, t = (A * E - B * D) / den;
  const p = a.p.map((v, k) => v + a.d[k] * s), q = b.p.map((v, k) => v + b.d[k] * t);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-4 ? p : null;
}
export { lineLineMeet };
// the drawn dimension line of a kept measurement: its two points shifted by the offset
// outline of a triangulated area: the edges used by only one triangle
function boundarySegs(T) {
  const key = (i) => `${Math.round(T[i] * 1e4)},${Math.round(T[i + 1] * 1e4)},${Math.round(T[i + 2] * 1e4)}`;
  const cnt = new Map();
  for (let t = 0; t + 8 < T.length; t += 9) {
    for (const [a, b] of [[t, t + 3], [t + 3, t + 6], [t + 6, t]]) {
      const ka = key(a), kb = key(b), k = ka < kb ? ka + '|' + kb : kb + '|' + ka;
      const e = cnt.get(k); if (e) e.n++; else cnt.set(k, { n: 1, a, b });
    }
  }
  const out = [];
  for (const e of cnt.values()) if (e.n === 1) out.push(T[e.a], T[e.a + 1], T[e.a + 2], T[e.b], T[e.b + 1], T[e.b + 2]);
  return out;
}
function dimLine(m) { const o = m.off || [0, 0, 0]; return [m.a.map((v, k) => v + o[k]), m.b.map((v, k) => v + o[k])]; }

export class Viewport {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.localClippingEnabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    // soft contact shadow on the floor (rendered only when the body changes)
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.VSMShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    container.prepend(this.renderer.domElement);
    this.dom = this.renderer.domElement;
    this.dom.tabIndex = 0;

    this.scene = new THREE.Scene();
    this.theme = 'light';
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this._envs = { room: pmrem.fromScene(new RoomEnvironment(), 0.04).texture, studio: pmrem.fromScene(studioEnvironment(), 0.03).texture };
    this.scene.environment = this._envs.studio;
    pmrem.dispose();
    this.realistic = true; this.materialKey = DEFAULT_MATERIAL;
    this.cam = new CameraController(this.dom, () => this.requestRender());

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x3a4450, 0.6);
    this.scene.add(this.hemi);
    // shadow-only light straight above (intensity 0: it darkens the floor, not the part)
    this.shadowLight = new THREE.DirectionalLight(0xffffff, 1e-6);
    this.shadowLight.castShadow = true;
    this.shadowLight.shadow.mapSize.set(2048, 2048);
    this.shadowLight.shadow.radius = 12; this.shadowLight.shadow.blurSamples = 20; this.shadowLight.shadow.bias = -0.0005;
    this.scene.add(this.shadowLight, this.shadowLight.target);
    this.shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.2, depthWrite: false }));
    this.shadowCatcher.receiveShadow = true; this.shadowCatcher.visible = false; this.shadowCatcher.renderOrder = -1;
    this.scene.add(this.shadowCatcher);
    this.key = new THREE.DirectionalLight(0xffffff, 1.2);
    this.scene.add(this.key, this.key.target);

    this.world = new THREE.Group(); this.scene.add(this.world);
    this._buildGrid();
    this.bedGroup = new THREE.Group(); this.world.add(this.bedGroup);
    this.bodyGroup = new THREE.Group(); this.world.add(this.bodyGroup);
    this.hlGroup = new THREE.Group(); this.world.add(this.hlGroup);
    this.sketchGroup = new THREE.Group(); this.world.add(this.sketchGroup);
    this.overlayGroup = new THREE.Group(); this.world.add(this.overlayGroup);
    this.measureGroup = new THREE.Group(); this.world.add(this.measureGroup);
    this.gapGroup = new THREE.Group(); this.world.add(this.gapGroup);
    this.annoGroup = new THREE.Group(); this.world.add(this.annoGroup);
    this.pushGroup = new THREE.Group(); this.world.add(this.pushGroup);
    this.regionGroup = new THREE.Group(); this.world.add(this.regionGroup);
    this.fillGroup = new THREE.Group(); this.world.add(this.fillGroup);

    this.mesh = null; this.edges = null; this.meshData = null;
    this.style = 'shaded-edges';
    this.bodyColor = COL.body;
    this.ghost = false;
    this.section = null; // THREE.Plane
    this.overhang = null; // {angle}
    this.ray = new THREE.Raycaster();

    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'labels';
    container.append(this.labelLayer);
    this.labels = [];
    this.annoLayer = document.createElement('div');
    this.annoLayer.className = 'labels anno';
    container.append(this.annoLayer);
    this._annoLabels = [];
    this.viewCube = new ViewCube(container, this);

    this.setTheme('light');
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  get camera() { return this.cam.camera; }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.dom.style.width = w + 'px'; this.dom.style.height = h + 'px';
    this.cam.resize();
    if (this._composer) this._composer.setSize(w, h, this.renderer.getPixelRatio());
    this.requestRender();
  }

  // realistic: physical materials + studio reflections + ambient occlusion (off = plain fast shading)
  setRealistic(on) { this.realistic = !!on; this.scene.environment = on ? this._envs.studio : this._envs.room; this._applyMaterials(); }
  setMaterial(key) { this.materialKey = key || DEFAULT_MATERIAL; this._applyMaterials(); }
  _useComposer() { return this.realistic && this.style !== 'wireframe' && this.style !== 'xray' && !this.ghost && !!this.mesh && this.mesh.visible; }
  // live render view (orbitable photo-real render in the main view); opts as LiveRender
  setRenderView(on, opts = this._liveOpts || {}) {
    this._liveOpts = opts;
    if (this._live) { try { this._live.dispose(); } catch (e) { console.warn(e); } this._live = null; }
    this.container.classList.toggle('render-view', !!on);
    if (on && this.mesh) {
      try { this._live = new LiveRender(this, opts); } catch (e) { console.warn('Render view failed:', e); this._live = null; this.container.classList.remove('render-view'); }
    }
    this.onRenderProgress?.(this._live ? 0 : -1, this._live?.max || 0);
    this.requestRender();
    return !!this._live;
  }
  get renderView() { return !!this._live; }
  _draw(cam = this.camera) {
    if (this._live) {
      try {
        const more = this._live.frame(cam);
        this.onRenderProgress?.(this._live.n, this._live.max);
        if (more) this.requestRender();
        return;
      } catch (e) { console.warn('Render view stopped:', e); try { this._live.dispose(); } catch {} this._live = null; this.container.classList.remove('render-view'); this.onRenderProgress?.(-1, 0); }
    }
    if (this._useComposer()) {
      try {
        if (!this._composer) {
          this._composer = new LiveComposer(this.renderer, this.scene, cam, () => this._aoOnlyBody());
          this._composer.setSize(this.container.clientWidth, this.container.clientHeight, this.renderer.getPixelRatio());
        }
        this._composer.setCamera(cam);
        if (this.meshData?.bounds && this._aoBoxFor !== this.meshData) {
          this._aoBoxFor = this.meshData;
          const b = this.meshData.bounds, pad = Math.max(1, Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1], b[1][2] - b[0][2]) * 0.1);
          this._composer.setSceneBox(new THREE.Box3(new THREE.Vector3(...b[0]).addScalar(-pad), new THREE.Vector3(...b[1]).addScalar(pad)));
          const r = pad * 10;
          this._composer.ao.updateGtaoMaterial({ radius: Math.max(0.5, r * 0.12), thickness: Math.max(0.5, r * 0.06) });
        }
        this._composer.render();
        return;
      } catch (e) { console.warn('AO disabled:', e); this.realistic = false; this._composer = null; }
    }
    this.renderer.render(this.scene, cam);
  }
  // hide everything but the solid body while the AO pass looks at the scene; returns an undo
  _aoOnlyBody() {
    const hidden = [];
    for (const g of this.world.children) if (g !== this.bodyGroup && g.visible) { g.visible = false; hidden.push(g); }
    if (this.shadowCatcher.visible) { this.shadowCatcher.visible = false; hidden.push(this.shadowCatcher); }
    return () => { for (const g of hidden) g.visible = true; };
  }

  setPerspective(on) { this.cam.setPerspective(on); this.requestRender(); }

  requestRender() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this.render();
    });
  }

  render() {
    const c = this.camera;
    // key light sits above-left of the camera, aimed at the target
    const { right, up, back } = CameraController.basis(this.cam.az, this.cam.el);
    this.key.position.copy(this.cam.target).addScaledVector(back, 1000).addScaledVector(up, 600).addScaledVector(right, -400);
    this.key.target.position.copy(this.cam.target);
    this.key.target.updateMatrixWorld();
    this._scaleOverlays();
    this._scaleManip();
    this._updateGrid();
    this._draw(c);
    this._placeLabels();
    this._placeLabels(this._annoLabels);
    this._placeManipLabel();
    this.viewCube.update();
  }

  _buildGrid() {
    // adaptive floor grid: rebuilt in _updateGrid() when the zoom step or the view centre changes
    this.grid = new THREE.Group();
    this._gridLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthWrite: false }));
    this._gridLines.renderOrder = -2; this._gridLines.frustumCulled = false;
    this._axes = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ vertexColors: true, depthWrite: false }));
    this._axes.renderOrder = -1; this._axes.frustumCulled = false;
    this.grid.add(this._gridLines, this._axes);
    this._gridKey = '';
    this.world.add(this.grid);
  }
  _updateGrid() {
    if (!this.grid.visible) return;
    const upp = this.cam.unitsPerPixel;
    const minor = [0.1, 1, 10, 100, 1000].find((x) => x / upp >= 7) || 1000, major = minor * 10;
    let R = Math.max(this.cam.halfH * this.cam.aspect, this.cam.halfH) * 3;
    R = Math.ceil(Math.min(R, minor * 240) / major) * major;
    const t = this.cam.target, cx = Math.round(t.x / major) * major, cy = Math.round(t.y / major) * major;
    const key = `${minor}|${R}|${cx}|${cy}|${this.theme}`;
    if (key === this._gridKey) return;
    this._gridKey = key;
    this.gridStepShown = minor;
    const T = THEMES[this.theme];
    const cMin = new THREE.Color(T.minor), cMaj = new THREE.Color(T.major), cFade = new THREE.Color(T.fade), tmp = new THREE.Color();
    const pos = [], col = [];
    const vtx = (x, y, c) => { const d = Math.min(1, Math.hypot(x - cx, y - cy) / R); tmp.copy(c).lerp(cFade, d * d); pos.push(x, y, 0); col.push(tmp.r, tmp.g, tmp.b); };
    const n = Math.round(R / minor);
    for (let i = -n; i <= n; i++) {
      const v = i * minor, isMaj = Math.abs(Math.round(v / major) * major - v) < minor * 1e-3, c = isMaj ? cMaj : cMin;
      const x = cx + v, y = cy + v;
      if (Math.abs(x) > 1e-9) { vtx(x, cy - R, c); vtx(x, cy, c); vtx(x, cy, c); vtx(x, cy + R, c); }
      if (Math.abs(y) > 1e-9) { vtx(cx - R, y, c); vtx(cx, y, c); vtx(cx, y, c); vtx(cx + R, y, c); }
    }
    const g = this._gridLines.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeBoundingSphere();
    // axes through the origin: positive half strong, negative half faint
    const ap = [], ac = [];
    const bg = new THREE.Color(T.fade);
    const axis = (dir, hex, len) => {
      const c = new THREE.Color(hex), dim = c.clone().lerp(bg, 1 - T.axisDim);
      ap.push(0, 0, 0, ...dir.map((d) => d * len)); ac.push(c.r, c.g, c.b, c.r, c.g, c.b);
      if (dir[2] === 0) { ap.push(0, 0, 0, ...dir.map((d) => -d * len)); ac.push(dim.r, dim.g, dim.b, dim.r, dim.g, dim.b); }
    };
    const L = Math.max(R, Math.abs(cx) + R, Math.abs(cy) + R);
    axis([1, 0, 0], 0xe5484d, L); axis([0, 1, 0], 0x2e9d44, L); axis([0, 0, 1], 0x3d8bfd, Math.max(major * 2, R * 0.25));
    const a = this._axes.geometry;
    a.setAttribute('position', new THREE.Float32BufferAttribute(ap, 3)); a.setAttribute('color', new THREE.Float32BufferAttribute(ac, 3));
    a.computeBoundingSphere();
  }

  setTheme(name) {
    const t = THEMES[name] ? name : 'light';
    this.theme = t;
    const T = THEMES[t];
    if (this.scene.background && this.scene.background.dispose) this.scene.background.dispose();
    this.scene.background = gradientTexture(T.bgTop, T.bgBottom);
    this.hemi.groundColor.setHex(T.hemiGround);
    this.shadowCatcher.material.opacity = T.shadow;
    COL.measure = T.measure;
    if (this._cpt) this._cpt.material.color.setHex(T.measure);
    this._gridKey = '';
    if (this.bed !== undefined) this.setBed(this.bed);
    if (this._annoRaw) this.setAnnotations(this._annoRaw);
    this.requestRender();
  }

  // floor shadow under the current body
  _updateShadow() {
    const md = this.meshData;
    if (!md || !this.mesh || md.empty) { this.shadowCatcher.visible = false; this.renderer.shadowMap.needsUpdate = true; return; }
    this.mesh.castShadow = true;
    const b = md.bounds, c = [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2], h = b[1][2] - b[0][2];
    const half = Math.max(b[1][0] - b[0][0], b[1][1] - b[0][1], 1) / 2 * 1.6 + h * 0.75;
    const z0 = Math.min(0, b[0][2]) - 0.02;
    const L = this.shadowLight, sc = L.shadow.camera;
    // light from slightly back-left so the shadow falls towards the default view
    const up = b[1][2] - z0 + half + 10;
    L.position.set(c[0] - up * 0.22, c[1] + up * 0.32, z0 + up);
    L.target.position.set(c[0], c[1], z0); L.target.updateMatrixWorld();
    sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 0.1; sc.far = b[1][2] - z0 + half + 20; sc.updateProjectionMatrix();
    this.shadowCatcher.scale.set(half * 2.4, half * 2.4, 1);
    this.shadowCatcher.position.set(c[0], c[1], z0);
    this.shadowCatcher.visible = true;
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ---------- print bed ----------
  setBed(bed) {
    for (const c of [...this.bedGroup.children]) { c.geometry.dispose(); c.material.dispose(); this.bedGroup.remove(c); }
    this.bed = bed;
    if (bed && bed.w > 0 && bed.d > 0) {
      const T = THEMES[this.theme] || THEMES.light;
      const w = bed.w / 2, d = bed.d / 2, hgt = bed.h || 0;
      // solid build plate under the grid (does not hide anything: no depth write)
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(bed.w, bed.d), new THREE.MeshBasicMaterial({ color: T.plate, depthWrite: false, side: THREE.DoubleSide }));
      plate.renderOrder = -3; plate.position.z = -0.05;
      const ring = (z) => new THREE.BufferGeometry().setFromPoints([[-w, -d], [w, -d], [w, d], [-w, d], [-w, -d]].map(([x, y]) => new THREE.Vector3(x, y, z)));
      const outline = new THREE.Line(ring(0), new THREE.LineBasicMaterial({ color: T.plateEdge, depthWrite: false }));
      outline.renderOrder = -1;
      this.bedGroup.add(plate, outline);
      if (hgt > 0) {
        // faint build-volume frame
        const pts = [];
        for (const [x, y] of [[-w, -d], [w, -d], [w, d], [-w, d]]) pts.push(new THREE.Vector3(x, y, 0), new THREE.Vector3(x, y, hgt));
        const top = ring(hgt).getAttribute('position');
        for (let i = 0; i < 4; i++) pts.push(new THREE.Vector3().fromBufferAttribute(top, i), new THREE.Vector3().fromBufferAttribute(top, i + 1));
        const vol = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: T.plateEdge, transparent: true, opacity: 0.18, depthWrite: false }));
        this.bedGroup.add(vol);
      }
    }
    this.requestRender();
  }


  // ---------- body ----------
  setMesh(m) {
    const live = !!this._live;
    if (live) { try { this._live.dispose(); } catch (e) { console.warn(e); } this._live = null; }
    this.meshData = m;
    for (const c of [...this.bodyGroup.children]) { c.geometry.dispose(); (Array.isArray(c.material) ? c.material : [c.material]).forEach((x) => x.dispose()); this.bodyGroup.remove(c); }
    this.mesh = this.edges = this.cap = null;
    this._triFace = null;
    this._segEdge = null;
    if (m) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(m.vertices, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
      geo.setIndex(new THREE.BufferAttribute(m.triangles, 1));
      geo.computeBoundingSphere(); geo.computeBoundingBox();
      const mat = new THREE.MeshPhysicalMaterial({ color: this.bodyColor, metalness: 0.05, roughness: 0.42, envMapIntensity: 0.9, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.FrontSide });
      this.mesh = new THREE.Mesh(geo, mat);
      // back faces drawn in a flat colour: inside a section cut this reads as the cut face
      this.cap = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: COL.cap, side: THREE.BackSide }));
      this.bodyGroup.add(this.mesh, this.cap);
      const triFace = new Int32Array(m.triangles.length / 3).fill(-1);
      for (const g of m.faceGroups) for (let t = g.start / 3; t < (g.start + g.count) / 3; t++) triFace[t] = g.face;
      this._triFace = triFace;

      const eg = new THREE.BufferGeometry();
      eg.setAttribute('position', new THREE.BufferAttribute(m.lines, 3));
      this.edges = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: COL.edge }));
      this.bodyGroup.add(this.edges);
      const nPts = m.lines.length / 3;
      const segEdge = new Int32Array(nPts).fill(-1);
      for (const g of m.edgeGroups) for (let p = g.start; p < g.start + g.count; p++) segEdge[p] = g.edge;
      this._segEdge = segEdge;
      this._edgeSegs = new Map();
      for (const g of m.edgeGroups) this._edgeSegs.set(g.edge, m.lines.subarray(g.start * 3, (g.start + g.count) * 3));
      // unique vertices (edge end points) for snapping
      const vs = new Map();
      for (const e of m.edgeInfo) for (const p of [e.a, e.b]) if (p) vs.set(p.map((x) => x.toFixed(4)).join(), p);
      this._verts = [...vs.values()];
    }
    this._applyMaterials();
    this._updateShadow();
    if (live) this.setRenderView(!!m, this._liveOpts);
    this.requestRender();
  }

  // Move one body of the displayed mesh without a rebuild (joint animation). m: THREE.Matrix4
  // (applied to that body's original vertices) or null to restore.
  setBodyMotion(body, m) {
    const md = this.meshData; if (!md || !this.mesh) return;
    const pos = this.mesh.geometry.attributes.position, nor = this.mesh.geometry.attributes.normal, lp = this.edges.geometry.attributes.position;
    // body: one component index, or a list of them (the Move / Rotate / Scale tools)
    const key = String(body), S = new Set([].concat(body));
    if (!this._motion || this._motion.md !== md || this._motion.key !== key) {
      if (this._motion && this._motion.md === md) this.setBodyMotion(this._motion.body, null);
      const vset = new Set();
      for (const g of md.faceGroups) if (g.face >= 0 && S.has(md.faceBody[g.face])) for (let i = g.start; i < g.start + g.count; i++) vset.add(md.triangles[i]);
      const lset = [];
      for (const g of md.edgeGroups) if (g.edge >= 0 && md.edgeBody && S.has(md.edgeBody[g.edge])) for (let i = g.start; i < g.start + g.count; i++) lset.push(i);
      const verts = [...vset];
      this._motion = { md, body, key, verts, lines: lset, P: verts.map((i) => [pos.getX(i), pos.getY(i), pos.getZ(i)]), Nn: verts.map((i) => [nor.getX(i), nor.getY(i), nor.getZ(i)]), L: lset.map((i) => [lp.getX(i), lp.getY(i), lp.getZ(i)]) };
    }
    const M = this._motion;
    const v = new THREE.Vector3(), nm = new THREE.Matrix3();
    if (m) nm.getNormalMatrix(m);
    M.verts.forEach((i, k) => {
      v.set(...M.P[k]); if (m) v.applyMatrix4(m); pos.setXYZ(i, v.x, v.y, v.z);
      v.set(...M.Nn[k]); if (m) v.applyMatrix3(nm).normalize(); nor.setXYZ(i, v.x, v.y, v.z);
    });
    M.lines.forEach((i, k) => { v.set(...M.L[k]); if (m) v.applyMatrix4(m); lp.setXYZ(i, v.x, v.y, v.z); });
    pos.needsUpdate = nor.needsUpdate = lp.needsUpdate = true;
    this.renderer.shadowMap.needsUpdate = true;
    this.mesh.geometry.computeBoundingSphere();
    if (!m) this._motion = null;
    this.requestRender();
  }

  // Copy preview (Move/Rotate with Ctrl, arrays): translucent copies of components under each matrix.
  setGhostCopies(bodies, mats) {
    if (this._ghosts) { this.overlayGroup.remove(this._ghosts); this._ghosts.geometry.dispose(); this._ghosts.material.dispose(); this._ghosts = null; }
    const md = this.meshData;
    if (md && bodies?.length && mats?.length) {
      const S = new Set(bodies), P = md.vertices, out = [];
      const v = new THREE.Vector3();
      for (const g of md.faceGroups) {
        if (g.face < 0 || !S.has(md.faceBody[g.face])) continue;
        for (const m of mats) for (let i = g.start; i < g.start + g.count; i++) { const t = md.triangles[i]; v.set(P[3 * t], P[3 * t + 1], P[3 * t + 2]).applyMatrix4(m); out.push(v.x, v.y, v.z); }
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(out, 3)); geo.computeVertexNormals();
      this._ghosts = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x2f80ed, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }));
      this._ghosts.renderOrder = 6;
      this.overlayGroup.add(this._ghosts);
    }
    this.requestRender();
  }
  // screen-space triangles of each face (selection box): Map face → [[x,y]×3 per triangle], .body
  faceScreenTris() {
    const md = this.meshData; if (!md) return null;
    const P = md.vertices, out = new Map(), cache = new Map();
    const sp = (t) => { let q = cache.get(t); if (!q) { q = this.toScreen([P[3 * t], P[3 * t + 1], P[3 * t + 2]]); cache.set(t, q); } return q; };
    for (const g of md.faceGroups) {
      if (g.face < 0) continue;
      let arr = out.get(g.face); if (!arr) { out.set(g.face, (arr = [])); arr.body = md.faceBody[g.face]; }
      for (let i = g.start; i + 2 < g.start + g.count; i += 3) arr.push([sp(md.triangles[i]), sp(md.triangles[i + 1]), sp(md.triangles[i + 2])]);
    }
    return out;
  }

  // Joint drive preview: rotate (revolute, degrees) or translate (slider, mm) one body about/along axis {p, n}.
  setJointMotion(body, axis, kind, delta) {
    if (!delta) { this.setBodyMotion(body, new THREE.Matrix4()); return; }
    const n = new THREE.Vector3(...axis.n).normalize();
    const m = new THREE.Matrix4();
    if (kind === 'slider') m.makeTranslation(n.x * delta, n.y * delta, n.z * delta);
    else {
      const [x, y, z] = axis.p;
      m.makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationAxis(n, delta * Math.PI / 180)).multiply(new THREE.Matrix4().makeTranslation(-x, -y, -z));
    }
    this.setBodyMotion(body, m);
  }

  // ---------- drag arrow (extrude distance etc.) ----------
  // m: { o: [x,y,z] start point, n: unit direction, value: signed distance, sym: symmetric about o, label }
  setManipulator(m) {
    if (this._manip) { this.overlayGroup.remove(this._manip); this._manip.traverse((c) => { if (c.geometry) c.geometry.dispose(); if (c.material) c.material.dispose(); }); this._manip = null; }
    this.manip = m || null;
    if (!this._manipLabel) { this._manipLabel = document.createElement('div'); this._manipLabel.className = 'vlabel manip'; this.container.append(this._manipLabel); }
    this._manipLabel.style.display = m ? '' : 'none';
    if (!m) { this.requestRender(); return; }
    const n = new THREE.Vector3(...m.n).normalize(), o = new THREE.Vector3(...m.o);
    const v = m.value || 0;
    const base = m.sym ? o.clone().addScaledVector(n, -Math.abs(v) / 2) : o.clone();
    const tip = m.sym ? o.clone().addScaledVector(n, Math.abs(v) / 2) : o.clone().addScaledVector(n, v);
    const dir = m.sym || v >= 0 ? n.clone() : n.clone().negate();
    const col = m.hot ? 0xffd24a : 0x2f8cff;
    const g = new THREE.Group();
    const shaft = new THREE.Line(new THREE.BufferGeometry().setFromPoints([base, tip]), new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true }));
    shaft.renderOrder = 12; g.add(shaft);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1, 18).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: col, depthTest: false, transparent: true }));
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    cone.position.copy(tip); cone.renderOrder = 13; g.add(cone);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), new THREE.MeshBasicMaterial({ color: col, depthTest: false, transparent: true }));
    dot.position.copy(base); dot.renderOrder = 13; g.add(dot);
    g.userData = { cone, dot };
    this._manip = g; this._manipTip = tip.toArray();
    this.overlayGroup.add(g);
    this._manipLabel.textContent = m.label || '';
    this.requestRender();
  }
  _scaleManip() {
    if (!this._manip) return;
    const k = this.cam.unitsPerPixel * 22;
    this._manip.userData.cone.scale.setScalar(k);
    this._manip.userData.dot.scale.setScalar(k);
  }
  _placeManipLabel() {
    if (!this._manip || !this._manipLabel) return;
    const v = new THREE.Vector3(...this._manipTip).project(this.camera);
    const x = (v.x + 1) / 2 * this.container.clientWidth, y = (1 - v.y) / 2 * this.container.clientHeight;
    this._manipLabel.style.transform = `translate(${Math.round(x + 18)}px, ${Math.round(y - 12)}px)`;
  }
  // is the pointer on the arrow head?
  manipHit(ev) {
    if (!this._manip) return false;
    const r = this.dom.getBoundingClientRect();
    const v = new THREE.Vector3(...this._manipTip).project(this.camera);
    const x = (v.x + 1) / 2 * r.width + r.left, y = (1 - v.y) / 2 * r.height + r.top;
    return Math.hypot(ev.clientX - x, ev.clientY - y) < 18;
  }
  // signed distance along the arrow axis closest to the pointer ray
  manipParam(ev) {
    const m = this.manip; if (!m) return 0;
    this.ray.setFromCamera(this.cam.ndc(ev), this.camera);
    const P = this.ray.ray.origin, D = this.ray.ray.direction;
    const O = new THREE.Vector3(...m.o), Nn = new THREE.Vector3(...m.n).normalize();
    const w = P.clone().sub(O);
    const b = D.dot(Nn), d = D.dot(w), e = Nn.dot(w);
    const den = 1 - b * b;
    if (den < 1e-6) return m.sym ? Math.abs(m.value) / 2 : m.value; // looking straight down the axis
    return (e - b * d) / den;
  }

  // ---------- guides + kept measurements (SketchUp-style tape measure) ----------
  // a: { guides: [{id, kind:'line', p, d} | {id, kind:'point', p}], dims: [{id, a, b}], hot: id | null, show }
  // Guide lines are drawn very long (they read as infinite); everything stays until deleted.
  setAnnotations(a) {
    this._annoRaw = a; this._anno = a && a.show !== false ? a : null;
    for (const c of [...this.annoGroup.children]) { c.geometry.dispose(); c.material.dispose(); this.annoGroup.remove(c); }
    this.annoLayer.innerHTML = ''; this._annoLabels = [];
    const A = this._anno;
    if (!A) { this.requestRender(); return; }
    const T = THEMES[this.theme] || THEMES.light;
    const L = this.guideLength();
    const lines = { n: [], h: [] }, pts = { n: [], h: [] };
    for (const g of A.guides || []) {
      const hot = g.id === A.hot ? 'h' : 'n';
      if (g.kind === 'line') { const d = g.d; lines[hot].push(g.p.map((v, k) => v - d[k] * L), g.p.map((v, k) => v + d[k] * L)); }
      else { pts[hot].push(g.p); if (g.from) lines[hot].push(g.from, g.p); } // SketchUp: dashed leader back to the start
    }
    for (const k of ['n', 'h']) {
      if (lines[k].length) {
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(lines[k].flat(), 3));
        const ln = new THREE.LineSegments(geo, new THREE.LineDashedMaterial({ color: k === 'h' ? T.guideHot : T.guide, dashSize: 3, gapSize: 2, depthTest: false, transparent: true, opacity: k === 'h' ? 1 : 0.85 }));
        ln.computeLineDistances(); ln.renderOrder = 8; ln.frustumCulled = false; ln.userData.dash = true;
        this.annoGroup.add(ln);
      }
      if (pts[k].length) {
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts[k].flat(), 3));
        const pp = new THREE.Points(geo, new THREE.PointsMaterial({ color: k === 'h' ? T.guideHot : T.guide, size: 8, sizeAttenuation: false, depthTest: false, transparent: true }));
        pp.renderOrder = 9; this.annoGroup.add(pp);
      }
    }
    const dims = A.dims || [];
    if (dims.length) {
      const seg = [], ends = [];
      for (const m of dims) {
        const [A2, B2] = dimLine(m);
        seg.push(A2, B2); ends.push(A2, B2);
        const ol = Math.hypot(...(m.off || [0, 0, 0]));
        if (ol > 1e-9) {
          // extension lines from the measured points past the dimension line
          const over = Math.min(2, ol * 0.2), u = m.off.map((v) => v / ol);
          seg.push(m.a, A2.map((v, k) => v + u[k] * over), m.b, B2.map((v, k) => v + u[k] * over));
        }
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(seg.flat(), 3));
      const ln = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: T.measure, depthTest: false, transparent: true }));
      ln.renderOrder = 9; this.annoGroup.add(ln);
      const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(ends.flat(), 3));
      const ep = new THREE.Points(g2, new THREE.PointsMaterial({ color: T.measure, size: 7, sizeAttenuation: false, depthTest: false, transparent: true }));
      ep.renderOrder = 9; this.annoGroup.add(ep);
      for (const m of dims) {
        const el = document.createElement('div');
        el.className = 'vlabel meas kept' + (m.id === A.hot ? ' hot' : '');
        el.textContent = m.text;
        this.annoLayer.append(el);
        const [A2, B2] = dimLine(m);
        this._annoLabels.push({ p: A2.map((v, k) => (v + B2[k]) / 2), el });
      }
    }
    this._placeLabels(this._annoLabels);
    this.requestRender();
  }
  guideLength() { const b = this.bed; return Math.max(2000, b ? Math.max(b.w, b.d, b.h || 0) * 4 : 0); }
  // nearest guide / kept measurement within tol px of the pointer: id or null
  annoHit(ev, tol = 7) {
    const A = this._anno; if (!A) return null;
    const r = this.dom.getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top;
    const segDist = (a, b) => {
      const [ax, ay] = this.toScreen(a), [bx, by] = this.toScreen(b);
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((mx - ax) * dx + (my - ay) * dy) / l2)) : 0;
      return Math.hypot(ax + t * dx - mx, ay + t * dy - my);
    };
    let best = null, bd = tol;
    const span = this.cam.halfH * 6;
    for (const g of A.guides || []) {
      const d = g.kind === 'line' ? segDist(g.p.map((v, k) => v - g.d[k] * span), g.p.map((v, k) => v + g.d[k] * span)) : (() => { const [x, y] = this.toScreen(g.p); return Math.hypot(x - mx, y - my) - 2; })();
      if (d < bd) { bd = d; best = g.id; }
    }
    for (const m of A.dims || []) { const [A2, B2] = dimLine(m); const d = segDist(A2, B2); if (d < bd) { bd = d; best = m.id; } }
    return best;
  }

  // ---------- push/pull preview: the picked face swept by d along its normal ----------
  // closed sketch areas shown as faces (SketchUp-style): list of flat xyz triangle arrays
  setSketchFills(list) {
    for (const c of [...this.fillGroup.children]) { c.geometry.dispose(); c.material.dispose(); this.fillGroup.remove(c); }
    const dark = this.theme === 'dark';
    // lifted a hair off the face / floor it lies on so it is not hidden by it
    const eps = Math.max(0.003, (this.cam.unitsPerPixel || 0.05) * 0.6);
    for (const t of list || []) {
      if (!t || t.length < 9) continue;
      const a = new THREE.Vector3(t[0], t[1], t[2]), b = new THREE.Vector3(t[3], t[4], t[5]), c = new THREE.Vector3(t[6], t[7], t[8]);
      const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(Array.from(t), 3));
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: dark ? 0x5b6b80 : 0xa3bddf, transparent: true, opacity: dark ? 0.5 : 0.6, side: THREE.DoubleSide, depthWrite: false }));
      const sign = this.camera.position.clone().sub(a).dot(n) >= 0 ? 1 : -1;
      m.position.copy(n.multiplyScalar(eps * sign));
      m.renderOrder = 2; this.fillGroup.add(m);
    }
    this.requestRender();
  }
  // highlighted sketch areas: [{tris (flat xyz list), kind: 'hover' | 'picked'}]
  setRegions(items) {
    for (const c of [...this.regionGroup.children]) { c.geometry.dispose(); c.material.dispose(); this.regionGroup.remove(c); }
    for (const it of items || []) {
      if (!it.tris?.length) continue;
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(Array.from(it.tris), 3));
      const col = it.kind === 'picked' ? 0x2f8cff : 0xf5a524;
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: it.kind === 'picked' ? 0.35 : 0.3, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      m.renderOrder = 5; this.regionGroup.add(m);
      const seg = boundarySegs(it.tris);
      if (seg.length) {
        const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(seg, 3));
        const l = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true }));
        l.renderOrder = 5; this.regionGroup.add(l);
      }
    }
    this.requestRender();
  }
  setPushPreview(pp) {
    for (const c of [...this.pushGroup.children]) { c.geometry.dispose(); c.material.dispose(); this.pushGroup.remove(c); }
    if (pp?.tris && Math.abs(pp.d) > 1e-9) {
      // a sketch area: prism from its triangles along the sketch normal
      const off = pp.n.map((v) => v * pp.d), T = pp.tris, top = [], walls = [], outline = [];
      for (let i = 0; i < T.length; i += 3) top.push(T[i] + off[0], T[i + 1] + off[1], T[i + 2] + off[2]);
      const seg = boundarySegs(T);
      for (let i = 0; i < seg.length; i += 6) {
        const a = [seg[i], seg[i + 1], seg[i + 2]], b = [seg[i + 3], seg[i + 4], seg[i + 5]];
        const a2 = a.map((v, k) => v + off[k]), b2 = b.map((v, k) => v + off[k]);
        outline.push(...a2, ...b2, ...a, ...b);
        walls.push(...a, ...b, ...b2, ...a, ...b2, ...a2);
      }
      const col = pp.d > 0 ? 0x2f8cff : 0xe5484d;
      const mk = (arr, opacity) => {
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
        m.renderOrder = 6; this.pushGroup.add(m);
      };
      mk(top, 0.38); if (walls.length) mk(walls, 0.16);
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(outline, 3));
      const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true }));
      l.renderOrder = 7; this.pushGroup.add(l);
      this.requestRender(); return;
    }
    const md = this.meshData;
    if (!pp || !md || !this.mesh || !md.faceInfo[pp.face] || Math.abs(pp.d) < 1e-9) { this.requestRender(); return; }
    const fi = md.faceInfo[pp.face], d = pp.d;
    const pos = this.mesh.geometry.getAttribute('position').array;
    const col0 = d > 0 ? 0x2f8cff : 0xe5484d;
    if (pp.curved || !fi.n) {
      // round face: the surface moved along its own normals (new diameter)
      const nrm = this.mesh.geometry.getAttribute('normal').array, tri = [];
      for (const g of md.faceGroups) if (g.face === pp.face) for (let k = g.start; k < g.start + g.count; k++) { const i = md.triangles[k] * 3; tri.push(pos[i] + nrm[i] * d, pos[i + 1] + nrm[i + 1] * d, pos[i + 2] + nrm[i + 2] * d); }
      if (tri.length) {
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
        const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col0, transparent: true, opacity: 0.4, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
        m.renderOrder = 6; this.pushGroup.add(m);
        const w = new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({ color: col0, transparent: true, opacity: 0.25, depthTest: false }));
        w.renderOrder = 7; this.pushGroup.add(w);
      }
      this.requestRender(); return;
    }
    const n = fi.n, off = n.map((v) => v * d);
    const tri = [];
    for (const g of md.faceGroups) if (g.face === pp.face) for (let k = g.start; k < g.start + g.count; k++) { const i = md.triangles[k] * 3; tri.push(pos[i] + off[0], pos[i + 1] + off[1], pos[i + 2] + off[2]); }
    const outline = [], walls = [];
    for (const e of fi.edges || []) {
      const sg = this._edgeSegs.get(e); if (!sg) continue;
      for (let i = 0; i < sg.length; i += 6) {
        const a = [sg[i], sg[i + 1], sg[i + 2]], b = [sg[i + 3], sg[i + 4], sg[i + 5]];
        const a2 = a.map((v, k) => v + off[k]), b2 = b.map((v, k) => v + off[k]);
        outline.push(...a2, ...b2);
        walls.push(...a, ...b, ...b2, ...a, ...b2, ...a2);
      }
    }
    const col = d > 0 ? 0x2f8cff : 0xe5484d;
    const mk = (arr, opacity) => {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
      m.renderOrder = 6; this.pushGroup.add(m);
    };
    if (tri.length) mk(tri, 0.38);
    if (walls.length) mk(walls, 0.16);
    if (outline.length) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(outline, 3));
      const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true }));
      l.renderOrder = 7; this.pushGroup.add(l);
    }
    this.requestRender();
  }
  // signed distance along the line {o, n} closest to the pointer ray
  axisParam(ev, o, n) {
    this.ray.setFromCamera(this.cam.ndc(ev), this.camera);
    const P = this.ray.ray.origin, D = this.ray.ray.direction;
    const O = new THREE.Vector3(...o), Nn = new THREE.Vector3(...n).normalize();
    const w = P.clone().sub(O);
    const b = D.dot(Nn), d = D.dot(w), e = Nn.dot(w);
    const den = 1 - b * b;
    if (den < 1e-6) return null; // looking straight down the axis
    return (e - b * d) / den;
  }
  // world point where the pointer ray meets the plane through o with normal n
  rayPlane(ev, o, n) {
    this.ray.setFromCamera(this.cam.ndc(ev), this.camera);
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(...n).normalize(), new THREE.Vector3(...o));
    const out = new THREE.Vector3();
    return this.ray.ray.intersectPlane(pl, out) ? { point: out.toArray(), dist: out.distanceTo(this.ray.ray.origin) } : null;
  }

  setStyle(style) { this.style = style; this._applyMaterials(); }
  setGhost(on) { this.ghost = on; this._applyMaterials(); }
  setBodyColor(hex) { this.bodyColor = hex; this._applyMaterials(); }
  setSection(sec) {
    // sec: {axis:'x'|'y'|'z', offset, flip} or null
    if (!sec) this.section = null;
    else {
      const n = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[sec.axis] || [1, 0, 0];
      const v = new THREE.Vector3(...n).multiplyScalar(sec.flip ? 1 : -1);
      this.section = new THREE.Plane(v, sec.flip ? -sec.offset : sec.offset);
    }
    this._applyMaterials();
  }
  setOverhang(o) { this.overhang = o; this._applyMaterials(); }

  _applyMaterials() {
    const clip = this.section ? [this.section] : [];
    if (this.mesh) {
      const m = this.mesh.material;
      const ghost = this.ghost || this.style === 'xray';
      m.visible = this.style !== 'wireframe';
      m.transparent = ghost;
      m.opacity = ghost ? 0.22 : 1;
      m.depthWrite = !ghost;
      if (this.realistic && !ghost) {
        const p = applyPreset(m, this.materialKey, this.bodyColor);
        if (p.opacity) { m.transparent = true; m.opacity = p.opacity; m.depthWrite = false; }
      } else { m.metalness = 0.05; m.roughness = 0.42; m.clearcoat = 0; m.sheen = 0; m.envMapIntensity = 0.9; }
      m.color.setHex(ghost ? COL.ghost : this.bodyColor);
      m.clippingPlanes = clip;
      // overhang analysis: colour downward-facing surfaces steeper than the limit
      const geo = this.mesh.geometry;
      if (this.overhang && !ghost) {
        const nrm = geo.getAttribute('normal'), pos = geo.getAttribute('position');
        const limit = -Math.cos((this.overhang.angle * Math.PI) / 180);
        const minZ = this.meshData.bounds[0][2] + 0.05;
        const cols = new Float32Array(nrm.count * 3);
        const base = new THREE.Color(this.bodyColor), bad = new THREE.Color(COL.overhang), warn = new THREE.Color(0xf2b84b);
        for (let i = 0; i < nrm.count; i++) {
          const nz = nrm.getZ(i), z = pos.getZ(i);
          const c = z > minZ && nz < limit ? bad : z > minZ && nz < limit * 0.75 ? warn : base;
          cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
        }
        geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        m.vertexColors = true; m.color.setHex(0xffffff);
      } else if (m.vertexColors) { m.vertexColors = false; geo.deleteAttribute('color'); }
      m.needsUpdate = true;
      this.cap.visible = !!this.section && this.style !== 'wireframe' && !ghost;
      this.cap.material.clippingPlanes = clip;
    }
    if (this.edges) {
      const em = this.edges.material;
      em.visible = this.style !== 'shaded';
      const ghost = this.ghost || this.style === 'xray';
      em.transparent = ghost; em.opacity = ghost ? 0.45 : 1;
      em.color.setHex(this.style === 'wireframe' ? 0xc9d3de : COL.edge);
      em.clippingPlanes = clip;
      em.needsUpdate = true;
    }
    for (const c of this.hlGroup.children) if (c.material) { c.material.clippingPlanes = clip; c.material.needsUpdate = true; }
    this.requestRender();
  }

  showGrid(on) { this.grid.visible = on; this.bedGroup.visible = on; this._gridKey = ''; this.requestRender(); }

  // ---------- picking ----------
  _clipped(p) { return this.section && this.section.distanceToPoint(p) < -1e-6; }

  // Returns {kind:'face'|'edge'|'vertex', index, point} or null. Vertices win within 10 px
  // (when asked), then edges within 6 px, then faces.
  pick(ev, { faces = true, edges = true, vertices = false, planarOnly = false } = {}) {
    if (!this.mesh) return null;
    this.ray.setFromCamera(this.cam.ndc(ev), this.camera);
    const fh = this.ray.intersectObject(this.mesh, false).find((h) => !this._clipped(h.point));
    if (vertices && this._verts) {
      const r = this.dom.getBoundingClientRect();
      const mx = ev.clientX - r.left, my = ev.clientY - r.top;
      let best = null, bd = 10;
      const camPos = this.camera.position;
      for (const v of this._verts) {
        const p = new THREE.Vector3(...v);
        if (this._clipped(p)) continue;
        const [sx, sy] = this.toScreen(v);
        const d = Math.hypot(sx - mx, sy - my);
        if (d >= bd) continue;
        // occlusion: the vertex must not be behind the first face hit
        if (fh && p.distanceTo(camPos) > fh.point.distanceTo(camPos) + this.cam.unitsPerPixel * 6 + 0.05 && !this.cam.perspective) {
          const along = p.clone().sub(this.ray.ray.origin).dot(this.ray.ray.direction);
          if (along > fh.distance + this.cam.unitsPerPixel * 6 + 0.05) continue;
        }
        bd = d; best = v;
      }
      if (best) return { kind: 'vertex', index: -1, point: best };
    }
    if (edges && this.edges) {
      this.ray.params.Line.threshold = this.cam.unitsPerPixel * 6;
      const hits = this.ray.intersectObject(this.edges, false);
      const tol = this.cam.unitsPerPixel * 4 + 0.05;
      let best = null;
      for (const h of hits) {
        if (this._clipped(h.point)) continue;
        if (fh && h.distance > fh.distance + tol) continue;
        const e = this._segEdge[h.index];
        if (e < 0) continue;
        const d = h.distanceToRay ?? 0;
        if (!best || d < best.d) best = { d, e, p: h.point };
      }
      if (best) return { kind: 'edge', index: best.e, point: best.p.toArray() };
    }
    if (faces && fh) {
      const f = this._triFace[fh.faceIndex];
      if (f >= 0 && (!planarOnly || this.meshData.faceInfo[f].planar)) return { kind: 'face', index: f, point: fh.point.toArray(), normal: fh.face ? fh.face.normal.toArray() : null };
    }
    return null;
  }

  // ---------- highlight ----------
  setHighlight({ faces = [], edges = [], hoverFace = -1, hoverEdge = -1 } = {}) {
    for (const c of [...this.hlGroup.children]) { if (c.geometry !== this.mesh?.geometry) c.geometry.dispose(); c.material.dispose(); this.hlGroup.remove(c); }
    const m = this.meshData;
    if (!m || !this.mesh) { this.requestRender(); return; }
    const clip = this.section ? [this.section] : [];
    const faceMesh = (list, color, opacity) => {
      if (!list.length) return;
      const set = new Set(list);
      const idx = [];
      for (const g of m.faceGroups) if (set.has(g.face)) for (let k = g.start; k < g.start + g.count; k++) idx.push(m.triangles[k]);
      if (!idx.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', this.mesh.geometry.getAttribute('position'));
      geo.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide, clippingPlanes: clip });
      this.hlGroup.add(new THREE.Mesh(geo, mat));
    };
    const edgeLines = (list, color) => {
      const parts = list.map((e) => this._edgeSegs.get(e)).filter(Boolean);
      if (!parts.length) return;
      const n = parts.reduce((s, p) => s + p.length, 0);
      const arr = new Float32Array(n); let o = 0;
      for (const p of parts) { arr.set(p, o); o += p.length; }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, clippingPlanes: clip }));
      l.renderOrder = 5;
      l.userData.fat = true;
      this.hlGroup.add(l);
    };
    faceMesh(faces, COL.selFace, 0.5);
    if (hoverFace >= 0 && !faces.includes(hoverFace)) faceMesh([hoverFace], COL.hover, 0.32);
    edgeLines(edges, COL.sel);
    if (hoverEdge >= 0 && !edges.includes(hoverEdge)) edgeLines([hoverEdge], COL.hover);
    this.requestRender();
  }

  _scaleOverlays() {
    // keep highlight lines ~2px wide regardless of zoom by drawing offset copies
    const upp = this.cam.unitsPerPixel;
    const { right, up } = CameraController.basis(this.cam.az, this.cam.el);
    for (const l of this.hlGroup.children) {
      if (!l.userData.fat) continue;
      if (!l.userData.copies) {
        l.userData.copies = [];
        for (const [dx, dy] of [[1, 0], [0, 1], [1, 1]]) {
          const c = new THREE.LineSegments(l.geometry, l.material);
          c.renderOrder = 5; c.userData.off = [dx, dy];
          l.add(c); l.userData.copies.push(c);
        }
      }
      for (const c of l.userData.copies) {
        const [dx, dy] = c.userData.off;
        c.position.copy(right).multiplyScalar(dx * upp).addScaledVector(up, dy * upp);
      }
    }
    if (this._sketchGrid && this._sketchGrid.visible) this._updateSketchGrid();
    for (const c of this.annoGroup.children) if (c.userData.dash) { c.material.dashSize = upp * 9; c.material.gapSize = upp * 6; }
    if (this._points) this._points.material.size = 9;
  }

  // ---------- measurement overlay ----------
  // items: {points:[[x,y,z]], lines:[[a,b]]}
  // red dots on drawn line ends that meet nothing (Push/Pull shows where an outline is not closed)
  setGapMarks(points) {
    for (const c of [...this.gapGroup.children]) { c.geometry.dispose(); c.material.dispose(); this.gapGroup.remove(c); }
    if (points?.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
      const pt = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xe5484d, size: 11, sizeAttenuation: false, depthTest: false, transparent: true }));
      pt.renderOrder = 11; this.gapGroup.add(pt);
    }
    this.requestRender();
  }
  setMeasure(items) {
    for (const c of [...this.measureGroup.children]) { c.geometry.dispose(); c.material.dispose(); this.measureGroup.remove(c); }
    this._points = null;
    if (items) {
      if (items.points?.length) {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(items.points.flat(), 3));
        this._points = new THREE.Points(g, new THREE.PointsMaterial({ color: COL.measure, size: 9, sizeAttenuation: false, depthTest: false, transparent: true }));
        this._points.renderOrder = 9;
        this.measureGroup.add(this._points);
      }
      if (items.live) {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(items.live.flat(), 3));
        const u = this.cam.unitsPerPixel || 0.1;
        const l = new THREE.Line(g, items.dashed
          ? new THREE.LineDashedMaterial({ color: items.liveColor ?? COL.measure, dashSize: u * 7, gapSize: u * 4, depthTest: false, transparent: true })
          : new THREE.LineBasicMaterial({ color: items.liveColor ?? COL.measure, depthTest: false, transparent: true }));
        if (items.dashed) l.computeLineDistances();
        l.renderOrder = 10;
        this.measureGroup.add(l);
      }
      if (items.lines?.length) {
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(items.lines.flat(2), 3));
        const l = new THREE.LineSegments(g, new THREE.LineDashedMaterial({ color: COL.measure, dashSize: 1, gapSize: 0.6, depthTest: false, transparent: true, scale: 1 }));
        l.computeLineDistances(); l.renderOrder = 9;
        this.measureGroup.add(l);
      }
    }
    this.requestRender();
  }

  // Tape-measure snapping: the best 3D point under the cursor.
  // Order: corner > marker / edge midpoint / circle centre (within 10 px) > point on an edge > exact point on a face >
  // point on a level plane (through `from`, else the ground Z=0). axis: {o, n} constrains to a line (axis lock).
  // a snap point (centre, midpoint, guide point…) the part hides from view: the first surface on the
  // line of sight to it is clearly nearer than the point. (A corner centre on the bottom face must not
  // pull a Move aimed at the top face down to the floor.)
  _hiddenPoint(p, sx, sy, r) {
    if (!this.mesh) return false;
    const rc = this._occRay || (this._occRay = new THREE.Raycaster());
    rc.setFromCamera(this.cam.ndc({ clientX: r.left + sx, clientY: r.top + sy }), this.camera);
    const along = new THREE.Vector3(...p).sub(rc.ray.origin).dot(rc.ray.direction);
    const h = rc.intersectObject(this.mesh, false).find((x) => !this._clipped(x.point));
    return !!h && h.distance < along - (this.cam.unitsPerPixel * 3 + 0.05);
  }
  snapPoint(ev, { from = null, markers = [], axis = null, exclude = null, centres = [] } = {}) {
    this.ray.setFromCamera(this.cam.ndc(ev), this.camera);
    if (axis) {
      const P = this.ray.ray.origin, D = this.ray.ray.direction;
      const O = new THREE.Vector3(...axis.o), Nn = new THREE.Vector3(...axis.n).normalize();
      const w = P.clone().sub(O), b = D.dot(Nn), d = D.dot(w), e = Nn.dot(w), den = 1 - b * b;
      const t = den < 1e-6 ? 0 : (e - b * d) / den;
      return { point: O.addScaledVector(Nn, t).toArray(), snap: 'axis' };
    }
    const hit = this.pick(ev, { vertices: true });
    if (hit && hit.kind === 'vertex') return { point: hit.point, snap: 'corner' };
    const r = this.dom.getBoundingClientRect();
    const mx = ev.clientX - r.left, my = ev.clientY - r.top;
    let best = null, bd = 10;
    const consider = (p, snap, extra) => { if (!p || this._clipped(new THREE.Vector3(...p))) return; const [sx, sy] = this.toScreen(p); const dd = Math.hypot(sx - mx, sy - my); if (dd < bd && !this._hiddenPoint(p, sx, sy, r)) { bd = dd; best = { point: p, snap, ...(extra || {}) }; } };
    for (const m of markers) consider(m, 'marker');
    consider([0, 0, 0], 'origin');
    // circle centres woken up by hovering the circle (SketchUp): they snap from 24 px away
    if (centres.length) { const b0 = bd; bd = 24; for (const c of centres) consider(c, 'centre'); if (!best) bd = b0; }
    const md = this.meshData;
    if (md) for (const e of md.edgeInfo) { if (e.type === 'LINE') consider(e.m, 'midpoint'); if (e.c) consider(e.c, 'centre'); }
    // centre of an opening in a flat face (hex / square pocket, hole): it belongs to that face
    if (md) md.faceInfo.forEach((fi, i) => { for (const c of fi.holes || []) consider(c, 'centre', { face: i }); });
    const G = (this._anno?.guides || []).filter((g) => g.id !== '__preview' && g.id !== exclude);
    const gl = G.filter((g) => g.kind === 'line');
    for (const g of G) if (g.kind === 'point') consider(g.p, 'guide point', { guides: [g.id] });
    for (let i = 0; i < gl.length; i++) for (let j = i + 1; j < gl.length; j++) consider(lineLineMeet(gl[i], gl[j]), 'guide crossing', { guides: [gl[i].id, gl[j].id] });
    // a guide crossing a straight edge of the part
    if (md && gl.length) for (const e of md.edgeInfo) {
      if (e.type !== 'LINE' || !e.a || !e.b) continue;
      const L = V3len(e.a, e.b); if (L < 1e-9) continue;
      const ed = { p: e.a, d: e.b.map((v, k) => (v - e.a[k]) / L) };
      for (const g of gl) {
        const q = lineLineMeet(g, ed); if (!q) continue;
        const t = (q[0] - e.a[0]) * ed.d[0] + (q[1] - e.a[1]) * ed.d[1] + (q[2] - e.a[2]) * ed.d[2];
        if (t > -1e-6 && t < L + 1e-6) consider(q, 'guide on edge', { guides: [g.id] });
      }
    }
    for (const g of gl) if (Math.abs(g.d[2]) > 1e-6) { const t = -g.p[2] / g.d[2]; consider(g.p.map((v, k) => v + g.d[k] * t), 'guide on ground'); }
    if (best) return best;
    if (hit && hit.kind === 'edge') return { point: hit.point, snap: 'edge', index: hit.index };
    // SketchUp axis inference: lined up with the red / green / blue axis through the start point
    if (from) {
      const P = this.ray.ray.origin, D = this.ray.ray.direction;
      let ab = null, ad = 8;
      for (let k = 0; k < 3; k++) {
        const Nn = new THREE.Vector3(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0), O = new THREE.Vector3(...from);
        const w = P.clone().sub(O), b = D.dot(Nn), dd = D.dot(w), e = Nn.dot(w), den = 1 - b * b;
        if (den < 1e-6) continue; // looking straight along it
        const t = (e - b * dd) / den;
        const q = O.addScaledVector(Nn, t).toArray();
        const [sx, sy] = this.toScreen(q), dist = Math.hypot(sx - mx, sy - my);
        if (dist < ad && Math.abs(t) > 1e-9) { ad = dist; ab = { q, k, t }; }
      }
      if (ab) {
        let q = ab.q;
        if (!ev.altKey && !(hit && hit.kind === 'face')) {
          const want = this.cam.unitsPerPixel * 6, step = [0.1, 0.5, 1, 5, 10, 50, 100].find((x) => x >= want) || 100;
          const t = Math.round(ab.t / step) * step; q = from.map((v, i) => (i === ab.k ? v + t : v));
        }
        return { point: q.map((v) => Math.round(v * 1e6) / 1e6), snap: `on ${['red', 'green', 'blue'][ab.k]} axis`, axis: ab.k };
      }
    }
    // on a guide line (within 6 px)
    {
      const P = this.ray.ray.origin, D = this.ray.ray.direction;
      let gb = null, gd = 6;
      for (const g of gl) {
        const O = new THREE.Vector3(...g.p), Nn = new THREE.Vector3(...g.d);
        const w = P.clone().sub(O), b = D.dot(Nn), dd = D.dot(w), e = Nn.dot(w), den = 1 - b * b;
        if (den < 1e-9) continue;
        const q = O.addScaledVector(Nn, (e - b * dd) / den).toArray();
        const [sx, sy] = this.toScreen(q), dist = Math.hypot(sx - mx, sy - my);
        if (dist < gd) { gd = dist; gb = { point: q, snap: 'on guide', guide: g.id }; }
      }
      if (gb) return gb;
    }
    if (hit && hit.kind === 'face') return { point: hit.point, snap: 'face', index: hit.index };
    // empty space: a horizontal plane through the previous point, or the ground
    const z = from ? from[2] : 0;
    const pl = new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), out = new THREE.Vector3();
    if (Math.abs(this.ray.ray.direction.z) > 0.02 && this.ray.ray.intersectPlane(pl, out)) {
      // snap to a grid that suits the zoom (Alt: free)
      if (!ev.altKey) {
        const want = this.cam.unitsPerPixel * 6, step = [0.1, 0.5, 1, 5, 10, 50, 100].find((x) => x >= want) || 100;
        out.x = Math.round(out.x / step) * step; out.y = Math.round(out.y / step) * step;
        return { point: out.toArray().map((v) => Math.round(v * 1e6) / 1e6), snap: `grid ${step} mm` };
      }
      return { point: out.toArray(), snap: from ? 'level' : 'ground' };
    }
    // looking edge-on: a plane facing the camera through the previous point / target
    const c = from ? new THREE.Vector3(...from) : this.cam.target.clone();
    const vp = new THREE.Plane().setFromNormalAndCoplanarPoint(this.ray.ray.direction.clone().negate(), c);
    if (this.ray.ray.intersectPlane(vp, out)) return { point: out.toArray(), snap: 'space' };
    return null;
  }

  // a single highlighted point (vertex snap feedback while measuring)
  setCursorPoint(p) {
    if (!this._cpt) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
      this._cpt = new THREE.Points(g, new THREE.PointsMaterial({ color: COL.measure, size: 11, sizeAttenuation: false, depthTest: false, transparent: true }));
      this._cpt.renderOrder = 10;
      this.overlayGroup.add(this._cpt);
    }
    this._cpt.visible = !!p;
    if (p) { const a = this._cpt.geometry.getAttribute('position'); a.array.set(p); a.needsUpdate = true; this._cpt.geometry.computeBoundingSphere(); }
    this.requestRender();
  }

  // ---------- screen-space labels ----------
  // labels: [{p:[x,y,z], text, cls, title, onClick}]
  setLabels(labels) {
    this.labels = labels || [];
    this.labelLayer.innerHTML = '';
    for (const L of this.labels) {
      const d = document.createElement(L.onClick ? 'button' : 'div');
      d.className = 'vlabel ' + (L.cls || '');
      d.textContent = L.text;
      if (L.title) d.title = L.title;
      if (L.onClick) d.addEventListener('click', (e) => { e.stopPropagation(); L.onClick(e, d); });
      L.el = d;
      this.labelLayer.append(d);
    }
    this._placeLabels();
  }
  _placeLabels(list = this.labels) {
    for (const L of list) {
      if (!L.el) continue;
      const v = new THREE.Vector3(...L.p).project(this.camera);
      const hidden = v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05;
      L.el.style.display = hidden ? 'none' : '';
      const x = (v.x + 1) / 2 * this.container.clientWidth, y = (1 - v.y) / 2 * this.container.clientHeight;
      L.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
    }
  }

  // ---------- sketch overlay ----------
  setSketchFrame(frame) {
    this.frame = frame;
    if (this._sketchGrid) { this.overlayGroup.remove(this._sketchGrid); this._sketchGrid.geometry.dispose(); this._sketchGrid = null; }
    if (this._sketchAxes) { this.overlayGroup.remove(this._sketchAxes); this._sketchAxes.geometry.dispose(); this._sketchAxes = null; }
    if (!frame) { this.requestRender(); return; }
    const geo = new THREE.BufferGeometry();
    this._sketchGrid = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x5a6a80, transparent: true, opacity: 0.4, depthTest: false }));
    this._sketchGrid.renderOrder = 1;
    this.overlayGroup.add(this._sketchGrid);
    this._gridState = '';
    this._updateSketchGrid();
    this.requestRender();
  }

  _updateSketchGrid() {
    const f = this.frame; if (!f) return;
    const upp = this.cam.unitsPerPixel;
    // drawn grid: the Snap setting, finer when zoomed in (lines at least 8 px apart; the editor
    // snaps finer than the lines it draws, to steps of 3 px or more)
    let step = Math.min(this.gridStep || 1, [0.01, 0.05, 0.1, 0.5, 1, 5, 10, 50, 100].find((x) => x / upp >= 8) || 100);
    while (step / upp < 8) step *= 5;
    const t = this.cam.target;
    const o = new THREE.Vector3(...f.o), X = new THREE.Vector3(...f.x), Y = new THREE.Vector3(...f.y);
    const rel = t.clone().sub(o);
    const cu = rel.dot(X), cv = rel.dot(Y);
    const half = Math.max(this.cam.halfH * this.cam.aspect, this.cam.halfH) * 1.5;
    const key = [step, Math.round(cu / step), Math.round(cv / step), Math.round(half / step)].join();
    if (key === this._gridState) return;
    this._gridState = key;
    const pts = [];
    const u0 = Math.floor((cu - half) / step) * step, u1 = Math.ceil((cu + half) / step) * step;
    const v0 = Math.floor((cv - half) / step) * step, v1 = Math.ceil((cv + half) / step) * step;
    const P = (u, v) => o.clone().addScaledVector(X, u).addScaledVector(Y, v);
    const push = (a, b) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
    for (let u = u0; u <= u1 + 1e-9; u += step) push(P(u, v0), P(u, v1));
    for (let v = v0; v <= v1 + 1e-9; v += step) push(P(u0, v), P(u1, v));
    if (this._sketchAxes) { this.overlayGroup.remove(this._sketchAxes); this._sketchAxes.geometry.dispose(); }
    const ag = new THREE.BufferGeometry();
    ag.setAttribute('position', new THREE.Float32BufferAttribute([...P(u0, 0).toArray(), ...P(u1, 0).toArray(), ...P(0, v0).toArray(), ...P(0, v1).toArray()], 3));
    const cx = new THREE.Color(0xe5484d), cy = new THREE.Color(0x3fb950);
    ag.setAttribute('color', new THREE.Float32BufferAttribute([...cx.toArray(), ...cx.toArray(), ...cy.toArray(), ...cy.toArray()], 3));
    this._sketchAxes = new THREE.LineSegments(ag, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false }));
    this._sketchAxes.renderOrder = 3;
    this.overlayGroup.add(this._sketchAxes);
    this._sketchGrid.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this._sketchGrid.geometry.computeBoundingSphere();
  }

  toWorld(u, v) {
    const f = this.frame;
    return [f.o[0] + u * f.x[0] + v * f.y[0], f.o[1] + u * f.x[1] + v * f.y[1], f.o[2] + u * f.x[2] + v * f.y[2]];
  }

  planePoint(ev) {
    const f = this.frame; if (!f) return null;
    this.ray.setFromCamera(this.cam.ndc(ev), this.camera);
    const n = new THREE.Vector3(...f.n), o = new THREE.Vector3(...f.o);
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, o);
    const hit = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(pl, hit)) pl.projectPoint(this.ray.ray.origin, hit);
    const rel = hit.sub(o);
    return [rel.dot(new THREE.Vector3(...f.x)), rel.dot(new THREE.Vector3(...f.y))];
  }

  setSketchLines(items) {
    for (const c of [...this.sketchGroup.children]) { c.geometry.dispose(); c.material.dispose(); this.sketchGroup.remove(c); }
    for (const it of items) {
      if (!it.lines || !it.lines.length) continue;
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(it.lines, 3));
      const color = it.selected ? COL.sketchSel : it.cut ? COL.sketchCut : COL.sketch;
      const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, depthTest: !it.onTop, transparent: true, opacity: it.dim ? 0.45 : 1 }));
      l.renderOrder = 3;
      this.sketchGroup.add(l);
    }
    this.requestRender();
  }

  setPreview(polys) {
    if (this._preview) { this.overlayGroup.remove(this._preview); this._preview.geometry.dispose(); this._preview.material.dispose(); this._preview = null; }
    if (polys && polys.length) {
      const pts = [];
      for (const { pts: p, closed } of polys) {
        const n = p.length;
        for (let i = 0; i < n - (closed ? 0 : 1); i++) pts.push(...this.toWorld(...p[i]), ...this.toWorld(...p[(i + 1) % n]));
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this._preview = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: COL.preview, depthTest: false, transparent: true }));
      this._preview.renderOrder = 6;
      this.overlayGroup.add(this._preview);
    }
    this.requestRender();
  }

  setCursor(uv) {
    if (!this._cursor) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
      this._cursor = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
      this._cursor.renderOrder = 7;
      this.overlayGroup.add(this._cursor);
    }
    this._cursor.visible = !!uv && !!this.frame;
    if (uv && this.frame) {
      const s = this.cam.unitsPerPixel * 6;
      const p = [...this.toWorld(uv[0] - s, uv[1]), ...this.toWorld(uv[0] + s, uv[1]), ...this.toWorld(uv[0], uv[1] - s), ...this.toWorld(uv[0], uv[1] + s)];
      const a = this._cursor.geometry.getAttribute('position');
      a.array.set(p); a.needsUpdate = true;
      this._cursor.geometry.computeBoundingSphere();
    }
    this.requestRender();
  }

  inView(bounds, margin = 0.97) {
    if (!bounds) return true;
    for (let i = 0; i < 8; i++) {
      const v = new THREE.Vector3(bounds[i & 1 ? 1 : 0][0], bounds[i & 2 ? 1 : 0][1], bounds[i & 4 ? 1 : 0][2]).project(this.camera);
      if (Math.abs(v.x) > margin || Math.abs(v.y) > margin) return false;
    }
    return true;
  }

  toScreen(p) {
    const v = new THREE.Vector3(...p).project(this.camera);
    return [(v.x + 1) / 2 * this.container.clientWidth, (1 - v.y) / 2 * this.container.clientHeight];
  }

  // PNG of the current view (optionally larger), without the sketch cursor
  screenshot(scale = 1) {
    const r = this.renderer;
    const w = this.container.clientWidth, h = this.container.clientHeight;
    const pr = r.getPixelRatio();
    r.setPixelRatio(pr * scale);
    r.setSize(w, h, false);
    if (this._composer) this._composer.setSize(w, h, pr * scale);
    this._draw();
    const url = this.dom.toDataURL('image/png');
    r.setPixelRatio(pr);
    r.setSize(w, h, false);
    if (this._composer) this._composer.setSize(w, h, pr);
    this.render();
    return url;
  }
}

function gradientTexture(top, bottom) {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, top); gr.addColorStop(1, bottom);
  g.fillStyle = gr; g.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------- ViewCube
// A CSS 3D cube that mirrors the camera orientation. Click a face to look at it, a corner for
// an iso view; the house button returns home.
const CUBE_FACES = [
  ['TOP', [0, 0, 1], [1, 0, 0], [0, 1, 0]],
  ['BOTTOM', [0, 0, -1], [1, 0, 0], [0, -1, 0]],
  ['FRONT', [0, -1, 0], [1, 0, 0], [0, 0, 1]],
  ['BACK', [0, 1, 0], [-1, 0, 0], [0, 0, 1]],
  ['RIGHT', [1, 0, 0], [0, 1, 0], [0, 0, 1]],
  ['LEFT', [-1, 0, 0], [0, -1, 0], [0, 0, 1]],
];
class ViewCube {
  constructor(container, vp) {
    this.vp = vp;
    this.size = 76;
    const root = document.createElement('div');
    root.className = 'viewcube';
    const stage = document.createElement('div');
    stage.className = 'vc-stage';
    root.append(stage);
    this.faces = CUBE_FACES.map(([name, n, u, v]) => {
      const el = document.createElement('button');
      el.className = 'vc-face';
      el.textContent = name;
      el.title = `${name[0] + name.slice(1).toLowerCase()} view`;
      el.addEventListener('click', () => vp.cam.viewFrom(n, Math.abs(n[2]) > 0.9 ? (n[2] > 0 ? [0, 1, 0] : [0, -1, 0]) : null));
      stage.append(el);
      return { el, n, u, v };
    });
    // corners → iso views
    this.corners = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const el = document.createElement('button');
      el.className = 'vc-corner';
      el.title = 'Iso view';
      const n = [sx, sy, sz];
      el.addEventListener('click', () => {
        const az = Math.atan2(sy, sx), elv = Math.atan(sz / Math.SQRT2);
        vp.cam.animateTo({ az, el: elv });
      });
      stage.append(el);
      this.corners.push({ el, n });
    }
    const home = document.createElement('button');
    home.className = 'vc-home';
    home.title = 'Home view';
    home.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 11l9-7 9 7v9H3z"/></svg>';
    home.addEventListener('click', () => vp.onHome && vp.onHome());
    root.append(home);
    container.append(root);
    this.root = root;
  }
  update() {
    const { right, up, back } = CameraController.basis(this.vp.cam.az, this.vp.cam.el);
    const S = (w) => [w[0] * right.x + w[1] * right.y + w[2] * right.z, -(w[0] * up.x + w[1] * up.y + w[2] * up.z), w[0] * back.x + w[1] * back.y + w[2] * back.z];
    const h = this.size / 2;
    for (const f of this.faces) {
      const a = S(f.u), b = S(f.v.map((x) => -x)), c = S(f.n), t = S(f.n).map((x) => x * h);
      f.el.style.transform = `matrix3d(${a[0]},${a[1]},${a[2]},0,${b[0]},${b[1]},${b[2]},0,${c[0]},${c[1]},${c[2]},0,${t[0]},${t[1]},${t[2]},1)`;
      // dim faces that look away
      f.el.classList.toggle('away', c[2] < 0.05);
    }
    for (const k of this.corners) {
      const t = S(k.n).map((x) => x * h);
      k.el.style.transform = `translate3d(${t[0]}px, ${t[1]}px, ${t[2] + 1}px)`;
      k.el.style.display = S(k.n)[2] > 0.2 ? '' : 'none';
    }
  }
}
