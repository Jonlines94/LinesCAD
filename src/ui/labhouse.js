// House plan view: draw your rooms (snap to 10 cm), add floors, drag equipment into rooms, see where
// the cables run and how far the Wi-Fi reaches. Opens over the network drawing like the 3D rack.
import { el } from './forms.js';
import { spec, G, MEDIA } from './netmodel.js';
import {
  ROOM_KINDS, GRID, snap, houseOf, addFloor, addRoom, roomsOn, roomAt, placeOf, placeable, roomOfDev,
  applyCableLengths, cableRun, bestSignal, signalWord, signalAt, houseIssues, rackRoomEnv, houseSummary,
  roomPts, roomArea, roomWalls, setWallLength, splitWall, removeCorner, moveRoom, setRoomPts, roomLabelAt, MOUNTS, mountOf,
} from './housemodel.js';
import { House3D } from './house3d.js';

const NS = 'http://www.w3.org/2000/svg';
const S = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) e.setAttribute(k, v); for (const c of kids.flat()) if (c) e.append(c); return e; };
const m1 = (mm) => (mm / 1000).toFixed(1).replace(/\.0$/, '');
const btn = (label, fn, cls = '', title = '') => { const b = el('button', { class: cls, text: label, title }); b.addEventListener('click', fn); return b; };
const sel = (opts, val, fn) => { const s = el('select'); for (const [k, l] of opts) { const o = el('option', { value: k, text: l }); if (String(k) === String(val)) o.selected = true; s.append(o); } s.addEventListener('change', () => fn(s.value)); s.addEventListener('keydown', (e) => e.stopPropagation()); return s; };
const QCOL = ['#d94a3a', '#e8833a', '#e7c23c', '#8ccf4d', '#2fae5a'];

// starter layouts (mm) for people who would rather edit than draw from nothing
const TEMPLATES = {
  flat: { label: 'Two-bed flat', floors: [[['hall', 'Hall', 0, 2800, 1200, 4200], ['living', 'Living room', 1200, 0, 5000, 4200], ['kitchen', 'Kitchen', 6200, 0, 2800, 4200], ['bedroom', 'Bedroom 1', 1200, 4200, 3800, 3400], ['bedroom', 'Bedroom 2', 5000, 4200, 2600, 3400], ['bathroom', 'Bathroom', 7600, 4200, 1400, 3400], ['cupboard', 'Cupboard', 0, 7000, 1200, 600]]] },
  house: { label: 'Three-bed house', floors: [
    [['living', 'Living room', 0, 0, 4800, 4200], ['hall', 'Hall', 4800, 0, 1800, 4200], ['kitchen', 'Kitchen', 0, 4200, 6600, 3600], ['cupboard', 'Under stairs', 4800, 3000, 1800, 1200], ['garage', 'Garage', 6600, 0, 3000, 6000], ['garden', 'Garden', 0, 7800, 9600, 6000]],
    [['bedroom', 'Bedroom 1', 0, 0, 4200, 4000], ['hall', 'Landing', 4200, 0, 2400, 2600], ['bedroom', 'Bedroom 2', 0, 4000, 3400, 3800], ['office', 'Bedroom 3 (office)', 3400, 4000, 3200, 3800], ['bathroom', 'Bathroom', 4200, 2600, 2400, 1400]],
    [['loft', 'Loft', 0, 0, 6600, 7800]]] },
};

export class HousePlan {
  constructor(E) {
    this.E = E;
    this.tool = 'select'; this.kind = 'living'; this.sel = null; this.wifi = true; this.cables = true;
    this.view = { s: 0.07, ox: 60, oy: 60 }; // px per mm, offset px
    this.host = el('div', { class: 'house', hidden: true });
    this.bar = el('div', { class: 'house-bar' });
    this.tray = el('div', { class: 'house-tray' });
    this.side = el('div', { class: 'house-side' });
    this.svg = S('svg', { class: 'house-svg', tabindex: 0 });
    this.tip = el('div', { class: 'house-tip', hidden: true });
    this.stage = el('div', { class: 'house-stage' }, this.svg, this.tip);
    this.host.append(this.bar, el('div', { class: 'house-main' }, this.tray, this.stage, this.side));
    E.canvasWrap.append(this.host);
    this.bind();
  }
  get net() { return this.E.net; }
  get house() { return houseOf(this.net); }
  get isOpen() { return !this.host.hidden; }
  get is3d() { return !!this.h3?.on; }
  toggle3d(on = !this.is3d) {
    if (on) { this.walls = null; this.ghost = null; this.h3 ||= new House3D(this); this.h3.show(); } else this.h3?.hide();
    this.svg.style.display = on ? 'none' : '';
    this.render();
  }
  open() {
    const h = this.house;
    if (!h.floors.some((f) => f.id === this.floor)) this.floor = h.floors[0].id;
    this.host.hidden = false; this.E.svg.style.visibility = 'hidden'; this.E.hint.hidden = true; this.E.root.classList.add('house-on');
    if (!this._fitted) { this.fit(); this._fitted = true; }
    this.render(); if (this.is3d) this.h3.show();
  }
  close() { this.h3?.pause(); this.host.hidden = true; this.E.svg.style.visibility = ''; this.E.hint.hidden = false; this.tip.hidden = true; this.E.root.classList.remove('house-on'); }
  commit() { this.E.commit(); this.E._simCache = null; }

  // ------------------------------------------------------------------ coordinates
  toPlan(cx, cy) { const r = this.svg.getBoundingClientRect(), v = this.view; return { x: (cx - r.left - v.ox) / v.s, y: (cy - r.top - v.oy) / v.s }; }
  px(x) { return x * this.view.s + this.view.ox; }
  py(y) { return y * this.view.s + this.view.oy; }
  fit() {
    const rooms = roomsOn(this.house, this.floor), r = this.svg.getBoundingClientRect();
    const W = r.width || 900, H = r.height || 600;
    const b = rooms.length ? rooms.reduce((a, x) => ({ x0: Math.min(a.x0, x.x), y0: Math.min(a.y0, x.y), x1: Math.max(a.x1, x.x + x.w), y1: Math.max(a.y1, x.y + x.h) }), { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }) : { x0: 0, y0: 0, x1: 12000, y1: 9000 };
    const s = Math.min((W - 120) / (b.x1 - b.x0), (H - 120) / (b.y1 - b.y0));
    this.view = { s: Math.max(0.02, Math.min(0.4, s)), ox: 0, oy: 0 };
    this.view.ox = (W - (b.x1 - b.x0) * this.view.s) / 2 - b.x0 * this.view.s;
    this.view.oy = (H - (b.y1 - b.y0) * this.view.s) / 2 - b.y0 * this.view.s;
  }

