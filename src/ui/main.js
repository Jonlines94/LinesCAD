// LinesCAD renderer: application state, commands, ribbon, history tree, dialogs, sketch mode.
import { Viewport } from './viewport.js';
import { SketchEditor, TOOLS, CONSTRAINT_TOOLS, newId, setSketchScope, N } from './sketch.js';
import { CONSTRAINT_INFO } from '../core/solver.js';
import { renderForm, el } from './forms.js';
import { icon } from './icons.js';
import { fmt } from './expr.js';
import { STD_PLANES, frameFromNormal, V, holeSpec, THREAD_SIZES, CSK_HEADS, CSK_ANGLES, NUTS, CLEARANCE } from '../core/build.js';
import { resolveParams } from '../core/expr.js';
import { installExtras } from './extras.js';
import { installTools, KEYMAPS } from './tools.js';
import { Electronics } from './electronics.js';
import { installShell } from './shell.js';
import { installCadLessons } from './cadlessonui.js';
import { installAiAssistant } from './aiassist.js';
import { migrateFile, fileText, ensureProject } from '../core/project.js';

/* global __APP_VERSION__ */
const VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';
const $ = (s) => document.querySelector(s);
const clone = (o) => JSON.parse(JSON.stringify(o));

// ---------------------------------------------------------------- host bridge
// window.lcad comes from preload.cjs in Electron. In a plain browser (dev/testing) fall back
// to downloads and a file picker so the UI still works.
const host = window.lcad || {
  browser: true,
  async open() {
    return new Promise((res) => {
      const i = el('input', { type: 'file', accept: '.lcad,application/json' });
      i.onchange = async () => { const f = i.files[0]; res(f ? { path: f.name, text: await f.text() } : null); };
      i.click();
    });
  },
  async save({ text, suggestedName, path }) { download(new Blob([text], { type: 'application/json' }), path || suggestedName); return path || suggestedName; },
  async exportFile({ suggestedName, data }) { download(new Blob([data]), suggestedName); return suggestedName; },
  initialFile: async () => null, setDirty() {}, setTitle(t) { document.title = t; }, closeNow() {}, toggleDevTools() {},
  onRequestSaveAndClose() {}, onOpenPath() {},
  // browser fallback: recent files are not available; autosave goes to localStorage
  async recent() { return []; }, async recentRemove() {},
  async autosave(data) { try { if (data == null) localStorage.removeItem('lcad.autosave'); else localStorage.setItem('lcad.autosave', JSON.stringify({ ...data, time: Date.now() })); } catch { /* storage unavailable */ } },
  async recovery() { try { return JSON.parse(localStorage.getItem('lcad.autosave') || 'null'); } catch { return null; } },
};
function download(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name || 'file' });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------------------------------------------------------------- kernel (worker)
class Kernel {
  constructor(onStatus) {
    this.seq = 0;
    this.pending = new Map();
    this.onStatus = onStatus;
    this.ready = new Promise((res, rej) => { this._res = res; this._rej = rej; });
    this.w = new Worker('worker.js', { type: 'module' });
    this.w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') { this._res(); return; }
      if (m.type === 'fatal') { this._rej(new Error(m.error)); return; }
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.type === 'error') p.rej(new Error(m.error)); else p.res(m);
    };
    this.w.onerror = (e) => { this._rej(new Error(e.message || 'Worker failed to start')); };
  }
  call(msg) {
    const id = ++this.seq;
    return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.w.postMessage({ ...msg, id }); });
  }
}

// ---------------------------------------------------------------- feature catalogue
const TYPE_NAMES = { pipe: 'Pipe', sketch: 'Sketch', extrude: 'Extrude', revolve: 'Revolve', fillet: 'Fillet', chamfer: 'Chamfer', shell: 'Shell', primitive: 'Primitive', mirror: 'Mirror', move: 'Move', loft: 'Loft', pattern: 'Pattern', import: 'Import', hole: 'Hole', countersink: 'Countersink', place: 'Lay flat', split: 'Split', sweep: 'Sweep', thread: 'Thread', joint: 'Joint', pushpull: 'Push/Pull', combine: 'Join', explode: 'Explode', delete: 'Delete', erase: 'Erase' };
const TYPE_ICONS = { pipe: 'pipe', sketch: 'sketch', extrude: 'extrude', revolve: 'revolve', fillet: 'fillet', chamfer: 'chamfer', shell: 'shell', mirror: 'mirror', move: 'move', loft: 'loft', pattern: 'pattern', import: 'import', hole: 'holefeat', countersink: 'countersink', place: 'layflat', split: 'split', sweep: 'sweep', thread: 'thread', joint: 'joint', pushpull: 'pushpull', combine: 'combine', explode: 'explode', delete: 'trash', erase: 'eraser' };
const OPS = [['join', 'Join'], ['cut', 'Cut'], ['intersect', 'Intersect'], ['new', 'New component']];
const PICKER_TYPES = { countersink: 'edges', pushpull: 'face', erase: 'edges', fillet: 'edges', chamfer: 'edges', shell: 'faces', hole: 'points', place: 'face', thread: 'cylface', joint: 'joint' };
const pickCount = (f, key) => (key === 'joint' ? (f.moving ? 1 : 0) + (f.fixed ? 1 : 0) : key === 'face' || key === 'cylface' ? (f.face ? 1 : 0) : (f[key] || []).length);
let CUR_BODIES = 1; // body count shown in the Move dialog
const HOLE_SIZES = ['M2', 'M2.5', 'M3', 'M4', 'M5', 'M6', 'M8'];

function featureFields(f) {
  switch (f.type) {
    case 'extrude': return [
      { k: 'sketch', label: 'Profile sketch', type: 'sketch' },
      { k: 'regions', label: 'Areas', type: 'picker' },
      { k: 'extent', label: 'Extent', type: 'seg', options: [['distance', 'Distance'], ['all', 'Through all']] },
      { k: 'distance', label: 'Distance', type: 'num', unit: 'mm', show: (o) => o.extent !== 'all' },
      { k: 'direction', label: 'Direction', type: 'select', options: [['normal', 'One side'], ['reverse', 'Reverse'], ['symmetric', 'Symmetric']], show: (o) => o.extent !== 'all' },
      { k: 'op', label: 'Operation', type: 'seg', options: f.op === 'auto' ? [['auto', 'Auto'], ...OPS] : OPS },
    ];
    case 'revolve': return [
      { k: 'sketch', label: 'Profile sketch', type: 'sketch' },
      { k: 'axis', label: 'Axis', type: 'seg', options: [['y', 'Sketch Y axis'], ['x', 'Sketch X axis']] },
      { k: 'angle', label: 'Angle', type: 'num', unit: '°', min: -360, max: 360 },
      { k: 'op', label: 'Operation', type: 'seg', options: OPS },
    ];
    case 'fillet': case 'chamfer': return [
      { k: 'target', label: 'Apply to', type: 'seg', options: [['edges', 'Selected edges'], ['all', 'All edges']] },
      { k: 'edges', label: 'Edges', type: 'picker', show: (o) => o.target !== 'all' },
      { k: 'radius', label: f.type === 'fillet' ? 'Radius' : 'Distance', type: 'num', unit: 'mm', min: 0.001 },
      { k: 'chain', label: 'Go all round a join', type: 'check', show: (o) => o.target !== 'all', help: 'An inside edge (where two pieces meet) is rounded all the way round the join, so the corners blend. Outside edges are only done where you pick them.' },
    ];
    case 'shell': return [
      { k: 'faces', label: 'Faces to remove', type: 'picker' },
      { k: 'thickness', label: 'Wall thickness', type: 'num', unit: 'mm', min: 0.001, help: 'Walls are grown inwards. Shell works best before fillets and small pockets.' },
    ];
    case 'primitive': {
      const dims = f.shape === 'box'
        ? [{ k: 'w', label: 'Width (X)', type: 'num', unit: 'mm', min: 0.001 }, { k: 'd', label: 'Depth (Y)', type: 'num', unit: 'mm', min: 0.001 }, { k: 'h', label: 'Height (Z)', type: 'num', unit: 'mm', min: 0.001 }]
        : f.shape === 'cylinder'
          ? [{ k: 'dia', label: 'Diameter', type: 'num', unit: 'mm', min: 0.001 }, { k: 'h', label: 'Height', type: 'num', unit: 'mm', min: 0.001 }]
          : f.shape === 'cone'
            ? [{ k: 'd1', label: 'Bottom Ø', type: 'num', unit: 'mm', min: 0 }, { k: 'd2', label: 'Top Ø', type: 'num', unit: 'mm', min: 0, help: '0 = a point. Bigger than the bottom Ø = upside-down cone.' }, { k: 'h', label: 'Height', type: 'num', unit: 'mm', min: 0.001 }]
            : f.shape === 'hex'
              ? [{ k: 'hexSize', label: 'Size', type: 'select', options: [...Object.keys(NUTS).map((x) => [x, `Same as an ${x} nut (${NUTS[x].s} mm across flats)`]), ['custom', 'Custom width']], help: 'A nut size makes the hexagon exactly as wide as that nut, so it sits flush behind it.' },
                { k: 'hexW', label: 'Across flats', type: 'num', unit: 'mm', min: 0.01, show: (o) => o.hexSize === 'custom', help: 'The width measured between two opposite flat sides (what a spanner fits).' },
                { k: 'hexAdd', label: 'Make wider by', type: 'num', unit: 'mm', show: (o) => o.hexSize !== 'custom', help: '0 = exactly the nut\'s width. A little more leaves a lip round the nut; negative makes it smaller.' },
                { k: 'h', label: 'Height', type: 'num', unit: 'mm', min: 0.001 },
                { k: 'hexRot', label: 'Turn', type: 'num', unit: '°', help: '0 = two flats facing front and back. 30 = a corner facing front.' }]
              : [{ k: 'dia', label: 'Diameter', type: 'num', unit: 'mm', min: 0.001 }];
      const middle = f.shape === 'cylinder' || f.shape === 'cone' || f.shape === 'hex' ? [
        { k: 'bore', label: 'Hole through middle', type: 'select', options: [['none', 'None'], ...(f.shape === 'hex' && f.hexSize !== 'custom' ? [['auto', 'Fits the bolt for this nut size']] : []), ...Object.keys(CLEARANCE).map((x) => [x, `${x} bolt (Ø${CLEARANCE[x]})`]), ['custom', 'Custom Ø']] },
        { k: 'boreDia', label: 'Hole Ø', type: 'num', unit: 'mm', min: 0.1, show: (o) => o.bore === 'custom' },
        { k: 'nut', label: 'Hex pocket', type: 'select', options: [['none', 'None'], ...Object.keys(NUTS).map((x) => [x, `${x} (${NUTS[x].s} mm across flats)`]), ['custom', 'Custom']], help: 'A hexagon recess down the middle that a nut or a bolt head drops into and cannot turn in.' },
        { k: 'hexFor', label: 'Pocket for', type: 'seg', options: [['nut', 'Nut'], ['head', 'Bolt head']], show: (o) => o.nut && o.nut !== 'none' && o.nut !== 'custom' },
        { k: 'nutAt', label: 'Pocket in', type: 'seg', options: [['bottom', 'Bottom'], ['top', 'Top']], show: (o) => o.nut && o.nut !== 'none' },
        { k: 'hexAF', label: 'Across flats', type: 'num', unit: 'mm', min: 0.1, show: (o) => o.nut === 'custom' },
        { k: 'hexExtra', label: 'Extra clearance', type: 'num', unit: 'mm', min: 0, show: (o) => o.nut && o.nut !== 'none' && o.nut !== 'custom', help: 'Added across the flats so a printed pocket takes the nut without forcing it.' },
        { k: 'hexDepth', label: 'Pocket depth', type: 'num', unit: 'mm', min: 0, show: (o) => o.nut && o.nut !== 'none', help: '0 = the nut thickness (or bolt head height) + 0.2 mm.' },
        { k: 'capDepth', label: 'Backing recess', type: 'num', unit: 'mm', min: 0, show: (o) => o.nut && o.nut !== 'none', help: 'A wider round seat at the mouth of the pocket, this deep, so a disc or plate can be glued in over the nut or bolt head. 0 = none. Measured from the surface, like the pocket depth — it does not move the pocket.' },
        { k: 'capDia', label: 'Recess Ø', type: 'num', unit: 'mm', min: 0, show: (o) => o.nut && o.nut !== 'none' && parseFloat(o.capDepth) > 0, help: '0 = automatic (2 mm wider than the hex corners). Make your backing disc about 0.3 mm smaller.' },
      ] : [];
      return [...dims, ...middle, { k: 'position', label: f.shape === 'sphere' ? 'Centre' : 'Base centre', type: 'xyz' }, { k: 'op', label: 'Operation', type: 'seg', options: OPS }];
    }
    case 'pipe': {
      const wall = (parseFloat(f.od) - parseFloat(f.idia)) / 2;
      return [
        { k: 'kind', label: 'Shape', type: 'seg', options: [['straight', 'Straight'], ['elbow', 'Elbow']] },
        { k: 'od', label: 'Outer Ø', type: 'num', unit: 'mm', min: 0.001 },
        { k: 'idia', label: 'Inner Ø', type: 'num', unit: 'mm', min: 0, help: Number.isFinite(wall) && wall > 0 ? `Wall ${fmt(wall, 3)} mm. 0 = solid bar.` : 'Must be smaller than the outer Ø. 0 = solid bar.' },
        { k: 'len', label: 'Length', type: 'num', unit: 'mm', min: 0.001, show: (o) => o.kind !== 'elbow' },
        { k: 'angle', label: 'Bend angle', type: 'num', unit: '°', min: 0.001, max: 180, show: (o) => o.kind === 'elbow' },
        { k: 'radius', label: 'Bend radius', type: 'num', unit: 'mm', min: 0.001, show: (o) => o.kind === 'elbow', help: 'To the pipe\'s centre line; more than half the outer Ø. Sheet-metal elbows are often 1–1.5 × the diameter.' },
        { k: 'segments', label: 'Segments', type: 'num', int: true, min: 0, max: 30, show: (o) => o.kind === 'elbow', help: '0 = smooth bend. 2 or more = straight pieces with mitred joints, like an adjustable duct elbow (5 is common for 90°).' },
        { k: 'len0', label: 'Straight at start', type: 'num', unit: 'mm', min: 0, show: (o) => o.kind === 'elbow' },
        { k: 'len1', label: 'Straight at end', type: 'num', unit: 'mm', min: 0, show: (o) => o.kind === 'elbow' },
        { k: 'lay', label: 'Orientation', type: 'seg', options: [['up', 'Standing'], ['flat', 'Lying flat']], help: 'Standing: starts on the floor going up (an elbow turns towards +X). Lying flat: on the bed, starting along +Y.' },
        { k: 'position', label: 'Start centre', type: 'xyz' },
        { k: 'op', label: 'Operation', type: 'seg', options: OPS },
      ];
    }
    case 'mirror': return [{ k: 'plane', label: 'Mirror plane', type: 'seg', options: [['YZ', 'YZ'], ['XZ', 'XZ'], ['XY', 'XY']], help: 'The body is mirrored and joined to itself.' }];
    case 'move': return [
      { k: 'body', label: 'Body', type: 'select', options: [['all', 'All bodies'], ...Array.from({ length: Math.max(1, CUR_BODIES) }, (_, i) => [String(i), `Body ${i + 1}`])], show: () => CUR_BODIES > 1 && !Array.isArray(f.bodies) },
      { k: 'dx', label: 'Move X', type: 'num', unit: 'mm' }, { k: 'dy', label: 'Move Y', type: 'num', unit: 'mm' }, { k: 'dz', label: 'Move Z', type: 'num', unit: 'mm' },
      { k: 'rx', label: 'Rotate X', type: 'num', unit: '°' }, { k: 'ry', label: 'Rotate Y', type: 'num', unit: '°' }, { k: 'rz', label: 'Rotate Z', type: 'num', unit: '°' },
      { k: 'angle', label: 'Rotate about the axis', type: 'num', unit: '°', show: () => Array.isArray(f.axis), help: `Axis ${(f.axis || []).map((v) => fmt(v, 3)).join(', ')} through ${(f.pivot || [0, 0, 0]).map((v) => fmt(v, 2)).join(', ')}` },
      { k: 'scale', label: 'Scale', type: 'num', unit: '%', min: 0.001, help: (f.pivot ? `About ${f.pivot.map((v) => fmt(v, 2)).join(', ')}.` : 'About the origin.') + ' Order: rotate, scale, then move.' },
      { k: 'copies', label: 'Copies', type: 'num', int: true, min: 0, max: 200, help: (Array.isArray(f.bodies) ? `Parts ${f.bodies.map((i) => i + 1).join(', ')} (picked in the view). ` : '') + '0 moves the parts. 1 or more keeps them and adds that many copies, each one step further (an array).' },
      { k: 'join', label: 'Join to parts it touches', type: 'check', show: () => !(Number(f.copies) > 0), help: 'A moved part that ends up touching or overlapping another becomes one solid with it. Untick to keep it a separate part.' },
    ];
    case 'loft': return [
      { k: 'sketches', label: 'Profiles (in history order)', type: 'sketches', help: 'Tick two or more sketches on different planes, e.g. offset XY planes. The first closed region of each is used.' },
      { k: 'ruled', label: 'Straight sections (ruled)', type: 'check' },
      { k: 'op', label: 'Operation', type: 'seg', options: OPS },
    ];
    case 'pattern': return [
      { k: 'kind', label: 'Type', type: 'seg', options: [['linear', 'Linear'], ['circular', 'Circular']] },
      { k: 'axis', label: 'Axis', type: 'seg', options: [['x', 'X'], ['y', 'Y'], ['z', 'Z']], help: 'Linear: direction of travel. Circular: rotation axis through the origin.' },
      { k: 'count', label: 'Count', type: 'num', int: true, min: 2, max: 200 },
      { k: 'spacing', label: 'Spacing', type: 'num', unit: 'mm', show: (o) => o.kind !== 'circular' },
      { k: 'angle', label: 'Total angle', type: 'num', unit: '°', show: (o) => o.kind === 'circular' },
    ];
    case 'hole': {
      const custom = (o) => o.size === 'custom';
      return [
        { k: 'points', label: 'Positions', type: 'picker' },
        { k: 'kind', label: 'Type', type: 'select', options: [['simple', 'Clearance (bolt passes through)'], ['counterbore', 'Counterbore (socket head)'], ['countersink', 'Countersink (flat head)'], ['insert', 'Heat-set insert'], ['tap', 'Tapped / self-tapping pilot'], ['nut', 'Hex nut / bolt head pocket']] },
        { k: 'size', label: 'Size', type: 'select', options: [...HOLE_SIZES.map((x) => [x, x]), ['custom', 'Custom']] },
        { k: 'dia', label: 'Diameter', type: 'num', unit: 'mm', min: 0.1, show: custom },
        { k: 'through', label: 'Through all', type: 'check', show: (o) => o.kind !== 'insert' },
        { k: 'depth', label: 'Depth', type: 'num', unit: 'mm', min: 0.1, show: (o) => !o.through || o.kind === 'insert' },
        { k: 'cbDia', label: 'Counterbore Ø', type: 'num', unit: 'mm', min: 0.1, show: (o) => custom(o) && o.kind === 'counterbore' },
        { k: 'cbDepth', label: 'Counterbore depth', type: 'num', unit: 'mm', min: 0.1, show: (o) => custom(o) && o.kind === 'counterbore' },
        { k: 'csDia', label: 'Countersink Ø', type: 'num', unit: 'mm', min: 0.1, show: (o) => custom(o) && o.kind === 'countersink', help: '90° countersink' },
        { k: 'hexFor', label: 'Pocket for', type: 'seg', options: [['nut', 'Nut'], ['head', 'Bolt head']], show: (o) => o.kind === 'nut' && !custom(o) },
        { k: 'hexAF', label: 'Across flats', type: 'num', unit: 'mm', min: 0.1, show: (o) => custom(o) && o.kind === 'nut' },
        { k: 'hexExtra', label: 'Extra clearance', type: 'num', unit: 'mm', min: 0, show: (o) => o.kind === 'nut' && !custom(o), help: 'Added across the flats so a printed pocket takes the nut without forcing it.' },
        { k: 'hexDepth', label: 'Pocket depth', type: 'num', unit: 'mm', min: 0, show: (o) => o.kind === 'nut', help: '0 = the nut thickness (or bolt head height) + 0.2 mm.' },
        { k: 'capDepth', label: 'Backing recess', type: 'num', unit: 'mm', min: 0, show: (o) => o.kind === 'nut', help: 'A wider round seat at the mouth of the pocket, this deep, so a disc or plate can be glued in over the nut or bolt head. 0 = none. Measured from the surface, like the pocket depth — it does not move the pocket.' },
        { k: 'capDia', label: 'Recess Ø', type: 'num', unit: 'mm', min: 0, show: (o) => o.kind === 'nut' && parseFloat(o.capDepth) > 0, help: '0 = automatic (2 mm wider than the hex corners). Make your backing disc about 0.3 mm smaller.' },
      ];
    }
    case 'countersink': {
      const custom = (o) => o.size === 'custom';
      return [
        { k: 'edges', label: 'Holes', type: 'picker', help: 'Click the rim of a hole, the inside of a hole, or a flat face to take every hole in it. Click again to remove.' },
        { k: 'size', label: 'Screw', type: 'select', options: [['auto', 'Auto (from the hole size)'], ...Object.keys(CSK_HEADS).map((x) => [x, `${x} countersunk (head Ø ${CSK_HEADS[x]})`]), ['custom', 'Custom head Ø / angle']] },
        { k: 'extra', label: 'Extra Ø', type: 'num', unit: 'mm', min: 0, show: (o) => !custom(o), help: 'Added to the screw head Ø so the head sits flush, not proud, in a printed part.' },
        { k: 'csDia', label: 'Head Ø', type: 'num', unit: 'mm', min: 0.1, show: custom, help: 'Outer Ø of the countersink at the face — take it from your screw\'s data.' },
        { k: 'angle', label: 'Angle', type: 'select', options: CSK_ANGLES.map((a) => [a, `${a}°${a === 90 ? ' (metric)' : a === 82 ? ' (imperial)' : ''}`]), show: custom },
        { k: 'recess', label: 'Recess', type: 'num', unit: 'mm', min: 0, help: 'Sinks the screw head this far below the surface, with a head-size pocket above it. To recess just one hole, use Push/Pull on its countersink.' },
        { k: 'seat', label: 'Angled holes', type: 'seg', options: [['below', 'Below surface'], ['centre', 'At hole centre']], help: 'Only matters for a hole at an angle to its face (square holes are the same either way). Below surface: the head sits just under the face all round, with a small recess on the high side. At hole centre: the head top is where the hole meets the face, so its low side stands proud.' },
      ];
    }
    case 'pushpull': return [
      { k: 'face', label: 'Face', type: 'picker', help: 'The flat face to push or pull.' },
      { k: 'distance', label: 'Distance', type: 'num', unit: 'mm', help: 'Positive pulls the face out (adds material), negative pushes it in (removes material). Or drag the arrow.' },
      { k: 'op', label: 'Operation', type: 'seg', options: [['auto', 'Auto'], ['join', 'Join'], ['cut', 'Cut'], ['new', 'New component']] },
    ];
    case 'place': return [
      { k: 'face', label: 'Face to put on the bed', type: 'picker', help: 'Pick the flat face that should touch the print bed. Leave empty to just drop the part onto the bed.' },
      { k: 'center', label: 'Centre on the bed', type: 'check' },
    ];
    case 'split': return [
      { k: 'axis', label: 'Cut across', type: 'seg', options: [['x', 'X'], ['y', 'Y'], ['z', 'Z']] },
      { k: 'offset', label: 'At', type: 'num', unit: 'mm' },
      { k: 'keep', label: 'Keep', type: 'seg', options: [['below', 'Lower'], ['above', 'Upper'], ['both', 'Both']] },
      { k: 'gap', label: 'Gap between halves', type: 'num', unit: 'mm', min: 0, show: (o) => o.keep === 'both', help: 'A Z cut places the upper half beside the lower one, both on the bed. Use Split for parts larger than your bed, or to get a flat face to print on.' },
    ];
    case 'sweep': return [
      { k: 'profile', label: 'Profile sketch', type: 'sketch', help: 'A closed shape (circles, rectangles, holes allowed). Its sketch origin is placed on the start of the path.' },
      { k: 'path', label: 'Path sketch', type: 'sketch', help: 'Draw the path with the Path tool (open polyline with optional arcs). A closed shape works too.' },
      { k: 'align', label: 'Profile', type: 'seg', options: [['auto', 'On path start'], ['inplace', 'Where drawn']] },
      { k: 'corners', label: 'Sharp corners', type: 'seg', options: [['right', 'Mitred'], ['round', 'Rounded']] },
      { k: 'op', label: 'Operation', type: 'seg', options: OPS },
    ];
    case 'thread': return [
      { k: 'face', label: 'Cylindrical face', type: 'picker', help: 'Click a shaft (external thread) or a hole (internal thread).' },
      { k: 'size', label: 'Size', type: 'select', options: [['auto', 'Automatic (from the diameter)'], ...THREAD_SIZES.map((t) => [t.name, `${t.name} × ${t.p}`])], help: 'A chosen size sets the diameter: a bigger hole is filled down to the tap-drill size, a thicker shaft is turned down to the thread size.' },
      { k: 'pitch', label: 'Pitch override', type: 'num', unit: 'mm', min: 0, help: '0 = standard coarse pitch for the size' },
      { k: 'full', label: 'Full length of the face', type: 'check' },
      { k: 'length', label: 'Thread length', type: 'num', unit: 'mm', min: 0.1, show: (o) => !o.full },
      { k: 'start', label: 'Start from', type: 'seg', options: [['bottom', 'Start of face'], ['top', 'End of face']], show: (o) => !o.full },
      { k: 'clearance', label: 'Print clearance', type: 'num', unit: 'mm', min: 0, help: 'Extra radial clearance so printed nuts and bolts fit (0.1–0.2 mm is typical for FDM).' },
      { k: 'hand', label: 'Hand', type: 'seg', options: [['right', 'Right'], ['left', 'Left']] },
    ];
    case 'joint': {
      const moves = (o) => o.kind !== 'rigid';
      return [
        { k: 'moving', label: 'Moving part — face', type: 'picker', help: 'A flat face or a round face (shaft, hole) on the part that moves.' },
        { k: 'fixed', label: 'Fixed part — face', type: 'picker', help: 'The face it attaches to. Flat faces meet face to face; round faces line up on one axis.' },
        { k: 'kind', label: 'Joint', type: 'seg', options: [['rigid', 'Rigid'], ['revolute', 'Revolute'], ['slider', 'Slider']] },
        { k: 'flip', label: 'Flip direction', type: 'check' },
        { k: 'offset', label: 'Offset', type: 'num', unit: 'mm', help: 'Gap along the fixed face normal / axis' },
        { k: 'angle', label: 'Rotation', type: 'num', unit: '°', help: 'Turn about the joint axis' },
        { k: 'value', label: 'Position', type: 'num', unit: '°', show: (o) => o.kind === 'revolute' },
        { k: 'value', label: 'Position', type: 'num', unit: 'mm', show: (o) => o.kind === 'slider' },
        { k: 'limits', label: 'Limits', type: 'check', show: moves },
        { k: 'min', label: 'Minimum', type: 'num', unit: '', show: moves },
        { k: 'max', label: 'Maximum', type: 'num', unit: '', show: moves },
      ];
    }
    case 'import': return [
      { k: 'op', label: 'Operation', type: 'seg', options: OPS, help: 'The imported solid is combined with the body. Use Move to place it. Separate bodies in the mesh come in as separate parts; small gaps are patched.' },
    ];
    case 'combine': return [
      { k: 'bodies', label: 'Components', type: 'text', help: 'Component numbers to join, e.g. 1, 2 (empty = all). Explode separates them again.' },
    ];
    case 'explode': return [
      { k: 'body', label: 'Component', type: 'num', unit: '#', int: true, min: 0, help: 'Index of the component to break apart (0 = the first one in the list).' },
    ];
  }
  return [];
}

