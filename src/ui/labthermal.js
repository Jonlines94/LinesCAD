// Live physics for the homelab: switch the lab on and every machine goes through POST and boot,
// draws power at the chosen load, heats up, spins its fans along a fan curve and makes noise.
// Steady-state numbers (used by challenges and the telemetry panel) come from `steady()`; the 3D
// view animates towards them with `LabSim.step()`. All figures are typical values for the kind of
// hardware (heatsink thermal resistance, fan size and loudness, drive noise) — good enough to see
// that a 2U server in a bedroom cupboard is a bad idea before buying one.
import { NET_TYPES, spec } from './netmodel.js';
import { CPUS, CHASSIS, DISKS, UPS_MODELS, RACKS, isComputer, hardware, osOf, osCheck, isOn, power, resources, OSES } from './homelab.js';

const sum = (a) => a.reduce((s, x) => s + x, 0);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// where the lab lives: air temperature and how fast heat builds up in the room (°C per W)
export const ROOMS = {
  office: { label: 'Office (air-conditioned)', t: 21, r: 0.002, note: 'Air-conditioned, people nearby.' },
  bedroom: { label: 'Bedroom', t: 21, r: 0.006, quiet: true, note: 'Someone sleeps here — noise matters most.' },
  living: { label: 'Living room', t: 22, r: 0.004, note: 'People nearby most of the day.' },
  cupboard: { label: 'Cupboard / closet', t: 22, r: 0.03, note: 'Out of sight, but heat has nowhere to go.' },
  loft: { label: 'Loft in summer', t: 32, r: 0.006, note: 'Hot. Hardware will notice.' },
  garage: { label: 'Garage', t: 14, r: 0.003, note: 'Cool and out of earshot.' },
};
// how hard the machines work
export const LOADS = {
  idle: { label: 'Booted, nothing running', u: 0.02 },
  light: { label: 'A few services (DNS, small containers)', u: 0.15 },
  auto: { label: 'Your VMs and apps', u: null },
  busy: { label: 'Busy: transcoding, builds, backups', u: 0.65 },
  stress: { label: 'Everything flat out (stress test)', u: 1 },
};
// rack enclosure: extra °C per W of heat inside, and noise taken off by the panels
export const PANELS = {
  open: { label: 'Open frame', r: 0.012, db: 0 },
  sides: { label: 'Side panels', r: 0.02, db: 2 },
  closed: { label: 'Closed cabinet (door + panels)', r: 0.045, db: 6 },
};
export const envOf = (net) => ({ room: 'office', load: 'auto', dist: 1, panels: RACKS[net.rack?.model]?.open ? 'open' : 'closed', fanLow: 45, fanHigh: 80, ...(net.env || {}) });

