// Homelab model: the hardware inside each computer (CPU, RAM, disks, storage pool), the operating
// system installed on it, the VMs / LXC containers / Docker apps running on top, power draw, UPS
// runtime, rack layout, running cost and a priced shopping list. Everything is a plain-data
// extension of the network devices (d.hw, d.os, d.apps, d.pool, d.ups, d.rackU, d.on) so it is
// saved with the design and shares undo. Figures are typical published specs and UK street prices
// (estimates) — the point is to find out before buying whether the build fits, not to quote.
import { G, NET_TYPES, spec, validIp, sameNet } from './netmodel.js';

// ================================================================ hardware catalogue
// idle / max: package power in W (typical idle at the wall share, PL2 / PPT at full load)
export const CPUS = {
  n100: { label: 'Intel N100', cores: 4, threads: 4, ghz: 3.4, arch: 'x86_64', vt: true, idle: 4, max: 25, price: 0, igpu: 'UHD (Quick Sync)', score: 5500 },
  n305: { label: 'Intel Core i3-N305', cores: 8, threads: 8, ghz: 3.8, arch: 'x86_64', vt: true, idle: 5, max: 35, price: 0, igpu: 'UHD (Quick Sync)', score: 10000 },
  i5_8500t: { label: 'Intel Core i5-8500T (used)', cores: 6, threads: 6, ghz: 3.5, arch: 'x86_64', vt: true, idle: 5, max: 35, price: 0, igpu: 'UHD 630 (Quick Sync)', score: 7700 },
  i5_12500: { label: 'Intel Core i5-12500', cores: 6, threads: 12, ghz: 4.6, arch: 'x86_64', vt: true, idle: 8, max: 117, price: 170, igpu: 'UHD 770 (Quick Sync)', score: 20000 },
  i7_13700: { label: 'Intel Core i7-13700', cores: 16, threads: 24, ghz: 5.2, arch: 'x86_64', vt: true, idle: 10, max: 219, price: 320, igpu: 'UHD 770 (Quick Sync)', score: 39000 },
  r5_5600g: { label: 'AMD Ryzen 5 5600G', cores: 6, threads: 12, ghz: 4.4, arch: 'x86_64', vt: true, idle: 10, max: 88, price: 110, igpu: 'Radeon Vega 7', score: 19800 },
  r9_7950x: { label: 'AMD Ryzen 9 7950X', cores: 16, threads: 32, ghz: 5.7, arch: 'x86_64', vt: true, idle: 25, max: 230, price: 480, igpu: 'Radeon (basic)', score: 62000 },
  xeon_e2388g: { label: 'Intel Xeon E-2388G (ECC)', cores: 8, threads: 16, ghz: 5.1, arch: 'x86_64', vt: true, idle: 12, max: 95, price: 550, igpu: 'UHD P750 (Quick Sync)', score: 25000, ecc: true },
  xeon_2680v4x2: { label: '2 × Xeon E5-2680 v4 (used)', cores: 28, threads: 56, ghz: 3.3, arch: 'x86_64', vt: true, idle: 70, max: 240, price: 60, score: 30000, ecc: true },
  epyc_7302p: { label: 'AMD EPYC 7302P (used)', cores: 16, threads: 32, ghz: 3.3, arch: 'x86_64', vt: true, idle: 45, max: 155, price: 150, score: 33000, ecc: true },
  j4125: { label: 'Intel Celeron J4125', cores: 4, threads: 4, ghz: 2.7, arch: 'x86_64', vt: true, idle: 3, max: 10, price: 0, igpu: 'UHD 600 (Quick Sync)', score: 3000 },
  i5_1235u: { label: 'Intel Core i5-1235U', cores: 10, threads: 12, ghz: 4.4, arch: 'x86_64', vt: true, idle: 3, max: 55, price: 0, igpu: 'Iris Xe (Quick Sync)', score: 13500 },
  i5_8500: { label: 'Intel Core i5-8500 (used)', cores: 6, threads: 6, ghz: 4.1, arch: 'x86_64', vt: true, idle: 6, max: 65, price: 0, igpu: 'UHD 630 (Quick Sync)', score: 9500 },
  i7_8700: { label: 'Intel Core i7-8700 (used)', cores: 6, threads: 12, ghz: 4.6, arch: 'x86_64', vt: true, idle: 7, max: 90, price: 60, igpu: 'UHD 630 (Quick Sync)', score: 13000 },
  i3_12100: { label: 'Intel Core i3-12100', cores: 4, threads: 8, ghz: 4.3, arch: 'x86_64', vt: true, idle: 6, max: 89, price: 90, igpu: 'UHD 730 (Quick Sync)', score: 14000 },
  i5_12600h: { label: 'Intel Core i5-12600H', cores: 12, threads: 16, ghz: 4.5, arch: 'x86_64', vt: true, idle: 5, max: 95, price: 0, igpu: 'Iris Xe (Quick Sync)', score: 22000 },
  i9_13900h: { label: 'Intel Core i9-13900H', cores: 14, threads: 20, ghz: 5.4, arch: 'x86_64', vt: true, idle: 6, max: 115, price: 150, igpu: 'Iris Xe (Quick Sync)', score: 29000 },
  r7_8845hs: { label: 'AMD Ryzen 7 8845HS', cores: 8, threads: 16, ghz: 5.1, arch: 'x86_64', vt: true, idle: 6, max: 65, price: 0, igpu: 'Radeon 780M', score: 28000 },
  r7_7700: { label: 'AMD Ryzen 7 7700', cores: 8, threads: 16, ghz: 5.3, arch: 'x86_64', vt: true, idle: 18, max: 88, price: 220, igpu: 'Radeon (basic)', score: 34000 },
  n5105: { label: 'Intel Celeron N5105', cores: 4, threads: 4, ghz: 2.9, arch: 'x86_64', vt: true, idle: 3, max: 15, price: 0, igpu: 'UHD (Quick Sync)', score: 4000 },
  xeon_2640v4x2: { label: '2 × Xeon E5-2640 v4 (used)', cores: 20, threads: 40, ghz: 3.4, arch: 'x86_64', vt: true, idle: 55, max: 190, price: 40, score: 21000, ecc: true },
  xeon_4210: { label: 'Intel Xeon Silver 4210 (used)', cores: 10, threads: 20, ghz: 3.2, arch: 'x86_64', vt: true, idle: 30, max: 85, price: 70, score: 15000, ecc: true },
  bcm2711: { label: 'Broadcom BCM2711 (Pi 4)', cores: 4, threads: 4, ghz: 1.8, arch: 'arm64', vt: true, idle: 2, max: 6.5, price: 0, score: 1100 },
  bcm2712: { label: 'Broadcom BCM2712 (Pi 5)', cores: 4, threads: 4, ghz: 2.4, arch: 'arm64', vt: true, idle: 2.5, max: 10, price: 0, score: 2800 },
};
export const DISKS = {
  nvme: { label: 'NVMe SSD', idle: 1, act: 4, gbp: 0.06, iface: 'M.2 NVMe' },
  ssd: { label: 'SATA SSD', idle: 0.5, act: 2.5, gbp: 0.06, iface: 'SATA' },
  hdd: { label: 'HDD (CMR, 7200 rpm)', idle: 5, act: 8, gbp: 0.018, iface: 'SATA', hdd: true },
  hdd5: { label: 'NAS HDD (CMR, 5400 rpm, quieter)', idle: 3.5, act: 5.5, gbp: 0.02, iface: 'SATA', hdd: true, quiet: true },
  sas: { label: 'SAS HDD (used, 7200 rpm)', idle: 7, act: 10, gbp: 0.008, iface: 'SATA', hdd: true },
  sd: { label: 'microSD card', idle: 0.1, act: 0.5, gbp: 0.12, iface: 'microSD' },
  usb: { label: 'USB flash drive', idle: 0.1, act: 0.5, gbp: 0.15, iface: 'USB' },
};
// which drive bay a disk type goes in (all 3.5" hard drives share the HDD bays)
export const bayOf = (t) => (DISKS[t]?.hdd ? 'hdd' : t);
export const RAM_GBP = 2.2; // DDR4/DDR5 £/GB
export const RAM_SIZES = [2, 4, 8, 16, 24, 32, 48, 64, 96, 128, 192, 256];