function shapeFields(s) {
  const pos = [{ k: 'cx', label: 'Centre X', type: 'num', unit: 'mm' }, { k: 'cy', label: 'Centre Y', type: 'num', unit: 'mm' }];
  const ang = { k: 'angle', label: 'Rotation', type: 'num', unit: '°' };
  let f;
  switch (s.kind) {
    case 'rect': f = [...pos, { k: 'w', label: 'Width', type: 'num', unit: 'mm', min: 0.01 }, { k: 'h', label: 'Height', type: 'num', unit: 'mm', min: 0.01 }, { k: 'r', label: 'Corner radius', type: 'num', unit: 'mm', min: 0 }, ang]; break;
    case 'circle': f = [...pos, { k: 'd', label: 'Diameter', type: 'num', unit: 'mm', min: 0.01 }]; break;
    case 'polygon': f = [...pos, { k: 'd', label: 'Diameter (corners)', type: 'num', unit: 'mm', min: 0.01 }, { k: 'sides', label: 'Sides', type: 'num', int: true, min: 3, max: 200 }, ang]; break;
    case 'slot': f = [...pos, { k: 'len', label: 'Overall length', type: 'num', unit: 'mm', min: 0.02 }, { k: 'w', label: 'Width', type: 'num', unit: 'mm', min: 0.01 }, ang]; break;
    case 'poly': f = [{ k: 'points', label: 'Points (x, y per line)', type: 'points', help: 'Arcs and rounded corners are drawn with the Polyline tool (A) and Round corner.' }]; break;
    case 'text': f = [{ k: 'text', label: 'Text', type: 'text' }, { k: 'size', label: 'Height', type: 'num', unit: 'mm', min: 0.5 }, ...pos, ang]; break;
    case 'spline': f = [{ k: 'points', label: 'Through points (x, y per line)', type: 'points', help: 'A smooth curve through these points. Drag the points in the view to reshape it.' }, { k: 'open', label: 'Open curve (for sweep paths)', type: 'check' }]; break;
    case 'offset': f = [{ k: 'dist', label: 'Offset distance', type: 'num', unit: 'mm', help: 'Positive = outwards, negative = inwards. Follows the original shape.' }]; break;
    case 'faceoff': f = [{ k: 'dist', label: 'Offset inwards', type: 'num', unit: 'mm', help: 'Distance in from the face’s edge (negative = outwards). It follows the face when the part changes.' }]; break;
    case 'proj': f = []; break;
    default: f = [];
  }
  const cons = { k: 'construction', label: 'Construction (reference only, not part of the profile)', type: 'check' };
  if (s.kind === 'proj' || s.kind === 'offset' || s.kind === 'faceoff') return [{ k: 'op', label: 'Type', type: 'seg', options: [['add', 'Profile'], ['cut', 'Hole']] }, ...f, cons];
  const lin = (o) => o.pattern && o.pattern.type === 'linear';
  const cir = (o) => o.pattern && o.pattern.type === 'circular';
  return [
    { k: 'op', label: 'Type', type: 'seg', options: [['add', 'Profile'], ['cut', 'Hole']] },
    ...f,
    { k: 'pattern.type', label: 'Pattern', type: 'select', options: [['none', 'None'], ['linear', 'Linear (grid)'], ['circular', 'Circular']] },
    { k: 'pattern.nx', label: 'Count X', type: 'num', int: true, min: 1, max: 400, show: lin },
    { k: 'pattern.dx', label: 'Spacing X', type: 'num', unit: 'mm', show: lin },
    { k: 'pattern.ny', label: 'Count Y', type: 'num', int: true, min: 1, max: 400, show: lin },
    { k: 'pattern.dy', label: 'Spacing Y', type: 'num', unit: 'mm', show: lin },
    { k: 'pattern.count', label: 'Count', type: 'num', int: true, min: 1, max: 400, show: cir },
    { k: 'pattern.angle', label: 'Total angle', type: 'num', unit: '°', show: cir },
    { k: 'pattern.ox', label: 'Centre X', type: 'num', unit: 'mm', show: cir },
    { k: 'pattern.oy', label: 'Centre Y', type: 'num', unit: 'mm', show: cir },
    cons,
  ];
}
const PATTERN_DEFAULTS = { linear: { nx: 3, ny: 1, dx: 10, dy: 10 }, circular: { count: 6, angle: 360, ox: 0, oy: 0 } };
const KIND_NAMES = { rect: 'Rectangle', circle: 'Circle', polygon: 'Polygon', slot: 'Slot', poly: 'Polyline', text: 'Text', path: 'Path', spline: 'Spline', offset: 'Offset', faceoff: 'Offset of the face edge', proj: 'Projected' };
const kindName = (s) => (s.kind === 'poly' && s.open ? 'Path' : s.kind === 'spline' && s.open ? 'Spline path' : KIND_NAMES[s.kind] || s.kind);

// ---------------------------------------------------------------- app
class App {
  constructor() {
    this.doc = { features: [], rollback: null, params: [], blobs: {}, appearance: {} };
    this.settings = loadSettings();
    this.hist = [JSON.stringify(this.doc)];
    this.hIdx = 0;
    this.savedJSON = this.hist[0];
    this.filePath = null;
    this.results = {};
    this.sketchData = {};
    this.mode = 'model'; // model | plane | sketch | dialog
    this.session = null;
    this.sel = { faces: [], edges: [] };
    this.hover = { face: -1, edge: -1 };
    this.treeSel = null;
    this.prefs = { polygonSides: 6, slotWidth: 6 };
    this.lastStats = null;

    this.vp = new Viewport($('#viewport'));
    this.host = host;
    this.workspace = 'design';
    this.elec = new Electronics(this, $('#main'));
    this.vp.onHome = () => this.homeView();
    this.applySettings();
    this.editor = new SketchEditor(this);
    this.kernel = new Kernel();
    this._busy = false; this._want = false;
    this._fitNext = true;

    this.renderRibbon();
    this.renderViewButtons();
    this.renderDisplayBar();
    this.renderTree();
    this.bindViewport();
    this.bindKeys();
    this.bindTreeDrag();
    this.updateTitle();
    this.initShell();

    host.onRequestSaveAndClose(async () => { if (await this.save()) host.closeNow(); });
    host.onOpenPath((p) => this.open(p));

    this.kernel.ready.then(async () => {
      $('#loading').remove();
      const f = await host.initialFile();
      if (f) await this.open(f);
      else { this.requestRebuild(); await this.startup(); }
      this.scheduleUpdateChecks();
    }, (e) => {
      $('#loading').innerHTML = '';
      $('#loading').append(el('div', { class: 'fatal' }, el('b', { text: 'The geometry kernel failed to start.' }), el('div', { text: e.message })));
    });
  }

  // ============================================================ state helpers
  feat(id) { return this.doc.features.find((f) => f.id === id); }
  idx(id) { return this.doc.features.findIndex((f) => f.id === id); }
  editFeature() { return this.session ? this.feat(this.session.id) : null; }
  get dirty() { return JSON.stringify(this.doc) !== this.savedJSON || !!this._versionsDirty; }

  nextName(type, shape) {
    const base = type === 'primitive' ? { box: 'Box', cylinder: 'Cylinder', sphere: 'Sphere', cone: 'Cone', hex: 'Hexagon' }[shape] : TYPE_NAMES[type];
    let n = 1;
    const names = new Set(this.doc.features.map((f) => f.name));
    while (names.has(base + n)) n++;
    return base + n;
  }

  commit() {
    const j = JSON.stringify(this.doc);
    if (j === this.hist[this.hIdx]) { this.afterChange(); return; }
    this.hist = this.hist.slice(0, this.hIdx + 1);
    this.hist.push(j);
    if (this.hist.length > 200) this.hist.shift();
    this.hIdx = this.hist.length - 1;
    this.afterChange();
  }
  setWorkspace(ws, tab) {
    if (ws === 'electronics' && this.mode !== 'model') { if (this.mode === 'pushpull') this.endPushPull(); else if (this.mode === 'measure') this.endMeasure(); else if (this.mode === 'draw') this.endDraw(); else if (this.session) this.endSession(false); }
    this.workspace = ws;
    this.hideWelcome?.();
    this.elec.show(ws === 'electronics', tab);
    this.renderRibbon();
    if (ws === 'design') { this.vp.resize(); this.vp.requestRender(); }
  }
  afterChange() { if (this.elec?.active) this.elec.refresh(); this.updateTitle(); this.renderTree(); this.requestRebuild(); this.scheduleAutosave(); this.renderAnnotations(); }

  // resolved user parameters (name → value); shared by forms, sketch editor and labels
  get scope() {
    const j = JSON.stringify(this.doc.params || []);
    if (j !== this._scopeKey) { this._scopeKey = j; this._scope = resolveParams(this.doc.params); setSketchScope(this._scope.scope); }
    return this._scope.scope;
  }

  undo() {
    if (this.session) return this.sessionUndo();
    if (this.hIdx <= 0) return this.toast('Nothing to undo');
    this.hIdx--; this.doc = JSON.parse(this.hist[this.hIdx]); this.clearSel(); this.afterChange();
  }
  redo() {
    if (this.session) return this.sessionRedo();
    if (this.hIdx >= this.hist.length - 1) return this.toast('Nothing to redo');
    this.hIdx++; this.doc = JSON.parse(this.hist[this.hIdx]); this.clearSel(); this.afterChange();
  }

