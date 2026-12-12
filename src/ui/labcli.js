// Homelab terminal: a simulated shell on any device, VM or container. Commands read and change the
// same model as the drawing (installing an OS, docker run, qm create, apt install, poweroff…), and
// network commands (ping, traceroute, nslookup, curl, nc, ssh) are answered by labnet's reachability
// and DNS simulation, with a "↳" line explaining why something fails.
import { spec, validIp, sameNet } from './netmodel.js';
import {
  OSES, APPS, CPUS, DISKS, apps, osOf, isOn, isComputer, resources, storage, hardware, addWorkload, removeWorkload, canHost,
  envOs, envPkgs, appByImage, appPorts, webIdx, osCheck, fmtGB, fmtTB, nextVmid, children,
} from './homelab.js';
import { hosts, hostByKey, reach, resolve, resolverOf, fam, WEB, labAutoAddress } from './labnet.js';
import { scan, segment, capture, matchFilter, parseCidr, subnetOf, macOf as macOfH, vendorOf } from './labscan.js';

const WHY = '\u21b3 ';
const pad = (s, n) => String(s).padEnd(n);
const rnd = (seed) => { let x = seed * 9301 + 49297; return () => { x = (x * 9301 + 49297) % 233280; return x / 233280; }; };

export class LabShell {
  constructor(net, key, { onChange, onEvent } = {}) {
    this.net = net; this.onChange = onChange || (() => {}); this.onEvent = onEvent || (() => {});
    this.stack = [{ key }];
    this.closed = false;
    this.history = [];
  }
  get H() { return hosts(this.net); }
  get host() { return hostByKey(this.net, this.stack[this.stack.length - 1].key); }
  get user() { const s = this.stack[this.stack.length - 1]; const h = this.host; return s.user || (h && OSES[h.osKey]?.user) || 'admin'; }
  get mode() {
    const h = this.host; if (!h) return 'gone';
    if (isComputer(h.dev) && !h.wl) { if (!isOn(h.dev)) return 'off'; if (!osOf(h.dev)) return 'bios'; }
    if (h.wl && h.wl.running === false) return 'off';
    return fam(h) || 'appliance';
  }
  prompt() {
    const h = this.host, m = this.mode;
    if (!h) return '$ ';
    if (m === 'bios' || m === 'off') return `${h.name}> `;
    if (m === 'windows') return 'C:\\Users\\' + this.user + '>';
    if (m === 'router' || m === 'appliance') return `${h.host}# `;
    const u = this.user;
    return `${u}@${h.host}:~${u === 'root' ? '#' : '$'} `;
  }
  banner() {
    const h = this.host, m = this.mode;
    if (!h) return 'Session closed.';
    if (m === 'off') return `${h.name} is switched off. Type "poweron" to start it.`;
    if (m === 'bios') { const hw = hardware(h.dev); return `${CPUS[hw.cpu].label} · ${hw.ram} GB RAM · ${(hw.disks || []).map((x) => `${DISKS[x.type].label} ${fmtTB(x.gb)}`).join(', ') || 'no disks'}\nNo bootable device found.\nType "install <os>" to install an operating system (try "install list").`; }
    const os = OSES[h.osKey];
    if (m === 'windows') return `Microsoft Windows [Version ${os.kernel}]\n(c) Microsoft Corporation. All rights reserved.\n`;
    if (os) return `${os.label} (${os.kernel})${h.wl ? ` — ${h.wl.kind === 'vm' ? 'virtual machine' : 'LXC container'} on ${h.dev.name}` : ''}\nType "help" for the commands this simulator understands.\n`;
    return `${spec(h.dev).label} ${h.name} — management shell. Type "help".\n`;
  }

