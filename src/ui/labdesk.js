// Sitting at a computer in the 3D room: the camera moves to the monitor and that machine's desktop
// (taskbar, browser, terminal) is laid over the screen. The browser opens on this computer, so
// pages are reached from where it sits in the network. The screen follows the 3D power state.
import { el } from './forms.js';
import { hosts } from './labnet.js';
import { OSES } from './homelab.js';
import { TOOLS } from './labtools.js';

const WIN = (os) => /win/i.test(os || '');
export function installDesk(E) {
  const P = E.prototype;
  // called by Rack3D once the camera has reached the screen
  P.useDesktop = function (id) {
    const d = this.net.devices.find((x) => x.id === id); if (!d) return;
    if (!this._desk) {
      const msg = el('div', { class: 'lab-desk-msg' });
      const icon = (glyph, label, fn) => { const b = el('button', { class: 'lab-desk-icon', title: label }, el('span', { text: glyph }), el('small', { text: label })); b.addEventListener('click', fn); return b; };
      const icons = el('div', { class: 'lab-desk-icons' }, icon('🌐', 'Browser', () => this.deskBrowser()), icon('>_', 'Terminal', () => this.deskTerminal()), ...Object.entries(TOOLS).map(([k, [g, l]]) => icon(g, l, () => this.deskTool(k))));
      const who = el('span', { class: 'lab-desk-who' }), clock = el('span', { class: 'lab-desk-clock' });
      const tb = (t, title, fn, cls = '') => { const b = el('button', { class: `lab-desk-tb ${cls}`, text: t, title }); b.addEventListener('click', fn); return b; };
      const bar = el('div', { class: 'lab-desk-bar' }, who, tb('🌐 Browser', 'Open the web browser on this computer', () => this.deskBrowser()), tb('>_ Terminal', 'Open a terminal on this computer', () => this.deskTerminal()), ...Object.entries(TOOLS).map(([k, [g, l]]) => tb(g, l, () => this.deskTool(k))), el('span', { class: 'lab-desk-sp' }), clock, tb('Stand up ✕', 'Leave the desk (Esc)', () => this._r3?.standUp(), 'leave'));
      const box = el('div', { class: 'lab-desk' }, icons, msg, bar);
      this.canvasWrap.append(box);
      this._desk = { box, msg, icons, who, clock, bar };
    }
    const D = this._desk;
    D.id = id; D.state = null; D.rect = null; D.auto = true;
    D.box.hidden = false;
    this.canvasWrap.classList.add('desk-on');
    this.deskTick();
  };
  P.leaveDesktop = function () {
    const D = this._desk; if (!D) return;
    D.box.hidden = true; D.id = null;
    this.canvasWrap.classList.remove('desk-on');
    // windows stay open, back in their usual places
    for (const b of [this._webWin?.box, this._term?.box, this._tool?.box]) if (b) for (const k of ['left', 'top', 'width', 'height', 'right', 'bottom']) b.style[k] = '';
  };
  P.deskHost = function () { const D = this._desk; return D?.id ? hosts(this.net).find((h) => h.key === D.id && !h.wl) : null; };
  P.deskBrowser = function () {
    const D = this._desk, h = this.deskHost();
    if (!h?.ip) { this.app.toast(`${h?.name || 'This computer'} has no network address yet — cable it to the switch and give it an IP (Auto IP)`, 'warn'); return; }
    this.openBrowser(D.id);
    D.front = 'web'; D.rect = null; this.deskTick();
  };
  P.deskTerminal = function () {
    const D = this._desk; this.openTerminal(D.id);
    D.front = 'term'; D.rect = null; this.deskTick();
  };
  P.deskTool = function (which) {
    const D = this._desk; this.openTool(D.id, which);
    D.front = 'tool'; D.rect = null; this.deskTick();
  };
  // every 250 ms from the 3D loop (and after changes): keep the desktop on the screen and follow power
  P.deskTick = function () {
    const D = this._desk, R = this._r3; if (!D?.id || !R?.seat) return;
    const d = this.net.devices.find((x) => x.id === D.id); if (!d) { R.standUp(); return; }
    const rect = R.screenRect(); if (!rect) return;
    const s = R.sim.st.get(d.id), ph = !R.sim.on ? 'off' : s?.phase || 'off';
    const state = ph === 'running' || ph === 'on' ? 'run' : ph;
    const key = `${Math.round(rect.x)}|${Math.round(rect.y)}|${Math.round(rect.w)}|${Math.round(rect.h)}`;
    const h = this.deskHost(), os = OSES[h?.osKey || d.os];
    D.who.textContent = `${d.name}${h?.ip ? ` · ${h.ip}` : ''}`;
    D.clock.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (state !== D.state) {
      D.state = state;
      D.box.className = `lab-desk ${state === 'run' ? (WIN(d.os) ? 'win' : 'linux') : 'dark'}`;
      D.icons.hidden = D.bar.hidden = state !== 'run';
      D.msg.replaceChildren();
      const b = (t, fn) => { const x = el('button', { class: 'lab-desk-tb', text: t }); x.addEventListener('click', fn); return x; };
      if (state === 'off') D.msg.append(el('b', { text: 'The screen is off' }), el('p', { text: R.sim.on ? `${d.name} is not getting power.` : 'The lab is switched off at the wall.' }), R.sim.on ? '' : b('⏻ Switch the lab on', () => { R.sim.power(true); R.renderHud(); }));
      else if (state === 'post' || state === 'boot') D.msg.append(el('b', { text: state === 'post' ? 'Starting up…' : `Loading ${os?.label || 'the operating system'}…` }), el('p', { text: 'The browser opens when the desktop is ready.' }));
      else if (state === 'noos') D.msg.append(el('b', { text: 'No bootable device found' }), el('p', { text: 'This computer has no operating system. Open the terminal (the firmware shell) and type install, or pick one under Operating system in the properties.' }), b('>_ Firmware shell', () => this.deskTerminal()));
      else if (state === 'fail') D.msg.append(el('b', { text: 'It will not start' }), el('p', { text: 'Check the parts in its properties (Check lists why).' }));
      if (state === 'run' && D.auto) {
        D.auto = false; // the browser opens by itself the first time the desktop is ready
        if (h?.ip) { this.openBrowser(D.id); D.front = 'web'; }
        else D.msg.append(el('b', { text: 'No network' }), el('p', { text: 'This computer has no IP address yet, so the browser cannot reach anything. Cable it and press Auto IP — the terminal still works.' }));
      }
      D.msg.hidden = !D.msg.childNodes.length;
      D.rect = null;
    }
    if (key === D.rect) return; D.rect = key;
    Object.assign(D.box.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` });
    // windows sit on the screen, above the taskbar
    const barH = 30, inner = { x: rect.x + 4, y: rect.y + 4, w: rect.w - 8, h: rect.h - barH - 8 };
    const put = (b, r) => { if (b && !b.hidden) Object.assign(b.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${Math.max(200, r.w)}px`, height: `${Math.max(140, r.h)}px`, right: 'auto', bottom: 'auto' }); };
    put(this._webWin?.box, inner);
    put(this._term?.box, { x: inner.x + inner.w * 0.38, y: inner.y + inner.h * 0.34, w: inner.w * 0.62, h: inner.h * 0.66 });
    put(this._tool?.box, { x: inner.x + inner.w * 0.06, y: inner.y + inner.h * 0.06, w: inner.w * 0.88, h: inner.h * 0.9 });
    for (const [k, w] of [['web', this._webWin], ['term', this._term], ['tool', this._tool]]) {
      if (!w?.box) continue;
      w.box.style.zIndex = D.front === k ? 9 : k === 'term' ? 7 : 6;
      // clicking a window on the screen brings it to the front
      if (!w.box._deskFront) { w.box._deskFront = true; w.box.addEventListener('pointerdown', () => { const D2 = this._desk; if (D2?.id && D2.front !== k) { D2.front = k; D2.rect = null; this.deskTick(); } }, true); }
    }
  };
}
