// Geometry core tests. Run: npm test
import opencascade from "replicad-opencascadejs";
import * as R from "replicad";
import fs from "fs";
import assert from "node:assert/strict";
import { createBuilder, parse3MF } from "../src/core/build.js";
import zlib from "node:zlib";
import { solveSketch } from "../src/core/solver.js";
import { trimShape, extendPath, splinePoints } from "../src/core/sketchgeo.js";

const OC = await opencascade({ wasmBinary: fs.readFileSync("node_modules/replicad-opencascadejs/dist/replicad_single.wasm") });
R.setOC(OC);
const fb = fs.readFileSync("assets/DejaVuSans-Bold.ttf");
await R.loadFont(fb.buffer.slice(fb.byteOffset, fb.byteOffset + fb.byteLength), "default");
const B = createBuilder(R, { oc: OC });

let failures = 0;
async function test(name, fn) {
  const t = Date.now();
  try { await fn(); console.log(`  ok  ${name} (${Date.now() - t} ms)`); }
  catch (e) { failures++; console.log(`FAIL  ${name}\n      ${e && e.stack || e}`); }
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const vol = (body) => R.measureVolume(body);

const fullDoc = () => ({ features: [
  { id: "s1", type: "sketch", plane: { type: "std", name: "XY", offset: 0 }, shapes: [
    { id: "a", kind: "rect", cx: 0, cy: 0, w: 60, h: 40, r: 4 },
    { id: "b", kind: "circle", cx: -22, cy: -12, d: 4, op: "cut", pattern: { type: "linear", nx: 2, ny: 2, dx: 44, dy: 24 } },
  ]},
  { id: "e1", type: "extrude", sketch: "s1", distance: 15, op: "join" },
  { id: "s2", type: "sketch", plane: { type: "face", ref: { p: [0, 0, 15], n: [0, 0, 1] } }, shapes: [
    { id: "t", kind: "text", cx: 0, cy: 0, text: "DESTINY", size: 7 },
    { id: "h", kind: "polygon", cx: 0, cy: 10, d: 6, sides: 6 },
  ]},
  { id: "e2", type: "extrude", sketch: "s2", distance: 1.5, direction: "reverse", op: "cut" },
  { id: "f1", type: "fillet", radius: 1, edges: [{ p: [0, -20, 0] }, { p: [0, 20, 0] }] },
  { id: "sh", type: "shell", thickness: 2, faces: [{ p: [0, 0, 0], n: [0, 0, -1] }] },
  { id: "s3", type: "sketch", plane: { type: "std", name: "XZ", offset: 0 }, shapes: [{ id: "r", kind: "rect", cx: 40, cy: 5, w: 6, h: 10 }]},
  { id: "rv", type: "revolve", sketch: "s3", axis: "y", angle: 360, op: "join" },
  { id: "p1", type: "primitive", shape: "cylinder", dia: 8, h: 20, position: [0, 30, 0], op: "join" },
  { id: "m1", type: "mirror", plane: "XZ" },
  { id: "bad", type: "fillet", radius: 50, target: "all" },
  { id: "s4", type: "sketch", plane: { type: "std", name: "YZ", offset: 0 }, shapes: [{ id: "sl", kind: "slot", cx: 0, cy: 7, len: 20, w: 5 }, { id: "pl", kind: "poly", points: [[20, 0], [30, 0], [25, 8]] }]},
  { id: "e4", type: "extrude", sketch: "s4", extent: "all", op: "cut" },
]});

console.log("geometry core");

let full;
await test("full document rebuilds; only expected features fail", () => {
  B.clearCache();
  full = B.rebuild(fullDoc());
  const failed = Object.entries(full.results).filter(([, r]) => !r.ok).map(([k]) => k).sort();
  // 'bad' is a deliberately impossible fillet. 'sh' fails genuinely: shelling 2 mm inward
  // through a 1 mm fillet collapses the offset surface (verified against the raw kernel).
  assert.deepEqual(failed, ["bad", "sh"]);
  assert.match(full.results.sh.error, /Shell failed/);
  assert.match(full.results.bad.error, /Fillet failed/);
});

await test("text sketch shapes produce outline lines (issue 1)", () => {
  const s2 = full.sketches.s2.shapes;
  assert.ok(s2.find((s) => s.id === "t").lines.length > 100, "text outline empty");
  assert.ok(s2.find((s) => s.id === "h").lines.length > 0);
  for (const sk of Object.values(full.sketches)) for (const sh of sk.shapes) assert.ok(sh.lines.length > 0, `no outline for ${sh.id}`);
});

await test("shell works on box, on bodies with through-holes, and after a pocket (issue 2)", () => {
  const box = { features: [{ id: "b", type: "primitive", shape: "box", w: 20, d: 20, h: 10 },
    { id: "sh", type: "shell", thickness: 2, faces: [{ p: [0, 0, 10], n: [0, 0, 1] }] }] };
  const r = B.rebuild(box, { cache: false });
  assert.equal(r.results.sh.ok, true, r.results.sh.error);
  assert.ok(Math.abs(vol(r.body) - (20 * 20 * 10 - 16 * 16 * 8)) < 1);
  // This combination used to fail because normalAt(centre) threw on full hole cylinders.
  const d = fullDoc();
  d.features = [d.features[0], d.features[1], { ...d.features[2], shapes: [d.features[2].shapes[1]] }, d.features[3], d.features[5]];
  const r2 = B.rebuild(d, { cache: false });
  assert.equal(r2.results.sh.ok, true, r2.results.sh.error);
});

await test("shell that the kernel silently skips is reported as a failure", () => {
  const feats = [
    { id: "b", type: "primitive", shape: "box", w: 60, d: 40, h: 20, position: [0, 0, 0] },
    { id: "f", type: "fillet", radius: 3, edges: [{ p: [0, -20, 20] }, { p: [0, 20, 20] }] },
    { id: "s", type: "shell", thickness: 2, faces: [{ p: [0, 0, 20], n: [0, 0, 1] }] }];
  const r = B.rebuild({ features: feats }, { cache: false });
  assert.equal(r.results.s.ok, false);
  assert.match(r.results.s.error, /Shell failed/);
  feats[2].faces = [{ p: [0, 0, 0], n: [0, 0, -1] }]; // opening the bottom works
  const r2 = B.rebuild({ features: feats }, { cache: false });
  assert.equal(r2.results.s.ok, true, r2.results.s.error);
  assert.ok(vol(r2.body) < 20000);
});

await test("mesh has fully mapped faces/edges and sane bounds", () => {
  const m = B.meshBody(full.body);
  assert.ok(m.triangles.length > 0);
  assert.equal(m.faceGroups.filter((g) => g.face < 0).length, 0);
  assert.equal(m.edgeGroups.filter((g) => g.edge < 0).length, 0);
  assert.ok(m.faceInfo.every((f) => f.n === null || Math.abs(Math.hypot(...f.n) - 1) < 1e-6), "normals not unit length");
  assert.ok(Math.abs(m.bounds[1][2] - 20) < 1e-3);
  assert.ok(m.volume > 1000);
});

await test("exports STL / 3MF / STEP", async () => {
  fs.mkdirSync("test/out", { recursive: true });
  const stl = Buffer.from(B.exportSTL(full.body));
  assert.equal(stl.length, 84 + stl.readUInt32LE(80) * 50);
  fs.writeFileSync("test/out/part.stl", stl);
  const mf = Buffer.from(B.export3MF(full.body));
  assert.equal(mf.readUInt32LE(0), 0x04034b50);
  fs.writeFileSync("test/out/part.3mf", mf);
  const step = Buffer.from(await B.exportSTEP(full.body));
  assert.match(step.subarray(0, 20).toString(), /ISO-10303-21/);
  fs.writeFileSync("test/out/part.step", step);
});

await test("face sketch follows a parametric change", () => {
  const d = fullDoc(); d.features[1].distance = 25;
  const r = B.rebuild(d);
  assert.equal(r.sketches.s2.frame.o[2], 25);
  assert.equal(r.results.e2.ok, true);
});

await test("rollback stops the history", () => {
  const d = fullDoc(); d.rollback = 2;
  const r = B.rebuild(d);
  assert.deepEqual(r.body.boundingBox.bounds, [[-30, -20, 0], [30, 20, 15]]);
  assert.equal(r.results.f1.rolledBack, true);
});

await test("cache: editing a late feature reuses earlier ones and matches a clean rebuild (issue 3)", () => {
  B.clearCache();
  const d = fullDoc();
  const t0 = Date.now(); B.rebuild(d); const cold = Date.now() - t0;
  d.features[11].shapes[0].w = 4; // edit the last sketch
  const t1 = Date.now(); const warm = B.rebuild(d); const hot = Date.now() - t1;
  assert.ok(warm.reused >= 11, `reused only ${warm.reused}`);
  const clean = B.rebuild(d, { cache: false });
  assert.deepEqual(warm.results, clean.results);
  assert.ok(Math.abs(vol(warm.body) - vol(clean.body)) < 1e-6);
  console.log(`      cold ${cold} ms → after late edit ${hot} ms`);
  assert.ok(hot < cold / 3, "cache did not speed up rebuild");
});

await test("cache: cached bodies survive move (transform ops must not consume them)", () => {
  B.clearCache();
  const d = { features: [{ id: "b", type: "primitive", shape: "box", w: 10, d: 10, h: 10 },
    { id: "mv", type: "move", dx: 5, rz: 30 }] };
  const a = B.rebuild(d);
  d.features[1].dx = 7;
  const b = B.rebuild(d); // reuses the box, then moves it again
  assert.equal(b.results.mv.ok, true);
  assert.ok(Math.abs(vol(b.body) - 1000) < 1e-3);
  assert.ok(Math.abs(vol(a.body) - 1000) < 1e-3, "earlier body was deleted");
});

await test("cache: inserting a feature in the middle invalidates the tail", () => {
  B.clearCache();
  const d = { features: [{ id: "b", type: "primitive", shape: "box", w: 10, d: 10, h: 10 },
    { id: "c", type: "primitive", shape: "cylinder", dia: 4, h: 20, op: "cut" }] };
  B.rebuild(d);
  d.features.splice(1, 0, { id: "m", type: "move", dz: 100 });
  const r = B.rebuild(d);
  assert.equal(r.reused, 1);
  assert.ok(Math.abs(vol(r.body) - 1000) < 1e-3, "cut should miss the moved box");
});

await test("kernel errors become friendly messages (issue 4)", () => {
  const r = B.rebuild({ features: [{ id: "b", type: "primitive", shape: "box", w: 10, d: 10, h: 10 }, { id: "f", type: "fillet", radius: 20, target: "all" }] }, { cache: false });
  assert.equal(r.results.f.ok, false);
  assert.doesNotMatch(r.results.f.error, /WebAssembly|\[object/);
});

// ---------------------------------------------------------------- v0.2
import { evaluate, resolveParams } from "../src/core/expr.js";

await test("expressions: maths, units, functions, parameters", () => {
  assert.equal(evaluate("2+3*4"), 14);
  assert.equal(evaluate("(2+3)*4"), 20);
  assert.equal(evaluate("-2^2"), -4);
  assert.equal(evaluate("1in"), 25.4);
  assert.equal(evaluate("2 cm + 5mm"), 25);
  assert.ok(Math.abs(evaluate("sin(30)") - 0.5) < 1e-12);
  assert.equal(evaluate("max(3, w/2)", { w: 10 }), 5);
  assert.throws(() => evaluate("foo + 1"), /Unknown parameter "foo"/);
  assert.throws(() => evaluate("2 +"), /Incomplete/);
  const { scope, errors } = resolveParams([{ name: "w", expr: "60" }, { name: "wall", expr: "w/30" }, { name: "bad", expr: "nope*2" }, { name: "sin", expr: "1" }]);
  assert.deepEqual(scope, { w: 60, wall: 2 });
  assert.match(errors.bad, /Unknown parameter/);
  assert.match(errors.sin, /reserved/);
});

await test("parameters drive features; changing one rebuilds; bad names flag the feature", () => {
  B.clearCache();
  const d = { params: [{ name: "w", expr: "40" }, { name: "h", expr: "w/4" }], features: [
    { id: "k", type: "sketch", plane: { type: "std", name: "XY", offset: 0 }, shapes: [{ id: "r", kind: "rect", cx: 0, cy: 0, w: "w", h: "w/2" }] },
    { id: "e", type: "extrude", sketch: "k", distance: "h" }] };
  let r = B.rebuild(d);
  assert.ok(Math.abs(vol(r.body) - 40 * 20 * 10) < 1e-6);
  d.params[0].expr = "60";
  r = B.rebuild(d);
  assert.equal(r.reused, 0, "parameter change must invalidate the cache");
  assert.ok(Math.abs(vol(r.body) - 60 * 30 * 15) < 1e-6);
  d.features[1].distance = "depth*2";
  r = B.rebuild(d);
  assert.equal(r.results.e.ok, false);
  assert.match(r.results.e.error, /Unknown parameter "depth"/);
});

await test("loft between a square and an offset circle", () => {
  const r = B.rebuild({ features: [
    { id: "a", type: "sketch", plane: { type: "std", name: "XY", offset: 0 }, shapes: [{ id: "s", kind: "rect", cx: 0, cy: 0, w: 20, h: 20 }] },
    { id: "b", type: "sketch", plane: { type: "std", name: "XY", offset: 30 }, shapes: [{ id: "c", kind: "circle", cx: 0, cy: 0, d: 10 }] },
    { id: "l", type: "loft", sketches: ["a", "b"], op: "join" }] }, { cache: false });
  assert.equal(r.results.l.ok, true, r.results.l.error);
  const v = vol(r.body);
  assert.ok(v > Math.PI * 25 * 30 && v < 400 * 30, `loft volume ${v}`);
  assert.ok(Math.abs(r.body.boundingBox.bounds[1][2] - 30) < 1e-6);
});

await test("body pattern (linear, circular) and scale", () => {
  const base = { id: "b", type: "primitive", shape: "box", w: 10, d: 10, h: 10, position: [20, 0, 0] };
  let r = B.rebuild({ features: [base, { id: "p", type: "pattern", kind: "linear", axis: "x", count: 3, spacing: 15 }] }, { cache: false });
  assert.equal(r.results.p.ok, true, r.results.p.error);
  assert.ok(Math.abs(vol(r.body) - 3000) < 1e-6);
  r = B.rebuild({ features: [base, { id: "p", type: "pattern", kind: "circular", axis: "z", count: 4, angle: 360 }] }, { cache: false });
  assert.ok(Math.abs(vol(r.body) - 4000) < 1e-6);
  r = B.rebuild({ features: [base, { id: "m", type: "move", scale: 200 }] }, { cache: false });
  assert.ok(Math.abs(vol(r.body) - 8000) < 1e-6);
});

await test("import STEP and STL (round trip through our own exports)", async () => {
  const src = B.rebuild({ features: [{ id: "b", type: "primitive", shape: "cylinder", dia: 10, h: 10 }] }, { cache: false }).body;
  const step = new Uint8Array(await B.exportSTEP(src));
  const stl = new Uint8Array(B.exportSTL(src));
  const doc = { blobs: { s1: { format: "step", name: "a.step", data: Buffer.from(step).toString("base64") }, s2: { format: "stl", name: "b.stl", data: Buffer.from(stl).toString("base64") } },
    features: [{ id: "i1", type: "import", blob: "s1" }, { id: "mv", type: "move", dx: 30 }, { id: "i2", type: "import", blob: "s2" }] };
  await B.prepare(doc);
  const r = B.rebuild(doc, { cache: false });
  assert.equal(r.results.i1.ok, true, r.results.i1.error);
  assert.equal(r.results.i2.ok, true, r.results.i2.error);
  const v = vol(r.body), cyl = Math.PI * 25 * 10;
  assert.ok(Math.abs(v - 2 * cyl) / (2 * cyl) < 0.02, `volume ${v}`);
});

await test("import 3MF: own export, and a deflated slicer-style file (components in another file, transforms, inches)", async () => {
  const src = B.rebuild({ features: [{ id: "b", type: "primitive", shape: "box", w: 20, d: 10, h: 5 }] }, { cache: false }).body;
  const own = new Uint8Array(B.export3MF(src));
  // deflated zip with the mesh in 3D/Objects/cube.model (inches), referenced via p:path components
  const cube = (s) => { const v = [], t = []; for (let i = 0; i < 8; i++) v.push(`<vertex x="${i & 1 ? s : 0}" y="${i & 2 ? s : 0}" z="${i & 4 ? s : 0}"/>`);
    for (const [a, b, c] of [[0,2,1],[1,2,3],[4,5,6],[5,7,6],[0,1,4],[1,5,4],[2,6,3],[3,6,7],[0,4,2],[2,4,6],[1,3,5],[3,7,5]]) t.push(`<triangle v1="${a}" v2="${b}" v3="${c}"/>`);
    return `<mesh><vertices>${v.join("")}</vertices><triangles>${t.join("")}</triangles></mesh>`; };
  const objModel = `<?xml version="1.0"?><model unit="inch" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model">${cube(1)}</object></resources><build/></model>`;
  const rootModel = `<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"><resources>
    <object id="5" type="model" name="Pair"><components><component p:path="/3D/Objects/cube.model" objectid="1"/><component p:path="/3D/Objects/cube.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 50 0 0"/></components></object></resources>
    <build><item objectid="5" transform="1 0 0 0 1 0 0 0 1 100 0 0"/></build></model>`;
  const files = [["[Content_Types].xml", "<Types/>"], ["_rels/.rels", '<Relationships><Relationship Target="/3D/3dmodel.model" Id="r0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'], ["3D/3dmodel.model", rootModel], ["3D/Objects/cube.model", objModel]];
  const parts = [], cen = []; let off = 0;
  for (const [name, txt] of files) {
    const nm = Buffer.from(name), raw = Buffer.from(txt), comp = zlib.deflateRawSync(raw), crc = zlib.crc32 ? zlib.crc32(raw) : 0;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, nm, comp); cen.push(c, nm); off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(cen), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  const slicer = new Uint8Array(Buffer.concat([...parts, cd, e]));
  const p3 = await parse3MF(slicer);
  assert.equal(p3.parts.length, 2);
  const xs = p3.parts.map((q) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < q.tris.length; i += 3) { lo = Math.min(lo, q.tris[i]); hi = Math.max(hi, q.tris[i]); } return [+lo.toFixed(3), +hi.toFixed(3)]; });
  assert.deepEqual(xs, [[100, 125.4], [150, 175.4]]);
  const doc = { blobs: { a: { format: "3mf", name: "a.3mf", data: Buffer.from(own).toString("base64") }, b: { format: "3mf", name: "b.3mf", data: Buffer.from(slicer).toString("base64") } },
    features: [{ id: "i1", type: "import", blob: "a" }, { id: "i2", type: "import", blob: "b" }] };
  await B.prepare(doc);
  const r = B.rebuild(doc, { cache: false });
  assert.equal(r.results.i1.ok, true, r.results.i1.error);
  assert.equal(r.results.i2.ok, true, r.results.i2.error);
  const v = vol(r.body), want = 20 * 10 * 5 + 2 * 25.4 ** 3;
  assert.ok(Math.abs(v - want) / want < 0.01, `volume ${v} vs ${want}`);
});

