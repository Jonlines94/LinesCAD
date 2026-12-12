// Internet lines: satellite (LEO, Starlink-type) and 4G/5G backup, dual-WAN failover, CGNAT and the
// future-proofing suggestions.
import * as N from '../src/ui/netmodel.js';
import '../src/ui/homelab.js';
import * as V from '../src/ui/labnet.js';
import { LabShell } from '../src/ui/labcli.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? '  ok ' : 'FAIL '} ${msg}`); if (!c) fails++; };
const dev = (id, type, x = {}) => ({ id, type, name: id, x: 0, y: 0, ...x });
const D = (net, id) => net.devices.find((d) => d.id === id);
function site(router = 'router7', lines = ['sat', 'cell']) {
  const kinds = { sat: 'satdish', cell: 'cellwan', fibre: 'internet' };
  const net = { devices: [...lines.map((k) => dev(k, kinds[k])), dev('rt', router, { ip: '192.168.1.1' }), dev('sw', 'switch'), dev('pc', 'pc'), dev('srv', 'minipc')], links: [] };
  const link = (a, b, media = 'cat6', len = 5) => { const A = D(net, a), B = D(net, b); const l = { id: `${a}-${b}`, a, b, media, len }; l.pa = N.freePort(net, A, media, B, l); l.pb = N.freePort(net, B, media, A, l); net.links.push(l); };
  for (const k of lines) link(k, 'rt', 'cat6', 20);
  link('rt', 'sw'); link('sw', 'pc'); link('sw', 'srv');
  V.labAutoAddress(net);
  return net;
}
const pcHost = (net) => V.hosts(net).find((h) => h.dev.id === 'pc');

{
  const net = site();
  ok(N.NET_TYPES.satdish?.wan && N.NET_TYPES.satdish.cgnat && /Starlink/.test(N.NET_TYPES.satdish.label), 'satellite dish (Starlink-type) is an Internet line with shared IPv4');
  ok(N.NET_TYPES.router7.failover && N.NET_TYPES.cellwan.backup, 'dual-WAN router fails over; 4G / 5G is a backup line');
  const lines = N.wanLines(net);
  ok(lines[0].d.id === 'sat' && lines[1].d.id === 'cell', 'satellite is the main line, 4G / 5G the backup');
  ok(D(net, 'rt').ip && N.activeWan(net, 'rt').dev?.id === 'sat', 'traffic goes out on the satellite line');
  const r = V.reach(net, pcHost(net), '1.1.1.1');
  ok(r.ok && r.wan?.id === 'sat' && !r.backup, `PC reaches the Internet via the dish (${r.why || r.ms?.toFixed(1) + ' ms'})`);
  // fibre vs satellite latency
  const f = site('router7', ['fibre']); const rf = V.reach(f, pcHost(f), '1.1.1.1');
  ok(rf.ok && r.ms > rf.ms + 10 && r.ms < 70, `satellite adds latency: ${r.ms.toFixed(1)} ms vs fibre ${rf.ms.toFixed(1)} ms`);
  // outage → failover
  D(net, 'sat').down = true;
  const r2 = V.reach(net, pcHost(net), '1.1.1.1');
  ok(r2.ok && r2.wan?.id === 'cell' && r2.backup, 'with the dish down the dual-WAN router fails over to 4G / 5G');
  ok(N.netIssues(net).some((i) => /sat is down/.test(i.msg) && i.level === 'info'), 'Check reports the outage and the failover');
  D(net, 'cell').down = true;
  const r3 = V.reach(net, pcHost(net), '1.1.1.1');
  ok(!r3.ok && /down/.test(r3.why), 'both lines down: no Internet, says why');
  // a plain router cannot fail over
  const p = site('router');
  ok(N.netIssues(p).some((i) => /only one WAN/.test(i.msg)), 'a single-WAN router with two lines is flagged');
  D(p, 'sat').down = true;
  const r4 = V.reach(p, pcHost(p), '1.1.1.1');
  ok(!r4.ok && /does not fail over/.test(r4.why), `single-WAN router: dish down = offline (${r4.why})`);
}
{
  // CGNAT: port forwards cannot be reached
  const net = site('router7', ['sat']);
  D(net, 'rt').forwards = `443 ${D(net, 'srv').ip}`;
  ok(V.labNetIssues(net).some((i) => /CGNAT/.test(i.msg) && i.level === 'warn'), 'port forward behind a satellite line is flagged (CGNAT)');
  const f = site('router7', ['fibre']); D(f, 'rt').forwards = `443 ${D(f, 'srv').ip}`;
  ok(!V.labNetIssues(f).some((i) => /CGNAT/.test(i.msg)), 'no CGNAT warning on fibre');
  const sh = new LabShell(net, 'pc', { onChange: () => {} });
  const out = String(sh.exec('tracert 1.1.1.1'));
  ok(/satellite/.test(out), 'traceroute shows the satellite hop');
}
{
  // future-proofing
  const one = site('router', ['fibre']);
  one.links.push({ id: 'x', a: 'sw', b: 'pc', media: 'cat5e', len: 30, pa: 9, pb: 1 });
  const fp = N.futureProof(one).map((i) => i.msg).join('\n');
  ok(/only one Internet line/.test(fp) && /Starlink-type/.test(fp), 'suggests a backup line (4G / 5G or satellite)');
  ok(/Cat5e/.test(fp) && /Cat6a/.test(fp), 'suggests Cat6a instead of Cat5e for new runs');
  ok(/WAN port is 1 G/.test(fp), 'flags a 1 G router WAN port');
  ok(/no UPS/.test(fp), 'suggests a UPS for the router');
  ok(N.futureProof(one).every((i) => i.level === 'info'), 'future-proof items are suggestions, not errors');
  const good = site('router7', ['fibre', 'cell']);
  const fg = N.futureProof(good).map((i) => i.msg).join('\n');
  ok(!/only one Internet line/.test(fg) && !/WAN port is/.test(fg), 'dual-WAN router with a backup line and 2.5 G WAN: no line / WAN suggestions');
  const sat = N.futureProof(site('router7', ['sat'])).map((i) => i.msg).join('\n');
  ok(/CGNAT/.test(sat) && /50–100 W/.test(sat), 'satellite only: plan remote access without port forwards; size a UPS for the dish');
}
console.log(fails ? `\n${fails} failed` : '\nall WAN tests passed');
process.exit(fails ? 1 : 0);
