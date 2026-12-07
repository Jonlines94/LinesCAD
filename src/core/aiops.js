// AI design assistant: the operations Claude may propose, as a strict JSON schema, and the pure
// code that validates them and applies them to a copy of the doc. Nothing here talks to the
// network; the request itself is made by the Electron main process (src/main/ai.js).
// Every proposal is applied to a COPY, rebuilt by the kernel as a preview, shown to the user as a
// list of changes, and only committed (one undo step) when the user confirms.

const S = { type: ['string', 'null'] };
export const OPS = ['add_param', 'set_param', 'sketch_rect', 'sketch_circle', 'extrude', 'fillet_all', 'chamfer_all', 'shell_top', 'set_value', 'delete_feature'];

export const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['message', 'operations'],
  properties: {
    message: { type: 'string', description: 'Short plain-English reply to the user: what the changes do, or why nothing can be done.' },
    operations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['op', 'name', 'expr', 'plane', 'offset', 'cx', 'cy', 'w', 'h', 'd', 'corner_r', 'sketch', 'distance', 'mode', 'direction', 'size', 'feature', 'field', 'value'],
        properties: {
          op: { type: 'string', enum: OPS },
          name: S, expr: S,
          plane: { type: ['string', 'null'], enum: ['XY', 'XZ', 'YZ', null] },
          offset: S, cx: S, cy: S, w: S, h: S, d: S, corner_r: S,
          sketch: S, distance: S,
          mode: { type: ['string', 'null'], enum: ['join', 'cut', 'new', null] },
          direction: { type: ['string', 'null'], enum: ['normal', 'reverse', 'symmetric', null] },
          size: S, feature: S,
          field: { type: ['string', 'null'], enum: ['distance', 'radius', 'thickness', 'w', 'h', 'd', 'cx', 'cy', 'offset', null] },
          value: S,
        },
      },
    },
  },
};

export const SYSTEM_PROMPT = `You are the design assistant inside LinesCAD, a parametric CAD program for 3D-printable parts. Units are millimetres and Z is up; the XY plane is the print bed.
You change the user's design only by returning operations from the schema. The user previews every change and must confirm it, so propose complete, working steps.
Operations (fields not listed must be null):
- add_param {name, expr}: a named parameter (letters, digits, underscore). set_param {name, expr} changes an existing one.
- sketch_rect {name, plane, offset, cx, cy, w, h, corner_r}: a rectangle centred on (cx, cy) in that plane, offset along the plane normal.
- sketch_circle {name, plane, offset, cx, cy, d}: a circle of diameter d.
- extrude {name, sketch, distance, mode, direction}: extrude a sketch by name. mode join adds material, cut removes it, new makes a separate part. direction normal / reverse / symmetric.
- fillet_all {name, size} / chamfer_all {name, size}: round / bevel every edge of the part.
- shell_top {name, size}: hollow the part with wall thickness = size, leaving the top face open.
- set_value {feature, field, value}: change one size of an existing feature, found by its name.
- delete_feature {feature}: remove a feature by name (and nothing that depends on it).
Every size field is a string holding a number or an expression using parameter names, e.g. "40", "width / 2 + 3".
Order matters: a sketch must come before the extrude that uses it. Plane XY sketches extruded "normal" grow upwards from the bed.
If the request cannot be done with these operations, return no operations and explain what the user can do by hand. Never claim a design is strong, safe or certified; suggest checking fit with a test print.`;

const NAME = /^[A-Za-z_][\w]{0,39}$/;
const EXPR = /^[\w\s.+\-*/()]{1,120}$/;
const clone = (o) => JSON.parse(JSON.stringify(o));
let seq = 0;
const nid = (p) => `${p}ai${Date.now().toString(36)}${(seq++).toString(36)}`;

function exprOk(v, params) {
  if (v == null || v === '') return false;
  const s = String(v).trim();
  if (!EXPR.test(s)) return false;
  const words = s.match(/[A-Za-z_]\w*/g) || [];
  const known = new Set([...params.map((p) => p.name), 'pi', 'PI', 'sqrt', 'sin', 'cos', 'tan', 'abs', 'min', 'max', 'round', 'floor', 'ceil', 'in', 'mm', 'cm']);
  return words.every((w) => known.has(w));
}
const val = (s) => { const t = String(s).trim(); return /^-?\d+(\.\d+)?$/.test(t) ? +t : t; };