await test("mesh carries measurement info (edge length/radius, face area)", () => {
  const r = B.rebuild({ features: [{ id: "b", type: "primitive", shape: "cylinder", dia: 10, h: 20 }] }, { cache: false });
  const m = B.meshBody(r.body);
  const circ = m.edgeInfo.find((e) => e.type === "CIRCLE");
  assert.ok(circ && Math.abs(circ.r - 5) < 1e-3, JSON.stringify(circ));
  assert.ok(Math.abs(circ.len - Math.PI * 10) < 1e-3);
  const top = m.faceInfo.find((f) => f.planar && f.n && f.n[2] > 0.9);
  assert.ok(Math.abs(top.area - Math.PI * 25) < 1e-3);
});

await test("hole feature: clearance, counterbore, countersink, insert, through", () => {
  const base = [{ id: "b", type: "primitive", shape: "box", w: 40, d: 40, h: 10, position: [0, 0, 0] }];
  const top = { n: [0, 0, 1] };
  const v0 = vol(B.rebuild({ features: base }, { cache: false }).body);
  const run = (h) => B.rebuild({ features: [...base, { id: "h", type: "hole", size: "M3", points: [{ ...top, p: [0, 0, 10] }, { ...top, p: [10, 10, 10] }], ...h }] }, { cache: false });
  const simple = run({ kind: "simple", depth: 6 });
  assert.ok(simple.results.h.ok, JSON.stringify(simple.results.h));
  const exp = 2 * Math.PI * 1.7 * 1.7 * 6;
  assert.ok(Math.abs(v0 - vol(simple.body) - exp) / exp < 0.03, `simple ${v0 - vol(simple.body)} vs ${exp}`);
  const through = run({ kind: "simple", through: true });
  const expT = 2 * Math.PI * 1.7 * 1.7 * 10;
  assert.ok(Math.abs(v0 - vol(through.body) - expT) / expT < 0.03, "through");
  for (const kind of ["counterbore", "countersink", "insert", "tap"]) {
    const r = run({ kind, depth: 6 });
    assert.ok(r.results.h.ok, kind + " " + JSON.stringify(r.results.h));
  }
  assert.ok(vol(run({ kind: "counterbore", depth: 6 }).body) < vol(simple.body), "counterbore removes more");
});

await test("lay flat on a face, centred on the bed; split by plane", () => {
  const base = [{ id: "b", type: "primitive", shape: "box", w: 10, d: 20, h: 30, position: [50, 50, 5] }];
  const r = B.rebuild({ features: [...base, { id: "p", type: "place", face: { p: [55, 50, 20], n: [1, 0, 0] }, center: true }] }, { cache: false });
  assert.ok(r.results.p.ok, JSON.stringify(r.results.p));
  const bb = r.body.boundingBox.bounds;
  assert.ok(Math.abs(bb[0][2]) < 1e-6 && Math.abs(bb[1][2] - 10) < 1e-6, "lies on the +X face: height is the old X width " + JSON.stringify(bb));
  assert.ok(Math.abs(bb[0][0] + bb[1][0]) < 1e-6 && Math.abs(bb[0][1] + bb[1][1]) < 1e-6, "centred");
  const s = B.rebuild({ features: [...base, { id: "s", type: "split", axis: "z", offset: 20, keep: "below" }] }, { cache: false });
  assert.ok(Math.abs(vol(s.body) - 10 * 20 * 15) < 1e-3, "below half");
  const both = B.rebuild({ features: [...base, { id: "s", type: "split", axis: "z", offset: 20, keep: "both", gap: 5 }] }, { cache: false });
  assert.ok(Math.abs(vol(both.body) - 6000) < 1e-3 && Math.abs(both.body.boundingBox.bounds[1][2] - 20) < 1e-6 && Math.abs(both.body.boundingBox.bounds[1][0] - 70) < 1e-6, "both, side by side on the bed " + JSON.stringify(both.body.boundingBox.bounds));
  const miss = B.rebuild({ features: [...base, { id: "s", type: "split", axis: "z", offset: 99 }] }, { cache: false });
  assert.equal(miss.results.s.ok, false);
});

await test("built-in example designs build without errors", async () => {
  const { EXAMPLES } = await import("../src/ui/examples.js");
  for (const ex of EXAMPLES) {
    await B.prepare(ex.doc);
    const r = B.rebuild(ex.doc, { cache: false });
    const bad = Object.entries(r.results).filter(([, x]) => !x.ok || x.warning);
    assert.equal(bad.length, 0, `${ex.id}: ${JSON.stringify(bad)}`);
    assert.deepEqual(r.paramErrors, {}, ex.id);
    assert.ok(r.body && vol(r.body) > 1000, ex.id);
  }
});

const sk = (id, shapes, plane = { type: "std", name: "XY", offset: 0 }, constraints) => ({ id, type: "sketch", plane, shapes, constraints });
const okAll = (r, label) => { const bad = Object.entries(r.results).filter(([, x]) => !x.ok || x.warning); assert.equal(bad.length, 0, label + " " + JSON.stringify(bad)); };

await test("sketch arcs, corner fillets and open paths", () => {
  const rect = { id: "a", kind: "poly", points: [[0, 0], [40, 0], [40, 20], [0, 20]] };
  const plain = B.rebuild({ features: [sk("s", [rect]), { id: "e", type: "extrude", sketch: "s", distance: 5 }] }, { cache: false });
  assert.ok(Math.abs(vol(plain.body) - 4000) < 1e-6);
  // a semicircular bulge (bulge 1 = 180°) on the right side adds π·10²/2 · 5
  const arc = B.rebuild({ features: [sk("s", [{ ...rect, bulges: { 1: 1 } }]), { id: "e", type: "extrude", sketch: "s", distance: 5 }] }, { cache: false });
  okAll(arc, "arc");
  assert.ok(Math.abs(vol(arc.body) - (4000 + Math.PI * 50 * 5)) < 0.01, "arc volume " + vol(arc.body));
  // four r=3 corners remove (4 − π)·9 · 5, including the closing corner at point 0
  const fil = B.rebuild({ features: [sk("s", [{ ...rect, radii: { 0: 3, 1: 3, 2: 3, 3: 3 } }]), { id: "e", type: "extrude", sketch: "s", distance: 5 }] }, { cache: false });
  okAll(fil, "fillets");
  assert.ok(Math.abs(vol(fil.body) - (4000 - (4 - Math.PI) * 9 * 5)) < 0.01, "fillet volume " + vol(fil.body));
  // open paths never become regions, but are displayed
  const open = B.rebuild({ features: [sk("s", [rect, { id: "p", kind: "poly", open: true, points: [[0, 0], [50, 50]] }]), { id: "e", type: "extrude", sketch: "s", distance: 5 }] }, { cache: false });
  okAll(open, "open");
  assert.ok(Math.abs(vol(open.body) - 4000) < 1e-6);
  assert.ok(open.sketches.s.shapes.find((x) => x.id === "p").lines.length >= 6);
});

await test("sweep: solid and hollow profiles along a path with an arc and a corner", () => {
  const prof = (hollow) => sk("p", [{ id: "c", kind: "circle", cx: 0, cy: 0, d: 6 }, ...(hollow ? [{ id: "i", kind: "circle", cx: 0, cy: 0, d: 3, op: "cut" }] : [])]);
  const path = sk("q", [{ id: "l", kind: "poly", open: true, points: [[0, 0], [30, 0], [30, 30], [60, 40]], bulges: { 1: 0.4 } }], { type: "std", name: "XZ", offset: 0 });
  const solid = B.rebuild({ features: [prof(false), path, { id: "sw", type: "sweep", profile: "p", path: "q" }] }, { cache: false });
  okAll(solid, "solid");
  const hollow = B.rebuild({ features: [prof(true), path, { id: "sw", type: "sweep", profile: "p", path: "q" }] }, { cache: false });
  okAll(hollow, "hollow");
  const v1 = vol(solid.body), v2 = vol(hollow.body);
  assert.ok(Math.abs(v2 / v1 - 0.75) < 0.01, `hollow is 3/4 of solid: ${v1} ${v2}`);
  // a sketch that only holds a path is valid on its own (no profile error)
  assert.equal(solid.results.q.ok, true);
});