// chassis: board + PSU losses + fans; slots = drive bays (by interface); maxRam; price excludes CPU
// unless the CPU is soldered (price 0 in CPUS); u = rack units when rack-mounted
export const CHASSIS = {
  minipc: { label: 'Mini PC', base: 3, price: 150, maxRam: 32, bays: { nvme: 1, ssd: 1 }, nics: 2, cpus: ['n100', 'n305', 'i5_8500t', 'i5_12500'], shelf: 1 },
  server: { label: 'Tower server', base: 25, price: 350, maxRam: 128, bays: { nvme: 2, ssd: 2, hdd: 8 }, nics: 2, cpus: ['xeon_e2388g', 'i5_12500', 'i7_13700', 'r5_5600g', 'r9_7950x'], shelf: 4 },
  rackserver: { label: '2U rack server', base: 60, price: 250, maxRam: 768, bays: { ssd: 2, hdd: 12 }, nics: 4, cpus: ['xeon_2680v4x2', 'epyc_7302p'], u: 2, depth: 720 },
  nas: { label: 'NAS enclosure', base: 6, price: 300, maxRam: 32, bays: { nvme: 2, hdd: 4 }, nics: 2, cpus: ['j4125', 'n100'], shelf: 2 },
  pc: { label: 'Desktop PC', base: 20, price: 300, maxRam: 128, bays: { nvme: 2, ssd: 2, hdd: 2 }, nics: 1, cpus: ['i5_12500', 'i7_13700', 'r5_5600g', 'r9_7950x'] },
  laptop: { label: 'Laptop', base: 4, price: 650, maxRam: 64, bays: { nvme: 1 }, nics: 1, cpus: ['i5_1235u'] },
  sff: { label: 'SFF office PC (used)', base: 8, price: 110, maxRam: 64, bays: { nvme: 1, ssd: 1, hdd: 1 }, nics: 1, cpus: ['i5_8500', 'i7_8700', 'i3_12100', 'i5_12500'], shelf: 3 },
  miniws: { label: 'Mini workstation (2×10G SFP+)', base: 6, price: 380, maxRam: 96, bays: { nvme: 3 }, nics: 4, cpus: ['i5_12600h', 'i9_13900h'], shelf: 2 },
  x86sbc: { label: 'x86 board server (N100)', base: 2, price: 150, maxRam: 16, ramFixed: true, bays: { nvme: 1, ssd: 2 }, nics: 2, cpus: ['n100'], shelf: 1 },
  fwbox: { label: 'Firewall mini PC (4×2.5G)', base: 3, price: 170, maxRam: 32, bays: { nvme: 1, ssd: 1 }, nics: 4, cpus: ['n5105', 'n100', 'n305'], shelf: 1 },
  amdmini: { label: 'Mini PC (Ryzen, 2.5G)', base: 4, price: 330, maxRam: 96, bays: { nvme: 2 }, nics: 2, cpus: ['r7_8845hs'], shelf: 2 },
  rack1u: { label: '1U rack server (used)', base: 45, price: 170, maxRam: 768, bays: { ssd: 8 }, nics: 4, cpus: ['xeon_2640v4x2', 'xeon_4210', 'epyc_7302p'], u: 1, depth: 700 },
  storage4u: { label: '4U storage server (24 bays)', base: 35, price: 450, maxRam: 128, bays: { nvme: 2, ssd: 2, hdd: 24 }, nics: 2, cpus: ['i3_12100', 'xeon_e2388g', 'i5_12500', 'r5_5600g', 'epyc_7302p'], u: 4, depth: 650 },
  aitower: { label: 'GPU AI workstation', base: 30, price: 850, maxRam: 192, bays: { nvme: 2, ssd: 2, hdd: 2 }, nics: 1, cpus: ['r7_7700', 'i7_13700', 'r9_7950x'], gpu: { label: 'RTX 4060 Ti 16 GB', idle: 12, max: 165, vram: 16 } },
  pi4: { label: 'Raspberry Pi 4', base: 1.5, price: 55, maxRam: 8, ramFixed: true, bays: { sd: 1, usb: 2 }, nics: 1, cpus: ['bcm2711'], shelf: 1 },
  pi: { label: 'Raspberry Pi 5', base: 1, price: 50, maxRam: 16, ramFixed: true, bays: { sd: 1, nvme: 1, usb: 2 }, nics: 1, cpus: ['bcm2712'], shelf: 1 },
  nuc: { label: 'Mini PC (Core i9)', base: 5, price: 480, maxRam: 64, bays: { nvme: 2 }, nics: 2, cpus: ['i9_13900h', 'i5_12600h'], shelf: 1 },
  thin: { label: 'Thin client (used)', base: 2, price: 40, maxRam: 16, bays: { ssd: 1 }, nics: 1, cpus: ['j4125'], shelf: 1 },
  nas2: { label: '2-bay NAS', base: 4, price: 220, maxRam: 8, bays: { nvme: 1, hdd: 2 }, nics: 1, cpus: ['j4125'], shelf: 2 },
  nas6: { label: '6-bay NAS (10G)', base: 10, price: 650, maxRam: 64, bays: { nvme: 2, hdd: 6 }, nics: 2, cpus: ['r7_8845hs', 'n305'], shelf: 3 },
};
// fixed draw for everything else: [idle W, max W, price £, rack U, depth mm, shelf U]
const APPLIANCE = {
  internet: [0, 0, 0], modem: [6, 10, 0, 0, 0, 1], router: [8, 15, 150, 0, 0, 1], firewall: [18, 30, 450, 1, 300],
  switch: [18, 30, 280, 1, 250], poeswitch: [22, 40, 350, 1, 300], uswitch: [3, 6, 30, 0, 0, 1], ap: [0, 0, 130], patch: [0, 0, 45, 1, 100],
  switch10: [5, 9, 120, 1, 150], patch10: [0, 0, 30, 1, 60],
  switch48: [40, 70, 620, 1, 350], aggsw: [14, 26, 260, 1, 220], switch25: [4, 8, 65, 0, 0, 1], poe10: [8, 14, 170, 1, 180],
  ap7: [0, 0, 190], pikvm: [3, 5, 230, 0, 0, 1], pdu: [0, 0, 60, 1, 200], pdu10: [0, 0, 40, 1, 80],
  blank: [0, 0, 8, 1, 20], blank10: [0, 0, 6, 1, 15], cablemgmt: [0, 0, 15, 1, 60], fantray: [5, 7, 45, 1, 120], fan10: [2, 3, 30, 1, 60],
  mobile: [0, 0, 0], printer: [6, 40, 150], camera: [0, 0, 70], voip: [0, 0, 70], tv: [60, 120, 450], iot: [1, 2, 20],
  switch16: [12, 20, 280, 1, 230], switch8m: [4, 7, 45, 0, 0, 1], poe8: [6, 12, 90, 0, 0, 1], sfp10: [10, 18, 230, 1, 200], mesh: [6, 12, 110],
  apout: [0, 0, 170], wallport: [0, 0, 8], mediaconv: [2, 4, 40, 0, 0, 1],
  // Internet & backup (typical figures — a LEO dish draws far more than a fibre box)
  satdish: [50, 100, 300], cellwan: [4, 10, 180, 0, 0, 1], ont10g: [7, 12, 0, 0, 0, 1], router7: [10, 22, 320, 0, 0, 1], mgig8: [12, 28, 380, 0, 0, 1],
  domecam: [0, 0, 90], ptzcam: [0, 0, 250], doorbell: [0, 0, 120], nvr: [12, 25, 220, 0, 0, 1], alarm: [3, 5, 250],
  console: [3, 200, 450], streamer: [2, 6, 130], soundbar: [10, 60, 400], speaker: [2, 8, 90], hub: [2, 3, 70], thermostat: [1, 2, 200],
  plug: [0.5, 1, 15], evcharger: [3, 5, 800], solar: [10, 20, 1200], printer3d: [10, 350, 600],
};
export const UPS_MODELS = {
  ups600: { label: 'Line-interactive 600 VA', va: 600, w: 360, wh: 86, price: 80, base: 5 },
  ups1000: { label: 'Line-interactive 1000 VA', va: 1000, w: 600, wh: 130, price: 140, base: 7 },
  ups1500: { label: 'Line-interactive 1500 VA', va: 1500, w: 900, wh: 216, price: 200, base: 9 },
  ups1500r: { label: 'Smart UPS 1500 VA, 2U rack (pure sine)', va: 1500, w: 1000, wh: 430, price: 650, base: 15, u: 2, depth: 480 },
  upsdc: { label: 'Mini DC UPS for mini racks (12 V / 19 V)', va: 0, w: 60, wh: 58, price: 45, base: 1.5, shelf: 1, dims: [120, 30, 120] },
  ups1000r10: { label: 'Mini rack UPS 1U, 10-inch (pure sine)', va: 500, w: 300, wh: 90, price: 160, base: 4, u: 1, depth: 200, w10: true },
  ups3000r: { label: 'Smart UPS 3000 VA, 2U rack (pure sine)', va: 3000, w: 2700, wh: 860, price: 1400, base: 25, u: 2, depth: 660 },
};
// w = rack standard in inches (10" mini racks take 10" gear and shelves; 19" takes the usual rack gear)
export const RACKS = {
  t10_4: { label: '10-inch 4U mini rack (open frame)', u: 4, depth: 300, price: 70, w: 10, open: true },
  t10_8: { label: '10-inch 8U mini rack (open frame)', u: 8, depth: 300, price: 95, w: 10, open: true },
  t10_12: { label: '10-inch 12U mini rack (open frame)', u: 12, depth: 300, price: 130, w: 10, open: true },
  t10_6: { label: '10-inch 6U mini rack (open frame)', u: 6, depth: 300, price: 80, w: 10, open: true },
  t10_9c: { label: '10-inch 9U mini cabinet (glass door)', u: 9, depth: 300, price: 140, w: 10 },
  o15: { label: '15U open-frame rack (600 mm deep)', u: 15, depth: 600, price: 160, open: true },
  r6: { label: '6U wall cabinet (450 mm deep)', u: 6, depth: 450, price: 90 },
  r9: { label: '9U wall cabinet (450 mm deep)', u: 9, depth: 450, price: 120 },
  r12: { label: '12U wall cabinet (600 mm deep)', u: 12, depth: 600, price: 180 },
  r22: { label: '22U floor rack (800 mm deep)', u: 22, depth: 800, price: 380 },
  o27: { label: '27U open-frame rack (800 mm deep)', u: 27, depth: 800, price: 260, open: true },
  r42: { label: '42U floor rack (1000 mm deep)', u: 42, depth: 1000, price: 650 },
};
for (const r of Object.values(RACKS)) r.w ||= 19;
// physical size of each kind of device, mm [width, height, depth] (typical; 19" rack gear is 440 wide
// without ears, 10" gear 222). Used for rack fit and the 3D view.
export const DIMS = {
  minipc: [180, 36, 180], pi: [95, 32, 70], nas: [220, 170, 230], server: [200, 400, 450], rackserver: [440, 87, 700],
  pc: [210, 450, 450], laptop: [330, 20, 230], ups: [150, 230, 350], switch: [440, 44, 250], poeswitch: [440, 44, 300],
  uswitch: [160, 28, 100], firewall: [440, 44, 300], patch: [440, 44, 100], router: [230, 45, 150], modem: [150, 40, 120],
  switch10: [222, 44, 150], patch10: [222, 44, 60],
  sff: [290, 95, 300], miniws: [196, 48, 189], x86sbc: [140, 40, 110], fwbox: [126, 40, 126], amdmini: [130, 50, 130], rack1u: [440, 43, 700],
  storage4u: [440, 176, 650], aitower: [230, 470, 450], pi4: [88, 30, 60], switch48: [440, 44, 350], aggsw: [440, 44, 220],
  switch25: [200, 28, 100], poe10: [222, 44, 180], ap7: [200, 35, 200], pikvm: [110, 30, 80], pdu: [440, 44, 200], pdu10: [222, 44, 80],
  blank: [440, 44, 20], blank10: [222, 44, 15], cablemgmt: [440, 44, 60], fantray: [440, 44, 120], fan10: [222, 44, 60], ap: [160, 30, 160], camera: [80, 80, 140], voip: [200, 90, 180],
  printer: [400, 250, 380], tv: [960, 560, 60], mobile: [75, 160, 8], iot: [60, 60, 30], internet: [0, 0, 0],
  switch16: [440, 44, 230], switch8m: [200, 28, 120], poe8: [250, 30, 150], sfp10: [440, 44, 200], mesh: [110, 180, 110], apout: [180, 60, 180],
  satdish: [594, 40, 383], cellwan: [190, 40, 130], ont10g: [160, 40, 120], router7: [260, 50, 180], mgig8: [280, 44, 200],
  wallport: [86, 86, 30], mediaconv: [95, 26, 70], nuc: [117, 54, 112], thin: [130, 35, 130], nas2: [108, 166, 232], nas6: [281, 166, 233],
  domecam: [110, 85, 110], ptzcam: [160, 250, 160], doorbell: [45, 135, 25], nvr: [260, 45, 220], alarm: [250, 300, 80],
  console: [390, 100, 260], streamer: [100, 30, 100], soundbar: [900, 70, 100], speaker: [100, 150, 100], hub: [90, 30, 90], thermostat: [85, 85, 25],
  plug: [55, 55, 70], evcharger: [250, 400, 120], solar: [450, 550, 200], printer3d: [400, 450, 400],
};
export const devDims = (d) => {
  if (d.type === 'ups') { const m = UPS_MODELS[d.model || 'ups1500']; return m.dims || (m.u ? [m.w10 ? 222 : 440, m.u * 43.6, m.depth] : DIMS.ups); }
  return DIMS[d.type] || [150, 50, 150];
};

