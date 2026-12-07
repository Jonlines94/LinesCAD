// Power & control art: realistic SVG for every part in powerparts.js, drawn in millimetres around the
// part's centre (so the drawing is the real panel layout), plus a plain IEC-style schematic look,
// screw terminals and wires with ferrules in their real colours. Live state (lever positions, trip
// flags, lit lamps, motor rotation, meter readings) comes from the PowerSim state object.
import { PTYPES, sizeOf, termsOf, WIRE_COLS, LAMP_COLS, PB_COLS, PV_MODULES, nPoles, coilOf } from './powerparts.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const f1 = (x, d = 1) => (Number.isFinite(x) ? (+x).toFixed(d) : '–');
const BRAND = 'LINES';

// shared gradients and patterns — put once in the <defs> of the host svg
export const ART_DEFS = `
<linearGradient id="pw-wht" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#dcdcd6"/><stop offset=".18" stop-color="#f4f3ef"/><stop offset=".82" stop-color="#f1f0eb"/><stop offset="1" stop-color="#cfcec8"/></linearGradient>
<linearGradient id="pw-wht2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbfbf9"/><stop offset="1" stop-color="#e6e5df"/></linearGradient>
<linearGradient id="pw-gry" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#8d9298"/><stop offset=".2" stop-color="#b9bdc2"/><stop offset=".8" stop-color="#b3b7bc"/><stop offset="1" stop-color="#7f848a"/></linearGradient>
<linearGradient id="pw-dk" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#25282c"/><stop offset=".2" stop-color="#3c4046"/><stop offset=".8" stop-color="#383c42"/><stop offset="1" stop-color="#202326"/></linearGradient>
<linearGradient id="pw-steel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9eaea"/><stop offset=".5" stop-color="#d7d9d9"/><stop offset="1" stop-color="#c4c7c8"/></linearGradient>
<linearGradient id="pw-plate" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e6e8e6"/><stop offset=".5" stop-color="#d4d7d5"/><stop offset="1" stop-color="#e1e3e1"/></linearGradient>
<linearGradient id="pw-rail" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9aa0a5"/><stop offset=".15" stop-color="#e8ebed"/><stop offset=".5" stop-color="#c6cacd"/><stop offset=".85" stop-color="#eef0f1"/><stop offset="1" stop-color="#8f959a"/></linearGradient>
<linearGradient id="pw-cu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0b27a"/><stop offset=".5" stop-color="#c8743c"/><stop offset="1" stop-color="#9a5222"/></linearGradient>
<linearGradient id="pw-brass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3dc8a"/><stop offset=".5" stop-color="#c9a843"/><stop offset="1" stop-color="#97781f"/></linearGradient>
<linearGradient id="pw-chrome" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fdfdfd"/><stop offset=".45" stop-color="#a9afb4"/><stop offset=".55" stop-color="#d9dde0"/><stop offset="1" stop-color="#6d7378"/></linearGradient>
<linearGradient id="pw-pv" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d2a4a"/><stop offset=".5" stop-color="#14203a"/><stop offset="1" stop-color="#22325a"/></linearGradient>
<linearGradient id="pw-motor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5c7fa6"/><stop offset=".35" stop-color="#7fa1c7"/><stop offset=".6" stop-color="#4f7298"/><stop offset="1" stop-color="#2f4a68"/></linearGradient>
<linearGradient id="pw-yel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd23d"/><stop offset="1" stop-color="#e3a400"/></linearGradient>
<linearGradient id="pw-lcd" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9d6a5"/><stop offset="1" stop-color="#93b57f"/></linearGradient>
<linearGradient id="pw-lcdb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0c2238"/><stop offset="1" stop-color="#081626"/></linearGradient>
<linearGradient id="pw-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5fb4ff" stop-opacity=".85"/><stop offset="1" stop-color="#1d63b8" stop-opacity=".95"/></linearGradient>
<radialGradient id="pw-glow"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset=".35" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<radialGradient id="pw-knob" cx=".35" cy=".3"><stop offset="0" stop-color="#5d6268"/><stop offset="1" stop-color="#16181b"/></radialGradient>
<radialGradient id="pw-screw" cx=".35" cy=".3"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#b5bac0"/><stop offset="1" stop-color="#6b7177"/></radialGradient>
<pattern id="pw-perf" width="25" height="35" patternUnits="userSpaceOnUse"><rect x="7" y="13" width="11" height="5" rx="2.5" fill="#6f767c"/></pattern>
<pattern id="pw-fins" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="3" fill="#00000022"/></pattern>
<pattern id="pw-cells" width="10" height="10" patternUnits="userSpaceOnUse"><rect x=".5" y=".5" width="9" height="9" fill="#1b2950" stroke="#3a4f86" stroke-width=".35"/><path d="M5 .5v9M.5 5h9" stroke="#2f4377" stroke-width=".25"/></pattern>
<filter id="pw-sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0.8" dy="1.6" stdDeviation="1.4" flood-opacity=".32"/></filter>
<filter id="pw-blur" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="3"/></filter>`;

const r = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${extra}/>`;
const t = (x, y, s, size = 4, fill = '#2a2d31', anchor = 'middle', weight = 600, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" font-weight="${weight}" font-family="Segoe UI,Arial,sans-serif" ${extra}>${esc(s)}</text>`;
const c = (x, y, rr, fill, extra = '') => `<circle cx="${x}" cy="${y}" r="${rr}" fill="${fill}" ${extra}/>`;
const led = (x, y, on, col = '#33d457', rr = 1.4) => `${on ? c(x, y, rr * 3.2, col, 'opacity=".45" filter="url(#pw-blur)"') : ''}${c(x, y, rr, on ? col : '#3a3f45', `stroke="#0007" stroke-width=".3"`)}${on ? c(x - rr * 0.3, y - rr * 0.3, rr * 0.35, '#fff', 'opacity=".8"') : ''}`;
const glow = (x, y, rr, col, k = 1) => (k > 0.02 ? `<circle cx="${x}" cy="${y}" r="${rr}" fill="${col}" opacity="${Math.min(0.85, 0.6 * k)}" filter="url(#pw-blur)" pointer-events="none"/>` : '');
const op = (kind, inner) => `<g data-op="${kind}" class="pw-op">${inner}</g>`;
const lcd = (x, y, w, h, txt, size = 4.2, blue = false) => `${r(x, y, w, h, blue ? 'url(#pw-lcdb)' : 'url(#pw-lcd)', `rx="1" stroke="#0006" stroke-width=".4"`)}${t(x + w / 2, y + h / 2 + size * 0.36, txt, size, blue ? '#7fd4ff' : '#1d2b17', 'middle', 600, 'font-family="Consolas,monospace"')}`;

// ------------------------------------------------------------------ DIN modular body
function dinBody(w, h, fill = 'url(#pw-wht)', face = 'url(#pw-wht2)') {
  const fh = Math.min(48, h * 0.52);
  return `${r(-w / 2, -h / 2, w, h, fill, 'rx="1.6" stroke="#0004" stroke-width=".4"')}
    ${r(-w / 2 + 0.6, -h / 2 + 14, w - 1.2, 1, '#0000000d')}${r(-w / 2 + 0.6, h / 2 - 15, w - 1.2, 1, '#0000000d')}
    ${r(-w / 2 + 0.8, -fh / 2, w - 1.6, fh, face, 'rx="1.2" stroke="#0002" stroke-width=".3"')}`;
}
// a toggle lever in a slot (up = on)
function lever(x, y, on, col = '#2b2e33', wide = 8) {
  const ly = on ? y - 7 : y + 7;
  return `${r(x - wide / 2 - 1, y - 11, wide + 2, 22, '#0000002a', 'rx="1.5"')}${r(x - wide / 2, ly - 4, wide, 8, col, 'rx="1.4" stroke="#0006" stroke-width=".3"')}${r(x - wide / 2 + 1, ly - 3.2, wide - 2, 1.2, '#ffffff33', 'rx=".6"')}`;
}
const flag = (x, y, on, trip) => r(x - 2.5, y - 1.6, 5, 3.2, trip ? '#e03a2f' : on ? '#d63a2c' : '#2fa648', 'rx=".6" stroke="#0005" stroke-width=".25"');

// ------------------------------------------------------------------ realistic art per type
const ART = {};

