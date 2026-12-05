// Realistic rendering: physical material presets, a studio light environment (soft boxes, used for
// reflections), screen-space ambient occlusion for the live view, and an offline "Render" that
// accumulates many jittered frames (anti-aliasing + soft area-light shadows + AO) into one image.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// Appearance presets. `color: null` keeps the user's colour (plastics); metals bring their own tint.
export const MATERIALS = {
  pla: { label: 'Plastic — matte (PLA)', color: null, metalness: 0, roughness: 0.48, clearcoat: 0.08, clearcoatRoughness: 0.5, sheen: 0 },
  gloss: { label: 'Plastic — gloss (PETG)', color: null, metalness: 0, roughness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.08 },
  satin: { label: 'Plastic — satin (ASA/ABS)', color: null, metalness: 0, roughness: 0.32, clearcoat: 0.3, clearcoatRoughness: 0.3 },
  rubber: { label: 'Rubber (TPU)', color: '#2b2d31', metalness: 0, roughness: 0.86, clearcoat: 0, sheen: 0.4, sheenRoughness: 0.8 },
  clear: { label: 'Clear resin', color: '#dfe9f2', metalness: 0, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02, opacity: 0.42 },
  steel: { label: 'Steel', color: '#9aa0a6', metalness: 1, roughness: 0.3 },
  brushed: { label: 'Steel — brushed', color: '#a8adb2', metalness: 1, roughness: 0.46 },
  aluminium: { label: 'Aluminium', color: '#cfd3d8', metalness: 1, roughness: 0.36 },
  anodized: { label: 'Aluminium — anodised black', color: '#33363b', metalness: 0.85, roughness: 0.42, clearcoat: 0.2 },
  chrome: { label: 'Chrome', color: '#eef0f2', metalness: 1, roughness: 0.05 },
  brass: { label: 'Brass', color: '#d2ad62', metalness: 1, roughness: 0.28 },
  copper: { label: 'Copper', color: '#cf8a62', metalness: 1, roughness: 0.3 },
  gold: { label: 'Gold', color: '#e7c26b', metalness: 1, roughness: 0.18 },
  carbon: { label: 'Carbon fibre (matte)', color: '#26282b', metalness: 0.2, roughness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.15 },
};
export const DEFAULT_MATERIAL = 'pla';

export function applyPreset(mat, key, colorHex) {
  const p = MATERIALS[key] || MATERIALS[DEFAULT_MATERIAL];
  mat.metalness = p.metalness; mat.roughness = p.roughness;
  mat.clearcoat = p.clearcoat || 0; mat.clearcoatRoughness = p.clearcoatRoughness ?? 0.1;
  mat.sheen = p.sheen || 0; mat.sheenRoughness = p.sheenRoughness ?? 0.5;
  mat.envMapIntensity = p.metalness > 0.5 ? 1.15 : 0.9;
  mat.color.setHex(colorHex);
  return p;
}

// Studio environment for reflections: a neutral room with a big soft key box overhead-front,
// a fill strip to the side and a rim strip behind — the light set-up product renderers use.
export function studioEnvironment() {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xa9aeb5, side: THREE.BackSide }));
  room.scale.set(30, 30, 30); scene.add(room);
  // floor a little darker so metals pick up a horizon line
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshBasicMaterial({ color: 0x5f646b }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -6; scene.add(floor);
  const box = (w, h, x, y, z, intensity, lookAt = [0, 0, 0]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(...lookAt); scene.add(m);
  };
  box(14, 8, 0, 13, 4, 6.5);        // key, overhead
  box(4, 12, -13, 3, 4, 3.2);       // fill left
  box(4, 12, 13, 3, -6, 4.5);       // rim right-back
  box(12, 2.2, 0, 4, -14, 3.5);     // strip behind
  box(10, 3, 4, -2, 14, 1.4);       // low front bounce
  return scene;
}