// new device types for the network library (merged into NET_TYPES so the whole network designer knows them)
export const LAB_TYPES = {
  switch10: { label: '10-inch 8-port 2.5G switch', cat: 'Homelab network', color: '#2e7d6e', glyph: 'switch', ports: 8, speed: 2500, sfp: 1, sfpSpeed: 10000, managed: true },
  patch10: { label: '10-inch patch panel (12)', cat: 'Homelab network', color: '#6b7787', glyph: 'patch', ports: 12, speed: 10000, passive: true, noIp: true },
  poe10: { label: '10-inch 8-port PoE+ switch', cat: 'Homelab network', color: '#1c7f55', glyph: 'switch', ports: 8, speed: 1000, sfp: 2, sfpSpeed: 10000, managed: true, poe: { budget: 120, perPort: 30, std: 'at' } },
  switch48: { label: '48-port PoE+ switch (1U)', cat: 'Homelab network', color: '#1c7f55', glyph: 'switch', ports: 48, speed: 1000, sfp: 4, sfpSpeed: 10000, managed: true, poe: { budget: 370, perPort: 30, std: 'at' } },
  aggsw: { label: '10G aggregation switch (4×10G + 8×SFP+)', cat: 'Homelab network', color: '#25615a', glyph: 'switch', ports: 4, speed: 10000, sfp: 8, sfpSpeed: 10000, managed: true },
  switch25: { label: '2.5G desktop switch (8-port)', cat: 'Homelab network', color: '#5f8f7a', glyph: 'switch', ports: 8, speed: 2500, noIp: true },
  ap7: { label: 'Wi-Fi 7 access point', cat: 'Homelab network', color: '#7f6df2', glyph: 'ap', ports: 1, speed: 2500, ap: 'Wi-Fi 7', wifiMbps: 1500, pd: { w: 22, std: 'at' }, maxClients: 60 },
  pikvm: { label: 'KVM over IP (remote console)', cat: 'Homelab network', color: '#3c6e9e', glyph: 'kvm', ports: 1, speed: 1000, static: true },
  minipc: { label: 'Mini PC (homelab)', cat: 'Homelab servers', color: '#475569', glyph: 'minipc', ports: 2, speed: 2500, static: true },
  rackserver: { label: 'Rack server (2U)', cat: 'Homelab servers', color: '#334155', glyph: 'server', ports: 4, speed: 1000, sfp: 2, sfpSpeed: 10000, static: true },
  pi: { label: 'Raspberry Pi 5', cat: 'Homelab servers', color: '#b3264b', glyph: 'pi', ports: 1, speed: 1000, wlan: true, static: true },
  sff: { label: 'SFF office PC (used)', cat: 'Homelab servers', color: '#4b5563', glyph: 'pc', ports: 1, speed: 1000, static: true },
  amdmini: { label: 'Mini PC (Ryzen, 2.5G)', cat: 'Homelab servers', color: '#475569', glyph: 'minipc', ports: 2, speed: 2500, static: true },
  miniws: { label: 'Mini workstation (2×10G SFP+)', cat: 'Homelab servers', color: '#3f4b5b', glyph: 'minipc', ports: 2, speed: 2500, sfp: 2, sfpSpeed: 10000, static: true },
  x86sbc: { label: 'x86 board server (N100)', cat: 'Homelab servers', color: '#5b6b7d', glyph: 'pi', ports: 2, speed: 2500, static: true },
  fwbox: { label: 'Firewall mini PC (4×2.5G)', cat: 'Homelab servers', color: '#8b3a3a', glyph: 'firewall', ports: 4, speed: 2500, static: true },
  pi4: { label: 'Raspberry Pi 4', cat: 'Homelab servers', color: '#b3264b', glyph: 'pi', ports: 1, speed: 1000, wlan: true, static: true },
  rack1u: { label: 'Rack server (1U, used)', cat: 'Homelab servers', color: '#334155', glyph: 'server', ports: 4, speed: 1000, static: true },
  storage4u: { label: 'Storage server (4U, 24 bays)', cat: 'Homelab servers', color: '#2f3a48', glyph: 'nas', ports: 2, speed: 10000, sfp: 2, sfpSpeed: 10000, static: true },
  aitower: { label: 'GPU AI workstation (RTX 16 GB)', cat: 'Homelab servers', color: '#4a3f66', glyph: 'pc', ports: 1, speed: 2500, static: true },
  pdu: { label: 'Rack PDU (1U, 8-way)', cat: 'Rack & power', color: '#6b5b2e', glyph: 'pdu', ports: 0, noIp: true, passive: true },
  pdu10: { label: '10-inch PDU (6-way)', cat: 'Rack & power', color: '#6b5b2e', glyph: 'pdu', ports: 0, noIp: true, passive: true },
  fantray: { label: 'Rack fan tray (1U, 2 × 120 mm)', cat: 'Rack & power', color: '#45505c', glyph: 'fan', ports: 0, noIp: true, fan: true },
  fan10: { label: '10-inch fan panel (2 × 80 mm)', cat: 'Rack & power', color: '#45505c', glyph: 'fan', ports: 0, noIp: true, fan: true },
  blank: { label: 'Vented blank panel (1U)', cat: 'Rack & power', color: '#555d66', glyph: 'blank', ports: 0, noIp: true, passive: true },
  blank10: { label: '10-inch blank panel (1U)', cat: 'Rack & power', color: '#555d66', glyph: 'blank', ports: 0, noIp: true, passive: true },
  cablemgmt: { label: 'Cable manager (1U brush)', cat: 'Rack & power', color: '#555d66', glyph: 'blank', ports: 0, noIp: true, passive: true },
  ups: { label: 'UPS (battery backup)', cat: 'Rack & power', color: '#6b5b2e', glyph: 'ups', ports: 0, noIp: true, passive: true },
  // more network kit
  switch16: { label: '16-port 2.5G managed switch (1U)', cat: 'Homelab network', color: '#2e7d6e', glyph: 'switch', ports: 16, speed: 2500, sfp: 2, sfpSpeed: 10000, managed: true },
  switch8m: { label: '8-port managed desktop switch', cat: 'Homelab network', color: '#2e9d6e', glyph: 'switch', ports: 8, speed: 1000, managed: true },
  poe8: { label: '8-port PoE+ desktop switch', cat: 'Homelab network', color: '#1c7f55', glyph: 'switch', ports: 8, speed: 1000, noIp: true, poe: { budget: 120, perPort: 30, std: 'at' } },
  sfp10: { label: '10G SFP+ switch (8 × SFP+, 1U)', cat: 'Homelab network', color: '#25615a', glyph: 'switch', ports: 0, speed: 10000, sfp: 8, sfpSpeed: 10000, managed: true },
  mesh: { label: 'Mesh Wi-Fi node', cat: 'Homelab network', color: '#7f6df2', glyph: 'ap', ports: 2, speed: 1000, ap: 'Wi-Fi 6 mesh', wifiMbps: 900, maxClients: 40 },
  apout: { label: 'Outdoor access point (PoE)', cat: 'Homelab network', color: '#6a5bd6', glyph: 'ap', ports: 1, speed: 1000, ap: 'Wi-Fi 6 outdoor', wifiMbps: 600, pd: { w: 13, std: 'at' }, maxClients: 30 },
  wallport: { label: 'Wall data point (2 × RJ45)', cat: 'Homelab network', color: '#8a96a3', glyph: 'patch', ports: 2, speed: 10000, passive: true, noIp: true },
  mediaconv: { label: 'Fibre media converter (SFP → RJ45)', cat: 'Homelab network', color: '#4c7de8', glyph: 'modem', ports: 1, speed: 1000, sfp: 1, sfpSpeed: 1000, noIp: true },
  // Internet lines and future-proof kit. `wanMs` = latency the line adds; `cgnat` = shares a public IPv4
  // address with other customers, so port forwards cannot be reached from outside; `backup` = a
  // second line by default; `failover` = a router that moves to the next line when one fails.
  satdish: { label: 'Satellite dish — LEO (Starlink-type)', cat: 'Internet & backup', color: '#3f6fb5', glyph: 'satellite', ports: 1, speed: 1000, noIp: true, wan: true, physical: true, isp: 200, wanMs: 20, cgnat: true, sat: true },
  cellwan: { label: '4G / 5G router — backup line', cat: 'Internet & backup', color: '#4c7de8', glyph: 'antenna', ports: 1, speed: 1000, noIp: true, wan: true, physical: true, isp: 100, wanMs: 22, cgnat: true, backup: true },
  ont10g: { label: 'XGS-PON ONT (10G fibre)', cat: 'Internet & backup', color: '#4c7de8', glyph: 'modem', ports: 1, speed: 10000, sfp: 1, sfpSpeed: 10000, noIp: true, sfpName: 'PON', ont: true },
  router7: { label: 'Dual-WAN router (Wi-Fi 7, 10G, failover)', cat: 'Internet & backup', color: '#2f80ed', glyph: 'router', ports: 5, speed: 2500, sfp: 1, sfpSpeed: 10000, l3: true, ap: 'Wi-Fi 7', wifiMbps: 1500, ip: '192.168.1.1', wanPort: 5, nat: true, failover: true },
  mgig8: { label: '8-port 10G multi-gig switch', cat: 'Homelab network', color: '#25615a', glyph: 'switch', ports: 8, speed: 10000, managed: true },
  // more machines
  nuc: { label: 'Mini PC (Core i9, 2 × 2.5G)', cat: 'Homelab servers', color: '#475569', glyph: 'minipc', ports: 2, speed: 2500, static: true },
  thin: { label: 'Thin client (used, J4125)', cat: 'Homelab servers', color: '#4b5563', glyph: 'minipc', ports: 1, speed: 1000, static: true },
  nas2: { label: '2-bay NAS', cat: 'Homelab servers', color: '#3d4b5e', glyph: 'nas', ports: 1, speed: 1000, static: true },
  nas6: { label: '6-bay NAS (Ryzen, 10G)', cat: 'Homelab servers', color: '#2f3a48', glyph: 'nas', ports: 2, speed: 10000, static: true },
  // security
  domecam: { label: 'Dome camera (PoE)', cat: 'Security & cameras', color: '#8a6d3b', glyph: 'camera', ports: 1, speed: 100, pd: { w: 5, std: 'af' }, static: true },
  ptzcam: { label: 'PTZ camera (PoE+)', cat: 'Security & cameras', color: '#8a6d3b', glyph: 'camera', ports: 1, speed: 100, pd: { w: 20, std: 'at' }, static: true },
  doorbell: { label: 'Video doorbell (PoE)', cat: 'Security & cameras', color: '#8a6d3b', glyph: 'doorbell', ports: 1, speed: 100, pd: { w: 6, std: 'af' }, static: true },
  nvr: { label: 'NVR (8-channel, PoE)', cat: 'Security & cameras', color: '#5a4a2e', glyph: 'nas', ports: 9, speed: 1000, static: true, poe: { budget: 80, perPort: 30, std: 'at' } },
  alarm: { label: 'Alarm panel (networked)', cat: 'Security & cameras', color: '#8a3b3b', glyph: 'iot', ports: 1, speed: 100, static: true },
  // smart home & AV
  console: { label: 'Games console', cat: 'Smart home & AV', color: '#3a4250', glyph: 'gamepad', ports: 1, speed: 1000, wlan: true, client: true },
  streamer: { label: 'Streaming box', cat: 'Smart home & AV', color: '#56657a', glyph: 'tv', ports: 1, speed: 100, wlan: true, client: true },
  soundbar: { label: 'Soundbar', cat: 'Smart home & AV', color: '#56657a', glyph: 'speaker', ports: 1, speed: 100, wlan: true, client: true },
  speaker: { label: 'Smart speaker', cat: 'Smart home & AV', color: '#56657a', glyph: 'speaker', ports: 0, wlan: true, client: true },
  hub: { label: 'Smart home hub (Zigbee / Thread)', cat: 'Smart home & AV', color: '#3f7f8f', glyph: 'iot', ports: 1, speed: 100, static: true },
  thermostat: { label: 'Smart thermostat', cat: 'Smart home & AV', color: '#56657a', glyph: 'thermo', ports: 0, wlan: true, client: true },
  plug: { label: 'Smart plug', cat: 'Smart home & AV', color: '#56657a', glyph: 'plug', ports: 0, wlan: true, client: true },
  evcharger: { label: 'EV charger (networked)', cat: 'Smart home & AV', color: '#2f7a4f', glyph: 'car', ports: 1, speed: 100, wlan: true, static: true },
  solar: { label: 'Solar / battery inverter', cat: 'Smart home & AV', color: '#b07a1a', glyph: 'sun', ports: 1, speed: 100, wlan: true, static: true },
  printer3d: { label: '3D printer', cat: 'Smart home & AV', color: '#8a6d3b', glyph: 'printer', ports: 1, speed: 100, wlan: true, static: true },
};
Object.assign(NET_TYPES, LAB_TYPES);
Object.assign(G, {
  minipc: 'M3 9h18v7H3z M6 12.5h.01 M16 12.5h2',
  pi: 'M4 6h16v12H4z M8 10h4v4H8z M15 9h3 M15 12h3 M15 15h3',
  ups: 'M7 3h10v18H7z M10 7h4 M12 11l-2 4h4l-2 4',
  pdu: 'M2 9h20v6H2z M6 12h.01 M10 12h.01 M14 12h.01 M18 12h.01',
  fan: 'M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0 M12 12l3-6 M12 12l-6 1 M12 12l3 5',
  blank: 'M2 9h20v6H2z M5 12h14',
  kvm: 'M3 5h18v11H3z M8 20h8 M12 16v4 M7 9l3 2-3 2',
  gamepad: 'M6 8h12a4 4 0 014 4v1a3 3 0 01-5.5 1.6L15 13H9l-1.5 1.6A3 3 0 012 13v-1a4 4 0 014-4z M7 10.5v3 M5.5 12h3 M16 11h.01 M18 13h.01',
  speaker: 'M7 3h10v18H7z M12 14m-3 0a3 3 0 106 0a3 3 0 10-6 0 M12 7h.01',
  doorbell: 'M8 3h8v18H8z M12 8m-2 0a2 2 0 104 0a2 2 0 10-4 0 M12 16m-1.5 0a1.5 1.5 0 103 0a1.5 1.5 0 10-3 0',
  thermo: 'M12 12m-8 0a8 8 0 1016 0a8 8 0 10-16 0 M12 8v4l3 2',
  plug: 'M7 4h10v10a5 5 0 01-10 0z M10 8v2 M14 8v2 M12 19v2',
  car: 'M5 16h14l-1.5-5h-11z M7 11l2-4h6l2 4 M7 19v-3 M17 19v-3',
  sun: 'M12 12m-4 0a4 4 0 108 0a4 4 0 10-8 0 M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M5 19l2-2 M17 7l2-2',
});