ART.mcb = (p, s, w, h) => {
  const n = nPoles(p.poles), on = !!p.on && !s.trip;
  let o = dinBody(w, h);
  for (let i = 0; i < n; i++) { const x = -w / 2 + 9 + i * 18; o += op('toggle', lever(x, -4, on, p.lock ? '#d42b23' : '#2b2e33')) + flag(x, 13, on, s.trip); }
  o += t(0, -18, `${p.curve}${p.In}`, 5.2, '#1d2024', 'middle', 700) + t(0, 20.5, `${p.icn * 1000}`, 2.6, '#4a4f56') + t(0, 23.5, BRAND, 2.2, '#8a9098', 'middle', 700);
  if (p.lock) o += `<path d="M-4 -22 a4 4 0 0 1 8 0 v3" fill="none" stroke="#d42b23" stroke-width="1.2"/>${r(-5, -19.5, 10, 6, '#d42b23', 'rx="1"')}`;
  return o;
};
ART.rcbo = (p, s, w, h) => {
  const on = !!p.on && !s.trip;
  return dinBody(w, h) + op('toggle', lever(0, -2, on)) + flag(-4.5, 13, on, s.trip) + op('test', `${c(4.5, 13, 2.4, '#f2c21b', 'stroke="#0005" stroke-width=".3"')}${t(4.5, 14.3, 'T', 2.8, '#333')}`)
    + t(0, -18, `${p.curve}${p.In}`, 4.6, '#1d2024', 'middle', 700) + t(0, 19.8, `${p.idn}mA`, 2.6, '#2457c5', 'middle', 700) + r(-w / 2 + 0.8, 22, w - 1.6, 1.4, '#2366c9');
};
ART.rcd = (p, s, w, h) => {
  const on = !!p.on && !s.trip;
  return dinBody(w, h) + op('toggle', lever(-w / 4, -3, on, '#2b2e33', 10)) + flag(-w / 4, 14, on, s.trip)
    + op('test', `${c(w / 4, 8, 3.2, '#f2c21b', 'stroke="#0005" stroke-width=".3"')}${t(w / 4, 9.6, 'T', 3.6, '#333', 'middle', 800)}`)
    + t(w / 4, -12, `${p.In}A`, 4, '#1d2024', 'middle', 700) + t(w / 4, -6, `${p.idn}mA`, 3.6, '#2457c5', 'middle', 700) + t(w / 4, 20, `Type ${p.rtype}${/S/.test(p.delay) ? ' S' : ''}`, 2.6, '#4a4f56')
    + (s.res > 0.0005 ? t(-w / 4, 22, `${f1(s.res * 1000)} mA`, 2.4, '#b8860b') : '');
};
ART.isolator = (p, s, w, h) => {
  const on = !!p.on && !p.lock;
  if (p.style === 'rotary' || p.style === 'pv dc') {
    const pv = p.style === 'pv dc';
    return dinBody(w, h, pv ? 'url(#pw-dk)' : 'url(#pw-wht)', pv ? '#2b2f34' : 'url(#pw-yel)') + op('toggle', `${c(0, 0, Math.min(w / 2 - 2, 16), pv ? '#1d1f22' : '#f2c21b', 'stroke="#0006" stroke-width=".4"')}<g transform="rotate(${on ? 0 : -90})">${r(-3, -15, 6, 30, '#d42b23', 'rx="2.5" stroke="#0006" stroke-width=".4"')}${r(-1, -13, 2, 6, '#ffffff55', 'rx="1"')}</g>`)
      + t(0, -19, on ? 'I ON' : '0 OFF', 3.2, pv ? '#eee' : '#222') + t(0, 22, pv ? `DC ${p.In}A 1000V` : `${p.In}A`, 2.6, pv ? '#ccc' : '#333') + (p.lock ? `${r(6, 8, 8, 6, '#d42b23', 'rx="1"')}<path d="M7.5 8 a2.5 2.5 0 0 1 5 0" fill="none" stroke="#d42b23" stroke-width="1"/>` : '');
  }
  return dinBody(w, h) + op('toggle', `${r(-w / 2 + 3, (on ? -14 : 2), w - 6, 12, p.lock ? '#d42b23' : '#c7302a', 'rx="1.6" stroke="#0006" stroke-width=".3"')}${r(-w / 2 + 4, (on ? -13 : 3), w - 8, 2, '#ffffff40', 'rx="1"')}`)
    + t(0, 20, `${p.In}A`, 3.2, '#333') + t(0, -18, on ? 'I' : 'O', 3.4, '#333', 'middle', 800);
};
ART.fuse = (p, s, w, h) => {
  const n = nPoles(p.poles), nh = String(p.size).startsWith('NH'), pw = w / n;
  let o = dinBody(w, h, nh ? 'url(#pw-dk)' : 'url(#pw-wht)', nh ? '#2c3035' : 'url(#pw-wht2)');
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + pw / 2 + i * pw, bl = s.blown?.[i];
    o += op('toggle', `<g transform="translate(${x} 0) ${p.on ? '' : 'rotate(-18 0 18)'}">${r(-pw / 2 + 2, -18, pw - 4, 36, nh ? '#b7bcc2' : '#e8e6df', 'rx="2" stroke="#0005" stroke-width=".35"')}${r(-pw / 4, -9, pw / 2, 18, nh ? '#f4f1e8' : '#d9d6cc', 'rx="1"')}${c(0, 0, 1.6, bl ? '#e03a2f' : '#d9d6cc', 'stroke="#0004" stroke-width=".2"')}</g>`);
  }
  return o + t(0, h / 2 - 15, `${p.In}A ${p.ftype}`, 3, nh ? '#eee' : '#333') + t(0, -h / 2 + 18, p.size, 2.6, nh ? '#ccc' : '#555');
};
ART.mccb = (p, s, w, h) => {
  const on = !!p.on && !s.trip, Ir = (+p.frame || 160) * (+p.ir || 1);
  return `${r(-w / 2, -h / 2, w, h, 'url(#pw-dk)', 'rx="3" stroke="#000" stroke-width=".5"')}${r(-w / 2 + 8, -h / 2 + 24, w - 16, h - 48, '#2f3338', 'rx="2"')}
    ${op('toggle', `${r(-9, -26, 18, 52, '#1a1c1f', 'rx="2"')}${r(-7, s.trip ? -7 : on ? -24 : 10, 14, 16, s.trip ? '#9aa0a6' : '#e8e9ea', 'rx="2" stroke="#0007" stroke-width=".4"')}`)}
    ${t(0, -32, on ? 'I ON' : s.trip ? 'TRIPPED' : 'O OFF', 4, s.trip ? '#ff6b5c' : '#e8e8e8')}
    ${c(-w / 2 + 20, 38, 5, 'url(#pw-chrome)')}${c(w / 2 - 20, 38, 5, 'url(#pw-chrome)')}${t(-w / 2 + 20, 50, `Ir ${Ir.toFixed(0)}A`, 3, '#ddd')}${t(w / 2 - 20, 50, `Isd ${p.isd}×`, 3, '#ddd')}
    ${t(0, h / 2 - 30, `${BRAND} ${p.frame}A`, 4, '#cfd3d7', 'middle', 700)}${t(0, h / 2 - 25, `Icu ${p.icn} kA`, 3, '#aab')}${op('test', `${r(w / 2 - 22, -h / 2 + 30, 12, 6, '#d4d6d8', 'rx="1"')}${t(w / 2 - 16, -h / 2 + 34.4, 'PUSH', 2.4, '#333')}`)}`;
};
ART.mpcb = (p, s, w, h) => {
  const on = !!p.on && !s.trip;
  return dinBody(w, h, 'url(#pw-gry)', '#b7bcc1') + op('toggle', `${c(-4, -4, 12, 'url(#pw-knob)', 'stroke="#000" stroke-width=".4"')}<g transform="translate(-4 -4) rotate(${on ? 0 : s.trip ? -45 : -90})">${r(-2.2, -11, 4.4, 22, '#111', 'rx="2"')}${r(-1, -10, 2, 5, on ? '#2fa648' : '#d42b23')}</g>`)
    + c(13, 10, 5, '#2366c9', 'stroke="#0006" stroke-width=".3"') + `<path d="M13 10 l0 -4" stroke="#fff" stroke-width="1"/>` + t(13, 19, `${p.ie}A`, 2.8, '#111', 'middle', 700) + t(-4, 16, p.range + ' A', 2.6, '#222')
    + t(-4, -19, s.trip ? 'TRIP' : on ? 'I' : 'O', 3, s.trip ? '#d42b23' : '#222', 'middle', 800);
};
ART.olr = (p, s, w, h) => {
  return `${r(-w / 2, -h / 2 + 6, w, h - 12, 'url(#pw-gry)', 'rx="2" stroke="#0005" stroke-width=".4"')}${r(-w / 2 + 2, -4, w - 4, 20, '#b7bcc1', 'rx="1.5"')}
    ${c(-10, 6, 5, '#2366c9', 'stroke="#0006" stroke-width=".3"')}<path d="M-10 6 l2.5 -4" stroke="#fff" stroke-width="1"/>${t(-10, 15, `${p.ie}A`, 2.8, '#111', 'middle', 700)}
    ${op('reset', `${c(8, 5, 4.2, '#2366c9', 'stroke="#0006" stroke-width=".3"')}${t(8, 6.4, 'R', 3.2, '#fff', 'middle', 800)}`)}${c(18, 5, 2, s.trip ? '#f2c21b' : '#5a6068')}
    ${t(0, -h / 2 + 12, p.range + ' A', 2.6, '#222')}${t(8, 15, p.reset === 'auto' ? 'A' : 'H', 2.6, '#333')}`;
};
ART.contactor = (p, s, w, h) => {
  const on = s.en && !s.blocked, big = +p.amps > 40, cv = coilOf(p.coil);
  return `${r(-w / 2, -h / 2, w, h, 'url(#pw-gry)', 'rx="2.4" stroke="#0005" stroke-width=".4"')}${r(-w / 2 + 4, -h / 2 + 10, w - 8, h - 20, '#c4c8cc', 'rx="2"')}
    ${r(-w / 2 + 4, -h / 2 + 2, w - 8, 6, '#9aa0a6', 'rx="1"')}${r(-w / 2 + 4, h / 2 - 8, w - 8, 6, '#9aa0a6', 'rx="1"')}
    ${r(-7, on ? -4 : -9, 14, 10, '#2e3237', 'rx="1.2"')}${r(-6, on ? -3 : -8, 12, 2, on ? '#ff9a2c' : '#666', 'rx=".6"')}${r(-9, -11, 18, 20, 'none', 'rx="1.5" stroke="#5d6369" stroke-width=".6"')}
    ${t(0, -14, p.name, 3.6, '#1d2024', 'middle', 800)}${t(0, 15, `${p.amps}A AC-3`, 2.8, '#333')}${t(0, 19.5, cv.v + (cv.dc ? 'V DC' : 'V AC'), 2.6, cv.dc ? '#1d3c8f' : '#7a1d17', 'middle', 700)}
    ${s.buzz ? t(0, -20, '≈ buzz', 2.6, '#d42b23') : ''}${big ? t(0, 24, BRAND, 2.2, '#5a6068', 'middle', 800) : ''}`;
};
ART.modcont = (p, s, w, h) => {
  const on = p.override === 'on' || (p.override !== 'off' && s.en);
  return dinBody(w, h) + op('override', `${r(-4, -10, 8, 14, '#2b2e33', 'rx="1"')}${r(-3, p.override === 'on' ? -9 : p.override === 'off' ? -1 : -5, 6, 4, '#ddd', 'rx=".8"')}`) + led(0, 12, on, '#ff9a2c', 1.6)
    + t(0, -18, `${p.amps}A`, 3.6, '#222', 'middle', 700) + t(0, 19.5, p.override === 'auto' ? 'AUTO' : p.override.toUpperCase(), 2.4, '#555');
};
ART.relay = (p, s, w, h) => `${r(-w / 2, -h / 2 + 8, w, h - 16, '#3a3e44', 'rx="1.2"')}${r(-w / 2 + 1, -24, w - 2, 44, '#cfe3ff55', 'rx="1.5" stroke="#9bb8d9" stroke-width=".5"')}
  ${r(-5, -18, 10, 12, '#2c6fd1', 'rx="1"')}${r(-6, -2, 12, 9, '#f0f0f0', 'rx=".8"')}${led(0, 13, s.en, '#ff3b30', 1.3)}${t(0, -27, coilOf(p.coil).v + 'V', 2.4, '#ddd')}${t(0, 24, p.name, 2.4, '#eee')}`;
ART.impulse = (p, s, w, h) => dinBody(w, h) + op('toggle', lever(0, -3, !!s.on, '#3b3f45', 9)) + t(0, -18, 'IMP', 3, '#333', 'middle', 700) + t(0, 16, s.on ? 'ON' : 'OFF', 2.6, s.on ? '#c56b00' : '#555');
ART.ssr = (p, s, w, h) => `${r(-w / 2, -h / 2 + 6, w, h - 12, '#1e2125', 'rx="1.5"')}${Array.from({ length: 7 }, (_, i) => r(-w / 2 + 1, -h / 2 + 10 + i * 9, w - 2, 4, '#2e3237')).join('')}${led(0, -12, s.on, '#ff3b30', 1.3)}${t(0, 30, `${p.amps}A`, 2.8, '#ddd')}${t(0, 2, 'SSR', 3, '#ddd', 'middle', 800)}`;
const dial = (x, y, rr, ang, col = '#e9ecef', ptr = '#d42b23') => `${c(x, y, rr, col, 'stroke="#0006" stroke-width=".35"')}<g transform="translate(${x} ${y}) rotate(${ang})">${r(-0.5, -rr + 0.6, 1, rr - 0.6, ptr)}</g>`;
ART.timer = (p, s, w, h) => dinBody(w, h) + dial(0, -8, 5.5, -120 + Math.min(1, Math.log10(1 + +p.t) / 3.6) * 240) + t(0, 3, `${p.t}s`, 2.8, '#222', 'middle', 700)
  + led(-4, 12, s.pw, '#33d457', 1.2) + led(4, 12, s.out ?? s.en, '#ffae1a', 1.2) + t(0, -18, p.fn === 'star-delta' ? 'Y-Δ' : p.fn.replace('-delay', ''), 2.6, '#333', 'middle', 700);
ART.timeswitch = (p, s, w, h, o = {}) => dinBody(w, h) + lcd(-w / 2 + 3, -14, w - 6, 11, `${String(Math.floor(o.hour ?? 12)).padStart(2, '0')}:${String(Math.floor(((o.hour ?? 12) % 1) * 60)).padStart(2, '0')}`, 5) + led(-8, 8, s.out, '#ffae1a', 1.3) + t(4, 9.3, s.out ? 'ON' : 'OFF', 3, '#333') + t(0, 18, `${p.on}h–${p.off}h`, 2.8, '#555');
ART.twilight = (p, s, w, h) => dinBody(w, h) + dial(0, -8, 5.5, -100) + t(0, 3, `${p.lux}`, 2.6, '#222') + led(0, 12, s.out, '#ffae1a', 1.3) + t(0, -18, '☾ LUX', 2.6, '#333');
ART.stair = (p, s, w, h) => dinBody(w, h) + dial(0, -8, 5.5, -120 + Math.min(1, +p.t / 600) * 240) + t(0, 3, `${p.t}s`, 2.6, '#222') + led(0, 12, s.out, '#ffae1a', 1.3) + t(0, -18, 'STAIR', 2.6, '#333');
ART.thermostat = (p, s, w, h) => dinBody(w, h, 'url(#pw-gry)', '#c3c7cb') + dial(0, -2, 6, -135 + +p.set / 60 * 270, '#d42b23', '#fff') + t(0, 10, `${p.set}°C`, 2.6, '#111', 'middle', 700);
ART.phrelay = (p, s, w, h) => dinBody(w, h) + led(-8, -10, s.ok !== undefined, '#33d457', 1.4) + led(8, -10, s.ok, '#ffae1a', 1.4) + t(-8, -5, 'U', 2.4, '#333') + t(8, -5, 'R', 2.4, '#333')
  + dial(0, 7, 4.2, 30) + t(0, 18, s.why && s.why !== 'OK' ? s.why : 'L1 L2 L3', 2.2, s.why && s.why !== 'OK' ? '#d42b23' : '#555');
ART.spd = (p, s, w, h) => {
  const pv = p.kind === 'PV DC', n = pv ? 2 : nPoles(p.poles), bad = /red/.test(p.status), pw = w / n;
  let o = dinBody(w, h, 'url(#pw-gry)', '#c6cace');
  for (let i = 0; i < n; i++) { const x = -w / 2 + pw / 2 + i * pw; o += r(x - pw / 2 + 1.5, -20, pw - 3, 40, '#e9ebed', 'rx="1.5" stroke="#0004" stroke-width=".3"') + r(x - 3, -12, 6, 5, bad ? '#e03a2f' : '#2fa648', 'rx=".6"'); }
  return o + t(0, 16, p.kind, 2.6, '#222', 'middle', 700);
};
ART.meter = (p, s, w, h) => dinBody(w, h) + lcd(-w / 2 + 3, -16, w - 6, 12, `${f1(s.imp || 0, 2).padStart(8, '0')}`, w > 40 ? 5 : 3.8) + t(-w / 2 + 4, -18.5, 'kWh', 2.4, '#333', 'start')
  + led(w / 2 - 6, 4, (s.P || 0) > 5 && Math.floor((s.imp || 0) * 1000) % 2 === 0, '#ff3b30', 1.2) + t(0, 6, (s.P || 0) ? `${f1(Math.abs(s.P) / 1000, 2)} kW ${s.P < 0 ? '↑' : ''}` : '', 3, '#333') + t(0, 18, `1000 imp/kWh · ${p.max}A`, 2.2, '#666');