// Live-view post-processing: MSAA render → ground-truth AO on the body only → tone map/sRGB.
export class LiveComposer {
  constructor(renderer, scene, camera, onlyVisible) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.ao = new GTAOPass(scene, camera, size.x, size.y);
    this.ao.blendIntensity = 0.85;
    this.ao.updateGtaoMaterial({ radius: 6, distanceExponent: 1.4, thickness: 2.5, scale: 1, samples: 12 });
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    // AO only from the solid body (not sketch fills, highlights, the bed or the grid)
    const inner = this.ao.render.bind(this.ao);
    this.ao.render = (r, w, rd, dt, mask) => { const undo = onlyVisible(); try { inner(r, w, rd, dt, mask); } finally { undo(); } };
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.ao);
    this.composer.addPass(new OutputPass());
  }
  setCamera(cam) { this.renderPass.camera = cam; this.ao.camera = cam; }
  setSize(w, h, pr) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
  setSceneBox(box) { if (box) this.ao.setSceneClipBox(box); }
  render() { this.composer.render(); }
}

// lighting of the render (live view and saved images): key = shadow-casting sun, fill = the view's
// camera light, env = factor on the studio reflections
const RENDER_LIGHT = { key: 2.2, fill: 0.45, env: 0.5 };

// Offline render. opts: {width, height, samples, background: 'studio'|'white'|'dark'|'transparent',
// edges, shadows, onProgress(i,n)} → Promise<HTMLCanvasElement>
export async function renderImage(vp, opts) {
  const { width: W, height: H, samples: N = 64 } = opts;
  const r = vp.renderer;
  const scene = vp.scene;
  const md = vp.meshData;
  const b = md?.bounds || [[-10, -10, 0], [10, 10, 10]];
  const ctr = new THREE.Vector3((b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2, (b[0][2] + b[1][2]) / 2);
  const rad = Math.max(1, new THREE.Vector3(...b[1]).distanceTo(new THREE.Vector3(...b[0])) / 2);

  // camera: same view, output aspect
  const cam = vp.camera.clone();
  const aspect = W / H;
  if (cam.isPerspectiveCamera) cam.aspect = aspect;
  else { const hh = (cam.top - cam.bottom) / 2, cy = (cam.top + cam.bottom) / 2, cx = (cam.left + cam.right) / 2; cam.left = cx - hh * aspect; cam.right = cx + hh * aspect; cam.top = cy + hh; cam.bottom = cy - hh; }
  cam.updateProjectionMatrix();

  // scene state to restore
  const saved = [];
  const set = (o, k, v) => { saved.push([o, k, o[k]]); o[k] = v; };
  for (const g of [vp.grid, vp.bedGroup, vp.sketchGroup, vp.overlayGroup, vp.measureGroup, vp.annoGroup, vp.pushGroup, vp.regionGroup, vp.fillGroup, vp.hlGroup]) if (g) set(g, 'visible', false);
  if (vp.edges) set(vp.edges, 'visible', !!opts.edges && vp.edges.visible);
  if (vp._sketchGrid) set(vp._sketchGrid, 'visible', false);
  if (vp._sketchAxes) set(vp._sketchAxes, 'visible', false);
  if (vp.viewCube?.group) set(vp.viewCube.group, 'visible', false);
  const bgs = {
    studio: ['#f4f5f7', '#c9ced6'], white: ['#ffffff', '#ffffff'], grey: ['#9aa1aa', '#4a5059'], dark: ['#3a3f47', '#121418'],
  };
  const bgTex = opts.background === 'transparent' ? null : gradientTex(...(bgs[opts.background] || bgs.studio));
  set(scene, 'background', bgTex);
  // big shadow floor under the part
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(rad * 40, rad * 40), new THREE.ShadowMaterial({ opacity: opts.background === 'dark' ? 0.6 : 0.45, depthWrite: false }));
  floor.position.set(ctr.x, ctr.y, Math.min(0, b[0][2]) - 0.01); floor.receiveShadow = true; floor.renderOrder = -1;
  if (opts.shadows !== false) scene.add(floor);
  set(vp.shadowCatcher, 'visible', false);
  // soft key light (area light approximated by jittering a shadow-casting directional light)
  const key = new THREE.DirectionalLight(0xffffff, 0.9);
  key.castShadow = opts.shadows !== false;
  key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = rad * 0.004;
  const sc = key.shadow.camera; sc.left = -rad * 2.2; sc.right = rad * 2.2; sc.top = rad * 2.2; sc.bottom = -rad * 2.2; sc.near = 0.1; sc.far = rad * 12; sc.updateProjectionMatrix();
  key.target.position.copy(ctr);
  scene.add(key, key.target);
  const oldKey = vp.key.intensity; set(vp.key, 'intensity', oldKey * RENDER_LIGHT.fill);
  key.intensity = RENDER_LIGHT.key;
  if (vp.mesh?.material && 'envMapIntensity' in vp.mesh.material) set(vp.mesh.material, 'envMapIntensity', vp.mesh.material.envMapIntensity * RENDER_LIGHT.env);
  const oldShadowType = r.shadowMap.type, oldAuto = r.shadowMap.autoUpdate;
  r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = true;
  const mats = [];
  scene.traverse((o) => { if (o.material) mats.push(o.material); });
  const recompile = () => { for (const m of mats) m.needsUpdate = true; floor.material.needsUpdate = true; };
  recompile();
  if (vp.mesh) { set(vp.mesh, 'castShadow', true); set(vp.mesh, 'receiveShadow', true); }

  const oldPR = r.getPixelRatio(), oldSize = r.getSize(new THREE.Vector2());
  r.setPixelRatio(1);
  const composer = new EffectComposer(r, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }));
  composer.renderToScreen = false;
  composer.setPixelRatio(1); composer.setSize(W, H);
  const rp = new RenderPass(scene, cam);
  const ao = new GTAOPass(scene, cam, W, H);
  ao.blendIntensity = 1;
  ao.updateGtaoMaterial({ radius: rad * 0.25, distanceExponent: 1.5, thickness: rad * 0.1, scale: 1, samples: 16 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 8, rings: 2, samples: 16 });
  ao.setSceneClipBox(new THREE.Box3(new THREE.Vector3(...b[0]).addScalar(-rad), new THREE.Vector3(...b[1]).addScalar(rad)));
  const out = new OutputPass();
  composer.addPass(rp); composer.addPass(ao); composer.addPass(out);
  if (opts.background === 'transparent') { rp.clearAlpha = 0; r.setClearColor(0x000000, 0); }

  const accum = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { tex: { value: null }, w: { value: 1 / N } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform sampler2D tex; uniform float w; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tex, vUv) * w; }',
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true,
  }));
  const qScene = new THREE.Scene(); qScene.add(quad);
  const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // light direction: same as the live view key light (above-left of the camera)
  const toCam = cam.position.clone().sub(ctr).normalize();
  const upW = new THREE.Vector3(0, 0, 1);
  const right = new THREE.Vector3().crossVectors(toCam, upW).normalize();
  const baseDir = toCam.clone().multiplyScalar(-0.3).addScaledVector(upW, 1).addScaledVector(right, -0.45).normalize(); // above, behind-left: the shadow falls towards the viewer
  const u = new THREE.Vector3().crossVectors(baseDir, upW).normalize(); if (u.lengthSq() < 1e-6) u.set(1, 0, 0);
  const v = new THREE.Vector3().crossVectors(baseDir, u).normalize();
  const spread = 0.22; // softness of the shadows
  let cancelled = false;
  const autoClear = r.autoClear;
  try {
    r.setRenderTarget(accum); r.setClearColor(0x000000, 0); r.clear(); r.setRenderTarget(null);
    for (let i = 0; i < N; i++) {
      if (opts.isCancelled?.()) { cancelled = true; break; }
      // sub-pixel jitter (Halton 2,3) for anti-aliasing
      const jx = halton(i + 1, 2) - 0.5, jy = halton(i + 1, 3) - 0.5;
      cam.setViewOffset(W, H, jx, jy, W, H);
      // area light sample (concentric disc)
      const a = 2 * Math.PI * halton(i + 1, 5), rr = Math.sqrt(halton(i + 1, 7)) * spread;
      const dir = baseDir.clone().addScaledVector(u, Math.cos(a) * rr).addScaledVector(v, Math.sin(a) * rr).normalize();
      key.position.copy(ctr).addScaledVector(dir, rad * 6);
      key.target.updateMatrixWorld();
      if (opts.background === 'transparent') r.setClearColor(0x000000, 0);
      composer.render();
      quad.material.uniforms.tex.value = composer.readBuffer.texture;
      r.autoClear = false; r.setRenderTarget(accum); r.render(qScene, qCam); r.setRenderTarget(null); r.autoClear = autoClear;
      if (i % 4 === 3) { opts.onProgress?.(i + 1, N); await new Promise((res) => setTimeout(res, 0)); }
    }
    cam.clearViewOffset();
    // read back
    const px = new Float32Array(W * H * 4);
    r.readRenderTargetPixels(accum, 0, 0, W, H, px);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d');
    const img = g.createImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const s = ((H - 1 - y) * W + x) * 4, d = (y * W + x) * 4;
      const al = px[s + 3];
      if (opts.background === 'transparent') {
        // premultiplied → straight alpha
        const k = al > 1e-4 ? 1 / al : 0;
        img.data[d] = clamp8(px[s] * k); img.data[d + 1] = clamp8(px[s + 1] * k); img.data[d + 2] = clamp8(px[s + 2] * k); img.data[d + 3] = clamp8(al);
      } else { img.data[d] = clamp8(px[s]); img.data[d + 1] = clamp8(px[s + 1]); img.data[d + 2] = clamp8(px[s + 2]); img.data[d + 3] = 255; }
    }
    g.putImageData(img, 0, 0);
    return cancelled ? null : cv;
  } finally {
    r.autoClear = autoClear;
    scene.remove(floor, key, key.target);
    floor.geometry.dispose(); floor.material.dispose(); key.dispose?.(); key.shadow.map?.dispose();
    for (let k = saved.length - 1; k >= 0; k--) { const [o, p, val] = saved[k]; o[p] = val; }
    if (bgTex) bgTex.dispose();
    r.shadowMap.type = oldShadowType; r.shadowMap.autoUpdate = oldAuto; r.shadowMap.needsUpdate = true;
    recompile();
    composer.dispose?.(); ao.dispose?.(); accum.dispose(); quad.geometry.dispose(); quad.material.dispose();
    r.setPixelRatio(oldPR); r.setSize(oldSize.x, oldSize.y, false);
    r.setClearColor(0x000000, 0);
    vp.resize(); vp.requestRender();
  }
}