  // ------------------------------------------------------------------ input
  bind() {
    const sv = this.svg;
    sv.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!e.ctrlKey && Math.abs(e.deltaX) + Math.abs(e.deltaY) < 40 && e.deltaMode === 0 && Math.abs(e.deltaX) > 0) { this.view.ox -= e.deltaX; this.view.oy -= e.deltaY; this.render(); return; }
      const p = this.toPlan(e.clientX, e.clientY), f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      const s = Math.max(0.015, Math.min(0.6, this.view.s * f)), r = sv.getBoundingClientRect();
      this.view.ox = e.clientX - r.left - p.x * s; this.view.oy = e.clientY - r.top - p.y * s; this.view.s = s; this.render();
    }, { passive: false });
    sv.addEventListener('pointerdown', (e) => this.down(e));
    sv.addEventListener('pointermove', (e) => this.hover(e));
    sv.addEventListener('pointerleave', () => { this.tip.hidden = true; });
    sv.addEventListener('dblclick', (e) => {
      if (this.tool === 'walls') { if (this.walls?.pts.length >= 3) this.finishWalls(); return; }
      const w = e.target.closest('[data-wall]');
      if (w && this.sel?.room) { const r = this.house.rooms.find((x) => x.id === this.sel.room), i = +w.dataset.wall, wl = roomWalls(r)[i], p = this.toPlan(e.clientX, e.clientY); const t = ((p.x - wl.a[0]) * (wl.b[0] - wl.a[0]) + (p.y - wl.a[1]) * (wl.b[1] - wl.a[1])) / (wl.len * wl.len); splitWall(r, i, Math.max(0.1, Math.min(0.9, t))); this.sel = { room: r.id, corner: i + 1 }; this.commit(); this.render(); return; }
      const t = e.target.closest('[data-room]'); if (t) { this.sel = { room: t.dataset.room }; this.render(); this.side.querySelector('input')?.select(); }
    });
    window.addEventListener('resize', () => { if (this.isOpen) this.render(); });
  }
  onKey(e) {
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName || '')) return false;
    // drawing walls: type a length and press Enter, Backspace undoes the last corner, Enter closes
    if (this.walls) {
      const W = this.walls;
      if (e.key === 'Escape') { this.walls = null; this.render(); return true; }
      if (/^[0-9.]$/.test(e.key)) { W.typed = (W.typed || '') + e.key; this.render(); return true; }
      if (e.key === 'Backspace') { if (W.typed) W.typed = W.typed.slice(0, -1); else { W.pts.pop(); if (!W.pts.length) this.walls = null; } this.render(); return true; }
      if (e.key === 'Enter') {
        if (W.typed && W.cur) { const m = parseFloat(W.typed); W.typed = ''; if (m > 0) { const a = W.pts[W.pts.length - 1], dx = W.cur[0] - a[0], dy = W.cur[1] - a[1], L = Math.hypot(dx, dy) || 1; W.pts.push([Math.round(a[0] + dx / L * m * 1000), Math.round(a[1] + dy / L * m * 1000)]); } this.render(); return true; }
        this.finishWalls(); return true;
      }
      return true;
    }
    if (e.key === 'Escape') { if (this.tool !== 'select') this.setTool('select'); else { this.sel = null; this.render(); } return true; }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (this.sel?.corner != null) { const r = this.house.rooms.find((x) => x.id === this.sel.room); if (r && removeCorner(r, this.sel.corner)) { this.sel = { room: r.id }; this.commit(); this.render(); } return true; } this.deleteSel(); return true; }
    if (e.ctrlKey || e.metaKey) return false;
    const k = e.key.toLowerCase();
    if (k === 'r') { this.setTool('room'); return true; }
    if (k === 'w') { this.setTool('walls'); return true; }
    if (k === '3') { this.toggle3d(); return true; }
    if (k === 'v') { this.setTool('select'); return true; }
    if (k === 'f') { this.fit(); this.render(); return true; }
    const pan = { ArrowUp: [0, 40], ArrowDown: [0, -40], ArrowLeft: [40, 0], ArrowRight: [-40, 0] }[e.key];
    if (pan) { this.view.ox += pan[0]; this.view.oy += pan[1]; this.render(); return true; }
    return true; // swallow the network drawing's other shortcuts while the plan is open
  }
  setTool(t) { this.tool = t; this.walls = null; this.render(); }
  // ------------------------------------------------------------------ drawing walls
  // where the next corner goes: an existing corner within 10 px, else along 15° steps from the last
  // corner with the length rounded to 10 cm (Alt = free)
  wallPoint(e) {
    const p = this.toPlan(e.clientX, e.clientY), tol = 10 / this.view.s;
    const W = this.walls, first = W?.pts[0];
    if (first && W.pts.length >= 3 && Math.hypot(p.x - first[0], p.y - first[1]) < tol) return { pt: [...first], close: true };
    for (const r of roomsOn(this.house, this.floor)) for (const c of roomPts(r)) if (Math.hypot(p.x - c[0], p.y - c[1]) < tol) return { pt: [...c], corner: true };
    const a = W?.pts[W.pts.length - 1];
    if (!a || e.altKey) return { pt: [snap(p.x), snap(p.y)] };
    const dx = p.x - a[0], dy = p.y - a[1], L = snap(Math.hypot(dx, dy)), ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
    return { pt: [Math.round(a[0] + Math.cos(ang) * L), Math.round(a[1] + Math.sin(ang) * L)] };
  }
  wallClick(e) {
    const s = this.wallPoint(e);
    if (!this.walls) { this.walls = { pts: [s.pt], cur: s.pt, typed: '' }; this.render(); return; }
    const W = this.walls, last = W.pts[W.pts.length - 1];
    if (s.close) { this.finishWalls(); return; }
    if (Math.hypot(s.pt[0] - last[0], s.pt[1] - last[1]) < GRID) return;
    W.pts.push(s.pt); W.typed = ''; this.render();
  }
  finishWalls() {
    const W = this.walls; this.walls = null;
    if (!W || W.pts.length < 3) { this.render(); if (W) this.E.app.toast?.('A room needs at least three walls — click each corner, then click the first corner again'); return; }
    if (roomArea({ pts: W.pts }) < 250000) { this.render(); this.E.app.toast?.('That room is too small'); return; }
    const r = addRoom(this.net, { pts: W.pts, kind: this.kind, floor: this.floor });
    this.sel = { room: r.id }; this.commit(); this.render();
  }
  drag(e, move, up) {
    const id = e.pointerId; try { this.svg.setPointerCapture(id); } catch { /* not capturable (synthetic) */ }
    const mv = (ev) => move(ev), u = (ev) => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', u); up?.(ev); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', u);
  }
  down(e) {
    if (e.button === 1 || (e.button === 0 && this.E.space)) return this.panDrag(e);
    if (e.button !== 0) return;
    this.svg.focus();
    const p0 = this.toPlan(e.clientX, e.clientY), h = this.house;
    const hd = e.target.closest('[data-handle]'), dv = e.target.closest('[data-dev]'), rk = e.target.closest('[data-rack]'), rm = e.target.closest('[data-room]'), cn = e.target.closest('[data-corner]');
    if (this.tool === 'walls') { this.wallClick(e); return; }
    if (cn && this.sel?.room) {
      // drag a corner of a shaped room (snaps to 10 cm and to other rooms' corners)
      const r = h.rooms.find((x) => x.id === this.sel.room), i = +cn.dataset.corner;
      this.sel = { room: r.id, corner: i }; let moved = false;
      this.drag(e, (ev) => {
        const P = roomPts(r).map((q) => [...q]), sp = this.wallPoint(ev); moved = true;
        P[i] = sp.pt; setRoomPts(r, P); this.render();
      }, () => { if (moved) this.commit(); this.render(); });
      this.render(); return;
    }
    if (this.tool === 'room') {
      const a = { x: snap(p0.x), y: snap(p0.y) };
      this.ghost = { x: a.x, y: a.y, w: 0, h: 0 };
      this.drag(e, (ev) => { const p = this.toPlan(ev.clientX, ev.clientY), b = { x: snap(p.x), y: snap(p.y) }; this.ghost = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }; this.render(); }, () => {
        const g = this.ghost; this.ghost = null;
        if (g.w >= GRID * 5 && g.h >= GRID * 5) { const r = addRoom(this.net, { ...g, kind: this.kind, floor: this.floor }); this.sel = { room: r.id }; this.commit(); }
        this.render();
      });
      return;
    }
    if (hd && this.sel?.room) {
      const r = h.rooms.find((x) => x.id === this.sel.room), o = { ...r }, side = hd.dataset.handle;
      this.drag(e, (ev) => {
        const p = this.toPlan(ev.clientX, ev.clientY), X = snap(p.x), Y = snap(p.y), min = GRID * 5;
        if (side.includes('w')) { r.x = Math.min(X, o.x + o.w - min); r.w = o.x + o.w - r.x; }
        if (side.includes('e')) r.w = Math.max(min, X - o.x);
        if (side.includes('n')) { r.y = Math.min(Y, o.y + o.h - min); r.h = o.y + o.h - r.y; }
        if (side.includes('s')) r.h = Math.max(min, Y - o.y);
        this.render();
      }, () => this.commit());
      return;
    }
    if (dv || rk) {
      const d = dv ? this.net.devices.find((x) => x.id === dv.dataset.dev) : null, R = h.rack;
      this.sel = d ? { dev: d.id } : { rack: true };
      const o = d ? { x: +d.hx, y: +d.hy } : { x: R.x, y: R.y };
      let moved = false;
      this.drag(e, (ev) => {
        const p = this.toPlan(ev.clientX, ev.clientY), x = snap(o.x + p.x - p0.x, 50), y = snap(o.y + p.y - p0.y, 50);
        moved = true; if (d) { d.hx = x; d.hy = y; } else { R.x = x; R.y = y; } this.render();
      }, () => { if (moved) { if (!d) this.syncEnv(); this.commit(); } this.render(); });
      this.render(); return;
    }
    if (rm) {
      const r = h.rooms.find((x) => x.id === rm.dataset.room); this.sel = { room: r.id };
      // moving a room carries what is in it
      const inside = this.net.devices.filter((d) => d.hx != null && (d.hf || h.floors[0].id) === r.floor && roomOfDev(this.net, d) === r).map((d) => [d, +d.hx, +d.hy]);
      const rackIn = h.rack && h.rack.floor === r.floor && roomAt(h, h.rack.floor, h.rack.x, h.rack.y) === r ? [h.rack.x, h.rack.y] : null;
      const o = { x: r.x, y: r.y }; let moved = false;
      this.drag(e, (ev) => {
        const p = this.toPlan(ev.clientX, ev.clientY), dx = snap(p.x - p0.x), dy = snap(p.y - p0.y);
        if (!dx && !dy && !moved) return; moved = true;
        moveRoom(r, o.x + dx - r.x, o.y + dy - r.y);
        for (const [d, x, y] of inside) { d.hx = x + dx; d.hy = y + dy; }
        if (rackIn) { h.rack.x = rackIn[0] + dx; h.rack.y = rackIn[1] + dy; }
        this.render();
      }, () => { if (moved) this.commit(); this.render(); });
      this.render(); return;
    }
    this.sel = null; this.render(); this.panDrag(e);
  }
  panDrag(e) {
    const o = { x: this.view.ox, y: this.view.oy, cx: e.clientX, cy: e.clientY };
    this.svg.classList.add('panning');
    this.drag(e, (ev) => { this.view.ox = o.x + ev.clientX - o.cx; this.view.oy = o.y + ev.clientY - o.cy; this.render(); }, () => this.svg.classList.remove('panning'));
  }
  hover(e) {
    if (this.walls && !e.buttons) { this.walls.cur = this.wallPoint(e).pt; this.render0(); return; }
    if (!this.wifi || e.buttons) { this.tip.hidden = true; return; }
    const p = this.toPlan(e.clientX, e.clientY);
    if (!roomAt(this.house, this.floor, p.x, p.y)) { this.tip.hidden = true; return; }
    const b = bestSignal(this.net, { ...p, floor: this.floor });
    if (!b) { this.tip.hidden = true; return; }
    const r = this.stage.getBoundingClientRect();
    this.tip.hidden = false; this.tip.style.left = `${e.clientX - r.left + 14}px`; this.tip.style.top = `${e.clientY - r.top + 12}px`;
    this.tip.textContent = `Wi-Fi ≈ ${b.dbm} dBm (${signalWord(b.dbm).word}) from ${b.ap.name} · ${b.m.toFixed(1)} m, ${b.walls} wall${b.walls === 1 ? '' : 's'}${b.floors ? `, ${b.floors} floor${b.floors > 1 ? 's' : ''}` : ''}`;
  }
  // tray → plan: drag a device (or the rack) out of the list and drop it on the plan
  trayDrag(e, item) {
    e.preventDefault();
    const ghost = el('div', { class: 'house-ghost', text: item.label }); document.body.append(ghost);
    const mv = (ev) => { ghost.style.left = `${ev.clientX + 8}px`; ghost.style.top = `${ev.clientY + 8}px`; };
    mv(e);
    const up = (ev) => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); ghost.remove();
      const r = (this.is3d ? this.h3.host : this.svg).getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) return;
      const p = this.is3d ? this.h3.toPlan(ev.clientX, ev.clientY) : this.toPlan(ev.clientX, ev.clientY);
      if (p) this.placeAt(item, p);
    };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  }
  placeAt(item, p) {
    const x = snap(p.x, 50), y = snap(p.y, 50);
    if (item.rack) { this.house.rack = { x, y, floor: this.floor }; this.sel = { rack: true }; this.syncEnv(); }
    else {
      // do not drop it on top of something already there: step along until there is room
      const d = this.net.devices.find((q) => q.id === item.id), taken = this.net.devices.filter((q) => q !== d && q.hx != null && (q.hf || this.house.floors[0].id) === this.floor);
      const gap = Math.max(300, 44 / this.view.s), home = roomAt(this.house, this.floor, x, y);
      const clear = (cx, cy) => !taken.some((q) => Math.abs(+q.hx - cx) < gap && Math.abs(+q.hy - cy) < gap);
      // spiral out from the drop point; prefer a free spot in the same room
      let px = x, py = y, fallback = null;
      if (!clear(x, y)) {
        let found = false;
        for (let i = 1; i < 40 && !found; i++) {
          const a = i * 0.9, rr = gap * (0.6 + i * 0.12), cx = snap(x + Math.cos(a) * rr, 50), cy = snap(y + Math.sin(a) * rr, 50);
          if (!clear(cx, cy)) continue;
          if (!home || roomAt(this.house, this.floor, cx, cy) === home) { px = cx; py = cy; found = true; } else fallback ||= [cx, cy];
        }
        if (!found && fallback) [px, py] = fallback;
      }
      d.hx = px; d.hy = py; d.hf = this.floor; this.sel = { dev: d.id };
    }
    this.commit(); this.render();
  }
  // the rack's room decides the thermal room (bedroom = quiet, cupboard = hot…)
  syncEnv() { const env = rackRoomEnv(this.net); if (env) this.net.env = { ...(this.net.env || {}), room: env }; }
  deleteSel() {
    const s = this.sel, h = this.house; if (!s) return;
    if (s.room) h.rooms = h.rooms.filter((r) => r.id !== s.room);
    if (s.dev) { const d = this.net.devices.find((x) => x.id === s.dev); if (d) { delete d.hx; delete d.hy; delete d.hf; } }
    if (s.rack) delete h.rack;
    this.sel = null; this.commit(); this.render();
  }
  template(key) {
    const T = TEMPLATES[key], h = this.house;
    h.rooms = []; h.floors = [h.floors[0]];
    T.floors.forEach((rooms, i) => { const f = i ? addFloor(this.net) : h.floors[0]; for (const [kind, name, x, y, w, hh] of rooms) addRoom(this.net, { kind, name, x, y, w, h: hh, floor: f.id }); });
    this.floor = h.floors[0].id; this.sel = null; this.commit(); this.fit(); this.render();
  }

  // ------------------------------------------------------------------ drawing
  render() {
    if (!this.isOpen) return;
    const h = this.house; if (!h.floors.some((f) => f.id === this.floor)) this.floor = h.floors[0].id;
    this.renderBar(); this.renderTray(); this.renderSide();
    this.render0();
  }
  // the drawing only (the side panel keeps its focus)
  render0() {
    if (this.is3d) { this.h3.update(); return; }
    const h = this.house, sv = this.svg; sv.innerHTML = '';
    sv.classList.toggle('drawing', this.tool === 'room' || this.tool === 'walls');
    const v = this.view, R = sv.getBoundingClientRect(), W = R.width, H = R.height;
    // grid: 1 m lines, 10 cm when zoomed in
    const defs = S('defs'), gpx = 1000 * v.s, fine = 100 * v.s;
    const pat = S('pattern', { id: 'hgrid', width: gpx, height: gpx, patternUnits: 'userSpaceOnUse', x: v.ox % gpx, y: v.oy % gpx });
    if (fine >= 6) for (let i = 1; i < 10; i++) pat.append(S('path', { d: `M${i * fine} 0V${gpx}M0 ${i * fine}H${gpx}`, class: 'g1' }));
    pat.append(S('path', { d: `M0 0V${gpx}M0 0H${gpx}`, class: 'g0' }));
    defs.append(pat); sv.append(defs, S('rect', { x: 0, y: 0, width: W, height: H, fill: 'url(#hgrid)' }));
    const rooms = roomsOn(h, this.floor), fl = h.floors.findIndex((f) => f.id === this.floor);
    // the floor below, faint, to line up stairs and walls
    const pp = (r) => roomPts(r).map(([x, y]) => `${this.px(x).toFixed(1)},${this.py(y).toFixed(1)}`).join(' ');
    if (fl > 0) for (const r of roomsOn(h, h.floors[fl - 1].id)) sv.append(S('polygon', { points: pp(r), class: 'below' }));
    const gR = S('g'), gW = S('g', { class: 'heat' }), gC = S('g'), gD = S('g'), gL = S('g');
    for (const r of rooms) {
      const on = this.sel?.room === r.id;
      gR.append(S('polygon', { points: pp(r), fill: ROOM_KINDS[r.kind]?.fill || '#ddd', class: 'room' + (on ? ' on' : '') + (ROOM_KINDS[r.kind]?.outside ? ' out' : ''), 'data-room': r.id }));
      const [lx, ly] = roomLabelAt(r), cx = this.px(lx), cy = this.py(ly), big = Math.min(r.w, r.h) * v.s > 70;
      const lab = S('text', { x: cx, y: cy - (big ? 6 : 0), class: 'rname', 'data-room': r.id }); lab.textContent = r.name;
      gL.append(lab);
      if (big) { const t = S('text', { x: cx, y: cy + 10, class: 'rsize', 'data-room': r.id }); t.textContent = r.pts ? `${(roomArea(r) / 1e6).toFixed(1)} m² · ${r.pts.length} walls` : `${m1(r.w)} × ${m1(r.h)} m · ${(r.w * r.h / 1e6).toFixed(1)} m²`; gL.append(t); }
    }
    if (this.wifi && rooms.length && h.floors.length) this.drawHeat(gW, rooms);
    if (this.cables) this.drawCables(gC);
    this.drawDevices(gD);
    sv.append(gR, gW, gC, gL, gD);
    // selection handles + dimensions
    const sr = this.sel?.room && rooms.find((r) => r.id === this.sel.room);
    if (sr?.pts) {
      // a shaped room: every wall's length along it, a handle on every corner (double-click a wall to add one)
      const g = S('g', { class: 'handles' });
      for (const w of roomWalls(sr)) {
        const ax = this.px(w.a[0]), ay = this.py(w.a[1]), bx = this.px(w.b[0]), by = this.py(w.b[1]);
        g.append(S('line', { x1: ax, y1: ay, x2: bx, y2: by, class: 'wallhit' + (this.hiWall === w.i ? ' hi' : ''), 'data-wall': w.i }));
        if (w.len * v.s > 34) {
          const nx = -(by - ay) / (Math.hypot(bx - ax, by - ay) || 1), ny = (bx - ax) / (Math.hypot(bx - ax, by - ay) || 1);
          const t = S('text', { x: (ax + bx) / 2 - nx * 12, y: (ay + by) / 2 - ny * 12 + 4, class: 'wlen', 'data-wall': w.i }); t.textContent = `${(w.len / 1000).toFixed(2)} m`; g.append(t);
        }
      }
      roomPts(sr).forEach(([x, y], i) => g.append(S('circle', { cx: this.px(x), cy: this.py(y), r: this.sel.corner === i ? 7 : 5.5, 'data-corner': i, class: 'corner' + (this.sel.corner === i ? ' on' : '') })));
      sv.append(g);
    } else if (sr) {
      const x0 = this.px(sr.x), y0 = this.py(sr.y), x1 = this.px(sr.x + sr.w), y1 = this.py(sr.y + sr.h);
      const g = S('g', { class: 'handles' });
      for (const [k, x, y] of [['nw', x0, y0], ['n', (x0 + x1) / 2, y0], ['ne', x1, y0], ['e', x1, (y0 + y1) / 2], ['se', x1, y1], ['s', (x0 + x1) / 2, y1], ['sw', x0, y1], ['w', x0, (y0 + y1) / 2]]) g.append(S('rect', { x: x - 5, y: y - 5, width: 10, height: 10, 'data-handle': k, class: `h-${k}` }));
      sv.append(this.dim(x0, y0 - 16, x1, y0 - 16, `${m1(sr.w)} m`), this.dim(x1 + 16, y0, x1 + 16, y1, `${m1(sr.h)} m`, true), g);
    }
    if (this.ghost) {
      const g = this.ghost, x0 = this.px(g.x), y0 = this.py(g.y);
      sv.append(S('rect', { x: x0, y: y0, width: g.w * v.s, height: g.h * v.s, class: 'ghost' }));
      if (g.w && g.h) sv.append(this.dim(x0, y0 - 14, x0 + g.w * v.s, y0 - 14, `${m1(g.w)} m`), this.dim(x0 + g.w * v.s + 14, y0, x0 + g.w * v.s + 14, y0 + g.h * v.s, `${m1(g.h)} m`, true));
    }
    if (this.walls) {
      // walls drawn so far, the one following the pointer, its length (typed or measured)
      const W = this.walls, P = [...W.pts], cur = W.cur || P[P.length - 1];
      const pts = [...P, cur].map(([x, y]) => `${this.px(x)},${this.py(y)}`).join(' ');
      sv.append(S('polyline', { points: pts, class: 'wallsdraw' }));
      for (const [x, y] of P) sv.append(S('circle', { cx: this.px(x), cy: this.py(y), r: 4, class: 'wallpt' }));
      if (P.length >= 3) sv.append(S('circle', { cx: this.px(P[0][0]), cy: this.py(P[0][1]), r: 9, class: 'wallclose' }));
      const a = P[P.length - 1], L = Math.hypot(cur[0] - a[0], cur[1] - a[1]);
      const t = S('text', { x: (this.px(a[0]) + this.px(cur[0])) / 2 + 8, y: (this.py(a[1]) + this.py(cur[1])) / 2 - 8, class: 'wlen live' });
      t.textContent = W.typed ? `${W.typed} m ↵` : `${(L / 1000).toFixed(2)} m`; sv.append(t);
    }
    if (!rooms.length && !this.ghost && !this.walls) {
      const t = S('text', { x: W / 2, y: H / 2 - 10, class: 'empty' }); t.textContent = this.tool === 'room' ? 'Drag to draw a room — it snaps to 10 cm' : this.tool === 'walls' ? 'Click each corner of the room in turn — type a length and press Enter for an exact wall' : 'Choose "Draw room" or "Draw walls" for any shape, or start from a template';
      sv.append(t);
    }
    // scale bar
    const sb = [500, 1000, 2000, 5000, 10000].find((m) => m * v.s >= 60) || 10000;
    sv.append(S('path', { d: `M16 ${H - 18}h${sb * v.s}M16 ${H - 22}v8M${16 + sb * v.s} ${H - 22}v8`, class: 'scale' }));
    const st = S('text', { x: 16 + sb * v.s / 2, y: H - 26, class: 'scalet' }); st.textContent = `${m1(sb)} m`; sv.append(st);
  }
  dim(x0, y0, x1, y1, label, vert) {
    const g = S('g', { class: 'dim' });
    g.append(S('path', { d: `M${x0} ${y0}L${x1} ${y1}` }), S('path', { d: vert ? `M${x0 - 4} ${y0}h8M${x1 - 4} ${y1}h8` : `M${x0} ${y0 - 4}v8M${x1} ${y1 - 4}v8` }));
    const t = S('text', { x: (x0 + x1) / 2 + (vert ? 6 : 0), y: (y0 + y1) / 2 - (vert ? 0 : 4), class: vert ? 'v' : '' }); t.textContent = label; g.append(t);
    return g;
  }
  drawHeat(g, rooms) {
    const aps = this.net.devices.filter((d) => spec(d).ap && placeOf(this.net, d));
    if (!aps.length) return;
    const step = 400;
    for (const r of rooms) {
      for (let x = r.x; x < r.x + r.w; x += step) for (let y = r.y; y < r.y + r.h; y += step) {
        const w = Math.min(step, r.x + r.w - x), hh = Math.min(step, r.y + r.h - y);
        const c = { x: x + w / 2, y: y + hh / 2, floor: this.floor };
        if (roomAt(this.house, this.floor, c.x, c.y) !== r) continue;
        const b = bestSignal(this.net, c), q = signalWord(b?.dbm).q;
        g.append(S('rect', { x: this.px(x), y: this.py(y), width: w * this.view.s + 0.5, height: hh * this.view.s + 0.5, fill: QCOL[q] }));
      }
    }
  }
  drawCables(g) {
    const by = new Map(this.net.devices.map((d) => [d.id, d]));
    for (const l of this.net.links) {
      const a = by.get(l.a), b = by.get(l.b); if (!a || !b) continue;
      const pa = placeOf(this.net, a), pb = placeOf(this.net, b);
      if (!pa || !pb || (pa.floor !== this.floor && pb.floor !== this.floor)) continue;
      if (pa.rack && pb.rack) continue;
      const wifi = l.media === 'wifi', bad = wifi && pa.floor === pb.floor && (signalAt(this.net, spec(a).ap ? a : b, spec(a).ap ? pb : pa)?.dbm ?? 0) < -75;
      const x0 = this.px(pa.x), y0 = this.py(pa.y), x1 = this.px(pb.x), y1 = this.py(pb.y);
      const other = pa.floor !== pb.floor;
      const d = wifi ? `M${x0} ${y0}L${x1} ${y1}` : `M${x0} ${y0}H${x1}V${y1}`;
      g.append(S('path', { d, class: `cab${wifi ? ' wifi' : ''}${bad ? ' bad' : ''}${other ? ' stairs' : ''}`, stroke: wifi ? null : MEDIA[l.media]?.colour }));
      if (!wifi) {
        const m = cableRun(this.net, l);
        if (m != null && (Math.abs(x1 - x0) + Math.abs(y1 - y0) > 60)) { const t = S('text', { x: x1, y: (y0 + y1) / 2, class: 'cabt' }); t.textContent = `${m} m${other ? ' ↕' : ''}`; g.append(t); }
      }
    }
  }
  drawDevices(g) {
    const h = this.house, v = this.view;
    if (h.rack && h.rack.floor === this.floor && this.net.rack?.model) {
      const n = this.net.devices.filter((d) => d.rackU).length, x = this.px(h.rack.x), y = this.py(h.rack.y), sz = Math.max(20, 600 * v.s);
      const gg = S('g', { class: 'dev rack' + (this.sel?.rack ? ' on' : ''), 'data-rack': 1 });
      gg.append(S('rect', { x: x - sz / 2, y: y - sz / 2, width: sz, height: sz, rx: 3 }));
      const t = S('text', { x, y: y + sz / 2 + 12 }); t.textContent = `Rack (${n})`; gg.append(t);
      g.append(gg);
    }
    for (const d of this.net.devices) {
      if (d.hx == null || !placeable(d)) continue;
      if ((d.hf || h.floors[0].id) !== this.floor) continue;
      const t = spec(d), x = this.px(+d.hx), y = this.py(+d.hy);
      const gg = S('g', { class: 'dev' + (this.sel?.dev === d.id ? ' on' : ''), 'data-dev': d.id, transform: `translate(${x} ${y})` });
      if (t.ap && this.wifi) gg.append(S('circle', { r: 16, class: 'apring' }));
      gg.append(S('rect', { x: -12, y: -12, width: 24, height: 24, rx: 6, fill: t.color }));
      const ic = S('g', { transform: 'translate(-9 -9) scale(0.75)', fill: 'none', stroke: '#fff', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }); ic.append(S('path', { d: G[t.glyph] || '' })); gg.append(ic);
      const n = S('text', { y: 24 }); n.textContent = d.name; gg.append(n);
      g.append(gg);
    }
  }

  // ------------------------------------------------------------------ panels
  renderBar() {
    const B = this.bar, h = this.house; B.innerHTML = '';
    const tb = (k, label, title) => btn(label, () => this.setTool(k), 'house-tool' + (this.tool === k ? ' on' : ''), title);
    B.append(el('b', { class: 'house-title', text: '🏠 House plan' }),
      tb('select', 'Select', 'Select, move and resize rooms and equipment (V)'), tb('room', 'Draw room', 'Drag out a rectangle (R) — snaps to 10 cm'),
      tb('walls', 'Draw walls', 'Any shape (W): click each corner, type a length + Enter for an exact wall, click the first corner (or Enter) to close · Alt = free angle'),
      sel(Object.entries(ROOM_KINDS).map(([k, x]) => [k, x.label]), this.kind, (v) => { this.kind = v; if (this.tool !== 'room') this.setTool('room'); }));
    const fl = el('div', { class: 'house-floors' });
    for (const f of h.floors) fl.append(btn(f.name, () => { this.floor = f.id; this.sel = null; this.render(); }, 'house-floor' + (f.id === this.floor ? ' on' : '')));
    fl.append(btn('+ Floor', () => { const f = addFloor(this.net); this.floor = f.id; this.commit(); this.render(); }, 'house-floor add', 'Add a floor above'));
    B.append(fl);
    const tg = (on, label, fn, title) => { const b = btn(label, fn, 'house-tog' + (on ? ' on' : ''), title); return b; };
    B.append(tg(this.wifi, 'Wi-Fi', () => { this.wifi = !this.wifi; this.render(); }, 'Show the estimated Wi-Fi signal from every placed router and access point'),
      tg(this.cables, 'Cables', () => { this.cables = !this.cables; this.render(); }, 'Show cable runs between placed equipment'),
      btn('Cable lengths from plan', () => { const n = applyCableLengths(this.net).length; this.commit(); this.render(); this.E.app.toast?.(n ? `Updated ${n} cable length${n > 1 ? 's' : ''} from the plan` : 'Cable lengths already match the plan'); }, '', 'Set each wired cable\'s length from the plan: along the walls, up the stairs, +1 m slack'),
      btn('Fit', () => { this.fit(); this.render(); this.h3?.fit(); }, '', 'Fit the floor in view (F)'),
      tg(this.is3d, '🧊 3D', () => this.toggle3d(), 'See the house in 3D: walls, rooms, every device at its mounting height and the cable runs (3)'),
      el('span', { class: 'house-sp' }),
      btn('Close plan', () => this.E.toggleHouse(false), 'primary'));
  }
  renderTray() {
    const T = this.tray, net = this.net, h = this.house; T.innerHTML = '';
    T.append(el('h4', { text: 'Not on the plan yet' }), el('p', { class: 'note', text: 'Drag onto a room.' }));
    const items = [];
    if (net.rack?.model && !h.rack) items.push({ rack: true, label: `Rack (${net.devices.filter((d) => d.rackU).length} devices)`, color: '#3b4350' });
    for (const d of net.devices) if (placeable(d) && !placeOf(net, d)) items.push({ id: d.id, label: d.name, sub: spec(d).label, color: spec(d).color, glyph: spec(d).glyph });
    if (!items.length) T.append(el('p', { class: 'note ok', text: net.devices.length ? 'Everything is placed ✓' : 'Add equipment in the network drawing first.' }));
    for (const it of items) {
      const b = el('button', { class: 'house-item', title: 'Drag onto the plan' });
      b.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22"><rect width="24" height="24" rx="6" fill="${it.color}"/>${it.glyph ? `<g transform="translate(3 3) scale(0.75)" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${G[it.glyph]}"/></g>` : ''}</svg>`;
      b.append(el('span', {}, el('b', { text: it.label }), it.sub ? el('small', { text: it.sub }) : ''));
      b.addEventListener('pointerdown', (e) => this.trayDrag(e, it));
      T.append(b);
    }
    if (!h.rooms.length) {
      T.append(el('h4', { text: 'Start from a template' }));
      for (const [k, t] of Object.entries(TEMPLATES)) T.append(btn(t.label, () => this.template(k), 'house-tpl'));
    }
  }
  renderSide() {
    const P = this.side, h = this.house, net = this.net; P.innerHTML = '';
    const s = this.sel;
    const r = s?.room && h.rooms.find((x) => x.id === s.room);
    const row = (label, ...kids) => el('div', { class: 'row' }, el('label', { text: label }), ...kids);
    const num = (v, fn) => { const i = el('input', { type: 'number', step: '0.1', min: '0.5', value: (v / 1000).toFixed(1) }); i.addEventListener('keydown', (e) => e.stopPropagation()); i.addEventListener('change', () => { const x = Math.max(0.5, +i.value || 0.5); fn(Math.round(x * 10) * 100); this.commit(); this.render(); }); return i; };
    if (r) {
      const nm = el('input', { type: 'text', value: r.name }); nm.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') nm.blur(); });
      nm.addEventListener('change', () => { r.name = nm.value.trim() || r.name; this.commit(); this.render(); });
      P.append(el('h4', { text: 'Room' }), row('Name', nm),
        row('Type', sel(Object.entries(ROOM_KINDS).map(([k, x]) => [k, x.label]), r.kind, (v) => { r.kind = v; this.syncEnv(); this.commit(); this.render(); })),
        ...(r.pts ? [] : [row('Width', num(r.w, (v) => { r.w = v; }), el('span', { class: 'u', text: 'm' })), row('Depth', num(r.h, (v) => { r.h = v; }), el('span', { class: 'u', text: 'm' }))]),
        el('p', { class: 'note', text: `${(roomArea(r) / 1e6).toFixed(1)} m² · ${h.floors.find((f) => f.id === r.floor)?.name}` }));
      if (r.pts) {
        // every wall's length can be typed; walls beyond it slide along so square corners stay square
        const list = el('div', { class: 'house-walls' });
        for (const w of roomWalls(r)) {
          const i = el('input', { type: 'number', step: '0.01', min: '0.2', value: (w.len / 1000).toFixed(2), title: 'Type the measured length (m)' });
          i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); });
          i.addEventListener('change', () => { if (setWallLength(r, w.i, Math.max(200, Math.round((+i.value || 0) * 1000)))) { this.commit(); this.render(); } });
          i.addEventListener('focus', () => { this.hiWall = w.i; this.render0(); });
          i.addEventListener('blur', () => { this.hiWall = null; this.render0(); });
          list.append(el('div', { class: 'house-wall' }, el('span', { class: 'wn', text: `Wall ${w.i + 1}` }), i, el('span', { class: 'u', text: 'm' }),
            btn('+', () => { splitWall(r, w.i); this.sel = { room: r.id, corner: w.i + 1 }; this.commit(); this.render(); }, 'house-mini', 'Add a corner half way along this wall (then drag it)'),
            roomPts(r).length > 3 ? btn('−', () => { removeCorner(r, (w.i + 1) % roomPts(r).length); this.commit(); this.render(); }, 'house-mini', 'Remove the corner at the end of this wall') : ''));
        }
        P.append(el('h4', { text: `Walls (${r.pts.length})` }), list, el('p', { class: 'note', text: 'Drag a corner to move it · double-click a wall to add a corner · select a corner and press Delete to remove it.' }));
      } else P.append(el('div', { class: 'el-actions' }, btn('Edit walls & corners', () => { setRoomPts(r, roomPts(r)); this.commit(); this.render(); }, '', 'Turn this rectangle into a shape you can edit wall by wall (for an L-shape, a bay, a sloped wall)')));
      const devs = net.devices.filter((d) => roomOfDev(net, d) === r);
      P.append(el('h4', { text: `In this room (${devs.length})` }));
      if (!devs.length) P.append(el('p', { class: 'note', text: 'Drag equipment from the list on the left.' }));
      for (const d of devs) P.append(el('div', { class: 'house-li' }, el('span', { class: 'dot', style: `background:${spec(d).color}` }), el('span', { text: d.name })));
      const env = ROOM_KINDS[r.kind]?.env;
      if (h.rack && roomAt(h, h.rack.floor, h.rack.x, h.rack.y) === r && env) P.append(el('p', { class: 'note', text: 'The rack is in this room, so the 3D rack\'s temperatures and noise use it.' }));
      P.append(el('div', { class: 'el-actions' }, btn('Delete room', () => this.deleteSel(), 'danger')));
    } else if (s?.dev || s?.rack) {
      const d = s.dev && net.devices.find((x) => x.id === s.dev), p = d ? placeOf(net, d) : { ...h.rack };
      const room = p && roomAt(h, p.floor, p.x, p.y);
      P.append(el('h4', { text: d ? d.name : 'Rack' }), el('p', { class: 'note', text: d ? spec(d).label : `${net.devices.filter((x) => x.rackU).length} rack-mounted devices` }),
        row('Room', el('b', { text: room ? room.name : 'outside any room' })));
      if (d) {
        // how it is fitted: decides its height in 3D, the cable drop and the Wi-Fi estimate
        const m = mountOf(net, d);
        const hz = el('input', { type: 'number', step: '0.05', min: '0', value: (m.z / 1000).toFixed(2), title: 'Height above the floor (m)' });
        hz.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') hz.blur(); });
        hz.addEventListener('change', () => { const v = +hz.value || 0; d.hz = Math.max(0, Math.round(v > 20 ? v : v * 1000)); if (v > 20) this.app?.toast?.(`Read ${v} as millimetres (${(v / 1000).toFixed(2)} m) — the height is in metres`); this.commit(); this.render(); });
        P.append(row('Mounted', sel(Object.entries(MOUNTS).map(([k, x]) => [k, x.label]), m.mount, (v) => { d.mount = v; delete d.hz; this.commit(); this.render(); })),
          row('Height', hz, el('span', { class: 'u', text: 'm' })));
      }
      if (d && !spec(d).ap) {
        const wl = net.links.find((l) => l.media === 'wifi' && (l.a === d.id || l.b === d.id));
        const b = bestSignal(net, p);
        if (b) P.append(row('Wi-Fi here', el('b', { text: `${b.dbm} dBm · ${signalWord(b.dbm).word}` })), el('p', { class: 'note', text: `best from ${b.ap.name}: ${b.m.toFixed(1)} m away through ${b.walls} wall${b.walls === 1 ? '' : 's'}${b.floors ? ` and ${b.floors} floor${b.floors > 1 ? 's' : ''}` : ''}${wl ? '' : ' (this device is wired)'}` }));
      }
      if (d) {
        const runs = net.links.filter((l) => l.media !== 'wifi' && (l.a === d.id || l.b === d.id)).map((l) => [l, cableRun(net, l)]).filter(([, m]) => m != null);
        if (runs.length) { P.append(el('h4', { text: 'Cable runs' })); for (const [l, m] of runs) { const o = net.devices.find((x) => x.id === (l.a === d.id ? l.b : l.a)); P.append(el('div', { class: 'house-li' }, el('span', { text: `→ ${o?.name}` }), el('b', { text: `${m} m` }), +l.len !== m ? el('small', { text: ` (drawing: ${l.len || '—'} m)` }) : '')); } }
      }
      P.append(el('div', { class: 'el-actions' }, btn('Remove from plan', () => this.deleteSel())));
    } else {
      const S0 = houseSummary(net);
      P.append(el('h4', { text: 'Your house' }),
        el('p', { class: 'note', text: `${h.floors.length} floor${h.floors.length > 1 ? 's' : ''} · ${h.rooms.length} room${h.rooms.length === 1 ? '' : 's'} · ${S0.placed} placed, ${S0.unplaced} to place${S0.cable ? ` · about ${S0.cable} m of cable` : ''}` }));
      const fl = h.floors.find((f) => f.id === this.floor);
      if (fl) {
        const nm = el('input', { type: 'text', value: fl.name }); nm.addEventListener('keydown', (e) => e.stopPropagation()); nm.addEventListener('change', () => { fl.name = nm.value.trim() || fl.name; this.commit(); this.render(); });
        P.append(row('This floor', nm));
        if (h.floors.length > 1) P.append(el('div', { class: 'el-actions' }, btn('Delete floor', () => this.deleteFloor(fl.id), 'danger')));
      }
      const iss = houseIssues(net);
      if (iss.length) { P.append(el('h4', { text: 'Check' })); for (const i of iss) P.append(el('p', { class: 'house-warn', text: i.msg })); }
      P.append(el('h4', { text: 'How to' }), el('ul', { class: 'house-help' },
        el('li', { text: 'Measure each room wall to wall and draw it with Draw room. Type exact sizes in the room panel.' }),
        el('li', { text: 'Rooms that touch share a wall. Draw a cupboard inside a bigger room if you like.' }),
        el('li', { text: 'Drag equipment from the left into its room. Rack-mounted kit goes where you put the rack.' }),
        el('li', { text: 'Wi-Fi colours are an estimate: green is good, red means move or add an access point. Real walls vary.' }),
        el('li', { text: 'Pan: drag empty space or use the arrow keys · Zoom: mouse wheel · Delete removes the selection.' })));
    }
  }
  deleteFloor(id) {
    const h = this.house; if (h.floors.length < 2) return;
    h.rooms = h.rooms.filter((r) => r.floor !== id);
    for (const d of this.net.devices) if (d.hf === id) { delete d.hx; delete d.hy; delete d.hf; }
    if (h.rack?.floor === id) delete h.rack;
    h.floors = h.floors.filter((f) => f.id !== id); this.floor = h.floors[0].id; this.sel = null; this.commit(); this.render();
  }
}
