// Homelab simulator: hardware/OS checks, resources, storage, power + UPS, rack, the virtual network
// (DNS, VLANs, firewall rules) and the terminal driving all of it.
import * as N from '../src/ui/netmodel.js';
import * as L from '../src/ui/homelab.js';
import * as V from '../src/ui/labnet.js';
import { LabShell } from '../src/ui/labcli.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? '  ok ' : 'FAIL '} ${msg}`); if (!c) fails++; };

const dev = (id, type, x = {}) => ({ id, type, name: id, x: 0, y: 0, ...x });
function build() {
  const net = { devices: [dev('isp', 'internet'), dev('ont', 'modem'), dev('rt', 'router'), dev('sw', 'switch'), dev('pve', 'minipc'), dev('nas', 'nas'), dev('pc', 'pc'), dev('pi', 'pi'), dev('ups', 'ups', { model: 'ups1000' }), dev('cam', 'camera')], links: [] };
  const link = (a, b, media = 'cat6', len = 2) => { const A = net.devices.find((d) => d.id === a), B = net.devices.find((d) => d.id === b); const l = { id: `${a}-${b}`, a, b, media, len }; l.pa = N.freePort(net, A, media, B, l); l.pb = N.freePort(net, B, media, A, l); net.links.push(l); };
  link('isp', 'ont', 'os2', 800); link('ont', 'rt'); link('rt', 'sw'); link('sw', 'pve'); link('sw', 'nas'); link('sw', 'pc'); link('sw', 'pi'); link('sw', 'cam');
  net.devices.find((d) => d.id === 'rt').ip = '192.168.1.1';
  return net;
}
const D = (net, id) => net.devices.find((d) => d.id === id);

