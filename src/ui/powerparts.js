// Power & control catalogue (Electronics → Power): every part type with its real terminal markings
// (IEC 60445 / EN 50005 numbering: 1-2 poles, 13-14 NO, 21-22 NC, A1-A2 coils, 95-96 overload,
// U1-V1-W1 motors…), the properties you can set, and the folder tree the library shows.
// Positions are millimetres on the mounting plate (DIN devices 18 mm per module), so the 2D layout is
// the real panel layout and the 3D cabinet is built straight from it.

export const M = 18; // one DIN module (mm)
const px = (n, w = M) => Array.from({ length: n }, (_, i) => -n * w / 2 + w / 2 + i * w);

// ------------------------------------------------------------------ option lists
export const MCB_IN = [0.5, 1, 2, 3, 4, 6, 10, 13, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125];
export const RCD_IN = [25, 40, 63, 80, 100, 125];
export const FUSE_IN = [0.5, 1, 2, 4, 6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630];
export const CONT_A = [6, 9, 12, 18, 25, 32, 40, 50, 65, 80, 95, 115, 150, 185, 265, 400];
export const WIRE_MM2 = [0.5, 0.75, 1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300];
// current a single-core PVC/XLPE conductor carries in a cabinet or on a tray (approx. BS 7671 ref. method C/E)
export const WIRE_IZ = { 0.5: 6, 0.75: 10, 1: 13.5, 1.5: 17.5, 2.5: 24, 4: 32, 6: 41, 10: 57, 16: 76, 25: 101, 35: 125, 50: 151, 70: 192, 95: 232, 120: 269, 150: 309, 185: 353, 240: 415, 300: 477 };
export const WIRE_COLS = {
  brown: ['#7a4a26', 'Brown (L1 / line)'], black: ['#1d1f22', 'Black (L2)'], grey: ['#8b9096', 'Grey (L3)'], blue: ['#2c6fd1', 'Blue (neutral)'],
  gy: ['#3aa846', 'Green / yellow (earth, PE)'], red: ['#d33a2f', 'Red (DC +, AC control)'], dblue: ['#1d3c8f', 'Dark blue (DC control)'],
  white: ['#eceff2', 'White (DC −, control)'], orange: ['#ee7f1a', 'Orange (interlock, foreign voltage)'], violet: ['#8b4fc7', 'Violet (signal)'],
};
export const VOLTS = { '230/400': [230, 400], '240/415': [240, 415], '277/480': [277, 480], '400/690': [400, 690], '577/1000': [577, 1000] };
export const COILS = ['24 V DC', '24 V AC', '48 V AC', '110 V AC', '230 V AC', '400 V AC'];
export const coilOf = (s) => { const m = String(s || '230 V AC').match(/([\d.]+)\s*V\s*(AC|DC)/i); return { v: m ? +m[1] : 230, dc: /DC/i.test(s || '') }; };
export const LAMP_COLS = { green: '#33d457', red: '#ff3b30', amber: '#ffae1a', white: '#f2f5f8', blue: '#2f8cff', yellow: '#ffe14d' };
export const PB_COLS = { green: '#1f9d45', red: '#d42b23', black: '#222427', blue: '#2366c9', yellow: '#f2c21b', white: '#e9ecef' };
export const PV_MODULES = {
  m410: { label: '410 W mono (108 half-cell)', w: 410, voc: 37.4, vmp: 31.3, isc: 13.9, imp: 13.1, tc: -0.27 },
  m450: { label: '450 W mono (120 half-cell)', w: 450, voc: 41.4, vmp: 34.6, isc: 13.8, imp: 13.0, tc: -0.27 },
  m550: { label: '550 W bifacial (144 half-cell)', w: 550, voc: 49.9, vmp: 41.9, isc: 14.0, imp: 13.1, tc: -0.28 },
  m100: { label: '100 W 12 V (36 cell)', w: 100, voc: 22.6, vmp: 18.6, isc: 5.75, imp: 5.38, tc: -0.32 },
};

// ------------------------------------------------------------------ helpers for terminal layouts
// a row of poles: tops at y = -h/2+4, bottoms at y = h/2-4
const poleTerms = (top, bot, h, w = M) => {
  const xs = px(top.length, w), o = [];
  top.forEach((n, i) => { if (n) o.push([n, xs[i], -h / 2 + 5]); });
  bot.forEach((n, i) => { if (n) o.push([n, xs[i], h / 2 - 5]); });
  return o;
};
const mcbNames = (poles) => ({
  1: [['1'], ['2']], '1N': [['1', 'N'], ['2', 'N\'']], 2: [['1', '3'], ['2', '4']], 3: [['1', '3', '5'], ['2', '4', '6']], 4: [['1', '3', '5', 'N'], ['2', '4', '6', 'N\'']],
}[poles] || [['1'], ['2']]);
export const nPoles = (poles) => ({ 1: 1, '1N': 2, 2: 2, 3: 3, 4: 4 }[poles] || 1);
const sel = (k, l, o, u, extra = {}) => ({ k, l, t: 'sel', o, u, ...extra });
const num = (k, l, u, min, max, step = 1, extra = {}) => ({ k, l, t: 'num', u, min, max, step, ...extra });
const bool = (k, l, extra = {}) => ({ k, l, t: 'bool', ...extra });
const FAULTS = ['none', 'L-PE short', 'L-N short', 'L-PE leak 20 mA', 'insulation 0.2 MΩ', 'open circuit'];
const fault = sel('fault', 'Hidden fault', FAULTS, '', { trainer: true });
const cable = [sel('cable', 'Supply cable', WIRE_MM2.filter((x) => x >= 1 && x <= 240), 'mm²'), num('len', 'Cable length', 'm', 0, 500, 1)];