const clamp8 = (x) => Math.max(0, Math.min(255, Math.round(x * 255)));
function halton(i, base) { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; }
function gradientTex(top, bottom) {
  const c = document.createElement('canvas'); c.width = 2; c.height = 512;
  const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, top); gr.addColorStop(1, bottom); g.fillStyle = gr; g.fillRect(0, 0, 2, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Live render view in the main viewport (orbitable). While the camera moves it shows one sample
// (AO + hard-edged key-light shadow); once it stops, jittered samples (sub-pixel AA + soft area-light
// shadows) are summed into a float target and the average is shown, refining over ~1 s.
// The key light is fixed in the world (chosen from the view at start), so shadows stay put while orbiting.
export class LiveRender {
  constructor(vp, opts = {}) {
    this.vp = vp;
    this.max = opts.samples || 64;
    this.n = 0; this.sig = '';
    const r = vp.renderer, scene = vp.scene;
    const md = vp.meshData;
    const b = md?.bounds || [[-10, -10, 0], [10, 10, 10]];
    this.bounds = b;
    const ctr = this.ctr = new THREE.Vector3((b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2, (b[0][2] + b[1][2]) / 2);
    const rad = this.rad = Math.max(1, new THREE.Vector3(...b[1]).distanceTo(new THREE.Vector3(...b[0])) / 2);
    this.cam = vp.camera.clone();
    this.saved = [];
    const set = (o, k, v) => { this.saved.push([o, k, o[k]]); o[k] = v; };
    for (const g of [vp.grid, vp.bedGroup, vp.sketchGroup, vp.overlayGroup, vp.measureGroup, vp.annoGroup, vp.pushGroup, vp.regionGroup, vp.fillGroup, vp.hlGroup]) if (g) set(g, 'visible', false);
    if (vp.edges) set(vp.edges, 'visible', !!opts.edges && vp.edges.visible);
    if (vp._sketchGrid) set(vp._sketchGrid, 'visible', false);
    if (vp._sketchAxes) set(vp._sketchAxes, 'visible', false);
    this.bgTex = gradientTex(...({ studio: ['#f4f5f7', '#c9ced6'], white: ['#ffffff', '#ffffff'], grey: ['#9aa1aa', '#4a5059'], dark: ['#3a3f47', '#121418'] }[opts.background] || ['#f4f5f7', '#c9ced6']));
    set(scene, 'background', this.bgTex);
    const floor = this.floor = new THREE.Mesh(new THREE.PlaneGeometry(rad * 40, rad * 40), new THREE.ShadowMaterial({ opacity: opts.background === 'dark' ? 0.6 : 0.45, depthWrite: false }));
    floor.position.set(ctr.x, ctr.y, Math.min(0, b[0][2]) - 0.01); floor.receiveShadow = true; floor.renderOrder = -1;
    scene.add(floor);
    set(vp.shadowCatcher, 'visible', false);
    const key = this.key = new THREE.DirectionalLight(0xffffff, 0.9);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = rad * 0.004;
    const sc = key.shadow.camera; sc.left = -rad * 2.2; sc.right = rad * 2.2; sc.top = rad * 2.2; sc.bottom = -rad * 2.2; sc.near = 0.1; sc.far = rad * 12; sc.updateProjectionMatrix();
    key.target.position.copy(ctr);
    scene.add(key, key.target);
    set(vp.key, 'intensity', vp.key.intensity * RENDER_LIGHT.fill);
    // stronger sun, softer environment: the part shades itself (block on a base etc.), not only the floor
    key.intensity = RENDER_LIGHT.key;
    if (vp.mesh?.material && 'envMapIntensity' in vp.mesh.material) set(vp.mesh.material, 'envMapIntensity', vp.mesh.material.envMapIntensity * RENDER_LIGHT.env);
    this.oldShadow = [r.shadowMap.type, r.shadowMap.autoUpdate];
    r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = true;
    this._recompile();
    if (vp.mesh) { set(vp.mesh, 'castShadow', true); set(vp.mesh, 'receiveShadow', true); }
    // fixed world light: above, behind-left of the starting view
    const toCam = vp.camera.position.clone().sub(ctr).normalize();
    const upW = new THREE.Vector3(0, 0, 1);
    const right = new THREE.Vector3().crossVectors(toCam, upW).normalize();
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    this.baseDir = toCam.clone().multiplyScalar(-0.3).addScaledVector(upW, 1).addScaledVector(right, -0.45).normalize();
    this.u = new THREE.Vector3().crossVectors(this.baseDir, upW).normalize(); if (this.u.lengthSq() < 1e-6) this.u.set(1, 0, 0);
    this.v = new THREE.Vector3().crossVectors(this.baseDir, this.u).normalize();
    this._build();
  }
  _recompile() { this.vp.scene.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; }); }
  _build() {
    const r = this.vp.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const W = Math.max(1, size.x), H = Math.max(1, size.y);
    this.W = W; this.H = H;
    this.composer?.dispose?.(); this.ao?.dispose?.(); this.accum?.dispose();
    const composer = this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }));
    composer.renderToScreen = false;
    composer.setPixelRatio(1); composer.setSize(W, H);
    this.rp = new RenderPass(this.vp.scene, this.cam);
    const ao = this.ao = new GTAOPass(this.vp.scene, this.cam, W, H);
    const b = this.bounds, rad = this.rad;
    ao.blendIntensity = 1;
    ao.updateGtaoMaterial({ radius: rad * 0.25, distanceExponent: 1.5, thickness: rad * 0.1, scale: 1, samples: 16 });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 8, rings: 2, samples: 16 });
    ao.setSceneClipBox(new THREE.Box3(new THREE.Vector3(...b[0]).addScalar(-rad), new THREE.Vector3(...b[1]).addScalar(rad)));
    composer.addPass(this.rp); composer.addPass(ao); composer.addPass(new OutputPass());
    this.accum = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType });
    if (!this.quad) {
      this.addMat = new THREE.ShaderMaterial({
        uniforms: { tex: { value: null } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: 'uniform sampler2D tex; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tex, vUv); }',
        blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true,
      });
      this.showMat = new THREE.ShaderMaterial({
        uniforms: { tex: { value: null }, w: { value: 1 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
        fragmentShader: 'uniform sampler2D tex; uniform float w; varying vec2 vUv; void main(){ vec4 c = texture2D(tex, vUv) * w; gl_FragColor = vec4(c.rgb, 1.); }',
        depthTest: false, depthWrite: false,
      });
      this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.addMat);
      this.qScene = new THREE.Scene(); this.qScene.add(this.quad);
      this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    }
    this.n = 0;
  }
  reset() { this.n = 0; this.vp.requestRender(); }
  get done() { return this.n >= this.max; }
  // one frame: returns true when more samples are wanted (caller asks for another animation frame)
  frame(viewCam) {
    const vp = this.vp, r = vp.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    if (size.x !== this.W || size.y !== this.H) this._build();
    viewCam.updateMatrixWorld();
    const mat = vp.mesh?.material;
    const sig = viewCam.matrixWorld.elements.map((x) => x.toFixed(5)).join(',') + '|' + viewCam.projectionMatrix.elements.map((x) => x.toFixed(6)).join(',')
      + '|' + (mat?.color?.getHexString?.() || '') + (mat?.roughness ?? '') + (mat?.metalness ?? '') + '|' + (vp.mesh?.geometry?.uuid || '');
    if (sig !== this.sig) { this.sig = sig; this.n = 0; }
    if (this.n >= this.max) { this._show(); return false; }
    const i = this.n;
    this.cam.copy(viewCam);
    if (i > 0) {
      const jx = halton(i, 2) - 0.5, jy = halton(i, 3) - 0.5;
      this.cam.setViewOffset(this.W, this.H, jx, jy, this.W, this.H);
    } else this.cam.clearViewOffset?.();
    this.cam.updateProjectionMatrix();
    const spread = 0.22;
    let dir = this.baseDir;
    if (i > 0) {
      const a = 2 * Math.PI * halton(i, 5), rr = Math.sqrt(halton(i, 7)) * spread;
      dir = this.baseDir.clone().addScaledVector(this.u, Math.cos(a) * rr).addScaledVector(this.v, Math.sin(a) * rr).normalize();
    }
    this.key.position.copy(this.ctr).addScaledVector(dir, this.rad * 6);
    this.key.target.updateMatrixWorld();
    this.rp.camera = this.cam; this.ao.camera = this.cam;
    const autoClear = r.autoClear;
    this.composer.render();
    this.quad.material = this.addMat;
    this.addMat.uniforms.tex.value = this.composer.readBuffer.texture;
    r.setRenderTarget(this.accum);
    if (i === 0) { r.setClearColor(0x000000, 0); r.clear(); }
    r.autoClear = false; r.render(this.qScene, this.qCam); r.autoClear = autoClear;
    r.setRenderTarget(null);
    this.n = i + 1;
    this._show();
    return this.n < this.max;
  }
  _show() {
    const r = this.vp.renderer;
    this.quad.material = this.showMat;
    this.showMat.uniforms.tex.value = this.accum.texture;
    this.showMat.uniforms.w.value = 1 / Math.max(1, this.n);
    r.setRenderTarget(null); r.render(this.qScene, this.qCam);
  }
  dispose() {
    const vp = this.vp, r = vp.renderer, scene = vp.scene;
    scene.remove(this.floor, this.key, this.key.target);
    this.floor.geometry.dispose(); this.floor.material.dispose(); this.key.dispose?.(); this.key.shadow.map?.dispose();
    for (let k = this.saved.length - 1; k >= 0; k--) { const [o, p, val] = this.saved[k]; o[p] = val; }
    this.bgTex?.dispose();
    r.shadowMap.type = this.oldShadow[0]; r.shadowMap.autoUpdate = this.oldShadow[1]; r.shadowMap.needsUpdate = true;
    this._recompile();
    this.composer?.dispose?.(); this.ao?.dispose?.(); this.accum?.dispose();
    this.quad?.geometry.dispose(); this.addMat?.dispose(); this.showMat?.dispose();
    r.setClearColor(0x000000, 0);
  }
}