// cooling of each kind of machine: rth = heatsink °C/W at full fan speed, k = how much worse at the
// slowest fan speed, fans [mm, dB(A) at 1 m flat out, W], tj = throttle temperature, tau = s to settle
export const COOLING = {
  minipc: { rth: 0.85, k: 1.3, fans: [[60, 34, 1.2]], tj: 100, tau: 30 },
  nuc: { rth: 0.7, k: 1.3, fans: [[60, 36, 1.3]], tj: 100, tau: 30 },
  thin: { rth: 2.2, k: 1, fans: [], tj: 105, tau: 40 },
  nas2: { rth: 1.6, k: 1.2, fans: [[92, 26, 1.1]], tj: 105, tau: 50 },
  nas6: { rth: 0.9, k: 1.2, fans: [[120, 26, 1.2], [120, 26, 1.2]], tj: 100, tau: 50 },
  server: { rth: 0.3, k: 1.1, fans: [[120, 25, 1.5], [120, 25, 1.5], [120, 25, 1.5]], tj: 100, tau: 60 },
  rackserver: { rth: 0.21, k: 1.0, fans: [[40, 44, 4], [40, 44, 4], [40, 44, 4], [40, 44, 4], [40, 44, 4], [40, 44, 4]], tj: 92, tau: 60 },
  nas: { rth: 1.5, k: 1.2, fans: [[92, 27, 1.2]], tj: 105, tau: 50 },
  pc: { rth: 0.36, k: 1.1, fans: [[120, 25, 1.5], [120, 25, 1.5], [120, 25, 1.5]], tj: 100, tau: 45 },
  laptop: { rth: 1.4, k: 1.4, fans: [[50, 37, 1]], tj: 100, tau: 20 },
  pi: { rth: 4.8, k: 1.6, fans: [[30, 30, 0.4]], tj: 85, tau: 15 },
  pi4: { rth: 6.5, k: 0, fans: [], tj: 85, tau: 20, passive: true },
  sff: { rth: 0.6, k: 1.2, fans: [[92, 30, 1.2]], tj: 100, tau: 35 },
  miniws: { rth: 0.7, k: 1.4, fans: [[60, 36, 1.5], [40, 36, 1]], tj: 100, tau: 25 },
  x86sbc: { rth: 1.6, k: 1.3, fans: [[40, 26, 0.5]], tj: 105, tau: 25 },
  fwbox: { rth: 2.2, k: 0, fans: [], tj: 105, tau: 60, passive: true },
  amdmini: { rth: 0.75, k: 1.3, fans: [[60, 35, 1.3]], tj: 100, tau: 25 },
  rack1u: { rth: 0.24, k: 1.0, fans: [[40, 46, 4], [40, 46, 4], [40, 46, 4], [40, 46, 4], [40, 46, 4], [40, 46, 4], [40, 46, 4]], tj: 90, tau: 50 },
  storage4u: { rth: 0.35, k: 1.1, fans: [[120, 28, 2], [120, 28, 2], [120, 28, 2], [80, 30, 1.5], [80, 30, 1.5]], tj: 100, tau: 60 },
  aitower: { rth: 0.3, k: 1.1, fans: [[140, 25, 1.5], [140, 25, 1.5], [120, 25, 1.5], [90, 33, 3], [90, 33, 3]], tj: 95, tau: 40 },
};
// appliances: [fans, board °C/W] — most small network gear is fanless
const APPL_COOL = {
  switch: [[], 1.0], poeswitch: [[[40, 38, 2], [40, 38, 2]], 0.5], firewall: [[], 1.2], uswitch: [[], 3], switch10: [[], 3],
  router: [[], 2.5], modem: [[], 3], router7: [[], 2], ont10g: [[], 2.5], cellwan: [[], 3], satdish: [[], 0.4], mgig8: [[[40, 30, 1]], 0.8], ups: [[[60, 30, 1]], 1], rackserver: [[], 1],
  switch48: [[[40, 40, 2], [40, 40, 2], [40, 40, 2]], 0.4], aggsw: [[[40, 32, 1.5]], 0.8], switch25: [[], 3], poe10: [[[40, 32, 1.5]], 1.2],
  switch16: [[[40, 30, 1]], 1], sfp10: [[[40, 34, 1.5]], 0.8], poe8: [[], 1.5], switch8m: [[], 3], nvr: [[[60, 28, 1]], 1],
  console: [[[120, 32, 2]], 0.2], printer3d: [[[40, 38, 2]], 0.08], soundbar: [[], 0.4], solar: [[[80, 30, 1]], 1], evcharger: [[], 2], tv: [[], 0.2],
  pikvm: [[[30, 28, 0.3]], 4], fantray: [[[120, 30, 3], [120, 30, 3]], 0.5], fan10: [[[80, 27, 1.5], [80, 27, 1.5]], 0.5],
};
const CPU_TJ = { bcm2712: 85, r9_7950x: 95, xeon_2680v4x2: 86 };
const HDD_DB = [24, 29]; // idle, seeking (dB(A) at 1 m per drive)

// noise level description at the listening distance
export function noiseWord(db) {
  return db < 20 ? 'Silent' : db < 30 ? 'Whisper quiet — fine for a bedroom' : db < 40 ? 'Quiet — you notice it at night' : db < 50 ? 'Clearly audible — office level' : db < 60 ? 'Loud — hard to ignore' : 'Very loud — server room';
}
export const dbSum = (levels) => (levels.length ? 10 * Math.log10(sum(levels.map((l) => 10 ** (l / 10)))) : -Infinity);

