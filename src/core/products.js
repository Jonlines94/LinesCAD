// Product library engine (pure ES module, no DOM). Products come from providers:
//   builtin  — LinesCAD's own generic parts (typical figures, labelled "estimate")
//   supplier — catalogue files the user imports (JSON or CSV) from a supplier they have rights to use
//   user     — products the user types in; marked "verified" only with a datasheet reference + date
// Nothing here fetches or scrapes the web. A future online provider implements the same
// interface ({id, name, kind, list()}) and labels its own data.

export const SOURCES = {
  verified: { label: 'Verified', note: 'Checked by the user against the manufacturer datasheet (reference and date recorded).' },
  supplier: { label: 'Supplier', note: 'From a supplier catalogue file you imported. Check it against the datasheet before relying on it.' },
  user: { label: 'User', note: 'Entered by a user. Not checked against a datasheet.' },
  estimate: { label: 'Estimate', note: 'Typical figures for a generic product of this kind — not a specific manufacturer specification.' },
};

const num = (x) => (x === '' || x == null || Number.isNaN(+x) ? null : +x);
const str = (x) => (x == null ? '' : String(x).trim());
const slug = (s) => str(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'item';

// --------------------------------------------------------------- validation
export function validateProduct(p) {
  const e = [];
  if (!str(p.name)) e.push('A name is required.');
  if (str(p.name).length > 160) e.push('The name is too long (160 characters at most).');
  for (const k of ['priceGBP', 'powerW', 'powerMaxW', 'weightKg', 'rackU']) if (p[k] != null && (!Number.isFinite(p[k]) || p[k] < 0)) e.push(`${k} must be a number of zero or more.`);
  if (p.rackU != null && (p.rackU > 60 || (p.rackU * 2) % 1)) e.push('Rack units must be between 0 and 60, in steps of 0.5.');
  if (p.dims && (!Array.isArray(p.dims) || p.dims.length !== 3 || p.dims.some((x) => !Number.isFinite(x) || x < 0))) e.push('Dimensions must be three sizes in mm (width, height, depth).');
  if (p.datasheet && !/^https:\/\/[^\s]+$/i.test(p.datasheet)) e.push('The datasheet link must start with https://.');
  if (!SOURCES[p.source]) e.push('Unknown data source.');
  if (p.source === 'verified' && (!p.datasheet || !/^\d{4}-\d{2}-\d{2}$/.test(p.checked || ''))) e.push('A verified product needs a datasheet link and the date it was checked (YYYY-MM-DD).');
  if (p.specs && !Array.isArray(p.specs)) e.push('Specs must be a list.');
  return e;
}

// a clean product from loose input (form or import); unknown keys are dropped
export function normalise(raw, defaults = {}) {
  const p = {
    id: str(raw.id) || '',
    provider: raw.provider || defaults.provider || 'user',
    source: raw.source || defaults.source || 'user',
    name: str(raw.name), maker: str(raw.maker), model: str(raw.model),
    cat: Array.isArray(raw.cat) ? raw.cat.map(str).filter(Boolean) : str(raw.cat || raw.category).split(/\s*[/>]\s*/).filter(Boolean),
    desc: str(raw.desc || raw.description),
    specs: Array.isArray(raw.specs) ? raw.specs.filter((s) => Array.isArray(s) && s[0]).map((s) => [str(s[0]), str(s[1]), str(s[2] || '')]) : [],
    priceGBP: num(raw.priceGBP ?? raw.price), powerW: num(raw.powerW ?? raw.power), powerMaxW: num(raw.powerMaxW),
    weightKg: num(raw.weightKg ?? raw.weight), rackU: num(raw.rackU ?? raw.u),
    dims: raw.dims ? raw.dims.map(Number) : (num(raw.w) != null && num(raw.h) != null && num(raw.d) != null ? [num(raw.w), num(raw.h), num(raw.d)] : null),
    datasheet: str(raw.datasheet) || null, checked: str(raw.checked) || null,
    place: raw.place && typeof raw.place === 'object' ? { kind: str(raw.place.kind), type: str(raw.place.type) } : null,
    supplier: str(raw.supplier) || defaults.supplier || null, sku: str(raw.sku) || null,
  };
  if (!p.cat.length) p.cat = ['Uncategorised'];
  if (!p.id) p.id = `${p.provider}:${slug(`${p.maker} ${p.model || p.name}`)}`;
  return p;
}

// ------------------------------------------------------------- import files
// CSV with a header row; quoted fields with "" escapes. Columns (any order, case-insensitive):
// name, maker, model, category, price, power, weight, rackU, w, h, d, datasheet, sku, description
export function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const clean = rows.filter((r) => r.some((x) => x.trim()));
  if (clean.length < 2) return [];
  const head = clean[0].map((h) => h.trim().toLowerCase());
  return clean.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h === 'rack u' || h === 'racku' ? 'rackU' : h === 'category' ? 'cat' : h, (r[i] ?? '').trim()])));
}

