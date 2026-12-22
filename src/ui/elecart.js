// "Realistic" drawings for the electronics workspace: network hardware drawn as front panels with
// real port layouts (odd ports on top, even below, SFP cages, WAN port, link/activity LEDs) joined by
// coloured patch leads that plug into those ports; circuit parts drawn as the physical components
// (resistor colour bands, ceramic code, electrolytic polarity stripe, 5 mm LEDs, TO-92/TO-220,
// DIP-8, PP3 battery, tactile and slide switches, relay, bulb, 130 motor, buzzer, multimeter).
import { NET_TYPES, MEDIA, rj45, sfpN, spec } from './netmodel.js';
import { LED_COL, MODELS, parseSI, fmtSI, partPins } from './circmodel.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const F = 'font-family="Segoe UI, Arial, sans-serif"';
const MONO = 'font-family="Consolas, Menlo, monospace"';

// ================================================================ network hardware
const PIT = 14, ROWP = 13, SFPW = 20;
const RACK = new Set(['switch', 'poeswitch', 'uswitch', 'firewall', 'patch', 'server', 'rackserver', 'switch10', 'patch10', 'poe10', 'switch48', 'aggsw', 'switch25', 'switch16', 'switch8m', 'poe8', 'sfp10', 'wallport', 'nvr']);
// custom-drawn rack plates (1U accessories, 1U / 4U servers)
const PLATE = new Set(['rack1u', 'storage4u', 'pdu', 'pdu10', 'blank', 'blank10', 'cablemgmt', 'fantray', 'fan10']);
const LIGHT = new Set(['uswitch', 'switch25', 'switch8m', 'poe8', 'wallport']);
// look-alikes drawn with another type's art
const ALIAS = { satdish: 'modem', cellwan: 'modem', ont10g: 'modem', router7: 'router', mgig8: 'switch8m', pi4: 'pi', ap7: 'ap', mesh: 'ap', apout: 'ap', nuc: 'minipc', thin: 'minipc', nas2: 'nas', nas6: 'nas', domecam: 'camera', ptzcam: 'camera', doorbell: 'camera', mediaconv: 'modem', speaker: 'iot', thermostat: 'iot', plug: 'iot', console: 'printer', streamer: 'pikvm', soundbar: 'tv', hub: 'pikvm', alarm: 'printer', evcharger: 'printer', solar: 'printer', printer3d: 'printer' };
const isPatch = (d) => d.type === 'patch' || d.type === 'patch10';
const SRV = new Set(['server', 'rackserver']);

function panel(d) {
  const n = rj45(d), s = sfpN(d), t = spec(d);
  const rows = n > 8 || d.type === 'patch' ? 2 : 1;
  const cols = Math.ceil(n / rows), groups = Math.ceil(cols / 6);
  const portsW = cols * PIT + (groups - 1) * 6;
  const sCols = s ? Math.ceil(s / rows) : 0;
  const left = SRV.has(d.type) ? 96 : 44;
  const w = left + portsW + (s ? 12 + sCols * (SFPW + 3) : 0) + 14;
  const h = SRV.has(d.type) ? 62 : rows === 2 ? 46 : t.ports <= 8 && LIGHT.has(d.type) ? 34 : 38;
  const x0 = -w / 2 + left, y0 = rows === 2 ? -ROWP / 2 : 0;
  const pos = (p) => {
    if (p <= n) { const i = p - 1, c = rows === 2 ? Math.floor(i / 2) : i, r = rows === 2 ? i % 2 : 0; return [x0 + c * PIT + Math.floor(c / 6) * 6 + PIT / 2, y0 + r * ROWP + (SRV.has(d.type) ? 10 : 2), r === 0 && rows === 2 ? -1 : 1, 'rj45']; }
    const i = p - n - 1, c = rows === 2 ? Math.floor(i / 2) : i, r = rows === 2 ? i % 2 : 0;
    return [x0 + portsW + 12 + c * (SFPW + 3) + SFPW / 2, y0 + r * ROWP + (SRV.has(d.type) ? 10 : 2), r === 0 && rows === 2 ? -1 : 1, 'sfp'];
  };
  return { w, h, pos, rows };
}

// size and port positions of a device drawn realistically (centre at 0,0)
export function devGeom(d) {
  const t = spec(d);
  if (RACK.has(d.type)) { const p = panel(d); return { w: p.w, h: p.h, port: p.pos }; }
  switch (ALIAS[d.type] || d.type) {
    case 'rack1u': return { w: 290, h: 34, port: (n) => [62 + (n - 1) * PIT, 4, 1, 'rj45'] };
    case 'storage4u': return { w: 290, h: 150, port: (n) => (n <= 2 ? [104 + (n - 1) * PIT, 50, 1, 'rj45'] : [111, 20 - (n - 3) * 14, 1, 'sfp']) };
    case 'pdu': case 'blank': case 'cablemgmt': case 'fantray': return { w: 290, h: 34 };
    case 'pdu10': case 'blank10': case 'fan10': return { w: 150, h: 34 };
    case 'sff': return { w: 110, h: 36, port: () => [40, 7, 1, 'rj45'] };
    case 'aitower': return { w: 62, h: 116, port: () => [18, 44, 1, 'rj45'] };
    case 'miniws': return { w: 84, h: 30, port: (n) => (n <= 2 ? [-28 + (n - 1) * PIT, 5, 1, 'rj45'] : [10 + (n - 3) * (SFPW + 3), 5, 1, 'sfp']) };
    case 'amdmini': return { w: 70, h: 34, port: (n) => [-16 + (n - 1) * PIT, 6, 1, 'rj45'] };
    case 'fwbox': return { w: 76, h: 30, port: (n) => [-24 + (n - 1) * PIT, 5, 1, 'rj45'] };
    case 'x86sbc': return { w: 70, h: 40, port: (n) => [-14 + (n - 1) * PIT, 10, 1, 'rj45'] };
    case 'pikvm': return { w: 56, h: 30, port: () => [14, 6, 1, 'rj45'] };
    case 'internet': return { w: 130, h: 74, port: (n) => [-24 + ((n - 1) % 6) * 10, 30, 1, 'sfp'] };
    case 'modem': return { w: 104, h: 40, port: (n) => (n === 1 ? [30, 6, 1, 'rj45'] : [-30, 6, 1, 'pon']) };
    case 'router': return { w: 156, h: 40, top: 30, port: (n) => [-44 + (n - 1) * (n === t.wanPort ? 1 : 1) * PIT + (n === t.wanPort ? 8 : 0), 4, 1, 'rj45'] };
    case 'ap': return { w: 74, h: 40, port: () => [0, 18, 1, 'rj45'] };
    case 'nas': return { w: 70, h: 84, port: (n) => [-10 + (n - 1) * PIT, 30, 1, 'rj45'] };
    case 'pc': return { w: 116, h: 78, port: () => [44, 28, 1, 'rj45'] };
    case 'laptop': return { w: 88, h: 58, port: () => [-36, 20, 1, 'rj45'] };
    case 'mobile': return { w: 30, h: 54 };
    case 'printer': return { w: 84, h: 60, port: () => [30, 22, 1, 'rj45'] };
    case 'camera': return { w: 76, h: 48, port: () => [-22, 18, 1, 'rj45'] };
    case 'voip': return { w: 70, h: 52, port: (n) => [-8 + (n - 1) * PIT, 22, 1, 'rj45'] };
    case 'tv': return { w: 112, h: 72, port: () => [36, 26, 1, 'rj45'] };
    case 'iot': return { w: 40, h: 46 };
    case 'minipc': return { w: 76, h: 30, port: (n) => [-18 + (n - 1) * PIT, 5, 1, 'rj45'] };
    case 'pi': return { w: 66, h: 46, port: () => [21, 10, 1, 'rj45'] };
    case 'ups': return { w: 58, h: 84 };
    default: return { w: 80, h: 50, port: () => [0, 20, 1, 'rj45'] };
  }
}

