// Finding things on a network the way an installer does on site: an IP scanner (ping sweep + ports),
// a packet capture of what the PC hears on its cable (ARP, DHCP, mDNS, SSDP, camera discovery), and a
// camera finder that talks to cameras at layer 2 — so it finds a camera still on its factory address
// even when that address is in another subnet — and can activate it and set its network settings.
// All simulated from the network model; nothing real is sent.
import { spec, tracePath } from './netmodel.js';
import { hosts, reach } from './labnet.js';
import { OSES, osOf } from './homelab.js';

export const CAMS = new Set(['camera', 'domecam', 'ptzcam', 'doorbell', 'nvr']);
export const isCam = (d) => CAMS.has(d?.type);
// new cameras come out of the box on this address with no password set (like most real brands)
export const FACTORY_IP = '192.168.1.64';
export function factoryReset(d) { d.ip = FACTORY_IP; d.prefix = 24; delete d.gw; delete d.dns; delete d.pwHash; d.addr = 'manual'; d.activated = false; }
export const needsActivation = (d) => isCam(d) && d.activated === false;

// ------------------------------------------------------------------ identities
// made-up maker prefixes, so the scanner can say what a device probably is from its MAC
const VENDOR = [
  [(d) => isCam(d), '3c:1b:f8', 'Vistacam Security'],
  [(d) => ['router', 'firewall', 'modem', 'fwbox'].includes(d.type), '50:c7:bf', 'Routerline Networks'],
  [(d) => spec(d).ap || d.type === 'mesh', '74:83:c2', 'Airwave Wireless'],
  [(d) => /switch|poe|sfp10|aggsw/.test(d.type), 'f0:9f:c2', 'Switchcraft Networks'],
  [(d) => ['pi', 'pi4'].includes(d.type), 'd8:3a:dd', 'Raspberry Pi Trading'],
  [(d) => /nas/.test(d.type), '00:11:32', 'Storebox Systems'],
  [(d) => ['tv', 'streamer', 'soundbar', 'speaker', 'console'].includes(d.type), 'a4:77:33', 'Homecast AV'],
  [(d) => ['printer', 'printer3d'].includes(d.type), '64:eb:8c', 'Inkwell Printers'],
  [(d) => ['iot', 'hub', 'thermostat', 'plug', 'alarm', 'evcharger', 'solar'].includes(d.type), '24:a1:60', 'Smartnest IoT'],
];
const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
export function vendorOf(d, wl) { if (wl) return 'Virtual NIC (bridge)'; const v = VENDOR.find(([f]) => f(d)); return v ? v[2] : 'PC / server NIC'; }
export function macOf(h) {
  const d = h.dev, v = h.wl ? 'bc:24:11' : VENDOR.find(([f]) => f(d))?.[1] || '9c:6b:00', x = hash(h.key);
  return `${v}:${[(x >> 16) & 255, (x >> 8) & 255, x & 255].map((b) => b.toString(16).padStart(2, '0')).join(':')}`;
}
const routerish = (d) => spec(d).l3 || OSES[osOf(d)]?.roles.includes('router');

// ------------------------------------------------------------------ layer 2
// same broadcast domain: same VLAN and a cable / Wi-Fi path that does not go through a router
export function l2Link(net, a, b) {
  if (a.id === b.id) return true;
  const p = tracePath(net, a.id, b.id); if (!p) return false;
  return p.devs.slice(1, -1).every((id) => !routerish(net.devices.find((d) => d.id === id)));
}
export function segment(net, S, H = hosts(net)) {
  if (!S?.up) return [];
  return H.filter((h) => h.key !== S.key && h.up && (h.vlan || 1) === (S.vlan || 1) && l2Link(net, S.dev, h.dev));
}

