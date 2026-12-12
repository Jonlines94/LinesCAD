// Built-in product providers: LinesCAD's own generic parts from the network / homelab, power
// panel and circuit catalogues, presented through the product-library interface. Every item is
// labelled "estimate": typical figures for a generic product, not a manufacturer's datasheet.
import { NET_TYPES } from './netmodel.js';
import { power, rackSize, devDims, labBom, defaultHw, isComputer, CPUS, DISKS } from './homelab.js';
import { CATALOG, PTYPES } from './powerparts.js';
import { PARTS, MODELS } from './circmodel.js';
import { ProductLibrary } from '../core/products.js';

const PROP_LABEL = { phases: 'Phases', volts: 'Voltage', fuse: 'Supply fuse', kva: 'Rating', earthing: 'Earthing', In: 'Rated current', curve: 'Trip curve', poles: 'Poles', idn: 'Residual trip', kw: 'Power', pf: 'Power factor', cable: 'Cable', len: 'Cable length', vp: 'Primary', vs: 'Secondary', va: 'Rating', icn: 'Breaking capacity', coil: 'Coil', kind: 'Kind', leak: 'Earth leakage', range: 'Setting range', ir: 'Setting', wp: 'Peak power', vmax: 'Max voltage', n: 'Modules in string', kwh: 'Capacity' };
const PROP_UNIT = { fuse: 'A', kva: 'kVA', In: 'A', idn: 'mA', kw: 'kW', cable: 'mm²', len: 'm', vp: 'V', vs: 'V', va: 'VA', icn: 'kA', leak: 'mA', ir: 'A', wp: 'W', vmax: 'V', kwh: 'kWh' };

const base = (o) => ({ maker: 'Generic', model: '', desc: '', specs: [], priceGBP: null, powerW: null, powerMaxW: null, weightKg: null, rackU: null, dims: null, datasheet: null, checked: null, supplier: null, sku: null, source: 'estimate', ...o });

function netProducts() {
  const out = [];
  for (const [type, t] of Object.entries(NET_TYPES)) {
    if (type === 'internet') continue;
    const d = { id: 'p', type };
    if (isComputer(d)) { try { d.hw = defaultHw(type); } catch { /* none */ } }
    let pw = null, price = null, u = null, dims = null;
    try { pw = power(d); } catch { /* not modelled */ }
    try { price = labBom({ devices: [d], links: [] }).reduce((s, r) => s + (+r[2] || 0), 0) || null; } catch { /* unpriced */ }
    try { const s = rackSize(d); u = s.u || null; } catch { /* not rack gear */ }
    try { dims = devDims(d); } catch { /* no size */ }
    const specs = [];
    if (t.ports) specs.push(['RJ45 ports', String(t.ports), ''], ['RJ45 speed', String(t.speed || 1000), 'Mb/s']);
    if (t.sfp) specs.push(['SFP cages', String(t.sfp), ''], ['SFP speed', String(t.sfpSpeed || 1000), 'Mb/s']);
    if (t.poe) specs.push(['PoE budget', String(t.poe.budget), 'W'], ['PoE standard', `802.3${t.poe.std}`, '']);
    if (t.pd) specs.push(['Powered by PoE', `802.3${t.pd.std}, ${t.pd.w} W`, '']);
    if (t.managed) specs.push(['Managed', 'yes', '']);
    if (t.wan && t.isp) specs.push(['Typical speed (varies)', String(t.isp), 'Mb/s'], ['Typical added latency', String(t.wanMs ?? 12), 'ms']);
    if (t.cgnat) specs.push(['Public IPv4', 'shared (CGNAT) — no inbound port forwards', '']);
    if (t.failover) specs.push(['Dual WAN', 'fails over to the next line', '']);
    if (t.wlan || t.ap) specs.push(['Wi-Fi', t.wlan || 'yes', '']);
    if (d.hw?.cpu && CPUS[d.hw.cpu]) specs.push(['CPU', CPUS[d.hw.cpu].label, '']);
    if (d.hw?.ram) specs.push(['RAM', String(d.hw.ram), 'GB']);
    if (d.hw?.disks?.length) specs.push(['Storage', d.hw.disks.map((k) => `${DISKS[k.type]?.label || k.type} ${k.gb} GB`).join(', '), '']);
    out.push(base({
      id: `net:${type}`, provider: 'builtin-net', name: t.label, cat: ['Network & IT', t.cat || 'Other'],
      desc: t.sat ? 'Generic low-earth-orbit satellite dish (Starlink-type). Speed, latency and power are typical estimates and vary with location, plan and a clear view of the sky.' : t.wan && t.backup ? 'Generic mobile-network router used as a backup Internet line. Speed depends on signal and plan.' : 'Generic device used by the network designer, homelab simulator and 3D rack.',
      specs, priceGBP: price, powerW: pw ? +(+pw.typ).toFixed(1) : null, powerMaxW: pw ? +(+pw.max).toFixed(1) : null,
      rackU: u, dims: dims ? dims.map((x) => Math.round(x)) : null, place: { kind: 'net', type },
    }));
  }
  return out;
}

