// Look of the 3D rack room: procedural textures (oak floor, painted wall, wooden desk, zinc-plated
// rails with square cage-nut holes, perforated steel), shared materials, image-based lighting and the
// post-processing chain (MSAA → ambient occlusion → bloom for LEDs → tone mapping). Everything is
// generated in code at start-up — no image files.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

// small seeded random so the textures look the same every time
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const tex = (cv, { repeat = [1, 1], srgb = true, aniso = 8 } = {}) => {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso; return t;
};

// wood grain on a canvas region: base tone, darker growth rings, fine streaks
function grain(c, x0, y0, w, h, base, R, { rings = 14, streak = 0.5 } = {}) {
  c.fillStyle = base; c.fillRect(x0, y0, w, h);
  for (let i = 0; i < rings; i++) {
    const y = y0 + R() * h, amp = 2 + R() * 6, f = 0.004 + R() * 0.01, ph = R() * 6;
    c.strokeStyle = `rgba(60,35,15,${0.08 + R() * 0.14})`; c.lineWidth = 0.6 + R() * 2.2;
    c.beginPath(); for (let x = 0; x <= w; x += 8) { const yy = y + Math.sin(x * f + ph) * amp + Math.sin(x * f * 3.1) * amp * 0.3; x ? c.lineTo(x0 + x, yy) : c.moveTo(x0 + x, yy); } c.stroke();
  }
  for (let i = 0; i < h * streak; i++) { c.fillStyle = `rgba(${R() > 0.5 ? '255,235,210' : '40,22,8'},${0.03 + R() * 0.05})`; c.fillRect(x0, y0 + R() * h, w, 0.6 + R()); }
  // a knot or two
  for (let k = 0; k < (w > 400 ? 1 : 0) + (R() > 0.6 ? 1 : 0); k++) {
    const kx = x0 + R() * w, ky = y0 + R() * h, r = 4 + R() * 8;
    const g = c.createRadialGradient(kx, ky, 0, kx, ky, r * 2); g.addColorStop(0, 'rgba(50,28,10,0.55)'); g.addColorStop(1, 'rgba(50,28,10,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(kx, ky, r * 2.6, r, 0, 0, Math.PI * 2); c.fill();
  }
}

export function woodFloor() {
  const cv = canvas(1024, 1024), c = cv.getContext('2d'), R = rng(7);
  const tones = ['#9a7650', '#a57f57', '#8f6c48', '#b08a60', '#96714c', '#a88259'];
  const ph = 128; // plank height
  for (let row = 0; row < 1024 / ph; row++) {
    let x = -R() * 600;
    while (x < 1024) {
      const len = 380 + R() * 520;
      grain(c, x, row * ph, len, ph, tones[Math.floor(R() * tones.length)], R, { rings: 6 });
      c.fillStyle = 'rgba(30,18,8,0.55)'; c.fillRect(x, row * ph, 2, ph); // butt joint
      x += len;
    }
    c.fillStyle = 'rgba(30,18,8,0.5)'; c.fillRect(0, row * ph, 1024, 2); // long joint
  }
  const map = tex(cv, { repeat: [5, 5] });
  // roughness: joints rougher, boards satin
  const rc = canvas(256, 256), r = rc.getContext('2d'); r.fillStyle = '#8c8c8c'; r.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 8; i++) { r.fillStyle = '#d0d0d0'; r.fillRect(0, i * 32, 256, 1); }
  return { map, roughnessMap: tex(rc, { repeat: [5, 5], srgb: false }) };
}

export function deskWood() {
  const cv = canvas(2048, 512), c = cv.getContext('2d'), R = rng(21);
  grain(c, 0, 0, 2048, 512, '#7a5434', R, { rings: 46, streak: 1.2 });
  return { map: tex(cv) };
}

