// Guided homelab missions: lessons that build a lab step by step and break/fix scenarios that hand
// you a broken lab to diagnose. A mission's setup() writes a starting network; each goal is a live
// check over the network (state goals) or over what you did in the terminal / browser (event goals,
// which stay ticked once done). XP and levels are kept per viewer in localStorage.
import { spec, freePort, validIp, sameNet, tracePath } from './netmodel.js';
import { OSES, APPS, apps, osOf, isOn, addWorkload, storage, resources, upsLoad, labIssues, rackIssues, rackable, autoRack, hardware } from './homelab.js';
import { hosts, reach, resolve, labAutoAddress, labNetIssues, parseForwards } from './labnet.js';
import { labTotals, isComputer, CPUS, RACKS } from './homelab.js';
import { steady, bootPlan, envOf } from './labthermal.js';

// ================================================================ builder
let k = 0;
const id = (p) => `${p}${Date.now().toString(36)}${(k++).toString(36)}`;
export function builder(net) {
  net.devices = []; net.links = []; delete net.rack; delete net.mission;
  const D = (type, name, x, y, extra = {}) => { const d = { id: id('d'), type, name, x, y, ...extra }; if (spec(d).l3 && !d.ip) { d.ip = spec(d).ip; d.prefix = 24; } net.devices.push(d); return d; };
  const L = (a, b, extra = {}) => {
    const media = extra.media || ((spec(a).wan || spec(b).wan) ? 'os2' : (!a.ports && !spec(a).ports) || (!spec(b).ports) ? 'wifi' : 'cat6');
    const l = { id: id('l'), a: a.id, b: b.id, media, len: 2, ...extra };
    if (l.media !== 'wifi') { l.pa = freePort(net, a, l.media, b, l); l.pb = freePort(net, b, l.media, a, l); }
    net.links.push(l); return l;
  };
  return { D, L, net };
}
// internet → ONT → router → switch → desktop
function base(B, { poe = false } = {}) {
  const inet = B.D('internet', 'Internet', 0, -380, { isp: 500 }), ont = B.D('modem', 'ONT', 0, -270), rt = B.D('router', 'Router', 0, -170);
  const sw = B.D(poe ? 'poeswitch' : 'switch', 'Switch', 0, -40), desk = B.D('pc', 'Desktop', -460, 110);
  B.L(inet, ont, { len: 900 }); B.L(ont, rt); B.L(rt, sw); B.L(sw, desk, { len: 10 });
  return { inet, ont, rt, sw, desk };
}
const proxmox = (B, sw, extra = {}) => { const d = B.D('minipc', 'pve', -220, 110, { os: 'proxmox', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 1000 }] }, ...extra }); B.L(sw, d); return d; };
const dockerVm = (pve, { docker = true, name = 'docker' } = {}) => { const w = addWorkload(pve, { kind: 'vm', name, os: 'debian', cpu: 2, ram: 4, disk: 64, vmid: 100 }); if (docker) w.pkgs = ['docker']; return w; };

// the full example lab (also used by "Homelab example")
export function fullLab(net) {
  const B = builder(net), { rt, sw, desk } = base(B, { poe: true });
  const pve = B.D('minipc', 'pve', -220, 110, { os: 'proxmox', hw: { cpu: 'i5_12500', ram: 32, disks: [{ type: 'nvme', gb: 1000 }, { type: 'ssd', gb: 1000 }] } });
  const nas = B.D('nas', 'truenas', 0, 110, { os: 'truenas', pool: 'raidz1', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] } });
  const pi = B.D('pi', 'homeassistant', 200, 110, { os: 'haos', hw: { cpu: 'bcm2712', ram: 8, disks: [{ type: 'nvme', gb: 250 }] } });
  const cam1 = B.D('camera', 'Cam drive', 360, 110), cam2 = B.D('camera', 'Cam garden', 490, 110);
  const ap = B.D('ap', 'AP hall', 560, -20), lap = B.D('laptop', 'Laptop', 600, 180), ups = B.D('ups', 'UPS', -380, -200, { model: 'ups1000' });
  for (const x of [pve, nas, pi]) B.L(sw, x, { len: 1 });
  B.L(sw, cam1, { len: 25 }); B.L(sw, cam2, { len: 30 }); B.L(sw, ap, { len: 15 }); B.L(ap, lap, { media: 'wifi' });
  for (const x of [pve, nas, rt, sw, net.devices.find((d) => d.type === 'modem')]) x.ups = ups.id;
  pve.nut = ups.id;
  const dvm = addWorkload(pve, { kind: 'vm', name: 'docker', os: 'debian', cpu: 4, ram: 8, disk: 64, vmid: 100 });
  for (const a of ['pihole', 'vaultwarden', 'uptimekuma', 'homepage', 'npm', 'portainer']) { const w = addWorkload(pve, { kind: 'docker', app: a, parent: dvm.id }); if (a === 'npm') w.port = 8080; }
  const media = addWorkload(pve, { kind: 'lxc', name: 'media', os: 'debian', cpu: 4, ram: 4, disk: 32, vmid: 101 });
  addWorkload(pve, { kind: 'docker', app: 'jellyfin', parent: media.id });
  addWorkload(pve, { kind: 'vm', name: 'win11', os: 'win11', cpu: 4, ram: 8, disk: 80, vmid: 102, running: false });
  for (const a of ['immich', 'nextcloud', 'frigate']) addWorkload(nas, { kind: 'docker', app: a });
  pi.apps = [{ id: id('w'), kind: 'native', app: 'homeassistant', name: 'homeassistant', cpu: 0.2, ram: 1, disk: 10, running: true }];
  addWorkload(pi, { kind: 'addon', app: 'mosquitto' });
  addWorkload(pi, { kind: 'addon', app: 'zigbee2mqtt' });
  cam1.vlan = 20; cam2.vlan = 20;
  rt.vlans = [{ vlan: 20, ip: '192.168.20.1', prefix: 24 }];
  labAutoAddress(net);
  rt.fw = `# cameras may only talk to the NVR (Frigate on the NAS)\nallow 192.168.20.0/24 ${nas.ip}/32\nblock 192.168.20.0/24 any`;
  rt.dns = dvm.ip;
  net.rack = { model: 'r12' };
  autoRack(net);
  return { rt, sw, desk, pve, nas, pi, dvm };
}