{
  const net = build();
  ok(N.NET_TYPES.minipc && N.NET_TYPES.ups, 'homelab device types join the network library');
  const pve = D(net, 'pve'), pi = D(net, 'pi');
  ok(L.osCheck(pve, 'proxmox').ok, 'Proxmox installs on an N100 mini PC');
  ok(!L.osCheck(pi, 'proxmox').ok && /ARM/.test(L.osCheck(pi, 'proxmox').errs[0]), 'Proxmox refuses the ARM Raspberry Pi');
  ok(!L.osCheck(pve, 'truenas').ok === false || L.osCheck(pve, 'truenas').errs.length === 0, 'TrueNAS check runs');
  L.hardware(D(net, 'nas')).ram = 4;
  ok(!L.osCheck(D(net, 'nas'), 'truenas').ok, 'TrueNAS needs 8 GB RAM');
  ok(!L.osCheck(pve, 'pfsense').ok === false, 'pfSense fits a 2-NIC mini PC');
  ok(L.osOf(D(net, 'pc')) === 'win11' && L.osOf(pve) === null, 'desktop PCs come with Windows, the mini PC is bare');

  pve.os = 'proxmox';
  ok(/LXC|VM/.test(L.canHost(pve, 'docker', null)), 'no Docker on the Proxmox host itself');
  const vm = L.addWorkload(pve, { kind: 'vm', name: 'docker-vm', os: 'ubuntu', cpu: 2, ram: 6, disk: 64 });
  ok(vm.vmid === 100, 'first VM gets VMID 100');
  const ph = L.addWorkload(pve, { kind: 'docker', app: 'pihole', parent: vm.id });
  ok(L.envPkgs(pve, vm.id).includes('docker'), 'adding a container installs Docker in the Ubuntu VM');
  L.addWorkload(pve, { kind: 'docker', app: 'immich', parent: vm.id });
  let r = L.resources(pve);
  ok(r.alloc > 7 && r.alloc < 8, `host RAM = Proxmox + the VM's 6 GB (${r.alloc.toFixed(2)} GB)`);
  ok(!L.labIssues(net).some((i) => i.level === 'err' && /pve/.test(i.msg)), 'pihole + immich fit a 6 GB VM');
  L.addWorkload(pve, { kind: 'docker', app: 'minecraft', parent: vm.id });
  ok(L.labIssues(net).some((i) => i.level === 'err' && /out of memory/.test(i.msg)), 'adding Minecraft overflows the VM RAM');
  L.removeWorkload(pve, L.apps(pve).find((w) => w.app === 'minecraft').id);
  L.addWorkload(pve, { kind: 'vm', name: 'big', os: 'win11', cpu: 4, ram: 12, disk: 100 });
  ok(L.labIssues(net).some((i) => i.level === 'err' && /RAM needed/.test(i.msg)), 'a 12 GB Windows VM on a 16 GB host does not fit next to the 6 GB VM');
  L.removeWorkload(pve, L.apps(pve).find((w) => w.name === 'big').id);
  L.addWorkload(pve, { kind: 'docker', app: 'npm', parent: vm.id });
  ok(L.labIssues(net).some((i) => /both want port 80/.test(i.msg)), 'Pi-hole and Nginx Proxy Manager clash on port 80');
  L.removeWorkload(pve, L.apps(pve).find((w) => w.app === 'npm').id);

  // storage
  const nas = D(net, 'nas'); L.hardware(nas).ram = 8; nas.os = 'truenas';
  L.hardware(nas).disks = [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }];
  nas.pool = 'raidz1'; ok(L.storage(nas).usable === 24000, 'RAID-Z1 of 4 × 8 TB = 24 TB usable');
  nas.pool = 'mirror'; ok(L.storage(nas).usable === 16000, 'two mirrors of 8 TB = 16 TB');
  nas.pool = 'raidz2'; ok(L.storage(nas).usable === 16000 && L.storage(nas).redundancy === 2, 'RAID-Z2 = 16 TB, survives two failures');
  nas.pool = 'single'; ok(L.labIssues(net).some((i) => /no redundancy/.test(i.msg)), 'a striped NAS pool is flagged');
  nas.pool = 'raidz1';
  L.hardware(nas).disks.push({ type: 'hdd', gb: 8000 });
  ok(L.labIssues(net).some((i) => /only 4 3.5-inch/.test(i.msg)), '5 HDDs do not fit a 4-bay NAS');
  L.hardware(nas).disks.pop();

  // power + UPS
  const p = L.power(pve);
  ok(p.idle > 8 && p.idle < 15, `N100 mini PC idles around 10 W (${p.idle.toFixed(1)} W)`);
  ok(L.power(D(net, 'pc')).idle > L.power(pve).idle, 'a desktop idles higher than a mini PC');
  for (const id of ['pve', 'nas', 'rt', 'sw', 'ont']) D(net, id).ups = 'ups';
  const u = L.upsLoad(net, D(net, 'ups'));
  ok(u.fed.length === 5 && u.w > 40 && u.w < 150, `UPS carries 5 devices, ${Math.round(u.w)} W`);
  ok(u.mins > 30 && u.mins < 200, `runtime ${Math.round(u.mins)} min on a 1000 VA UPS`);
  const t = L.labTotals(net);
  ok(t.month > 5 && t.month < 60 && t.gbp > 1000, `running cost £${t.month.toFixed(2)}/month, build £${Math.round(t.gbp)}`);

  // rack
  net.rack = { model: 'r12' };
  const n = L.autoRack(net);
  ok(n >= 3 && !L.rackIssues(net).length, `auto-rack places ${n} devices with no overlaps`);
  D(net, 'sw').rackU = D(net, 'nas').rackU;
  ok(L.rackIssues(net).some((i) => /overlaps/.test(i.msg)), 'overlapping rack units are reported');
  delete D(net, 'sw').rackU; L.autoRack(net);
  net.devices.push(dev('r2', 'rackserver', { rackU: 3 }));
  ok(L.rackIssues(net).some((i) => /too deep/.test(i.msg)), 'a 720 mm server does not fit a 600 mm wall cabinet');
  net.devices.pop();

  // ---------------------------------------------------------------- network simulation
  V.labAutoAddress(net);
  ok(N.validIp(vm.ip) && vm.ip.startsWith('192.168.1.'), `the VM gets a static LAN address (${vm.ip})`);
  const H = V.hosts(net);
  const pcH = H.find((h) => h.key === 'pc');
  let R = V.reach(net, pcH, vm.ip, { port: 80 });
  ok(R.ok && R.target.name === 'docker-vm', 'PC reaches Pi-hole\'s web UI in the VM');
  ok(!V.reach(net, pcH, vm.ip, { port: 9999 }).ok, 'closed port is refused');
  ok(V.resolve(net, pcH, 'google.com').ip === '142.250.187.206', 'google.com resolves through the router');
  ok(V.resolve(net, pcH, 'docker-vm.lan').ip === vm.ip, 'local names resolve (.lan)');
  ok(V.resolve(net, pcH, 'ads.google.com').ok && V.resolve(net, pcH, 'ads.google.com').ip !== '0.0.0.0', 'without Pi-hole ads resolve');
  D(net, 'rt').dns = vm.ip;
  ok(V.resolve(net, pcH, 'ads.google.com').ip === '0.0.0.0', 'with the router handing out Pi-hole, ad domains are blocked');
  ok(V.resolve(net, pcH, 'github.com').ok, 'and normal names still resolve through Pi-hole');
  ph.running = false;
  ok(!V.resolve(net, V.hosts(net).find((h) => h.key === 'pc'), 'github.com').ok, 'stopping Pi-hole breaks DNS for everyone');
  ok(V.labNetIssues(net).some((i) => /nothing there answers DNS/.test(i.msg)), '… and the check says why');
  ph.running = true;

  // VLAN + firewall
  const cam = D(net, 'cam'); cam.vlan = 20;
  D(net, 'rt').vlans = [{ vlan: 20, ip: '192.168.20.1', prefix: 24 }];
  V.labAutoAddress(net);
  ok(cam.ip.startsWith('192.168.20.') && cam.gw === '192.168.20.1', `camera on VLAN 20 gets ${cam.ip}`);
  let H2 = V.hosts(net);
  ok(V.reach(net, H2.find((h) => h.key === 'pc'), cam.ip, { port: 554 }).ok, 'PC reaches the camera RTSP across VLANs via the router');
  D(net, 'rt').fw = 'block 192.168.20.0/24 any\n';
  H2 = V.hosts(net);
  ok(!V.reach(net, H2.find((h) => h.key === 'cam'), '1.1.1.1').ok, 'firewall rule keeps the camera VLAN off the Internet');
  ok(V.reach(net, H2.find((h) => h.key === 'pc'), cam.ip, { port: 554 }).ok, 'but the PC can still view it');

  // ---------------------------------------------------------------- terminal
  let changes = 0;
  const sh = new LabShell(net, 'pc', { onChange: () => changes++ });
  ok(/Pinging google.com/.test(sh.exec('ping google.com')) && /Received = 4/.test(sh.exec('ping -n 4 google.com')), 'Windows ping to the Internet');
  ok(/192\.168\.1\./.test(sh.exec('ipconfig')), 'ipconfig shows the address');
  const out = sh.exec('ssh ubuntu@docker-vm');
  ok(/Connected/.test(out) && sh.prompt().startsWith('ubuntu@docker-vm'), 'ssh into the VM');
  ok(/pihole/.test(sh.exec('docker ps')), 'docker ps lists Pi-hole');
  ok(/port is already allocated/.test(sh.exec('docker run -d -p 80:80 nginx')), 'docker refuses a port that is taken');
  ok(/up on 8088/.test(sh.exec('docker run -d --name web -p 8088:80 nginx')) && changes > 0, 'docker run on a free port adds the container to the model');
  ok(/200 OK/.test(sh.exec('curl http://localhost:8088')), 'curl reaches it');
  ok(/permission denied|Permission denied/i.test(sh.exec('apt install samba')) && /Setting up samba/.test(sh.exec('sudo apt install samba')), 'apt needs sudo, then installs Samba');
  ok(L.apps(pve).some((w) => w.app === 'samba' && w.parent === vm.id), 'Samba is now a service in the VM');
  ok(/Mem:/.test(sh.exec('free -h')) && /nproc|^2$/.test(sh.exec('nproc')), 'free / nproc inside the VM');
  sh.exec('exit');
  ok(sh.prompt().startsWith('C:\\'), 'exit returns to the PC');
  const root = new LabShell(net, 'pve');
  ok(/docker-vm/.test(root.exec('qm list')), 'qm list on the Proxmox host');
  ok(/created/.test(root.exec('qm create 120 --name hass --memory 2048 --cores 2 --os haos')), 'qm create');
  ok(/cannot allocate memory/.test(root.exec('qm create 121 --name huge --memory 16384') && root.exec('qm start 121')), 'starting a VM bigger than free RAM fails');
  ok(/command not found/.test(root.exec('docker ps')), 'no Docker on the Proxmox host');
  const bare = new LabShell(net, 'pi'); D(net, 'pi').os = null;
  ok(/No bootable device/.test(bare.banner()), 'a machine without an OS boots to "no bootable device"');
  ok(/Installer stopped/.test(bare.exec('install proxmox')) && /Rebooting/.test(bare.exec('install rpios')) && D(net, 'pi').os === 'rpios', 'install refuses Proxmox on ARM, installs Raspberry Pi OS');
}

