// Homelab UI for the network designer: hardware / OS / VMs & apps / power sections in the properties
// panel, a terminal window onto any device or VM, the rack & power view, a lab summary and an
// example lab. Installed onto the Electronics prototype so electronics.js stays about drawing.
import { el } from './forms.js';
import { spec } from './netmodel.js';
import {
  CPUS, DISKS, CHASSIS, OSES, APPS, UPS_MODELS, RACKS, RAM_SIZES, isComputer, hardware, osOf, isOn, apps, children, wlLabel,
  osCheck, canHost, addWorkload, removeWorkload, resources, storage, power, upsLoad, labTotals, labBom, rackUnits, rackable, autoRack,
  rackIssues, rackSize, webIdx, bayOf, fmtGB, fmtTB, fmtMins, appPorts, envOs,
} from './homelab.js';
import { labAutoAddress, hosts } from './labnet.js';
import { LabShell } from './labcli.js';
import { installAcademy } from './labacademy.js';
import { installDesk } from './labdesk.js';
import { installTools } from './labtools.js';
import { HousePlan } from './labhouse.js';
import { Rack3D } from './rack3d.js';

const gbp = (n) => `£${Math.round(n).toLocaleString('en-GB')}`;
const stop = (inp) => { inp.addEventListener('keydown', (e) => e.stopPropagation()); return inp; };
const sel = (opts, value, onChange) => { const s = el('select', {}); for (const [k, l, dis] of opts) s.append(el('option', { value: k, text: l, selected: String(k) === String(value ?? '') ? true : null, disabled: dis ? true : null })); s.addEventListener('change', () => onChange(s.value)); return stop(s); };
const btn = (text, onClick, cls = '', title = '') => { const b = el('button', { class: cls, text, title }); b.addEventListener('click', (e) => { e.stopPropagation(); onClick(e); }); return b; };
const row = (label, ...kids) => el('div', { class: 'row' }, el('label', { text: label }), ...kids);
function bar(label, used, total, fmt) {
  const f = total > 0 ? used / total : 0;
  const cls = f > 1 ? 'over' : f > 0.85 ? 'high' : '';
  const b = el('div', { class: 'lab-bar ' + cls }, el('div', { class: 'fill', style: `width:${Math.min(100, f * 100).toFixed(1)}%` }));
  return el('div', { class: 'lab-meter' }, el('div', { class: 'lab-meter-h' }, el('span', { text: label }), el('span', { text: `${fmt(used)} / ${fmt(total)}` })), b);
}