ART.psu = (p, s, w, h) => `${r(-w / 2, -h / 2, w, h, 'url(#pw-gry)', 'rx="2" stroke="#0005" stroke-width=".4"')}${r(-w / 2 + 3, -h / 2 + 12, w - 6, h - 24, '#d0d4d8', 'rx="1.5"')}
  ${Array.from({ length: 6 }, (_, i) => r(-w / 2 + 6, -h / 2 + 15 + i * 3, w - 12, 1.4, '#9aa0a6', 'rx=".7"')).join('')}
  ${t(0, 4, `${p.vout}V ${p.amps}A`, 4.2, '#1d2024', 'middle', 800)}${led(-8, 14, s.ok, '#33d457', 1.4)}${t(-2, 15.4, 'DC OK', 2.6, '#333', 'start')}${dial(14, 14, 2.6, 20, '#fff', '#333')}${t(0, -h / 2 + 10, `${BRAND} PSU`, 2.6, '#333', 'middle', 700)}
  ${s.cl ? t(0, 25, 'OVERLOAD', 2.8, '#d42b23', 'middle', 800) : ''}`;
ART.plc = (p, s, w, h) => {
  const inp = s.in || [], m = s.mem || {};
  let o = dinBody(w, h, 'url(#pw-gry)', '#c9cdd1') + r(-w / 2 + 4, -18, w - 22, 18, 'url(#pw-lcd)', 'rx="1" stroke="#0006" stroke-width=".4"');
  o += t(-w / 2 + 6, -12.5, 'I ' + Array.from({ length: 8 }, (_, i) => (inp[i] ? '■' : '·')).join(''), 3.4, '#1d2b17', 'start', 600, 'font-family="Consolas,monospace"');
  o += t(-w / 2 + 6, -5, 'Q ' + [1, 2, 3, 4].map((i) => (m['Q' + i] ? '■' : '·')).join(' '), 3.4, '#1d2b17', 'start', 600, 'font-family="Consolas,monospace"');
  o += [0, 1, 2, 3].map((i) => r(w / 2 - 15 + (i % 2) * 6, -17 + Math.floor(i / 2) * 7, 5, 5, '#5a6068', 'rx="1"')).join('');
  o += t(0, 10, `${BRAND} LOGIC 12/24RC`, 2.6, '#222', 'middle', 700) + led(-w / 2 + 7, 17, s.pw, '#33d457', 1.2) + t(-w / 2 + 10, 18, s.err ? 'ERR' : 'RUN', 2.4, s.err ? '#d42b23' : '#333', 'start');
  return o;
};
ART.comb = (p, s, w, h) => `${r(-w / 2, -h / 2, w, h, '#f2c21b', 'rx="1.5" stroke="#9a7a00" stroke-width=".4"')}${r(-w / 2 + 1, -1.5, w - 2, 3, 'url(#pw-cu)', 'rx=".8"')}${t(0, 4.2, `${p.ways}× ${+p.phases === 3 ? '3P' : '1P'} ${p.In}A`, 2.6, '#5a4300')}`;
ART.tb = (p, s, w, h) => {
  const col = p.kind === 'neutral (blue)' ? '#2c6fd1' : p.kind === 'earth (PE)' ? '#3aa846' : p.kind === 'fuse 5×20' ? '#2b2e33' : p.kind === 'disconnect' ? '#ff8a1a' : '#9aa0a6';
  let o = `${r(-w / 2, -h / 2, w, h, col, 'rx=".8" stroke="#0006" stroke-width=".3"')}${r(-w / 2 + 0.6, -6, w - 1.2, 12, '#ffffff30')}`;
  if (p.kind === 'earth (PE)') o += r(-w / 2, -h / 2 + 12, w, h - 24, 'none', 'stroke="#f2d21b" stroke-width="1.2" stroke-dasharray="3 3"');
  if (p.kind === 'fuse 5×20' || p.kind === 'disconnect') o += op('toggle', r(-w / 2 + 0.5, p.on === false ? -2 : -10, w - 1, 12, p.kind === 'fuse 5×20' ? '#3a3e44' : '#ffb04d', 'rx=".6" stroke="#0007" stroke-width=".3"')) + (s.blown?.[0] ? c(0, -4, 1, '#ff3b30') : '');
  return o + t(0, 3, p.name.replace(/^X\d*[:.]?/, '') || '', 2.2, '#fff');
};
ART.tstrip = (p, s, w, h) => {
  const col = p.kind === 'neutral (blue)' ? '#2c6fd1' : p.kind === 'earth (PE)' ? '#3aa846' : '#9aa0a6';
  let o = r(-w / 2, -h / 2, w, h, '#6d7378', 'rx="1"');
  for (let i = 0; i < p.ways; i++) { const x = -p.ways * 2.6 + i * 5.2; o += r(x + 0.25, -h / 2 + 0.5, 4.7, h - 1, col, 'stroke="#0005" stroke-width=".25"') + t(x + 2.6, 2, `${i + 1}`, 2.2, '#fff'); }
  return o + r(-w / 2, -h / 2, 2, h, '#3a3e44') + r(w / 2 - 2, -h / 2, 2, h, '#3a3e44');
};
ART.busbar = (p, s, w, h) => {
  let o = r(-w / 2, -h / 2, w, h, '#2b2e3322', 'rx="2" stroke="#0003" stroke-width=".4"');
  ['L1', 'L2', 'L3', 'N'].forEach((n, j) => { const y = -33 + j * 22; o += r(-w / 2 + 6, y - 3.5, w - 12, 7, n === 'N' ? 'url(#pw-brass)' : 'url(#pw-cu)', 'rx="1" stroke="#0005" stroke-width=".3"') + t(-w / 2 + 4, y + 1.4, n, 3, '#333', 'end', 800); });
  for (const x of [-w / 2 + 12, w / 2 - 12]) o += r(x - 4, -h / 2 + 2, 8, h - 4, '#c94b2a', 'rx="1.5" opacity=".9"');
  return o + r(-w / 2 + 2, -h / 2 + 1, w - 4, h - 2, '#dff1ff22', 'rx="2" stroke="#9bb8d955" stroke-width=".6"') + t(0, h / 2 + 4, `${p.In} A busbar`, 3, '#444');
};
ART.nbar = (p, s, w, h) => `${r(-w / 2, -h / 2 + 4, 6, h - 8, '#2c6fd1', 'rx="1"')}${r(w / 2 - 6, -h / 2 + 4, 6, h - 8, '#2c6fd1', 'rx="1"')}${r(-w / 2 + 4, -4, w - 8, 8, 'url(#pw-brass)', 'rx="1" stroke="#0005" stroke-width=".3"')}`;
ART.ebar = (p, s, w, h) => `${r(-w / 2, -h / 2 + 4, 6, h - 8, '#3aa846', 'rx="1"')}${r(w / 2 - 6, -h / 2 + 4, 6, h - 8, '#3aa846', 'rx="1"')}${r(-w / 2 + 4, -4, w - 8, 8, 'url(#pw-brass)', 'rx="1" stroke="#0005" stroke-width=".3"')}${t(w / 2 - 3, -6, '⏚', 4, '#2a7d33')}`;

// ----- plate devices
ART.changeover = (p, s, w, h) => {
  const ang = [0, -60, 60][+p.pos || 0];
  return `${r(-w / 2, -h / 2 + 10, w, h - 20, 'url(#pw-gry)', 'rx="3" stroke="#0005" stroke-width=".4"')}${c(0, 0, 30, '#f2c21b', 'stroke="#0005" stroke-width=".4"')}
    ${t(-22, -22, 'I', 6, '#222', 'middle', 800)}${t(0, -32, '0', 5, '#222', 'middle', 800)}${t(22, -22, 'II', 6, '#222', 'middle', 800)}
    ${op('cycle', `<g transform="rotate(${ang})">${r(-5, -26, 10, 52, '#d42b23', 'rx="4" stroke="#0007" stroke-width=".5"')}${r(-2, -24, 4, 10, '#ffffff55', 'rx="2"')}</g>${c(0, 0, 6, '#b02018')}`)}
    ${t(-36, h / 2 - 16, 'MAINS', 3, '#222')}${t(36, h / 2 - 16, 'GEN', 3, '#222')}${t(0, h / 2 - 15, `${p.In}A`, 3, '#222')}`;
};
ART.ats = (p, s, w, h) => `${r(-w / 2, -h / 2 + 8, w, h - 16, 'url(#pw-gry)', 'rx="3" stroke="#0005" stroke-width=".4"')}${r(-w / 2 + 10, -h / 2 + 20, w - 20, 46, '#30353b', 'rx="2"')}
  ${lcd(-w / 2 + 16, -h / 2 + 26, w - 32, 14, (s.status || 'ATS').slice(0, 26), 3.6, true)}
  ${led(-50, -h / 2 + 52, s.mainsOk, '#33d457', 1.8)}${t(-50, -h / 2 + 60, 'MAINS', 2.8, '#ddd')}${led(-15, -h / 2 + 52, s.src === 1, '#ffae1a', 1.8)}${t(-15, -h / 2 + 60, 'ON I', 2.8, '#ddd')}
  ${led(15, -h / 2 + 52, s.src === 2, '#ffae1a', 1.8)}${t(15, -h / 2 + 60, 'ON II', 2.8, '#ddd')}${led(50, -h / 2 + 52, s.genOk, '#33d457', 1.8)}${t(50, -h / 2 + 60, 'GEN', 2.8, '#ddd')}
  <g transform="translate(0 22)">${r(-40, -12, 80, 24, '#c4c8cc', 'rx="3"')}${r(s.src === 2 ? 6 : s.src === 1 ? -34 : -14, -8, 28, 16, '#2b2e33', 'rx="2"')}${t(-26, 18, 'I', 4, '#222', 'middle', 800)}${t(0, 18, '0', 4, '#222', 'middle', 800)}${t(26, 18, 'II', 4, '#222', 'middle', 800)}</g>
  ${t(0, h / 2 - 14, `${BRAND} ATS ${p.In}A`, 3.2, '#222', 'middle', 700)}`;
ART.vfd = (p, s, w, h) => `${r(-w / 2, -h / 2 + 8, w, h - 16, 'url(#pw-dk)', 'rx="4" stroke="#000" stroke-width=".5"')}${r(-w / 2 + 6, -h / 2 + 14, w - 12, 18, '#2a2e33', 'rx="2"')}
  ${Array.from({ length: 5 }, (_, i) => r(-w / 2 + 10, -h / 2 + 17 + i * 3, w - 20, 1.4, '#16181b', 'rx=".7"')).join('')}
  ${r(-w / 2 + 14, -40, w - 28, 64, '#3b4047', 'rx="4"')}${lcd(-w / 2 + 20, -34, w - 40, 16, `${f1(s.f || 0)} Hz`, 6, true)}${t(0, -10, `${f1(s.I || 0)} A  ${s.run ? (/REV/i.test(s.status || '') ? 'REV' : 'FWD') : 'STOP'}`, 3.6, '#bfe6ff', 'middle', 600, 'font-family="Consolas,monospace"')}
  ${op('run', `${c(-14, 8, 6, '#1f9d45', 'stroke="#0007" stroke-width=".4"')}${t(-14, 9.5, 'RUN', 2.6, '#fff', 'middle', 800)}`)}${op('stop', `${c(14, 8, 6, '#d42b23', 'stroke="#0007" stroke-width=".4"')}${t(14, 9.5, 'STOP', 2.4, '#fff', 'middle', 800)}`)}
  ${led(-w / 2 + 20, 36, s.run, '#33d457', 1.6)}${t(-w / 2 + 24, 37.2, 'RUN', 3, '#ccc', 'start')}${led(-w / 2 + 20, 44, !!s.fault, '#ff3b30', 1.6)}${t(-w / 2 + 24, 45.2, s.fault ? 'FAULT' : 'READY', 3, '#ccc', 'start')}
  ${t(0, 62, `${BRAND} DRIVE ${p.kw} kW`, 3.8, '#e8e8e8', 'middle', 700)}${t(0, 68, +p.inph === 1 ? '1~230V → 3~230V' : '3~400V', 3, '#aaa')}`;
