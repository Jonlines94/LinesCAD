// Network model: device specs, port numbering (RJ45 then SFP), link-speed negotiation, cable limits
// (TIA/IEEE figures), PoE (802.3af/at/bt), spanning tree / switching loops, VLAN + subnet
// reachability, DHCP scope, Wi-Fi load, path trace with bottleneck and latency estimate.

// glyphs (diagram view): 24×24 stroke paths drawn white on the device tile
export const G = {
  cloud: 'M7 18h10a4 4 0 00.6-7.95A6 6 0 006.2 9.5 4.3 4.3 0 007 18z',
  modem: 'M4 14h16v5H4z M7 16.5h.01 M10 16.5h.01 M8 14l-2-6 M16 14l2-6',
  satellite: 'M4.5 9.5a9 9 0 0010 10z M9.5 14.5l4-4 M14 6a4 4 0 014 4 M14.5 2.5a7.5 7.5 0 017 7 M7 20l-3 1 1-3',
  antenna: 'M12 21V10 M8 21h8 M12 8.5h.01 M9.2 5.7a4 4 0 015.6 0 M6.4 2.9a8 8 0 0111.2 0',
  router: 'M4 13h16v6H4z M7 16h.01 M10 16h.01 M12 13V9 M8.5 7.5a5 5 0 017 0 M6.3 5.3a8 8 0 0111.4 0',
  firewall: 'M3 6h18v12H3z M3 10h18 M3 14h18 M9 6v4 M15 10v4 M9 14v4',
  switch: 'M3 9h18v7H3z M6 12.5h2 M10 12.5h2 M14 12.5h2 M18 12.5h.01 M7 6l-3 3 M17 6l3 3 M7 19l-3-3 M17 19l3-3',
  ap: 'M6 17h12v3H6z M12 17v-4 M9 10a4.2 4.2 0 016 0 M6.6 7.6a7.6 7.6 0 0110.8 0 M12 13h.01',
  patch: 'M3 9h18v6H3z M6 12h.01 M9 12h.01 M12 12h.01 M15 12h.01 M18 12h.01',
  server: 'M5 3h14v6H5z M5 9h14v6H5z M5 15h14v6H5z M8 6h.01 M8 12h.01 M8 18h.01 M12 6h4 M12 12h4 M12 18h4',
  nas: 'M6 3h12v18H6z M9 7h6 M9 11h6 M12 17h.01',
  pc: 'M3 4h18v12H3z M8 20h8 M12 16v4',
  laptop: 'M5 5h14v10H5z M2 19h20l-2-4H4z',
  printer: 'M7 3h10v5H7z M4 8h16v8H4z M7 13h10v8H7z M17 11h.01',
  camera: 'M3 8h13v8H3z M16 11l5-3v8l-5-3 M7 12h.01',
  phone: 'M5 4h5v16H5z M12 6h7v12h-7z M14 9h3 M14 12h3 M14 15h3',
  tv: 'M3 5h18v12H3z M8 21h8',
  iot: 'M8 8h8v8H8z M10 4v4 M14 4v4 M10 16v4 M14 16v4 M4 10h4 M4 14h4 M16 10h4 M16 14h4',
  phoneMobile: 'M8 3h8v18H8z M11 18h2',
};