  // ---- edit sessions: a working copy with its own undo stack; OK commits, Cancel restores
  beginSession(kind, id, isNew, origJSON) {
    this.session = { kind, id, isNew, orig: origJSON ?? this.hist[this.hIdx], stack: [], redo: [], last: JSON.stringify(this.doc), preview: false, picker: null };
    this.mode = kind;
  }
  sessionChanged(live = false) {
    const s = this.session; if (!s) return;
    if (!live) {
      const j = JSON.stringify(this.doc);
      if (j !== s.last) { s.stack.push(s.last); s.redo = []; s.last = j; }
    }
    this.renderTree();
    this.updateManipulator();
    this.requestRebuild();
  }
  sessionUndo() {
    const s = this.session;
    const cur = JSON.stringify(this.doc);
    if (cur !== s.last) { s.redo.push(cur); this.doc = JSON.parse(s.last); }
    else if (s.stack.length) { s.redo.push(cur); s.last = s.stack.pop(); this.doc = JSON.parse(s.last); }
    else return this.toast('Nothing to undo in this ' + (s.kind === 'sketch' ? 'sketch' : 'dialog'));
    this.refreshSession();
  }
  sessionRedo() {
    const s = this.session;
    if (!s.redo.length) return this.toast('Nothing to redo');
    s.stack.push(s.last); s.last = s.redo.pop(); this.doc = JSON.parse(s.last);
    this.refreshSession();
  }
  refreshSession() {
    if (!this.session) return;
    if (this.session.kind === 'sketch') { this.editor.selected = this.editor.feature?.shapes?.some((x) => x.id === this.editor.selected) ? this.editor.selected : null; this.renderSketchPanel(); }
    else if (this.session.kind === 'dialog') this.renderDialog();
    this.renderTree(); this.requestRebuild();
  }
  endSession(ok) {
    const s = this.session; if (!s) return;
    this.stopJointAnim();
    this.vp.setManipulator(null);
    this.vp.setPushPreview(null);
    this._regionHover = null; this.vp.setRegions([]);
    if (!ok) this.doc = JSON.parse(s.orig);
    this.session = null;
    this.mode = 'model';
    this.vp.setGhost(false);
    this.vp.showGrid(!this._gridOff);
    this.vp.setLabels([]);
    if (!this.measure) this.vp.setMeasure(null);
    this.vp.setSketchFrame(null);
    this.vp.setPreview(null);
    this.vp.setCursor(null);
    this.vp.cam.leftButtonNav = !!this.settings.leftOrbit;
    this.hidePanel();
    this.setHint('');
    this.clearSel();
    this.renderRibbon();
    if (ok) this.commit(); else this.afterChange();
  }

  // ============================================================ rebuild
  requestRebuild() {
    void this.scope; // keep the sketch editor's parameter scope current
    this._want = true;
    if (!this._busy) this._runRebuild();
  }
  async _runRebuild() {
    this._want = false;
    this._busy = true;
    const busyTimer = setTimeout(() => { $('#busy').hidden = false; }, 250);
    try {
      await this.kernel.ready;
      const doc = clone(this.doc);
      const s = this.session;
      let r, meshMsg;
      if (s && (s.kind === 'sketch' || s.kind === 'dialog')) {
        const i = this.idx(s.id);
        const pick = s.kind === 'dialog' && PICKER_TYPES[this.feat(s.id)?.type] && !s.preview;
        if (pick) {
          // show the body *before* this feature so its faces/edges can be picked, but still
          // compute the feature to report errors
          meshMsg = await this.kernel.call({ type: 'rebuild', doc: { ...doc, rollback: i } });
          r = await this.kernel.call({ type: 'rebuild', doc: { ...doc, rollback: i + 1 }, mesh: false });
        } else {
          r = await this.kernel.call({ type: 'rebuild', doc: { ...doc, rollback: i + 1 } });
          meshMsg = r;
        }
      } else {
        r = await this.kernel.call({ type: 'rebuild', doc });
        meshMsg = r;
      }
      this.applyRebuild(r, meshMsg);
    } catch (e) {
      this.toast('Rebuild failed: ' + e.message, 'error');
    } finally {
      clearTimeout(busyTimer);
      $('#busy').hidden = true;
      this._busy = false;
      if (this._want) this._runRebuild();
    }
  }

  applyRebuild(r, m) {
    this.results = r.results;
    this.sketchData = r.sketches;
    if (this.mode === 'pushpull' && this.ppGaps) this.ppGaps(false);
    if (m.mesh) this.vp.setMesh(m.mesh);
    else if (m.empty) this.vp.setMesh(null);
    const md = this.vp.meshData;
    if (this._fitNext && md && !m.empty) { this._fitNext = false; this.vp.cam.fit(md.bounds, false); }
    // keep the camera still while a dialog is open so changes (e.g. a negative extrude) are visible as movement;
    // only re-frame when the result has left the view almost entirely
    else if (m.mesh && this.mode === 'dialog') {
      // frame the new result together with what was there before (body / sketch plane), so the change reads as movement
      const pts = [m.mesh.bounds[0], m.mesh.bounds[1]];
      if (this._dlgBounds) pts.push(...this._dlgBounds);
      const ef = this.editFeature(), inf = ef?.type === 'extrude' ? this.extrudeInfo(ef) : null;
      if (inf) pts.push(inf.o);
      const u = [[0, 1, 2].map((k) => Math.min(...pts.map((q) => q[k]))), [0, 1, 2].map((k) => Math.max(...pts.map((q) => q[k])))];
      if (!this._manipDrag && !this.vp.inView(u, 0.9)) this.vp.cam.fit(u);
    } else if (m.mesh && this.mode !== 'sketch' && !this.vp.inView(m.mesh.bounds)) this.vp.cam.fit(m.mesh.bounds);
    this.updateManipulator();
    if (this.pp && this.pp.pending) this.ppAfterRebuild();
    if (this._xfPending) this.xfAfterRebuild();
    if (m.mesh) this.offerJoinTouching(m.mesh);
    // status bar
    if (md && !m.empty) {
      const b = md.bounds, sz = [0, 1, 2].map((k) => b[1][k] - b[0][k]);
      $('#st-size').textContent = `${fmt(sz[0])} × ${fmt(sz[1])} × ${fmt(sz[2])} mm`;
      $('#st-vol').textContent = `${fmt(md.volume / 1000, 2)} cm³`;
      this.renderEstimate(md);
      const bed = this.settings.bed;
      const fits = sz[0] <= bed.w + 1e-6 && sz[1] <= bed.d + 1e-6 && sz[2] <= bed.h + 1e-6;
      const fitsRot = sz[1] <= bed.w + 1e-6 && sz[0] <= bed.d + 1e-6 && sz[2] <= bed.h + 1e-6;
      const sb = $('#st-bed');
      sb.textContent = fits ? '✓ Fits bed' : fitsRot ? '↻ Fits bed if rotated 90°' : '✖ Larger than bed';
      sb.className = fits ? 'ok' : fitsRot ? 'warn' : 'err';
      sb.title = `Print bed ${bed.w} × ${bed.d} × ${bed.h} mm (Settings)`;
    } else {
      $('#st-size').textContent = 'No body'; $('#st-vol').textContent = ''; $('#st-mass').textContent = ''; $('#st-bed').textContent = '';
    }
    this.vp.setBodyColor(parseInt((this.doc.appearance?.color || '#b8c4d0').slice(1), 16));
    if (this.vp.materialKey !== (this.doc.appearance?.material || 'pla')) this.vp.setMaterial(this.doc.appearance?.material);
    if (this.measure) this.refreshMeasure();
    if (this.sectionState) this.renderInspect();
    $('#st-time').textContent = `rebuild ${r.ms} ms${r.reused ? ` · ${r.reused} cached` : ''}`;
    const errs = Object.entries(r.results).filter(([, x]) => !x.ok);
    $('#st-msg').textContent = errs.length ? `⚠ ${errs.length} feature${errs.length > 1 ? 's' : ''} failed` : '';
    $('#st-msg').className = errs.length ? 'err' : '';
    this.renderTree();
    this.renderSketchLines();
    this.updateHighlight();
    if (this.session?.kind === 'dialog') this.renderDialogStatus();
    if (this.session?.kind === 'sketch') { this.renderSketchStatus(); this.renderSketchDims(); }
    if (r.paramErrors && Object.keys(r.paramErrors).length) $('#st-msg').textContent = `⚠ Parameter error: ${Object.entries(r.paramErrors).map(([k, v]) => `${k}: ${v}`).join('; ')}`, $('#st-msg').className = 'err';
  }

  // ============================================================ viewport interaction
  bindViewport() {
    const d = this.vp.dom;
    let hoverRaf = 0, lastMove = null;
    d.addEventListener('pointermove', (e) => {
      lastMove = e;
      if (this.mode === 'sketch') { if (!this.editor.onDragMove(e)) this.editor.onMove(e); return; }
      if (this.mode === 'pushpull') { this.ppMove(e); return; }
      if (this.mode === 'draw') { this.drawHover(e); return; }
      if (this.mode === 'tool') { this.toolMove(e); return; }
      if (this.mode === 'model' && this._box && this.boxMove(e)) return;
      if (this.mode === 'dialog' && !this._manipDrag) d.style.cursor = this.vp.manipHit(e) ? 'grab' : '';
      if (hoverRaf) return;
      hoverRaf = requestAnimationFrame(() => { hoverRaf = 0; this.onHover(lastMove); });
    });
    d.addEventListener('pointerdown', (e) => {
      if (this.mode === 'dialog' && e.button === 0 && this.vp.manipHit(e)) { e.stopImmediatePropagation(); e.preventDefault(); this.startManipDrag(e); }
      else if (this.mode === 'pushpull' && e.button === 0 && this.ppDown(e)) { e.stopImmediatePropagation(); e.preventDefault(); }
      else if (this.mode === 'measure' && e.button === 0 && this.annoDragStart(e)) { e.stopImmediatePropagation(); e.preventDefault(); }
    }, true);
    d.addEventListener('pointerup', (e) => { if (this.mode === 'pushpull') this.ppUp(e); });
    d.addEventListener('pointerdown', (e) => {
      if (this.mode === 'tool') this.toolDown(e);
      else if (this.mode === 'model' && e.button === 0) { this.boxDown(e); if (this._box) try { d.setPointerCapture(e.pointerId); } catch { /* */ } }
    });
    d.addEventListener('pointerup', (e) => { if (this.mode === 'tool') this.toolUp(e); else if (this._box) this.boxUp(e); });
    d.addEventListener('pointerdown', (e) => { if (this.mode === 'sketch') this.editor.onDown(e); });
    d.addEventListener('pointerup', (e) => { if (this.mode === 'sketch') this.editor.onUp(e); });
    d.addEventListener('pointerleave', () => { this.hover = { face: -1, edge: -1 }; this.updateHighlight(); this.vp.setCursor(null); });
    d.addEventListener('click', (e) => {
      if (e.button !== 0 || this.vp.cam.dragging || this._boxJust) return;
      d.focus();
      if (this.mode === 'tool') { this.toolClick(e); return; }
      if (this.mode === 'sketch') this.editor.onClick(e);
      else if (this.mode === 'pushpull') return;
      else if (this.mode === 'draw') this.drawClick(e);
      else if (this.mode === 'measure') this.onMeasurePick(e);
      else this.onPick(e);
    });
    d.addEventListener('dblclick', (e) => {
      if (this.mode === 'sketch') this.editor.onDblClick(e);
      else if (this.mode === 'pushpull') this.ppDbl(e);
      else if (this.mode === 'model') this.dblSelect(e); // SketchUp / Fusion: double-click selects the whole part
    });
  }

  pickFilter() {
    if (this.mode === 'plane') return { edges: false, planarOnly: true };
    if (this.mode === 'measure') return { vertices: true };
    if (this.mode === 'dialog') {
      const t = PICKER_TYPES[this.editFeature()?.type];
      if (!t) return null;
      if (this.editFeature()?.type === 'countersink') return {}; // rims, hole walls or a whole flat face
      return t === 'edges' ? { faces: false } : { edges: false, planarOnly: t === 'points' || (t === 'face' && this.editFeature()?.type !== 'pushpull') };
      // (cylface / joint: any face, checked on click)
      // (cylface: any face, checked on click)
    }
    return {};
  }

  onHover(e) {
    if (!e) return;
    if (this.mode === 'measure' && this.measure?.mode === 'tape') { this.tapeHover(e); return; }
    if (this.mode === 'measure' && this.measure?.mode === 'dim') { this.dimHover(e); return; }
    if (this.mode === 'dialog' && this.editFeature()?.type === 'extrude') { this.regionHover(e); return; }
    const f = this.pickFilter();
    const p = f ? this.vp.pick(e, f) : null;
    const h = { face: p?.kind === 'face' ? p.index : -1, edge: p?.kind === 'edge' ? p.index : -1 };
    if (this.mode === 'measure') this.vp.setCursorPoint(p?.kind === 'vertex' ? p.point : null);
    if (h.face !== this.hover.face || h.edge !== this.hover.edge) { this.hover = h; this.updateHighlight(); }
  }

  onPick(e) {
    if (this.mode === 'dialog' && this.editFeature()?.type === 'extrude') { this.regionPick(e); return; }
    const f = this.pickFilter();
    if (!f) return;
    const p = this.vp.pick(e, f);
    const md = this.vp.meshData;
    if (this.mode === 'plane') {
      if (p && p.kind === 'face') this.createSketchOnFace(p.index);
      return;
    }
    if (this.mode === 'dialog') {
      const s = this.session, ft = this.editFeature();
      if (s.preview) {
        s.preview = false; this.renderDialog(); this.requestRebuild();
        this.toast('Preview off — showing the body before this feature so you can pick');
        return;
      }
      if (!p) return;
      const key = PICKER_TYPES[ft.type];
      if (ft.type === 'countersink') { if (this.cskToggle(ft, p)) { this.sessionChanged(); this.renderDialog(); this.updateHighlight(); } return; }
      if (key === 'points') { this.pickHolePoint(ft, p, e); return; }
      if (key === 'cylface') {
        const fi = md.faceInfo[p.index];
        if (!/CYLI/.test(fi.type || '')) { this.toast('Pick a cylindrical face — the side of a shaft or the inside of a hole'); return; }
        ft.face = { p: p.point.map((x) => Math.round(x * 1e4) / 1e4), n: fi.n, t: fi.type };
        this.sessionChanged(); this.renderDialog(); this.updateHighlight(); return;
      }
      if (key === 'joint') { this.pickJointFace(ft, p); return; }
      if (key === 'face' && ft.type === 'pushpull' && !md.faceInfo[p.index].planar) {
        if (!/CYLI/.test(md.faceInfo[p.index].type || '')) { this.toast('Push/Pull works on flat faces and round shafts or holes'); return; }
        ft.face = { ...this.ppTarget({ index: p.index, point: p.point, normal: p.normal, curved: true }).ref };
        this.sessionChanged(); this.renderDialog(); return;
      }
      if (key === 'face') {
        ft.face = ft.face && this.refIndex('faces', ft.face) === p.index ? null : this.faceRef(p.index);
        this.sessionChanged(); this.renderDialog(); return;
      }
      if (ft.target === 'all') { ft.target = 'edges'; }
      const list = ft[key] || (ft[key] = []);
      const ref = key === 'edges' ? this.edgeRef(p.index) : this.faceRef(p.index);
      const existing = list.findIndex((r) => this.refIndex(key, r) === p.index);
      if (existing >= 0) list.splice(existing, 1); else list.push(ref);
      this.sessionChanged();
      this.renderDialog();
      return;
    }
    // model mode: select faces / edges (Ctrl/Shift adds)
    const add = e.ctrlKey || e.metaKey || e.shiftKey;
    if (!p) { if (!add) this.clearSel(); return; }
    const k = p.kind === 'face' ? 'faces' : 'edges';
    const other = k === 'faces' ? 'edges' : 'faces';
    if (!add) this.sel = { faces: [], edges: [] };
    else this.sel[other] = this.sel[other];
    const i = this.sel[k].indexOf(p.index);
    if (i >= 0) this.sel[k].splice(i, 1); else this.sel[k].push(p.index);
    this.updateHighlight();
    this.updateSelHint();
  }

  clearSel() { this.sel = { faces: [], edges: [] }; this.updateHighlight(); this.updateSelHint(); }
  updateSelHint() {
    if (this.mode !== 'model') return;
    const n = this.sel.faces.length, m = this.sel.edges.length;
    if (!n && !m) { this.setHint(''); return; }
    const parts = [];
    if (n) parts.push(`${n} face${n > 1 ? 's' : ''}`);
    if (m) parts.push(`${m} edge${m > 1 ? 's' : ''}`);
    const tips = [];
    if (n === 1 && this.vp.meshData?.faceInfo[this.sel.faces[0]]?.planar) tips.push('Sketch to draw on this face');
    if (m) tips.push('Fillet or Chamfer to round them');
    if (n) tips.push('Shell to open the selected faces');
    this.setHint(`${parts.join(', ')} selected — ${tips.join(' · ')}`);
  }

  // cylindrical face nearest to a picked point (face centres lie on the axis, so match by distance to the mesh)
  cylFaceIndex(p) {
    const md = this.vp.meshData; if (!md) return -1;
    let best = -1, bd = Infinity;
    for (const g of md.faceGroups) {
      if (g.face < 0 || !/CYLI/.test(md.faceInfo[g.face].type || '')) continue;
      for (let t = g.start; t < g.start + g.count; t++) {
        const vi = md.triangles[t] * 3;
        const d = Math.hypot(md.vertices[vi] - p[0], md.vertices[vi + 1] - p[1], md.vertices[vi + 2] - p[2]);
        if (d < bd) { bd = d; best = g.face; }
      }
    }
    return best;
  }

  // map a stored reference to the index of the matching face/edge in the displayed mesh
  refIndex(key, ref) {
    const md = this.vp.meshData; if (!md) return -1;
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    let best = -1, bd = Infinity;
    if (key === 'edges') md.edgeInfo.forEach((e, i) => { const d = dist(e.m, ref.p); if (d < bd) { bd = d; best = i; } });
    else md.faceInfo.forEach((f, i) => {
      if (ref.n && f.n && V.dot(f.n, ref.n) < 0.999) return;
      const d = dist(f.c, ref.p); if (d < bd) { bd = d; best = i; }
    });
    return bd < 0.5 ? best : -1;
  }

  // ---- topology-aware references (position + face type + adjacent-face signature)
  // Countersink picking: a round edge (a hole rim), a hole's wall (its rim nearest the click, on a
  // flat face) or a flat face (every round edge in it). The kernel checks which really are holes.
  cskToggle(f, p, quiet) {
    const md = this.vp.meshData; if (!md || !p) return false;
    const E = md.edgeInfo, F = md.faceInfo;
    // a hole rim = an edge between a flat face and a round (cylinder) face; it may be a circle or,
    // where the hole meets an angled face, an ellipse
    const facesOf = new Map();
    F.forEach((fi, k) => (fi.edges || []).forEach((i) => { if (!facesOf.has(i)) facesOf.set(i, []); facesOf.get(i).push(k); }));
    const round = (i) => { const fs = facesOf.get(i) || []; return !!E[i] && fs.some((k) => F[k].planar) && fs.some((k) => /CYLI/.test(F[k].type || '')); };
    const onFlat = () => true;
    let add = [];
    if (p.kind === 'edge') {
      if (!round(p.index)) { if (!quiet) this.toast('Click the rim of a hole — where a round hole meets a flat face'); return false; }
      add = [p.index];
    } else if (p.kind === 'face') {
      const fi = F[p.index];
      const rims = (fi.edges || []).filter((i) => round(i) && onFlat(i));
      if (/CYLI/.test(fi.type || '')) {
        if (!rims.length) { if (!quiet) this.toast('That round face does not meet a flat face'); return false; }
        const q = p.point || fi.c;
        add = [rims.reduce((a, b) => (V.dist(E[a].m, q) <= V.dist(E[b].m, q) ? a : b))];
      } else if (fi.planar) {
        add = rims;
        if (!add.length) { if (!quiet) this.toast('No round holes in that face'); return false; }
      } else { if (!quiet) this.toast('Click a hole\'s rim, its inside, or a flat face with holes'); return false; }
    } else return false;
    const list = f.edges || (f.edges = []);
    const at = (i) => list.findIndex((r) => this.refIndex('edges', r) === i);
    // one face click toggles all its holes together: remove them all if they are all picked already
    const all = add.every((i) => at(i) >= 0);
    for (const i of add) { const k = at(i); if (all && !quiet) list.splice(k, 1); else if (k < 0) list.push(this.edgeRef(i)); }
    return true;
  }
  edgeRef(i) {
    const e = this.vp.meshData?.edgeInfo[i]; if (!e) return null;
    const r = { p: e.m };
    if (e.type) r.t = e.type;
    if (e.adj) r.adj = e.adj;
    return r;
  }
  faceRef(i) {
    const fi = this.vp.meshData?.faceInfo[i]; if (!fi) return null;
    const r = { p: fi.c, n: fi.n };
    if (fi.type) r.t = fi.type;
    return r;
  }
  faceEdges(i) { return this.vp.meshData?.faceInfo[i]?.edges || []; }

