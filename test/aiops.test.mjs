// AI assistant operations: validation and applying to a copy (no network here).
import assert from 'node:assert/strict';
import { applyOps, docSummary, RESPONSE_SCHEMA, OPS } from '../src/core/aiops.js';

const ok = (m) => console.log('  ok ', m);
const N = (o) => Object.fromEntries(RESPONSE_SCHEMA.properties.operations.items.required.map((k) => [k, o[k] ?? null]));
const doc = { features: [], params: [] };
const ops = [
  N({ op: 'add_param', name: 'wall', expr: '2' }),
  N({ op: 'sketch_rect', name: 'Base', plane: 'XY', cx: '0', cy: '0', w: '60', h: '40' }),
  N({ op: 'extrude', name: 'Body', sketch: 'Base', distance: '20', mode: 'join', direction: 'normal' }),
  N({ op: 'shell_top', size: 'wall' }),
  N({ op: 'fillet_all', size: '1' }),
];
const fresh = applyOps(doc, ops, {});
assert.deepEqual(fresh.errors, []); assert.equal(fresh.doc.features.find((f) => f.type === 'shell')._topFace, true, 'a shell on a part made in the same step is measured by the caller');
assert.ok(applyOps(doc, [ops[3]], {}).errors.length, 'shell with no part at all is refused');
const r = applyOps(doc, ops, { bounds: [[-30, -20, 0], [30, 20, 20]] });
assert.deepEqual(r.errors, []); assert.equal(r.changes.length, 5);
assert.equal(doc.features.length, 0, 'the original doc is never changed');
const ex = r.doc.features.find((f) => f.type === 'extrude');
assert.equal(ex.sketch, r.doc.features.find((f) => f.name === 'Base').id, 'extrude references the sketch by id');
assert.equal(r.doc.features.find((f) => f.type === 'shell').thickness, 'wall');
const later = applyOps({ ...r.doc, features: r.doc.features.filter((f) => f.type !== 'shell') }, [ops[3]], { bounds: [[-30, -20, 0], [30, 20, 20]] });
assert.deepEqual(later.doc.features.find((f) => f.type === 'shell').faces[0], { p: [0, 0, 20], n: [0, 0, 1] }, 'an existing part is opened at its top face');
ok('a box with parameter, shell and fillet is built on a copy');

const bad = applyOps(r.doc, [N({ op: 'set_param', name: 'x; drop', expr: '1' }), N({ op: 'sketch_circle', cx: 'process.exit()', cy: '0', d: '5' }), N({ op: 'extrude', sketch: 'Nope', distance: '5' }), N({ op: 'set_value', feature: 'Body', field: 'distance', value: 'unknownParam * 2' }), N({ op: 'delete_feature', feature: 'Base' }), { op: 'rm_rf' }], {});
assert.equal(bad.changes.length, 0); assert.equal(bad.errors.length, 6);
assert.ok(bad.errors.some((e) => /used by "Body"/.test(e)), 'cannot delete a sketch an extrude uses');
ok('bad names, code-like expressions, unknown parameters, missing references and unknown ops are refused');

const ed = applyOps(r.doc, [N({ op: 'set_value', feature: 'Body', field: 'distance', value: '25' }), N({ op: 'set_value', feature: 'Base', field: 'w', value: 'wall * 30' }), N({ op: 'sketch_rect', name: 'Base', plane: 'XY', cx: '0', cy: '0', w: '5', h: '5' }), N({ op: 'extrude', sketch: 'Base', distance: '3', mode: 'cut' })]);
assert.deepEqual(ed.errors, []);
assert.equal(ed.doc.features.find((f) => f.name === 'Body').distance, 25);
const sk2 = ed.doc.features.find((f) => f.name === 'Base 2');
assert.ok(sk2, 'a clashing name gets a suffix'); assert.equal(ed.doc.features.at(-1).sketch, sk2.id, 'later ops follow the renamed sketch');
ok('editing sizes; duplicate names are made unique and followed');

const sum = JSON.parse(docSummary(r.doc, { bounds: [[-30, -20, 0], [30, 20, 20]], volume: 1000, bodies: [{}] }));
assert.equal(sum.features[1].sketch, 'Base'); assert.deepEqual(sum.body.size, [60, 40, 20]); assert.ok(!JSON.stringify(sum).includes('"id"'));
assert.ok(OPS.every((o) => RESPONSE_SCHEMA.properties.operations.items.properties.op.enum.includes(o)));
ok('design summary uses names (no ids/blobs); schema covers every op');
console.log('\nAI operation tests passed');