// ports: RJ45 count, speed: RJ45 Mb/s, sfp: cage count, sfpSpeed; ap: Wi-Fi access (radio) standard;
// wlan: can join Wi-Fi as a client; managed: runs spanning tree / VLANs; poe: PSE {budget W, perPort W, std};
// pd: powered device {w: draw, std}
export const NET_TYPES = {
  internet: { label: 'Internet (ISP)', cat: 'WAN', color: '#4c7de8', glyph: 'cloud', ports: 0, sfp: 64, sfpSpeed: 10000, noIp: true, wan: true, isp: 500 },
  modem: { label: 'Modem / ONT', cat: 'WAN', color: '#4c7de8', glyph: 'modem', ports: 1, speed: 1000, sfp: 1, sfpSpeed: 2500, noIp: true, sfpName: 'PON' },
  router: { label: 'Router (Wi-Fi 6)', cat: 'Core', color: '#2f80ed', glyph: 'router', ports: 5, speed: 1000, l3: true, ap: 'Wi-Fi 6', wifiMbps: 600, ip: '192.168.1.1', wanPort: 5, nat: true },
  firewall: { label: 'Firewall', cat: 'Core', color: '#d24a4a', glyph: 'firewall', ports: 8, speed: 1000, sfp: 2, sfpSpeed: 10000, l3: true, ip: '10.0.0.1', wanPort: 1, nat: true },
  switch: { label: 'Managed switch', cat: 'Core', color: '#2e9d6e', glyph: 'switch', ports: 24, speed: 1000, sfp: 4, sfpSpeed: 10000, managed: true },
  poeswitch: { label: 'PoE+ switch', cat: 'Core', color: '#1c7f55', glyph: 'switch', ports: 16, speed: 1000, sfp: 2, sfpSpeed: 10000, managed: true, poe: { budget: 150, perPort: 30, std: 'at' } },
  uswitch: { label: 'Unmanaged switch', cat: 'Core', color: '#5f8f7a', glyph: 'switch', ports: 8, speed: 1000, noIp: true },
  ap: { label: 'Wi-Fi 6 access point', cat: 'Core', color: '#7f6df2', glyph: 'ap', ports: 1, speed: 2500, ap: 'Wi-Fi 6', wifiMbps: 600, pd: { w: 15, std: 'at' }, maxClients: 30 },
  patch: { label: 'Patch panel (24)', cat: 'Core', color: '#6b7787', glyph: 'patch', ports: 24, speed: 10000, passive: true, noIp: true },
  server: { label: 'Server (10 GbE)', cat: 'Devices', color: '#3d4b5e', glyph: 'server', ports: 2, speed: 10000, static: true },
  nas: { label: 'NAS (2.5 GbE)', cat: 'Devices', color: '#3d4b5e', glyph: 'nas', ports: 2, speed: 2500, static: true },
  pc: { label: 'Desktop PC', cat: 'Devices', color: '#56657a', glyph: 'pc', ports: 1, speed: 1000 },
  laptop: { label: 'Laptop', cat: 'Devices', color: '#56657a', glyph: 'laptop', ports: 1, speed: 1000, wlan: true, client: true },
  mobile: { label: 'Phone / tablet', cat: 'Devices', color: '#56657a', glyph: 'phoneMobile', ports: 0, wlan: true, client: true },
  printer: { label: 'Printer', cat: 'Devices', color: '#8a6d3b', glyph: 'printer', ports: 1, speed: 100, wlan: true, static: true },
  camera: { label: 'IP camera (PoE)', cat: 'Devices', color: '#8a6d3b', glyph: 'camera', ports: 1, speed: 100, pd: { w: 6.5, std: 'af' }, static: true },
  voip: { label: 'VoIP phone (PoE)', cat: 'Devices', color: '#8a6d3b', glyph: 'phone', ports: 2, speed: 1000, pd: { w: 5, std: 'af' } },
  tv: { label: 'Smart TV', cat: 'Devices', color: '#56657a', glyph: 'tv', ports: 1, speed: 100, wlan: true, client: true },
  iot: { label: 'IoT device', cat: 'Devices', color: '#56657a', glyph: 'iot', ports: 0, wlan: true, client: true },
};
// old documents used 'switch' for the 24-port managed switch and 'fibre' for OM4 — both still valid

// cable limits: max length (m) and the fastest Ethernet each one is rated for at a given length
export const MEDIA = {
  cat5e: { label: 'Cat5e', kind: 'copper', colour: '#8a96a6', note: '1 G / 2.5 G to 100 m' },
  cat6: { label: 'Cat6', kind: 'copper', colour: '#2f6fd0', note: '10 G to 55 m, 5 G to 100 m' },
  cat6a: { label: 'Cat6a', kind: 'copper', colour: '#2f9e6e', note: '10 G to 100 m' },
  fibre: { label: 'Fibre OM4 (multimode)', kind: 'fibre', colour: '#18b5c4', note: '10 G to 400 m' },
  os2: { label: 'Fibre OS2 (single-mode)', kind: 'fibre', colour: '#e2c21a', note: '10 G to 10 km' },
  wifi: { label: 'Wi-Fi', kind: 'wifi', colour: '#7f6df2', note: 'shared radio' },
};
export function cableMax(media, len) {
  const L = +len || 0;
  switch (media) {
    case 'cat5e': return L > 100 ? { mbps: 0, why: 'Cat5e is limited to 100 m' } : { mbps: 2500 };
    case 'cat6': return L > 100 ? { mbps: 0, why: 'Cat6 is limited to 100 m' } : { mbps: L > 55 ? 5000 : 10000, why: L > 55 ? 'Cat6 carries 10 G only up to 55 m' : '' };
    case 'cat6a': return L > 100 ? { mbps: 0, why: 'Cat6a is limited to 100 m' } : { mbps: 10000 };
    case 'fibre': return L > 400 ? { mbps: L > 2000 ? 0 : 1000, why: L > 2000 ? 'OM4 multimode reaches about 2 km at 1 G' : 'OM4 carries 10 G only up to 400 m' } : { mbps: 10000 };
    case 'os2': return L > 10000 ? { mbps: 0, why: 'OS2 single-mode (LR optics) reaches 10 km' } : { mbps: 10000 };
    default: return { mbps: 10000 };
  }
}
const SPEEDS = [10, 100, 1000, 2500, 5000, 10000];
export const fmtSpeed = (m) => (m >= 1000 ? `${m / 1000 % 1 ? (m / 1000).toFixed(1) : m / 1000} G` : `${m} M`);

