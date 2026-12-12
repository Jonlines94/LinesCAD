// Installer jobs: field work at a customer's house or office, from an apprentice's first call-out to
// designing, commissioning and handing over a whole system. Same shape as the lessons in
// labmissions.js (setup, goals with why / how / check, optional and event goals), kind 'job'.
// Simulated: the network model answers the checks; nothing real is configured.
import { spec, tracePath, linkSpeed, netIssues, sameNet, validIp, wanLines } from './netmodel.js';
import { reach, parseForwards, labAutoAddress } from './labnet.js';
import { apps, addWorkload, upsLoad } from './homelab.js';
import { houseOf, addRoom, roomOfDev, mountOf, bestSignal, roomLabelAt, cableRun, houseIssues, ROOM_KINDS } from './housemodel.js';
import { factoryReset, activate, isCam } from './labscan.js';
import { builder } from './labmissions.js';

// ================================================================ helpers
const all = (C) => [...netIssues(C.net), ...C.issues(), ...houseIssues(C.net)];
const errs = (C) => all(C).filter((i) => i.level === 'err');
const noErr = (C) => !errs(C).length;
const has = (C, re) => all(C).some((i) => re.test(i.msg));
const hostN = (C, name) => C.hostOf(name);
const online = (C, name) => { const h = hostN(C, name); return !!h && reach(C.net, h, '1.1.1.1', {}, C.H).ok; };
const can = (C, from, toDev, port) => { const a = hostN(C, from), b = toDev && C.host(toDev.id); return !!a && !!b?.ip && reach(C.net, a, b.ip, port ? { port } : {}, C.H).ok; };
const rtr = (C) => C.dev('Router');
const inSub = (ip, gw, pre = 24) => validIp(ip) && validIp(gw) && sameNet(ip, gw, pre);
const inLan = (C, d) => inSub(d?.ip, rtr(C).ip, +rtr(C).prefix || 24) && d.gw === rtr(C).ip;
const oct = (ip) => +String(ip).split('.')[3];
const staticOk = (C, d) => !!d && d.addr === 'manual' && inLan(C, d) && oct(d.ip) >= 2 && oct(d.ip) <= 99;
const camsOf = (C) => C.net.devices.filter((d) => isCam(d) && d.type !== 'nvr');
const activeAll = (list) => list.length > 0 && list.every((d) => d.activated !== false);
const found = (C, d) => !!d && C.ev((e) => ['scan', 'find', 'capture'].includes(e.type) && (e.found || []).includes(d.id));
const poeOk = (C) => !has(C, /needs PoE|PoE load .* exceeds|gives at most/);
const conflict = (C) => has(C, /IP conflict/);
const webTo = (C, from, d, ui) => C.ev((e) => e.type === 'web' && e.ok && e.to === d?.id && (!from || e.from === C.dev(from)?.id) && (!ui || e.ui === ui));
const pathOk = (C, a, b) => { const p = tracePath(C.net, a.id, b.id); return !!p && p.links.every((id) => { const l = C.net.links.find((x) => x.id === id); return l && linkSpeed(C.net, l).mbps > 0; }) ? p : null; };
const wiredPath = (C, a, b) => { const p = pathOk(C, a, b); return !!p && p.links.every((id) => C.net.links.find((x) => x.id === id)?.media !== 'wifi'); };
const ran = (C, re) => C.ev((e) => e.type === 'cmd' && re.test(e.line));
const room = (C, d) => roomOfDev(C.net, d);
const signalIn = (C, r) => { const p = roomLabelAt(r); return bestSignal(C.net, { x: p[0], y: p[1], z: 1000, floor: r.floor })?.dbm ?? -120; };
const indoor = (C) => (C.net.house?.rooms || []).filter((r) => !ROOM_KINDS[r.kind]?.outside && r.kind !== 'cupboard');
const fwdTo = (C, ip) => parseForwards(rtr(C).forwards).filter((f) => f.to === ip);
const lensOk = (C) => !has(C, /house plan needs about/);
// Internet line in use from a host, and whether it stays online with one line marked down
const lineOf = (C, name) => { const h = hostN(C, name); const r = h && reach(C.net, h, '1.1.1.1', {}, C.H); return r?.ok ? r.wan : null; };
const survives = (C, name, down) => { if (!down) return false; const was = down.down; down.down = true; try { return !!lineOf(C, name); } finally { if (was) down.down = was; else delete down.down; } };

// ================================================================ site builders
function site(B, { lan = '192.168.1', sw = 'switch', wired = true } = {}) {
  const inet = B.D('internet', 'Internet', 0, -380, { isp: 500 }), ont = B.D('modem', 'ONT', 0, -270);
  const rt = B.D('router', 'Router', 0, -170, { ip: `${lan}.1`, prefix: 24 });
  B.L(inet, ont, { len: 900 });
  const s = sw ? B.D(sw, 'Switch', 0, -40) : null;
  if (wired) { B.L(ont, rt); if (s) B.L(rt, s); }
  return { inet, ont, rt, sw: s };
}
const pc = (B, sw, name = 'Office PC', x = -460, y = 110, extra = {}) => { const d = B.D('pc', name, x, y, { os: 'win11', ...extra }); if (sw) B.L(sw, d, { len: 12 }); return d; };
const camera = (B, sw, type, name, x, y, { pw, len = 20, ...extra } = {}) => {
  const d = B.D(type, name, x, y, extra);
  if (pw) activate(d, pw); else if (!extra.ip) factoryReset(d);
  if (sw) B.L(sw, d, { len });
  return d;
};
const at = (d, x, y, floor = 'f0', extra = {}) => Object.assign(d, { hx: x, hy: y, hf: floor }, extra);
// a two-storey house (mm): ground floor living / kitchen / hall / dining-office, first floor two
// bedrooms, bathroom, landing and a study, and a garden behind
function house(net, { garden = true } = {}) {
  delete net.house; const h = houseOf(net);
  h.floors = [{ id: 'f0', name: 'Ground floor' }, { id: 'f1', name: 'First floor' }];
  const R = (kind, x, y, w, hh, floor = 'f0', name) => addRoom(net, { kind, x, y, w, h: hh, floor, name });
  R('living', 0, 0, 5500, 4500); R('kitchen', 5500, 0, 5000, 4500); R('hall', 0, 4500, 2500, 3500); R('cupboard', 0, 7000, 1200, 1000, 'f0', 'Under stairs'); R('office', 2500, 4500, 8000, 3500, 'f0', 'Dining room');
  R('bedroom', 0, 0, 5500, 4500, 'f1'); R('bedroom', 5500, 0, 5000, 4500, 'f1', 'Back bedroom'); R('bathroom', 0, 4500, 3000, 3500, 'f1'); R('hall', 3000, 4500, 2500, 3500, 'f1', 'Landing'); R('office', 5500, 4500, 5000, 3500, 'f1', 'Study');
  if (garden) R('garden', 0, 8000, 10500, 9000, 'f0');
  return h;
}

