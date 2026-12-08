// Installer apps on a computer: Net Scan (an IP scanner), PacketScope (a packet capture) and
// Device Finder (finds cameras at layer 2, activates them and sets their address). They run on the
// chosen computer, so what they find depends on where it is plugged in. All simulated.
import { el } from './forms.js';
import { hosts, labAutoAddress } from './labnet.js';
import { scan, subnetOf, capture, matchFilter, discover, activate, setCamNet, checkPassword, passwordProblem, parseCidr } from './labscan.js';
import { webPorts, urlFor } from './labweb.js';
import { sameNet } from './netmodel.js';

const btn = (text, onClick, cls = '', title = '') => { const b = el('button', { class: cls, text, title }); b.addEventListener('click', (e) => { e.stopPropagation(); onClick(e); }); return b; };
const stop = (x) => { x.addEventListener('keydown', (e) => e.stopPropagation()); return x; };
const input = (value, ph, type = 'text') => stop(el('input', { type, value: value ?? '', placeholder: ph || '' }));
export const TOOLS = { scan: ['🔍', 'Net Scan'], cap: ['🦈', 'PacketScope'], find: ['📷', 'Device Finder'] };

// what each packet means, for the detail pane
const EXPLAIN = {
  ARP: (p) => /Gratuitous/.test(p.info) ? 'A device announcing its own IP address (gratuitous ARP). New cameras do this when they power up — so you learn their address even when it is in another subnet.' : 'A device asking "who has this IP?" so it can find the MAC address to send to. Only devices on the same subnet are asked this way; everything else goes to the gateway.',
  'WS-Discovery': (p) => `An ONVIF camera announcing itself on the multicast address 239.255.255.250 (UDP 3702). Camera finders and NVRs listen for this.${/inactive/.test(p.info) ? ' "inactive" means nobody has set its admin password yet — activate it first.' : ''}`,
  DHCP: () => 'A device asking for an address (Discover → Offer → Request → ACK). If you only ever see Discovers, no DHCP server is answering it — check the cable, VLAN or router.',
  MDNS: () => 'Multicast DNS (224.0.0.251:5353): TVs, speakers, printers and hubs advertising what they can do (casting, AirPlay, printing). This is how phones find them with no setup.',
  SSDP: () => 'SSDP / UPnP (239.255.255.250:1900): media devices and consoles finding each other on the LAN.',
  LLDP: () => 'A managed switch saying who it is and which of its ports you are plugged into — handy for tracing an unlabelled cable.',
  IGMPv2: () => 'The router asking which devices want multicast traffic (IPTV, camera streams).',
  DNS: () => 'This computer looking up a name. Its DNS server is the router unless set otherwise.',
};
const ts = (t) => (t).toFixed(6);