const LEDC = { g: '#39e66b', a: '#ffb02e', off: '#3a3f46' };
function jack(x, y, dir, st, poe) {
  // RJ45 socket seen from the front, latch slot away from the LEDs
  const ly = dir < 0 ? y - 8 : y + 6;
  const led = (cx, c, blink) => `<rect x="${cx}" y="${ly}" width="3" height="2" rx="0.5" fill="${c}">${blink ? `<animate attributeName="opacity" values="1;0.25;1;1;0.4;1" dur="${(0.6 + ((x * 7 + y * 3) % 10) / 9).toFixed(2)}s" repeatCount="indefinite"/>` : ''}</rect>`;
  const link = st ? (st.mbps >= 1000 ? LEDC.g : LEDC.a) : LEDC.off;
  return `<rect x="${x - 5.5}" y="${y - 4.5}" width="11" height="9" rx="1" fill="#0c0d0f" stroke="#7c838c" stroke-width="0.7"/>
    <rect x="${x - 2.5}" y="${dir < 0 ? y - 4.5 : y + 2.5}" width="5" height="2" fill="#2b2e33"/>
    ${led(x - 5, link, false)}${led(x + 2, st ? (poe ? '#ff8a1a' : LEDC.g) : LEDC.off, !!st && !poe)}`;
}
function cage(x, y, st, pon) {
  if (pon) return `<rect x="${x - 6}" y="${y - 5}" width="12" height="10" rx="1.5" fill="#2fa84f" stroke="#1d6b33" stroke-width="0.8"/><rect x="${x - 2}" y="${y - 2}" width="4" height="4" fill="#0f2a16"/>`;
  return `<rect x="${x - SFPW / 2}" y="${y - 4.5}" width="${SFPW}" height="9" rx="0.8" fill="#b9c0c8" stroke="#6d757e" stroke-width="0.7"/><rect x="${x - SFPW / 2 + 2}" y="${y - 2.5}" width="${SFPW - 4}" height="5" fill="#1a1c1f"/>
    <circle cx="${x + SFPW / 2 - 3}" cy="${y - 6.5}" r="1.2" fill="${st ? LEDC.g : LEDC.off}"/>`;
}
const pwrLed = (x, y, on = true) => `<circle cx="${x}" cy="${y}" r="1.8" fill="${on ? '#39e66b' : LEDC.off}"/>`;