await test("modelled threads: external M8, internal in a tapped hole, explicit pitch", () => {
  const ext = B.rebuild({ features: [{ id: "c", type: "primitive", shape: "cylinder", dia: 8, h: 12, position: [0, 0, 0] }, { id: "t", type: "thread", face: { p: [4, 0, 6] } }] }, { cache: false });
  okAll(ext, "ext");
  const v = vol(ext.body), v0 = Math.PI * 16 * 12;
  assert.ok(v < v0 * 0.9 && v > v0 * 0.7, "external groove removes 10–30 % " + v);
  assert.equal(B.solidsOf(ext.body).length, 1);
  const hole = (d) => [{ id: "b", type: "primitive", shape: "box", w: 20, d: 20, h: 10 }, { id: "h", type: "hole", kind: "simple", size: "custom", dia: d, through: true, points: [{ p: [0, 0, 10], n: [0, 0, 1] }] }];
  const base = B.rebuild({ features: hole(5) }, { cache: false });
  const int = B.rebuild({ features: [...hole(5), { id: "t", type: "thread", face: { p: [2.5, 0, 5] } }] }, { cache: false });
  okAll(int, "int");
  assert.ok(vol(int.body) < vol(base.body) - 20, "internal thread cuts into the wall");
  const fine = B.rebuild({ features: [{ id: "c", type: "primitive", shape: "cylinder", dia: 8, h: 12 }, { id: "t", type: "thread", face: { p: [4, 0, 6] }, pitch: 0.75, length: 6 }] }, { cache: false });
  okAll(fine, "fine");
  assert.ok(vol(fine.body) > v, "shorter, finer thread removes less");
  const miss = B.rebuild({ features: [{ id: "b", type: "primitive", shape: "box" }, { id: "t", type: "thread", face: { p: [0, 0, 20] } }] }, { cache: false });
  assert.equal(miss.results.t.ok, false);
});

await test("threads run out through open ends, fill an oversized hole to the chosen size, stop at a blind floor", () => {
  const slabMat = (b, z0, z1) => R.measureVolume(b.intersect(R.makeBox([-30, -30, z0], [30, 30, z1])));
  const block = (d, through, depth) => [{ id: "b", type: "primitive", shape: "box", w: 40, d: 20, h: 12 }, { id: "h", type: "hole", kind: "simple", size: "custom", dia: d, through, depth, points: [{ p: [0, 0, 12], n: [0, 0, 1] }] }];
  // M4 picked on a Ø10 hole: hole filled to the Ø3.3 tap drill, thread right through both faces
  const big = B.rebuild({ features: [...block(10, true), { id: "t", type: "thread", size: "M4", full: true, clearance: 0.15, face: { p: [5, 0, 6] } }] }, { cache: false });
  okAll(big, "big");
  assert.deepEqual(big.results.t.info.resized, { from: 10, to: 3.3 });
  assert.equal(big.results.t.info.runout, 2);
  const P = 0.7, mid = slabMat(big.body, 5, 5 + P), top = slabMat(big.body, 12 - P, 12), bot = slabMat(big.body, 0, P);
  const plain = 40 * 20 * P - Math.PI * 1.65 ** 2 * P;
  assert.ok(mid < plain - 0.5, "thread cut in the middle " + mid);
  assert.ok(Math.abs(top - mid) < 0.01 && Math.abs(bot - mid) < 0.01, `same thread at the mouths as in the middle ${top} ${mid} ${bot}`);
  // blind hole: runs out at the top only, nothing cut below the floor
  const blind = B.rebuild({ features: [...block(3.3, false, 8), { id: "t", type: "thread", size: "M4", full: true, face: { p: [1.65, 0, 8] } }] }, { cache: false });
  okAll(blind, "blind");
  assert.equal(blind.results.t.info.runout, 1);
  assert.ok(Math.abs(slabMat(blind.body, 0, 3.9) - 40 * 20 * 3.9) < 1e-3, "floor untouched");
  assert.ok(Math.abs(slabMat(blind.body, 12 - P, 12) - slabMat(blind.body, 8, 8 + P)) < 0.01, "thread reaches the mouth");
  // bare shaft, external, both ends free
  const shaft = B.rebuild({ features: [{ id: "c", type: "primitive", shape: "cylinder", dia: 8, h: 12 }, { id: "t", type: "thread", face: { p: [4, 0, 6] } }] }, { cache: false });
  okAll(shaft, "shaft");
  assert.equal(shaft.results.t.info.runout, 2);
  assert.ok(Math.abs(slabMat(shaft.body, 12 - 1.25, 12) - slabMat(shaft.body, 5, 6.25)) < 0.01, "external thread reaches the end");
});

await test("multiple bodies: new body, move one body, per-body mesh and export, split → two parts", () => {
  const r = B.rebuild({ features: [
    { id: "a", type: "primitive", shape: "box", w: 10, d: 10, h: 10 },
    { id: "b", type: "primitive", shape: "cylinder", dia: 10, h: 10, position: [30, 0, 0], op: "new" },
    { id: "m", type: "move", body: 1, dx: 5 },
  ] }, { cache: false });
  okAll(r, "multi");
  const parts = B.solidsOf(r.body);
  assert.equal(parts.length, 2);
  assert.ok(Math.abs(parts[1].boundingBox.bounds[0][0] - 30) < 1e-6, "only body 2 moved");
  assert.ok(Math.abs(parts[0].boundingBox.bounds[0][0] + 5) < 1e-6);
  const m = B.meshBody(r.body);
  assert.equal(m.bodies.length, 2);
  assert.ok(Math.abs(m.bodies[0].volume - 1000) < 1e-6);
  assert.ok(m.faceBody.includes(1) && m.faceBody.includes(0));
  const xml = new TextDecoder().decode(B.export3MF(r.body, { names: ["Box", "Peg"] }));
  assert.ok(xml.includes('name="Box"') && xml.includes('name="Peg"') && (xml.match(/<item /g) || []).length === 2, "two 3MF objects");
  const one = new DataView(B.exportSTL(r.body, { body: 0 }));
  assert.equal(one.getUint32(80, true), 12, "body 1 alone is a 12-triangle box");
  const join = B.rebuild({ features: [...r.body ? [] : [], { id: "a", type: "primitive", shape: "box", w: 10, d: 10, h: 10 }, { id: "b", type: "primitive", shape: "box", w: 10, d: 10, h: 10, position: [30, 0, 0], op: "new" }, { id: "c", type: "primitive", shape: "box", w: 40, d: 4, h: 2, position: [15, 0, 0] }] }, { cache: false });
  assert.equal(B.solidsOf(join.body).length, 1, "a joining feature that bridges two bodies merges them");
  const split = B.rebuild({ features: [{ id: "a", type: "primitive", shape: "box", w: 20, d: 20, h: 40 }, { id: "s", type: "split", axis: "z", offset: 20, keep: "both" }] }, { cache: false });
  assert.equal(B.solidsOf(split.body).length, 2, "split keeps the halves as separate parts");
});

await test("constraint solver: rectangle, dimensions, conflicts, expressions, dragging", () => {
  const shapes = [{ id: "p", kind: "poly", points: [[0, 0], [10, 1], [11, 8], [-1, 7]] }];
  const e = (i) => ({ s: "p", e: i }), pt = (i) => ({ s: "p", p: i });
  const cons = [
    { type: "horizontal", e: e(0) }, { type: "vertical", e: e(1) }, { type: "horizontal", e: e(2) }, { type: "vertical", e: e(3) },
    { type: "length", e: e(0), value: 20 }, { type: "fix", a: pt(0), x: 0, y: 0 },
  ];
  let r = solveSketch(shapes, cons);
  assert.ok(r.ok && r.dof === 1, JSON.stringify(r));
  const P = shapes[0].points;
  assert.deepEqual(P[0], [0, 0]); assert.ok(Math.abs(P[1][0] - 20) < 1e-6 && Math.abs(P[1][1]) < 1e-6);
  assert.ok(Math.abs(P[2][1] - P[3][1]) < 1e-6 && Math.abs(P[3][0]) < 1e-6);
  // fully constrained with a parameter-driven height
  const num = (v, d) => (v === "H" ? 12 : typeof v === "number" ? v : d);
  r = solveSketch(shapes, [...cons, { type: "length", e: e(1), value: "H" }], num);
  assert.ok(r.ok && r.dof === 0 && Math.abs(P[2][1] - 12) < 1e-6, JSON.stringify([r, P]));
  // conflicting constraints are reported and the sketch is left as it was
  const before = JSON.stringify(P);
  r = solveSketch(shapes, [...cons, { type: "length", e: e(1), value: 12 }, { type: "distance", a: pt(0), b: pt(2), value: 5 }]);
  assert.ok(r.conflicting && !r.ok); assert.equal(JSON.stringify(P), before);
  // references to deleted geometry are flagged, not fatal
  r = solveSketch(shapes, [{ type: "length", e: { s: "gone", e: 0 }, value: 3 }]);
  assert.deepEqual(r.bad, [0]);
  // perpendicular / parallel / equal / coincident / circles
  const s2 = [{ id: "a", kind: "poly", open: true, points: [[0, 0], [10, 2]] }, { id: "b", kind: "poly", open: true, points: [[1, 1], [3, 9]] }, { id: "c", kind: "circle", cx: 5, cy: 5, d: 4 }, { id: "d", kind: "circle", cx: 20, cy: 5, d: 9 }];
  r = solveSketch(s2, [{ type: "perpendicular", e1: { s: "a", e: 0 }, e2: { s: "b", e: 0 } }, { type: "coincident", a: { s: "a", p: 1 }, b: { s: "b", p: 0 } }, { type: "equal", e1: { s: "a", e: 0 }, e2: { s: "b", e: 0 } }, { type: "equal", s1: { s: "c" }, s2: { s: "d" } }, { type: "coincident", a: { s: "c", p: "c" }, b: { s: "a", p: 0 } }]);
  assert.ok(r.ok, JSON.stringify(r));
  const [A0, A1] = s2[0].points, [B0, B1] = s2[1].points;
  const da = [A1[0] - A0[0], A1[1] - A0[1]], db = [B1[0] - B0[0], B1[1] - B0[1]];
  assert.ok(Math.abs(da[0] * db[0] + da[1] * db[1]) < 1e-5 && Math.abs(Math.hypot(...da) - Math.hypot(...db)) < 1e-5);
  assert.ok(Math.abs(s2[2].d - s2[3].d) < 1e-6 && Math.abs(s2[2].cx - A0[0]) < 1e-6);
  // dragging a vertex of the constrained rectangle keeps it rectangular
  const rect = [{ id: "p", kind: "poly", points: [[0, 0], [20, 0], [20, 10], [0, 10]] }];
  r = solveSketch(rect, cons.slice(0, 4), undefined, { drag: { s: "p", p: 2, to: [25, 15] } });
  const Q = rect[0].points;
  assert.ok(r.ok && Math.abs(Q[2][0] - 25) < 1e-3 && Math.abs(Q[2][1] - 15) < 1e-3 && Math.abs(Q[1][0] - Q[2][0]) < 1e-6 && Math.abs(Q[3][1] - Q[2][1]) < 1e-6, JSON.stringify(Q));
});

await test("sketch constraints are applied by the rebuild (parameter drives a dimension)", () => {
  const doc = { params: [{ name: "W", expr: "30" }], features: [
    sk("s", [{ id: "p", kind: "poly", points: [[0, 0], [10, 0], [10, 10], [0, 10]] }], undefined, [{ type: "length", e: { s: "p", e: 0 }, value: "W" }, { type: "horizontal", e: { s: "p", e: 0 } }, { type: "vertical", e: { s: "p", e: 1 } }, { type: "horizontal", e: { s: "p", e: 2 } }, { type: "vertical", e: { s: "p", e: 3 } }, { type: "fix", a: { s: "p", p: 0 }, x: 0, y: 0 }]),
    { id: "e", type: "extrude", sketch: "s", distance: 1 },
  ] };
  const r = B.rebuild(doc, { cache: false });
  okAll(r, "constrained");
  assert.ok(Math.abs(vol(r.body) - 300) < 1e-3, "30 × 10 × 1 " + vol(r.body));
  assert.equal(r.sketches.s.dof, 1);
  assert.deepEqual(doc.features[0].shapes[0].points[1], [10, 0], "the doc itself is not modified");
});

const num0 = (v, d = 0) => (typeof v === "number" ? v : d);
const ext = (shapes, extra = [], d = 1) => B.rebuild({ features: [...extra, sk("s", shapes), { id: "e", type: "extrude", sketch: "s", distance: d }] }, { cache: false });

await test("splines (closed profile, open path) and offsets", () => {
  const closed = ext([{ id: "sp", kind: "spline", points: [[0, 0], [20, 0], [20, 20], [0, 20]] }]);
  okAll(closed, "closed spline");
  const v = vol(closed.body);
  assert.ok(v > 300 && v < 650, "a rounded square-ish blob " + v);
  const pts = splinePoints([[0, 0], [20, 0], [20, 20]], false, 8);
  assert.deepEqual(pts[0], [0, 0]); assert.deepEqual(pts[pts.length - 1], [20, 20]);
  const open = ext([{ id: "r", kind: "rect", cx: 0, cy: 0, w: 10, h: 10 }, { id: "sp", kind: "spline", open: true, points: [[0, 0], [20, 5], [40, 0]] }]);
  okAll(open, "open spline is not a region");
  assert.ok(Math.abs(vol(open.body) - 100) < 1e-6);
  const off = ext([{ id: "c", kind: "circle", cx: 0, cy: 0, d: 10, construction: true }, { id: "o", kind: "offset", src: "c", dist: 2 }]);
  okAll(off, "offset");
  assert.ok(Math.abs(vol(off.body) - Math.PI * 49) < 0.05, "Ø10 offset by 2 → Ø14 " + vol(off.body));
  const inward = ext([{ id: "r", kind: "rect", cx: 0, cy: 0, w: 20, h: 20 }, { id: "o", kind: "offset", src: "r", dist: -3, op: "cut" }]);
  okAll(inward, "inward offset as a hole");
  assert.ok(Math.abs(vol(inward.body) - (400 - 196)) < 0.05, "frame " + vol(inward.body));
});

