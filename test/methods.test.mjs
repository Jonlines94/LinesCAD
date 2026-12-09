// Mission "every method" regressions: things the hints promise that once failed when done that way.
import * as M from '../src/ui/labmissions.js';
import * as L from '../src/ui/homelab.js';
import { LabShell } from '../src/ui/labcli.js';
import { SketchEditor } from '../src/ui/sketch.js';
import { JOBS } from '../src/ui/labjobs.js';
import { installTools } from '../src/ui/tools.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? '  ok ' : 'FAIL '} ${msg}`); if (!c) fails++; };

// ---- Exact sizes lesson: R, click a corner, type 60,40, Enter (SketchUp-style measurements)
{
  const toasts = [];
  const feat = { shapes: [] };
  const app = { editFeature: () => feat, vp: { setPreview() {}, setCursor() {}, cam: { unitsPerPixel: 0.1 } }, prefs: {}, toast: (m) => toasts.push(m), sketchChanged() {}, setHint() {} };
  const ed = new SketchEditor(app);
  const key = (k) => ed.onKey({ key: k, ctrlKey: false, metaKey: false, altKey: false });
  ed.tool = 'rect2'; ed.pts = [[10, 5]]; ed.cursor = [4, -3]; // cursor down-left of the first corner
  for (const k of '60,40') ok(key(k), `rectangle: typing "${k}" goes to the measurements box`);
  ok(key('Enter'), 'rectangle: Enter applies the typed size');
  const r = ed.feature.shapes[0];
  ok(r && r.kind === 'rect' && r.w === 60 && r.h === 40, `rectangle is 60 × 40 (got ${r?.w} × ${r?.h})`);
  ok(r && r.cx === -20 && r.cy === -15, 'it grows from the clicked corner towards the cursor');
  ok(!ed.typed && !ed.pts.length, 'the box is cleared and the tool is ready for the next shape');

  ed.tool = 'circle'; ed.pts = [[0, 0]]; ed.cursor = [0, 3];
  for (const k of '1.6') key(k); key('Enter');
  const c = ed.feature.shapes[1];
  ok(c?.kind === 'circle' && Math.abs(c.d - 3.2) < 1e-9, 'circle: typed value is the radius (1.6 → Ø3.2)');

  ed.tool = 'poly'; ed.pts = [[0, 0]]; ed.cursor = [0, 7];
  for (const k of '25') key(k); key('Enter');
  ok(ed.pts.length === 2 && ed.pts[1][0] === 0 && ed.pts[1][1] === 25, 'line: typed length along the cursor direction');

  ed.tool = 'rect2'; ed.pts = [[0, 0]]; ed.cursor = [1, 1];
  key('5'); ok(key('Escape') && !ed.typed && ed.pts.length === 1, 'Esc clears what was typed but keeps the first corner');
  ok(!key('Enter'), 'Enter with nothing typed still finishes the sketch as before');
  ed.pts = []; ok(!key('5'), 'with no first point, digits are not captured');
  key('x'); ed.pts = [[0, 0]]; key('a'); key('b'); key('Enter');
  ok(ed.feature.shapes.length === 2, 'letters are not taken as sizes');
}

// ---- docker run -p host:container publishes the host port the hint names
{
  const net = { devices: [], links: [] }; M.startMission(net, 'docker');
  const pve = net.devices.find((d) => (d.apps || []).some((w) => w.name === 'docker'));
  const vm = pve.apps.find((w) => w.name === 'docker');
  const sh = new LabShell(net, pve.id, {});
  sh.exec('qm terminal 100');
  for (const c of ['sudo apt update', 'sudo apt install docker.io', 'docker run -d --name web -p 8080:80 nginx', 'docker run -d --name kuma -p 3002:3001 louislam/uptime-kuma']) sh.exec(c);
  const web = pve.apps.find((w) => w.parent === vm.id && w.app === 'nginx'), kuma = pve.apps.find((w) => w.parent === vm.id && w.app === 'uptimekuma');
  ok(web && L.appPorts(web)[L.webIdx(L.APPS.nginx)][0] === 8080, `-p 8080:80 publishes nginx on 8080 (got ${web && L.appPorts(web).map((p) => p[0])})`);
  ok(kuma && L.appPorts(kuma)[0][0] === 3002, '-p 3002:3001 publishes Uptime Kuma on 3002');
}

// ---- portfwd del explains bad numbers
{
  const net = { devices: [], links: [] }; M.startMission(net, 'remote');
  const r = net.devices.find((d) => d.type === 'router');
  const sh = new LabShell(net, r.id, {});
  const out = (c) => { const o = sh.exec(c); return Array.isArray(o) ? o.map((x) => (typeof x === 'string' ? x : x.t || x.text || '')).join('\n') : String(o); };
  ok(/usage: portfwd del N/.test(out('portfwd del all')), 'portfwd del with no number shows the usage');
  ok(/there (is no forward 99|are no port forwards)/.test(out('portfwd del 99')), 'portfwd del out of range says so');
}