  // ---- extrude: drag arrow + automatic Join/Cut (Fusion-style)
  extrudeInfo(f) {
    const sk = this.feat(f.sketch); if (!sk) return null;
    const fr = this.sketchFrame(sk);
    const sd = this.sketchData[sk.id];
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const sh of sd?.shapes || []) {
      const shape = sk.shapes.find((x) => x.id === sh.id);
      if (!sh.lines || shape?.op === 'cut' || shape?.construction) continue;
      for (let i = 0; i < sh.lines.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], sh.lines[i + k]); hi[k] = Math.max(hi[k], sh.lines[i + k]); }
    }
    let o = Number.isFinite(lo[0]) ? lo.map((v, k) => (v + hi[k]) / 2) : fr.o;
    if (f.regions?.length && sd?.cells?.length) {
      // the arrow sits on the picked area(s)
      const cs = f.regions.map((q) => this.cellIndexAt(sd, q)).filter((i) => i >= 0).map((i) => sd.cells[i].c);
      if (cs.length) o = cs.reduce((a, c) => a.map((v, k) => v + c[k] / cs.length), [0, 0, 0]);
    }
    return { o, n: fr.n, onFace: sk.plane?.type === 'face' };
  }
  // signed distance along the sketch normal (negative = below the sketch / into the face it sits on)
  extrudeSigned(f) { const d = N(f.distance, 0); return f.direction === 'reverse' ? -d : d; }
  updateManipulator() {
    const f = this.mode === 'dialog' ? this.editFeature() : null;
    if (f && f.type === 'pushpull') {
      const d = N(f.distance, 0), r = f.face;
      if (!r) { this.vp.setManipulator(null); this.vp.setPushPreview(null); return; }
      this.vp.setManipulator({ o: r.p, n: r.n, value: d, hot: !!this._manipDrag, label: `${fmt(d, 2)} mm · ${d >= 0 ? 'Pull' : 'Push'}` });
      const curved = /CYLI/.test(r.t || '');
      const fi = curved ? this.cylFaceIndex(r.p) : this.refIndex('faces', r);
      this.vp.setPushPreview(!this.session?.preview && fi >= 0 ? { face: fi, d, curved } : null);
      return;
    }
    this.vp.setPushPreview(null);
    if (!f || f.type !== 'extrude' || f.extent === 'all') { this.vp.setManipulator(null); return; }
    const inf = this.extrudeInfo(f); if (!inf) { this.vp.setManipulator(null); return; }
    const sym = f.direction === 'symmetric', v = this.extrudeSigned(f);
    this.vp.setManipulator({ o: inf.o, n: inf.n, value: sym ? Math.abs(N(f.distance, 0)) : v, sym, hot: !!this._manipDrag,
      label: `${fmt(sym ? Math.abs(N(f.distance, 0)) : v, 2)} mm${sym ? ' (symmetric)' : ''}${(f.op || 'join') === 'cut' ? ' · Cut' : ''}` });
  }
  // Extruding a face sketch into its body joins nothing: switch to Cut automatically (and back), unless the user chose the operation.
  extrudeAutoOp(f) {
    const s = this.session; if (!s) return false;
    if (s.lastOp !== undefined && f.op !== s.lastOp) s.opTouched = true;
    s.lastOp = f.op;
    if (s.opTouched || f.extent === 'all' || f.direction === 'symmetric') return false;
    const inf = this.extrudeInfo(f); if (!inf || !inf.onFace) return false;
    const into = this.extrudeSigned(f) < 0;
    if (into && (f.op || 'join') === 'join') { f.op = 'cut'; s.lastOp = 'cut'; s.autoCut = true; this.toast('Extruding into the body — switched to Cut (choose Join to override)'); return true; }
    if (!into && s.autoCut && f.op === 'cut') { f.op = 'join'; s.lastOp = 'join'; s.autoCut = false; return true; }
    return false;
  }
  startManipDrag(e) {
    // a half-typed dialog field would commit its old value when the dialog re-renders after the drag
    const ae = document.activeElement;
    if (ae && ae !== document.body && ae.closest?.('#panel')) ae.blur();
    const f = this.editFeature(); if (!f) return;
    const d = this.vp.dom;
    const pp = f.type === 'pushpull';
    const sym = !pp && f.direction === 'symmetric';
    const t0 = this.vp.manipParam(e);
    const start = pp ? N(f.distance, 0) : sym ? Math.abs(N(f.distance, 0)) / 2 : this.extrudeSigned(f);
    const off = start - t0; // keep the grab point under the cursor
    this._manipDrag = { id: e.pointerId };
    d.setPointerCapture(e.pointerId);
    const move = (ev) => {
      let t = this.vp.manipParam(ev) + off;
      const step = ev.shiftKey ? 0.1 : ev.altKey ? 0.001 : 0.5;
      t = Math.round(t / step) * step;
      if (pp) { if (Math.abs(t) < 1e-9) t = t < 0 ? -step : step; f.distance = Math.round(t * 1000) / 1000; }
      else if (sym) f.distance = Math.max(step, Math.round(Math.abs(t) * 2 * 1000) / 1000);
      else {
        if (Math.abs(t) < 1e-9) t = t < 0 ? -step : step;
        f.direction = 'normal'; f.distance = Math.round(t * 1000) / 1000;
        this.extrudeAutoOp(f);
      }
      this.sessionChanged(true);
    };
    const up = () => {
      d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', up); d.removeEventListener('pointercancel', up);
      try { d.releasePointerCapture(e.pointerId); } catch { /* */ }
      this._manipDrag = null;
      this.vp.cam._suppressClick = true; setTimeout(() => (this.vp.cam._suppressClick = false), 0);
      this.sessionChanged(false); this.renderDialog();
    };
    d.addEventListener('pointermove', move); d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
    this.updateManipulator();
  }

  // ---- joints
  jointFaceIndex(r) { return r.t && /CYLI/.test(r.t) ? this.cylFaceIndex(r.p) : this.refIndex('faces', r); }
  pickJointFace(ft, p) {
    const md = this.vp.meshData, fi = md.faceInfo[p.index];
    const cyl = /CYLI/.test(fi.type || '');
    if (!fi.planar && !cyl) { this.toast('Pick a flat face or a round face (shaft or hole)'); return; }
    const ref = cyl ? { p: p.point.map((x) => Math.round(x * 1e4) / 1e4), n: fi.n, t: fi.type } : this.faceRef(p.index);
    const slot = this.jointSlot || 'moving';
    const other = slot === 'moving' ? 'fixed' : 'moving';
    if (ft[other] && md.faceBody && this.jointFaceIndex(ft[other]) >= 0 && md.faceBody[this.jointFaceIndex(ft[other])] === md.faceBody[p.index]) {
      this.toast('That face is on the same body — pick a face on the other part'); return;
    }
    ft[slot] = ref;
    if (!ft[other]) this.jointSlot = other;
    this.sessionChanged(); this.renderDialog(); this.updateHighlight();
  }
  // drive slider + animation for revolute / slider joints (moves the body in the view without a rebuild)
  jointDrive(f) {
    const box = el('div', { class: 'section drive' });
    if (!f.kind || f.kind === 'rigid') return box;
    const deg = f.kind === 'revolute';
    let lo = N(f.min, 0), hi = N(f.max, deg ? 360 : 20);
    if (!(hi > lo)) hi = lo + (deg ? 360 : 20);
    const info = () => { const r = this.results[this.session?.id]; return r && r.ok !== false && r.info && r.info.kind === f.kind ? r.info : null; };
    const val = N(f.value, 0);
    const range = el('input', { type: 'range', min: String(lo), max: String(hi), step: deg ? '1' : '0.1', value: String(Math.min(hi, Math.max(lo, val))) });
    const out = el('span', { class: 'drive-val', text: `${fmt(val, 2)}${deg ? '°' : ' mm'}` });
    const show = (v) => {
      const inf = info(); out.textContent = `${fmt(v, 2)}${deg ? '°' : ' mm'}`;
      if (!inf || !this.session.preview) return false;
      this.vp.setJointMotion(inf.moving, inf.axis, f.kind, v - inf.value);
      return true;
    };
    const ensurePreview = () => { if (!this.session.preview) { this.session.preview = true; this.renderDialog(); this.requestRebuild(); this.toast('Showing the result — drag again to drive the joint'); return false; } return true; };
    range.addEventListener('input', () => { this.stopJointAnim(); if (ensurePreview()) show(+range.value); });
    range.addEventListener('change', () => { f.value = Math.round(+range.value * 1000) / 1000; this.sessionChanged(); this.renderDialog(); });
    const anim = el('button', { class: 'mini', text: this.jointAnim ? 'Stop' : 'Animate', title: 'Play the motion between the minimum and maximum' });
    anim.addEventListener('click', () => {
      if (this.jointAnim) { this.stopJointAnim(); anim.textContent = 'Animate'; return; }
      if (!ensurePreview() || !info()) { this.toast('Pick both faces first, then animate'); return; }
      const t0 = performance.now(), period = deg ? 4000 : 2500;
      const step = (t) => {
        if (!this.jointAnim) return;
        const ph = ((t - t0) % period) / period, u = 0.5 - 0.5 * Math.cos(ph * 2 * Math.PI);
        const v = lo + (hi - lo) * u; range.value = String(v);
        if (!show(v)) { this.stopJointAnim(); return; }
        this.jointAnim = requestAnimationFrame(step);
      };
      this.jointAnim = requestAnimationFrame(step); anim.textContent = 'Stop';
    });
    box.append(el('h4', { text: deg ? 'Drive (rotation)' : 'Drive (travel)' }), el('div', { class: 'drive-row' }, range, out, anim),
      el('div', { class: 'note', text: 'Drag to move the part; release to keep the position. Animate plays the full range (set Minimum/Maximum).' }));
    return box;
  }
  stopJointAnim() {
    if (!this.jointAnim) return;
    cancelAnimationFrame(this.jointAnim); this.jointAnim = 0;
    const inf = this.results[this.session?.id]?.info;
    if (inf && inf.moving != null) this.vp.setBodyMotion(inf.moving, null);
  }

  async checkInterference() {
    if (this.mode !== 'model') return;
    const md = this.vp.meshData;
    if (!md) { this.toast('Nothing to check — create a body first'); return; }
    if ((md.bodies?.length || 1) < 2) { this.toast('Only one body — nothing can interfere'); return; }
    this.setHint('Checking for interference…');
    let res;
    try { res = (await this.kernel.call({ type: 'interference', doc: clone(this.doc) })).result; } catch (e) { this.setHint(''); this.toast(`Interference check failed: ${e.message}`, 'err'); return; }
    this.setHint('');
    const name = (i) => this.doc.bodyNames?.[i] || `Body ${i + 1}`;
    if (!res.clashes.length) { this.clearSel(); this.toast(`No interference between the ${res.count} bodies`, 'ok'); return; }
    const hit = new Set(res.clashes.flatMap((c) => [c.a, c.b]));
    this.sel = { faces: md.faceInfo.map((_, i) => i).filter((i) => hit.has(md.faceBody?.[i] ?? 0)), edges: [] };
    this.updateHighlight();
    const list = el('ul', { class: 'clashes' }, ...res.clashes.map((c) => el('li', { text: `${name(c.a)} ↔ ${name(c.b)}: ${fmt(c.volume, 3)} mm³ overlap` })));
    this.modal('Interference found', el('div', {}, el('p', { text: `${res.clashes.length} pair${res.clashes.length > 1 ? 's' : ''} of bodies overlap (highlighted):` }), list), [{ label: 'OK', primary: true }]);
  }

  updateHighlight() {
    let faces = this.sel.faces, edges = this.sel.edges;
    if (this.mode === 'dialog') {
      const ft = this.editFeature(), key = PICKER_TYPES[ft?.type];
      faces = []; edges = [];
      if (key === 'points') this.vp.setMeasure({ points: (ft.points || []).map((q) => q.p) });
      else if (key === 'face') { if (!this.session.preview && ft.face) faces = [/CYLI/.test(ft.face.t || '') ? this.cylFaceIndex(ft.face.p) : this.refIndex('faces', ft.face)].filter((i) => i >= 0); }
      else if (key === 'cylface') { if (!this.session.preview && ft.face) faces = [this.cylFaceIndex(ft.face.p)].filter((i) => i >= 0); }
      else if (key === 'joint') { if (!this.session.preview) faces = [ft.moving, ft.fixed].filter(Boolean).map((r) => this.jointFaceIndex(r)).filter((i) => i >= 0); }
      else if (key && !this.session.preview && ft.target !== 'all') {
        const idx = (ft[key] || []).map((r) => this.refIndex(key, r)).filter((i) => i >= 0);
        if (key === 'edges') edges = idx; else faces = idx;
      }
    } else if (this.mode === 'sketch') { faces = []; edges = []; }
    else if (this.mode === 'measure') { faces = (this.measure?.picks || []).filter((p) => p.kind === 'face').map((p) => p.index); edges = (this.measure?.picks || []).filter((p) => p.kind === 'edge').map((p) => p.index); }
    this.vp.setHighlight({ faces, edges, hoverFace: this.mode === 'sketch' ? -1 : this.hover.face, hoverEdge: this.mode === 'sketch' ? -1 : this.hover.edge });
  }

  // sketch outlines: in sketch mode the edited sketch; otherwise sketches not yet consumed
  renderSketchLines() {
    const items = [];
    if (this.mode === 'sketch') {
      const sd = this.sketchData[this.session.id];
      const f = this.editFeature();
      if (sd && f) for (const sh of sd.shapes) {
        const shape = f.shapes.find((x) => x.id === sh.id);
        items.push({ id: sh.id, lines: sh.allLines || sh.lines, cut: shape?.op === 'cut', selected: sh.id === this.editor.selected, onTop: true });
      }
    } else {
      const used = this.consumedSketches();
      const ef = this.mode === 'dialog' ? this.editFeature() : null;
      const editing = ef?.sketch || ef?.profile || null;
      for (const f of this.doc.features) {
        if (f.type !== 'sketch' || f.suppressed) continue;
        if (used.has(f.id) && f.id !== editing && !f.show) continue;
        const sd = this.sketchData[f.id]; if (!sd) continue;
        for (const sh of sd.shapes) if (!f.shapes.find((x) => x.id === sh.id)?.noLine) items.push({ id: sh.id, lines: sh.lines, cut: f.shapes.find((x) => x.id === sh.id)?.op === 'cut', dim: f.id !== editing && !!editing, onTop: f.id === editing, selected: this.mode === 'pushpull' && this.pp?.hoverSketch === f.id });
      }
    }
    this.vp.setSketchLines(items);
    this.renderRegions();
    this.renderSketchFills();
  }
  // closed areas of the visible sketches are shown filled, like faces (not the parts already pulled)
  renderSketchFills() {
    const fills = [];
    const add = (id) => {
      const sd = this.sketchData[id];
      (sd?.cells || []).forEach((c, i) => { if (c.drawn !== false && c.tris?.length && !this.cellUsed(id, sd, i)) fills.push(c.tris); });
    };
    if (this.mode === 'sketch') { if (this.session?.id) add(this.session.id); }
    else if (this.mode !== 'dialog') {
      const used = this.consumedSketches();
      const until = this.doc.rollback == null ? this.doc.features.length : this.doc.rollback;
      for (const f of this.doc.features.slice(0, until)) if (f.type === 'sketch' && !f.suppressed && (!used.has(f.id) || f.show)) add(f.id);
    }
    this.vp.setSketchFills(fills);
  }
  // sketches fully used up by a feature (an extrude of picked areas leaves the rest available)
  consumedSketches() {
    const used = new Set(this.doc.features.filter((f) => !f.suppressed && !(f.type === 'extrude' && f.regions?.length)).flatMap((f) => [f.sketch, f.profile, f.path, ...(f.sketches || [])]).filter(Boolean));
    // a sketch whose every area has been pushed or pulled is used up too (SketchUp: its lines are now the solid's edges)
    const regional = new Set(this.doc.features.filter((f) => !f.suppressed && f.type === 'extrude' && f.regions?.length).map((f) => f.sketch));
    for (const id of regional) {
      if (used.has(id)) continue;
      const sd = this.sketchData?.[id];
      if (sd?.cells?.length && sd.cells.every((c, ci) => this.cellUsed(id, sd, ci))) used.add(id);
    }
    return used;
  }

  // ============================================================ ribbon
  renderRibbon() {
    if (this.vp?.renderView && this.mode !== 'model') { this.vp.setRenderView(false); this._rvBar?.remove(); this._rvBar = null; }
    const r = $('#ribbon');
    r.innerHTML = '';
    const btn = (name, label, fn, opts = {}) => {
      const b = el('button', { class: 'rb' + (opts.on ? ' on' : '') + (opts.accent ? ' accent' : '') + (opts.cmp ? ' cmp' : ''), title: opts.title || label, disabled: opts.disabled }, el('span', { class: 'ic', html: icon(opts.icon || name) }), el('span', { class: 'lb', text: label }));
      b.addEventListener('click', fn);
      return b;
    };
    const group = (title, ...btns) => el('div', { class: 'rg' }, el('div', { class: 'rg-btns' }, ...btns), el('div', { class: 'rg-title', text: title }));
    const brand = el('div', { class: 'brand' }, el('div', { class: 'logo', text: 'L' }), el('div', {}, el('b', { text: 'LinesCAD' }), el('small', { text: 'Lines Dev Ltd' })));
    r.append(brand);
    if (this.mode !== 'sketch') {
      const ws = this.workspace === 'electronics';
      const wb = el('button', { class: 'ws', title: 'Switch workspace' }, el('span', { class: 'ic', html: icon(ws ? 'electronics' : 'design', 20) }), el('span', { text: ws ? 'ELECTRONICS' : 'DESIGN' }), el('span', { class: 'caret', text: '▾' }));
      wb.addEventListener('click', () => { const b = wb.getBoundingClientRect(); this.contextMenu(b.left, b.bottom + 4, [['Design — 3D parts', () => this.setWorkspace('design')], ['Electronics — network designer', () => this.setWorkspace('electronics', 'network')], ['Electronics — circuit designer', () => this.setWorkspace('electronics', 'circuit')], ['Electronics — power & control panels', () => this.setWorkspace('electronics', 'power')]]); });
      r.append(el('div', { class: 'rg wsg' }, wb));
    }

    if (this.mode === 'sketch') {
      const e = this.editor;
      const tool = (t, key, cmp) => btn(t, TOOLS[t].label, () => e.setTool(t), { on: e.tool === t, title: `${TOOLS[t].label}${key ? ` (${key})` : ''} — ${TOOLS[t].hint}`, cmp });
      r.append(
        group('Draw', tool('select', 'Esc'), tool('poly', 'L'), btn('arc', 'Arc', () => (e.tool === 'poly' || e.tool === 'path' ? e.toggleArc() : e.setTool('arc')), { on: e.tool === 'arc' || e.arcMode, title: 'Arc (A): start, end, bulge. While drawing a polyline or path, A switches to tangent arcs.' }), tool('path', 'O'), tool('spline', 'N'), tool('rect2', 'R'), tool('rectc', '', true), tool('circle', 'C'), tool('polygon', 'G', true), tool('slot', '', true), tool('text', 'T', true)),
        group('Modify', tool('corner', '', true), tool('offset', this.keyPreset() === 'fusion' ? 'O' : 'F', true), tool('trim', this.keyPreset() === 'fusion' ? 'T' : 'E / X', true), tool('extend', '', true), tool('project', 'J', true)),
        group('Constrain', ...Object.entries(CONSTRAINT_TOOLS).map(([k, c]) => btn(k, c.label, () => e.setConstraintTool(k), { on: e.tool === 'constrain' && e.ctype === k, title: `${c.label} — ${c.hint}`, cmp: true }))),
        group('Mode', btn('hole', 'Hole (cut)', () => this.toggleHole(), { on: e.hole, title: 'New shapes cut holes (H). With a shape selected, toggles that shape.' }),
          btn('grid', e.snapOn ? `Snap ${fmt(e.gridStep, 3)} mm` : 'Snap off', () => { e.snapOn = !e.snapOn; this.renderRibbon(); }, { on: e.snapOn, title: 'Grid snap — zoom in for finer steps (down to 0.01 mm); hold Alt to draw freely, or type an exact length' })),
        el('div', { class: 'grow' }),
        group('Sketch', btn('finish', 'Finish Sketch', () => this.finishSketch(), { accent: true, title: 'Finish sketch (Enter)' }), btn('cancel', 'Cancel', () => this.endSession(false))),
      );
      return;
    }
    const busy = this.mode !== 'model';
    if (this.workspace === 'electronics') {
      const small2 = (name, title, fn) => { const b = el('button', { class: 'qb', title, html: icon(name, 17) }); b.addEventListener('click', fn); return b; };
      r.append(el('div', { class: 'rg qa' }, el('div', { class: 'qa-grid' },
        small2('new', 'New (Ctrl+N)', () => this.newDoc()), small2('open', 'Open (Ctrl+O)', () => this.open()), small2('save', 'Save (Ctrl+S)', (e) => this.save(e.shiftKey)),
        small2('undo', 'Undo (Ctrl+Z)', () => this.undo()), small2('redo', 'Redo (Ctrl+Y)', () => this.redo()), small2('search', 'Command search (Ctrl+K)', () => this.palette())),
      el('div', { class: 'rg-title', text: 'File' })));
      this.elec.ribbon(r, btn, group);
      r.append(el('div', { class: 'grow' }), group('Help', btn('settings', 'Settings', () => this.settingsDialog()), btn('info', 'Help', (e) => this.helpMenu(e.currentTarget))));
      return;
    }
    const small = (name, title, fn) => { const b = el('button', { class: 'qb', title, html: icon(name, 17) }); b.addEventListener('click', fn); return b; };
    const qa = el('div', { class: 'rg qa' }, el('div', { class: 'qa-grid' },
      small('new', 'New (Ctrl+N)', () => this.newDoc()), small('open', 'Open (Ctrl+O)', () => this.open()), small('save', 'Save (Ctrl+S) · Shift-click: Save As', (e) => this.save(e.shiftKey)),
      small('undo', 'Undo (Ctrl+Z)', () => this.undo()), small('redo', 'Redo (Ctrl+Y)', () => this.redo()), small('search', 'Command search (Ctrl+K)', () => this.palette())),
    el('div', { class: 'rg-title', text: 'File' }));
    const meas = this.mode === 'measure';
    const nb = busy && !meas;
    const free = ['model', 'draw', 'pushpull', 'measure', 'tool'].includes(this.mode); // tools that switch freely
    r.append(
      qa,
      group('Draw', btn('poly', 'Line', () => this.runAction('line'), { disabled: !free, on: this.mode === 'draw' && this.draw?.tool === 'poly', title: 'Line (L): click on any flat face of a part — or on the ground — and draw on it' }),
        btn('rect2', 'Rectangle', () => this.runAction('rect'), { disabled: !free, on: this.mode === 'draw' && this.draw?.tool === 'rect2', title: 'Rectangle (R): click on any flat face — or the ground — then the opposite corner' }),
        btn('circle', 'Circle', () => this.runAction('circle'), { disabled: !free, on: this.mode === 'draw' && this.draw?.tool === 'circle', title: 'Circle (C): click the centre on any flat face — or the ground' }),
        btn('arc', 'Arc', () => this.runAction('arc'), { disabled: !free, on: this.mode === 'draw' && this.draw?.tool === 'arc', title: `Arc (${this.keyFor('arc') || 'A'}): start, end, then pull out the bulge — on any flat face or the ground` }),
        btn('offset', 'Offset', () => this.runAction('offset'), { disabled: !free, on: !!this.offsetT, title: `Offset (${this.keyFor('offset') || 'F'}): click a flat face and drag — draws its outline inset (or outset) on it, ready for Push/Pull` })),
      group('Edit', btn('select', 'Select', () => this.runAction('select'), { on: this.mode === 'model' && !this.vp.cam.navTool, title: `Select (${this.keyFor('select') || 'Esc'}): click faces/edges · double-click a part · drag a box (→ window, ← crossing) · Delete removes parts` }),
        btn('move', 'Move', () => this.runAction('move'), { disabled: !free, on: this.xf?.kind === 'move', title: `Move / Copy (${this.keyFor('move') || 'M'}): click a point, click where it goes · Ctrl = copy · arrow keys lock an axis · type a distance, then x5 for an array` }),
        btn('rotate', 'Rotate', () => this.runAction('rotate'), { disabled: !free, on: this.xf?.kind === 'rotate', title: `Rotate (${this.keyFor('rotate') || 'Q'}): click the centre (on a face to rotate in its plane), the start and the end of the angle · snaps to 15° · Ctrl = copy` }),
        btn('scale', 'Scale', () => this.runAction('scale'), { icon: 'scale', disabled: !free, on: this.xf?.kind === 'scale', title: `Scale (${this.keyFor('scale') || 'S'}): click the fixed point, a reference point, then drag · type 2, 50% or a new length` }),
        btn('eraser', 'Eraser', () => this.runAction('eraser'), { disabled: !free, on: !!this.eraser, title: `Eraser (${this.keyFor('eraser') || '—'}): click a line drawn on a face to remove it (the face heals), or guides and measurements` }),
        btn('trash', 'Delete', () => this.deleteSelection(), { disabled: busy, title: 'Delete the selected parts (Delete)' })),
      group('Create', btn('sketch', 'Sketch', () => this.startSketch(), { disabled: busy, title: `New sketch (${this.keyFor('sketch') || '—'})` }), btn('extrude', 'Extrude', () => this.startFeature('extrude'), { disabled: busy, title: `Extrude (${this.keyFor('extrude') || '—'})` }),
        btn('pushpull', 'Push/Pull', () => (this.mode === 'pushpull' ? this.endPushPull() : this.runAction('pushpull')), { disabled: !free, on: this.mode === 'pushpull', title: `Push/Pull (${this.keyFor('pushpull')}): drag a flat face of the body — or a sketch — to add or remove material. Type a distance for an exact value.` }),
        btn('revolve', 'Revolve', () => this.startFeature('revolve'), { disabled: busy }), btn('loft', 'Loft', () => this.startFeature('loft'), { disabled: busy, title: 'Loft between sketches', cmp: true }),
        btn('sweep', 'Sweep', () => this.startFeature('sweep'), { disabled: busy, title: 'Sweep a profile along a path' }),
        btn('import', 'Import', () => this.importFile(), { disabled: busy, title: 'Import a 3MF, STL or STEP file (or drag one onto the window)' }),
        btn('box', 'Box', () => this.startFeature('primitive', { shape: 'box' }), { disabled: busy }), btn('cylinder', 'Cylinder', () => this.startFeature('primitive', { shape: 'cylinder' }), { disabled: busy }), btn('sphere', 'Sphere', () => this.startFeature('primitive', { shape: 'sphere' }), { disabled: busy }), btn('cone', 'Cone', () => this.startFeature('primitive', { shape: 'cone' }), { disabled: busy, title: 'Cone — set the bottom and top Ø (0 = point); add a hole or hex nut pocket down the middle' }), btn('hex', 'Hexagon', () => this.startFeature('primitive', { shape: 'hex' }), { disabled: busy, title: 'Hexagon — pick a nut size to match it (M2–M12) or type the width across the flats; a bolt hole and a nut pocket can go through the middle' }), btn('pipe', 'Pipe', () => this.startFeature('pipe'), { disabled: busy, title: 'Pipe or elbow — set the outer and inner diameter' })),
      group('Modify', btn('fillet', 'Fillet', () => this.startFeature('fillet'), { disabled: busy, title: `Fillet (${this.keyFor('fillet') || '—'})` }), btn('chamfer', 'Chamfer', () => this.startFeature('chamfer'), { disabled: busy, cmp: true }), btn('shell', 'Shell', () => this.startFeature('shell'), { disabled: busy }),
        btn('holefeat', 'Hole', () => this.startFeature('hole'), { disabled: busy, title: 'Hole: clearance, counterbore, countersink, heat-set insert or tapped (H)' }),
        btn('countersink', 'Countersink', () => this.startFeature('countersink'), { disabled: busy, title: 'Countersink holes you already have, for flat-head screws: click a hole (or a face to do all its holes)' }),
        btn('thread', 'Thread', () => this.startFeature('thread'), { disabled: busy, title: 'Modelled ISO metric thread on a shaft or in a hole' }),
        btn('pattern', 'Pattern', () => this.startFeature('pattern'), { disabled: busy, title: 'Linear or circular pattern of the body', cmp: true }), btn('mirror', 'Mirror', () => this.startFeature('mirror'), { disabled: busy, cmp: true }), btn('move', 'Move…', () => this.startFeature('move'), { disabled: busy, cmp: true, title: 'Move / rotate / scale with exact values (dialog)' }),
        btn('split', 'Split', () => this.startFeature('split'), { disabled: busy, title: 'Split: cut the body with a plane — for parts bigger than the bed', cmp: true })),
      group('Assemble', btn('joint', 'Joint', () => this.startFeature('joint'), { disabled: busy, title: 'Joint: attach one body to another (rigid, revolute or slider) and drive or animate it' }),
        btn('combine', 'Join', () => this.joinComponents(), { disabled: busy || (this.vp.meshData?.bodies?.length || 0) < 2, title: 'Join components into one (select them in the Components list, or all)' }),
        btn('explode', 'Explode', () => this.explodeComponent(), { disabled: busy || !this.vp.meshData, title: 'Explode a joined component back into its parts' }),
        btn('interference', 'Interference', () => this.checkInterference(), { disabled: busy, cmp: true, title: 'Check whether separate bodies overlap' })),
      group('Inspect', btn('measure', 'Tape', () => (meas ? this.endMeasure() : this.runAction('tape')), { disabled: !free, on: meas, title: `Tape measure (${this.keyFor('tape') || 'T'}): distances, guides, kept measurements` }),
        btn('section', 'Section', () => this.toggleSection(), { disabled: nb, on: !!this.sectionState, title: 'Section view' })),
      group('Print', btn('layflat', 'Lay flat', () => this.startFeature('place'), { disabled: busy, title: 'Put a chosen face down on the bed and centre the part' }),
        btn('overhang', 'Overhangs', () => this.toggleOverhang(), { disabled: nb, on: !!this.overhangOn, title: 'Overhangs: highlight areas that need support', cmp: true }),
        btn('print', 'Slicer', () => this.sendToSlicer(), { disabled: busy, title: 'Open the part in your slicer (3MF)' }),
        btn('export', 'Export', (e) => this.exportMenu(e.currentTarget), { title: 'Export STL, 3MF, STEP or an image' })),
      group('Render', btn('render', 'Render', () => this.toggleRenderView(), { disabled: busy || !this.vp.meshData, on: this.vp.renderView, title: 'Render view: the main view becomes a live photo-realistic render (soft shadows, ambient occlusion, studio lighting) you can orbit round. Click again or Esc to go back' }),
        btn('export', 'Save image', () => this.renderImageDialog(), { icon: 'export', disabled: busy || !this.vp.meshData, cmp: true, title: 'Render a high-resolution PNG of the current view' })),
      group('Manage', btn('params', 'Parameters', () => this.paramsDialog(), { disabled: busy, title: 'User parameters (P)' }), btn('appearance', 'Material', () => this.appearanceDialog(), { disabled: busy, title: 'Material and colour (plastic, steel, aluminium, brass…)', cmp: true }),
        btn('versions', 'Versions', () => this.versionsDialog(), { disabled: busy, title: 'Versions: save and restore named versions of this design', cmp: true })),
      el('div', { class: 'grow' }),
      group('Help', btn('ai', 'Assistant', () => this.toggleAi(), { on: this.aiOpen, title: 'AI design assistant: describe a change, review it, apply it (needs your own Anthropic API key)' }), btn('academy', 'Lessons', () => this.toggleCadLessons(), { on: this.cadLessonsOpen, title: 'Guided 3D design lessons, checked on your model as you work' }), btn('settings', 'Settings', () => this.settingsDialog()), btn('info', 'Help', (e) => this.helpMenu(e.currentTarget))),
    );
  }

  renderViewButtons() {
    const v = $('#viewbtns');
    const cam = this.vp.cam;
    const b = (name, label, fn) => { const x = el('button', { title: label, html: icon(name, 18) }); x.addEventListener('click', fn); return x; };
    const fit = () => { if (this.mode === 'sketch') this.fitSketch(); else cam.fit(this.vp.meshData?.bounds); };
    v.append(
      b('top', 'Top', () => cam.viewFrom([0, 0, 1], [0, 1, 0])),
      b('front', 'Front', () => cam.viewFrom([0, -1, 0])),
      b('right', 'Right', () => cam.viewFrom([1, 0, 0])),
      b('iso', 'Iso (home)', () => { if (this.mode === 'sketch') { cam.animateTo({ az: -60 * Math.PI / 180, el: 30 * Math.PI / 180 }); setTimeout(fit, 300); } else this.homeView(); }),
      b('fit', 'Fit all (F6)', fit),
    );
    if (this.mode === 'sketch') v.append(b('sketch', 'Look at sketch', () => this.lookAtSketch()));
  }

  // ============================================================ tree
  renderTree() {
    const t = $('#tree');
    t.innerHTML = '';
    const feats = this.doc.features;
    const rb = this.doc.rollback == null ? feats.length : this.doc.rollback;
    if (!feats.length) {
      t.append(el('li', { class: 'empty' }, el('div', { text: 'No features yet.' }), el('div', { text: 'Start with Sketch → pick a plane, or add a Box.' })));
    }
    feats.forEach((f, i) => {
      if (i === rb && this.doc.rollback != null) t.append(this.rollbackMarker());
      const r = this.results[f.id] || {};
      const editing = this.session && this.session.id === f.id;
      const li = el('li', {
        class: ['feat', f.suppressed && 'suppressed', i >= rb && 'rolled', editing && 'editing', this.treeSel === f.id && 'sel', r.ok === false && 'error'].filter(Boolean).join(' '),
        title: r.error || r.warning || 'Double-click to edit · drag to reorder · right-click for more',
        'data-id': f.id,
      });
      const ic = f.type === 'primitive' ? f.shape : TYPE_ICONS[f.type];
      li.append(el('span', { class: 'ic', html: icon(ic, 16) }), el('span', { class: 'nm', text: f.name || TYPE_NAMES[f.type] }));
      if (r.ok === false) li.append(el('span', { class: 'badge err', text: '✖' }));
      else if (r.warning) li.append(el('span', { class: 'badge warn', text: '⚠' }));
      if (f.suppressed) li.append(el('span', { class: 'badge', text: 'off' }));
      if (r.ok === false || r.warning) li.append(el('div', { class: 'msg ' + (r.ok === false ? 'err' : 'warn'), text: r.error || r.warning }));
      li.addEventListener('click', () => { this.treeSel = f.id; this.renderTree(); });
      li.addEventListener('dblclick', () => this.editExisting(f.id));
      li.addEventListener('contextmenu', (e) => { e.preventDefault(); this.treeSel = f.id; this.renderTree(); this.treeMenu(e, f, i); });
      t.append(li);
    });
    if (this.doc.rollback == null && feats.length) t.append(this.rollbackMarker(true));
    this.renderBodies();
  }

  // bodies list (a design may hold several separate solids: "New body", Split)
  renderBodies() {
    const box = $('#bodies'); if (!box) return;
    const md = this.vp.meshData;
    const list = md?.bodies || [];
    box.innerHTML = '';
    box.hidden = !list.length;
    if (!list.length) return;
    const names = this.doc.bodyNames || [];
    this.bodySel = (this.bodySel || []).filter((i) => i < list.length);
    box.append(el('div', { class: 'pane-title' }, el('span', { text: 'Components' }), el('small', { text: list.length > 1 ? `${list.length} separate` : '1' })));
    const ul = el('ul', { class: 'blist' });
    list.forEach((b, i) => {
      const nm = names[i] || `Component ${i + 1}`;
      const li = el('li', { class: this.bodySel.includes(i) ? 'on' : '', title: 'Click to select (Ctrl+click for several) · double-click to rename · right-click for more' }, el('span', { class: 'ic', html: icon('box', 15) }), el('span', { class: 'nm', text: nm }), el('small', { text: `${fmt(b.volume / 1000, 2)} cm³` }));
      li.addEventListener('click', (e) => {
        if (this.mode !== 'model') return;
        const add = e.ctrlKey || e.metaKey || e.shiftKey;
        if (add) this.bodySel = this.bodySel.includes(i) ? this.bodySel.filter((x) => x !== i) : [...this.bodySel, i];
        else this.bodySel = this.bodySel.length === 1 && this.bodySel[0] === i ? [] : [i];
        this.selectBodies();
      });
      li.addEventListener('dblclick', () => this.renameBody(i, li));
      li.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.contextMenu(e.clientX, e.clientY, [
          ['Export this body as STL', () => this.exportAs('stl', { body: i })],
          ['Export this body as 3MF', () => this.exportAs('3mf', { body: i })],
          ['Export this body as STEP', () => this.exportAs('step', { body: i })],
          ['Rename', () => this.renameBody(i, li)],
          ['Explode', () => this.explodeComponent(i)],
          ...(this.bodySel.length > 1 && this.bodySel.includes(i) ? [['Join selected components', () => this.joinComponents()]] : []),
        ]);
      });
      ul.append(li);
    });
    box.append(ul);
    if (list.length > 1 || this.bodySel.length) {
      const n = this.bodySel.length;
      const jb = el('button', { class: 'mini', text: n >= 2 ? `Join ${n}` : 'Join all', disabled: list.length < 2 || n === 1, title: 'Join components into one' });
      jb.addEventListener('click', () => this.joinComponents());
      const xb = el('button', { class: 'mini', text: 'Explode', disabled: n !== 1, title: 'Break a joined component back into its parts' });
      xb.addEventListener('click', () => this.explodeComponent());
      box.append(el('div', { class: 'bactions' }, jb, xb));
    }
  }
  selectBodies() {
    const md = this.vp.meshData; if (!md) return;
    const S = new Set(this.bodySel || []);
    this.sel = { faces: [...md.faceBody].map((x, k) => (S.has(x) ? k : -1)).filter((k) => k >= 0), edges: [] };
    this.updateHighlight(); this.renderBodies();
    const names = this.doc.bodyNames || [];
    this.setHint(S.size ? `${[...S].map((i) => names[i] || `Component ${i + 1}`).join(', ')} selected${S.size > 1 ? ' — Join to make them one' : ' — Ctrl+click another to join them, or Explode'}` : '');
  }
  joinComponents() {
    if (this.mode !== 'model') return;
    const n = this.vp.meshData?.bodies?.length || 0;
    if (n < 2) { this.toast('There is only one component — make another with “New component” (Push/Pull: N, or an Extrude/Box set to New component)'); return; }
    const pick = (this.bodySel || []).length >= 2 ? [...this.bodySel].sort((a, b) => a - b) : [];
    const f = { id: newId('f'), type: 'combine', name: this.nextName('combine'), bodies: pick.length ? pick.map((i) => i + 1).join(', ') : '' };
    this.insertFeature(f); this.bodySel = []; this.commit();
    this.toast(pick.length ? `Joined ${pick.length} components` : 'Joined all components');
  }
  // parts that share a face but are separate components (older files, a part created on its own):
  // offer once per state to join them. Not after the user chose separate parts on purpose.
  offerJoinTouching(mesh) {
    const groups = mesh?.touching || [];
    if (!groups.length || this.mode === 'sketch' || this.mode === 'dialog') return;
    const fs = this.doc.features, last = fs[fs.length - 1];
    if (fs.some((f) => f.type === 'joint' && !f.suppressed)) return; // an assembly: parts are separate on purpose
    if (last && (last.type === 'explode' || (last.op === 'new' && !this._loadedIds?.has(last.id)) || (last.type === 'move' && !last.join && !(Number(last.copies) > 0)))) return;
    const sig = JSON.stringify(groups) + Math.round(mesh.volume || 0);
    if (this._touchSig === sig) return;
    this._touchSig = sig;
    const names = this.doc.bodyNames || [], g = groups[0];
    const list = g.map((i) => names[i] || `Component ${i + 1}`);
    this.toast(`${list.slice(0, -1).join(', ')} and ${list[list.length - 1]} touch but are separate parts`, 'info', 12000, { label: 'Join them', fn: () => {
      if (this.mode !== 'model' && this.leaveTools) this.leaveTools();
      if (this.mode !== 'model') { this.toast('Finish the sketch or dialog first, then press Join in Components'); return; }
      const f = { id: newId('f'), type: 'combine', name: this.nextName('combine'), bodies: g.map((i) => i + 1).join(', ') };
      this.insertFeature(f); this.bodySel = []; this.commit();
      this.toast(`Joined ${g.length} parts into one`);
    } });
  }
  explodeComponent(i) {
    if (this.mode !== 'model') return;
    if (i == null) i = (this.bodySel || []).length === 1 ? this.bodySel[0] : ((this.vp.meshData?.bodies?.length || 0) === 1 ? 0 : null);
    if (i == null) { this.toast('Select the component to explode in the Components list'); return; }
    const f = { id: newId('f'), type: 'explode', name: this.nextName('explode'), body: i };
    this.insertFeature(f); this.bodySel = []; this.commit();
  }
  renameBody(i, li) {
    if (this.mode !== 'model') return;
    const names = this.doc.bodyNames || [];
    const input = el('input', { type: 'text', value: names[i] || `Body ${i + 1}`, class: 'dimedit wide' });
    const nm = li.querySelector('.nm'); nm.replaceChildren(input); input.focus(); input.select();
    let done = false;
    const fin = (ok) => {
      if (done) return; done = true;
      if (ok && input.value.trim()) { const n = [...(this.doc.bodyNames || [])]; n[i] = input.value.trim(); this.doc.bodyNames = n; this.commit(); }
      else this.renderBodies();
    };
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); });
    input.addEventListener('blur', () => fin(true));
  }

  rollbackMarker(atEnd = false) {
    const m = el('li', { class: 'rollback' + (atEnd ? ' end' : ''), title: atEnd ? 'End of history' : 'History is rolled back here — features below are not applied' });
    m.append(el('span', { text: atEnd ? 'End' : 'Rolled back here' }));
    if (!atEnd) {
      const b = el('button', { class: 'mini', text: 'Roll to end' });
      b.addEventListener('click', (e) => { e.stopPropagation(); this.setRollback(null); });
      m.append(b);
    }
    return m;
  }

  treeMenu(e, f, i) {
    const busy = this.mode !== 'model';
    const items = [
      ['Edit', () => this.editExisting(f.id), busy],
      [f.suppressed ? 'Unsuppress' : 'Suppress', () => { f.suppressed = !f.suppressed; this.commit(); }, busy],
      ['Roll back to here', () => this.setRollback(i + 1), busy],
      ['Roll back before this', () => this.setRollback(i), busy],
      ...(f.type === 'sketch' ? [[f.show ? 'Hide sketch' : 'Always show sketch', () => { f.show = !f.show; this.commit(); }, busy]] : []),
      ['Rename…', () => this.rename(f), busy],
      ['Delete', () => this.deleteFeature(f.id), busy],
    ];
    this.contextMenu(e.clientX, e.clientY, items);
  }

  contextMenu(x, y, items) {
    document.querySelector('.ctx')?.remove();
    const m = el('div', { class: 'ctx', style: { left: x + 'px', top: y + 'px' } });
    for (const [label, fn, disabled] of items) {
      const b = el('button', { text: label, disabled });
      b.addEventListener('click', () => { m.remove(); fn(); });
      m.append(b);
    }
    document.body.append(m);
    const r = m.getBoundingClientRect();
    if (r.bottom > innerHeight) m.style.top = (innerHeight - r.height - 4) + 'px';
    if (r.right > innerWidth) m.style.left = (innerWidth - r.width - 4) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', (ev) => { if (!m.contains(ev.target)) m.remove(); }, { once: true }), 0);
  }

  setRollback(v) {
    if (v != null && v >= this.doc.features.length) v = null;
    this.doc.rollback = v;
    this.commit();
  }

  async rename(f) {
    const name = await this.prompt('Rename feature', f.name || '');
    if (name && name.trim()) { f.name = name.trim(); this.commit(); }
  }

  deleteFeature(id) {
    const i = this.idx(id); if (i < 0) return;
    const f = this.doc.features[i];
    const users = f.type === 'sketch' ? this.doc.features.filter((x) => x.sketch === id) : [];
    this.doc.features.splice(i, 1);
    if (this.doc.rollback != null && i < this.doc.rollback) this.doc.rollback--;
    if (this.doc.rollback != null && this.doc.rollback >= this.doc.features.length) this.doc.rollback = null;
    if (this.treeSel === id) this.treeSel = null;
    this.commit();
    if (users.length) this.toast(`${users.map((u) => u.name).join(', ')} used this sketch and will now report an error`, 'warn');
  }

  // ============================================================ features
  insertFeature(f) {
    const at = this.doc.rollback == null ? this.doc.features.length : this.doc.rollback;
    this.doc.features.splice(at, 0, f);
    if (this.doc.rollback != null) this.doc.rollback++;
    return f;
  }

  availableSketches(beforeId) {
    const i = beforeId ? this.idx(beforeId) : this.doc.features.length;
    return this.doc.features.slice(0, i).filter((f) => f.type === 'sketch' && !f.suppressed).map((f) => ({ id: f.id, name: f.name }));
  }

  startFeature(type, extra = {}, origJSON) {
    if (this.mode !== 'model') return;
    const md = this.vp.meshData;
    const hasBody = !!md;
    const orig = origJSON ?? this.hist[this.hIdx];
    let f = { id: newId('f'), type, name: this.nextName(type, extra.shape), ...extra };
    if (type === 'extrude' || type === 'revolve') {
      const sk = this.availableSketches();
      if (!sk.length) { this.toast('Draw a sketch first (Sketch button), then extrude it'); return; }
      const used = new Set(this.doc.features.map((x) => x.sketch));
      f.sketch = extra.sketch || (sk.slice().reverse().find((s) => !used.has(s.id)) || sk[sk.length - 1]).id;
      if (type === 'extrude') Object.assign(f, { distance: 10, direction: 'normal', extent: 'distance', op: 'join' });
      else Object.assign(f, { axis: 'y', angle: 360, op: 'join' });
    } else if (type === 'fillet' || type === 'chamfer') {
      if (!hasBody) { this.toast('Create a body first'); return; }
      f.radius = 1;
      let ei = this.sel.edges;
      // a whole part selected (double-click / Ctrl+A) and no edges: round every edge of that part
      const whole = this.bodySel?.length && md.faceBody && (() => { const B = new Set(this.bodySel), F = new Set(this.sel.faces); return [...md.faceBody].every((b, k) => !B.has(b) || F.has(k)); })();
      if (!ei.length && whole && md.edgeBody) { const B = new Set(this.bodySel); ei = [...md.edgeBody].map((b, i) => (B.has(b) && !md.edgeInfo?.[i]?.soft && !md.edgeInfo?.[i]?.seam ? i : -1)).filter((i) => i >= 0); }
      f.edges = ei.map((i) => this.edgeRef(i));
      f.target = 'edges';
      f.chain = true;
    } else if (type === 'shell') {
      if (!hasBody) { this.toast('Create a body first'); return; }
      f.thickness = 2;
      f.faces = this.sel.faces.map((i) => this.faceRef(i));
    } else if (type === 'primitive') {
      Object.assign(f, { w: 20, d: 20, h: 20, dia: 20, d1: 30, d2: 10, bore: 'none', nut: 'none', hexFor: 'nut', nutAt: 'bottom', hexExtra: 0.3, hexDepth: 0, capDepth: 0, capDia: 0, position: [0, 0, 0], op: 'join' });
      // a hexagon starts as an M6-nut-sized piece, 5 mm thick, with the M6 bolt hole through it
      if (extra.shape === 'hex') Object.assign(f, { hexSize: 'M6', hexW: 10, hexAdd: 0, hexRot: 0, h: 5, bore: 'auto' });
    } else if (type === 'pipe') {
      Object.assign(f, { kind: 'elbow', od: 206, idia: 203, len: 300, angle: 90, radius: 206, segments: 5, len0: 50, len1: 50, lay: 'up', position: [0, 0, 0], op: 'new' });
    } else if (type === 'mirror') {
      if (!hasBody) { this.toast('Create a body first'); return; }
      f.plane = 'YZ';
    } else if (type === 'move') {
      if (!hasBody) { this.toast('Create a body first'); return; }
      Object.assign(f, { body: 'all', dx: 0, dy: 0, dz: 0, rx: 0, ry: 0, rz: 0, scale: 100 });
    } else if (type === 'pattern') {
      if (!hasBody) { this.toast('Create a body first'); return; }
      const b = md.bounds;
      Object.assign(f, { kind: 'linear', axis: 'x', count: 3, spacing: Math.ceil((b[1][0] - b[0][0]) * 1.2) || 20, angle: 360 });
    } else if (type === 'loft') {
      const sk = this.availableSketches();
      if (sk.length < 2) { this.toast('Loft needs two or more sketches — e.g. sketches on XY planes at different offsets'); return; }
      const used = new Set(this.doc.features.flatMap((x) => [x.sketch, ...(x.sketches || [])]));
      const free = sk.filter((x) => !used.has(x.id));
      f.sketches = (free.length >= 2 ? free : sk).slice(-2).map((x) => x.id);
      Object.assign(f, { ruled: false, op: 'join' });
    } else if (type === 'import') {
      f.op = 'join';
    } else if (type === 'hole') {
      if (!hasBody) { this.toast('Create a body first'); return; }
      Object.assign(f, { kind: extra.kind || 'simple', size: 'M3', dia: 3.4, depth: 10, through: true, cbDia: 6, cbDepth: 3, csDia: 6.5, hexFor: 'nut', hexAF: 5.8, hexExtra: 0.3, hexDepth: 0, capDepth: 0, capDia: 0 });
      f.points = this.sel.faces.filter((i) => md.faceInfo[i].planar).map((i) => ({ p: md.faceInfo[i].c, n: md.faceInfo[i].n }));
    } else if (type === 'countersink') {
      if (!hasBody) { this.toast('Create a part with a hole first'); return; }
      Object.assign(f, { size: 'auto', extra: 0.3, csDia: 8, angle: 90, seat: 'below', recess: 0, edges: [] });
      for (const i of this.sel.edges) this.cskToggle(f, { kind: 'edge', index: i }, true);
      for (const i of this.sel.faces) this.cskToggle(f, { kind: 'face', index: i }, true);
    } else if (type === 'place') {
      if (!hasBody) { this.toast('Create a body first'); return; }
      const fi = this.sel.faces.length === 1 && md.faceInfo[this.sel.faces[0]];
      Object.assign(f, { face: fi && fi.planar ? this.faceRef(this.sel.faces[0]) : null, center: true });
    } else if (type === 'sweep') {
      const sk = this.availableSketches();
      if (sk.length < 2) { this.toast('Sweep needs two sketches: a closed profile and a path (Path tool)'); return; }
      const sd = (id) => this.feat(id);
      const isPath = (x) => (sd(x.id)?.shapes || []).some((q) => q.kind === 'poly' && q.open);
      const path = sk.slice().reverse().find(isPath) || sk[sk.length - 1];
      const prof = sk.slice().reverse().find((x) => x.id !== path.id && !isPath(x)) || sk.find((x) => x.id !== path.id);
      Object.assign(f, { profile: prof.id, path: path.id, align: 'auto', corners: 'right', op: hasBody ? 'join' : 'join' });
    } else if (type === 'thread') {
      if (!hasBody) { this.toast('Create a body with a shaft or a hole first'); return; }
      Object.assign(f, { face: null, size: 'auto', pitch: 0, full: true, length: 10, start: 'bottom', clearance: 0.15, hand: 'right' });
      const fi = this.sel.faces.length === 1 && md.faceInfo[this.sel.faces[0]];
      if (fi && /CYLI/.test(fi.type || '')) f.face = { p: fi.c, n: fi.n };
    } else if (type === 'joint') {
      if (!hasBody) { this.toast('A joint connects two bodies — create them first (operation “New body”)'); return; }
      if ((md.bodies?.length || 1) < 2) { this.toast('A joint needs two separate bodies — make the second part with operation “New body”'); return; }
      Object.assign(f, { kind: 'revolute', moving: null, fixed: null, flip: false, offset: 0, angle: 0, value: 0, limits: false, min: 0, max: 360 });
      this.jointSlot = 'moving';
    } else if (type === 'split') {
      if (!hasBody) { this.toast('Create a body first'); return; }
      const b = md.bounds;
      Object.assign(f, { axis: 'z', offset: Math.round(((b[0][2] + b[1][2]) / 2) * 100) / 100, keep: 'both', gap: 10 });
    }
    this.insertFeature(f);
    this.openDialog(f.id, true, orig);
  }

  editExisting(id) {
    if (this.mode !== 'model') return;
    const f = this.feat(id); if (!f) return;
    // editing a rolled-back feature: show the model up to it
    if (f.type === 'sketch') this.enterSketch(id, false);
    else this.openDialog(id, false);
  }

  openDialog(id, isNew, orig) {
    this.beginSession('dialog', id, isNew, orig);
    this._dlgBounds = this.vp.meshData?.bounds ? [this.vp.meshData.bounds[0], this.vp.meshData.bounds[1]] : null;
    const f = this.feat(id);
    this.session.preview = !PICKER_TYPES[f.type] || (pickCount(f, PICKER_TYPES[f.type]) > 0 && !isNew);
    this.clearSel();
    this.renderRibbon();
    this.renderDialog();
    this.sessionChanged(true);
    const key = PICKER_TYPES[f.type];
    if (key) this.setHint({ joint: 'Click a face on the part that moves, then a face on the part it attaches to', cylface: 'Click the side of a shaft (external thread) or the inside of a hole (internal thread)', points: 'Click flat faces to place holes — snaps to circle centres and face centres · click a hole again to remove it', face: 'Click the flat face that should sit on the print bed' }[key] || `Click ${key} in the view to add or remove them${key === 'faces' ? ' (the opened faces)' : ''}`);
  }

  renderDialog() {
    const f = this.editFeature(); if (!f) return;
    const p = this.showPanel(`${this.session.isNew ? 'New ' : 'Edit '}${f.type === 'primitive' ? { box: 'box', cylinder: 'cylinder', sphere: 'sphere', cone: 'cone', hex: 'hexagon' }[f.shape] : TYPE_NAMES[f.type].toLowerCase()}`, f.name);
    const body = el('div', { class: 'form' });
    const key = PICKER_TYPES[f.type];
    const count = key ? pickCount(f, key) : 0;
    const noun = { points: 'hole', face: 'face', cylface: 'face' }[key] || key?.slice(0, -1);
    CUR_BODIES = this.vp.meshData?.bodies?.length || 1;
    const jointPick = (slot, empty) => ({
      label: f[slot] ? `Face picked${f[slot].t && /CYLI/.test(f[slot].t) ? ' (round — axis)' : ''}` : empty,
      active: !this.session.preview && this.jointSlot === slot,
      onActivate: () => { this.jointSlot = slot; if (this.session.preview) { this.session.preview = false; this.requestRebuild(); } this.renderDialog(); },
      onClear: () => { f[slot] = null; this.jointSlot = slot; this.sessionChanged(); this.renderDialog(); this.updateHighlight(); },
    });
    const ctx = {
      scope: this.scope,
      sketches: this.availableSketches(f.id),
      pickers: f.type === 'extrude' ? { regions: {
        label: f.regions?.length ? `${f.regions.length} area${f.regions.length > 1 ? 's' : ''} picked` : 'Whole sketch — click areas to pick',
        active: false,
        onActivate: () => this.toast('Click areas of the sketch in the view to pick or unpick them'),
        onClear: () => { f.regions = []; this.sessionChanged(); this.renderDialog(); this.renderRegions(); },
      } } : key === 'joint' ? { moving: jointPick('moving', 'Click a face on the moving part'), fixed: jointPick('fixed', 'Click a face on the fixed part') } : key ? {
        [key]: {
          label: count ? `${count} ${noun}${count > 1 ? 's' : ''}${key === 'points' ? '' : ' selected'}` : { points: 'Click faces to place holes', face: 'Click a flat face', cylface: 'Click a shaft or a hole' }[key] || `Click ${key} in the view`,
          active: !this.session.preview,
          onActivate: () => { if (this.session.preview) { this.session.preview = false; this.renderDialog(); this.requestRebuild(); } },
          onClear: () => { if (key === 'face' || key === 'cylface') f.face = null; else f[key] = []; this.sessionChanged(); this.renderDialog(); this.updateHighlight(); },
        },
      } : {},
    };
    const kind0 = f.kind;
    renderForm(body, f, featureFields(f), (live) => {
      if (f.type === 'joint' && f.kind !== kind0) {
        // sensible ranges when the joint type changes
        if (f.kind === 'slider' && N(f.max) === 360) f.max = 20;
        if (f.kind === 'revolute' && N(f.max) === 20) f.max = 360;
        f.value = 0; this.sessionChanged(false); this.renderDialog(); return;
      }
      if (f.type === 'extrude' && this.extrudeAutoOp(f)) { this.sessionChanged(live); this.renderDialog(); return; }
      this.sessionChanged(live); if (!live && key) this.updateHighlight(); }, ctx);
    p.append(body);
    if (key === 'joint') p.append(this.jointDrive(f));
    p.append(el('div', { id: 'dlg-status', class: 'status' }));
    const foot = el('div', { class: 'foot' });
    if (key) {
      const cb = el('input', { type: 'checkbox', checked: this.session.preview });
      cb.addEventListener('change', () => { this.session.preview = cb.checked; this.renderDialog(); this.requestRebuild(); });
      foot.append(el('label', { class: 'pv' }, cb, ' Preview result'));
    }
    const ok = el('button', { class: 'primary', text: 'OK' }); ok.addEventListener('click', () => this.endSession(true));
    const cancel = el('button', { text: 'Cancel' }); cancel.addEventListener('click', () => this.endSession(false));
    foot.append(el('div', { class: 'grow' }), cancel, ok);
    p.append(foot);
    this.renderDialogStatus();
    // focus the first dimension for quick typing
    setTimeout(() => { const i = p.querySelector('.form input[type=text]'); if (i && this.session?.isNew) i.focus(); }, 0);
  }

  renderDialogStatus() {
    const s = $('#dlg-status'); if (!s) return;
    const r = this.results[this.session.id];
    s.className = 'status' + (r ? (r.ok === false ? ' err' : r.warning ? ' warn' : ' ok') : '');
    s.textContent = !r ? '' : r.ok === false ? r.error : r.warning ? r.warning : this.session.preview ? 'Preview' : 'OK — tick “Preview result” to see it';
    const f = this.editFeature();
    if (f?.type === 'primitive' && r?.ok !== false && r?.info) {
      const i = r.info, bits = [];
      if (i.solid) bits.push(`${fmt(i.solid.af, 2)} mm across flats (${fmt(i.solid.corners, 2)} across corners)`);
      if (i.bore) bits.push(`hole Ø${fmt(i.bore, 2)}`);
      if (i.hex) bits.push(`hex pocket ${fmt(i.hex.af, 2)} mm across flats × ${fmt(i.hex.depth, 2)} mm deep in the ${i.hex.at}`);
      if (i.recess) bits.push(`backing recess Ø${fmt(i.recess.dia, 2)} × ${fmt(i.recess.depth, 2)} mm`);
      if (bits.length) s.textContent = `${bits.join(' · ')} — ${s.textContent}`;
    }
    if (f?.type === 'joint' && r?.ok !== false && r?.info) s.textContent = `${{ rigid: 'Rigid', revolute: 'Revolute', slider: 'Slider' }[r.info.kind]} joint: body ${r.info.moving + 1} on body ${r.info.fixed + 1} — ${s.textContent}`;
    if (f?.type === 'import' && r?.ok !== false && r?.info) { const i = r.info, bits = [`${i.parts} part${i.parts === 1 ? '' : 's'}`]; if (i.hollows) bits.push(`${i.hollows} hollow${i.hollows === 1 ? '' : 's'} inside kept`); if (i.patched) bits.push(`${i.patched} gap${i.patched === 1 ? '' : 's'} in the mesh patched`); if (i.skipped) bits.push(`${i.skipped} broken piece${i.skipped === 1 ? '' : 's'} left out`); s.textContent = `Imported: ${bits.join(' · ')} — ${s.textContent}`; }
    if (f?.type === 'thread' && r?.ok !== false && r?.info) { const z = r.info.resized; s.textContent = `${r.info.internal ? 'Internal' : 'External'} ${r.info.name}, ${fmt(r.info.length, 2)} mm long${z ? ` · ${r.info.internal ? 'hole filled' : 'shaft turned'} from Ø${fmt(z.from, 2)} to Ø${fmt(z.to, 2)} for this size` : ''}${r.info.runout ? ' · runs out through the open end' + (r.info.runout > 1 ? 's' : '') : ''} — ${s.textContent}`; }
    if (f?.type === 'countersink' && r?.ok !== false && r?.info) {
      const one = (z) => `${z.size === 'custom' ? 'custom' : z.size}: Ø ${fmt(z.csDia, 2)} × ${z.angle}°, ${fmt(z.depth, 2)} mm deep (hole Ø ${fmt(z.hole, 2)}${z.tilt > 0.05 ? `, ${fmt(z.tilt, 1)}° to the face` : ''})`;
      const zs = r.info.sizes?.length ? r.info.sizes : [r.info];
      const own = (r.info.holes || []).filter((h) => h.own);
      const rec = (r.info.holes || []).filter((h) => h.recess > 1e-6);
      const recTxt = rec.length ? ` · recessed: ${rec.map((h) => `${fmt(h.recess, 2)} mm`).join(', ')}${own.length ? ` (${own.length} set by Push/Pull)` : ''}` : '';
      s.textContent = `${r.info.count} hole${r.info.count === 1 ? '' : 's'} · ${zs.map(one).join(' · ')}${recTxt} — ${s.textContent}`;
    }
    if (f?.type === 'hole' && r?.ok !== false) {
      try {
        const h = holeSpec(f, (v, d) => { const x = N(v, NaN); return Number.isFinite(x) ? x : d; });
        s.textContent = `Ø ${fmt(h.dia, 2)} ${f.through && h.kind !== 'insert' ? 'through' : `× ${fmt(h.depth, 2)} deep`}${h.cbDia ? ` · counterbore Ø ${fmt(h.cbDia, 2)} × ${fmt(h.cbDepth, 2)}` : ''}${h.csDia ? ` · countersink Ø ${fmt(h.csDia, 2)}` : ''}${h.hexAF ? ` · hex pocket ${fmt(h.hexAF, 2)} mm across flats × ${fmt(h.hexDepth, 2)} deep` : ''}${h.capDepth ? ` · backing recess Ø${fmt(h.capDia, 2)} × ${fmt(h.capDepth, 2)}` : ''} — ${s.textContent}`;
      } catch { /* shown by the kernel */ }
    }
  }

  // ============================================================ sketch
  startSketch() {
    if (this.mode !== 'model') return;
    const md = this.vp.meshData;
    if (this.sel.faces.length === 1 && md?.faceInfo[this.sel.faces[0]]?.planar) { this.createSketchOnFace(this.sel.faces[0]); return; }
    this.beginSession('plane', null, true);
    this.mode = 'plane';
    this.renderRibbon();
    const p = this.showPanel('New sketch', 'Choose a plane');
    p.append(el('p', { class: 'note', text: 'Pick a construction plane, or click a flat face of the body.' }));
    const planes = el('div', { class: 'planes' });
    for (const [name, label] of [['XY', 'XY — Top'], ['XZ', 'XZ — Front'], ['YZ', 'YZ — Right']]) {
      const b = el('button', { text: label }); b.addEventListener('click', () => this.createSketchOnPlane(name, Number(off.value) || 0));
      planes.append(b);
    }
    const off = el('input', { type: 'number', value: '0', step: '1' });
    p.append(planes, el('div', { class: 'row' }, el('label', { text: 'Offset' }), el('div', { class: 'num' }, off, el('span', { class: 'unit', text: 'mm' }))));
    const foot = el('div', { class: 'foot' }, el('div', { class: 'grow' }));
    const c = el('button', { text: 'Cancel' }); c.addEventListener('click', () => this.endSession(false));
    foot.append(c); p.append(foot);
    this.setHint('Choose a plane in the panel, or click a flat face');
  }

  createSketchOnPlane(name, offset, opts) {
    const orig = this.session?.orig ?? this.hist[this.hIdx];
    this.session = null; this.mode = 'model';
    const f = { id: newId('k'), type: 'sketch', name: this.nextName('sketch'), plane: { type: 'std', name, offset }, shapes: [] };
    this.insertFeature(f);
    this.enterSketch(f.id, true, orig, opts);
  }

  createSketchOnFace(faceIdx, opts) {
    const orig = this.session?.orig ?? this.hist[this.hIdx];
    this.session = null; this.mode = 'model';
    const fi = this.vp.meshData.faceInfo[faceIdx];
    const f = { id: newId('k'), type: 'sketch', name: this.nextName('sketch'), plane: { type: 'face', ref: { p: fi.c, n: fi.n } }, shapes: [] };
    if (opts?.imprint) f.imprint = true; // SketchUp: lines drawn on the part become its edges
    this.insertFeature(f);
    this.enterSketch(f.id, true, orig, opts);
  }

  sketchFrame(f) {
    const sd = this.sketchData[f.id];
    if (sd?.frame) return sd.frame;
    const pl = f.plane || { type: 'std', name: 'XY', offset: 0 };
    if (pl.type === 'face') return frameFromNormal(pl.ref.n, pl.ref.p);
    const sp = STD_PLANES[pl.name] || STD_PLANES.XY;
    return { o: V.mul(sp.n, N(pl.offset, 0)), x: sp.x, n: sp.n, y: V.cross(sp.n, sp.x) };
  }

  enterSketch(id, isNew, orig, opts = {}) {
    this.beginSession('sketch', id, isNew, orig);
    const f = this.feat(id);
    this.clearSel();
    this.editor.selected = null;
    this.editor.pts = [];
    this.frame = this.sketchFrame(f);
    this.vp.gridStep = this.editor.gridStep;
    this.vp.setSketchFrame(this.frame);
    this.vp.showGrid(false);
    this.vp.setGhost(true);
    this.vp.cam.leftButtonNav = false;
    if (!opts.keepView) this.lookAtSketch();
    this.editor.setTool(f.shapes.length ? 'select' : 'rect2');
    this.editor.arcMode = false;
    this.editor.solve(); // parameters may have changed since the sketch was last edited
    this.renderRibbon();
    this.renderViewButtons0();
    this.renderSketchPanel();
    this.sessionChanged(true);
  }

  renderViewButtons0() { $('#viewbtns').innerHTML = ''; this.renderViewButtons(); }

  lookAtSketch() {
    const fr = this.frame; if (!fr) return;
    this.vp.cam.viewFrom(fr.n, fr.y);
    setTimeout(() => this.fitSketch(), 290);
  }

  fitSketch() {
    const f = this.editFeature(); const fr = this.frame;
    if (!f || !fr) return;
    // fit shapes (or the body / a default 100 mm square) in local coordinates
    let pts = [];
    const sd = this.sketchData[f.id];
    if (sd) for (const s of sd.shapes) for (let i = 0; i < s.lines.length; i += 3) pts.push([s.lines[i], s.lines[i + 1], s.lines[i + 2]]);
    if (!pts.length && this.vp.meshData) { const b = this.vp.meshData.bounds; pts = [b[0], b[1]]; }
    if (!pts.length) pts = [this.vp.toWorld(-50, -50), this.vp.toWorld(50, 50)];
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of pts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    this.vp.cam.fit([lo, hi]);
  }

  // shape outlines in local sketch coordinates as flat segment arrays [u0,v0,u1,v1,...]
  sketchLocalLines() {
    const sd = this.sketchData[this.session?.id]; const fr = this.frame;
    if (!sd || !fr) return [];
    return sd.shapes.map((s) => {
      const L = s.lines, out = new Float32Array((L.length / 3) * 2);
      for (let i = 0, j = 0; i < L.length; i += 3, j += 2) {
        const d = [L[i] - fr.o[0], L[i + 1] - fr.o[1], L[i + 2] - fr.o[2]];
        out[j] = V.dot(d, fr.x); out[j + 1] = V.dot(d, fr.y);
      }
      return { id: s.id, segs: out };
    });
  }

  sketchChanged({ select } = {}) {
    if (select) this.editor.selected = select;
    this.sessionChanged();
    this.renderSketchPanel();
  }

  sketchSelectionChanged(focus) {
    this.renderSketchPanel();
    this.renderSketchLines();
    this.renderSketchDims();
    if (focus) setTimeout(() => { const i = $('#panel .shape-form input[type=text]'); if (i) { i.focus(); i.select(); } }, 0);
  }

  toggleHole() {
    const f = this.editFeature();
    const s = f?.shapes.find((x) => x.id === this.editor.selected);
    if (s) { s.op = s.op === 'cut' ? 'add' : 'cut'; this.sketchChanged(); }
    else { this.editor.hole = !this.editor.hole; this.toast(this.editor.hole ? 'New shapes will cut holes' : 'New shapes add profile'); }
    this.renderRibbon();
  }

  renderSketchPanel() {
    const f = this.editFeature(); if (!f) return;
    const p = this.showPanel(this.session.isNew ? 'New sketch' : 'Edit sketch', f.name);
    const ed = this.editor;
    // plane
    const plane = el('div', { class: 'section' });
    if (f.plane?.type === 'std') {
      const fields = [
        { k: 'name', label: 'Plane', type: 'seg', options: [['XY', 'XY'], ['XZ', 'XZ'], ['YZ', 'YZ']] },
        { k: 'offset', label: 'Offset', type: 'num', unit: 'mm' },
      ];
      renderForm(plane, f.plane, fields, (live) => {
        this.frame = this.sketchFrame({ ...f, id: '__none__' });
        this.vp.setSketchFrame(this.frame);
        if (!live) this.lookAtSketch();
        this.sessionChanged(live);
      }, { scope: this.scope });
    } else plane.append(el('div', { class: 'note', text: 'On a face of the body — follows the face when earlier features change.' }));
    const grid = el('div', { class: 'section' });
    renderForm(grid, ed, [{ k: 'gridStep', label: 'Grid snap', type: 'num', unit: 'mm', min: 0.01 }, { k: 'cornerR', label: 'Round corner R', type: 'num', unit: 'mm', min: 0.01 }, { k: 'offsetDist', label: 'Offset distance', type: 'num', unit: 'mm' }], () => { this.vp.gridStep = ed.gridStep; this.vp._gridState = ''; this.vp.requestRender(); this.renderRibbon(); }, { numbersOnly: true });
    p.append(el('h4', { text: 'Plane' }), plane, grid);

    // shapes list
    p.append(el('h4', { text: `Shapes (${f.shapes.length})` }));
    const list = el('ul', { class: 'shapes' });
    const sd = this.sketchData[f.id];
    for (const s of f.shapes) {
      const err = sd?.shapes.find((x) => x.id === s.id)?.error;
      const li = el('li', { class: (s.id === ed.selected ? 'sel ' : '') + (s.op === 'cut' ? 'cut' : ''), title: err || '' },
        el('span', { class: 'dot' }), el('span', { text: `${kindName(s)}${s.kind === 'text' ? ` “${s.text}”` : ''}` }),
        s.kind === 'poly' && s.radii ? el('span', { class: 'tag', text: 'rounded' }) : null,
        s.construction ? el('span', { class: 'tag', text: 'construction' }) : null,
        s.op === 'cut' ? el('span', { class: 'tag', text: 'hole' }) : null,
        s.pattern && s.pattern.type && s.pattern.type !== 'none' ? el('span', { class: 'tag', text: s.pattern.type }) : null,
        err ? el('span', { class: 'badge err', text: '✖' }) : null);
      li.addEventListener('click', () => { ed.setTool('select'); ed.select(s.id); });
      list.append(li);
    }
    if (!f.shapes.length) list.append(el('li', { class: 'empty', text: 'Pick a drawing tool in the ribbon and click in the view.' }));
    p.append(list);

    // selected shape
    const s = f.shapes.find((x) => x.id === ed.selected);
    if (s) {
      p.append(el('h4', { text: kindName(s) }));
      if (s.kind === 'poly' && s.radii) {
        const rr = el('div', { class: 'note' }, `Rounded corners: ${Object.entries(s.radii).map(([i, r]) => `#${+i + 1} R${fmt(N(r), 2)}`).join(', ')} `);
        const clr = el('button', { class: 'mini', text: 'Clear' }); clr.addEventListener('click', () => { delete s.radii; this.sketchChanged(); });
        rr.append(clr); p.append(rr);
      }
      const form = el('div', { class: 'form shape-form' });
      if (!s.pattern) s.pattern = { type: 'none' };
      renderForm(form, s, shapeFields(s), (live) => {
        if (s.pattern.type in PATTERN_DEFAULTS) for (const [k, v] of Object.entries(PATTERN_DEFAULTS[s.pattern.type])) if (s.pattern[k] == null) s.pattern[k] = v;
        this.sessionChanged(live);
        if (!live) this.renderSketchPanel();
      }, { scope: this.scope });
      p.append(form);
      const del = el('button', { class: 'danger', text: 'Delete shape' }); del.addEventListener('click', () => ed.deleteSelected());
      p.append(el('div', { class: 'btnrow' }, del));
    }
    // constraints
    const cons = f.constraints || [];
    p.append(el('h4', { text: `Constraints (${cons.length})` }));
    const cl = el('ul', { class: 'shapes cons' });
    cons.forEach((c, i) => {
      const info = CONSTRAINT_INFO[c.type] || { label: c.type, glyph: '?' };
      const bad = ed.lastSolve?.bad?.includes(i);
      const li = el('li', { class: bad ? 'cut' : '', 'data-ci': String(i), title: bad ? 'Refers to geometry that no longer exists' : '' },
        el('span', { class: 'glyph', text: info.glyph }), el('span', { text: info.label + ('value' in c ? ` ${typeof c.value === 'string' ? c.value + ' = ' : ''}${fmt(N(c.value), 2)}${c.type === 'angle' ? '°' : ' mm'}` : '') }));
      if ('value' in c) { li.title = 'Click to change the value'; li.addEventListener('click', () => this.editConstraintValue(i)); }
      const x = el('button', { class: 'mini x', text: '✕', title: 'Remove constraint' });
      x.addEventListener('click', (ev) => { ev.stopPropagation(); ed.removeConstraint(i); });
      li.append(x); cl.append(li);
    });
    if (!cons.length) cl.append(el('li', { class: 'empty', text: 'Use the Constrain tools to lock lines horizontal, equal, dimensioned… Dragging then keeps the design intent.' }));
    p.append(cl);
    p.append(el('div', { id: 'sk-status', class: 'status' }));
    const foot = el('div', { class: 'foot' }, el('div', { class: 'grow' }));
    const c = el('button', { text: 'Cancel' }); c.addEventListener('click', () => this.endSession(false));
    const ok = el('button', { class: 'primary', text: 'Finish Sketch' }); ok.addEventListener('click', () => this.finishSketch());
    foot.append(c, ok); p.append(foot);
    this.renderSketchStatus();
  }

  renderSketchStatus() {
    const s = $('#sk-status'); if (!s || !this.session) return;
    const r = this.results[this.session.id];
    const f = this.editFeature();
    s.className = 'status';
    if (!f?.shapes.length) { s.textContent = ''; return; }
    if (r && r.ok === false) { s.className = 'status err'; s.textContent = r.error; }
    else if (r?.warning) { s.className = 'status warn'; s.textContent = r.warning; }
    else s.textContent = '';
    const dof = this.editor.dof;
    if (dof != null && !(r && r.ok === false)) {
      const d = el('div', { class: 'dof ' + (dof === 0 ? 'full' : '') , text: dof === 0 ? '✓ Fully constrained' : `${dof} degree${dof > 1 ? 's' : ''} of freedom left (free to move)` });
      s.append(d);
    }
  }

  finishSketch(toPP) {
    const s = this.session; if (!s || s.kind !== 'sketch') return;
    if (this.editor?.typed) { this.editor.typed = ''; this.editor._showTyped(); }
    this.editor?.endChain?.(); // lines still being drawn are kept (SketchUp)
    const f = this.editFeature();
    const isNew = s.isNew;
    if (toPP || s.quick) {
      // drawn straight onto a face (SketchUp-style): keep the view; Enter / P go on to Push/Pull
      if (isNew && !f.shapes.length) this.endSession(false);
      else this.endSession(true);
      $('#viewbtns').innerHTML = ''; this.renderViewButtons();
      if (toPP) this.startPushPull();
      return;
    }
    if (isNew && !f.shapes.length) { this.endSession(false); return; }
    this.endSession(true);
    $('#viewbtns').innerHTML = ''; this.renderViewButtons();
    this.homeView();
    const used = this.doc.features.some((x) => x.sketch === f.id);
    if (isNew && !used && f.shapes.some((x) => x.op !== 'cut' && !x.construction && x.kind !== 'proj' && !x.open)) this.startFeature('extrude', { sketch: f.id });
  }

  // iso view, then fit whatever is visible (body, else the sketches)
  homeView() {
    const cam = this.vp.cam;
    cam.animateTo({ az: -60 * Math.PI / 180, el: 30 * Math.PI / 180 });
    setTimeout(() => {
      let b = this.vp.meshData?.bounds;
      if (!b) {
        const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
        for (const sd of Object.values(this.sketchData)) for (const s of sd.shapes) for (let i = 0; i < s.lines.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], s.lines[i + k]); hi[k] = Math.max(hi[k], s.lines[i + k]); }
        if (lo[0] <= hi[0]) b = [lo, hi];
      }
      cam.fit(b);
    }, 300);
  }

  // ============================================================ panel / hints / toasts
  showPanel(title, sub) {
    const p = $('#panel');
    p.hidden = false;
    p.innerHTML = '';
    p.append(el('div', { class: 'pane-title' }, el('span', { text: title }), sub ? el('small', { text: sub }) : null));
    this.vp.resize();
    return p;
  }
  hidePanel() { const p = $('#panel'); p.hidden = true; p.innerHTML = ''; this.vp.resize(); $('#viewbtns').innerHTML = ''; this.renderViewButtons(); }
  setHint(t) { const h = $('#hint'); h.textContent = t || ''; h.hidden = !t; }
  setCoords(uv, measure) { $('#st-msg').className = ''; $('#st-msg').textContent = `u ${fmt(uv[0])}  v ${fmt(uv[1])}${measure ? '  ·  ' + measure : ''}`; }
  toast(msg, kind = 'info', ms = 3500, action = null) {
    const t = el('div', { class: 'toast ' + kind, text: msg });
    if (action) { const b = el('button', { class: 'toast-act', text: action.label }); b.addEventListener('click', () => { t.remove(); action.fn(); }); t.append(b); }
    $('#toasts').append(t);
    setTimeout(() => t.classList.add('out'), ms);
    setTimeout(() => t.remove(), ms + 500);
  }

  modal(title, content, buttons) {
    return new Promise((resolve) => {
      const root = $('#modal-root');
      const box = el('div', { class: 'modal' }, el('h3', { text: title }), content);
      const foot = el('div', { class: 'foot' }, el('div', { class: 'grow' }));
      const close = (v) => { back.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
      for (const b of buttons) {
        const x = el('button', { class: b.primary ? 'primary' : b.danger ? 'danger' : '', text: b.label });
        x.addEventListener('click', () => close(b.value));
        foot.append(x);
      }
      box.append(foot);
      const back = el('div', { class: 'modal-back' }, box);
      const key = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(buttons.find((b) => b.cancel)?.value ?? null); }
        if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.stopPropagation(); e.preventDefault(); close(buttons.find((b) => b.primary)?.value ?? null); }
      };
      document.addEventListener('keydown', key, true);
      root.append(back);
      setTimeout(() => (box.querySelector('input') || box.querySelector('button.primary'))?.focus(), 0);
    });
  }
  async prompt(title, value) {
    const i = el('input', { type: 'text', value });
    const ok = await this.modal(title, i, [{ label: 'Cancel', value: false, cancel: true }, { label: 'OK', value: true, primary: true }]);
    return ok ? i.value : null;
  }

  // ============================================================ files
  get docName() { return this.filePath ? this.filePath.split(/[\\/]/).pop().replace(/\.lcad$/i, '') : this._exampleName || 'Untitled'; }
  updateTitle() {
    const d = this.dirty;
    host.setTitle(`${d ? '• ' : ''}${this.docName} — LinesCAD`);
    host.setDirty(d);
  }

  async confirmDiscard() {
    if (!this.dirty) return true;
    const v = await this.modal('Unsaved changes', el('p', { text: `Save changes to “${this.docName}” first?` }),
      [{ label: 'Cancel', value: 'cancel', cancel: true }, { label: "Don't save", value: 'discard', danger: true }, { label: 'Save', value: 'save', primary: true }]);
    if (v === 'save') return !!(await this.save());
    return v === 'discard';
  }

  loadDoc(doc, path) {
    // unknown top-level keys (bodyNames, project, newer additions) are kept, never dropped
    this.doc = { ...doc, features: Array.isArray(doc.features) ? doc.features : [], rollback: doc.rollback ?? null, params: Array.isArray(doc.params) ? doc.params : [], blobs: doc.blobs && typeof doc.blobs === 'object' ? doc.blobs : {}, appearance: doc.appearance || {}, ...(doc.annotations ? { annotations: doc.annotations } : {}), ...(doc.electronics ? { electronics: doc.electronics } : {}) };
    ensureProject(this.doc);
    this.hist = [JSON.stringify(this.doc)]; this.hIdx = 0; this.savedJSON = this.hist[0];
    this._loadedIds = new Set(this.doc.features.map((f) => f.id)); this._touchSig = null;
    this.filePath = path; this._exampleName = null; this.treeSel = null; this.versions = []; this.results = {}; this.sketchData = {};
    this.clearSel(); this._fitNext = true;
    this.hideWelcome();
    if (this.measure) this.endMeasure();
    this.afterChange();
  }

  async newDoc() {
    if (this.session) this.endSession(false);
    if (!(await this.confirmDiscard())) return;
    this.loadDoc({ features: [] }, null);
    host.autosave(null);
    this.vp.cam.animateTo({ az: -60 * Math.PI / 180, el: 30 * Math.PI / 180, target: [0, 0, 0], halfH: 60 }, false);
  }

  async open(path) {
    if (this.session) this.endSession(false);
    if (!(await this.confirmDiscard())) return;
    try {
      const r = await host.open(path);
      if (!r) return;
      const m = migrateFile(r.text);
      let backup = null;
      if (m.migrated && r.path && host.backupOriginal) backup = await host.backupOriginal(r.path, m.from).catch(() => null);
      this.loadDoc(m.doc, r.path);
      this.versions = m.versions;
      if (m.migrated) {
        this.savedJSON = ''; // upgraded in memory: saving writes the new format
        this.updateTitle();
        this.toast(`Opened ${this.docName} — upgraded from an older LinesCAD file${backup ? `. The original is kept as “${backup.split(/[\\/]/).pop()}”` : ''}. Save to keep the upgrade.`, 'info', 9000);
      } else this.toast(`Opened ${this.docName}`);
    } catch (e) {
      this.toast('Could not open: ' + (e.code === 'ENOENT' || /ENOENT|no such file/i.test(e.message) ? 'the file was moved or deleted' : e.message), 'error');
      if (path) { host.recentRemove(path); this.renderWelcome?.(); }
    }
  }

  async save(saveAs = false) {
    if (this.session) { this.toast('Finish or cancel the current command first', 'warn'); return null; }
    const text = fileText(this.doc, this.versions, VERSION);
    try {
      const p = await host.save({ path: saveAs ? null : this.filePath, text, saveAs, suggestedName: this.docName + '.lcad' });
      if (!p) return null;
      this.filePath = p; this.savedJSON = JSON.stringify(this.doc); this._versionsDirty = false; this.updateTitle();
      host.autosave(null);
      this.toast(`Saved ${this.docName}`);
      return p;
    } catch (e) { this.toast('Save failed: ' + e.message, 'error'); return null; }
  }

  async exportAs(format, opts = {}) {
    if (this.mode !== 'model') { this.toast('Finish the current command first', 'warn'); return; }
    if (!this.vp.meshData) { this.toast('Nothing to export — create a body first'); return; }
    $('#busy').hidden = false; $('#busy-text').textContent = 'Exporting…';
    try {
      const names = (this.vp.meshData.bodies || []).map((_, i) => (this.doc.bodyNames || [])[i] || `Body ${i + 1}`);
      const r = await this.kernel.call({ type: 'export', doc: clone(this.doc), format, body: opts.body, names });
      const ext = format;
      const suffix = opts.body != null && names.length > 1 ? ` - ${names[opts.body]}` : '';
      const p = await host.exportFile({ suggestedName: `${this.docName}${suffix}.${ext}`, ext, data: r.data });
      if (p) this.toast(`Exported ${p.split(/[\\/]/).pop()}`);
    } catch (e) { this.toast('Export failed: ' + e.message, 'error'); }
    finally { $('#busy').hidden = true; $('#busy-text').textContent = 'Rebuilding…'; }
  }

  async about() {
    const libs = [
      ['OpenCascade Technology (via replicad-opencascadejs)', 'LGPL-2.1', 'opencascade-LGPL-2.1.txt'],
      ['replicad', 'MIT', 'replicad-MIT.txt'],
      ['three.js', 'MIT', 'three-MIT.txt'],
      ['Electron', 'MIT', 'electron-MIT.txt'],
      ['DejaVu Sans fonts', 'Bitstream Vera / free licence', 'dejavu.txt'],
    ];
    const pre = el('pre', { class: 'lic' });
    const list = el('ul', { class: 'libs' });
    for (const [n, l, file] of libs) {
      const b = el('button', { class: 'link', text: 'View licence' });
      b.addEventListener('click', async () => { try { pre.textContent = await (await fetch('licenses/' + file)).text(); } catch { pre.textContent = 'Licence file not found.'; } });
      list.append(el('li', {}, el('b', { text: n }), ` — ${l} `, b));
    }
    const c = el('div', { class: 'about' },
      el('p', {}, el('b', { text: `LinesCAD ${VERSION}` }), ' — parametric CAD for 3D printing.'),
      el('p', { text: '© Lines Dev Ltd. Units are millimetres; Z is up.' }),
      el('p', { class: 'note', text: 'Mouse: middle drag orbits (SketchUp) or pans (Fusion 360) — choose in Settings · right drag pans · wheel zooms · left drag draws a selection box. Press ? for every shortcut.' }),
      el('h4', { text: 'Open-source components' }), list, pre);
    await this.modal('About LinesCAD', c, [{ label: 'Close', value: true, primary: true, cancel: true }]);
  }

  // ============================================================ keyboard
  bindKeys() {
    // a Ctrl *tap* only: released quickly, with no key, click, drag or wheel in between (Ctrl+scroll / Ctrl+click never toggles)
    window.addEventListener('keyup', (e) => { if (e.key === 'Control' && this._ctrlTap && this.mode === 'measure' && performance.now() - this._ctrlTap < 400) this.toggleTapeGuides(); this._ctrlTap = false; });
    for (const ev of ['pointerdown', 'wheel', 'pointermove']) window.addEventListener(ev, (e) => { if (ev !== 'pointermove' || e.buttons) this._ctrlTap = false; }, { capture: true, passive: true });
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Control') this._ctrlTap = false;
      if ($('#modal-root').children.length) return;
      const tag = e.target.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (ctrl && k === 's') { e.preventDefault(); this.save(e.shiftKey); return; }
      if (ctrl && k === 'o') { e.preventDefault(); this.open(); return; }
      if (ctrl && k === 'n') { e.preventDefault(); this.newDoc(); return; }
      if (ctrl && k === 'k') { e.preventDefault(); this.palette(); return; }
      if (e.key === 'F12') { host.toggleDevTools(); return; }
      if (e.key === 'F6' && this.workspace === 'electronics') { this.elec.fit(); return; }
      if (e.key === 'F6') { this.mode === 'sketch' ? this.fitSketch() : this.vp.cam.fit(this.vp.meshData?.bounds); return; }
      if (typing) {
        if (e.key === 'Escape') e.target.blur();
        // Enter in a feature dialog field: the field applies its value first, then the dialog finishes (Fusion-style)
        if (e.key === 'Enter' && this.mode === 'dialog' && tag === 'INPUT' && e.target.closest('#panel')) { const s = this.session; setTimeout(() => { if (this.session === s) this.endSession(true); }, 0); }
        return;
      }
      if (ctrl && k === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if (ctrl && k === 'y') { e.preventDefault(); this.redo(); return; }
      if (this.workspace === 'electronics') { if (e.key === '?') this.shortcuts(); else if (this.elec.onKey(e)) e.preventDefault(); return; }
      if (ctrl && k === 'd' && this.mode === 'sketch') { e.preventDefault(); this.editor.duplicate(); return; }
      if (ctrl && k === 'c' && (this.mode === 'model' || this.mode === 'tool') && !window.getSelection()?.toString()) { e.preventDefault(); this.copyParts(); return; }
      if (ctrl && k === 'v' && (this.mode === 'model' || this.mode === 'tool')) { e.preventDefault(); this.pasteParts(); return; }
      if (ctrl && k === 'a' && this.mode === 'model') { e.preventDefault(); this.selectAll(); this.setHint(this.partsHint()); return; }
      if (this.mode === 'tool' && e.key === 'Control' && !e.repeat) { this.toolKey(e); return; } // SketchUp: tap Ctrl to copy
      this._ctrlTap = this.mode === 'measure' && e.key === 'Control' && !e.repeat ? performance.now() : false; // tape: a Ctrl tap (released alone) toggles guides
      if (ctrl) return;
      if (e.key === '?') { this.shortcuts(); return; }
      if (this.mode === 'sketch') {
        if (this.editor.onKey(e)) { e.preventDefault(); return; }
        if (e.key === 'Escape') { if (!this.editor.cancel()) this.finishSketch(); return; }
        if (e.key === 'Enter') { this.finishSketch(!!this.session?.quick); return; }
        if (k === 'o' && e.shiftKey) { this.editor.setTool('offset'); return; }
        const sm = this.keymap().sketch, t = sm[e.key === ' ' ? ' ' : k];
        if (!t) return;
        e.preventDefault();
        if (t === '@pushpull') this.finishSketch(true); // SketchUp: P = Push/Pull what was just drawn (Fusion: Q)
        else if (t === '@dimension') this.editor.setConstraintTool('dimension');
        else if (t === '@hole') this.toggleHole();
        else if (t === '@palette') this.palette();
        else if (t === '@extrude') { this.finishSketch(); if (this.mode === 'model') this.startFeature('extrude'); }
        else this.editor.setTool(t);
        return;
      }
      if (this.mode === 'dialog') {
        const ef = this.editFeature();
        if ((ef?.type === 'extrude' || ef?.type === 'pushpull') && /^[0-9.\-]$/.test(e.key) && !typing) {
          const inp = [...document.querySelectorAll('#panel .row')].find((r) => /^Distance/.test(r.querySelector('label')?.textContent || r.textContent))?.querySelector('input');
          if (inp) {
            // type-to-set (like SketchUp's measurements box): the digits go into Distance, Enter applies and finishes
            e.preventDefault(); inp.focus();
            setTimeout(() => { inp.value = e.key; inp.setSelectionRange(1, 1); inp.dispatchEvent(new Event('input', { bubbles: true })); }, 0);
            return;
          }
        }
        if (e.key === 'Escape') this.endSession(false);
        if (e.key === 'Enter') this.endSession(true);
        return;
      }
      if (this.mode === 'plane') { if (e.key === 'Escape') this.endSession(false); return; }
      // the free-switching tools: their own keys first, then any tool key switches tool (SketchUp)
      const act = this.actionKey(e);
      if (this.mode === 'measure') { if (this.measureKey(e)) { e.preventDefault(); return; } if (e.key === 'Escape' || act === 'tape') { this.endMeasure(); return; } if (act && act !== 'delete') { e.preventDefault(); this.runAction(act, e); } return; }
      if (this.mode === 'pushpull') { if (this.ppKey(e)) { e.preventDefault(); return; } if (act === 'pushpull') { this.endPushPull(); return; } if (act && act !== 'delete') { e.preventDefault(); this.runAction(act, e); } return; }
      if (this.mode === 'draw') { if (e.key === 'Escape') { this.endDraw(); return; } if (act && act !== 'delete') { e.preventDefault(); this.runAction(act, e); } return; }
      if (this.mode === 'tool') { const r = this.toolKey(e); if (r) { e.preventDefault(); return; } if (document.activeElement === this._vcb?.input) return; if (act && act !== 'delete') { e.preventDefault(); this.runAction(act, e); } return; }
      if (this.welcomeOpen && e.key === 'Escape') { this.hideWelcome(); return; }
      if (e.key === 'Escape' && this.vp.renderView) { this.toggleRenderView(false); return; }
      if (e.key === 'Escape') { if (this.vp.cam.navTool) { this.setNavTool(null); this.setHint(''); return; } this.clearSel(); this.bodySel = []; this.renderBodies(); this.treeSel = null; this.renderTree(); return; }
      if (e.key === 'Delete' || (e.key === 'Backspace' && this.keyPreset() === 'sketchup')) { e.preventDefault(); this.deleteSelection(); return; }
      if (act) { e.preventDefault(); this.runAction(act, e); }
    });
  }
}