// d: device; ports: Map portNo → {mbps, poe}; returns markup at (0,0)
export function devArt(d, { ports = new Map(), hi = null } = {}) {
  const t = spec(d), g = devGeom(d), w = g.w, h = g.h;
  const outline = hi ? `stroke="${hi}" stroke-width="2.4"` : '';
  const jacks = () => { let m = ''; for (let p = 1; p <= rj45(d) + sfpN(d); p++) { const [x, y, dir, kind] = g.port(p); m += kind === 'rj45' ? jack(x, y, dir, ports.get(p), ports.get(p)?.poe) : cage(x, y, ports.get(p), kind === 'pon'); } return m; };
  const metal = (id, a, b) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  if (PLATE.has(d.type)) return plateArt(d, g, outline, jacks);
  switch (RACK.has(d.type) ? 'switch' : ALIAS[d.type] || d.type) {
    case 'switch': {
      const dark = !LIGHT.has(d.type) && !isPatch(d);
      const face = d.type === 'firewall' ? ['#7b1f22', '#4f1214'] : LIGHT.has(d.type) ? ['#f1f3f5', '#cfd5db'] : isPatch(d) ? ['#3a3f46', '#24282d'] : ['#3b4148', '#1f2327'];
      const gid = `gm${d.type}`;
      const ears = RACK.has(d.type) && !LIGHT.has(d.type) ? `<rect x="${-w / 2 - 9}" y="${-h / 2}" width="10" height="${h}" rx="1.5" fill="#9aa2ab"/><rect x="${w / 2 - 1}" y="${-h / 2}" width="10" height="${h}" rx="1.5" fill="#9aa2ab"/><ellipse cx="${-w / 2 - 4}" cy="${-h / 2 + 8}" rx="2" ry="3" fill="#4a5058"/><ellipse cx="${-w / 2 - 4}" cy="${h / 2 - 8}" rx="2" ry="3" fill="#4a5058"/><ellipse cx="${w / 2 + 4}" cy="${-h / 2 + 8}" rx="2" ry="3" fill="#4a5058"/><ellipse cx="${w / 2 + 4}" cy="${h / 2 - 8}" rx="2" ry="3" fill="#4a5058"/>` : '';
      const fg = dark ? '#e9edf1' : '#2b3138';
      let deco = '';
      if (SRV.has(d.type)) for (let i = 0; i < 4; i++) deco += `<rect x="${-w / 2 + 8 + (i % 2) * 40}" y="${-h / 2 + 8 + Math.floor(i / 2) * 24}" width="36" height="20" rx="2" fill="#2a2f35" stroke="#5b636c" stroke-width="0.7"/><rect x="${-w / 2 + 12 + (i % 2) * 40}" y="${-h / 2 + 15 + Math.floor(i / 2) * 24}" width="20" height="2" fill="#5b636c"/><circle cx="${-w / 2 + 38 + (i % 2) * 40}" cy="${-h / 2 + 18 + Math.floor(i / 2) * 24}" r="1.5" fill="#39e66b"/>`;
      if (t.poe) deco += `<text x="${-w / 2 + 6}" y="${h / 2 - 6}" font-size="6.5" font-weight="700" fill="#ff9a3a" ${F}>PoE+</text>`;
      return `<defs>${metal(gid, face[0], face[1])}</defs>${ears}
        <rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${LIGHT.has(d.type) ? 5 : 2}" fill="url(#${gid})" ${outline || 'stroke="#15181b" stroke-width="0.8"'}/>
        <rect x="${-w / 2 + 1}" y="${-h / 2 + 1}" width="${w - 2}" height="2" fill="#ffffff" opacity="0.12"/>
        ${!SRV.has(d.type) ? `<text x="${-w / 2 + 6}" y="${-h / 2 + 11}" font-size="7" font-weight="700" fill="${fg}" opacity="0.9" ${F}>${esc(isPatch(d) ? 'CAT6A' : d.type === 'firewall' ? 'FIREWALL' : d.type === 'aggsw' ? '10G AGGREGATION' : d.type === 'switch25' ? '2.5G' : `${rj45(d)}-PORT`)}</text>` : ''}
        ${!isPatch(d) ? pwrLed(-w / 2 + (SRV.has(d.type) ? w - 10 : 8), SRV.has(d.type) ? -h / 2 + 8 : h / 2 - (t.poe ? 16 : 8)) : ''}
        ${deco}${jacks()}`;
    }
    case 'internet':
      return `<defs><linearGradient id="gcl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9cc3ff"/><stop offset="1" stop-color="#4b83e0"/></linearGradient></defs>
        <path d="M-44 26h86a22 22 0 0 0 2-44 30 30 0 0 0-56-10 22 22 0 0 0-34 20 18 18 0 0 0 2 34z" fill="url(#gcl)" ${outline || 'stroke="#3567c0" stroke-width="1"'}/>
        <text x="0" y="6" font-size="11" font-weight="700" text-anchor="middle" fill="#fff" ${F}>ISP</text>`;
    case 'modem':
      return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="6" fill="#f3f4f6" ${outline || 'stroke="#aab2bb" stroke-width="1"'}/>
        <rect x="${-w / 2}" y="${h / 2 - 6}" width="${w}" height="6" rx="3" fill="#d5dae0"/>
        ${['PWR', 'PON', 'LOS', 'LAN'].map((s, i) => `<circle cx="${-30 + i * 20}" cy="${-11}" r="2" fill="${s === 'LOS' ? LEDC.off : '#39e66b'}"/><text x="${-30 + i * 20}" y="-3" font-size="5" text-anchor="middle" fill="#59626c" ${F}>${s}</text>`).join('')}
        ${jacks()}`;
    case 'router': {
      const ant = [-60, 0, 60].map((x) => `<rect x="${x - 3}" y="${-h / 2 - 34}" width="6" height="36" rx="3" fill="#1d2125" transform="rotate(${x / 6} ${x} ${-h / 2})"/>`).join('');
      return `${ant}<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="7" fill="#25292e" ${outline || 'stroke="#0e1012" stroke-width="1"'}/>
        <rect x="${-w / 2 + 4}" y="${-h / 2 + 2}" width="${w - 8}" height="3" rx="1.5" fill="#fff" opacity="0.1"/>
        ${[0, 1, 2, 3].map((i) => `<circle cx="${-60 + i * 9}" cy="${-h / 2 + 10}" r="1.6" fill="#7fd6ff"/>`).join('')}
        <text x="${w / 2 - 8}" y="${-h / 2 + 12}" font-size="6.5" text-anchor="end" fill="#aeb6bf" ${F}>Wi-Fi 6</text>
        <text x="${g.port(t.wanPort)[0]}" y="${14}" font-size="5.5" text-anchor="middle" fill="#ffd34d" ${F}>WAN</text>${jacks()}`;
    }
    case 'ap':
      return `<ellipse cx="0" cy="4" rx="36" ry="14" fill="#d7dce2"/><ellipse cx="0" cy="-2" rx="36" ry="14" fill="#fbfcfd" ${outline || 'stroke="#b7bfc8" stroke-width="1"'}/>
        <ellipse cx="0" cy="-2" rx="9" ry="3.5" fill="none" stroke="#4aa8ff" stroke-width="2"><animate attributeName="opacity" values="1;0.55;1" dur="3s" repeatCount="indefinite"/></ellipse>
        <path d="M-4 12v6h8v-6" fill="#c5ccd4"/>${jacks()}`;
    case 'nas':
      return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="5" fill="#26292d" ${outline || 'stroke="#0e1012"'}/>
        ${[0, 1, 2, 3].map((i) => `<rect x="${-w / 2 + 6 + i * 15}" y="${-h / 2 + 8}" width="12" height="46" rx="1.5" fill="#3a3f45"/><circle cx="${-w / 2 + 12 + i * 15}" cy="${-h / 2 + 50}" r="1.4" fill="#39e66b"/>`).join('')}
        ${pwrLed(-w / 2 + 8, h / 2 - 8)}${jacks()}`;
    case 'pc':
      return `<rect x="-56" y="-38" width="84" height="54" rx="3" fill="#1c1f23" ${outline || ''}/><rect x="-52" y="-34" width="76" height="44" fill="url(#scr)"/>
        <defs><linearGradient id="scr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a7bd5"/><stop offset="1" stop-color="#00d2ff" stop-opacity="0.7"/></linearGradient></defs>
        <path d="M-20 16h12l3 12h-18z" fill="#9aa2ab"/><rect x="-30" y="27" width="32" height="3" rx="1.5" fill="#7b838c"/>
        <rect x="34" y="-36" width="22" height="70" rx="3" fill="#2b2f34" stroke="#121417"/><circle cx="45" cy="-28" r="2.5" fill="none" stroke="#7fd6ff"/><rect x="37" y="-18" width="16" height="2" fill="#464c53"/>${jacks()}`;
    case 'laptop':
      return `<rect x="-34" y="-28" width="68" height="44" rx="3" fill="#2a2e33" ${outline || ''}/><rect x="-30" y="-24" width="60" height="36" fill="url(#scr)"/>
        <defs><linearGradient id="scr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a7bd5"/><stop offset="1" stop-color="#00d2ff" stop-opacity="0.7"/></linearGradient></defs>
        <path d="M-42 16h84l-6 10h-72z" fill="#b8bfc7" stroke="#8a929b" stroke-width="0.7"/>${jacks()}`;
    case 'mobile':
      return `<rect x="-14" y="-26" width="28" height="52" rx="5" fill="#16181b" ${outline || ''}/><rect x="-12" y="-21" width="24" height="42" rx="2" fill="url(#scrm)"/>
        <defs><linearGradient id="scrm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8e54e9"/><stop offset="1" stop-color="#4776e6"/></linearGradient></defs><rect x="-4" y="-24.5" width="8" height="1.6" rx="0.8" fill="#3a3d42"/>`;
    case 'printer':
      return `<rect x="-36" y="-30" width="72" height="12" rx="2" fill="#e7eaee"/><rect x="-42" y="-20" width="84" height="40" rx="5" fill="#f4f6f8" ${outline || 'stroke="#aab2bb"'}/>
        <rect x="-28" y="-6" width="56" height="4" rx="2" fill="#2c3137"/><rect x="-22" y="-12" width="44" height="8" fill="#fff" stroke="#d5dae0"/><rect x="24" y="-16" width="12" height="6" rx="1" fill="#1d2125"/>${pwrLed(-34, -13)}${jacks()}`;
    case 'camera':
      return `<rect x="-30" y="-18" width="58" height="22" rx="10" fill="#f1f3f5" ${outline || 'stroke="#aab2bb"'}/><rect x="-34" y="-21" width="62" height="6" rx="3" fill="#dfe3e8"/>
        <circle cx="24" cy="-7" r="7" fill="#15171a"/><circle cx="24" cy="-7" r="3.5" fill="#2b4a7a"/><circle cx="25.5" cy="-8.5" r="1.2" fill="#fff" opacity="0.7"/>
        <path d="M-16 4v8h-10v10h12" fill="none" stroke="#c9cfd6" stroke-width="5" stroke-linejoin="round"/>${jacks()}`;
    case 'voip':
      return `<path d="M-34 -22h68v36h-68z" fill="#2b2f34" ${outline || ''}/><rect x="-30" y="-26" width="18" height="44" rx="6" fill="#1c1f23"/><rect x="-6" y="-18" width="34" height="14" rx="1" fill="#98b9cf"/>
        ${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${-4 + (i % 3) * 11}" y="${0 + Math.floor(i / 3) * 6}" width="8" height="4" rx="1" fill="#555b62"/>`).join('')}${jacks()}`;
    case 'tv':
      return `<rect x="-56" y="-36" width="112" height="64" rx="2" fill="#121417" ${outline || ''}/><rect x="-53" y="-33" width="106" height="58" fill="url(#scrt)"/>
        <defs><linearGradient id="scrt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff7e5f"/><stop offset="1" stop-color="#6a3093"/></linearGradient></defs><path d="M-30 28l-6 8M30 28l6 8" stroke="#6d757e" stroke-width="3"/>${jacks()}`;
    case 'iot':
      return `<rect x="-18" y="-20" width="36" height="40" rx="12" fill="#eef1f4" ${outline || 'stroke="#b9c1ca"'}/><circle cx="0" cy="-2" r="8" fill="none" stroke="#4aa8ff" stroke-width="2"/><circle cx="0" cy="-2" r="2" fill="#4aa8ff"/>`;
    case 'minipc':
      return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="5" fill="#2e3237" ${outline || 'stroke="#121417"'}/><rect x="${-w / 2 + 3}" y="${-h / 2 + 2}" width="${w - 6}" height="2" rx="1" fill="#fff" opacity="0.12"/>
        ${d.on === false ? '' : pwrLed(w / 2 - 8, -h / 2 + 8)}<rect x="${w / 2 - 22}" y="-2" width="8" height="5" rx="1" fill="#15171a"/><rect x="${w / 2 - 12}" y="-2" width="8" height="5" rx="1" fill="#15171a"/>${jacks()}`;
    case 'pi':
      return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="4" fill="#1f7a3c" ${outline || 'stroke="#0f4d24"'}/>
        ${[[-w / 2 + 4, -h / 2 + 4], [w / 2 - 4, -h / 2 + 4], [-w / 2 + 4, h / 2 - 4], [w / 2 - 4, h / 2 - 4]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2" fill="#d9c27a"/>`).join('')}
        <rect x="-14" y="-12" width="16" height="16" rx="1" fill="#9aa2ab"/><rect x="-28" y="-20" width="44" height="4" fill="#1b1d20"/>
        <rect x="8" y="-10" width="10" height="9" fill="#c4c9cf"/><rect x="-26" y="8" width="12" height="8" fill="#c4c9cf"/><rect x="-10" y="8" width="12" height="8" fill="#c4c9cf"/>${d.on === false ? '' : `<circle cx="${-w / 2 + 10}" cy="${h / 2 - 9}" r="1.5" fill="#ff4d4d"/>`}${jacks()}`;
    case 'ups':
      return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="5" fill="#1f2226" ${outline || 'stroke="#0b0c0e"'}/>
        <rect x="${-w / 2 + 8}" y="${-h / 2 + 10}" width="${w - 16}" height="16" rx="2" fill="#2f5d3a"/><text x="0" y="${-h / 2 + 21}" font-size="7" text-anchor="middle" fill="#9ff0b0" ${MONO}>ONLINE</text>
        <circle cx="0" cy="${-h / 2 + 40}" r="6" fill="#2a2e33" stroke="#4a5058"/><path d="M0 ${-h / 2 + 36}v4" stroke="#39e66b" stroke-width="1.6"/>
        ${[0, 1, 2, 3, 4].map((i) => `<rect x="${-w / 2 + 8}" y="${h / 2 - 30 + i * 5}" width="${w - 16}" height="2" fill="#2c3035"/>`).join('')}
        <text x="0" y="${h / 2 - 4}" font-size="6" text-anchor="middle" fill="#9aa2ab" ${F}>UPS</text>`;
    case 'sff':
      return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="3" fill="#2b2f34" ${outline || 'stroke="#111316"'}/><rect x="${-w / 2 + 4}" y="${-h / 2 + 4}" width="34" height="5" rx="1" fill="#15171a"/>
        ${Array.from({ length: 9 }, (_, i) => `<rect x="${-8 + i * 5}" y="${-h / 2 + 5}" width="3" height="${h - 10}" rx="1" fill="#1d2024"/>`).join('')}
        <circle cx="${-w / 2 + 10}" cy="${h / 2 - 9}" r="4" fill="#3a3f46" stroke="#5b636c"/>${d.on === false ? '' : pwrLed(-w / 2 + 10, h / 2 - 9)}<rect x="${w / 2 - 26}" y="-14" width="7" height="4" fill="#15171a"/><rect x="${w / 2 - 17}" y="-14" width="7" height="4" fill="#15171a"/>${jacks()}`;
    case 'aitower':
      return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="4" fill="#1b1d21" ${outline || 'stroke="#08090a"'}/>
        <rect x="${-w / 2 + 5}" y="${-h / 2 + 6}" width="${w - 10}" height="${h - 30}" rx="3" fill="#24272c"/>
        ${[0, 1, 2].map((i) => `<circle cx="0" cy="${-h / 2 + 22 + i * 26}" r="11" fill="#121417" stroke="#6d4cff" stroke-width="1.6" opacity="0.95"/><circle cx="0" cy="${-h / 2 + 22 + i * 26}" r="3" fill="#2a2e33"/>`).join('')}
        <rect x="${-w / 2 + 8}" y="${h / 2 - 20}" width="${w - 16}" height="3" rx="1.5" fill="#6d4cff" opacity="0.8"/>${d.on === false ? '' : pwrLed(-w / 2 + 10, h / 2 - 9)}${jacks()}`;
    case 'miniws': case 'amdmini': case 'fwbox': case 'pikvm': {
      const body = d.type === 'fwbox' ? '#3a3f46' : d.type === 'pikvm' ? '#2b4a66' : d.type === 'amdmini' ? '#6d7580' : '#24282d';
      const fins = d.type === 'fwbox' ? Array.from({ length: 12 }, (_, i) => `<rect x="${-w / 2 + 3 + i * (w - 6) / 12}" y="${-h / 2}" width="${(w - 6) / 24}" height="4" fill="#23272c"/>`).join('') : '';
      return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="${d.type === 'amdmini' ? 7 : 4}" fill="${body}" ${outline || 'stroke="#111316"'}/>${fins}
        <rect x="${-w / 2 + 3}" y="${-h / 2 + 2}" width="${w - 6}" height="2" rx="1" fill="#fff" opacity="0.14"/>
        ${d.type === 'pikvm' ? `<rect x="${-w / 2 + 6}" y="-8" width="12" height="7" rx="1" fill="#15171a"/><text x="${-w / 2 + 6}" y="${h / 2 - 4}" font-size="5" fill="#cfe3f5" ${F}>KVM</text>` : ''}
        ${d.on === false ? '' : pwrLed(w / 2 - 6, -h / 2 + 7)}${jacks()}`;
    }
    case 'x86sbc':
      return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="4" fill="#1d5f8a" ${outline || 'stroke="#0f3550"'}/>
        <rect x="${-w / 2 + 4}" y="${-h / 2 + 4}" width="22" height="18" rx="1" fill="#8d96a0"/><rect x="${-w / 2 + 6}" y="${-h / 2 + 6}" width="18" height="14" fill="#5b636c"/>
        <rect x="6" y="${-h / 2 + 5}" width="24" height="5" fill="#1b1d20"/>${d.on === false ? '' : pwrLed(w / 2 - 6, -h / 2 + 6)}${jacks()}`;
    default: return `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="6" fill="#ddd"/>`;
  }
}

// 1U / 4U rack plates: accessories and servers drawn to fit their ears
function plateArt(d, g, outline, jacks) {
  const w = g.w, h = g.h, x0 = -w / 2, y0 = -h / 2;
  const ears = `<rect x="${x0 - 9}" y="${y0}" width="10" height="${h}" rx="1.5" fill="#9aa2ab"/><rect x="${w / 2 - 1}" y="${y0}" width="10" height="${h}" rx="1.5" fill="#9aa2ab"/>` +
    [[x0 - 4, y0 + 8], [x0 - 4, h / 2 - 8], [w / 2 + 4, y0 + 8], [w / 2 + 4, h / 2 - 8]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="2" ry="3" fill="#4a5058"/>`).join('');
  const body = (a, b) => `<defs><linearGradient id="pl${d.type}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>${ears}<rect x="${x0}" y="${y0}" width="${w}" height="${h}" rx="2" fill="url(#pl${d.type})" ${outline || 'stroke="#15181b" stroke-width="0.8"'}/><rect x="${x0 + 1}" y="${y0 + 1}" width="${w - 2}" height="2" fill="#fff" opacity="0.1"/>`;
  const label = (t, x = x0 + 6, c = '#e9edf1') => `<text x="${x}" y="${y0 + 11}" font-size="7" font-weight="700" fill="${c}" opacity="0.85" ${F}>${t}</text>`;
  switch (d.type) {
    case 'rack1u': {
      let bays = ''; for (let i = 0; i < 8; i++) bays += `<rect x="${x0 + 8 + i * 22}" y="${y0 + 4}" width="19" height="${h - 8}" rx="1.5" fill="#2a2f35" stroke="#5b636c" stroke-width="0.6"/><rect x="${x0 + 11 + i * 22}" y="${y0 + 8}" width="3" height="${h - 16}" fill="#5b636c"/><circle cx="${x0 + 22 + i * 22}" cy="${h / 2 - 7}" r="1.2" fill="#39e66b"/>`;
      return body('#3b4148', '#1f2327') + bays + pwrLed(w / 2 - 8, y0 + 8) + jacks();
    }
    case 'storage4u': {
      let bays = ''; for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) { const x = x0 + 8 + c * 33, y = y0 + 8 + r * 34; bays += `<rect x="${x}" y="${y}" width="30" height="30" rx="2" fill="#2a2f35" stroke="#5b636c" stroke-width="0.7"/><rect x="${x + 3}" y="${y + 22}" width="20" height="4" rx="1" fill="#5b636c"/><circle cx="${x + 26}" cy="${y + 5}" r="1.3" fill="${(r * 6 + c) < 6 ? '#39e66b' : '#3a3f46'}"/>`; }
      return body('#353b42', '#1c2024') + bays + label('STORAGE', x0 + 212) + pwrLed(w / 2 - 10, y0 + 8) + jacks();
    }
    case 'pdu': case 'pdu10': {
      const n = d.type === 'pdu' ? 8 : 6; let o = '';
      for (let i = 0; i < n; i++) { const x = x0 + 40 + i * ((w - 50) / n); o += `<rect x="${x}" y="${y0 + 6}" width="18" height="22" rx="2" fill="#111" stroke="#333" stroke-width="0.6"/><rect x="${x + 7.5}" y="${y0 + 9}" width="3" height="5" fill="#555"/><rect x="${x + 3}" y="${y0 + 18}" width="4" height="3" fill="#555"/><rect x="${x + 11}" y="${y0 + 18}" width="4" height="3" fill="#555"/>`; }
      return body('#2a2d31', '#16181b') + `<rect x="${x0 + 8}" y="${y0 + 8}" width="20" height="18" rx="2" fill="#b3261e"/><rect x="${x0 + 12}" y="${y0 + 11}" width="12" height="12" rx="1" fill="#e04238"/>` + o;
    }
    case 'blank': case 'blank10': {
      let v = ''; for (let i = 0; i < Math.floor((w - 20) / 9); i++) for (let r = 0; r < 3; r++) v += `<circle cx="${x0 + 12 + i * 9 + (r % 2) * 4.5}" cy="${y0 + 9 + r * 8}" r="2.4" fill="#16181b"/>`;
      return body('#3a3f46', '#24282d') + v;
    }
    case 'cablemgmt':
      return body('#2a2d31', '#16181b') + `<rect x="${x0 + 10}" y="${y0 + 12}" width="${w - 20}" height="10" rx="3" fill="#0d0e10"/>` + Array.from({ length: 70 }, (_, i) => `<path d="M${x0 + 12 + i * ((w - 24) / 70)} ${y0 + 12}v4M${x0 + 12 + i * ((w - 24) / 70)} ${y0 + 22}v-4" stroke="#3a3f46" stroke-width="1"/>`).join('');
    case 'fantray': case 'fan10': {
      const n = 2, r = h / 2 - 3; let f = '';
      for (let i = 0; i < n; i++) { const cx = x0 + w * (i + 1) / (n + 1); f += `<circle cx="${cx}" cy="0" r="${r}" fill="#121417" stroke="#5b636c"/>${[0, 1, 2, 3].map((k) => `<circle cx="${cx}" cy="0" r="${r * (0.3 + k * 0.22)}" fill="none" stroke="#4a5058" stroke-width="0.8"/>`).join('')}<path d="M${cx - r} 0H${cx + r}M${cx} ${-r}V${r}" stroke="#4a5058" stroke-width="0.8"/>`; }
      return body('#2f3439', '#1b1e22') + f + pwrLed(w / 2 - 8, y0 + 8, d.on !== false);
    }
  }
  return body('#3a3f46', '#24282d');
}

// a patch lead between two port positions: drops out of each port, sags in the middle
export function cablePath(a, b, da = 1, db = 1) {
  const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const s = Math.max(26, Math.min(140, dist * 0.35)), sag = Math.min(60, dist * 0.12);
  const c1 = [a[0], a[1] + da * s + sag], c2 = [b[0], b[1] + db * s + sag];
  return `M${a[0]} ${a[1]}C${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${b[0]} ${b[1]}`;
}
export function cableArt(dPath, media, { hi, blocked, bad, col } = {}) {
  const c = col || MEDIA[media]?.colour || '#2f6fd0';
  const fibre = MEDIA[media]?.kind === 'fibre';
  return `<path d="${dPath}" fill="none" stroke="#000" stroke-opacity="0.35" stroke-width="${fibre ? 4.2 : 5.6}" stroke-linecap="round"/>
    <path d="${dPath}" fill="none" stroke="${hi || (bad ? '#e0443f' : c)}" stroke-width="${fibre ? 2.6 : 4}" stroke-linecap="round" ${blocked ? 'stroke-dasharray="7 6"' : ''}/>
    <path d="${dPath}" fill="none" stroke="#fff" stroke-opacity="0.35" stroke-width="1" stroke-linecap="round" transform="translate(-0.8 -0.8)" ${blocked ? 'stroke-dasharray="7 6"' : ''}/>`;
}
export function plugArt(x, y, dir, media, kind) {
  const c = MEDIA[media]?.colour || '#2f6fd0';
  if (kind === 'sfp' || kind === 'pon') return `<rect x="${x - 4}" y="${dir < 0 ? y - 12 : y - 2}" width="8" height="14" rx="1.5" fill="${kind === 'pon' ? '#2fa84f' : '#3a8ee6'}" stroke="#123" stroke-width="0.5"/>`;
  return `<rect x="${x - 4.5}" y="${dir < 0 ? y - 13 : y - 3}" width="9" height="16" rx="2" fill="${c}" stroke="#000" stroke-opacity="0.4" stroke-width="0.6"/><rect x="${x - 3.5}" y="${dir < 0 ? y + 1 : y - 3}" width="7" height="3" fill="#d8dde3" opacity="0.8"/>`;
}

// ================================================================ circuit components
const BAND = ['#111111', '#7a3e12', '#d92b2b', '#ff7f11', '#f6d40b', '#2aa33a', '#2b5fd9', '#8a3fd1', '#8c8c8c', '#f6f6f6'];
export function resistorBands(v) {
  if (!(v > 0)) return [BAND[0], BAND[0], BAND[0]];
  let e = Math.floor(Math.log10(v)) - 1, m = Math.round(v / 10 ** e);
  if (m >= 100) { m = Math.round(m / 10); e++; }
  const d1 = Math.floor(m / 10), d2 = m % 10;
  const mult = e >= 0 ? BAND[Math.min(9, e)] : e === -1 ? '#c9a227' : '#c0c0c0';
  return [BAND[d1], BAND[d2], mult];
}
export function ceramicCode(F) {
  const pF = F * 1e12;
  if (!(pF > 0)) return '';
  if (pF < 10) return `${+pF.toPrecision(2)}`;
  const e = Math.floor(Math.log10(pF)) - 1, m = Math.round(pF / 10 ** e);
  return `${String(m).padStart(2, '0').slice(0, 2)}${e}`;
}
const lead = (a, b, y = 0) => `<path d="M${a} ${y}H${b}" stroke="#b9bec4" stroke-width="1.6" stroke-linecap="round"/>`;
const vlead = (x, a, b) => `<path d="M${x} ${a}V${b}" stroke="#b9bec4" stroke-width="1.6" stroke-linecap="round"/>`;
const shine = (x, y, w, h, r = 2) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="#fff" opacity="0.28"/>`;

// p: part, r: live result (or null). Same local frame as the schematic symbol, pins at the same spots.
export function partArt(p, { r = null, lib = false, pressed = false, T } = {}) {
  const I = r?.i ?? 0;
  // markings stay upright when the part is rotated
  const ur = -((p.rot || 0) % 4) * 90;
  const txt = (x, y, s, size = 7, fill = '#fff', extra = '') => `<text ${ur ? `transform="rotate(${ur} ${x} ${y - size * 0.35})"` : ''} x="${x}" y="${y}" font-size="${size}" text-anchor="middle" fill="${fill}" ${F} ${extra}>${esc(s)}</text>`;
  switch (p.type) {
    case 'resistor': {
      const [b1, b2, b3] = resistorBands(parseSI(p.value)), w = +p.watts || 0.25, big = w >= 1;
      const L = big ? 22 : 16, H = big ? 12 : 9;
      return `${lead(-30, -L + 2)}${lead(L - 2, 30)}<path d="M${-L} ${-H / 2}q0 -1.5 3 -1.5h4q2 0 3 1.5h${2 * L - 20}q1 -1.5 3 -1.5h4q3 0 3 1.5v${H}q0 1.5 -3 1.5h-4q-2 0 -3 -1.5h${-(2 * L - 20)}q-1 1.5 -3 1.5h-4q-3 0 -3 -1.5z" fill="${big ? '#5b8fd1' : '#d9c39a'}" stroke="#7a6a4e" stroke-width="0.6"/>
        ${[[-L + 5, b1], [-L + 10, b2], [-L + 15, b3], [L - 6, '#c9a227']].map(([x, c]) => `<rect x="${x}" y="${-H / 2 - 1.3}" width="2.6" height="${H + 2.6}" fill="${c}"/>`).join('')}${shine(-L + 2, -H / 2, 2 * L - 4, 2, 1)}`;
    }
    case 'pot': {
      const a = -135 + 270 * Math.min(1, Math.max(0, +(p.pos ?? 0.5)));
      return `${lead(-30, -14)}${lead(14, 30)}${vlead(0, -30, -16)}<rect x="-16" y="-16" width="32" height="30" rx="3" fill="#2e64c8" stroke="#1d3f80"/><circle r="11" fill="#e9ecef" stroke="#9aa2ab"/>
        <g transform="rotate(${a})"><rect x="-1.5" y="-10" width="3" height="9" rx="1" fill="#3b4148"/></g>${txt(0, 22, p.value, 6.5, T?.fg2 || '#555')}`;
    }
    case 'capacitor':
      return `${lead(-30, -6)}${lead(6, 30)}<ellipse rx="11" ry="10" fill="#d98b2b" stroke="#9c5a14" stroke-width="0.8"/><ellipse cx="-3" cy="-4" rx="5" ry="3" fill="#fff" opacity="0.25"/>${txt(0, 2.5, ceramicCode(parseSI(p.value)), 7, '#3a2306', 'font-weight="700"')}`;
    case 'ecap': {
      const burst = r && (r.v < -1 || Math.abs(r.v) > (+p.vmax || 16));
      return `${lead(-30, -18)}${lead(18, 30)}<defs><linearGradient id="gec" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b6fd8"/><stop offset="0.5" stop-color="#1f3f8f"/><stop offset="1" stop-color="#132a63"/></linearGradient></defs>
        <rect x="-18" y="-11" width="36" height="22" rx="4" fill="url(#gec)" stroke="#0e1d45" stroke-width="0.7"/><rect x="9" y="-11" width="7" height="22" fill="#c5ced9"/>${txt(12.5, 3, '−', 9, '#0e1d45', 'font-weight="700"')}
        <path d="M-18 -11v22" stroke="#a9b3bf" stroke-width="2"/>${txt(-3, 3, `${p.value}`, 6.5, '#fff')}${burst ? txt(0, -15, '⚠ venting', 7, '#d93a37') : ''}`;
    }
    case 'inductor':
      return `${lead(-30, -14)}${lead(14, 30)}<rect x="-14" y="-9" width="28" height="18" rx="9" fill="#3c3f44"/>${[-10, -6, -2, 2, 6, 10].map((x) => `<rect x="${x - 1.5}" y="-9.5" width="3" height="19" rx="1.5" fill="#c87533"/>`).join('')}${shine(-12, -8, 24, 2)}`;
    case 'diode': case 'zener': {
      const glass = p.type === 'zener' || p.value === '1N4148';
      return `${lead(-30, -12)}${lead(12, 30)}<rect x="-12" y="-5.5" width="24" height="11" rx="2.5" fill="${glass ? '#e98a3a' : '#1d1f22'}" ${glass ? 'opacity="0.85"' : ''}/><rect x="6" y="-5.5" width="3.5" height="11" fill="${glass ? '#1d1f22' : '#c9ced4'}"/>${shine(-11, -4.5, 22, 2)}`;
    }
    case 'led': {
      const [c] = LED_COL[p.value] || LED_COL.red;
      const lit = r && !lib ? Math.max(0, Math.min(1, I / 0.015)) : 0, burnt = r && I > 0.03;
      return `${lit > 0.03 ? `<circle cx="-2" r="${16 + lit * 16}" fill="${c}" opacity="${0.12 + lit * 0.35}"/><circle cx="-2" r="${10 + lit * 6}" fill="${c}" opacity="${0.2 + lit * 0.4}"/>` : ''}
        ${lead(-30, -12)}${lead(8, 30)}<path d="M-14 -7.5h18a7.5 7.5 0 0 1 0 15h-18z" fill="${burnt ? '#4a4a4a' : c}" opacity="${lit > 0.03 ? 1 : 0.62}" stroke="${c}" stroke-opacity="0.8"/>
        <rect x="-16" y="-9" width="3" height="18" rx="1" fill="${burnt ? '#4a4a4a' : c}" opacity="0.8"/><circle cx="-2" r="${3 + lit * 3}" fill="#fff" opacity="${0.15 + lit * 0.8}"/>${shine(-12, -6, 14, 2)}
        <path d="M-4 -5v10 M0 -5l3 3v7" stroke="#808890" stroke-width="1" fill="none"/>${burnt ? txt(0, 20, 'burnt out', 7, '#d93a37') : ''}`;
    }
    case 'npn': {
      // TO-92 with the flat face toward us; legs to B (-30,0), C (10,-30), E (10,30)
      return `<path d="M-30 0H-14 M10 -30V-14 M10 30V14" stroke="#b9bec4" stroke-width="1.6" fill="none"/><path d="M-14 -14h28v22a14 9 0 0 1 -28 0z" fill="#1c1e21"/>${shine(-12, -13, 24, 2)}
        ${txt(0, -3, p.value, 6, '#d5d9de')}${txt(-9, 6, 'B', 5.5, '#8a929b')}${txt(9, -6, 'C', 5.5, '#8a929b')}${txt(9, 12, 'E', 5.5, '#8a929b')}`;
    }
    case 'pnp':
      return `<path d="M-30 0H-14 M10 -30V-14 M10 30V14" stroke="#b9bec4" stroke-width="1.6" fill="none"/><path d="M-14 -14h28v22a14 9 0 0 1 -28 0z" fill="#1c1e21"/>${shine(-12, -13, 24, 2)}
        ${txt(0, -3, p.value, 6, '#d5d9de')}${txt(-9, 6, 'B', 5.5, '#8a929b')}${txt(9, -6, 'E', 5.5, '#8a929b')}${txt(9, 12, 'C', 5.5, '#8a929b')}`;
    case 'pmos':
      if (p.value === 'IRLML6402') return `<path d="M-30 0H-8 M10 -30V-8 M10 30V8" stroke="#b9bec4" stroke-width="1.6" fill="none"/><rect x="-10" y="-8" width="22" height="16" rx="1.5" fill="#1c1e21"/>${shine(-9, -7, 20, 1.5)}${txt(1, 2, '6402', 5, '#d5d9de')}`;
      return `<path d="M-30 0H-12 M10 -30V-18 M10 30V18" stroke="#b9bec4" stroke-width="1.8" fill="none"/><rect x="-14" y="-24" width="28" height="10" rx="1" fill="#c3c9d0" stroke="#8a929b"/><circle cy="-19" r="3" fill="#6d757e"/>
        <rect x="-14" y="-14" width="28" height="32" rx="1.5" fill="#1c1e21"/>${txt(0, 0, p.value, 5, '#d5d9de')}${txt(0, 12, 'P-ch', 5, '#8a929b')}`;
    case 'bridge':
      return `<path d="M-30 0H-12 M30 0H12 M0 -30V-12 M0 30V12" stroke="#b9bec4" stroke-width="1.6" fill="none"/><rect x="-13" y="-13" width="26" height="26" rx="2" fill="#1c1e21"/>${shine(-12, -12, 24, 2)}
        ${txt(0, 2, p.value, 5.5, '#d5d9de')}${txt(-8, -5, '~', 6, '#8a929b')}${txt(8, -5, '~', 6, '#8a929b')}${txt(0, -6, '+', 6, '#e0a526')}${txt(0, 10, '−', 6, '#8a929b')}`;
    case 'reg': {
      const hot = r && !lib ? Math.max(0, Math.min(1, (r.p || 0) / 1.5)) : 0;
      return `<path d="M-30 0H-10 M30 0H10 M0 30V14" stroke="#b9bec4" stroke-width="1.8" fill="none"/><path d="M-10 0V14 M10 0V14" stroke="#b9bec4" stroke-width="1.8"/>
        <rect x="-14" y="-30" width="28" height="16" rx="1" fill="#c3c9d0" stroke="#8a929b"/><circle cy="-23" r="3.2" fill="#6d757e"/><rect x="-14" y="-14" width="28" height="20" rx="1.5" fill="${hot > 0.3 ? `rgb(${60 + hot * 120},30,28)` : '#1c1e21'}"/>
        ${txt(0, -5, p.value.replace(/^LM/, ''), 5.5, '#d5d9de')}${txt(0, 3, 'I G O', 4.5, '#8a929b')}${hot > 0.5 ? txt(0, -34, 'hot!', 6, '#d93a37') : ''}`;
    }
    case 'opamp':
      // DIP-8 seen from above, legs out to the symbol's pins
      return `<path d="M-30 -10H-14 M-30 10H-14 M30 0H14 M0 -30V-14 M0 30V14" stroke="#c3c9d0" stroke-width="2"/><rect x="-14" y="-14" width="28" height="28" rx="2" fill="#1b1d20"/>${shine(-13, -13, 26, 1.5)}
        <path d="M-5 -14a5 5 0 0 0 10 0" fill="#0d0e10"/>${txt(0, 2, p.value, 5.5, '#d5d9de')}${txt(-9, -7, '−', 6, '#8a929b')}${txt(-9, 11, '+', 6, '#8a929b')}${r && !lib && r.sat ? txt(0, 24, `sat ${r.sat}`, 5.5, '#e0a526') : ''}`;
    case 'ldr': {
      const lx = Math.max(0, Math.min(1, Math.log10(Math.max(0.1, +(p.lux ?? 100)) * 10) / 6));
      return `${lead(-30, -12)}${lead(12, 30)}<circle r="12" fill="#c9a56a" stroke="#8a6f43" stroke-width="0.8"/><circle r="10" fill="#e9d9b5"/><path d="M-7 -6H5V-3H-5V0H5V3H-5V6H7" stroke="#b2452b" stroke-width="1.3" fill="none"/>
        <circle r="10" fill="#fff6c8" opacity="${(lx * 0.5).toFixed(2)}"/>${lib ? '' : txt(0, -16, `${p.lux ?? 100} lx`, 6, '#8a929b')}`;
    }
    case 'ntc':
      return `${lead(-30, -6)}${lead(6, 30)}<circle r="7.5" fill="#2d5b8e" stroke="#1f3e61" stroke-width="0.6"/>${shine(-5, -5.5, 8, 2, 1)}${txt(0, 2.4, '103', 5, '#e8eef4')}${lib ? '' : txt(0, -12, `${p.temp ?? 25} °C`, 6, '#8a929b')}`;
    case 'fuse': {
      const bl = r?.blown && !lib;
      return `${lead(-30, -16)}${lead(16, 30)}<rect x="-16" y="-5" width="5" height="10" rx="1" fill="#c9ced4" stroke="#8a929b" stroke-width="0.6"/><rect x="11" y="-5" width="5" height="10" rx="1" fill="#c9ced4" stroke="#8a929b" stroke-width="0.6"/>
        <rect x="-11" y="-4" width="22" height="8" fill="#eef3f7" opacity="0.75" stroke="#b9c3cc" stroke-width="0.5"/>${bl ? '<path d="M-11 0H-3 M3 0H11" stroke="#555" stroke-width="0.8"/><rect x="-6" y="-3.5" width="12" height="7" fill="#5c5650" opacity="0.6"/>' : '<path d="M-11 0H11" stroke="#8a929b" stroke-width="0.7"/>'}${shine(-10, -3.5, 20, 1.5, 0.5)}
        ${txt(0, -9, `${p.value}A`, 6, '#8a929b')}`;
    }
    case 'siggen': {
      const w = p.wave === 'square' ? 'M-10 4V-4H-2V4H6V-4H10' : p.wave === 'triangle' ? 'M-10 3L-5 -4 0 3 5 -4 10 3' : 'M-10 0C-7 -8 -3 -8 0 0S7 8 10 0';
      return `${vlead(0, -30, -20)}${vlead(0, 20, 30)}<rect x="-20" y="-20" width="40" height="40" rx="3" fill="#2f3439" stroke="#1d2125"/><rect x="-16" y="-16" width="32" height="16" rx="1.5" fill="#10161a"/><path d="${w}" transform="translate(0 -8)" stroke="#5ee0ff" stroke-width="1.2" fill="none"/>
        <circle cx="-9" cy="9" r="4" fill="#5d646c"/><circle cx="2" cy="10" r="2.5" fill="#d23b35"/><circle cx="11" cy="10" r="2.5" fill="#1a1a1a" stroke="#666" stroke-width="0.5"/>${lib ? '' : txt(0, 30, `${p.freq ?? 1} Hz`, 6, '#8a929b')}`;
    }
    case 'spdt': {
      const b = !!p.on;
      return `${lead(-30, -12)}<path d="M12 -10H30 M12 10H30" stroke="#b9bec4" stroke-width="1.6"/><rect x="-12" y="-14" width="26" height="28" rx="2" fill="#c7ccd2" stroke="#8a929b"/><rect x="-6" y="-9" width="14" height="18" rx="1" fill="#26292d"/>
        <rect x="-4" y="${b ? 0 : -8}" width="10" height="8" rx="1" fill="#eef0f2"/>${txt(14, -13, 'A', 5.5, '#8a929b')}${txt(14, 20, 'B', 5.5, '#8a929b')}`;
    }
    case 'nmos':
      return `<path d="M-30 0H-12 M10 -30V-18 M10 30V18" stroke="#b9bec4" stroke-width="1.8" fill="none"/><rect x="-14" y="-24" width="28" height="10" rx="1" fill="#c3c9d0" stroke="#8a929b"/><circle cy="-19" r="3" fill="#6d757e"/>
        <rect x="-14" y="-14" width="28" height="32" rx="1.5" fill="#1c1e21"/>${txt(0, 0, p.value, 5.5, '#d5d9de')}${txt(0, 12, 'G D S', 5, '#8a929b')}`;
    case 'timer': {
      // DIP-8: legs out to x = ±50
      let m = '';
      for (const [x, y] of partPins(p)) m += `<path d="M${x} ${y}H${x < 0 ? -32 : 32}" stroke="#c3c9d0" stroke-width="2.2"/>`;
      return `${m}<rect x="-32" y="-42" width="64" height="84" rx="3" fill="#1b1d20"/>${shine(-30, -40, 60, 2)}<path d="M-8 -42a8 8 0 0 0 16 0" fill="#0d0e10"/><circle cx="-22" cy="-30" r="3" fill="#0d0e10"/>
        ${txt(0, -6, 'NE555', 9, '#d5d9de', 'font-weight="700"')}${txt(0, 6, 'P', 7, '#8a929b')}${r && !lib ? `<circle cx="0" cy="22" r="4" fill="${r.out ? '#39e66b' : '#33373c'}"/>${txt(0, 34, r.out ? 'OUT high' : 'OUT low', 6, '#8a929b')}` : ''}
        ${partPins(p).map(([x, y, nm], i) => txt(x < 0 ? -25 : 25, y + 2, String(i + 1), 6, '#8a929b')).join('')}`;
    }
    case 'battery': {
      const cell = p.cell || 'pp3';
      if (cell === 'pp3' || cell === 'bench') return `${vlead(0, -30, -24)}${vlead(0, 24, 30)}<rect x="-15" y="-22" width="30" height="46" rx="3" fill="#18191b"/><rect x="-15" y="-6" width="30" height="30" rx="2" fill="#e0a526"/>
        <rect x="-9" y="-28" width="7" height="6" rx="1" fill="#c3c9d0"/><path d="M4 -28h6v6h-6z" fill="#c3c9d0"/>${txt(0, 12, cell === 'bench' ? `${p.value}V` : '9V', 10, '#18191b', 'font-weight="800"')}${txt(-5.5, -12, '+', 9, '#e0a526')}`;
      return `${vlead(0, -30, -22)}${vlead(0, 22, 30)}<rect x="-10" y="-22" width="20" height="44" rx="3" fill="${cell === 'liion' ? '#2fa36b' : cell === 'cr2032' ? '#c3c9d0' : '#18191b'}"/><rect x="-10" y="-22" width="20" height="10" rx="2" fill="#c9a227"/>
        <rect x="-3" y="-25" width="6" height="3" fill="#c3c9d0"/>${txt(0, 6, `${p.value}V`, 7, '#fff')}`;
    }
    case 'vcc': return `${vlead(0, 10, -2)}<path d="M-14 -2h28l-14 -12z" fill="#d92b2b"/>${lib ? '' : txt(0, -18, `+${p.value} V`, 9, '#d92b2b', 'font-weight="700"')}`;
    case 'ground': return `<path d="M0 0V7" stroke="#222" stroke-width="2"/><path d="M-13 7h26l-13 10z" fill="#222"/>`;
    case 'switch': {
      const on = !!p.on;
      return `${lead(-30, -14)}${lead(14, 30)}<rect x="-16" y="-9" width="32" height="18" rx="2" fill="#c7ccd2" stroke="#8a929b"/><rect x="-10" y="-5" width="20" height="10" rx="1" fill="#26292d"/>
        <rect x="${on ? 0 : -10}" y="-6" width="10" height="12" rx="1.5" fill="#f4f5f6" stroke="#aab2bb"/>${txt(0, -12, on ? 'ON' : 'OFF', 6.5, on ? '#2e9d44' : '#8a929b', 'font-weight="700"')}`;
    }
    case 'button': {
      const dn = pressed;
      return `${lead(-30, -12)}${lead(12, 30)}<rect x="-12" y="-12" width="24" height="24" rx="2" fill="#2b2e33"/><circle r="${dn ? 6.5 : 7.5}" fill="${dn ? '#7a1212' : '#d92b2b'}" stroke="#5a0d0d"/>${dn ? '' : '<ellipse cx="-2" cy="-3" rx="3" ry="2" fill="#fff" opacity="0.35"/>'}
        ${[[-10, -10], [10, -10], [-10, 10], [10, 10]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.2" fill="#555"/>`).join('')}`;
    }
    case 'relay': {
      const on = r?.on;
      return `<path d="M-40 -20H-26 M-40 20H-26 M40 20H26 M40 -20H26 M40 0H26" stroke="#c3c9d0" stroke-width="1.8"/><rect x="-26" y="-26" width="52" height="52" rx="2" fill="#2f6fd0"/>${shine(-24, -24, 48, 2)}
        ${txt(0, -10, 'SRD', 7, '#fff', 'font-weight="700"')}${txt(0, 0, `${p.value}DC`, 6.5, '#e6eefc')}${txt(0, 18, on ? 'click — ON' : '', 6, '#bfe3ff')}
        ${txt(-19, -17, 'A1', 5, '#cfe0ff')}${txt(-19, 23, 'A2', 5, '#cfe0ff')}${txt(17, -17, 'NO', 5, '#cfe0ff')}${txt(17, 3, 'NC', 5, '#cfe0ff')}${txt(16, 23, 'COM', 5, '#cfe0ff')}`;
    }
    case 'lamp': {
      const glow = r && !lib ? r.glow || 0 : 0, th = r?.theta || 0;
      const fil = th > 0.05 ? `hsl(${Math.round(10 + 40 * Math.min(1, th))} 100% ${Math.round(45 + 40 * Math.min(1, th))}%)` : '#6d5a3a';
      return `${glow > 0.02 ? `<circle cy="-4" r="${18 + glow * 26}" fill="#ffd36b" opacity="${0.1 + glow * 0.45}"/><circle cy="-4" r="${12 + glow * 10}" fill="#fff3c4" opacity="${0.2 + glow * 0.5}"/>` : ''}
        ${lead(-30, -6, 10)}${lead(6, 30, 10)}<path d="M-6 10V5 M6 10V5" stroke="#b9bec4" stroke-width="1.6"/><rect x="-7" y="4" width="14" height="12" rx="1" fill="#c3c9d0"/><path d="M-7 7h14M-7 10h14M-7 13h14" stroke="#9aa2ab" stroke-width="0.8"/>
        <path d="M-6 4c-8 -6 -11 -12 -11 -17a17 17 0 0 1 34 0c0 5 -3 11 -11 17z" fill="${glow > 0.05 ? '#fff8de' : '#eef3f7'}" fill-opacity="${glow > 0.05 ? 0.95 : 0.55}" stroke="#aab4bf" stroke-width="0.8"/>
        <path d="M-3 4V-8 M3 4V-8 M-3 -8q1.5 -4 3 0t3 0" stroke="${fil}" stroke-width="${th > 0.05 ? 1.8 : 1}" fill="none"/>${shine(-12, -20, 5, 10, 2.5)}`;
    }
    case 'motor': {
      const rpm = r && !lib ? r.rpm || 0 : 0, spin = Math.abs(rpm) > 30;
      return `${lead(-30, -20)}${lead(20, 30)}<defs><linearGradient id="gmt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6e9ec"/><stop offset="0.5" stop-color="#a9b0b8"/><stop offset="1" stop-color="#7d858e"/></linearGradient></defs>
        <rect x="-20" y="-12" width="34" height="24" rx="4" fill="url(#gmt)" stroke="#6d757e"/><rect x="14" y="-9" width="5" height="18" rx="1" fill="#e0a526"/><path d="M19 0h9" stroke="#c3c9d0" stroke-width="2"/>
        <g transform="translate(29 0)">${Math.abs(rpm) > 400 ? '<ellipse rx="3" ry="13" fill="#e04a3a" opacity="0.35"/><ellipse rx="1.5" ry="13" fill="#e04a3a" opacity="0.25"/>' : `<g transform="scale(${Math.cos((r?.ang || 0) * Math.PI / 180).toFixed(3)} 1)"><rect x="-1.5" y="-13" width="3" height="26" rx="1.5" fill="#e04a3a"/></g>`}</g>
        ${txt(-3, 3, '130', 7, '#3b4148')}${r && !lib ? txt(0, 24, spin ? `${Math.round(Math.abs(rpm))} rpm` : r.stall ? 'stalled' : '', 7, T?.fg2 || '#666') : ''}`;
    }
    case 'buzzer': {
      const on = r && !lib && Math.abs(r.v) > 2.5;
      return `${lead(-30, -12)}${lead(12, 30)}<circle r="12" fill="#18191b"/><circle r="3" fill="#000"/><circle r="12" fill="none" stroke="#333"/>${txt(-6, -4, '+', 7, '#aaa')}
        ${on ? `<path d="M15 -10q5 5 0 10 M19 -14q8 9 0 18" stroke="#2f80ed" stroke-width="1.4" fill="none"><animate attributeName="opacity" values="1;0.2;1" dur="0.25s" repeatCount="indefinite"/></path>` : ''}`;
    }
    case 'voltmeter': case 'ammeter': {
      const V = p.type === 'voltmeter', s = r && !lib ? (V ? fmtSI(r.v, 'V') : fmtSI(r.i, 'A')) : V ? 'V' : 'A';
      // the meter body stays upright whatever way the part is turned
      return `<path d="M-30 0H-15" stroke="#d92b2b" stroke-width="2.4"/><path d="M15 0H30" stroke="#18191b" stroke-width="2.4"/><g ${ur ? `transform="rotate(${ur})"` : ''}><rect x="-20" y="-16" width="40" height="32" rx="5" fill="#f2c80f" stroke="#a8890a"/>
        <rect x="-16" y="-12" width="32" height="13" rx="1.5" fill="#9fb58f"/><text x="0" y="-2.5" font-size="${s.length > 7 ? 6 : 7.5}" text-anchor="middle" fill="#1d2a14" ${MONO}>${esc(s)}</text><circle cy="9" r="4" fill="#2b2e33"/></g>`;
    }
    case 'scope': return `<path d="M-30 0H-12" stroke="#2b2e33" stroke-width="2.4"/><path d="M-12 -3h20l4 3 -4 3h-20z" fill="#2b2e33"/><path d="M12 0h8" stroke="#c3c9d0" stroke-width="1.4"/>`;
    case 'ic': case 'header': {
      const pins = partPins(p);
      const ys = pins.map((q) => q[1]), y0 = Math.min(...ys) - 12, y1 = Math.max(...ys) + 12;
      if (p.type === 'header') return `<rect x="-12" y="${y0 + 3}" width="10" height="${y1 - y0 - 6}" fill="#18191b"/>${pins.map(([x, y]) => `<path d="M-20 ${y}H-2" stroke="#e0b53a" stroke-width="2.6"/>`).join('')}`;
      return `${pins.map(([x, y]) => `<path d="M${x} ${y}H${x < 0 ? -30 : 30}" stroke="#c3c9d0" stroke-width="2.2"/>`).join('')}<rect x="-30" y="${y0}" width="60" height="${y1 - y0}" rx="3" fill="#1b1d20"/><path d="M-7 ${y0}a7 7 0 0 0 14 0" fill="#0d0e10"/>
        ${txt(0, (y0 + y1) / 2 + 3, p.value, 8, '#d5d9de', 'font-weight="700"')}${lib ? '' : pins.map(([x, y, nm]) => txt(x < 0 ? -20 : 20, y + 2, nm, 5.5, '#8a929b')).join('')}`;
    }
    default: return `<circle r="10" fill="#888"/>`;
  }
}

// oscilloscope trace window (in world coordinates, above the probe)
export function scopeScreen(x, y, hist, span, { T } = {}) {
  const W = 150, H = 86;
  let m = `<g pointer-events="none"><rect x="${x}" y="${y}" width="${W}" height="${H + 16}" rx="5" fill="#1b2026" stroke="#3a424c"/><rect x="${x + 5}" y="${y + 5}" width="${W - 10}" height="${H - 6}" fill="#06140b"/>`;
  for (let i = 1; i < 5; i++) m += `<path d="M${x + 5 + (W - 10) * i / 5} ${y + 5}v${H - 6}" stroke="#123a20" stroke-width="0.6"/>`;
  for (let i = 1; i < 4; i++) m += `<path d="M${x + 5} ${y + 5 + (H - 6) * i / 4}h${W - 10}" stroke="#123a20" stroke-width="0.6"/>`;
  if (hist?.length > 1) {
    const t1 = hist[hist.length - 1][0], t0 = t1 - span;
    let vmax = Math.max(1, ...hist.map((h) => h[1])), vmin = Math.min(0, ...hist.map((h) => h[1]));
    const nice = [1, 2, 5, 10, 12, 15, 20, 25, 50]; vmax = nice.find((n) => n >= vmax) || Math.ceil(vmax);
    const px = (t) => x + 5 + (W - 10) * (t - t0) / span, py = (v) => y + H - 1 - (H - 8) * (v - vmin) / (vmax - vmin || 1);
    const pts = hist.filter((h) => h[0] >= t0).map((h) => `${px(h[0]).toFixed(1)},${py(h[1]).toFixed(1)}`).join(' ');
    m += `<polyline points="${pts}" fill="none" stroke="#3dff7a" stroke-width="1.4"/>`;
    // frequency from rising crossings of the mid level
    const vs = hist.map((h) => h[1]), hi = Math.max(...vs), lo = Math.min(...vs), mid = (hi + lo) / 2, cr = [];
    if (hi - lo > 0.2) for (let i = 1; i < hist.length; i++) if (hist[i - 1][1] < mid && hist[i][1] >= mid) cr.push(hist[i][0]);
    const f = cr.length > 2 ? (cr.length - 1) / (cr[cr.length - 1] - cr[0]) : null;
    m += `<text x="${x + 7}" y="${y + H + 10}" font-size="7.5" fill="#9fd9b0" ${MONO}>${esc(`${fmtSI(lo, 'V')}…${fmtSI(hi, 'V')}`)}</text><text x="${x + W - 7}" y="${y + H + 10}" font-size="7.5" text-anchor="end" fill="#9fd9b0" ${MONO}>${esc(f ? `f ≈ ${fmtSI(f, 'Hz')}` : `${span} s/screen`)}</text>`;
    m += `<text x="${x + W - 8}" y="${y + 13}" font-size="6.5" text-anchor="end" fill="#3dff7a" ${MONO}>${vmax} V</text>`;
  } else m += `<text x="${x + W / 2}" y="${y + H / 2}" font-size="8" text-anchor="middle" fill="#3dff7a" ${MONO}>no signal</text>`;
  return m + '</g>';
}

// jumper wire colours: + rails red, 0 V black, the rest cycle like a real wire kit
const KIT = ['#f2c80f', '#2e9d44', '#1f6fd6', '#ff8a00', '#9b59b6', '#e8e8e8', '#00a3a3', '#a0522d'];
export function netColour(kind, i) { return kind === 'pos' ? '#d92b2b' : kind === 'gnd' ? '#1d1f22' : KIT[i % KIT.length]; }
export { NET_TYPES, MODELS };