// ---- hints quote the units the fields use
{ const bad = []; for (const j of JOBS) for (const g of j.goals) for (const h of g.how || []) if (/\b\d{3,4} ?mm\b/.test(h) && /height|wall|mounted/i.test(h + g.text)) bad.push(`${j.id}: ${h}`);
  ok(!bad.length, `mounting-height hints use metres like the Height field${bad.length ? ' — ' + bad.join(' | ') : ''}`); }

// ---- Design Studio: copy / paste parts, rotate about X / Y / Z (stub app, no DOM)
{
  class Stub {}
  installTools(Stub);
  const feats = [], toasts = [];
  const md = { bodies: [{ volume: 32000, bounds: [[-20, -20, 0], [20, 20, 20]] }, { volume: 27000, bounds: [[-95, 65, 0], [-65, 95, 30]] }], faceBody: Int32Array.from([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]), edgeBody: new Int32Array(0) };
  const a = Object.assign(new Stub(), {
    mode: 'model', sel: { faces: [], edges: [] }, bodySel: [], doc: { features: feats }, settings: {},
    vp: { meshData: md, cam: {}, setBodyMotion() {}, setGhostCopies() {}, setMeasure() {}, setLabels() {}, setCursorPoint() {}, dom: { style: {} } },
    toast: (m) => toasts.push(m), setHint() {}, renderRibbon() {}, showVCB() {}, hideVCB() {}, setVCB() {}, updateHighlight() {}, renderBodies() {}, updateSelHint() {},
    insertFeature: (f) => feats.push(f), commit() {}, nextName: () => 'Move',
  });
  a.copyParts(); ok(/Select the parts/.test(toasts.pop()), 'Ctrl+C with nothing selected explains how to select');
  a.bodySel = [0]; a.copyParts(); ok(a._clip?.parts.length === 1, 'Ctrl+C keeps the selected part');
  a.pasteParts();
  ok(a.mode === 'tool' && a.xf?.kind === 'move' && a.xf.copy && a.xf.step === 1 && a.xf.pts[0].join() === '0,0,0', 'Ctrl+V starts a Move copy anchored at the part\'s bottom centre');
  ok(a.xfTyped('0,60,0') && feats.at(-1).copies === 1 && feats.at(-1).dy === 60 && feats.at(-1).bodies.join() === '0', 'typed offset places the pasted copy');
  // the part is found again by shape after the indices change (another part inserted before it)
  md.bodies.unshift({ volume: 1, bounds: [[0, 0, 0], [1, 1, 1]] }); a.endTool(); a.pasteParts();
  ok(a.xf?.bodies?.join() === '1', 'paste finds the copied part again after indices change');
  a.endTool(); md.bodies.splice(1, 1); a.pasteParts(); ok(/changed or was deleted/.test(toasts.pop()), 'paste of a part that is gone says so');
  // rotate: typed angle about the selected part's centre, axis from the X button
  md.bodies.shift(); md.bodies.splice(0, 0, { volume: 32000, bounds: [[-20, -20, 0], [20, 20, 20]] });
  a.endTool(); a.bodySel = [0]; a.sel = { faces: [0, 1, 2, 3, 4, 5], edges: [] }; a.startXform('rotate');
  a.setAxisLock(0); ok(a.xfTyped('90') && feats.at(-1).axis.join() === '1,0,0' && feats.at(-1).angle === 90 && feats.at(-1).pivot.join() === '0,0,10', 'Rotate: X + typed 90 turns the part about X through its centre');
  a.startXform('rotate'); a.setAxisLock(1); ok(a.xfTyped('45') && feats.at(-1).axis.join() === '0,1,0', 'Rotate: Y axis');
  a.startXform('rotate'); a.setAxisLock(null); ok(a.xfTyped('30') && feats.at(-1).axis.join() === '0,0,1', 'Rotate: Auto with no face = Z');
  // the axis can change after the centre is clicked
  a.startXform('rotate'); Object.assign(a.xf, { bodies: [0], step: 1, pts: [[0, 0, 10]], axis: [0, 0, 1], axis0: [0, 0, 1] });
  a.vp.rayPlane = () => null; a.setAxisLock(0); ok(a.xf.axis.join() === '1,0,0', 'Rotate: X after the centre click changes the axis');
  a.setAxisLock(null); ok(a.xf.axis.join() === '0,0,1', 'Rotate: Auto goes back to the face axis');
  a.endTool();
}

if (fails) { console.log(`\n${fails} method check(s) failed`); process.exit(1); }
console.log('\nmethod checks passed');