// ------------------------------------------------------------------ part types
// mount: 'din' (on a DIN rail, snaps to modules) · 'plate' (screwed to the mounting plate) · 'door' (22 mm
// hole in the door) · 'field' (outside the cabinet) · 'encl' (the enclosure itself) · 'deco' (rail, duct)
export const PTYPES = {
  // ============================================================ sources
  supply: {
    label: 'Mains supply (cut-out + meter tails)', mount: 'field', prefix: 'SUP', w: 150, h: 180,
    terms: (p) => (+p.phases === 1 ? [['L', -40, 82], ['N', 0, 82], ['PE', 40, 82]] : [['L1', -54, 82], ['L2', -27, 82], ['L3', 0, 82], ['N', 27, 82], ['PE', 54, 82]]),
    props: [sel('phases', 'Phases', [1, 3]), sel('volts', 'System voltage', Object.keys(VOLTS), 'V'), sel('earthing', 'Earthing system', ['TN-C-S', 'TN-S', 'TT']),
      sel('fuse', 'Cut-out fuse (BS 88)', [60, 80, 100, 125, 160, 200, 250, 400, 630], 'A'), num('kva', 'Supply transformer', 'kVA', 25, 2500, 25), bool('on', 'Supply on (untick for a power cut)')],
    def: { phases: 3, volts: '230/400', earthing: 'TN-C-S', fuse: 100, kva: 500, on: true },
  },
  generator: {
    label: 'Generator set', mount: 'field', prefix: 'G', w: 220, h: 150,
    terms: (p) => [...(+p.phases === 1 ? [['L', -60, 70], ['N', -30, 70]] : [['L1', -84, 70], ['L2', -60, 70], ['L3', -36, 70], ['N', -12, 70]]), ['PE', 12, 70], ['S1', 60, 70], ['S2', 84, 70]],
    props: [num('kva', 'Rating', 'kVA', 2, 2500, 1), sel('phases', 'Phases', [1, 3]), sel('volts', 'Voltage', Object.keys(VOLTS), 'V'), sel('hz', 'Frequency', [50, 60], 'Hz'),
      sel('fuelType', 'Engine', ['petrol', 'diesel', 'gas']), bool('neBond', 'Neutral–earth link fitted'), sel('mode', 'Start mode', ['manual', 'auto (remote start S1-S2)']), num('fuel', 'Fuel in tank', 'L', 0, 5000, 1)],
    def: { kva: 20, phases: 3, volts: '230/400', hz: 50, fuelType: 'diesel', neBond: true, mode: 'manual', fuel: 80 },
  },
  pvmod: {
    label: 'Solar PV module', mount: 'field', prefix: 'PV', w: 114, h: 172,
    terms: () => [['+', 30, 94], ['−', -30, 94]],
    props: [sel('mod', 'Module', Object.keys(PV_MODULES), '', { names: Object.fromEntries(Object.entries(PV_MODULES).map(([k, v]) => [k, v.label])) }), num('shade', 'Shading', '%', 0, 100, 5), bool('rev', 'Connector reversed (fault)', { trainer: true })],
    def: { mod: 'm410', shade: 0 },
  },
  pvstring: {
    label: 'Solar PV string (modules in series)', mount: 'field', prefix: 'PV', w: 240, h: 120,
    terms: () => [['+', 90, 68], ['−', -90, 68]],
    props: [sel('mod', 'Module', Object.keys(PV_MODULES), '', { names: Object.fromEntries(Object.entries(PV_MODULES).map(([k, v]) => [k, v.label])) }), num('n', 'Modules in series', '', 1, 40, 1), num('shade', 'Shading', '%', 0, 100, 5), sel('fault', 'Hidden fault', ['none', 'ground fault', 'open connector'], '', { trainer: true })],
    def: { mod: 'm410', n: 10, shade: 0, fault: 'none' },
  },
  inverter: {
    label: 'Grid-tie PV inverter', mount: 'field', prefix: 'INV', w: 130, h: 180,
    terms: (p) => [['PV+', -45, 98], ['PV−', -25, 98], ...(+p.phases === 3 ? [['L1', 0, 98], ['L2', 14, 98], ['L3', 28, 98], ['N', 42, 98]] : [['L', 10, 98], ['N', 28, 98]]), ['PE', 56, 98]],
    props: [num('kw', 'AC rating', 'kW', 0.6, 250, 0.1), sel('phases', 'Phases', [1, 3]), sel('vmax', 'Max DC input', [500, 600, 1000, 1100], 'V'), num('mpMin', 'MPPT range from', 'V', 20, 600, 5), num('mpMax', 'MPPT range to', 'V', 100, 1000, 10), num('imax', 'Max DC current', 'A', 5, 200, 1)],
    def: { kw: 5, phases: 1, vmax: 600, mpMin: 90, mpMax: 550, imax: 16 },
  },
  hybrid: {
    label: 'Hybrid inverter (PV + battery + backup)', mount: 'field', prefix: 'INV', w: 150, h: 200,
    terms: () => [['PV+', -60, 108], ['PV−', -45, 108], ['BAT+', -25, 108], ['BAT−', -10, 108], ['L', 10, 108], ['N', 24, 108], ['EPS L', 42, 108], ['EPS N', 56, 108], ['PE', 70, 108]],
    props: [num('kw', 'AC rating', 'kW', 1, 30, 0.1), sel('vmax', 'Max DC input', [500, 600, 1000], 'V'), num('mpMin', 'MPPT from', 'V', 20, 600, 5), num('mpMax', 'MPPT to', 'V', 100, 1000, 10), num('imax', 'Max PV current', 'A', 5, 60, 1), sel('vbat', 'Battery', [48], 'V'), num('reserve', 'Keep battery reserve', '%', 0, 80, 5)],
    def: { kw: 5, vmax: 600, mpMin: 120, mpMax: 500, imax: 16, vbat: 48, reserve: 20 },
  },
  offinv: {
    label: 'Off-grid inverter (battery → 230 V)', mount: 'plate', prefix: 'INV', w: 120, h: 150,
    terms: () => [['DC+', -40, 83], ['DC−', -20, 83], ['L', 10, 83], ['N', 28, 83], ['PE', 46, 83]],
    props: [num('kw', 'Rating', 'kW', 0.3, 15, 0.1), sel('vdc', 'Battery voltage', [12, 24, 48], 'V'), num('surge', 'Surge (2 s)', '×', 1, 3, 0.1)],
    def: { kw: 3, vdc: 48, surge: 2 },
  },
  mppt: {
    label: 'MPPT solar charge controller', mount: 'plate', prefix: 'CC', w: 100, h: 130,
    terms: () => [['PV+', -36, 73], ['PV−', -18, 73], ['BAT+', 18, 73], ['BAT−', 36, 73]],
    props: [sel('vpv', 'Max PV voltage', [100, 150, 250, 450], 'V'), num('amps', 'Max charge current', 'A', 10, 200, 5)],
    def: { vpv: 150, amps: 60 },
  },
  battery: {
    label: 'Battery', mount: 'field', prefix: 'BAT', w: 150, h: 110,
    terms: () => [['+', 50, -62], ['−', -50, -62]],
    props: [sel('v', 'Nominal voltage', [12, 12.8, 24, 25.6, 48, 51.2], 'V'), num('ah', 'Capacity', 'Ah', 7, 2000, 1), sel('chem', 'Chemistry', ['LiFePO4', 'AGM lead-acid']), num('soc', 'State of charge', '%', 0, 100, 1)],
    def: { v: 51.2, ah: 100, chem: 'LiFePO4', soc: 80 },
  },
  psu: {
    label: 'DIN rail power supply', mount: 'din', prefix: 'PSU', w: 54, h: 90,
    terms: () => [['L', -18, -40], ['N', 0, -40], ['PE', 18, -40], ['+', -18, 40], ['+\'', -6, 40], ['−', 6, 40], ['−\'', 18, 40]],
    props: [sel('vout', 'Output', [5, 12, 24, 48], 'V DC'), sel('amps', 'Rating', [1.3, 2.5, 3.8, 5, 10, 20, 40], 'A')],
    def: { vout: 24, amps: 5 },
  },
  xfmr1: {
    label: 'Control transformer (single-phase)', mount: 'plate', prefix: 'T', w: 90, h: 86,
    terms: () => [['P1', -30, -47], ['P2', -10, -47], ['S1', 10, 47], ['S2', 30, 47]],
    props: [sel('vp', 'Primary', [230, 400, 415, 690], 'V'), sel('vs', 'Secondary', [12, 24, 48, 110, 230], 'V'), sel('va', 'Rating', [63, 100, 160, 250, 400, 630, 1000, 2500], 'VA')],
    def: { vp: 400, vs: 24, va: 160 },
  },
  xfmr3: {
    label: 'Three-phase transformer', mount: 'field', prefix: 'T', w: 200, h: 170,
    terms: () => [['U', -60, -92], ['V', -20, -92], ['W', 20, -92], ['PE', 60, -92], ['u', -60, 92], ['v', -20, 92], ['w', 20, 92], ['n', 60, 92]],
    props: [sel('vp', 'Primary (line)', [400, 415, 480, 690, 1000], 'V'), sel('vs', 'Secondary (line)', [208, 400, 415, 480, 690], 'V'), num('kva', 'Rating', 'kVA', 5, 2500, 5), num('uk', 'Impedance uk', '%', 1, 10, 0.5), sel('vector', 'Vector group', ['Dyn11'])],
    def: { vp: 690, vs: 400, kva: 100, uk: 4, vector: 'Dyn11' },
  },
  // ============================================================ switching & isolation
  isolator: {
    label: 'Switch-disconnector (isolator)', mount: 'din', prefix: 'Q', w: (p) => nPoles(p.poles) * M, h: 90,
    terms: (p) => { const [t, b] = mcbNames(p.poles); return poleTerms(t, b, 90); },
    props: [sel('poles', 'Poles', [1, 2, 3, 4]), sel('In', 'Rating', [20, 32, 40, 63, 80, 100, 125], 'A'), sel('style', 'Style', ['modular', 'rotary', 'pv dc']), bool('on', 'On'), bool('lock', 'Locked off (padlock)')],
    def: { poles: 4, In: 100, style: 'modular', on: true, lock: false },
  },
  changeover: {
    label: 'Changeover switch (I – 0 – II)', mount: 'plate', prefix: 'Q', w: 144, h: 130,
    terms: (p) => {
      const ph = +p.phases === 1 ? ['L', 'N'] : ['L1', 'L2', 'L3', 'N'], xs = px(ph.length, 16);
      return [...ph.map((n, i) => [`I ${n}`, xs[i] - 36, -70]), ...ph.map((n, i) => [`II ${n}`, xs[i] + 36, -70]), ...ph.map((n, i) => [n, xs[i], 70])];
    },
    props: [sel('phases', 'Phases', [1, 3]), sel('In', 'Rating', [40, 63, 100, 125, 160, 250, 400, 630], 'A'), sel('pos', 'Position', [0, 1, 2], '', { names: { 0: '0 (off)', 1: 'I (mains)', 2: 'II (generator)' } })],
    def: { phases: 3, In: 100, pos: 1 },
  },
  ats: {
    label: 'Automatic transfer switch (ATS)', mount: 'plate', prefix: 'ATS', w: 180, h: 160,
    terms: (p) => {
      const ph = +p.phases === 1 ? ['L', 'N'] : ['L1', 'L2', 'L3', 'N'], xs = px(ph.length, 16);
      return [...ph.map((n, i) => [`I ${n}`, xs[i] - 48, -85]), ...ph.map((n, i) => [`II ${n}`, xs[i] + 48, -85]), ...ph.map((n, i) => [n, xs[i] - 20, 85]), ['S1', 54, 85], ['S2', 72, 85]];
    },
    props: [sel('phases', 'Phases', [1, 3]), sel('In', 'Rating', [40, 63, 100, 125, 160, 250, 400, 630, 1000], 'A'), num('tStart', 'Mains-fail delay', 's', 0, 60, 1), num('tBack', 'Return delay', 's', 0, 600, 5)],
    def: { phases: 3, In: 100, tStart: 3, tBack: 20 },
  },
  // ============================================================ protection
  mcb: {
    label: 'MCB (miniature circuit breaker)', mount: 'din', prefix: 'F', w: (p) => nPoles(p.poles) * M, h: 90,
    terms: (p) => { const [t, b] = mcbNames(p.poles); return poleTerms(t, b, 90); },
    props: [sel('poles', 'Poles', [1, '1N', 2, 3, 4], '', { names: { 1: '1P', '1N': '1P+N', 2: '2P', 3: '3P', 4: '4P' } }), sel('curve', 'Curve', ['B', 'C', 'D']), sel('In', 'Rating', MCB_IN, 'A'), sel('icn', 'Breaking capacity', [6, 10, 15, 25], 'kA'), bool('on', 'On'), bool('lock', 'Locked off (lock-off device)')],
    def: { poles: 1, curve: 'B', In: 16, icn: 6, on: true, lock: false },
  },
  rcbo: {
    label: 'RCBO (RCD + MCB in one)', mount: 'din', prefix: 'F', w: 18, h: 90,
    terms: () => poleTerms(['1', 'N'], ['2', 'N\''], 90, 9),
    props: [sel('curve', 'Curve', ['B', 'C', 'D']), sel('In', 'Rating', MCB_IN.filter((x) => x >= 6 && x <= 50), 'A'), sel('idn', 'Trip current IΔn', [10, 30, 100, 300], 'mA'), sel('rtype', 'RCD type', ['AC', 'A', 'F', 'B']), sel('icn', 'Breaking capacity', [6, 10], 'kA'), bool('on', 'On')],
    def: { curve: 'B', In: 32, idn: 30, rtype: 'A', icn: 6, on: true },
  },
  rcd: {
    label: 'RCD (residual current device)', mount: 'din', prefix: 'RCD', w: (p) => (+p.poles === 4 ? 72 : 36), h: 90,
    terms: (p) => (+p.poles === 4 ? poleTerms(['1', '3', '5', 'N'], ['2', '4', '6', 'N\''], 90) : poleTerms(['1', 'N'], ['2', 'N\''], 90)),
    props: [sel('poles', 'Poles', [2, 4]), sel('In', 'Rating', RCD_IN, 'A'), sel('idn', 'Trip current IΔn', [10, 30, 100, 300, 500], 'mA'), sel('rtype', 'Type', ['AC', 'A', 'F', 'B']), sel('delay', 'Delay', ['none', 'S (time-delayed)']), bool('on', 'On')],
    def: { poles: 2, In: 63, idn: 30, rtype: 'A', delay: 'none', on: true },
  },
  fuse: {
    label: 'Fuse holder + fuse', mount: 'din', prefix: 'F', w: (p) => nPoles(p.poles) * (p.size === '22x58' ? 27 : p.size?.startsWith('NH') ? 50 : M), h: (p) => (p.size?.startsWith('NH') ? 140 : 90),
    terms: (p) => { const [t, b] = mcbNames(p.poles); const h = p.size?.startsWith('NH') ? 140 : 90; return poleTerms(t, b, h, p.size === '22x58' ? 27 : p.size?.startsWith('NH') ? 50 : M); },
    props: [sel('poles', 'Poles', [1, 2, 3, 4]), sel('size', 'Fuse size', ['10x38', '14x51', '22x58', 'NH00', 'NH1', 'NH2', 'NH3']), sel('ftype', 'Class', ['gG', 'aM', 'gPV']), sel('In', 'Rating', FUSE_IN, 'A'), sel('icn', 'Breaking capacity', [20, 50, 80, 120], 'kA'), bool('on', 'Carrier closed')],
    def: { poles: 1, size: '10x38', ftype: 'gG', In: 10, icn: 120, on: true },
  },
  mccb: {
    label: 'MCCB (moulded-case breaker)', mount: 'plate', prefix: 'Q', w: (p) => (+p.poles === 4 ? 140 : 105), h: 160,
    terms: (p) => (+p.poles === 4 ? poleTerms(['1', '3', '5', 'N'], ['2', '4', '6', 'N\''], 160, 35) : poleTerms(['1', '3', '5'], ['2', '4', '6'], 160, 35)),
    props: [sel('poles', 'Poles', [3, 4]), sel('frame', 'Frame', [100, 160, 250, 400, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000], 'A'), num('ir', 'Long-time setting Ir', '× In', 0.4, 1, 0.05), num('isd', 'Short-time setting Isd', '× Ir', 1.5, 10, 0.5), sel('icn', 'Breaking capacity', [25, 36, 50, 70, 100], 'kA'), bool('on', 'On'), bool('lock', 'Locked off')],
    def: { poles: 3, frame: 160, ir: 1, isd: 10, icn: 36, on: true },
  },
  mpcb: {
    label: 'Motor protection circuit breaker (MPCB)', mount: 'din', prefix: 'Q', w: 45, h: 90,
    terms: () => [...poleTerms(['1', '3', '5'], ['2', '4', '6'], 90, 15), ['13', 26, -40], ['14', 26, 40]],
    props: [sel('range', 'Range', ['0.1-0.16', '0.25-0.4', '0.63-1', '1-1.6', '1.6-2.5', '2.5-4', '4-6.3', '6-10', '9-14', '13-18', '17-23', '20-25', '24-32', '28-40', '40-50', '48-65'], 'A'), num('ie', 'Set current', 'A', 0.1, 65, 0.1), bool('on', 'On'), bool('lock', 'Locked off')],
    def: { range: '4-6.3', ie: 5, on: true },
  },
  olr: {
    label: 'Thermal overload relay', mount: 'din', prefix: 'F', w: 45, h: 60,
    terms: () => [['1', -15, -25], ['3', 0, -25], ['5', 15, -25], ['2', -15, 25], ['4', 0, 25], ['6', 15, 25], ['95', -20, -10], ['96', -8, -10], ['97', 8, -10], ['98', 20, -10]],
    props: [sel('range', 'Range', ['0.1-0.16', '0.25-0.4', '0.63-1', '1-1.6', '1.6-2.5', '2.5-4', '4-6', '5.5-8', '7-10', '9-13', '12-18', '17-25', '23-32', '30-40', '37-50', '48-65', '55-70', '63-80', '80-104'], 'A'), num('ie', 'Set current', 'A', 0.1, 104, 0.1), sel('reset', 'Reset', ['manual', 'auto'])],
    def: { range: '5.5-8', ie: 7, reset: 'manual' },
  },
  spd: {
    label: 'Surge protection device (SPD)', mount: 'din', prefix: 'F', w: (p) => (p.kind === 'PV DC' ? 54 : nPoles(p.poles) * M), h: 90,
    terms: (p) => (p.kind === 'PV DC' ? [['+', -18, -40], ['−', 0, -40], ['PE', 18, 40]] : [...mcbNames(p.poles)[0].map((n, i, a) => [n, px(a.length)[i], -40]), ['PE', 0, 40]]),
    props: [sel('kind', 'Type', ['Type 1+2', 'Type 2', 'Type 3', 'PV DC']), sel('poles', 'Poles', [1, '1N', 3, 4]), sel('status', 'Indicator', ['green (ok)', 'red (replace)'])],
    def: { kind: 'Type 2', poles: '1N', status: 'green (ok)' },
  },
  phrelay: {
    label: 'Phase monitoring relay', mount: 'din', prefix: 'K', w: 36, h: 90,
    terms: () => [['L1', -12, -40], ['L2', 0, -40], ['L3', 12, -40], ['11', -12, 40], ['12', 0, 40], ['14', 12, 40]],
    props: [sel('check', 'Monitors', ['sequence + loss', 'sequence + loss + under/over voltage'])],
    def: { check: 'sequence + loss' },
  },
  // ============================================================ distribution
  busbar: {
    label: 'Busbar system 3P+N', mount: 'plate', prefix: 'BB', w: (p) => 40 + p.ways * 30, h: 90,
    terms: (p) => { const o = []; for (let i = 0; i < p.ways; i++) { const x = -p.ways * 15 + 15 + i * 30; ['L1', 'L2', 'L3', 'N'].forEach((n, j) => o.push([`${n}.${i + 1}`, x, -33 + j * 22])); } return o; },
    props: [num('ways', 'Tap points', '', 2, 20, 1), sel('In', 'Rating', [125, 250, 400, 630, 800, 1250, 1600, 2500], 'A')],
    def: { ways: 4, In: 250 },
  },
  comb: {
    label: 'Comb busbar (pin type)', mount: 'din', prefix: 'BB', w: (p) => p.ways * M, h: 12,
    terms: (p) => Array.from({ length: p.ways }, (_, i) => [`${+p.phases === 3 ? ['L1', 'L2', 'L3'][i % 3] : 'L'}.${i + 1}`, -p.ways * M / 2 + M / 2 + i * M, 0]),
    props: [sel('phases', 'Phases', [1, 3]), num('ways', 'Pins', '', 2, 24, 1), sel('In', 'Rating', [63, 80, 100], 'A')],
    def: { phases: 1, ways: 6, In: 63 },
  },
  nbar: {
    label: 'Neutral bar', mount: 'plate', prefix: 'N', w: (p) => 16 + p.ways * 12, h: 20,
    terms: (p) => Array.from({ length: p.ways }, (_, i) => [`N${i + 1}`, -p.ways * 6 + 6 + i * 12, 0]),
    props: [num('ways', 'Ways', '', 2, 24, 1)], def: { ways: 8 },
  },
  ebar: {
    label: 'Earth bar (PE)', mount: 'plate', prefix: 'PE', w: (p) => 16 + p.ways * 12, h: 20,
    terms: (p) => Array.from({ length: p.ways }, (_, i) => [`PE${i + 1}`, -p.ways * 6 + 6 + i * 12, 0]),
    props: [num('ways', 'Ways', '', 2, 24, 1)], def: { ways: 8 },
  },
  tb: {
    label: 'Terminal block', mount: 'din', prefix: 'X', w: (p) => ({ 2.5: 5.2, 4: 6.2, 6: 8.2, 10: 10.2, 16: 12.2, 35: 16, 70: 22, 95: 27 }[p.size] || 5.2), h: 60,
    terms: () => [['1', 0, -24], ['2', 0, 24]],
    props: [sel('size', 'Size', [2.5, 4, 6, 10, 16, 35, 70, 95], 'mm²'), sel('kind', 'Kind', ['feed-through', 'neutral (blue)', 'earth (PE)', 'fuse 5×20', 'disconnect']), sel('In', 'Fuse', [0.5, 1, 2, 4, 6.3], 'A', { show: (p) => p.kind === 'fuse 5×20' }), bool('on', 'Closed', { show: (p) => p.kind === 'disconnect' || p.kind === 'fuse 5×20' })],
    def: { size: 2.5, kind: 'feed-through', In: 2, on: true },
  },
  tstrip: {
    label: 'Terminal strip', mount: 'din', prefix: 'X', w: (p) => p.ways * 5.2 + 4, h: 60,
    terms: (p) => Array.from({ length: p.ways }, (_, i) => { const x = -p.ways * 2.6 + 2.6 + i * 5.2; return [[`${i + 1}`, x, -24], [`${i + 1}'`, x, 24]]; }).flat(),
    props: [num('ways', 'Ways', '', 2, 60, 1), sel('kind', 'Kind', ['feed-through', 'neutral (blue)', 'earth (PE)'])], def: { ways: 10, kind: 'feed-through' },
  },
  // ============================================================ control
  contactor: {
    label: 'Contactor', mount: 'din', prefix: 'K', w: (p) => (+p.amps > 40 ? 55 : 45), h: 80,
    terms: (p) => { const w = +p.amps > 40 ? 55 : 45, e = w / 2 - 4; return [['1', -15, -35], ['3', 0, -35], ['5', 15, -35], ['2', -15, 35], ['4', 0, 35], ['6', 15, 35], ['A1', -e, -22], ['A2', -e, 22], ['13', e, -22], ['14', e, 22], ['21', e - 9, -22], ['22', e - 9, 22]]; },
    props: [sel('amps', 'Rating AC-3', CONT_A, 'A'), sel('coil', 'Coil', COILS), { k: 'interlock', l: 'Mechanically interlocked with', t: 'text' }],
    def: { amps: 9, coil: '230 V AC', interlock: '' },
  },
  modcont: {
    label: 'Modular contactor (lighting / heating)', mount: 'din', prefix: 'K', w: (p) => (+p.poles === 4 ? 36 : 18), h: 90,
    terms: (p) => (+p.poles === 4 ? [...poleTerms(['1', '3', '5', '7'], ['2', '4', '6', '8'], 90, 9), ['A1', -14, -22], ['A2', -14, 22]] : [...poleTerms(['1', '3'], ['2', '4'], 90, 9), ['A1', 0, -22], ['A2', 0, 22]]),
    props: [sel('poles', 'Poles (NO)', [2, 4]), sel('amps', 'Rating AC-1', [20, 25, 40, 63], 'A'), sel('coil', 'Coil', COILS), sel('override', 'Manual override', ['auto', 'on', 'off'])],
    def: { poles: 2, amps: 25, coil: '230 V AC', override: 'auto' },
  },
  relay: {
    label: 'Interface relay (plug-in)', mount: 'din', prefix: 'K', w: 16, h: 80,
    terms: (p) => [['A1', -4, -35], ['A2', 4, 35], ['11', 4, -35], ['12', -4, 35], ['14', 0, 35], ...(+p.co === 2 ? [['21', -4, -22], ['22', -4, 22], ['24', 4, 22]] : [])],
    props: [sel('coil', 'Coil', COILS), sel('co', 'Changeover contacts', [1, 2])],
    def: { coil: '24 V DC', co: 1 },
  },
  impulse: {
    label: 'Impulse relay (latching)', mount: 'din', prefix: 'K', w: 18, h: 90,
    terms: () => [['A1', -5, -40], ['1', 5, -40], ['A2', -5, 40], ['2', 5, 40]],
    props: [sel('coil', 'Coil', ['24 V AC', '230 V AC', '24 V DC'])], def: { coil: '230 V AC' },
  },
  ssr: {
    label: 'Solid-state relay', mount: 'din', prefix: 'K', w: 22, h: 80,
    terms: () => [['3+', -6, -35], ['4−', 6, -35], ['1', -6, 35], ['2', 6, 35]],
    props: [sel('amps', 'Load rating', [10, 25, 40, 50], 'A')], def: { amps: 25 },
  },
  timer: {
    label: 'Time relay (multifunction)', mount: 'din', prefix: 'KT', w: 18, h: 90,
    terms: (p) => (p.fn === 'star-delta' ? [['A1', -5, -40], ['A2', 5, -40], ['17', -6, 40], ['18', 0, 40], ['28', 6, 40]] : [['A1', -5, -40], ['A2', 5, -40], ['B1', 0, -28], ['15', -6, 40], ['16', 0, 40], ['18', 6, 40]]),
    props: [sel('fn', 'Function', ['on-delay', 'off-delay', 'interval', 'flasher', 'star-delta']), num('t', 'Time', 's', 0.1, 3600, 0.1), sel('coil', 'Supply', ['24 V DC', '24 V AC', '230 V AC'])],
    def: { fn: 'on-delay', t: 5, coil: '230 V AC' },
  },
  timeswitch: {
    label: 'Time switch (24 h digital)', mount: 'din', prefix: 'KT', w: 36, h: 90,
    terms: () => [['L', -12, -40], ['N', 0, -40], ['11', -12, 40], ['12', 0, 40], ['14', 12, 40]],
    props: [num('on', 'On at', 'h', 0, 24, 0.25), num('off', 'Off at', 'h', 0, 24, 0.25)], def: { on: 7, off: 22 },
  },
  twilight: {
    label: 'Twilight switch (photocell)', mount: 'din', prefix: 'KT', w: 18, h: 90,
    terms: () => [['L', -5, -40], ['N', 5, -40], ['11', -6, 40], ['12', 0, 40], ['14', 6, 40]],
    props: [num('lux', 'Switch below', 'W/m² of sun', 5, 300, 5)], def: { lux: 40 },
  },
  stair: {
    label: 'Staircase timer', mount: 'din', prefix: 'KT', w: 18, h: 90,
    terms: () => [['L', -5, -40], ['N', 5, -40], ['S', -5, 40], ['OUT', 5, 40]],
    props: [num('t', 'On time', 's', 10, 600, 10)], def: { t: 60 },
  },
  thermostat: {
    label: 'Panel thermostat', mount: 'din', prefix: 'B', w: 18, h: 60,
    terms: () => [['C', 0, -25], ['NC', -5, 25], ['NO', 5, 25]],
    props: [num('set', 'Setpoint', '°C', 0, 60, 1)], def: { set: 35 },
  },
  plc: {
    label: 'Smart relay / mini PLC (24 V DC)', mount: 'din', prefix: 'A', w: 72, h: 90,
    terms: () => [['L+', -31, -40], ['M', -23, -40], ...Array.from({ length: 8 }, (_, i) => [`I${i + 1}`, -14 + i * 6.5, -40]), ...Array.from({ length: 4 }, (_, i) => [[`Q${i + 1}a`, -30 + i * 16, 40], [`Q${i + 1}b`, -22 + i * 16, 40]]).flat()],
    props: [{ k: 'prog', l: 'Program', t: 'area' }],
    def: { prog: 'Q1 = (I1 | Q1) & !I2' },
  },
  vfd: {
    label: 'Variable speed drive (VSD / VFD)', mount: 'plate', prefix: 'U', w: 100, h: 200,
    terms: (p) => [...(+p.inph === 1 ? [['L', -38, -108], ['N', -24, -108]] : [['L1', -38, -108], ['L2', -24, -108], ['L3', -10, -108]]), ['PE', 6, -108],
      ['U', -38, 108], ['V', -24, 108], ['W', -10, 108], ['PE\'', 6, 108],
      ['DI1', 18, 108], ['DI2', 26, 108], ['+24', 34, 108], ['COM', 42, 108], ['AI1', 18, 94], ['+10', 26, 94], ['GND', 34, 94], ['RO1', 42, 94], ['RO2', 50, 94]],
    props: [num('kw', 'Rating', 'kW', 0.25, 250, 0.25), sel('inph', 'Supply', [1, 3], '', { names: { 1: '1 ph 230 V in', 3: '3 ph 400 V in' } }), num('fmax', 'Max frequency', 'Hz', 10, 100, 1), num('acc', 'Ramp up', 's', 0.5, 120, 0.5), num('dec', 'Ramp down', 's', 0.5, 120, 0.5), sel('ref', 'Speed from', ['AI1 (pot)', 'fixed']), num('fix', 'Fixed speed', 'Hz', 0, 100, 1)],
    def: { kw: 4, inph: 3, fmax: 50, acc: 5, dec: 5, ref: 'fixed', fix: 50 },
  },
  soft: {
    label: 'Soft starter', mount: 'plate', prefix: 'U', w: 90, h: 150,
    terms: () => [['1', -30, -80], ['3', -10, -80], ['5', 10, -80], ['2', -30, 80], ['4', -10, 80], ['6', 10, 80], ['A1', 30, -80], ['A2', 30, 80], ['13', 40, -66], ['14', 40, 66]],
    props: [num('kw', 'Rating', 'kW', 1, 400, 0.5), num('ramp', 'Ramp time', 's', 1, 30, 1), num('v0', 'Initial voltage', '%', 20, 80, 5), sel('coil', 'Control voltage', ['24 V DC', '230 V AC'])],
    def: { kw: 15, ramp: 10, v0: 40, coil: '230 V AC' },
  },
  capbank: {
    label: 'Power factor correction capacitor', mount: 'plate', prefix: 'C', w: 80, h: 140,
    terms: () => [['L1', -24, -76], ['L2', 0, -76], ['L3', 24, -76], ['PE', 0, 76]],
    props: [num('kvar', 'Rating', 'kvar', 1, 200, 0.5), sel('volts', 'Voltage', [400, 440, 480, 690], 'V')], def: { kvar: 10, volts: 400 },
  },
  // ============================================================ door / operator devices (22 mm)
  pb: {
    label: 'Push button', mount: 'door', prefix: 'S', w: 32, h: 40,
    terms: (p) => [...(p.contact.includes('NO') ? [['13', -10, 22], ['14', -10, -22]] : []), ...(p.contact.includes('NC') ? [['11', 10, 22], ['12', 10, -22]] : []), ...(p.lit ? [['X1', 0, -22], ['X2', 0, 22]] : [])],
    props: [sel('col', 'Colour', Object.keys(PB_COLS)), sel('contact', 'Contacts', ['NO', 'NC', 'NO+NC']), bool('lit', 'Illuminated (24 V LED)'), { k: 'text', l: 'Legend', t: 'text' }],
    def: { col: 'green', contact: 'NO', lit: false, text: 'START' },
  },
  estop: {
    label: 'Emergency stop (mushroom, latching)', mount: 'door', prefix: 'S', w: 44, h: 50,
    terms: () => [['11', -12, 27], ['12', -12, -27], ['21', 12, 27], ['22', 12, -27]],
    props: [], def: {},
  },
  selector: {
    label: 'Selector switch', mount: 'door', prefix: 'S', w: 32, h: 40,
    terms: (p) => [['13', -10, 22], ['14', -10, -22], ...(+p.pos === 3 ? [['23', 10, 22], ['24', 10, -22]] : [])],
    props: [sel('pos', 'Positions', [2, 3], '', { names: { 2: '2 (0 – I)', 3: '3 (HAND – OFF – AUTO)' } }), sel('at', 'Set to', [0, 1, 2]), bool('key', 'Key operated')],
    def: { pos: 2, at: 0, key: false },
  },
  pilot: {
    label: 'Pilot light', mount: 'door', prefix: 'H', w: 30, h: 36,
    terms: () => [['X1', -8, -20], ['X2', 8, -20]],
    props: [sel('col', 'Colour', Object.keys(LAMP_COLS)), sel('v', 'Voltage', [24, 110, 230], 'V'), { k: 'text', l: 'Legend', t: 'text' }],
    def: { col: 'green', v: 230, text: 'RUN' },
  },
  stack: {
    label: 'Signal tower (red / amber / green)', mount: 'door', prefix: 'H', w: 40, h: 120,
    terms: () => [['R', -12, 64], ['A', -4, 64], ['G', 4, 64], ['0V', 12, 64]],
    props: [sel('v', 'Voltage', [24, 230], 'V'), bool('buzz', 'Buzzer on red')], def: { v: 24, buzz: true },
  },
  buzzer: { label: 'Buzzer', mount: 'door', prefix: 'H', w: 30, h: 36, terms: () => [['X1', -8, -20], ['X2', 8, -20]], props: [sel('v', 'Voltage', [24, 230], 'V')], def: { v: 24 } },
  pot: {
    label: 'Speed potentiometer (10 kΩ)', mount: 'door', prefix: 'R', w: 40, h: 40,
    terms: () => [['1', -12, -22], ['2', 0, -22], ['3', 12, -22]],
    props: [num('pos', 'Position', '%', 0, 100, 1)], def: { pos: 50 },
  },
  ammeter: {
    label: 'Panel ammeter', mount: 'door', prefix: 'P', w: 72, h: 72,
    terms: () => [['k', -16, 40], ['l', 16, 40]],
    props: [sel('ct', 'Scale (CT ratio)', ['direct', '50/5', '100/5', '200/5', '400/5', '800/5'])], def: { ct: 'direct' },
  },
  voltmeter: {
    label: 'Panel voltmeter', mount: 'door', prefix: 'P', w: 72, h: 72,
    terms: () => [['V1', -16, 40], ['V2', 16, 40]], props: [sel('fs', 'Full scale', [30, 300, 500, 1000], 'V')], def: { fs: 500 },
  },
  hourmeter: { label: 'Hour meter', mount: 'door', prefix: 'P', w: 48, h: 48, terms: () => [['+', -10, 28], ['−', 10, 28]], props: [sel('v', 'Voltage', [24, 230], 'V')], def: { v: 230 } },
  // ============================================================ metering
  meter: {
    label: 'kWh energy meter', mount: 'din', prefix: 'P', w: (p) => (+p.phases === 3 ? 72 : 36), h: 90,
    terms: (p) => (+p.phases === 3 ? poleTerms(['L1', 'L2', 'L3', 'N'], ['L1\'', 'L2\'', 'L3\'', 'N\''], 90) : poleTerms(['L', 'N'], ['L\'', 'N\''], 90)),
    props: [sel('phases', 'Phases', [1, 3]), sel('max', 'Max current', [45, 65, 80, 100], 'A')], def: { phases: 1, max: 65 },
  },
  ct: {
    label: 'Current transformer (CT)', mount: 'plate', prefix: 'T', w: 50, h: 50,
    terms: () => [['P1', 0, -30], ['P2', 0, 30], ['S1', -18, 22], ['S2', 18, 22]],
    props: [sel('ratio', 'Ratio', ['50/5', '100/5', '200/5', '400/5', '800/5'])], def: { ratio: '100/5' },
  },
  // ============================================================ sensors & field switches
  limitsw: {
    label: 'Limit switch', mount: 'field', prefix: 'B', w: 50, h: 70,
    terms: () => [['13', -14, 40], ['14', -5, 40], ['21', 5, 40], ['22', 14, 40]], props: [bool('act', 'Actuated')], def: { act: false },
  },
  prox: {
    label: 'Proximity sensor (PNP, 3-wire)', mount: 'field', prefix: 'B', w: 30, h: 80,
    terms: () => [['BN', -8, 44], ['BU', 0, 44], ['BK', 8, 44]], props: [bool('act', 'Target present')], def: { act: false },
  },
  tank: {
    label: 'Tank with float switches', mount: 'field', prefix: 'TK', w: 140, h: 180,
    terms: () => [['LO1', -60, 98], ['LO2', -44, 98], ['HI1', 44, 98], ['HI2', 60, 98]],
    props: [num('level', 'Level', '%', 0, 100, 1), num('inflow', 'Inflow', '%/min', 0, 100, 1), num('lo', 'Low float at', '%', 5, 50, 5), num('hi', 'High float at', '%', 50, 95, 5)],
    def: { level: 50, inflow: 20, lo: 20, hi: 80 },
  },
  switch1: {
    label: 'Light switch (one-way / two-way)', mount: 'field', prefix: 'S', w: 60, h: 60,
    terms: (p) => (p.way === 'two-way' ? [['COM', 0, 36], ['L1', -16, -36], ['L2', 16, -36]] : p.way === 'intermediate' ? [['L1', -16, 36], ['L2', 16, 36], ['L1\'', -16, -36], ['L2\'', 16, -36]] : [['COM', -12, 36], ['L1', 12, 36]]),
    props: [sel('way', 'Type', ['one-way', 'two-way', 'intermediate']), bool('on', 'Rocker down (on / position 1)')], def: { way: 'one-way', on: false },
  },
  rod: { label: 'Earth electrode (rod)', mount: 'field', prefix: 'E', w: 40, h: 120, terms: () => [['E', 0, -64]], props: [num('ra', 'Resistance to earth', 'Ω', 1, 2000, 1)], def: { ra: 60 } },
  // ============================================================ loads
  motor3: {
    label: 'Three-phase motor', mount: 'field', prefix: 'M', w: 170, h: 120,
    terms: () => [['U1', -40, 70], ['V1', -20, 70], ['W1', 0, 70], ['W2', -40, 92], ['U2', -20, 92], ['V2', 0, 92], ['PE', 30, 70]],
    props: [num('kw', 'Output', 'kW', 0.09, 400, 0.01), sel('volts', 'Rated (winding Δ / Y)', ['230Δ/400Y', '400Δ/690Y', '690Δ/1000Y']), sel('link', 'Terminal-box links', ['star (Y)', 'delta (Δ)', 'none (6 wires out)']), sel('poles', 'Speed', [2, 4, 6], '', { names: { 2: '2-pole 2900 rpm', 4: '4-pole 1450 rpm', 6: '6-pole 960 rpm' } }),
      num('pf', 'Power factor', '', 0.6, 0.95, 0.01), num('eff', 'Efficiency', '%', 60, 97, 1), num('load', 'Mechanical load', '%', 0, 150, 5), sel('lt', 'Load type', ['fan / pump', 'constant (conveyor)']), { k: 'tank', l: 'Pumps out of tank', t: 'text' }, ...cable, sel('fault', 'Hidden fault', ['none', 'L-PE short', 'winding open (U)', 'insulation 0.2 MΩ', 'bearing seized'], '', { trainer: true })],
    def: { kw: 2.2, volts: '230Δ/400Y', link: 'star (Y)', poles: 4, pf: 0.82, eff: 86, load: 80, lt: 'fan / pump', cable: 2.5, len: 20, fault: 'none', tank: '' },
  },
  motor1: {
    label: 'Single-phase motor (capacitor start)', mount: 'field', prefix: 'M', w: 140, h: 100,
    terms: () => [['L', -30, 60], ['N', -10, 60], ['PE', 20, 60]],
    props: [num('kw', 'Output', 'kW', 0.09, 3, 0.01), num('load', 'Mechanical load', '%', 0, 150, 5), { k: 'tank', l: 'Pumps out of tank', t: 'text' }, ...cable, fault],
    def: { kw: 0.75, load: 80, cable: 1.5, len: 10, fault: 'none', tank: '' },
  },
  heater1: {
    label: 'Heater (single-phase)', mount: 'field', prefix: 'E', w: 130, h: 80,
    terms: () => [['L', -30, 46], ['N', 0, 46], ['PE', 30, 46]], props: [num('kw', 'Rating', 'kW', 0.1, 12, 0.1), ...cable, fault], def: { kw: 3, cable: 2.5, len: 10, fault: 'none' },
  },
  heater3: {
    label: 'Heater (three-phase)', mount: 'field', prefix: 'E', w: 160, h: 90,
    terms: () => [['L1', -45, 52], ['L2', -15, 52], ['L3', 15, 52], ['PE', 45, 52]], props: [num('kw', 'Rating', 'kW', 1, 200, 0.5), ...cable, fault], def: { kw: 9, cable: 2.5, len: 10, fault: 'none' },
  },
  lights: {
    label: 'Lighting circuit', mount: 'field', prefix: 'E', w: 140, h: 70,
    terms: () => [['L', -30, 42], ['N', 0, 42], ['PE', 30, 42]], props: [num('n', 'Fittings', '', 1, 100, 1), num('w', 'Each', 'W', 3, 1000, 1), sel('kind', 'Type', ['LED', 'halogen', 'fluorescent']), ...cable, fault],
    def: { n: 6, w: 12, kind: 'LED', cable: 1.5, len: 25, fault: 'none' },
  },
  lamp: {
    label: 'Lamp', mount: 'field', prefix: 'E', w: 50, h: 60,
    terms: () => [['L', -10, 36], ['N', 10, 36]], props: [num('w', 'Rating', 'W', 1, 500, 1), sel('v', 'Voltage', [12, 24, 230], 'V')], def: { w: 60, v: 230 },
  },
  socket: {
    label: 'Socket circuit (radial / ring)', mount: 'field', prefix: 'X', w: 120, h: 80,
    terms: () => [['L', -30, 46], ['N', 0, 46], ['PE', 30, 46]],
    props: [num('kw', 'Plugged-in load', 'kW', 0, 7.2, 0.1), num('leak', 'Appliance earth leakage', 'mA', 0, 40, 0.5), sel('kind', 'Circuit', ['radial 20 A', 'radial 32 A', 'ring 32 A']), ...cable, fault],
    def: { kw: 1, leak: 1, kind: 'radial 20 A', cable: 2.5, len: 20, fault: 'none' },
  },
  load1: {
    label: 'Appliance (single-phase)', mount: 'field', prefix: 'E', w: 120, h: 100,
    terms: () => [['L', -30, 56], ['N', 0, 56], ['PE', 30, 56]],
    props: [{ k: 'what', l: 'What', t: 'text' }, num('kw', 'Power', 'kW', 0.01, 25, 0.01), num('pf', 'Power factor', '', 0.5, 1, 0.01), num('leak', 'Earth leakage', 'mA', 0, 30, 0.5), ...cable, fault],
    def: { what: 'Cooker', kw: 7, pf: 1, leak: 0.5, cable: 6, len: 15, fault: 'none' },
  },
  load3: {
    label: 'Appliance (three-phase)', mount: 'field', prefix: 'E', w: 140, h: 110,
    terms: () => [['L1', -45, 62], ['L2', -25, 62], ['L3', -5, 62], ['N', 15, 62], ['PE', 35, 62]],
    props: [{ k: 'what', l: 'What', t: 'text' }, num('kw', 'Power', 'kW', 0.1, 500, 0.1), num('pf', 'Power factor', '', 0.5, 1, 0.01), num('leak', 'Earth leakage', 'mA', 0, 30, 0.5), ...cable, fault],
    def: { what: 'EV charger 22 kW', kw: 22, pf: 0.99, leak: 1, cable: 6, len: 20, fault: 'none' },
  },
  // ============================================================ enclosures & mounting
  encl: {
    label: 'Enclosure', mount: 'encl', prefix: 'ENC', w: (p) => +p.ew, h: (p) => +p.eh,
    terms: () => [],
    props: [sel('kind', 'Kind', ['consumer unit', 'distribution board', 'wall cabinet (steel)', 'floor cabinet (steel)', 'junction box (plastic)']), num('ew', 'Width', 'mm', 100, 2400, 10), num('eh', 'Height', 'mm', 100, 2200, 10), num('ed', 'Depth', 'mm', 60, 800, 10), sel('ip', 'IP rating', ['IP2X', 'IP40', 'IP54', 'IP65', 'IP66'])],
    def: { kind: 'wall cabinet (steel)', ew: 600, eh: 800, ed: 250, ip: 'IP54' },
  },
  rail: { label: 'DIN rail (35 mm)', mount: 'deco', prefix: 'RL', w: (p) => +p.len, h: 35, terms: () => [], props: [num('len', 'Length', 'mm', 50, 2400, 10)], def: { len: 500 }, noName: true },
  duct: { label: 'Wiring duct (slotted trunking)', mount: 'deco', prefix: 'D', w: (p) => (p.dir === 'vertical' ? +p.size : +p.len), h: (p) => (p.dir === 'vertical' ? +p.len : +p.size), terms: () => [], props: [sel('dir', 'Direction', ['horizontal', 'vertical']), num('len', 'Length', 'mm', 50, 2400, 10), sel('size', 'Width', [25, 40, 60, 80, 100], 'mm')], def: { dir: 'horizontal', len: 500, size: 40 }, noName: true },
  note: { label: 'Label / note', mount: 'deco', prefix: 'TXT', w: 120, h: 24, terms: () => [], props: [{ k: 'text', l: 'Text', t: 'text' }], def: { text: 'Label' }, noName: true },
};