// ================================================================ the jobs
// level 1 apprentice · 2 installer · 3 senior installer · 4 professional (design, commissioning, handover)
export const JOBS = [
  // ---------------------------------------------------------------- level 1
  {
    id: 'job-hookup', kind: 'job', level: 1, xp: 80, title: 'First call-out: plug it all in',
    brief: 'A new customer has moved in. The fibre is live, but the router, switch, PC, TV and printer are still in their boxes. Connect it all up and prove the Internet works from the PC.',
    intro: 'Every home network has the same backbone: the ISP\'s box (here a fibre ONT) feeds the router\'s WAN port, the router\'s LAN ports feed a switch, and the switch feeds everything else. Get the order right and the router hands every device an address automatically.',
    terms: [['ONT', 'Optical Network Terminal — the box where the fibre ends. It turns light into Ethernet for the router.'], ['WAN port', 'The router port facing the Internet (often a different colour). Only the ONT goes here.'], ['LAN ports', 'The router ports facing the house.'], ['DHCP', 'The router service that gives every device an IP address, gateway and DNS server.'], ['Switch', 'A box with many ports that joins wired devices into one network.']],
    setup(net) { const B = builder(net); const { sw } = site(B, { sw: 'uswitch', wired: false }); pc(B, null); B.D('tv', 'Lounge TV', 300, 110); B.D('printer', 'Printer', 0, 110, { addr: 'dhcp' }); void sw; },
    goals: [
      { text: 'Cable the ONT to the router\'s WAN port', why: 'The WAN port is the only port the router treats as "outside". Plug the ONT into a LAN port and the router has no Internet to share.', how: ['Drag from the ONT\'s blue dot onto the Router — the cable lands on the WAN port automatically.', 'In the 3D rack you can pick the port yourself: router port 5 is WAN.'], check: (C) => C.net.links.some((l) => { const o = C.dev('ONT'), r = rtr(C); return (l.a === o.id && l.b === r.id && l.pb === spec(r).wanPort) || (l.b === o.id && l.a === r.id && l.pa === spec(r).wanPort); }) },
      { text: 'Cable the switch to a router LAN port', why: 'The router only has four LAN ports. A switch turns one of them into eight (or 24) so every wired device in the house can join.', how: ['Drag from the Switch to the Router.'], check: (C) => !!pathOk(C, C.dev('Switch'), rtr(C)) },
      { text: 'Wire the PC, TV and printer to the switch', why: 'Wired beats Wi-Fi for anything that does not move: faster, steadier and no interference. TVs streaming 4K and printers that "disappear" are classic Wi-Fi complaints.', how: ['Drag from each device to the Switch.'], check: (C) => ['Office PC', 'Lounge TV', 'Printer'].every((n) => wiredPath(C, C.dev(n), rtr(C))) },
      { text: 'Every device gets an address from the router (DHCP)', why: 'Once cabled, each device asks the router for an address. Here Auto IP plays the part of DHCP.', how: ['Ribbon → Auto IP', 'Or on the PC: ipconfig /renew'], check: (C) => ['Office PC', 'Lounge TV', 'Printer'].every((n) => inLan(C, C.dev(n))) },
      { text: 'Prove it: ping 1.1.1.1 from the PC', event: true, why: 'A ping to an Internet address tests the whole chain at once — cable, address, gateway, router and fibre. Always prove the job works before you leave.', how: ['Select Office PC → Open terminal → ping 1.1.1.1'], check: (C) => C.ev((e) => e.type === 'ping' && e.ok && e.ip === '1.1.1.1' && e.from === C.dev('Office PC')?.id) },
      { text: 'Look at the router\'s admin page from the PC', optional: true, event: true, why: 'The router\'s admin page lists every device that took an address — a quick way to see that everything joined.', how: ['Office PC → Open browser → http://192.168.1.1'], check: (C) => C.ev((e) => e.type === 'web' && e.ok && e.ui === 'router') },
    ],
    learn: 'ONT → router WAN → router LAN → switch → devices. DHCP does the addressing; a ping to the Internet proves the whole chain.',
  },
  {
    id: 'job-addressing', kind: 'job', level: 1, xp: 90, title: 'The printer keeps disappearing',
    brief: 'Every few days the office PC "loses" the printer. It is on DHCP, so its address changes. Give it a fixed address outside the DHCP range and make sure the PC can print.',
    intro: 'Clients (PCs, phones) can have any address — you reach the Internet from them, nobody reaches them. Printers, cameras and servers are the opposite: other devices connect to them, so their address must never change. Installers give them a static address outside the range the router hands out.',
    terms: [['Static IP', 'An address typed into the device itself; it never changes.'], ['DHCP pool', 'The range the router hands out — here .100 to .254.'], ['ipconfig', 'Windows command that shows a PC\'s address, mask and gateway.'], ['Port 631', 'IPP — the Internet Printing Protocol.']],
    setup(net) { const B = builder(net); const { sw } = site(B); pc(B, sw); B.D('printer', 'Printer', 0, 110, { addr: 'dhcp' }); B.L(sw, net.devices.at(-1), { len: 8 }); import_auto(net); },
    goals: [
      { text: 'Check the PC\'s own settings with ipconfig', optional: true, event: true, why: 'Before changing anything, write down the network you are working in: the PC\'s address tells you the subnet (192.168.1.x) and its gateway is the router.', how: ['Office PC → Open terminal → ipconfig'], check: (C) => ran(C, /^ipconfig/i) },
      { text: 'Give the printer a static address between .2 and .99', why: 'Outside the DHCP pool (.100+) the router will never hand the same address to anything else, so nothing can collide with it.', how: ['Select the Printer → IP address 192.168.1.50, Gateway 192.168.1.1, then press Enter.', 'Addressing switches to "Static" by itself when you type an address.'], check: (C) => staticOk(C, C.dev('Printer')) },
      { text: 'No address conflicts on the network', why: 'Two devices on one address both stop working properly. Check uses the router\'s view of the network.', how: ['Ribbon → Check'], check: (C) => !conflict(C) },
      { text: 'The PC can reach the printer\'s print port (631)', why: 'A printer that answers ping but not on 631 is not printing. Test the service, not just the address.', how: ['Office PC → terminal → ping 192.168.1.50', 'curl http://192.168.1.50 shows its web page too.'], check: (C) => can(C, 'Office PC', C.dev('Printer'), 631) },
    ],
    learn: 'Things other devices connect to (printers, cameras, NAS) get static addresses outside the DHCP pool.',
  },
  {
    id: 'job-cable', kind: 'job', level: 1, xp: 100, title: 'Pick the right cable',
    brief: 'A 10-gig server sits 70 m from the core switch on Cat6 and only manages 5 G. The garage PC is 130 m away and gets nothing at all. Sort both runs.',
    intro: 'Copper Ethernet has hard limits. Every category stops at 100 m, and Cat6 only carries 10 G for 55 m. Past 100 m you need either a switch in the middle (it regenerates the signal) or fibre.',
    terms: [['Cat6', '10 G up to 55 m, 1–5 G up to 100 m.'], ['Cat6a', '10 G for the full 100 m — thicker, stiffer cable.'], ['100 m rule', 'No copper Ethernet run (including patch leads) may be longer than 100 m.'], ['Bottleneck', 'The slowest link on a path sets the speed of the whole path.']],
    setup(net) { const B = builder(net); const { rt } = site(B, { sw: null }); const core = B.D('aggsw', 'Core switch', 0, -40); B.L(rt, core); const s = B.D('server', 'Server', -300, 110, { os: 'ubuntu' }); B.L(core, s, { len: 70 }); const g = pc(B, null, 'Garage PC', 400, 110); B.L(core, g, { len: 130 }); import_auto(net); },
    goals: [
      { text: 'Server ↔ core switch runs at 10 G', why: 'At 70 m Cat6 falls back to 5 G. Cat6a is rated for 10 G over the full 100 m.', how: ['Click the Server\'s cable → Type: Cat6a.', 'Or move the server closer — under 55 m Cat6 does 10 G.'], check: (C) => (pathOk(C, C.dev('Server'), C.dev('Core switch'))?.bottleneck || 0) >= 10000 },
      { text: 'The garage PC has a working link', why: '130 m is over the 100 m limit for any copper cable. Put a small switch in the middle (each half under 100 m) — or use fibre.', how: ['Add an Unmanaged switch half way, cable core → it → Garage PC, and set each cable to about 65 m.', 'Delete the 130 m cable.'], check: (C) => !!pathOk(C, C.dev('Garage PC'), rtr(C)) },
      { text: 'The garage PC reaches the Internet', why: 'A link light is not a working connection. Address and gateway must be right too.', how: ['Ribbon → Auto IP', 'Garage PC terminal → ping 1.1.1.1'], check: (C) => online(C, 'Garage PC') },
      { text: 'No cable faults left', why: 'Check lists every run that is too long or too slow for what it connects.', how: ['Ribbon → Check'], check: (C) => !has(C, /no link|limited to 100 m/) },
    ],
    learn: 'Copper stops at 100 m; Cat6 does 10 G only to 55 m, Cat6a to 100 m. Longer runs need a switch in between or fibre.',
  },
  {
    id: 'job-poe', kind: 'job', level: 1, xp: 100, title: 'No power to the cameras',
    brief: 'The last installer fitted two cameras and a ceiling access point, cabled them back to the cupboard… and plugged them into an ordinary switch. None of them have power.',
    intro: 'PoE (Power over Ethernet) sends power down the same cable as the data, so a camera on a ceiling needs one cable and no socket. Only PoE switches (or injectors) supply it, and each has a total power budget.',
    terms: [['PoE (802.3af)', 'Up to about 15 W per port — enough for most cameras.'], ['PoE+ (802.3at)', 'Up to 30 W per port — access points, PTZ cameras.'], ['PoE budget', 'The total watts a switch can give across all ports.'], ['PD', 'Powered device: the camera or AP taking power.']],
    setup(net) { const B = builder(net); const { sw } = site(B, { sw: 'uswitch' }); pc(B, sw); camera(B, sw, 'camera', 'Cam drive', 200, 110, { pw: 'Install2026a', len: 25 }); camera(B, sw, 'camera', 'Cam garden', 350, 110, { pw: 'Install2026a', len: 30 }); B.L(sw, B.D('ap', 'AP landing', 500, 110), { len: 15 }); import_auto(net); },
    goals: [
      { text: 'Every camera and access point gets PoE', why: 'An ordinary switch passes data but no power. Swap it for a PoE switch (or add an injector per device).', how: ['Delete the Unmanaged switch, add a PoE+ switch and re-cable — or select the switch and look at Check for the warning text.'], check: (C) => !has(C, /needs PoE/) },
      { text: 'Stay inside the PoE budget', why: 'Two 6.5 W cameras and a 15 W AP need 28 W. A switch with a 150 W budget has plenty spare — keep 20 % headroom for winter (IR lights and heaters draw more).', how: ['Check shows the PoE load against the budget.'], check: (C) => !has(C, /PoE load .* exceeds|gives at most/) },
      { text: 'The PC can open both camera pages', why: 'Powered and addressed: the final test is the camera\'s own web page.', how: ['Ribbon → Auto IP', 'Office PC → Open browser → each camera\'s address'], check: (C) => !has(C, /needs PoE/) && ['Cam drive', 'Cam garden'].every((n) => can(C, 'Office PC', C.dev(n), 80)) },
    ],
    learn: 'Cameras and APs on ceilings run on PoE. Check every device\'s draw against the port limit and the switch\'s total budget.',
  },
  {
    id: 'job-deadspot', kind: 'job', level: 1, xp: 110, title: 'Dead spot in the back bedroom',
    brief: 'The router lives in the cupboard under the stairs. Upstairs in the back bedroom the laptop barely connects. Add a wired access point so the room gets a good signal.',
    intro: 'Wi-Fi fades with distance and every wall and floor costs signal. One router in a corner rarely covers a whole house. A ceiling access point, cabled back to the switch, gives a strong signal where it is needed — far better than a plug-in extender, which halves the speed.',
    terms: [['dBm', 'Signal strength. −50 is excellent, −67 is good enough for video calls, −75 is poor, −85 is unusable.'], ['Access point (AP)', 'A Wi-Fi radio cabled to the network.'], ['Wired backhaul', 'The AP\'s connection back to the network is a cable, not Wi-Fi.'], ['Heat map', 'The house plan coloured by signal strength.']],
    setup(net) {
      const B = builder(net); const { rt, sw } = site(B, { sw: 'poeswitch' }); house(net);
      at(rt, 300, 7300, 'f0'); at(sw, 900, 7700, 'f0');
      const lap = B.D('laptop', 'Laptop', 600, 180, { os: 'win11' }); at(lap, 9800, 600, 'f1'); B.L(rt, lap, { media: 'wifi' });
      import_auto(net);
    },
    goals: [
      { text: 'Add an access point upstairs and place it on the plan', why: 'Put the AP where the signal is needed — on the ceiling of the landing or the room itself. Ceiling-mounted APs spread signal downwards and sideways like a light bulb.', how: ['Add a Wi-Fi 6 access point, open the House plan (ribbon) and drag it from the tray onto the first floor.'], check: (C) => C.net.devices.some((d) => spec(d).ap && d.type !== 'router' && d.hf === 'f1' && room(C, d)) },
      { text: 'Cable it back to the PoE switch (wired backhaul)', why: 'A wired AP gives its full speed to its clients. A mesh or extender that relays over Wi-Fi spends half its airtime talking to the router.', how: ['Drag from the AP to the Switch. The PoE switch powers it.'], check: (C) => C.net.devices.some((d) => spec(d).ap && d.type !== 'router' && d.hf === 'f1' && wiredPath(C, d, rtr(C))) },
      { text: 'Connect the laptop to the new access point', why: 'Devices stay on the AP they first joined (sticky clients). Reconnecting moves it to the strong one.', how: ['Delete the laptop\'s Wi-Fi link to the router and drag from the laptop to the new AP.'], check: (C) => C.net.links.some((l) => l.media === 'wifi' && [l.a, l.b].includes(C.dev('Laptop').id) && C.net.devices.some((d) => spec(d).ap && d.type !== 'router' && [l.a, l.b].includes(d.id))) },
      { text: 'The back bedroom gets a good signal (−67 dBm or better)', why: '−67 dBm is the usual target for video calls and streaming. Check the heat map on the first floor.', how: ['House plan → first floor → Heat map', 'Move the AP nearer the bedroom if it is still yellow.'], check: (C) => { const r = (C.net.house?.rooms || []).find((x) => x.name === 'Back bedroom'); return !!r && signalIn(C, r) >= -67; } },
      { text: 'The laptop reaches the Internet', why: 'Prove it works for the customer, on their device.', how: ['Ribbon → Auto IP', 'Laptop terminal → ping 1.1.1.1'], check: (C) => online(C, 'Laptop') },
    ],
    learn: 'Cover a house with wired ceiling APs placed where people are — not one router in a corner, and not extenders.',
  },
  {
    id: 'job-firstcam', kind: 'job', level: 1, xp: 120, title: 'Install your first camera',
    brief: 'Fit a dome camera over the drive. The customer\'s network is 192.168.0.x. Out of the box the camera sits on 192.168.1.64 with no password — find it, activate it, give it an address on their network and open its page.',
    intro: 'This is how real IP cameras arrive: a factory address that is usually NOT on the customer\'s network, and no password until you "activate" it. The browser cannot reach it, a ping sweep will not see it — you find it at layer 2, with a camera finder tool, an ARP scan or a packet capture.',
    terms: [['Factory default', 'The address a device ships with (192.168.1.64 for these cameras).'], ['Activation', 'Setting the admin password the first time. Until then the camera does nothing useful.'], ['Layer 2', 'The Ethernet level: MAC addresses and broadcasts. Works whatever the IP addresses are, as long as you share the switch.'], ['Device Finder', 'A camera maker\'s discovery tool (on the PC: Installer tools).']],
    setup(net) { const B = builder(net); const { sw } = site(B, { lan: '192.168.0', sw: 'poeswitch' }); pc(B, sw); camera(B, sw, 'domecam', 'Drive cam', 300, 110, { len: 22 }); import_auto(net); },
    goals: [
      { text: 'Find the camera from the PC', optional: true, event: true, why: 'Net Scan on 192.168.0.0/24 finds nothing — the camera is on another subnet. Device Finder, arp-scan or a packet capture hear it at layer 2.', how: ['Select Office PC → Installer tools → Device Finder', 'Or PacketScope → Capture and look for WS-Discovery / ARP from 192.168.1.64'], check: (C) => found(C, C.dev('Drive cam')) },
      { text: 'Activate it with a strong admin password', why: 'Unactivated cameras are the classic way homes get hacked. Use a strong, unique password and write it on the handover sheet for the customer.', how: ['Device Finder → click the camera → set and confirm the password → Activate'], check: (C) => C.dev('Drive cam').activated !== false },
      { text: 'Give it a static address on the customer\'s network (192.168.0.x)', why: 'Pick a free address outside the DHCP pool, with the router as gateway — so the NVR and the customer\'s phone app can always find it.', how: ['Device Finder → Suggest → enter the admin password → Modify'], check: (C) => inLan(C, C.dev('Drive cam')) },
      { text: 'Open the camera\'s page from the PC', event: true, why: 'Now that it is on the same subnet, the browser can reach it. Log in and check the picture.', how: ['Device Finder → Open in browser', 'Or the browser: http://<new address>'], check: (C) => webTo(C, 'Office PC', C.dev('Drive cam'), 'camera') },
      { text: 'Log in and check the live view', optional: true, event: true, why: 'Always look at the actual picture before you get off the ladder: focus, angle, IR at night.', how: ['Sign in with the password you set'], check: (C) => C.ev((e) => e.type === 'camlogin' && e.to === C.dev('Drive cam').id) },
    ],
    learn: 'New cameras: find at layer 2 → activate → re-address into the customer\'s subnet → verify the picture.',
  },
  // ---------------------------------------------------------------- level 2
  {
    id: 'job-nvr', kind: 'job', level: 2, xp: 160, title: 'Four cameras and an NVR',
    brief: 'Four dome cameras and an 8-channel NVR, all straight from their boxes. Every camera is on 192.168.1.64 — the same address. Get all five devices activated, on their own addresses, and recording.',
    intro: 'Four identical factory addresses on one network is an IP conflict: only one of them answers at a time. The Device Finder lists them by MAC address, so you can activate and re-address them one by one. The NVR then pulls each camera\'s video over RTSP.',
    terms: [['NVR', 'Network Video Recorder: records the cameras\' streams to its own disks.'], ['RTSP (554)', 'The streaming protocol an NVR uses to pull video from a camera.'], ['MAC address', 'The hardware address burnt into a network card — unique, even when the IPs clash.'], ['Channel', 'One camera slot on the NVR.']],
    setup(net) { const B = builder(net); const { sw } = site(B, { sw: 'poeswitch' }); pc(B, sw); camera(B, sw, 'nvr', 'NVR', -200, 110, { len: 2 }); for (let i = 1; i <= 4; i++) camera(B, sw, 'domecam', `Cam ${i}`, 100 + i * 140, 110, { len: 10 + i * 8 }); import_auto(net); },
    goals: [
      { text: 'Activate the NVR', why: 'The NVR stores the customer\'s footage — it needs its own strong password before anything else.', how: ['Office PC → Installer tools → Device Finder → NVR → Activate'], check: (C) => C.dev('NVR').activated !== false },
      { text: 'Activate all four cameras', why: 'Each camera has its own admin password (or the same strong one, recorded on the handover sheet).', how: ['Device Finder: click each one (they differ by MAC) → Activate'], check: (C) => activeAll(camsOf(C)) },
      { text: 'Every camera and the NVR on its own address in 192.168.1.x', why: 'Number them in a block — e.g. NVR .60, cameras .61–.64 — so anyone after you can see what is what.', how: ['Device Finder → Modify network parameters for each', 'Or type the IP and gateway in each device\'s properties'], check: (C) => [C.dev('NVR'), ...camsOf(C)].every((d) => staticOk(C, d)) && !conflict(C) },
      { text: 'The NVR can pull video from every camera (RTSP 554)', why: 'Same subnet, unique addresses, activated: the NVR can now connect to each camera\'s stream.', how: ['NVR page → Live view shows each channel'], check: (C) => { const n = C.host(C.dev('NVR').id); return camsOf(C).every((c) => n && reach(C.net, n, c.ip, { port: 554 }, C.H).ok); } },
      { text: 'Open the NVR\'s page from the PC', event: true, why: 'Show the customer all four channels on one screen before you leave.', how: ['Browser → http://<NVR address>'], check: (C) => webTo(C, 'Office PC', C.dev('NVR'), 'camera') },
    ],
    learn: 'Identical factory addresses conflict. Activate and re-address cameras one at a time (by MAC), in a tidy numbered block.',
  },
  {
    id: 'job-conflict', kind: 'job', level: 2, xp: 130, title: 'The printer and the laptop keep fighting',
    brief: 'Someone set the printer to 192.168.1.101 by hand — inside the DHCP pool. Today the router gave the same address to the laptop. Both work on and off. Find and fix it.',
    intro: 'A static address inside the DHCP pool is a time bomb: one day the router hands it to something else. The symptom is maddening — things work, then do not, depending on which device answered last. arp -a or a scan shows two MAC addresses claiming one IP.',
    terms: [['IP conflict', 'Two devices with the same address.'], ['ARP', 'How a device finds the MAC address that owns an IP. A conflict shows up as the MAC changing.'], ['DHCP reservation', 'Telling the router to always give one device the same address — the other clean fix.']],
    setup(net) { const B = builder(net); const { sw } = site(B); pc(B, sw); const pr = B.D('printer', 'Printer', 0, 110, { ip: '192.168.1.101', prefix: 24, gw: '192.168.1.1', addr: 'manual' }); B.L(sw, pr, { len: 6 }); const lap = B.D('laptop', 'Laptop', 300, 110, { os: 'win11', ip: '192.168.1.101', prefix: 24, gw: '192.168.1.1', addr: 'dhcp' }); B.L(sw, lap, { len: 4 }); import_auto(net); },
    goals: [
      { text: 'Diagnose: scan the network from the PC', optional: true, event: true, why: 'Net Scan or nmap flag two devices answering on one address.', how: ['Office PC → Installer tools → Net Scan → Start', 'Or terminal: nmap -sn 192.168.1.0/24'], check: (C) => C.ev((e) => e.type === 'scan') },
      { text: 'Move the printer to a static address outside the pool', why: 'Fix the cause (the badly chosen static), not the symptom.', how: ['Printer properties → IP 192.168.1.50, gateway 192.168.1.1'], check: (C) => staticOk(C, C.dev('Printer')) },
      { text: 'No more conflicts', why: 'The laptop keeps its DHCP address; the printer has its own.', how: ['Ribbon → Check'], check: (C) => !conflict(C) },
      { text: 'The laptop can print', why: 'Test from the device the customer complained about.', how: ['Laptop terminal → ping the printer'], check: (C) => can(C, 'Laptop', C.dev('Printer'), 631) },
    ],
    learn: 'Statics live outside the DHCP pool (or use a DHCP reservation). Conflicts cause "works sometimes" faults.',
  },
  {
    id: 'job-doorbell', kind: 'job', level: 2, xp: 160, title: 'Video doorbell at the front door',
    brief: 'Fit a PoE video doorbell by the front door, in the hall. Plan where it goes, cut the cable to the length the plan says, then activate it and get it on the network.',
    intro: 'Professional installs start on paper. Placing the doorbell on the house plan tells you the mounting height and the real cable length — up the wall, along the skirting, down to the switch under the stairs — so you buy and cut the right amount of cable.',
    terms: [['Mounting height', 'Doorbells go at about 1.2–1.5 m so the camera sees faces, not hats.'], ['Cable run', 'The real route: along walls and up/down, not a straight line.'], ['Slack', 'An extra metre left at each end for re-termination.']],
    setup(net) { const B = builder(net); const { rt, sw } = site(B, { sw: 'poeswitch' }); house(net); at(rt, 300, 7300, 'f0'); at(sw, 900, 7700, 'f0'); const p = pc(B, sw, 'Office PC'); at(p, 8500, 6800, 'f0'); B.D('doorbell', 'Doorbell', 300, 110, { mount: 'wall', hz: 2100 }); factoryReset(net.devices.at(-1)); import_auto(net); },
    goals: [
      { text: 'Place the doorbell in the hall on the plan', why: 'The front door is in the hall. Place it there so the plan knows where the cable starts.', how: ['Ribbon → House plan → drag the Doorbell from the tray into the Hall'], check: (C) => room(C, C.dev('Doorbell'))?.kind === 'hall' },
      { text: 'Mounted on the wall at 1.2–1.5 m', why: 'Face height. Too high and you see the tops of heads; too low and children can reach it.', how: ['Select the doorbell on the plan → Mounted: On the wall, Height 1.3 (metres)'], check: (C) => { const m = mountOf(C.net, C.dev('Doorbell')); return m.mount === 'wall' && m.z >= 1200 && m.z <= 1500; } },
      { text: 'Cable it to the PoE switch, with the length from the plan', why: 'The plan works out the real run. Order cable by these numbers, not by guessing.', how: ['Drag from the doorbell to the Switch', 'House plan → Cable lengths from plan'], check: (C) => { const d = C.dev('Doorbell'), l = C.net.links.find((x) => (x.a === d.id || x.b === d.id) && x.media !== 'wifi'); const m = l && cableRun(C.net, l); return !!l && m != null && Math.abs(+l.len - m) <= 1 && !!pathOk(C, d, rtr(C)); } },
      { text: 'Activate it and give it a static address', why: 'Same as any camera: find, activate, re-address.', how: ['Office PC → Installer tools → Device Finder'], check: (C) => C.dev('Doorbell').activated !== false && staticOk(C, C.dev('Doorbell')) },
      { text: 'Open its page from the PC', event: true, why: 'Check the picture and the call button before you leave.', how: ['Device Finder → Open in browser'], check: (C) => webTo(C, 'Office PC', C.dev('Doorbell'), 'camera') },
    ],
    learn: 'Plan it first: placement and mounting height give the real cable length. Then find, activate, address, test.',
  },
  {
    id: 'job-loop', kind: 'job', level: 2, xp: 130, title: 'The network keeps falling over',
    brief: 'Since the customer "tidied the cables" the whole network freezes every few minutes. There are two cheap unmanaged switches — and now two cables between them.',
    intro: 'Two cables between two unmanaged switches make a loop. A broadcast goes round and round for ever, multiplying until the network drowns: a broadcast storm. Managed switches run Spanning Tree and block the spare path; cheap ones do not.',
    terms: [['Loop', 'Two paths between the same switches.'], ['Broadcast storm', 'Broadcasts circling a loop forever, saturating every link.'], ['Spanning Tree (STP)', 'What managed switches use to switch off redundant paths automatically.']],
    setup(net) { const B = builder(net); const { rt } = site(B, { sw: null }); const a = B.D('uswitch', 'Lounge switch', -200, -40), b = B.D('uswitch', 'Study switch', 200, -40); B.L(rt, a); B.L(a, b, { len: 12 }); B.L(a, b, { len: 14 }); pc(B, b, 'Study PC', 200, 110); B.L(a, B.D('tv', 'Lounge TV', -200, 110)); import_auto(net); },
    goals: [
      { text: 'Check the network to find the loop', optional: true, event: true, why: 'Check names the switches in the loop. On site, the clue is every port light flashing at once.', how: ['Ribbon → Check'], check: (C) => C.ev((e) => e.type === 'check') },
      { text: 'Remove the loop', why: 'Unplug one of the two cables between the switches. (Or replace them with managed switches, which block the spare path themselves.)', how: ['Click one of the cables between the switches → Delete'], check: (C) => !has(C, /Switching loop/) },
      { text: 'Both switches still connected', why: 'Remove one cable, not both.', how: ['Lounge switch and Study switch must still be linked'], check: (C) => !!pathOk(C, C.dev('Study switch'), rtr(C)) },
      { text: 'Study PC and TV reach the Internet', why: 'Prove it is fixed for the customer.', how: ['Study PC terminal → ping 1.1.1.1'], check: (C) => online(C, 'Study PC') && online(C, 'Lounge TV') },
    ],
    learn: 'One path between any two switches — unless they are managed and run Spanning Tree.',
  },
  {
    id: 'job-25g', kind: 'job', level: 2, xp: 130, title: 'Paid for 2.5 gig, getting 1',
    brief: 'A video editor bought a 2.5 GbE NAS and a 2.5 GbE mini PC, but copies crawl at 1 Gb/s. Find the bottleneck and fix it.',
    intro: 'A network path is as fast as its slowest part: every port and cable between two devices must support the speed. One old gigabit switch in the middle caps everything at 1 G.',
    terms: [['2.5GBASE-T', '2.5 Gb/s over ordinary Cat5e / Cat6.'], ['Bottleneck', 'The slowest link on the path.'], ['Link speed', 'Agreed by the two ports at each end of a cable.']],
    setup(net) { const B = builder(net); const { sw } = site(B, { sw: 'uswitch' }); const ed = B.D('nuc', 'Editing PC', -300, 110, { os: 'win11' }); B.L(sw, ed, { len: 6, media: 'cat5e' }); const nas = B.D('nas', 'nas', 100, 110, { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 8000 }, { type: 'hdd', gb: 8000 }] } }); B.L(sw, nas, { len: 2 }); import_auto(net); },
    goals: [
      { text: 'Trace the path to find the slow link', optional: true, event: true, why: 'Trace shows every hop and its speed.', how: ['Ribbon → Trace, click the Editing PC then the NAS'], check: (C) => C.ev((e) => e.type === 'trace') },
      { text: 'Editing PC ↔ NAS runs at 2.5 G or faster', why: 'The 8-port unmanaged switch is gigabit. Swap it for a 2.5G switch — Cat5e is fine for 2.5 G at these lengths.', how: ['Replace the Unmanaged switch with a 2.5G desktop switch and re-cable', 'Or cable the NAS and PC to a 2.5G switch of their own'], check: (C) => (pathOk(C, C.dev('Editing PC'), C.dev('nas'))?.bottleneck || 0) >= 2500 },
      { text: 'Everything still reaches the Internet', why: 'Do not break the rest of the house while you fix one room.', how: ['Auto IP, then ping 1.1.1.1 from the Editing PC'], check: (C) => online(C, 'Editing PC') && online(C, 'nas') },
    ],
    learn: 'Every port and cable on the path must support the speed — the slowest one wins.',
  },
  {
    id: 'job-iotvlan', kind: 'job', level: 2, xp: 170, title: 'Smart home on its own network',
    brief: 'The customer has a smart-home hub, an EV charger and a solar inverter wired in. They want them kept away from the family\'s PCs. Put them on VLAN 30 with their own subnet, keep their Internet, and stop them reaching the home network.',
    intro: 'IoT gadgets are rarely updated. A VLAN puts them on a separate network on the same switch; the router sits between the two and its firewall decides what may cross. The home network can still reach them, but not the other way round.',
    terms: [['VLAN', 'A separate network sharing the same switches, set per port.'], ['VLAN interface', 'The router\'s address on that VLAN — its gateway (192.168.30.1).'], ['Firewall rule', 'block SRC DST: stop connections starting from SRC to DST.']],
    setup(net) { const B = builder(net); const { sw } = site(B); pc(B, sw); for (const [t, n, x] of [['hub', 'Hub', 100], ['evcharger', 'EV charger', 250], ['solar', 'Inverter', 400]]) B.L(sw, B.D(t, n, x, 110), { len: 15 }); import_auto(net); },
    goals: [
      { text: 'Put the hub, charger and inverter on VLAN 30', why: 'On a managed switch each port can be in its own VLAN.', how: ['Each device → VLAN 30', 'Or Switch terminal: vlan access <port> 30'], check: (C) => ['Hub', 'EV charger', 'Inverter'].every((n) => +C.dev(n).vlan === 30) },
      { text: 'Give the router an interface on VLAN 30 (192.168.30.1/24)', why: 'A new network needs a gateway.', how: ['Router terminal: ip addr add 192.168.30.1/24 dev br-lan.30', 'Or the router\'s admin page → VLAN interfaces: 30 192.168.30.1/24'], check: (C) => (rtr(C).vlans || []).some((f) => +f.vlan === 30) },
      { text: 'Give them addresses in 192.168.30.x', why: 'They moved street — new addresses and the new gateway.', how: ['Ribbon → Auto IP'], check: (C) => ['Hub', 'EV charger', 'Inverter'].every((n) => { const d = C.dev(n), f = (rtr(C).vlans || []).find((x) => +x.vlan === 30); return f && inSub(d.ip, f.ip, f.prefix || 24) && d.gw === f.ip; }) },
      { text: 'Block VLAN 30 from the home network', why: 'One rule on the router: anything starting on 192.168.30.0/24 may not reach 192.168.1.0/24.', how: ['Router terminal: fw add block 192.168.30.0/24 192.168.1.0/24'], check: (C) => !can(C, 'Hub', C.dev('Office PC')) && !can(C, 'EV charger', C.dev('Office PC')) },
      { text: 'They still reach the Internet', why: 'The charger needs its tariff updates and the inverter reports to its app.', how: ['Do not block "any" — only the home subnet.'], check: (C) => online(C, 'Hub') && online(C, 'EV charger') && online(C, 'Inverter') },
      { text: 'The PC can still reach the hub', why: 'Rules block who starts a connection. The PC starts it, so it is allowed.', how: ['Office PC terminal → ping 192.168.30.x'], check: (C) => can(C, 'Office PC', C.dev('Hub')) },
    ],
    learn: 'Untrusted devices go on their own VLAN; the router\'s firewall lets home → IoT but not IoT → home.',
  },
  {
    id: 'job-lostip', kind: 'job', level: 2, xp: 150, title: 'The installer before you',
    brief: 'A garage camera was set up years ago by someone else. Nobody knows its address — the customer only has the password, "Garage2019". Find it, bring it onto the network and open its page.',
    intro: 'A device with an unknown static address on the wrong subnet is invisible to the browser and to ping sweeps. But it still chatters at layer 2: gratuitous ARP and camera Hello messages give its address away to anyone listening on the same switch.',
    terms: [['Packet capture', 'Recording the packets a network card hears (Wireshark-style).'], ['Gratuitous ARP', 'A device announcing "this IP is me" — tells you its address.'], ['arp-scan', 'Asks every address in a range at layer 2, so it finds devices even on another subnet.']],
    setup(net) { const B = builder(net); const { sw } = site(B, { sw: 'poeswitch' }); pc(B, sw); const lx = B.D('laptop', 'Engineer laptop', -200, 220, { os: 'ubuntu' }); B.L(sw, lx, { len: 3 }); camera(B, sw, 'camera', 'Garage cam', 300, 110, { ip: '10.1.1.50', prefix: 24, gw: '10.1.1.1', addr: 'manual', len: 35 }); activate(net.devices.at(-1), 'Garage2019'); import_auto(net); },
    goals: [
      { text: 'Discover the camera\'s address', event: true, why: 'Listen or ask at layer 2. Any of these works — try more than one.', how: ['Office PC → Installer tools → PacketScope → Capture, look at ARP / WS-Discovery', 'Device Finder', 'Engineer laptop terminal: sudo arp-scan 10.1.1.0/24 (or sudo tcpdump -c 20)'], check: (C) => found(C, C.dev('Garage cam')) },
      { text: 'Re-address it into 192.168.1.x with the router as gateway', why: 'You need the admin password for this — which is why the handover sheet matters.', how: ['Device Finder → Modify (password Garage2019)'], check: (C) => staticOk(C, C.dev('Garage cam')) },
      { text: 'Open its page from the PC', event: true, why: 'Confirm it is reachable and still recording.', how: ['Browser → http://<new address>'], check: (C) => webTo(C, 'Office PC', C.dev('Garage cam'), 'camera') },
    ],
    learn: 'Unknown address? Listen at layer 2 — ARP, discovery Hellos and arp-scan give it away.',
  },
  // ---------------------------------------------------------------- level 3
  {
    id: 'job-remote', kind: 'job', level: 3, xp: 200, title: 'Cameras on the phone — safely',
    brief: 'The customer\'s nephew "set up remote viewing" by forwarding ports 80 and 554 on the router straight to the NVR and a camera. Close those holes and give the customer secure remote access with a VPN instead.',
    intro: 'Port-forwarding a camera or NVR puts its login page on the whole Internet — bots try default passwords on them all day. A VPN (WireGuard) opens one encrypted port: the phone joins the home network first, then views the cameras as if it were in the house.',
    terms: [['Port forward', 'Router rule sending an outside port to an inside device.'], ['VPN', 'An encrypted tunnel from the phone into the home network.'], ['WireGuard', 'A modern, fast VPN — UDP port 51820.']],
    setup(net) { const B = builder(net); const { rt, sw } = site(B, { sw: 'poeswitch' }); pc(B, sw); const nvr = camera(B, sw, 'nvr', 'NVR', -200, 110, { pw: 'Install2026a', len: 2 }); const c = camera(B, sw, 'domecam', 'Cam front', 200, 110, { pw: 'Install2026a' }); const pi = B.D('pi', 'pi', 400, 110, { os: 'rpios', pkgs: ['docker'], hw: { cpu: 'bcm2712', ram: 4, disks: [{ type: 'sd', gb: 64 }] } }); B.L(sw, pi, { len: 2 }); import_auto(net); for (const d of [nvr, c]) d.addr = 'manual'; rt.forwards = `80 ${nvr.ip}\n554 ${c.ip}`; },
    goals: [
      { text: 'No port forwards to the NVR or any camera', why: 'Close the doors first.', how: ['Router admin page → Port forwarding: delete both lines', 'Or Router terminal: portfwd list · portfwd del 1'], check: (C) => [C.dev('NVR'), ...camsOf(C)].every((d) => !fwdTo(C, d.ip).length) },
      { text: 'Run WireGuard on the Pi', why: 'The Pi is always on and cheap to run — a good VPN endpoint.', how: ['Select pi → Add → Docker app → WireGuard', 'Or pi terminal: docker run -d --name wg -p 51820:51820/udp ghcr.io/wg-easy/wg-easy'], check: (C) => apps(C.dev('pi')).some((w) => w.app === 'wireguard' && w.running !== false) },
      { text: 'Forward UDP 51820 to the Pi', why: 'The only open port: WireGuard ignores anyone without the right key, so the port does not even answer scans.', how: ['Router terminal: portfwd add 51820 <pi address>'], check: (C) => fwdTo(C, C.dev('pi').ip).some((f) => f.port === 51820) },
      { text: 'The NVR is still reachable from inside', why: 'Through the VPN the phone is "inside", so this is what it will see.', how: ['Office PC browser → http://<NVR address>'], check: (C) => can(C, 'Office PC', C.dev('NVR'), 80) },
    ],
    learn: 'Never port-forward cameras or NVRs. One VPN port, then everything is reached from inside.',
  },
  {
    id: 'job-swap', kind: 'job', level: 3, xp: 220, title: 'After the router swap',
    brief: 'The ISP sent a new router that uses 192.168.0.x. PCs got new addresses by DHCP, but the NAS, printer and two cameras were static on 192.168.1.x — and vanished. Find them and move them over. The camera password is Customer2024.',
    intro: 'Statics do not follow a subnet change. Everything set by hand keeps its old address and old gateway, and becomes unreachable. A layer-2 scan finds them; then each is moved one by one.',
    terms: [['Subnet change', 'When the router\'s LAN moves (192.168.1.x → 192.168.0.x).'], ['Stranded device', 'A static device still on the old subnet.']],
    setup(net) { const B = builder(net); const { sw } = site(B, { lan: '192.168.0', sw: 'poeswitch' }); pc(B, sw); const lx = B.D('laptop', 'Engineer laptop', -200, 220, { os: 'ubuntu' }); B.L(sw, lx, { len: 3 });
      const st = (d, ip) => Object.assign(d, { ip, prefix: 24, gw: '192.168.1.1', addr: 'manual' });
      const nas = B.D('nas', 'nas', -100, 110, { os: 'truenas', pool: 'mirror', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 4000 }, { type: 'hdd', gb: 4000 }] } }); st(nas, '192.168.1.20'); B.L(sw, nas, { len: 2 });
      const pr = B.D('printer', 'Printer', 50, 110); st(pr, '192.168.1.30'); B.L(sw, pr, { len: 8 });
      for (const [n, ip, x] of [['Cam front', '192.168.1.64', 200], ['Cam back', '192.168.1.65', 340]]) { const c = camera(B, sw, 'camera', n, x, 110, { ip, prefix: 24, gw: '192.168.1.1', addr: 'manual', len: 25 }); activate(c, 'Customer2024'); }
      import_auto(net); },
    goals: [
      { text: 'Find the stranded devices', optional: true, event: true, why: 'A ping sweep of 192.168.0.0/24 misses them. Scan the old range at layer 2.', how: ['Engineer laptop: sudo arp-scan 192.168.1.0/24', 'Office PC → Installer tools → Device Finder (cameras)'], check: (C) => found(C, C.dev('nas')) || found(C, C.dev('Cam front')) },
      { text: 'NAS on 192.168.0.x with the new gateway', why: 'Keep the last number the same (.20) — everyone\'s shortcuts and mapped drives change by one digit only.', how: ['NAS terminal: sudo ip addr add 192.168.0.20/24 dev enp1s0 · sudo ip route replace default via 192.168.0.1', 'Or its properties'], check: (C) => staticOk(C, C.dev('nas')) },
      { text: 'Printer moved too', why: 'Same street, same house number: .30.', how: ['Printer properties → 192.168.0.30, gateway 192.168.0.1'], check: (C) => staticOk(C, C.dev('Printer')) },
      { text: 'Both cameras moved', why: 'Device Finder works across subnets — use the customer\'s password.', how: ['Device Finder → each camera → Modify (password Customer2024)'], check: (C) => ['Cam front', 'Cam back'].every((n) => staticOk(C, C.dev(n))) },
      { text: 'No gateway or subnet faults left, PC reaches the NAS', why: 'Check finds anything still pointing at the old router.', how: ['Ribbon → Check', 'Office PC → ping the NAS'], check: (C) => !has(C, /gateway .* (outside|does not exist)|no device has the gateway/) && can(C, 'Office PC', C.dev('nas')) },
    ],
    learn: 'Changing the LAN subnet strands every static device. Inventory them first, then move each one.',
  },
  {
    id: 'job-garden', kind: 'job', level: 3, xp: 200, title: 'Office at the bottom of the garden',
    brief: 'A garden office 150 m from the house needs a proper wired connection. The previous plan was a single Cat6 run — which will not work. Do it with fibre.',
    intro: 'Past 100 m, and between buildings, fibre is the professional answer: no distance problem at this scale, immune to lightning and electrical interference, and no earth-potential difference between buildings. A media converter (or a switch with an SFP port) turns it back into copper.',
    terms: [['Multimode OM4', 'Fibre for up to ~400 m at 10 G — the usual choice on one site.'], ['Single-mode OS2', 'Fibre for kilometres.'], ['SFP', 'A slot that takes a fibre (or copper) module.'], ['Media converter', 'Fibre in, RJ45 out.']],
    setup(net) { const B = builder(net); const { sw } = site(B); pc(B, sw); const gs = B.D('switch8m', 'Garden switch', 400, 110); B.L(sw, gs, { len: 150 }); pc(B, gs, 'Garden PC', 400, 260); import_auto(net); },
    goals: [
      { text: 'Run fibre between the house and the garden office', why: 'Fibre from the house switch\'s SFP port to the office.', how: ['Add a Fibre media converter in the office', 'Drag from the house Switch to the media converter and set the cable to Fibre OM4 (it lands in an SFP port), 150 m', 'Cable the converter\'s RJ45 to the Garden switch, delete the old Cat6'], check: (C) => { const p = pathOk(C, C.dev('Garden PC'), rtr(C)); return !!p && p.links.some((id) => ['fibre', 'os2'].includes(C.net.links.find((l) => l.id === id)?.media)); } },
      { text: 'No copper run over 100 m', why: 'The old cable must go.', how: ['Delete the 150 m Cat6'], check: (C) => !C.net.links.some((l) => ['cat5e', 'cat6', 'cat6a'].includes(l.media) && +l.len > 100) },
      { text: 'The Garden PC reaches the Internet', why: 'Prove the whole path.', how: ['Auto IP, then ping 1.1.1.1 from the Garden PC'], check: (C) => online(C, 'Garden PC') },
    ],
    learn: 'Between buildings and past 100 m: fibre, with SFP ports or media converters at each end.',
  },
  {
    id: 'job-rural', kind: 'job', level: 3, xp: 220, title: 'Farmhouse: satellite with a 4G backup',
    brief: 'A farmhouse with no fibre. The customer has a new satellite dish (LEO, Starlink-type) and an old 4G router, works from home, and needs the Internet to stay up. Remote camera viewing was "set up" with a port forward that has never worked. Make it reliable.',
    intro: 'Low-earth-orbit satellite gives fibre-like speeds where there is no cable, with a little more latency and the odd drop when something blocks the sky. A second line on a dual-WAN router covers those drops automatically. Both satellite and mobile lines share a public IPv4 address with other customers (CGNAT), so port forwards cannot work — remote access has to start from inside, with an overlay VPN such as Tailscale.',
    terms: [['LEO satellite', 'Satellites in low orbit (~550 km): far lower latency than old geostationary satellite.'], ['Dual WAN / failover', 'A router with two Internet lines that moves traffic to the backup when the main line fails.'], ['CGNAT', 'Carrier-grade NAT: many customers share one public IPv4 address, so nothing outside can open a connection to you.'], ['Overlay VPN', 'A VPN (e.g. Tailscale) that connects outwards from your network, so it works without port forwards.']],
    setup(net) {
      const B = builder(net);
      const dish = B.D('satdish', 'Dish', -200, -380), lte = B.D('cellwan', '4G router', 200, -380);
      const rt = B.D('router', 'Router', 0, -170, { ip: '192.168.1.1', prefix: 24 }), sw = B.D('poeswitch', 'Switch', 0, -40);
      B.L(rt, sw); pc(B, sw);
      const c = camera(B, sw, 'domecam', 'Yard camera', 200, 110, { pw: 'Install2026a' });
      const pi = B.D('pi', 'pi', 420, 110, { os: 'rpios', pkgs: ['docker'], hw: { cpu: 'bcm2712', ram: 4, disks: [{ type: 'sd', gb: 64 }] } }); B.L(sw, pi, { len: 2 });
      import_auto(net); c.addr = 'manual'; rt.forwards = `554 ${c.ip}`;
      void dish; void lte;
    },
    goals: [
      { text: 'The office PC is online through the dish', why: 'The dish is the main line: cable it to the router\'s WAN port.', how: ['Drag from the Dish to the Router (it takes the WAN port)', 'Office PC terminal: ping 1.1.1.1 — about 50 ms, a bit more than fibre'], check: (C) => lineOf(C, 'Office PC')?.type === 'satdish' },
      { text: 'Swap in a dual-WAN router', why: 'An ordinary router has one WAN port: a second line would just sit idle.', how: ['Library → Internet & backup → Dual-WAN router (Wi-Fi 7, 10G, failover)', 'Name it Router, move the switch and the dish cables to it, delete the old router', 'Auto IP'], check: (C) => !!spec(rtr(C)).failover },
      { text: 'Connect the 4G router as the backup line', why: 'Two lines from different networks (space and mobile) rarely fail together.', how: ['Drag from the 4G router to the dual-WAN router', 'Its Line setting is Backup by default'], check: (C) => wanLines(C.net).filter((w) => tracePath(C.net, rtr(C).id, w.d.id)).length >= 2 },
      { text: 'Still online with the dish down', why: 'Prove the failover before you leave: simulate the outage.', how: ['Select the Dish → Status: Down — simulate an outage', 'Office PC: ping 1.1.1.1 — it now goes out over 4G', 'Set the Dish back to Working'], check: (C) => survives(C, 'Office PC', C.dev('Dish')) },
      { text: 'Remove the camera port forward', why: 'Behind CGNAT it never reached the camera — and a forwarded camera login is a security risk anyway.', how: ['Router terminal: portfwd list · portfwd del 1', 'Or the router admin page → Port forwarding'], check: (C) => !fwdTo(C, C.dev('Yard camera').ip).length },
      { text: 'Remote access with Tailscale on the Pi', why: 'Tailscale connects outwards, so it works through CGNAT. The phone joins the tailnet and sees the camera as if it were at home.', how: ['Select pi → Add → Docker app → Tailscale', 'Or pi terminal: docker run -d --name tailscale tailscale/tailscale'], check: (C) => apps(C.dev('pi')).some((w) => w.app === 'tailscale' && w.running !== false) },
      { text: 'Both lines back to Working', why: 'Leave the site with the main line in use.', how: ['Dish → Status: Working'], check: (C) => wanLines(C.net).every((w) => w.up) && lineOf(C, 'Office PC')?.type === 'satdish' },
    ],
    learn: 'Satellite + mobile backup on a dual-WAN router keeps a rural site online. Behind CGNAT, use an outbound VPN (Tailscale), not port forwards.',
  },
  {
    id: 'job-survey', kind: 'job', level: 3, xp: 240, title: 'Wi-Fi survey: every room good',
    brief: 'A two-storey house, router in the cupboard under the stairs, no access points yet. Design the Wi-Fi: every room on both floors at −67 dBm or better, using no more than three wired access points.',
    intro: 'A survey is planning before drilling. Put APs where they cover the most rooms — usually central, on the ceiling, one per floor or so — and check the heat map. The plan\'s numbers are estimates; on site you confirm with a phone survey app.',
    terms: [['Coverage', 'Where the signal is good enough.'], ['−67 dBm', 'The usual design target for voice and video.'], ['Channel planning', 'Neighbouring APs use different channels so they do not interfere.']],
    setup(net) { const B = builder(net); const { rt, sw } = site(B, { sw: 'poeswitch' }); house(net); at(rt, 300, 7300, 'f0'); at(sw, 900, 7700, 'f0'); rt.wifiOff = true; import_auto(net); },
    goals: [
      { text: 'Every room on both floors at −67 dBm or better', why: 'Rooms where people sit, sleep and work. (Cupboards and the garden do not count.)', how: ['Add access points, place them on the House plan (ceiling), and look at the Heat map on each floor'], check: (C) => indoor(C).every((r) => signalIn(C, r) >= -67) },
      { text: 'No more than three access points', why: 'More APs cost more and interfere with each other. Good placement beats quantity.', how: ['Centre of each floor is a good start.'], check: (C) => C.net.devices.filter((d) => spec(d).ap && d.type !== 'router').length <= 3 },
      { text: 'Every access point wired and powered', why: 'Wired backhaul, PoE from the switch.', how: ['Cable each AP to the PoE switch'], check: (C) => { const A = C.net.devices.filter((d) => spec(d).ap && d.type !== 'router'); return A.length > 0 && A.every((d) => wiredPath(C, d, rtr(C))) && poeOk(C); } },
    ],
    learn: 'Survey first: central ceiling APs, wired, one per floor or so; check every room against −67 dBm.',
  },
  {
    id: 'job-cctv', kind: 'job', level: 3, xp: 240, title: 'CCTV done properly',
    brief: 'Four cameras and an NVR are working on the main LAN. Finish the job: move cameras and NVR to their own VLAN, stop the cameras reaching the Internet, keep recording, and let the PC still view the NVR.',
    intro: 'The professional layout: cameras and NVR on a camera VLAN; cameras blocked from the Internet (no phoning home, no firmware surprises); the NVR records them inside the VLAN; viewing from the house goes through the router to the NVR only.',
    terms: [['Camera VLAN', 'A VLAN just for CCTV (20 here).'], ['Allow before block', 'Firewall rules are checked top to bottom — first match wins.']],
    setup(net) { const B = builder(net); const { sw } = site(B, { sw: 'poeswitch' }); pc(B, sw); camera(B, sw, 'nvr', 'NVR', -200, 110, { pw: 'Install2026a', len: 2 }); for (let i = 1; i <= 4; i++) camera(B, sw, 'domecam', `Cam ${i}`, 100 + i * 140, 110, { pw: 'Install2026a', len: 10 + i * 8 }); import_auto(net); },
    goals: [
      { text: 'Cameras and NVR on VLAN 20', why: 'All CCTV on its own VLAN.', how: ['Each device → VLAN 20 (or Switch terminal: vlan access <port> 20)'], check: (C) => [C.dev('NVR'), ...camsOf(C)].every((d) => +d.vlan === 20) },
      { text: 'Router interface on VLAN 20 and addresses in it', why: 'Gateway 192.168.20.1; cameras and NVR get 192.168.20.x.', how: ['Router: ip addr add 192.168.20.1/24 dev br-lan.20', 'Auto IP'], check: (C) => { const f = (rtr(C).vlans || []).find((x) => +x.vlan === 20); return !!f && [C.dev('NVR'), ...camsOf(C)].every((d) => inSub(d.ip, f.ip, f.prefix || 24) && d.gw === f.ip); } },
      { text: 'Cameras cannot reach the Internet', why: 'Block each camera\'s address (or the camera range) to "any" — but not the NVR, which needs updates and push notifications.', how: ['Router: fw add block 192.168.20.11/32 any … for each camera', 'Or give cameras a block of addresses and block that range'], check: (C) => camsOf(C).every((d) => { const h = C.host(d.id); return h && !reach(C.net, h, '1.1.1.1', {}, C.H).ok; }) },
      { text: 'The NVR still records every camera', why: 'Same VLAN — no router in the way.', how: ['NVR page → Live view'], check: (C) => { const n = C.host(C.dev('NVR').id); return camsOf(C).every((c) => n && reach(C.net, n, c.ip, { port: 554 }, C.H).ok); } },
      { text: 'The PC can view the NVR', why: 'Routed through the router: home → CCTV is allowed.', how: ['Office PC browser → http://<NVR address>'], check: (C) => can(C, 'Office PC', C.dev('NVR'), 80) },
    ],
    learn: 'CCTV on its own VLAN; cameras blocked from the Internet; NVR records inside the VLAN; viewers reach only the NVR.',
  },
  {
    id: 'job-audit', kind: 'job', level: 3, xp: 220, title: 'Security audit',
    brief: 'A small business asked for a security check. Their router forwards Remote Desktop (3389) to the reception PC and port 80 to a camera; one camera was never activated. Their website reverse proxy on 443 is legitimate. Fix what is dangerous and keep what is needed.',
    intro: 'An audit starts outside-in: what does the Internet see? Every forwarded port is a door. RDP and camera pages are the two most-attacked services on the Internet. Then inside: devices without passwords, devices that do not need the Internet.',
    terms: [['Attack surface', 'Everything an attacker can reach.'], ['RDP (3389)', 'Windows Remote Desktop — never expose it directly.'], ['Reverse proxy', 'One web server on 443 that forwards to the right inside service, with proper certificates.']],
    setup(net) { const B = builder(net); const { rt, sw } = site(B, { sw: 'poeswitch' }); const rec = pc(B, sw, 'Reception PC'); const c1 = camera(B, sw, 'camera', 'Cam shop', 200, 110, { pw: 'Install2026a' }); const c2 = camera(B, sw, 'camera', 'Cam yard', 340, 110, { ip: '192.168.1.71', prefix: 24, gw: '192.168.1.1', addr: 'manual' }); c2.activated = false;
      const pi = B.D('pi', 'proxy', 480, 110, { os: 'rpios', pkgs: ['docker'], hw: { cpu: 'bcm2712', ram: 4, disks: [{ type: 'sd', gb: 64 }] } }); B.L(sw, pi, { len: 2 }); addWorkload(pi, { kind: 'docker', app: 'npm' }); import_auto(net); for (const d of [rec, c1, pi]) d.addr = 'manual';
      rt.forwards = `3389 ${rec.ip}\n80 ${c1.ip}\n443 ${pi.ip}`; },
    goals: [
      { text: 'See what is exposed', optional: true, event: true, why: 'List the router\'s forwards and scan the inside with nmap.', how: ['Router terminal: portfwd list', 'Reception PC terminal: nmap 192.168.1.0/24'], check: (C) => ran(C, /portfwd|nmap/) },
      { text: 'Remove the Remote Desktop forward', why: 'Use a VPN for remote work instead.', how: ['Router: portfwd del <n>'], check: (C) => !parseForwards(rtr(C).forwards).some((f) => f.port === 3389 || f.toPort === 3389) },
      { text: 'Remove the camera forward', why: 'Cameras are viewed through the VPN or the NVR app.', how: ['Router: portfwd del <n>'], check: (C) => camsOf(C).every((d) => !fwdTo(C, d.ip).length) },
      { text: 'Keep 443 to the reverse proxy', why: 'The business needs its website. Removing everything is not an audit — it is an outage.', how: ['Leave that line'], check: (C) => fwdTo(C, C.dev('proxy').ip).some((f) => f.port === 443) },
      { text: 'Activate the camera that has no password', why: 'Anyone on the network could have set its password first.', how: ['Reception PC → Installer tools → Device Finder → Cam yard → Activate'], check: (C) => activeAll(camsOf(C)) },
      { text: 'Cameras cannot reach the Internet', why: 'Block each camera at the router.', how: ['Router: fw add block 192.168.1.70/32 any (use each camera\'s address)'], check: (C) => camsOf(C).every((d) => { const h = C.host(d.id); return h && !reach(C.net, h, '1.1.1.1', {}, C.H).ok; }) },
      { text: 'Reception PC still has Internet', why: 'Blocking rules must not catch the wrong devices.', how: ['Use /32 rules for the cameras, not the whole subnet'], check: (C) => online(C, 'Reception PC') },
    ],
    learn: 'Audit outside-in: forwards first (no RDP, no cameras), then passwords, then what needs the Internet at all.',
  },
  // ---------------------------------------------------------------- level 4
  {
    id: 'job-office', kind: 'job', level: 4, xp: 320, title: 'Small office fit-out',
    brief: 'An empty office with a fibre line. The client wants: six wired desks, four VoIP phones on their own voice VLAN, a printer, two Wi-Fi access points, and everything on the Internet. You choose the kit.',
    intro: 'A design job: pick a router, a managed PoE switch big enough with spare ports, plan VLANs (data and voice), address statics, and commission it. Phones go on a voice VLAN so calls are not disturbed by data and can be prioritised.',
    terms: [['Voice VLAN', 'A VLAN just for phones (40 here) — easy to prioritise and secure.'], ['Port count', 'Desks + phones + APs + printer + uplink + 20 % spare.'], ['Commissioning', 'Testing every outlet and service before handover.']],
    setup(net) { const B = builder(net); B.D('internet', 'Internet', 0, -380, { isp: 900 }); const ont = B.D('modem', 'ONT', 0, -270); B.L(net.devices[0], ont, { len: 900 }); },
    goals: [
      { text: 'A router (or firewall) on the ONT, named "Router"', why: 'The router is the gateway, NAT and firewall. Name it Router so the client\'s documentation is clear.', how: ['Add a Router, rename it Router, cable the ONT to its WAN port'], check: (C) => { const r = rtr(C); return !!r && spec(r).l3 && !!pathOk(C, r, C.dev('ONT')); } },
      { text: 'A managed PoE switch with at least 16 ports', why: 'Phones and APs need PoE; VLANs need a managed switch; 13 devices + uplink need 14 ports plus spare.', how: ['Add a PoE+ switch (16 ports) or a 48-port PoE switch'], check: (C) => C.net.devices.some((d) => spec(d).managed && spec(d).poe && (d.ports ?? spec(d).ports) >= 16 && !!pathOk(C, d, rtr(C))) },
      { text: 'Six desk PCs wired and online', why: 'Every desk gets a cable — offices do not run on Wi-Fi.', how: ['Add six Desktop PCs, cable each to the switch, Auto IP'], check: (C) => C.net.devices.filter((d) => d.type === 'pc' && wiredPath(C, d, rtr(C)) && online(C, d.name)).length >= 6 },
      { text: 'Four VoIP phones on VLAN 40 with their own subnet, online', why: 'Router interface 192.168.40.1/24 on VLAN 40; phones get 192.168.40.x.', how: ['Add four VoIP phones, set VLAN 40', 'Router: ip addr add 192.168.40.1/24 dev br-lan.40', 'Auto IP'], check: (C) => { const f = (rtr(C).vlans || []).find((x) => +x.vlan === 40); const P = C.net.devices.filter((d) => d.type === 'voip'); return !!f && P.length >= 4 && P.every((d) => +d.vlan === 40 && inSub(d.ip, f.ip, f.prefix || 24) && online(C, d.name)); } },
      { text: 'A printer on a static address (.2–.99)', why: 'Everyone prints to it — its address must never change.', how: ['Add a Printer, cable it, give it 192.168.1.50 / gateway 192.168.1.1'], check: (C) => C.net.devices.some((d) => d.type === 'printer' && staticOk(C, d)) },
      { text: 'Two wired access points', why: 'Wi-Fi for laptops and visitors, PoE powered from the switch.', how: ['Add two Wi-Fi access points and cable them to the switch'], check: (C) => C.net.devices.filter((d) => spec(d).ap && d.type !== 'router' && wiredPath(C, d, rtr(C))).length >= 2 },
      { text: 'Commissioned: PoE within budget, no errors', why: 'Run Check before handover — a clean report goes in the client\'s file.', how: ['Ribbon → Check'], check: (C) => poeOk(C) && noErr(C) },
    ],
    learn: 'Design = right kit (ports, PoE, managed), VLAN plan (data / voice), address plan (statics / DHCP), then commission with a clean check.',
  },
  {
    id: 'job-callout', kind: 'job', level: 4, xp: 300, title: 'Call-out: five faults, one afternoon',
    brief: 'A customer\'s system "has never worked properly". You have one afternoon. There are five separate faults — find and fix every one without breaking anything else.',
    intro: 'Real call-outs rarely have one cause. Work methodically: run Check, list every fault, fix the one that affects most first, re-check after each change. Do not change the PoE budget setting to hide a warning — the switch\'s real budget does not change.',
    terms: [['Triage', 'Fix what affects most users first.'], ['Change one thing at a time', 'So you know what fixed (or broke) what.']],
    setup(net) {
      const B = builder(net); const { rt, sw } = site(B, { sw: 'poeswitch' });
      const rec = pc(B, sw, 'Reception PC'); rec.ip = '192.168.1.40'; rec.prefix = 24; rec.gw = '192.168.1.254'; rec.addr = 'manual';
      const nas = B.D('nas', 'nas', -100, 110, { os: 'truenas', pool: 'mirror', ip: '192.168.1.20', prefix: 24, gw: '192.168.1.1', addr: 'manual', hw: { cpu: 'n100', ram: 16, disks: [{ type: 'nvme', gb: 250 }, { type: 'hdd', gb: 4000 }, { type: 'hdd', gb: 4000 }] } }); B.L(sw, nas, { len: 2 });
      camera(B, sw, 'camera', 'Cam garage', 200, 110, { pw: 'Install2026a', ip: '192.168.1.20', prefix: 24, gw: '192.168.1.1', addr: 'manual' });
      const ap = B.D('ap', 'AP warehouse', 350, 110); B.L(sw, ap, { len: 110 });
      const p8 = B.D('poe8', 'Yard PoE switch', 550, 0); B.L(sw, p8, { len: 40 });
      for (let i = 1; i <= 5; i++) camera(B, p8, 'ptzcam', `PTZ ${i}`, 450 + i * 90, 110, { pw: 'Install2026a', len: 20 });
      B.L(p8, B.D('ap7', 'AP yard', 1000, 110), { len: 15 });
      import_auto(net); rt.dns = '192.168.1.53';
    },
    goals: [
      { text: 'Run a check and list the faults', optional: true, event: true, why: 'Start with the evidence.', how: ['Ribbon → Check'], check: (C) => C.ev((e) => e.type === 'check') },
      { text: 'Fault 1: the camera and the NAS share 192.168.1.20', why: 'Move the camera — the NAS has shares and backups pointing at its address.', how: ['Give Cam garage a free static, e.g. 192.168.1.70'], check: (C) => !conflict(C) && C.dev('nas').ip === '192.168.1.20' },
      { text: 'Fault 2: the warehouse AP has no link', why: 'Its cable is 110 m — over the limit.', how: ['Add a switch half way, or move the AP\'s feed closer (≤ 100 m)'], check: (C) => !!pathOk(C, C.dev('AP warehouse'), rtr(C)) },
      { text: 'Fault 3: the yard PoE switch is over budget', why: 'Five 20 W PTZ cameras and a 22 W Wi-Fi 7 AP need 122 W from a 120 W switch. Move the AP (or a camera) to the main PoE switch.', how: ['Re-cable AP yard to the main Switch', 'Leave the budget setting alone'], check: (C) => !has(C, /PoE load .* exceeds/) && C.dev('Yard PoE switch').poeBudget == null },
      { text: 'Fault 4: nobody can resolve names', why: 'The router hands out DNS 192.168.1.53, which does not exist.', how: ['Router admin page → DHCP DNS server: blank (the router itself)', 'Or Router terminal: dhcp dns 192.168.1.1'], check: (C) => !has(C, /DNS server/) },
      { text: 'Fault 5: the reception PC cannot get past the LAN', why: 'Its gateway is .254 — there is no such device.', how: ['Reception PC: netsh interface ip set address "Ethernet" static 192.168.1.40 255.255.255.0 192.168.1.1'], check: (C) => online(C, 'Reception PC') },
      { text: 'All clear: no errors, everything online', why: 'Final check before you leave.', how: ['Ribbon → Check'], check: (C) => noErr(C) && online(C, 'nas') && online(C, 'Cam garage') },
    ],
    learn: 'Methodical fault-finding: gather evidence, fix one thing at a time, re-check, never hide a warning.',
  },
  {
    id: 'job-handover', kind: 'job', level: 4, xp: 260, title: 'Commissioning and handover',
    brief: 'The CCTV install works, but it is not finished: cameras still have default names, cables have no labels, the plan\'s cable lengths are not applied and the notes are empty. Make it a professional handover.',
    intro: 'The job is not done when it works — it is done when the next person can understand it. Labelled cables, meaningful names, accurate cable records and notes on where each device is are what separate a professional from a cowboy.',
    terms: [['As-built', 'Documentation of what was actually installed.'], ['Cable label', 'The same tag at both ends of a cable and on the schedule (e.g. CAM-DRIVE).'], ['Handover', 'Walking the customer through the system and leaving the documentation.']],
    setup(net) { const B = builder(net); const { rt, sw } = site(B, { sw: 'poeswitch' }); house(net); at(rt, 300, 7300, 'f0'); at(sw, 900, 7700, 'f0'); const p = pc(B, sw); at(p, 8500, 6800, 'f0');
      const spots = [[5500, 100, 'f0'], [10400, 2000, 'f0'], [10400, 7900, 'f0'], [100, 7900, 'f0']];
      spots.forEach(([x, y, f], i) => { const c = camera(B, sw, i ? 'camera' : 'domecam', `Dome${i + 1}`, 100 + i * 140, 110, { pw: 'Install2026a', len: 2 }); at(c, x, y, f); });
      import_auto(net); },
    goals: [
      { text: 'Give every camera a meaningful name (where it looks)', why: '"Dome3" means nothing at 2 am when the alarm goes off. "Cam back door" does.', how: ['Select each camera → Name (e.g. Cam drive, Cam back door)'], check: (C) => { const N = camsOf(C).map((d) => d.name.trim()); return N.every((n) => n && !/^(dome|camera|ip|ptz)\s*\d*$/i.test(n)) && new Set(N).size === N.length; } },
      { text: 'Notes on every camera: location and mounting', why: 'Where it is and how to reach it ("above back door, 2.4 m, ladder from patio").', how: ['Select each camera → Notes'], check: (C) => camsOf(C).every((d) => String(d.notes || '').trim().length >= 8) },
      { text: 'Label every camera cable', why: 'Same label both ends and on the schedule, so a cable in the cupboard can be traced to its camera.', how: ['Click each camera\'s cable → Label (e.g. CAM-DRIVE)'], check: (C) => camsOf(C).every((d) => C.net.links.some((l) => (l.a === d.id || l.b === d.id) && l.media !== 'wifi' && String(l.label || '').trim())) },
      { text: 'Cable lengths match the house plan', why: 'The as-built records the real runs.', how: ['House plan → Cable lengths from plan'], check: (C) => lensOk(C) },
      { text: 'Clean check, every camera activated', why: 'The final report for the customer\'s file.', how: ['Ribbon → Check'], check: (C) => noErr(C) && activeAll(camsOf(C)) },
    ],
    learn: 'Professional handover: meaningful names, notes, labelled cables, accurate lengths, clean check.',
  },
  {
    id: 'job-newbuild', kind: 'job', level: 4, xp: 400, title: 'New-build: the full system',
    brief: 'A new two-storey house with garden. Design and commission the whole system: Wi-Fi in every room, at least four cameras plus a doorbell on a camera VLAN recorded by an NVR, cameras off the Internet, the core on a UPS for 15 minutes, and a clean check.',
    intro: 'The capstone. Everything you have practised: plan on the house plan, choose and place the kit, cable it with real lengths, set up VLANs and firewall, find and activate every camera, power-protect the core and commission it all. Take your time — this is a real day\'s work.',
    terms: [['Core', 'Router, main switch and NVR — what must survive a power cut.'], ['UPS runtime', 'Minutes the battery holds the load.'], ['Commissioning', 'Proving every requirement before handover.']],
    setup(net) { const B = builder(net); const { rt, sw } = site(B, { sw: 'poeswitch' }); house(net); at(rt, 300, 7300, 'f0'); at(sw, 900, 7700, 'f0'); rt.wifiOff = true; const p = pc(B, sw); at(p, 8500, 6800, 'f0');
      camera(B, null, 'nvr', 'NVR', -200, 220); at(net.devices.at(-1), 900, 7600, 'f0');
      for (let i = 1; i <= 4; i++) camera(B, null, 'camera', `Camera${i}`, 100 + i * 140, 260);
      camera(B, null, 'doorbell', 'Doorbell', 800, 260); B.D('ups', 'UPS', -400, -200, { model: 'ups600' }); import_auto(net); },
    goals: [
      { text: 'Wi-Fi: every room −67 dBm or better', why: 'Survey and place wired ceiling APs.', how: ['Add APs, place them on the House plan, check the Heat map'], check: (C) => indoor(C).every((r) => signalIn(C, r) >= -67) },
      { text: 'Four cameras placed, cabled, activated', why: 'Place each one on the plan where it covers a door or approach.', how: ['House plan: drag each camera to its spot (walls of the house / garden)', 'Cable to the PoE switch, Device Finder → Activate'], check: (C) => { const K = camsOf(C).filter((d) => d.type !== 'doorbell'); return K.length >= 4 && K.every((d) => room(C, d) && d.activated !== false && !!pathOk(C, d, rtr(C))); } },
      { text: 'Doorbell in the hall at face height, activated', why: 'As in the doorbell job.', how: ['Hall, On the wall, Height 1.3 m'], check: (C) => { const d = C.dev('Doorbell'), m = mountOf(C.net, d); return room(C, d)?.kind === 'hall' && m.mount === 'wall' && m.z >= 1200 && m.z <= 1500 && d.activated !== false && !!pathOk(C, d, rtr(C)); } },
      { text: 'Cameras, doorbell and NVR on a camera VLAN, recorded by the NVR', why: 'NVR activated, everything on one VLAN with its own subnet; the NVR reaches each camera\'s RTSP port.', how: ['VLAN 20 on every camera, the doorbell and the NVR', 'Router interface 192.168.20.1/24 · Auto IP'], check: (C) => { const n = C.dev('NVR'), h = n && C.host(n.id), v = +n?.vlan || 1; return n?.activated !== false && v !== 1 && camsOf(C).every((c) => +c.vlan === v && h && reach(C.net, h, c.ip, { port: 554 }, C.H).ok); } },
      { text: 'Cameras and doorbell cannot reach the Internet; the PC can view the NVR', why: 'Firewall the cameras; allow viewing.', how: ['Router: fw add block <camera>/32 any for each, or block a camera range'], check: (C) => camsOf(C).every((d) => { const x = C.host(d.id); return x && !reach(C.net, x, '1.1.1.1', {}, C.H).ok; }) && can(C, 'Office PC', C.dev('NVR'), 80) },
      { text: 'Router, PoE switch and NVR on the UPS for at least 15 minutes', why: 'A power cut should not blind the cameras. Size the UPS for the PoE load too.', how: ['Select each → Powered from: UPS', 'Pick a bigger UPS model if the runtime is short'], check: (C) => { const u = C.dev('UPS'); if (!u) return false; const L = upsLoad(C.net, u); const fed = new Set(L.fed.map((d) => d.id)); return ['Router', 'Switch', 'NVR'].every((n) => fed.has(C.dev(n)?.id)) && L.mins >= 15; } },
      { text: 'Commissioned: cable lengths from the plan, PoE OK, clean check', why: 'The professional finish.', how: ['House plan → Cable lengths from plan', 'Ribbon → Check'], check: (C) => lensOk(C) && poeOk(C) && noErr(C) },
    ],
    learn: 'A whole system: survey, place, cable, segment, secure, power-protect, commission. That is the job.',
  },
];

// Auto IP for a job's starting state (statics typed by the setup are left alone)
function import_auto(net) { labAutoAddress(net); }
