// Every mission starts unsolved and can be solved the way its hints describe; browser pages resolve.
import * as N from '../src/ui/netmodel.js';
import * as L from '../src/ui/homelab.js';
import * as V from '../src/ui/labnet.js';
import * as M from '../src/ui/labmissions.js';
import { browse } from '../src/ui/labweb.js';
import { LabShell } from '../src/ui/labcli.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? '  ok ' : 'FAIL '} ${msg}`); if (!c) fails++; };
const dev = (net, n) => net.devices.find((d) => d.name === n);
const wl = (net, pred) => net.devices.flatMap((d) => L.apps(d).map((w) => ({ d, w }))).find(({ w }) => pred(w));
const web = (net, log, from, url) => { const H = V.hosts(net), c = H.find((h) => h.key === dev(net, from).id); const r = browse(net, c, url, H); log.push({ type: 'web', from: c.key, ok: r.ok, to: r.target?.key, ui: r.ui }); return r; };
let kk = 0;
const add = (net, type, name, extra = {}) => { const d = { id: 'x' + (kk++), type, name, x: 0, y: 0, ...extra }; net.devices.push(d); return d; };
const link = (net, a, b) => { const l = { id: 'l' + (kk++), a: a.id, b: b.id, media: 'cat6', len: 1 }; l.pa = N.freePort(net, a, 'cat6', b, l); l.pb = N.freePort(net, b, 'cat6', a, l); net.links.push(l); };
const shell = (net, log, name) => new LabShell(net, dev(net, name).id, { onEvent: (e) => log.push(e) });

