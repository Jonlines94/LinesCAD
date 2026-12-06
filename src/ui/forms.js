// Declarative property forms for feature dialogs and sketch-shape properties.
// Field: {k, label, type, unit, min, max, int, options, show(obj), help}
// Types: num, text, select, seg, check, sketch, sketches, picker, xyz, points, color
// Number fields accept expressions with user parameters (ctx.scope); a plain number is stored
// as a number, anything else (e.g. `width/2 + 3`) is stored as the expression text.
import { fmt } from './expr.js';
import { evaluate, isPlainNumber } from '../core/expr.js';

const evalIn = (src, scope) => { try { return evaluate(src, scope); } catch { return NaN; } };

export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}

const getPath = (o, k) => k.split('.').reduce((a, p) => (a == null ? a : a[p]), o);
function setPath(o, k, v) {
  const ps = k.split('.'); let a = o;
  for (let i = 0; i < ps.length - 1; i++) { if (a[ps[i]] == null || typeof a[ps[i]] !== 'object') a[ps[i]] = {}; a = a[ps[i]]; }
  a[ps[ps.length - 1]] = v;
}

// ctx: { sketches: [{id,name}], pickers: {key: {count, active, onActivate, onClear, label}} }
export function renderForm(container, obj, fields, onChange, ctx = {}) {
  const rows = [];
  const refresh = () => { for (const { row, f } of rows) row.hidden = f.show ? !f.show(obj) : false; };
  const changed = (live) => { refresh(); onChange(live); };

  for (const f of fields) {
    const row = el('div', { class: 'row' + (f.type === 'picker' ? ' row-picker' : '') });
    if (f.label) row.append(el('label', { text: f.label }));
    const cur = getPath(obj, f.k);
    let input;
    if (f.type === 'num') {
      const scope = ctx.scope || {};
      const shown = typeof cur === 'string' ? cur : fmt(cur ?? f.def ?? 0, 3);
      input = el('input', { type: 'text', inputmode: 'decimal', spellcheck: 'false', value: shown });
      const val = el('span', { class: 'exprval' });
      const showVal = (v) => { const isExpr = !isPlainNumber(input.value) && Number.isFinite(v); val.textContent = isExpr ? '= ' + fmt(v, 3) : ''; val.hidden = !isExpr; };
      const apply = (commit) => {
        let v = evalIn(input.value, scope);
        const bad = !Number.isFinite(v) || (f.min != null && v < f.min) || (f.max != null && v > f.max);
        input.classList.toggle('bad', bad);
        input.title = bad ? (Number.isFinite(v) ? `Must be ${f.min != null ? '≥ ' + f.min : ''}${f.min != null && f.max != null ? ' and ' : ''}${f.max != null ? '≤ ' + f.max : ''}` : 'Not a valid number or expression') : '';
        showVal(v);
        if (bad) return;
        if (f.int) v = Math.round(v);
        const store = isPlainNumber(input.value) || f.int || ctx.numbersOnly ? v : input.value.trim();
        if (getPath(obj, f.k) !== store) { setPath(obj, f.k, store); changed(!commit); }
        if (commit && typeof store === 'number') input.value = fmt(v, 3);
      };
      showVal(evalIn(input.value, scope));
      input.addEventListener('input', () => apply(false));
      input.addEventListener('change', () => apply(true));
      input.addEventListener('keydown', (e) => {
        if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && isPlainNumber(input.value)) {
          e.preventDefault();
          const step = (f.step || 1) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
          const v = evalIn(input.value, scope);
          if (Number.isFinite(v)) { input.value = fmt(v + step, 3); apply(true); }
        }
        if (e.key === 'Enter') { apply(true); input.select(); }
      });
      input.addEventListener('focus', () => setTimeout(() => input.select(), 0));
      const wrap = el('div', { class: 'num' }, input, val, f.unit ? el('span', { class: 'unit', text: f.unit }) : null);
      row.append(wrap);
    } else if (f.type === 'text') {
      input = el('input', { type: 'text', value: cur ?? '' });
      input.addEventListener('input', () => { setPath(obj, f.k, input.value); changed(true); });
      input.addEventListener('change', () => changed(false));
      row.append(input);
    } else if (f.type === 'select' || f.type === 'sketch') {
      const opts = f.type === 'sketch' ? (ctx.sketches || []).map((s) => [s.id, s.name]) : f.options;
      input = el('select', {}, ...opts.map(([v, t]) => el('option', { value: v, text: t, selected: String(cur) === String(v) })));
      if (f.type === 'sketch' && !opts.length) input.append(el('option', { value: '', text: '— no sketch —' }));
      input.addEventListener('change', () => { const o = opts.find(([v]) => String(v) === input.value); setPath(obj, f.k, o ? o[0] : input.value); changed(false); });
      row.append(input);
    } else if (f.type === 'seg') {
      input = el('div', { class: 'seg' });
      for (const [v, t] of f.options) {
        const b = el('button', { type: 'button', class: String(cur ?? f.options[0][0]) === String(v) ? 'on' : '', text: t });
        b.addEventListener('click', () => {
          setPath(obj, f.k, v);
          for (const x of input.children) x.classList.toggle('on', x === b);
          changed(false);
        });
        input.append(b);
      }
      row.append(input);
    } else if (f.type === 'sketches') {
      // ordered multi-select of sketches (loft profiles)
      const chosen = Array.isArray(cur) ? cur : [];
      input = el('div', { class: 'checklist' });
      const all = ctx.sketches || [];
      if (!all.length) input.append(el('div', { class: 'help', text: 'No sketches yet' }));
      for (const sk of all) {
        const cb = el('input', { type: 'checkbox', checked: chosen.includes(sk.id) });
        cb.addEventListener('change', () => {
          const list = (getPath(obj, f.k) || []).filter((x) => x !== sk.id);
          if (cb.checked) list.push(sk.id);
          // keep history order: profiles are lofted bottom-to-top in the order they were made
          const order = all.map((x) => x.id);
          list.sort((a, b) => order.indexOf(a) - order.indexOf(b));
          setPath(obj, f.k, list);
          changed(false);
        });
        input.append(el('label', { class: 'chk' }, cb, ' ' + sk.name));
      }
      row.append(input);
    } else if (f.type === 'color') {
      input = el('input', { type: 'color', value: cur || '#b8c4d0' });
      input.addEventListener('input', () => { setPath(obj, f.k, input.value); changed(true); });
      input.addEventListener('change', () => { setPath(obj, f.k, input.value); changed(false); });
      row.append(input);
    } else if (f.type === 'check') {
      input = el('input', { type: 'checkbox', checked: !!cur });
      input.addEventListener('change', () => { setPath(obj, f.k, input.checked); changed(false); });
      row.classList.add('row-check');
      row.prepend(input);
    } else if (f.type === 'picker') {
      const p = (ctx.pickers || {})[f.k] || {};
      const btn = el('button', { type: 'button', class: 'picker' + (p.active ? ' active' : ''), text: p.label || '' });
      btn.addEventListener('click', () => p.onActivate && p.onActivate());
      const clr = el('button', { type: 'button', class: 'mini', text: 'Clear', title: 'Clear selection' });
      clr.addEventListener('click', () => p.onClear && p.onClear());
      row.append(el('div', { class: 'picker-wrap' }, btn, clr));
    } else if (f.type === 'xyz') {
      const v = (Array.isArray(cur) ? cur : [0, 0, 0]).map((x) => evalIn(x, ctx.scope || {}));
      const wrap = el('div', { class: 'xyz' });
      ['X', 'Y', 'Z'].forEach((ax, i) => {
        const inp = el('input', { type: 'text', value: fmt(v[i], 3), title: ax });
        inp.addEventListener('change', () => {
          const n = evalIn(inp.value, ctx.scope || {});
          inp.classList.toggle('bad', !Number.isFinite(n));
          if (!Number.isFinite(n)) return;
          const a = [...(getPath(obj, f.k) || [0, 0, 0])]; a[i] = n; setPath(obj, f.k, a);
          inp.value = fmt(n, 3); changed(false);
        });
        wrap.append(el('span', { class: 'ax', text: ax }), inp);
      });
      row.append(wrap);
    } else if (f.type === 'points') {
      input = el('textarea', { rows: 4, spellcheck: 'false' });
      input.value = (cur || []).map((p) => `${fmt(p[0], 3)}, ${fmt(p[1], 3)}`).join('\n');
      input.addEventListener('change', () => {
        const pts = input.value.split(/\n|;/).map((l) => l.trim()).filter(Boolean).map((l) => l.split(/[\s,]+/).map((x) => evalIn(x, ctx.scope || {})));
        const ok = pts.length >= 3 && pts.every((p) => p.length === 2 && p.every(Number.isFinite));
        input.classList.toggle('bad', !ok);
        if (ok) { setPath(obj, f.k, pts); changed(false); }
      });
      row.append(input);
    }
    if (f.help) row.append(el('div', { class: 'help', text: f.help }));
    container.append(row);
    rows.push({ row, f });
  }
  refresh();
  return { refresh };
}

// trackpads send small / fractional, often sideways wheel deltas in pixels; mouse wheels send large
// steps (±100 / ±120) or lines. Pinch-zoom on a trackpad arrives as ctrl + wheel.
export function isTrackpadPan(e) {
  if (e.ctrlKey || e.metaKey || e.deltaMode !== 0) return false;
  if (e.deltaX !== 0) return true;
  if (e.wheelDeltaY) return Math.abs(e.wheelDeltaY) % 120 !== 0; // Chromium: a mouse notch is exactly 120
  return Math.abs(e.deltaY) < 50;
}
