// Design Studio lessons (Academy → 3D design & printing). Each lesson is a short guided task in
// the real CAD tools; steps are checked against the actual model after every rebuild (feature
// list + the kernel's bounding box / volume), never against a canned answer.
// Progress lives in localStorage 'linescad.cadProgress' = { done: { lessonId: xp } }.

const KEY = 'linescad.cadProgress';
export function loadCadProgress() { try { return JSON.parse(localStorage.getItem(KEY)) || { done: {} }; } catch { return { done: {} }; } }
export function saveCadProgress(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage off */ } }
export const cadXp = (L, hints) => Math.max(Math.round(L.xp * 0.5), Math.round(L.xp * (1 - 0.1 * (hints || 0))));

const near = (a, b, t = 0.05) => Math.abs(a - b) <= t;

// context for checks. md = vp.meshData ({bounds, volume, bodies}); results = kernel results by feature id
export function cadContext(doc, md, results, events = [], settings = {}) {
  const feats = (doc.features || []).filter((f) => !f.suppressed && (!results || results[f.id]?.ok !== false));
  const b = md?.bounds, size = b ? [0, 1, 2].map((k) => b[1][k] - b[0][k]) : [0, 0, 0];
  const C = {
    doc, md, feats, size, bounds: b, vol: md?.volume || 0, bodies: md?.bodies?.length || (md ? 1 : 0),
    box: size[0] * size[1] * size[2],
    has: (type, pred = () => true) => feats.some((f) => f.type === type && pred(f)),
    count: (type, pred = () => true) => feats.filter((f) => f.type === type && pred(f)).length,
    shapes: (kind) => feats.filter((f) => f.type === 'sketch').flatMap((f) => (f.shapes || []).filter((s) => !kind || s.kind === kind)),
    ev: (t) => events.some((e) => e.type === t),
    params: doc.params || [],
    usesParam: () => { const names = (doc.params || []).map((p) => p.name).filter(Boolean); if (!names.length) return false; const re = new RegExp(`\\b(${names.map((n) => n.replace(/[^\w]/g, '')).join('|')})\\b`); return JSON.stringify(doc.features || []).match(/"(?:[^"\\]|\\.)*"/g)?.some((s) => re.test(s) && !/^"(id|type|name|sketch|op|direction|extent|target|kind)"$/.test(s)) || false; },
    guides: doc.annotations?.guides?.length || 0, dims: doc.annotations?.dims?.length || 0,
    settings,
  };
  C.xy = [...size.slice(0, 2)].sort((x, y) => x - y);
  return C;
}

const solid = { text: 'Have a solid part in the view', why: 'Every later step works on a solid body.', how: ['Draw a rectangle (R) on the ground and Push/Pull it (P), or use Sketch → Rectangle and Extrude.'], check: (C) => C.vol > 0 };