// ops → { doc (new copy), changes: [text], errors: [text] }. ctx.bounds = current body bounds.
export function applyOps(doc, ops, ctx = {}) {
  const d = clone(doc), changes = [], errors = [];
  d.params ||= []; d.features ||= [];
  const uniq = (base, used) => { let n = base, i = 2; while (used.has(n)) n = `${base} ${i++}`; return n; };
  const names = () => new Set(d.features.map((f) => f.name));
  const byName = (n) => d.features.find((f) => f.name === n);
  const need = (o, k, label) => { if (!exprOk(o[k], d.params)) { errors.push(`${label}: "${o[k] ?? ''}" is not a number or known parameter expression`); return false; } return true; };
  const plane = (o) => ({ type: 'std', name: ['XY', 'XZ', 'YZ'].includes(o.plane) ? o.plane : 'XY', offset: o.offset != null && exprOk(o.offset, d.params) ? val(o.offset) : 0 });
  if (!Array.isArray(ops)) return { doc: d, changes, errors: ['No operations'] };
  if (ops.length > 40) return { doc: d, changes, errors: ['Too many operations in one step (40 max)'] };
  for (const o of ops) {
    if (!o || !OPS.includes(o.op)) { errors.push(`Unknown operation ${o?.op}`); continue; }
    switch (o.op) {
      case 'add_param': case 'set_param': {
        if (!NAME.test(o.name || '')) { errors.push(`Parameter name "${o.name}" is not allowed`); break; }
        const p = d.params.find((x) => x.name === o.name);
        if (!need({ ...o, expr: o.expr }, 'expr', `Parameter ${o.name}`)) break;
        if (p) { changes.push(`Parameter ${o.name}: ${p.expr} → ${o.expr}`); p.expr = String(o.expr).trim(); }
        else { d.params.push({ name: o.name, expr: String(o.expr).trim(), comment: 'Added by the assistant' }); changes.push(`New parameter ${o.name} = ${o.expr}`); }
        break;
      }
      case 'sketch_rect': case 'sketch_circle': {
        const rect = o.op === 'sketch_rect';
        const ok = need(o, 'cx', 'Centre X') & need(o, 'cy', 'Centre Y') & (rect ? need(o, 'w', 'Width') & need(o, 'h', 'Height') : need(o, 'd', 'Diameter'));
        if (!ok) break;
        const name = uniq(String(o.name || (rect ? 'Rectangle' : 'Circle')).slice(0, 40), names());
        const shape = rect ? { id: nid('s'), kind: 'rect', op: 'add', cx: val(o.cx), cy: val(o.cy), w: val(o.w), h: val(o.h), r: o.corner_r && exprOk(o.corner_r, d.params) ? val(o.corner_r) : 0, angle: 0 }
          : { id: nid('s'), kind: 'circle', op: 'add', cx: val(o.cx), cy: val(o.cy), d: val(o.d) };
        d.features.push({ id: nid('k'), type: 'sketch', name, plane: plane(o), shapes: [shape] });
        changes.push(`Sketch "${name}" on ${plane(o).name}: ${rect ? `rectangle ${o.w} × ${o.h}` : `circle Ø ${o.d}`} at (${o.cx}, ${o.cy})`);
        if (o.name && name !== o.name) ops.filter((x) => x.sketch === o.name).forEach((x) => { x.sketch = name; });
        break;
      }
      case 'extrude': {
        const sk = byName(o.sketch);
        if (!sk || sk.type !== 'sketch') { errors.push(`Extrude: no sketch called "${o.sketch}"`); break; }
        if (!need(o, 'distance', 'Extrude distance')) break;
        const name = uniq(String(o.name || 'Extrude').slice(0, 40), names());
        d.features.push({ id: nid('e'), type: 'extrude', name, sketch: sk.id, distance: val(o.distance), direction: o.direction || 'normal', extent: 'distance', op: o.mode || 'join' });
        changes.push(`${o.mode === 'cut' ? 'Cut' : o.mode === 'new' ? 'New part from' : 'Extrude'} "${sk.name}" ${o.distance} mm${o.direction && o.direction !== 'normal' ? ` (${o.direction})` : ''}`);
        break;
      }
      case 'fillet_all': case 'chamfer_all': {
        if (!need(o, 'size', 'Size')) break;
        const type = o.op === 'fillet_all' ? 'fillet' : 'chamfer';
        const name = uniq(String(o.name || (type === 'fillet' ? 'Round edges' : 'Bevel edges')).slice(0, 40), names());
        d.features.push({ id: nid('f'), type, name, radius: val(o.size), target: 'all', edges: [] });
        changes.push(`${type === 'fillet' ? 'Round' : 'Bevel'} every edge, ${o.size} mm`);
        break;
      }
      case 'shell_top': {
        if (!need(o, 'size', 'Wall thickness')) break;
        const b = ctx.bounds, made = d.features.length > (doc.features || []).length;
        if (!b && !made) { errors.push('Shell needs a solid part first'); break; }
        const name = uniq(String(o.name || 'Hollow').slice(0, 40), names());
        // a part made earlier in this same proposal has no size yet: the caller measures it (topFace)
        const f = { id: nid('h'), type: 'shell', name, thickness: val(o.size), faces: [] };
        if (made) f._topFace = true; else f.faces = [topFace(b)];
        d.features.push(f);
        changes.push(`Hollow the part, ${o.size} mm walls, top open`);
        break;
      }
      case 'set_value': {
        const f = byName(o.feature);
        if (!f) { errors.push(`No feature called "${o.feature}"`); break; }
        if (!need(o, 'value', `${o.feature} ${o.field}`)) break;
        const shapeField = ['w', 'h', 'd', 'cx', 'cy'].includes(o.field);
        if (shapeField) {
          const s = f.type === 'sketch' && f.shapes?.length === 1 ? f.shapes[0] : null;
          if (!s || !(o.field in s)) { errors.push(`"${o.feature}" has no ${o.field} to change`); break; }
          changes.push(`${f.name}: ${o.field} ${s[o.field]} → ${o.value}`); s[o.field] = val(o.value);
        } else if (o.field === 'offset' && f.plane?.type === 'std') { changes.push(`${f.name}: offset ${f.plane.offset} → ${o.value}`); f.plane.offset = val(o.value); }
        else if (['distance', 'radius', 'thickness'].includes(o.field) && o.field in f) { changes.push(`${f.name}: ${o.field} ${f[o.field]} → ${o.value}`); f[o.field] = val(o.value); }
        else errors.push(`"${o.feature}" has no ${o.field} to change`);
        break;
      }
      case 'delete_feature': {
        const f = byName(o.feature);
        if (!f) { errors.push(`No feature called "${o.feature}"`); break; }
        const users = d.features.filter((x) => x.sketch === f.id || x.path === f.id || x.profile === f.id);
        if (users.length) { errors.push(`"${f.name}" is used by ${users.map((u) => `"${u.name}"`).join(', ')}; delete those first`); break; }
        d.features = d.features.filter((x) => x !== f);
        changes.push(`Delete "${f.name}"`);
        break;
      }
    }
  }
  return { doc: d, changes, errors };
}