const SOLVE = {
  'first-server'(net, log) {
    const pve = dev(net, 'pve'), sw = dev(net, 'Switch');
    const l = { id: 'l1', a: sw.id, b: pve.id, media: 'cat6', len: 2 }; l.pa = N.freePort(net, sw, 'cat6', pve, l); l.pb = N.freePort(net, pve, 'cat6', sw, l); net.links.push(l);
    const sh = new LabShell(net, pve.id); sh.exec('install proxmox');
    V.labAutoAddress(net);
    const r = web(net, log, 'Desktop', `https://${pve.ip}:8006`); ok(r.ok && r.ui === 'proxmox', `Proxmox UI opens from the desktop (${r.why || r.title})`);
    ok(!web(net, [], 'Desktop', `http://${pve.ip}:8006`).ok, 'plain http to :8006 is refused (HTTPS only)');
  },
  'first-vm'(net, log) {
    const sh = new LabShell(net, dev(net, 'pve').id); sh.exec('qm create 100 --name web --memory 2048 --cores 2'); sh.exec('qm start 100');
    V.labAutoAddress(net);
    const d = shell(net, log, 'Desktop'); ok(/Connected/.test(d.exec('ssh ubuntu@web.lan')), 'ssh web.lan');
  },
  docker(net, log) {
    const vm = wl(net, (w) => w.kind === 'vm').w;
    const sh = new LabShell(net, vm.id); sh.exec('sudo apt install docker.io'); sh.exec('docker run -d --name web -p 8080:80 nginx');
    ok(web(net, log, 'Desktop', `http://${vm.ip}:8080`).ok, 'nginx page opens');
  },
  pihole(net, log) {
    const vm = wl(net, (w) => w.kind === 'vm').w;
    new LabShell(net, vm.id).exec('docker run -d --name pihole -p 53:53/udp -p 80:80 pihole/pihole');
    dev(net, 'Router').dns = vm.ip;
    ok(web(net, log, 'Desktop', `http://${vm.ip}`).ui === 'pihole', 'Pi-hole admin page opens');
  },
  nas(net) {
    const nas = dev(net, 'nas'); L.hardware(nas).ram = 16; nas.os = 'truenas'; nas.pool = 'raidz1'; L.addWorkload(nas, { kind: 'docker', app: 'immich' }); V.labAutoAddress(net);
  },
  ups(net) {
    const u = dev(net, 'UPS'); for (const n of ['pve', 'nas', 'Router', 'Switch', 'ONT']) dev(net, n).ups = u.id;
    const st = M.evalMission(net, []); console.log('       ups600 runtime', Math.round(L.upsLoad(net, u).mins), 'min — goal met?', st.goals[1].ok);
    ok(!st.goals[1].ok, 'the 600 VA UPS is too small (the lesson makes you upgrade)');
    u.model = 'ups1500'; dev(net, 'pve').nut = u.id;
  },
  rack(net) { net.rack.model = 'r22'; for (const d of net.devices) delete d.rackU; L.autoRack(net); },
  media(net) { const pve = dev(net, 'pve'); const ct = L.addWorkload(pve, { kind: 'lxc', name: 'media', os: 'debian', cpu: 2, ram: 2, disk: 16 }); L.addWorkload(pve, { kind: 'docker', app: 'jellyfin', parent: ct.id }); V.labAutoAddress(net); },
  'iot-vlan'(net) { for (const d of net.devices.filter((x) => x.type === 'camera')) d.vlan = 20; const r = dev(net, 'Router'); r.vlans = [{ vlan: 20, ip: '192.168.20.1', prefix: 24 }]; V.labAutoAddress(net); r.fw = 'block 192.168.20.0/24 any'; },
  remote(net) {
    const vm = wl(net, (w) => w.kind === 'vm'); L.addWorkload(vm.d, { kind: 'docker', app: 'npm', parent: vm.w.id }); L.addWorkload(vm.d, { kind: 'docker', app: 'wireguard', parent: vm.w.id });
    dev(net, 'Router').forwards = `443 ${vm.w.ip}\n51820 ${vm.w.ip}`;
  },
  // budget challenges: the ★★★ builds
  'ch-pocket'(net) { net.rack = { model: 't10_4' }; const pi = add(net, 'pi', 'pi', { hw: { cpu: 'bcm2712', ram: 4, disks: [{ type: 'sd', gb: 32 }] } }); link(net, dev(net, 'Router'), pi); L.autoRack(net); V.labAutoAddress(net); },
  'ch-dns'(net) { net.rack = { model: 't10_4' }; for (const n of ['dns1', 'dns2']) { const pi = add(net, 'pi', n, { hw: { cpu: 'bcm2712', ram: 4, disks: [{ type: 'sd', gb: 32 }] }, pkgs: ['docker'] }); L.addWorkload(pi, { kind: 'docker', app: 'pihole' }); link(net, dev(net, 'Router'), pi); } L.autoRack(net); V.labAutoAddress(net); dev(net, 'Router').dns = dev(net, 'dns1').ip; },
  'ch-hyper'(net) { net.rack = { model: 't10_4' }; const sw = add(net, 'uswitch', 'sw'); const pve = add(net, 'minipc', 'pve', { os: 'proxmox', hw: { cpu: 'i5_8500t', ram: 32, disks: [{ type: 'nvme', gb: 1000 }] } }); for (let i = 0; i < 3; i++) L.addWorkload(pve, { kind: 'lxc', name: 'ct' + i, os: 'debian', cpu: 1, ram: 2, disk: 16 }); link(net, sw, pve); link(net, dev(net, 'Router'), sw); L.autoRack(net); V.labAutoAddress(net); },
  'ch-media'(net) { net.rack = { model: 't10_8' }; const sw = add(net, 'uswitch', 'sw'); const nas = add(net, 'nas', 'nas', { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] } }); L.addWorkload(nas, { kind: 'docker', app: 'jellyfin' }); link(net, sw, nas); link(net, dev(net, 'Router'), sw); L.autoRack(net); V.labAutoAddress(net); },
  'ch-quiet'(net) { net.rack = { model: 't10_8' }; const sw = add(net, 'uswitch', 'sw'); const pve = add(net, 'minipc', 'pve', { os: 'proxmox', hw: { cpu: 'n100', ram: 32, disks: [{ type: 'nvme', gb: 1000 }] } }); for (let i = 0; i < 2; i++) L.addWorkload(pve, { kind: 'lxc', name: 'ct' + i, os: 'debian', cpu: 1, ram: 2, disk: 16 }); const nas = add(net, 'nas', 'nas', { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'ssd', gb: 2000 }, { type: 'ssd', gb: 2000 }] } }); link(net, sw, pve); link(net, sw, nas); link(net, dev(net, 'Router'), sw); L.autoRack(net); V.labAutoAddress(net); },
  'ch-cupboard'(net) { net.rack = { model: 't10_12' }; const sw = add(net, 'switch10', 'sw'); for (const n of ['a', 'b', 'c']) { const d = add(net, 'minipc', n, { os: 'debian', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 500 }] } }); link(net, sw, d); } link(net, dev(net, 'Router'), sw); const u = add(net, 'ups', 'ups', { model: 'ups1000' }); for (const d of net.devices) if (L.isComputer(d) || d === sw) d.ups = u.id; L.autoRack(net); V.labAutoAddress(net); },
  'fix-dns'(net, log) {
    const d = shell(net, log, 'Desktop'); ok(/timed out/.test(d.exec('nslookup google.com')), 'nslookup shows the DNS server is not answering');
    const vm = wl(net, (w) => w.name === 'docker').w; new LabShell(net, vm.id).exec('docker start pihole');
  },
  'fix-ip'(net) { wl(net, (w) => w.name === 'web').w.ip = undefined; V.labAutoAddress(net); },
  'fix-port'(net) { wl(net, (w) => w.app === 'pihole').w.port = 8081; },
  'fix-oom'(net) { wl(net, (w) => w.name === 'apps').w.ram = 8; },
  'fix-vlan'(net) { dev(net, 'Router').vlans = [{ vlan: 30, ip: '192.168.30.1', prefix: 24 }]; V.labAutoAddress(net); },
  'fix-full'(net) { for (const x of L.hardware(dev(net, 'nas')).disks) if (x.type === 'hdd') x.gb = 4000; },
};