ART.soft = (p, s, w, h) => `${r(-w / 2, -h / 2 + 8, w, h - 16, 'url(#pw-gry)', 'rx="3" stroke="#0005" stroke-width=".4"')}${r(-w / 2 + 8, -40, w - 16, 70, '#30353b', 'rx="3"')}
  ${dial(-18, -20, 7, -120 + +p.ramp / 30 * 240, '#e9ecef')}${t(-18, -8, `${p.ramp}s`, 3, '#eee')}${dial(18, -20, 7, -120 + (+p.v0 - 20) / 60 * 240, '#e9ecef')}${t(18, -8, `${p.v0}%`, 3, '#eee')}
  ${led(-18, 12, (s.r || 0) > 0, '#33d457', 1.8)}${t(-18, 20, 'ON', 2.8, '#ccc')}${led(0, 12, (s.r || 0) > 0 && !s.byp, '#ffae1a', 1.8)}${t(0, 20, 'RAMP', 2.8, '#ccc')}${led(18, 12, s.byp, '#33d457', 1.8)}${t(18, 20, 'BYPASS', 2.6, '#ccc')}
  ${t(0, 46, `${BRAND} SOFT ${p.kw} kW`, 3.4, '#222', 'middle', 700)}`;
ART.capbank = (p, s, w, h) => `${r(-w / 2, -h / 2 + 8, w, h - 16, '#d0d4d8', 'rx="3"')}${[-20, 0, 20].map((x) => `${r(x - 8, -40, 16, 70, 'url(#pw-chrome)', 'rx="7"')}${r(x - 8, -40, 16, 8, '#2b2e33', 'rx="3"')}`).join('')}${t(0, 46, `${p.kvar} kvar ${p.volts}V`, 3.4, '#222', 'middle', 700)}`;
ART.xfmr1 = (p, s, w, h) => `${r(-w / 2, -h / 2 + 4, w, h - 8, '#6b7076', 'rx="2"')}${Array.from({ length: 10 }, (_, i) => r(-w / 2 + 2, -h / 2 + 6 + i * 7.3, w - 4, 1, '#585c61')).join('')}
  ${r(-w / 2 + 16, -h / 2 + 12, w - 32, h - 24, 'url(#pw-cu)', 'rx="5" stroke="#6a3712" stroke-width=".5"')}${r(-w / 2 + 16, -10, w - 32, 20, '#f4ecd4', 'rx="1"')}
  ${t(0, -3, `${p.vp} / ${p.vs} V`, 4.2, '#222', 'middle', 800)}${t(0, 4, `${p.va} VA`, 3.6, '#333')}${s.load > 1.05 ? t(0, h / 2 - 2, `${f1(s.load * 100, 0)} % LOAD`, 3, '#d42b23', 'middle', 800) : ''}`;
ART.mppt = (p, s, w, h) => `${r(-w / 2, -h / 2, w, h, '#1f4f99', 'rx="5" stroke="#0006" stroke-width=".5"')}${Array.from({ length: 8 }, (_, i) => r(-w / 2 + 4 + i * 12, -h / 2 + 4, 6, 26, '#173d78', 'rx="2"')).join('')}
  ${lcd(-w / 2 + 14, -18, w - 28, 22, '', 3, true)}${t(0, -10, `PV ${f1(s.vset || 0, 0)}V`, 3.6, '#7fd4ff', 'middle', 600, 'font-family="Consolas,monospace"')}${t(0, -2, `BAT ${f1(s.vbat || 0)}V ${f1(s.ichg || 0)}A`, 3.6, '#7fd4ff', 'middle', 600, 'font-family="Consolas,monospace"')}
  ${t(0, 18, `${BRAND} MPPT ${p.vpv}/${p.amps}`, 3.6, '#fff', 'middle', 700)}${t(0, 26, s.status || '', 3, '#cfe2ff')}`;
ART.offinv = (p, s, w, h) => `${r(-w / 2, -h / 2, w, h, 'url(#pw-wht)', 'rx="5" stroke="#0005" stroke-width=".5"')}${r(-w / 2, -h / 2, w, 22, '#ee7f1a', 'rx="5"')}${t(0, -h / 2 + 14, `${BRAND} OFF-GRID`, 4, '#fff', 'middle', 800)}
  ${lcd(-w / 2 + 14, -30, w - 28, 26, '', 3, true)}${t(0, -20, `${f1((s.pac || 0) / 1000, 2)} kW out`, 4, '#7fd4ff', 'middle', 600, 'font-family="Consolas,monospace"')}${t(0, -11, `DC ${f1(s.vdc || 0)} V`, 3.6, '#7fd4ff', 'middle', 600, 'font-family="Consolas,monospace"')}
  ${led(-20, 10, s.on, '#33d457', 2)}${t(-20, 18, 'INV', 3, '#333')}${led(0, 10, !!(s.trip || s.ol), '#ff3b30', 2)}${t(0, 18, 'FAULT', 3, '#333')}${op('toggle', `${r(14, 6, 14, 8, p.on === false ? '#888' : '#2fa648', 'rx="4"')}${c(p.on === false ? 18 : 24, 10, 3, '#fff')}`)}
  ${t(0, 40, `${p.kw} kW · ${p.vdc} V DC`, 3.6, '#333', 'middle', 700)}${t(0, 48, s.status || '', 3, '#555')}`;

// ----- door devices (22 mm)
const bezel = (rr) => `${c(0, 0, rr + 2.2, 'url(#pw-chrome)', 'stroke="#0006" stroke-width=".4"')}${c(0, 0, rr + 0.6, '#1d1f22')}`;
const legend = (y, txt, w = 28) => (txt ? `${r(-w / 2, y - 3.6, w, 6.2, '#1b1c1e', 'rx="1"')}${t(0, y + 0.9, String(txt).slice(0, 12), 3.2, '#f2f2f2', 'middle', 700)}` : '');
ART.pb = (p, s, w, h, o) => {
  const col = PB_COLS[p.col] || '#1f9d45', down = o.pressed, lit = p.lit && s.lit > 0.2;
  return `${bezel(10)}${op('press', `${c(0, 0, down ? 8.6 : 9.4, col, 'stroke="#0007" stroke-width=".4"')}${c(-2.5, -2.8, down ? 2 : 3, '#ffffff', 'opacity=".35"')}${lit ? glow(0, 0, 13, col, s.lit) : ''}`)}${legend(15.5, p.text)}`;
};
ART.estop = (p, s, w, h) => `${c(0, 0, 21, 'url(#pw-yel)', 'stroke="#0005" stroke-width=".4"')}${t(0, -14.5, 'EMERGENCY', 2.8, '#222', 'middle', 800)}${t(0, 18.5, 'STOP', 3.4, '#222', 'middle', 800)}
  ${op('estop', `${c(0, 0, p.down ? 12.4 : 13.6, '#c3170f', 'stroke="#5a0703" stroke-width=".6"')}${c(-3.5, -4, 5, '#ff6b5c', 'opacity=".5"')}${p.down ? '' : `<path d="M-6 0 a6 6 0 0 1 12 0" fill="none" stroke="#fff" stroke-width=".8" opacity=".7"/>${t(0, 4, '↻', 4, '#fff', 'middle', 700)}`}`)}`;