export const isComputer = (d) => !!CHASSIS[d.type];

// ================================================================ operating systems
// roles: vm = runs KVM/Hyper-V VMs, lxc = system containers, docker = can run containers,
// apt = Debian package manager, nas = shares/pools, router = routing/firewall, ha = Home Assistant add-ons
export const OSES = {
  proxmox: { label: 'Proxmox VE 8', fam: 'linux', arch: ['x86_64'], ram: 2, disk: 32, ramUse: 1.5, roles: ['vm', 'lxc', 'zfs', 'apt'], services: [[8006, 'Proxmox web UI'], [22, 'SSH']], user: 'root', host: 'pve', kernel: '6.8.12-4-pve', price: 0, note: 'Hypervisor: KVM virtual machines + LXC containers, ZFS. Free (subscription optional).' },
  truenas: { label: 'TrueNAS SCALE 24.10', fam: 'linux', arch: ['x86_64'], ram: 8, disk: 16, ramUse: 2, roles: ['nas', 'zfs', 'docker', 'vm'], services: [[443, 'TrueNAS web UI'], [80, 'TrueNAS web UI'], [445, 'SMB shares'], [2049, 'NFS'], [22, 'SSH']], user: 'admin', host: 'truenas', kernel: '6.6.44-production+truenas', price: 0, bootDisk: true, note: 'ZFS NAS with apps (Docker) and VMs. Wants its own boot disk and ECC RAM ideally. Free.' },
  unraid: { label: 'Unraid 7', fam: 'linux', arch: ['x86_64'], ram: 4, disk: 0, ramUse: 1, roles: ['nas', 'docker', 'vm'], services: [[80, 'Unraid web UI'], [445, 'SMB shares'], [22, 'SSH']], user: 'root', host: 'tower', kernel: '6.6.68-Unraid', price: 49, usbBoot: true, note: 'NAS that mixes disk sizes, Docker + VMs. Boots from a USB stick; paid licence (Starter £49).' },
  omv: { label: 'OpenMediaVault 7', fam: 'linux', arch: ['x86_64', 'arm64'], ram: 1, disk: 8, ramUse: 0.4, roles: ['nas', 'docker', 'apt'], services: [[80, 'OMV web UI'], [445, 'SMB shares'], [22, 'SSH']], user: 'root', host: 'openmediavault', kernel: '6.1.0-28-amd64', price: 0, note: 'Light Debian-based NAS; Docker via the compose plugin. Free.' },
  ubuntu: { label: 'Ubuntu Server 24.04 LTS', fam: 'linux', arch: ['x86_64', 'arm64'], ram: 1, disk: 5, ramUse: 0.35, roles: ['apt', 'docker'], services: [[22, 'SSH']], user: 'ubuntu', host: 'ubuntu', kernel: '6.8.0-49-generic', price: 0, dockerPkg: true, note: 'General-purpose Linux server. Free.' },
  debian: { label: 'Debian 12', fam: 'linux', arch: ['x86_64', 'arm64'], ram: 0.5, disk: 4, ramUse: 0.2, roles: ['apt', 'docker'], services: [[22, 'SSH']], user: 'root', host: 'debian', kernel: '6.1.0-28-amd64', price: 0, dockerPkg: true, note: 'Minimal, stable Linux. Free.' },
  rpios: { label: 'Raspberry Pi OS Lite (64-bit)', fam: 'linux', arch: ['arm64'], ram: 0.5, disk: 4, ramUse: 0.15, roles: ['apt', 'docker'], services: [[22, 'SSH']], user: 'pi', host: 'raspberrypi', kernel: '6.6.62+rpt-rpi-2712', price: 0, dockerPkg: true, note: 'Debian for the Raspberry Pi. Free.' },
  haos: { label: 'Home Assistant OS 14', fam: 'haos', arch: ['x86_64', 'arm64'], ram: 2, disk: 32, ramUse: 0.8, roles: ['ha'], services: [[8123, 'Home Assistant']], user: 'root', host: 'homeassistant', kernel: '6.6.66-haos', price: 0, apps: ['homeassistant'], note: 'Appliance OS for Home Assistant with add-ons. Free.' },
  pfsense: { label: 'pfSense CE 2.7', fam: 'bsd', arch: ['x86_64'], ram: 1, disk: 8, ramUse: 0.4, nics: 2, roles: ['router'], services: [[443, 'pfSense web UI'], [53, 'DNS resolver'], [22, 'SSH']], user: 'admin', host: 'pfsense', kernel: 'FreeBSD 14.0-CURRENT', price: 0, note: 'Firewall/router: needs two network ports (WAN + LAN). Free.' },
  opnsense: { label: 'OPNsense 24.7', fam: 'bsd', arch: ['x86_64'], ram: 2, disk: 16, ramUse: 0.6, nics: 2, roles: ['router'], services: [[443, 'OPNsense web UI'], [53, 'Unbound DNS'], [22, 'SSH']], user: 'root', host: 'OPNsense', kernel: 'FreeBSD 14.1-RELEASE-p5', price: 0, note: 'Firewall/router: needs two network ports (WAN + LAN). Free.' },
  win11: { label: 'Windows 11 Pro', fam: 'windows', arch: ['x86_64'], ram: 4, disk: 64, ramUse: 3, roles: ['vm', 'docker'], services: [[3389, 'Remote Desktop'], [445, 'File sharing']], user: 'User', host: 'DESKTOP', kernel: '10.0.26100', price: 220, tpm: true, note: 'Desktop OS with Hyper-V and Docker Desktop. Licence ~£220.' },
  winserver: { label: 'Windows Server 2025 Standard', fam: 'windows', arch: ['x86_64'], ram: 2, disk: 32, ramUse: 2, roles: ['vm', 'docker', 'ad'], services: [[3389, 'Remote Desktop'], [445, 'File sharing'], [53, 'DNS (AD)'], [389, 'LDAP (AD)']], user: 'Administrator', host: 'WIN-SRV', kernel: '10.0.26100', price: 1000, note: 'Active Directory, Hyper-V, file server. Licence ~£1,000 (16 cores).' },
};
export const DEFAULT_OS = { pc: 'win11', laptop: 'win11', pi: 'rpios', pi4: 'rpios', fwbox: 'opnsense', aitower: 'ubuntu' };