await test("open paths that join end to end form a region; trim and extend", () => {
  const L = (id, a, b) => ({ id, kind: "poly", open: true, points: [a, b] });
  const box = ext([L("a", [0, 0], [10, 0]), L("b", [10, 0], [10, 10]), L("c", [0, 10], [10, 10]), L("d", [0, 10], [0, 0])]);
  okAll(box, "four lines");
  assert.ok(Math.abs(vol(box.body) - 100) < 1e-6, "chained square " + vol(box.body));
  // keyhole: circle overlapping the top of a rectangle; trim the arc inside and the edge inside
  const rect = { id: "r", kind: "rect", cx: 0, cy: 0, w: 10, h: 20 };
  const circ = { id: "c", kind: "circle", cx: 0, cy: 10, d: 8 };
  const t1 = trimShape(circ, [0, 7], [rect], num0); // the part of the circle inside the rectangle
  assert.ok(!t1.error && t1.shapes.length === 1 && t1.shapes[0].open, JSON.stringify(t1));
  const t2 = trimShape(rect, [0, 10], [circ], num0); // the top edge between the crossings
  assert.ok(!t2.error && t2.shapes.length === 1, JSON.stringify(t2));
  const key = ext([...t1.shapes, ...t2.shapes]);
  okAll(key, "keyhole");
  const expect = 200 + Math.PI * 16 * (1 - Math.acos(0) / Math.PI) ; // rectangle + upper half disc
  assert.ok(Math.abs(vol(key.body) - expect) < 0.05, `keyhole ${vol(key.body)} vs ${expect}`);
  // trimming a lone circle with nothing crossing deletes it
  assert.deepEqual(trimShape({ id: "z", kind: "circle", cx: 50, cy: 50, d: 4 }, [52, 50], [rect], num0).shapes, []);
  // extend a path end to the rectangle edge
  const e = extendPath({ id: "p", kind: "poly", open: true, points: [[20, 0], [12, 0]] }, [12, 0], [rect], num0);
  assert.deepEqual(e.shape.points[1], [5, 0]);
});

await test("projected body edges follow the body and can form profiles", () => {
  const box = (w) => ({ id: "b", type: "primitive", shape: "box", w, d: 20, h: 10 });
  const md = B.meshBody(B.rebuild({ features: [box(20)] }, { cache: false }).body);
  const edgeRef = (pred) => { const e = md.edgeInfo.find(pred); return { p: e.m, t: e.type, adj: e.adj }; };
  // the four top edges of the box, projected onto a sketch on the top face
  const tops = ["n", "s", "e", "w"].map((k, i) => ({ id: "p" + i, kind: "proj", ref: edgeRef((e) => Math.abs(e.m[2] - 10) < 1e-6 && (k === "n" ? e.m[1] > 9 : k === "s" ? e.m[1] < -9 : k === "e" ? e.m[0] > 9 : e.m[0] < -9)) }));
  const doc = (w) => ({ features: [box(w), { id: "s", type: "sketch", plane: { type: "face", ref: { p: [0, 0, 10], n: [0, 0, 1] } }, shapes: tops }, { id: "x", type: "extrude", sketch: "s", distance: 5, op: "new" }] });
  const r = B.rebuild(doc(20), { cache: false });
  okAll(r, "projection");
  assert.equal(B.solidsOf(r.body).length, 2);
  assert.ok(Math.abs(vol(r.body) - (4000 + 2000)) < 1e-3, "box + projected square extruded " + vol(r.body));
  assert.ok(r.sketches.s.resolved.p0.fixed && r.sketches.s.resolved.p0.points.length === 2);
  const wider = B.rebuild(doc(30), { cache: false });
  okAll(wider, "projection after resize");
  assert.ok(Math.abs(vol(wider.body) - (6000 + 3000)) < 1e-3, "follows the wider box " + vol(wider.body));
  // a circular edge projects to a circle
  const cyl = B.rebuild({ features: [{ id: "c", type: "primitive", shape: "cylinder", dia: 12, h: 5 }, sk("s", [{ id: "q", kind: "proj", ref: (() => { const m = B.meshBody(B.rebuild({ features: [{ id: "c", type: "primitive", shape: "cylinder", dia: 12, h: 5 }] }, { cache: false }).body); const e = m.edgeInfo.find((x) => x.type === "CIRCLE" && Math.abs(x.m[2] - 5) < 1e-6); return { p: e.m, t: e.type, adj: e.adj }; })() }])] }, { cache: false });
  const q = cyl.sketches.s.resolved.q;
  assert.ok(q && q.kind === "circle" && Math.abs(q.d - 12) < 1e-4, JSON.stringify(q));
});

await test("fillet stays attached when earlier dimensions change (topological matching)", () => {
  const doc = (w, d, ref) => ({ features: [{ id: "b", type: "primitive", shape: "box", w, d, h: 10 }, { id: "f", type: "fillet", radius: 2, edges: [ref] }] });
  const md = B.meshBody(B.rebuild({ features: [doc(20, 20).features[0]] }, { cache: false }).body);
  const e = md.edgeInfo.find((x) => Math.abs(x.m[2] - 10) < 1e-6 && x.m[1] < -9); // top front edge
  const ref = { p: e.m, t: e.type, adj: e.adj };
  const big = B.rebuild(doc(40, 30, ref), { cache: false });
  okAll(big, "resized");
  const cut = 40 * 4 * (1 - Math.PI / 4); // fillet removes (r² − πr²/4) × length
  assert.ok(Math.abs(vol(big.body) - (12000 - cut)) < 0.05, "fillet along the new 40 mm edge " + vol(big.body));
  const old = B.rebuild(doc(40, 30, { p: e.m }), { cache: false });
  assert.equal(old.results.f.ok, false, "a position-only reference is lost, as before");
});

await test("tangent and concentric constraints", () => {
  const sh = [{ id: "l", kind: "poly", open: true, points: [[-10, 3], [10, 1]] }, { id: "c", kind: "circle", cx: 0, cy: 8, d: 6 }, { id: "k", kind: "circle", cx: 15, cy: 10, d: 4 }, { id: "m", kind: "circle", cx: 1, cy: 9, d: 2 }];
  const r = solveSketch(sh, [{ type: "horizontal", e: { s: "l", e: 0 } }, { type: "tangent", e1: { s: "l", e: 0 }, s2: { s: "c" } }, { type: "tangent", s1: { s: "c" }, s2: { s: "k" } }, { type: "concentric", s1: { s: "c" }, s2: { s: "m" } }]);
  assert.ok(r.ok, JSON.stringify(r));
  const [A] = sh[0].points, C = sh[1], K = sh[2], M = sh[3];
  assert.ok(Math.abs(Math.abs(C.cy - A[1]) - C.d / 2) < 1e-6, "line tangent to circle");
  assert.ok(Math.abs(Math.hypot(K.cx - C.cx, K.cy - C.cy) - (C.d + K.d) / 2) < 1e-6, "circles touch");
  assert.ok(Math.abs(M.cx - C.cx) < 1e-6 && Math.abs(M.cy - C.cy) < 1e-6, "concentric");
  // line → arc tangency bends the arc (its bulge is solved)
  const p = [{ id: "p", kind: "poly", open: true, points: [[0, 0], [10, 0], [20, 10]], bulges: { 1: 0.1 } }];
  const r2 = solveSketch(p, [{ type: "tangent", e1: { s: "p", e: 0 }, e2: { s: "p", e: 1 } }, { type: "fix", a: { s: "p", p: 0 }, x: 0, y: 0 }, { type: "fix", a: { s: "p", p: 1 }, x: 10, y: 0 }, { type: "fix", a: { s: "p", p: 2 }, x: 20, y: 10 }]);
  assert.ok(r2.ok && Math.abs(p[0].bulges[1] - Math.tan(Math.PI / 8)) < 1e-6, JSON.stringify([r2, p[0].bulges]));
});

await test("joints: rigid, revolute and slider between two bodies; interference", () => {
  const base = [
    { id: "a", type: "primitive", shape: "box", w: 40, d: 40, h: 10 },
    { id: "b", type: "primitive", shape: "box", w: 10, d: 20, h: 4, position: [60, 0, 0], op: "new" },
  ];
  // put the small block's bottom face on the big block's top face
  const j = (extra) => ({ id: "j", type: "joint", moving: { p: [60, 0, 0], n: [0, 0, -1], t: "PLANE" }, fixed: { p: [0, 0, 10], n: [0, 0, 1], t: "PLANE" }, kind: "rigid", ...extra });
  const rigid = B.rebuild({ features: [...base, j()] }, { cache: false });
  okAll(rigid, "rigid");
  const mv = B.solidsOf(rigid.body)[1].boundingBox.bounds;
  assert.ok(Math.abs(mv[0][2] - 10) < 1e-6 && Math.abs(mv[1][2] - 14) < 1e-6 && Math.abs(mv[0][0] + 5) < 1e-6, "sits centred on top " + JSON.stringify(mv));
  assert.equal(rigid.results.j.info.moving, 1);
  const rev = B.rebuild({ features: [...base, j({ kind: "revolute", value: 90 })] }, { cache: false });
  const rb = B.solidsOf(rev.body)[1].boundingBox.bounds;
  assert.ok(Math.abs(rb[1][0] - rb[0][0] - 20) < 1e-6 && Math.abs(rb[1][1] - rb[0][1] - 10) < 1e-6, "turned 90° " + JSON.stringify(rb));
  const sl = B.rebuild({ features: [...base, j({ kind: "slider", value: 7, offset: 1 })] }, { cache: false });
  assert.ok(Math.abs(B.solidsOf(sl.body)[1].boundingBox.bounds[0][2] - 18) < 1e-6, "slid 7 + offset 1");
  const same = B.rebuild({ features: [...base, j({ moving: { p: [0, 0, 10], n: [0, 0, 1], t: "PLANE" } })] }, { cache: false });
  assert.equal(same.results.j.ok, false);
  // interference: none when resting on top, a clash when pushed into the block
  assert.equal(B.interference(rigid.body).clashes.length, 0);
  const clash = B.rebuild({ features: [...base, j({ offset: -2 })] }, { cache: false });
  const ic = B.interference(clash.body);
  assert.ok(ic.clashes.length === 1 && Math.abs(ic.clashes[0].volume - 400) < 1e-3, JSON.stringify(ic));
});


await test("negative extrude goes below the sketch; join inside the body warns, cut removes exactly", () => {
  const sk = (id, plane) => ({ id, type: "sketch", plane, shapes: [{ id: id + "r", kind: "rect", cx: 0, cy: 0, w: 20, h: 10, op: "add" }] });
  const neg = B.rebuild({ features: [sk("s", { type: "std", name: "XY", offset: 0 }), { id: "e", type: "extrude", sketch: "s", distance: -10, direction: "normal", extent: "distance", op: "join" }], params: [] });
  const bb = B.meshBody(neg.body).bounds;
  assert.deepEqual(bb.map((p) => p.map((v) => Math.round(v * 1e6) / 1e6)), [[-10, -5, -10], [10, 5, 0]]);
  // a second sketch on the top face (z = 0 after the negative extrude is the top), extruded down into the body
  const face = { type: "face", ref: { p: [0, 0, 0], n: [0, 0, 1] } };
  const base = [sk("s", { type: "std", name: "XY", offset: 0 }), { id: "e", type: "extrude", sketch: "s", distance: -10, direction: "normal", extent: "distance", op: "join" },
    { id: "s2", type: "sketch", plane: face, shapes: [{ id: "c", kind: "circle", cx: 0, cy: 0, d: 4, op: "add" }] }];
  const j = B.rebuild({ features: [...base, { id: "e2", type: "extrude", sketch: "s2", distance: -6, direction: "normal", extent: "distance", op: "join" }], params: [] });
  assert.match(j.results.e2.warning || "", /Join added nothing/);
  const c = B.rebuild({ features: [...base, { id: "e2", type: "extrude", sketch: "s2", distance: -6, direction: "normal", extent: "distance", op: "cut" }], params: [] });
  assert.equal(c.results.e2.warning, undefined);
  assert.ok(Math.abs(R.measureVolume(c.body) - (2000 - Math.PI * 4 * 6)) < 1e-3, "cut volume is exact");
});

await test("push/pull a face: pull adds, push removes, pushing through a pocket, follows the face", async () => {
  const box = { id: "b", type: "primitive", shape: "box", w: 20, d: 10, h: 10, position: [0, 0, 0], op: "join" };
  const up = B.rebuild({ features: [box, { id: "p", type: "pushpull", face: { p: [0, 0, 10], n: [0, 0, 1], t: "PLANE" }, distance: 5 }], params: [] });
  assert.ok(up.results.p.ok, up.results.p.error);
  assert.ok(Math.abs(R.measureVolume(up.body) - 20 * 10 * 15) < 1e-6);
  assert.equal(up.body.faces.length, 6, "coplanar side faces are merged");
  const down = B.rebuild({ features: [box, { id: "p", type: "pushpull", face: { p: [10, 0, 5], n: [1, 0, 0], t: "PLANE" }, distance: -4 }], params: [] });
  assert.ok(Math.abs(R.measureVolume(down.body) - 16 * 10 * 10) < 1e-6);
  const bb = B.meshBody(down.body).bounds; assert.equal(Math.round(bb[1][0] * 1e6) / 1e6, 6);
  // pull, then push the pulled face back by a different amount (a second push/pull on the moved face)
  const two = B.rebuild({ features: [box, { id: "p", type: "pushpull", face: { p: [0, 0, 10], n: [0, 0, 1] }, distance: 5 }, { id: "q", type: "pushpull", face: { p: [0, 0, 15], n: [0, 0, 1] }, distance: -12 }], params: [] });
  assert.ok(two.results.q.ok, two.results.q.error);
  assert.ok(Math.abs(R.measureVolume(two.body) - 20 * 10 * 3) < 1e-6);
  // editing the box height moves the face; the push/pull still finds it
  const tall = B.rebuild({ features: [{ ...box, h: 30 }, { id: "p", type: "pushpull", face: { p: [0, 0, 10], n: [0, 0, 1], t: "PLANE" }, distance: 5 }], params: [] });
  assert.ok(Math.abs(R.measureVolume(tall.body) - 20 * 10 * 35) < 1e-6);
  const bad = B.rebuild({ features: [box, { id: "p", type: "pushpull", face: null, distance: 5 }], params: [] });
  assert.equal(bad.results.p.ok, false);
});

