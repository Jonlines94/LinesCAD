// 3D design lessons: every lesson is well formed, starts unsolved on an empty design, and its checks
// pass on a model built the way the "how" steps say (contexts mirror what the kernel reports).
import assert from 'node:assert/strict';
import { CAD_LESSONS, CadLessonRun, cadContext, cadXp } from '../src/ui/cadlessons.js';

const ok = (m) => console.log('  ok ', m);
const md = (x, y, z, fill = 1, z0 = 0) => ({ bounds: [[0, 0, z0], [x, y, z0 + z]], volume: x * y * z * fill, bodies: [{}] });
const sk = (id, shapes, extra = {}) => ({ id, type: 'sketch', shapes, ...extra });
const ext = (id, sketch, op = 'join', distance = 10) => ({ id, type: 'extrude', sketch, op, distance });
const base = [sk('k1', [{ kind: 'rect' }]), ext('e1', 'k1')];

const SOL = {
  'first-solid': { doc: { features: base }, md: md(30, 20, 10) },
  'exact-size': { doc: { features: base }, md: md(60, 40, 20) },
  holes: { doc: { features: [...base, { id: 'h', type: 'hole', points: [{ p: [0, 0, 0], n: [0, 0, 1] }, { p: [1, 0, 0], n: [0, 0, 1] }] }] }, md: md(60, 40, 10, 0.95) },
  'soft-edges': { doc: { features: [...base, { id: 'f', type: 'fillet' }, { id: 'c', type: 'chamfer' }] }, md: md(30, 30, 10, 0.97) },
  'hollow-box': { doc: { features: [...base, { id: 's', type: 'shell' }] }, md: md(60, 40, 30, 0.3) },
  parameters: { doc: { params: [{ name: 'width', expr: '60' }], features: [sk('k1', [{ kind: 'rect' }]), ext('e1', 'k1', 'join', 'width / 2')] }, md: md(60, 40, 30) },
  pushpull: { doc: { features: [...base, sk('k2', [{ kind: 'rect' }], { plane: { type: 'face' }, imprint: true }), { id: 'p', type: 'pushpull', distance: 5 }] }, md: md(30, 20, 15) },
  measure: { doc: { features: base, annotations: { guides: [{ id: 'g' }], dims: [{ id: 'd' }] } }, md: md(30, 20, 10) },
  pattern: { doc: { features: [...base, { id: 'pt', type: 'pattern', kind: 'linear' }, { id: 'm', type: 'mirror' }] }, md: md(30, 20, 10) },
  text: { doc: { features: [...base, sk('k3', [{ kind: 'text', text: 'Hi' }]), ext('e3', 'k3', 'cut', 1)] }, md: md(30, 20, 10, 0.98) },
  'print-ready': { doc: { features: base }, md: md(60, 40, 20), events: [{ type: 'export', format: '3mf' }] },
};

assert.equal(new Set(CAD_LESSONS.map((L) => L.id)).size, CAD_LESSONS.length);
for (const L of CAD_LESSONS) {
  assert.ok(L.intro && L.learn && L.terms?.length && L.goals.length >= 2, `${L.id} has intro, terms, learn, goals`);
  for (const g of L.goals) assert.ok(g.text && g.why && g.how?.length && typeof g.check === 'function', `${L.id}: "${g.text}" has why/how`);
  const empty = new CadLessonRun(L).evaluate(cadContext({ features: [] }, null, {}, [], {}));
  assert.ok(!empty.complete, `${L.id} starts unsolved`);
  const s = SOL[L.id]; assert.ok(s, `solution for ${L.id}`);
  const run = new CadLessonRun(L); for (const e of s.events || []) run.record(e);
  const r = run.evaluate(cadContext(s.doc, s.md, {}, run.events, { bed: { w: 256, d: 256, h: 256 } }));
  assert.ok(r.complete && r.newly, `${L.id} solvable: ${r.goals.filter((g) => !g.ok).map((g) => g.text).join('; ')}`);
  assert.ok(!run.evaluate(cadContext(s.doc, s.md, {}, run.events, {})).newly, 'XP is awarded once per run');
}
ok(`${CAD_LESSONS.length} lessons: well formed, unsolved at start, solvable as their steps say`);

// checks look at the real result, not just the feature list
const exact = CAD_LESSONS.find((L) => L.id === 'exact-size');
assert.ok(!new CadLessonRun(exact).evaluate(cadContext({ features: base }, md(60, 40, 21), {})).complete, 'wrong height is not accepted');
const hollow = CAD_LESSONS.find((L) => L.id === 'hollow-box');
assert.ok(!new CadLessonRun(hollow).evaluate(cadContext({ features: [...base, { id: 's', type: 'shell' }] }, md(60, 40, 30, 0.8), {})).complete, 'a shell with very thick walls does not pass');
const failed = cadContext({ features: [...base, { id: 'f', type: 'fillet' }] }, md(10, 10, 10), { f: { ok: false } });
assert.ok(!failed.has('fillet'), 'failed features do not count');
const pr = CAD_LESSONS.find((L) => L.id === 'print-ready');
assert.ok(!new CadLessonRun(pr).evaluate(cadContext({ features: base }, md(60, 40, 20, 1, 5), [{ type: 'export' }], {})).goals[1].ok, 'floating part is not on the bed');
assert.equal(cadXp({ xp: 100 }, 0), 100); assert.equal(cadXp({ xp: 100 }, 2), 80); assert.equal(cadXp({ xp: 100 }, 9), 50);
ok('checks use the kernel result (size, volume, failed features, bed level); hints reduce XP to at least half');
console.log('\nCAD lesson tests passed');