for (const m of M.MISSIONS) {
  const net = { devices: [], links: [] }, log = [];
  M.startMission(net, m.id);
  let st = M.evalMission(net, log);
  ok(!st.complete, `${m.id}: starts unsolved (${st.goals.filter((g) => g.ok).length}/${st.goals.length})`);
  if (m.kind === 'fix') ok(!st.goals.filter((g) => !g.event).every((g) => g.ok), `${m.id}: the fault is really there`);
  SOLVE[m.id](net, log);
  st = M.evalMission(net, log);
  ok(st.complete, `${m.id}: solvable — ${st.goals.filter((g) => !g.ok).map((g) => g.text).join('; ') || 'all goals met'}`);
  if (m.stretch) ok(st.stars === 3, `${m.id}: ★★★ reachable (£${st.spend} of £${m.budget}) ${st.stretch.filter((g) => !g.ok).map((g) => g.text).join('; ')}`);
  ok(!L.labIssues(net).concat(V.labNetIssues(net), N.netIssues(net)).some((i) => i.level === 'err'), `${m.id}: no errors after the fix ${L.labIssues(net).concat(V.labNetIssues(net), N.netIssues(net)).filter((i) => i.level === 'err').map((i) => i.msg).join(' | ')}`);
}
{
  const net = { devices: [], links: [] }; M.fullLab(net);
  const H = V.hosts(net), lap = H.find((h) => h.name === 'Laptop');
  const pve = dev(net, 'pve');
  ok(browse(net, lap, `https://pve.lan:8006`, H).ui === 'proxmox', 'browse by name: https://pve.lan:8006');
  ok(browse(net, lap, `http://${dev(net, 'Router').ip}`, H).ui === 'router', 'router admin page');
  ok(browse(net, lap, 'https://github.com', H).ui === 'internet', 'Internet site via NAT');
  const ph = wl(net, (w) => w.app === 'pihole').w; ph.blocking = false;
  ok(V.resolve(net, lap, 'doubleclick.net', V.hosts(net)).ip !== '0.0.0.0', 'Pi-hole blocking toggle off lets ads through');
  ok(!browse(net, lap, `http://${pve.ip}:9999`, H).ok, 'closed port → connection refused');
  const p = { done: { a: 100, b: 250 } }; const pi = M.progressInfo(p);
  ok(pi.xp === 350 && pi.name === 'Tinkerer', `progress: ${pi.xp} XP = ${pi.name}`);
}
if (fails) { console.log(`\n${fails} mission test(s) failed`); process.exit(1); }
console.log('\nAll mission tests passed');