// ================================================================ check helpers
export function ctxOf(net, log = []) {
  const H = hosts(net);
  const dev = (name) => net.devices.find((d) => d.name === name) || net.devices.find((d) => d.type === name);
  const host = (key) => H.find((h) => h.key === key);
  const hostOf = (name) => { const d = dev(name); return d && host(d.id); };
  const allWl = net.devices.flatMap((d) => apps(d).map((w) => ({ d, w })));
  const issues = () => [...labIssues(net), ...labNetIssues(net)];
  return { net, log, H, dev, host, hostOf, allWl, issues, ev: (f) => log.some(f) };
}
const running = (C, app) => C.allWl.find(({ d, w }) => w.app === app && w.running !== false && isOn(d) && (!w.parent || apps(d).find((p) => p.id === w.parent)?.running !== false));
const webOk = (C, from, pred) => C.ev((e) => e.type === 'web' && e.ok && (!from || e.from === C.dev(from)?.id) && pred(e));

// ================================================================ missions
// level: 1 beginner, 2 intermediate, 3 advanced; kind: lesson | fix
export const MISSIONS = [
  {
    id: 'first-server', kind: 'lesson', level: 1, xp: 100, title: 'Your first server',
    brief: 'A new mini PC (Intel N100, 16 GB, 1 TB NVMe) has arrived. Cable it up, install Proxmox VE and log in to its web interface from your desktop.',
    setup(net) { const B = builder(net); const { sw } = base(B); B.D('minipc', 'pve', -220, 110, { os: null }); labAutoAddress(net); void sw; },
    goals: [
      { text: 'Cable the mini PC to the switch', check: (C) => { const d = C.dev('pve'), r = C.dev('router'); return !!(d && r && tracePath(C.net, d.id, r.id)); } },
      { text: 'Install Proxmox VE on it', check: (C) => osOf(C.dev('pve')) === 'proxmox' },
      { text: 'Give it an IP address on the LAN', check: (C) => { const d = C.dev('pve'); return validIp(d.ip) && sameNet(d.ip, C.dev('router').ip, 24) && !!d.gw; } },
      { text: 'Open the Proxmox web UI from the Desktop (https://<ip>:8006)', event: true, check: (C) => webOk(C, 'Desktop', (e) => e.ui === 'proxmox') },
    ],
    hints: ['Drag from the mini PC\'s blue dot onto the switch.', 'Select the mini PC → Operating system → Proxmox VE 8. (Or open its terminal and type "install proxmox".)', 'Give it a fixed address. In pve\'s terminal: ip addr add 192.168.1.10/24 dev vmbr0, then ip route add default via 192.168.1.1 (or click Auto IP in the ribbon).', 'Select the Desktop → Open browser, then type https://192.168.1.10:8006 (use the mini PC\'s address).'],
    learn: 'Proxmox VE is a free hypervisor: one physical box runs many virtual machines and containers. You manage it from a browser on port 8006.',
  },
  {
    id: 'first-vm', kind: 'lesson', level: 1, xp: 100, title: 'Your first virtual machine',
    brief: 'Proxmox is running. Create an Ubuntu Server VM, start it and SSH into it from your desktop.',
    setup(net) { const B = builder(net); const { sw } = base(B); proxmox(B, sw); labAutoAddress(net); },
    goals: [
      { text: 'Create a Linux VM with at least 2 GB RAM', check: (C) => C.allWl.some(({ w }) => w.kind === 'vm' && OSES[w.os]?.fam === 'linux' && +w.ram >= 2) },
      { text: 'Start it', check: (C) => C.allWl.some(({ w }) => w.kind === 'vm' && w.running !== false) },
      { text: 'The VM has its own IP address', check: (C) => C.allWl.some(({ w }) => w.kind === 'vm' && validIp(w.ip)) },
      { text: 'SSH into the VM from the Desktop', event: true, check: (C) => C.ev((e) => e.type === 'ssh' && e.from === C.dev('Desktop').id && C.allWl.some(({ w }) => w.id === e.to && w.kind === 'vm')) },
    ],
    hints: ['Select pve → VMs, containers & apps → Add: Virtual machine → Ubuntu Server → Add. Or in the pve web UI use Create VM, or in its terminal: qm create 100 --name web --memory 2048 --cores 2', 'Click the ○ next to the VM (or qm start 100).', 'Give the VM an address: qm terminal 100, then ip addr add 192.168.1.20/24 dev ens18 and ip route add default via 192.168.1.1. (Or: sudo dhclient for a DHCP lease, the VM\'s IP address field, or Auto IP.)', 'Open the Desktop terminal and type: ssh ubuntu@<vm-ip> (or ssh <vm-name>.lan)'],
    learn: 'A VM is a whole computer in software, with its own kernel and a fixed share of RAM. Proxmox bridges it onto your LAN (vmbr0) so it gets its own address.',
  },
  {
    id: 'docker', kind: 'lesson', level: 1, xp: 120, title: 'Containers with Docker',
    brief: 'You have a Debian VM called "docker". Install Docker in it, run a web app container and open it from your desktop.',
    setup(net) { const B = builder(net); const { sw } = base(B); const pve = proxmox(B, sw); dockerVm(pve, { docker: false }); labAutoAddress(net); },
    goals: [
      { text: 'Install Docker in the VM', check: (C) => C.allWl.some(({ w }) => w.kind === 'vm' && (w.pkgs || []).includes('docker')) },
      { text: 'Run a container with a web page (e.g. Nginx, Uptime Kuma)', check: (C) => C.allWl.some(({ w }) => w.kind === 'docker' && w.running !== false && (APPS[w.app]?.ports || []).some(([, pr, what]) => pr === 'tcp' && /web|HTTP|admin|dashboard/.test(what))) },
      { text: 'Open it in the Desktop\'s browser', event: true, check: (C) => webOk(C, 'Desktop', (e) => C.allWl.some(({ w }) => w.id === e.to && w.kind === 'vm')) },
    ],
    hints: ['Terminal on the docker VM (">_" next to it under pve): sudo apt install docker.io', 'docker run -d --name web -p 8080:80 nginx', 'Desktop → Open browser → http://<vm-ip>:8080'],
    learn: 'A container packages one app with its libraries. Many containers share the VM\'s kernel; "-p 8080:80" publishes the app\'s port 80 on the VM\'s port 8080 — two apps cannot publish the same port.',
  },
  {
    id: 'pihole', kind: 'lesson', level: 1, xp: 150, title: 'Block ads for the whole house',
    brief: 'Run Pi-hole and make every device on the network use it for DNS, so ad and tracker domains stop resolving.',
    setup(net) { const B = builder(net); const { sw } = base(B); const pve = proxmox(B, sw); dockerVm(pve); labAutoAddress(net); },
    goals: [
      { text: 'Run Pi-hole (or AdGuard Home)', check: (C) => !!(running(C, 'pihole') || running(C, 'adguard')) },
      { text: 'Make the router hand it out as the DNS server', check: (C) => { const r = C.dev('router'), D = r.dns && C.H.find((h) => h.ip === r.dns); return !!D && D.services.some((s) => APPS[s.app]?.dns === 'block'); } },
      { text: 'From the Desktop, ads.google.com is blocked (0.0.0.0)', check: (C) => resolve(C.net, C.hostOf('Desktop'), 'ads.google.com', C.H).ip === '0.0.0.0' },
      { text: '…and normal sites still resolve', check: (C) => resolve(C.net, C.hostOf('Desktop'), 'github.com', C.H).ok },
    ],
    hints: ['In the docker VM: docker run -d --name pihole -p 53:53/udp -p 80:80 pihole/pihole — or add it from the VM\'s row under pve.', 'Tell DHCP to hand out Pi-hole as DNS. Router terminal: dhcp dns <docker VM ip>. (Or Router → Router services → DNS for DHCP, or the router\'s admin page.) A device with DNS set by hand needs it changed itself: echo "nameserver <ip>" | sudo tee /etc/resolv.conf', 'Desktop terminal: nslookup ads.google.com', 'If the lookup times out, is the Pi-hole container running?'],
    learn: 'DHCP tells every device which DNS server to use. Point it at Pi-hole and it answers 0.0.0.0 for known ad domains — but if Pi-hole goes down, nobody can resolve anything.',
  },
  {
    id: 'nas', kind: 'lesson', level: 2, xp: 150, title: 'Build a NAS',
    brief: 'A 4-bay NAS with three 8 TB drives. Install TrueNAS, build a pool that survives a disk failure and run Immich for photos.',
    setup(net) { const B = builder(net); const { sw } = base(B); const nas = B.D('nas', 'nas', 0, 110, { os: null, hw: { cpu: 'n100', ram: 4, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] } }); B.L(sw, nas); labAutoAddress(net); },
    goals: [
      { text: 'Install TrueNAS SCALE', check: (C) => osOf(C.dev('nas')) === 'truenas' },
      { text: 'Data pool survives a disk failure', check: (C) => storage(C.dev('nas')).redundancy >= 1 && !storage(C.dev('nas')).err },
      { text: 'At least 16 TB usable', check: (C) => storage(C.dev('nas')).usable >= 16000 },
      { text: 'Immich is running', check: (C) => !!running(C, 'immich') },
      { text: 'No resource problems on the NAS', check: (C) => !C.issues().some((i) => i.level === 'err' && i.ids.includes(C.dev('nas').id)) },
    ],
    hints: ['TrueNAS needs 8 GB RAM — upgrade the NAS under Hardware first.', 'Three disks: RAID-Z1 gives two disks of space and survives one failure.', 'Mirror on 3 disks only gives 8 TB — RAID-Z1 gives 16 TB.', 'Add → Docker app → Immich. Immich wants ~4 GB RAM, so 8 GB may be tight.'],
    learn: 'RAID-Z1 stripes data with one disk of parity: lose any one disk and nothing is lost. RAID is not a backup — keep a copy elsewhere.',
  },
  {
    id: 'ups', kind: 'lesson', level: 2, xp: 120, title: 'Ride out a power cut',
    brief: 'A small 600 VA UPS is on the desk. Put the server, NAS and network gear on battery, make sure it runs at least 45 minutes and shuts things down cleanly.',
    setup(net) { const B = builder(net); const { sw } = base(B); const pve = proxmox(B, sw); const nas = B.D('nas', 'nas', 0, 110, { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] } }); B.L(sw, nas); B.D('ups', 'UPS', -380, -200, { model: 'ups600' }); dockerVm(pve); labAutoAddress(net); },
    goals: [
      { text: 'pve, nas, Router, Switch and ONT run from the UPS', check: (C) => ['pve', 'nas', 'Router', 'Switch', 'ONT'].every((n) => C.dev(n)?.ups) },
      { text: 'At least 45 minutes on battery', check: (C) => { const u = C.dev('ups'); return u && upsLoad(C.net, u).mins >= 45; } },
      { text: 'Not overloaded', check: (C) => { const u = C.dev('ups'); return u && upsLoad(C.net, u).peak <= upsLoad(C.net, u).model.w; } },
      { text: 'A server runs NUT to shut down cleanly', check: (C) => C.net.devices.some((d) => d.nut) },
    ],
    hints: ['Select each device → Power → Powered from: UPS.', 'Check the UPS panel: if runtime is short, pick a bigger model (UPS → Model).', 'Peak load counts every device at full power.', 'UPS → NUT server: pve.'],
    learn: 'Runtime falls faster than linearly with load. NUT (Network UPS Tools) watches the UPS over USB and tells servers to shut down before the battery dies.',
  },
  {
    id: 'rack', kind: 'lesson', level: 2, xp: 100, title: 'Rack it up',
    brief: 'You bought a used 2U rack server (720 mm deep), a switch and a patch panel. Choose a rack they actually fit in and mount everything.',
    setup(net) { const B = builder(net); const { sw, rt } = base(B); const srv = B.D('rackserver', 'r730', 220, 110, { os: 'proxmox' }); B.L(sw, srv); const pp = B.D('patch', 'Patch panel', 240, -120); void pp; void rt; B.D('ups', 'UPS', -380, -200, { model: 'ups1500r' }); labAutoAddress(net); net.rack = { model: 'r9' }; },
    goals: [
      { text: 'Every rack-mountable device is in the rack', check: (C) => C.net.rack?.model && C.net.devices.filter((d) => rackable(d) && !spec(d).wan).every((d) => d.rackU) },
      { text: 'Nothing overlaps and everything fits (depth!)', check: (C) => C.net.rack?.model && !rackIssues(C.net).length },
    ],
    hints: ['Open Rack & power from the ribbon.', 'The server is 720 mm deep: a 450 mm wall cabinet will not take it. Try the 22U floor rack.', 'Auto-place puts switches at the top and the heavy UPS at the bottom.'],
    learn: 'Measure depth, not just height: rack servers need 800 mm+ racks. Heavy kit (UPS, servers) goes at the bottom.',
  },
  {
    id: 'media', kind: 'lesson', level: 2, xp: 120, title: 'Media server for the TV',
    brief: 'Run Jellyfin in an LXC container on Proxmox and make sure the living-room TV (on Wi-Fi) can reach it.',
    setup(net) { const B = builder(net); const { sw } = base(B); proxmox(B, sw); const ap = B.D('ap', 'AP lounge', 360, 20); B.L(sw, ap, { len: 12 }); const tv = B.D('tv', 'TV', 420, 160); B.L(ap, tv, { media: 'wifi' }); labAutoAddress(net); },
    goals: [
      { text: 'An LXC container is running on pve', check: (C) => C.allWl.some(({ w }) => w.kind === 'lxc' && w.running !== false) },
      { text: 'Jellyfin runs inside it', check: (C) => C.allWl.some(({ d, w }) => w.app === 'jellyfin' && w.running !== false && apps(d).find((p) => p.id === w.parent)?.kind === 'lxc') },
      { text: 'The TV can reach Jellyfin on port 8096', check: (C) => { const j = C.allWl.find(({ w }) => w.app === 'jellyfin'); if (!j) return false; const ip = apps(j.d).find((p) => p.id === j.w.parent)?.ip || j.d.ip; return reach(C.net, C.hostOf('TV'), ip, { port: 8096 }, C.H).ok; } },
    ],
    hints: ['pve → Add: LXC container (Debian). Or in pve\'s terminal: pct create 101 local:vztmpl/debian-12 --hostname media --memory 2048 --rootfs local-lvm:16', 'Add → Docker app → Jellyfin, Run on: in media (Docker gets installed for you).', 'Containers need an IP: pct enter 101, then ip addr add 192.168.1.21/24 dev eth0 and ip route add default via 192.168.1.1 (or pct set 101 --net0 name=eth0,ip=192.168.1.21/24, or Auto IP).'],
    learn: 'LXC containers share the host kernel: far lighter than a VM, great for Linux services. The N100\'s iGPU can transcode video for Jellyfin.',
  },
  {
    id: 'iot-vlan', kind: 'lesson', level: 3, xp: 200, title: 'Lock down the cameras',
    brief: 'Cheap IP cameras phone home. Put them on their own VLAN, give the router an interface there, and block them from the Internet — while the NVR on the NAS can still record them.',
    setup(net) { const B = builder(net); const { sw } = base(B, { poe: true }); const nas = B.D('nas', 'nas', 0, 110, { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] } }); B.L(sw, nas); addWorkload(nas, { kind: 'docker', app: 'frigate' }); for (const [i, n] of ['Cam door', 'Cam yard'].entries()) B.L(sw, B.D('camera', n, 260 + i * 140, 110), { len: 20 }); labAutoAddress(net); },
    goals: [
      { text: 'Both cameras are on a separate VLAN', check: (C) => { const c = C.net.devices.filter((d) => d.type === 'camera'); return c.length === 2 && c.every((d) => +d.vlan > 1) && +c[0].vlan === +c[1].vlan; } },
      { text: 'The router has an interface on that VLAN and the cameras have addresses in it', check: (C) => { const c = C.net.devices.filter((d) => d.type === 'camera'), r = C.dev('router'); const f = (r.vlans || []).find((x) => +x.vlan === +c[0]?.vlan); return !!f && c.every((d) => validIp(d.ip) && sameNet(d.ip, f.ip, +f.prefix || 24)); } },
      { text: 'Cameras cannot reach the Internet', check: (C) => C.net.devices.filter((d) => d.type === 'camera').every((d) => { const h = C.host(d.id); return h?.ip && !reach(C.net, h, '1.1.1.1', {}, C.H).ok; }) },
      { text: 'The NAS (Frigate) can still pull their video (RTSP 554)', check: (C) => C.net.devices.filter((d) => d.type === 'camera').every((d) => d.ip && reach(C.net, C.hostOf('nas'), d.ip, { port: 554 }, C.H).ok) },
    ],
    hints: ['Put the camera ports on VLAN 20. Switch terminal: vlan access "Cam door" 20 (and Cam yard). Or select each camera → VLAN = 20.', 'Router terminal: ip addr add 192.168.20.1/24 dev br-lan.20. Then give each camera an address in its own terminal: ip addr add 192.168.20.10/24 dev eth0 and ip route add default via 192.168.20.1 (or Auto IP).', 'Router terminal: fw add block 192.168.20.0/24 any (or Router → Firewall rules).', 'Rules are first-match: the cameras only need to answer the NAS — the NAS starts the connection, so a block on the camera subnet as source does not stop it.'],
    learn: 'VLANs split one switch into separate networks; the router (with its firewall) decides what may cross between them.',
  },
  {
    id: 'remote', kind: 'lesson', level: 3, xp: 200, title: 'Safe remote access',
    brief: 'Someone forwarded the Proxmox UI and SSH to the Internet. Replace that with a reverse proxy for web apps and WireGuard for admin access.',
    setup(net) { const B = builder(net); const { sw, rt } = base(B); const pve = proxmox(B, sw); const vm = dockerVm(pve); addWorkload(pve, { kind: 'docker', app: 'vaultwarden', parent: vm.id }); labAutoAddress(net); rt.forwards = `8006 ${pve.ip}\n22 ${pve.ip}`; },
    goals: [
      { text: 'No dangerous port forwards (Proxmox UI, SSH, RDP, SMB, databases)', check: (C) => !parseForwards(C.dev('router').forwards).some((f) => [22, 3389, 445, 8006, 3306, 5432].includes(f.toPort)) },
      { text: 'Nginx Proxy Manager (or Traefik) runs on 80/443', check: (C) => C.allWl.some(({ w }) => ['npm', 'traefik'].includes(w.app) && w.running !== false && !w.port) },
      { text: 'Port 443 is forwarded to the proxy', check: (C) => parseForwards(C.dev('router').forwards).some((f) => f.port === 443 && C.H.find((h) => h.ip === f.to)?.services.some((s) => ['npm', 'traefik'].includes(s.app) && s.port === f.toPort)) },
      { text: 'WireGuard runs, with UDP 51820 forwarded to it', check: (C) => parseForwards(C.dev('router').forwards).some((f) => f.port === 51820 && C.H.find((h) => h.ip === f.to)?.services.some((s) => s.app === 'wireguard')) },
    ],
    hints: ['Router terminal: portfwd list, then portfwd del N for the 8006 and 22 lines. (Or Router → Router services → Port forwards.)', 'Add Nginx Proxy Manager in the docker VM (its default ports are 80, 443 and 81).', 'Router terminal: portfwd add 443 <docker VM ip>.', 'Add WireGuard (wg-easy), then portfwd add 51820 <its ip>.'],
    learn: 'Only expose what must be public, through one hardened entry point. Admin interfaces stay behind a VPN.',
  },
  // ------------------------------------------------------------ break / fix
  {
    id: 'fix-dns', kind: 'fix', level: 1, xp: 150, title: 'The Internet is down!',
    brief: '"Nothing loads!" says everyone at home. Ping 1.1.1.1 works from the Desktop, but websites do not. Find out why and fix it.',
    setup(net) { fullLab(net); const ph = net.devices.flatMap((d) => apps(d)).find((w) => w.app === 'pihole'); ph.running = false; },
    goals: [
      { text: 'Diagnose: run a DNS lookup on the Desktop (nslookup google.com)', event: true, check: (C) => C.ev((e) => e.type === 'dns' && e.from === C.dev('Desktop').id) },
      { text: 'Fix: google.com resolves on the Desktop again', check: (C) => resolve(C.net, C.hostOf('Desktop'), 'google.com', C.H).ok },
      { text: '…and ads are still blocked', check: (C) => resolve(C.net, C.hostOf('Desktop'), 'doubleclick.net', C.H).ip === '0.0.0.0' },
    ],
    hints: ['nslookup tells you which DNS server it asked.', 'Which machine has that address? What runs on it?', 'DNS is down, so names like docker.lan won\'t work — use the IP: ssh ubuntu@192.168.1.20 (or select the VM and Open terminal), then docker ps -a and docker start pihole.'],
    learn: 'If IPs work but names do not, it is DNS. One Pi-hole is a single point of failure — many people run two.',
  },
  {
    id: 'fix-ip', kind: 'fix', level: 1, xp: 150, title: 'Server vanished',
    brief: 'After someone "tidied up" the network settings, the web server VM can no longer be reached from the Desktop.',
    setup(net) { const B = builder(net); const { sw } = base(B); const pve = proxmox(B, sw); const vm = dockerVm(pve, { name: 'web' }); addWorkload(pve, { kind: 'docker', app: 'nginx', parent: vm.id }); labAutoAddress(net); vm.ip = '192.168.2.50'; },
    goals: [
      { text: 'The Desktop can open the web server on port 80', check: (C) => { const w = C.allWl.find(({ w }) => w.name === 'web'); return !!w && validIp(w.w.ip) && reach(C.net, C.hostOf('Desktop'), w.w.ip, { port: 80 }, C.H).ok; } },
    ],
    hints: ['From the Desktop: ping the web VM. What does the explanation say?', 'Compare the VM\'s address with the LAN (192.168.1.0/24).', 'Fix it in the VM\'s own terminal (pve → qm terminal 100): sudo ip addr flush dev ens18, sudo ip addr add 192.168.1.50/24 dev ens18, sudo ip route add default via 192.168.1.1. Or use nmcli / netplan, the IP address field, or Auto IP.'],
    learn: 'Two devices only talk directly when they are in the same subnet; otherwise traffic must go via a router that has an interface in both.',
  },
  {
    id: 'fix-port', kind: 'fix', level: 1, xp: 150, title: 'Container will not start',
    brief: 'You added Nginx Proxy Manager next to Pi-hole and now one of them is broken.',
    setup(net) { const B = builder(net); const { sw, rt } = base(B); const pve = proxmox(B, sw); const vm = dockerVm(pve); addWorkload(pve, { kind: 'docker', app: 'pihole', parent: vm.id }); addWorkload(pve, { kind: 'docker', app: 'npm', parent: vm.id }); labAutoAddress(net); rt.dns = vm.ip; },
    goals: [
      { text: 'No port clashes', check: (C) => !C.issues().some((i) => /both want port|already used by/.test(i.msg)) },
      { text: 'Pi-hole and the proxy both running', check: (C) => !!running(C, 'pihole') && !!running(C, 'npm') },
    ],
    hints: ['Check list on the right, or docker ps in the VM.', 'Both want port 80. Pi-hole\'s web admin can move — or move the proxy\'s admin.', 'Click the app under pve and change its Host port (e.g. Pi-hole admin → 8081).'],
    learn: 'Only one program can listen on a port per address. Reverse proxies need 80/443, so move other web UIs elsewhere.',
  },
  {
    id: 'fix-oom', kind: 'fix', level: 2, xp: 150, title: 'Photos keep crashing',
    brief: 'Immich restarts every few minutes and the photos app is unusable.',
    setup(net) { const B = builder(net); const { sw } = base(B); const pve = proxmox(B, sw); const vm = addWorkload(pve, { kind: 'vm', name: 'apps', os: 'ubuntu', cpu: 2, ram: 3, disk: 128, vmid: 100 }); vm.pkgs = ['docker']; for (const a of ['immich', 'nextcloud']) addWorkload(pve, { kind: 'docker', app: a, parent: vm.id }); labAutoAddress(net); },
    goals: [
      { text: 'No out-of-memory errors', check: (C) => !C.issues().some((i) => /out of memory|RAM needed/.test(i.msg)) },
      { text: 'Immich and Nextcloud still running', check: (C) => !!running(C, 'immich') && !!running(C, 'nextcloud') },
    ],
    hints: ['ssh into the VM and run free -h.', 'The VM\'s apps need more RAM than it has.', 'Click the VM under pve and raise its RAM (the host has 16 GB).'],
    learn: 'A VM\'s RAM is a hard limit: when apps need more, Linux kills one (the OOM killer). LXC/Docker limits work the same way.',
  },
  {
    id: 'fix-vlan', kind: 'fix', level: 3, xp: 200, title: 'Camera offline',
    brief: 'The door camera was moved to VLAN 30 "for security". Now the NVR cannot see it at all.',
    setup(net) { const B = builder(net); const { sw } = base(B, { poe: true }); const nas = B.D('nas', 'nas', 0, 110, { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 4000 }, { type: 'hdd', gb: 4000 }] } }); B.L(sw, nas); addWorkload(nas, { kind: 'docker', app: 'frigate' }); const cam = B.D('camera', 'Cam door', 260, 110); B.L(sw, cam, { len: 20 }); labAutoAddress(net); cam.vlan = 30; },
    goals: [
      { text: 'The camera stays on VLAN 30', check: (C) => +C.dev('Cam door').vlan === 30 },
      { text: 'The NAS can pull its video (RTSP 554)', check: (C) => { const c = C.dev('Cam door'); return validIp(c.ip) && reach(C.net, C.hostOf('nas'), c.ip, { port: 554 }, C.H).ok; } },
    ],
    hints: ['From the NAS terminal: nc -zv <camera ip> 554 — read the explanation.', 'A VLAN needs a router interface with its own subnet.', 'Router terminal: ip addr add 192.168.30.1/24 dev br-lan.30. Then in the camera\'s terminal: ip addr add 192.168.30.10/24 dev eth0 and ip route add default via 192.168.30.1 (or Auto IP).'],
    learn: 'Moving a device to a VLAN moves it to a different network: it needs an address in that VLAN\'s subnet and a gateway there.',
  },
  {
    id: 'fix-full', kind: 'fix', level: 2, xp: 150, title: 'NAS is full',
    brief: 'Frigate recordings and Immich filled the NAS. Make room without deleting the apps.',
    setup(net) { const B = builder(net); const { sw } = base(B); const nas = B.D('nas', 'nas', 0, 110, { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 1000 }, { type: 'hdd', gb: 1000 }] } }); B.L(sw, nas); for (const a of ['frigate', 'immich']) addWorkload(nas, { kind: 'docker', app: a }); apps(nas)[0].disk = 900; apps(nas)[1].disk = 400; labAutoAddress(net); },
    goals: [
      { text: 'Enough usable disk space', check: (C) => { const r = resources(C.dev('nas')); return r.disk <= r.store.total; } },
      { text: 'The pool still survives a disk failure', check: (C) => storage(C.dev('nas')).redundancy >= 1 },
      { text: 'Frigate and Immich still installed', check: (C) => ['frigate', 'immich'].every((a) => C.allWl.some(({ w }) => w.app === a)) },
    ],
    hints: ['df -h on the NAS shows the pool.', 'Swap the 1 TB disks for bigger ones — under Hardware → Disks.', 'Changing the pool to "single" would make room but loses protection.'],
    learn: 'With ZFS you grow a mirror by replacing each disk with a bigger one in turn. Keep pools under ~80 % full.',
  },
];