// which devices draw power in the simulated lab and how they boot
export function bootPlan(d) {
  if (!isOn(d)) return { kind: 'off' };
  if (!isComputer(d)) return { kind: 'appliance', post: 0, boot: d.type === 'ups' ? 0.5 : 2 + (spec(d).managed ? 3 : 0) };
  const os = osOf(d);
  if (!os) return { kind: 'noos', post: d.type === 'rackserver' ? 25 : 2.5, why: 'No bootable device — install an operating system' };
  const chk = osCheck(d, os);
  if (!chk.ok) return { kind: 'fail', post: 2.5, why: chk.errs[0] };
  const bootS = { proxmox: 9, truenas: 14, unraid: 10, windows: 12, haos: 12 }[os] ?? (OSES[os]?.fam === 'windows' ? 12 : OSES[os]?.fam === 'bsd' ? 9 : 6);
  return { kind: 'ok', post: d.type === 'rackserver' ? 25 : d.type === 'server' ? 8 : 2.5, boot: bootS };
}

// one machine's power split (CPU / rest) at CPU utilisation u, with fan fraction f
function machinePower(d, u, f, cap) {
  const hw = hardware(d), ch = CHASSIS[d.type], cpu = CPUS[hw.cpu], cool = COOLING[d.type];
  const disks = hw.disks || [];
  const want = cpu.idle + (cpu.max - cpu.idle) * u;
  const cpuW = cap != null ? Math.min(want, Math.max(cpu.idle, cap)) : want;
  const ram = hw.ram * 0.08, gpu = ch.gpu ? ch.gpu.idle + (ch.gpu.max - ch.gpu.idle) * u * 0.8 : 0;
  const disk = sum(disks.map((x) => { const k = DISKS[x.type]; return k ? k.idle + (k.act - k.idle) * Math.min(1, u * 1.2) : 0; }));
  const fans = sum(cool.fans.map(([, , w]) => w * f ** 3));
  return { cpuW, want, rest: ch.base + ram + disk + fans + gpu, wall: ch.base + cpuW + ram + disk + fans + gpu };
}

// target temperature of a machine's CPU at fan fraction f
const rthAt = (cool, f) => cool.rth * (1 + cool.k * (1 - f));
export function fanFor(T, env, passive) {
  if (passive) return 0;
  return 0.3 + 0.7 * clamp((T - env.fanLow) / Math.max(1, env.fanHigh - env.fanLow), 0, 1);
}

// air around each device: room air plus the rack's own heat when it sits in a rack
function airTemps(net, env, wallOf) {
  const room = ROOMS[env.room] || ROOMS.office, rack = net.rack?.model ? RACKS[net.rack.model] : null;
  const all = sum(net.devices.map(wallOf));
  const roomAir = room.t + all * room.r;
  const inRack = rack ? net.devices.filter((d) => d.rackU) : [];
  const rackHeat = sum(inRack.map(wallOf));
  const panels = PANELS[env.panels] || PANELS.open;
  // a running fan tray / fan panel pulls the warm air out of the rack (≈ 40 % less temperature rise)
  const fans = inRack.some((d) => spec(d).fan && isOn(d));
  const rackAir = roomAir + rackHeat * panels.r * (rack && rack.w === 10 ? 1.3 : 1) * (fans ? 0.6 : 1);
  return { roomAir, rackAir, rackHeat, all, panels, rack };
}

// CPU utilisation for a device under the chosen load
export function loadOf(d, env) {
  const L = LOADS[env.load] || LOADS.auto;
  if (L.u != null) return L.u;
  const r = isComputer(d) ? resources(d) : null;
  return r ? clamp(r.util, 0.02, 1) : 0.1;
}