await test("push/pull a round shaft or hole changes its diameter; partial rounds are refused", async () => {
  const shaft = { id: "c", type: "primitive", shape: "cylinder", dia: 12, h: 20, position: [0, 0, 0], op: "join" };
  const up = B.rebuild({ features: [shaft, { id: "p", type: "pushpull", face: { p: [6, 0, 10], n: [1, 0, 0], t: "CYLINDRE" }, distance: 2 }], params: [] });
  assert.ok(up.results.p.ok, up.results.p.error);
  assert.ok(Math.abs(R.measureVolume(up.body) - Math.PI * 64 * 20) < 1e-3, "shaft Ø12 → Ø16");
  const thin = B.rebuild({ features: [shaft, { id: "p", type: "pushpull", face: { p: [6, 0, 10], n: [1, 0, 0], t: "CYLINDRE" }, distance: -1.5 }], params: [] });
  assert.ok(Math.abs(R.measureVolume(thin.body) - Math.PI * 4.5 * 4.5 * 20) < 1e-3, "shaft Ø12 → Ø9");
  const box = { id: "b", type: "primitive", shape: "box", w: 30, d: 30, h: 10, position: [0, 0, 0], op: "join" };
  const hole = { id: "h", type: "primitive", shape: "cylinder", dia: 6, h: 10, position: [0, 0, 0], op: "cut" };
  const v0 = 30 * 30 * 10 - Math.PI * 9 * 10;
  // a hole's face normal points into the hole: pushing (negative) removes material → bigger hole
  const big = B.rebuild({ features: [box, hole, { id: "p", type: "pushpull", face: { p: [3, 0, 5], n: [-1, 0, 0], t: "CYLINDRE" }, distance: -1 }], params: [] });
  assert.ok(big.results.p.ok, big.results.p.error);
  assert.ok(Math.abs(R.measureVolume(big.body) - (30 * 30 * 10 - Math.PI * 16 * 10)) < 1e-3, "hole Ø6 → Ø8");
  const small = B.rebuild({ features: [box, hole, { id: "p", type: "pushpull", face: { p: [3, 0, 5], n: [-1, 0, 0], t: "CYLINDRE" }, distance: 0.5 }], params: [] });
  assert.ok(Math.abs(R.measureVolume(small.body) - (30 * 30 * 10 - Math.PI * 6.25 * 10)) < 1e-3, "hole Ø6 → Ø5");
  assert.ok(v0 > 0);
  // a filleted edge is a partial round: refused with a hint
  const fil = B.rebuild({ features: [box, { id: "f", type: "fillet", target: "all", radius: 2 }, { id: "p", type: "pushpull", face: { p: [15 - 2 + 2 * Math.SQRT1_2, -15 + 2 - 2 * Math.SQRT1_2, 5], n: [Math.SQRT1_2, -Math.SQRT1_2, 0], t: "CYLINDRE" }, distance: 1 }], params: [] });
  assert.equal(fil.results.p.ok, false);
  assert.match(fil.results.p.error, /Fillet|round/);
});

await test("sketch regions: lines split areas; extrude or push/pull one area (free sketch and on a body face)", async () => {
  const XY = { type: "std", name: "XY", offset: 0 };
  const line = (id, a, b) => ({ id, kind: "poly", open: true, points: [a, b] });
  const rect = (id, cx, cy, w, h) => ({ id, kind: "rect", cx, cy, w, h });
  // 1. a line across a rectangle → two areas; extrude only the right one
  let r = B.rebuild({ features: [
    { id: "s", type: "sketch", plane: XY, shapes: [rect("a", 0, 0, 40, 20), line("l", [0, -10], [0, 10])] },
    { id: "e", type: "extrude", sketch: "s", regions: [[10, 0]], distance: 5, op: "join" } ] }, { cache: false });
  assert.equal(r.sketches.s.cells.length, 2);
  assert.ok(r.results.e.ok, r.results.e.error);
  assert.ok(Math.abs(vol(r.body) - 20 * 20 * 5) < 1e-6, "right half only: " + vol(r.body));
  // both halves picked = whole rectangle
  r = B.rebuild({ features: [
    { id: "s", type: "sketch", plane: XY, shapes: [rect("a", 0, 0, 40, 20), line("l", [0, -10], [0, 10])] },
    { id: "e", type: "extrude", sketch: "s", regions: [[10, 0], [-10, 0]], distance: 5, op: "join" } ] }, { cache: false });
  assert.ok(Math.abs(vol(r.body) - 40 * 20 * 5) < 1e-6, "both halves: " + vol(r.body));
  // 2. overlapping rectangle + circle → three areas; extrude only the overlap (lens)
  r = B.rebuild({ features: [
    { id: "s", type: "sketch", plane: XY, shapes: [rect("a", 0, 0, 40, 20), { id: "c", kind: "circle", cx: 20, cy: 0, d: 10 }] },
    { id: "e", type: "extrude", sketch: "s", regions: [[18, 0]], distance: 2, op: "join" } ] }, { cache: false });
  assert.equal(r.sketches.s.cells.length, 3);
  assert.ok(Math.abs(vol(r.body) - Math.PI * 25 / 2 * 2) < 1e-3, "half circle inside the rect: " + vol(r.body));
  // 3. a line drawn across the top of a box splits that face: push one half in, pull the other out
  const box = { id: "b", type: "primitive", shape: "box", w: 40, d: 30, h: 10, position: [0, 0, 0], op: "join" };
  const top = { type: "face", ref: { p: [0, 0, 10], n: [0, 0, 1] } };
  r = B.rebuild({ features: [box,
    { id: "s", type: "sketch", plane: top, shapes: [line("l", [0, -15], [0, 15])] },
    { id: "e1", type: "extrude", sketch: "s", regions: [[10, 0]], distance: -4, op: "auto" },
    { id: "e2", type: "extrude", sketch: "s", regions: [[-10, 0]], distance: 5, op: "auto" } ] }, { cache: false });
  assert.equal(r.sketches.s.cells.length, 2);
  assert.ok(r.results.e1.ok && r.results.e2.ok, JSON.stringify(r.results));
  assert.ok(Math.abs(vol(r.body) - (12000 - 20 * 30 * 4 + 20 * 30 * 5)) < 1e-6, "push/pull halves: " + vol(r.body));
  // 4. a rectangle drawn on the face → pocket just that, or pull the rest of the face
  r = B.rebuild({ features: [box,
    { id: "s", type: "sketch", plane: top, shapes: [rect("a", 0, 0, 10, 10)] },
    { id: "e", type: "extrude", sketch: "s", regions: [[0, 0]], distance: -3, op: "auto" } ] }, { cache: false });
  assert.equal(r.sketches.s.cells.length, 2);
  assert.ok(Math.abs(vol(r.body) - (12000 - 300)) < 1e-6, "pocket: " + vol(r.body));
  r = B.rebuild({ features: [box,
    { id: "s", type: "sketch", plane: top, shapes: [rect("a", 0, 0, 10, 10)] },
    { id: "e", type: "extrude", sketch: "s", regions: [[15, 10]], distance: 2, op: "auto" } ] }, { cache: false });
  assert.ok(Math.abs(vol(r.body) - (12000 + (1200 - 100) * 2)) < 1e-6, "frame around it pulled: " + vol(r.body));
  // 5. a line that only pokes into a rectangle splits nothing; a whole-sketch extrude still works
  r = B.rebuild({ features: [
    { id: "s", type: "sketch", plane: XY, shapes: [rect("a", 0, 0, 40, 20), line("l", [0, -10], [0, 2])] },
    { id: "e", type: "extrude", sketch: "s", regions: [[10, 0]], distance: 5, op: "join" } ] }, { cache: false });
  assert.ok(r.results.e.ok, r.results.e.error);
  assert.ok(Math.abs(vol(r.body) - 4000) < 1e-6, "dangling line: " + vol(r.body));
});

await test("mesh import: several bodies, hollows and small gaps (STL)", async () => {
  // binary STL from triangles
  const stl = (tris) => { const b = Buffer.alloc(84 + 50 * tris.length); b.writeUInt32LE(tris.length, 80); tris.forEach((t, i) => t.flat().forEach((v, k) => b.writeFloatLE(v, 84 + 50 * i + 12 + 4 * k))); return b; };
  // closed cube, outward winding (inward if flip)
  const cube = (o, s, flip = false, skipTop = false) => {
    const P = (x, y, z) => [o[0] + x * s, o[1] + y * s, o[2] + z * s];
    const q = [[P(0,0,0),P(0,1,0),P(1,1,0),P(1,0,0)], [P(0,0,1),P(1,0,1),P(1,1,1),P(0,1,1)], [P(0,0,0),P(1,0,0),P(1,0,1),P(0,0,1)], [P(0,1,0),P(0,1,1),P(1,1,1),P(1,1,0)], [P(0,0,0),P(0,0,1),P(0,1,1),P(0,1,0)], [P(1,0,0),P(1,1,0),P(1,1,1),P(1,0,1)]];
    const out = [];
    q.forEach(([a, b, c, d], i) => { if (skipTop && i === 1) return; const t = [[a, b, c], [a, c, d]]; out.push(...(flip ? t.map(([x, y, z]) => [x, z, y]) : t)); });
    return out;
  };
  const imp = async (tris) => { const doc = { features: [{ id: "i", type: "import", blob: "b" + Math.random(), op: "join" }], blobs: {} }; doc.blobs[doc.features[0].blob] = { format: "stl", name: "t.stl", data: stl(tris).toString("base64") }; await B.prepare(doc); return B.rebuild(doc, { cache: false }); };
  const n = (b) => (b.solids ? b.solids.length : 1);
  let r = await imp([...cube([0, 0, 0], 10), ...cube([20, 0, 0], 10)]);
  assert.ok(r.results.i.ok, r.results.i.error);
  assert.equal(n(r.body), 2, "two closed bodies in one STL → two parts"); assert.equal(r.results.i.info.parts, 2);
  assert.ok(Math.abs(vol(r.body) - 2000) < 1e-3);
  r = await imp([...cube([0, 0, 0], 10), ...cube([3, 3, 3], 4, true)]);
  assert.equal(n(r.body), 1, "a shell inside another is a hollow, not a part"); assert.equal(r.results.i.info.hollows, 1);
  assert.ok(Math.abs(vol(r.body) - (1000 - 64)) < 1e-3, "hollow volume taken out: " + vol(r.body));
  r = await imp(cube([0, 0, 0], 10, false, true));
  assert.ok(r.results.i.ok, "an open box (top missing) is patched: " + r.results.i.error); assert.equal(r.results.i.info.patched, 1);
  assert.ok(Math.abs(vol(r.body) - 1000) < 1e-3);
});

await test("new material joins every part it touches; touchingParts finds separate parts that share a face", async () => {
  const blk = [{ id: "s0", type: "sketch", plane: { type: "std", name: "XY", offset: 0 }, shapes: [{ id: "r", kind: "rect", cx: 0, cy: 0, w: 120, h: 60 }] },
    { id: "e0", type: "extrude", sketch: "s0", distance: 10, op: "join" },
    { id: "c", type: "primitive", shape: "cylinder", dia: 20, h: 30, position: [0, 0, 10], op: "new" }];
  const n = (b) => (b.solids ? b.solids.length : 1);
  const sk = (shapes) => ({ id: "s1", type: "sketch", plane: { type: "std", name: "XY", offset: 10 }, shapes });
  let r = B.rebuild({ features: blk }, { cache: false });
  assert.equal(n(r.body), 2, "an older file: the cylinder is its own part");
  assert.deepEqual(B.touchingParts(r.body), [[0, 1]]);
  r = B.rebuild({ features: [...blk, sk([{ id: "q", kind: "rect", cx: 15, cy: 0, w: 20, h: 20 }]), { id: "x", type: "extrude", sketch: "s1", regions: [[20, 0]], distance: 5, op: "auto" }] }, { cache: false });
  assert.equal(n(r.body), 1, "a shape pulled across block and cylinder makes one part");
  r = B.rebuild({ features: [...blk, sk([{ id: "q", kind: "rect", cx: 20, cy: 0, w: 20, h: 20 }]), { id: "x", type: "extrude", sketch: "s1", regions: [[25, 0]], distance: 5, op: "auto" }] }, { cache: false });
  assert.equal(n(r.body), 1, "a shape against the cylinder's side on the block joins both");
  r = B.rebuild({ features: [...blk.slice(0, 2), { ...blk[2], position: [0, 0, 12] }] }, { cache: false });
  assert.deepEqual(B.touchingParts(r.body), [], "2 mm apart: nothing to offer");
});

await test("a part moved onto another joins it (Move tool); not touching or without join it stays separate", async () => {
  const s0 = { id: "s0", type: "sketch", plane: { type: "std", name: "XY", offset: 0 }, shapes: [{ id: "r", kind: "rect", cx: 0, cy: 0, w: 120, h: 60, r: 6 }] };
  const e0 = { id: "e0", type: "extrude", sketch: "s0", distance: 10, op: "join" };
  const cyl = { id: "c", type: "primitive", shape: "cylinder", dia: 12, h: 30, position: [100, 10, 0], op: "join" };
  const n = (b) => (b.solids ? b.solids.length : 1);
  let r = B.rebuild({ features: [s0, e0, cyl] }, { cache: false });
  assert.equal(n(r.body), 2, "the cylinder starts as its own part");
  const v = vol(r.body);
  r = B.rebuild({ features: [s0, e0, cyl, { id: "m", type: "move", bodies: [1], dx: -140, dz: 10, join: true }] }, { cache: false });
  assert.equal(n(r.body), 1, "moved onto the top: one solid");
  assert.equal(r.results.m.info.joined, 1);
  assert.ok(Math.abs(vol(r.body) - v) < 1e-3, "no material lost or added");
  r = B.rebuild({ features: [s0, e0, cyl, { id: "m", type: "move", bodies: [1], dx: -140, dz: 5, join: true }] }, { cache: false });
  assert.equal(n(r.body), 1, "pushed half into the block: one solid");
  r = B.rebuild({ features: [s0, e0, cyl, { id: "m", type: "move", bodies: [1], dx: -140, dz: 12, join: true }] }, { cache: false });
  assert.equal(n(r.body), 2, "2 mm above the top: still separate");
  r = B.rebuild({ features: [s0, e0, cyl, { id: "m", type: "move", bodies: [1], dx: -140, dz: 10 }] }, { cache: false });
  assert.equal(n(r.body), 2, "Keep separate (no join flag): two parts");
});

