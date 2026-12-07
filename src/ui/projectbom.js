// One parts list for the whole project: network / homelab devices, panel parts and circuit
// components, each matched to its Product Library entry so prices, power and rack space come from
// one place (and carry its source label — built-in items are estimates).
import { productBom, SOURCES } from '../core/products.js';

function group(lines) {
  const m = new Map();
  for (const l of lines) {
    const k = l.product ? l.product.id : `?${l.name}`;
    const g = m.get(k) || { product: l.product, name: l.product?.name || l.name, qty: 0, refs: [] };
    g.qty += 1; if (l.ref) g.refs.push(l.ref); m.set(k, g);
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function projectBom(doc, lib) {
  const e = doc?.electronics || {}, all = lib.all();
  const byId = new Map(all.map((p) => [p.id, p]));
  const sections = [];
  const net = e.network?.devices || [];
  if (net.length) {
    const lines = net.filter((d) => d.type !== 'internet').map((d) => ({ product: byId.get(`net:${d.type}`) || null, name: d.type, ref: d.name || d.label || '' }));
    sections.push({ id: 'network', title: 'Network & IT', lines: group(lines) });
  }
  const pw = e.power?.parts || [];
  if (pw.length) {
    const powerItems = all.filter((p) => p.place?.kind === 'power');
    const find = (p) => powerItems.find((x) => x.place.type === p.preset) || powerItems.find((x) => x.id.startsWith(`power:${p.type}:`)) || null;
    sections.push({ id: 'power', title: 'Electrical panel', lines: group(pw.map((p) => ({ product: find(p), name: p.preset || p.type, ref: p.name }))) });
  }
  const cp = e.circuit?.parts || [];
  if (cp.length) {
    const lines = cp.filter((p) => !['ground', 'vcc', 'voltmeter', 'ammeter', 'scope'].includes(p.type)).map((p) => ({ product: byId.get(`circuit:${p.type}:${p.value}`) || byId.get(`circuit:${p.type}`) || null, name: p.type, ref: p.name }));
    if (lines.length) sections.push({ id: 'circuit', title: 'Electronic components', lines: group(lines) });
  }
  const flat = sections.flatMap((s) => s.lines);
  const totals = productBom(flat.filter((l) => l.product));
  totals.unmatched = flat.filter((l) => !l.product).reduce((s, l) => s + l.qty, 0);
  totals.sources = {};
  for (const l of flat) if (l.product) totals.sources[l.product.source] = (totals.sources[l.product.source] || 0) + l.qty;
  return { sections, totals };
}

const q = (v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
export function bomCSV(bom) {
  const rows = [['Section', 'Item', 'Maker', 'Model', 'Qty', 'Unit price (GBP)', 'Line price (GBP)', 'Power each (W)', 'Rack U each', 'Source', 'References']];
  for (const s of bom.sections) for (const l of s.lines) {
    const p = l.product || {};
    rows.push([s.title, l.name, p.maker || '', p.model || '', l.qty, p.priceGBP ?? '', p.priceGBP != null ? +(p.priceGBP * l.qty).toFixed(2) : '', p.powerW ?? '', p.rackU ?? '', p.source ? SOURCES[p.source]?.label || p.source : 'not in library', l.refs.join(' ')]);
  }
  return rows.map((r) => r.map(q).join(',')).join('\n');
}