ART.selector = (p, s, w, h) => {
  const three = +p.pos === 3, at = +p.at || 0, ang = three ? [-45, 0, 45][at] : [-45, 45][Math.min(1, at)];
  const lbl = three ? ['HAND', 'OFF', 'AUTO'] : ['0', 'I'];
  return `${bezel(10)}${op('cycle', `${c(0, 0, 9, p.key ? 'url(#pw-chrome)' : '#1d1f22')}<g transform="rotate(${ang})">${p.key ? r(-1.2, -6, 2.4, 12, '#333', 'rx="1"') : r(-2.6, -9, 5.2, 18, '#2c2f33', 'rx="2.4" stroke="#000" stroke-width=".4"')}${r(-0.6, -8, 1.2, 4, '#fff')}</g>`)}
    ${three ? `${t(-13, -10, lbl[0], 2.4, '#333', 'end', 700)}${t(0, -13, lbl[1], 2.4, '#333', 'middle', 700)}${t(13, -10, lbl[2], 2.4, '#333', 'start', 700)}` : `${t(-10, -11, lbl[0], 3, '#333', 'middle', 800)}${t(10, -11, lbl[1], 3, '#333', 'middle', 800)}`}`;
};
ART.pilot = (p, s, w, h) => {
  const col = LAMP_COLS[p.col] || '#33d457', k = s.lit || 0;
  return `${bezel(9)}${c(0, 0, 8.5, k > 0.05 ? col : shade(col, 0.42), 'stroke="#0006" stroke-width=".4"')}${c(0, 0, 6, '#ffffff', `opacity="${0.08 + 0.4 * Math.min(1, k)}"`)}${glow(0, 0, 14, col, k)}${c(-2.6, -3, 2.2, '#fff', 'opacity=".45"')}${legend(14, p.text)}`;
};
ART.stack = (p, s, w, h) => {
  const L = s.lit || {};
  return `${r(-6, 40, 12, 20, 'url(#pw-chrome)', 'rx="1"')}${r(-14, 52, 28, 8, '#2b2e33', 'rx="2"')}${[['R', '#ff3b30', -48], ['A', '#ffae1a', -18], ['G', '#33d457', 12]].map(([k, col, y]) => `${r(-13, y, 26, 28, L[k] > 0.1 ? col : shade(col, 0.4), 'rx="3" stroke="#0006" stroke-width=".4"')}${r(-10, y + 3, 4, 22, '#ffffff', `opacity="${0.15 + 0.4 * (L[k] || 0)}"`)}${glow(0, y + 14, 22, col, L[k] || 0)}`).join('')}${r(-13, -58, 26, 10, '#2b2e33', 'rx="4"')}`;
};
ART.buzzer = (p, s, w, h) => `${bezel(9)}${c(0, 0, 8.5, '#1d1f22')}${[0, 60, 120, 180, 240, 300].map((a) => c(4 * Math.cos(a * Math.PI / 180), 4 * Math.sin(a * Math.PI / 180), 0.9, '#000')).join('')}${c(0, 0, 0.9, '#000')}${s.lit > 0.2 ? t(0, -13, '♪ BZZZ', 3.4, '#d42b23', 'middle', 800) : ''}`;
ART.pot = (p, s, w, h) => `${bezel(10)}${op('pot', `${c(0, 0, 9, 'url(#pw-knob)')}<g transform="rotate(${-135 + (+p.pos || 0) / 100 * 270})">${r(-0.8, -8.5, 1.6, 5, '#fff')}</g>`)}${t(0, 17, `${p.pos}%`, 3, '#333', 'middle', 700)}`;
const meterFace = (w, val, fs, unit) => {
  const k = Math.max(0, Math.min(1.05, (val || 0) / fs)), ang = -50 + k * 100;
  let ticks = '';
  for (let i = 0; i <= 10; i++) { const a = (-50 + i * 10 - 90) * Math.PI / 180, r1 = 26, r2 = i % 5 ? 23.5 : 22; ticks += `<path d="M${r1 * Math.cos(a)} ${12 + r1 * Math.sin(a)} L${r2 * Math.cos(a)} ${12 + r2 * Math.sin(a)}" stroke="#222" stroke-width=".5"/>`; if (i % 5 === 0) ticks += t(19 * Math.cos(a), 12 + 19 * Math.sin(a) + 1.2, `${Math.round(fs * i / 10)}`, 3, '#222', 'middle', 600); }
  return `${r(-w / 2, -w / 2, w, w, '#1d1f22', 'rx="2"')}${r(-w / 2 + 3, -w / 2 + 3, w - 6, w - 6, '#f6f4ec', 'rx="1"')}${ticks}${t(0, 6, unit, 5, '#222', 'middle', 800)}
    <g transform="translate(0 12) rotate(${ang})"><path d="M0 0 L0 -27" stroke="#c3170f" stroke-width=".8"/></g>${c(0, 12, 2, '#222')}${r(-w / 2 + 3, w / 2 - 14, w - 6, 11, '#d9d6cc')}`;
};
ART.ammeter = (p, s, w) => { const m = String(p.ct).match(/(\d+)\//); return meterFace(w, s.read, m ? +m[1] : 50, 'A'); };
ART.voltmeter = (p, s, w) => meterFace(w, s.read, +p.fs || 500, 'V');
ART.hourmeter = (p, s, w, h) => `${r(-w / 2, -h / 2, w, h, '#1d1f22', 'rx="2"')}${r(-w / 2 + 5, -6, w - 10, 12, '#f6f4ec', 'rx="1"')}${t(0, 3, f1(s.h || 0, 1).padStart(7, '0'), 6, '#111', 'middle', 700, 'font-family="Consolas,monospace"')}${t(0, -11, 'h', 4, '#ddd')}${s.h && (Date.now() / 500 | 0) % 2 ? c(w / 2 - 7, -14, 1.2, '#ffae1a') : ''}`;

// ----- metering / sensors
ART.ct = (p, s, w, h) => `${c(0, 0, 22, '#1d1f22')}${c(0, 0, 11, '#e8e9ea', 'stroke="#555" stroke-width=".4"')}${t(0, -14, p.ratio, 3.6, '#eee', 'middle', 700)}${t(0, 18, 'P1 ↓', 3, '#ccc')}`;
ART.limitsw = (p, s, w, h) => `${r(-w / 2 + 6, -12, w - 12, 46, 'url(#pw-yel)', 'rx="3" stroke="#0006" stroke-width=".4"')}${r(-w / 2 + 8, 14, w - 16, 16, '#2b2e33', 'rx="2"')}
  ${op('toggle', `<g transform="translate(0 -12) rotate(${p.act ? 32 : 0})">${r(-2, -26, 4, 26, '#aab0b6', 'rx="1"')}${c(0, -26, 6, '#2b2e33')}${c(0, -26, 2, '#aab0b6')}</g>`)}${t(0, 8, p.act ? 'ACTUATED' : 'FREE', 3, '#333', 'middle', 700)}`;
ART.prox = (p, s, w, h) => `${r(-9, -40, 18, 62, 'url(#pw-chrome)', 'rx="2"')}${Array.from({ length: 14 }, (_, i) => r(-9, -36 + i * 4, 18, 1, '#0003')).join('')}${r(-9, -44, 18, 6, '#ffae1a', 'rx="2"')}
  ${op('toggle', r(-14, -56, 28, 10, p.act ? '#7a8088' : '#7a808833', `rx="1" stroke="#555" stroke-dasharray="${p.act ? '' : '2 2'}" stroke-width=".5"`))}${led(0, 27, s.out, '#ffae1a', 1.6)}${r(-4, 22, 8, 14, '#2b2e33', 'rx="1"')}`;
ART.tank = (p, s, w, h) => {
  const lvl = Math.max(0, Math.min(100, +p.level || 0)), top = -h / 2 + 10, bot = h / 2 - 20, H = bot - top, wy = bot - H * lvl / 100;
  const fy = (pc) => bot - H * pc / 100;
  return `${r(-w / 2 + 10, top, w - 20, H, '#e8f1fb', 'rx="6" stroke="#5c6b7e" stroke-width="1.2"')}${r(-w / 2 + 11, wy, w - 22, bot - wy, 'url(#pw-water)', 'rx="5"')}${lvl > 1 ? `<path d="M${-w / 2 + 11} ${wy} q10 -2 20 0 t20 0 t20 0 t20 0 t20 0 t20 0" stroke="#bfe0ff" stroke-width=".8" fill="none" opacity=".8"/>` : ''}
    ${[['LO', +p.lo, -w / 2 + 20], ['HI', +p.hi, w / 2 - 20]].map(([k, pc, x]) => { const up = lvl >= pc; return `<path d="M${x} ${fy(pc) - 6} l0 ${6}" stroke="#555"/>${r(x - 4, fy(pc) - (up ? 9 : 3), 8, 6, '#ffae1a', 'rx="3" stroke="#0006" stroke-width=".4"')}${t(x, fy(pc) + 8, k, 3, '#333', 'middle', 800)}`; }).join('')}
    ${t(0, top + H / 2, `${lvl.toFixed(0)} %`, 8, '#123', 'middle', 800, 'opacity=".75"')}${s.over ? t(0, top - 2, 'OVERFLOW', 5, '#d42b23', 'middle', 800) : ''}
    ${r(-w / 2, top + 8, 12, 5, '#8d9298')}${t(-w / 2 + 2, top + 4, `in ${p.inflow}%/min`, 3, '#333', 'start')}${r(w / 2 - 12, bot - 10, 12, 5, '#8d9298')}${s.out ? t(w / 2, bot - 13, `out ${f1(s.out, 0)}%/min`, 3, '#1d63b8', 'end', 700) : ''}`;
};
ART.switch1 = (p, s, w, h) => `${r(-w / 2 + 4, -w / 2 + 4, w - 8, w - 8, '#f6f6f2', 'rx="4" stroke="#0004" stroke-width=".5" filter="url(#pw-sh)"')}${op('toggle', `${r(-11, -16, 22, 32, '#fdfdfb', 'rx="2" stroke="#0003" stroke-width=".5"')}${r(-11, p.on ? 0 : -16, 22, 16, '#00000010', 'rx="2"')}`)}${t(0, 23, p.way, 3, '#777')}`;
ART.rod = (p, s, w, h) => `${r(-w / 2, -h / 2 + 30, w, h - 30, '#8a6d4b', 'rx="2" opacity=".6"')}${r(-3, -h / 2 + 6, 6, h - 10, 'url(#pw-cu)', 'rx="2"')}${r(-6, -h / 2 + 10, 12, 8, 'url(#pw-brass)', 'rx="1"')}${t(0, h / 2 - 4, `${p.ra} Ω`, 4, '#fff', 'middle', 800)}`;

// ----- sources
ART.supply = (p, s, w, h) => {
  const three = +p.phases === 3, cut = s.trip || s.blown?.some?.((x) => x), on = p.on !== false && !cut;
  return `${r(-w / 2, -h / 2, w, h, '#30363d', 'rx="4"')}${r(-w / 2 + 6, -h / 2 + 6, w - 12, 50, '#1b1e22', 'rx="3"')}
    ${r(-30, -h / 2 + 12, 60, 38, '#3d434b', 'rx="2"')}${t(0, -h / 2 + 24, 'DNO CUT-OUT', 3.6, '#ddd', 'middle', 800)}${t(0, -h / 2 + 32, `${p.fuse} A BS 88`, 3.6, '#f2c21b', 'middle', 700)}${t(0, -h / 2 + 43, cut ? 'FUSE BLOWN' : p.earthing, 3.4, cut ? '#ff6b5c' : '#9ad', 'middle', 700)}
    ${r(-w / 2 + 14, -h / 2 + 64, w - 28, 56, '#e9eaea', 'rx="3"')}${lcd(-w / 2 + 22, -h / 2 + 70, w - 44, 14, `${f1((s.P || 0) / 1000, 2)} kW`, 4.4)}${led(w / 2 - 24, -h / 2 + 96, on && Math.abs(s.P || 0) > 20 && (Date.now() / 300 | 0) % 2, '#ff3b30', 1.4)}${t(0, -h / 2 + 104, (s.P || 0) < -10 ? 'EXPORTING' : (s.P || 0) > 10 ? 'IMPORTING' : 'IDLE', 3.8, '#333', 'middle', 700)}
    ${op('toggle', `${r(-w / 2 + 10, h / 2 - 40, 50, 14, on ? '#2fa648' : '#7d848b', 'rx="7"')}${c(on ? -w / 2 + 52 : -w / 2 + 18, h / 2 - 33, 6, '#fff')}`)}${t(-w / 2 + 64, h / 2 - 31, on ? 'GRID ON' : 'POWER CUT', 3.6, on ? '#9fe6a0' : '#ff8a80', 'start', 800)}
    ${t(0, h / 2 - 14, `${three ? '3~ ' : '1~ '}${p.volts} V · ${p.kva} kVA`, 3.6, '#ccc', 'middle', 700)}`;
};
ART.generator = (p, s, w, h) => {
  const run = s.ph === 'run', cr = s.ph === 'crank' || s.ph === 'warm';
  return `${r(-w / 2, -h / 2 + 10, w, h - 30, 'url(#pw-yel)', 'rx="6" stroke="#8a6200" stroke-width=".8" filter="url(#pw-sh)"')}
    ${Array.from({ length: 9 }, (_, i) => r(-w / 2 + 12 + i * 9, -h / 2 + 22, 5, 50, '#00000022', 'rx="2"')).join('')}
    ${r(10, -h / 2 + 18, w / 2 - 18, 62, '#2b2e33', 'rx="3"')}${lcd(16, -h / 2 + 24, w / 2 - 30, 14, run ? `${f1(s.V || 0, 0)}V ${f1(s.f || 0)}Hz` : (s.ph || 'off').toUpperCase(), 3.8, true)}
    ${led(22, -h / 2 + 48, run, '#33d457', 1.8)}${t(22, -h / 2 + 55, 'RUN', 2.8, '#ccc')}${led(40, -h / 2 + 48, !!s.fault, '#ff3b30', 1.8)}${t(40, -h / 2 + 55, 'ALARM', 2.8, '#ccc')}${led(58, -h / 2 + 48, p.mode !== 'manual', '#ffae1a', 1.8)}${t(58, -h / 2 + 55, 'AUTO', 2.8, '#ccc')}
    ${op('genstart', `${c(26, -h / 2 + 68, 5, '#1f9d45', 'stroke="#000" stroke-width=".4"')}${t(26, -h / 2 + 69.4, 'I', 3.6, '#fff', 'middle', 800)}`)}${op('genstop', `${c(44, -h / 2 + 68, 5, '#d42b23', 'stroke="#000" stroke-width=".4"')}${t(44, -h / 2 + 69.4, 'O', 3.6, '#fff', 'middle', 800)}`)}
    ${op('genbrk', `${r(56, -h / 2 + 62, 14, 12, '#111', 'rx="1"')}${r(59, s.brk === false || s.fault ? -h / 2 + 68 : -h / 2 + 63, 8, 5, '#eee', 'rx="1"')}`)}
    ${r(-w / 2 + 14, -h / 2, 10, 14, '#555', 'rx="2"')}${(run || cr) ? `<g opacity=".55">${c(-w / 2 + 19, -h / 2 - 6, 5, '#888', 'filter="url(#pw-blur)"')}${c(-w / 2 + 23, -h / 2 - 14, 7, '#999', 'filter="url(#pw-blur)"')}</g>` : ''}
    ${t(-w / 2 + 52, -h / 2 + 90, `${BRAND} ${p.kva} kVA`, 6, '#3a2a00', 'middle', 900)}${t(-w / 2 + 52, -h / 2 + 98, `${p.fuelType} · ${f1(s.fuel ?? p.fuel, 0)} L fuel`, 3.6, '#4a3800', 'middle', 700)}
    ${r(-w / 2 + 6, h / 2 - 20, w - 12, 8, '#2b2e33', 'rx="2"')}${t(0, h / 2 - 4, s.fault || (p.neBond ? 'N–E link fitted' : 'no N–E link'), 3.4, s.fault ? '#d42b23' : '#555', 'middle', 700)}`;
};
const pvModArt = (x, y, mw, mh, shade = 0, rev = false) => `${r(x - mw / 2, y - mh / 2, mw, mh, '#b8bec4', 'rx="1.2"')}${r(x - mw / 2 + 2, y - mh / 2 + 2, mw - 4, mh - 4, 'url(#pw-cells)')}${r(x - mw / 2 + 2, y - mh / 2 + 2, mw - 4, mh - 4, 'url(#pw-pv)', 'opacity=".35"')}
  <path d="M${x - mw / 2 + 2} ${y - mh / 2 + 2} l${mw * 0.35} 0 l${-mw * 0.25} ${mh - 4} l${-mw * 0.1} 0z" fill="#fff" opacity=".07"/>${shade > 0 ? r(x - mw / 2 + 2, y - mh / 2 + 2, (mw - 4) * shade / 100, mh - 4, '#000', 'opacity=".45"') : ''}${rev ? t(x, y, '⇅', mh / 3, '#ff6b5c', 'middle', 900) : ''}`;
ART.pvmod = (p, s, w, h) => pvModArt(0, -6, w, h - 12, +p.shade || 0, p.rev) + t(0, h / 2 + 2, `${PV_MODULES[p.mod]?.w || ''} W${s.P ? ` · ${f1(s.P, 0)} W` : ''}`, 5, '#333', 'middle', 700);
ART.pvstring = (p, s, w, h) => {
  const n = +p.n || 1, k = Math.min(n, 6), mw = (w - 6) / k;
  let o = '';
  for (let i = 0; i < k; i++) o += pvModArt(-w / 2 + 3 + mw / 2 + i * mw, -12, mw - 2, h - 34, i < Math.round(k * (+p.shade || 0) / 100) ? 100 : 0, p.rev && i === 0);
  const m = PV_MODULES[p.mod] || PV_MODULES.m410;
  return o + `${r(-w / 2, h / 2 - 22, w, 10, '#2b2e33', 'rx="2"')}${t(0, h / 2 - 15, `${n} × ${m.w} W = ${f1(n * m.w / 1000, 2)} kWp${n > k ? ` (showing ${k})` : ''}`, 4.4, '#fff', 'middle', 700)}${t(0, h / 2 - 3, s.pv ? `${f1(s.vdc || 0, 0)} V · ${f1(s.idc || 0)} A · ${f1(s.pdc || 0, 0)} W now` : `Voc ${f1(n * m.voc, 0)} V (STC)`, 4, '#333', 'middle', 700)}`;
};
ART.inverter = (p, s, w, h) => `${r(-w / 2, -h / 2, w, h, 'url(#pw-wht)', 'rx="6" stroke="#0004" stroke-width=".6" filter="url(#pw-sh)"')}${r(-w / 2, -h / 2 + 18, 6, h - 36, '#e3e2dc')}${r(w / 2 - 6, -h / 2 + 18, 6, h - 36, '#e3e2dc')}
  ${t(0, -h / 2 + 18, `${BRAND} SOLAR`, 5, '#ee7f1a', 'middle', 900)}${lcd(-w / 2 + 18, -h / 2 + 28, w - 36, 34, '', 3, true)}
  ${t(0, -h / 2 + 40, `${f1((s.pac ?? s.pdc ?? 0) / 1000, 2)} kW`, 6, '#7fd4ff', 'middle', 700, 'font-family="Consolas,monospace"')}${t(0, -h / 2 + 50, `DC ${f1(s.vset || 0, 0)} V`, 4, '#7fd4ff', 'middle', 600, 'font-family="Consolas,monospace"')}${t(0, -h / 2 + 58, `${f1(s.kwh || 0, 2)} kWh today`, 3.6, '#7fd4ff', 'middle', 600, 'font-family="Consolas,monospace"')}
  ${led(-20, -h / 2 + 74, /Feeding/.test(s.status || ''), '#33d457', 2)}${led(0, -h / 2 + 74, /check|wait/i.test(s.status || ''), '#ffae1a', 2)}${led(20, -h / 2 + 74, /dead|fault|over|island/i.test(s.status || ''), '#ff3b30', 2)}
  ${t(0, -h / 2 + 88, (s.status || '').slice(0, 30), 3.4, '#333', 'middle', 700)}${t(0, h / 2 - 34, `${p.kw} kW · ${+p.phases === 3 ? '3~' : '1~'} · max ${p.vmax} V DC`, 3.6, '#555', 'middle', 700)}
  ${r(-w / 2 + 10, h / 2 - 28, w - 20, 18, '#2b2e33', 'rx="2"')}${c(-w / 2 + 22, h / 2 - 19, 5, '#d42b23')}${t(-w / 2 + 32, h / 2 - 17.5, 'DC SWITCH', 3.2, '#ddd', 'start', 700)}`;
ART.hybrid = (p, s, w, h) => `${r(-w / 2, -h / 2, w, h, 'url(#pw-wht)', 'rx="6" stroke="#0004" stroke-width=".6" filter="url(#pw-sh)"')}${t(0, -h / 2 + 18, `${BRAND} HYBRID`, 5, '#2366c9', 'middle', 900)}${lcd(-w / 2 + 16, -h / 2 + 26, w - 32, 46, '', 3, true)}
  ${t(0, -h / 2 + 37, `PV ${f1((s.pdc || 0) / 1000, 2)} kW`, 4.4, '#ffd36b', 'middle', 700, 'font-family="Consolas,monospace"')}${t(0, -h / 2 + 46, `BAT ${f1(s.vbat || 0)} V ${f1((s.pbat || 0) / 1000, 2)} kW`, 4.4, '#8ff59f', 'middle', 700, 'font-family="Consolas,monospace"')}
  ${t(0, -h / 2 + 55, `GRID ${f1((s.pgrid || 0) / 1000, 2)} kW`, 4.4, '#7fd4ff', 'middle', 700, 'font-family="Consolas,monospace"')}${t(0, -h / 2 + 64, `LOAD ${f1((s.peps || 0) / 1000, 2)} kW`, 4.4, '#fff', 'middle', 700, 'font-family="Consolas,monospace"')}
  ${t(0, -h / 2 + 86, (s.status || '').slice(0, 34), 3.4, '#333', 'middle', 700)}${t(0, h / 2 - 26, `${p.kw} kW · ${p.vbat} V battery · reserve ${p.reserve}%`, 3.4, '#555', 'middle', 700)}`;
ART.battery = (p, s, w, h) => {
  const soc = Math.max(0, Math.min(100, s.soc ?? +p.soc)), li = p.chem === 'LiFePO4';
  return `${r(-w / 2, -h / 2 + 8, w, h - 8, li ? '#dfe3e6' : '#2b2e33', 'rx="5" stroke="#0005" stroke-width=".6" filter="url(#pw-sh)"')}${r(w / 2 - 60, -h / 2, 20, 10, '#d42b23', 'rx="2"')}${r(-w / 2 + 40, -h / 2, 20, 10, '#1d1f22', 'rx="2"')}
    ${t(w / 2 - 50, -h / 2 + 22, '+', 10, '#d42b23', 'middle', 900)}${t(-w / 2 + 50, -h / 2 + 22, '−', 10, li ? '#111' : '#eee', 'middle', 900)}
    ${r(-w / 2 + 16, -6, w - 32, 22, '#0000001a', 'rx="3"')}${r(-w / 2 + 18, -4, (w - 36) * soc / 100, 18, soc < 20 ? '#e0473c' : soc < 50 ? '#f2b21b' : '#2fa648', 'rx="2"')}${t(0, 10, `${soc.toFixed(0)} %`, 8, li ? '#111' : '#fff', 'middle', 800)}
    ${t(0, 32, `${p.v} V ${p.ah} Ah ${p.chem}`, 4.4, li ? '#333' : '#ddd', 'middle', 700)}${t(0, 42, s.I ? `${s.I > 0 ? 'discharging' : 'charging'} ${f1(Math.abs(s.I))} A` : 'idle', 3.8, li ? '#555' : '#bbb', 'middle', 600)}`;
};
ART.xfmr3 = (p, s, w, h) => `${r(-w / 2 + 10, -h / 2 + 4, w - 20, h - 8, '#5d6268', 'rx="3"')}${r(-w / 2 + 10, -h / 2 + 4, w - 20, 16, '#4a4e53')}${r(-w / 2 + 10, h / 2 - 20, w - 20, 16, '#4a4e53')}
  ${[-55, 0, 55].map((x) => `${r(x - 22, -h / 2 + 22, 44, h - 44, 'url(#pw-cu)', 'rx="8" stroke="#6a3712" stroke-width=".6"')}${Array.from({ length: 10 }, (_, i) => r(x - 22, -h / 2 + 26 + i * 12, 44, 1.2, '#6a3712', 'opacity=".5"')).join('')}`).join('')}
  ${r(-60, -14, 120, 28, '#f4ecd4', 'rx="2" stroke="#0004"')}${t(0, -3, `${p.vp} / ${p.vs} V  ${p.vector}`, 5.4, '#222', 'middle', 800)}${t(0, 8, `${p.kva} kVA · uk ${p.uk}%${s.load ? ` · ${f1(s.load * 100, 0)}% load` : ''}`, 4.2, s.load > 1.05 ? '#d42b23' : '#333', 'middle', 700)}`;

// ----- loads
ART.motor3 = (p, s, w, h, o) => motorArt(p, s, w, h, o, true);
ART.motor1 = (p, s, w, h, o) => motorArt(p, s, w, h, o, false);
function motorArt(p, s, w, h, o, three) {
  const L = w * 0.62, x0 = -w / 2 + 22, bh = h * 0.62, y0 = -h / 2 + 12, ang = (o.ang || 0) % 360, hot = (s.th || 0) > 1.1;
  let fins = ''; for (let i = 1; i < 14; i++) fins += r(x0 + i * L / 14, y0 + 2, 1.6, bh - 4, '#00000030');
  const blade = (a) => `<path d="M0 0 L${7 * Math.cos(a)} ${7 * Math.sin(a)}" stroke="#d9dde0" stroke-width="2.4" stroke-linecap="round"/>`;
  return `${r(x0 - 18, y0 + 8, 18, bh - 16, '#4e6c8e', 'rx="4"')}${r(x0, y0, L, bh, s.burnt ? '#3b3330' : 'url(#pw-motor)', 'rx="6" stroke="#1c2f44" stroke-width=".6"')}${fins}
    ${r(x0 + L, y0 + 10, 10, bh - 20, '#3e5a7a', 'rx="2"')}${r(x0 + L + 10, y0 + bh / 2 - 4, 22, 8, 'url(#pw-chrome)', 'rx="1"')}
    <g transform="translate(${x0 + L + 24} ${y0 + bh / 2})">${c(0, 0, 9, '#2b2e33', 'opacity=".4"')}<g transform="rotate(${ang})">${blade(0)}${blade(2.09)}${blade(4.19)}</g>${c(0, 0, 2, '#555')}</g>
    ${r(x0 + L * 0.2, y0 - 12, L * 0.42, 14, '#3e5a7a', 'rx="2"')}${r(x0 + 4, y0 + bh, 18, 8, '#3e5a7a')}${r(x0 + L - 22, y0 + bh, 18, 8, '#3e5a7a')}
    ${r(x0 + L * 0.26, y0 + bh * 0.25, L * 0.48, bh * 0.4, '#e9eaea', 'rx="1.5" opacity=".92"')}
    ${t(x0 + L * 0.5, y0 + bh * 0.25 + 7, `${p.kw} kW ${three ? '3~' : '1~'}`, 5, '#222', 'middle', 800)}${t(x0 + L * 0.5, y0 + bh * 0.25 + 13, three ? `${p.volts} V` : '230 V', 3.6, '#333', 'middle', 700)}${t(x0 + L * 0.5, y0 + bh * 0.25 + 19, `${Math.abs(s.rpm || 0).toFixed(0)} rpm ${s.dir < 0 ? '↺' : s.dir > 0 ? '↻' : ''}`, 3.8, s.dir < 0 ? '#c56b00' : '#1d63b8', 'middle', 800)}
    ${hot ? glow(x0 + L / 2, y0 + bh / 2, 30, '#ff5a1f', Math.min(1, (s.th - 1.1) * 1.5)) : ''}${s.burnt ? t(x0 + L / 2, y0 - 16, 'BURNT OUT', 5, '#d42b23', 'middle', 900) : s.stalled ? t(x0 + L / 2, y0 - 16, 'STALLED', 5, '#d42b23', 'middle', 900) : ''}
    ${three ? `${r(-48, 62, 56, 36, '#3e5a7a', 'rx="2" opacity=".55"')}${String(p.link).startsWith('star') ? '<path d="M-44 92 H4" stroke="url(#pw-brass)" stroke-width="3"/>' : String(p.link).startsWith('delta') ? '<path d="M-40 70 L-40 92 M-20 70 L-20 92 M0 70 L0 92" stroke="url(#pw-brass)" stroke-width="3"/>' : ''}${t(-20, 104, String(p.link).split(' ')[0], 3.6, '#333', 'middle', 700)}` : ''}`;
}
ART.heater1 = (p, s, w, h) => heaterArt(p, s, w, h);
ART.heater3 = (p, s, w, h) => heaterArt(p, s, w, h);
function heaterArt(p, s, w, h) {
  const k = Math.max(0, Math.min(1.2, (s.P || 0) / ((+p.kw || 1) * 1000)));
  let fins = ''; for (let i = 0; i < 12; i++) fins += r(-w / 2 + 10 + i * (w - 20) / 12, -h / 2 + 12, (w - 20) / 12 - 2, h - 34, k > 0.1 ? mix('#9aa0a6', '#ff6a1f', k) : '#9aa0a6', 'rx="1"');
  return `${r(-w / 2, -h / 2 + 6, w, h - 18, '#d8dadc', 'rx="4" stroke="#0004" stroke-width=".5"')}${fins}${glow(0, -4, w / 2.4, '#ff6a1f', k * 0.8)}${t(0, h / 2 - 2, `${p.kw} kW${s.P ? ` · ${f1(s.P / 1000, 2)} kW now` : ''}`, 4.6, '#333', 'middle', 700)}`;
}
ART.lights = (p, s, w, h) => {
  const k = s.lit || 0, n = Math.min(6, +p.n || 1), sp = (w - 20) / n;
  let o = r(-w / 2, -h / 2, w, 8, '#9aa0a6', 'rx="2"');
  for (let i = 0; i < n; i++) { const x = -w / 2 + 10 + sp / 2 + i * sp; o += `<path d="M${x - sp / 2 + 3} ${-h / 2 + 22} L${x - 4} ${-h / 2 + 8} L${x + 4} ${-h / 2 + 8} L${x + sp / 2 - 3} ${-h / 2 + 22}Z" fill="#5d6268"/>${r(x - sp / 2 + 3, -h / 2 + 22, sp - 6, 3, k > 0.05 ? '#fff8d0' : '#bfc3c7')}${glow(x, -h / 2 + 30, sp * 0.7, '#ffe99a', k)}`; }
  return o + t(0, h / 2 - 8, `${p.n} × ${p.w} W ${p.kind}`, 4.4, '#333', 'middle', 700);
};
ART.lamp = (p, s, w, h) => { const k = s.lit || 0; return `${glow(0, -8, 26, '#ffe066', k)}${c(0, -8, 14, k > 0.03 ? mix('#fff3b0', '#fffef5', Math.min(1, k)) : '#e9ecef', 'stroke="#9aa0a6" stroke-width=".8" opacity=".95"')}<path d="M-4 -6 q4 -8 8 0" stroke="${k > 0.05 ? '#ff8c00' : '#777'}" fill="none" stroke-width="1"/>${r(-7, 6, 14, 14, 'url(#pw-chrome)', 'rx="1"')}${t(0, 30, s.blown ? 'BLOWN' : `${p.v}V ${p.w}W`, 4, s.blown ? '#d42b23' : '#333', 'middle', 700)}`; };
ART.socket = (p, s, w, h) => `${r(-w / 2 + 6, -h / 2 + 4, w - 12, h - 20, '#f6f6f2', 'rx="4" stroke="#0004" stroke-width=".5" filter="url(#pw-sh)"')}${[-25, 25].map((x) => `${r(x - 4, -h / 2 + 14, 8, 11, '#2b2e33', 'rx="1"')}${r(x - 14, -h / 2 + 30, 7, 10, '#2b2e33', 'rx="1"')}${r(x + 7, -h / 2 + 30, 7, 10, '#2b2e33', 'rx="1"')}`).join('')}${t(0, h / 2 - 4, `${p.kind} · ${p.kw} kW`, 4, '#333', 'middle', 700)}`;
const applianceArt = (p, s, w, h) => `${r(-w / 2 + 6, -h / 2, w - 12, h - 18, 'url(#pw-wht)', 'rx="5" stroke="#0004" stroke-width=".6" filter="url(#pw-sh)"')}${lcd(-24, -h / 2 + 10, 48, 12, s.P > 5 ? `${f1(s.P / 1000, 2)} kW` : 'OFF', 4.4, true)}${t(0, 6, p.what || 'Appliance', 5, '#333', 'middle', 800)}${t(0, h / 2 - 4, `${p.kw} kW${p.pf < 1 ? ` · pf ${p.pf}` : ''}`, 4, '#555', 'middle', 700)}`;
ART.load1 = applianceArt; ART.load3 = applianceArt;

// ----- enclosure, rail, duct, note
ART.encl = (p, s, w, h) => {
  const steel = /steel/.test(p.kind), cu = p.kind === 'consumer unit' || p.kind === 'distribution board';
  const fr = steel ? 22 : 14;
  return `${r(-w / 2 - 4, -h / 2 - 4, w + 8, h + 8, '#0000001f', 'rx="6"')}${r(-w / 2, -h / 2, w, h, steel ? '#d7d9d6' : '#f2f2ef', 'rx="5" stroke="#8c918e" stroke-width="1"')}
    ${r(-w / 2 + fr, -h / 2 + fr, w - 2 * fr, h - 2 * fr, cu ? '#f7f7f4' : 'url(#pw-plate)', 'rx="2" stroke="#a7aca9" stroke-width=".6"')}
    ${steel ? [[-w / 2 + 10, -h / 2 + 10], [w / 2 - 10, -h / 2 + 10], [-w / 2 + 10, h / 2 - 10], [w / 2 - 10, h / 2 - 10]].map(([x, y]) => c(x, y, 3, 'url(#pw-screw)')).join('') : ''}
    ${t(-w / 2 + fr + 4, -h / 2 + fr - 5, `${p.name} · ${p.kind} ${p.ew}×${p.eh}×${p.ed} mm ${p.ip}`, 7, '#6d7270', 'start', 700)}`;
};
ART.rail = (p, s, w, h) => `${r(-w / 2, -17.5, w, 35, 'url(#pw-rail)', 'stroke="#7d8489" stroke-width=".4"')}${r(-w / 2, -17.5, w, 35, 'url(#pw-perf)', 'opacity=".9"')}${r(-w / 2, -12.5, w, 1, '#ffffff80')}${r(-w / 2, 11.5, w, 1, '#ffffff80')}`;
ART.duct = (p, s, w, h) => {
  const v = p.dir === 'vertical', n = Math.floor((v ? h : w) / 12);
  let o = r(-w / 2, -h / 2, w, h, '#9ea3a6', 'rx="1" stroke="#7c8184" stroke-width=".5"');
  o += v ? r(-w / 2 + 3, -h / 2, w - 6, h, '#b7bbbe') : r(-w / 2, -h / 2 + 3, w, h - 6, '#b7bbbe');
  for (let i = 0; i < n; i++) o += v ? r(-w / 2, -h / 2 + 4 + i * 12, w, 4, '#80858833') : r(-w / 2 + 4 + i * 12, -h / 2, 4, h, '#80858833');
  return o + (v ? r(-w / 2 + 5, -h / 2, w - 10, h, '#c4c8ca', 'opacity=".55"') : r(-w / 2, -h / 2 + 5, w, h - 10, '#c4c8ca', 'opacity=".55"'));
};
ART.note = (p, s, w, h) => `${r(-w / 2, -h / 2, w, h, '#fdfcf6', 'rx="2" stroke="#2b2e33" stroke-width=".6"')}${t(0, 5, p.text, 10, '#1d1f22', 'middle', 700)}`;

// ------------------------------------------------------------------ colour helpers
function hex(c0) { const h = c0.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); }
function mix(a, b, k) { const A = hex(a), B = hex(b); return `rgb(${A.map((x, i) => Math.round(x + (B[i] - x) * Math.max(0, Math.min(1, k)))).join(',')})`; }
function shade(col, k) { return mix(col, '#20242a', 1 - k); }

// ------------------------------------------------------------------ schematic look (IEC-ish symbols)
const SYM = {
  mcb: 'M0 -20 V-6 L8 8 M0 8 V20 M3 -6 l-6 0', rcbo: 'M0 -20 V-6 L8 8 M0 8 V20 M-12 0 a12 6 0 1 0 24 0 a12 6 0 1 0 -24 0', rcd: 'M0 -20 V-6 L8 8 M0 8 V20 M-12 0 a12 6 0 1 0 24 0 a12 6 0 1 0 -24 0',
  isolator: 'M0 -20 V-6 L8 8 M0 8 V20 M-3 -6 h6', fuse: 'M-5 -12 h10 v24 h-10z M0 -20 V20', mccb: 'M0 -20 V-6 L8 8 M0 8 V20 M3 -6 l-6 0 M-6 -2 h4',
  mpcb: 'M0 -20 V-6 L8 8 M0 8 V20 M-10 -2 h6 v4 h-6z', olr: 'M-8 -10 h16 v20 h-16z M-4 -4 h4 v8 h4', contactor: 'M0 -20 V-6 L8 8 M0 8 V20 M-3 -8 a3 3 0 1 0 6 0',
  relay: 'M-8 -6 h16 v12 h-16z', timer: 'M-8 -6 h16 v12 h-16z M-8 -6 l16 12', psu: 'M-12 -10 h24 v20 h-24z M-12 10 l24 -20', motor3: 'M-14 0 a14 14 0 1 0 28 0 a14 14 0 1 0 -28 0',
  motor1: 'M-14 0 a14 14 0 1 0 28 0 a14 14 0 1 0 -28 0', generator: 'M-14 0 a14 14 0 1 0 28 0 a14 14 0 1 0 -28 0', xfmr1: 'M-10 -2 a8 8 0 1 0 0.1 0 M10 2 a8 8 0 1 0 0.1 0', xfmr3: 'M-10 -2 a8 8 0 1 0 0.1 0 M10 2 a8 8 0 1 0 0.1 0',
  lamp: 'M-8 0 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0 M-5.6 -5.6 l11.2 11.2 M5.6 -5.6 l-11.2 11.2', pilot: 'M-8 0 a8 8 0 1 0 16 0 a8 8 0 1 0 -16 0 M-5.6 -5.6 l11.2 11.2 M5.6 -5.6 l-11.2 11.2',
  pb: 'M0 -14 V-4 L8 4 M0 4 V14 M4 -2 v-8 h-8', estop: 'M0 -14 V-4 L8 4 M0 4 V14 M-6 -12 a6 3 0 0 1 12 0', selector: 'M0 -14 V-4 L8 4 M0 4 V14 M4 0 l-4 -8 l-4 8',
  heater1: 'M-12 -6 h24 v12 h-24z M-8 -6 v12 M-4 -6 v12 M0 -6 v12 M4 -6 v12 M8 -6 v12', heater3: 'M-12 -6 h24 v12 h-24z M-8 -6 v12 M-4 -6 v12 M0 -6 v12 M4 -6 v12 M8 -6 v12',
  battery: 'M-10 -4 h20 M-6 4 h12 M0 -14 V-4 M0 4 V14', pvmod: 'M-12 -8 h24 v16 h-24z M-12 8 l24 -16', pvstring: 'M-12 -8 h24 v16 h-24z M-12 8 l24 -16', rod: 'M0 -14 V0 M-10 0 h20 M-6 4 h12 M-2 8 h4',
};
const SYMTXT = { motor3: 'M\n3~', motor1: 'M\n1~', generator: 'G\n3~', inverter: '=/~', hybrid: '=/~', offinv: '=/~', mppt: '=/=', vfd: '~/~', soft: 'SS', plc: 'PLC', meter: 'kWh', socket: '⊥', load1: '⊗', load3: '⊗', supply: '~', ats: 'ATS', changeover: 'I-0-II', capbank: 'C', ct: 'CT', spd: 'SPD', tank: 'LS', prox: 'B', limitsw: 'B', timeswitch: '⏲', twilight: '☾', stair: 'T', thermostat: 'θ', phrelay: 'U<', ssr: 'SSR', modcont: 'K', impulse: 'J', ammeter: 'A', voltmeter: 'V', hourmeter: 'h', buzzer: '♪', pot: 'R', stack: '⊗', lights: '⊗', busbar: '', comb: '', nbar: 'N', ebar: 'PE', tb: '', tstrip: '' };
function schematic(p, s, w, h, o) {
  const T = o.T || {}, fg = T.sym || '#253041', bg = T.card || '#fff';
  if (p.type === 'rail' || p.type === 'duct') return r(-w / 2, -h / 2, w, h, 'none', `stroke="${T.fg2 || '#888'}" stroke-dasharray="4 3" stroke-width=".6"`);
  if (p.type === 'encl') return `${r(-w / 2, -h / 2, w, h, 'none', `stroke="${fg}" stroke-width="1.2" stroke-dasharray="10 4 2 4"`)}${t(-w / 2 + 6, -h / 2 + 12, `${p.name} ${p.kind}`, 8, fg, 'start', 700)}`;
  if (p.type === 'note') return t(0, 5, p.text, 10, fg, 'middle', 700);
  const st = live(p, s);
  let g = `${r(-w / 2, -h / 2, w, h, bg, `rx="2" stroke="${st.err ? '#d93a37' : st.on ? '#2e9d44' : fg}" stroke-width="${st.on || st.err ? 1.1 : 0.7}"`)}`;
  const k = Math.min(w, h) / 50;
  if (SYM[p.type]) g += `<g transform="scale(${Math.max(0.6, Math.min(2.2, k))})"><path d="${SYM[p.type]}" fill="none" stroke="${fg}" stroke-width="${1 / Math.max(0.6, k)}" stroke-linecap="round"/></g>`;
  else if (SYMTXT[p.type]) g += SYMTXT[p.type].split('\n').map((l, i, a) => t(0, (i - (a.length - 1) / 2) * 9 * Math.min(1.4, k) + 3, l, 8 * Math.min(1.4, Math.max(0.5, k)), fg, 'middle', 700)).join('');
  if (p.type === 'motor3' || p.type === 'motor1' || p.type === 'generator') g += SYMTXT[p.type].split('\n').map((l, i) => t(0, i * 8 - 1, l, 7, fg, 'middle', 700)).join('');
  g += t(-w / 2 + 2, -h / 2 + 7, p.name, 6, fg, 'start', 800);
  if (st.txt) g += t(0, h / 2 - 3, st.txt, 4.4, st.err ? '#d93a37' : '#2e9d44', 'middle', 700);
  return g;
}
// a one-line live summary used by the schematic look and tooltips
export function live(p, s = {}) {
  switch (p.type) {
    case 'mcb': case 'rcbo': case 'rcd': case 'mccb': case 'mpcb': return s.trip ? { err: true, txt: 'TRIPPED' } : p.on === false ? { txt: 'OFF' } : { on: true, txt: s.I > 0.05 ? fmtAmp(s.I) : 'ON' };
    case 'fuse': return s.blown?.some?.((x) => x) ? { err: true, txt: 'BLOWN' } : { on: p.on, txt: s.I > 0.05 ? fmtAmp(s.I) : '' };
    case 'olr': return s.trip ? { err: true, txt: 'TRIPPED' } : { on: s.I > 0.1, txt: s.I > 0.05 ? fmtAmp(s.I) : '' };
    case 'contactor': case 'relay': case 'modcont': return { on: !!s.en, txt: s.en ? 'ON' : '' };
    case 'motor3': case 'motor1': return s.burnt ? { err: true, txt: 'BURNT' } : s.stalled ? { err: true, txt: 'STALLED' } : { on: Math.abs(s.rpm || 0) > 50, txt: Math.abs(s.rpm || 0) > 5 ? `${Math.abs(s.rpm).toFixed(0)} rpm ${s.dir < 0 ? '↺' : '↻'}` : '' };
    case 'pilot': case 'lamp': return { on: s.lit > 0.2, txt: s.lit > 0.2 ? 'LIT' : '' };
    case 'generator': return { on: s.ph === 'run', err: !!s.fault, txt: s.fault ? 'FAULT' : (s.ph || 'off').toUpperCase() };
    case 'inverter': case 'hybrid': case 'offinv': case 'mppt': case 'ats': return { on: true, txt: (s.status || '').slice(0, 20) };
    case 'supply': return { on: p.on !== false, txt: p.on === false ? 'POWER CUT' : s.trip ? 'FUSE BLOWN' : '' };
    default: return { txt: s.P > 5 ? `${(s.P / 1000).toFixed(2)} kW` : '' };
  }
}
export const fmtAmp = (a) => (a >= 100 ? `${a.toFixed(0)} A` : a >= 1 ? `${a.toFixed(1)} A` : `${(a * 1000).toFixed(0)} mA`);

// ------------------------------------------------------------------ public: a part's full drawing
// o: { real, sel, pressed, ang (motor shaft angle), T (theme), lib (no labels/terminals) }
export function partSvg(p, s = {}, o = {}) {
  const { w, h } = sizeOf(p), fn = ART[p.type];
  let body;
  try { body = o.real === false ? schematic(p, s, w, h, o) : fn ? fn(p, s, w, h, o) : r(-w / 2, -h / 2, w, h, '#ccc', 'rx="2"'); } catch (e) { body = r(-w / 2, -h / 2, w, h, '#fcc', 'rx="2"'); }
  const deco = PTYPES[p.type].mount === 'deco' || p.type === 'encl';
  let lab = '';
  if (!o.lib && !deco && !PTYPES[p.type].noName && p.type !== 'contactor') {
    const door = PTYPES[p.type].mount === 'door';
    lab = `<g class="pw-name">${r(-Math.max(14, p.name.length * 2.6) / 2, (door ? h / 2 + 6 : -h / 2 - 9), Math.max(14, p.name.length * 2.6), 6.4, '#fffbe0', 'rx="1" stroke="#0005" stroke-width=".3"')}${t(0, (door ? h / 2 + 11 : -h / 2 - 4), p.name, 4.4, '#1d1f22', 'middle', 800)}</g>`;
  }
  const sel = o.sel ? r(-w / 2 - 3, -h / 2 - 3, w + 6, h + 6, 'none', 'rx="3" stroke="#2f8cff" stroke-width="1.2" stroke-dasharray="4 2" pointer-events="none"') : '';
  return `${body}${lab}${sel}`;
}
// screw terminals with their markings
export function termsSvg(p, o = {}) {
  let out = '';
  const { h } = sizeOf(p), door = PTYPES[p.type].mount === 'door';
  for (const [n, x, y] of termsOf(p)) {
    const top = y < 0, hl = o.hot === n;
    const col = n === 'PE' || /^PE\d/.test(n) || n === "PE'" ? '#3aa846' : /^N\d*'?$/.test(n) ? '#2c6fd1' : null;
    const lbl = o.labels === false ? '' : t(x, top ? y - 3.2 : y + 5.8, n, 2.6, '#33373c', 'middle', 700, 'class="pw-tl"');
    out += `<g data-kind="term" data-id="${p.id}" data-t="${esc(n)}" class="pw-term${hl ? ' hot' : ''}">${c(x, y, 3.4, 'transparent')}${c(x, y, 2.1, door ? 'url(#pw-brass)' : 'url(#pw-screw)', `stroke="${col || '#0007'}" stroke-width="${col ? 0.8 : 0.3}"`)}<path d="M${x - 1.3} ${y - 1.3} l2.6 2.6" stroke="#333" stroke-width=".5"/>${lbl}</g>`;
  }
  return out;
}

// ------------------------------------------------------------------ wires
export const wireDia = (mm2) => 1.6 + Math.sqrt(+mm2 || 1.5) * 1.15; // insulated outer diameter, mm
export const wireHex = (col) => (WIRE_COLS[col] || WIRE_COLS.black)[0];
// an orthogonal route: leave each terminal away from its part's centre, then meet
export function wireRoute(a, b, da, db, k = 0) {
  const L = 7 + (k % 6) * 2.5;
  const A1 = [a[0], a[1] + da * L], B1 = [b[0], b[1] + db * L];
  if (da === db) { const y = da < 0 ? Math.min(A1[1], B1[1]) : Math.max(A1[1], B1[1]); return [a, [a[0], y], [b[0], y], b]; }
  const ym = (a[1] + b[1]) / 2;
  if ((da > 0 && ym > A1[1] - 0.1 && ym < B1[1] + 0.1) || (da < 0 && ym < A1[1] + 0.1 && ym > B1[1] - 0.1)) return [a, [a[0], ym], [b[0], ym], b];
  const xm = (a[0] + b[0]) / 2 + (k % 3) * 3;
  return [a, A1, [xm, A1[1]], [xm, B1[1]], B1, b];
}
export function roundPath(pts, rad = 3) {
  const q = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 0.01);
  if (q.length < 2) return '';
  let d = `M${q[0][0].toFixed(2)} ${q[0][1].toFixed(2)}`;
  for (let i = 1; i < q.length - 1; i++) {
    const [x0, y0] = q[i - 1], [x1, y1] = q[i], [x2, y2] = q[i + 1];
    const l1 = Math.hypot(x1 - x0, y1 - y0), l2 = Math.hypot(x2 - x1, y2 - y1), rr = Math.min(rad, l1 / 2, l2 / 2);
    d += ` L${(x1 - (x1 - x0) / l1 * rr).toFixed(2)} ${(y1 - (y1 - y0) / l1 * rr).toFixed(2)} Q${x1.toFixed(2)} ${y1.toFixed(2)} ${(x1 + (x2 - x1) / l2 * rr).toFixed(2)} ${(y1 + (y2 - y1) / l2 * rr).toFixed(2)}`;
  }
  return d + ` L${q[q.length - 1][0].toFixed(2)} ${q[q.length - 1][1].toFixed(2)}`;
}
// o: { real, sel, amps, over (overloaded), flow (animated), k (index for staggering) }
export function wireSvg(w, pts, o = {}) {
  const d = roundPath(pts), col = wireHex(w.col), dia = o.real === false ? 0.9 : wireDia(w.size);
  const gy = w.col === 'gy';
  let s = '';
  if (o.real === false) s = `<path d="${d}" fill="none" stroke="${o.over ? '#d93a37' : col === '#eceff2' ? '#9aa' : col}" stroke-width="${dia}"/>`;
  else {
    s = `<path d="${d}" fill="none" stroke="#0000004d" stroke-width="${dia + 0.7}" stroke-linecap="round" stroke-linejoin="round"/>`
      + `<path d="${d}" fill="none" stroke="${col}" stroke-width="${dia}" stroke-linecap="round" stroke-linejoin="round"/>`
      + (gy ? `<path d="${d}" fill="none" stroke="#f2d21b" stroke-width="${dia * 0.62}" stroke-dasharray="${dia * 1.4} ${dia * 1.4}"/>` : '')
      + `<path d="${d}" fill="none" stroke="#ffffff" stroke-opacity=".28" stroke-width="${dia * 0.25}" transform="translate(${-dia * 0.18} ${-dia * 0.18})"/>`;
    // ferrules at each end
    for (const [p0, p1] of [[pts[0], pts[1]], [pts[pts.length - 1], pts[pts.length - 2]]]) {
      const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1, ux = (p1[0] - p0[0]) / L, uy = (p1[1] - p0[1]) / L, fl = Math.min(6, L * 0.8);
      s += `<path d="M${p0[0]} ${p0[1]} l${ux * fl} ${uy * fl}" stroke="${ferruleCol(w.size)}" stroke-width="${dia + 0.5}" stroke-linecap="butt"/><path d="M${p0[0]} ${p0[1]} l${ux * 1.6} ${uy * 1.6}" stroke="#c9ccd0" stroke-width="${dia * 0.55}"/>`;
    }
  }
  if (o.over) s += `<path d="${d}" fill="none" stroke="#ff3b30" stroke-opacity=".55" stroke-width="${dia + 2.4}" filter="url(#pw-blur)"/>`;
  if (o.flow && o.amps > 0.05) s += `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".65" stroke-width="${Math.max(0.5, dia * 0.3)}" stroke-dasharray="1.2 ${Math.max(4, 14 - Math.log10(o.amps + 1) * 4)}" class="pw-flow" style="animation-duration:${Math.max(0.25, 2.2 - Math.log10(o.amps + 1))}s"/>`;
  if (o.sel) s += `<path d="${d}" fill="none" stroke="#2f8cff" stroke-opacity=".6" stroke-width="${dia + 2}"/>`;
  return `<g data-kind="wire" data-id="${w.id}" class="pw-wire"><path d="${d}" fill="none" stroke="transparent" stroke-width="${Math.max(5, dia + 3)}"/>${s}</g>`;
}
// DIN 46228 ferrule colours (French system), by wire size
const ferruleCol = (mm2) => ({ 0.5: '#f2f2f2', 0.75: '#7d8a99', 1: '#d42b23', 1.5: '#1d1f22', 2.5: '#2366c9', 4: '#8a8f96', 6: '#f2c21b', 10: '#d42b23', 16: '#2366c9', 25: '#f2c21b' }[+mm2] || '#b0b4b8');

