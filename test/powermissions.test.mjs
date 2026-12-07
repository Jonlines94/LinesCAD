// Panel Academy: every mission starts unsolved and is solvable the way its steps describe.
import { PowerSim } from '../src/ui/powersim.js';
import { POWER_MISSIONS, MissionRun, solverApi, startPowerMission } from '../src/ui/powermissions.js';

let fails = 0, mins = 0;
const ids = new Set();
for (const m of POWER_MISSIONS) {
  if (ids.has(m.id)) { console.log('FAIL duplicate id', m.id); fails++; }
  ids.add(m.id);
  const lack = ['title', 'intro', 'learn', 'brief'].filter((k) => !m[k]);
  if (lack.length || !m.terms?.length || m.goals.some((g) => !g.why || !g.how?.length)) { console.log(`FAIL ${m.id}: missing ${lack.join(', ') || 'terms / why / how'}`); fails++; }
  const doc = {}; startPowerMission(doc, m.id);
  const run = new MissionRun(m, doc), sim = new PowerSim(doc); sim.onEvent = (e) => run.record(e); sim.step(0.001); sim.run(0.5);
  const s0 = run.evaluate(sim);
  if (s0.complete) { console.log(`FAIL ${m.id}: complete before anything was done`); fails++; }
  let err = null;
  try { m.solve(solverApi(run, sim)); } catch (e) { err = e.message; }
  sim.run(0.3);
  const s = run.evaluate(sim);
  const bad = s.goals.filter((g) => !g.ok && !g.optional).map((g) => g.text);
  if (!s.complete || err) { console.log(`FAIL ${m.id}${err ? ` (${err})` : ''}: ${bad.join(' | ')}`); fails++; } else console.log(`  ok  ${m.id}`);
  mins += m.min || 5;
}
console.log(`\n${POWER_MISSIONS.length} Panel Academy missions, about ${Math.round(mins / 6) / 10} h of content`);
if (fails) { console.log(`${fails} mission test(s) failed`); process.exit(1); }
console.log('power mission tests passed');