// can this OS go on this machine? → { ok, errs[], warns[] }
export function osCheck(d, osKey) {
  const os = OSES[osKey], hw = hardware(d), cpu = CPUS[hw.cpu], ch = CHASSIS[d.type];
  const errs = [], warns = [];
  if (!os) return { ok: false, errs: ['unknown OS'], warns };
  if (!os.arch.includes(cpu.arch)) errs.push(`${os.label} does not run on ${cpu.arch === 'arm64' ? 'ARM (64-bit)' : cpu.arch} — this machine has ${cpu.label}`);
  if (hw.ram < os.ram) errs.push(`needs at least ${os.ram} GB RAM (this machine has ${hw.ram} GB)`);
  const disks = hw.disks || [];
  if (!disks.length && !os.usbBoot) errs.push('no disk to install onto');
  if (os.usbBoot && !disks.some((x) => x.type === 'usb')) warns.push(`${os.label} boots from a USB stick — add one under Disks (any 2–32 GB stick)`);
  const boot = disks.find((x) => x.type !== 'usb') || disks[0];
  if (boot && !os.usbBoot && boot.gb < os.disk) errs.push(`needs a ${os.disk} GB boot disk (largest boot disk is ${boot.gb} GB)`);
  if (os.nics && (ch?.nics || 1) < os.nics) errs.push(`needs ${os.nics} network ports (WAN + LAN); this machine has ${ch?.nics || 1} — add a USB/PCIe NIC or use VLANs on a managed switch`);
  if (os.bootDisk && disks.filter((x) => x.type !== 'usb').length < 2) warns.push('TrueNAS takes the whole boot disk — add separate data disks for a pool');
  if (os.roles.includes('vm') && !cpu.vt) errs.push('CPU has no hardware virtualisation (VT-x / AMD-V)');
  if (osKey === 'truenas' && !cpu.ecc) warns.push('ZFS works without ECC RAM, but ECC is recommended for a NAS');
  if (os.tpm && d.type === 'rackserver') warns.push('Windows 11 needs TPM 2.0 + Secure Boot — older servers may lack a TPM module');
  return { ok: !errs.length, errs, warns };
}

// ================================================================ apps (images, needs, ports)
// cpu = typical cores busy, ram/disk GB, ports [port, proto, what]
export const APPS = {
  pihole: { label: 'Pi-hole', cat: 'Network', image: 'pihole/pihole', cpu: 0.05, ram: 0.15, disk: 1, ports: [[53, 'udp', 'DNS'], [80, 'tcp', 'admin']], dns: 'block', note: 'Network-wide ad blocking DNS' },
  adguard: { label: 'AdGuard Home', cat: 'Network', image: 'adguard/adguardhome', cpu: 0.05, ram: 0.15, disk: 1, ports: [[53, 'udp', 'DNS'], [3000, 'tcp', 'admin']], dns: 'block', note: 'Ad blocking DNS with DoH/DoT' },
  unbound: { label: 'Unbound', cat: 'Network', image: 'mvance/unbound', apt: 'unbound', cpu: 0.02, ram: 0.1, disk: 0.2, ports: [[5335, 'udp', 'DNS']], dns: 'resolve', note: 'Recursive DNS resolver' },
  wireguard: { label: 'WireGuard (wg-easy)', cat: 'Network', image: 'ghcr.io/wg-easy/wg-easy', apt: 'wireguard', cpu: 0.05, ram: 0.1, disk: 0.2, ports: [[51820, 'udp', 'VPN'], [51821, 'tcp', 'admin']], note: 'VPN into your home network' },
  tailscale: { label: 'Tailscale', cat: 'Network', image: 'tailscale/tailscale', apt: 'tailscale', cpu: 0.03, ram: 0.1, disk: 0.1, ports: [], note: 'Mesh VPN, no port forwarding needed' },
  npm: { label: 'Nginx Proxy Manager', cat: 'Network', image: 'jc21/nginx-proxy-manager', cpu: 0.05, ram: 0.25, disk: 1, ports: [[80, 'tcp', 'HTTP'], [443, 'tcp', 'HTTPS'], [81, 'tcp', 'admin']], note: 'Reverse proxy with Let\'s Encrypt certificates' },
  traefik: { label: 'Traefik', cat: 'Network', image: 'traefik', cpu: 0.05, ram: 0.1, disk: 0.2, ports: [[80, 'tcp', 'HTTP'], [443, 'tcp', 'HTTPS'], [8080, 'tcp', 'dashboard']], note: 'Reverse proxy driven by container labels' },
  homeassistant: { label: 'Home Assistant', cat: 'Home', image: 'ghcr.io/home-assistant/home-assistant', cpu: 0.2, ram: 1, disk: 10, ports: [[8123, 'tcp', 'web']], note: 'Home automation hub' },
  mosquitto: { label: 'Mosquitto MQTT', cat: 'Home', image: 'eclipse-mosquitto', apt: 'mosquitto', cpu: 0.02, ram: 0.05, disk: 0.1, ports: [[1883, 'tcp', 'MQTT']], note: 'MQTT broker for sensors' },
  zigbee2mqtt: { label: 'Zigbee2MQTT', cat: 'Home', image: 'koenkk/zigbee2mqtt', cpu: 0.05, ram: 0.2, disk: 0.5, ports: [[8080, 'tcp', 'web']], usb: 'Zigbee USB dongle', note: 'Zigbee devices without a vendor hub (needs a USB dongle)' },
  frigate: { label: 'Frigate NVR', cat: 'Home', image: 'ghcr.io/blakeblackshear/frigate', cpu: 1.5, ram: 2, disk: 500, ports: [[5000, 'tcp', 'web'], [8554, 'tcp', 'RTSP']], perCam: 0.5, note: 'Camera recorder with AI detection (Coral TPU or iGPU helps a lot)' },
  plex: { label: 'Plex Media Server', cat: 'Media', image: 'plexinc/pms-docker', cpu: 0.3, ram: 2, disk: 20, ports: [[32400, 'tcp', 'web']], transcode: true, note: 'Media server (hardware transcoding needs Plex Pass + iGPU)' },
  jellyfin: { label: 'Jellyfin', cat: 'Media', image: 'jellyfin/jellyfin', cpu: 0.3, ram: 1.5, disk: 10, ports: [[8096, 'tcp', 'web']], transcode: true, note: 'Free media server (iGPU transcoding)' },
  arr: { label: 'Sonarr + Radarr + Prowlarr', cat: 'Media', image: 'linuxserver/sonarr', cpu: 0.2, ram: 1, disk: 5, ports: [[8989, 'tcp', 'Sonarr'], [7878, 'tcp', 'Radarr'], [9696, 'tcp', 'Prowlarr']], note: 'Media library automation' },
  qbittorrent: { label: 'qBittorrent', cat: 'Media', image: 'linuxserver/qbittorrent', cpu: 0.2, ram: 0.5, disk: 2, ports: [[8085, 'tcp', 'web']], note: 'Download client' },
  nextcloud: { label: 'Nextcloud', cat: 'Files', image: 'nextcloud', cpu: 0.3, ram: 1, disk: 20, ports: [[8081, 'tcp', 'web']], note: 'Your own cloud drive, calendar, contacts' },
  immich: { label: 'Immich', cat: 'Files', image: 'ghcr.io/immich-app/immich-server', cpu: 0.4, ram: 4, disk: 50, ports: [[2283, 'tcp', 'web']], note: 'Google Photos replacement with face search (ML needs RAM)' },
  paperless: { label: 'Paperless-ngx', cat: 'Files', image: 'ghcr.io/paperless-ngx/paperless-ngx', cpu: 0.2, ram: 1, disk: 10, ports: [[8000, 'tcp', 'web']], note: 'Scan, OCR and search documents' },
  syncthing: { label: 'Syncthing', cat: 'Files', image: 'syncthing/syncthing', apt: 'syncthing', cpu: 0.05, ram: 0.15, disk: 1, ports: [[8384, 'tcp', 'web'], [22000, 'tcp', 'sync']], note: 'Peer-to-peer folder sync' },
  samba: { label: 'Samba file shares', cat: 'Files', image: 'dperson/samba', apt: 'samba', cpu: 0.05, ram: 0.1, disk: 0.1, ports: [[445, 'tcp', 'SMB']], note: 'Windows-compatible network shares' },
  vaultwarden: { label: 'Vaultwarden', cat: 'Security', image: 'vaultwarden/server', cpu: 0.02, ram: 0.1, disk: 1, ports: [[8222, 'tcp', 'web']], note: 'Bitwarden-compatible password manager' },
  authentik: { label: 'Authentik', cat: 'Security', image: 'ghcr.io/goauthentik/server', cpu: 0.2, ram: 2, disk: 5, ports: [[9000, 'tcp', 'web']], note: 'Single sign-on for your apps' },
  portainer: { label: 'Portainer', cat: 'Monitoring', image: 'portainer/portainer-ce', cpu: 0.02, ram: 0.1, disk: 0.5, ports: [[9443, 'tcp', 'web']], note: 'Docker management UI' },
  uptimekuma: { label: 'Uptime Kuma', cat: 'Monitoring', image: 'louislam/uptime-kuma', cpu: 0.05, ram: 0.15, disk: 1, ports: [[3001, 'tcp', 'web']], note: 'Uptime monitoring and alerts' },
  grafana: { label: 'Grafana', cat: 'Monitoring', image: 'grafana/grafana', apt: 'grafana', cpu: 0.05, ram: 0.25, disk: 1, ports: [[3000, 'tcp', 'web']], note: 'Dashboards' },
  prometheus: { label: 'Prometheus', cat: 'Monitoring', image: 'prom/prometheus', apt: 'prometheus', cpu: 0.1, ram: 0.5, disk: 20, ports: [[9090, 'tcp', 'web']], note: 'Metrics database' },
  homepage: { label: 'Homepage dashboard', cat: 'Monitoring', image: 'ghcr.io/gethomepage/homepage', cpu: 0.02, ram: 0.1, disk: 0.2, ports: [[3002, 'tcp', 'web']], note: 'Start page for all your services' },
  gitea: { label: 'Gitea', cat: 'Dev', image: 'gitea/gitea', cpu: 0.05, ram: 0.25, disk: 5, ports: [[3003, 'tcp', 'web'], [2222, 'tcp', 'SSH']], note: 'Self-hosted Git' },
  mariadb: { label: 'MariaDB', cat: 'Dev', image: 'mariadb', apt: 'mariadb-server', cpu: 0.1, ram: 0.5, disk: 5, ports: [[3306, 'tcp', 'SQL']], note: 'MySQL-compatible database' },
  postgres: { label: 'PostgreSQL', cat: 'Dev', image: 'postgres', apt: 'postgresql', cpu: 0.1, ram: 0.5, disk: 5, ports: [[5432, 'tcp', 'SQL']], note: 'Database' },
  nginx: { label: 'Nginx web server', cat: 'Dev', image: 'nginx', apt: 'nginx', cpu: 0.02, ram: 0.05, disk: 0.2, ports: [[80, 'tcp', 'HTTP']], note: 'Web server' },
  ollama: { label: 'Ollama (local AI models)', cat: 'AI', image: 'ollama/ollama', cpu: 2, ram: 8, disk: 40, ports: [[11434, 'tcp', 'API']], note: 'Runs large language models locally — a GPU with enough VRAM makes it many times faster' },
  openwebui: { label: 'Open WebUI', cat: 'AI', image: 'ghcr.io/open-webui/open-webui', cpu: 0.1, ram: 1, disk: 5, ports: [[3004, 'tcp', 'web']], note: 'Chat web page for Ollama models' },
  audiobookshelf: { label: 'Audiobookshelf', cat: 'Media', image: 'ghcr.io/advplyr/audiobookshelf', cpu: 0.05, ram: 0.3, disk: 5, ports: [[13378, 'tcp', 'web']], note: 'Audiobook and podcast server' },
  netbox: { label: 'NetBox', cat: 'Dev', image: 'netboxcommunity/netbox', cpu: 0.2, ram: 2, disk: 5, ports: [[8001, 'tcp', 'web']], note: 'Document your racks, IPs and cables' },
  minecraft: { label: 'Minecraft server', cat: 'Games', image: 'itzg/minecraft-server', cpu: 1.5, ram: 4, disk: 10, ports: [[25565, 'tcp', 'game']], note: 'Java edition server (single-thread heavy)' },
  unifi: { label: 'UniFi Network controller', cat: 'Network', image: 'linuxserver/unifi-network-application', cpu: 0.1, ram: 1, disk: 2, ports: [[8443, 'tcp', 'web'], [8080, 'tcp', 'inform']], note: 'Manages UniFi APs and switches' },
};
export const appByImage = (img) => Object.keys(APPS).find((k) => { const im = APPS[k].image; const base = String(img).replace(/:.*$/, ''); return im === base || im.split('/').pop() === base.split('/').pop(); });

