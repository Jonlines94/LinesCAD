// Homelab network simulation: every device, VM and LXC with an IP becomes a "host" with listening
// services; DNS goes through whatever server the router hands out (so a stopped Pi-hole really breaks
// name lookups, and it really blocks ad domains); packets follow the cabled path (tracePath), need the
// same subnet + VLAN or a gateway with an interface on both sides, pass the router's firewall rules,
// and reach a running service on the port. Internet hosts are a small fixed table.
import { spec, tracePath, validIp, sameNet, ipToInt, intToIp, maskOf, isPrivate, autoAddress, activeWan } from './netmodel.js';
import { OSES, APPS, apps, isComputer, osOf, isOn, appPorts, slug, newId } from './homelab.js';

export const WEB = {
  'google.com': ['142.250.187.206', 'Google'], 'www.google.com': ['142.250.187.196', 'Google'], 'github.com': ['140.82.121.4', 'GitHub'],
  'cloudflare.com': ['104.16.133.229', 'Cloudflare'], 'one.one.one.one': ['1.1.1.1', 'Cloudflare DNS'], 'dns.google': ['8.8.8.8', 'Google DNS'],
  'bbc.co.uk': ['151.101.64.81', 'BBC'], 'example.com': ['93.184.215.14', 'Example Domain'], 'deb.debian.org': ['151.101.2.132', 'Debian mirror'],
  'archive.ubuntu.com': ['185.125.190.36', 'Ubuntu archive'], 'registry-1.docker.io': ['54.236.113.205', 'Docker Hub'], 'ghcr.io': ['140.82.121.33', 'GitHub registry'],
  'download.proxmox.com': ['51.91.38.34', 'Proxmox repo'], 'wikipedia.org': ['185.15.58.224', 'Wikipedia'], 'youtube.com': ['142.250.180.14', 'YouTube'],
};
export const ADS = ['doubleclick.net', 'ad.doubleclick.net', 'ads.google.com', 'googleadservices.com', 'adservice.google.com', 'pagead2.googlesyndication.com', 'telemetry.example-tv.com', 'ads.samsung.com', 'analytics.tiktok.com'];
const publicIp = (net) => net.wanIp || '81.2.69.142';

const OTHER_SERVICES = {
  router: [[53, 'udp', 'DNS'], [53, 'tcp', 'DNS'], [67, 'udp', 'DHCP'], [80, 'tcp', 'admin page'], [443, 'tcp', 'admin page']],
  firewall: [[53, 'udp', 'DNS'], [443, 'tcp', 'admin page'], [22, 'tcp', 'SSH']],
  switch: [[443, 'tcp', 'switch admin'], [22, 'tcp', 'SSH']], poeswitch: [[443, 'tcp', 'switch admin'], [22, 'tcp', 'SSH']],
  ap: [[443, 'tcp', 'AP admin']], printer: [[631, 'tcp', 'IPP printing'], [9100, 'tcp', 'raw printing'], [80, 'tcp', 'printer page']],
  camera: [[554, 'tcp', 'RTSP video'], [80, 'tcp', 'camera page'], [8000, 'tcp', 'camera SDK']], voip: [[5060, 'udp', 'SIP']], tv: [[8008, 'tcp', 'Cast']], iot: [[80, 'tcp', 'device page']],
};
OTHER_SERVICES.domecam = OTHER_SERVICES.ptzcam = OTHER_SERVICES.doorbell = OTHER_SERVICES.camera;
OTHER_SERVICES.nvr = [[80, 'tcp', 'NVR page'], [554, 'tcp', 'RTSP video'], [8000, 'tcp', 'camera SDK']];

// router VLAN interfaces: d.vlans = [{vlan, ip, prefix}]
export const ifaces = (d) => [{ vlan: +d.vlan || 1, ip: d.ip, prefix: +d.prefix || 24 }, ...(d.vlans || []).filter((v) => validIp(v.ip))];