export function importCatalogue(text, supplier) {
  const name = str(supplier) || 'Imported catalogue';
  let raw;
  const t = text.trim();
  if (t.startsWith('[') || t.startsWith('{')) {
    const j = JSON.parse(t);
    raw = Array.isArray(j) ? j : Array.isArray(j.products) ? j.products : null;
    if (!raw) throw new Error('JSON must be a list of products or {"products": [...]}.');
  } else raw = parseCSV(t);
  const ok = [], bad = [];
  raw.slice(0, 20000).forEach((r, i) => {
    const p = normalise(r, { provider: `supplier:${slug(name)}`, source: 'supplier', supplier: name });
    p.source = 'supplier'; // an import can never claim to be verified
    const e = validateProduct(p);
    if (e.length) bad.push({ row: i + 1, errors: e }); else ok.push(p);
  });
  return { products: ok, rejected: bad, supplier: name };
}

// ------------------------------------------------------------------ library
export class ProductLibrary {
  constructor(providers = [], store = null) {
    this.providers = providers; this.store = store;
    this.data = { user: [], suppliers: {}, saved: [], recent: [], ...(store?.load() || {}) };
    this._all = null;
  }
  persist() { this._all = null; this.store?.save(this.data); }
  all() {
    if (this._all) return this._all;
    const out = [];
    for (const pr of this.providers) for (const p of pr.list()) out.push(p);
    for (const [, list] of Object.entries(this.data.suppliers)) out.push(...list);
    out.push(...this.data.user);
    const seen = new Set();
    this._all = out.filter((p) => (seen.has(p.id) ? false : seen.add(p.id)));
    return this._all;
  }
  get(id) { return this.all().find((p) => p.id === id) || null; }

  categories() { // nested tree {name, n, kids: Map}
    const root = { name: '', n: 0, kids: new Map() };
    for (const p of this.all()) { let node = root; root.n++; for (const c of p.cat) { if (!node.kids.has(c)) node.kids.set(c, { name: c, n: 0, kids: new Map() }); node = node.kids.get(c); node.n++; } }
    return root;
  }

  search({ q = '', cat = [], source = '', rackOnly = false, maxW = null, maxPrice = null, saved = false, sort = 'relevance' } = {}) {
    const words = str(q).toLowerCase().split(/\s+/).filter(Boolean);
    let list = this.all().filter((p) => {
      if (cat.length && cat.some((c, i) => p.cat[i] !== c)) return false;
      if (source && p.source !== source) return false;
      if (rackOnly && !(p.rackU > 0)) return false;
      if (maxW != null && p.powerW != null && p.powerW > maxW) return false;
      if (maxPrice != null && (p.priceGBP == null || p.priceGBP > maxPrice)) return false;
      if (saved && !this.data.saved.includes(p.id)) return false;
      return true;
    });
    if (words.length) {
      list = list.map((p) => {
        const hay = [p.name, p.maker, p.model, p.cat.join(' '), p.desc, p.sku, ...p.specs.map((s) => s.join(' '))].join(' ').toLowerCase();
        const name = `${p.name} ${p.model}`.toLowerCase();
        let s = 0; for (const w of words) { if (!hay.includes(w)) return null; s += name.includes(w) ? 3 : 1; }
        return [p, s];
      }).filter(Boolean).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
    }
    const by = { name: (a, b) => a.name.localeCompare(b.name), price: (a, b) => (a.priceGBP ?? 1e12) - (b.priceGBP ?? 1e12), power: (a, b) => (a.powerW ?? 1e12) - (b.powerW ?? 1e12) }[sort];
    if (by) list = [...list].sort(by);
    return list;
  }