// ================================================================ budget challenges (3D rack)
// Start from the ISP kit on the desk (Internet, ONT, router — already owned, not counted), pick a
// rack and buy parts within the budget. Pass = every goal; ★★ / ★★★ = the stretch targets.
const chSetup = (room) => (net) => { const B = builder(net); const inet = B.D('internet', 'Internet', 0, -380, { isp: 500 }), ont = B.D('modem', 'ONT', 0, -270, { kit: true }), rt = B.D('router', 'Router', 0, -170, { kit: true }); B.L(inet, ont, { len: 900 }); B.L(ont, rt); labAutoAddress(net); net.env = { room, load: 'auto', dist: 1 }; };
export const spendOf = (net) => Math.round(labTotals(net).gbp - (net.mission?.base || 0));
const spend = (C) => spendOf(C.net);
const simAt = (C, load, dist) => { const k = `${load}|${dist}`; return ((C._s ||= {})[k] ||= steady(C.net, { load, dist: dist ?? 1, room: missionById(C.net.mission?.id)?.room || envOf(C.net).room })); };
const rackOk = (C) => !!C.net.rack?.model && !rackIssues(C.net).length;
const tenInch = (C) => RACKS[C.net.rack?.model]?.w === 10;
const boots = (d) => bootPlan(d).kind === 'ok';
const online = (C, d) => { const h = C.host(d.id); return !!h && !!d.ip && reach(C.net, h, '1.1.1.1', {}, C.H).ok; };
const racked = (C, pred = () => true) => C.net.devices.filter((d) => d.rackU && isComputer(d) && pred(d));
const rackW = (C, load) => { const S = simAt(C, load); return C.net.devices.filter((d) => d.rackU).reduce((s, d) => s + (S.devs.get(d.id)?.wall || 0), 0); };
const cool = (C, load) => !simAt(C, load).throttled.length;
const runningApp = (C, list, pred = () => true) => C.allWl.filter(({ d, w }) => list.includes(w.app) && w.running !== false && isOn(d) && boots(d) && pred(d, w));
const appHost = (C, list) => runningApp(C, list).map(({ d }) => d);
const qsync = (d) => /Quick Sync/.test(CPUS[hardware(d)?.cpu]?.igpu || '');
const CHALLENGES = [
  {
    id: 'ch-pocket', kind: 'challenge', level: 1, xp: 120, budget: 220, room: 'bedroom', title: 'Pocket server',
    brief: 'Your first rack: a single Raspberry Pi 5 in a 10-inch mini rack, wired up and online. It lives in a bedroom, so keep it quiet.',
    setup: chSetup('bedroom'),
    goals: [
      { text: 'A 10-inch rack with everything fitting', check: (C) => tenInch(C) && rackOk(C) },
      { text: 'A Raspberry Pi in the rack that boots an OS', check: (C) => racked(C, (d) => d.type === 'pi' && boots(d)).length >= 1 },
      { text: 'Cabled up and reaching the Internet', check: (C) => racked(C, (d) => d.type === 'pi').some((d) => online(C, d)) },
      { text: 'Spend ≤ £220', check: (C) => spend(C) <= 220 },
    ],
    stretch: [
      { text: '★★ The rack idles under 12 W', check: (C) => rackW(C, 'idle') < 12 },
      { text: '★★★ Spend ≤ £190', check: (C) => spend(C) <= 190 },
    ],
    hints: ['Choose a 10-inch rack in the top bar of the 3D view.', 'Pick "Raspberry Pi 5" on the left, then click a free rack unit. Its disk and OS are in the properties panel (a 32 GB microSD is enough).', 'Drag from the Pi\'s port to a free port on the router — or add a small switch and use Auto-cable. Skipping the switch saves money for ★★★.'],
    learn: 'A Pi 5 idles around 3 W at the wall: a whole year of running costs less than a takeaway. 4 GB is plenty for DNS, small containers and Home Assistant.',
  },
  {
    id: 'ch-dns', kind: 'challenge', level: 1, xp: 150, budget: 350, room: 'living', title: 'Two of everything',
    brief: 'Ad blocking for the whole house that survives one box rebooting: two Pis, each running Pi-hole (or AdGuard Home), and the router handing one out as DNS.',
    setup: chSetup('living'),
    goals: [
      { text: 'Two machines in the rack running an ad blocker', check: (C) => new Set(appHost(C, ['pihole', 'adguard']).filter((d) => d.rackU).map((d) => d.id)).size >= 2 },
      { text: 'Both are online', check: (C) => { const H = [...new Set(appHost(C, ['pihole', 'adguard']).filter((d) => d.rackU))]; return H.length >= 2 && H.every((d) => online(C, d)); } },
      { text: 'The router gives out one of them as DNS', check: (C) => { const r = C.dev('Router'); return runningApp(C, ['pihole', 'adguard']).some(({ d, w }) => r?.dns && (r.dns === d.ip || r.dns === w.ip || r.dns === C.allWl.find((x) => x.w.id === w.parent)?.w.ip)); } },
      { text: 'Spend ≤ £350', check: (C) => spend(C) <= 350 },
    ],
    stretch: [
      { text: '★★ Rack under 25 W even when busy', check: (C) => rackW(C, 'busy') < 25 },
      { text: '★★★ Spend ≤ £290', check: (C) => spend(C) <= 290 },
    ],
    hints: ['Two Pis + a small switch in a 10-inch rack. Pi OS can run Docker: add Pi-hole under VMs, containers & apps.', 'Plug both in, then point DNS at one Pi: router terminal dhcp dns <pi ip> (or select the router → DNS server). Want fixed addresses? In each Pi\'s terminal: sudo nmcli con mod "Wired connection 1" ipv4.method manual ipv4.addresses 192.168.1.11/24 ipv4.gateway 192.168.1.1, then sudo nmcli con up "Wired connection 1".', 'Smaller RAM (4 GB) and microSD cards keep the cost down.'],
    learn: 'Clients are given a primary and a secondary DNS server; with two blockers a reboot or SD-card failure no longer takes the whole house offline.',
  },
  {
    id: 'ch-hyper', kind: 'challenge', level: 2, xp: 200, budget: 650, room: 'office', title: 'Hypervisor on a shelf',
    brief: 'One small, efficient box that runs everything: Proxmox with room for VMs and containers, cool enough to never throttle when it works hard.',
    setup: chSetup('office'),
    goals: [
      { text: 'A mini PC in the rack running Proxmox with ≥ 32 GB RAM', check: (C) => racked(C, (d) => d.type === 'minipc' && osOf(d) === 'proxmox' && boots(d) && hardware(d).ram >= 32).length >= 1 },
      { text: 'At least 3 VMs / LXC containers on it', check: (C) => racked(C, (d) => osOf(d) === 'proxmox').some((d) => apps(d).filter((w) => w.kind === 'vm' || w.kind === 'lxc').length >= 3) },
      { text: 'Online through a switch', check: (C) => racked(C, (d) => osOf(d) === 'proxmox').some((d) => online(C, d)) },
      { text: 'No thermal throttling when busy', check: (C) => cool(C, 'busy') },
      { text: 'Spend ≤ £650', check: (C) => spend(C) <= 650 },
    ],
    stretch: [
      { text: '★★ The rack idles under 20 W', check: (C) => rackW(C, 'idle') < 20 },
      { text: '★★★ Quieter than 32 dB(A) at 1 m when busy', check: (C) => simAt(C, 'busy').noise < 32 },
    ],
    hints: ['A mini PC with an i5-8500T or N305 goes on a 10-inch rack shelf.', 'A hungry desktop CPU in a mini PC throttles when busy — pick a T-series or N-series chip.', 'Add VMs/LXC under VMs, containers & apps.'],
    learn: 'Used 1-litre business PCs (35 W T-series CPUs) are the classic homelab hypervisor: quiet, 5–10 W idle, and cheap on the second-hand market.',
  },
  {
    id: 'ch-media', kind: 'challenge', level: 2, xp: 200, budget: 900, room: 'living', title: 'Quick Sync cinema',
    brief: 'A media server for the living room: Jellyfin or Plex with hardware transcoding, and at least 8 TB of storage that survives a dead drive.',
    setup: chSetup('living'),
    goals: [
      { text: 'Jellyfin or Plex running on a CPU with Quick Sync', check: (C) => runningApp(C, ['jellyfin', 'plex'], (d) => qsync(d)).length >= 1 },
      { text: '≥ 8 TB usable storage with redundancy, in the rack', check: (C) => racked(C).some((d) => { const s = storage(d); return s && s.redundancy >= 1 && s.usable >= 8000; }) },
      { text: 'Every machine racked and online', check: (C) => { const M = C.net.devices.filter((d) => isComputer(d) && osOf(d)); return M.length && rackOk(C) && M.every((d) => d.rackU && online(C, d)); } },
      { text: 'Spend ≤ £900', check: (C) => spend(C) <= 900 },
    ],
    stretch: [
      { text: '★★ The whole rack idles under 30 W', check: (C) => rackW(C, 'idle') < 30 },
      { text: '★★★ Quieter than 35 dB(A) at 2 m when busy', check: (C) => simAt(C, 'busy', 2).noise < 35 },
    ],
    hints: ['Intel N100 / N305 / i5 T-series chips have Quick Sync.', 'A NAS with 2 × 8 TB in a mirror gives 8 TB usable; it can run Jellyfin itself.', 'Hard drives idle at ~5 W each — fewer, bigger disks save power.'],
    learn: 'Quick Sync transcodes several 4K streams at a few watts; without it each stream eats 2–4 CPU cores.',
  },
  {
    id: 'ch-quiet', kind: 'challenge', level: 3, xp: 250, budget: 1200, room: 'bedroom', title: 'Lights out',
    brief: 'A full lab in a bedroom: a hypervisor and a NAS, with someone trying to sleep two metres away.',
    setup: chSetup('bedroom'),
    goals: [
      { text: 'A hypervisor (Proxmox) with ≥ 2 VMs / containers', check: (C) => C.net.devices.some((d) => osOf(d) === 'proxmox' && boots(d) && apps(d).filter((w) => w.kind === 'vm' || w.kind === 'lxc').length >= 2) },
      { text: 'A NAS with a redundant pool', check: (C) => C.net.devices.some((d) => boots(d) && OSES[osOf(d)]?.roles.includes('nas') && storage(d).redundancy >= 1) },
      { text: 'All of it racked, online, nothing throttling when busy', check: (C) => { const M = C.net.devices.filter((d) => isComputer(d) && osOf(d)); return M.length >= 2 && rackOk(C) && M.every((d) => d.rackU && online(C, d)) && cool(C, 'busy'); } },
      { text: 'Quieter than 30 dB(A) at 2 m when busy', check: (C) => simAt(C, 'busy', 2).noise < 30 },
      { text: 'Spend ≤ £1200', check: (C) => spend(C) <= 1200 },
    ],
    stretch: [
      { text: '★★ No throttling even flat out', check: (C) => cool(C, 'stress') },
      { text: '★★★ Whole lab under £9 a month to run', check: (C) => simAt(C, 'auto').month < 9 },
    ],
    hints: ['Hard drives and small fans are the loud parts: SSDs and big slow fans are quiet.', 'Side panels / a closed cabinet take a few dB off — but trap heat.', 'Low-power CPUs (N-series, T-series) run their fans slower.'],
    learn: 'Noise adds up logarithmically: two equal sources are only 3 dB louder than one, but one loud fan drowns everything else.',
  },
  {
    id: 'ch-cupboard', kind: 'challenge', level: 3, xp: 250, budget: 1500, room: 'cupboard', title: 'Under the stairs',
    brief: 'Everything in the cupboard under the stairs: three machines, battery backup and no airflow. Make it survive a hot afternoon of hard work.',
    setup: chSetup('cupboard'),
    goals: [
      { text: 'At least 3 machines booting an OS, all racked and online', check: (C) => { const M = C.net.devices.filter((d) => isComputer(d) && boots(d)); return M.length >= 3 && rackOk(C) && M.every((d) => d.rackU && online(C, d)); } },
      { text: 'On a UPS with ≥ 10 minutes of runtime', check: (C) => C.net.devices.filter((d) => d.type === 'ups').some((u) => { const L = upsLoad(C.net, u); return L.fed.filter(isComputer).length >= 3 && L.mins >= 10; }) },
      { text: 'No thermal throttling when busy', check: (C) => cool(C, 'busy') },
      { text: 'Spend ≤ £1500', check: (C) => spend(C) <= 1500 },
    ],
    stretch: [
      { text: '★★ Rack air under 30 °C when busy', check: (C) => (simAt(C, 'busy').rackAir ?? 99) < 30 },
      { text: '★★★ Spend ≤ £1100', check: (C) => spend(C) <= 1100 },
    ],
    hints: ['A cupboard traps heat: every watt counts twice.', 'Open-frame racks and low-power chips keep the air cool.', 'Choose each machine\'s "Powered from" = the UPS; the mini DC UPS is small, a 1000 VA one runs longer.'],
    learn: 'In a closed space the air temperature climbs with every watt: an efficient lab is also a cooler, quieter and longer-on-battery lab.',
  },
];
MISSIONS.push(...CHALLENGES);
export const missionById = (id) => MISSIONS.find((m) => m.id === id);