// ------------------------------------------------------------------ IP scanner
const ipInt = (ip) => { const p = String(ip || '').split('.').map(Number); return p.length === 4 && p.every((x) => x >= 0 && x <= 255 && Number.isInteger(x)) ? ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3] : null; };
export function parseCidr(s) {
  const m = String(s || '').trim().match(/^(\d+\.\d+\.\d+\.\d+)(?:\/(\d+))?$/); if (!m) return null;
  const pre = m[2] == null ? 32 : +m[2], b = ipInt(m[1]); if (b == null || pre < 16 || pre > 32) return null;
  const mask = pre ? (0xffffffff << (32 - pre)) >>> 0 : 0;
  return { base: (b & mask) >>> 0, mask, pre, has: (ip) => { const n = ipInt(ip); return n != null && ((n & mask) >>> 0) === ((b & mask) >>> 0); } };
}
export const subnetOf = (S) => { if (!S?.ip || ipInt(S.ip) == null) return '192.168.1.0/24'; const pre = +S.prefix || 24, mask = (0xffffffff << (32 - pre)) >>> 0, n = (ipInt(S.ip) & mask) >>> 0; return `${[n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255].join('.')}/${pre}`; };
// a ping sweep plus a check of the usual ports — what Angry IP Scanner / nmap do. It only finds what
// answers over IP: a camera on another subnet's factory address does not show up (use the finder).
export function scan(net, S, cidr, H = hosts(net)) {
  const C = parseCidr(cidr); if (!C) return { ok: false, why: 'Type a range like 192.168.1.0/24' };
  if (!S?.up) return { ok: false, why: 'This computer is off' };
  if (!S.ip) return { ok: false, why: 'This computer has no IP address, so it cannot send pings' };
  const seg = new Set(segment(net, S, H).map((h) => h.key)), seen = new Map(), rows = [];
  for (const h of H) {
    if (!h.ip || !C.has(h.ip)) continue;
    const self = h.key === S.key;
    const r = self ? { ok: true, ms: 0 } : reach(net, S, h.ip, {}, H);
    if (!r.ok || (!self && r.target && r.target.key !== h.key)) continue;
    if (seen.has(h.ip)) { seen.get(h.ip).conflict = true; continue; }
    const local = self || seg.has(h.key);
    const ports = self ? h.services.map((s) => s.port) : h.services.filter((s) => s.proto === 'tcp' && reach(net, S, h.ip, { port: s.port }, H).ok).map((s) => s.port);
    const row = { ip: h.ip, key: h.key, dev: h.dev, name: local ? h.host : '', mac: local ? macOf(h) : '', vendor: local ? vendorOf(h.dev, h.wl) : '', ms: r.ms, ports: [...new Set(ports)].sort((a, b) => a - b), self, web: ports.some((p) => [80, 443, 8006, 8080, 5000, 8123, 9443].includes(p)) };
    seen.set(h.ip, row); rows.push(row);
  }
  rows.sort((a, b) => ipInt(a.ip) - ipInt(b.ip));
  return { ok: true, rows, cidr: `${[C.base >>> 24, (C.base >> 16) & 255, (C.base >> 8) & 255, C.base & 255].join('.')}/${C.pre}`, count: 2 ** (32 - C.pre) };
}

// ------------------------------------------------------------------ camera finder (layer-2 discovery)
export function discover(net, S, H = hosts(net)) {
  if (!S?.up) return [];
  return segment(net, S, H).filter((h) => isCam(h.dev) && !h.wl).map((h) => {
    const d = h.dev, sameNet = !!(S.ip && h.ip && parseCidr(subnetOf(S))?.has(h.ip));
    return { key: h.key, dev: d, name: d.name, model: spec(d).label, ip: h.ip || '', prefix: +d.prefix || 24, gw: d.gw || '', mac: macOf(h), activated: d.activated !== false, dhcp: d.addr === 'dhcp', sameNet, fw: `V5.${hash(d.id) % 8}.${hash(d.type) % 10} build 2${hash(d.id) % 90 + 10}`, ports: [80, 554, 8000] };
  });
}
export function passwordProblem(pw) {
  if (String(pw).length < 8) return 'at least 8 characters';
  if (!/[a-z]/i.test(pw) || !/\d/.test(pw)) return 'mix letters and numbers';
  if (/^(admin|password|12345)/i.test(pw)) return 'not a default-style password';
  return null;
}
export function activate(d, pw) { const p = passwordProblem(pw); if (p) throw new Error(`That password is too weak — ${p}`); d.activated = true; d.pwHash = hash('cam:' + pw).toString(36); }
// a camera activated before passwords were tracked accepts anything
export const checkPassword = (d, pw) => !d.pwHash || d.pwHash === hash('cam:' + pw).toString(36);
// what the finder's "Modify network parameters" does (and the camera's own web page)
export function setCamNet(d, { ip, prefix, gw, dns, dhcp }) {
  if (needsActivation(d)) throw new Error('Activate the camera (set its admin password) first');
  if (dhcp) { d.addr = 'dhcp'; return; }
  if (ipInt(ip) == null) throw new Error(`${ip || '(blank)'} is not an IP address`);
  if (gw && ipInt(gw) == null) throw new Error(`${gw} is not a gateway address`);
  d.ip = ip; d.prefix = Math.max(8, Math.min(30, +prefix || 24)); d.addr = 'manual';
  if (gw) d.gw = gw; else delete d.gw;
  if (dns) d.dns = dns;
}