export const spec = (d) => NET_TYPES[d.type] || NET_TYPES.pc;
// fibre / cable / DSL box between the line and the router (its RJ45 goes to the router's WAN port)
export const isOnt = (d) => !!d && (d.type === 'modem' || !!spec(d).ont);
// Internet lines (any `wan` device): main lines first, backups after; `d.down` = simulated outage.
// A line counts as up when it is not marked down and (for powered kit) not switched off.
export const wanPrio = (d) => +d.wanPrio || (spec(d).backup ? 2 : 1);
export function wanLines(net) {
  return net.devices.filter((d) => spec(d).wan).map((d, i) => ({ d, i, up: !d.down && d.on !== false }))
    .sort((a, b) => wanPrio(a.d) - wanPrio(b.d) || a.i - b.i);
}
// the line traffic from `fromId` actually uses: the first working one it has a path to
// (a dual-WAN router fails over to the next; a plain router only ever uses its first line)
export function activeWan(net, fromId) {
  const lines = wanLines(net);
  for (const [k, w] of lines.entries()) {
    if (!w.up) continue;
    const p = fromId ? tracePath(net, fromId, w.d.id) : null;
    if (fromId && !p) continue;
    if (k > 0 && fromId) {
      // only a router with failover moves to a later line when an earlier one is down
      const earlier = lines.slice(0, k).filter((x) => x.d.id !== w.d.id);
      const rtrs = (p ? p.devs : []).map((id) => net.devices.find((d) => d.id === id)).filter((d) => d && spec(d).nat);
      if (earlier.length && !rtrs.some((r) => spec(r).failover)) {
        const blockedBy = earlier.find((x) => tracePath(net, fromId, x.d.id));
        if (blockedBy) return { dev: null, down: blockedBy.d, lines };
      }
    }
    return { dev: w.d, backup: lines.slice(0, k).some((x) => !x.up), path: p, lines };
  }
  return { dev: null, down: lines.find((x) => !x.up)?.d || null, lines };
}
export const rj45 = (d) => (d.ports ?? spec(d).ports ?? 0);
export const sfpN = (d) => spec(d).sfp || 0;
export const portKind = (d, n) => (n <= rj45(d) ? 'rj45' : 'sfp');
export const portName = (d, n) => { const t = spec(d); if (!n) return ''; if (n <= rj45(d)) return t.wanPort === n ? 'WAN' : String(n); return `${t.sfpName || 'SFP'}${sfpN(d) > 1 ? n - rj45(d) : ''}`; };
export const portSpeed = (d, n) => (portKind(d, n) === 'rj45' ? spec(d).speed || 1000 : spec(d).sfpSpeed || 1000);

export function netAdj(net, skip) {
  const adj = new Map(net.devices.map((d) => [d.id, []]));
  for (const l of net.links) { if (skip?.has(l.id)) continue; if (adj.has(l.a) && adj.has(l.b)) { adj.get(l.a).push([l.b, l]); adj.get(l.b).push([l.a, l]); } }
  return adj;
}
export function portsUsed(net, d, kind) {
  return net.links.filter((l) => l.media !== 'wifi' && (l.a === d.id || l.b === d.id)).filter((l) => !kind || portKind(d, l.a === d.id ? l.pa : l.pb) === kind).length;
}
export const devPorts = (d) => rj45(d) + sfpN(d);

// first free port of the right kind (fibre → SFP, copper → RJ45, never the router WAN port for LAN gear)
export function freePort(net, d, media, other, except) {
  const taken = new Set(net.links.filter((x) => x !== except && x.media !== 'wifi').flatMap((x) => [x.a === d.id ? x.pa : null, x.b === d.id ? x.pb : null]).filter(Boolean));
  const fib = MEDIA[media]?.kind === 'fibre';
  const t = spec(d);
  const wanSide = other && (spec(other).wan || isOnt(other));
  if (!fib && t.wanPort && wanSide && !taken.has(t.wanPort)) return t.wanPort;
  const from = fib ? rj45(d) + 1 : 1, to = fib ? rj45(d) + sfpN(d) : rj45(d);
  for (let p = from; p <= to; p++) if (!taken.has(p) && !(t.wanPort === p && !wanSide)) return p;
  return null;
}

export function linkSpeed(net, l) {
  const byId = new Map(net.devices.map((d) => [d.id, d]));
  const a = byId.get(l.a), b = byId.get(l.b);
  if (!a || !b) return { mbps: 0, why: 'missing device' };
  if (l.media === 'wifi') {
    const apd = spec(a).ap ? a : b;
    return { mbps: spec(apd).wifiMbps || 600, why: `${spec(apd).ap || 'Wi-Fi'} radio, shared by every client of ${apd.name}` };
  }
  const sa = l.pa ? portSpeed(a, l.pa) : spec(a).speed || 1000, sb = l.pb ? portSpeed(b, l.pb) : spec(b).speed || 1000;
  const c = cableMax(l.media, l.len);
  let m = Math.min(sa, sb, c.mbps);
  m = SPEEDS.filter((s) => s <= m).pop() || 0;
  const why = m === c.mbps && c.why ? c.why : m === Math.min(sa, sb) ? `port speed (${fmtSpeed(sa)} ↔ ${fmtSpeed(sb)})` : c.why || '';
  return { mbps: m, why };
}

