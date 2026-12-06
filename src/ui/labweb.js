// Simulated browser: resolve a URL from a client machine through labnet's DNS + reachability and
// decide which web interface answers (Proxmox, Pi-hole, TrueNAS, router admin, Portainer, Uptime
// Kuma, Home Assistant, any other app, or an Internet site). The pages themselves are drawn by labui.
import { APPS } from './homelab.js';
import { resolve, reach, hosts, WEB } from './labnet.js';

const TLS = new Set([443, 8006, 9443, 8443]);
export function parseUrl(url) {
  const m = String(url || '').trim().match(/^(?:(https?):\/\/)?([^/:\s]+)(?::(\d+))?(\/\S*)?$/i);
  if (!m) return null;
  const host = m[2].toLowerCase(), port = +(m[3] || (m[1]?.toLowerCase() === 'https' ? 443 : 80));
  return { scheme: (m[1] || (TLS.has(port) ? 'https' : 'http')).toLowerCase(), host, port, path: m[4] || '/' };
}
export const fmtUrl = (u) => `${u.scheme}://${u.host}${(u.scheme === 'https' && u.port === 443) || (u.scheme === 'http' && u.port === 80) ? '' : ':' + u.port}${u.path === '/' ? '' : u.path}`;

// → { ok, url, why?, code?, target?, svc?, ui?, title }
export function browse(net, client, url, H = hosts(net)) {
  const u = parseUrl(url);
  if (!u) return { ok: false, code: 'ERR_INVALID_URL', why: 'That is not a web address.', url };
  const r = resolve(net, client, u.host, H);
  if (!r.ok) return { ok: false, code: 'DNS_PROBE_FINISHED_NXDOMAIN', why: r.why, url: fmtUrl(u), u };
  if (r.ip === '0.0.0.0') return { ok: false, code: 'ERR_CONNECTION_REFUSED', why: `${u.host} is blocked by ${r.blocked}.`, url: fmtUrl(u), u, blocked: true };
  const R = reach(net, client, r.ip, { port: u.port }, H);
  if (!R.ok) return { ok: false, code: R.refused ? 'ERR_CONNECTION_REFUSED' : 'ERR_CONNECTION_TIMED_OUT', why: R.why, url: fmtUrl(u), u, ip: r.ip };
  const T = R.target;
  if (T.internet) { const w = WEB[u.host] || WEB[u.host.replace(/^www\./, '')]; return { ok: true, url: fmtUrl(u), u, ip: r.ip, target: T, ui: 'internet', title: w ? w[1] : u.host, ms: R.ms }; }
  const svc = T.services.find((s) => s.port === u.port);
  if (/SSH|DNS|SQL|SMB|MQTT|RTSP|DHCP|SIP|game|VPN|NFS|sync|Remote Desktop|LDAP|printing/.test(svc.what) && !svc.ui) return { ok: false, code: 'ERR_INVALID_HTTP_RESPONSE', why: `Port ${u.port} on ${T.name} is ${svc.what}, not a web page.`, url: fmtUrl(u), u, ip: r.ip, target: T };
  if (TLS.has(u.port) && u.scheme === 'http') return { ok: false, code: 'ERR_EMPTY_RESPONSE', why: `${svc.what} on port ${u.port} only speaks HTTPS — use https://`, url: fmtUrl(u), u, ip: r.ip, target: T };
  const ui = svc.ui || svc.app || 'generic';
  const title = svc.ui ? svc.what.replace(/ web UI$/, '') : APPS[svc.app]?.label || svc.what;
  return { ok: true, url: fmtUrl(u), u, ip: r.ip, target: T, svc, ui, title, ms: R.ms, selfSigned: u.scheme === 'https' };
}

// web interfaces a host offers (for "open" buttons)
export function webPorts(h) { return h.services.filter((s) => s.proto === 'tcp' && (s.ui || /web|admin|HTTP|dashboard|Home Assistant/.test(s.what)) && !/HTTPS/.test(s.what)); }
export function urlFor(h, s) { return `${TLS.has(s.port) ? 'https' : 'http'}://${h.ip}${s.port === 80 || s.port === 443 ? '' : ':' + s.port}`; }