export function paintedWall(col = '#65707c') {
  const cv = canvas(512, 512), c = cv.getContext('2d'), R = rng(3);
  c.fillStyle = col; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(${R() > 0.5 ? '255,255,255' : '0,0,0'},${R() * 0.035})`; const s = 1 + R() * 3; c.fillRect(R() * 512, R() * 512, s, s); }
  return { map: tex(cv, { repeat: [10, 3] }) };
}

export function rug() {
  const cv = canvas(512, 512), c = cv.getContext('2d'), R = rng(11);
  c.fillStyle = '#2d3a4a'; c.fillRect(0, 0, 512, 512);
  c.strokeStyle = '#c9b98f'; c.lineWidth = 10; c.strokeRect(26, 26, 460, 460);
  c.strokeStyle = '#8a6d4a'; c.lineWidth = 4; c.strokeRect(48, 48, 416, 416);
  for (let i = 0; i < 30000; i++) { c.fillStyle = `rgba(${R() > 0.5 ? '255,255,255' : '0,0,0'},${R() * 0.06})`; c.fillRect(R() * 512, R() * 512, 1, 1 + R() * 2); }
  return { map: tex(cv, { repeat: [1, 1] }) };
}

// front rail of a rack: zinc-plated strip with three square holes per U and the U numbers
export function railTexture(units) {
  const PX = 48; // per hole pitch
  const cv = canvas(96, units * 3 * PX), c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 96, 0); g.addColorStop(0, '#9aa3ad'); g.addColorStop(0.5, '#d7dde3'); g.addColorStop(1, '#a9b1ba');
  c.fillStyle = g; c.fillRect(0, 0, 96, cv.height);
  const R = rng(5);
  for (let i = 0; i < 2000; i++) { c.fillStyle = `rgba(255,255,255,${R() * 0.08})`; c.fillRect(R() * 96, R() * cv.height, 1 + R() * 3, 1); }
  for (let u = 0; u < units; u++) for (let k = 0; k < 3; k++) {
    const y = cv.height - (u * 3 * PX + k * PX + PX / 2);
    c.fillStyle = '#111316'; c.fillRect(54, y - 11, 22, 22);
    c.strokeStyle = 'rgba(255,255,255,0.35)'; c.lineWidth = 1.5; c.strokeRect(53.5, y - 11.5, 23, 23);
  }
  c.fillStyle = '#2b3036'; c.font = 'bold 26px Segoe UI, Arial'; c.textAlign = 'center';
  for (let u = 1; u <= units; u++) {
    c.fillText(String(u), 26, cv.height - ((u - 1) * 3 * PX + PX * 1.5) + 9);
    c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(4, cv.height - (u - 1) * 3 * PX - 1, 40, 2); c.fillStyle = '#2b3036';
  }
  const t = tex(cv, { repeat: [1, 1] }); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
}

// perforated steel: alpha map with round holes (side panels, mini-rack top plates)
export function perforated(repeat = [8, 8]) {
  const cv = canvas(64, 64), c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, 64, 64); c.fillStyle = '#000';
  for (const [x, y] of [[16, 16], [48, 16], [32, 48], [0, 48], [64, 48]]) { c.beginPath(); c.arc(x, y, 10, 0, Math.PI * 2); c.fill(); }
  const t = tex(cv, { repeat, srgb: false }); return t;
}

// slots on the lid of rack gear
export function ventSlots() {
  const cv = canvas(256, 256), c = cv.getContext('2d');
  c.fillStyle = '#808080'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#101010';
  for (let r = 0; r < 6; r++) for (let k = 0; k < 10; k++) { c.beginPath(); c.roundRect?.(16 + k * 23, 20 + r * 38, 12, 26, 6) ?? c.rect(16 + k * 23, 20 + r * 38, 12, 26); c.fill(); }
  return tex(cv, { srgb: false });
}

// materials shared by everything in the room (never disposed on rebuild)
export function lookMaterials() {
  const keep = (m) => { m.userData.keep = true; return m; };
  const M = {
    floor: keep(new THREE.MeshStandardMaterial({ ...woodFloor(), roughness: 0.62, metalness: 0 })),
    wall: keep(new THREE.MeshStandardMaterial({ ...paintedWall(), roughness: 0.95 })),
    skirting: keep(new THREE.MeshStandardMaterial({ color: '#e8e6e1', roughness: 0.5 })),
    desk: keep(new THREE.MeshStandardMaterial({ ...deskWood(), roughness: 0.45, metalness: 0 })),
    deskLeg: keep(new THREE.MeshStandardMaterial({ color: '#1e2124', roughness: 0.35, metalness: 0.8 })),
    rug: keep(new THREE.MeshStandardMaterial({ ...rug(), roughness: 1 })),
    rackSteel: keep(new THREE.MeshPhysicalMaterial({ color: '#16181b', roughness: 0.5, metalness: 0.35, clearcoat: 0.25, clearcoatRoughness: 0.5 })),
    rackSilver: keep(new THREE.MeshStandardMaterial({ color: '#b9c0c7', roughness: 0.35, metalness: 0.9 })),
    shelf: keep(new THREE.MeshStandardMaterial({ color: '#1b1d21', roughness: 0.55, metalness: 0.5 })),
    rubber: keep(new THREE.MeshStandardMaterial({ color: '#101112', roughness: 0.9 })),
    chrome: keep(new THREE.MeshStandardMaterial({ color: '#d9dde2', roughness: 0.15, metalness: 1 })),
    glass: keep(new THREE.MeshPhysicalMaterial({ color: '#9fb4c4', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1 })),
    perf: keep(new THREE.MeshStandardMaterial({ color: '#16181b', roughness: 0.55, metalness: 0.4, alphaMap: perforated([18, 18]), transparent: true, side: THREE.DoubleSide, depthWrite: false })),
    plastic: keep(new THREE.MeshStandardMaterial({ color: '#f2f3f5', roughness: 0.45 })),
    leaf: keep(new THREE.MeshStandardMaterial({ color: '#3f7d3a', roughness: 0.7, side: THREE.DoubleSide })),
    pot: keep(new THREE.MeshStandardMaterial({ color: '#c46f4d', roughness: 0.8 })),
    sky: keep(new THREE.MeshBasicMaterial({ color: '#cfe3ff' })),
    frame: keep(new THREE.MeshStandardMaterial({ color: '#f1f1ef', roughness: 0.4 })),
    copper: keep(new THREE.MeshStandardMaterial({ color: '#c8a15a', roughness: 0.3, metalness: 1 })),
  };
  M.lid = ventSlots();
  return M;
}

export function environment(renderer) {
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  return env;
}

// MSAA render → ambient occlusion → bloom (LEDs, the window) → tone mapping + sRGB
export class LabComposer {
  constructor(renderer, scene, camera) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const W = Math.max(1, size.x), H = Math.max(1, size.y);
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }));
    this.rp = new RenderPass(scene, camera);
    this.ao = new GTAOPass(scene, camera, W, H);
    this.ao.blendIntensity = 0.9;
    this.ao.updateGtaoMaterial({ radius: 60, distanceExponent: 1.6, thickness: 40, scale: 1, samples: 12 });
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.45, 0.25, 1.6); // only LEDs (emissive × 6–7) pass the threshold
    this.composer.addPass(this.rp); this.composer.addPass(this.ao); this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
  }
  setSize(w, h, pr) { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
  render() { this.composer.render(); }
  dispose() { this.composer.dispose?.(); this.ao.dispose?.(); this.bloom.dispose?.(); }
}