// Spanning tree: keep the fastest links, block the ones that would close a loop. A loop is
// harmless when every switch on it runs STP (managed); otherwise it is a broadcast storm.
export function spanningTree(net) {
  const byId = new Map(net.devices.map((d) => [d.id, d]));
  const par = new Map();
  const find = (k) => { if (!par.has(k)) par.set(k, k); while (par.get(k) !== k) { par.set(k, par.get(par.get(k))); k = par.get(k); } return k; };
  const wired = net.links.filter((l) => l.media !== 'wifi' && byId.has(l.a) && byId.has(l.b));
  wired.sort((x, y) => linkSpeed(net, y).mbps - linkSpeed(net, x).mbps);
  const blocked = new Set(), storms = [];
  const tree = new Map(net.devices.map((d) => [d.id, []]));
  for (const l of wired) {
    const x = find(l.a), y = find(l.b);
    if (x !== y) { par.set(x, y); tree.get(l.a).push([l.b, l]); tree.get(l.b).push([l.a, l]); continue; }
    // the loop = tree path a→b + this link
    const prev = new Map([[l.a, null]]), q = [l.a];
    while (q.length) { const c = q.shift(); if (c === l.b) break; for (const [n] of tree.get(c)) if (!prev.has(n)) { prev.set(n, c); q.push(n); } }
    const loop = []; for (let c = l.b; c != null; c = prev.get(c)) loop.push(c);
    const bridges = loop.map((id) => byId.get(id)).filter((d) => !spec(d).l3 || spec(d).ports > 1);
    const unmanaged = bridges.filter((d) => !spec(d).managed && !spec(d).passive && (spec(d).ports > 1 || spec(d).l3));
    if (unmanaged.length) storms.push({ link: l, loop, unmanaged });
    else blocked.add(l.id);
  }
  return { blocked, storms };
}

export const ipToInt = (s) => { const p = String(s || '').trim().split('.'); if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || +x > 255)) return null; return ((+p[0] << 24) >>> 0) + (+p[1] << 16) + (+p[2] << 8) + +p[3]; };
export const intToIp = (n) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255].join('.');
export const maskOf = (prefix) => (prefix <= 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0);
export const validIp = (s) => ipToInt(s) != null;
export const sameNet = (a, b, prefix) => ipToInt(a) != null && ipToInt(b) != null && ((ipToInt(a) & maskOf(prefix)) >>> 0) === ((ipToInt(b) & maskOf(prefix)) >>> 0);
export const isPrivate = (ip) => { const n = ipToInt(ip); if (n == null) return false; return (n >>> 24) === 10 || (n >>> 20) === 0xac1 || (n >>> 16) === 0xc0a8; };

// which PSE feeds a powered device (its first wired neighbour that has PoE)
function poePlan(net) {
  const byId = new Map(net.devices.map((d) => [d.id, d])), adj = netAdj(net);
  const load = new Map(), feeds = new Map();
  for (const d of net.devices) {
    const pd = spec(d).pd; if (!pd || d.powered === 'adapter') continue;
    const up = (adj.get(d.id) || []).filter(([, l]) => MEDIA[l.media]?.kind === 'copper').map(([n]) => byId.get(n));
    const pse = up.find((u) => spec(u).poe);
    feeds.set(d.id, pse || null);
    if (pse) load.set(pse.id, (load.get(pse.id) || 0) + pd.w);
  }
  return { load, feeds };
}