await test("components: a new component on top stays separate; join, explode, per-component join/cut", async () => {
  const box = { id: "b", type: "primitive", shape: "box", w: 40, d: 30, h: 10, position: [0, 0, 0], op: "join" };
  const top = { type: "face", ref: { p: [0, 0, 10], n: [0, 0, 1] } };
  const rect = (id, cx, cy, w, h) => ({ id, kind: "rect", cx, cy, w, h });
  const sk = { id: "s", type: "sketch", plane: top, shapes: [rect("a", 0, 0, 10, 10)] };
  const pull = { id: "e", type: "extrude", sketch: "s", regions: [[0, 0]], distance: 8, op: "new" };
  const n = (body) => R.makeCompound ? (body.solids ? body.solids.length : 1) : 1;
  let r = B.rebuild({ features: [box, sk, pull] }, { cache: false });
  assert.ok(r.results.e.ok, r.results.e.error);
  assert.equal(n(r.body), 2, "two components");
  assert.ok(Math.abs(vol(r.body) - (12000 + 800)) < 1e-6);
  // pulling a face of the top component joins only that component
  r = B.rebuild({ features: [box, sk, pull, { id: "pp", type: "pushpull", face: { p: [0, 0, 18], n: [0, 0, 1] }, distance: 2, op: "auto" }] }, { cache: false });
  assert.ok(r.results.pp.ok, r.results.pp.error);
  assert.equal(n(r.body), 2, "still two components after pulling the top one");
  assert.ok(Math.abs(vol(r.body) - (12000 + 1000)) < 1e-6);
  // join them, then explode back
  const join = { id: "j", type: "combine", bodies: [0, 1] };
  r = B.rebuild({ features: [box, sk, pull, join] }, { cache: false });
  assert.ok(r.results.j.ok, r.results.j.error);
  assert.equal(n(r.body), 1, "joined into one");
  assert.ok(Math.abs(vol(r.body) - 12800) < 1e-6);
  // a hole drilled through both after the join, then explode: both parts keep the hole
  const hole = { id: "h", type: "primitive", shape: "cylinder", dia: 4, h: 40, position: [0, 0, -5], op: "cut" };
  const doc = { features: [box, sk, pull, join, hole, { id: "x", type: "explode", body: 0 }] };
  r = B.rebuild(doc, {});
  assert.ok(r.results.x.ok, r.results.x.error);
  const parts = r.body.solids;
  assert.equal(parts.length, 2, "exploded into two");
  const vs = parts.map((p) => R.measureVolume(p)).sort((a, b) => a - b);
  assert.ok(Math.abs(vs[0] - (800 - Math.PI * 4 * 8)) < 1e-3 && Math.abs(vs[1] - (12000 - Math.PI * 4 * 10)) < 1e-3, JSON.stringify(vs));
  // explode with the join taken from the cache (edit only the explode)
  doc.features[5] = { ...doc.features[5], name: "renamed" };
  r = B.rebuild(doc, {});
  assert.ok(r.results.x.ok && r.body.solids.length === 2, "explode works from cache: " + r.results.x.error);
  // exploding something that was never joined is refused
  r = B.rebuild({ features: [box, { id: "x", type: "explode", body: 0 }] }, { cache: false });
  assert.match(r.results.x.error, /not made by joining/);
});


await test("move: pivot rotation, scale, copies; delete removes components", () => {
  const n = (b) => (b ? R.solidsOf?.(b)?.length ?? (b.solids ? b.solids.length : 1) : 0);
  const cube = { id: "c", type: "primitive", shape: "box", w: 10, d: 10, h: 10, position: [0, 0, 0] };
  const bb = (b) => { const x = b.boundingBox.bounds; return x; };
  // 90° about a vertical axis through (20,0,0): the cube swings to the other side of the pivot
  let r = B.rebuild({ features: [cube, { id: "m", type: "move", pivot: [20, 0, 0], axis: [0, 0, 1], angle: 180 }] }, { cache: false });
  assert.ok(r.results.m.ok, r.results.m.error);
  let [lo, hi] = bb(r.body);
  assert.ok(lo[0] > 20 && hi[0] < 50, "rotated about the pivot: " + JSON.stringify([lo, hi]));
  // scale 200 % about (0,0,0) doubles each side
  r = B.rebuild({ features: [cube, { id: "m", type: "move", scale: 200, pivot: [0, 0, 0] }] }, { cache: false });
  assert.ok(Math.abs(vol(r.body) - 8000) < 1e-6);
  // three copies, 20 apart → four cubes
  r = B.rebuild({ features: [cube, { id: "m", type: "move", dx: 20, copies: 3 }] }, { cache: false });
  assert.ok(r.results.m.ok, r.results.m.error);
  assert.ok(Math.abs(vol(r.body) - 4000) < 1e-6, "four cubes " + vol(r.body));
  [lo, hi] = bb(r.body);
  assert.ok(Math.abs(hi[0] - lo[0] - 70) < 1e-6, "array spans 70");
  // move only one component of several
  r = B.rebuild({ features: [cube, { id: "m", type: "move", dx: 20, copies: 2 }, { id: "m2", type: "move", bodies: [1], dz: 50 }] }, { cache: false });
  assert.ok(r.results.m2.ok, r.results.m2.error);
  [lo, hi] = bb(r.body);
  assert.ok(Math.abs(hi[2] - 60) < 1e-6 && Math.abs(lo[2]) < 1e-6);
  // delete two of three
  r = B.rebuild({ features: [cube, { id: "m", type: "move", dx: 20, copies: 2 }, { id: "d", type: "delete", bodies: [0, 2] }] }, { cache: false });
  assert.ok(r.results.d.ok, r.results.d.error);
  assert.ok(Math.abs(vol(r.body) - 1000) < 1e-6);
  [lo] = bb(r.body);
  assert.ok(Math.abs(lo[0] - 15) < 1e-6, "kept the middle one " + lo[0]);
  // delete everything → no body; bad index refused
  r = B.rebuild({ features: [cube, { id: "d", type: "delete", bodies: [0] }] }, { cache: false });
  assert.ok(r.results.d.ok && !r.body);
  r = B.rebuild({ features: [cube, { id: "d", type: "delete", bodies: [3] }] }, { cache: false });
  assert.match(r.results.d.error, /no component 4/);
});


await test("drawn lines stay as edges (SketchUp): pulling a ring around a cylinder keeps the inner circle; the disc pushes on its own", () => {
  const base = [
    { id: 's1', type: 'sketch', plane: 'XY', shapes: [{ id: 'c', kind: 'circle', cx: 0, cy: 0, d: 20 }] },
    { id: 'e1', type: 'extrude', sketch: 's1', distance: 60, op: 'auto', regions: [[0, 0]] },
    { id: 's2', type: 'sketch', plane: 'XY', shapes: [{ id: 'c2', kind: 'circle', cx: 0, cy: 0, d: 40 }, { id: 'c3', kind: 'circle', cx: 0, cy: 0, d: 20 }] },
    { id: 'e2', type: 'extrude', sketch: 's2', distance: 60, op: 'auto', regions: [[15, 0]] },
  ];
  let r = B.rebuild({ features: base, params: [] });
  const planes = r.body.faces.filter((f) => f.geomType === 'PLANE');
  assert.equal(planes.length, 4, 'top and bottom are each split into disc + ring');
  const push = (q, d) => ({ id: 'p', type: 'pushpull', face: { p: [0, 0, 60], n: [0, 0, 1], t: 'PLANE', q }, distance: d, op: 'auto' });
  r = B.rebuild({ features: [...base, push([0, 0, 60], 10)], params: [] });
  assert.ok(Math.abs(R.measureVolume(r.body) - Math.PI * (400 * 60 + 100 * 10)) < 1);
  assert.equal(r.body.faces.filter((f) => f.geomType === 'PLANE').length, 4, 'bottom seam survives a later push/pull');
  r = B.rebuild({ features: [...base, push([15, 0, 60], -20)], params: [] });
  assert.ok(Math.abs(R.measureVolume(r.body) - Math.PI * (400 * 60 - 300 * 20)) < 1);
});

await test("erase: a drawn line inside a flat face heals the face (SketchUp Eraser); a corner cannot be erased", () => {
  const base = [
    { id: 's1', type: 'sketch', plane: 'XY', shapes: [{ id: 'c2', kind: 'circle', cx: 0, cy: 0, d: 40 }, { id: 'c3', kind: 'circle', cx: 0, cy: 0, d: 20 }] },
    { id: 'e1', type: 'extrude', sketch: 's1', distance: 30, op: 'auto', regions: [[15, 0]] },
    { id: 'e2', type: 'extrude', sketch: 's1', distance: 30, op: 'auto', regions: [[0, 0]] },
    { id: 'pp', type: 'pushpull', face: { p: [0, 0, 0], n: [0, 0, -1], t: 'PLANE', q: [0, 0, 0] }, distance: -8, op: 'auto' },
  ];
  let r = B.rebuild({ features: base, params: [] });
  const top = (b) => b.faces.filter((f) => f.geomType === 'PLANE' && Math.abs(f.center.toTuple()[2] - 30) < 1e-6).length;
  assert.equal(top(r.body), 2);
  const v0 = R.measureVolume(r.body);
  const inner = r.body.edges.find((e) => e.geomType === 'CIRCLE' && Math.abs(e.pointAt(0.5).toTuple()[2] - 30) < 1e-6 && Math.abs(Math.hypot(...e.pointAt(0.5).toTuple().slice(0, 2)) - 10) < 1e-6);
  r = B.rebuild({ features: [...base, { id: 'x', type: 'erase', edges: [{ p: inner.pointAt(0.5).toTuple(), t: 'CIRCLE' }] }], params: [] });
  assert.ok(r.results.x.ok, JSON.stringify(r.results.x));
  assert.equal(top(r.body), 1, 'top is one face again');
  assert.ok(Math.abs(R.measureVolume(r.body) - v0) < 1e-6, 'erasing changes no material');
  const outer = r.body.edges.find((e) => e.geomType === 'CIRCLE' && Math.abs(e.pointAt(0.5).toTuple()[2] - 30) < 1e-6);
  r = B.rebuild({ features: [...base, { id: 'x', type: 'erase', edges: [{ p: outer.pointAt(0.5).toTuple(), t: 'CIRCLE' }] }], params: [] });
  assert.ok(!r.results.x.ok && /corner/.test(r.results.x.error), JSON.stringify(r.results.x));
});

await test("pushpull through the whole part fails instead of leaving an empty body", () => {
  const doc = { features: [
    { id: 's', type: 'sketch', plane: 'XY', shapes: [{ id: 'c', kind: 'circle', cx: 0, cy: 0, d: 40 }] },
    { id: 'e', type: 'extrude', sketch: 's', distance: 60, op: 'join' },
    { id: 'p1', type: 'pushpull', face: { p: [0, 0, 60], n: [0, 0, 1], t: 'PLANE' }, distance: -44.5, op: 'auto' },
    { id: 'p2', type: 'pushpull', face: { p: [0, 0, 15.5], n: [0, 0, 1], t: 'PLANE' }, distance: -44.5, op: 'auto' },
  ], params: [] };
  const r = B.rebuild(doc);
  assert.ok(r.results.p1.ok);
  assert.ok(!r.results.p2.ok && /whole part/.test(r.results.p2.error), JSON.stringify(r.results.p2));
  assert.ok(Math.abs(R.measureVolume(r.body) - Math.PI * 400 * 15.5) < 1);
});

await test("faceoff: SketchUp Offset of a face outline is exact (circle, rounded box, bottom face) and splits it into ring + inside", () => {
  const top = (z, n = 1) => ({ type: "face", ref: { p: [0, 0, z], n: [0, 0, n], t: "PLANE" } });
  const areas = (r) => r.sketches.s.cells.map((c) => c.area).sort((a, b) => a - b);
  // cylinder Ø40: offset 5 → Ø30 disc + ring, nothing else
  const cyl = { id: "c", type: "primitive", shape: "cylinder", dia: 40, h: 30, position: [0, 0, 0] };
  let r = B.rebuild({ features: [cyl, { id: "s", type: "sketch", plane: top(30), shapes: [{ id: "o", kind: "faceoff", face: { p: [0, 0, 30], n: [0, 0, 1], t: "PLANE" }, dist: 5, op: "add" }] },
    { id: "e", type: "extrude", sketch: "s", regions: [[0, 0]], distance: 10, op: "auto" }] }, { cache: false });
  assert.ok(r.results.s.ok, r.results.s.error);
  let A = areas(r);
  assert.equal(A.length, 2, JSON.stringify(A));
  assert.ok(Math.abs(A[1] - Math.PI * 225) < 0.5 && Math.abs(A[0] - Math.PI * (400 - 225)) < 0.5, JSON.stringify(A));
  assert.ok(Math.abs(vol(r.body) - Math.PI * (400 * 30 + 225 * 10)) < 1, "boss Ø30 × 10: " + vol(r.body));
  // bottom face (normal −Z), pushed in: a Ø30 pocket 5 deep
  r = B.rebuild({ features: [cyl, { id: "s", type: "sketch", plane: top(0, -1), shapes: [{ id: "o", kind: "faceoff", face: { p: [0, 0, 0], n: [0, 0, -1], t: "PLANE" }, dist: 5, op: "add" }] },
    { id: "e", type: "extrude", sketch: "s", regions: [[0, 0]], distance: -5, op: "auto" }] }, { cache: false });
  assert.equal(areas(r).length, 2);
  assert.ok(Math.abs(vol(r.body) - Math.PI * (400 * 30 - 225 * 5)) < 1, "pocket: " + vol(r.body));
  // a box with filleted vertical edges: outline has lines + arcs; offset 2 inwards
  const box = { id: "b", type: "primitive", shape: "box", w: 40, d: 20, h: 10, position: [0, 0, 0] };
  const fil = { id: "f", type: "fillet", edges: [[20, 10, 5], [-20, 10, 5], [20, -10, 5], [-20, -10, 5]].map((p) => ({ p })), radius: 4 };
  r = B.rebuild({ features: [box, fil, { id: "s", type: "sketch", plane: top(10), shapes: [{ id: "o", kind: "faceoff", face: { p: [0, 0, 10], n: [0, 0, 1], t: "PLANE" }, dist: 2, op: "add" }] }] }, { cache: false });
  assert.ok(r.results.f.ok, r.results.f.error);
  A = areas(r);
  assert.equal(A.length, 2, JSON.stringify(A));
  const inner = 36 * 16 - (4 - Math.PI) * 2 * 2; // rounded rect 36×16, corner r 2
  assert.ok(Math.abs(A[1] - inner) < 0.05, `inner ${A[1]} vs ${inner}`);
});

