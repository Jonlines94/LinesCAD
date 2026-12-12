// Installer jobs: every job starts unsolved and can be solved the way its hints describe.
import * as N from '../src/ui/netmodel.js';
import * as L from '../src/ui/homelab.js';
import * as V from '../src/ui/labnet.js';
import * as M from '../src/ui/labmissions.js';
import * as S from '../src/ui/labscan.js';
import * as Hm from '../src/ui/housemodel.js';
import { browse } from '../src/ui/labweb.js';
import { LabShell } from '../src/ui/labcli.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? '  ok ' : 'FAIL '} ${msg}`); if (!c) fails++; };
const dev = (net, n) => net.devices.find((d) => d.name === n);
let kk = 0;
const add = (net, type, name, extra = {}) => { const d = { id: 'x' + (kk++), type, name, x: 0, y: 0, ...extra }; net.devices.push(d); return d; };
const link = (net, a, b, media = 'cat6', len = 2) => { const l = { id: 'l' + (kk++), a: a.id, b: b.id, media, len }; if (media !== 'wifi') { l.pa = N.freePort(net, a, media, b, l); l.pb = N.freePort(net, b, media, a, l); } net.links.push(l); return l; };
const between = (net, a, b) => net.links.filter((l) => (l.a === a.id && l.b === b.id) || (l.a === b.id && l.b === a.id));
const unlink = (net, l) => net.links.splice(net.links.indexOf(l), 1);
const retype = (net, d, type) => { d.type = type; for (const l of net.links.filter((x) => x.a === d.id || x.b === d.id)) { if (l.a === d.id) l.pa = null; else l.pb = null; } for (const l of net.links.filter((x) => x.a === d.id || x.b === d.id)) { const o = net.devices.find((x) => x.id === (l.a === d.id ? l.b : l.a)); if (l.a === d.id) l.pa = N.freePort(net, d, l.media, o, l); else l.pb = N.freePort(net, d, l.media, o, l); } };
const web = (net, log, from, url) => { const H = V.hosts(net), c = H.find((h) => h.key === dev(net, from).id); const r = browse(net, c, url, H); log.push({ type: 'web', from: c.key, ok: r.ok, to: r.target?.key, ui: r.ui }); return r; };
const shell = (net, log, name) => new LabShell(net, dev(net, name).id, { onEvent: (e) => log.push(e) });
const findLog = (net, log, from) => { const H = V.hosts(net), s = H.find((h) => h.key === dev(net, from).id); log.push({ type: 'find', from: s.key, found: S.discover(net, s, H).map((c) => c.key) }); };
const st = (d, ip, gw) => Object.assign(d, { ip, prefix: 24, gw, addr: 'manual' });
const camSet = (d, pw, ip, gw) => { if (d.activated === false) S.activate(d, pw); S.setCamNet(d, { ip, prefix: 24, gw }); };
const placeAP = (net, sw, name, x, y, f) => { const a = add(net, 'ap', name, { hx: x, hy: y, hf: f }); link(net, sw, a, 'cat6', 15); return a; };