// ================================================================ per-device hardware
export function defaultHw(type) {
  switch (type) {
    case 'minipc': return { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 500 }] };
    case 'server': return { cpu: 'xeon_e2388g', ram: 64, disks: [{ type: 'nvme', gb: 1000 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] };
    case 'rackserver': return { cpu: 'xeon_2680v4x2', ram: 128, disks: [{ type: 'ssd', gb: 480 }, { type: 'ssd', gb: 480 }, { type: 'hdd', gb: 4000 }, { type: 'hdd', gb: 4000 }, { type: 'hdd', gb: 4000 }, { type: 'hdd', gb: 4000 }] };
    case 'nas': return { cpu: 'j4125', ram: 4, disks: [{ type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] };
    case 'pc': return { cpu: 'i5_12500', ram: 16, disks: [{ type: 'nvme', gb: 1000 }] };
    case 'laptop': return { cpu: 'i5_1235u', ram: 16, disks: [{ type: 'nvme', gb: 512 }] };
    case 'pi': return { cpu: 'bcm2712', ram: 8, disks: [{ type: 'sd', gb: 64 }] };
    case 'pi4': return { cpu: 'bcm2711', ram: 4, disks: [{ type: 'sd', gb: 32 }] };
    case 'sff': return { cpu: 'i5_8500', ram: 16, disks: [{ type: 'nvme', gb: 256 }] };
    case 'miniws': return { cpu: 'i9_13900h', ram: 64, disks: [{ type: 'nvme', gb: 2000 }] };
    case 'x86sbc': return { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 256 }, { type: 'ssd', gb: 1000 }] };
    case 'fwbox': return { cpu: 'n100', ram: 8, disks: [{ type: 'nvme', gb: 128 }] };
    case 'amdmini': return { cpu: 'r7_8845hs', ram: 32, disks: [{ type: 'nvme', gb: 1000 }] };
    case 'rack1u': return { cpu: 'xeon_2640v4x2', ram: 128, disks: [{ type: 'ssd', gb: 480 }, { type: 'ssd', gb: 480 }, { type: 'ssd', gb: 960 }, { type: 'ssd', gb: 960 }] };
    case 'storage4u': return { cpu: 'i3_12100', ram: 32, disks: [{ type: 'nvme', gb: 500 }, ...Array.from({ length: 6 }, () => ({ type: 'hdd5', gb: 12000 }))] };
    case 'aitower': return { cpu: 'r7_7700', ram: 64, disks: [{ type: 'nvme', gb: 2000 }] };
    case 'nuc': return { cpu: 'i9_13900h', ram: 32, disks: [{ type: 'nvme', gb: 1000 }] };
    case 'thin': return { cpu: 'j4125', ram: 8, disks: [{ type: 'ssd', gb: 128 }] };
    case 'nas2': return { cpu: 'j4125', ram: 4, disks: [{ type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] };
    case 'nas6': return { cpu: 'r7_8845hs', ram: 32, disks: [{ type: 'nvme', gb: 1000 }, ...Array.from({ length: 6 }, () => ({ type: 'hdd', gb: 12000 }))] };
    default: return null;
  }
}
export function hardware(d) { if (!d.hw && isComputer(d)) d.hw = defaultHw(d.type); return d.hw; }
// the OS installed (devices placed before the homelab tools existed get the obvious default)
export function osOf(d) { if (d.os === undefined && DEFAULT_OS[d.type]) return DEFAULT_OS[d.type]; return d.os || null; }
export const isOn = (d) => d.on !== false;

let wid = 0;
export const newId = (p = 'w') => `${p}${Date.now().toString(36)}${(wid++).toString(36)}`;
export const apps = (d) => d.apps || (d.apps = []);
export const children = (d, parent) => apps(d).filter((w) => (w.parent || null) === (parent || null));
export const wlLabel = (w) => (w.kind === 'vm' ? 'VM' : w.kind === 'lxc' ? 'LXC' : w.kind === 'docker' ? 'Docker' : w.kind === 'addon' ? 'Add-on' : 'Service');

// the OS a workload's apps run on: a VM/LXC has its own; otherwise the host's
export function envOs(d, parentId) { if (!parentId) return osOf(d); const p = apps(d).find((w) => w.id === parentId); return p?.os || null; }
export function envPkgs(d, parentId) { if (!parentId) return (d.pkgs ||= []); const p = apps(d).find((w) => w.id === parentId); return p ? (p.pkgs ||= []) : []; }

// can a workload of this kind go here? → error string or ''
export function canHost(d, kind, parentId) {
  const host = osOf(d); if (!host) return 'install an operating system first';
  const osKey = envOs(d, parentId), os = OSES[osKey];
  if (!os) return 'no operating system in that VM';
  if (kind === 'vm') { if (parentId) return 'nested virtualisation is not simulated — create VMs on the host'; if (!os.roles.includes('vm')) return `${os.label} cannot run virtual machines`; if (!CPUS[hardware(d).cpu].vt) return 'the CPU has no VT-x / AMD-V'; return ''; }
  if (kind === 'lxc') { if (parentId) return 'create containers on the host'; return os.roles.includes('lxc') ? '' : `${os.label} has no LXC containers (that is a Proxmox feature)`; }
  if (kind === 'addon') return os.roles.includes('ha') ? '' : 'add-ons only exist on Home Assistant OS';
  if (kind === 'docker') { if (os.roles.includes('ha')) return 'Home Assistant OS runs add-ons, not your own Docker containers'; if (osKey === 'proxmox') return 'Proxmox discourages Docker on the host — run it in an LXC or VM'; return os.roles.includes('docker') ? '' : `${os.label} cannot run Docker`; }
  if (kind === 'native') return os.roles.includes('apt') ? '' : `${os.label} has no package manager for that`;
  return '';
}

// create a workload (returns it, or throws with a reason)
export function addWorkload(d, spec0) {
  const kind = spec0.kind, err = canHost(d, kind, spec0.parent);
  if (err) throw new Error(err);
  const a = spec0.app ? APPS[spec0.app] : null;
  const w = { id: newId(), kind, name: spec0.name || (a ? spec0.app : kind === 'vm' ? 'vm' : 'ct'), running: spec0.running !== false };
  if (spec0.parent) w.parent = spec0.parent;
  if (kind === 'vm' || kind === 'lxc') {
    w.os = spec0.os || 'ubuntu'; w.cpu = spec0.cpu || 2; w.ram = spec0.ram || (kind === 'vm' ? 4 : 2); w.disk = spec0.disk || (kind === 'vm' ? 32 : 8);
    if (spec0.ip) w.ip = spec0.ip;
    w.vmid = spec0.vmid || nextVmid(d);
  } else {
    w.app = spec0.app; w.cpu = a.cpu; w.ram = a.ram; w.disk = a.disk;
    if (spec0.port) w.port = spec0.port;
    if (kind === 'docker') { const pk = envPkgs(d, spec0.parent), os = OSES[envOs(d, spec0.parent)]; if (os?.dockerPkg && !pk.includes('docker')) pk.push('docker'); }
  }
  apps(d).push(w);
  return w;
}
export function nextVmid(d) { const used = new Set(apps(d).map((w) => w.vmid).filter(Boolean)); let n = 100; while (used.has(n)) n++; return n; }
export function removeWorkload(d, id) { d.apps = apps(d).filter((w) => w.id !== id && w.parent !== id); }

// published host port(s) of an app workload
// the port a "Host port" override moves: the app's first web port (Pi-hole's admin page, not its DNS)
export const webIdx = (a) => { const i = (a?.ports || []).findIndex(([, pr, what]) => pr === 'tcp' && /web|admin|HTTP|dashboard/.test(what)); return i < 0 ? 0 : i; };
export const appPorts = (w) => { const a = APPS[w.app]; if (!a) return []; const k = webIdx(a); return a.ports.map(([p, proto, what], i) => [i === k && w.port ? +w.port : p, proto, what]); };

// ================================================================ storage
const sum = (a) => a.reduce((s, x) => s + x, 0);
export function storage(d) {
  const hw = hardware(d); if (!hw) return null;
  const disks = (hw.disks || []).filter((x) => x.type !== 'usb');
  const osKey = osOf(d), os = OSES[osKey];
  const boot = disks[0], data = disks.slice(1);
  const layout = d.pool || (data.length >= 2 ? 'mirror' : 'single');
  let usable = 0, redundancy = 0, err = '';
  if (data.length) {
    const min = Math.min(...data.map((x) => x.gb)), n = data.length;
    if (layout === 'single') usable = sum(data.map((x) => x.gb));
    else if (layout === 'mirror') { if (n < 2) err = 'a mirror needs 2 disks'; usable = n >= 2 ? Math.floor(n / 2) * min : min; redundancy = 1; }
    else if (layout === 'raidz1') { if (n < 3) err = 'RAID-Z1 needs at least 3 disks'; usable = Math.max(1, n - 1) * min; redundancy = 1; }
    else if (layout === 'raidz2') { if (n < 4) err = 'RAID-Z2 needs at least 4 disks'; usable = Math.max(1, n - 2) * min; redundancy = 2; }
    else if (layout === 'unraid') { const big = Math.max(...data.map((x) => x.gb)); usable = sum(data.map((x) => x.gb)) - big; redundancy = 1; if (n < 2) err = 'Unraid parity needs 2+ disks'; }
  }
  const bootFree = boot ? boot.gb - (os?.disk || 0) : 0;
  // where VM/app disks live: on the pool when there is one, else the boot disk
  const total = (data.length ? usable : 0) + Math.max(0, bootFree);
  return { boot, data, layout, usable, redundancy, err, bootFree, total };
}