installExtras(App, { host, Kernel, EXAMPLES: null, VERSION, TYPE_NAMES, clone, featureFields });
installTools(App);
installShell(App);
installCadLessons(App);
installAiAssistant(App);

// ---------------------------------------------------------------- settings (per user, this PC)
const DEFAULT_SETTINGS = { theme: 'light', keys: 'sketchup', mouse: 'sketchup', leftOrbit: false, autoUpdate: true, filament: { density: 1.24, price: 25, currency: '£', infill: 15, walls: 2, flow: 12 }, slicerPath: '', bed: { w: 220, d: 220, h: 250 }, showBed: true, overhangAngle: 45, perspective: false, style: 'shaded-edges', realistic: true, autosave: true, recentShown: true };
function loadSettings() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('lcad.settings') || '{}') || {}; } catch { /* private mode etc. */ }
  return { ...DEFAULT_SETTINGS, ...s, bed: { ...DEFAULT_SETTINGS.bed, ...(s.bed || {}) }, filament: { ...DEFAULT_SETTINGS.filament, ...(s.filament || {}) } };
}

// renderer.js is loaded at the end of <body>, so the DOM is ready
try {
  window.app = new App();
} catch (e) {
  console.error(e);
  const l = $('#loading');
  if (l) {
    l.innerHTML = '';
    const webgl = /WebGL/i.test(String(e && e.message));
    l.append(el('div', { class: 'fatal' },
      el('b', { text: webgl ? 'LinesCAD could not start 3D graphics (WebGL).' : 'LinesCAD failed to start.' }),
      el('div', { text: webgl ? 'Update your graphics driver, or check that hardware acceleration is not disabled for this PC.' : String(e && e.message || e) })));
  }
}