const SOLVE = {
  'job-hookup'(net, log) {
    link(net, dev(net, 'ONT'), dev(net, 'Router')); link(net, dev(net, 'Router'), dev(net, 'Switch'));
    for (const n of ['Office PC', 'Lounge TV', 'Printer']) link(net, dev(net, 'Switch'), dev(net, n));
    V.labAutoAddress(net); ok(/Reply from|bytes from/.test(shell(net, log, 'Office PC').exec('ping 1.1.1.1')), 'hookup: the PC pings the Internet');
  },
  'job-addressing'(net) { st(dev(net, 'Printer'), '192.168.1.50', '192.168.1.1'); },
  'job-cable'(net) {
    between(net, dev(net, 'Server'), dev(net, 'Core switch'))[0].media = 'cat6a';
    const core = dev(net, 'Core switch'), g = dev(net, 'Garage PC'); unlink(net, between(net, core, g)[0]);
    const mid = add(net, 'uswitch', 'Mid switch'); link(net, core, mid, 'cat6', 65); link(net, mid, g, 'cat6', 65); V.labAutoAddress(net);
  },
  'job-poe'(net) { retype(net, dev(net, 'Switch'), 'poeswitch'); V.labAutoAddress(net); },
  'job-deadspot'(net) {
    const a = placeAP(net, dev(net, 'Switch'), 'AP upstairs', 8000, 2250, 'f1'), lap = dev(net, 'Laptop');
    unlink(net, between(net, lap, dev(net, 'Router'))[0]); link(net, lap, a, 'wifi', 0); V.labAutoAddress(net);
  },
  'job-firstcam'(net, log) { findLog(net, log, 'Office PC'); camSet(dev(net, 'Drive cam'), 'Install2026a', '192.168.0.64', '192.168.0.1'); ok(web(net, log, 'Office PC', 'http://192.168.0.64').ui === 'camera', 'first camera page opens'); },
  'job-nvr'(net, log) {
    camSet(dev(net, 'NVR'), 'Install2026a', '192.168.1.60', '192.168.1.1');
    for (let i = 1; i <= 4; i++) camSet(dev(net, `Cam ${i}`), 'Install2026a', `192.168.1.6${i}`, '192.168.1.1');
    ok(web(net, log, 'Office PC', 'http://192.168.1.60').ui === 'camera', 'NVR page opens');
  },
  'job-conflict'(net) { st(dev(net, 'Printer'), '192.168.1.50', '192.168.1.1'); },
  'job-doorbell'(net, log) {
    const d = dev(net, 'Doorbell'); Object.assign(d, { hx: 1800, hy: 7900, hf: 'f0', hz: 1300 }); link(net, dev(net, 'Switch'), d);
    ok(Hm.applyCableLengths(net).length >= 1, `doorbell cable length from the plan (${net.links.at(-1).len} m)`);
    findLog(net, log, 'Office PC'); camSet(d, 'Install2026a', '192.168.1.70', '192.168.1.1'); web(net, log, 'Office PC', 'http://192.168.1.70');
  },
  'job-loop'(net) { unlink(net, between(net, dev(net, 'Lounge switch'), dev(net, 'Study switch'))[1]); },
  'job-25g'(net) { retype(net, dev(net, 'Switch'), 'switch25'); V.labAutoAddress(net); },
  'job-iotvlan'(net) {
    for (const n of ['Hub', 'EV charger', 'Inverter']) dev(net, n).vlan = 30;
    const r = dev(net, 'Router'); r.vlans = [{ vlan: 30, ip: '192.168.30.1', prefix: 24 }]; V.labAutoAddress(net);
    shell(net, [], 'Router').exec('fw add block 192.168.30.0/24 192.168.1.0/24');
  },
  'job-lostip'(net, log) {
    ok(/10\.1\.1\.50/.test(shell(net, log, 'Engineer laptop').exec('sudo arp-scan 10.1.1.0/24')), 'arp-scan finds the lost camera');
    const c = dev(net, 'Garage cam'); ok(S.checkPassword(c, 'Garage2019'), 'the customer\'s password works'); S.setCamNet(c, { ip: '192.168.1.70', prefix: 24, gw: '192.168.1.1' });
    web(net, log, 'Office PC', 'http://192.168.1.70');
  },
  'job-remote'(net) { const r = dev(net, 'Router'), pi = dev(net, 'pi'); L.addWorkload(pi, { kind: 'docker', app: 'wireguard' }); r.forwards = `51820 ${pi.ip}`; },
  'job-swap'(net, log) {
    ok(/192\.168\.1\.20/.test(shell(net, log, 'Engineer laptop').exec('sudo arp-scan 192.168.1.0/24')), 'arp-scan finds the stranded NAS');
    st(dev(net, 'nas'), '192.168.0.20', '192.168.0.1'); st(dev(net, 'Printer'), '192.168.0.30', '192.168.0.1');
    ok(S.checkPassword(dev(net, 'Cam front'), 'Customer2024'), 'the camera password works');
    camSet(dev(net, 'Cam front'), '', '192.168.0.64', '192.168.0.1'); camSet(dev(net, 'Cam back'), '', '192.168.0.65', '192.168.0.1');
  },
  'job-rural'(net, log) {
    const old = dev(net, 'Router'), dish = dev(net, 'Dish'), lte = dev(net, '4G router');
    link(net, dish, old); V.labAutoAddress(net);
    ok(/Reply from|bytes from/.test(shell(net, log, 'Office PC').exec('ping 1.1.1.1')), 'rural: online through the dish');
    retype(net, old, 'router7');
    for (const l of net.links.filter((x) => x.a === old.id || x.b === old.id)) { const o = l.a === old.id ? dev(net, net.devices.find((d) => d.id === l.b).name) : net.devices.find((d) => d.id === l.a); const k = l.a === old.id ? 'pa' : 'pb'; l[k] = N.freePort(net, old, l.media, o, l); }
    link(net, lte, old); V.labAutoAddress(net);
    dish.down = true; ok(/Reply from|bytes from/.test(shell(net, log, 'Office PC').exec('ping 1.1.1.1')), 'rural: dish down → still online over 4G'); delete dish.down;
    old.forwards = '';
    L.addWorkload(dev(net, 'pi'), { kind: 'docker', app: 'tailscale' });
  },
  'job-garden'(net) {
    const sw = dev(net, 'Switch'), gs = dev(net, 'Garden switch'); unlink(net, between(net, sw, gs)[0]);
    const mc = add(net, 'mediaconv', 'Media converter'); link(net, sw, mc, 'fibre', 150); link(net, mc, gs, 'cat6', 2); V.labAutoAddress(net);
  },
  'job-survey'(net) { const sw = dev(net, 'Switch'); placeAP(net, sw, 'AP ground', 5200, 3800, 'f0'); placeAP(net, sw, 'AP upstairs', 5200, 3800, 'f1'); V.labAutoAddress(net); },
  'job-cctv'(net) {
    const all = [dev(net, 'NVR'), ...[1, 2, 3, 4].map((i) => dev(net, `Cam ${i}`))]; for (const d of all) { d.vlan = 20; delete d.addr; }
    const r = dev(net, 'Router'); r.vlans = [{ vlan: 20, ip: '192.168.20.1', prefix: 24 }]; V.labAutoAddress(net);
    r.fw = all.slice(1).map((d) => `block ${d.ip}/32 any`).join('\n');
  },
  'job-audit'(net) {
    const r = dev(net, 'Router'); r.forwards = `443 ${dev(net, 'proxy').ip}`;
    S.activate(dev(net, 'Cam yard'), 'Install2026a'); r.fw = ['Cam shop', 'Cam yard'].map((n) => `block ${dev(net, n).ip}/32 any`).join('\n');
  },
  'job-office'(net) {
    const rt = add(net, 'router', 'Router', { ip: '192.168.1.1', prefix: 24 }); link(net, dev(net, 'ONT'), rt);
    const sw = add(net, 'switch48', 'Switch'); link(net, rt, sw);
    for (let i = 1; i <= 6; i++) link(net, sw, add(net, 'pc', `Desk ${i}`, { os: 'win11' }), 'cat6', 20);
    for (let i = 1; i <= 4; i++) link(net, sw, add(net, 'voip', `Phone ${i}`, { vlan: 40 }), 'cat6', 20);
    rt.vlans = [{ vlan: 40, ip: '192.168.40.1', prefix: 24 }];
    link(net, sw, add(net, 'printer', 'Printer', { ip: '192.168.1.50', prefix: 24, gw: '192.168.1.1', addr: 'manual' }), 'cat6', 10);
    for (let i = 1; i <= 2; i++) link(net, sw, add(net, 'ap', `AP ${i}`), 'cat6', 25);
    V.labAutoAddress(net);
  },
  'job-callout'(net) {
    st(dev(net, 'Cam garage'), '192.168.1.70', '192.168.1.1');
    between(net, dev(net, 'Switch'), dev(net, 'AP warehouse'))[0].len = 95;
    const ap = dev(net, 'AP yard'); unlink(net, between(net, ap, dev(net, 'Yard PoE switch'))[0]); link(net, dev(net, 'Switch'), ap, 'cat6', 45);
    delete dev(net, 'Router').dns; dev(net, 'Reception PC').gw = '192.168.1.1';
  },
  'job-handover'(net) {
    const names = ['Cam front door', 'Cam side', 'Cam garden', 'Cam back door'];
    S.CAMS && net.devices.filter((d) => S.isCam(d)).forEach((d, i) => { d.name = names[i]; d.notes = `${names[i].slice(4)}, wall at 2.4 m`; const l = net.links.find((x) => x.a === d.id || x.b === d.id); l.label = `CAM-${i + 1}`; });
    Hm.applyCableLengths(net);
  },
  'job-newbuild'(net, log) {
    const sw = dev(net, 'Switch'), rt = dev(net, 'Router'); const pw = 'Install2026a';
    placeAP(net, sw, 'AP ground', 5200, 3800, 'f0'); placeAP(net, sw, 'AP upstairs', 5200, 3800, 'f1');
    const spots = [[100, 100], [10400, 100], [10400, 7900], [3000, 7900]];
    for (let i = 1; i <= 4; i++) { const c = dev(net, `Camera${i}`); Object.assign(c, { hx: spots[i - 1][0], hy: spots[i - 1][1], hf: 'f0' }); link(net, sw, c); }
    const db = dev(net, 'Doorbell'); Object.assign(db, { hx: 1800, hy: 7900, hf: 'f0', hz: 1300 }); link(net, sw, db);
    const nvr = dev(net, 'NVR'); link(net, sw, nvr);
    findLog(net, log, 'Office PC');
    for (const d of net.devices.filter(S.isCam)) { S.activate(d, pw); d.vlan = 20; delete d.addr; delete d.ip; }
    rt.vlans = [{ vlan: 20, ip: '192.168.20.1', prefix: 24 }]; V.labAutoAddress(net);
    rt.fw = net.devices.filter((d) => S.isCam(d) && d.type !== 'nvr').map((d) => `block ${d.ip}/32 any`).join('\n');
    const u = dev(net, 'UPS'); u.model = 'ups1500'; for (const n of ['Router', 'Switch', 'NVR', 'ONT']) dev(net, n).ups = u.id;
    Hm.applyCableLengths(net);
  },
};