export function hosts(net) {
  const out = [];
  for (const d of net.devices) {
    const t = spec(d);
    if (t.noIp || t.passive) continue;
    if (isComputer(d)) {
      const osKey = osOf(d), os = OSES[osKey], up = isOn(d) && !!os;
      const services = os ? os.services.map(([p, what]) => ({ port: p, proto: p === 53 ? 'udp' : 'tcp', what, ui: /web UI|Home Assistant/.test(what) ? osKey : undefined })) : [];
      const h = { key: d.id, name: d.name, host: slug(d.name), ip: d.ip, prefix: +d.prefix || 24, gw: d.gw, vlan: +d.vlan || 1, dev: d, wl: null, osKey, up, services, dns: d.dns };
      for (const w of apps(d)) if (!w.parent && w.kind !== 'vm' && w.kind !== 'lxc' && w.running !== false) for (const [p, proto, what] of appPorts(w)) services.push({ port: p, proto, what: `${APPS[w.app]?.label} ${what}`, app: w.app, wl: w });
      if (osKey === 'haos') services.push(...[]);
      if (os?.roles.includes('router')) h.router = true;
      out.push(h);
      for (const w of apps(d)) {
        if (w.kind !== 'vm' && w.kind !== 'lxc') continue;
        const wos = OSES[w.os], sv = wos ? wos.services.map(([p, what]) => ({ port: p, proto: p === 53 ? 'udp' : 'tcp', what, ui: /web UI|Home Assistant/.test(what) ? w.os : undefined })) : [];
        for (const c of apps(d)) if (c.parent === w.id && c.running !== false) for (const [p, proto, what] of appPorts(c)) sv.push({ port: p, proto, what: `${APPS[c.app]?.label} ${what}`, app: c.app, wl: c });
        out.push({ key: w.id, name: w.name, host: slug(w.name), ip: w.ip, prefix: +w.prefix || +d.prefix || 24, gw: w.addr === 'manual' ? w.gw : w.gw || d.gw, vlan: +(w.vlan ?? d.vlan) || 1, dev: d, wl: w, osKey: w.os, up: up && w.running !== false, services: sv, dns: w.dns || d.dns, router: !!wos?.roles.includes('router') });
      }
    } else {
      const sv = (OTHER_SERVICES[d.type] || (t.l3 ? OTHER_SERVICES.router : [])).map(([port, proto, what]) => ({ port, proto, what, ui: /admin page/.test(what) ? 'router' : /camera page|NVR page/.test(what) ? 'camera' : undefined }));
      const fam = t.l3 ? 'router' : 'appliance';
      out.push({ key: d.id, name: d.name, host: slug(d.name), ip: d.ip, prefix: +d.prefix || 24, gw: d.gw, vlan: +d.vlan || 1, dev: d, wl: null, osKey: fam, up: d.on !== false, services: sv, dns: d.dns, router: !!t.l3, l3: !!t.l3 });
    }
  }
  return out;
}
export const hostByKey = (net, key, H = hosts(net)) => H.find((h) => h.key === key);
// a host by IP, including a router's extra VLAN interfaces
export function hostByIp(net, ip, H = hosts(net)) {
  for (const h of H) { if (h.ip && h.ip === ip) return h; if (h.dev && !h.wl && (h.l3 || h.router)) for (const f of h.dev.vlans || []) if (f.ip === ip) return { ...h, ip, vlan: +f.vlan, prefix: +f.prefix || 24, iface: f }; }
  return null;
}
export const fam = (h) => (h.osKey && OSES[h.osKey] ? OSES[h.osKey].fam : h.osKey);

