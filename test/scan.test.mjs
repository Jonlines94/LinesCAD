// Installer tools: IP scanner, packet capture, camera finder, factory-fresh cameras.
import * as N from '../src/ui/netmodel.js';
import * as V from '../src/ui/labnet.js';
import * as S from '../src/ui/labscan.js';
import { browse } from '../src/ui/labweb.js';
import { LabShell } from '../src/ui/labcli.js';

let fails = 0;
const ok = (c, msg) => { console.log(`${c ? '  ok ' : 'FAIL '} ${msg}`); if (!c) fails++; };
const dev = (id, type, x = {}) => ({ id, type, name: id, x: 0, y: 0, ...x });
const net = { devices: [dev('isp', 'internet'), dev('ont', 'modem'), dev('rt', 'router', { ip: '192.168.0.1', prefix: 24 }), dev('sw', 'poeswitch'), dev('pc', 'pc'), dev('tv', 'tv'), dev('cam', 'domecam'), dev('cam2', 'camera'), dev('lap', 'laptop', { os: 'ubuntu' })], links: [] };
const link = (a, b, media = 'cat6') => { const A = net.devices.find((d) => d.id === a), B = net.devices.find((d) => d.id === b); const l = { id: `${a}-${b}`, a, b, media, len: 2 }; l.pa = N.freePort(net, A, media, B, l); l.pb = N.freePort(net, B, media, A, l); net.links.push(l); };
link('isp', 'ont', 'fibre'); link('ont', 'rt'); link('rt', 'sw'); link('sw', 'pc'); link('sw', 'tv'); link('sw', 'cam'); link('sw', 'cam2'); link('sw', 'lap');
const D = (id) => net.devices.find((d) => d.id === id);
S.factoryReset(D('cam')); S.factoryReset(D('cam2'));
V.labAutoAddress(net);
ok(D('cam').ip === '192.168.1.64' && D('pc').ip?.startsWith('192.168.0.'), 'Auto IP leaves a factory-fresh camera on its default address (192.168.1.64)');
const H = V.hosts(net), PC = H.find((h) => h.key === 'pc');
ok(H.find((h) => h.key === 'cam').services.some((s) => s.ui === 'camera'), 'dome cameras have a camera web page');
const seg = S.segment(net, PC, H).map((h) => h.key);
ok(seg.includes('cam') && seg.includes('rt') && seg.includes('tv') && !seg.includes('isp'), 'the PC shares a layer-2 segment with the router, TV and cameras');
let sc = S.scan(net, PC, S.subnetOf(PC), H);
ok(sc.ok && sc.cidr === '192.168.0.0/24' && sc.rows.some((r) => r.key === 'rt' && r.web && r.mac.startsWith('50:c7:bf')) && !sc.rows.some((r) => S.isCam(r.dev)), 'a scan of the PC subnet finds the router (with MAC and vendor) but not the cameras on 192.168.1.64');
sc = S.scan(net, PC, '192.168.1.0/24', H);
ok(sc.ok && sc.rows.length === 0, 'scanning the camera subnet from the wrong subnet finds nothing (no route)');
ok(!S.scan(net, PC, 'banana').ok, 'a bad range is an error');
let found = S.discover(net, PC, H);
ok(found.length === 2 && found.every((c) => c.ip === '192.168.1.64' && !c.activated && !c.sameNet), 'the camera finder sees both cameras at layer 2, inactive, on another subnet');
ok(N.netIssues(net).some((i) => /192\.168\.1\.64/.test(i.msg || i.text || JSON.stringify(i))), 'two cameras on the factory address are flagged as an IP conflict');
ok(!browse(net, PC, 'http://192.168.1.64', H).ok, 'the browser cannot reach a camera on another subnet');
let threw = ''; try { S.setCamNet(D('cam'), { ip: '192.168.0.50' }); } catch (e) { threw = e.message; }
ok(/Activate/.test(threw), 'network settings cannot be changed before activation');
threw = ''; try { S.activate(D('cam'), 'admin'); } catch (e) { threw = e.message; }
ok(/weak/.test(threw), 'a weak password is refused');
S.activate(D('cam'), 'Install2024x');
ok(S.checkPassword(D('cam'), 'Install2024x') && !S.checkPassword(D('cam'), 'nope'), 'the activation password is checked at login');
S.setCamNet(D('cam'), { ip: '192.168.0.50', prefix: 24, gw: '192.168.0.1' });
const H2 = V.hosts(net), PC2 = H2.find((h) => h.key === 'pc');
const b = browse(net, PC2, 'http://192.168.0.50', H2);
ok(b.ok && b.ui === 'camera', 'after re-addressing, the camera page opens in the browser');
ok(S.scan(net, PC2, '192.168.0.0/24', H2).rows.some((r) => r.key === 'cam' && r.ports.includes(554) && r.vendor === 'Vistacam Security'), 'the scanner now lists the camera with RTSP open and its maker');
found = S.discover(net, PC2, H2);
ok(found.find((c) => c.key === 'cam').sameNet && found.find((c) => c.key === 'cam').activated, 'the finder shows it activated and on the PC subnet');
const cap = S.capture(net, PC2, 0, 60, H2);
ok(cap.some((p) => p.proto === 'WS-Discovery' && p.src === '192.168.1.64' && /inactive/.test(p.info)), 'the capture hears the factory camera announcing itself');
ok(cap.some((p) => p.proto === 'ARP' && /Gratuitous/.test(p.info)) && cap.some((p) => p.proto === 'MDNS'), 'the capture shows ARP and mDNS chatter');
ok(cap.every((p, i) => !i || cap[i - 1].t <= p.t), 'packets are in time order');
ok(cap.filter((p) => S.matchFilter(p, 'arp')).every((p) => p.proto === 'ARP') && cap.filter((p) => S.matchFilter(p, 'ip.addr == 192.168.1.64')).length > 0, 'display filters work');
// a router in between: different broadcast domain
const net2 = JSON.parse(JSON.stringify(net));
ok(S.segment(net2, V.hosts(net2).find((h) => h.key === 'pc')).every((h) => h.key !== 'isp'), 'the internet is not in the LAN segment');
// terminal
const sh = new LabShell(net, 'pc');
const out = (c) => String(sh.exec(c));
ok(/192\.168\.0\.1\b/.test(out('nmap -sn 192.168.0.0/24')), 'nmap -sn sweeps the subnet');
ok(/not recognized/.test(out('tcpdump')) && /Internet Address/.test(out('arp -a')), 'Windows has arp -a but no tcpdump');
const lx = new LabShell(net, 'lap'), lo = (c) => String(lx.exec(c));
ok(!/192\.168\.1\.64/.test(lo('sudo arp-scan --localnet')) && /192\.168\.1\.64\s+3c:1b:f8/.test(lo('sudo arp-scan 192.168.1.0/24')), 'arp-scan finds the factory camera on layer 2 when asked for its range');
ok(/permission/.test(lo('tcpdump')) && /WS-Discovery|ARP/.test(lo('sudo tcpdump -c 20')) && !/MDNS/.test(lo('sudo tcpdump -c 30 arp')), 'tcpdump needs sudo, prints packets and filters');
ok(/rtsp/.test(lo('nmap 192.168.0.50')) && /REACHABLE/.test(lo('ip neigh')), 'nmap lists open ports; ip neigh shows the neighbours');
console.log(fails ? `\n${fails} FAILED` : '\nall scan tests passed');
process.exit(fails ? 1 : 0);