const errsOf = (net) => [...N.netIssues(net), ...L.labIssues(net), ...V.labNetIssues(net), ...Hm.houseIssues(net)].filter((i) => i.level === 'err').map((i) => i.msg);
for (const m of M.MISSIONS.filter((x) => x.kind === 'job')) {
  const net = { devices: [], links: [] }, log = [];
  M.startMission(net, m.id);
  let s = M.evalMission(net, log);
  ok(!s.complete, `${m.id}: starts unsolved (${s.goals.filter((g) => g.ok).length}/${s.goals.length})`);
  if (!SOLVE[m.id]) { ok(false, `${m.id}: no solver`); continue; }
  SOLVE[m.id](net, log);
  s = M.evalMission(net, log);
  ok(s.complete, `${m.id}: solvable — ${s.goals.filter((g) => !g.ok && !g.optional).map((g) => g.text).join('; ') || 'all goals met'}`);
  ok(!errsOf(net).length, `${m.id}: no errors after the fix ${errsOf(net).join(' | ')}`);
}
// the dead-spot and survey jobs really start with poor coverage
{
  const net = { devices: [], links: [] }; M.startMission(net, 'job-deadspot');
  const r = net.house.rooms.find((x) => x.name === 'Back bedroom'), p = Hm.roomLabelAt(r);
  const b = Hm.bestSignal(net, { x: p[0], y: p[1], z: 1000, floor: r.floor });
  ok(b && b.dbm < -67, `dead spot: back bedroom starts at ${b?.dbm} dBm`);
}
console.log(fails ? `\n${fails} job test(s) failed` : '\nAll job tests passed');
process.exit(fails ? 1 : 0);