// firewall rules on a router: lines "block|allow SRC DST [port]" — SRC/DST are any, an IP or CIDR
export function parseRules(text) {
  return String(text || '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => { const [action, src = 'any', dst = 'any', port = 'any'] = l.split(/\s+/); return { action: action.toLowerCase(), src, dst, port }; });
}
const inCidr = (ip, c) => { if (c === 'any' || !c) return true; const [base, pre] = c.split('/'); if (!pre) return ip === base; return sameNet(ip, base, +pre); };
function firewall(gwDev, src, dst, port) {
  for (const r of parseRules(gwDev.fw)) if (inCidr(src, r.src) && inCidr(dst, r.dst) && (r.port === 'any' || +r.port === +port)) return r;
  return null;
}

// can host S reach ip (optionally a port)? → { ok, why, ms, hops[], target }
export function reach(net, S, ip, { port = null, proto = 'tcp' } = {}, H = hosts(net)) {
  const fail = (why, extra = {}) => ({ ok: false, why, ms: 0, hops: [], ...extra });
  if (!S.up) return fail('this machine is off');
  if (!S.ip || !validIp(S.ip)) return fail('Network is unreachable (no IP address — set one or run Auto IP)');
  if (ip === '127.0.0.1' || ip === S.ip) { const T = S; return port && !T.services.some((s) => s.port === +port) ? fail('Connection refused', { target: T, refused: true }) : { ok: true, ms: 0.03, hops: [S.name], target: T }; }
  const T = hostByIp(net, ip, H);
  // first hop decision
  const local = sameNet(S.ip, ip, S.prefix);
  let G = null;
  if (!local && (S.l3 || S.router) && !isPrivate(ip)) G = S;
  else if (!local) {
    if (!S.gw) return fail(`Network is unreachable (${S.name} has no default gateway)`);
    G = hostByIp(net, S.gw, H);
    if (!G || !(G.l3 || G.router)) return fail(`no route: gateway ${S.gw} is not a router${G ? '' : ' (nothing has that address)'}`);
    if (!G.up) return fail(`gateway ${G.name} is off`);
    if (!sameNet(S.ip, G.ip, S.prefix)) return fail(`gateway ${S.gw} is outside ${S.name}'s subnet`);
    if ((G.vlan || 1) !== S.vlan) return fail(`gateway ${G.name} is on VLAN ${G.vlan}, ${S.name} on VLAN ${S.vlan}`);
  }
  const path = (a, b) => (a.dev.id === b.dev.id ? { devs: [a.dev.id], ms: 0.02, notes: [] } : tracePath(net, a.dev.id, b.dev.id));
  const names = (p) => p.devs.map((id) => net.devices.find((d) => d.id === id)?.name);
  if (T) {
    if (local) {
      if (T.vlan !== S.vlan) return fail(`Destination Host Unreachable — ${T.name} is on VLAN ${T.vlan}, ${S.name} on VLAN ${S.vlan}`);
      const p = path(S, T); if (!p) return fail('Destination Host Unreachable (no cable or Wi-Fi path)');
      if (!T.up) return fail('Request timed out (it is switched off or not running)', { target: T });
      if (port && !T.services.some((s) => s.port === +port)) return fail('Connection refused (nothing listening on that port)', { target: T, refused: true });
      return { ok: true, ms: p.ms * 2 + 0.15 + (T.wl ? 0.05 : 0), hops: names(p), target: T };
    }
    // routed: S → G → T
    const p1 = path(S, G); if (!p1) return fail(`Destination Host Unreachable (no path to gateway ${G.name})`);
    const gIf = ifaces(G.dev).find((f) => sameNet(ip, f.ip, f.prefix));
    if (!gIf && !G.wl) return fail(`no route: ${G.name} has no interface in ${ip}'s subnet (add a VLAN interface on the router)`);
    if (gIf && T.vlan !== gIf.vlan) return fail(`${T.name} is on VLAN ${T.vlan} but ${G.name}'s interface for that subnet is VLAN ${gIf.vlan}`);
    const r = firewall(G.dev, S.ip, ip, port || 'any');
    if (r && r.action === 'block') return fail(`blocked by firewall rule on ${G.name}: block ${r.src} ${r.dst}${r.port !== 'any' ? ' ' + r.port : ''}`, { target: T });
    const p2 = path(G, T); if (!p2) return fail(`${G.name} has no path to ${T.name}`);
    if (!T.up) return fail('Request timed out (it is switched off or not running)', { target: T });
    if (!T.gw) return fail(`Request timed out — ${T.name} has no gateway, so its replies have no way back`, { target: T });
    if (port && !T.services.some((s) => s.port === +port)) return fail('Connection refused (nothing listening on that port)', { target: T, refused: true });
    return { ok: true, ms: (p1.ms + p2.ms) * 2 + 0.3, hops: [...names(p1), ...names(p2).slice(1)], target: T, via: G };
  }
  if (local || isPrivate(ip)) return fail(local ? 'Destination Host Unreachable (no device has that address)' : 'Request timed out (no device has that address)');
  // Internet
  if (!net.devices.some((d) => spec(d).wan)) return fail('Network is unreachable (no Internet connection in the drawing)');
  if (!G) return fail('Network is unreachable (no gateway)');
  const gdev = G.dev;
  const aw = activeWan(net, gdev.id);
  if (!aw.dev) return fail(aw.down ? `Network is unreachable — the Internet line (${aw.down.name}) is down${aw.lines.length > 1 ? `${aw.lines.some((w) => w.up) ? ' and the router does not fail over to the backup line' : ' and so is every other line'}` : ''}` : `${G.name} has no path to the Internet`);
  const inet = aw.dev, p = aw.path;
  const nat = p.devs.map((id) => net.devices.find((d) => d.id === id)).some((d) => spec(d).nat || OSES[osOf(d)]?.roles.includes('router')) || spec(gdev).nat || G.router;
  if (!nat) return fail('no NAT router on the way — private addresses are not routable on the Internet');
  const r = firewall(gdev, S.ip, ip, port || 'any');
  if (r && r.action === 'block') return fail(`blocked by firewall rule on ${G.name}: block ${r.src} ${r.dst}`);
  const p0 = G === S ? { devs: [S.dev.id], ms: 0 } : path(S, G); if (!p0) return fail(`no path to gateway ${G.name}`);
  const web = Object.entries(WEB).find(([, v]) => v[0] === ip);
  if (port && ![80, 443, 53].includes(+port)) return fail('Connection timed out (the remote server does not answer on that port)');
  if (port === 53 && !['1.1.1.1', '8.8.8.8'].includes(ip)) return fail('Connection refused');
  const wanMs = 8 + (ipToInt(ip) % 17);
  return { ok: true, ms: (p0.ms + p.ms) * 2 + wanMs, hops: [...names(p0), ...names(p).slice(1), web ? web[1][1] : ip], target: { name: web ? web[0] : ip, ip, internet: true }, wan: inet, backup: !!aw.backup };
}

// which DNS server a host uses: its own setting, else what the router's DHCP hands out, else the gateway
export function resolverOf(net, S, H = hosts(net)) {
  if (S.dns) return S.dns;
  const G = S.gw && hostByIp(net, S.gw, H);
  return G?.dev?.dns || S.gw || null;
}

// nslookup: → { ok, ip?, server, why?, blocked? }
export function resolve(net, S, name, H = hosts(net)) {
  name = String(name || '').toLowerCase().replace(/\.$/, '');
  if (validIp(name)) return { ok: true, ip: name, server: null };
  if (name === 'localhost') return { ok: true, ip: '127.0.0.1', server: null };
  const server = resolverOf(net, S, H);
  if (!server) return { ok: false, why: 'no DNS server configured', server };
  const r = reach(net, S, server, { port: 53, proto: 'udp' }, H);
  if (!r.ok) return { ok: false, why: `connection timed out; no servers could be reached (${server}: ${r.why})`, server };
  const D = r.target;
  const blocker = D.services?.find((s) => APPS[s.app]?.dns === 'block' && s.wl?.blocking !== false);
  const bare = name.replace(/\.(lan|local|home\.arpa|home)$/, '');
  if (blocker && ADS.some((a) => name === a || name.endsWith('.' + a))) return { ok: true, ip: '0.0.0.0', server, blocked: APPS[blocker.app].label };
  const lan = H.find((h) => h.host === bare && h.ip) || H.find((h) => h.name.toLowerCase() === bare && h.ip);
  if (lan && (bare === name || /\.(lan|local|home\.arpa|home)$/.test(name))) return { ok: true, ip: lan.ip, server, local: true };
  if (/\.(lan|local|home\.arpa|home)$/.test(name) || !name.includes('.')) return { ok: false, why: `server can't find ${name}: NXDOMAIN`, server };
  // forwarded upstream: the resolver needs the Internet itself
  const up = D.internet ? { ok: true } : reach(net, D, '1.1.1.1', { port: 53, proto: 'udp' }, H);
  if (!up.ok) return { ok: false, why: `server can't find ${name}: SERVFAIL (the DNS server cannot reach the Internet: ${up.why})`, server };
  if (ADS.some((a) => name === a || name.endsWith('.' + a))) return { ok: true, ip: '142.250.200.34', server, ad: true };
  const w = WEB[name] || WEB[name.replace(/^www\./, '')];
  if (!w) return { ok: false, why: `server can't find ${name}: NXDOMAIN`, server };
  return { ok: true, ip: w[0], server };
}

// give VMs / LXCs static addresses next to their host (servers range .20–.99) and devices on other
// VLANs addresses from the router's interface for that VLAN
export function labAutoAddress(net) {
  let n = autoAddress(net);
  const routers = net.devices.filter((d) => spec(d).l3 && validIp(d.ip));
  const used = () => new Set([...net.devices.map((d) => d.ip), ...net.devices.flatMap((d) => apps(d).map((w) => w.ip)), ...routers.flatMap((r) => (r.vlans || []).map((f) => f.ip))].filter(Boolean));
  const pick = (gwIp, pre, from) => { const u = used(), base = (ipToInt(gwIp) & maskOf(pre)) >>> 0; for (let i = from; i < 2 ** (32 - pre) - 1; i++) { const ip = intToIp(base + i); if (!u.has(ip)) return ip; } return null; };
  for (const d of net.devices) {
    const v = +d.vlan || 1, t = spec(d);
    if (t.noIp || t.passive || t.l3 || v === 1 || d.addr === 'manual') continue;
    for (const r of routers) { const f = (r.vlans || []).find((x) => +x.vlan === v); if (f && !(d.ip && sameNet(d.ip, f.ip, +f.prefix || 24))) { d.ip = pick(f.ip, +f.prefix || 24, t.static && d.addr !== 'dhcp' ? 10 : 100); d.prefix = +f.prefix || 24; d.gw = f.ip; n++; } }
  }
  for (const d of net.devices) {
    if (!d.ip || !d.gw) continue;
    for (const w of apps(d)) {
      if (w.kind !== 'vm' && w.kind !== 'lxc') continue;
      if (OSES[w.os]?.roles.includes('router') || w.addr === 'manual') continue;
      const g = w.gw || d.gw, pre = +w.prefix || +d.prefix || 24;
      if (w.ip && validIp(w.ip) && sameNet(w.ip, g, pre)) continue;
      w.ip = pick(g, pre, w.addr === 'dhcp' ? 100 : 20); w.prefix = pre; if (!w.gw) w.gw = undefined; n++;
    }
  }
  return n;
}

// address conflicts and DNS problems the plain network check does not know about
export function labNetIssues(net) {
  const out = [], H = hosts(net), seen = new Map();
  for (const h of H) {
    if (!h.ip) continue;
    if (h.wl && !validIp(h.ip)) { out.push({ level: 'err', msg: `${h.dev.name} → ${h.name}: "${h.ip}" is not a valid IPv4 address`, ids: [h.dev.id] }); continue; }
    const o = seen.get(h.ip);
    if (o && (o.wl || h.wl)) out.push({ level: 'err', msg: `IP conflict: ${h.ip} is used by ${o.wl ? `${o.dev.name} → ${o.name}` : o.name} and ${h.wl ? `${h.dev.name} → ${h.name}` : h.name}`, ids: [h.dev.id, o.dev.id] });
    seen.set(h.ip, h);
  }
  for (const r of net.devices.filter((d) => spec(d).l3 && d.dns)) {
    const D = hostByIp(net, r.dns, H);
    if (D && !D.services.some((s) => s.port === 53)) out.push({ level: 'err', msg: `${r.name} hands out DNS server ${r.dns} (${D.name}), but nothing there answers DNS — every lookup on the network will fail`, ids: [r.id, D.dev.id] });
    else if (D && !D.up) out.push({ level: 'err', msg: `${r.name} hands out DNS server ${r.dns}, but ${D.name} is off — name lookups will fail`, ids: [r.id] });
    else if (!D && isPrivate(r.dns)) out.push({ level: 'err', msg: `${r.name}: DNS server ${r.dns} does not exist`, ids: [r.id] });
  }
  for (const r of net.devices.filter((d) => spec(d).l3)) for (const f of r.vlans || []) if (!validIp(f.ip)) out.push({ level: 'err', msg: `${r.name}: VLAN ${f.vlan} interface address "${f.ip}" is not valid`, ids: [r.id] });
  // port forwards
  for (const r of net.devices.filter((d) => spec(d).l3)) for (const f of parseForwards(r.forwards)) {
    const T = hostByIp(net, f.to, H);
    if (!T) out.push({ level: 'err', msg: `${r.name}: port forward ${f.port} → ${f.to} goes to no device`, ids: [r.id] });
    else if (!T.services.some((s) => s.port === f.toPort)) out.push({ level: 'warn', msg: `${r.name}: port forward ${f.port} → ${T.name}:${f.toPort}, but nothing listens there`, ids: [r.id] });
    const aw = activeWan(net, r.id);
    if (aw.dev && spec(aw.dev).cgnat) out.push({ level: 'warn', msg: `${r.name}: port forward ${f.port} will not be reachable from the Internet — ${aw.dev.name} shares a public IPv4 address (CGNAT). Use a VPN overlay or tunnel (e.g. Tailscale, WireGuard to a cloud server) or IPv6`, ids: [r.id, aw.dev.id] });
    if ([22, 3389, 445, 8006, 3306, 5432].includes(f.toPort)) out.push({ level: 'warn', msg: `${r.name}: forwarding port ${f.toPort} exposes ${f.toPort === 22 ? 'SSH' : f.toPort === 3389 ? 'Remote Desktop' : f.toPort === 445 ? 'file shares' : f.toPort === 8006 ? 'the Proxmox UI' : 'a database'} to the whole Internet — use a VPN (WireGuard / Tailscale) instead`, ids: [r.id] });
  }
  return out;
}
// "443 192.168.1.20 [443]" per line
export function parseForwards(text) {
  return String(text || '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => { const [port, to, toPort] = l.split(/\s+/); return { port: +port, to, toPort: +(toPort || port) }; }).filter((f) => f.port && validIp(f.to));
}
export { publicIp, newId };