await test("a line on a face splits the area it closes with an earlier sketch's circle", () => {
  const doc = { features: [
    { id: "s1", type: "sketch", plane: { type: "std", name: "XY", offset: 0 }, shapes: [{ id: "r", kind: "rect", cx: 16, cy: 10, w: 32, h: 20, r: 0 }] },
    { id: "e1", type: "extrude", sketch: "s1", regions: [[15, 10]], extent: "distance", distance: 30, direction: "normal", op: "auto" },
    { id: "s2", type: "sketch", plane: { type: "face", ref: { p: [16, 0, 15], n: [0, -1, 0] } }, shapes: [{ id: "c1", kind: "circle", cx: 16, cy: 15, d: 30 }, { id: "c2", kind: "circle", cx: 16, cy: 15, d: 12 }] },
    { id: "e2", type: "extrude", sketch: "s2", regions: [[16, 15]], extent: "distance", distance: -20, direction: "normal", op: "auto" },
    { id: "s3", type: "sketch", plane: { type: "face", ref: { p: [16, 0, 15], n: [0, -1, 0] } }, shapes: [{ id: "l", kind: "poly", open: true, points: [[1, 15], [0, 0]] }] },
    { id: "e3", type: "extrude", sketch: "s3", regions: [[3, 3]], extent: "distance", distance: 2, direction: "normal", op: "auto" },
  ] };
  const r = B.rebuild(doc, { cache: false });
  for (const [k, v] of Object.entries(r.results)) assert.ok(v.ok, k + ": " + v.error);
  const areas = r.sketches.s3.cells.map((c) => Math.round(c.area)).sort((a, b) => a - b);
  assert.deepEqual(areas.slice(0, 2), [56, 71]);
  const before = B.rebuild({ features: doc.features.slice(0, 4) }, { cache: false });
  assert.ok(Math.abs(vol(r.body) - vol(before.body) - 112) < 2, "only the piece beside the line is pulled: " + (vol(r.body) - vol(before.body)));
});

await test("lines drawn on a part's face are cut into it (SketchUp imprint): push/pull and erase work on the faces", () => {
  const box = { id: "s1", type: "sketch", plane: { type: "std", name: "XY", offset: 0 }, shapes: [{ id: "r", kind: "rect", cx: 16, cy: 10, w: 32, h: 20, r: 0 }] };
  const ext = { id: "e1", type: "extrude", sketch: "s1", distance: 30, op: "join" };
  const imp = { id: "s2", type: "sketch", imprint: true, plane: { type: "face", ref: { p: [16, 0, 15], n: [0, -1, 0] } }, shapes: [
    { id: "c", kind: "circle", cx: 16, cy: 15, d: 12 },
    { id: "l", kind: "poly", open: true, points: [[0, 10], [32, 10]] },
    { id: "d", kind: "poly", open: true, points: [[5, 20], [10, 25]] }] };
  const r = B.rebuild({ features: [box, ext, imp] }, { cache: false });
  for (const [k, v] of Object.entries(r.results)) assert.ok(v.ok, k + ": " + v.error);
  assert.ok(Math.abs(vol(r.body) - 19200) < 1e-6, "imprint adds no material");
  const front = r.body.faces.filter((f) => Math.abs(f.center.y) < 1e-6).map((f) => Math.round(R.measureArea(f))).sort((a, b) => a - b);
  assert.deepEqual(front, [5, 109, 315, 531]);
  assert.equal(r.sketches.s2.cells.length, 0);
  const ln = Object.fromEntries(r.sketches.s2.shapes.map((x) => [x.id, x.lines.length]));
  assert.ok(ln.c === 0 && ln.l === 0 && ln.d === 6, "only the loose line stays drawn: " + JSON.stringify(ln));
  // push the upper half of the circle in by 5: only that face moves
  const pp = { id: "p", type: "pushpull", face: { p: [16, 0, 17], n: [0, -1, 0], t: "PLANE", q: [16, 0, 18] }, distance: -5 };
  const r2 = B.rebuild({ features: [box, ext, imp, pp] }, { cache: false });
  assert.ok(r2.results.p.ok, r2.results.p.error);
  assert.ok(Math.abs(vol(r.body) - vol(r2.body) - 5 * 108.6) < 2, "pushed " + (vol(r.body) - vol(r2.body)));
  // the edge-to-edge line survives the cut as an edge between two flat faces; erasing it heals them
  const er = { id: "x", type: "erase", edges: [{ p: [6.34, 0, 10], t: "LINE" }, { p: [25.66, 0, 10], t: "LINE" }] };
  const r3 = B.rebuild({ features: [box, ext, imp, pp, er] }, { cache: false });
  const n2 = r2.body.faces.filter((f) => Math.abs(f.center.y) < 1e-6).length, n3 = r3.body.faces.filter((f) => Math.abs(f.center.y) < 1e-6).length;
  assert.ok(n3 < n2, `erase merged faces (${n2} → ${n3}) ` + (r3.results.x.error || ""));
});

await test("fillet / chamfer of an inside edge go all round the join (chain), outside edges stay single", () => {
  const base = [
    { id: "s1", type: "sketch", plane: { type: "std", name: "XY", offset: 0 }, shapes: [{ id: "c", kind: "circle", cx: 0, cy: 0, d: 40 }] },
    { id: "e1", type: "extrude", sketch: "s1", regions: [[0, 0]], distance: 20, op: "auto" },
    { id: "s2", type: "sketch", imprint: true, plane: { type: "face", ref: { p: [0, 0, 20], n: [0, 0, 1] } }, shapes: [{ id: "r", kind: "rect", cx: 0, cy: 0, w: 30, h: 10, r: 0 }] },
    { id: "p", type: "pushpull", face: { p: [0, 0, 20], n: [0, 0, 1], t: "PLANE", q: [0, 0, 20] }, distance: 30 },
  ];
  const r0 = B.rebuild({ features: base }, { cache: false });
  for (const t of ["fillet", "chamfer"]) {
    const one = B.rebuild({ features: [...base, { id: "f", type: t, chain: true, radius: 2, edges: [{ p: [0, -5, 20] }] }] }, { cache: false });
    const all = B.rebuild({ features: [...base, { id: "f", type: t, radius: 2, edges: [{ p: [0, -5, 20] }, { p: [-15, 0, 20] }, { p: [0, 5, 20] }, { p: [15, 0, 20] }] }] }, { cache: false });
    assert.ok(one.results.f.ok, one.results.f.error);
    assert.ok(Math.abs(vol(one.body) - vol(all.body)) < 1e-3, t + ": one inside edge = the whole base loop");
    assert.ok(vol(one.body) > vol(r0.body), t + " of an inside edge adds material");
  }
  const top = B.rebuild({ features: [...base, { id: "f", type: "fillet", chain: true, radius: 1, edges: [{ p: [0, -5, 50] }] }] }, { cache: false });
  assert.equal(top.body.faces.length, r0.body.faces.length + 1, "an outside edge is rounded on its own");
});

await test("countersink: cones into existing holes, pegs and plain edges left alone", () => {
  const base = [
    { id: "s", type: "sketch", plane: { type: "std", name: "XY", offset: 0 }, shapes: [
      { id: "r", kind: "rect", cx: 0, cy: 0, w: 60, h: 20 },
      { id: "h1", kind: "circle", cx: -20, cy: 0, d: 3.4, op: "cut" }, { id: "h2", kind: "circle", cx: 0, cy: 0, d: 4.5, op: "cut" }] },
    { id: "e", type: "extrude", sketch: "s", distance: 6, op: "join" },
    { id: "p", type: "primitive", shape: "cylinder", dia: 4, h: 3, position: [20, 0, 6], op: "join" },
  ];
  const r0 = B.rebuild({ features: base }, { cache: false });
  for (const k of ["s", "e", "p"]) assert.equal(r0.results[k].ok, true, r0.results[k].error);
  const v0 = vol(r0.body);
  const rim = (x, z) => { const e = r0.body.edges.find((ed) => ed.geomType === "CIRCLE" && Math.abs(ed.pointAt(0.5).z - z) < 1e-6 && Math.hypot(ed.pointAt(0.5).x - x, ed.pointAt(0.5).y) < 3); assert.ok(e, `rim at x=${x} z=${z}`); const q = e.pointAt(0.5); return { p: [q.x, q.y, q.z], t: "CIRCLE" }; };
  const run = (f) => B.rebuild({ features: [...base, { id: "c", type: "countersink", ...f }] }, { cache: false });
  const cut = (R1, r, a) => { const h = (R1 - r) / Math.tan(a / 2 * Math.PI / 180); return Math.PI * h / 3 * (R1 * R1 + R1 * r + r * r) - Math.PI * r * r * h; };
  // auto: Ø3.4 → M3 (6.72 + 0.3), Ø4.5 → M4 (8.96 + 0.3), 90°
  let r = run({ edges: [rim(-20, 6), rim(0, 6)], size: "auto" });
  assert.equal(r.results.c.ok, true, r.results.c.error);
  const want = cut(7.02 / 2, 1.7, 90) + cut(9.26 / 2, 2.25, 90);
  assert.ok(Math.abs(v0 - vol(r.body) - want) < want * 0.003, `removed ${v0 - vol(r.body)} want ${want}`);
  assert.equal(r.results.c.info.size, "M4"); assert.ok(Math.abs(r.results.c.info.depth - (4.63 - 2.25)) < 1e-6);
  // custom 82°, from the bottom face
  r = run({ edges: [rim(-20, 0)], size: "custom", csDia: 6, angle: 82 });
  assert.equal(r.results.c.ok, true, r.results.c.error);
  assert.ok(Math.abs(v0 - vol(r.body) - cut(3, 1.7, 82)) < cut(3, 1.7, 82) * 0.003);
  // the peg's rim is not a hole: alone it fails, with a hole it is skipped with a warning
  assert.match(run({ edges: [rim(20, 9)] }).results.c.error, /not the rim of a round hole/);
  assert.match(run({ edges: [rim(20, 6)] }).results.c.error, /not the rim of a round hole/);
  r = run({ edges: [rim(-20, 6), rim(20, 9)] });
  assert.equal(r.results.c.ok, true); assert.match(r.results.c.warning, /left alone/);
  // head smaller than the hole; no listed screw for a tiny hole
  assert.match(run({ edges: [rim(-20, 6)], size: "custom", csDia: 3, angle: 90 }).results.c.error, /bigger than the hole/);
  assert.match(run({ edges: [rim(-20, 6)], size: "M3", extra: -5 }).results.c.ok ? "ok" : "", /ok/); // extra is clamped at 0
  assert.match(run({ edges: [] }).results.c.error, /round edge/);
  // recess: the whole seat goes deeper, with a head-Ø pocket above it
  const pocket = (R1, r, h) => Math.PI * (R1 * R1 - r * r) * h;
  r = run({ edges: [rim(-20, 6)], size: "M3", recess: 2 });
  assert.equal(r.results.c.ok, true, r.results.c.error);
  let w = cut(3.51, 1.7, 90) + pocket(3.51, 1.7, 2);
  assert.ok(Math.abs(v0 - vol(r.body) - w) < w * 0.003, `recess: removed ${v0 - vol(r.body)} want ${w}`);
  const hi = r.results.c.info.holes[0];
  assert.ok(Math.abs(hi.head[2] - 4) < 1e-6 && hi.recess === 2 && hi.refs.length >= 1, JSON.stringify(hi));
  // one hole's own recess (from Push/Pull) overrides the step's; the other keeps the step's (0)
  r = run({ edges: [{ ...rim(-20, 6), recess: 1.5 }, rim(0, 6)], size: "auto" });
  w = cut(3.51, 1.7, 90) + pocket(3.51, 1.7, 1.5) + cut(4.63, 2.25, 90);
  assert.ok(Math.abs(v0 - vol(r.body) - w) < w * 0.003, `own recess: removed ${v0 - vol(r.body)} want ${w}`);
  assert.equal(r.results.c.info.recessed, 1);
  assert.equal(run({ edges: [rim(-20, 6)], recess: -3 }).results.c.ok, true); // negative = none
});

