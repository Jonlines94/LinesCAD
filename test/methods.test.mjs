// Mission "every method" regressions: things the hints promise that once failed when done that way.
import * as M from '../src/ui/labmissions.js';
import * as L from '../src/ui/homelab.js';
import { LabShell } from '../src/ui/labcli.js';
import { SketchEditor } from '../src/ui/sketch.js';
import { JOBS } from '../src/ui/labjobs.js';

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

if (fails) { console.log(`\n${fails} method check(s) failed`); process.exit(1); }
console.log('\nmethod checks passed');