export const CAD_LESSONS = [
  {
    id: 'first-solid', level: 1, xp: 40, min: 4, title: 'Your first solid',
    intro: 'CAD parts start as a flat 2D drawing (a sketch) that is pushed into 3D. You will draw a rectangle on the ground and pull it up into a block.',
    terms: [['Sketch', 'A flat drawing on a plane: lines, rectangles, circles.'], ['Extrude / Push-Pull', 'Pushing a closed sketch area into a solid.'], ['Body', 'The solid part that you print.']],
    goals: [
      { text: 'Draw a closed shape (rectangle or circle)', why: 'Only a closed outline has an inside that can become solid.', how: ['Press R (Rectangle), click once on the ground, move and click again.', 'Or Sketch → Create sketch → XY plane, then Rectangle.'], check: (C) => C.shapes().some((s) => ['rect', 'circle', 'polygon', 'slot'].includes(s.kind) || (s.kind === 'poly' && !s.open)) },
      { text: 'Pull it up into a solid', why: 'Extruding gives the shape thickness so it becomes a real object.', how: ['Press P (Push/Pull), hover over the drawn area and drag upwards, or type 10 and press Enter.', 'Or select the sketch and click Extrude.'], check: (C) => (C.has('extrude') || C.has('pushpull')) && C.vol > 0 },
    ],
    learn: 'Sketch → extrude is the core workflow of nearly every CAD program.',
  },
  {
    id: 'exact-size', level: 1, xp: 50, min: 5, title: 'Exact sizes',
    intro: 'Printed parts must fit real things, so sizes are typed, not guessed. Make a block exactly 60 × 40 mm and 20 mm tall.',
    terms: [['Dimension', 'A typed size that the drawing must keep.'], ['Measurements box', 'Bottom-right box: type a size while drawing, then Enter.']],
    goals: [
      { text: 'Footprint exactly 60 × 40 mm', why: 'Typing sizes is faster and exact — dragging by eye is rarely right to the millimetre.', how: ['Press R, click the first corner, then type 60,40 and press Enter.', 'Or edit the rectangle in its sketch and type width 60, height 40.'], check: (C) => near(C.xy[0], 40) && near(C.xy[1], 60) },
      { text: 'Height exactly 20 mm', why: 'The third dimension is set by the extrude / push distance.', how: ['Press P, hover the top face, start pulling, type 20 and press Enter.', 'Or double-click the Extrude in the history and set Distance to 20.'], check: (C) => near(C.size[2], 20) },
    ],
    learn: 'Width × depth × height: the status bar always shows the part size, so you can check it at a glance.',
  },
  {
    id: 'holes', level: 1, xp: 60, min: 6, title: 'Holes for screws',
    intro: 'Most parts are fixed with screws. The Hole tool makes real clearance, counterbore and countersunk holes at standard sizes.',
    terms: [['Clearance hole', 'Slightly bigger than the screw so it slides through.'], ['Counterbore', 'A wider step so the screw head sits below the surface.'], ['Countersink', 'A cone for flat-headed screws.']],
    goals: [
      solid,
      { text: 'Add a hole (Hole tool, or cut a circle through)', why: 'A hole removes material, so the part gets lighter than the full block.', how: ['Click Hole in the ribbon, pick a top face, choose M3 clearance, click where the hole goes, OK.', 'Or draw a circle on the face (C) and Push/Pull it down through the part.'], check: (C) => (C.has('hole') || C.has('extrude', (f) => f.op === 'cut') || C.has('pushpull', (f) => f.op === 'cut' || (+f.distance || 0) < 0)) && C.vol < C.box * 0.999 },
      { text: 'Make at least two holes', why: 'Two fixings stop a part from spinning round one screw.', how: ['In the Hole dialog click a second position before OK, or add another hole.'], check: (C) => C.feats.filter((f) => f.type === 'hole').reduce((s, f) => s + (f.points?.length || 1), 0) + C.count('extrude', (f) => f.op === 'cut') + C.count('pushpull', (f) => f.op === 'cut' || (+f.distance || 0) < 0) >= 2 },
    ],
    learn: 'For 3D printing, holes usually print a little small: M3 clearance (3.4 mm) is a good default.',
  },
  {
    id: 'soft-edges', level: 2, xp: 60, min: 5, title: 'Rounded and bevelled edges',
    intro: 'Sharp corners are weak and catch on things. Fillets round an edge; chamfers cut a bevel.',
    terms: [['Fillet', 'A rounded edge with a radius.'], ['Chamfer', 'A flat bevel cut across an edge.']],
    goals: [
      solid,
      { text: 'Round some edges with a fillet', why: 'A rounded inside corner spreads load; a rounded outside corner is nicer to hold.', how: ['Click Fillet, pick the top edges in the view, set the radius (e.g. 3), OK. Leave the bottom edges sharp for the chamfer.', 'Or double-click a part to select all of it, then Fillet rounds every edge — then do the chamfer first, as a rounded edge cannot be chamfered.'], check: (C) => C.has('fillet') },
      { text: 'Bevel an edge with a chamfer', why: 'A chamfer on the bottom edge stops "elephant\'s foot" spreading on the first printed layers.', how: ['Click Chamfer, pick the bottom edges, set 0.6–1 mm, OK.', 'If every edge is already rounded, undo the fillet (Ctrl+Z), chamfer the bottom, then fillet the top.'], check: (C) => C.has('chamfer') },
    ],
    learn: 'Fillet and chamfer sizes must be smaller than the faces next to them, otherwise the kernel cannot fit them.',
  },
  {
    id: 'hollow-box', level: 2, xp: 70, min: 6, title: 'A hollow box',
    intro: 'Shell hollows a solid, leaving walls of a chosen thickness and opening the faces you pick — the quickest way to make a box or enclosure.',
    terms: [['Shell', 'Hollows the body with an even wall thickness.'], ['Wall thickness', 'For FDM printing, 1.2–2 mm (3–5 nozzle widths) is typical.']],
    goals: [
      solid,
      { text: 'Shell the part, opening the top face', why: 'Picking the top face leaves it open so the box has a lid opening.', how: ['Click Shell, pick the top face, set thickness 2, OK.'], check: (C) => C.has('shell') },
      { text: 'Walls thin enough that the box is mostly empty', why: 'Over half the block should now be air — check the volume in the status bar.', how: ['Use a wall of 1.2–3 mm on a block at least 30 mm across.'], check: (C) => C.has('shell') && C.vol < C.box * 0.5 },
    ],
    learn: 'Open the Examples → "Parametric box" to see a box with a divider built the same way.',
  },
  {
    id: 'parameters', level: 2, xp: 80, min: 7, title: 'Designs driven by parameters',
    intro: 'Parameters are named sizes. Use a name like width in a dimension and changing it once updates the whole design.',
    terms: [['Parameter', 'A named value, e.g. width = 60.'], ['Expression', 'A size written as maths, e.g. width / 2 + 3.']],
    goals: [
      { text: 'Create a parameter', why: 'A name says what a number means, which makes a design easy to change later.', how: ['Ribbon → Manage → Parameters, Add, name it width, value 60.'], check: (C) => C.params.some((p) => p.name && p.expr !== '' && p.expr != null) },
      solid,
      { text: 'Use the parameter in a size', why: 'Linking a size to a parameter is what makes the design parametric.', how: ['Double-click the Extrude in the history and type width (or width / 2) in Distance.', 'Or edit a sketch dimension and type the name.'], check: (C) => C.usesParam() },
    ],
    learn: 'Any number box accepts maths and units: 20/2+3, 1in, width*0.7.',
  },
  {
    id: 'pushpull', level: 2, xp: 70, min: 6, title: 'Draw on faces and Push/Pull',
    intro: 'Like SketchUp: draw straight onto a face of the part and push or pull the new area in or out.',
    terms: [['Imprint', 'Lines drawn on a face become edges of the part.'], ['Push/Pull (P)', 'Moves one flat face in or out.']],
    goals: [
      solid,
      { text: 'Draw a shape on a face of the part', why: 'The drawing splits the face so just that area can be pushed.', how: ['Press R or C and click on the top face of the block — the sketch goes on that face.'], check: (C) => C.feats.some((f) => f.type === 'sketch' && (f.imprint || f.plane?.type === 'face')) },
      { text: 'Push or pull that area', why: 'Pull out to add a boss, push in to cut a pocket.', how: ['Press P, hover over the new area and drag in or out; type a number + Enter for an exact depth.'], check: (C) => C.has('pushpull') },
    ],
    learn: 'Double-clicking with Push/Pull repeats the last distance on another face.',
  },
  {
    id: 'measure', level: 3, xp: 60, min: 5, title: 'Measure, guides and dimensions',
    intro: 'Guides are dashed construction lines for lining things up; dimensions are kept measurements that show on the model.',
    terms: [['Tape (T)', 'Measures and leaves guide lines.'], ['Dimension (D)', 'Places a measurement that stays on the model.']],
    goals: [
      solid,
      { text: 'Leave a guide line with the Tape', why: 'Guides give you exact points to start drawing from.', how: ['Press T, click an edge of the part and move away, then type 10 and press Enter.'], check: (C) => C.guides > 0 },
      { text: 'Place a dimension on the model', why: 'Kept dimensions document the part for whoever prints or checks it.', how: ['Inspect → Tape, switch to Dimension (D), click an edge, move out and click.'], check: (C) => C.dims > 0 },
    ],
    learn: 'Ctrl tap switches the Tape between guide line, guide point and measure-only.',
  },
  {
    id: 'pattern', level: 3, xp: 70, min: 6, title: 'Patterns and mirrors',
    intro: 'Repeat a feature in a row or around a circle, or mirror half a part to make it symmetric.',
    terms: [['Linear pattern', 'Copies in a straight row at a spacing.'], ['Circular pattern', 'Copies spaced round an axis.'], ['Mirror', 'A reflected copy across a plane.']],
    goals: [
      solid,
      { text: 'Make a pattern (linear or circular)', why: 'One pattern is easier to change than many separate copies.', how: ['Click Pattern, choose linear, set count 4 and spacing 15 mm, OK.'], check: (C) => C.has('pattern') || C.has('linear') || C.has('circular') },
      { text: 'Mirror the part or a feature', why: 'Model one half and mirror it so both sides always match.', how: ['Click Mirror, choose the plane (e.g. YZ), OK.'], check: (C) => C.has('mirror') },
    ],
    learn: 'Patterns and mirrors follow later edits: change the original and the copies update.',
  },
  {
    id: 'text', level: 3, xp: 60, min: 5, title: 'Text and engraving',
    intro: 'Name tags, labels and signs: write text in a sketch and cut it into a face (or raise it).',
    terms: [['Engrave', 'Text cut into the surface.'], ['Emboss', 'Text raised above the surface.']],
    goals: [
      solid,
      { text: 'Write some text in a sketch', why: 'Text in a sketch is a set of closed outlines like any other shape.', how: ['Sketch on the top face, choose Text, click and type.'], check: (C) => C.shapes('text').length > 0 },
      { text: 'Cut or raise the text', why: 'Extrude the text as Cut (about 0.6–1 mm deep) to engrave it.', how: ['Select the text sketch, Extrude, set operation Cut and distance 1 into the part.'], check: (C) => { const ids = new Set(C.feats.filter((f) => f.type === 'sketch' && (f.shapes || []).some((s) => s.kind === 'text')).map((f) => f.id)); return C.feats.some((f) => f.type === 'extrude' && ids.has(f.sketch)); } },
    ],
    learn: 'Fine text prints best at 6 mm high or more with a 0.4 mm nozzle.',
  },
  {
    id: 'print-ready', level: 4, xp: 80, min: 6, title: 'Ready to print',
    intro: 'Before slicing: the part must sit flat on the bed, fit the printer and be exported as STL or 3MF.',
    terms: [['Bed', 'The printer\'s build plate (size in Settings).'], ['STL / 3MF', 'Mesh files every slicer opens; 3MF keeps units and parts.']],
    goals: [
      solid,
      { text: 'Part sits on the bed (bottom at Z = 0)', why: 'Anything below the bed cannot print; floating parts print in mid-air.', how: ['Print → Lay flat, pick the face that should be down, OK.'], check: (C) => C.bounds && near(C.bounds[0][2], 0, 0.01) },
      { text: 'Part fits the print bed', why: 'The status bar shows "✓ Fits bed" — larger parts must be split.', how: ['Check the bed size in Settings; use Split to cut a big part into halves.'], check: (C) => { const bed = C.settings.bed || { w: 256, d: 256, h: 256 }; return C.vol > 0 && C.xy[1] <= Math.max(bed.w, bed.d) && C.xy[0] <= Math.min(bed.w, bed.d) && C.size[2] <= bed.h; } },
      { text: 'Export STL or 3MF', why: 'The slicer turns the mesh into printer instructions (G-code).', how: ['Print → Export → 3MF, or Slicer to open it straight in your slicer.'], check: (C) => C.ev('export') },
    ],
    learn: 'Overhangs (Print → Overhangs) show red where supports will be needed.',
  },
];

export class CadLessonRun {
  constructor(L) { this.L = L; this.events = []; this.hints = 0; this.shown = []; this.sticky = new Set(); this.completed = false; }
  record(e) { this.events.push(e); if (this.events.length > 200) this.events.shift(); }
  evaluate(C) {
    const goals = this.L.goals.map((g, i) => { let ok = false; try { ok = !!g.check(C); } catch { ok = false; } if (ok && g.event) this.sticky.add(i); return { ...g, ok: ok || this.sticky.has(i) }; });
    const complete = goals.every((g) => g.ok || g.optional);
    const newly = complete && !this.completed; if (complete) this.completed = true;
    return { goals, complete, newly, L: this.L };
  }
}