export function installTools(E) {
  const P = E.prototype;
  P.openTool = function (key, which = 'scan') {
    if (!this._tool) {
      const head = el('div', { class: 'lab-tool-h' }), body = el('div', { class: 'lab-tool-b' });
      const box = el('div', { class: 'lab-tool' }, head, body);
      this.canvasWrap.append(box);
      head.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button,select,input') || this._desk?.id) return;
        const r = box.getBoundingClientRect(), p0 = this.canvasWrap.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        const mv = (m) => { box.style.left = `${Math.max(0, m.clientX - p0.left - dx)}px`; box.style.top = `${Math.max(0, m.clientY - p0.top - dy)}px`; box.style.right = 'auto'; box.style.bottom = 'auto'; };
        const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
      });
      this._tool = { box, head, body, scan: {}, cap: { pk: [], t: 0, filter: '' }, find: {} };
    }
    const T = this._tool;
    if (T.key !== key) { T.scan = {}; T.cap = { pk: [], t: 0, filter: '' }; T.find = {}; }
    T.key = key; T.which = which; T.box.hidden = false;
    if (this._desk?.id) { this._desk.front = 'tool'; this._desk.rect = null; this.deskTick(); }
    if (which === 'find') { const S = this.toolHost(); if (S?.up) this.labEvent?.({ type: 'find', from: S.key, found: discover(this.net, S).map((c) => c.key) }); }
    this.toolRender();
  };
  P.closeTool = function () { const T = this._tool; if (!T) return; T.box.hidden = true; clearInterval(T.cap.timer); T.cap.timer = null; };
  P.toolHost = function () { const T = this._tool; return T ? hosts(this.net).find((h) => h.key === T.key) : null; };
  // the model changed from a tool: save, redraw, keep the tool
  P.toolDo = function (fn) { try { fn(); } catch (e) { this.app.toast(e.message, 'error'); return false; } this.commit(); this._simCache = null; this.render(); this.renderProps(); this.labTick?.(); this.toolRender(); return true; };
  P.toolRender = function () {
    const T = this._tool; if (!T || T.box.hidden) return;
    const S = this.toolHost();
    T.head.replaceChildren(...Object.entries(TOOLS).map(([k, [g, l]]) => btn(`${g} ${l}`, () => { T.which = k; if (k === 'find') { const S2 = this.toolHost(); if (S2?.up) this.labEvent?.({ type: 'find', from: S2.key, found: discover(this.net, S2).map((c) => c.key) }); } this.toolRender(); }, 'lab-tool-tab' + (T.which === k ? ' on' : ''))),
      el('span', { class: 'lab-tool-who', text: S ? `on ${S.name}${S.ip ? ` · ${S.ip}/${S.prefix}` : ' · no IP'}` : '' }),
      btn('✕', () => this.closeTool(), 'lab-x', 'Close'));
    T.body.replaceChildren();
    if (!S) { T.body.append(el('p', { class: 'lab-tool-note', text: 'That computer is gone.' })); return; }
    if (!S.up) { T.body.append(el('p', { class: 'lab-tool-note', text: `${S.name} is off.` })); return; }
    T.body.append(this['tool_' + T.which](S, T));
  };

  // ---------------------------------------------------------------- Net Scan
  P.tool_scan = function (S, T) {
    const st = T.scan; st.range ??= subnetOf(S);
    const range = input(st.range, '192.168.1.0/24'); range.addEventListener('input', () => { st.range = range.value; });
    const go = () => {
      if (!parseCidr(st.range)) { this.app.toast('Type a range like 192.168.1.0/24', 'error'); return; }
      st.busy = true; st.res = null; this.toolRender();
      clearTimeout(st.timer); st.timer = setTimeout(() => { st.busy = false; const S2 = this.toolHost(); st.res = scan(this.net, S2, st.range); this.labEvent?.({ type: 'scan', from: S2?.key, cidr: st.range, found: st.res.ok ? st.res.rows.map((x) => x.key) : [] }); this.toolRender(); }, 700);
    };
    range.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    const box = el('div', { class: 'lab-tool-col' }, el('div', { class: 'lab-tool-bar' }, el('span', { text: 'IP range' }), range, btn(st.busy ? 'Scanning…' : '▶ Start', go, 'primary'), btn('This subnet', () => { st.range = subnetOf(S); this.toolRender(); }, '', 'The subnet this computer is on')));
    const r = st.res;
    if (st.busy) box.append(el('p', { class: 'lab-tool-note', text: `Pinging ${2 ** (32 - (parseCidr(st.range)?.pre ?? 24))} addresses and checking common ports…` }));
    else if (!r) box.append(el('p', { class: 'lab-tool-note', text: 'Pings every address in the range and checks which ports answer. Name, MAC and maker show for devices on your own segment (from ARP). It only finds devices it can reach over IP — a new camera on another subnet stays invisible: use Device Finder for that.' }));
    else if (!r.ok) box.append(el('p', { class: 'lab-tool-note bad', text: r.why }));
    else {
      const t = el('table', { class: 'lab-tool-t' }, el('tr', {}, ...['IP', 'Name', 'MAC address', 'Maker', 'Ping', 'Open ports', ''].map((h) => el('th', { text: h }))));
      for (const x of r.rows) {
        const H = hosts(this.net), h = H.find((y) => y.key === x.key), web = h ? webPorts(h).filter((s) => x.ports.includes(s.port)) : [];
        t.append(el('tr', { class: x.conflict ? 'bad' : '' }, el('td', { text: x.ip + (x.self ? ' (you)' : '') }), el('td', { text: x.name || '—' }), el('td', { class: 'mono', text: x.mac || '—' }), el('td', { text: x.vendor || '—' }),
          el('td', { text: x.self ? '—' : `${Math.max(1, Math.round(x.ms))} ms` }), el('td', { text: x.ports.join(', ') || '—' }),
          el('td', {}, x.self ? '' : web.length ? btn('Open', () => this.openBrowser(S.key, urlFor(h, web[0])), 'mini', `Open ${urlFor(h, web[0])} in this computer's browser`) : '')));
        if (x.conflict) t.append(el('tr', { class: 'bad' }, el('td', { colspan: 7, text: `⚠ More than one device answers on ${x.ip} — an IP address conflict.` })));
      }
      box.append(el('p', { class: 'lab-tool-note', text: `${r.rows.length} alive of ${r.count} addresses in ${r.cidr}.${!r.rows.length || (S.ip && !parseCidr(r.cidr).has(S.ip)) ? ` ${r.cidr} is not this computer's subnet (${subnetOf(S)}) — without a router between them nothing there can answer.` : ''}` }), t);
    }
    return box;
  };

  // ---------------------------------------------------------------- PacketScope
  P.tool_cap = function (S, T) {
    const st = T.cap;
    const tick = () => {
      const T2 = this._tool; if (!T2 || T2.box.hidden || T2.cap !== st) { clearInterval(st.timer); st.timer = null; return; }
      const H = this.toolHost(); if (!H) return;
      const add = capture(this.net, H, st.t, st.t + 1); st.t += 1;
      for (const p of add) { p.no = st.pk.length + 1; st.pk.push(p); }
      if (st.pk.length > 2000) st.pk.splice(0, st.pk.length - 2000);
      if (T2.which === 'cap') this.capRows();
    };
    const toggle = () => { if (st.timer) { clearInterval(st.timer); st.timer = null; } else { st.timer = setInterval(tick, 1000); for (let i = 0; i < 3; i++) tick(); this.labEvent?.({ type: 'capture', from: S.key, found: [...new Set(st.pk.map((p) => p.from))] }); } this.toolRender(); };
    const f = input(st.filter, 'Display filter: arp · dhcp · onvif · mdns · ip.addr == 192.168.1.64');
    f.addEventListener('input', () => { st.filter = f.value; this.capRows(); });
    const list = el('div', { class: 'lab-tool-scroll' }), detail = el('div', { class: 'lab-tool-detail' });
    st.list = list; st.detail = detail;
    const box = el('div', { class: 'lab-tool-col' },
      el('div', { class: 'lab-tool-bar' }, btn(st.timer ? '■ Stop' : '▶ Capture', toggle, st.timer ? 'danger' : 'primary'), btn('Clear', () => { st.pk = []; st.sel = null; this.capRows(); }), f),
      list, detail);
    queueMicrotask(() => this.capRows());
    return box;
  };
  P.capRows = function () {
    const st = this._tool?.cap; if (!st?.list) return;
    const rows = st.pk.filter((p) => matchFilter(p, st.filter));
    const t = el('table', { class: 'lab-tool-t pk' }, el('tr', {}, ...['No.', 'Time', 'Source', 'Destination', 'Protocol', 'Info'].map((h) => el('th', { text: h }))));
    for (const p of rows.slice(-300)) {
      const tr = el('tr', { class: `p-${p.proto.toLowerCase().replace(/[^a-z]/g, '')}${st.sel === p ? ' sel' : ''}` }, el('td', { text: String(p.no) }), el('td', { text: ts(p.t) }), el('td', { text: p.src }), el('td', { text: p.dst }), el('td', { text: p.proto }), el('td', { text: p.info }));
      tr.addEventListener('click', () => { st.sel = p; this.capRows(); });
      t.append(tr);
    }
    const atEnd = st.list.scrollHeight - st.list.scrollTop - st.list.clientHeight < 30;
    st.list.replaceChildren(t);
    if (atEnd || !st.sel) st.list.scrollTop = st.list.scrollHeight;
    const p = st.sel;
    st.detail.replaceChildren(...(p ? [el('b', { text: `Packet ${p.no}: ${p.proto} ${p.src} → ${p.dst}` }), el('div', { class: 'mono', text: `Ethernet II, Src: ${p.mac}` }), el('p', { text: (EXPLAIN[p.proto] || (() => ''))(p) })]
      : [el('p', { text: st.pk.length ? 'Click a packet to see what it means.' : 'Press Capture to listen on this computer\'s network card. A switch only passes you broadcasts, multicasts and your own traffic — exactly where new devices announce themselves. Plug in a camera and watch for its ARP and ONVIF Hello.' })]));
  };

  // ---------------------------------------------------------------- Device Finder
  P.tool_find = function (S, T) {
    const st = T.find, list = discover(this.net, S);
    const box = el('div', { class: 'lab-tool-col' }, el('div', { class: 'lab-tool-bar' }, btn('⟳ Refresh', () => { this.labEvent?.({ type: 'find', from: S.key, found: discover(this.net, S).map((c) => c.key) }); this.toolRender(); }, 'primary'), el('span', { class: 'lab-tool-note', text: `${list.length} camera${list.length === 1 ? '' : 's'} / NVR${list.length === 1 ? '' : 's'} found on this segment (layer-2 multicast — works across subnets)` })));
    const t = el('table', { class: 'lab-tool-t' }, el('tr', {}, ...['Status', 'Model', 'IPv4 address', 'Mask', 'Gateway', 'Port', 'MAC address', 'Firmware'].map((h) => el('th', { text: h }))));
    for (const c of list) {
      const tr = el('tr', { class: (st.sel === c.key ? 'sel' : '') + (c.activated ? '' : ' warn') }, el('td', { text: c.activated ? 'Active' : 'Inactive' }), el('td', { text: c.model }), el('td', { text: c.ip + (c.sameNet ? '' : ' ⚠') }), el('td', { text: `/${c.prefix}` }), el('td', { text: c.gw || '0.0.0.0' }), el('td', { text: '8000' }), el('td', { class: 'mono', text: c.mac }), el('td', { text: c.fw }));
      tr.addEventListener('click', () => { st.sel = c.key; st.msg = null; this.toolRender(); });
      t.append(tr);
    }
    box.append(list.length ? t : el('p', { class: 'lab-tool-note', text: 'No cameras answered. Check the camera is powered (PoE port or adapter), cabled to the same switch as this computer, and on the same VLAN.' }));
    const c = list.find((x) => x.key === st.sel);
    if (c) {
      const pane = el('div', { class: 'lab-tool-form' }, el('b', { text: `${c.name} — ${c.model}` }));
      if (!c.activated) {
        const a = input('', 'New password', 'password'), b = input('', 'Confirm password', 'password'), note = el('p', { class: 'lab-tool-note', text: 'This camera is not activated. Set a strong admin password (8+ characters, letters and numbers) — note it down for the customer.' });
        a.addEventListener('input', () => { const p = passwordProblem(a.value); note.textContent = a.value ? (p ? `Weak — ${p}` : 'Strong ✓') : note.textContent; note.className = 'lab-tool-note ' + (a.value ? (p ? 'bad' : 'good') : ''); });
        pane.append(el('label', {}, el('span', { text: 'Admin password' }), a), el('label', {}, el('span', { text: 'Confirm' }), b), note, btn('Activate', () => this.toolDo(() => { if (a.value !== b.value) throw new Error('The passwords do not match'); activate(c.dev, a.value); this.labEvent?.({ type: 'activate', from: S.key, to: c.key }); this.app.toast(`${c.name} activated`); }), 'primary'));
      } else {
        const f = st.form?.key === c.key ? st.form : (st.form = { key: c.key, dhcp: c.dhcp, ip: c.ip, prefix: c.prefix, gw: c.gw || (S.gw ?? ''), pw: '' });
        const ip = input(f.ip, '192.168.1.64'), pre = input(f.prefix, '24'), gw = input(f.gw, S.gw || '192.168.1.1'), pw = input('', 'Admin password', 'password'), dh = stop(el('input', { type: 'checkbox', checked: f.dhcp || null }));
        ip.addEventListener('input', () => { f.ip = ip.value; const pr = +f.prefix || 24; if (S.gw && sameNet(f.ip, S.ip, pr) && !sameNet(f.ip, f.gw, pr)) { f.gw = S.gw; gw.value = S.gw; } }); pre.addEventListener('input', () => { f.prefix = pre.value; }); gw.addEventListener('input', () => { f.gw = gw.value; }); pw.addEventListener('input', () => { f.pw = pw.value; }); dh.addEventListener('change', () => { f.dhcp = dh.checked; });
        const free = () => { const used = new Set(hosts(this.net).map((h) => h.ip)), C = parseCidr(subnetOf(S)); for (let i = 64; i < 250; i++) { const a = [C.base >>> 24, (C.base >> 16) & 255, (C.base >> 8) & 255, (C.base & 255) + i].join('.'); if (!used.has(a)) return a; } return ''; };
        pane.append(el('p', { class: 'lab-tool-note' + (c.sameNet ? '' : ' bad'), text: c.sameNet ? `On this computer's subnet — the web page is http://${c.ip}` : `⚠ ${c.ip} is not in this computer's subnet (${subnetOf(S)}), so the browser cannot reach it. Give it a free address in ${subnetOf(S)} with the router as gateway.` }),
          el('label', {}, el('span', { text: 'DHCP' }), dh), el('label', {}, el('span', { text: 'IPv4 address' }), ip, btn('Suggest', () => { f.ip = free(); f.prefix = S.prefix; f.gw = S.gw || ''; this.toolRender(); }, 'mini', 'A free address in this computer\'s subnet')),
          el('label', {}, el('span', { text: 'Prefix' }), pre), el('label', {}, el('span', { text: 'Gateway' }), gw), el('label', {}, el('span', { text: 'Admin password' }), pw),
          el('div', { class: 'lab-tool-bar' }, btn('Modify', () => this.toolDo(() => { if (!checkPassword(c.dev, f.pw)) throw new Error('Wrong admin password'); if (!f.dhcp && f.gw && !sameNet(f.ip, f.gw, +f.prefix || 24)) throw new Error(`Gateway ${f.gw} is not in ${f.ip}/${+f.prefix || 24} — use the router's address on that subnet`); setCamNet(c.dev, f); if (f.dhcp) labAutoAddress(this.net); st.form = null; this.app.toast(`${c.name} is now ${f.dhcp ? 'on DHCP' : `at ${c.dev.ip}`}`); }), 'primary'),
            c.sameNet ? btn('Open in browser', () => this.openBrowser(S.key, `http://${c.ip}`)) : ''));
      }
      box.append(pane);
    }
    return box;
  };
}