// ------------------------------------------------------------------ packet capture
// What the PC's network card hears: broadcasts and multicasts from everything in its layer-2
// segment, plus its own traffic. Unicast between two other devices is switched past it — a
// switch only floods broadcasts — which is itself worth learning.
const TALK = {
  tv: ['MDNS', '224.0.0.251', 'Standard query response PTR _googlecast._tcp.local'], streamer: ['SSDP', '239.255.255.250', 'NOTIFY * HTTP/1.1 (urn:dial-multiscreen-org:service:dial:1)'],
  console: ['SSDP', '239.255.255.250', 'M-SEARCH * HTTP/1.1 (ssdp:all)'], speaker: ['MDNS', '224.0.0.251', 'Standard query response PTR _airplay._tcp.local'],
  soundbar: ['MDNS', '224.0.0.251', 'Standard query response PTR _spotify-connect._tcp.local'], printer: ['MDNS', '224.0.0.251', 'Standard query response PTR _ipp._tcp.local'],
  hub: ['MDNS', '224.0.0.251', 'Standard query response PTR _hap._tcp.local'], nas: ['MDNS', '224.0.0.251', 'Standard query response PTR _smb._tcp.local'],
};
export function capture(net, S, t0, t1, H = hosts(net)) {
  if (!S?.up) return [];
  const seg = segment(net, S, H), out = [], all = [S, ...seg];
  const gwOf = (h) => h.gw || '';
  for (const [i, h] of all.entries()) {
    const d = h.dev, ip = h.ip || '0.0.0.0', mac = macOf(h), ph = (hash(h.key) % 997) / 997;
    const every = (period, make) => { for (let k = Math.ceil((t0 - ph * period) / period); ; k++) { const t = ph * period + k * period; if (t >= t1) break; if (t >= t0) out.push({ t, ...make(k), from: h.key }); } };
    if (isCam(d)) {
      every(6, () => ({ src: ip, dst: '239.255.255.250', proto: 'WS-Discovery', info: `Hello — ONVIF NetworkVideoTransmitter${d.activated === false ? ' (inactive)' : ''} at http://${ip}/onvif/device_service`, mac }));
      if (!h.gw) every(9, () => ({ src: ip, dst: 'Broadcast', proto: 'ARP', info: `Gratuitous ARP for ${ip} (Reply) — ${mac}`, mac }));
    }
    if (h.ip && h.gw) every(14 + (i % 5), () => ({ src: mac, dst: 'Broadcast', proto: 'ARP', info: `Who has ${gwOf(h)}? Tell ${ip}`, mac }));
    if (d.addr === 'dhcp' || (!h.ip && !spec(d).noIp && !routerish(d))) every(20, (k) => ({ src: '0.0.0.0', dst: '255.255.255.255', proto: 'DHCP', info: `DHCP ${k % 2 ? 'Request' : 'Discover'} - Transaction ID 0x${(hash(h.key + k) >>> 0).toString(16).slice(0, 8)} (${mac})`, mac }));
    if (TALK[d.type] && !h.wl) every(11, () => ({ src: ip, dst: TALK[d.type][1], proto: TALK[d.type][0], info: TALK[d.type][2], mac }));
    if (routerish(d) && !h.wl) every(30, () => ({ src: ip, dst: '224.0.0.1', proto: 'IGMPv2', info: 'Membership Query, general', mac }));
    if (spec(d).managed && !routerish(d)) every(30, () => ({ src: mac, dst: 'LLDP_Multicast', proto: 'LLDP', info: `Chassis Id = ${mac} Port Id = ${(hash(S.key) % 8) + 1} System Name = ${h.host}`, mac }));
    if (h === S && h.ip) every(8, (k) => ({ src: ip, dst: h.dns || gwOf(h) || '1.1.1.1', proto: 'DNS', info: `Standard query 0x${(k * 4099 % 65536).toString(16).padStart(4, '0')} A ${['time.windows.com', 'connectivity-check.ubuntu.com', 'example.com'][k % 3]}`, mac }));
  }
  return out.sort((a, b) => a.t - b.t);
}
export function matchFilter(p, f) {
  f = String(f || '').trim().toLowerCase(); if (!f) return true;
  const m = f.match(/^ip\.addr\s*==\s*([\d.]+)$/); if (m) return p.src === m[1] || p.dst === m[1] || p.info.includes(m[1]);
  return f.split(/\s*\|\|\s*|\s+or\s+/).some((w) => p.proto.toLowerCase().includes(w) || (w === 'onvif' && p.proto === 'WS-Discovery') || (w === 'bootp' && p.proto === 'DHCP'));
}