// ------------------------------------------------------------------ steady state
// → { devs: Map(id → {d, kind, u, wall, temp, fan, db, throttle, tj, air}), wall, heat, roomAir, rackAir, noise, ... }
export function steady(net, opts = {}) {
  const env = { ...envOf(net), ...opts };
  const out = new Map();
  // pass 1: power at full fan for the air estimate; pass 2..: settle fans/temps/air together
  let air = { roomAir: ROOMS[env.room]?.t ?? 21, rackAir: ROOMS[env.room]?.t ?? 21 };
  for (let it = 0; it < 6; it++) {
    for (const d of net.devices) out.set(d.id, devSteady(d, env, d.rackU && net.rack?.model ? air.rackAir : air.roomAir, out.get(d.id)));
    air = airTemps(net, env, (d) => out.get(d.id).wall);
  }
  return finish(net, env, out, air);
}
function devSteady(d, env, air, prev) {
  const plan = bootPlan(d);
  if (plan.kind === 'off') return { d, kind: 'off', u: 0, wall: 0, temp: air, fan: 0, db: -Infinity, throttle: 0, air, state: 'off' };
  if (!isComputer(d)) {
    const p = power(d), cool = APPL_COOL[d.type] || [[], 2];
    const w = d.type === 'ups' ? (UPS_MODELS[d.model || 'ups1500'].base) : p.typ;
    const temp = air + w * cool[1];
    const f = cool[0].length ? (d.type === 'ups' ? 0.3 : fanFor(temp + 15, env)) : 0;
    const db = cool[0].length ? dbSum(cool[0].map(([, l]) => l + 50 * Math.log10(Math.max(f, 0.05)))) : -Infinity;
    return { d, kind: 'appliance', u: 0, wall: w, temp, fan: f, db, throttle: 0, air, state: 'on', fans: cool[0].length };
  }
  const cool = COOLING[d.type], hw = hardware(d), tj = CPU_TJ[hw.cpu] ?? cool.tj;
  const u = plan.kind === 'ok' ? loadOf(d, env) : 0.05;
  let T = prev?.temp ?? air + 20, f = 0.5, P, throttle = 0;
  for (let i = 0; i < 30; i++) {
    f = fanFor(T, env, cool.passive);
    P = machinePower(d, u, f);
    let t = air + P.cpuW * rthAt(cool, f);
    if (t > tj) { // throttle: the most power the cooler can carry away at full fan
      f = 1; const cap = (tj - 1 - air) / rthAt(cool, 1); P = machinePower(d, u, 1, cap); t = air + P.cpuW * rthAt(cool, 1);
      throttle = P.want > P.cpuW + 0.01 ? clamp(1 - (P.cpuW - CPUS[hw.cpu].idle) / Math.max(0.01, P.want - CPUS[hw.cpu].idle), 0, 1) : 0;
    } else throttle = 0;
    T = T + (t - T) * 0.6;
  }
  const hdds = (hw.disks || []).filter((x) => DISKS[x.type]?.hdd), hdd = hdds.length;
  const db = dbSum([...cool.fans.map(([, l]) => l + 50 * Math.log10(Math.max(f, 0.05))), ...hdds.map((x) => (u > 0.3 ? HDD_DB[1] : HDD_DB[0]) - (DISKS[x.type].quiet ? 4 : x.type === 'sas' ? -3 : 0))]);
  return { d, kind: plan.kind, u, wall: P.wall, cpuW: P.cpuW, temp: T, fan: f, db, throttle, tj, air, state: plan.kind === 'ok' ? 'running' : plan.kind, why: plan.why, fans: cool.fans.length, hdd };
}
function finish(net, env, out, air) {
  const devs = [...out.values()];
  const wall = sum(devs.map((x) => x.wall));
  const panels = PANELS[env.panels] || PANELS.open;
  const at = (x) => x.db - 20 * Math.log10(Math.max(0.3, env.dist)) - (x.d.rackU && air.rack ? panels.db : 0);
  const noise = dbSum(devs.filter((x) => isFinite(x.db)).map(at));
  const hot = devs.filter((x) => x.kind !== 'off' && isComputer(x.d)).sort((a, b) => b.temp - a.temp)[0] || null;
  const throttled = devs.filter((x) => x.throttle > 0.02);
  const kwh = net.kwh ?? 0.25;
  return {
    env, devs: out, wall, roomAir: air.roomAir, rackAir: air.rack ? air.rackAir : null, noise, noiseWord: noiseWord(noise), hot, throttled,
    month: wall * 24 * 30.4 / 1000 * kwh, socket: wall / 2990, // a UK 13 A plug carries 2990 W
  };
}

