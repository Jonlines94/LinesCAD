// Project file format and migration. A .lcad file is
//   { app: 'LinesCAD', format: 2, version, saved, doc, versions }
// format 1 (v0.1 – v0.20) had no project metadata; very old files were a bare doc.
// migrateFile() never throws on a readable older file and never drops data: unknown keys are kept.
export const FORMAT = 2;

const KINDS = ['design', 'network', 'circuit', 'power', 'mixed', 'empty'];
const str = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : '');

export function newId() {
  const r = (globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  return 'prj-' + r;
}

// what the project holds, worked out from the doc (so it never goes stale)
export function projectKind(doc) {
  const e = doc?.electronics || {};
  const has = [doc?.features?.length > 0 && 'design', e.network?.devices?.length > 0 && 'network', e.circuit?.parts?.length > 0 && 'circuit', e.power?.parts?.length > 0 && 'power'].filter(Boolean);
  return has.length > 1 ? 'mixed' : has[0] || 'empty';
}

// clean, bounded project metadata (fills defaults; used for new docs and on load)
export function ensureProject(doc, now = new Date().toISOString()) {
  const p = doc.project && typeof doc.project === 'object' ? doc.project : {};
  doc.project = {
    ...p,
    id: /^prj-[\w-]{6,80}$/.test(p.id || '') ? p.id : newId(),
    created: str(p.created, 40) || now,
    modified: str(p.modified, 40) || now,
    title: str(p.title, 120),
    client: str(p.client, 120),
    site: str(p.site, 200),
    notes: str(p.notes, 5000),
    tags: Array.isArray(p.tags) ? p.tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim().slice(0, 40)).slice(0, 20) : [],
    kind: KINDS.includes(p.kind) ? p.kind : projectKind(doc),
  };
  return doc.project;
}

// parse + migrate. Returns { doc, versions, from, migrated, notes[] } or throws for a non-LinesCAD file.
export function migrateFile(text) {
  let j;
  try { j = typeof text === 'string' ? JSON.parse(text) : text; } catch { throw new Error('The file is not valid JSON'); }
  if (!j || typeof j !== 'object') throw new Error('Not a LinesCAD design');
  const bare = Array.isArray(j.features);
  const doc = bare ? j : j.doc;
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.features)) throw new Error('Not a LinesCAD design');
  const from = bare ? 0 : Number.isInteger(j.format) ? j.format : 1;
  if (from > FORMAT) throw new Error(`This file was saved by a newer LinesCAD (format ${from}). Update LinesCAD to open it.`);
  const notes = [];
  if (from < 2) {
    // 0/1 → 2: project metadata; electronics sub-documents given their array shapes
    const had = !!doc.project;
    ensureProject(doc, typeof j.saved === 'string' ? j.saved : undefined);
    if (!had) notes.push('Added project details (title, client, site, notes, tags)');
    const e = doc.electronics;
    if (e && typeof e === 'object') {
      if (e.network) { e.network.devices ||= []; e.network.links ||= []; }
      if (e.circuit) { e.circuit.parts ||= []; e.circuit.wires ||= []; }
      if (e.power) { e.power.parts ||= []; e.power.wires ||= []; }
    }
  } else ensureProject(doc);
  doc.project.kind = projectKind(doc);
  const versions = Array.isArray(bare ? null : j.versions) ? j.versions : [];
  return { doc, versions, from, migrated: from < FORMAT, notes };
}

export function fileText(doc, versions, appVersion) {
  ensureProject(doc);
  doc.project.modified = new Date().toISOString();
  doc.project.kind = projectKind(doc);
  return JSON.stringify({ app: 'LinesCAD', format: FORMAT, version: appVersion, saved: doc.project.modified, doc, versions: versions || [] }, null, 1);
}

// backup file name next to the original: "Pump room.lcad" → "Pump room (format 1 backup).lcad"
export function backupName(path, from) {
  return String(path).replace(/(\.lcad)?$/i, '') + ` (format ${from} backup).lcad`;
}
