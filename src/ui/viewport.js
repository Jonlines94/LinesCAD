// Three.js viewport: body mesh + edges, grid/axes, face/edge picking and highlight,
// sketch-plane overlay (grid, committed outlines, rubber-band preview, selection).
import * as THREE from 'three';
import { CameraController } from './camera.js';

const COL = {
  body: 0xb8c4d0, edge: 0x1b232c, hover: 0xffb020, sel: 0x2f8cff, selFace: 0x4f9dff,
  sketch: 0x2f8cff, sketchCut: 0xff6b3d, sketchSel: 0xffb020, preview: 0x37d67a, grid: 0x3a4250, gridMajor: 0x4d5868,
  ghost: 0x8fa3b8,
};

export class Viewport {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(window.devicePixelRatio || 1);
    this.renderer.setClearColor(0x2a2f36);
    container.prepend(this.renderer.domElement);
    this.dom = this.renderer.domElement;
    this.dom.tabIndex = 0;

    this.scene = new THREE.Scene();
    this.cam = new CameraController(this.dom, () => this.requestRender());
    this.camera = this.cam.camera;

    // lights follow the camera
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.6));
    this.key = new THREE.DirectionalLight(0xffffff, 1.6);
    this.camera.add(this.key);
    this.key.position.set(0.4, 0.8, 1);
    this.scene.add(this.camera);

    this.world = new THREE.Group(); this.scene.add(this.world);
    this._buildGrid();

    this.bodyGroup = new THREE.Group(); this.world.add(this.bodyGroup);
    this.hlGroup = new THREE.Group(); this.world.add(this.hlGroup);
    this.sketchGroup = new THREE.Group(); this.world.add(this.sketchGroup);
    this.overlayGroup = new THREE.Group(); this.world.add(this.overlayGroup);

    this.mesh = null; this.edges = null; this.meshData = null;
    this.ghost = false;
    this.ray = new THREE.Raycaster();

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.dom.style.width = w + 'px'; this.dom.style.height = h + 'px';
    this.cam.resize();
    this.requestRender();
  }

  requestRender() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      this._scaleOverlays();
      this.renderer.render(this.scene, this.camera);
    });
  }

  _buildGrid() {
    const g = new THREE.Group();
    const mk = (size, step, color, opacity) => {
      const pts = [];
      for (let v = -size; v <= size + 1e-9; v += step) { pts.push(-size, v, 0, size, v, 0, v, -size, 0, v, size, 0); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    };
    g.add(mk(200, 10, COL.grid, 0.55));
    g.add(mk(200, 50, COL.gridMajor, 0.8));
    const axis = (to, color) => {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(...to)]);
      const l = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, depthTest: false }));
      l.renderOrder = 2;
      return l;
    };
    g.add(axis([60, 0, 0], 0xe5484d), axis([0, 60, 0], 0x3fb950), axis([0, 0, 60], 0x3d8bfd));
    g.renderOrder = -1;
    this.grid = g;
    this.world.add(g);
  }

  // ---------- body ----------
  setMesh(m) {
    this.meshData = m;
    for (const c of [...this.bodyGroup.children]) { c.geometry.dispose(); c.material.dispose(); this.bodyGroup.remove(c); }
    this.mesh = this.edges = null;
    this._triFace = null;
    this._segEdge = null;
    if (m) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(m.vertices, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3));
      geo.setIndex(new THREE.BufferAttribute(m.triangles, 1));
      geo.computeBoundingSphere(); geo.computeBoundingBox();
      const mat = new THREE.MeshStandardMaterial({ color: COL.body, metalness: 0.05, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide });
      this.mesh = new THREE.Mesh(geo, mat);
      this.bodyGroup.add(this.mesh);
      // triangle → face index
      const triFace = new Int32Array(m.triangles.length / 3).fill(-1);
      for (const g of m.faceGroups) for (let t = g.start / 3; t < (g.start + g.count) / 3; t++) triFace[t] = g.face;
      this._triFace = triFace;

      const eg = new THREE.BufferGeometry();
      eg.setAttribute('position', new THREE.BufferAttribute(m.lines, 3));
      this.edges = new THREE.LineSegments(eg, new THREE.LineBasicMaterial({ color: COL.edge }));
      this.bodyGroup.add(this.edges);
      // meshEdges gives polylines per edge as consecutive points; build segment→edge map
      const nPts = m.lines.length / 3;
      const segEdge = new Int32Array(nPts).fill(-1);
      for (const g of m.edgeGroups) for (let p = g.start; p < g.start + g.count; p++) segEdge[p] = g.edge;
      this._segEdge = segEdge;
      this._edgePolylines(m);
    }
    this.setGhost(this.ghost);
    this.requestRender();
  }

  // meshEdges returns, per edge group, a run of points [start, start+count). The array is a
  // list of line *segments* (pairs). Keep per-edge segment arrays for highlighting.
  _edgePolylines(m) {
    this._edgeSegs = new Map();
    for (const g of m.edgeGroups) {
      this._edgeSegs.set(g.edge, m.lines.subarray(g.start * 3, (g.start + g.count) * 3));
    }
  }

  setGhost(on) {
    this.ghost = on;
    if (this.mesh) {
      this.mesh.material.transparent = on;
      this.mesh.material.opacity = on ? 0.25 : 1;
      this.mesh.material.depthWrite = !on;
      this.mesh.material.color.setHex(on ? COL.ghost : COL.body);
      this.mesh.material.needsUpdate = true;
    }
    if (this.edges) { this.edges.material.opacity = on ? 0.35 : 1; this.edges.material.transparent = on; }
    this.requestRender();
  }

  showGrid(on) { this.grid.visible = on; this.requestRender(); }

  // ---------- picking ----------
  // Returns {kind:'face'|'edge', index, point} or null. Edges win when the cursor is within
  // a few pixels of a visible edge.
  pick(ev, { faces = true, edges = true, planarOnly = false } = {}) {
    if (!this.mesh) return null;
    this.ray.setFromCamera(this.cam.ndc(ev), this.camera);
    const fh = this.ray.intersectObject(this.mesh, false)[0];
    if (edges && this.edges) {
      this.ray.params.Line.threshold = this.cam.unitsPerPixel * 6;
      const hits = this.ray.intersectObject(this.edges, false);
      // visible = not behind the first face hit (allow a small tolerance)
      const tol = this.cam.unitsPerPixel * 4 + 0.05;
      let best = null;
      for (const h of hits) {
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
      if (f >= 0 && (!planarOnly || this.meshData.faceInfo[f].planar)) return { kind: 'face', index: f, point: fh.point.toArray() };
    }
    return null;
  }

  // ---------- highlight ----------
  setHighlight({ faces = [], edges = [], hoverFace = -1, hoverEdge = -1 } = {}) {
    for (const c of [...this.hlGroup.children]) { c.geometry.dispose(); c.material.dispose(); this.hlGroup.remove(c); }
    const m = this.meshData;
    if (!m) { this.requestRender(); return; }
    const faceMesh = (list, color, opacity) => {
      if (!list.length) return;
      const set = new Set(list);
      const idx = [];
      for (const g of m.faceGroups) if (set.has(g.face)) for (let k = g.start; k < g.start + g.count; k++) idx.push(m.triangles[k]);
      if (!idx.length) return;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', this.mesh.geometry.getAttribute('position'));
      geo.setIndex(idx);
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side: THREE.DoubleSide });
      this.hlGroup.add(new THREE.Mesh(geo, mat));
    };
    const edgeLines = (list, color) => {
      const parts = list.map((e) => this._edgeSegs.get(e)).filter(Boolean);
      if (!parts.length) return;
      const n = parts.reduce((s, p) => s + p.length, 0);
      const arr = new Float32Array(n); let o = 0;
      for (const p of parts) { arr.set(p, o); o += p.length; }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, linewidth: 2 }));
      l.renderOrder = 5;
      this.hlGroup.add(l);
      // fat-line effect: a few offset copies are cheap and read well on any GPU
      this._fatten(l);
    };
    faceMesh(faces, COL.selFace, 0.55);
    if (hoverFace >= 0 && !faces.includes(hoverFace)) faceMesh([hoverFace], COL.hover, 0.35);
    edgeLines(edges, COL.sel);
    if (hoverEdge >= 0 && !edges.includes(hoverEdge)) edgeLines([hoverEdge], COL.hover);
    this.requestRender();
  }

  _fatten(line) {
    line.userData.fat = true;
  }

  _scaleOverlays() {
    // keep fat highlight lines ~2px wide regardless of zoom by drawing offset copies
    const upp = this.cam.unitsPerPixel;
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
      const { right, up } = CameraController.basis(this.cam.az, this.cam.el);
      for (const c of l.userData.copies) {
        const [dx, dy] = c.userData.off;
        c.position.copy(right).multiplyScalar(dx * upp).addScaledVector(up, dy * upp);
      }
    }
    if (this._sketchGrid && this._sketchGrid.visible) this._updateSketchGrid();
  }

  // ---------- sketch overlay ----------
  // frame: {o,x,y,n} arrays. Local (u,v) ↔ world.
  setSketchFrame(frame) {
    this.frame = frame;
    if (this._sketchGrid) { this.overlayGroup.remove(this._sketchGrid); this._sketchGrid.geometry.dispose(); this._sketchGrid = null; }
    if (!frame) { this.requestRender(); return; }
    const geo = new THREE.BufferGeometry();
    this._sketchGrid = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x55657a, transparent: true, opacity: 0.45, depthTest: false }));
    this._sketchGrid.renderOrder = 1;
    this.overlayGroup.add(this._sketchGrid);
    this._gridState = '';
    this._updateSketchGrid();
    this.requestRender();
  }

  // Sketch grid sized to the view; spacing adapts to the zoom level.
  _updateSketchGrid() {
    const f = this.frame; if (!f) return;
    const upp = this.cam.unitsPerPixel;
    let step = this.gridStep || 1;
    while (step / upp < 8) step *= 5; // keep lines ≥ 8 px apart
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
    // sketch origin axes
    this._sketchAxes && this.overlayGroup.remove(this._sketchAxes);
    const ag = new THREE.BufferGeometry();
    const a = P(0, 0);
    ag.setAttribute('position', new THREE.Float32BufferAttribute([...P(u0, 0).toArray(), ...P(u1, 0).toArray(), ...P(0, v0).toArray(), ...P(0, v1).toArray()], 3));
    const cx = new THREE.Color(0xe5484d), cy = new THREE.Color(0x3fb950); // THREE.Color converts sRGB → linear
    ag.setAttribute('color', new THREE.Float32BufferAttribute([...cx.toArray(), ...cx.toArray(), ...cy.toArray(), ...cy.toArray()], 3));
    this._sketchAxes = new THREE.LineSegments(ag, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true, opacity: 0.8 }));
    this._sketchAxes.renderOrder = 2;
    this.overlayGroup.add(this._sketchAxes);
    void a;
    this._sketchGrid.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this._sketchGrid.geometry.computeBoundingSphere();
  }

  toWorld(u, v) {
    const f = this.frame;
    return [f.o[0] + u * f.x[0] + v * f.y[0], f.o[1] + u * f.x[1] + v * f.y[1], f.o[2] + u * f.x[2] + v * f.y[2]];
  }

  // pointer → local (u,v) on the sketch plane, or null
  planePoint(ev) {
    const f = this.frame; if (!f) return null;
    this.ray.setFromCamera(this.cam.ndc(ev), this.camera);
    const n = new THREE.Vector3(...f.n), o = new THREE.Vector3(...f.o);
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, o);
    const hit = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(pl, hit)) {
      // ray parallel to plane (edge-on view): fall back to closest point
      pl.projectPoint(this.ray.ray.origin, hit);
    }
    const rel = hit.sub(o);
    return [rel.dot(new THREE.Vector3(...f.x)), rel.dot(new THREE.Vector3(...f.y))];
  }

  // committed sketch outlines from the worker (world coords, segment pairs)
  // items: [{id, lines: Float32Array, cut, selected, dim}]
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

  // rubber-band preview: list of 2D polylines in local coords [[u,v],...] (closed flag per item)
  setPreview(polys) {
    if (this._preview) { this.overlayGroup.remove(this._preview); this._preview.geometry.dispose(); this._preview.material.dispose(); this._preview = null; }
    if (polys && polys.length) {
      const pts = [];
      for (const { pts: p, closed } of polys) {
        const n = p.length;
        for (let i = 0; i < n - (closed ? 0 : 1); i++) {
          const a = this.toWorld(...p[i]), b = this.toWorld(...p[(i + 1) % n]);
          pts.push(...a, ...b);
        }
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this._preview = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: COL.preview, depthTest: false, transparent: true }));
      this._preview.renderOrder = 6;
      this.overlayGroup.add(this._preview);
    }
    this.requestRender();
  }

  // snap cursor marker (local coords)
  setCursor(uv) {
    if (!this._cursor) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
      this._cursor = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true }));
      this._cursor.renderOrder = 7;
      this.overlayGroup.add(this._cursor);
    }
    this._cursor.visible = !!uv;
    if (uv) {
      const s = this.cam.unitsPerPixel * 6;
      const p = [...this.toWorld(uv[0] - s, uv[1]), ...this.toWorld(uv[0] + s, uv[1]), ...this.toWorld(uv[0], uv[1] - s), ...this.toWorld(uv[0], uv[1] + s)];
      const a = this._cursor.geometry.getAttribute('position');
      a.array.set(p); a.needsUpdate = true;
      this._cursor.geometry.computeBoundingSphere();
    }
    this.requestRender();
  }

  // true when every corner of the box projects inside the view (with a small margin)
  inView(bounds, margin = 0.97) {
    if (!bounds) return true;
    for (let i = 0; i < 8; i++) {
      const v = new THREE.Vector3(bounds[i & 1 ? 1 : 0][0], bounds[i & 2 ? 1 : 0][1], bounds[i & 4 ? 1 : 0][2]).project(this.camera);
      if (Math.abs(v.x) > margin || Math.abs(v.y) > margin) return false;
    }
    return true;
  }

  // project a world point to CSS pixel coords inside the viewport
  toScreen(p) {
    const v = new THREE.Vector3(...p).project(this.camera);
    return [(v.x + 1) / 2 * this.container.clientWidth, (1 - v.y) / 2 * this.container.clientHeight];
  }

  screenshot() { this.renderer.render(this.scene, this.camera); return this.dom.toDataURL('image/png'); }
}