// ------------------------------------------------------------------ live simulation
// Animated: lab switched on → each device posts, boots and warms up; temperatures and the fans
// follow the steady targets with each machine's thermal lag (time runs 5× faster than real time).
export class LabSim {
  constructor() { this.on = false; this.t = 0; this.st = new Map(); this.hist = []; this.last = null; }
  power(on) { this.on = on; this.t = 0; if (!on) for (const s of this.st.values()) { s.phase = 'off'; s.since = 0; } }
  step(net, dt, S = steady(net)) {
    const k = 5; // time speed-up for the thermal lag
    this.t += dt;
    const room = S.roomAir;
    let wall = 0;
    for (const d of net.devices) {
      const tgt = S.devs.get(d.id);
      let s = this.st.get(d.id);
      if (!s) { s = { phase: 'off', since: 0, temp: room, fan: 0, wall: 0 }; this.st.set(d.id, s); }
      const plan = bootPlan(d);
      s.since += dt;
      if (!this.on || plan.kind === 'off') { if (s.phase !== 'off') { s.phase = 'off'; s.since = 0; } }
      else if (s.phase === 'off') { s.phase = plan.kind === 'appliance' && !plan.boot ? 'on' : 'post'; s.since = 0; }
      else if (s.phase === 'post' && s.since >= (plan.post || 0)) { s.phase = plan.kind === 'ok' || plan.kind === 'appliance' ? 'boot' : plan.kind; s.since = 0; }
      else if (s.phase === 'boot' && s.since >= (plan.boot || 0)) { s.phase = plan.kind === 'appliance' ? 'on' : 'running'; s.since = 0; }
      else if (['noos', 'fail'].includes(s.phase) && plan.kind === 'ok') { s.phase = 'post'; s.since = 0; }
      // power and target temperature for this phase
      let w = 0, T = s.phase === 'off' ? (d.rackU ? S.rackAir ?? room : room) : tgt.temp, f = tgt.fan;
      if (s.phase === 'off') { w = d.type === 'ups' && this.on ? tgt.wall : 0; f = 0; }
      else if (s.phase === 'post' || s.phase === 'boot') { w = isComputer(d) ? machinePower(d, s.phase === 'post' ? 0.4 : 0.7, s.phase === 'post' ? 1 : 0.6).wall : tgt.wall * 0.9; f = s.phase === 'post' ? 1 : Math.max(f, 0.6); T = isComputer(d) ? tgt.air + (tgt.temp - tgt.air) * 0.9 : tgt.temp; }
      else w = tgt.wall;
      const tau = (COOLING[d.type]?.tau || 40) / k;
      s.temp += (T - s.temp) * Math.min(1, dt / tau);
      s.fan += (f - s.fan) * Math.min(1, dt / 0.8);
      s.wall = w; s.db = s.phase === 'off' ? -Infinity : tgt.db; s.throttle = s.phase === 'running' ? tgt.throttle : 0;
      s.why = tgt.why;
      wall += w;
    }
    for (const id of [...this.st.keys()]) if (!net.devices.some((d) => d.id === id)) this.st.delete(id);
    // telemetry history (last 30 s), with a little measurement noise
    this.hist.push({ t: this.t, w: wall * (1 + (Math.random() - 0.5) * 0.015) });
    while (this.hist.length && this.t - this.hist[0].t > 30) this.hist.shift();
    this.last = { ...S, wall, live: true, booting: [...this.st.values()].some((s) => s.phase === 'post' || s.phase === 'boot') };
    return this.last;
  }
}

export const LOAD_KEYS = Object.keys(LOADS);
export { NET_TYPES };
