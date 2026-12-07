// 3D rack game: client machines on the desk built as real objects — a desktop tower (glass side,
// lit fans) with a separate monitor, keyboard and mouse, and a laptop with an open lid. Screens show
// what the machine is doing: dark when off, a firmware splash at POST, a boot spinner, the desktop.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { OSES, osOf } from './homelab.js';

const TOWER = [210, 450, 450];
const MON = { w: 613, h: 352, d: 16, lift: 110, z: -170 };

// desk footprint width of a client (the layout leaves room for monitor and keyboard)
export function deskFoot(d, w) { return d.type === 'pc' ? TOWER[0] + 70 + MON.w + 30 : d.type === 'laptop' ? 360 : w; }
export const isClientBuild = (d) => d.type === 'pc' || d.type === 'laptop';

// ---------------------------------------------------------------- screens
const texCache = new Map();
function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
function wallpaper(c, W, H, fam, osKey) {
  if (fam === 'windows') {
    const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0b2a6b'); g.addColorStop(0.55, '#1f63c9'); g.addColorStop(1, '#7fc0f5');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // soft overlapping ribbons (original artwork, not a copy of any OS wallpaper)
    for (let i = 0; i < 5; i++) {
      c.save(); c.globalAlpha = 0.18 + i * 0.05; c.translate(W * 0.58, H * 0.56); c.rotate(-0.5 + i * 0.32);
      const rg = c.createLinearGradient(-W * 0.3, 0, W * 0.3, 0); rg.addColorStop(0, 'rgba(255,255,255,0)'); rg.addColorStop(0.5, i % 2 ? '#bfe3ff' : '#4fa2ff'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = rg; c.beginPath(); c.ellipse(0, 0, W * 0.34, H * 0.08, 0, 0, Math.PI * 2); c.fill(); c.restore();
    }
    // taskbar: centred icons, tray clock
    c.fillStyle = 'rgba(232,238,247,0.86)'; c.fillRect(0, H - 48, W, 48);
    const icons = ['#2b7de9', '#f2b632', '#3aa757', '#e5533d', '#7a5af5', '#0f9bd7'];
    const x0 = W / 2 - icons.length * 22;
    icons.forEach((col, i) => { c.fillStyle = col; rr(c, x0 + i * 44 + 6, H - 40, 32, 32, 7); c.fill(); });
    c.fillStyle = '#1d2530'; c.font = '600 15px system-ui, sans-serif'; c.textAlign = 'right'; c.fillText('14:32', W - 22, H - 27); c.font = '13px system-ui, sans-serif'; c.fillText('06/12/2026', W - 22, H - 10);
    // a couple of desktop shortcuts
    for (let i = 0; i < 3; i++) { c.fillStyle = 'rgba(255,255,255,0.85)'; rr(c, 24, 24 + i * 92, 46, 46, 8); c.fill(); c.fillStyle = '#fff'; c.font = '12px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText(['This PC', 'Terminal', 'Browser'][i], 47, 88 + i * 92); }
    return;
  }
  const ubuntu = /ubuntu/.test(osKey);
  const g = c.createRadialGradient(W * 0.7, H * 0.35, 20, W * 0.6, H * 0.5, W * 0.8);
  if (ubuntu) { g.addColorStop(0, '#e95420'); g.addColorStop(0.45, '#77216f'); g.addColorStop(1, '#2c001e'); } else { g.addColorStop(0, '#3a6ea5'); g.addColorStop(0.5, '#1d3557'); g.addColorStop(1, '#0d1b2a'); }
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(0, 0, W, 26);
  c.fillStyle = '#fff'; c.font = '600 14px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText('Sun 14:32', W / 2, 18);
  c.fillStyle = 'rgba(20,20,24,0.7)'; c.fillRect(0, 26, 64, H - 26);
  ['#e95420', '#3a8de0', '#4caf50', '#f4c542', '#9c6ade'].forEach((col, i) => { c.fillStyle = col; rr(c, 12, 44 + i * 58, 40, 40, 9); c.fill(); });
}
export function screenTex(osKey, phase) {
  const os = OSES[osKey], fam = os?.fam || 'linux';
  const key = `${osKey}|${phase}`;
  if (texCache.has(key)) return texCache.get(key);
  const t = canvasTex(1280, 720, (c, W, H) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    c.textAlign = 'center';
    if (phase === 'post') {
      c.fillStyle = '#e6e9ee'; c.font = '700 64px system-ui, sans-serif'; c.fillText('LINES', W / 2, H / 2 - 10);
      c.font = '20px system-ui, sans-serif'; c.fillStyle = '#9aa4b2'; c.fillText('Press DEL or F2 to enter setup', W / 2, H - 70);
    } else if (phase === 'boot') {
      c.fillStyle = '#fff'; c.font = '600 34px system-ui, sans-serif'; c.fillText(os ? os.label : 'Starting…', W / 2, H / 2 - 30);
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; c.globalAlpha = 0.25 + i / 10; c.beginPath(); c.arc(W / 2 + Math.cos(a) * 26, H / 2 + 60 + Math.sin(a) * 26, 5, 0, Math.PI * 2); c.fill(); }
      c.globalAlpha = 1;
    } else if (phase === 'noos' || phase === 'fail') {
      c.fillStyle = '#d7dbe0'; c.textAlign = 'left'; c.font = '22px ui-monospace, Consolas, monospace';
      c.fillText(phase === 'noos' ? 'No bootable device found.' : 'Boot failed — check the hardware.', 60, 90);
      c.fillText(phase === 'noos' ? 'Insert boot media and press any key_' : 'System halted_', 60, 126);
    } else if (phase === 'running' || phase === 'on') wallpaper(c, W, H, fam, osKey);
  });
  texCache.set(key, t);
  return t;
}