  exec(line) {
    line = String(line || '').trim();
    if (!line) return '';
    this.history.push(line);
    this.ev({ type: 'cmd', line });
    const argv = line.match(/"[^"]*"|'[^']*'|\S+/g).map((a) => a.replace(/^["']|["']$/g, ''));
    let cmd = argv[0];
    this.sudo = cmd === 'sudo';
    if (cmd === 'sudo') { argv.shift(); cmd = argv[0]; if (!cmd) return 'usage: sudo command'; }
    const m = this.mode;
    if (cmd === 'clear' || cmd === 'cls') return '\x1bclear';
    if (cmd === 'exit' || cmd === 'logout') return this.exit();
    if (cmd === 'history') return this.history.map((x, i) => `${pad(i + 1, 5)}${x}`).join('\n');
    try {
      if (m === 'off') return this.offCmd(cmd);
      if (m === 'bios') return this.biosCmd(cmd, argv);
      if (m === 'windows') return this.winCmd(cmd, argv);
      const rc = line.match(/^(?:sudo\s+)?echo\s+(?:-e\s+)?["']?nameserver\s+([\d.]+)["']?\s*(>>?|\|\s*(?:sudo\s+)?tee(?:\s+-a)?)\s*\/etc\/resolv\.conf\s*$/);
      if (rc) { if (!this.root() && !/sudo\s+tee/.test(rc[2])) return '-bash: /etc/resolv.conf: Permission denied\n' + WHY + 'try: echo "nameserver ' + rc[1] + '" | sudo tee /etc/resolv.conf'; const r = this.setDns(rc[1]); return r || (/tee/.test(rc[2]) ? `nameserver ${rc[1]}` : ''); }
      return this.nixCmd(cmd, argv, m);
    } catch (e) { return `${cmd}: ${e.message}`; }
  }
  changed() { this.onChange(); }
  ev(e) { try { this.onEvent({ from: this.host?.key, ...e }); } catch { /* listener errors never break the shell */ } }
  exit() {
    if (this.stack.length > 1) { const h = this.host; this.stack.pop(); return `logout\nConnection to ${h?.ip || h?.name} closed.`; }
    this.closed = true; return 'logout';
  }

  // ---------------------------------------------------------------- power / install
  offCmd(cmd) {
    const h = this.host;
    if (cmd === 'poweron' || cmd === 'start' || cmd === 'boot') {
      if (h.wl) { if (!isOn(h.dev)) return `${h.dev.name} (the host) is off`; h.wl.running = true; } else h.dev.on = true;
      this.changed(); return `Powering on ${h.name}…\n` + this.banner();
    }
    return `${h.name} is off. Type "poweron".`;
  }
  biosCmd(cmd, argv) {
    const d = this.host.dev;
    if (cmd === 'help') return 'install list        operating systems you can install\ninstall <os>        install one (e.g. install proxmox)\npoweroff            switch the machine off';
    if (cmd === 'poweroff') { d.on = false; this.changed(); return 'Power off.'; }
    if (cmd !== 'install') return `${cmd}: no operating system — type "install list"`;
    const want = (argv[1] || '').toLowerCase();
    if (!want || want === 'list') return Object.entries(OSES).map(([k, o]) => { const c = osCheck(d, k); return `${pad(k, 11)}${pad(o.label, 32)}${c.ok ? 'ok' : 'NO: ' + c.errs[0]}`; }).join('\n');
    const key = Object.keys(OSES).find((k) => k === want || OSES[k].label.toLowerCase().startsWith(want));
    if (!key) return `unknown OS "${want}" — try "install list"`;
    const c = osCheck(d, key);
    if (!c.ok) return `Installer stopped: ${c.errs.join('; ')}`;
    d.os = key; this.changed();
    return `Booting ${OSES[key].label} installer…\nPartitioning ${hardware(d).disks?.[0] ? DISKS[hardware(d).disks[0].type].label : 'disk'}… done\nInstalling base system… done\n${c.warns.map((w) => WHY + w).join('\n')}${c.warns.length ? '\n' : ''}Rebooting.\n\n` + this.banner();
  }

  // ---------------------------------------------------------------- shared network commands
  lookup(target) {
    const r = resolve(this.net, this.host, target, this.H);
    if (!r.ok) return { err: r.why };
    return { ip: r.ip, r };
  }
  ping(argv, win) {
    let n = 4; const a = argv.slice(1);
    const ci = a.findIndex((x) => x === '-c' || x === '-n'); if (ci >= 0) { n = Math.max(1, Math.min(10, +a[ci + 1] || 4)); a.splice(ci, 2); }
    const target = a.find((x) => !x.startsWith('-'));
    if (!target) return win ? 'Usage: ping [-n count] target_name' : 'ping: usage error: Destination address required';
    const L = this.lookup(target);
    if (L.err) return win ? `Ping request could not find host ${target}. Please check the name and try again.\n${WHY}${L.err}` : `ping: ${target}: Temporary failure in name resolution\n${WHY}${L.err}`;
    if (L.ip === '0.0.0.0') return `${win ? 'Pinging' : 'PING'} ${target} [0.0.0.0]\n${win ? 'PING: transmit failed. General failure.' : 'connect: Invalid argument'}\n${WHY}${target} is blocked by ${L.r.blocked} (answered 0.0.0.0)`;
    const R = reach(this.net, this.host, L.ip, {}, this.H);
    const rand = rnd(L.ip.length * 7 + n), times = [];
    const lines = [win ? `\nPinging ${target}${target !== L.ip ? ` [${L.ip}]` : ''} with 32 bytes of data:` : `PING ${target} (${L.ip}) 56(84) bytes of data.`];
    const ttl = R.target?.internet ? 117 : R.target && fam(R.target) === 'windows' ? 128 : 64;
    for (let i = 1; i <= n; i++) {
      if (R.ok) { const t = R.ms * (0.85 + rand() * 0.4); times.push(t); lines.push(win ? `Reply from ${L.ip}: bytes=32 time${t < 1 ? '<1' : '=' + Math.round(t)}ms TTL=${ttl}` : `64 bytes from ${L.ip}: icmp_seq=${i} ttl=${ttl} time=${t < 1 ? t.toFixed(3) : t.toFixed(1)} ms`); }
      else lines.push(win ? (/Unreachable/.test(R.why) ? `Reply from ${this.host.ip}: Destination host unreachable.` : 'Request timed out.') : /Unreachable|unreachable/.test(R.why) ? `From ${this.host.ip || '0.0.0.0'} icmp_seq=${i} Destination Host Unreachable` : '');
    }
    const got = times.length;
    if (win) lines.push(`\nPing statistics for ${L.ip}:\n    Packets: Sent = ${n}, Received = ${got}, Lost = ${n - got} (${Math.round((n - got) / n * 100)}% loss),`);
    else {
      lines.push(`\n--- ${target} ping statistics ---\n${n} packets transmitted, ${got} received, ${Math.round((n - got) / n * 100)}% packet loss, time ${(n - 1) * 1000 + 3}ms`);
      if (got) { const mn = Math.min(...times), mx = Math.max(...times), av = times.reduce((s, x) => s + x, 0) / got; lines.push(`rtt min/avg/max/mdev = ${mn.toFixed(3)}/${av.toFixed(3)}/${mx.toFixed(3)}/${((mx - mn) / 3).toFixed(3)} ms`); }
    }
    this.ev({ type: 'ping', ip: L.ip, name: target, ok: R.ok, to: R.target?.key });
    if (!R.ok) lines.push(WHY + R.why);
    else if (R.hops.length > 1) lines.push(`${WHY}path: ${R.hops.join(' → ')}`);
    return lines.filter((x) => x !== '').join('\n');
  }
  trace(argv, win) {
    const target = argv.slice(1).find((x) => !x.startsWith('-'));
    if (!target) return 'usage: traceroute host';
    const L = this.lookup(target); if (L.err) return `${target}: Name or service not known\n${WHY}${L.err}`;
    const R = reach(this.net, this.host, L.ip, {}, this.H);
    const out = [win ? `\nTracing route to ${target} [${L.ip}]\nover a maximum of 30 hops:\n` : `traceroute to ${target} (${L.ip}), 30 hops max, 60 byte packets`];
    // layer-3 hops only: the gateway, the ISP, the target (switches and APs are invisible to traceroute)
    const hops = [];
    if (R.via) hops.push([R.via.name, R.via.ip]);
    else if (R.target?.internet && this.host.gw) { const g = this.H.find((h) => h.ip === this.host.gw); hops.push([g?.host || this.host.gw, this.host.gw]); }
    if (R.target?.internet) { if (R.wan && spec(R.wan).sat) hops.push(['sat-gw (via satellite)', '100.64.0.1'], ['pop1.sat.net', '149.19.108.1']); else if (R.wan && spec(R.wan).wan && spec(R.wan).cgnat) hops.push(['cgnat-gw (mobile)', '100.64.0.1'], ['core1.mobile.net', '62.252.0.1']); else hops.push(['isp-gw', '100.64.0.1'], ['core1.isp.net', '62.252.0.1']); }
    if (R.ok) hops.push([R.target.name, L.ip]);
    let ms = 0.4;
    hops.forEach(([n, ip], i) => { ms += i === 1 && R.target?.internet ? (R.wan && spec(R.wan).wanMs > 12 ? spec(R.wan).wanMs : 6) : 0.3; const t = (x) => `${(ms * x).toFixed(3)} ms`; out.push(win ? `  ${i + 1}    ${Math.max(1, Math.round(ms))} ms    ${Math.max(1, Math.round(ms))} ms    ${Math.max(1, Math.round(ms))} ms  ${n} [${ip}]` : ` ${i + 1}  ${n} (${ip})  ${t(1)}  ${t(1.05)}  ${t(0.97)}`); });
    if (!R.ok) { out.push(win ? `  ${hops.length + 1}     *        *        *     Request timed out.` : ` ${hops.length + 1}  * * *`); out.push(WHY + R.why); }
    else out.push(`${WHY}switched path: ${R.hops.join(' → ')}`);
    return out.join('\n');
  }
  nslookup(argv) {
    const name = argv.slice(1).find((x) => !x.startsWith('-') && !x.startsWith('+') && !x.startsWith('@'));
    if (!name) return 'usage: nslookup name';
    const r = resolve(this.net, this.host, name, this.H);
    this.ev({ type: 'dns', name, ok: r.ok, ip: r.ip });
    const srv = r.server || resolverOf(this.net, this.host, this.H) || '—';
    const sname = this.H.find((h) => h.ip === srv);
    if (argv[0] === 'dig') {
      if (!r.ok) return `;; ${r.why}`;
      return `;; QUESTION SECTION:\n;${name}.\t\t\tIN\tA\n\n;; ANSWER SECTION:\n${name}.\t\t300\tIN\tA\t${r.ip}\n\n;; SERVER: ${srv}#53(${sname?.name || srv})${r.blocked ? `\n${WHY}blocked by ${r.blocked}` : ''}`;
    }
    if (argv[0] === 'host') return r.ok ? `${name} has address ${r.ip}${r.blocked ? `\n${WHY}blocked by ${r.blocked}` : ''}` : `Host ${name} not found\n${WHY}${r.why}`;
    const head = `Server:\t\t${srv}${sname ? ` (${sname.name})` : ''}\nAddress:\t${srv}#53\n`;
    if (!r.ok) return `${/timed out/.test(r.why) ? ';; ' + r.why : head + '\n** ' + r.why}`;
    return `${head}\n${r.local ? '' : 'Non-authoritative answer:\n'}Name:\t${name}\nAddress: ${r.ip}${r.blocked ? `\n${WHY}${name} is on ${r.blocked}'s block list` : ''}`;
  }
  curl(argv) {
    const url = argv.slice(1).find((x) => !x.startsWith('-'));
    if (!url) return 'curl: try \'curl http://host:port\'';
    const m = url.match(/^(?:(https?):\/\/)?([^/:]+)(?::(\d+))?/);
    if (!m) return `curl: (3) URL using bad/illegal format`;
    const scheme = m[1] || 'http', hostName = m[2], port = +(m[3] || (scheme === 'https' ? 443 : 80));
    const L = this.lookup(hostName); if (L.err) return `curl: (6) Could not resolve host: ${hostName}\n${WHY}${L.err}`;
    if (L.ip === '0.0.0.0') return `curl: (7) Failed to connect to ${hostName} port ${port}: Connection refused\n${WHY}blocked by ${L.r.blocked}`;
    const R = reach(this.net, this.host, L.ip, { port }, this.H);
    if (!R.ok) return `curl: (${R.refused ? 7 : 28}) ${R.refused ? `Failed to connect to ${hostName} port ${port}: Connection refused` : `Failed to connect to ${hostName} port ${port} after 10001 ms: Timeout was reached`}\n${WHY}${R.why}`;
    const T = R.target;
    this.ev({ type: 'http', to: T.key, port, ip: L.ip, ok: true });
    if (T.internet) return `HTTP/2 200\ncontent-type: text/html; charset=UTF-8\n\n<!doctype html><title>${WEB[hostName]?.[1] || hostName}</title>…\n${WHY}${R.hops.join(' → ')} (${R.ms.toFixed(1)} ms)`;
    const sv = T.services.find((s) => s.port === port);
    const ptls = scheme === 'http' && [443, 8006, 9443, 8443].includes(port);
    if (ptls) return `curl: (52) Empty reply from server\n${WHY}${sv.what} on port ${port} speaks HTTPS — use https://`;
    if (/SSH|DNS|SQL|SMB|MQTT|RTSP|DHCP|SIP|game|VPN|NFS|sync/.test(sv.what)) return `curl: (1) Received HTTP/0.9 when not allowed\n${WHY}port ${port} is ${sv.what}, not a web page`;
    return `HTTP/1.1 200 OK\ncontent-type: text/html\n\n<!doctype html><title>${sv.what.replace(/ (web|admin|dashboard)$/, '')}</title>…\n${WHY}${T.name}${T.wl ? ` (${T.wl.kind === 'vm' ? 'VM' : 'LXC'} on ${T.dev.name})` : ''} answered on ${port} — ${sv.what} · ${R.ms.toFixed(2)} ms`;
  }
  nc(argv) {
    const rest = argv.slice(1).filter((x) => !x.startsWith('-'));
    const [target, port] = rest;
    if (!target || !port) return 'usage: nc -zv host port';
    const L = this.lookup(target); if (L.err) return `nc: getaddrinfo for host "${target}" port ${port}: Name or service not known\n${WHY}${L.err}`;
    const R = reach(this.net, this.host, L.ip, { port: +port }, this.H);
    if (R.ok) { const sv = R.target.services?.find((s) => s.port === +port); return `Connection to ${target} (${L.ip}) ${port} port [tcp/*] succeeded!${sv ? `\n${WHY}${sv.what}` : ''}`; }
    return `nc: connect to ${target} (${L.ip}) port ${port} (tcp) ${R.refused ? 'failed: Connection refused' : 'timed out: Operation now in progress'}\n${WHY}${R.why}`;
  }
  ssh(argv) {
    const arg = argv.slice(1).find((x) => !x.startsWith('-'));
    if (!arg) return 'usage: ssh [user@]host';
    const [u, target] = arg.includes('@') ? arg.split('@') : [null, arg];
    const L = this.lookup(target); if (L.err) return `ssh: Could not resolve hostname ${target}: Name or service not known\n${WHY}${L.err}`;
    const R = reach(this.net, this.host, L.ip, { port: 22 }, this.H);
    if (!R.ok) return `ssh: connect to host ${target} port 22: ${R.refused ? 'Connection refused' : 'Connection timed out'}\n${WHY}${R.why}`;
    if (R.target.internet) return `${target}: Permission denied (publickey).`;
    this.ev({ type: 'ssh', to: R.target.key, ok: true });
    this.stack.push({ key: R.target.key, user: u || null });
    return `Connected to ${R.target.name} (${L.ip}).\n` + this.banner();
  }

  browse(argv) {
    const url = argv.slice(1).find((x) => !x.startsWith('-'));
    if (!url) return `usage: ${argv[0]} http://host:port`;
    this.ev({ type: 'browse', url });
    return `Opening ${url} in the browser…`;
  }

  // ---------------------------------------------------------------- Windows
  winCmd(cmd, argv) {
    const h = this.host; cmd = cmd.toLowerCase();
    switch (cmd) {
      case 'help': return ['ipconfig [/all|/release|/renew]  ping  tracert  nslookup  curl  ssh  hostname  whoami  systeminfo  shutdown /s  cls  exit',
        'finding devices:  arp -a  ·  nmap -sn 192.168.1.0/24 (ping sweep)  ·  nmap 192.168.1.64 (open ports)',
        'static IP:  netsh interface ip set address "Ethernet" static 192.168.1.60 255.255.255.0 192.168.1.1',
        '            netsh interface ip set dns "Ethernet" static 192.168.1.1     (… dhcp to go back to DHCP)',
        'PowerShell: New-NetIPAddress -InterfaceAlias Ethernet -IPAddress 192.168.1.60 -PrefixLength 24 -DefaultGateway 192.168.1.1',
        '            Set-DnsClientServerAddress -InterfaceAlias Ethernet -ServerAddresses 192.168.1.1 · Get-NetIPConfiguration'].join('\n');
      case 'netsh': return this.netsh(argv);
      case 'ipconfig': if (argv.some((x) => /^[/-]release$/i.test(x))) { if (this.cfgObj.addr === 'manual') return `\nWindows IP Configuration\n\nThe operation failed as no adapter is in the state permissible for\nthis operation.\n${WHY}Ethernet has a static address — switch it to DHCP with: netsh interface ip set address "Ethernet" dhcp`; this.release(); return '\nWindows IP Configuration\n\nEthernet adapter Ethernet:\n\n   IPv4 Address. . . . . . . . . . . :\n   Default Gateway . . . . . . . . . :'; }
        if (argv.some((x) => /^[/-]renew$/i.test(x))) { if (this.cfgObj.addr === 'manual') return `\nWindows IP Configuration\n\nThe operation failed as no adapter is in the state permissible for\nthis operation.\n${WHY}Ethernet has a static address, so there is nothing to renew`; const r = this.lease(); if (!r.ok) return `\nWindows IP Configuration\n\nAn error occurred while renewing interface Ethernet : unable to contact your DHCP server. Request has timed out.\n${WHY}${r.why}`; }
        return `\nWindows IP Configuration\n\nEthernet adapter Ethernet:\n\n   IPv4 Address. . . . . . . . . . . : ${h.ip || '169.254.12.34 (no DHCP answer)'}\n   Subnet Mask . . . . . . . . . . . : ${maskStr(h.prefix)}\n   Default Gateway . . . . . . . . . : ${h.gw || ''}${argv.some((x) => /^[/-]all$/i.test(x)) ? `\n   DHCP Enabled. . . . . . . . . . . : ${this.cfgObj.addr === 'manual' ? 'No' : 'Yes'}\n   DNS Servers . . . . . . . . . . . : ${resolverOf(this.net, h, this.H) || ''}` : ''}`;
      case 'ping': return this.ping(argv, true);
      case 'tracert': return this.trace(argv, true);
      case 'nslookup': return this.nslookup(argv);
      case 'curl': return this.curl(argv);
      case 'ssh': return this.ssh(argv);
      case 'start': case 'explorer': case 'msedge': return this.browse(argv);
      case 'hostname': return h.host.toUpperCase();
      case 'whoami': return `${h.host}\\${this.user}`.toLowerCase();
      case 'systeminfo': { const r = h.wl ? null : resources(h.dev); return `Host Name:                 ${h.host.toUpperCase()}\nOS Name:                   ${OSES[h.osKey].label}\nOS Version:                ${OSES[h.osKey].kernel}\nProcessor(s):              ${r ? r.chip.label : `${h.wl.cpu} vCPU`}\nTotal Physical Memory:     ${(r ? r.ram : h.wl.ram) * 1024} MB`; }
      case 'shutdown': if (h.wl) h.wl.running = false; else h.dev.on = false; this.changed(); this.closed = true; return 'Shutting down…';
      case 'arp': return this.arpTable(true);
      case 'nmap': return this.nmap(argv);
      case 'tcpdump': case 'arp-scan': case 'wireshark': return `'${cmd}' is not recognized as an internal or external command,\noperable program or batch file.\n${WHY}on Windows use the desktop apps: Net Scan, PacketScope (packet capture) and Device Finder (cameras)`;
      default: { const r = this.psCmd(cmd, argv); if (r != null) return r; }
        return `'${cmd}' is not recognized as an internal or external command,\noperable program or batch file.`;
    }
  }

  // ---------------------------------------------------------------- Linux / BSD / router shells
  nixCmd(cmd, argv, m) {
    const h = this.host, d = h.dev, osKey = h.osKey, os = OSES[osKey];
    const parent = h.wl ? h.wl.id : null;
    const router = m === 'router' || m === 'appliance';
    switch (cmd) {
      case 'help': return router
        ? [`ping, traceroute, nslookup, ip a, ip route, ${spec(d).l3 ? 'leases, arp, ' : ''}exit`,
          spec(d).l3 ? 'address:  ip addr add 192.168.1.1/24 dev br-lan   (the LAN address — clients use it as their gateway)' : `address:  ip addr add 192.168.1.5/24 dev ${this.nic} · ip route add default via 192.168.1.1`,
          spec(d).l3 ? 'VLANs:    ip addr add 192.168.20.1/24 dev br-lan.20   (a VLAN 20 interface; ip addr flush dev br-lan.20 removes it)' : '',
          spec(d).l3 ? 'DHCP:     dhcp · dhcp dns 192.168.1.53   (the DNS server handed to clients)' : '',
          spec(d).l3 ? 'firewall: fw list · fw add block|allow SRC DST [port] · fw insert … · fw del N' : '',
          spec(d).l3 ? 'forwards: portfwd list · portfwd add 443 192.168.1.20 · portfwd del N' : '',
          spec(d).managed ? 'VLANs:    vlan show · vlan access <port|device> 20' : ''].filter(Boolean).join('\n')
        : ['network:  ip a · ip route · ping · traceroute · nslookup / dig / host · curl · nc -zv · ssh',
          'finding:  arp -a · ip neigh · nmap -sn 192.168.1.0/24 · nmap 192.168.1.64 · sudo arp-scan --localnet · sudo arp-scan 192.168.1.0/24 · sudo tcpdump [-c 20] [arp|dhcp|onvif]',
          `static:   sudo ip addr add 192.168.1.50/24 dev ${this.nic} · sudo ip route add default via 192.168.1.1 · echo "nameserver 192.168.1.1" | sudo tee /etc/resolv.conf`,
          `          sudo nmcli con mod "${h.wl ? this.nic : 'Wired connection 1'}" ipv4.method manual ipv4.addresses 192.168.1.50/24 ipv4.gateway 192.168.1.1 ipv4.dns 192.168.1.1 · sudo nmcli con up "${h.wl ? this.nic : 'Wired connection 1'}"`,
          `          sudo netplan set ethernets.${this.nic}.addresses=[192.168.1.50/24] · sudo netplan apply   (also ifconfig ${this.nic} IP netmask MASK · route add default gw IP)`,
          `dhcp:     sudo dhclient · sudo dhclient -r (release) · ip addr flush dev ${this.nic}`,
          'system:   hostname · uname -a · cat /etc/os-release · cat /etc/resolv.conf · free -h · df -h · lsblk · lscpu · nproc · uptime · top · reboot · poweroff',
          os?.roles.includes('apt') || os?.dockerPkg ? 'packages: apt update · apt install <pkg> (docker.io, samba, wireguard, nginx, mariadb-server…) · apt remove <pkg>' : '',
          'docker:   docker ps [-a] · docker run -d --name N -p 8080:80 IMAGE · docker stop|start|rm N · docker images',
          'services: systemctl status|start|stop NAME',
          os?.roles.includes('vm') && osKey === 'proxmox' ? 'proxmox:  qm list · qm create ID --name N --memory MB --cores N · qm start|stop|destroy ID · pct list · pct create ID --hostname N · pct start|stop ID' : '',
          os?.roles.includes('zfs') ? 'storage:  zpool status · zpool list' : '',
          osKey === 'haos' ? 'home assistant: ha core info · ha addons · ha host reboot' : ''].filter(Boolean).join('\n');
      case 'ping': return this.ping(argv);
      case 'traceroute': case 'tracepath': case 'mtr': return this.trace(argv);
      case 'nslookup': case 'dig': case 'host': return this.nslookup(argv);
      case 'curl': case 'wget': return this.curl(argv);
      case 'nc': case 'ncat': case 'telnet': return this.nc(cmd === 'telnet' ? ['nc', ...argv.slice(1)] : argv);
      case 'ssh': return this.ssh(argv);
      case 'open': case 'firefox': case 'xdg-open': return this.browse(argv);
      case 'nmap': return router ? `${cmd}: command not found` : this.nmap(argv);
      case 'arp-scan': return router ? `${cmd}: command not found` : this.arpScan(argv);
      case 'tcpdump': return router ? `${cmd}: command not found` : this.tcpdump(argv);
      case 'ip': if (/^n/.test(argv[1] || '') && !router) return this.arpTable(false, true);
        return argv.length >= 3 && (['add', 'del', 'delete', 'flush', 'replace', 'change'].includes(argv[2]) || /^l/.test(argv[1])) ? this.ipSet(argv, router) : this.ipCmd(argv, router);
      case 'ifconfig': return argv.length >= 3 ? this.ifconfigSet(argv) : this.ipCmd(argv, router);
      case 'route': return this.routeSet(argv);
      case 'resolvectl': return this.resolvectl(argv);
      case 'dhclient': case 'dhcpcd': return router ? `${cmd}: command not found` : this.dhclient(argv);
      case 'nmcli': return router ? `${cmd}: command not found` : this.nmcli(argv);
      case 'netplan': return router ? `${cmd}: command not found` : this.netplan(argv);
      case 'dhcp': case 'fw': case 'portfwd': case 'forward': { const r = router && spec(d).l3 ? this.routerCmd(cmd, argv) : null; return r ?? `${cmd}: command not found`; }
      case 'vlan': return router && spec(d).managed ? this.switchCmd(argv) : `${cmd}: command not found`;
      case 'hostname': return h.host;
      case 'whoami': return this.user;
      case 'echo': return argv.slice(1).join(' ');
      case 'pwd': return this.user === 'root' ? '/root' : `/home/${this.user}`;
      case 'ls': return router ? '' : (envPkgs(d, parent).includes('docker') ? 'docker-compose.yml' : '');
      case 'leases': case 'arp': {
        if (!router) return cmd === 'arp' ? this.arpTable(false) : `${cmd}: command not found`;
        const rows = this.H.filter((x) => x.ip && x.key !== h.key && x.gw === h.ip);
        return rows.length ? rows.map((x) => `${pad(x.ip, 16)}${pad(macOf(x.key), 19)}${x.host}`).join('\n') : '(no clients)';
      }
      case 'uname': return argv.includes('-a') ? `${m === 'bsd' ? 'FreeBSD' : 'Linux'} ${h.host} ${os?.kernel || ''} #1 SMP ${CPUS[hardware(d)?.cpu]?.arch || 'x86_64'} GNU/Linux` : m === 'bsd' ? 'FreeBSD' : 'Linux';
      case 'cat': return this.cat(argv[1]);
      case 'free': return this.free();
      case 'df': return this.df();
      case 'lsblk': return this.lsblk();
      case 'lscpu': case 'nproc': return this.cpu(cmd);
      case 'uptime': case 'top': case 'htop': return this.top(cmd);
      case 'apt': case 'apt-get': return this.apt(argv);
      case 'docker': return this.docker(argv);
      case 'systemctl': case 'service': return this.systemctl(cmd === 'service' ? ['systemctl', argv[2], argv[1]] : argv);
      case 'qm': return this.qm(argv);
      case 'pct': return this.pct(argv);
      case 'zpool': return this.zpool(argv);
      case 'ha': return this.ha(argv);
      case 'reboot': return `Broadcast message from root: The system will reboot now!\nConnection closed.\n\n${this.banner()}`;
      case 'poweroff': case 'shutdown': case 'halt': {
        if (h.wl) h.wl.running = false; else d.on = false;
        this.changed(); const msg = `${h.name} is powering off.`; const r = this.exit(); return `${msg}\n${r}`;
      }
      default: return `${cmd}: command not found${['vim', 'nano', 'vi'].includes(cmd) ? ' (editors are not simulated — use the properties panel)' : ''}`;
    }
  }
  ipCmd(argv, router) {
    const h = this.host, d = h.dev;
    const sub = argv[0] === 'ifconfig' ? 'a' : argv[1] || 'a';
    const nic = this.nic;
    if (sub.startsWith('r')) return h.ip ? `${h.gw ? `default via ${h.gw} dev ${nic} proto ${(h.wl || d).addr === 'dhcp' ? 'dhcp' : 'static'}\n` : ''}${netOf(h.ip, h.prefix)}/${h.prefix} dev ${nic} proto kernel scope link src ${h.ip}` : '';
    const lines = ['1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN\n    inet 127.0.0.1/8 scope host lo'];
    lines.push(`2: ${nic}: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 state ${this.net.links.some((l) => l.a === d.id || l.b === d.id) ? 'UP' : 'DOWN'}\n    link/ether ${macOf(h.key)}${h.ip ? `\n    inet ${h.ip}/${h.prefix} brd ${bcastOf(h.ip, h.prefix)} scope global ${(h.wl || d).addr === 'dhcp' ? 'dynamic ' : ''}${nic}` : ''}${(+h.vlan || 1) !== 1 ? `\n    (access VLAN ${h.vlan})` : ''}`);
    if (router) (d.vlans || []).forEach((f, i) => lines.push(`${3 + i}: br-lan.${f.vlan}@br-lan: <UP,LOWER_UP>\n    inet ${f.ip}/${f.prefix || 24} scope global br-lan.${f.vlan}`));
    if (envPkgs(d, h.wl?.id).includes('docker')) lines.push(`${lines.length + 1}: docker0: <BROADCAST,MULTICAST,UP>\n    inet 172.17.0.1/16 brd 172.17.255.255 scope global docker0`);
    if (!h.wl && h.osKey === 'proxmox') apps(d).filter((w) => w.kind === 'vm' && w.running !== false).forEach((w) => lines.push(`${lines.length + 1}: tap${w.vmid}i0: <BROADCAST,MULTICAST,PROMISC,UP> master vmbr0`));
    return lines.join('\n');
  }
  // ---------------------------------------------------------------- typing addresses in by hand
  // What the terminal changes: the VM/container itself, or the device. addr = 'manual' (typed in;
  // Auto IP leaves it alone) or 'dhcp' (asks the router for a lease).
  get cfgObj() { const h = this.host; return h.wl || h.dev; }
  // ---------------------------------------------------------------- finding devices (installer tools)
  arpTable(win, neigh) {
    const S = this.host, H = this.H;
    if (!S.ip) return win ? 'No ARP Entries Found.' : '';
    const rows = segment(this.net, S, H).filter((x) => x.ip && sameNet(x.ip, S.ip, S.prefix));
    if (win) return rows.length ? `\nInterface: ${S.ip} --- 0x7\n  Internet Address      Physical Address      Type\n${rows.map((x) => `  ${pad(x.ip, 22)}${pad(macOfH(x).replace(/:/g, '-'), 22)}dynamic`).join('\n')}\n  ${pad(S.ip.replace(/\.\d+$/, '.255'), 22)}${pad('ff-ff-ff-ff-ff-ff', 22)}static` : 'No ARP Entries Found.';
    if (!rows.length) return '';
    return rows.map((x) => neigh ? `${x.ip} dev ${this.nic} lladdr ${macOfH(x)} REACHABLE` : `${x.host} (${x.ip}) at ${macOfH(x)} [ether] on ${this.nic}`).join('\n') + `\n${WHY}the ARP table only lists devices on your own subnet that this machine has talked to`;
  }
  nmap(argv) {
    const S = this.host, sn = argv.includes('-sn') || argv.includes('-sP'), tgt = argv.slice(1).filter((a) => !a.startsWith('-')).pop();
    if (!tgt) return 'Nmap 7.94 ( simulated )\nUsage: nmap [Scan Type(s)] [Options] {target specification}\n  nmap -sn 192.168.1.0/24   ping sweep — which addresses answer\n  nmap 192.168.1.64         which ports are open';
    const cidr = tgt.includes('/') ? tgt : `${tgt}/32`, C = parseCidr(cidr);
    if (!C) return `Failed to resolve "${tgt}".\nWARNING: No targets were specified, so 0 hosts scanned.`;
    const r = scan(this.net, S, cidr, this.H);
    if (!r.ok) return `nmap: ${r.why}`;
    this.ev({ type: 'scan', cidr, found: r.rows.map((x) => x.key) });
    const name = { 22: 'ssh', 53: 'domain', 80: 'http', 443: 'https', 554: 'rtsp', 8000: 'http-alt', 631: 'ipp', 9100: 'jetdirect', 445: 'microsoft-ds', 3389: 'ms-wbt-server', 8006: 'wpl-analytics', 8080: 'http-proxy', 8123: 'polipo', 5000: 'upnp', 9443: 'tungsten-https', 1883: 'mqtt', 8008: 'http' };
    const out = [`Starting Nmap 7.94 ( simulated ) — ${r.count} address${r.count > 1 ? 'es' : ''}`];
    for (const x of r.rows) {
      out.push(`Nmap scan report for ${x.name ? `${x.name} (${x.ip})` : x.ip}`, `Host is up (${(Math.max(0.0002, x.ms / 1000)).toFixed(4)}s latency).`);
      if (!sn) { const ps = x.ports; if (ps.length) { out.push('PORT     STATE SERVICE'); for (const p of ps) out.push(`${pad(p + '/tcp', 9)}open  ${name[p] || 'unknown'}`); } else out.push('All 1000 scanned ports are filtered'); }
      if (x.mac && !x.self) out.push(`MAC Address: ${x.mac.toUpperCase()} (${x.vendor})`);
      if (x.conflict) out.push(`${WHY}more than one device answered on ${x.ip} — an IP address conflict`);
    }
    out.push(`Nmap done: ${r.count} IP address${r.count > 1 ? 'es' : ''} (${r.rows.length} host${r.rows.length === 1 ? '' : 's'} up) scanned in ${(0.4 + r.count * 0.009 + (sn ? 0 : r.rows.length * 1.2)).toFixed(2)} seconds`);
    if (!r.rows.length && S.ip && !C.has(S.ip)) out.push(`${WHY}${r.cidr} is not this machine's subnet (${subnetOf(S)}), so pings need a router to get there. A new camera sits on its factory address with no gateway — find it at layer 2 with arp-scan ${r.cidr} or the Device Finder.`);
    return out.join('\n');
  }
  arpScan(argv) {
    const S = this.host;
    if (!this.root()) return 'You need to be root to run arp-scan (try sudo arp-scan …)';
    const tgt = argv.slice(1).filter((a) => !a.startsWith('-')).pop(), local = !tgt || argv.includes('--localnet') || argv.includes('-l');
    const cidr = local ? subnetOf(S) : tgt, C = parseCidr(cidr.includes('/') ? cidr : cidr + '/32');
    if (!C) return `arp-scan: ${tgt}: invalid target`;
    const rows = segment(this.net, S, this.H).filter((x) => x.ip && C.has(x.ip));
    const dup = new Map(); for (const x of rows) dup.set(x.ip, (dup.get(x.ip) || 0) + 1);
    this.ev({ type: 'scan', cidr, found: rows.map((x) => x.key), l2: true });
    return [`Interface: ${this.nic}, type: EN10MB, MAC: ${macOfH(S)}, IPv4: ${S.ip || '(none)'}`, `Starting arp-scan 1.10.0 (simulated) with ${2 ** (32 - C.pre)} hosts`,
      ...rows.map((x) => `${pad(x.ip, 16)}${pad(macOfH(x), 19)}${vendorOf(x.dev, x.wl)}${dup.get(x.ip) > 1 ? ' (DUP: 2)' : ''}`), '',
      `Ending arp-scan: ${2 ** (32 - C.pre)} hosts scanned. ${rows.length} responded`,
      ...(local ? [] : [`${WHY}ARP works at layer 2, so devices on the same cable / switch answer even when their address is in another subnet`])].join('\n');
  }
  tcpdump(argv) {
    const S = this.host;
    if (!this.root()) return 'tcpdump: enp1s0: You don\'t have permission to capture on that device (try sudo)';
    const ci = argv.indexOf('-c'), n = ci > 0 ? Math.max(1, +argv[ci + 1] || 20) : 20;
    const skip = new Set(ci > 0 ? [ci, ci + 1] : []);
    const ii = argv.indexOf('-i'); if (ii > 0) { skip.add(ii); skip.add(ii + 1); }
    const f = argv.filter((a, i) => i > 0 && !skip.has(i) && !a.startsWith('-')).join(' ');
    const t0 = (this._capT = (this._capT || 0) + 37);
    const pk = capture(this.net, S, t0, t0 + 300, this.H).filter((p) => matchFilter(p, f)).slice(0, n);
    this.ev({ type: 'capture', found: [...new Set(pk.map((p) => p.from))] });
    const ts = (t) => { const s = 36000 + t; return `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${(s % 60).toFixed(6).padStart(9, '0')}`; };
    return [`tcpdump: verbose output suppressed, use -v for full protocol decode`, `listening on ${this.nic}, link-type EN10MB (Ethernet), snapshot length 262144 bytes`,
      ...pk.map((p) => `${ts(p.t)} ${p.proto} ${p.src} > ${p.dst}: ${p.info}`), `${pk.length} packets captured`,
      `${WHY}a switch only sends you broadcasts, multicasts and your own traffic — that is where new devices announce themselves`].join('\n');
  }
  get nic() { const h = this.host, m = this.mode; return m === 'router' || m === 'appliance' ? (h.dev && spec(h.dev).l3 ? 'br-lan' : 'eth0') : m === 'windows' ? 'Ethernet' : h.wl ? (h.wl.kind === 'vm' ? 'ens18' : 'eth0') : h.osKey === 'proxmox' ? 'vmbr0' : m === 'bsd' ? 'igb0' : 'enp1s0'; }
  root() { return this.user === 'root' || this.sudo || this.mode === 'router' || this.mode === 'appliance'; }
  // set a static address; returns warning lines (conflicts, gateway outside the subnet)
  setStatic(ip, prefix, gw) {
    const o = this.cfgObj, notes = [];
    if (ip !== undefined) {
      const other = ip && this.H.find((x) => x.ip === ip && x.key !== this.host.key);
      if (other) notes.push(`${WHY}${ip} is already used by ${other.name} — the two will fight over it (IP conflict)`);
      o.ip = ip || undefined; if (prefix) o.prefix = prefix;
    }
    if (gw !== undefined) o.gw = gw || undefined;
    o.addr = 'manual';
    if (o.ip && o.gw && !sameNet(o.ip, o.gw, +o.prefix || 24)) notes.push(`${WHY}gateway ${o.gw} is not inside ${o.ip}/${o.prefix || 24} — traffic to other networks will not leave this host`);
    this.changed(); return notes;
  }
  // ask the router for a lease (DHCP). → { ok, ip, gw, why }
  lease() {
    const o = this.cfgObj, h = this.host;
    o.addr = 'dhcp'; o.ip = undefined; o.gw = undefined; o.dns = undefined;
    if (!h.wl) o.prefix = undefined;
    labAutoAddress(this.net);
    if (h.wl && o.ip) o.gw = h.dev.gw;
    this.changed();
    const n = this.host;
    if (!n.ip) return { ok: false, why: h.wl && !h.dev.gw ? `${h.dev.name} itself has no route to a router, so its bridge hears no DHCP server` : 'no router with a DHCP server answered on this cable — is it plugged in to the LAN side?' };
    return { ok: true, ip: n.ip, prefix: n.prefix, gw: n.gw };
  }
  release() { const o = this.cfgObj; o.ip = undefined; o.addr = 'dhcp'; o.gw = undefined; this.changed(); }
  parseCidr(s) {
    const m = String(s || '').match(/^(\d+\.\d+\.\d+\.\d+)(?:\/(\d{1,2}))?$/);
    if (!m || !validIp(m[1]) || (m[2] && +m[2] > 32)) return null;
    return { ip: m[1], prefix: m[2] ? +m[2] : null };
  }

  // ip addr add|del|flush, ip route add|del default, ip link — Linux
  ipSet(argv, router) {
    const h = this.host, obj = argv[1], verb = argv[2], NIC = this.nic;
    const devArg = argv.includes('dev') ? argv[argv.indexOf('dev') + 1] : null;
    const denied = 'RTNETLINK answers: Operation not permitted\n' + WHY + 'changing addresses needs root — put sudo in front';
    const isAddr = /^a/.test(obj), isRoute = /^r/.test(obj), isLink = /^l/.test(obj);
    if (isLink) return ['set', 'show', 'add'].includes(verb) || !verb ? (verb === 'show' || !verb ? this.ipCmd(['ip', 'a'], router) : '') : `Command "${verb}" is unknown, try "ip link help".`;
    if (!this.root()) return denied;
    // a router's VLAN interfaces: br-lan.20 etc.
    const vl = devArg && devArg.match(/^[a-z0-9-]+\.(\d+)$/);
    if (router && isAddr && vl && spec(h.dev).l3) {
      const d = h.dev, vlan = +vl[1]; d.vlans = d.vlans || [];
      if (verb === 'add' || verb === 'replace') {
        const c = this.parseCidr(argv[3]); if (!c) return `Error: any valid prefix is expected rather than "${argv[3] || ''}".`;
        const f = d.vlans.find((x) => +x.vlan === vlan);
        if (f) { f.ip = c.ip; f.prefix = c.prefix || 24; } else d.vlans.push({ vlan, ip: c.ip, prefix: c.prefix || 24 });
        this.changed(); return `${WHY}VLAN ${vlan} interface ${devArg} is ${c.ip}/${c.prefix || 24}; the router hands out ${netOf(c.ip, c.prefix || 24)}/${c.prefix || 24} addresses on it`;
      }
      if (verb === 'del' || verb === 'flush') { d.vlans = d.vlans.filter((x) => +x.vlan !== vlan); this.changed(); return ''; }
    }
    if (devArg && devArg !== NIC && devArg !== 'lo' && !(router && devArg === 'br-lan')) return `Cannot find device "${devArg}"\n${WHY}this host's network card is ${NIC} (see ip a)`;
    if (isAddr) {
      if (verb === 'add' || verb === 'replace' || verb === 'change') {
        const c = this.parseCidr(argv[3]);
        if (!c) return `Error: any valid prefix is expected rather than "${argv[3] || ''}".`;
        if (!devArg) return 'Not enough information: "dev" argument is required.';
        const o = this.cfgObj, out = [];
        if (verb === 'add' && o.ip && o.ip === c.ip && (+o.prefix || 24) === (c.prefix || 32)) return 'RTNETLINK answers: File exists';
        if (o.ip && o.ip !== c.ip) out.push(`${WHY}the simulator keeps one IPv4 address per interface, so ${c.ip} replaced ${o.ip}`);
        if (o.gw && !sameNet(o.gw, c.ip, c.prefix || 32)) { out.push(`${WHY}the default route via ${o.gw} went away with the old address — add one in the new subnet: ip route add default via …`); o.gw = undefined; if (h.wl) o.gw = ''; }
        if (!c.prefix) out.push(`${WHY}no /prefix given, so Linux uses /32 (a network of one) — you almost certainly meant ${c.ip}/24`);
        out.push(...this.setStatic(c.ip, c.prefix || 32));
        return out.join('\n');
      }
      if (verb === 'del' || verb === 'delete') {
        const c = this.parseCidr(argv[3]), o = this.cfgObj;
        if (!c || c.ip !== o.ip) return 'RTNETLINK answers: Cannot assign requested address';
        this.setStatic('', undefined, ''); return '';
      }
      if (verb === 'flush') { this.setStatic('', undefined, ''); return ''; }
      return `Command "${verb}" is unknown, try "ip address help".`;
    }
    if (isRoute) {
      const viaI = argv.indexOf('via'), via = viaI > 0 ? argv[viaI + 1] : null, dst = argv[3];
      const o = this.cfgObj;
      if (verb === 'add' || verb === 'replace' || verb === 'change') {
        if (dst !== 'default' && dst !== '0.0.0.0/0') return `${WHY}only the default route is simulated: ip route add default via <gateway>`;
        if (!via || !validIp(via)) return 'Error: inet address is expected rather than "' + (via || '') + '".';
        if (!o.ip) return 'Error: Nexthop has invalid gateway.\n' + WHY + 'give this host an address first (ip addr add …)';
        if (!sameNet(via, o.ip, +o.prefix || 24)) return `Error: Nexthop has invalid gateway.\n${WHY}${via} is not inside ${o.ip}/${o.prefix || 24}, so this host cannot reach it directly`;
        if (verb === 'add' && o.gw && this.host.gw) return 'RTNETLINK answers: File exists\n' + WHY + `there is already a default route via ${this.host.gw} — use "ip route replace default via ${via}"`;
        return this.setStatic(undefined, undefined, via).join('\n');
      }
      if (verb === 'del' || verb === 'delete' || verb === 'flush') { this.setStatic(undefined, undefined, ''); return ''; }
      return `Command "${verb}" is unknown, try "ip route help".`;
    }
    return `Object "${obj}" is unknown, try "ip help".`;
  }

  // ifconfig eth0 192.168.1.50 netmask 255.255.255.0 · route add default gw X (Linux) / route add default X (BSD)
  ifconfigSet(argv) {
    if (argv.length < 3) return this.ipCmd(['ip', 'a']);
    if (!this.root()) return 'SIOCSIFADDR: Operation not permitted';
    if (argv[1] !== this.nic) return `${argv[1]}: ERROR while getting interface flags: No such device\n${WHY}this host's network card is ${this.nic}`;
    if (argv[2] === 'up' || argv[2] === 'down') return '';
    const c = this.parseCidr(argv[2] === 'inet' ? argv[3] : argv[2]); if (!c) return `${argv[2]}: Unknown host`;
    const mi = argv.indexOf('netmask'); let pre = c.prefix || 24;
    if (mi > 0) { const p = maskPrefix(argv[mi + 1]); if (p == null) return `${argv[mi + 1]}: bad netmask`; pre = p; }
    return this.setStatic(c.ip, pre).join('\n');
  }
  routeSet(argv) {
    if (argv[1] !== 'add' && argv[1] !== 'del' && argv[1] !== 'delete') { const h = this.host; return `Kernel IP routing table\nDestination     Gateway         Genmask\n${h.gw ? `0.0.0.0         ${pad(h.gw, 16)}0.0.0.0\n` : ''}${h.ip ? `${pad(netOf(h.ip, h.prefix), 16)}0.0.0.0         ${maskStr(h.prefix)}` : ''}`; }
    if (!this.root()) return 'SIOCADDRT: Operation not permitted';
    if (argv[1] !== 'add') { this.setStatic(undefined, undefined, ''); return ''; }
    const gw = argv[argv.indexOf('gw') + 1] || argv[3];
    return this.ipSet(['ip', 'route', 'replace', 'default', 'via', gw]);
  }

  // DNS by hand: echo "nameserver X" > /etc/resolv.conf · resolvectl dns IF X
  setDns(ip) {
    if (!validIp(ip)) return `${WHY}"${ip}" is not an IPv4 address`;
    const o = this.cfgObj; o.dns = ip; this.changed(); return '';
  }
  resolvectl(argv) {
    if (argv[1] !== 'dns') { const h = this.host; return `Global\n       Protocols: +LLMNR -mDNS\nLink 2 (${this.nic})\n    DNS Servers: ${resolverOf(this.net, h, this.H) || ''}`; }
    if (!argv[3]) return `Link 2 (${this.nic}): ${resolverOf(this.net, this.host, this.H) || ''}`;
    if (!this.root()) return 'Failed to set DNS configuration: Access denied';
    return this.setDns(argv[3]);
  }

  // dhclient [-r] · dhcpcd · networkctl renew
  dhclient(argv) {
    if (!this.root()) return 'dhclient: Permission denied — try sudo';
    if (argv.includes('-r') || argv.includes('-k') || argv.includes('--release')) { const was = this.host.ip; this.release(); return was ? `DHCPRELEASE of ${was} on ${this.nic}` : ''; }
    const r = this.lease();
    return r.ok ? `DHCPDISCOVER on ${this.nic} to 255.255.255.255 port 67\nDHCPOFFER of ${r.ip} from ${r.gw}\nDHCPREQUEST for ${r.ip}\nDHCPACK of ${r.ip} from ${r.gw}\nbound to ${r.ip} -- renewal in 43200 seconds.` : `DHCPDISCOVER on ${this.nic} to 255.255.255.255 port 67\nNo DHCPOFFERS received.\n${WHY}${r.why}`;
  }

  // NetworkManager: nmcli con mod "Wired connection 1" ipv4.addresses … ipv4.gateway … ipv4.dns … ipv4.method manual · nmcli con up …
  nmcli(argv) {
    const h = this.host, NIC = this.nic, con = h.wl ? NIC : 'Wired connection 1';
    this.nm = this.nm || {};
    const P = (this.nm[h.key] = this.nm[h.key] || {});
    const [, obj = '', verb = '', name] = argv;
    const known = (n) => !n || n === con || n === NIC || n === 'Wired connection 1';
    if (!obj || /^d/.test(obj)) {
      if (verb === 'show' || !obj) return `GENERAL.DEVICE:          ${NIC}\nGENERAL.CONNECTION:      ${h.ip ? con : '--'}\nIP4.ADDRESS[1]:          ${h.ip ? `${h.ip}/${h.prefix}` : ''}\nIP4.GATEWAY:             ${h.gw || '--'}\nIP4.DNS[1]:              ${resolverOf(this.net, h, this.H) || ''}`;
      return `${pad('DEVICE', 10)}${pad('TYPE', 10)}${pad('STATE', 14)}CONNECTION\n${pad(NIC, 10)}${pad('ethernet', 10)}${pad(h.ip ? 'connected' : 'disconnected', 14)}${h.ip ? con : '--'}`;
    }
    if (!/^c/.test(obj)) return `Error: argument '${obj}' not understood. Try nmcli connection or nmcli device.`;
    if (!verb || verb === 'show') return name ? `ipv4.method:   ${P.method || (this.cfgObj.addr === 'manual' ? 'manual' : 'auto')}\nipv4.addresses: ${P.ip ? `${P.ip}/${P.prefix}` : this.cfgObj.addr === 'manual' && h.ip ? `${h.ip}/${h.prefix}` : '--'}\nipv4.gateway:  ${P.gw ?? (h.gw || '--')}\nipv4.dns:      ${P.dns ?? (this.cfgObj.dns || '--')}` : `${pad('NAME', 22)}${pad('TYPE', 10)}DEVICE\n${pad(con, 22)}${pad('ethernet', 10)}${NIC}`;
    if (verb === 'reload') return '';
    if (!known(name)) return `Error: unknown connection '${name}'.\n${WHY}the connection here is called "${con}" (nmcli con show)`;
    if (!this.root() && (verb === 'mod' || verb === 'modify' || verb === 'up')) return 'Error: Failed to modify connection: Insufficient privileges\n' + WHY + 'try sudo';
    if (verb === 'mod' || verb === 'modify') {
      for (let i = 4; i < argv.length - 1; i += 2) {
        const k = argv[i].replace(/^\+/, ''), v = argv[i + 1];
        if (k === 'ipv4.addresses' || k === 'ip4') { const c = this.parseCidr(v.split(',')[0].trim()); if (!c) return `Error: failed to modify ipv4.addresses: invalid IP address: ${v}.`; P.ip = c.ip; P.prefix = c.prefix || 32; }
        else if (k === 'ipv4.gateway' || k === 'gw4') { if (v && !validIp(v)) return `Error: failed to modify ipv4.gateway: invalid IP address: ${v}`; P.gw = v; }
        else if (k === 'ipv4.dns') { const x = v.split(/[ ,]+/)[0]; if (x && !validIp(x)) return `Error: failed to modify ipv4.dns: invalid IPv4 address '${v}'.`; P.dns = x; }
        else if (k === 'ipv4.method') { if (!['manual', 'auto', 'disabled', 'link-local'].includes(v)) return `Error: failed to modify ipv4.method: '${v}' not among [auto, link-local, manual, shared, disabled].`; P.method = v; }
        else if (k === 'connection.autoconnect' || k === 'ipv6.method') { /* fine */ }
        else return `Error: invalid <setting>.<property> '${k}'.`;
      }
      return `${WHY}saved — run: nmcli con up "${con}" to apply it`;
    }
    if (verb === 'up') {
      const method = P.method || (P.ip ? 'manual' : this.cfgObj.addr === 'manual' ? 'manual' : 'auto');
      if (method === 'manual') {
        const ip = P.ip ?? (this.cfgObj.addr === 'manual' ? this.cfgObj.ip : null);
        if (!ip) return "Error: Connection activation failed: ipv4.addresses: this property cannot be empty for 'method=manual'";
        const out = this.setStatic(ip, P.prefix ?? +this.cfgObj.prefix, P.gw !== undefined ? P.gw : this.cfgObj.gw);
        if (P.dns !== undefined) this.cfgObj.dns = P.dns || undefined;
        this.nm[h.key] = {}; this.changed();
        return ['Connection successfully activated (D-Bus active path: /org/freedesktop/NetworkManager/ActiveConnection/2)', ...out].join('\n');
      }
      this.nm[h.key] = {}; const r = this.lease(); if (P.dns) { this.cfgObj.dns = P.dns; this.changed(); }
      return r.ok ? 'Connection successfully activated (D-Bus active path: /org/freedesktop/NetworkManager/ActiveConnection/3)' : `Error: Connection activation failed: IP configuration could not be reserved (no available address, timeout, etc.).\n${WHY}${r.why}`;
    }
    if (verb === 'down') { this.release(); return `Connection '${con}' successfully deactivated.`; }
    return `Error: argument '${verb}' not understood.`;
  }

  // netplan set ethernets.eth0.addresses=[192.168.1.50/24] … then netplan apply (Ubuntu Server)
  netplan(argv) {
    const h = this.host, NIC = this.nic;
    this.np = this.np || {};
    const P = (this.np[h.key] = this.np[h.key] || {});
    const sub = argv[1];
    if (sub === 'get' || !sub) { const o = this.cfgObj; return `network:\n  version: 2\n  ethernets:\n    ${NIC}:\n${o.addr === 'manual' ? `      dhcp4: false\n      addresses: [${h.ip ? `${h.ip}/${h.prefix}` : ''}]\n${h.gw ? `      routes:\n        - to: default\n          via: ${h.gw}\n` : ''}${o.dns ? `      nameservers:\n        addresses: [${o.dns}]\n` : ''}` : '      dhcp4: true\n'}`.trimEnd(); }
    if (!this.root()) return 'Permission denied: netplan needs root — try sudo';
    if (sub === 'set') {
      for (const a of argv.slice(2)) {
        const m = a.match(/^(?:network\.)?ethernets\.([\w.-]+?)\.([\w.]+)=(.*)$/);
        if (!m) return `Error: invalid setting "${a}" — e.g. ethernets.${NIC}.addresses=[192.168.1.50/24]`;
        if (m[1] !== NIC) return `${WHY}this host's network card is ${NIC}, not ${m[1]}`;
        const key = m[2], val = m[3].replace(/^\[|\]$/g, '').replace(/["']/g, '').trim();
        if (key === 'dhcp4') P.dhcp = /^(true|yes|on)$/.test(val);
        else if (key === 'addresses') { const c = this.parseCidr(val.split(',')[0].trim()); if (!c || !c.prefix) return `Error: invalid address "${val}" — netplan wants it with a prefix, like 192.168.1.50/24`; P.ip = c.ip; P.prefix = c.prefix; }
        else if (key === 'gateway4') { if (!validIp(val)) return `Error: invalid gateway "${val}"`; P.gw = val; }
        else if (key === 'routes') { const v = val.match(/via:\s*([\d.]+)/); if (!v) return 'Error: routes needs e.g. routes=[{to: default, via: 192.168.1.1}]'; P.gw = v[1]; }
        else if (key === 'nameservers.addresses') { const x = val.split(',')[0].trim(); if (!validIp(x)) return `Error: invalid nameserver "${val}"`; P.dns = x; }
        else return `Error: unknown key "${key}"`;
      }
      return '';
    }
    if (sub === 'apply' || sub === 'try') {
      if (P.dhcp === undefined && P.ip === undefined && P.gw === undefined && P.dns === undefined) return '';
      this.np[h.key] = {};
      if (P.dhcp && P.ip === undefined) { const r = this.lease(); return r.ok ? '' : `${WHY}${r.why}`; }
      const out = this.setStatic(P.ip ?? this.cfgObj.ip, P.prefix ?? +this.cfgObj.prefix, P.gw !== undefined ? P.gw : this.cfgObj.gw);
      if (P.dns !== undefined) { this.cfgObj.dns = P.dns; this.changed(); }
      return out.join('\n');
    }
    return `netplan: unknown command "${sub}" — try netplan get · netplan set … · netplan apply`;
  }

  // router: DHCP DNS, firewall rules, port forwards, LAN address
  routerCmd(cmd, argv) {
    const d = this.host.dev;
    if (cmd === 'dhcp') {
      const [, sub, v] = argv;
      if (sub === 'dns') { if (!v) return `DNS handed out by DHCP: ${d.dns || `${d.ip} (this router)`}`; if (v === 'clear' || v === 'default') { d.dns = undefined; this.changed(); return `${WHY}clients use the router itself for DNS again`; } if (!validIp(v)) return `${WHY}"${v}" is not an IPv4 address`; d.dns = v; this.changed(); return `${WHY}DHCP now tells clients to use ${v} for DNS (clients that set DNS by hand are not affected)`; }
      const rows = this.H.filter((x) => x.ip && x.key !== this.host.key && x.gw === d.ip);
      return `LAN ${d.ip}/${d.prefix || 24} · pool from .100 · DNS ${d.dns || d.ip}\n${(d.vlans || []).map((f) => `VLAN ${f.vlan} ${f.ip}/${f.prefix || 24}`).join('\n')}${d.vlans?.length ? '\n' : ''}${rows.map((x) => `${pad(x.ip, 16)}${pad((x.wl || x.dev).addr === 'manual' ? 'static' : 'lease', 8)}${x.host}`).join('\n') || '(no clients)'}`.replace(/\n+$/, '');
    }
    if (cmd === 'fw') {
      const lines = String(d.fw || '').split('\n').filter((l) => l.trim() && !l.trim().startsWith('#'));
      const [, sub] = argv;
      if (!sub || sub === 'list' || sub === 'show') return lines.length ? lines.map((l, i) => `${pad(i + 1, 4)}${l}`).join('\n') : '(no rules — everything between networks is allowed)';
      if (sub === 'add' || sub === 'insert') {
        const rule = argv.slice(2).join(' ').trim(); const [a, s = 'any', t = 'any', p] = rule.split(/\s+/);
        if (!['block', 'allow', 'deny', 'drop', 'accept'].includes(a)) return 'usage: fw add block|allow SRC DST [port]   e.g. fw add block 192.168.20.0/24 any';
        const ok = (x) => x === 'any' || /^\d+\.\d+\.\d+\.\d+(\/\d{1,2})?$/.test(x); if (!ok(s) || !ok(t) || (p && p !== 'any' && !/^\d+$/.test(p))) return `${WHY}SRC and DST are any, an IP or a CIDR like 192.168.20.0/24; port is a number`;
        const norm = `${/block|deny|drop/.test(a) ? 'block' : 'allow'} ${s} ${t}${p ? ` ${p}` : ''}`;
        d.fw = (sub === 'insert' ? [norm, ...lines] : [...lines, norm]).join('\n'); this.changed(); return `${WHY}rules are checked top to bottom, first match wins`;
      }
      if (sub === 'del' || sub === 'delete') { const n = +argv[2]; if (!(n >= 1 && n <= lines.length)) return 'usage: fw del N   (numbers from fw list)'; lines.splice(n - 1, 1); d.fw = lines.join('\n'); this.changed(); return ''; }
      if (sub === 'flush') { d.fw = ''; this.changed(); return ''; }
      return 'usage: fw list · fw add block|allow SRC DST [port] · fw insert … · fw del N · fw flush';
    }
    if (cmd === 'portfwd' || cmd === 'forward') {
      const lines = String(d.forwards || '').split('\n').filter((l) => l.trim());
      const [, sub, port, to, toPort] = argv;
      if (!sub || sub === 'list') return lines.length ? lines.map((l, i) => `${pad(i + 1, 4)}WAN :${l.split(/\s+/)[0]} → ${l.split(/\s+/)[1]}:${l.split(/\s+/)[2] || l.split(/\s+/)[0]}`).join('\n') : '(no port forwards)';
      if (sub === 'add') { if (!/^\d+$/.test(port || '') || !validIp(to)) return 'usage: portfwd add WANPORT LANIP [LANPORT]'; lines.push(`${port} ${to}${toPort ? ` ${toPort}` : ''}`); d.forwards = lines.join('\n'); this.changed(); return ''; }
      if (sub === 'del') { const n = +port; if (!/^\d+$/.test(port || '')) return 'usage: portfwd del N   (N = the line number in portfwd list)'; if (!(n >= 1 && n <= lines.length)) return `portfwd: there is no forward ${n}${lines.length ? ` — portfwd list shows 1…${lines.length}` : ' — there are no port forwards'}`; lines.splice(n - 1, 1); d.forwards = lines.join('\n'); this.changed(); return ''; }
      return 'usage: portfwd list · portfwd add WANPORT LANIP [LANPORT] · portfwd del N';
    }
    return null;
  }

  // managed switch: which VLAN each port carries
  switchCmd(argv) {
    const d = this.host.dev, byId = new Map(this.net.devices.map((x) => [x.id, x]));
    const ports = this.net.links.filter((l) => l.a === d.id || l.b === d.id).map((l) => { const o = byId.get(l.a === d.id ? l.b : l.a); return { port: l.a === d.id ? l.pa : l.pb, dev: o }; }).filter((p) => p.dev);
    const [, sub, who, id] = argv;
    if (!sub || sub === 'show' || sub === 'list') return `${pad('PORT', 8)}${pad('VLAN', 7)}DEVICE\n${ports.map((p) => `${pad(p.port ?? '?', 8)}${pad(spec(p.dev).l3 || spec(p.dev).managed ? 'trunk' : +p.dev.vlan || 1, 7)}${p.dev.name}`).join('\n')}`;
    if (sub === 'access' || sub === 'set') {
      const p = ports.find((x) => String(x.port) === String(who) || x.dev.name.toLowerCase() === String(who || '').toLowerCase());
      if (!p) return `usage: vlan access <port|device name> <vlan id>\n${WHY}see vlan show for the ports`;
      if (!(+id >= 1 && +id <= 4094)) return `${WHY}a VLAN id is 1–4094`;
      p.dev.vlan = +id === 1 ? undefined : +id; this.changed();
      const r = this.net.devices.find((x) => spec(x).l3 && (+id === 1 || (x.vlans || []).some((f) => +f.vlan === +id)));
      return `${p.dev.name} (port ${p.port}) is now an access port on VLAN ${id}${r || +id === 1 ? '' : `\n${WHY}no router has a VLAN ${id} interface yet, so nothing on it can reach other networks`}`;
    }
    return 'usage: vlan show · vlan access <port|device> <id>';
  }

  // Windows: netsh interface ip set address|dns … · ipconfig /release|/renew · PowerShell cmdlets
  netsh(argv) {
    const a = argv.map((x) => x.replace(/"/g, '')), lc = a.map((x) => x.toLowerCase());
    if (!/^int/.test(lc[1] || '') || !/^ip/.test(lc[2] || '')) return lc[1] ? 'The following command was not found: ' + a.slice(1).join(' ') + '.' : 'netsh interface ip set address "Ethernet" static IP MASK GATEWAY  ·  … dhcp\nnetsh interface ip set dns "Ethernet" static DNS  ·  … dhcp\nnetsh interface ip show config';
    const verb = lc[3], what = lc[4];
    if (verb === 'show') { const h = this.host; return `Configuration for interface "Ethernet"\n    DHCP enabled:                         ${this.cfgObj.addr === 'manual' ? 'No' : 'Yes'}\n    IP Address:                           ${h.ip || ''}\n    Subnet Prefix:                        ${h.ip ? `${netOf(h.ip, h.prefix)}/${h.prefix} (mask ${maskStr(h.prefix)})` : ''}\n    Default Gateway:                      ${h.gw || ''}\n    DNS servers configured through ${this.cfgObj.dns ? 'static' : 'DHCP'}:  ${resolverOf(this.net, h, this.H) || ''}`; }
    if (verb !== 'set' && verb !== 'add') return 'The following command was not found: ' + a.slice(1).join(' ') + '.';
    const kv = {}, pos = [];
    for (const x of a.slice(5)) { const m = x.match(/^(\w+)=(.*)$/); if (m) kv[m[1].toLowerCase()] = m[2]; else pos.push(x); }
    const name = kv.name || pos.shift();
    if (name && name.toLowerCase() !== 'ethernet') return `The filename, directory name, or volume label syntax is incorrect.\n${WHY}the adapter here is called "Ethernet" (see ipconfig)`;
    if (what === 'address') {
      const src = (kv.source || pos.shift() || '').toLowerCase();
      if (src === 'dhcp') { const r = this.lease(); return r.ok ? '' : `${WHY}${r.why}`; }
      if (src !== 'static') return 'One or more essential parameters were not entered.\nVerify the required parameters, and reenter them.';
      const ip = kv.address || kv.addr || pos.shift(), mask = kv.mask || pos.shift(), gw = kv.gateway || pos.shift();
      if (!validIp(ip)) return `${WHY}"${ip || ''}" is not an IPv4 address`;
      const pre = maskPrefix(mask || '255.255.255.0'); if (pre == null) return 'The parameter is incorrect.\n' + WHY + `"${mask}" is not a subnet mask (e.g. 255.255.255.0)`;
      if (gw && gw !== 'none' && !validIp(gw)) return `${WHY}"${gw}" is not an IPv4 address`;
      return this.setStatic(ip, pre, gw && gw !== 'none' ? gw : '').join('\n');
    }
    if (what === 'dns' || what === 'dnsservers' || what === 'dnsserver') {
      const src = (kv.source || (verb === 'add' ? 'static' : pos.shift()) || '').toLowerCase();
      if (src === 'dhcp') { this.cfgObj.dns = undefined; this.changed(); return ''; }
      const ip = kv.address || kv.addr || pos.shift();
      if (verb === 'add' && this.cfgObj.dns) return '';
      return this.setDns(ip);
    }
    return 'The following command was not found: ' + a.slice(1).join(' ') + '.';
  }
  psCmd(cmd, argv) {
    const opt = (n) => { const i = argv.findIndex((x) => x.toLowerCase() === '-' + n.toLowerCase()); return i > 0 ? argv[i + 1]?.replace(/"/g, '') : undefined; };
    const h = this.host;
    switch (cmd) {
      case 'get-netipaddress': case 'get-netipconfiguration': return `InterfaceAlias       : Ethernet\nIPv4Address          : ${h.ip || ''}${cmd === 'get-netipaddress' ? `\nPrefixLength         : ${h.prefix}\nPrefixOrigin         : ${this.cfgObj.addr === 'manual' ? 'Manual' : 'Dhcp'}` : `\nIPv4DefaultGateway   : ${h.gw || ''}\nDNSServer            : ${resolverOf(this.net, h, this.H) || ''}`}`;
      case 'new-netipaddress': {
        const ip = opt('IPAddress'), pre = +(opt('PrefixLength') || 24), gw = opt('DefaultGateway');
        if (!validIp(ip)) return `New-NetIPAddress : Cannot validate argument on parameter 'IPAddress'.${ip ? '' : ' The argument is null.'}`;
        if (this.cfgObj.addr === 'manual' && h.ip === ip) return 'New-NetIPAddress : The object already exists.';
        if (gw && h.gw && this.cfgObj.addr === 'manual' && h.gw !== gw) return `New-NetIPAddress : Instance DefaultGateway already exists\n${WHY}remove the old one first: Remove-NetRoute -InterfaceAlias Ethernet -DestinationPrefix 0.0.0.0/0`;
        const out = this.setStatic(ip, pre, gw !== undefined ? gw : h.gw || '');
        return [`IPAddress         : ${ip}\nInterfaceAlias    : Ethernet\nPrefixLength      : ${pre}\nPrefixOrigin      : Manual`, ...out].join('\n');
      }
      case 'remove-netipaddress': this.setStatic('', undefined, ''); return '';
      case 'remove-netroute': this.setStatic(undefined, undefined, ''); return '';
      case 'set-netipinterface': { if (/enabled/i.test(opt('Dhcp') || '')) { const r = this.lease(); return r.ok ? '' : `${WHY}${r.why}`; } this.cfgObj.addr = 'manual'; this.changed(); return ''; }
      case 'set-dnsclientserveraddress': { if (argv.some((x) => /^-resetserveraddresses$/i.test(x))) { this.cfgObj.dns = undefined; this.changed(); return ''; } return this.setDns(String(opt('ServerAddresses') || '').split(',')[0].replace(/[()"']/g, '').trim()); }
      default: return null;
    }
  }

  cat(f) {
    const h = this.host, os = OSES[h.osKey];
    if (f === '/etc/os-release') return `PRETTY_NAME="${os?.label || 'Linux'}"\nNAME="${(os?.label || 'Linux').split(' ')[0]}"\nID=${h.osKey}`;
    if (f === '/etc/resolv.conf') { const r = resolverOf(this.net, h, this.H); return `${(h.wl || h.dev).dns ? '# set by hand' : '# from DHCP'}\nnameserver ${r || ''}\nsearch lan`; }
    if (f === '/etc/hostname') return h.host;
    if (f === '/etc/hosts') return `127.0.0.1\tlocalhost\n${h.ip ? `${h.ip}\t${h.host}.lan ${h.host}` : ''}`;
    if (f === '/proc/cpuinfo') return this.cpu('lscpu');
    return `cat: ${f || ''}: No such file or directory`;
  }
  // memory/disk/cpu of this host (a whole machine, or a VM/LXC's allocation)
  free() {
    const h = this.host, d = h.dev, r = resources(d);
    let total, used;
    if (h.wl) { total = +h.wl.ram; used = Math.min(total, r.inner.get(h.wl.id)?.ram ?? (OSES[h.wl.os]?.ramUse || 0.3)); }
    else { total = r.ram; used = Math.min(total, r.alloc); }
    const g = (x) => (x >= 1 ? `${x.toFixed(1)}Gi` : `${Math.round(x * 1024)}Mi`);
    return `               total        used        free      shared  buff/cache   available\nMem:   ${pad(g(total), 12)}${pad(g(used), 12)}${pad(g(Math.max(0, total - used) * 0.6), 12)}${pad('12Mi', 12)}${pad(g(Math.max(0, total - used) * 0.4), 12)}${g(Math.max(0, total - used))}\nSwap:  0B          0B          0B${used > total * 0.95 ? `\n${WHY}almost out of memory` : ''}`;
  }
  df() {
    const h = this.host, d = h.dev;
    if (h.wl) { const used = apps(d).filter((w) => w.parent === h.wl.id).reduce((s, w) => s + (+w.disk || 0), 0) + (OSES[h.wl.os]?.disk || 2) * 0.6; return `Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1       ${pad(h.wl.disk + 'G', 6)}${pad(Math.round(used) + 'G', 5)}${pad(Math.max(0, Math.round(h.wl.disk - used)) + 'G', 6)}${pad(Math.min(100, Math.round(used / h.wl.disk * 100)) + '%', 5)}/`; }
    const st = storage(d), r = resources(d), os = OSES[h.osKey];
    const rows = ['Filesystem      Size  Used Avail Use% Mounted on'];
    if (st.boot) { const used = (os?.disk || 4) * 0.5 + (st.data.length ? 0 : r.disk); rows.push(`/dev/root       ${pad(fmtTB(st.boot.gb), 6)}${pad(fmtTB(used), 6)}${pad(fmtTB(Math.max(0, st.boot.gb - used)), 6)}${Math.min(100, Math.round(used / st.boot.gb * 100))}% /`); }
    if (st.data.length) rows.push(`${pad(os?.roles.includes('zfs') ? 'tank' : '/dev/md0', 16)}${pad(fmtTB(st.usable), 6)}${pad(fmtTB(r.disk), 6)}${pad(fmtTB(Math.max(0, st.usable - r.disk)), 6)}${Math.min(100, Math.round(r.disk / Math.max(1, st.usable) * 100))}% /mnt/${os?.roles.includes('zfs') ? 'tank' : 'data'}`);
    return rows.join('\n');
  }
  lsblk() {
    const h = this.host, d = h.dev;
    if (h.wl) return `NAME   SIZE TYPE MOUNTPOINT\nsda    ${h.wl.disk}G disk\n└─sda1 ${h.wl.disk}G part /`;
    let s = 0, n = 0;
    return ['NAME        SIZE TYPE MODEL', ...(hardware(d).disks || []).map((x) => `${pad(x.type === 'nvme' ? `nvme${n++}n1` : x.type === 'sd' ? 'mmcblk0' : `sd${'abcdefghijklmnop'[s++]}`, 12)}${pad(fmtTB(x.gb), 5)}disk ${DISKS[x.type].label}`)].join('\n');
  }
  cpu(cmd) {
    const h = this.host, hw = hardware(h.dev), c = CPUS[hw.cpu];
    const n = h.wl ? +h.wl.cpu : c.threads;
    if (cmd === 'nproc') return String(n);
    return `Architecture:        ${c.arch === 'arm64' ? 'aarch64' : 'x86_64'}\nCPU(s):              ${n}\nModel name:          ${h.wl && h.wl.kind === 'vm' ? 'QEMU Virtual CPU (host passthrough: ' + c.label + ')' : c.label}\nThread(s) per core:  ${h.wl ? 1 : c.threads / c.cores}\nCore(s):             ${h.wl ? n : c.cores}\nCPU max MHz:         ${c.ghz * 1000}\nVirtualization:      ${c.vt ? (c.label.includes('AMD') ? 'AMD-V' : c.arch === 'arm64' ? 'ARM VHE' : 'VT-x') : 'none'}`;
  }
  top(cmd) {
    const h = this.host, d = h.dev, r = resources(d);
    const load = h.wl ? Math.min(+h.wl.cpu, r.inner.get(h.wl.id)?.cpu || 0.05) : r.cpu;
    const up = `up 3 days,  4:12,  1 user,  load average: ${load.toFixed(2)}, ${(load * 0.9).toFixed(2)}, ${(load * 0.8).toFixed(2)}`;
    if (cmd === 'uptime') return ` 14:02:11 ${up}`;
    const procs = (h.wl ? apps(d).filter((w) => w.parent === h.wl.id) : apps(d).filter((w) => !w.parent)).filter((w) => w.running !== false);
    const rows = procs.map((w, i) => `${pad(1000 + i * 137, 8)}${pad(w.kind === 'vm' ? 'root' : '1000', 9)}${pad(((w.cpu || 0) * 100 / (h.wl ? +h.wl.cpu : r.threads) * (w.kind === 'vm' ? 0.3 : 1)).toFixed(1), 7)}${pad((w.ram / (h.wl ? +h.wl.ram : r.ram) * 100).toFixed(1), 7)}${w.kind === 'vm' ? `kvm (${w.vmid} ${w.name})` : w.kind === 'lxc' ? `lxc-start ${w.vmid}` : APPS[w.app]?.image.split('/').pop() || w.name}`);
    return `top - 14:02:11 ${up}\n${this.free().split('\n')[1]}\n\n    PID USER     %CPU   %MEM   COMMAND\n${rows.join('\n') || '      1 root     0.0    0.1    systemd'}`;
  }

  // ---------------------------------------------------------------- packages, docker, services
  needInternet() {
    const r = resolve(this.net, this.host, 'deb.debian.org', this.H);
    if (!r.ok) return `Temporary failure resolving 'deb.debian.org'\n${WHY}${r.why}`;
    const R = reach(this.net, this.host, r.ip, { port: 443 }, this.H);
    return R.ok ? '' : `Could not connect to deb.debian.org:443\n${WHY}${R.why}`;
  }
  apt(argv) {
    const h = this.host, d = h.dev, parent = h.wl?.id || null, os = OSES[envOs(d, parent)];
    if (!os?.roles.includes('apt') && !os?.dockerPkg) return `${argv[0]}: command not found${os?.roles.includes('nas') ? ` (${os.label} manages packages from its web UI)` : ''}`;
    if (this.user !== 'root' && !this.sudo && ['install', 'remove', 'purge', 'update', 'upgrade'].includes(argv[1])) return 'E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\nE: Unable to acquire the dpkg frontend lock, are you root? (try sudo)';
    const sub = argv[1];
    if (sub === 'update') { const e = this.needInternet(); if (e) return `Err:1 http://deb.debian.org bookworm InRelease\n${e}`; return 'Hit:1 http://deb.debian.org stable InRelease\nReading package lists... Done\nAll packages are up to date.'; }
    if (sub === 'upgrade') { const e = this.needInternet(); return e || '0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.'; }
    const pkgs = argv.slice(2).filter((x) => !x.startsWith('-'));
    if (sub === 'install') {
      if (!pkgs.length) return '0 upgraded, 0 newly installed.';
      const e = this.needInternet(); if (e) return e;
      const out = [];
      for (const p of pkgs) {
        if (['docker.io', 'docker-ce', 'docker'].includes(p)) { const pk = envPkgs(d, parent); if (!pk.includes('docker')) pk.push('docker'); out.push(`Setting up docker.io (26.1.3) ...\nCreated symlink /etc/systemd/system/multi-user.target.wants/docker.service.`); continue; }
        const key = Object.keys(APPS).find((k) => APPS[k].apt === p || k === p);
        if (!key || !APPS[key].apt) { out.push(['curl', 'htop', 'git', 'vim', 'nano', 'net-tools', 'dnsutils', 'qemu-guest-agent'].includes(p) ? `Setting up ${p} ...` : `E: Unable to locate package ${p}`); continue; }
        if (apps(d).some((w) => w.app === key && (w.parent || null) === parent)) { out.push(`${p} is already the newest version.`); continue; }
        const err = canHost(d, 'native', parent); if (err) { out.push(`E: ${err}`); continue; }
        addWorkload(d, { kind: 'native', app: key, parent, name: key });
        out.push(`Setting up ${p} ...\nCreated symlink /etc/systemd/system/multi-user.target.wants/${p}.service.\n${WHY}${APPS[key].label} now listens on ${appPorts({ app: key }).map((x) => x[0]).join(', ')}`);
      }
      this.changed(); return `Reading package lists... Done\n${out.join('\n')}`;
    }
    if (sub === 'remove' || sub === 'purge') {
      const out = [];
      for (const p of pkgs) {
        if (p.startsWith('docker')) { const pk = envPkgs(d, parent); const i = pk.indexOf('docker'); if (i >= 0) pk.splice(i, 1); out.push(`Removing docker.io ...`); continue; }
        const w = apps(d).find((x) => (x.parent || null) === parent && x.kind === 'native' && (APPS[x.app]?.apt === p || x.app === p));
        if (w) { removeWorkload(d, w.id); out.push(`Removing ${p} ...`); } else out.push(`Package '${p}' is not installed, so not removed`);
      }
      this.changed(); return out.join('\n');
    }
    return `Usage: apt [update|upgrade|install|remove] pkg…`;
  }
  dockerEnv() {
    const h = this.host, d = h.dev, parent = h.wl?.id || null, osKey = envOs(d, parent), os = OSES[osKey];
    if (!os?.roles.includes('docker')) return { err: osKey === 'proxmox' ? 'docker: command not found\n↳ Proxmox does not run Docker on the host: create an LXC (pct create) or VM (qm create) and install Docker inside it' : `docker: command not found` };
    if (os.dockerPkg && !envPkgs(d, parent).includes('docker')) return { err: 'docker: command not found\n↳ install it first: sudo apt install docker.io' };
    return { d, parent };
  }
  docker(argv) {
    const E = this.dockerEnv(); if (E.err) return E.err;
    const { d, parent } = E;
    const mine = () => apps(d).filter((w) => w.kind === 'docker' && (w.parent || null) === parent);
    const find = (n) => mine().find((w) => w.name === n || w.id === n);
    const sub = argv[1];
    if (sub === 'ps') {
      const all = argv.includes('-a');
      const rows = mine().filter((w) => all || w.running !== false);
      return `CONTAINER ID   IMAGE                              STATUS          PORTS                       NAMES\n` + rows.map((w) => `${pad(w.id.slice(-12).padStart(12, '0'), 15)}${pad(APPS[w.app]?.image || w.app, 35)}${pad(w.running === false ? 'Exited (0) 2m' : 'Up 3 days', 16)}${pad(w.running === false ? '' : appPorts(w).map(([p, pr]) => `0.0.0.0:${p}->${pr === 'udp' ? p + '/udp' : p}`).join(', '), 28)}${w.name}`).join('\n');
    }
    if (sub === 'images') return 'REPOSITORY                         TAG       SIZE\n' + [...new Set(mine().map((w) => APPS[w.app]?.image))].map((i) => `${pad(i, 35)}latest    ${200 + (i.length * 37) % 600}MB`).join('\n');
    if (sub === 'pull' || sub === 'run') {
      const a = argv.slice(2); let name = null, port = null; const env = [], maps = [];
      for (let i = 0; i < a.length; i++) {
        if (a[i] === '--name') name = a[++i];
        else if (a[i] === '-p' || a[i] === '--publish') { const pp = String(a[++i] || '').replace(/\/(tcp|udp)$/, '').split(':'); maps.push([+pp[pp.length - 2] || +pp[pp.length - 1], +pp[pp.length - 1]]); }
        else if (a[i] === '-e' || a[i] === '-v' || a[i] === '--restart' || a[i] === '--network') { env.push(a[++i]); }
      }
      const image = a.filter((x, i) => !x.startsWith('-') && !['--name', '-p', '--publish', '-e', '-v', '--restart', '--network'].includes(a[i - 1])).pop();
      if (!image) return `"docker ${sub}" requires at least 1 argument.`;
      const key = appByImage(image);
      const reg = resolve(this.net, this.host, 'registry-1.docker.io', this.H);
      const R = reg.ok ? reach(this.net, this.host, reg.ip, { port: 443 }, this.H) : null;
      if (!reg.ok || !R.ok) return `Unable to find image '${image}:latest' locally\ndocker: Error response from daemon: Get "https://registry-1.docker.io/v2/": dial tcp: lookup registry-1.docker.io: ${reg.ok ? 'i/o timeout' : 'no such host'}\n${WHY}${reg.ok ? R.why : reg.why}`;
      if (!key) return `Unable to find image '${image}:latest' locally\ndocker: Error response from daemon: pull access denied for ${image}, repository does not exist\n${WHY}the simulator knows: ${Object.values(APPS).map((x) => x.image).slice(0, 8).join(', ')}… (see "Add app" in the panel)`;
      if (sub === 'pull') return `latest: Pulling from ${APPS[key].image}\nStatus: Downloaded newer image for ${APPS[key].image}:latest`;
      // -p host:container — only a moved web / admin port is kept (w.port); the others stay as published by the image
      { const web = APPS[key].ports[webIdx(APPS[key])]?.[0], m = maps.find(([, c]) => c === web) || (maps.length === 1 && APPS[key].ports.length === 1 ? maps[0] : null); if (m && m[0] !== web) port = m[0]; }
      name = name || key;
      if (find(name)) return `docker: Error response from daemon: Conflict. The container name "/${name}" is already in use.`;
      const want = appPorts({ app: key, port }).map(([p, pr]) => `${p}/${pr}`);
      const taken = new Map();
      for (const w of apps(d)) if ((w.parent || null) === parent && w.running !== false && w.kind !== 'vm' && w.kind !== 'lxc') for (const [p, pr] of appPorts(w)) taken.set(`${p}/${pr}`, w.name);
      for (const [p] of OSES[envOs(d, parent)].services) taken.set(`${p}/tcp`, 'the host');
      const clash = want.find((k) => taken.has(k));
      if (clash) return `docker: Error response from daemon: driver failed programming external connectivity: Bind for 0.0.0.0:${clash.split('/')[0]} failed: port is already allocated\n${WHY}${taken.get(clash)} already uses ${clash} — publish on another port, e.g. -p ${+clash.split('/')[0] + 8000}:${APPS[key].ports[0][0]}`;
      const w = addWorkload(d, { kind: 'docker', app: key, parent, name, port: port || undefined });
      this.changed();
      return `Unable to find image '${APPS[key].image}:latest' locally\nlatest: Pulling from ${APPS[key].image}\nStatus: Downloaded newer image\n${w.id.padStart(12, '0')}${'0123456789abcdef'.repeat(3).slice(0, 40)}\n${WHY}${APPS[key].label} is up on ${appPorts(w).map(([p]) => p).join(', ')} — try: curl http://${this.host.ip || 'localhost'}:${appPorts(w)[webIdx(APPS[key])]?.[0] ?? ''}`;
    }
    if (['stop', 'start', 'restart', 'rm', 'kill'].includes(sub)) {
      const out = [];
      for (const n of argv.slice(2).filter((x) => !x.startsWith('-'))) {
        const w = find(n); if (!w) { out.push(`Error response from daemon: No such container: ${n}`); continue; }
        if (sub === 'rm') { if (w.running !== false && !argv.includes('-f')) { out.push(`Error response from daemon: cannot remove container "/${n}": container is running: stop the container before removing or force remove`); continue; } removeWorkload(d, w.id); }
        else w.running = sub !== 'stop' && sub !== 'kill';
        out.push(n);
      }
      this.changed(); return out.join('\n');
    }
    if (sub === 'logs') { const w = find(argv[2]); return w ? `[${APPS[w.app]?.label}] started, listening on ${appPorts(w).map(([p]) => p).join(', ')}` : `Error: No such container: ${argv[2]}`; }
    return 'Usage:  docker [ps|run|pull|stop|start|restart|rm|logs|images]';
  }
  systemctl(argv) {
    const h = this.host, d = h.dev, parent = h.wl?.id || null;
    const [, sub, name] = argv;
    if (!name) return sub === 'list-units' ? apps(d).filter((w) => (w.parent || null) === parent && w.kind === 'native').map((w) => `${APPS[w.app].apt}.service  loaded ${w.running === false ? 'inactive dead' : 'active running'}`).join('\n') : 'usage: systemctl status|start|stop|restart NAME';
    const n = name.replace(/\.service$/, '');
    if (n === 'docker') { const ok = envPkgs(d, parent).includes('docker'); return ok ? '● docker.service - Docker Application Container Engine\n     Active: active (running)' : 'Unit docker.service could not be found.'; }
    if (n === 'ssh' || n === 'sshd') return '● ssh.service - OpenBSD Secure Shell server\n     Active: active (running)';
    const w = apps(d).find((x) => (x.parent || null) === parent && x.kind === 'native' && (APPS[x.app]?.apt === n || x.app === n || (n === 'smbd' && x.app === 'samba') || (n.startsWith('wg-quick') && x.app === 'wireguard')));
    if (!w) return `Unit ${n}.service could not be found.`;
    if (sub === 'start' || sub === 'restart' || sub === 'enable') { w.running = true; this.changed(); return ''; }
    if (sub === 'stop' || sub === 'disable') { w.running = false; this.changed(); return ''; }
    return `● ${n}.service - ${APPS[w.app].label}\n     Loaded: loaded (/lib/systemd/system/${n}.service; enabled)\n     Active: ${w.running === false ? 'inactive (dead)' : 'active (running) since Mon 09:12:01; 3 days ago'}\n     Listen: ${appPorts(w).map(([p, pr]) => `${p}/${pr}`).join(', ')}`;
  }
  qm(argv) {
    const h = this.host, d = h.dev;
    if (h.osKey !== 'proxmox' || h.wl) return 'qm: command not found';
    const sub = argv[1];
    const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
    const vms = () => apps(d).filter((w) => w.kind === 'vm');
    if (sub === 'list') return `      VMID NAME                 STATUS     MEM(MB)    BOOTDISK(GB) PID\n` + vms().map((w) => `${String(w.vmid).padStart(10)} ${pad(w.name, 20)} ${pad(w.running === false ? 'stopped' : 'running', 10)} ${pad(w.ram * 1024, 10)} ${pad(w.disk + '.00', 12)} ${w.running === false ? 0 : 4000 + w.vmid}`).join('\n');
    const id = +argv[2];
    if (sub === 'create') {
      if (!id) return 'qm create <vmid> [--name N] [--memory MB] [--cores N] [--ostype l26|win11] [--scsi0 local-lvm:32]';
      if (apps(d).some((w) => w.vmid === id)) return `unable to create VM ${id} - VM ${id} already exists on node '${h.host}'`;
      const ostype = opt('--ostype') || 'l26', osName = opt('--os');
      const os = osName && OSES[osName] ? osName : ostype.startsWith('win') ? 'win11' : 'ubuntu';
      const disk = +(String(opt('--scsi0') || '').split(':')[1] || 32);
      const w = addWorkload(d, { kind: 'vm', vmid: id, name: opt('--name') || `vm${id}`, ram: Math.max(0.5, (+opt('--memory') || 2048) / 1024), cpu: +opt('--cores') || 2, disk, os, running: false });
      this.changed(); return `${WHY}VM ${id} (${w.name}) created with ${OSES[os].label}, ${w.cpu} cores, ${fmtGB(w.ram)}, ${disk} GB disk — start it with: qm start ${id}`;
    }
    const w = vms().find((x) => x.vmid === id); if (sub && !w) return `Configuration file 'nodes/${h.host}/qemu-server/${id}.conf' does not exist`;
    if (sub === 'start') { const r = resources(d); if (r.alloc + +w.ram > r.ram) return `kvm: cannot allocate memory — VM ${id} needs ${fmtGB(+w.ram)}, ${fmtGB(Math.max(0, r.ram - r.alloc))} free on ${h.name}`; w.running = true; this.changed(); return ''; }
    if (sub === 'stop' || sub === 'shutdown') { w.running = false; this.changed(); return ''; }
    if (sub === 'destroy') { if (w.running !== false) return `VM ${id} is running - destroy failed`; removeWorkload(d, w.id); this.changed(); return `destroyed VM ${id}`; }
    if (sub === 'config') return `cores: ${w.cpu}\nmemory: ${w.ram * 1024}\nname: ${w.name}\nnet0: virtio,bridge=vmbr0${w.vlan ? `,tag=${w.vlan}` : ''}\nostype: ${OSES[w.os]?.fam === 'windows' ? 'win11' : 'l26'}\nscsi0: local-lvm:vm-${id}-disk-0,size=${w.disk}G${w.ip ? `\nipconfig0: ip=${w.ip}/${w.prefix || d.prefix || 24},gw=${w.gw || d.gw}` : ''}`;
    if (sub === 'set') { const ip = opt('--ipconfig0'); if (ip) { const m = ip.match(/ip=([\d.]+)(?:\/(\d+))?/); if (m) { w.ip = m[1]; if (m[2]) w.prefix = +m[2]; } } if (opt('--memory')) w.ram = +opt('--memory') / 1024; if (opt('--cores')) w.cpu = +opt('--cores'); this.changed(); return ''; }
    if (sub === 'terminal' || sub === 'enter') { this.stack.push({ key: w.id }); return this.banner(); }
    return 'qm [list|create|start|stop|shutdown|destroy|config|set|terminal] <vmid>';
  }
  pct(argv) {
    const h = this.host, d = h.dev;
    if (h.osKey !== 'proxmox' || h.wl) return 'pct: command not found';
    const sub = argv[1], opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
    const cts = () => apps(d).filter((w) => w.kind === 'lxc');
    if (sub === 'list') return `VMID       Status     Lock         Name\n` + cts().map((w) => `${pad(w.vmid, 11)}${pad(w.running === false ? 'stopped' : 'running', 23)}${w.name}`).join('\n');
    const id = +argv[2];
    if (sub === 'create') {
      if (!id) return 'pct create <vmid> local:vztmpl/debian-12-standard_12.7-1_amd64.tar.zst --hostname N --memory MB --cores N';
      if (apps(d).some((w) => w.vmid === id)) return `CT ${id} already exists`;
      const tmpl = argv[3] || ''; const os = /ubuntu/.test(tmpl) ? 'ubuntu' : 'debian';
      const w = addWorkload(d, { kind: 'lxc', vmid: id, name: opt('--hostname') || `ct${id}`, ram: Math.max(0.25, (+opt('--memory') || 512) / 1024), cpu: +opt('--cores') || 1, disk: +(String(opt('--rootfs') || '').split(':')[1] || 8), os, running: false });
      this.changed(); return `${WHY}container ${id} (${w.name}, ${OSES[os].label}) created — pct start ${id}, then pct enter ${id}`;
    }
    const w = cts().find((x) => x.vmid === id); if (sub && !w) return `Configuration file 'nodes/${h.host}/lxc/${id}.conf' does not exist`;
    if (sub === 'start') { w.running = true; this.changed(); return ''; }
    if (sub === 'stop' || sub === 'shutdown') { w.running = false; this.changed(); return ''; }
    if (sub === 'destroy') { if (w.running !== false) return `CT ${id} is running`; removeWorkload(d, w.id); this.changed(); return ''; }
    if (sub === 'enter') { if (w.running === false) return `CT ${id} not running`; this.stack.push({ key: w.id, user: 'root' }); return this.banner(); }
    if (sub === 'set') { const n = opt('--net0'); const m = n && n.match(/ip=([\d.]+)(?:\/(\d+))?/); if (m) { w.ip = m[1]; if (m[2]) w.prefix = +m[2]; } this.changed(); return ''; }
    return 'pct [list|create|start|stop|destroy|enter|set] <vmid>';
  }
  zpool(argv) {
    const h = this.host, d = h.dev, os = OSES[h.osKey];
    if (h.wl || !os?.roles.includes('zfs')) return 'zpool: command not found';
    const st = storage(d);
    if (!st.data.length) return 'no pools available';
    const r = resources(d);
    if (argv[1] === 'list') return `NAME   SIZE  ALLOC   FREE  HEALTH\ntank   ${pad(fmtTB(st.usable), 6)}${pad(fmtTB(r.disk), 7)}${pad(fmtTB(Math.max(0, st.usable - r.disk)), 7)}${st.err ? 'FAULTED' : 'ONLINE'}`;
    const vdev = st.layout === 'single' ? '' : `    ${st.layout}-0                 ONLINE       0     0     0\n`;
    let s = 0;
    return `  pool: tank\n state: ${st.err ? 'FAULTED' : 'ONLINE'}\nconfig:\n\n    NAME                     STATE     READ WRITE CKSUM\n    tank                     ONLINE       0     0     0\n${vdev}${st.data.map(() => `      sd${'bcdefghijklmnop'[s++]}                    ONLINE       0     0     0`).join('\n')}\n\nerrors: No known data errors${st.redundancy ? '' : `\n${WHY}no redundancy: one failed disk loses the pool`}`;
  }
  ha(argv) {
    const h = this.host, d = h.dev;
    if (h.osKey !== 'haos') return 'ha: command not found';
    if (argv[1] === 'core') return 'version: 2025.1.0\nport: 8123\nstate: running';
    if (argv[1] === 'addons') return children(d, h.wl?.id || null).filter((w) => w.kind === 'addon').map((w) => `- name: ${APPS[w.app]?.label}\n  state: ${w.running === false ? 'stopped' : 'started'}`).join('\n') || 'addons: []';
    if (argv[1] === 'host' && argv[2] === 'reboot') return 'Command completed successfully.';
    return 'Usage: ha [core info|addons|host reboot]';
  }
}

// 255.255.255.0 → 24 (null if not a contiguous mask)
function maskPrefix(m) { const n = ipToIntL(m); if (n == null) return null; const inv = (~n) >>> 0; return (inv & (inv + 1)) === 0 ? 32 - Math.log2(inv + 1) : null; }
const ipToIntL = (s) => { const p = String(s || '').split('.'); if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || +x > 255)) return null; return ((+p[0] << 24) >>> 0) + (+p[1] << 16) + (+p[2] << 8) + +p[3]; };
const maskStr = (p) => { const m = p <= 0 ? 0 : (0xffffffff << (32 - p)) >>> 0; return [m >>> 24, (m >> 16) & 255, (m >> 8) & 255, m & 255].join('.'); };
function netOf(ip, p) { const a = ip.split('.').map(Number), m = maskStr(p).split('.').map(Number); return a.map((x, i) => x & m[i]).join('.'); }
function bcastOf(ip, p) { const a = ip.split('.').map(Number), m = maskStr(p).split('.').map(Number); return a.map((x, i) => (x & m[i]) | (255 - m[i])).join('.'); }
function macOf(key) { let h = 0; for (const c of String(key)) h = (h * 31 + c.charCodeAt(0)) >>> 0; const b = [0xbc, 0x24, 0x11, (h >> 16) & 255, (h >> 8) & 255, h & 255]; return b.map((x) => x.toString(16).padStart(2, '0')).join(':'); }
export { validIp, nextVmid };