// ================================================================ resources
// RAM / CPU / disk use of a machine and of each VM/LXC
export function resources(d) {
  const hw = hardware(d); if (!hw) return null;
  const cpu = CPUS[hw.cpu], osKey = osOf(d), os = OSES[osKey];
  const top = children(d, null), on = isOn(d) && !!os;
  const use = { used: os ? os.ramUse : 0, alloc: os ? os.ramUse : 0, cpu: on ? 0.1 : 0, vcpu: 0, disk: 0, issues: [] };
  const inner = new Map();
  for (const w of apps(d)) {
    if (!w.parent) continue;
    const p = inner.get(w.parent) || { ram: OSES[apps(d).find((x) => x.id === w.parent)?.os]?.ramUse || 0.3, cpu: 0, disk: 0 };
    if (w.running !== false) { p.ram += +w.ram || 0; p.cpu += (+w.cpu || 0) * camLoad(d, w); }
    p.disk += +w.disk || 0;
    inner.set(w.parent, p);
  }
  for (const w of top) {
    const run = w.running !== false && on;
    use.disk += +w.disk || 0;
    if (w.kind === 'vm' || w.kind === 'lxc') {
      const i = inner.get(w.id) || { ram: OSES[w.os]?.ramUse || 0.3, cpu: 0.05, disk: 0 };
      if (run) { use.alloc += w.kind === 'vm' ? +w.ram : Math.min(+w.ram, i.ram); use.used += w.kind === 'vm' ? +w.ram : Math.min(+w.ram, i.ram); use.cpu += Math.min(+w.cpu, i.cpu + 0.05); use.vcpu += +w.cpu; }
      if (i.ram > +w.ram + 1e-9) use.issues.push({ level: 'err', msg: `${w.name}: its apps need ${fmtGB(i.ram)} RAM but it only has ${fmtGB(+w.ram)} — they will be killed (out of memory)` });
      else if (i.ram > +w.ram * 0.9) use.issues.push({ level: 'warn', msg: `${w.name}: ${fmtGB(i.ram)} of ${fmtGB(+w.ram)} RAM in use` });
      if (i.disk > +w.disk) use.issues.push({ level: 'err', msg: `${w.name}: its apps need ${i.disk} GB disk but it has ${w.disk} GB` });
      if (i.cpu > +w.cpu) use.issues.push({ level: 'warn', msg: `${w.name}: its apps need about ${i.cpu.toFixed(1)} cores but it has ${w.cpu} vCPU — it will be slow` });
    } else if (run) { use.used += +w.ram || 0; use.alloc += +w.ram || 0; use.cpu += (+w.cpu || 0) * camLoad(d, w); }
  }
  const st = storage(d);
  use.util = Math.min(1, use.cpu / cpu.threads);
  return { hw, chip: cpu, os, osKey, ram: hw.ram, threads: cpu.threads, store: st, ...use, inner };
}
// Frigate load scales with the number of cameras on the network (set by labIssues via d._cams)
function camLoad(d, w) { return w.app === 'frigate' ? Math.max(1, (d._cams || 1) * 0.5 / 1.5 + 0.5) : 1; }
export const fmtGB = (g) => (g >= 1 ? `${+g.toFixed(1)} GB` : `${Math.round(g * 1024)} MB`);
export const fmtTB = (g) => (g >= 1000 ? `${+(g / 1000).toFixed(1)} TB` : `${Math.round(g)} GB`);

// ================================================================ power
export function power(d) {
  if (d.type === 'ups') { const m = UPS_MODELS[d.model || 'ups1500']; return { idle: m.base, typ: m.base, max: m.base }; }
  if (!isOn(d)) return { idle: 0, typ: 0, max: 0 };
  const t = spec(d);
  if (t.pd && d.powered !== 'adapter') return { idle: t.pd.w * 0.6, typ: t.pd.w * 0.8, max: t.pd.w, poe: true };
  if (!isComputer(d)) { const a = APPLIANCE[d.type] || [5, 10]; return { idle: a[0], typ: (a[0] + a[1]) / 2 * 0.8 + a[0] * 0.2, max: a[1] }; }
  const r = resources(d), ch = CHASSIS[d.type], cpu = r.chip, disks = r.hw.disks || [];
  const ram = r.hw.ram * 0.08, dIdle = sum(disks.map((x) => DISKS[x.type]?.idle || 0)), dAct = sum(disks.map((x) => DISKS[x.type]?.act || 0));
  const gpu = ch.gpu || { idle: 0, max: 0 };
  const idle = ch.base + cpu.idle + ram + dIdle + gpu.idle;
  const max = ch.base + cpu.max + ram + dAct + gpu.max;
  const typ = idle + (cpu.max - cpu.idle + (gpu.max - gpu.idle) * 0.6) * r.util * 0.7 + (dAct - dIdle) * 0.2;
  return { idle, typ, max };
}
// devices fed by each UPS, including PoE devices behind a switch on that UPS
export function upsLoad(net, ups) {
  const fed = net.devices.filter((d) => d.ups === ups.id);
  const ids = new Set(fed.map((d) => d.id));
  for (const l of net.links) {
    for (const [a, b] of [[l.a, l.b], [l.b, l.a]]) {
      const s = net.devices.find((x) => x.id === a), pd = net.devices.find((x) => x.id === b);
      if (s && pd && ids.has(s.id) && spec(s).poe && spec(pd).pd && pd.powered !== 'adapter' && !ids.has(pd.id)) { ids.add(pd.id); fed.push(pd); }
    }
  }
  const w = sum(fed.map((d) => power(d).typ)), peak = sum(fed.map((d) => power(d).max));
  const m = UPS_MODELS[ups.model || 'ups1500'];
  // runtime: usable battery energy through the inverter, with a Peukert-style penalty at high load
  // (small lead-acid packs deliver well under their nominal Wh at these discharge rates: ~35 % at full load)
  const mins = w > 0 ? (m.wh * 0.35 / w) * 60 * Math.min(1.6, Math.pow(m.w / w, 0.2)) : Infinity;
  return { fed, w, peak, model: m, mins };
}

// ================================================================ whole lab
export function labTotals(net, kwh = net.kwh ?? 0.25) {
  let idle = 0, typ = 0, max = 0, gbp = 0, licences = 0;
  for (const d of net.devices) { const p = power(d); if (!p.poe) { idle += p.idle; typ += p.typ; max += p.max; } else { idle += p.idle / 0.9; typ += p.typ / 0.9; max += p.max / 0.9; } }
  for (const [, , price] of labBom(net)) gbp += price;
  for (const d of net.devices) { const o = OSES[osOf(d)]; if (o?.price && d.os) licences += o.price; for (const w of apps(d)) if (OSES[w.os]?.price) licences += OSES[w.os].price; }
  const kwhMonth = typ * 24 * 30.4 / 1000;
  return { idle, typ, max, kwhMonth, month: kwhMonth * kwh, year: kwhMonth * kwh * 12, gbp, licences, kwh };
}

// priced shopping list: [item, qty text, £]
export function labBom(net) {
  const rows = [];
  for (const d of net.devices) {
    if (isComputer(d)) {
      const hw = hardware(d), ch = CHASSIS[d.type], cpu = CPUS[hw.cpu];
      const ramP = ch.ramFixed ? (hw.ram >= 16 ? 70 : hw.ram >= 8 ? 30 : 15) : hw.ram * RAM_GBP;
      rows.push([`${d.name}: ${ch.label}${cpu.price ? ` + ${cpu.label}` : ` (${cpu.label})`}`, '1', ch.price + cpu.price]);
      rows.push([`${d.name}: ${hw.ram} GB RAM`, '1', Math.round(ramP)]);
      const g = {};
      for (const x of hw.disks || []) { const k = `${DISKS[x.type].label} ${fmtTB(x.gb)}`; (g[k] ||= { n: 0, p: 0 }).n++; g[k].p += Math.max(12, x.gb * DISKS[x.type].gbp); }
      for (const [k, v] of Object.entries(g)) rows.push([`${d.name}: ${k}`, `× ${v.n}`, Math.round(v.p)]);
      const o = OSES[osOf(d)]; if (o?.price && d.os) rows.push([`${o.label} licence`, '1', o.price]);
    } else if (d.type === 'ups') { const m = UPS_MODELS[d.model || 'ups1500']; rows.push([m.label, '1', m.price]); }
    else { const a = APPLIANCE[d.type]; if (a?.[2]) rows.push([NET_TYPES[d.type].label, '1', a[2]]); }
    for (const w of apps(d)) if (OSES[w.os]?.price) rows.push([`${OSES[w.os].label} licence (${w.name})`, '1', OSES[w.os].price]);
  }
  if (net.rack?.model) { const r = RACKS[net.rack.model]; rows.push([r.label, '1', r.price]); const sh = net.devices.filter((d) => d.rackU && !rackSize(d).u).length; if (sh) rows.push([r.w === 10 ? '10-inch rack shelves' : '1U/2U rack shelves', `× ${sh}`, sh * (r.w === 10 ? 15 : 25)]); }
  // merge identical lines
  const m = new Map();
  for (const [k, q, p] of rows) { const c = m.get(k); if (c) { c[2] += p; const n = (parseInt(String(c[1]).replace('× ', ''), 10) || 1) + (parseInt(String(q).replace('× ', ''), 10) || 1); c[1] = `× ${n}`; } else m.set(k, [k, q, p]); }
  return [...m.values()];
}

