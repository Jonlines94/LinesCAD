// Product library: providers, search, filter, compare, saved, user products, supplier import.
import assert from 'node:assert/strict';
import { makeLibrary } from '../src/ui/productsrc.js';
import { importCatalogue, parseCSV, validateProduct, normalise, productBom, SOURCES } from '../src/core/products.js';

const ok = (m) => console.log('  ok ', m);
const mem = () => { let d = null; return { load: () => d, save: (x) => { d = JSON.parse(JSON.stringify(x)); } }; };

const store = mem();
const L = makeLibrary(store);
const all = L.all();
assert.ok(all.length > 300, 'built-in providers list parts');
assert.equal(new Set(all.map((p) => p.id)).size, all.length, 'ids are unique');
assert.ok(all.every((p) => p.source === 'estimate'), 'every built-in item is labelled estimate');
assert.ok(all.every((p) => !validateProduct(p).length), 'every built-in item validates');
assert.ok(all.every((p) => p.place?.kind), 'every built-in item can be placed into a design');
ok(`${all.length} built-in products, all labelled "${SOURCES.estimate.label}" and placeable`);

const poe = L.search({ q: 'poe switch' });
assert.ok(poe.length && poe.every((p) => /poe/i.test(`${p.name} ${p.specs.flat().join(' ')}`)), 'search matches every word');
assert.ok(L.search({ q: 'rcbo' }).every((p) => p.cat[0] === 'Electrical panels'));
assert.ok(L.search({ cat: ['Network & IT'], rackOnly: true }).every((p) => p.rackU > 0 && p.cat[0] === 'Network & IT'));
const cheap = L.search({ maxPrice: 100, sort: 'price' });
assert.ok(cheap.length && cheap.every((p, i) => p.priceGBP <= 100 && (!i || cheap[i - 1].priceGBP <= p.priceGBP)), 'price filter + sort');
ok('search, category, rack, price filters and sorting');

const cmp = L.compare(['net:switch', 'net:poeswitch']);
assert.equal(cmp.products.length, 2);
assert.ok(cmp.rows.find((r) => r[0] === 'PoE budget'), 'spec rows are merged across products');
ok('compare merges spec rows');

assert.equal(L.toggleSaved('net:switch'), true); assert.ok(L.isSaved('net:switch'));
L.touch('net:ap'); L.touch('net:switch'); assert.deepEqual(L.recent().map((p) => p.id), ['net:switch', 'net:ap']);
assert.ok(makeLibrary(store).isSaved('net:switch'), 'saved list persists through the store');
ok('saved and recent persist');

let r = L.addUser({ name: 'My switch', maker: 'Acme', model: 'S24', cat: 'Network & IT/Core', price: '199', power: '15', rackU: 1 });
assert.ok(r.product && r.product.source === 'user');
r = L.addUser({ name: 'Bad', source: 'verified' });
assert.ok(r.errors?.some((e) => /datasheet/.test(e)), 'verified needs a datasheet and date');
r = L.addUser({ name: 'Checked', source: 'verified', datasheet: 'https://example.com/ds.pdf', checked: '2026-11-30' });
assert.equal(r.product.source, 'verified');
assert.ok(L.addUser({ name: 'X', datasheet: 'javascript:alert(1)' }).errors, 'only https datasheet links');
assert.ok(L.addUser({ name: 'X', price: -3 }).errors, 'negative price refused');
ok('user products validate (verified needs datasheet + date, https only)');

const csv = 'name,maker,model,category,price,power,rackU\n"Switch, 8 port",Acme,A8,Network & IT/Access,49.5,6,\nBroken,,,,-1,,\n';
assert.equal(parseCSV(csv)[0].name, 'Switch, 8 port');
const imp = importCatalogue(csv, 'Acme Supplies');
assert.equal(imp.products.length, 1); assert.equal(imp.rejected.length, 1);
assert.equal(imp.products[0].source, 'supplier');
const imp2 = importCatalogue(JSON.stringify([{ name: 'Fake', source: 'verified', datasheet: 'https://x.test/a', checked: '2026-01-01' }]), 'S');
assert.equal(imp2.products[0].source, 'supplier', 'an import can never claim verified');
L.addSupplier(imp);
assert.ok(L.search({ q: 'switch 8 port', source: 'supplier' }).length === 1);
ok('supplier CSV / JSON import with row validation, labelled supplier');

const b = productBom([{ product: normalise({ name: 'A', price: 10, power: 5, rackU: 1 }), qty: 3 }, { product: normalise({ name: 'B' }), qty: 2 }]);
assert.deepEqual(b, { price: 30, unpriced: 2, watts: 15, weight: 0, rackU: 3 });
ok('product BOM totals (unpriced lines counted, not guessed)');
console.log('\nproduct library tests passed');