  // side-by-side comparison: one row per field / spec label present on any product
  compare(ids) {
    const ps = ids.map((id) => this.get(id)).filter(Boolean).slice(0, 4);
    const rows = [
      ['Data source', ...ps.map((p) => SOURCES[p.source].label)],
      ['Maker / model', ...ps.map((p) => [p.maker, p.model].filter(Boolean).join(' ') || '—')],
      ['Category', ...ps.map((p) => p.cat.join(' › '))],
      ['Price (GBP)', ...ps.map((p) => (p.priceGBP != null ? `£${p.priceGBP.toFixed(2)}` : '—'))],
      ['Power (typical)', ...ps.map((p) => (p.powerW != null ? `${+p.powerW.toFixed(1)} W` : '—'))],
      ['Power (max)', ...ps.map((p) => (p.powerMaxW != null ? `${+p.powerMaxW.toFixed(1)} W` : '—'))],
      ['Rack units', ...ps.map((p) => (p.rackU ? `${p.rackU} U` : '—'))],
      ['Weight', ...ps.map((p) => (p.weightKg != null ? `${p.weightKg} kg` : '—'))],
      ['Size W×H×D', ...ps.map((p) => (p.dims ? `${p.dims.join(' × ')} mm` : '—'))],
    ];
    const labels = []; for (const p of ps) for (const s of p.specs) if (!labels.includes(s[0])) labels.push(s[0]);
    for (const l of labels) rows.push([l, ...ps.map((p) => { const s = p.specs.find((x) => x[0] === l); return s ? `${s[1]}${s[2] ? ` ${s[2]}` : ''}` : '—'; })]);
    return { products: ps, rows };
  }

  toggleSaved(id) { const s = this.data.saved; const i = s.indexOf(id); if (i >= 0) s.splice(i, 1); else s.unshift(id); this.persist(); return i < 0; }
  isSaved(id) { return this.data.saved.includes(id); }
  touch(id) { const r = this.data.recent.filter((x) => x !== id); r.unshift(id); this.data.recent = r.slice(0, 12); this.persist(); }
  recent() { return this.data.recent.map((id) => this.get(id)).filter(Boolean); }

  addUser(raw) {
    const p = normalise({ ...raw, provider: 'user' }, { provider: 'user' });
    if (p.source !== 'verified') p.source = 'user';
    if (!raw.id) { let id = p.id, n = 2; while (this.get(id)) id = `${p.id}-${n++}`; p.id = id; }
    const e = validateProduct(p); if (e.length) return { errors: e };
    const i = this.data.user.findIndex((x) => x.id === p.id);
    if (i >= 0) this.data.user[i] = p; else this.data.user.push(p);
    this.persist(); return { product: p };
  }
  removeUser(id) { this.data.user = this.data.user.filter((p) => p.id !== id); this.data.saved = this.data.saved.filter((x) => x !== id); this.persist(); }
  addSupplier(result) { this.data.suppliers[result.supplier] = result.products; this.persist(); return result.products.length; }
  removeSupplier(name) { delete this.data.suppliers[name]; this.persist(); }
}

// bill of materials from [{product, qty}] — totals only include known prices / powers
export function productBom(lines) {
  let price = 0, unpriced = 0, watts = 0, weight = 0, rackU = 0;
  for (const { product: p, qty } of lines) {
    if (p.priceGBP != null) price += p.priceGBP * qty; else unpriced += qty;
    if (p.powerW != null) watts += p.powerW * qty;
    if (p.weightKg != null) weight += p.weightKg * qty;
    if (p.rackU) rackU += p.rackU * qty;
  }
  return { price: +price.toFixed(2), unpriced, watts: +watts.toFixed(1), weight: +weight.toFixed(2), rackU };
}