export function netIssues(net) {
  const out = [];
  const byId = new Map(net.devices.map((d) => [d.id, d]));
  for (const d of net.devices) {
    const t = spec(d);
    const ur = portsUsed(net, d, 'rj45'), us = portsUsed(net, d, 'sfp');
    if (ur > rj45(d)) out.push({ level: 'err', msg: `${d.name} needs ${ur} copper ports but has ${rj45(d)}`, ids: [d.id] });
    if (us > sfpN(d) && !t.wan) out.push({ level: 'err', msg: sfpN(d) ? `${d.name} needs ${us} SFP (fibre) ports but has ${sfpN(d)}` : `${d.name} has no fibre (SFP) port — use copper or a media converter`, ids: [d.id] });
    if (!net.links.some((l) => l.a === d.id || l.b === d.id) && (devPorts(d) || t.wlan)) out.push({ level: 'warn', msg: `${d.name} is not connected`, ids: [d.id] });
  }
  for (const l of net.links) {
    const a = byId.get(l.a), b = byId.get(l.b); if (!a || !b) continue;
    if (l.media === 'wifi') {
      const okPair = (spec(a).ap && spec(b).wlan) || (spec(b).ap && spec(a).wlan);
      if (!okPair) out.push({ level: 'err', msg: `Wi-Fi ${a.name} – ${b.name}: one end must be an access point / Wi-Fi router and the other a Wi-Fi device`, ids: [l.id] });
      continue;
    }
    if (rj45(a) === 0 && sfpN(a) === 0) out.push({ level: 'err', msg: `${a.name} has no Ethernet port — connect it with Wi-Fi`, ids: [l.id] });
    if (rj45(b) === 0 && sfpN(b) === 0) out.push({ level: 'err', msg: `${b.name} has no Ethernet port — connect it with Wi-Fi`, ids: [l.id] });
    for (const [d, p] of [[a, l.pa], [b, l.pb]]) {
      if (!p || spec(d).wan) continue;
      const kind = MEDIA[l.media]?.kind === 'fibre' ? 'sfp' : 'rj45';
      if (portKind(d, p) !== kind) out.push({ level: 'err', msg: `${d.name} port ${portName(d, p)} is ${portKind(d, p) === 'sfp' ? 'an SFP (fibre) cage' : 'a copper RJ45 port'} — ${MEDIA[l.media].label} cannot plug into it`, ids: [l.id] });
    }
    const s = linkSpeed(net, l);
    if (!s.mbps) out.push({ level: 'err', msg: `${a.name} – ${b.name}: no link — ${cableMax(l.media, l.len).why}`, ids: [l.id] });
    else if (cableMax(l.media, l.len).why && s.mbps < Math.min(portSpeed(a, l.pa || 1), portSpeed(b, l.pb || 1))) out.push({ level: 'info', msg: `${a.name} – ${b.name} runs at ${fmtSpeed(s.mbps)}: ${cableMax(l.media, l.len).why}`, ids: [l.id] });
  }
  // loops
  const st = spanningTree(net);
  for (const s of st.storms) out.push({ level: 'err', msg: `Switching loop through ${s.unmanaged.map((d) => d.name).join(', ')} (no spanning tree) — this causes a broadcast storm; remove a cable or use managed switches`, ids: [s.link.id, ...s.loop] });
  for (const id of st.blocked) { const l = net.links.find((x) => x.id === id); out.push({ level: 'info', msg: `Spanning tree blocks ${byId.get(l.a)?.name} – ${byId.get(l.b)?.name} (redundant backup path)`, ids: [id] }); }
  // IP plan
  const seen = new Map();
  for (const d of net.devices) {
    const t = spec(d);
    if (t.noIp || !d.ip) continue;
    if (!validIp(d.ip)) { out.push({ level: 'err', msg: `${d.name}: "${d.ip}" is not a valid IPv4 address`, ids: [d.id] }); continue; }
    const pre = +d.prefix || 24;
    const n = ipToInt(d.ip), net0 = (n & maskOf(pre)) >>> 0, bc = (net0 + 2 ** (32 - pre) - 1) >>> 0;
    if (pre < 31 && (n === net0 || n === bc)) out.push({ level: 'err', msg: `${d.name}: ${d.ip} is the ${n === net0 ? 'network' : 'broadcast'} address of /${pre}`, ids: [d.id] });
    if (seen.has(d.ip)) out.push({ level: 'err', msg: `IP conflict: ${d.ip} is used by ${seen.get(d.ip).name} and ${d.name}`, ids: [d.id, seen.get(d.ip).id] }); else seen.set(d.ip, d);
    if (!isPrivate(d.ip)) out.push({ level: 'warn', msg: `${d.name}: ${d.ip} is a public address — LANs normally use 10.x, 172.16–31.x or 192.168.x`, ids: [d.id] });
    if (d.gw && validIp(d.gw) && !sameNet(d.ip, d.gw, pre)) out.push({ level: 'err', msg: `${d.name}: gateway ${d.gw} is outside its subnet ${intToIp(net0)}/${pre}`, ids: [d.id] });
    if (!t.l3 && !d.gw && net.devices.some((x) => spec(x).l3)) out.push({ level: 'warn', msg: `${d.name} has no default gateway — it can only reach its own subnet`, ids: [d.id] });
    if (d.gw && !t.l3 && !net.devices.some((x) => x.ip === d.gw || (x.vlans || []).some((f) => f.ip === d.gw))) out.push({ level: 'warn', msg: `${d.name}: no device has the gateway address ${d.gw}`, ids: [d.id] });
  }
  for (const d of net.devices) { const t = spec(d); if (!t.noIp && !t.passive && !d.ip && !t.wan) out.push({ level: 'info', msg: `${d.name} has no IP address yet (Auto IP fills these in)`, ids: [d.id] }); }
  // DHCP scope size per router
  for (const r of net.devices.filter((d) => spec(d).l3 && validIp(d.ip))) {
    const pre = +r.prefix || 24, cap = 2 ** (32 - pre) - 3;
    const n = net.devices.filter((d) => d !== r && d.ip && sameNet(d.ip, r.ip, pre)).length;
    if (n > cap) out.push({ level: 'err', msg: `${r.name}: ${n} devices in /${pre} but only ${cap} usable addresses — use a bigger subnet`, ids: [r.id] });
  }
  // PoE
  const { load, feeds } = poePlan(net);
  for (const [id, pse] of feeds) {
    const d = byId.get(id), pd = spec(d).pd;
    if (!pse) { const up = (netAdj(net).get(id) || []).filter(([, l]) => l.media !== 'wifi')[0]; if (up) out.push({ level: 'warn', msg: `${d.name} needs PoE (802.3${pd.std}, ${pd.w} W) but ${byId.get(up[0]).name} supplies none — use a PoE switch, an injector or its own adapter`, ids: [id] }); continue; }
    const pp = spec(pse).poe;
    if (pd.w > pp.perPort) out.push({ level: 'err', msg: `${d.name} draws ${pd.w} W; ${pse.name} gives at most ${pp.perPort} W per port (802.3${pp.std})`, ids: [id] });
  }
  for (const [id, w] of load) {
    const s = byId.get(id), b = s.poeBudget ?? spec(s).poe.budget;
    if (w > b) out.push({ level: 'err', msg: `${s.name}: PoE load ${w} W exceeds its ${b} W budget — some devices will not power up`, ids: [id] });
    else if (w > b * 0.8) out.push({ level: 'warn', msg: `${s.name}: PoE load ${w} W is over 80 % of its ${b} W budget`, ids: [id] });
  }
  // Wi-Fi load
  for (const a of net.devices.filter((d) => spec(d).ap)) {
    const n = net.links.filter((l) => l.media === 'wifi' && (l.a === a.id || l.b === a.id)).length, max = spec(a).maxClients || 25;
    if (n > max) out.push({ level: 'warn', msg: `${a.name} has ${n} Wi-Fi clients — more than about ${max} per radio gets slow; add another access point`, ids: [a.id] });
  }
  // Internet reachability (through forwarding links only)
  const wan = net.devices.filter((d) => spec(d).wan);
  if (wan.length) {
    const adj = netAdj(net, st.blocked);
    const reach = new Set(wan.map((w) => w.id)), q = [...reach];
    while (q.length) { const c = q.shift(); for (const [n] of adj.get(c) || []) if (!reach.has(n)) { reach.add(n); q.push(n); } }
    const cut = net.devices.filter((d) => !reach.has(d.id) && net.links.some((l) => l.a === d.id || l.b === d.id));
    if (cut.length) out.push({ level: 'warn', msg: `${cut.length} device${cut.length > 1 ? 's' : ''} cannot reach the Internet`, ids: cut.map((d) => d.id) });
    if (!net.devices.some((d) => spec(d).nat) && reach.size > 1) out.push({ level: 'warn', msg: 'No router or firewall between the Internet and the LAN (no NAT / firewall)', ids: wan.map((w) => w.id) });
    const lines = wanLines(net);
    for (const r of net.devices.filter((d) => spec(d).nat)) {
      const mine = lines.filter((w) => { const p = tracePath(net, r.id, w.d.id); return p && !p.devs.slice(1, -1).some((id) => spec(byId.get(id)).nat); });
      if (mine.length > 1 && !spec(r).failover) out.push({ level: 'warn', msg: `${r.name} has ${mine.length} Internet lines but only one WAN — the ${mine.slice(1).map((w) => w.d.name).join(', ')} line sits idle and nothing switches over in an outage. Use a dual-WAN router (failover)`, ids: [r.id, ...mine.map((w) => w.d.id)] });
    }
    const dead = lines.filter((w) => !w.up);
    for (const w of dead) {
      const other = lines.find((x) => x.up && x.d.id !== w.d.id);
      out.push({ level: other ? 'info' : 'warn', msg: `${w.d.name} is down (outage)${other ? ` — traffic should fail over to ${other.d.name} if the router supports it` : ' — no other Internet line'}`, ids: [w.d.id] });
    }
  }
  // uplink contention (info): access switches whose clients can together exceed the uplink
  return out;
}