// state of the active mission: [{text, ok}] + complete
export function evalMission(net, log) {
  const m = net.mission && missionById(net.mission.id); if (!m) return null;
  const C = ctxOf(net, log);
  const sticky = net.mission.done ||= {};
  const goals = m.goals.map((g, i) => {
    let ok = false;
    try { ok = !!g.check(C); } catch { ok = false; }
    if (g.event && ok) sticky[i] = true;
    return { text: g.text, ok: ok || (!!g.event && !!sticky[i]), event: !!g.event };
  });
  const complete = goals.every((g) => g.ok);
  const stretch = (m.stretch || []).map((g) => { let ok = false; try { ok = !!g.check(C); } catch { ok = false; } return { text: g.text, ok }; });
  const stars = complete ? 1 + stretch.filter((g) => g.ok).length : 0;
  return { m, goals, complete, stretch, stars, spend: m.budget ? spendOf(net) : null };
}
export function startMission(net, id) {
  const m = missionById(id); if (!m) return null;
  m.setup(net);
  net.mission = { id, done: {}, hints: 0 };
  if (m.budget) net.mission.base = labTotals(net).gbp;
  return m;
}

// ================================================================ progress (per viewer)
const KEY = 'linescad.labProgress';
export const LEVELS = [[0, 'Newcomer'], [300, 'Tinkerer'], [700, 'Homelabber'], [1200, 'Sysadmin'], [1800, 'Architect']];
export function loadProgress() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } }
export function saveProgress(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage off: progress lasts for this session only */ } }
// a challenge's XP grows with its best star rating (1★ 60 %, 2★ 80 %, 3★ 100 %)
export const starXp = (m, stars) => Math.round(m.xp * (0.4 + 0.2 * stars));
export function progressInfo(p) {
  const xp = Object.values(p.done || {}).reduce((s, x) => s + (+x || 0), 0);
  let li = 0; for (let i = 0; i < LEVELS.length; i++) if (xp >= LEVELS[i][0]) li = i;
  const next = LEVELS[li + 1];
  return { xp, level: li + 1, name: LEVELS[li][1], next: next ? next[0] : null, base: LEVELS[li][0] };
}
export { hardware };