export const topFace = (b) => ({ p: [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2, b[1][2]], n: [0, 0, 1] });

// compact description of the design for the model (no blobs, no ids)
export function docSummary(doc, md) {
  const idName = new Map((doc.features || []).map((f) => [f.id, f.name]));
  const keep = ['distance', 'direction', 'op', 'radius', 'thickness', 'target', 'kind', 'count', 'spacing', 'angle', 'axis'];
  const features = (doc.features || []).map((f) => {
    const o = { name: f.name, type: f.type };
    for (const k of keep) if (f[k] != null && typeof f[k] !== 'object') o[k] = f[k];
    if (f.sketch) o.sketch = idName.get(f.sketch) || f.sketch;
    if (f.plane) o.plane = f.plane.type === 'std' ? `${f.plane.name}${f.plane.offset ? ` offset ${f.plane.offset}` : ''}` : 'on a face';
    if (f.shapes) o.shapes = f.shapes.slice(0, 20).map((s) => { const r = { kind: s.kind }; for (const k of ['cx', 'cy', 'w', 'h', 'd', 'r', 'text']) if (s[k] != null) r[k] = s[k]; return r; });
    if (f.suppressed) o.suppressed = true;
    return o;
  });
  const size = md?.bounds ? md.bounds[1].map((v, i) => +(v - md.bounds[0][i]).toFixed(2)) : null;
  return JSON.stringify({ units: 'mm', params: (doc.params || []).map((p) => ({ name: p.name, expr: p.expr })), features: features.slice(-80), featureCount: features.length, body: md ? { bounds: md.bounds.map((p) => p.map((v) => +v.toFixed(2))), size, volume_mm3: Math.round(md.volume || 0), parts: md.bodies?.length || 1 } : null });
}