await test("countersink on angled faces: hole square to a slope, and a vertical hole through a slope", () => {
  const t30 = Math.tan(Math.PI / 6), zTop = (x) => 10 + (20 - x) * t30;
  const base = [
    { id: "s", type: "sketch", plane: { type: "std", name: "XZ", offset: 0 }, shapes: [{ id: "w", kind: "poly", points: [[-20, 0], [20, 0], [20, 10], [-20, zTop(-20)]] }] },
    { id: "e", type: "extrude", sketch: "s", distance: 20, op: "join" }, // y from 0 to -20
    { id: "v", type: "primitive", shape: "cylinder", dia: 4.5, h: 60, position: [-8, -10, -1], op: "cut" },
    { id: "h", type: "hole", kind: "simple", size: "custom", dia: 4.5, through: true, points: [{ p: [8, -10, zTop(8)], n: [0.5, 0, Math.cos(Math.PI / 6)] }] },
  ];
  const r0 = B.rebuild({ features: base }, { cache: false });
  for (const k of ["s", "e", "v", "h"]) assert.equal(r0.results[k].ok, true, `${k}: ${r0.results[k].error}`);
  const v0 = vol(r0.body);
  // a rim edge of each hole on the slope: edges of the slope face near each hole
  const slope = r0.body.faces.find((f) => f.geomType === "PLANE" && Math.abs(f.normalAt().x - 0.5) < 1e-6);
  assert.ok(slope, "slope face");
  const rimNear = (x) => { const e = slope.edges.find((ed) => Math.abs(ed.pointAt(0.5).x - x) < 4 && Math.abs(ed.pointAt(0.5).y + 10) < 4); assert.ok(e, `rim near x=${x}`); const q = e.pointAt(0.5); return { p: [q.x, q.y, q.z], t: e.geomType }; };
  const run = (f) => B.rebuild({ features: [...base, { id: "c", type: "countersink", size: "M4", ...f }] }, { cache: false });
  const cut = (R1, r, a) => { const h = (R1 - r) / Math.tan(a / 2 * Math.PI / 180); return Math.PI * h / 3 * (R1 * R1 + R1 * r + r * r) - Math.PI * r * r * h; };
  // 1. hole square to the tilted face: exactly the flat-face countersink
  let r = run({ edges: [rimNear(8)] });
  assert.equal(r.results.c.ok, true, r.results.c.error);
  assert.ok(Math.abs(v0 - vol(r.body) - cut(4.63, 2.25, 90)) < cut(4.63, 2.25, 90) * 0.003, `tilted face: removed ${v0 - vol(r.body)}`);
  assert.ok(r.results.c.info.tilt < 0.05);
  // 2. vertical hole through the 30° slope (elliptical rim): a countersunk head fits with nothing in the way
  const R0 = 4.63, x = -8, zc = zTop(x);
  const headFits = (body, z0) => {
    const disc = R.makeCylinder(R0 - 0.05, 2 * R0 * t30 + 2, [x, -10, z0], [0, 0, 1]);
    const w1 = R.assembleWire([R.makeCircle(R0 - 0.1, [x, -10, z0], [0, 0, -1])]);
    const w2 = R.assembleWire([R.makeCircle(2.25 - 0.1, [x, -10, z0 - (R0 - 2.25)], [0, 0, -1])]);
    const head = disc.fuse(R.loft([w1, w2], { ruled: true }));
    return vol(body.intersect(head));
  };
  assert.ok(headFits(r0.body, zc - R0 * t30) > 1, "without a countersink the head hits material (the check works)");
  const below = run({ edges: [rimNear(x)] });
  assert.equal(below.results.c.ok, true, below.results.c.error);
  assert.ok(Math.abs(below.results.c.info.tilt - 30) < 0.1, `tilt ${below.results.c.info.tilt}`);
  assert.ok(headFits(below.body, zc - R0 * t30) < 1e-3, "head below the surface fits");
  // the head top is below the slope everywhere: at its lowest edge the slope is just above it
  assert.ok(zTop(x + R0) >= zc - R0 * t30 - 1e-6);
  const centre = run({ edges: [rimNear(x)], seat: "centre" });
  assert.equal(centre.results.c.ok, true, centre.results.c.error);
  assert.ok(headFits(centre.body, zc) < 1e-3, "head at the hole centre fits");
  const vb = v0 - vol(below.body), vc = v0 - vol(centre.body);
  assert.ok(vb > vc && vc > cut(4.63, 2.25, 90) * 0.9, `below ${vb} > centre ${vc}`);
  // both holes at once (auto size), one is tilted
  r = run({ edges: [rimNear(8), rimNear(x)], size: "auto" });
  assert.equal(r.results.c.ok, true); assert.equal(r.results.c.info.count, 2); assert.equal(r.results.c.info.sizes.length, 2);
});

await test("pipe: straight, smooth and mitred elbows are hollow with exact volumes", () => {
  const ring = Math.PI * (103 ** 2 - 101.5 ** 2);
  const one = (f) => { const r = B.rebuild({ features: [{ id: "p", type: "pipe", od: 206, idia: 203, ...f }] }, { cache: false }); assert.equal(r.results.p.ok, true, r.results.p.error); return r.body; };
  const near = (a, b, m) => assert.ok(Math.abs(a - b) < b * 1e-4, `${m}: ${a} vs ${b}`);
  near(vol(one({ kind: "straight", len: 300 })), ring * 300, "straight");
  const sm = one({ kind: "elbow", angle: 90, radius: 206, segments: 0 });
  near(vol(sm), ring * Math.PI / 2 * 206, "smooth 90° elbow");
  const bb = sm.boundingBox.bounds; assert.deepEqual(bb.map((p) => p.map((v) => Math.round(v))), [[-103, -103, 0], [206, 103, 309]], "starts at the origin going up, ends facing +X");
  // 5 mitred gores: centre line = 2·(N−1)·R·tan(δ/2), δ = 22.5°
  const seg = one({ kind: "elbow", angle: 90, radius: 206, segments: 5, len0: 50, len1: 50 });
  near(vol(seg), ring * (8 * 206 * Math.tan(Math.PI / 16) + 100), "5-piece elbow + straights");
  assert.equal(B.solidsOf(seg).length, 1, "one part");
  const flat = one({ kind: "elbow", angle: 90, radius: 206, segments: 0, lay: "flat" });
  assert.ok(Math.abs(flat.boundingBox.bounds[0][2]) < 1e-6 && Math.abs(flat.boundingBox.bounds[1][2] - 206) < 1e-6, "lying flat sits on the bed");
  const bad = (f, re) => { const r = B.rebuild({ features: [{ id: "p", type: "pipe", od: 206, idia: 203, kind: "elbow", ...f }] }, { cache: false }); assert.match(r.results.p.error, re); };
  bad({ idia: 210 }, /Inner diameter must be smaller/);
  bad({ radius: 100 }, /Bend radius must be more than half/);
  bad({ segments: 2, angle: 180 }, /too few for a 180° bend/);
});

await test("hairline gaps between drawn lines close; real gaps are reported as open ends", () => {
  const t = Math.tan(Math.PI / 8);
  const elbow = (g) => [
    { id: "o", kind: "poly", open: true, points: [[-50, 30], [0, 30], [30, 0], [30, -50]], bulges: { 1: -t } },
    { id: "b", kind: "poly", open: true, points: [[30 - g, -50], [10, -50.05]] },
    { id: "i", kind: "poly", open: true, points: [[10, -50], [10, 0], [0, 10], [-50, 10]], bulges: { 1: t } },
    { id: "l", kind: "poly", open: true, points: [[-50, 10.03], [-50, 30]] },
    { id: "m", kind: "poly", open: true, points: [[-50.04, 20], [0, 20], [20, 0], [20, -50.06]], bulges: { 1: -t } }];
  const run = (g) => B.rebuild({ features: [{ id: "s", type: "sketch", plane: { type: "std", name: "XY", offset: 0 }, shapes: elbow(g) }, { id: "e", type: "extrude", sketch: "s", distance: 5 }] }, { cache: false });
  const a = run(0.1);
  const areas = a.sketches.s.cells.map((c) => c.area).sort((x, y) => x - y);
  assert.equal(areas.length, 2, JSON.stringify(areas));
  assert.ok(Math.abs(areas[0] + areas[1] - 2628.3) < 2, JSON.stringify(areas));
  assert.equal(a.sketches.s.openEnds.length, 0);
  assert.ok(a.results.e.ok, JSON.stringify(a.results.e));
  // the lines shown are still the ones drawn
  const b = run(2);
  assert.equal(b.sketches.s.cells.length, 0);
  assert.equal(b.sketches.s.openEnds.length, 2, JSON.stringify(b.sketches.s.openEnds));
});

await test("cone with a centre hole and hex nut pocket; Hole tool nut pocket", () => {
  const run = (f) => { const r = B.rebuild({ features: f }, { cache: false }); return { r, vol: r.body ? R.measureVolume(r.body) : 0 }; };
  const cone = (o) => ({ id: "c", type: "primitive", shape: "cone", d1: 30, d2: 10, h: 20, position: [0, 0, 0], op: "join", ...o });
  const fr = Math.PI * 20 / 3 * (225 + 25 + 75);
  assert.ok(Math.abs(run([cone({})]).vol - fr) < 0.01);
  assert.ok(Math.abs(run([cone({ d2: 0 })]).vol - Math.PI * 20 / 3 * 225) < 0.01);
  const hexA = (af) => Math.sqrt(3) / 2 * af * af;
  const a = run([cone({ bore: "M5", nut: "M5", nutAt: "bottom" })]); // M5 nut: s 8 + 0.3, m 4.7 + 0.2
  assert.ok(Math.abs(a.vol - (fr - Math.PI * 2.75 ** 2 * (20 - 4.9) - hexA(8.3) * 4.9)) < 0.01, String(a.vol));
  assert.deepEqual(a.r.results.c.info.hex, { af: 8.3, depth: 4.9, at: "bottom" });
  assert.match(run([cone({ nut: "M12", nutAt: "top" })]).r.results.c.error, /does not fit/);
  const h = run([{ id: "b", type: "primitive", shape: "box", w: 30, d: 30, h: 15, position: [0, 0, 0], op: "join" },
    { id: "h", type: "hole", kind: "nut", size: "M3", through: true, points: [{ p: [0, 0, 15], n: [0, 0, 1] }] }]);
  assert.ok(Math.abs(h.vol - (13500 - Math.PI * 1.7 ** 2 * (15 - 2.6) - hexA(5.8) * 2.6)) < 0.01, String(h.vol));
});

await test("hexagon: nut-sized solid, auto bolt hole, aligned nut pocket, rotation", () => {
  const run = (f) => { const r = B.rebuild({ features: f }, { cache: false }); return { r, vol: r.body ? R.measureVolume(r.body) : 0 }; };
  const hex = (o) => ({ id: "x", type: "primitive", shape: "hex", hexSize: "M6", hexAdd: 0, h: 5, bore: "none", nut: "none", position: [0, 0, 0], op: "join", ...o });
  const hexA = (af) => Math.sqrt(3) / 2 * af * af;
  const plain = run([hex({})]);                                         // M6 nut: 10 mm across flats
  assert.ok(Math.abs(plain.vol - hexA(10) * 5) < 0.01, String(plain.vol));
  assert.ok(Math.abs(plain.r.results.x.info.solid.corners - 10 / Math.cos(Math.PI / 6)) < 1e-9);
  const bb = plain.r.body.boundingBox.bounds;                            // flats parallel to X: 10 mm in Y
  assert.ok(Math.abs((bb[1][1] - bb[0][1]) - 10) < 0.01 && Math.abs((bb[1][0] - bb[0][0]) - 11.547) < 0.01);
  const turned = run([hex({ hexRot: 30 })]).r.body.boundingBox.bounds;   // 30° turns flats onto X
  assert.ok(Math.abs((turned[1][0] - turned[0][0]) - 10) < 0.01);
  const holed = run([hex({ bore: "auto" })]);                            // M6 bolt clearance Ø6.6
  assert.ok(Math.abs(holed.vol - (hexA(10) * 5 - Math.PI * 3.3 ** 2 * 5)) < 0.01, String(holed.vol));
  assert.equal(holed.r.results.x.info.bore, 6.6);
  const custom = run([hex({ hexSize: "custom", hexW: 24, h: 8, bore: "M8", nut: "M8", nutAt: "top" })]);  // pocket 13.3 × 7.0
  assert.ok(Math.abs(custom.vol - (hexA(24) * 8 - Math.PI * 4.5 ** 2 * (8 - 7) - hexA(13.3) * 7)) < 0.02, String(custom.vol));
  assert.match(run([hex({ nut: "M6", h: 8 })]).r.results.x.error, /does not fit in a 10\.0 mm hexagon/);
  assert.match(run([hex({ hexSize: "custom", hexW: 0 })]).r.results.x.error, /greater than zero/);
  assert.ok(Math.abs(run([hex({ hexAdd: 2 })]).vol - hexA(12) * 5) < 0.01);  // grown across the flats
});

await test("backing recess over a hex pocket; flat-face opening centres; rims stay drawn", () => {
  const hexA = (af) => Math.sqrt(3) / 2 * af * af;
  const cyl = (o) => ({ id: "c", type: "primitive", shape: "cylinder", dia: 60, h: 15, bore: "M8", nut: "M8", nutAt: "top", hexFor: "head", position: [0, 0, 0], op: "join", ...o });
  const run = (f) => { const r = B.rebuild({ features: f }, { cache: false }); return { r, vol: r.body ? R.measureVolume(r.body) : 0 }; };
  const base = run([cyl({})]), rec = run([cyl({ capDepth: 2, capDia: 20 })]);
    const hk = base.r.results.c.info.hex, full = Math.PI * 900 * 15, bore = Math.PI * 4.5 ** 2;
  assert.ok(Math.abs(base.vol - (full - hexA(hk.af) * hk.depth - bore * (15 - hk.depth))) < 0.05, String(base.vol));
  // both measured from the top: the recess takes the first 2 mm, the hex pocket and the bore are not moved
  assert.ok(Math.abs(rec.vol - (full - Math.PI * 100 * 2 - hexA(hk.af) * (hk.depth - 2) - bore * (15 - hk.depth))) < 0.05, String(rec.vol));
  assert.deepEqual(rec.r.results.c.info.hex, base.r.results.c.info.hex);
  const deep = run([cyl({ capDepth: 8, capDia: 20 })]);                                // recess deeper than the pocket swallows it
  assert.ok(Math.abs(deep.vol - (full - Math.PI * 100 * 8 - bore * 7)) < 0.05, String(deep.vol));
  assert.deepEqual(rec.r.results.c.info.recess, { dia: 20, depth: 2 });
  assert.match(run([cyl({ capDepth: 2, capDia: 14 })]).r.results.c.error, /recess/i);   // not wider than the hex corners
  const md = B.meshBody(rec.r.body);
  const centres = md.faceInfo.flatMap((f) => f.holes || []);
  assert.ok(centres.some((c) => Math.hypot(c[0], c[1]) < 1e-4 && Math.abs(c[2] - 13) < 1e-4), JSON.stringify(centres));  // hex pocket opening
  assert.ok(md.faceInfo.filter((f) => f.planar).every((f) => f.edges.length > 0));       // faces keep their edges
  assert.ok(md.edgeInfo.filter((e) => e.type === "CIRCLE").every((e) => !e.soft));     // rims drawn, only seams soft
  // the Hole tool's hex nut pocket takes the same recess (automatic Ø = corners + 2)
  const box = { id: "b", type: "primitive", shape: "box", w: 30, d: 30, h: 10, position: [0, 0, 0], op: "join" };
  const hole = (o) => ({ id: "h", type: "hole", kind: "nut", size: "M3", through: true, points: [{ p: [0, 0, 10], n: [0, 0, 1] }], ...o });
  const h0 = run([box, hole({})]), h1 = run([box, hole({ capDepth: 1.5 })]);
  assert.ok(h0.vol - h1.vol > 1 && !h1.r.results.h.error, `${h0.vol} ${h1.vol}`);
});

if (failures) { console.log(`\n${failures} test(s) failed`); process.exit(1); }
console.log("\nall tests passed");
