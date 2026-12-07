// Panel Academy, levels 2–4: motor control, fault finding, distribution, generators and solar.
// Same mission format as powermissions.js (which passes in its panel builders). Behaviour is
// simulated and every figure is an estimate — training exercises, not design tools.

const nm = (C, n) => C.P(n)?.id;
const tripOf = (C, n) => C.ev('trip', (e) => e.part === nm(C, n));
const lastOp = (C, n) => { const o = C.ops(n); return o[o.length - 1]; };
const released = (C, n) => { const o = lastOp(C, n); return !!o && o.op === 'press' && o.down === false; };
const motorIr = (C) => C.S('M1').Ir || 4.52;
const rangeHas = (r, x) => { const [lo, hi] = String(r).split('-').map(Number); return x >= lo && x <= hi; };
const CTRL = (R) => R.W('F1', '2', 'F2', '95', 1, 'red').W('F2', '96', 'S0', '11', 1, 'red').W('S0', '12', 'S1', '13', 1, 'red').W('S1', '14', 'K1', 'A1', 1, 'red').W('K1', '13', 'S0', '12', 1, 'red').W('K1', '14', 'K1', 'A1', 1, 'red').W('K1', 'A2', 'Q0', "N'", 1, 'blue');
const DOL_TERMS = [['Contactor (K1)', 'A switch worked by a coil (A1–A2). When the coil is energised, the main contacts close and the motor gets power.'], ['Overload relay (F2)', 'Measures the motor current. If it stays too high, its 95–96 contact opens and drops the contactor.'], ['Hold-in (latch) contact', 'K1\'s own 13–14 contact, wired across START, keeps the coil fed after you let go of the button.'], ['NC / NO', 'Normally closed / normally open — how a contact sits when nothing presses or energises it.']];