// every homelab part: sized, priced, powered, boots its default OS, sensible temperatures, fits where it should
{
  const T = await import('../src/ui/labthermal.js');
  const net = { devices: [], links: [], rack: { model: 'r22' } };
  let bad = [];
  for (const type of Object.keys(L.LAB_TYPES)) {
    const d = dev(type, type, type === 'ups' ? { model: 'ups1000' } : {}); net.devices.push(d);
    const dims = L.devDims(d), p = L.power(d);
    if (!(dims[0] > 0 && dims[1] > 0 && dims[2] > 0)) bad.push(`${type}: no size`);
    if (![p.idle, p.typ, p.max].every(Number.isFinite) || p.max < p.idle) bad.push(`${type}: power ${JSON.stringify(p)}`);
    if (L.isComputer(d)) {
      const hw = L.hardware(d), os = L.osOf(d) || 'debian';
      if (!L.CHASSIS[type].cpus.includes(hw.cpu)) bad.push(`${type}: default CPU not offered`);
      if (!T.COOLING[type]) bad.push(`${type}: no cooling model`);
      d.os = os; const chk = L.osCheck(d, os); if (!chk.ok) bad.push(`${type}: ${os} → ${chk.errs[0]}`);
    }
  }
  const S = T.steady(net, { load: 'stress' });
  for (const [id, x] of S.devs) if (!Number.isFinite(x.wall) || (x.temp != null && !(x.temp > 15 && x.temp < 110))) bad.push(`${id}: ${x.wall} W ${x.temp} °C`);
  ok(!bad.length, `all ${Object.keys(L.LAB_TYPES).length} homelab parts are complete ${bad.join('; ')}`);
  ok(L.rackUnits(D(net, 'storage4u')) === 4 && L.rackUnits(D(net, 'rack1u')) === 1 && L.rackable(D(net, 'fwbox')), 'rack sizes: 4U storage, 1U server, firewall box on a shelf');
  const ai = L.power(D(net, 'aitower')), sff = L.power(D(net, 'sff'));
  ok(ai.max > 250 && ai.max > sff.max * 2.5, `GPU adds to the AI workstation's power (${Math.round(ai.max)} W flat out)`);
  // fan tray lowers the rack air temperature
  const r = { devices: [dev('s', 'rack1u', { rackU: 10, os: 'proxmox' })], links: [], rack: { model: 'r12' }, env: { panels: 'closed' } };
  const hot = T.steady(r, { load: 'busy' }).rackAir; r.devices.push(dev('f', 'fantray', { rackU: 12 }));
  const cool = T.steady(r, { load: 'busy' }).rackAir;
  ok(cool < hot - 1, `a fan tray cools the closed rack (${hot.toFixed(1)} → ${cool.toFixed(1)} °C)`);
  // hard-drive variants share the 3.5-inch bays
  const s4 = D(net, 'storage4u'); ok(!L.labIssues({ devices: [s4], links: [] }).some((i) => /slot/.test(i.msg)), 'NAS hard drives (5400 rpm) go in the 3.5-inch bays');
  // a 10-inch rack takes the 10-inch UPS, not the 19-inch one
  const t = { devices: [dev('u', 'ups', { model: 'ups1000r10', rackU: 1 })], links: [], rack: { model: 't10_8' } };
  ok(!L.rackIssues(t).length, '10-inch rack UPS fits a 10-inch rack');
  t.devices[0].model = 'ups1500r'; ok(L.rackIssues(t).some((i) => /does not fit a 10-inch/.test(i.msg)), '19-inch rack UPS does not');
}

if (fails) { console.log(`\n${fails} homelab test(s) failed`); process.exit(1); }
console.log('\nAll homelab tests passed');