// Assign addresses like a router's DHCP + sensible statics: infrastructure .2+, servers/printers .10+, clients .100+
export function autoAddress(net) {
  const byId = new Map(net.devices.map((d) => [d.id, d])), adj = netAdj(net);
  let n = 0;
  for (const r of net.devices.filter((d) => spec(d).l3)) {
    if (!validIp(r.ip)) r.ip = spec(r).ip || '192.168.1.1';
    const pre = +r.prefix || 24; r.prefix = pre;
    const base = (ipToInt(r.ip) & maskOf(pre)) >>> 0, size = 2 ** (32 - pre);
    const used = new Set(net.devices.filter((d) => d.ip && sameNet(d.ip, r.ip, pre)).map((d) => d.ip));
    const next = (from) => { for (let i = from; i < size - 1; i++) { const ip = intToIp(base + i); if (!used.has(ip)) { used.add(ip); return ip; } } return null; };
    const seen = new Set([r.id]), q = [r.id], lan = [];
    while (q.length) {
      const c = q.shift();
      for (const [m, l] of adj.get(c) || []) {
        if (seen.has(m)) continue; seen.add(m);
        const d = byId.get(m); if (!d) continue;
        const t = spec(d);
        if (t.l3 || t.wan || isOnt(d)) continue;
        if (c === r.id && spec(r).wanPort && l[(l.a === r.id ? 'pa' : 'pb')] === spec(r).wanPort) continue; // WAN side
        lan.push(d); q.push(m);
      }
    }
    for (const d of lan) {
      const t = spec(d);
      if (t.noIp || t.passive || d.addr === 'manual') continue; // typed in by hand: Auto IP leaves it alone
      const ok = d.ip && validIp(d.ip) && sameNet(d.ip, r.ip, pre) && net.devices.filter((x) => x.ip === d.ip).length === 1;
      if (!ok) { if (d.ip) used.delete(d.ip); d.ip = next(d.addr === 'dhcp' ? 100 : t.managed || t.ap ? 2 : t.static ? 10 : 100); n++; }
      d.prefix = pre; d.gw = r.ip;
    }
  }
  return n;
}