// ================================================================ rack
// u: rack units when mounted on rails; shelf: units used when sitting on a shelf
export function rackSize(d) {
  if (d.type === 'ups') { const m = UPS_MODELS[d.model || 'ups1500']; return m.u ? { u: m.u, depth: m.depth } : { shelf: m.shelf || 3, depth: devDims(d)[2] }; }
  if (isComputer(d)) { const c = CHASSIS[d.type]; return c.u ? { u: c.u, depth: c.depth } : c.shelf ? { shelf: c.shelf, depth: devDims(d)[2] } : {}; }
  const a = APPLIANCE[d.type]; if (!a) return {};
  return a[3] ? { u: a[3], depth: a[4] } : a[5] ? { shelf: a[5], depth: devDims(d)[2] } : {};
}
export const rackable = (d) => { const s = rackSize(d); return !!(s.u || s.shelf); };
export const rackUnits = (d) => { const s = rackSize(d); return s.u || s.shelf || 0; };
export function rackIssues(net) {
  const out = [], r = net.rack?.model ? RACKS[net.rack.model] : null; if (!r) return out;
  const used = new Map();
  for (const d of net.devices.filter((x) => x.rackU)) {
    const n = rackUnits(d), top = +d.rackU;
    if (!n) { out.push({ level: 'err', msg: `${d.name} cannot go in a rack`, ids: [d.id] }); continue; }
    if (top > r.u || top - n + 1 < 1) out.push({ level: 'err', msg: `${d.name} (${n}U at U${top}) does not fit in the ${r.u}U rack`, ids: [d.id] });
    for (let u = top - n + 1; u <= top; u++) { if (used.has(u) && used.get(u) !== d) out.push({ level: 'err', msg: `${d.name} overlaps ${used.get(u).name} at U${u}`, ids: [d.id, used.get(u).id] }); used.set(u, d); }
    const s = rackSize(d), w = devDims(d)[0], inner = r.w === 10 ? 222 : 450;
    if (w > inner + 1) out.push({ level: 'err', msg: `${d.name} is ${w} mm wide — it does not fit a ${r.w}-inch rack (${inner} mm between the rails)${r.w === 10 ? '; use 10-inch gear or a shelf device' : ''}`, ids: [d.id] });
    if (s.depth && s.depth > r.depth - 50) out.push({ level: 'err', msg: `${d.name} is ${s.depth} mm deep — too deep for the ${r.depth} mm ${r.label.split(' (')[0]} (allow ~50 mm for cables)`, ids: [d.id] });
  }
  return out;
}
export function autoRack(net) {
  const r = net.rack?.model ? RACKS[net.rack.model] : null; if (!r) return 0;
  const taken = new Set();
  for (const d of net.devices.filter((x) => x.rackU)) for (let u = +d.rackU - rackUnits(d) + 1; u <= +d.rackU; u++) taken.add(u);
  // patch panel and switches at the top, servers in the middle, UPS at the bottom (heaviest)
  const order = (d) => (d.type === 'patch' || d.type === 'patch10' ? 0 : spec(d).managed || d.type === 'uswitch' || d.type === 'switch25' ? 1 : d.type === 'cablemgmt' ? 0.5 : d.type === 'pdu' || d.type === 'pdu10' ? 8.5 : spec(d).fan ? 1.5 : d.type === 'blank' || d.type === 'blank10' ? 10 : d.type === 'firewall' || d.type === 'router' || d.type === 'modem' ? 2 : d.type === 'ups' ? 9 : 5);
  const inner = r.w === 10 ? 222 : 450;
  const fitsRack = (d) => devDims(d)[0] <= inner + 1 && !(rackSize(d).depth > r.depth - 50);
  const todo = net.devices.filter((d) => !d.rackU && rackable(d) && !spec(d).wan && !d.kit && fitsRack(d)).sort((a, b) => order(a) - order(b));
  let n = 0;
  for (const d of todo) {
    const k = rackUnits(d), bottom = d.type === 'ups';
    const tops = bottom ? Array.from({ length: r.u }, (_, i) => k + i) : Array.from({ length: r.u }, (_, i) => r.u - i);
    for (const top of tops) {
      if (top > r.u || top - k + 1 < 1) continue;
      let free = true; for (let u = top - k + 1; u <= top; u++) if (taken.has(u)) free = false;
      if (!free) continue;
      d.rackU = top; for (let u = top - k + 1; u <= top; u++) taken.add(u); n++; break;
    }
  }
  return n;
}

// ================================================================ checks
export function labIssues(net) {
  const out = [];
  const cams = net.devices.filter((d) => d.type === 'camera').length;
  for (const d of net.devices) d._cams = cams;
  for (const d of net.devices) {
    if (!isComputer(d)) continue;
    const hw = hardware(d), ch = CHASSIS[d.type], osKey = osOf(d);
    if (!osKey) { out.push({ level: 'info', msg: `${d.name} has no operating system — pick one under Operating system`, ids: [d.id] }); continue; }
    const chk = osCheck(d, osKey);
    for (const e of chk.errs) out.push({ level: 'err', msg: `${d.name} (${OSES[osKey].label}): ${e}`, ids: [d.id] });
    if (hw.ram > ch.maxRam) out.push({ level: 'err', msg: `${d.name}: ${ch.label} takes at most ${ch.maxRam} GB RAM`, ids: [d.id] });
    const bays = {}; for (const x of hw.disks || []) bays[bayOf(x.type)] = (bays[bayOf(x.type)] || 0) + 1;
    for (const [k, n] of Object.entries(bays)) { const cap = (ch.bays[k] || 0) + (k === 'ssd' ? ch.bays.hdd || 0 : 0); if (n > cap) out.push({ level: 'err', msg: `${d.name}: ${n} × ${k === 'hdd' ? 'hard drives' : DISKS[k].label} but the ${ch.label} has ${cap ? `only ${cap}` : 'no'} ${k === 'hdd' ? '3.5-inch' : DISKS[k].iface} slot${cap === 1 ? '' : 's'}`, ids: [d.id] }); }
    const r = resources(d);
    for (const i of r.issues) out.push({ ...i, msg: `${d.name} → ${i.msg}`, ids: [d.id] });
    if (r.alloc > r.ram) out.push({ level: 'err', msg: `${d.name}: ${fmtGB(r.alloc)} RAM needed (OS + VMs + apps) but it has ${r.ram} GB — add RAM or move workloads`, ids: [d.id] });
    else if (r.alloc > r.ram * 0.85) out.push({ level: 'warn', msg: `${d.name}: RAM ${Math.round(r.alloc / r.ram * 100)} % allocated — little headroom`, ids: [d.id] });
    if (r.cpu > r.threads * 0.85) out.push({ level: 'warn', msg: `${d.name}: CPU about ${Math.round(r.cpu / r.threads * 100)} % busy on average — apps will be slow`, ids: [d.id] });
    if (r.vcpu > r.threads * 4) out.push({ level: 'warn', msg: `${d.name}: ${r.vcpu} vCPUs on ${r.threads} threads is heavy over-commit`, ids: [d.id] });
    const st = r.store;
    if (st.err) out.push({ level: 'err', msg: `${d.name}: ${st.err}`, ids: [d.id] });
    if (r.disk > st.total) out.push({ level: 'err', msg: `${d.name}: workloads need ${fmtTB(r.disk)} of disk but only ${fmtTB(st.total)} is usable`, ids: [d.id] });
    const nasRole = OSES[osKey].roles.includes('nas');
    if (nasRole && st.data.length && !st.redundancy) out.push({ level: 'warn', msg: `${d.name}: data disks have no redundancy — one failed disk loses data (use a mirror or RAID-Z)`, ids: [d.id] });
    if (nasRole && st.data.length >= 5 && st.layout === 'raidz1' && Math.min(...st.data.map((x) => x.gb)) >= 8000) out.push({ level: 'info', msg: `${d.name}: RAID-Z1 with ${st.data.length} large disks — a rebuild takes days; RAID-Z2 is safer`, ids: [d.id] });
    // apps
    const env = new Map();
    for (const w of apps(d)) {
      if (w.kind === 'vm' || w.kind === 'lxc') {
        if (!OSES[w.os]) continue;
        if (!w.ip) out.push({ level: 'info', msg: `${d.name} → ${w.name}: no IP set (it will get one from DHCP — set a static one for servers)`, ids: [d.id] });
        if (w.kind === 'lxc' && OSES[w.os].fam !== 'linux') out.push({ level: 'err', msg: `${d.name} → ${w.name}: LXC containers can only run Linux`, ids: [d.id] });
        continue;
      }
      const a = APPS[w.app]; if (!a) continue;
      const key = (w.parent || 'host'), ports = env.get(key) || new Map();
      if (w.running !== false) for (const [p, proto] of appPorts(w)) { const k = `${p}/${proto}`; if (ports.has(k)) out.push({ level: 'err', msg: `${d.name}: ${a.label} and ${ports.get(k)} both want port ${p}/${proto} — change one under VMs & apps`, ids: [d.id] }); else ports.set(k, a.label); }
      // OS services that already hold a port
      const os = OSES[envOs(d, w.parent)];
      if (os && w.running !== false) for (const [p] of appPorts(w)) { const sv = os.services.find(([q]) => q === p); if (sv && w.kind !== 'native') out.push({ level: 'err', msg: `${d.name}: ${a.label} wants port ${p}, already used by ${sv[1]}`, ids: [d.id] }); }
      env.set(key, ports);
      if (a.transcode && !r.chip.igpu) out.push({ level: 'info', msg: `${d.name}: ${a.label} has no iGPU here — 4K transcoding needs ~2–4 CPU cores per stream`, ids: [d.id] });
      if (a.usb && !w.usbOk) out.push({ level: 'info', msg: `${d.name}: ${a.label} needs a ${a.usb} (pass it through to the VM/container)`, ids: [d.id] });
      if (w.app === 'frigate' && cams === 0) out.push({ level: 'info', msg: `${d.name}: Frigate has no cameras on the network to record`, ids: [d.id] });
      if (a.dns === 'block' && !net.devices.some((x) => x.dns && x.dns === (wlIp(d, w)))) out.push({ level: 'info', msg: `${a.label} on ${d.name} is not anyone's DNS server yet — set it as the router's DNS (Router → DNS server) so the whole network uses it`, ids: [d.id] });
    }
  }
  // UPS
  for (const u of net.devices.filter((d) => d.type === 'ups')) {
    const L = upsLoad(net, u);
    if (!L.fed.length) { out.push({ level: 'info', msg: `${u.name} powers nothing yet — choose "Powered from" on each device`, ids: [u.id] }); continue; }
    if (L.peak > L.model.w) out.push({ level: 'err', msg: `${u.name}: peak load ${Math.round(L.peak)} W exceeds its ${L.model.w} W rating — it will trip under load`, ids: [u.id] });
    else if (L.w > L.model.w * 0.8) out.push({ level: 'warn', msg: `${u.name}: typical load ${Math.round(L.w)} W is over 80 % of ${L.model.w} W`, ids: [u.id] });
    if (L.mins < 5) out.push({ level: 'warn', msg: `${u.name}: only ${fmtMins(L.mins)} on battery — not enough to shut servers down cleanly`, ids: [u.id] });
    if (L.fed.some(isComputer) && !net.devices.some((d) => d.nut === u.id)) out.push({ level: 'info', msg: `${u.name}: connect its USB/network card to a server running NUT (Network UPS Tools) so machines shut down before the battery runs out`, ids: [u.id] });
  }
  const unprotected = net.devices.filter((d) => isComputer(d) && osOf(d) && (OSES[osOf(d)].roles.some((x) => ['nas', 'zfs'].includes(x)) || apps(d).some((w) => w.kind === 'vm' || w.kind === 'lxc')) && !d.ups);
  if (unprotected.length && net.devices.some((d) => d.type === 'ups')) out.push({ level: 'info', msg: `${unprotected.map((d) => d.name).join(', ')} not on a UPS — a power cut can corrupt VMs and pools`, ids: unprotected.map((d) => d.id) });
  out.push(...rackIssues(net));
  return out;
}
export const fmtMins = (m) => (!isFinite(m) ? '∞' : m >= 120 ? `${(m / 60).toFixed(1)} h` : `${Math.round(m)} min`);

// address of a workload (its own IP for VMs/LXC, else the host's)
export function wlIp(d, w) {
  if (!w) return d.ip;
  if (w.ip) return w.ip;
  if (w.parent) { const p = apps(d).find((x) => x.id === w.parent); return p?.ip || null; }
  return d.ip;
}
export function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'host'; }
export { validIp, sameNet };