export function moreMissions({ builder, dolPanel }) {
  const L = [];

  // ================================================================ 2 · Motor control
  L.push({
    id: 'dol', title: 'Direct-on-line motor starter', kind: 'lesson', level: 2, xp: 100, min: 9,
    brief: 'The power side of a pump starter is wired. Wire the control circuit: STOP, START, the overload contact and the hold-in contact, so START latches the motor on and STOP drops it out.',
    intro: 'Motors are switched by a contactor, not directly by a push button. The control circuit is a chain: control supply → overload contact (95–96) → STOP (normally closed) → START (normally open) → contactor coil → neutral. Pressing START energises the coil; the contactor\'s own auxiliary contact 13–14, wired across START, keeps it energised after you let go. Anything in the chain that opens — STOP, the overload, a broken wire — drops the motor out and it stays off until someone presses START again.',
    terms: DOL_TERMS,
    setup() { const b = builder(); dolPanel(b, { control: 'none' }); return b.doc(); },
    goals: [
      { text: 'Control supply → overload: F1 2 → F2 95', why: 'The overload contact sits first, so a tripped overload removes the supply from everything downstream, START included.', how: ['Wire tool (W): click F1 bottom terminal 2, then F2 terminal 95.', 'Control wiring is 1 mm² red here (pick red in the wire colour list).'], check: (C) => C.same('F1', '2', 'F2', '95') },
      { text: 'Overload → STOP: F2 96 → S0 11', why: '96 is the normally closed side of the overload contact (95–96). It opens when the relay trips.', how: ['Wire F2 96 to S0 11 (the red STOP button).'], check: (C) => C.same('F2', '96', 'S0', '11') },
      { text: 'STOP → START: S0 12 → S1 13', why: 'STOP is normally closed and in series: pressing it breaks the chain. A broken wire also stops the motor — the safe way round.', how: ['Wire S0 12 to S1 13.'], check: (C) => C.same('S0', '12', 'S1', '13') },
      { text: 'START → coil: S1 14 → K1 A1', why: 'START is normally open: it only passes the supply to the coil while you hold it.', how: ['Wire S1 14 to K1 A1.'], check: (C) => C.same('S1', '14', 'K1', 'A1') },
      { text: 'Hold-in contact across START: K1 13 → S0 12 and K1 14 → K1 A1', why: 'Once K1 pulls in, its own 13–14 contact bridges START, so the coil stays fed when you let go. This is the "latch".', how: ['Wire K1 13 to S0 12 (the same point as S1 13).', 'Wire K1 14 to K1 A1 (the same point as S1 14).'], check: (C) => C.same('K1', '13', 'S0', '12') && C.same('K1', '14', 'K1', 'A1') },
      { text: 'Coil return: K1 A2 → neutral (Q0 N′)', why: 'The coil is a 230 V AC coil — it needs the neutral back to complete the circuit.', how: ['Wire K1 A2 to the neutral outgoing terminal N′ of the isolator Q0 (blue).'], check: (C) => C.same('K1', 'A2', 'Q0', "N'") },
      { text: 'Press START and let go — the motor keeps running', why: 'Proves the hold-in contact works. Without it the motor would stop as soon as you release the button.', how: ['Click and release the green START button (S1).'], event: true, check: (C) => C.S('M1').running && released(C, 'S1') },
      { text: 'Press STOP — the motor stops and stays stopped', why: 'Breaking the chain de-energises the coil; the hold-in contact opens with it, so the motor cannot restart by itself.', how: ['Click the red STOP button (S0).'], event: true, check: (C) => C.ever('dol-ran', C.S('M1').running) && C.ops('S0').length > 0 && !C.S('M1').running },
    ],
    learn: 'Supply → overload 95–96 → STOP (NC) → START (NO) → coil → neutral, with the contactor\'s 13–14 across START. Every start / stop circuit you meet is built on this.',
    solve(R) { CTRL(R); R.run(0.3).press('S1').run(3).press('S0').run(2); },
  });

  L.push({
    id: 'lamps', title: 'Run and trip indicator lamps', kind: 'lesson', level: 2, xp: 90, min: 7,
    brief: 'The operator wants a green RUN lamp and an amber TRIP lamp on the door. Wire them so they show what the starter is doing.',
    intro: 'Indicator lamps are wired to follow the state of the circuit. A RUN lamp sits in parallel with the contactor coil, so it is lit whenever the coil is. A TRIP lamp uses the overload relay\'s second contact, 97–98, which is normally open and closes when the relay trips — so it needs its own feed from the control supply, ahead of the overload.',
    terms: [['Pilot light', 'A panel lamp (here 230 V) that shows a state: running, tripped, power on.'], ['97–98', 'The overload relay\'s normally open signal contact. Closes when the relay trips.'], ['In parallel', 'Connected across the same two points — the lamp sees the same voltage as the coil.']],
    setup() { const b = builder(); dolPanel(b); b.P('pilot', 'H1', 120, 420, { col: 'green', text: 'RUN' }); b.P('pilot', 'H2', 180, 420, { col: 'amber', text: 'TRIP' }); return b.doc(); },
    actions: [{ id: 'trip', label: '🔥 Simulate an overload trip', run: (d, sim) => { const p = d.parts.find((x) => x.name === 'F2'); if (sim) { const s = sim.state(p.id); s.trip = true; s.why = 'simulated overload'; } } }],
    goals: [
      { text: 'RUN lamp across the coil: H1 X1 → K1 A1, H1 X2 → K1 A2', why: 'Whenever the coil has 230 V across it, so does the lamp.', how: ['Wire H1 X1 to K1 A1 and H1 X2 to K1 A2.'], check: (C) => C.same('H1', 'X1', 'K1', 'A1') && C.same('H1', 'X2', 'K1', 'A2') },
      { text: 'Feed the trip contact from ahead of the overload: F1 2 → F2 97', why: 'When F2 trips, 95–96 opens and everything after it goes dead. The trip lamp must be fed from before the overload or it could never light.', how: ['Wire F1 2 (or F2 95, the same point) to F2 97.'], check: (C) => C.same('F2', '97', 'F1', '2') },
      { text: 'TRIP lamp: F2 98 → H2 X1, H2 X2 → neutral', why: '97–98 closes on a trip and lights H2.', how: ['Wire F2 98 to H2 X1.', 'Wire H2 X2 to K1 A2 or Q0 N′ (neutral, blue).'], check: (C) => C.same('F2', '98', 'H2', 'X1') && C.same('H2', 'X2', 'Q0', "N'") },
      { text: 'Start the motor — the RUN lamp lights', why: 'A functional test of the RUN lamp.', how: ['Press and release START (S1).'], event: true, check: (C) => C.lit('H1') && C.S('M1').running },
      { text: 'Simulate a trip — TRIP lights, RUN goes out, the motor stops', why: 'The overload\'s two contacts change over together: 95–96 opens, 97–98 closes.', how: ['Press "Simulate an overload trip" in the mission panel.'], event: true, check: (C) => C.acted('trip') && C.lit('H2') && !C.lit('H1') && !C.S('M1').running },
      { text: 'Reset F2 and restart: TRIP goes out, RUN comes on', why: 'An overload relay set to manual reset needs a person to look at the motor before it can run again.', how: ['Click F2\'s blue reset button, then press START.'], event: true, check: (C) => C.acted('trip') && !C.S('F2').trip && C.lit('H1') && !C.lit('H2') },
    ],
    learn: 'RUN lamp in parallel with the coil; TRIP lamp through 97–98, fed from ahead of the overload.',
    solve(R) { R.W('H1', 'X1', 'K1', 'A1', 1, 'red').W('H1', 'X2', 'K1', 'A2', 1, 'blue').W('F1', '2', 'F2', '97', 1, 'red').W('F2', '98', 'H2', 'X1', 1, 'red').W('H2', 'X2', 'Q0', "N'", 1, 'blue'); R.press('S1').run(2).action('trip').run(1).op('F2', 'reset').run(0.2).press('S1').run(2); },
  });

  L.push({
    id: 'overload', title: 'Setting the overload relay', kind: 'lesson', level: 2, xp: 100, min: 8,
    brief: 'Someone fitted a 7–10 A overload set to 9 A on a 2.2 kW pump. Read the motor\'s current, fit the right relay and set it — then prove it trips when the pump jams.',
    intro: 'An overload relay protects the motor, not the cable. It must be set to the motor\'s full-load current from the rating plate: set too high, a jammed or struggling motor cooks before the relay notices. A 2.2 kW, 400 V motor connected in star draws about 4.5 A. The dial only covers its printed range, so the relay itself must be chosen so that the full-load current sits inside that range.',
    terms: [['Full-load current (FLC)', 'The current on the rating plate at rated power. Here about 4.5 A.'], ['Setting range', 'The span of the dial, e.g. 4–6 A. The FLC must fall inside it.'], ['Locked rotor', 'A motor that cannot turn draws 6–8 × FLC and heats up fast.']],
    setup() { const b = builder(); dolPanel(b, { olr: { range: '7-10', ie: 9 } }); return b.doc(); },
    actions: [{ id: 'jam', label: '🪨 Jam the pump (seized bearing)', run: (d) => { d.parts.find((x) => x.name === 'M1').fault = 'bearing seized'; } }, { id: 'unjam', label: '🔧 Free the pump', run: (d) => { d.parts.find((x) => x.name === 'M1').fault = 'none'; } }],
    goals: [
      { text: 'Find the motor\'s full-load current', why: 'Everything else depends on this number.', how: ['Click the motor M1: the properties show its rated current (Ir) for the voltage and connection.', 'Or press START and read the running current on F2.'], optional: true, check: (C) => C.S('M1').I > 1 },
      { text: 'Choose an overload range that covers ~4.5 A', why: 'A 7–10 A relay cannot be set low enough — even turned right down it lets the motor run at 150 % of its rating.', how: ['Select F2 and change Range to 4-6.'], check: (C) => rangeHas(C.P('F2').range, motorIr(C)) },
      { text: 'Set the dial to the full-load current (within 5 %)', why: 'At the FLC the relay lets the motor run all day, but trips a few seconds into a jam.', how: ['Set the F2 set current to 4.5 A.'], check: (C) => rangeHas(C.P('F2').range, motorIr(C)) && Math.abs(C.P('F2').ie - motorIr(C)) / motorIr(C) <= 0.05 },
      { text: 'Start the pump — it runs without tripping', why: 'Proves the setting is not so low that it nuisance-trips.', how: ['Press START.'], event: true, check: (C) => C.S('M1').running && Math.abs(C.P('F2').ie - motorIr(C)) / motorIr(C) <= 0.05 },
      { text: 'Jam the pump — F2 trips and the motor stops', why: 'This is what the relay is for.', how: ['Press "Jam the pump" in the mission panel and wait a few seconds.'], event: true, check: (C) => C.acted('jam') && C.ev('trip', (e) => e.part === nm(C, 'F2') && e.olr) && Math.abs(C.P('F2').ie - motorIr(C)) / motorIr(C) <= 0.05 },
      { text: 'Free the pump, reset F2 and restart', why: 'Fix the cause before resetting — resetting into a jam just trips again (and heats the motor more).', how: ['Press "Free the pump".', 'Reset F2, then press START.'], event: true, check: (C) => C.acted('unjam') && C.S('M1').running && !C.S('F2').trip },
    ],
    learn: 'Choose the relay so the motor\'s full-load current is inside its range, then set the dial to that current.',
    solve(R) { R.set('F2', { range: '4-6', ie: 4.5 }).press('S1').run(3).action('jam').run(20).action('unjam').op('F2', 'reset').run(0.2).press('S1').run(3); },
  });

  L.push({
    id: 'estop', title: 'Emergency stop', kind: 'lesson', level: 2, xp: 100, min: 7,
    brief: 'Add the emergency stop to the conveyor starter. It must stop the motor from anywhere in the chain and stay latched until it is deliberately released.',
    intro: 'An emergency stop is a red mushroom button on a yellow background with a normally closed contact that latches open when pressed. It goes in series at the very start of the control circuit, so pressing it removes the supply from everything after it. Releasing it (twist to release) must never restart the machine by itself: the hold-in contact has already dropped out, so the operator has to press START again.',
    terms: [['Latching', 'The E-stop stays pressed in until it is twisted or pulled out.'], ['Series', 'One after another in the same chain — any one opening breaks the whole chain.'], ['Stop category 0', 'Removing power immediately, which is what this circuit does.']],
    setup() { const b = builder(); dolPanel(b); b.P('estop', 'ES1', -200, 420); return b.doc(); },
    goals: [
      { text: 'Remove the direct feed F1 2 → F2 95', why: 'The E-stop has to break this link, so the wire straight across has to go.', how: ['Click the wire F1 2 → F2 95 and press Delete.'], check: (C) => !C.same('F1', '2', 'F2', '95') },
      { text: 'Through the E-stop: F1 2 → ES1 11, ES1 12 → F2 95', why: 'Now the whole control circuit is fed through the E-stop\'s normally closed contact.', how: ['Wire F1 2 to ES1 11, and ES1 12 to F2 95.'], check: (C) => C.same('F1', '2', 'ES1', '11') && C.same('ES1', '12', 'F2', '95') },
      { text: 'Start the motor', why: 'The circuit still works normally with the E-stop released.', how: ['Press START (S1).'], event: true, check: (C) => C.same('ES1', '12', 'F2', '95') && C.S('M1').running },
      { text: 'Hit the E-stop — the motor stops', why: 'This is the test that counts.', how: ['Click the mushroom ES1.'], event: true, check: (C) => C.ever('es-ran', C.S('M1').running && C.same('ES1', '12', 'F2', '95')) && C.P('ES1').down && !C.S('M1').running },
      { text: 'Try START with the E-stop latched — nothing happens', why: 'A latched E-stop must prevent any restart.', how: ['Press START while ES1 is still pressed in.'], event: true, check: (C) => C.P('ES1').down && C.ops('S1').some((o) => o.down) && !C.S('M1').running && C.flags['es-ran'] },
      { text: 'Release the E-stop — the motor stays off until START', why: 'Releasing an E-stop must never restart a machine on its own.', how: ['Click ES1 again to twist it out. The motor stays stopped.', 'Then press START.'], event: true, check: (C) => C.flags['es-ran'] && !C.P('ES1').down && C.ops('ES1').length >= 2 && C.S('M1').running && released(C, 'S1') },
    ],
    learn: 'E-stop contact first in the chain, normally closed and latching; releasing it must not restart anything.',
    solve(R) { R.unW('F1', '2', 'F2', '95').W('F1', '2', 'ES1', '11', 1, 'red').W('ES1', '12', 'F2', '95', 1, 'red').press('S1').run(2).op('ES1', 'estop').run(1).press('S1').run(1).op('ES1', 'estop').run(1).press('S1').run(2); },
  });

  // ================================================================ fault finding
  L.push({
    id: 'fix-no-start', title: 'Call-out: the pump will not start', kind: 'fix', level: 2, xp: 120, min: 8,
    brief: 'After a panel modification the pump does nothing when START is pressed. Nothing has tripped. Find the fault with the meter, fix it and prove it.',
    intro: 'Fault finding a control circuit is following the voltage down the chain. With the panel on, put one probe on neutral and step the other along: F1, the overload, STOP, START. The voltage is there up to a point and then it is not — the fault is between the last live point and the first dead one. Always look at the wiring, not just the parts.',
    terms: [['Live / dead test', 'Measuring to neutral at each point in turn to find where the voltage stops.'], ['95–96 / 97–98', 'The overload relay\'s normally closed and normally open contacts. They are easy to mix up.']],
    setup() { const b = builder(); dolPanel(b, { wrong96: true }); return b.doc(); },
    goals: [
      { text: 'Measure the control supply at F1 2 to neutral (~230 V)', why: 'Proves the control supply itself is fine.', how: ['Tools → Test (M), volts: probe F1 2 and Q0 N′.'], optional: true, event: true, check: (C) => C.tested('volt', (r, e) => r.ac > 200 && C.on(e, 'F1')) },
      { text: 'Find where the voltage stops (measure at the overload and STOP)', why: 'Narrows the fault down to one wire or one part.', how: ['Probe F2 95 and then S0 11 to neutral.', 'F2 95 is live, S0 11 is dead — the fault is between them.'], optional: true, event: true, check: (C) => C.tested('volt', (r, e) => r.ac < 20 && C.on(e, 'S0')) },
      { text: 'Fix it: the wire to STOP belongs on F2 96, not 98', why: '98 is the normally open trip-signal contact: it only closes when the relay trips. The control chain must go through 95–96.', how: ['Delete the wire F2 98 → S0 11.', 'Wire F2 96 → S0 11.'], check: (C) => C.same('F2', '96', 'S0', '11') && !C.same('F2', '98', 'S0', '11') },
      { text: 'Prove it: START runs the pump, STOP stops it', why: 'A repair is not finished until it is tested.', how: ['Press START, then STOP.'], event: true, check: (C) => C.same('F2', '96', 'S0', '11') && C.ever('fns-ran', C.S('M1').running) && C.ops('S0').length > 0 && !C.S('M1').running },
    ],
    learn: 'Follow the voltage down the chain; the fault is between the last live point and the first dead one. 95–96 is the control contact, 97–98 the signal.',
    solve(R) { R.test('volt', [['F1', '2'], ['Q0', "N'"]]); R.test('volt', [['S0', '11'], ['Q0', "N'"]]); R.unW('F2', '98', 'S0', '11').W('F2', '96', 'S0', '11', 1, 'red').press('S1').run(3).press('S0').run(2); },
  });

  L.push({
    id: 'fix-single-phase', title: 'Call-out: the motor hums and trips', kind: 'fix', level: 2, xp: 130, min: 9,
    brief: 'The fan motor hums, does not turn, and the overload trips after a few seconds. Find out why, fix it and get it running.',
    intro: 'A three-phase motor that hums but will not start is almost always missing a phase ("single-phasing"). With only two phases the windings make a pulsing field instead of a rotating one, so there is no starting torque and the current is high. Measure phase to phase at each stage — isolator, motor breaker, contactor, terminals — to find where one phase disappears.',
    terms: [['Single-phasing', 'Losing one phase of a three-phase supply. A motor stalls (or runs hot if already turning).'], ['Phase-to-phase voltage', 'About 400 V between any two of L1, L2, L3 on a 230 / 400 V supply.']],
    setup() { const b = builder(); dolPanel(b, { missingL3: true }); return b.doc(); },
    goals: [
      { text: 'Start it and watch: it hums and F2 trips', why: 'Seeing the symptom first tells you where to look.', how: ['Press START and wait a few seconds.'], optional: true, event: true, check: (C) => tripOf(C, 'F2') },
      { text: 'Measure phase to phase at K1\'s input: one pair reads 0 V', why: 'L1–L3 and L2–L3 at the contactor will be wrong while Q1\'s outputs are all fine.', how: ['Probe K1 1 and K1 5, then Q1 2 and Q1 6.'], optional: true, event: true, check: (C) => C.tested('volt', (r, e) => C.on(e, 'K1') && r.ac < 250) },
      { text: 'Fit the missing wire: Q1 6 → K1 5 (grey, L3)', why: 'The third phase never reached the contactor.', how: ['Wire Q1 terminal 6 to K1 terminal 5, 2.5 mm², grey.'], check: (C) => C.same('Q1', '6', 'K1', '5') },
      { text: 'Reset F2 and run the motor', why: 'With all three phases the motor starts at once and draws its normal current.', how: ['Reset F2, then press START.'], event: true, check: (C) => C.same('Q1', '6', 'K1', '5') && C.S('M1').running && !C.S('F2').trip },
    ],
    learn: 'Hum + no rotation + overload trip = a missing phase. Measure phase to phase stage by stage.',
    solve(R) { R.press('S1').run(15); R.test('volt', [['K1', '1'], ['K1', '5']]); R.W('Q1', '6', 'K1', '5', 2.5, 'grey').op('F2', 'reset').run(0.2).press('S1').run(3); },
  });

  L.push({
    id: 'fix-rotation', title: 'Call-out: the pump runs backwards', kind: 'fix', level: 2, xp: 110, min: 6,
    brief: 'A new supply cable was fitted and now the pump spins the wrong way. Check the phase sequence and correct it.',
    intro: 'A three-phase motor turns the way its phases arrive: L1 → L2 → L3 one way, swap any two and it reverses. A phase rotation tester on three phases shows the sequence. The fix is to swap any two phases — at the motor for one machine, or at the incoming supply if the whole board is wrong (otherwise every motor would have to be changed).',
    terms: [['Phase sequence', 'The order the three phases peak in: L1 → L2 → L3 is "clockwise".'], ['Rotation tester', 'Three probes on L1, L2, L3; it shows the sequence.']],
    setup() { const b = builder(); dolPanel(b, { swapIn: true }); return b.doc(); },
    goals: [
      { text: 'Test the phase sequence at the isolator', why: 'Tells you whether the whole supply is reversed or only this motor\'s wiring.', how: ['Tools → Test (M) → rotation: probe Q0 2, Q0 4, Q0 6.'], event: true, check: (C) => C.tested('rot', (r) => r.ok === false) || C.tested('rot', (r) => r.ok === true) },
      { text: 'Swap two phases so the sequence is correct', why: 'The incoming cable was connected L1, L3, L2. Correct it where it went wrong — at the supply — so every motor on the board is right.', how: ['Swap the wires from SUP L2 and SUP L3 at Q0 (delete both, rewire L2 → Q0 3, L3 → Q0 5).'], check: (C) => C.trial((T) => { T.allOn(); T.press('S1').run(3); return T.rpm('M1') > 1000; }) },
      { text: 'Run the pump: it turns the right way', why: 'Always check rotation before connecting the pipework on a new install.', how: ['Press START.'], event: true, check: (C) => C.S('M1').running && (C.S('M1').rpm || 0) > 1000 },
    ],
    learn: 'Swap any two phases to reverse a motor; fix a wrong supply at the supply.',
    solve(R) { R.test('rot', [['Q0', '2'], ['Q0', '4'], ['Q0', '6']]); R.unW('SUP', 'L2', 'Q0', '5').unW('SUP', 'L3', 'Q0', '3').W('SUP', 'L2', 'Q0', '3', 6, 'black').W('SUP', 'L3', 'Q0', '5', 6, 'grey').press('S1').run(3); },
  });

  // ================================================================ 3 · Distribution
  L.push({
    id: 'volt-drop', title: 'Long cable run: voltage drop', kind: 'lesson', level: 3, xp: 130, min: 8,
    brief: 'A workshop 110 m from the house needs an 18 kW three-phase supply. The installer has fitted 4 mm² cable and a C20 breaker. Make it work properly.',
    intro: 'Every cable has resistance, so the voltage at the far end is lower than at the board. The usual limit is 5 % (3 % for lighting) of 230 V — about 11.5 V. Long runs need bigger cables for voltage drop even when a smaller one could carry the current. Size the breaker for the load (Ib ≤ In), then the cable for both the breaker (In ≤ Iz) and the voltage drop.',
    terms: [['Voltage drop', 'Volts lost along the cable: proportional to current × length ÷ cable size.'], ['Ib / In / Iz', 'Load current, breaker rating, cable rating. Ib ≤ In ≤ Iz.'], ['SWA', 'Steel-wire-armoured cable, used buried or outdoors.']],
    setup() {
      const b = builder(); const c = b.cu('DB1', 0, 0, 300, 200);
      const sup = b.P('supply', 'SUP', -420, -40, { phases: 3 });
      const f = b.P('mcb', 'F1', -40, c.rail, { poles: 3, curve: 'C', In: 20 });
      const ld = b.P('load3', 'WS1', 360, 40, { what: 'Workshop', kw: 18, pf: 0.95, cable: 4, len: 110 });
      b.W(sup, 'L1', f, '1', 16, 'brown'); b.W(sup, 'L2', f, '3', 16, 'black'); b.W(sup, 'L3', f, '5', 16, 'grey');
      b.W(f, '2', ld, 'L1', 4, 'brown'); b.W(f, '4', ld, 'L2', 4, 'black'); b.W(f, '6', ld, 'L3', 4, 'grey'); b.W(sup, 'N', ld, 'N', 4, 'blue'); b.W(sup, 'PE', ld, 'PE', 4, 'gy');
      return b.doc();
    },
    goals: [
      { text: 'Switch on: F1 trips under the load', why: '18 kW over three phases is about 26 A per phase — more than a 20 A breaker.', how: ['Make sure F1 is on and watch it.'], optional: true, event: true, check: (C) => tripOf(C, 'F1') },
      { text: 'Breaker: at least the design current (≥ 26 A)', why: 'Ib ≤ In: the breaker must carry the normal load without tripping.', how: ['Select F1 and set the rating to 32 A.'], check: (C) => +C.P('F1').In >= 26 },
      { text: 'Cable: big enough for the breaker AND the voltage drop (≤ 5 %)', why: 'Over 110 m, 4 mm² loses about 8 %; 6 mm² about 6 %; 10 mm² keeps it inside 5 %, and it carries well over 32 A.', how: ['Select the workshop load WS1 and set its cable to 10 mm².', 'The status / properties show the voltage at the load.'], check: (C) => +C.P('WS1').cable >= 10 && +C.P('F1').In <= 57 && +C.P('F1').In >= 26 },
      { text: 'Run the workshop for a minute without tripping', why: 'The final check under full load.', how: ['Switch F1 on. The check runs the load for a simulated minute.'], event: true, check: (C) => +C.P('WS1').cable >= 10 && +C.P('F1').In >= 26 && C.P('F1').on && !C.S('F1').trip && C.S('WS1').V > 200 && C.trial((T) => { T.allOn().run(60); return !T.st('F1').trip; }) },
    ],
    learn: 'Breaker for the load, cable for the breaker and for the voltage drop. On long runs, voltage drop usually decides the cable.',
    solve(R) { R.run(3).set('F1', { In: 32 }).set('WS1', { cable: 10 }).op('F1', 'toggle').run(0.5); if (!R.P('F1').on) R.op('F1', 'toggle'); R.run(65); },
  });

  L.push({
    id: 'icn', title: 'Breaking capacity near a transformer', kind: 'lesson', level: 3, xp: 130, min: 7,
    brief: 'A heater circuit in a plant room right next to a 1600 kVA transformer is protected by a 6 kA MCB. Find out why that is dangerous and fix it.',
    intro: 'A breaker must be able to interrupt the biggest current that can flow at the point where it is installed — the prospective fault current. Close to a large transformer that can be many kiloamps. An MCB rated 6 kA (Icn) facing an 8 kA fault may not clear it at all: contacts weld or the case bursts. The loop tester measures the prospective fault current, and the breaker\'s rating must be at least that.',
    terms: [['Prospective fault current (PFC)', 'The current that would flow in a dead short at that point.'], ['Icn', 'A breaker\'s rated breaking capacity. 6, 10, 15 or 25 kA for MCBs.'], ['Loop tester', 'Measures earth / line loop impedance and works out the PFC.']],
    setup() {
      const b = builder(); const c = b.cu('DB1', 0, 0, 300, 200);
      const sup = b.P('supply', 'SUP', -420, -40, { phases: 3, kva: 1600, fuse: 400, earthing: 'TN-S' });
      const f = b.P('mcb', 'F1', -40, c.rail, { poles: 3, curve: 'C', In: 20, icn: 6 });
      const h = b.P('heater3', 'H1', 360, 40, { kw: 9, cable: 4, len: 2 });
      b.W(sup, 'L1', f, '1', 16, 'brown'); b.W(sup, 'L2', f, '3', 16, 'black'); b.W(sup, 'L3', f, '5', 16, 'grey');
      b.W(f, '2', h, 'L1', 4, 'brown'); b.W(f, '4', h, 'L2', 4, 'black'); b.W(f, '6', h, 'L3', 4, 'grey'); b.W(sup, 'PE', h, 'PE', 4, 'gy');
      return b.doc();
    },
    actions: [{ id: 'short', label: '💥 Simulate a short circuit in the heater', run: (d) => { d.parts.find((x) => x.name === 'H1').fault = 'L-N short'; } }, { id: 'repair', label: '🔧 Repair the heater', run: (d) => { d.parts.find((x) => x.name === 'H1').fault = 'none'; } }],
    goals: [
      { text: 'Measure the prospective fault current at the heater', why: 'You cannot choose a breaker without knowing what it has to interrupt.', how: ['Tools → Test (M) → loop: probe H1 L1 and H1 L2 (line to line) with F1 on.'], event: true, check: (C) => C.tested('loop', (r) => r.ipf > 1000) },
      { text: 'Fit a breaker that can break it: Icn ≥ 10 kA', why: 'The fault current here is above 6 kA, so the 6 kA MCB could fail to clear it.', how: ['Select F1 and set breaking capacity to 10 kA (or more).'], check: (C) => +C.P('F1').icn >= 10 },
      { text: 'Simulate the short — F1 clears it safely', why: 'A correctly rated breaker trips and survives.', how: ['Press "Simulate a short circuit".'], event: true, check: (C) => +C.P('F1').icn >= 10 && C.acted('short') && tripOf(C, 'F1') && !C.S('F1').destroyed },
      { text: 'Repair, reset and switch back on', why: 'Back in service once the fault is fixed.', how: ['Press "Repair the heater", then reset F1 (click it) and switch it on.'], event: true, check: (C) => C.acted('repair') && C.P('F1').on && !C.S('F1').trip && C.P('H1').fault === 'none' && C.live('H1', 'L1') },
    ],
    learn: 'Breaking capacity ≥ prospective fault current at that point. Near big transformers 6 kA is often not enough.',
    solve(R) { R.test('loop', [['H1', 'L1'], ['H1', 'L2']]); R.set('F1', { icn: 10 }).action('short').run(0.5).action('repair').op('F1', 'toggle').op('F1', 'toggle').run(0.5); },
  });

  // ================================================================ 4 · Generators and solar
  L.push({
    id: 'fix-gen-ne', title: 'Site generator: the RCD will not test', kind: 'fix', level: 4, xp: 140, min: 8,
    brief: 'A portable generator feeds the site sockets through a 30 mA RCD. The RCD tester says "No voltage" between line and earth, so nobody is protected. Make the earthing safe.',
    intro: 'Mains supplies have the neutral connected to earth at the transformer. A generator is its own source: unless its neutral is linked to its earth (frame), the output "floats" and there is nothing for a leakage current to return through — an RCD cannot detect a fault, and a person touching a live part and earth feels little but is not protected. On a site the generator needs its neutral–earth link fitted and its frame connected to an earth electrode.',
    terms: [['N–E link', 'A link inside the generator connecting neutral to the frame / earth terminal.'], ['Earth electrode', 'A copper rod driven into the ground, wired to the generator earth.'], ['Separated / floating supply', 'A source with no point connected to earth.']],
    setup() {
      const b = builder(); const c = b.cu('DB1', 0, 0, 300, 200);
      const g = b.P('generator', 'G1', -440, -40, { kva: 8, phases: 1, neBond: false, mode: 'manual' });
      const [r, f] = b.row(c.rail, -100, [['rcd', 'RCD1', { In: 40, idn: 30 }], ['mcb', 'F1', { curve: 'B', In: 16 }, 10]]);
      const s = b.P('socket', 'SKT1', 320, 40, { kw: 1, cable: 2.5, len: 10 });
      b.W(g, 'L', r, '1', 4, 'brown'); b.W(g, 'N', r, 'N', 4, 'blue'); b.W(r, '2', f, '1', 2.5, 'brown'); b.W(f, '2', s, 'L', 2.5, 'brown'); b.W(r, "N'", s, 'N', 2.5, 'blue'); b.W(g, 'PE', s, 'PE', 2.5, 'gy');
      b.P('rod', 'E1', -440, 200);
      return b.doc();
    },
    goals: [
      { text: 'Start the generator and see the problem: RCD test says "No voltage"', why: 'The line has no voltage to earth, so the tester cannot push a test current through the earth path.', how: ['Click the generator\'s start control.', 'Test (M) → RCD at 1 ×: probe SKT1 L and SKT1 PE.'], optional: true, event: true, check: (C) => C.log.some((e) => e.type === 'test' && e.r.inst === 'rcd' && e.r.warn) },
      { text: 'Fit the generator\'s neutral–earth link', why: 'Ties the output to the frame, so a fault to earth has a path back to the source.', how: ['Select G1 and tick "Neutral–earth link fitted".'], check: (C) => !!C.P('G1').neBond },
      { text: 'Connect the generator earth to the earth rod: G1 PE → E1', why: 'Puts the frame and the earth conductors at the same potential as the ground people stand on.', how: ['Wire G1 PE to the rod E1 (green / yellow, 10 mm² or more).'], check: (C) => C.same('G1', 'PE', 'E1', 'E') },
      { text: 'RCD test at 1 × now trips within 300 ms', why: 'Proves the protection works on this supply.', how: ['Generator running, RCD1 and F1 on: test SKT1 L–PE at 1 ×.'], event: true, check: (C) => C.P('G1').neBond && C.tested('rcd', (r) => r.mult === 1 && r.ms && r.ms <= 300) },
      { text: 'Reset the RCD — the sockets are back on', why: 'Leave the site working.', how: ['Reset RCD1 and switch it on.'], event: true, check: (C) => C.tested('rcd', (r) => r.ms) && C.P('RCD1').on && C.S('SKT1').V > 200 },
    ],
    learn: 'A generator is its own source: fit its N–E link and earth it to a rod, or RCDs cannot protect anyone.',
    solve(R) { R.op('G1', 'genstart').run(8); R.test('rcd', [['SKT1', 'L'], ['SKT1', 'PE']], { mult: 1 }); R.set('G1', { neBond: true }).W('G1', 'PE', 'E1', 'E', 10, 'gy').run(0.5); R.test('rcd', [['SKT1', 'L'], ['SKT1', 'PE']], { mult: 1 }); R.op('RCD1', 'toggle').op('RCD1', 'toggle').run(1); },
  });

  L.push({
    id: 'gen-ats', title: 'Standby generator with automatic changeover', kind: 'lesson', level: 4, xp: 150, min: 9,
    brief: 'A small clinic needs its supply back within seconds of a power cut. Connect the automatic transfer switch (ATS) to the mains, the standby generator and the load, wire the remote start, then test a mains failure.',
    intro: 'An ATS watches the mains. When it fails, the ATS closes its start contact (S1–S2), the generator starts, and once its voltage and frequency are steady the ATS switches the load over. When the mains comes back and stays healthy for a while, it switches back and lets the generator cool down before stopping. The two sources must never be connected together — the ATS is mechanically interlocked so only one side can be closed. Because this ATS switches the neutral as well (four poles), each source needs its own neutral–earth link.',
    terms: [['ATS', 'Automatic transfer switch: I = mains, II = generator, output to the load.'], ['Remote start', 'A volt-free contact that tells the generator to run (S1–S2).'], ['Re-transfer delay', 'How long the mains must be healthy before switching back.']],
    setup() {
      const b = builder();
      b.P('supply', 'SUP', -480, -200, { phases: 3 });
      b.P('generator', 'G1', -480, 160, { kva: 30, phases: 3, mode: 'manual', neBond: false });
      b.P('ats', 'Q1', -60, 0, { phases: 3, In: 63, tStart: 3, tBack: 10 });
      b.P('load3', 'LD1', 360, 0, { what: 'Clinic', kw: 12, pf: 0.95, cable: 10, len: 15 });
      return b.doc();
    },
    actions: [{ id: 'cut', label: '⚡ Mains failure', run: (d) => { d.parts.find((x) => x.name === 'SUP').on = false; } }, { id: 'back', label: '🔌 Mains restored', run: (d) => { d.parts.find((x) => x.name === 'SUP').on = true; } }],
    goals: [
      { text: 'Mains to side I: SUP L1/L2/L3/N → Q1 I L1/I L2/I L3/I N', why: 'Side I is the normal supply.', how: ['Wire each SUP phase and N to the matching "I" terminal of Q1.'], check: (C) => ['L1', 'L2', 'L3', 'N'].every((x) => C.same('SUP', x, 'Q1', `I ${x}`)) },
      { text: 'Generator to side II: G1 L1/L2/L3/N → Q1 II L1/II L2/II L3/II N', why: 'Side II is the standby supply.', how: ['Wire each G1 phase and N to the matching "II" terminal.'], check: (C) => ['L1', 'L2', 'L3', 'N'].every((x) => C.same('G1', x, 'Q1', `II ${x}`)) },
      { text: 'Load to the output: Q1 L1/L2/L3/N → LD1, and PE from SUP to LD1', why: 'The load only ever connects to the ATS output.', how: ['Wire Q1 L1, L2, L3, N to LD1, and SUP PE to LD1 PE.'], check: (C) => ['L1', 'L2', 'L3', 'N'].every((x) => C.same('Q1', x, 'LD1', x)) && C.same('SUP', 'PE', 'LD1', 'PE') },
      { text: 'Earth the generator frame to the installation earth: G1 PE → SUP PE', why: 'One common earth for both sources, so exposed metal stays at the same potential whichever source is feeding the load.', how: ['Wire G1 PE to SUP PE.'], check: (C) => C.same('G1', 'PE', 'SUP', 'PE') },
      { text: 'Fit the generator\'s neutral–earth link', why: 'This ATS has four poles: it switches the neutral too. On generator, the installation\'s neutral is disconnected from the mains neutral (and its earth link), so the generator must provide its own N–E link — otherwise the supply floats and RCDs cannot work.', how: ['Select G1 and tick "Neutral–earth link fitted".'], check: (C) => !!C.P('G1').neBond },
      { text: 'Remote start: Q1 S1 → G1 S1, Q1 S2 → G1 S2, and set G1 to auto', why: 'The ATS starts the generator only when it is needed.', how: ['Wire Q1 S1 → G1 S1 and Q1 S2 → G1 S2 (control cable).', 'Select G1, Start mode: auto (remote start S1-S2).'], check: (C) => C.same('Q1', 'S1', 'G1', 'S1') && C.same('Q1', 'S2', 'G1', 'S2') && /auto/.test(C.P('G1').mode || '') },
      { text: 'Mains failure: the generator starts and the clinic is back on within ~15 s', why: 'The whole point of a standby system.', how: ['Press "Mains failure" and watch Q1 and G1 (Speed 2× helps).'], event: true, check: (C) => C.acted('cut') && !C.P('SUP').on && C.S('Q1').src === 2 && C.live('LD1', 'L1') },
      { text: 'Mains restored: the ATS switches back after its delay', why: 'Back to the normal supply; the generator runs on to cool down, then stops.', how: ['Press "Mains restored" and wait for the re-transfer delay.'], event: true, check: (C) => C.acted('back') && C.ever('ats-gen', C.S('Q1').src === 2) && C.S('Q1').src === 1 && C.P('SUP').on && C.live('LD1', 'L1') },
    ],
    learn: 'Mains on I, generator on II, load on the output; remote start from the ATS, generator in auto. Test with a real mains failure.',
    solve(R) {
      for (const x of ['L1', 'L2', 'L3']) R.W('SUP', x, 'Q1', `I ${x}`, 16).W('G1', x, 'Q1', `II ${x}`, 16).W('Q1', x, 'LD1', x, 10);
      R.W('SUP', 'N', 'Q1', 'I N', 16, 'blue').W('G1', 'N', 'Q1', 'II N', 16, 'blue').W('Q1', 'N', 'LD1', 'N', 10, 'blue').W('SUP', 'PE', 'LD1', 'PE', 10, 'gy').W('G1', 'PE', 'SUP', 'PE', 16, 'gy').set('G1', { neBond: true });
      R.W('Q1', 'S1', 'G1', 'S1', 1, 'violet').W('Q1', 'S2', 'G1', 'S2', 1, 'violet').set('G1', { mode: 'auto (remote start S1-S2)' }).run(1);
      R.action('cut').run(25).action('back').run(20);
    },
  });

  L.push({
    id: 'pv-string', title: 'Sizing a solar PV string', kind: 'lesson', level: 4, xp: 150, min: 9,
    brief: 'A 10 kW three-phase inverter (1000 V max input) and 550 W panels. Work out the longest safe string — remembering that panels make MORE voltage in the cold — wire it and get it exporting.',
    intro: 'PV modules in series add their voltages. The open-circuit voltage (Voc) rises as the panels get colder — on a frosty morning at −10 °C it can be 10–15 % above the figure printed for 25 °C. The string\'s cold Voc must stay under the inverter\'s maximum DC input or the inverter can be damaged. The working voltage (Vmp) must also stay inside the inverter\'s MPPT window in summer heat. Fewer modules is safe for voltage but wastes the inverter; the aim is the most modules that stay under the limit on the coldest day.',
    terms: [['Voc', 'Open-circuit voltage of a module — the highest voltage it makes (no load).'], ['Temperature coefficient', 'How much Voc changes per °C (about −0.27 %/°C for these modules: colder = higher).'], ['MPPT window', 'The voltage range the inverter can work in.'], ['String', 'Modules wired in series, + to −.']],
    setup() {
      const b = builder();
      b.P('pvstring', 'PV1', -420, -60, { mod: 'm550', n: 24 });
      b.P('inverter', 'INV1', -40, 0, { kw: 10, phases: 3, vmax: 1000, mpMin: 200, mpMax: 950, imax: 16 });
      const c = b.cu('DB1', 360, 0, 260, 200);
      b.P('mcb', 'F1', 360, c.rail, { poles: 3, curve: 'B', In: 20 });
      b.P('supply', 'SUP', 700, -100, { phases: 3 });
      return b.doc({ temp: 20 });
    },
    goals: [
      { text: 'Choose the string length: the most modules whose cold Voc stays under 1000 V', why: 'At −10 °C a 550 W module\'s Voc rises to about 50.6 V, so 20 modules would reach about 1012 V — over the limit. 19 modules ≈ 961 V is the longest safe string.', how: ['Select PV1 and set "Modules in string" to 19.', 'Check the cold Voc the properties show for −10 °C.'], check: (C) => +C.P('PV1').n === 19 },
      { text: 'DC: PV1 + → INV1 PV+, PV1 − → INV1 PV−', why: 'Polarity matters on DC — reversed, the inverter will not start (and some are damaged).', how: ['Wire PV1 + to INV1 PV+ (red) and PV1 − to INV1 PV− (black).'], check: (C) => C.same('PV1', '+', 'INV1', 'PV+') && C.same('PV1', '−', 'INV1', 'PV−') },
      { text: 'AC: INV1 L1/L2/L3 → F1 2/4/6 (the breaker\'s load side), F1 1/3/5 → SUP L1/L2/L3', why: 'The inverter exports through its own three-pole breaker. The breaker is fed from the supply side, so switching it off isolates the inverter.', how: ['Wire INV1 L1 → F1 2, L2 → F1 4, L3 → F1 6.', 'Wire F1 1 → SUP L1, F1 3 → SUP L2, F1 5 → SUP L3.'], check: (C) => [['L1', '2', '1'], ['L2', '4', '3'], ['L3', '6', '5']].every(([l, o, i]) => C.same('INV1', l, 'F1', o) && C.same('F1', i, 'SUP', l)) },
      { text: 'Neutral and earth: INV1 N → SUP N, INV1 PE → SUP PE', why: 'The inverter needs the neutral to measure the grid, and its metal case must be earthed.', how: ['Wire INV1 N → SUP N (blue) and INV1 PE → SUP PE (green / yellow).'], check: (C) => C.same('INV1', 'N', 'SUP', 'N') && C.same('INV1', 'PE', 'SUP', 'PE') },
      { text: 'At midday the inverter exports several kW', why: 'Proves the system works.', how: ['Environment: time 12:00, sun on. Let it run a few seconds.'], event: true, check: (C) => (C.S('INV1').pac || C.S('INV1').p || 0) > 3000 },
      { text: 'Prove the string is safe on a frosty morning (−10 °C)', why: 'The design check that matters most.', how: ['Environment → temperature −10 °C. The inverter must not report over-voltage.'], check: (C) => +C.P('PV1').n === 19 && C.trial((T) => { T.allOn(); T.doc.env.temp = -10; T.run(2); return !/over.?volt/i.test(T.st('INV1').status || '') && !T.st('INV1').fault; }, { temp: -10 }) },
    ],
    learn: 'String length is set by cold Voc against the inverter\'s maximum: the most modules that stay under it on the coldest day.',
    solve(R) { R.set('PV1', { n: 19 }).W('PV1', '+', 'INV1', 'PV+', 6, 'red').W('PV1', '−', 'INV1', 'PV−', 6, 'black').W('INV1', 'L1', 'F1', '2', 4, 'brown').W('INV1', 'L2', 'F1', '4', 4, 'black').W('INV1', 'L3', 'F1', '6', 4, 'grey').W('F1', '1', 'SUP', 'L1', 4, 'brown').W('F1', '3', 'SUP', 'L2', 4, 'black').W('F1', '5', 'SUP', 'L3', 4, 'grey').W('INV1', 'N', 'SUP', 'N', 4, 'blue').W('INV1', 'PE', 'SUP', 'PE', 4, 'gy').run(5); },
  });

  return L;
}
