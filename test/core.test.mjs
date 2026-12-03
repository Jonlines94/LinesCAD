// Geometry core tests. Run: npm test
import opencascade from "replicad-opencascadejs";
import * as R from "replicad";
import fs from "fs";
import assert from "node:assert/strict";
import { createBuilder } from "../src/core/build.js";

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

if (failures) { console.log(`\n${failures} test(s) failed`); process.exit(1); }
console.log("\nall tests passed");
