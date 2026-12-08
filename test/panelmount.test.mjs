// DIN devices only clip onto DIN rails: on a rail, within its length, never overlapping (2D editor,
// 3D cabinet builder and mission panels share src/ui/panelmount.js).
import { POWER_MISSIONS } from '../src/ui/powermissions.js';
import { examplePanel } from '../src/ui/powerui.js';
import { PTYPES, sizeOf } from '../src/ui/powerparts.js';
import { mountProblem, mountProblems, freeSlot, railOf, railNear } from '../src/ui/panelmount.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? '  ok ' : 'FAIL '} ${msg}`); if (!c) fails++; };
const part = (type, x, y, props = {}) => ({ id: `${type}${x}_${y}`, name: type.toUpperCase(), type, x, y, ...JSON.parse(JSON.stringify(PTYPES[type].def)), ...props });

// every built-in panel starts with its DIN devices properly on rails
for (const m of POWER_MISSIONS) { const pr = mountProblems(m.setup().parts); ok(!pr.length, `mission ${m.id}: DIN devices on rails${pr.length ? ' — ' + pr.map((p) => p.why).join('; ') : ''}`); }
ok(!mountProblems(examplePanel().parts).length, 'example panel: DIN devices on rails');

const rail = part('rail', 0, 0, { len: 180 }); // -90 … 90
const mcb = (x, y = 0) => part('mcb', x, y, { poles: 1 });
ok(mountProblem([rail, mcb(0)], mcb(0)) === null, 'MCB on the rail is fine');
ok(/only be clipped onto a DIN rail/.test(mountProblem([rail, mcb(0, 60)], mcb(0, 60))), 'MCB off the rail is refused');
ok(/hang off the end/.test(mountProblem([rail], mcb(85))), 'MCB overhanging the rail end is refused');
const a = mcb(0), b = { ...mcb(9), id: 'b' };
ok(/No room/.test(mountProblem([rail, a, b], b)), 'two MCBs overlapping are refused');
ok(freeSlot([rail, a], rail, b, 0) === 18 || freeSlot([rail, a], rail, b, 0) === -18, 'freeSlot puts a new MCB flush beside the first');
const row = Array.from({ length: 10 }, (_, i) => ({ ...mcb(-81 + i * 18), id: `r${i}` }));
ok(!mountProblems([rail, ...row]).length && freeSlot([rail, ...row], rail, mcb(0), 0) === null, 'a full rail has no free slot (10 × 18 mm on 180 mm)');
ok(/rail is full/.test(mountProblem([rail, ...row, { ...mcb(0), id: 'x' }], { ...mcb(0), id: 'x' })), 'adding to a full rail says the rail is full');
ok(railOf([rail], mcb(0)) === rail && railNear([rail], mcb(0), 10, 20) === rail && railNear([rail], mcb(0), 10, 60) === null, 'railOf / railNear');
// riders: overload relay under a contactor, comb on breaker tops
const k = part('contactor', 0, 0), olr = part('olr', 0, 60);
ok(mountProblem([rail, k, olr], olr) === null, 'overload relay plugged under a contactor is fine');
ok(/under a contactor/.test(mountProblem([rail, k, { ...olr, y: 120 }], { ...olr, y: 120 })), 'loose overload relay is refused');
const m1 = mcb(-9, 0), m2 = { ...mcb(9), id: 'm2' }, comb = part('comb', 0, -40, { ways: 2 });
ok(mountProblem([rail, m1, m2, comb], comb) === null, 'comb busbar on breaker tops is fine');
ok(/top terminals/.test(mountProblem([rail, comb], comb)), 'comb busbar with no breakers is refused');
// plate / door / field parts are not limited to rails
ok(mountProblem([rail], part('busbar', 0, 200)) === null && mountProblem([rail], part('pb', 0, 300)) === null, 'plate and door devices are not DIN-only');
ok(sizeOf(mcb(0)).w === 18, '1-pole MCB is one 18 mm module');

if (fails) { console.log(`\n${fails} panel mounting check(s) failed`); process.exit(1); }
console.log('\npanel mounting checks passed');
