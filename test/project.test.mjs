// Project file format: migration from older files, metadata, save text, combined parts list.
import assert from 'node:assert/strict';
import { migrateFile, fileText, ensureProject, projectKind, backupName, FORMAT } from '../src/core/project.js';
import { makeLibrary } from '../src/ui/productsrc.js';
import { projectBom, bomCSV } from '../src/ui/projectbom.js';

const ok = (m) => console.log('  ok ', m);
const mem = () => { let d = null; return { load: () => d, save: (x) => { d = x; } }; };

// bare doc (v0.1) and format 1 files upgrade, keep every key, never lose versions
const bare = migrateFile(JSON.stringify({ features: [{ id: 'f1', type: 'box' }], params: [], bodyNames: ['Lid'] }));
assert.equal(bare.from, 0); assert.ok(bare.migrated); assert.deepEqual(bare.doc.bodyNames, ['Lid']);
assert.match(bare.doc.project.id, /^prj-/); assert.equal(bare.doc.project.kind, 'design');
const f1 = migrateFile(JSON.stringify({ app: 'LinesCAD', format: 1, saved: '2026-01-02T03:04:05.000Z', doc: { features: [], electronics: { network: { devices: [{ id: 'a', type: 'router' }] }, power: {} } }, versions: [{ name: 'v1' }] }));
assert.equal(f1.from, 1); assert.equal(f1.versions.length, 1); assert.equal(f1.doc.project.created, '2026-01-02T03:04:05.000Z');
assert.deepEqual(f1.doc.electronics.network.links, []); assert.deepEqual(f1.doc.electronics.power.parts, []);
assert.equal(f1.doc.project.kind, 'network');
ok('format 0/1 files upgrade, keep their data and versions');

assert.throws(() => migrateFile('{"app":"LinesCAD","format":99,"doc":{"features":[]}}'), /newer LinesCAD/);
assert.throws(() => migrateFile('not json'), /not valid JSON/);
assert.throws(() => migrateFile('{"hello":1}'), /Not a LinesCAD/);
ok('newer formats and foreign files are refused with a clear message');

const doc = { features: [], project: { id: 'bad id!', title: 'x'.repeat(500), tags: ['a', 3, ' b '], kind: 'nonsense' } };
ensureProject(doc);
assert.match(doc.project.id, /^prj-/); assert.equal(doc.project.title.length, 120); assert.deepEqual(doc.project.tags, ['a', 'b']); assert.equal(doc.project.kind, 'empty');
const again = migrateFile(fileText(doc, [{ n: 1 }], '0.21.0'));
assert.equal(again.from, FORMAT); assert.equal(again.migrated, false); assert.equal(again.doc.project.id, doc.project.id);
ok('project metadata is bounded and survives save → open');

assert.equal(projectKind({ features: [1], electronics: { power: { parts: [1] } } }), 'mixed');
assert.equal(backupName('C:\\jobs\\Pump room.lcad', 1), 'C:\\jobs\\Pump room (format 1 backup).lcad');
ok('project kind and backup names');

const L = makeLibrary(mem());
const pdoc = { features: [], electronics: {
  network: { devices: [{ id: 'i', type: 'internet' }, { id: 'r', type: 'router', name: 'R1' }, { id: 's1', type: 'switch', name: 'SW1' }, { id: 's2', type: 'switch', name: 'SW2' }], links: [] },
  power: { parts: [{ type: 'mcb', preset: L.all().find((p) => p.id.startsWith('power:mcb:')).place.type, name: 'Q1' }, { type: 'mystery', name: 'X1' }] },
  circuit: { parts: [{ type: 'resistor', value: '1k', name: 'R1' }, { type: 'ground' }, { type: 'diode', value: '1N4148', name: 'D1' }] } } };
const bom = projectBom(pdoc, L);
assert.deepEqual(bom.sections.map((s) => s.id), ['network', 'power', 'circuit']);
const sw = bom.sections[0].lines.find((l) => l.product?.id === 'net:switch');
assert.equal(sw.qty, 2); assert.deepEqual(sw.refs, ['SW1', 'SW2']);
assert.ok(!bom.sections[0].lines.some((l) => l.name === 'internet'), 'the Internet is not a part');
assert.ok(bom.sections[2].lines.find((l) => l.product?.id === 'circuit:diode:1N4148'), 'part numbers match their model entry');
assert.equal(bom.totals.unmatched, 1, 'unknown parts are listed, not guessed');
assert.ok(bom.totals.price > 0 && bom.totals.sources.estimate > 0);
const csv = bomCSV(bom);
assert.match(csv.split('\n')[0], /^Section,Item,Maker/); assert.match(csv, /Estimate|estimate/); assert.match(csv, /not in library/);
ok('combined parts list groups, matches the library, labels sources, exports CSV');
console.log('\nproject tests passed');