// Path through forwarding links, with bottleneck, rough latency and L2/L3 reachability.
export function tracePath(net, a, b) {
  const byId = new Map(net.devices.map((d) => [d.id, d]));
  const st = spanningTree(net);
  const adj = netAdj(net, st.blocked), prev = new Map([[a, null]]), q = [a];
  while (q.length) { const c = q.shift(); if (c === b) break; for (const [n, l] of adj.get(c) || []) if (!prev.has(n)) { prev.set(n, [c, l]); q.push(n); } }
  if (!prev.has(b)) return null;
  const devs = [b], links = [];
  for (let c = b; prev.get(c); c = prev.get(c)[0]) { links.unshift(prev.get(c)[1]); devs.unshift(prev.get(c)[0]); }
  let bott = Infinity, at = null, ms = 0;
  for (const l of links) {
    const s = linkSpeed(net, l);
    if (s.mbps < bott) { bott = s.mbps; at = l; }
    ms += l.media === 'wifi' ? 3 : 0.05 + 12000 / (s.mbps * 1e6) * 1e3; // per hop: Wi-Fi airtime vs. serialisation of a 1500 B frame
    for (const e of [byId.get(l.a), byId.get(l.b)]) if (e && spec(e).wan) ms += spec(e).wanMs ?? 12; // the line itself: fibre ≈ 12 ms to the exchange and beyond, satellite / mobile more
  }
  const A = byId.get(a), B = byId.get(b);
  const isp = [A, B].find((d) => spec(d).wan);
  if (isp) { const m = +isp.isp || spec(isp).isp; if (m < bott) { bott = m; at = null; } }
  const notes = [];
  const l3 = devs.slice(1, -1).map((id) => byId.get(id)).filter((d) => spec(d).l3);
  if (!spec(A).wan && !spec(B).wan && !spec(A).noIp && !spec(B).noIp) {
    if (!A.ip || !B.ip) notes.push('no IP address on one end — the packets have nowhere to go');
    else if (sameNet(A.ip, B.ip, +A.prefix || 24)) {
      if ((+A.vlan || 1) !== (+B.vlan || 1)) notes.push(`different VLANs (${+A.vlan || 1} vs ${+B.vlan || 1}) — same subnet but no layer-2 path`);
      else notes.push('same subnet and VLAN: switched directly');
    } else if (!A.gw) notes.push(`${A.name} has no gateway — it cannot reach another subnet`);
    else if (!l3.length && !net.devices.some((d) => d.ip === A.gw || (d.vlans || []).some((f) => f.ip === A.gw))) notes.push(`gateway ${A.gw} does not exist`);
    else notes.push(`routed via ${A.gw}`);
  } else if (spec(A).wan || spec(B).wan) {
    const lan = spec(A).wan ? B : A;
    if (!devs.some((id) => spec(byId.get(id)).nat)) notes.push('no router (NAT) on the way — private addresses are not routable on the Internet');
    else if (!lan.gw && !spec(lan).l3 && !spec(lan).noIp) notes.push(`${lan.name} has no gateway`);
    else notes.push('NAT at the router');
  }
  return { devs, links: links.map((l) => l.id), bottleneck: bott, at, ms, notes };
}

export function netBom(net) {
  const rows = [];
  const cnt = {};
  for (const d of net.devices) { const t = spec(d); const k = t.label + (t.ports > 2 && d.ports && d.ports !== t.ports ? ` (${d.ports}-port)` : ''); cnt[k] = (cnt[k] || 0) + 1; }
  for (const [k, n] of Object.entries(cnt)) rows.push([k, `× ${n}`]);
  const cab = {};
  for (const l of net.links) { if (l.media === 'wifi') continue; const c = cab[l.media] ||= { n: 0, len: 0 }; c.n++; c.len += +l.len || 0; }
  for (const [m, c] of Object.entries(cab)) rows.push([`${MEDIA[m]?.label || m} ${MEDIA[m]?.kind === 'fibre' ? 'patch lead' : 'cable'}`, `× ${c.n}${c.len ? ` · ${c.len} m total` : ''}`]);
  const optics = net.links.filter((l) => MEDIA[l.media]?.kind === 'fibre').length * 2 - net.links.filter((l) => MEDIA[l.media]?.kind === 'fibre' && net.devices.some((d) => spec(d).wan && (d.id === l.a || d.id === l.b))).length;
  if (optics > 0) rows.push(['SFP/SFP+ optical transceiver', `× ${optics}`]);
  const rj = net.links.filter((l) => MEDIA[l.media]?.kind === 'copper').length;
  if (rj) rows.push(['RJ45 plugs / keystones (2 per run)', `× ${rj * 2}`]);
  const wifi = net.links.filter((l) => l.media === 'wifi').length;
  if (wifi) rows.push(['Wi-Fi clients', `${wifi}`]);
  const { load } = poePlan(net);
  for (const [id, w] of load) { const s = net.devices.find((d) => d.id === id); rows.push([`PoE load on ${s.name}`, `${w} W of ${s.poeBudget ?? spec(s).poe.budget} W`]); }
  const sw = net.devices.filter((d) => spec(d).managed || d.type === 'uswitch' || d.type === 'switch25');
  if (sw.length) { const tot = sw.reduce((a, d) => a + rj45(d), 0), used = sw.reduce((a, d) => a + portsUsed(net, d, 'rj45'), 0); rows.push(['Switch copper ports used', `${used} of ${tot}`]); }
  return rows;
}