// ---------------------------------------------------------------- parts
function fan(mm, col) {
  const fg = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(mm * 0.17, mm * 0.17, 3, 16), new THREE.MeshStandardMaterial({ color: '#15171a' }));
  hub.rotation.x = Math.PI / 2; fg.add(hub);
  for (let b = 0; b < 7; b++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(mm * 0.4, mm * 0.13, 1), new THREE.MeshStandardMaterial({ color: '#1c1f24', roughness: 0.6 })); bl.position.x = mm * 0.25; const piv = new THREE.Group(); piv.rotation.z = b * Math.PI * 2 / 7; bl.rotation.x = 0.35; piv.add(bl); fg.add(piv); }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(mm * 0.47, 2.2, 8, 40), new THREE.MeshStandardMaterial({ color: '#111', emissive: col, emissiveIntensity: 0, roughness: 0.3 }));
  fg.add(ring); fg.userData.ring = ring;
  return fg;
}
function frontPanel() {
  return canvasTex(420, 900, (c, W, H) => {
    const g = c.createLinearGradient(0, 0, W, 0); g.addColorStop(0, '#16181c'); g.addColorStop(0.5, '#23262c'); g.addColorStop(1, '#16181c');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // mesh intake down the middle
    c.fillStyle = '#0a0b0d'; rr(c, 40, 150, W - 80, H - 230, 14); c.fill();
    c.fillStyle = '#2a2e35';
    for (let y = 162; y < H - 92; y += 12) for (let x = 52 + ((y / 12) % 2) * 6; x < W - 52; x += 12) { c.beginPath(); c.arc(x, y, 3.2, 0, Math.PI * 2); c.fill(); }
    // top I/O: power button ring, USB-A ×2, USB-C, audio
    c.strokeStyle = '#8b93a0'; c.lineWidth = 4; c.beginPath(); c.arc(W / 2, 56, 22, 0, Math.PI * 2); c.stroke();
    c.fillStyle = '#05060a'; [[70, 100], [130, 100]].forEach(([x, y]) => { c.fillRect(x, y, 46, 16); }); rr(c, 196, 100, 32, 14, 7); c.fill();
    c.beginPath(); c.arc(268, 108, 8, 0, Math.PI * 2); c.fill(); c.beginPath(); c.arc(300, 108, 8, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#1e5fc4'; c.fillRect(74, 104, 38, 4); c.fillRect(134, 104, 38, 4);
  });
}
function keyboardTex() {
  return canvasTex(1024, 340, (c, W, H) => {
    c.fillStyle = '#25282e'; c.fillRect(0, 0, W, H);
    const rows = [15, 14, 14, 13, 12], kw = 58, gap = 6;
    rows.forEach((n, r) => {
      let x = 18 + r * 8;
      for (let i = 0; i < n; i++) {
        const w = r === 4 && i === 5 ? kw * 5 : (i === n - 1 && r > 0 ? kw * 1.5 : kw);
        c.fillStyle = '#3a3e45'; rr(c, x, 18 + r * 62, w, 54, 7); c.fill();
        c.fillStyle = '#4a4f57'; rr(c, x + 3, 21 + r * 62, w - 6, 40, 6); c.fill();
        x += w + gap; if (x > W * 0.74) break;
      }
    });
    // number pad
    for (let r = 0; r < 5; r++) for (let i = 0; i < 4; i++) { c.fillStyle = '#3a3e45'; rr(c, W * 0.77 + i * 58, 18 + r * 62, 52, 54, 7); c.fill(); c.fillStyle = '#4a4f57'; rr(c, W * 0.77 + i * 58 + 3, 21 + r * 62, 46, 40, 6); c.fill(); }
  });
}

// ---------------------------------------------------------------- builders
// Builds the object into `o` (same fields as Rack3D.addDevice): returns true when handled.
export function buildClient(R, d, at, o, sideMat) {
  const grp = o.g, M = R.M, add = (geo, mat, x, y, z, opt = {}) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = opt.cast ?? true; m.receiveShadow = true; if (opt.pick !== false) { m.userData = { dev: d.id }; R.pickables.push(m); } grp.add(m); return m; };
  const y0 = at.y, zF = at.z;
  const osKey = osOf(d);
  const screenMat = new THREE.MeshStandardMaterial({ color: '#050608', roughness: 0.12, metalness: 0.1, emissive: '#ffffff', emissiveIntensity: 0, emissiveMap: screenTex(osKey, 'off') });
  o.screen = { mat: screenMat, os: osKey, phase: null };
  const portAt = (pos) => {
    o.ports[1] = pos;
    const hit = new THREE.Mesh(new THREE.BoxGeometry(16, 14, 8), new THREE.MeshBasicMaterial({ color: '#39d0ff', transparent: true, opacity: 0, depthWrite: false }));
    hit.position.copy(pos).add(new THREE.Vector3(0, 0, 3)); hit.userData = { dev: d.id, port: 1 }; grp.add(hit); R.portHits.push(hit);
    // RJ45 jack with its two LEDs
    add(new THREE.BoxGeometry(17, 14, 3), new THREE.MeshStandardMaterial({ color: '#08090b', roughness: 0.7 }), pos.x, pos.y, pos.z - 1, { pick: false, cast: false });
    add(new THREE.BoxGeometry(19, 16, 1.5), M.chrome, pos.x, pos.y, pos.z - 2.6, { pick: false, cast: false });
  };

  if (d.type === 'pc') {
    const [tw, th, td] = TOWER, left = at.x - deskFoot(d) / 2, tx = left + tw / 2;
    // tower
    const body = add(new RoundedBoxGeometry(tw, th, td, 3, 5), sideMat, tx, y0 + th / 2 + 12, zF - td / 2);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.CylinderGeometry(9, 11, 12, 16), M.deskLeg || sideMat, tx + sx * (tw / 2 - 22), y0 + 6, zF - td / 2 + sz * (td / 2 - 30), { pick: false });
    const faceMat = new THREE.MeshStandardMaterial({ map: frontPanel(), roughness: 0.45, metalness: 0.3 });
    add(new THREE.PlaneGeometry(tw - 8, th - 8), faceMat, tx, y0 + th / 2 + 12, zF + 0.6);
    // tempered-glass side (the side facing the monitor) with the inside visible
    const gx = tx + tw / 2 + 0.8;
    const inside = new THREE.Group();
    const board = new THREE.Mesh(new THREE.PlaneGeometry(td - 60, th - 60), new THREE.MeshStandardMaterial({ color: '#14161a', roughness: 0.8 })); board.rotation.y = Math.PI / 2; board.position.set(tx - tw / 2 + 16, y0 + th / 2 + 12, zF - td / 2); inside.add(board);
    const gpu = new THREE.Mesh(new RoundedBoxGeometry(110, 52, 290, 2, 4), new THREE.MeshStandardMaterial({ color: '#2a2d33', metalness: 0.6, roughness: 0.35 })); gpu.position.set(tx - 10, y0 + th * 0.42, zF - td / 2 - 30); inside.add(gpu);
    const cooler = new THREE.Mesh(new THREE.CylinderGeometry(42, 42, 34, 28), new THREE.MeshStandardMaterial({ color: '#1b1d21', metalness: 0.5, roughness: 0.4 })); cooler.rotation.z = Math.PI / 2; cooler.position.set(tx - 40, y0 + th * 0.74, zF - td * 0.55); inside.add(cooler);
    const coolRing = new THREE.Mesh(new THREE.TorusGeometry(36, 2.4, 8, 36), new THREE.MeshStandardMaterial({ color: '#111', emissive: '#5ab0ff', emissiveIntensity: 0 })); coolRing.rotation.y = Math.PI / 2; coolRing.position.set(tx - 22, y0 + th * 0.74, zF - td * 0.55); inside.add(coolRing);
    const ram = new THREE.Mesh(new THREE.BoxGeometry(8, 34, 130), new THREE.MeshStandardMaterial({ color: '#111', emissive: '#c26bff', emissiveIntensity: 0 })); ram.position.set(tx - 60, y0 + th * 0.74, zF - td * 0.3); inside.add(ram);
    grp.add(inside);
    o.glow = [coolRing.material, ram.material];
    const glass = add(new THREE.PlaneGeometry(td - 24, th - 24), new THREE.MeshPhysicalMaterial({ color: '#0c1118', transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0, clearcoat: 1, depthWrite: false }), gx, y0 + th / 2 + 12, zF - td / 2, { cast: false });
    glass.rotation.y = Math.PI / 2;
    // three intake fans behind the front mesh, seen through the glass
    for (let i = 0; i < 3; i++) { const f = fan(120, '#5ab0ff'); f.position.set(tx + 6, y0 + 92 + i * 128, zF - 26); grp.add(f); o.fans.push(f); o.glow.push(f.userData.ring.material); }
    const rearFan = fan(110, '#5ab0ff'); rearFan.rotation.y = Math.PI; rearFan.position.set(tx, y0 + th - 90, zF - td - 1.5); grp.add(rearFan); o.fans.push(rearFan);
    portAt(new THREE.Vector3(tx + tw / 2 - 34, y0 + 46, zF + 1.2));
    // power LED in the button
    const led = new THREE.Mesh(new THREE.TorusGeometry(10, 1.6, 8, 28), new THREE.MeshStandardMaterial({ color: '#222', emissive: '#000', emissiveIntensity: 7, roughness: 0.2 }));
    led.position.set(tx, y0 + 12 + th - 4 - (56 / 900) * (th - 8), zF + 1.4); grp.add(led); o.led = led;
    // monitor: thin panel on a neck and foot
    const mx = left + tw + 70 + MON.w / 2, mz = zF + MON.z, my = y0 + MON.lift + MON.h / 2;
    const monMat = new THREE.MeshPhysicalMaterial({ color: '#1a1c20', roughness: 0.45, metalness: 0.35, clearcoat: 0.3 });
    add(new RoundedBoxGeometry(MON.w, MON.h, MON.d, 3, 4), monMat, mx, my, mz);
    o.screen.mesh = add(new THREE.PlaneGeometry(MON.w - 16, MON.h - 22), screenMat, mx, my + 3, mz + MON.d / 2 + 0.3);
    add(new RoundedBoxGeometry(150, 110, 40, 3, 10), monMat, mx, my - 20, mz - MON.d / 2 - 20);
    const standMat = new THREE.MeshStandardMaterial({ color: '#202327', roughness: 0.78, metalness: 0.2 }); // matte: a glossy foot catches the key light
    add(new RoundedBoxGeometry(60, MON.lift + 40, 26, 3, 8), standMat, mx, y0 + (MON.lift + 40) / 2, mz - 60);
    add(new RoundedBoxGeometry(250, 8, 190, 2, 3), standMat, mx, y0 + 4, mz - 50);
    const mled = new THREE.Mesh(new THREE.SphereGeometry(2, 10, 8), new THREE.MeshStandardMaterial({ color: '#222', emissive: '#000', emissiveIntensity: 6 })); mled.position.set(mx + MON.w / 2 - 22, my - MON.h / 2 + 6, mz + MON.d / 2 + 0.6); grp.add(mled); o.monLed = mled;
    // keyboard and mouse
    const kbMat = new THREE.MeshStandardMaterial({ map: keyboardTex(), roughness: 0.6 });
    const kz = zF + 150;
    add(new RoundedBoxGeometry(440, 16, 140, 2, 4), new THREE.MeshPhysicalMaterial({ color: '#1e2126', roughness: 0.5, metalness: 0.3 }), mx - 50, y0 + 8, kz);
    const keys = add(new THREE.PlaneGeometry(428, 128), kbMat, mx - 50, y0 + 16.3, kz); keys.rotation.x = -Math.PI / 2;
    const mouse = add(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshPhysicalMaterial({ color: '#1e2126', roughness: 0.35, clearcoat: 0.6 }), mx + 230, y0 + 8, kz + 10);
    mouse.scale.set(32, 18, 56);
    const pad = add(new RoundedBoxGeometry(260, 3, 220, 1, 1.2), new THREE.MeshStandardMaterial({ color: '#2b2f36', roughness: 0.95 }), mx + 230, y0 + 1.5, kz + 10, { cast: false });
    void pad;
    Object.assign(o, { box: body, mats: [sideMat, faceMat], front: zF, cx: tx, y: y0, w: tw, h: th, dep: td, rear: new THREE.Vector3(tx, y0 + th * 0.4, zF - td) });
    return true;
  }

  if (d.type === 'laptop') {
    const W = 330, D = 228, H = 17, x = at.x, zc = zF - D / 2;
    const alu = new THREE.MeshPhysicalMaterial({ color: '#9aa1aa', roughness: 0.32, metalness: 0.85, clearcoat: 0.2 });
    const base = add(new RoundedBoxGeometry(W, H, D, 2, 5), alu, x, y0 + H / 2, zc);
    const deckMat = new THREE.MeshStandardMaterial({ map: keyboardTex(), roughness: 0.6 });
    const deck = add(new THREE.PlaneGeometry(W - 40, 100), deckMat, x, y0 + H + 0.3, zc - 30); deck.rotation.x = -Math.PI / 2;
    const pad = add(new THREE.PlaneGeometry(110, 66), new THREE.MeshStandardMaterial({ color: '#7d848d', roughness: 0.25, metalness: 0.6 }), x, y0 + H + 0.3, zc + 62, { cast: false }); pad.rotation.x = -Math.PI / 2;
    // lid hinged at the back edge, opened ~105°
    const hinge = new THREE.Group(); hinge.position.set(x, y0 + H, zc - D / 2 + 4); hinge.rotation.x = -0.26;
    const lid = new THREE.Mesh(new RoundedBoxGeometry(W, 210, 7, 2, 3), alu); lid.position.set(0, 105, -3.5); lid.castShadow = true; lid.userData = { dev: d.id }; R.pickables.push(lid); hinge.add(lid);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(W - 22, 188), screenMat); scr.position.set(0, 107, 0.4); scr.userData = { dev: d.id }; R.pickables.push(scr); hinge.add(scr); o.screen.mesh = scr;
    grp.add(hinge);
    portAt(new THREE.Vector3(x + W / 2 - 40, y0 + 8.5, zF + 1.2));
    const led = new THREE.Mesh(new THREE.SphereGeometry(1.8, 10, 8), new THREE.MeshStandardMaterial({ color: '#222', emissive: '#000', emissiveIntensity: 7 })); led.position.set(x - W / 2 + 18, y0 + 8, zF + 0.8); grp.add(led); o.led = led;
    Object.assign(o, { box: base, mats: [alu, deckMat], front: zF, cx: x, y: y0, w: W, h: H, dep: D, rear: new THREE.Vector3(x, y0 + H / 2, zF - D) });
    return true;
  }
  return false;
}

// per-frame: screens follow the boot phase, case lighting follows power
export function tickClient(o, s) {
  if (o.screen) {
    const ph = s.phase === 'on' ? 'running' : s.phase;
    if (o.screen.phase !== ph) {
      o.screen.phase = ph;
      o.screen.mat.emissiveMap = screenTex(o.screen.os, ph);
      o.screen.mat.emissiveIntensity = ph === 'off' ? 0 : 1;
      o.screen.mat.needsUpdate = true;
    }
  }
  const on = s.phase !== 'off';
  if (o.glow) for (const m of o.glow) m.emissiveIntensity = on ? 2.2 : 0;
  if (o.monLed) { const m = o.monLed.material; m.emissive.set(on ? '#4aa3ff' : '#000'); m.color.set(on ? '#4aa3ff' : '#222'); }
}