// automatic wire colour from the terminal it starts on (IEC 60445 + common panel practice)
export function autoColour(tName, ctx = {}) {
  const n = String(tName);
  if (/^PE/.test(n) || n === 'E' || n === "PE'") return 'gy';
  if (/^N\d*'?$/.test(n) || /^(I|II) N$/.test(n) || n === 'n' || n === 'EPS N') return 'blue';
  if (/^(L1|U|U1|1|u)\b|^L1/.test(n) && !ctx.control) return 'brown';
  if (/^(L2|V|V1|3|v)\b|^L2/.test(n) && !ctx.control) return 'black';
  if (/^(L3|W|W1|5|w)\b|^L3/.test(n) && !ctx.control) return 'grey';
  if (/^(\+|PV\+|BAT\+|DC\+|L\+|\+24|3\+)/.test(n)) return ctx.control ? 'dblue' : 'red';
  if (/^(−|PV−|BAT−|DC−|M|0V|GND|4−)/.test(n)) return ctx.control ? 'white' : 'black';
  if (/^(2|4|6|U2|V2|W2)$/.test(n) && !ctx.control) return ({ 2: 'brown', 4: 'black', 6: 'grey', U2: 'brown', V2: 'black', W2: 'grey' })[n];
  if (n === 'L' || /^L\d?'$/.test(n)) return 'brown';
  return ctx.dc ? 'dblue' : 'red';
}
export const isControlTerm = (p, n) => /^(A1|A2|1[1-8]|2[1-8]|9[5-8]|X[12]|S[12]|I\d|Q\d[ab]|B1|DI\d|AI1|\+10|GND|RO\d|COM|BN|BU|BK|LO[12]|HI[12]|R|A|G|0V|k|l|V[12])$/.test(n) || ['pb', 'estop', 'selector', 'pilot', 'stack', 'buzzer', 'pot', 'relay', 'timer', 'plc', 'prox', 'limitsw', 'tank', 'thermostat', 'twilight', 'stair', 'timeswitch', 'hourmeter'].includes(p.type);