// Future-proofing suggestions (level 'info', never errors): things that work today but limit the next
// upgrade — single Internet line, cable that will not carry 10 G, fast APs on 1 G ports, full switches,
// a 1 G router WAN port, no battery backup for the line. Rules of thumb, not requirements.
export function futureProof(net) {
  const out = [], byId = new Map(net.devices.map((d) => [d.id, d]));
  const add = (msg, ids = []) => out.push({ level: 'info', future: true, msg: `Future-proof: ${msg}`, ids });
  const lines = wanLines(net);
  const routers = net.devices.filter((d) => spec(d).nat);
  if (lines.length === 1 && routers.length) add(`only one Internet line (${lines[0].d.name}). A backup line — 4G / 5G, or satellite (LEO dish, Starlink-type) — on a dual-WAN router keeps you online in an outage`, [lines[0].d.id]);
  if (lines.length > 1 && routers.length && !routers.some((r) => spec(r).failover)) add('two Internet lines but no dual-WAN router — nothing switches over automatically', routers.map((r) => r.id));
  const sat = lines.filter((w) => spec(w.d).cgnat);
  if (sat.length && lines.every((w) => spec(w.d).cgnat)) add(`every Internet line here (${sat.map((w) => w.d.name).join(', ')}) shares a public IPv4 address (CGNAT): port forwards will not reach you from outside. Plan remote access through a VPN overlay or tunnel (e.g. WireGuard to a cloud server, Tailscale) or IPv6`, sat.map((w) => w.d.id));
  const c5 = net.links.filter((l) => l.media === 'cat5e');
  if (c5.length) add(`${c5.length} Cat5e cable${c5.length > 1 ? 's' : ''}: fine for 1–2.5 G, but runs in walls should be Cat6a (10 G to 100 m) — re-pulling cable later costs far more than the cable`, c5.map((l) => l.id));
  const c6 = net.links.filter((l) => l.media === 'cat6' && +l.len > 55);
  if (c6.length) add(`${c6.length} Cat6 run${c6.length > 1 ? 's are' : ' is'} over 55 m, so ${c6.length > 1 ? 'they' : 'it'} will not carry 10 G — Cat6a does to 100 m`, c6.map((l) => l.id));
  for (const a of net.devices.filter((d) => (spec(d).wifiMbps || 0) >= 1000 && !spec(d).nat)) {
    const up = net.links.find((l) => l.media !== 'wifi' && (l.a === a.id || l.b === a.id));
    if (up && linkSpeed(net, up).mbps < 2500) add(`${a.name} (${spec(a).ap}) is cabled at ${fmtSpeed(linkSpeed(net, up).mbps)}b/s — its radio can pass more than that; give it a 2.5 G (PoE+) port`, [a.id]);
  }
  for (const s of net.devices.filter((d) => (spec(d).managed || /switch/.test(spec(d).glyph || '')) && !spec(d).nat)) {
    const total = rj45(s) + sfpN(s); if (total < 5) continue;
    const used = new Set(net.links.filter((l) => l.media !== 'wifi' && (l.a === s.id || l.b === s.id)).map((l) => (l.a === s.id ? l.pa : l.pb))).size;
    if (used / total > 0.8) add(`${s.name} uses ${used} of ${total} ports — leave about a quarter spare for new kit (cameras, APs, a second server)`, [s.id]);
  }
  for (const r of routers) {
    const t = spec(r);
    if (!t.wanPort) continue;
    const wanMbps = portSpeed(r, t.wanPort);
    if (wanMbps <= 1000) add(`${r.name}'s WAN port is ${fmtSpeed(wanMbps)}b/s — fibre plans above 1 G (2–8 G) are now common; a router with a 2.5 G or 10 G WAN avoids replacing it on upgrade`, [r.id]);
  }
  if (lines.length && routers.length && !routers.some((r) => r.ups)) add(`the router has no UPS (battery backup) — a short power cut drops the Internet${lines.some((w) => spec(w.d).sat) ? '; a satellite dish draws roughly 50–100 W, so size the UPS for the dish too' : ''}`, routers.map((r) => r.id));
  return out;
}