function powerProducts() {
  const seen = new Map();
  return CATALOG.map((it) => {
    let id = `power:${it.type}:${it.label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`; const n = (seen.get(id) || 0) + 1; seen.set(id, n); if (n > 1) id += `-${n}`;
    const T = PTYPES[it.type]; const pr = { ...(T.def || {}), ...(it.props || {}) };
    const specs = [['Device', T.label, '']];
    for (const [k, v] of Object.entries(pr)) if (PROP_LABEL[k] && v !== '' && v != null && typeof v !== 'object') specs.push([PROP_LABEL[k] || k, String(v), PROP_UNIT[k] || '']);
    const kw = typeof pr.kw === 'number' ? pr.kw : null;
    return base({
      id, provider: 'builtin-power', name: it.label, cat: ['Electrical panels', ...it.folder.split('/')],
      desc: it.hint || `Generic ${T.label.toLowerCase()} for the power & control panel designer.`, specs,
      powerW: /^load/.test(it.type) && kw != null ? kw * 1000 : null, place: { kind: 'power', type: it.label, n },
    });
  });
}

function circuitProducts() {
  const out = [];
  for (const [type, t] of Object.entries(PARTS)) {
    const specs = [['Default value', `${t.value || '—'}${t.unit && t.value ? ` ${t.unit}` : ''}`, ''], ...(t.pins ? [['Pins', String(t.pins.length), '']] : [])];
    for (const [k, v] of Object.entries(t.extra || {})) if (typeof v !== 'object') specs.push([k, String(v), '']);
    out.push(base({ id: `circuit:${type}`, provider: 'builtin-circuit', name: t.label, cat: ['Electronic components', t.cat || 'Other'], desc: 'Generic part for the circuit simulator.', specs, place: { kind: 'circuit', type } }));
    for (const [model, m] of Object.entries(t.models ? MODELS[t.models] || {} : {})) {
      const ms = Object.entries(m).filter(([k]) => ['imax', 'vr', 'bv', 'pmax', 'icmax', 'vceo', 'beta', 'desc', 'vds', 'idmax', 'vth', 'rds'].includes(k)).map(([k, v]) => [{ imax: 'Max current', vr: 'Reverse voltage', bv: 'Zener voltage', pmax: 'Max power', icmax: 'Max collector current', vceo: 'Vceo', beta: 'Gain (β)', desc: 'Type', vds: 'Vds max', idmax: 'Id max', vth: 'Gate threshold', rds: 'Rds(on)' }[k], String(v), { imax: 'A', vr: 'V', bv: 'V', pmax: 'W', icmax: 'A', vceo: 'V', vds: 'V', idmax: 'A', vth: 'V', rds: 'Ω' }[k] || '']);
      out.push(base({ id: `circuit:${type}:${model}`, provider: 'builtin-circuit', name: `${t.label} ${model}`, model, cat: ['Electronic components', t.cat || 'Other'], desc: 'Simulation model with typical ratings for this common part number. Check the datasheet of the part you buy.', specs: ms, place: { kind: 'circuit', type } }));
    }
  }
  return out;
}

const memo = (fn) => { let v; return () => (v ||= fn()); };
export const BUILTIN_PROVIDERS = [
  { id: 'builtin-net', name: 'LinesCAD network & IT parts', kind: 'builtin', list: memo(netProducts) },
  { id: 'builtin-power', name: 'LinesCAD electrical panel parts', kind: 'builtin', list: memo(powerProducts) },
  { id: 'builtin-circuit', name: 'LinesCAD electronic components', kind: 'builtin', list: memo(circuitProducts) },
];

const KEY = 'linescad.products';
export const localStore = { load() { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } }, save(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* storage off */ } } };
export const makeLibrary = (store = localStore) => new ProductLibrary(BUILTIN_PROVIDERS, store);
