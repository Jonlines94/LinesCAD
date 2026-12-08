// Guided homelab missions: lessons that build a lab step by step and break/fix scenarios that hand
// you a broken lab to diagnose. A mission's setup() writes a starting network; each goal is a live
// check over the network (state goals) or over what you did in the terminal / browser (event goals,
// which stay ticked once done). XP and levels are kept per viewer in localStorage.
import { spec, freePort, validIp, sameNet, tracePath } from './netmodel.js';
import { OSES, APPS, apps, osOf, isOn, addWorkload, storage, resources, upsLoad, labIssues, rackIssues, rackable, autoRack, hardware } from './homelab.js';
import { hosts, reach, resolve, labAutoAddress, labNetIssues, parseForwards } from './labnet.js';
import { labTotals, isComputer, CPUS, RACKS } from './homelab.js';
import { steady, bootPlan, envOf } from './labthermal.js';
import { JOBS } from './labjobs.js';

// ================================================================ builder
let k = 0;
const id = (p) => `${p}${Date.now().toString(36)}${(k++).toString(36)}`;
export function builder(net) {
  net.devices = []; net.links = []; delete net.rack; delete net.mission; delete net.house;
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
// Each mission is taught in small steps: { text, why, how[], check(ctx), event?, optional? }.
// `why` is the idea behind the step (always shown for the step you are on), `how` the ways to do it
// (shown on request), `optional` steps are good habits (diagnosing first) that do not block completion.
// `intro` sets the scene and `terms` explains the words the mission uses.
const ran = (C, re, who) => C.ev((e) => e.type === 'cmd' && re.test(e.line) && (!who || e.from === who));
const wlNamed = (C, n) => C.allWl.find(({ w }) => w.name === n)?.w;
const pingedFrom = (C, from, pred) => C.ev((e) => e.type === 'ping' && e.from === C.dev(from)?.id && pred(e));
const lanIp = (C, ip) => validIp(ip) && sameNet(ip, C.dev('router').ip, 24);
const gwOk = (C, key) => { const h = C.host(key); return !!h && validIp(h.gw) && validIp(h.ip) && sameNet(h.gw, h.ip, h.prefix || 24); };
export const MISSIONS = [
  {
    id: 'first-server', kind: 'lesson', level: 1, xp: 100, title: 'Your first server',
    brief: 'A new mini PC (Intel N100, 16 GB, 1 TB NVMe) has arrived. Cable it up, install Proxmox VE and log in to its web interface from your desktop.',
    intro: 'A server is simply a computer that stays on and offers services to other machines. You will turn this mini PC into a hypervisor host: a machine whose job is to run other, virtual machines. Along the way you will meet the three things every networked device needs — a cable, an address and a gateway.',
    terms: [['Hypervisor', 'Software that runs virtual machines on one physical computer.'], ['IP address', 'A device\'s number on the network, like a house number. Must be unique.'], ['Subnet /24', '192.168.1.0/24 means "every address that starts 192.168.1." — your street. The last number (1–254) is the house.'], ['Default gateway', 'The router\'s address: where a device sends anything that is not on its own street.'], ['Port', 'A numbered door on a machine. One address, many services, each on its own port (8006 = Proxmox).']],
    setup(net) { const B = builder(net); const { sw } = base(B); B.D('minipc', 'pve', -220, 110, { os: null }); labAutoAddress(net); void sw; },
    goals: [
      { text: 'Cable the mini PC to the switch', why: 'Servers should be wired: Ethernet is faster and far more reliable than Wi-Fi. The switch joins every wired device into one local network (the LAN), and the router on that switch is the way out to the Internet.', how: ['In the drawing, drag from the mini PC\'s blue dot onto the Switch.', 'In the 3D rack, drag from a port on the mini PC to a free switch port.'], check: (C) => { const d = C.dev('pve'), r = C.dev('router'); return !!(d && r && tracePath(C.net, d.id, r.id)); } },
      { text: 'Install Proxmox VE on it', why: 'A new computer has no operating system — it only shows its firmware (BIOS) screen. Proxmox VE is a Linux built to be a hypervisor: it runs virtual machines and containers and gives you a web page to manage them.', how: ['Select the mini PC → Operating system → Proxmox VE 8.', 'Or open its terminal (it shows the BIOS prompt) and type: install proxmox'], check: (C) => osOf(C.dev('pve')) === 'proxmox' },
      { text: 'Give it a fixed IP address on the LAN (192.168.1.x)', why: 'Every device needs a unique address on the network. Servers get a fixed (static) one so it never changes — you will be typing it into a browser. Pick one in your LAN\'s range that nothing else uses; .10 is a good habit for servers, leaving .100 upwards for the router to hand out.', how: ['Open pve\'s terminal and type: ip addr add 192.168.1.10/24 dev vmbr0', 'Check with: ip a   (vmbr0 is Proxmox\'s bridge — the virtual switch its VMs will plug into)', 'Shortcut: Auto IP in the ribbon picks a free address for you.'], check: (C) => lanIp(C, C.dev('pve').ip) },
      { text: 'Tell it the way out: default gateway = the router', why: 'The server can now reach anything on 192.168.1.x, but nothing beyond. The default gateway says "for everything else, ask the router". Without it the server cannot download updates or reach the Internet.', how: ['pve terminal: ip route add default via 192.168.1.1', 'Check with: ip route — the first line should read "default via 192.168.1.1"', 'Test it: ping 1.1.1.1 (an address on the Internet)'], check: (C) => { const d = C.dev('pve'); return validIp(d.gw) && d.gw === C.dev('router').ip; } },
      { text: 'Prove the network works: ping it from the Desktop', optional: true, event: true, why: 'Before blaming software, test the network. ping sends a tiny "are you there?" packet and waits for the echo. If ping fails, look at cables and addresses; if ping works but a page does not, look at the service.', how: ['Select the Desktop → Open terminal', 'Type: ping 192.168.1.10   (the address you gave pve)'], check: (C) => pingedFrom(C, 'Desktop', (e) => e.ok && e.to === C.dev('pve').id) },
      { text: 'Open the Proxmox web UI from the Desktop (https://<ip>:8006)', event: true, why: 'Proxmox is managed from a web page served by the server itself on port 8006. It uses HTTPS with a self-signed certificate, so the browser says "Not secure" — that is normal in a home lab.', how: ['Select the Desktop → Open browser', 'Type: https://192.168.1.10:8006', 'Plain http:// is refused — this port only speaks HTTPS.'], check: (C) => webOk(C, 'Desktop', (e) => e.ui === 'proxmox') },
    ],
    learn: 'Proxmox VE is a free hypervisor: one physical box runs many virtual machines and containers. You manage it from a browser on port 8006.',
  },
  {
    id: 'first-vm', kind: 'lesson', level: 1, xp: 100, title: 'Your first virtual machine',
    brief: 'Proxmox is running. Create an Ubuntu Server VM, start it and SSH into it from your desktop.',
    intro: 'A virtual machine (VM) is a complete computer made of software: virtual CPU, RAM, disk and network card. Proxmox can run many of them side by side, each isolated from the others — if one crashes or gets hacked, the rest carry on.',
    terms: [['VM', 'A whole computer in software, with its own operating system.'], ['VMID', 'The number Proxmox gives each VM (100, 101…). Commands use it.'], ['vCPU', 'A share of the host\'s CPU cores given to the VM.'], ['Bridge (vmbr0)', 'A virtual switch inside Proxmox that connects VMs to your real LAN.'], ['SSH', 'Secure Shell: an encrypted command line on another machine.']],
    setup(net) { const B = builder(net); const { sw } = base(B); proxmox(B, sw); labAutoAddress(net); },
    goals: [
      { text: 'Create a Linux VM with at least 2 GB RAM', why: 'Ubuntu Server has no desktop — just a command line — so it needs little memory; 2 GB is a comfortable minimum. Creating the VM reserves its settings and a virtual disk on the host\'s NVMe.', how: ['pve terminal: qm create 100 --name web --memory 2048 --cores 2', 'Or: Desktop browser → https://<pve-ip>:8006 → Create VM', 'Or: select pve → VMs, containers & apps → Add: Virtual machine → Ubuntu Server'], check: (C) => C.allWl.some(({ w }) => w.kind === 'vm' && OSES[w.os]?.fam === 'linux' && +w.ram >= 2) },
      { text: 'Start it', why: 'Starting a VM hands it a slice of the host\'s RAM and CPU. RAM given to a running VM is not available to anything else, so keep an eye on the host\'s RAM bar.', how: ['pve terminal: qm start 100', 'Or click the ○ next to the VM under pve', 'qm list shows which VMs are running'], check: (C) => C.allWl.some(({ w }) => w.kind === 'vm' && w.running !== false) },
      { text: 'Give the VM its own IP address', why: 'The VM plugs into vmbr0, so it sits on your LAN like a real computer and needs an address of its own — different from the host\'s, or two machines would answer to the same number.', how: ['Get a console on the VM: pve terminal → qm terminal 100', 'sudo ip addr add 192.168.1.20/24 dev ens18   (ens18 is the VM\'s network card)', 'Or let the router choose one: sudo dhclient'], check: (C) => C.allWl.some(({ w }) => w.kind === 'vm' && lanIp(C, w.ip)) },
      { text: 'Give it the way out: a default gateway', why: 'Like the server itself, the VM needs to know where the router is to reach anything beyond the LAN — such as Ubuntu\'s update servers.', how: ['In the VM: sudo ip route add default via 192.168.1.1', '(sudo dhclient sets the gateway for you)'], check: (C) => C.allWl.some(({ w }) => w.kind === 'vm' && gwOk(C, w.id)) },
      { text: 'SSH into the VM from the Desktop', event: true, why: 'SSH is how you manage Linux servers day to day: an encrypted command line from any machine on the network, without needing a screen on the server.', how: ['Desktop → Open terminal → ssh ubuntu@192.168.1.20', 'Names work too, thanks to the router\'s DNS: ssh web.lan', 'Type exit to come back to the Desktop'], check: (C) => C.ev((e) => e.type === 'ssh' && e.from === C.dev('Desktop').id && C.allWl.some(({ w }) => w.id === e.to && w.kind === 'vm')) },
    ],
    learn: 'A VM is a whole computer in software, with its own kernel and a fixed share of RAM. Proxmox bridges it onto your LAN (vmbr0) so it gets its own address.',
  },
  {
    id: 'docker', kind: 'lesson', level: 1, xp: 120, title: 'Containers with Docker',
    brief: 'You have a Debian VM called "docker". Install Docker in it, run a web app container and open it from your desktop.',
    intro: 'Docker runs apps in containers: each app ships with exactly the libraries it needs, so installing one never breaks another, and removing it leaves nothing behind. Most self-hosted apps are published as Docker images.',
    terms: [['Image', 'A packaged app, downloaded from a registry (like nginx or pihole/pihole).'], ['Container', 'A running copy of an image.'], ['-p 8080:80', 'Publish: the VM\'s port 8080 leads to the container\'s port 80.'], ['apt', 'Debian/Ubuntu\'s package manager — installs software and what it depends on.'], ['sudo', 'Run one command as the administrator (root).']],
    setup(net) { const B = builder(net); const { sw } = base(B); const pve = proxmox(B, sw); dockerVm(pve, { docker: false }); labAutoAddress(net); },
    goals: [
      { text: 'Open a terminal on the docker VM', optional: true, event: true, why: 'Everything in this mission happens inside the VM, not on the Proxmox host. Keeping the host clean means a broken app can never take down your hypervisor.', how: ['Click the >_ next to the docker VM under pve', 'Or from the Desktop: ssh docker.lan'], check: (C) => C.ev((e) => e.type === 'cmd' && e.from === wlNamed(C, 'docker')?.id) },
      { text: 'Install Docker in the VM', why: 'apt downloads Docker and everything it needs from Debian\'s servers — so the VM must have working Internet and DNS. Installing software changes the system, so it needs sudo.', how: ['sudo apt update   (refresh the list of packages)', 'sudo apt install docker.io', 'Check with: docker ps'], check: (C) => C.allWl.some(({ w }) => w.kind === 'vm' && (w.pkgs || []).includes('docker')) },
      { text: 'Run a container with a web page (e.g. Nginx, Uptime Kuma)', why: 'docker run downloads the image if needed and starts a container from it. -d runs it in the background, --name gives it a name, and -p 8080:80 publishes the app\'s port 80 on the VM\'s port 8080 — the only way in from outside.', how: ['docker run -d --name web -p 8080:80 nginx', 'docker ps   lists running containers and their ports', 'Another: docker run -d --name kuma -p 3001:3001 louislam/uptime-kuma'], check: (C) => C.allWl.some(({ w }) => w.kind === 'docker' && w.running !== false && (APPS[w.app]?.ports || []).some(([, pr, what]) => pr === 'tcp' && /web|HTTP|admin|dashboard/.test(what))) },
      { text: 'Open it in the Desktop\'s browser', event: true, why: 'Visitors reach a container through the VM\'s address and the published port. With -p 8080:80 the address is http://<vm-ip>:8080 — the container\'s own port 80 stays hidden.', how: ['Find the VM\'s address with ip a inside it', 'Desktop → Open browser → http://<vm-ip>:8080'], check: (C) => webOk(C, 'Desktop', (e) => C.allWl.some(({ w }) => w.id === e.to && w.kind === 'vm')) },
    ],
    learn: 'A container packages one app with its libraries. Many containers share the VM\'s kernel; "-p 8080:80" publishes the app\'s port 80 on the VM\'s port 8080 — two apps cannot publish the same port.',
  },
  {
    id: 'pihole', kind: 'lesson', level: 1, xp: 150, title: 'Block ads for the whole house',
    brief: 'Run Pi-hole and make every device on the network use it for DNS, so ad and tracker domains stop resolving.',
    intro: 'Every time you visit a site, your device first asks a DNS server to turn the name into an IP address. Pi-hole is a DNS server that refuses to look up advertising and tracking names, so ads vanish on every device — phones and TVs too — without installing anything on them.',
    terms: [['DNS', 'The Internet\'s phone book: names → IP addresses.'], ['DHCP', 'The router service that gives each device its address, gateway and DNS server when it joins.'], ['0.0.0.0', '"Nowhere": the answer Pi-hole gives for a blocked name.'], ['Upstream DNS', 'The Internet DNS server Pi-hole asks for everything it does not block.']],
    setup(net) { const B = builder(net); const { sw } = base(B); const pve = proxmox(B, sw); dockerVm(pve); labAutoAddress(net); },
    goals: [
      { text: 'Run Pi-hole (or AdGuard Home)', why: 'Pi-hole answers DNS on port 53 (UDP) and serves its admin page on port 80. Running it in Docker keeps it separate from your other apps.', how: ['In the docker VM: docker run -d --name pihole -p 53:53/udp -p 80:80 pihole/pihole', 'Or select the VM\'s row under pve → Add → Docker app → Pi-hole'], check: (C) => !!(running(C, 'pihole') || running(C, 'adguard')) },
      { text: 'Check it works: open the Pi-hole dashboard from the Desktop', optional: true, event: true, why: 'Test a service before sending the whole house to it. The dashboard also shows every lookup and what was blocked — handy later when a site breaks.', how: ['Desktop → Open browser → http://<docker-vm-ip>/admin'], check: (C) => webOk(C, 'Desktop', (e) => e.ui === 'pihole' || e.ui === 'adguard') },
      { text: 'Make the router hand it out as the DNS server', why: 'When a device joins, the router\'s DHCP tells it its address, its gateway and which DNS server to ask. Change it once there and every device picks up Pi-hole on its next lease — no need to touch each one.', how: ['Router terminal: dhcp dns <docker-vm-ip>', 'Or select the Router → Router services → DNS for DHCP', 'Devices with DNS set by hand ignore DHCP — change those yourself: echo "nameserver <ip>" | sudo tee /etc/resolv.conf'], check: (C) => { const r = C.dev('router'), D = r.dns && C.H.find((h) => h.ip === r.dns); return !!D && D.services.some((s) => APPS[s.app]?.dns === 'block'); } },
      { text: 'From the Desktop, ads.google.com is blocked (0.0.0.0)', why: 'nslookup shows the answer and which server gave it. 0.0.0.0 means Pi-hole caught it, so the ad can never load.', how: ['Desktop terminal: nslookup ads.google.com', 'The Server line should be Pi-hole\'s address'], check: (C) => resolve(C.net, C.hostOf('Desktop'), 'ads.google.com', C.H).ip === '0.0.0.0' },
      { text: '…and normal sites still resolve', why: 'Names not on a blocklist are passed upstream to an Internet DNS server. If this fails, Pi-hole cannot reach the Internet — and now nobody in the house can browse.', how: ['Desktop terminal: nslookup github.com', 'Then: ping github.com'], check: (C) => resolve(C.net, C.hostOf('Desktop'), 'github.com', C.H).ok },
    ],
    learn: 'DHCP tells every device which DNS server to use. Point it at Pi-hole and it answers 0.0.0.0 for known ad domains — but if Pi-hole goes down, nobody can resolve anything.',
  },
  {
    id: 'nas', kind: 'lesson', level: 2, xp: 150, title: 'Build a NAS',
    brief: 'A 4-bay NAS with three 8 TB drives. Install TrueNAS, build a pool that survives a disk failure and run Immich for photos.',
    intro: 'A NAS (network attached storage) is a computer full of disks that shares files over the network. TrueNAS uses ZFS, which spreads your data across several disks so one can die without losing anything — and checks every block so silent corruption is caught.',
    terms: [['Pool', 'ZFS\'s name for a group of disks that act as one big store.'], ['Mirror', 'Every disk holds the same data. Safe, but you only get one disk\'s worth of space.'], ['RAID-Z1', 'Data plus one disk\'s worth of parity spread across all disks: survives one failure, wastes less space.'], ['Usable vs raw', 'Raw = all disks added up; usable = what is left after redundancy.']],
    setup(net) { const B = builder(net); const { sw } = base(B); const nas = B.D('nas', 'nas', 0, 110, { os: null, hw: { cpu: 'n100', ram: 4, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] } }); B.L(sw, nas); labAutoAddress(net); },
    goals: [
      { text: 'Give the NAS at least 8 GB of RAM', why: 'Every operating system has minimum requirements. TrueNAS uses spare RAM as a fast disk cache (the ZFS ARC) and needs at least 8 GB; 16 GB leaves room for apps.', how: ['Select nas → Hardware → RAM: 16 GB', 'In real life, check the board\'s maximum RAM before buying'], check: (C) => hardware(C.dev('nas')).ram >= 8 },
      { text: 'Install TrueNAS SCALE', why: 'TrueNAS installs onto the small NVMe boot drive, keeping the big hard drives free for your data pool.', how: ['Select nas → Operating system → TrueNAS SCALE', 'Or in its terminal: install truenas'], check: (C) => osOf(C.dev('nas')) === 'truenas' },
      { text: 'Make the pool survive a disk failure', why: 'Hard drives fail, often without warning. Redundancy keeps a copy or parity of your data, so the pool carries on with a dead disk while you replace it.', how: ['Select nas → Pool layout: RAID-Z1 or Mirror', 'RAID-Z1 keeps more of the space — the next step needs 16 TB, which a Mirror of these disks cannot give', '"Single" (stripe) gives the most space, but one dead disk loses everything'], check: (C) => storage(C.dev('nas')).redundancy >= 1 && !storage(C.dev('nas')).err },
      { text: 'Get at least 16 TB usable', why: 'Redundancy costs space. A three-disk mirror stores everything three times (8 TB usable); RAID-Z1 gives up one disk for parity (16 TB usable from 3 × 8 TB).', how: ['Pool layout: RAID-Z1', 'The NAS panel shows raw and usable space'], check: (C) => storage(C.dev('nas')).usable >= 16000 },
      { text: 'Run Immich for photos', why: 'Immich is a self-hosted photo library, like Google Photos. It runs as containers on the NAS, right next to the files it serves.', how: ['Select nas → Add → Docker app → Immich'], check: (C) => !!running(C, 'immich') },
      { text: 'No resource problems on the NAS', why: 'Apps share the NAS\'s RAM with the ZFS cache. If they want more than the machine has, something gets killed — the Resources bars and the checks list tell you before that happens.', how: ['Read the checks list on the right', 'Raise RAM under Hardware if needed'], check: (C) => !C.issues().some((i) => i.level === 'err' && i.ids.includes(C.dev('nas').id)) },
    ],
    learn: 'RAID-Z1 stripes data with one disk of parity: lose any one disk and nothing is lost. RAID is not a backup — keep a copy elsewhere.',
  },
  {
    id: 'ups', kind: 'lesson', level: 2, xp: 120, title: 'Ride out a power cut',
    brief: 'A small 600 VA UPS is on the desk. Put the server, NAS and network gear on battery, make sure it runs at least 45 minutes and shuts things down cleanly.',
    intro: 'A UPS (uninterruptible power supply) is a battery that keeps kit running through a power cut — long enough to ride out a blip, or to shut down cleanly. Losing power mid-write can corrupt a database or a disk pool.',
    terms: [['VA and W', 'Two ratings of a UPS; the watts (W) figure is the one to compare with your kit.'], ['Load', 'How many watts the kit on the UPS is drawing right now.'], ['Runtime', 'How long the battery lasts at that load.'], ['NUT', 'Network UPS Tools: software that shuts servers down when the battery runs low.']],
    setup(net) { const B = builder(net); const { sw } = base(B); const pve = proxmox(B, sw); const nas = B.D('nas', 'nas', 0, 110, { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] } }); B.L(sw, nas); B.D('ups', 'UPS', -380, -200, { model: 'ups600' }); dockerVm(pve); labAutoAddress(net); },
    goals: [
      { text: 'pve, nas, Router, Switch and ONT run from the UPS', why: 'Only kit plugged into the UPS is protected. The network gear matters too: if the switch goes dark, the servers can never hear the "battery low" message — and you lose the Internet.', how: ['Select each device → Power → Powered from: UPS'], check: (C) => ['pve', 'nas', 'Router', 'Switch', 'ONT'].every((n) => C.dev(n)?.ups) },
      { text: 'At least 45 minutes on battery', why: 'A battery holds a fixed amount of energy: the more watts you draw, the sooner it is empty — and batteries give less at high load, so runtime drops faster than you would expect.', how: ['Select the UPS to see the runtime at the current load', 'Choose a bigger model (UPS → Model) or put less kit on it'], check: (C) => { const u = C.dev('ups'); return u && upsLoad(C.net, u).mins >= 45; } },
      { text: 'Not overloaded', why: 'A UPS can only deliver so many watts. When the power comes back everything starts at full power at once — an overloaded UPS trips just when you need it.', how: ['The UPS panel compares the peak load with its rating'], check: (C) => { const u = C.dev('ups'); return u && upsLoad(C.net, u).peak <= upsLoad(C.net, u).model.w; } },
      { text: 'A server runs NUT to shut down cleanly', why: 'A UPS only buys time. NUT watches the battery over USB and, when it runs low, tells every server to shut down properly before the power goes.', how: ['Select the UPS → NUT server: pve'], check: (C) => C.net.devices.some((d) => d.nut) },
    ],
    learn: 'Runtime falls faster than linearly with load. NUT (Network UPS Tools) watches the UPS over USB and tells servers to shut down before the battery dies.',
  },
  {
    id: 'rack', kind: 'lesson', level: 2, xp: 100, title: 'Rack it up',
    brief: 'You bought a used 2U rack server (720 mm deep), a switch and a patch panel. Choose a rack they actually fit in and mount everything.',
    intro: 'A rack holds servers and network gear in a standard frame: 19 inches wide (or 10 inches for mini racks), with height counted in units — 1U is 44.45 mm. Planning a rack is about height, depth and weight.',
    terms: [['U', 'One rack unit, 44.45 mm tall. A 2U server takes two slots.'], ['Depth', 'How far back the rack goes — the measurement that catches people out.'], ['Patch panel', 'A row of sockets the house cabling ends in, so short leads go from it to the switch.']],
    setup(net) { const B = builder(net); const { sw, rt } = base(B); const srv = B.D('rackserver', 'r730', 220, 110, { os: 'proxmox' }); B.L(sw, srv); const pp = B.D('patch', 'Patch panel', 240, -120); void pp; void rt; B.D('ups', 'UPS', -380, -200, { model: 'ups1500r' }); labAutoAddress(net); net.rack = { model: 'r9' }; },
    goals: [
      { text: 'Choose a rack deep enough for the server', why: 'Height is easy to count in U; depth is what goes wrong. A 450 mm wall cabinet is fine for a switch, but a 720 mm server will not go in it.', how: ['Ribbon → Rack & power → Rack: the 22U floor rack is 800 mm deep', 'Or pick it in the 3D rack\'s top bar'], check: (C) => (RACKS[C.net.rack?.model]?.depth || 0) >= 720 },
      { text: 'Every rack-mountable device is in the rack', why: 'Racking keeps kit tidy and cooled front to back, and brings every cable to one place.', how: ['Rack & power → Auto-place', 'Or drag devices into U slots in the 3D rack'], check: (C) => C.net.rack?.model && C.net.devices.filter((d) => rackable(d) && !spec(d).wan).every((d) => d.rackU) },
      { text: 'Nothing overlaps and everything fits', why: 'Two devices cannot share a U, and heavy kit belongs at the bottom so the rack cannot tip over.', how: ['Auto-place puts the switch and patch panel at the top and the heavy UPS at the bottom'], check: (C) => C.net.rack?.model && !rackIssues(C.net).length },
    ],
    learn: 'Measure depth, not just height: rack servers need 800 mm+ racks. Heavy kit (UPS, servers) goes at the bottom.',
  },
  {
    id: 'media', kind: 'lesson', level: 2, xp: 120, title: 'Media server for the TV',
    brief: 'Run Jellyfin in an LXC container on Proxmox and make sure the living-room TV (on Wi-Fi) can reach it.',
    intro: 'An LXC container is a lightweight Linux system that shares the Proxmox host\'s kernel. It starts in seconds and needs far less RAM than a VM — ideal for a single service like a media server.',
    terms: [['LXC', 'A Linux container on Proxmox: lighter than a VM, Linux only.'], ['pct', 'Proxmox\'s command for containers (qm is for VMs).'], ['Access point', 'Turns the wired LAN into Wi-Fi — wireless devices are still on the same network.']],
    setup(net) { const B = builder(net); const { sw } = base(B); proxmox(B, sw); const ap = B.D('ap', 'AP lounge', 360, 20); B.L(sw, ap, { len: 12 }); const tv = B.D('tv', 'TV', 420, 160); B.L(ap, tv, { media: 'wifi' }); labAutoAddress(net); },
    goals: [
      { text: 'Create and start an LXC container on pve', why: 'Jellyfin does not need its own kernel, so a container is the efficient choice: more RAM left for everything else.', how: ['pve terminal: pct create 101 local:vztmpl/debian-12 --hostname media --memory 2048 --rootfs local-lvm:16', 'Then: pct start 101', 'Or select pve → Add: LXC container'], check: (C) => C.allWl.some(({ w }) => w.kind === 'lxc' && w.running !== false) },
      { text: 'Give the container an IP address', why: 'Like a VM, the container joins the LAN through vmbr0 and needs an address of its own for the TV to find it.', how: ['pct enter 101', 'ip addr add 192.168.1.21/24 dev eth0', 'ip route add default via 192.168.1.1', 'Or from the host: pct set 101 --net0 name=eth0,ip=192.168.1.21/24'], check: (C) => C.allWl.some(({ w }) => w.kind === 'lxc' && lanIp(C, w.ip)) },
      { text: 'Run Jellyfin inside it', why: 'Jellyfin streams your films and shows to TVs and phones. It runs here as a Docker app inside the container.', how: ['Select pve → Add → Docker app → Jellyfin, Run on: in media (Docker is installed for you)'], check: (C) => C.allWl.some(({ d, w }) => w.app === 'jellyfin' && w.running !== false && apps(d).find((p) => p.id === w.parent)?.kind === 'lxc') },
      { text: 'The TV can reach Jellyfin on port 8096', why: 'The TV is on Wi-Fi through the access point, but it is still on the same LAN — so it reaches the container directly on Jellyfin\'s port, 8096.', how: ['Trace in the ribbon shows the TV\'s path', 'From any client: nc -zv <media-ip> 8096'], check: (C) => { const j = C.allWl.find(({ w }) => w.app === 'jellyfin'); if (!j) return false; const ip = apps(j.d).find((p) => p.id === j.w.parent)?.ip || j.d.ip; return reach(C.net, C.hostOf('TV'), ip, { port: 8096 }, C.H).ok; } },
    ],
    learn: 'LXC containers share the host kernel: far lighter than a VM, great for Linux services. The N100\'s iGPU can transcode video for Jellyfin.',
  },
  {
    id: 'iot-vlan', kind: 'lesson', level: 3, xp: 200, title: 'Lock down the cameras',
    brief: 'Cheap IP cameras phone home. Put them on their own VLAN, give the router an interface there, and block them from the Internet — while the NVR on the NAS can still record them.',
    intro: 'Cheap gadgets are rarely updated and often talk to servers abroad. A VLAN puts them on a separate network that shares the same cables and switch; the router\'s firewall then decides what may cross between networks.',
    terms: [['VLAN', 'A virtual LAN: one switch split into separate networks by number.'], ['Access port', 'A switch port that puts whatever is plugged in onto one VLAN.'], ['Router interface', 'The router\'s address on a network — the gateway for that VLAN.'], ['Firewall rule', 'block|allow SOURCE DESTINATION. Rules are read top to bottom; the first match wins.'], ['NVR', 'Network video recorder — here Frigate on the NAS.']],
    setup(net) { const B = builder(net); const { sw } = base(B, { poe: true }); const nas = B.D('nas', 'nas', 0, 110, { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] } }); B.L(sw, nas); addWorkload(nas, { kind: 'docker', app: 'frigate' }); for (const [i, n] of ['Cam door', 'Cam yard'].entries()) B.L(sw, B.D('camera', n, 260 + i * 140, 110), { len: 20 }); labAutoAddress(net); },
    goals: [
      { text: 'Put both camera ports on the same new VLAN (e.g. 20)', why: 'A managed switch can put each port on a VLAN. Devices on VLAN 20 can only talk to other VLAN 20 devices — as if they had a switch of their own.', how: ['Switch terminal: vlan access "Cam door" 20, then vlan access "Cam yard" 20', 'Or select each camera → VLAN = 20'], check: (C) => { const c = C.net.devices.filter((d) => d.type === 'camera'); return c.length === 2 && c.every((d) => +d.vlan > 1) && +c[0].vlan === +c[1].vlan; } },
      { text: 'Give the router an interface on that VLAN', why: 'A separate network needs its own gateway. Give the router an address in a new subnet (192.168.20.1/24) on VLAN 20 — it becomes the only door between the cameras and everything else.', how: ['Router terminal: ip addr add 192.168.20.1/24 dev br-lan.20   (br-lan.20 = the LAN bridge, tagged VLAN 20)', 'Or Router → Router services → VLAN interfaces'], check: (C) => { const c = C.net.devices.find((d) => d.type === 'camera'), v = +c?.vlan; return v > 1 && (C.dev('router').vlans || []).some((f) => +f.vlan === v); } },
      { text: 'Give the cameras addresses in the VLAN\'s subnet', why: 'The cameras have moved street: their old 192.168.1.x addresses mean nothing on VLAN 20. They need 192.168.20.x addresses and the new gateway, 192.168.20.1.', how: ['Each camera\'s terminal: ip addr add 192.168.20.10/24 dev eth0, then ip route add default via 192.168.20.1 (use .11 for the second one)', 'Or Auto IP'], check: (C) => { const c = C.net.devices.filter((d) => d.type === 'camera'), r = C.dev('router'); const f = (r.vlans || []).find((x) => +x.vlan === +c[0]?.vlan); return !!f && c.every((d) => validIp(d.ip) && sameNet(d.ip, f.ip, +f.prefix || 24)); } },
      { text: 'Block the cameras from the Internet', why: 'Now every packet from the cameras must pass the router, so one firewall rule — block anything from the camera subnet — stops them phoning home.', how: ['Router terminal: fw add block 192.168.20.0/24 any', 'fw list shows the rules in order'], check: (C) => C.net.devices.filter((d) => d.type === 'camera').every((d) => { const h = C.host(d.id); return h?.ip && !reach(C.net, h, '1.1.1.1', {}, C.H).ok; }) },
      { text: 'Check the NAS (Frigate) can still pull their video (RTSP 554)', why: 'Who starts a connection matters. The NAS connects to the camera, so a rule that blocks traffic starting from the cameras does not stop the NAS — the camera\'s replies belong to the NAS\'s connection.', how: ['NAS terminal: nc -zv 192.168.20.10 554', 'If it is blocked, read the rule order with fw list'], check: (C) => C.net.devices.filter((d) => d.type === 'camera').every((d) => d.ip && reach(C.net, C.hostOf('nas'), d.ip, { port: 554 }, C.H).ok) },
    ],
    learn: 'VLANs split one switch into separate networks; the router (with its firewall) decides what may cross between them.',
  },
  {
    id: 'remote', kind: 'lesson', level: 3, xp: 200, title: 'Safe remote access',
    brief: 'Someone forwarded the Proxmox UI and SSH to the Internet. Replace that with a reverse proxy for web apps and WireGuard for admin access.',
    intro: 'A port forward opens a hole in the router so the Internet can reach a machine at home. Bots scan every address on the Internet constantly, so anything forwarded is attacked within minutes. Expose as little as possible.',
    terms: [['Port forward', 'Router rule: traffic arriving on a WAN port goes to a LAN machine.'], ['Reverse proxy', 'One front door for all web apps: receives HTTPS and passes each request to the right app.'], ['VPN', 'An encrypted tunnel that makes your phone part of the home network.'], ['Attack surface', 'Everything an attacker can reach. Smaller is safer.']],
    setup(net) { const B = builder(net); const { sw, rt } = base(B); const pve = proxmox(B, sw); const vm = dockerVm(pve); addWorkload(pve, { kind: 'docker', app: 'vaultwarden', parent: vm.id }); labAutoAddress(net); rt.forwards = `8006 ${pve.ip}\n22 ${pve.ip}`; },
    goals: [
      { text: 'Remove the dangerous port forwards (Proxmox UI, SSH, RDP, SMB, databases)', why: 'The Proxmox UI and SSH give full control of the server. Forwarding them lets anyone in the world try passwords against them, all day, every day.', how: ['Router terminal: portfwd list, then portfwd del N for the 8006 and 22 lines', 'Or Router → Router services → Port forwards'], check: (C) => !parseForwards(C.dev('router').forwards).some((f) => [22, 3389, 445, 8006, 3306, 5432].includes(f.toPort)) },
      { text: 'Run Nginx Proxy Manager (or Traefik) on ports 80/443', why: 'A reverse proxy is built to face the Internet: it receives HTTPS on 443, gets free certificates from Let\'s Encrypt, and sends each request to the right app by its name (vault.example.com → Vaultwarden).', how: ['Select the docker VM → Add → Docker app → Nginx Proxy Manager', 'It needs ports 80 and 443 free on that VM'], check: (C) => C.allWl.some(({ w }) => ['npm', 'traefik'].includes(w.app) && w.running !== false && !w.port) },
      { text: 'Forward port 443 to the proxy', why: 'One port, opened for all your web apps, leading to software designed to be exposed.', how: ['Router terminal: portfwd add 443 <docker-vm-ip>'], check: (C) => parseForwards(C.dev('router').forwards).some((f) => f.port === 443 && C.H.find((h) => h.ip === f.to)?.services.some((s) => ['npm', 'traefik'].includes(s.app) && s.port === f.toPort)) },
      { text: 'Run WireGuard, with UDP 51820 forwarded to it', why: 'For admin access use a VPN. WireGuard only answers devices holding the right key — to everyone else the port looks closed — and once connected you reach Proxmox as if you were at home.', how: ['Select the docker VM → Add → Docker app → WireGuard (wg-easy)', 'Router terminal: portfwd add 51820 <its ip>'], check: (C) => parseForwards(C.dev('router').forwards).some((f) => f.port === 51820 && C.H.find((h) => h.ip === f.to)?.services.some((s) => s.app === 'wireguard')) },
    ],
    learn: 'Only expose what must be public, through one hardened entry point. Admin interfaces stay behind a VPN.',
  },
  // ------------------------------------------------------------ break / fix
  {
    id: 'fix-dns', kind: 'fix', level: 1, xp: 150, title: 'The Internet is down!',
    brief: '"Nothing loads!" says everyone at home. Ping 1.1.1.1 works from the Desktop, but websites do not. Find out why and fix it.',
    intro: 'Troubleshooting is detective work: test one layer at a time, from the bottom up. Can I reach an address (ping an IP)? Can I look up names (nslookup)? Does the service answer (open the page)? The first test that fails tells you where to look.',
    terms: [['Layers', 'Cable → address → routing → names (DNS) → the app. Each needs the ones below it.'], ['Single point of failure', 'One thing that, if it stops, stops everything.']],
    setup(net) { fullLab(net); const ph = net.devices.flatMap((d) => apps(d)).find((w) => w.app === 'pihole'); ph.running = false; },
    goals: [
      { text: 'Test the bottom layers: ping 1.1.1.1 from the Desktop', optional: true, event: true, why: '1.1.1.1 is an Internet address, so no name lookup is involved. If it answers, the cables, addresses, gateway and Internet link are all fine — the fault is higher up.', how: ['Desktop terminal: ping 1.1.1.1'], check: (C) => pingedFrom(C, 'Desktop', (e) => e.ok && /^\d+\.\d+\.\d+\.\d+$/.test(e.name || '')) },
      { text: 'Diagnose: run a DNS lookup on the Desktop (nslookup google.com)', event: true, why: 'nslookup asks the DNS server directly and prints which server it asked. A time-out means that server is not answering.', how: ['Desktop terminal: nslookup google.com', 'Note the Server: address'], check: (C) => C.ev((e) => e.type === 'dns' && e.from === C.dev('Desktop').id) },
      { text: 'Find the DNS server and look at what runs there', optional: true, event: true, why: 'That address belongs to the docker VM, where Pi-hole runs. docker ps -a lists every container — including stopped ones.', how: ['Names will not work while DNS is down — use the IP: ssh ubuntu@192.168.1.20', 'Or select the docker VM under pve → >_', 'Then: docker ps -a — read the STATUS column'], check: (C) => ran(C, /docker\s+ps/, wlNamed(C, 'docker')?.id) },
      { text: 'Fix: google.com resolves on the Desktop again', why: 'Pi-hole had stopped, so every lookup in the house timed out. Start it again and names work.', how: ['In the docker VM: docker start pihole', 'Check from the Desktop: nslookup google.com'], check: (C) => resolve(C.net, C.hostOf('Desktop'), 'google.com', C.H).ok },
      { text: '…and ads are still blocked', why: 'Pointing everything at 1.1.1.1 instead would get the house online but lose ad blocking. Fix the cause, not the symptom.', how: ['Desktop terminal: nslookup doubleclick.net → 0.0.0.0'], check: (C) => resolve(C.net, C.hostOf('Desktop'), 'doubleclick.net', C.H).ip === '0.0.0.0' },
    ],
    learn: 'If IPs work but names do not, it is DNS. One Pi-hole is a single point of failure — many people run two.',
  },
  {
    id: 'fix-ip', kind: 'fix', level: 1, xp: 150, title: 'Server vanished',
    brief: 'After someone "tidied up" the network settings, the web server VM can no longer be reached from the Desktop.',
    intro: 'When a machine "vanishes", start from the client: does it answer at all, and does its address make sense for this network?',
    terms: [['Subnet', 'Devices only talk directly when their addresses are on the same subnet (192.168.1.x here).'], ['ip a', 'Shows the addresses a Linux machine thinks it has.']],
    setup(net) { const B = builder(net); const { sw } = base(B); const pve = proxmox(B, sw); const vm = dockerVm(pve, { name: 'web' }); addWorkload(pve, { kind: 'docker', app: 'nginx', parent: vm.id }); labAutoAddress(net); vm.ip = '192.168.2.50'; },
    goals: [
      { text: 'Diagnose: ping the web VM from the Desktop', optional: true, event: true, why: 'ping shows whether the machine answers at all — and the ↳ line explains why it does not.', how: ['Desktop terminal: ping 192.168.2.50', 'Read the ↳ explanation'], check: (C) => pingedFrom(C, 'Desktop', (e) => e.ip === '192.168.2.50' || e.to === wlNamed(C, 'web')?.id) },
      { text: 'Look at the VM\'s own address', optional: true, event: true, why: 'Always check what the machine itself thinks its address is. Compare it with the LAN: 192.168.1.0/24.', how: ['pve terminal: qm terminal 100, then ip a'], check: (C) => ran(C, /^(sudo\s+)?(ip\s+a|ip\s+addr|ifconfig)/, wlNamed(C, 'web')?.id) },
      { text: 'Fix: put the VM back on the LAN subnet', why: '192.168.2.50 is on a different street from everything else (192.168.1.x). With no router interface in 192.168.2.0/24, nothing can reach it.', how: ['In the VM: sudo ip addr flush dev ens18', 'sudo ip addr add 192.168.1.50/24 dev ens18', 'Or nmcli / netplan, the IP address field, or Auto IP'], check: (C) => lanIp(C, wlNamed(C, 'web')?.ip) },
      { text: 'Fix: give it its default gateway back', why: 'Flushing an address also removes the routes that used it — the VM needs its way out again.', how: ['sudo ip route add default via 192.168.1.1', 'Or click the web VM under pve and type 192.168.1.1 in Gateway', '(Auto IP and dhclient set the gateway for you)'], check: (C) => { const w = wlNamed(C, 'web'); return !!w && gwOk(C, w.id); } },
      { text: 'The Desktop can open the web server on port 80', why: 'Address right, gateway right — now the web page answers.', how: ['Desktop browser: http://192.168.1.50', 'Or: nc -zv 192.168.1.50 80'], check: (C) => { const w = C.allWl.find(({ w }) => w.name === 'web'); return !!w && validIp(w.w.ip) && reach(C.net, C.hostOf('Desktop'), w.w.ip, { port: 80 }, C.H).ok; } },
    ],
    learn: 'Two devices only talk directly when they are in the same subnet; otherwise traffic must go via a router that has an interface in both.',
  },
  {
    id: 'fix-port', kind: 'fix', level: 1, xp: 150, title: 'Container will not start',
    brief: 'You added Nginx Proxy Manager next to Pi-hole and now one of them is broken.',
    intro: 'A port is a numbered door on a machine. Only one program can listen on each door — so two apps that both want port 80 cannot both start.',
    terms: [['Port clash', 'Two programs asking for the same port on the same address.'], ['Host port', 'The port on the VM that is mapped to the container\'s port.']],
    setup(net) { const B = builder(net); const { sw, rt } = base(B); const pve = proxmox(B, sw); const vm = dockerVm(pve); addWorkload(pve, { kind: 'docker', app: 'pihole', parent: vm.id }); addWorkload(pve, { kind: 'docker', app: 'npm', parent: vm.id }); labAutoAddress(net); rt.dns = vm.ip; },
    goals: [
      { text: 'Diagnose: list the containers and their ports', optional: true, event: true, why: 'docker ps shows each container with the ports it publishes. Look for two wanting the same host port.', how: ['Select the docker VM under pve → >_, then: docker ps -a'], check: (C) => ran(C, /docker\s+ps/, wlNamed(C, 'docker')?.id) },
      { text: 'Fix: no port clashes', why: 'Pi-hole\'s admin page and Nginx Proxy Manager both want port 80. The proxy really needs 80 and 443, so move Pi-hole\'s web page instead (its DNS on 53 is unaffected).', how: ['Click Pi-hole under pve and change its Host port to 8081', 'Its admin page is then at http://<vm-ip>:8081/admin'], check: (C) => !C.issues().some((i) => /both want port|already used by/.test(i.msg)) },
      { text: 'Pi-hole and the proxy both running', why: 'With each app on its own port, both start.', how: ['Check docker ps again'], check: (C) => !!running(C, 'pihole') && !!running(C, 'npm') },
    ],
    learn: 'Only one program can listen on a port per address. Reverse proxies need 80/443, so move other web UIs elsewhere.',
  },
  {
    id: 'fix-oom', kind: 'fix', level: 2, xp: 150, title: 'Photos keep crashing',
    brief: 'Immich restarts every few minutes and the photos app is unusable.',
    intro: 'A VM\'s RAM is a hard limit. When the apps inside need more than it has, Linux picks one to kill (the "OOM killer") — and the app restarts, and gets killed again.',
    terms: [['OOM', 'Out of memory.'], ['free -h', 'Shows total, used and available RAM in human units.']],
    setup(net) { const B = builder(net); const { sw } = base(B); const pve = proxmox(B, sw); const vm = addWorkload(pve, { kind: 'vm', name: 'apps', os: 'ubuntu', cpu: 2, ram: 3, disk: 128, vmid: 100 }); vm.pkgs = ['docker']; for (const a of ['immich', 'nextcloud']) addWorkload(pve, { kind: 'docker', app: a, parent: vm.id }); labAutoAddress(net); },
    goals: [
      { text: 'Diagnose: check the VM\'s memory', optional: true, event: true, why: 'free -h inside the VM shows how much RAM it has and how much is in use — compare it with what its apps need.', how: ['ssh apps.lan (or the VM\'s >_), then: free -h'], check: (C) => ran(C, /^(sudo\s+)?free\b/, wlNamed(C, 'apps')?.id) },
      { text: 'Fix: no out-of-memory errors', why: 'Immich and Nextcloud together need more than 3 GB. The host has 16 GB, so give the VM more.', how: ['Click the VM under pve and raise its RAM (e.g. 8 GB)', 'Or pve terminal: qm set 100 --memory 8192'], check: (C) => !C.issues().some((i) => /out of memory|RAM needed/.test(i.msg)) },
      { text: 'Immich and Nextcloud still running', why: 'Fix the resource, not the symptom — deleting an app would also have "fixed" it.', how: ['docker ps in the VM'], check: (C) => !!running(C, 'immich') && !!running(C, 'nextcloud') },
    ],
    learn: 'A VM\'s RAM is a hard limit: when apps need more, Linux kills one (the OOM killer). LXC/Docker limits work the same way.',
  },
  {
    id: 'fix-vlan', kind: 'fix', level: 3, xp: 200, title: 'Camera offline',
    brief: 'The door camera was moved to VLAN 30 "for security". Now the NVR cannot see it at all.',
    intro: 'Moving a device to another VLAN moves it to another network. It keeps its old address — which is now on the wrong street — and nothing routes to it until VLAN 30 has a gateway.',
    terms: [['VLAN', 'A separate network on the same switch.'], ['nc -zv', 'Tries to open a connection to one port and reports whether it worked.']],
    setup(net) { const B = builder(net); const { sw } = base(B, { poe: true }); const nas = B.D('nas', 'nas', 0, 110, { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 4000 }, { type: 'hdd', gb: 4000 }] } }); B.L(sw, nas); addWorkload(nas, { kind: 'docker', app: 'frigate' }); const cam = B.D('camera', 'Cam door', 260, 110); B.L(sw, cam, { len: 20 }); labAutoAddress(net); cam.vlan = 30; },
    goals: [
      { text: 'Diagnose: from the NAS, test the camera\'s video port', optional: true, event: true, why: 'nc tries to connect to one port; the ↳ line explains why it fails.', how: ['NAS terminal: nc -zv <camera ip> 554'], check: (C) => ran(C, /^(nc|ncat|telnet)\b/, C.dev('nas')?.id) },
      { text: 'Keep the camera on VLAN 30', why: 'The security idea is right — the fix is to finish the job, not undo it.', how: ['Leave the camera\'s VLAN at 30'], check: (C) => +C.dev('Cam door').vlan === 30 },
      { text: 'Give the router an interface on VLAN 30', why: 'VLAN 30 has no gateway yet, so nothing can route in or out of it.', how: ['Router terminal: ip addr add 192.168.30.1/24 dev br-lan.30'], check: (C) => (C.dev('router').vlans || []).some((f) => +f.vlan === 30) },
      { text: 'Give the camera an address in 192.168.30.0/24', why: 'Its old 192.168.1.x address is on the wrong street now.', how: ['Camera terminal: ip addr add 192.168.30.10/24 dev eth0', 'ip route add default via 192.168.30.1', 'Or Auto IP'], check: (C) => { const f = (C.dev('router').vlans || []).find((x) => +x.vlan === 30), c = C.dev('Cam door'); return !!f && validIp(c.ip) && sameNet(c.ip, f.ip, +f.prefix || 24); } },
      { text: 'The NAS can pull its video (RTSP 554)', why: 'The router now routes between the LAN and VLAN 30, so the NAS reaches the camera again.', how: ['NAS terminal: nc -zv 192.168.30.10 554'], check: (C) => { const c = C.dev('Cam door'); return validIp(c.ip) && reach(C.net, C.hostOf('nas'), c.ip, { port: 554 }, C.H).ok; } },
    ],
    learn: 'Moving a device to a VLAN moves it to a different network: it needs an address in that VLAN\'s subnet and a gateway there.',
  },
  {
    id: 'fix-full', kind: 'fix', level: 2, xp: 150, title: 'NAS is full',
    brief: 'Frigate recordings and Immich filled the NAS. Make room without deleting the apps.',
    intro: 'A full disk breaks things in odd ways: recordings stop, uploads fail, databases corrupt. ZFS also slows down badly above ~80 % full.',
    terms: [['df -h', 'Shows each filesystem\'s size, used and free space.'], ['Resilver', 'ZFS copying data onto a replaced disk.']],
    setup(net) { const B = builder(net); const { sw } = base(B); const nas = B.D('nas', 'nas', 0, 110, { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 1000 }, { type: 'hdd', gb: 1000 }] } }); B.L(sw, nas); for (const a of ['frigate', 'immich']) addWorkload(nas, { kind: 'docker', app: a }); apps(nas)[0].disk = 900; apps(nas)[1].disk = 400; labAutoAddress(net); },
    goals: [
      { text: 'Diagnose: check the pool\'s free space', optional: true, event: true, why: 'df -h shows how full each filesystem is. Here the apps want 1.3 TB on a 1 TB mirror.', how: ['NAS terminal: df -h   (or zpool list)'], check: (C) => ran(C, /^(sudo\s+)?(df|zpool)\b/, C.dev('nas')?.id) },
      { text: 'Fix: enough usable disk space', why: 'A mirror is as big as its smallest disk. Replace both 1 TB disks with bigger ones (in real life one at a time, letting ZFS resilver in between) and the pool grows.', how: ['Select nas → Hardware → Disks: change both HDDs to 4 TB'], check: (C) => { const r = resources(C.dev('nas')); return r.disk <= r.store.total; } },
      { text: 'The pool still survives a disk failure', why: 'Switching to "single" would also make room — by throwing away your protection.', how: ['Keep the pool layout as Mirror'], check: (C) => storage(C.dev('nas')).redundancy >= 1 },
      { text: 'Frigate and Immich still installed', why: 'The goal was room for the apps, not fewer apps.', how: ['Leave both apps in place'], check: (C) => ['frigate', 'immich'].every((a) => C.allWl.some(({ w }) => w.app === a)) },
    ],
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
    hints: ['Two Pis + a small switch in a 10-inch rack. Pi OS can run Docker: add Pi-hole under VMs, containers & apps.', 'Plug both in, then point DNS at one Pi: router terminal dhcp dns <pi ip> (or select the router → DNS server). Want fixed addresses? In each Pi\'s terminal: sudo nmcli con mod "Wired connection 1" ipv4.method manual ipv4.addresses 192.168.1.11/24 ipv4.gateway 192.168.1.1, then sudo nmcli con up "Wired connection 1" (use .12 on the second Pi).', 'Smaller RAM (4 GB) and microSD cards keep the cost down.'],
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
MISSIONS.push(...CHALLENGES, ...JOBS);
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
    return { text: g.text, ok: ok || (!!g.event && !!sticky[i]), event: !!g.event, why: g.why || '', how: g.how || [], optional: !!g.optional };
  });
  const complete = goals.every((g) => g.ok || g.optional);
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
export const LEVELS = [[0, 'Newcomer'], [300, 'Tinkerer'], [700, 'Homelabber'], [1200, 'Sysadmin'], [1800, 'Installer'], [2700, 'Senior installer'], [3800, 'Lead engineer'], [5000, 'Architect']];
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