export function installLab(E) {
  const P = E.prototype;
  installAcademy(E);
  installDesk(E);
  installTools(E);

  // ------------------------------------------------------------ 3D rack (game view)
  P.toggle3d = function (on = !this.is3d) {
    if (on && this.tab !== 'network') this.setTab('network');
    if (on && this.isHouse) this._house.close();
    if (on) { this._r3 ||= new Rack3D(this); this._r3.open(); this._r3.renderHud(); }
    else this._r3?.close();
    this.app.renderRibbon();
  };
  Object.defineProperty(P, 'is3d', { get() { return !!this._r3?.isOpen; } });
  // ------------------------------------------------------------ house plan
  P.toggleHouse = function (on = !this.isHouse) {
    if (on && this.tab !== 'network') this.setTab('network');
    if (on) { if (this.is3d) this._r3.close(); this._house ||= new HousePlan(this); this._house.open(); }
    else this._house?.close();
    this.app.renderRibbon();
  };
  Object.defineProperty(P, 'isHouse', { get() { return !!this._house?.isOpen; } });
  const onKey0 = P.onKey;
  P.onKey = function (e) { if (this.isHouse && this.active) return this._house.onKey(e); return onKey0.call(this, e); };
  const refresh0 = P.refresh;
  P.refresh = function () {
    refresh0.call(this);
    if (this.is3d && this.active) { if (this.tab !== 'network') this._r3.close(); else { this._r3.rebuild(); this._r3.renderHud(); } }
    if (this.isHouse && this.active) { if (this.tab !== 'network') this._house.close(); else this._house.render(); }
  };
  const show0 = P.show;
  P.show = function (on, tab) { if (!on && this.is3d) this._r3.close(); if (!on && this.isHouse) this._house.close(); show0.call(this, on, tab); };
  const setTab0 = P.setTab;
  P.setTab = function (t) { if (t !== 'network' && this.is3d) this._r3.close(); if (t !== 'network' && this.isHouse) this._house.close(); setTab0.call(this, t); };

  // ------------------------------------------------------------ properties
  P.labProps = function (Pn, d) {
    const done = (re = true) => { this.commit(); this._simCache = null; this.render(); if (re) this.renderProps(); };
    const net = this.net, t = spec(d);
    if (isComputer(d)) {
      const hw = hardware(d), ch = CHASSIS[d.type], cpu = CPUS[hw.cpu];
      Pn.append(el('h4', { text: 'Hardware' }));
      Pn.append(row('CPU', sel(ch.cpus.map((k) => [k, `${CPUS[k].label} — ${CPUS[k].cores}C/${CPUS[k].threads}T`]), hw.cpu, (v) => { hw.cpu = v; done(); })));
      Pn.append(row('RAM', sel(RAM_SIZES.filter((g) => g <= ch.maxRam && (!ch.ramFixed || [2, 4, 8, 16].includes(g))).map((g) => [g, `${g} GB${ch.ramFixed ? '' : ` (~${gbp(g * 2.2)})`}`]), hw.ram, (v) => { hw.ram = +v; done(); })));
      const dl = el('div', { class: 'lab-disks' });
      (hw.disks || []).forEach((x, i) => {
        const isH = !!DISKS[x.type]?.hdd;
        const sizes = isH ? [1000, 2000, 4000, 6000, 8000, 12000, 16000, 20000, 24000] : x.type === 'sd' || x.type === 'usb' ? [16, 32, 64, 128, 256] : [128, 250, 480, 500, 1000, 2000, 4000];
        if (!sizes.includes(x.gb)) sizes.push(x.gb);
        dl.append(el('div', { class: 'lab-disk' },
          sel(Object.keys(DISKS).filter((k) => ch.bays[bayOf(k)]).map((k) => [k, DISKS[k].label]), x.type, (v) => { const was = !!DISKS[x.type]?.hdd; x.type = v; if (was && DISKS[v].hdd) { done(); return; } x.gb = DISKS[v].hdd ? 4000 : v === 'sd' || v === 'usb' ? 32 : 1000; done(); }),
          sel(sizes.sort((a, b) => a - b).map((g) => [g, fmtTB(g)]), x.gb, (v) => { x.gb = +v; done(); }),
          el('span', { class: 'lab-tag', text: i === 0 ? 'boot' : 'data' }),
          btn('✕', () => { hw.disks.splice(i, 1); done(); }, 'lab-x', 'Remove disk')));
      });
      dl.append(btn('+ Disk', () => { const k = ch.bays.hdd && (hw.disks || []).length ? 'hdd' : Object.keys(ch.bays)[0]; (hw.disks ||= []).push({ type: k, gb: k === 'hdd' ? 4000 : k === 'sd' || k === 'usb' ? 32 : 1000 }); done(); }, 'lab-add'));
      Pn.append(row('Disks', dl));
      if (ch.gpu) Pn.append(row('GPU', el('span', { text: `${ch.gpu.label} (${ch.gpu.vram} GB VRAM, ${ch.gpu.idle}–${ch.gpu.max} W)` })));
      const st = storage(d);
      if (st.data.length) {
        const opts = [['single', 'Single / stripe (no redundancy)'], ['mirror', 'Mirror (RAID 1)'], ['raidz1', 'RAID-Z1 (1 parity)'], ['raidz2', 'RAID-Z2 (2 parity)']];
        if (osOf(d) === 'unraid') opts.push(['unraid', 'Unraid array (1 parity)']);
        Pn.append(row('Data pool', sel(opts, st.layout, (v) => { d.pool = v; done(); }), el('span', { class: 'unit', text: `${fmtTB(st.usable)} usable` })));
      }
      Pn.append(el('p', { class: 'note', text: `${cpu.cores} cores / ${cpu.threads} threads @ ${cpu.ghz} GHz${cpu.igpu ? ` · ${cpu.igpu}` : ''}${cpu.ecc ? ' · ECC' : ''} · ${cpu.arch}` }));

      // operating system
      const osKey = osOf(d);
      Pn.append(el('h4', { text: 'Operating system' }));
      const s = sel([['', '— none (bare metal) —'], ...Object.entries(OSES).map(([k, o]) => { const c = osCheck(d, k); return [k, `${c.ok ? '' : '✗ '}${o.label}${o.price ? ` (£${o.price})` : ''}`]; })], osKey, (v) => {
        if (!v) { d.os = null; d.apps = []; d.pkgs = []; done(); return; }
        const c = osCheck(d, v);
        if (!c.ok) { this.app.toast(`${OSES[v].label} cannot be installed: ${c.errs[0]}`, 'error'); this.renderProps(); return; }
        const had = apps(d).length;
        d.os = v; d.apps = (OSES[v].apps || []).map((a) => ({ id: `w${Date.now().toString(36)}${a}`, kind: 'native', app: a, cpu: APPS[a].cpu, ram: APPS[a].ram, disk: APPS[a].disk, name: a, running: true })); d.pkgs = [];
        if (had) this.app.toast(`Installed ${OSES[v].label} — the old system's VMs and apps were wiped`, 'warn');
        done();
      });
      Pn.append(row('Installed', s));
      if (osKey) {
        const c = osCheck(d, osKey);
        Pn.append(el('p', { class: 'note', text: OSES[osKey].note }));
        for (const e of c.errs) Pn.append(el('p', { class: 'note warn', text: '✗ ' + e }));
        for (const w of c.warns) Pn.append(el('p', { class: 'note warn', text: '⚠ ' + w }));
        Pn.append(row('Powered on', (() => { const i = el('input', { type: 'checkbox', checked: isOn(d) ? true : null }); i.addEventListener('change', () => { d.on = i.checked; done(); }); return i; })()));
        this.labWorkloads(Pn, d, done);
      }
    }
    if (d.type === 'ups') {
      const L = upsLoad(net, d), m = L.model;
      Pn.append(el('h4', { text: 'UPS' }));
      Pn.append(row('Model', sel(Object.entries(UPS_MODELS).map(([k, u]) => [k, `${u.label} — ${u.w} W, ${u.wh} Wh (£${u.price})`]), d.model || 'ups1500', (v) => { d.model = v; done(); })));
      Pn.append(bar('Load (typical)', L.w, m.w, (x) => `${Math.round(x)} W`));
      const tb = el('table', { class: 'el-table' });
      const tr = (a, b) => tb.append(el('tr', {}, el('td', { text: a }), el('td', { text: b })));
      tr('Runtime on battery', fmtMins(L.mins)); tr('Peak load', `${Math.round(L.peak)} W of ${m.w} W`);
      for (const f of L.fed) tr(`  ${f.name}`, `${Math.round(power(f).typ)} W`);
      Pn.append(tb);
      if (!L.fed.length) Pn.append(el('p', { class: 'note', text: 'Select a device and set "Powered from" to this UPS.' }));
      const comps = net.devices.filter((x) => isComputer(x) && osOf(x));
      if (comps.length) Pn.append(row('NUT server', sel([['', '— none —'], ...comps.map((x) => [x.id, x.name])], net.devices.find((x) => x.nut === d.id)?.id || '', (v) => { for (const x of net.devices) if (x.nut === d.id) delete x.nut; if (v) net.devices.find((x) => x.id === v).nut = d.id; done(); }), el('span', { class: 'unit', text: 'USB to' })));
    }
    if (t.l3) this.labRouter(Pn, d, done);
    // power
    if (!spec(d).wan && d.type !== 'ups') {
      const p = power(d), upses = net.devices.filter((x) => x.type === 'ups');
      Pn.append(el('h4', { text: 'Power' }));
      const tb = el('table', { class: 'el-table' });
      tb.append(el('tr', {}, el('td', { text: p.poe ? 'Draw (from PoE)' : 'Draw idle / typical / max' }), el('td', { text: `${Math.round(p.idle)} / ${Math.round(p.typ)} / ${Math.round(p.max)} W` })));
      const kwh = net.kwh ?? 0.25;
      tb.append(el('tr', {}, el('td', { text: 'Running cost' }), el('td', { text: `£${(p.typ * 24 * 30.4 / 1000 * kwh).toFixed(2)}/month` })));
      Pn.append(tb);
      if (upses.length && !p.poe) Pn.append(row('Powered from', sel([['', 'Wall socket'], ...upses.map((u) => [u.id, u.name])], d.ups || '', (v) => { if (v) d.ups = v; else delete d.ups; done(); })));
    }
    const term = d.ip || isComputer(d);
    if (term) {
      const acts = el('div', { class: 'el-actions' }, btn('Open terminal', () => this.openTerminal(d.id), 'primary', 'A shell on this machine: ping, ssh, docker, apt, qm…'));
      const client = isComputer(d) && osOf(d) && !OSES[osOf(d)].roles.includes('router');
      if (client) acts.append(btn('Open browser', () => this.openBrowser(d.id), '', 'A web browser on this machine — reach the web UIs of your lab'), btn('Installer tools', () => this.openTool(d.id, 'find'), '', 'Net Scan, PacketScope and Device Finder on this machine — find devices and set up cameras'));
      if (t.l3 && d.ip) acts.append(btn('Admin page', () => this.openBrowser(null, `http://${d.ip}`), '', 'The router\'s web admin, from a client'));
      Pn.append(acts);
    }
  };

  P.labWorkloads = function (Pn, d, done) {
    const r = resources(d);
    Pn.append(el('h4', { text: 'Resources' }));
    Pn.append(bar('CPU (average)', r.cpu, r.threads, (x) => `${x.toFixed(1)} thr`));
    Pn.append(bar('RAM allocated', r.alloc, r.ram, fmtGB));
    Pn.append(bar('Disk', r.disk, r.store.total, fmtTB));
    Pn.append(el('h4', { text: 'VMs, containers & apps' }));
    const list = el('div', { class: 'lab-wl' });
    const line = (w, depth) => {
      const run = w.running !== false;
      const sub = w.kind === 'vm' || w.kind === 'lxc' ? `${OSES[w.os]?.label || w.os} · ${w.cpu} vCPU · ${fmtGB(+w.ram)} · ${w.disk} GB${w.ip ? ` · ${w.ip}` : ''}` : `${APPS[w.app]?.label || w.app} · ${appPorts(w).map(([p, pr]) => `${p}${pr === 'udp' ? '/udp' : ''}`).join(', ') || 'no ports'} · ${fmtGB(+w.ram)}`;
      const it = el('div', { class: 'lab-wl-row' + (depth ? ' child' : '') + (this._labEdit === w.id ? ' on' : '') },
        btn(run ? '●' : '○', () => { w.running = !run; done(); }, 'lab-run' + (run ? ' up' : ''), run ? 'Running — click to stop' : 'Stopped — click to start'),
        el('div', { class: 'lab-wl-t' }, el('b', { text: `${w.vmid ? w.vmid + ' ' : ''}${w.name}` }), el('span', { class: 'lab-tag', text: wlLabel(w) }), el('div', { class: 'lab-wl-s', text: sub })),
        this.wlWebBtn(d, w),
        (w.kind === 'vm' || w.kind === 'lxc') ? btn('>_', () => this.openTerminal(w.id), 'lab-x', 'Open a terminal in it') : null,
        btn('✕', () => { removeWorkload(d, w.id); done(); }, 'lab-x', 'Remove'));
      it.addEventListener('click', () => { this._labEdit = this._labEdit === w.id ? null : w.id; this.renderProps(); });
      list.append(it);
      if (this._labEdit === w.id) list.append(this.labEditWl(d, w, done));
      for (const c of children(d, w.id)) line(c, depth + 1);
    };
    for (const w of children(d, null)) line(w, 0);
    if (!apps(d).length) list.append(el('p', { class: 'note', text: 'Nothing running yet. Add a VM, an LXC container or an app below.' }));
    Pn.append(list);
    // add
    const kinds = [['vm', 'Virtual machine'], ['lxc', 'LXC container'], ['docker', 'Docker app'], ['native', 'Installed service (apt)'], ['addon', 'Home Assistant add-on']].filter(([k]) => !canHost(d, k, null) || (k === 'docker' || k === 'native') && apps(d).some((w) => (w.kind === 'vm' || w.kind === 'lxc') && !canHost(d, k, w.id)));
    if (!kinds.length) return;
    const st = this._labAdd ||= {};
    if (!kinds.some(([k]) => k === st.kind)) st.kind = kinds[0][0];
    const box = el('div', { class: 'lab-addbox' });
    box.append(row('Add', sel(kinds, st.kind, (v) => { st.kind = v; this.renderProps(); })));
    if (st.kind === 'vm' || st.kind === 'lxc') {
      const oses = Object.entries(OSES).filter(([k, o]) => (st.kind === 'lxc' ? o.fam === 'linux' && ['ubuntu', 'debian'].includes(k) : !['proxmox', 'unraid'].includes(k)));
      if (!oses.some(([k]) => k === st.os)) st.os = 'ubuntu';
      box.append(row('OS', sel(oses.map(([k, o]) => [k, o.label]), st.os, (v) => { st.os = v; })));
      box.append(el('p', { class: 'note', text: st.kind === 'vm' ? 'A full virtual machine with its own kernel (KVM). Any OS, fixed RAM.' : 'Lightweight Linux container sharing the host kernel. RAM is a limit, not reserved.' }));
    } else {
      const parents = [[ '', `${d.name} (host)` ], ...apps(d).filter((w) => (w.kind === 'vm' || w.kind === 'lxc')).map((w) => [w.id, `in ${w.name}`])].filter(([p]) => !canHost(d, st.kind, p || null));
      if (!parents.length) { box.append(el('p', { class: 'note warn', text: canHost(d, st.kind, null) })); Pn.append(box); return; }
      if (!parents.some(([p]) => p === (st.parent || ''))) st.parent = parents[0][0];
      box.append(row('App', sel(Object.entries(APPS).filter(([, a]) => st.kind !== 'native' || a.apt).map(([k, a]) => [k, `${a.label} — ${a.note}`]), st.app || 'pihole', (v) => { st.app = v; })));
      if (parents.length > 1 || parents[0][0]) box.append(row('Run on', sel(parents, st.parent || '', (v) => { st.parent = v; })));
    }
    box.append(el('div', { class: 'el-actions' }, btn('Add', () => {
      try {
        const spec0 = st.kind === 'vm' || st.kind === 'lxc' ? { kind: st.kind, os: st.os, name: `${st.os === 'win11' ? 'win' : st.os}-${st.kind}`, ram: st.kind === 'vm' ? Math.max(OSES[st.os].ram, st.os.startsWith('win') ? 8 : 2) : 1, cpu: 2, disk: Math.max(OSES[st.os].disk + 8, st.kind === 'vm' ? 32 : 8) } : { kind: st.kind, app: st.app || 'pihole', parent: st.parent || null };
        if (st.kind === 'addon') spec0.kind = 'addon';
        const w = addWorkload(d, spec0);
        if (w.kind === 'vm' || w.kind === 'lxc') { labAutoAddress(this.net); this._labEdit = w.id; }
        done();
      } catch (e) { this.app.toast(e.message, 'error'); }
    }, 'primary')));
    Pn.append(box);
  };

  // 🌐 on a workload row: open its web page from a client machine
  P.wlWebBtn = function (d, w) {
    const ip = w.kind === 'vm' || w.kind === 'lxc' ? w.ip : (w.parent ? apps(d).find((p) => p.id === w.parent)?.ip : d.ip);
    let port = null;
    if (w.app) { const a = APPS[w.app], k = webIdx(a); if (a?.ports[k] && /web|admin|HTTP|dashboard/.test(a.ports[k][2])) port = appPorts(w)[k][0]; }
    else if (w.kind === 'vm' || w.kind === 'lxc') { const sv = OSES[w.os]?.services.find(([, what]) => /web UI|Home Assistant/.test(what)); if (sv) port = sv[0]; }
    if (!port || !ip) return null;
    const url = `${[443, 8006, 9443, 8443].includes(port) ? 'https' : 'http'}://${ip}${port === 80 || port === 443 ? '' : ':' + port}`;
    return btn('🌐', () => this.openBrowser(null, url), 'lab-x', `Open ${url} in a browser`);
  };

  P.labEditWl = function (d, w, done) {
    const box = el('div', { class: 'lab-edit' });
    const inp = (label, v, set, unit) => { const i = stop(el('input', { type: 'text', value: v ?? '' })); i.addEventListener('change', () => { set(i.value.trim()); done(); }); i.addEventListener('click', (e) => e.stopPropagation()); return el('div', { class: 'row' }, el('label', { text: label }), i, unit ? el('span', { class: 'unit', text: unit }) : null); };
    box.addEventListener('click', (e) => e.stopPropagation());
    box.append(inp('Name', w.name, (v) => { w.name = v || w.name; }));
    if (w.kind === 'vm' || w.kind === 'lxc') {
      box.append(inp('vCPUs', w.cpu, (v) => { w.cpu = Math.max(1, Math.round(+v) || 1); }));
      box.append(inp('RAM', w.ram, (v) => { w.ram = Math.max(0.25, +v || 1); }, 'GB'));
      box.append(inp('Disk', w.disk, (v) => { w.disk = Math.max(2, +v || 8); }, 'GB'));
      box.append(inp('IP address', w.ip, (v) => { w.ip = v || undefined; if (v) w.addr = 'manual'; else delete w.addr; }, `/${w.prefix || d.prefix || 24}${w.addr === 'manual' ? ' · static' : ''}`));
      box.append(inp('Gateway', w.gw ?? '', (v) => { w.gw = v || undefined; if (v) w.addr = 'manual'; }, w.addr === 'manual' ? '' : 'blank = automatic'));
      box.append(inp('DNS server', w.dns ?? '', (v) => { w.dns = v || undefined; }, 'blank = from DHCP'));
      box.append(inp('VLAN tag', w.vlan ?? '', (v) => { w.vlan = v ? Math.max(1, Math.round(+v)) : undefined; }));
    } else {
      const a = APPS[w.app];
      if (a?.ports.length) { const k = webIdx(a), dp = a.ports[k]; box.append(inp('Host port', w.port || dp[0], (v) => { w.port = +v && +v !== dp[0] ? +v : undefined; }, `→ ${dp[0]} (${dp[2]})`)); }
      box.append(inp('RAM', w.ram, (v) => { w.ram = Math.max(0.01, +v || a.ram); }, 'GB'));
      box.append(inp('Disk', w.disk, (v) => { w.disk = Math.max(0, +v || 0); }, 'GB'));
      box.append(el('p', { class: 'note', text: `${a?.note || ''}. Runs on ${OSES[envOs(d, w.parent)]?.label || ''}.` }));
    }
    return box;
  };

  P.labRouter = function (Pn, d, done) {
    Pn.append(el('h4', { text: 'Router services' }));
    const ta = (label, v, ph, set) => { const t = stop(el('textarea', { rows: 3, placeholder: ph })); t.value = v || ''; t.addEventListener('change', () => { set(t.value); done(); }); return el('div', { class: 'lab-ta' }, el('label', { text: label }), t); };
    const dns = stop(el('input', { type: 'text', value: d.dns || '', placeholder: `${d.ip || 'router'} (itself)` }));
    dns.addEventListener('change', () => { d.dns = dns.value.trim() || undefined; done(); });
    Pn.append(row('DNS for DHCP', dns));
    Pn.append(el('p', { class: 'note', text: 'Point this at your Pi-hole / AdGuard to filter the whole network.' }));
    Pn.append(ta('VLAN interfaces (VLAN  IP/prefix)', (d.vlans || []).map((f) => `${f.vlan} ${f.ip}/${f.prefix || 24}`).join('\n'), '20 192.168.20.1/24', (v) => { d.vlans = v.split('\n').map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 2 && +p[0] > 1).map(([vl, ip]) => ({ vlan: +vl, ip: ip.split('/')[0], prefix: +(ip.split('/')[1] || 24) })); }));
    Pn.append(ta('Firewall rules (first match wins)', d.fw, 'block 192.168.20.0/24 192.168.1.0/24\nallow any any', (v) => { d.fw = v; }));
    Pn.append(ta('Port forwards (port → IP [port])', d.forwards, '443 192.168.1.20', (v) => { d.forwards = v; }));
  };

  // ------------------------------------------------------------ terminal
  P.openTerminal = function (key) {
    if (!this._term) {
      const head = el('div', { class: 'lab-term-h' });
      const out = el('pre', { class: 'lab-term-o' });
      const pr = el('span', { class: 'lab-term-p' });
      const inp = el('input', { type: 'text', class: 'lab-term-i', spellcheck: 'false', autocomplete: 'off' });
      const line = el('div', { class: 'lab-term-l' }, pr, inp);
      const body = el('div', { class: 'lab-term-b' }, out, line);
      const box = el('div', { class: 'lab-term' }, head, body);
      body.addEventListener('mousedown', (e) => { if (e.target === body || e.target === out) setTimeout(() => { if (!window.getSelection()?.toString()) inp.focus(); }, 0); });
      this.canvasWrap.append(box);
      // drag by the title bar
      head.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button,select')) return;
        const r = box.getBoundingClientRect(), pr0 = this.canvasWrap.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        const mv = (m) => { box.style.left = `${Math.max(0, m.clientX - pr0.left - dx)}px`; box.style.top = `${Math.max(0, m.clientY - pr0.top - dy)}px`; box.style.right = 'auto'; box.style.bottom = 'auto'; };
        const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
      });
      this._term = { box, head, out, pr, inp, hist: [], hi: 0 };
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        const T = this._term;
        if (e.key === 'Enter') { const v = inp.value; inp.value = ''; T.hist.push(v); T.hi = T.hist.length; this.termRun(v); }
        else if (e.key === 'ArrowUp') { if (T.hi > 0) { T.hi--; inp.value = T.hist[T.hi] || ''; } e.preventDefault(); }
        else if (e.key === 'ArrowDown') { if (T.hi < T.hist.length) { T.hi++; inp.value = T.hist[T.hi] || ''; } e.preventDefault(); }
        else if (e.key === 'l' && e.ctrlKey) { e.preventDefault(); out.textContent = ''; }
        else if (e.key === 'c' && e.ctrlKey && !window.getSelection()?.toString()) { e.preventDefault(); this.termPrint(`${T.shell.prompt()}${inp.value}^C\n`); inp.value = ''; }
        else if (e.key === 'Escape') { e.preventDefault(); inp.blur(); }
      });
    }
    const T = this._term;
    T.box.hidden = false;
    T.shell = new LabShell(this.net, key, { onChange: () => { this.commit(); this._simCache = null; this.render(); this.renderProps(); this.labTick(); this.termHead(); }, onEvent: (e) => { if (e.type === 'browse') this.openBrowser(e.from, e.url); else this.labEvent(e); } });
    T.out.textContent = '';
    this.termHead();
    this.termPrint(T.shell.banner() + '\n');
    T.inp.focus();
  };
  P.termHead = function () {
    const T = this._term, H = hosts(this.net).filter((h) => isComputer(h.dev) || h.ip);
    T.head.innerHTML = '';
    const cur = T.shell.stack[0].key;
    T.head.append(el('span', { class: 'lab-term-title', text: '>_ Terminal' }),
      sel(H.map((h) => [h.key, `${h.wl ? `${h.dev.name} → ` : ''}${h.name}${h.ip ? ` (${h.ip})` : ''}`]), cur, (v) => this.openTerminal(v)),
      btn('✕', () => { T.box.hidden = true; }, 'lab-x', 'Close terminal'));
  };
  P.termPrint = function (s) {
    const T = this._term;
    for (const ln of String(s).split('\n')) {
      if (ln.startsWith('↳ ')) T.out.append(el('span', { class: 'why', text: ln + '\n' }));
      else T.out.append(document.createTextNode(ln + '\n'));
    }
    T.out.lastChild && T.out.lastChild.nodeType === 3 && (T.out.lastChild.textContent = T.out.lastChild.textContent.replace(/\n\n$/, '\n'));
    T.out.scrollTop = T.out.scrollHeight;
    T.pr.textContent = T.shell.prompt();
  };
  P.termRun = function (line) {
    const T = this._term;
    T.shell.net = this.net; // undo may have replaced the network object
    T.out.append(el('span', { class: 'cmd', text: T.shell.prompt() + line + '\n' }));
    const r = T.shell.exec(line);
    if (r === '\x1bclear') T.out.textContent = '';
    else if (r) this.termPrint(r);
    if (T.shell.closed) { this.termPrint('[session ended — pick a machine above or close]'); T.shell.closed = false; }
    T.pr.textContent = T.shell.prompt();
    T.out.scrollTop = T.out.scrollHeight;
  };

  // ------------------------------------------------------------ summary + rack view
  P.labSummary = function (Pn) {
    const net = this.net;
    if (!net.devices.some((d) => isComputer(d) || d.type === 'ups')) return;
    const t = labTotals(net);
    Pn.append(el('h4', { text: 'Homelab' }));
    const tb = el('table', { class: 'el-table' });
    const tr = (a, b) => tb.append(el('tr', {}, el('td', { text: a }), el('td', { text: b })));
    const comps = net.devices.filter(isComputer), wl = comps.flatMap((d) => apps(d));
    tr('Machines', `${comps.length} (${comps.filter((d) => osOf(d)).length} with an OS)`);
    tr('VMs / containers / apps', `${wl.filter((w) => w.kind === 'vm').length} / ${wl.filter((w) => w.kind === 'lxc').length} / ${wl.filter((w) => w.kind !== 'vm' && w.kind !== 'lxc').length}`);
    tr('Power idle / typical / peak', `${Math.round(t.idle)} / ${Math.round(t.typ)} / ${Math.round(t.max)} W`);
    tr('Energy', `${Math.round(t.kwhMonth)} kWh/month`);
    tr('Running cost', `£${t.month.toFixed(2)}/month · ${gbp(t.year)}/year`);
    tr('Build cost (estimate)', gbp(t.gbp));
    for (const u of net.devices.filter((d) => d.type === 'ups')) { const L = upsLoad(net, u); tr(`${u.name} runtime`, `${fmtMins(L.mins)} at ${Math.round(L.w)} W`); }
    Pn.append(tb);
    const kwh = stop(el('input', { type: 'text', value: t.kwh }));
    kwh.addEventListener('change', () => { net.kwh = Math.max(0, +kwh.value || 0.25); this.commit(); this.renderProps(); });
    Pn.append(row('Electricity', kwh, el('span', { class: 'unit', text: '£/kWh' })));
    Pn.append(el('div', { class: 'el-actions' }, btn('Rack & power…', () => this.rackView()), btn('Shopping list', () => this.exportLabBom())));
  };

  P.exportLabBom = async function () {
    const rows = labBom(this.net);
    const csv = ['Item,Qty,Price GBP (estimate)', ...rows.map(([a, b, c]) => `"${String(a).replace(/"/g, '""')}","${b}",${Math.round(c)}`), `"Total","",${Math.round(rows.reduce((s, r) => s + r[2], 0))}`].join('\n');
    try { const p = await this.app.host.exportFile({ suggestedName: 'homelab-shopping-list.csv', ext: 'csv', data: csv }); if (p) this.app.toast(`Saved ${String(p).split(/[\\/]/).pop()}`); } catch (e) { this.app.toast('Could not save: ' + e.message, 'error'); }
  };

  P.rackView = function () {
    const net = this.net;
    const wrap = el('div', { class: 'lab-rackview' });
    const draw = () => {
      wrap.innerHTML = '';
      net.rack ||= {};
      const r = net.rack.model ? RACKS[net.rack.model] : null;
      const left = el('div', { class: 'lab-rack-l' }), right = el('div', { class: 'lab-rack-r' });
      const ch = () => { this.commit(); draw(); };
      left.append(row('Rack', sel([['', '— no rack —'], ...Object.entries(RACKS).map(([k, x]) => [k, `${x.label} (£${x.price})`])], net.rack.model || '', (v) => { net.rack.model = v || undefined; if (!v) for (const d of net.devices) delete d.rackU; ch(); })));
      if (r) {
        const U = 22, W = 270, svgH = r.u * U + 24;
        const byU = new Map();
        for (const d of net.devices.filter((x) => x.rackU)) byU.set(d.id, d);
        let svg = `<svg width="${W + 60}" height="${svgH}" viewBox="0 0 ${W + 60} ${svgH}"><rect x="20" y="4" width="${W + 20}" height="${r.u * U + 16}" rx="4" fill="#202328"/><rect x="30" y="12" width="${W}" height="${r.u * U}" fill="#0e1013"/>`;
        for (let u = 1; u <= r.u; u++) svg += `<text x="16" y="${12 + (r.u - u) * U + 12}" font-size="8" text-anchor="end" fill="#8a929b">${u}</text><line x1="30" x2="${30 + W}" y1="${12 + (r.u - u + 1) * U}" y2="${12 + (r.u - u + 1) * U}" stroke="#1b1e22"/>`;
        const bad = new Set(rackIssues(net).flatMap((i) => i.ids));
        for (const d of byU.values()) {
          const n = rackUnits(d), y = 12 + (r.u - d.rackU) * U, h = n * U, shelf = !spec(d).wan && !(rackUnitsRail(d));
          svg += `<g data-id="${d.id}" style="cursor:pointer"><rect x="31" y="${y + 1}" width="${W - 2}" height="${h - 2}" rx="2" fill="${shelf ? '#3a3f46' : '#4a5260'}" stroke="${bad.has(d.id) ? '#ff5a52' : '#68717d'}"/>${shelf ? `<rect x="31" y="${y + h - 5}" width="${W - 2}" height="4" fill="#6b737d"/>` : ''}<circle cx="${W + 18}" cy="${y + h / 2}" r="2.2" fill="${isOn(d) ? '#39e66b' : '#555'}"/><text x="40" y="${y + h / 2 + 4}" font-size="11" fill="#eef1f4" font-family="Segoe UI, sans-serif">${d.name.replace(/[<&]/g, '')} <tspan fill="#aab2bb" font-size="9">${n}U${shelf ? ' shelf' : ''} · ${Math.round(power(d).typ)} W</tspan></text></g>`;
        }
        svg += '</svg>';
        const holder = el('div', { class: 'lab-rack-svg' }); holder.innerHTML = svg;
        holder.addEventListener('click', (e) => { const g = e.target.closest('g[data-id]'); if (g) { const d = net.devices.find((x) => x.id === g.dataset.id); delete d.rackU; ch(); } });
        left.append(holder, el('p', { class: 'note', text: 'Click a device to take it out of the rack.' }));
        const out = net.devices.filter((d) => !d.rackU && rackable(d) && !spec(d).wan);
        if (out.length) {
          left.append(el('h4', { text: 'Not in the rack' }));
          for (const d of out) {
            const s = rackUnitsRail(d) ? `${rackUnits(d)}U` : `${rackUnits(d)}U on a shelf`;
            const sl = sel([['', `${d.name} — ${s}`], ...Array.from({ length: r.u }, (_, i) => r.u - i).filter((u) => u - rackUnits(d) + 1 >= 1).map((u) => [u, `put at U${u}`])], '', (v) => { if (v) { d.rackU = +v; ch(); } });
            left.append(el('div', { class: 'row' }, sl));
          }
          left.append(el('div', { class: 'el-actions' }, btn('Auto-place', () => { autoRack(net); ch(); }, 'primary')));
        }
        const iss = rackIssues(net);
        for (const i of iss) left.append(el('p', { class: 'note warn', text: '✗ ' + i.msg }));
        const used = net.devices.filter((d) => d.rackU).reduce((s, d) => s + rackUnits(d), 0);
        left.append(el('p', { class: 'note', text: `${used} of ${r.u}U used · ${r.depth} mm deep` }));
      }
      // power
      const t = labTotals(net);
      right.append(el('h4', { text: 'Power' }));
      const tb = el('table', { class: 'el-table' });
      const tr = (a, b) => tb.append(el('tr', {}, el('td', { text: a }), el('td', { text: b })));
      const devs = net.devices.filter((d) => power(d).max > 0 || d.type === 'ups').sort((a, b) => power(b).typ - power(a).typ);
      for (const d of devs) { const p = power(d); tr(`${d.name}${d.ups ? ' ⚡' : ''}`, `${Math.round(p.idle)} / ${Math.round(p.typ)} / ${Math.round(p.max)} W${p.poe ? ' (PoE)' : ''}`); }
      tr('Total idle / typical / peak', `${Math.round(t.idle)} / ${Math.round(t.typ)} / ${Math.round(t.max)} W`);
      tr('Energy · cost', `${Math.round(t.kwhMonth)} kWh · £${t.month.toFixed(2)}/month`);
      right.append(tb);
      for (const u of net.devices.filter((d) => d.type === 'ups')) {
        const L = upsLoad(net, u);
        right.append(el('h4', { text: `${u.name} — ${L.model.label}` }), bar('Load', L.w, L.model.w, (x) => `${Math.round(x)} W`), el('p', { class: 'note', text: `Runtime ≈ ${fmtMins(L.mins)} · feeds ${L.fed.map((x) => x.name).join(', ') || 'nothing'} (⚡ in the list)` }));
      }
      right.append(el('h4', { text: 'Shopping list (estimate)' }));
      const bt = el('table', { class: 'el-table' });
      for (const [a, b, c] of labBom(net)) bt.append(el('tr', {}, el('td', { text: `${a}${b !== '1' ? ` ${b}` : ''}` }), el('td', { text: gbp(c) })));
      bt.append(el('tr', { class: 'tot' }, el('td', { text: 'Total' }), el('td', { text: gbp(t.gbp) })));
      right.append(bt);
      wrap.append(left, right);
    };
    draw();
    this.app.modal('Rack & power', wrap, [{ label: 'Shopping list CSV', value: 'csv' }, { label: 'Close', value: true, primary: true, cancel: true }]).then((v) => { if (v === 'csv') this.exportLabBom(); this.refresh(); });
  };
}

const rackUnitsRail = (d) => !!rackSize(d).u;