export const sizeOf = (p) => { const t = PTYPES[p.type]; const v = (x) => (typeof x === 'function' ? x(p) : x); return { w: v(t.w), h: v(t.h) }; };
export const termsOf = (p) => PTYPES[p.type].terms(p);
export const termPos = (p, name) => { const t = termsOf(p).find((x) => x[0] === name); return t ? [p.x + t[1], p.y + t[2]] : null; };

// ------------------------------------------------------------------ library tree
// Each entry is a ready-to-place preset: [folder path, label, type, props]. Folders nest with '/'.
const C = [];
const add = (folder, label, type, props = {}, hint = '') => C.push({ folder, label, type, props, hint });
// --- power sources
add('Power sources/Mains supply', 'Single-phase supply 230 V (TN-C-S)', 'supply', { phases: 1, fuse: 100, earthing: 'TN-C-S' }, 'A house supply: cut-out fuse, meter tails L, N and the PEN earth');
add('Power sources/Mains supply', 'Three-phase supply 400 V (TN-C-S)', 'supply', { phases: 3, fuse: 100 });
add('Power sources/Mains supply', 'Three-phase supply 400 V (TN-S)', 'supply', { phases: 3, earthing: 'TN-S', fuse: 200 });
add('Power sources/Mains supply', 'Single-phase supply 230 V (TT, no earth)', 'supply', { phases: 1, earthing: 'TT', fuse: 80 }, 'Rural overhead supply: you must provide your own earth rod and RCDs');
add('Power sources/Mains supply', 'Industrial supply 400 V 1000 kVA', 'supply', { phases: 3, fuse: 630, kva: 1000, earthing: 'TN-S' });
add('Power sources/Mains supply', 'Industrial supply 690 V', 'supply', { phases: 3, volts: '400/690', fuse: 630, kva: 1600, earthing: 'TN-S' });
add('Power sources/Mains supply', 'Mining / marine supply 1000 V', 'supply', { phases: 3, volts: '577/1000', fuse: 400, kva: 2000, earthing: 'TN-S' });
add('Power sources/Generators', 'Portable petrol generator 3 kVA (230 V)', 'generator', { kva: 3, phases: 1, fuelType: 'petrol', fuel: 15, neBond: false });
add('Power sources/Generators', 'Diesel standby generator 20 kVA', 'generator', { kva: 20, phases: 3, fuel: 80 });
add('Power sources/Generators', 'Diesel standby generator 60 kVA', 'generator', { kva: 60, phases: 3, fuel: 200, mode: 'auto (remote start S1-S2)' });
add('Power sources/Generators', 'Diesel generator 250 kVA', 'generator', { kva: 250, phases: 3, fuel: 800 });
add('Power sources/Generators', 'Diesel generator 500 kVA', 'generator', { kva: 500, phases: 3, fuel: 1500 });
add('Power sources/Generators', 'Gas generator 100 kVA (CHP)', 'generator', { kva: 100, phases: 3, fuelType: 'gas', fuel: 5000 });
add('Power sources/Generators', 'Generator 800 kVA 690 V', 'generator', { kva: 800, phases: 3, volts: '400/690', fuel: 2000 });
add('Power sources/Generators', 'Generator 1250 kVA 1000 V (mining)', 'generator', { kva: 1250, phases: 3, volts: '577/1000', fuel: 3000 });
add('Power sources/Solar PV', 'PV module 410 W', 'pvmod', { mod: 'm410' });
add('Power sources/Solar PV', 'PV module 450 W', 'pvmod', { mod: 'm450' });
add('Power sources/Solar PV', 'PV module 550 W bifacial', 'pvmod', { mod: 'm550' });
add('Power sources/Solar PV', 'PV module 100 W (12 V off-grid)', 'pvmod', { mod: 'm100' });
add('Power sources/Solar PV', 'PV string 10 × 410 W', 'pvstring', { mod: 'm410', n: 10 });
add('Power sources/Solar PV', 'PV string 20 × 550 W (1000 V class)', 'pvstring', { mod: 'm550', n: 18 });
add('Power sources/Solar PV', 'String inverter 3.6 kW (single-phase)', 'inverter', { kw: 3.6, phases: 1, vmax: 600, mpMin: 90, mpMax: 550, imax: 13 });
add('Power sources/Solar PV', 'String inverter 5 kW (single-phase)', 'inverter', { kw: 5, phases: 1 });
add('Power sources/Solar PV', 'String inverter 10 kW (three-phase)', 'inverter', { kw: 10, phases: 3, vmax: 1000, mpMin: 160, mpMax: 950, imax: 26 });
add('Power sources/Solar PV', 'String inverter 50 kW (three-phase)', 'inverter', { kw: 50, phases: 3, vmax: 1000, mpMin: 200, mpMax: 950, imax: 120 });
add('Power sources/Solar PV', 'Hybrid inverter 5 kW + battery', 'hybrid', {});
add('Power sources/Solar PV', 'MPPT charge controller 100/30', 'mppt', { vpv: 100, amps: 30 });
add('Power sources/Solar PV', 'MPPT charge controller 150/60', 'mppt', { vpv: 150, amps: 60 });
add('Power sources/Solar PV', 'MPPT charge controller 250/100', 'mppt', { vpv: 250, amps: 100 });
add('Power sources/Solar PV', 'Off-grid inverter 3 kW (48 V)', 'offinv', { kw: 3, vdc: 48 });
add('Power sources/Solar PV', 'Off-grid inverter 1.2 kW (12 V)', 'offinv', { kw: 1.2, vdc: 12 });
add('Power sources/Solar PV', 'PV DC isolator 1000 V', 'isolator', { poles: 2, In: 32, style: 'pv dc' });
add('Power sources/Solar PV', 'PV string fuse gPV 15 A', 'fuse', { poles: 1, ftype: 'gPV', In: 16, size: '10x38' });
add('Power sources/Solar PV', 'PV DC surge protector', 'spd', { kind: 'PV DC' });
add('Power sources/Batteries & storage', 'LiFePO4 48 V 100 Ah (5 kWh)', 'battery', { v: 51.2, ah: 100, chem: 'LiFePO4' });
add('Power sources/Batteries & storage', 'LiFePO4 48 V 200 Ah (10 kWh)', 'battery', { v: 51.2, ah: 200, chem: 'LiFePO4' });
add('Power sources/Batteries & storage', 'LiFePO4 12 V 200 Ah', 'battery', { v: 12.8, ah: 200, chem: 'LiFePO4' });
add('Power sources/Batteries & storage', 'AGM 12 V 100 Ah', 'battery', { v: 12, ah: 100, chem: 'AGM lead-acid' });
add('Power sources/Batteries & storage', 'AGM 24 V 7 Ah (panel backup)', 'battery', { v: 24, ah: 7, chem: 'AGM lead-acid', soc: 100 });
add('Power sources/Transformers', 'Control transformer 400 / 24 V 160 VA', 'xfmr1', { vp: 400, vs: 24, va: 160 });
add('Power sources/Transformers', 'Control transformer 230 / 24 V 100 VA', 'xfmr1', { vp: 230, vs: 24, va: 100 });
add('Power sources/Transformers', 'Control transformer 400 / 230 V 250 VA', 'xfmr1', { vp: 400, vs: 230, va: 250 });
add('Power sources/Transformers', 'Isolating transformer 230 / 230 V 1 kVA', 'xfmr1', { vp: 230, vs: 230, va: 1000 });
add('Power sources/Transformers', 'Site transformer 230 / 110 V 2.5 kVA', 'xfmr1', { vp: 230, vs: 110, va: 2500 });
add('Power sources/Transformers', 'Transformer 690 / 400 V 100 kVA', 'xfmr3', { vp: 690, vs: 400, kva: 100 });
add('Power sources/Transformers', 'Transformer 1000 / 400 V 250 kVA', 'xfmr3', { vp: 1000, vs: 400, kva: 250, uk: 4.5 });
add('Power sources/Transformers', 'Transformer 400 / 690 V 160 kVA (step-up)', 'xfmr3', { vp: 400, vs: 690, kva: 160 });
add('Power sources/Transformers', 'Isolating transformer 400 / 400 V 50 kVA', 'xfmr3', { vp: 400, vs: 400, kva: 50 });
add('Power sources/DC power supplies', 'PSU 24 V DC 2.5 A', 'psu', { vout: 24, amps: 2.5 });
add('Power sources/DC power supplies', 'PSU 24 V DC 5 A', 'psu', { vout: 24, amps: 5 });
add('Power sources/DC power supplies', 'PSU 24 V DC 10 A', 'psu', { vout: 24, amps: 10 });
add('Power sources/DC power supplies', 'PSU 24 V DC 20 A', 'psu', { vout: 24, amps: 20 });
add('Power sources/DC power supplies', 'PSU 12 V DC 5 A', 'psu', { vout: 12, amps: 5 });
add('Power sources/DC power supplies', 'PSU 48 V DC 10 A', 'psu', { vout: 48, amps: 10 });
// --- enclosures
add('Enclosures & mounting', 'Consumer unit (12-way, plastic)', 'encl', { kind: 'consumer unit', ew: 300, eh: 260, ed: 110, ip: 'IP40' });
add('Enclosures & mounting', 'Consumer unit (18-way, metal)', 'encl', { kind: 'consumer unit', ew: 410, eh: 260, ed: 110, ip: 'IP40' });
add('Enclosures & mounting', 'Distribution board TP&N (12-way)', 'encl', { kind: 'distribution board', ew: 450, eh: 600, ed: 120, ip: 'IP40' });
add('Enclosures & mounting', 'Wall cabinet 400 × 500', 'encl', { ew: 400, eh: 500, ed: 200 });
add('Enclosures & mounting', 'Wall cabinet 600 × 800', 'encl', { ew: 600, eh: 800, ed: 250 });
add('Enclosures & mounting', 'Wall cabinet 800 × 1000', 'encl', { ew: 800, eh: 1000, ed: 300 });
add('Enclosures & mounting', 'Floor cabinet 800 × 2000', 'encl', { kind: 'floor cabinet (steel)', ew: 800, eh: 2000, ed: 600 });
add('Enclosures & mounting', 'Floor cabinet 1200 × 2000 (two doors)', 'encl', { kind: 'floor cabinet (steel)', ew: 1200, eh: 2000, ed: 600 });
add('Enclosures & mounting', 'Junction box (IP66)', 'encl', { kind: 'junction box (plastic)', ew: 200, eh: 150, ed: 90, ip: 'IP66' });
add('Enclosures & mounting', 'DIN rail', 'rail', {});
add('Enclosures & mounting', 'Wiring duct (horizontal)', 'duct', {});
add('Enclosures & mounting', 'Wiring duct (vertical)', 'duct', { dir: 'vertical', len: 600 });
add('Enclosures & mounting', 'Label / note', 'note', {});
// --- isolation & switching
add('Isolation & switching', 'Main switch 100 A 2-pole', 'isolator', { poles: 2, In: 100 });
add('Isolation & switching', 'Main switch 100 A 4-pole', 'isolator', { poles: 4, In: 100 });
add('Isolation & switching', 'Isolator 32 A 3-pole', 'isolator', { poles: 3, In: 32 });
add('Isolation & switching', 'Rotary isolator 63 A 3-pole (door)', 'isolator', { poles: 3, In: 63, style: 'rotary' });
add('Isolation & switching', 'Rotary isolator 125 A 4-pole (door)', 'isolator', { poles: 4, In: 125, style: 'rotary' });
add('Isolation & switching', 'Changeover switch I-0-II 4-pole', 'changeover', {});
add('Isolation & switching', 'Changeover switch I-0-II single-phase', 'changeover', { phases: 1, In: 63 });
add('Isolation & switching', 'Automatic transfer switch 100 A', 'ats', {});
add('Isolation & switching', 'Automatic transfer switch 400 A', 'ats', { In: 400 });
add('Isolation & switching', 'Fused switch-disconnector (NH00)', 'fuse', { poles: 3, size: 'NH00', In: 100 });
// --- protection
for (const [poles, nm] of [[1, '1-pole'], ['1N', '1P+N'], [2, '2-pole'], [3, '3-pole'], [4, '4-pole']]) add('Protection/Circuit breakers (MCB)', `MCB ${nm}`, 'mcb', { poles, curve: poles === 3 || poles === 4 ? 'C' : 'B', In: poles === 3 || poles === 4 ? 32 : 16 });
add('Protection/Circuit breakers (MCB)', 'MCB 1-pole B6 (lighting)', 'mcb', { poles: 1, curve: 'B', In: 6 });
add('Protection/Circuit breakers (MCB)', 'MCB 1-pole B32 (sockets)', 'mcb', { poles: 1, curve: 'B', In: 32 });
add('Protection/Circuit breakers (MCB)', 'MCB 1-pole B40 (shower)', 'mcb', { poles: 1, curve: 'B', In: 40 });
add('Protection/Circuit breakers (MCB)', 'MCB 3-pole D16 (motors / transformers)', 'mcb', { poles: 3, curve: 'D', In: 16, icn: 10 });
add('Protection/Circuit breakers (MCB)', 'MCB 2-pole C2 (control circuit)', 'mcb', { poles: 2, curve: 'C', In: 2, icn: 10 });
add('Protection/RCDs & RCBOs', 'RCD 2-pole 63 A 30 mA Type A', 'rcd', { poles: 2 });
add('Protection/RCDs & RCBOs', 'RCD 4-pole 40 A 30 mA Type A', 'rcd', { poles: 4, In: 40 });
add('Protection/RCDs & RCBOs', 'RCD 2-pole 100 A 100 mA S (time-delayed)', 'rcd', { poles: 2, In: 100, idn: 100, delay: 'S (time-delayed)' });
add('Protection/RCDs & RCBOs', 'RCD 4-pole 63 A 30 mA Type B (EV, VSD)', 'rcd', { poles: 4, In: 63, rtype: 'B' });
add('Protection/RCDs & RCBOs', 'RCD 4-pole 300 mA S (fire protection)', 'rcd', { poles: 4, In: 100, idn: 300, delay: 'S (time-delayed)' });
add('Protection/RCDs & RCBOs', 'RCBO B32 30 mA', 'rcbo', { In: 32 });
add('Protection/RCDs & RCBOs', 'RCBO B16 30 mA', 'rcbo', { In: 16 });
add('Protection/RCDs & RCBOs', 'RCBO B6 30 mA (lighting)', 'rcbo', { In: 6 });
add('Protection/RCDs & RCBOs', 'RCBO B40 30 mA (shower)', 'rcbo', { In: 40 });
add('Protection/Fuses', 'Fuse carrier 10×38 1-pole', 'fuse', { poles: 1 });
add('Protection/Fuses', 'Fuse carrier 10×38 3-pole', 'fuse', { poles: 3, In: 16 });
add('Protection/Fuses', 'Fuse carrier 14×51 3-pole aM (motor)', 'fuse', { poles: 3, size: '14x51', ftype: 'aM', In: 25 });
add('Protection/Fuses', 'Fuse carrier 22×58 3-pole 100 A', 'fuse', { poles: 3, size: '22x58', In: 100 });
add('Protection/Fuses', 'NH fuse switch NH1 250 A', 'fuse', { poles: 3, size: 'NH1', In: 250 });
add('Protection/Fuses', 'NH fuse switch NH3 630 A', 'fuse', { poles: 3, size: 'NH3', In: 630 });
add('Protection/Fuses', 'PV fuse gPV 15 A (1000 V DC)', 'fuse', { poles: 1, ftype: 'gPV', In: 16 });
add('Protection/MCCB & ACB', 'MCCB 160 A 3-pole', 'mccb', { frame: 160 });
add('Protection/MCCB & ACB', 'MCCB 250 A 4-pole', 'mccb', { frame: 250, poles: 4 });
add('Protection/MCCB & ACB', 'MCCB 630 A 3-pole', 'mccb', { frame: 630, icn: 50 });
add('Protection/MCCB & ACB', 'Air circuit breaker (ACB) 1600 A', 'mccb', { frame: 1600, icn: 65, poles: 4 });
add('Protection/MCCB & ACB', 'Air circuit breaker (ACB) 4000 A', 'mccb', { frame: 4000, icn: 100, poles: 4 });
add('Protection/Motor protection', 'Motor protection breaker 4–6.3 A', 'mpcb', { range: '4-6.3', ie: 5 });
add('Protection/Motor protection', 'Motor protection breaker 9–14 A', 'mpcb', { range: '9-14', ie: 11 });
add('Protection/Motor protection', 'Motor protection breaker 24–32 A', 'mpcb', { range: '24-32', ie: 28 });
add('Protection/Motor protection', 'Overload relay 5.5–8 A', 'olr', { range: '5.5-8', ie: 7 });
add('Protection/Motor protection', 'Overload relay 9–13 A', 'olr', { range: '9-13', ie: 11 });
add('Protection/Motor protection', 'Overload relay 17–25 A', 'olr', { range: '17-25', ie: 20 });
add('Protection/Motor protection', 'Overload relay 55–70 A', 'olr', { range: '55-70', ie: 60 });
add('Protection/Motor protection', 'Phase monitoring relay', 'phrelay', {});
add('Protection/Surge protection', 'SPD Type 2 single-phase', 'spd', { kind: 'Type 2', poles: '1N' });
add('Protection/Surge protection', 'SPD Type 1+2 three-phase', 'spd', { kind: 'Type 1+2', poles: 4 });
add('Protection/Surge protection', 'SPD PV DC 1000 V', 'spd', { kind: 'PV DC' });
// --- distribution
add('Distribution & terminals', 'Busbar 3P+N 250 A', 'busbar', {});
add('Distribution & terminals', 'Busbar 3P+N 630 A (8 taps)', 'busbar', { ways: 8, In: 630 });
add('Distribution & terminals', 'Comb busbar 1-phase 6-way', 'comb', {});
add('Distribution & terminals', 'Comb busbar 1-phase 12-way', 'comb', { ways: 12 });
add('Distribution & terminals', 'Comb busbar 3-phase 12-pin', 'comb', { phases: 3, ways: 12 });
add('Distribution & terminals', 'Neutral bar 8-way', 'nbar', {});
add('Distribution & terminals', 'Neutral bar 16-way', 'nbar', { ways: 16 });
add('Distribution & terminals', 'Earth bar 8-way', 'ebar', {});
add('Distribution & terminals', 'Earth bar 16-way', 'ebar', { ways: 16 });
add('Distribution & terminals', 'Terminal block 2.5 mm² (grey)', 'tb', {});
add('Distribution & terminals', 'Terminal block 4 mm² (grey)', 'tb', { size: 4 });
add('Distribution & terminals', 'Terminal block 16 mm² (grey)', 'tb', { size: 16 });
add('Distribution & terminals', 'Terminal block 35 mm² (grey)', 'tb', { size: 35 });
add('Distribution & terminals', 'Neutral terminal (blue)', 'tb', { kind: 'neutral (blue)' });
add('Distribution & terminals', 'Earth terminal (green / yellow)', 'tb', { kind: 'earth (PE)' });
add('Distribution & terminals', 'Fused terminal 5×20', 'tb', { kind: 'fuse 5×20' });
add('Distribution & terminals', 'Disconnect (knife) terminal', 'tb', { kind: 'disconnect' });
add('Distribution & terminals', 'Terminal strip 10-way', 'tstrip', {});
add('Distribution & terminals', 'Terminal strip 20-way', 'tstrip', { ways: 20 });
// --- control
add('Control/Contactors', 'Contactor 9 A, 230 V AC coil', 'contactor', { amps: 9 });
add('Control/Contactors', 'Contactor 9 A, 24 V DC coil', 'contactor', { amps: 9, coil: '24 V DC' });
add('Control/Contactors', 'Contactor 18 A, 24 V AC coil', 'contactor', { amps: 18, coil: '24 V AC' });
add('Control/Contactors', 'Contactor 32 A, 230 V AC coil', 'contactor', { amps: 32 });
add('Control/Contactors', 'Contactor 65 A, 230 V AC coil', 'contactor', { amps: 65 });
add('Control/Contactors', 'Contactor 150 A, 230 V AC coil', 'contactor', { amps: 150 });
add('Control/Contactors', 'Modular contactor 25 A 2NO', 'modcont', {});
add('Control/Contactors', 'Modular contactor 40 A 4NO', 'modcont', { poles: 4, amps: 40 });
add('Control/Relays', 'Interface relay 24 V DC, 1 CO', 'relay', {});
add('Control/Relays', 'Interface relay 24 V DC, 2 CO', 'relay', { co: 2 });
add('Control/Relays', 'Interface relay 230 V AC, 2 CO', 'relay', { coil: '230 V AC', co: 2 });
add('Control/Relays', 'Impulse relay (latching)', 'impulse', {});
add('Control/Relays', 'Solid-state relay 25 A', 'ssr', {});
add('Control/Timers & clocks', 'Time relay: on-delay', 'timer', { fn: 'on-delay' });
add('Control/Timers & clocks', 'Time relay: off-delay', 'timer', { fn: 'off-delay' });
add('Control/Timers & clocks', 'Time relay: flasher', 'timer', { fn: 'flasher', t: 1 });
add('Control/Timers & clocks', 'Time relay: star-delta', 'timer', { fn: 'star-delta', t: 6 });
add('Control/Timers & clocks', 'Time switch (24 h)', 'timeswitch', {});
add('Control/Timers & clocks', 'Twilight switch', 'twilight', {});
add('Control/Timers & clocks', 'Staircase timer', 'stair', {});
add('Control/Logic & PLC', 'Smart relay / mini PLC 8 in 4 out', 'plc', {});
add('Control/Logic & PLC', 'Panel thermostat', 'thermostat', {});
// --- motor control
add('Motor control', 'Variable speed drive 0.75 kW (230 V in)', 'vfd', { kw: 0.75, inph: 1 });
add('Motor control', 'Variable speed drive 4 kW', 'vfd', { kw: 4 });
add('Motor control', 'Variable speed drive 22 kW', 'vfd', { kw: 22 });
add('Motor control', 'Variable speed drive 90 kW', 'vfd', { kw: 90 });
add('Motor control', 'Soft starter 15 kW', 'soft', {});
add('Motor control', 'Soft starter 75 kW', 'soft', { kw: 75 });
add('Motor control', 'Motor protection breaker 4–6.3 A', 'mpcb', { range: '4-6.3', ie: 5 });
add('Motor control', 'Contactor 9 A, 230 V AC coil', 'contactor', { amps: 9 });
add('Motor control', 'Overload relay 5.5–8 A', 'olr', { range: '5.5-8', ie: 7 });
add('Motor control', 'Time relay: star-delta', 'timer', { fn: 'star-delta', t: 6 });
add('Motor control', 'Power factor capacitor 10 kvar', 'capbank', {});
// --- door
for (const [col, txt, c] of [['green', 'START', 'NO'], ['red', 'STOP', 'NC'], ['black', 'JOG', 'NO'], ['blue', 'RESET', 'NO'], ['yellow', 'TEST', 'NO'], ['white', 'ON', 'NO']]) add('Door & operator devices/Push buttons', `Push button ${col} (${c}) ${txt}`, 'pb', { col, contact: c, text: txt });
add('Door & operator devices/Push buttons', 'Illuminated push button green (NO)', 'pb', { col: 'green', contact: 'NO', lit: true, text: 'START' });
add('Door & operator devices/Push buttons', 'Emergency stop (latching, 2 NC)', 'estop', {});
add('Door & operator devices/Switches', 'Selector switch 0 – I', 'selector', {});
add('Door & operator devices/Switches', 'Selector switch HAND – OFF – AUTO', 'selector', { pos: 3, at: 1 });
add('Door & operator devices/Switches', 'Key switch 0 – I', 'selector', { key: true });
add('Door & operator devices/Switches', 'Speed potentiometer 10 kΩ', 'pot', {});
for (const [col, t] of [['green', 'RUN'], ['red', 'TRIP'], ['amber', 'FAULT'], ['white', 'SUPPLY ON'], ['blue', 'RESET']]) add('Door & operator devices/Pilot lights', `Pilot light ${col} 230 V`, 'pilot', { col, text: t });
add('Door & operator devices/Pilot lights', 'Pilot light green 24 V', 'pilot', { col: 'green', v: 24 });
add('Door & operator devices/Pilot lights', 'Pilot light red 24 V', 'pilot', { col: 'red', v: 24, text: 'TRIP' });
add('Door & operator devices/Signal & meters', 'Signal tower R/A/G 24 V', 'stack', {});
add('Door & operator devices/Signal & meters', 'Buzzer 24 V', 'buzzer', {});
add('Door & operator devices/Signal & meters', 'Panel ammeter (direct)', 'ammeter', {});
add('Door & operator devices/Signal & meters', 'Panel ammeter 100/5 (with CT)', 'ammeter', { ct: '100/5' });
add('Door & operator devices/Signal & meters', 'Panel voltmeter 500 V', 'voltmeter', {});
add('Door & operator devices/Signal & meters', 'Hour meter', 'hourmeter', {});
// --- metering
add('Metering', 'kWh meter single-phase', 'meter', {});
add('Metering', 'kWh meter three-phase', 'meter', { phases: 3, max: 80 });
add('Metering', 'Current transformer 100/5', 'ct', {});
add('Metering', 'Current transformer 400/5', 'ct', { ratio: '400/5' });
add('Metering', 'Panel ammeter 100/5', 'ammeter', { ct: '100/5' });
add('Metering', 'Panel voltmeter 500 V', 'voltmeter', {});
// --- sensors
add('Sensors & field switches', 'Limit switch (1 NO + 1 NC)', 'limitsw', {});
add('Sensors & field switches', 'Proximity sensor PNP', 'prox', {});
add('Sensors & field switches', 'Tank with low / high floats', 'tank', {});
add('Sensors & field switches', 'Light switch one-way', 'switch1', {});
add('Sensors & field switches', 'Light switch two-way', 'switch1', { way: 'two-way' });
add('Sensors & field switches', 'Intermediate switch', 'switch1', { way: 'intermediate' });
// --- loads
const motor = (kw, extra = {}) => ({ kw, ...extra });
for (const kw of [0.37, 0.75, 1.5, 2.2, 4, 7.5, 11, 15, 22, 37, 55, 75, 110, 160, 250]) add('Loads/Motors (three-phase)', `Motor ${kw} kW`, 'motor3', motor(kw, kw >= 7.5 ? { volts: '400Δ/690Y', link: 'delta (Δ)', cable: kw >= 55 ? 50 : kw >= 22 ? 16 : 6, pf: 0.86, eff: kw >= 55 ? 95 : 92 } : { pf: kw < 1 ? 0.75 : 0.82, eff: kw < 1 ? 75 : 85 }));
add('Loads/Motors (three-phase)', 'Motor 75 kW 690 V', 'motor3', { kw: 75, volts: '690Δ/1000Y', link: 'delta (Δ)', cable: 25, pf: 0.87, eff: 95 });
add('Loads/Motors (three-phase)', 'Motor 200 kW 1000 V (mining)', 'motor3', { kw: 200, volts: '690Δ/1000Y', link: 'star (Y)', cable: 70, pf: 0.88, eff: 96 });
add('Loads/Motors (single-phase)', 'Motor 0.37 kW single-phase', 'motor1', { kw: 0.37 });
add('Loads/Motors (single-phase)', 'Pump 0.75 kW single-phase', 'motor1', { kw: 0.75 });
add('Loads/Motors (single-phase)', 'Compressor 2.2 kW single-phase', 'motor1', { kw: 2.2, cable: 2.5 });
add('Loads/Heating', 'Heater 3 kW', 'heater1', {});
add('Loads/Heating', 'Immersion heater 3 kW', 'heater1', { kw: 3 });
add('Loads/Heating', 'Panel heater 100 W', 'heater1', { kw: 0.1, cable: 1, len: 1 });
add('Loads/Heating', 'Electric shower 9.5 kW', 'load1', { what: 'Electric shower', kw: 9.5, cable: 10, len: 12 });
add('Loads/Heating', 'Heater 9 kW three-phase', 'heater3', {});
add('Loads/Heating', 'Process heater 60 kW three-phase', 'heater3', { kw: 60, cable: 25 });
add('Loads/Lighting', 'Lighting circuit 6 × 12 W LED', 'lights', {});
add('Loads/Lighting', 'Warehouse high-bays 20 × 150 W', 'lights', { n: 20, w: 150, cable: 2.5, len: 60 });
add('Loads/Lighting', 'Floodlight 2 × 200 W', 'lights', { n: 2, w: 200, len: 30 });
add('Loads/Lighting', 'Lamp 230 V 60 W', 'lamp', {});
add('Loads/Lighting', 'Lamp 24 V 5 W', 'lamp', { v: 24, w: 5 });
add('Loads/Sockets & appliances', 'Socket radial 20 A', 'socket', {});
add('Loads/Sockets & appliances', 'Socket ring 32 A', 'socket', { kind: 'ring 32 A', kw: 3 });
add('Loads/Sockets & appliances', 'Cooker 7 kW', 'load1', {});
add('Loads/Sockets & appliances', 'Kettle 3 kW', 'load1', { what: 'Kettle', kw: 3, cable: 1.5, len: 2 });
add('Loads/Sockets & appliances', 'Server rack 2 kW (IT)', 'load1', { what: 'Server rack', kw: 2, pf: 0.98, leak: 3.5, cable: 2.5, len: 10 });
add('Loads/Sockets & appliances', 'Welder 400 V 15 kVA', 'load3', { what: 'Welder', kw: 9, pf: 0.6, cable: 4 });
add('Loads/EV & heat pumps', 'EV charger 7.4 kW (single-phase)', 'load1', { what: 'EV charger 7 kW', kw: 7.4, pf: 0.99, leak: 1, cable: 6, len: 15 });
add('Loads/EV & heat pumps', 'EV charger 22 kW (three-phase)', 'load3', {});
add('Loads/EV & heat pumps', 'Heat pump 8 kW', 'load1', { what: 'Heat pump', kw: 3.2, pf: 0.95, cable: 4, len: 15 });
add('Loads/EV & heat pumps', 'Air-conditioning 12 kW (three-phase)', 'load3', { what: 'Air-con', kw: 4.5, pf: 0.92, cable: 2.5 });
// --- earthing
add('Earthing', 'Earth electrode (rod)', 'rod', {});
add('Earthing', 'Earth bar 8-way', 'ebar', {});
add('Earthing', 'Earth terminal (green / yellow)', 'tb', { kind: 'earth (PE)' });
export const CATALOG = C;

// folder tree for the library: {name, folders: Map, items: []}
export function catalogTree(filter = '') {
  const q = filter.trim().toLowerCase();
  const root = { name: '', folders: new Map(), items: [] };
  for (const it of C) {
    if (q && !`${it.label} ${it.folder} ${PTYPES[it.type].label}`.toLowerCase().includes(q)) continue;
    let node = root;
    for (const f of it.folder.split('/')) { if (!node.folders.has(f)) node.folders.set(f, { name: f, folders: new Map(), items: [] }); node = node.folders.get(f); }
    node.items.push(it);
  }
  return root;
}
export const countTree = (n) => n.items.length + [...n.folders.values()].reduce((a, f) => a + countTree(f), 0);

// a new part from a catalogue entry
export function makePart(entry, x, y) {
  const T = PTYPES[entry.type];
  return { type: entry.type, x, y, ...JSON.parse(JSON.stringify(T.def)), ...JSON.parse(JSON.stringify(entry.props || {})), preset: entry.label };
}
