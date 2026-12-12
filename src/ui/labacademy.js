// Homelab Academy: the missions panel (lessons + break/fix, live objectives, hints, XP and levels)
// and the simulated web browser with the web interfaces of the lab's software.
import { el } from './forms.js';
import { spec, activeWan } from './netmodel.js';
import {
  OSES, APPS, CPUS, apps, children, osOf, isOn, isComputer, addWorkload, removeWorkload, canHost, resources, storage, hardware,
  fmtGB, fmtTB, appPorts, envOs,
} from './homelab.js';
import { hosts, reach, resolverOf, ADS, labAutoAddress, parseForwards } from './labnet.js';
import { browse, webPorts, urlFor, parseUrl } from './labweb.js';
import { needsActivation, activate, checkPassword, setCamNet, macOf as camMac, isCam, passwordProblem } from './labscan.js';
import { MISSIONS, missionById, evalMission, startMission, loadProgress, saveProgress, progressInfo, fullLab, starXp } from './labmissions.js';

const stop = (inp) => { inp.addEventListener('keydown', (e) => e.stopPropagation()); return inp; };
const btn = (text, onClick, cls = '', title = '') => { const b = el('button', { class: cls, text, title }); b.addEventListener('click', (e) => { e.stopPropagation(); onClick(e); }); return b; };
const sel = (opts, value, onChange) => { const s = el('select', {}); for (const [k, l] of opts) s.append(el('option', { value: k, text: l, selected: String(k) === String(value ?? '') ? true : null })); s.addEventListener('change', () => onChange(s.value)); return stop(s); };
const LEVEL = ['', 'Beginner', 'Intermediate', 'Advanced', 'Professional'];
const JOB_LEVEL = ['', 'Apprentice', 'Installer', 'Senior installer', 'Professional'];
const ROOM_NAME = { bedroom: 'bedroom', living: 'living room', office: 'office', cupboard: 'cupboard', loft: 'loft', garage: 'garage' };
const bar = (f, cls = '') => el('div', { class: 'aw-bar ' + cls }, el('div', { style: `width:${Math.max(0, Math.min(100, f * 100)).toFixed(1)}%` }));

export function installAcademy(E) {
  const P = E.prototype;
  const refresh0 = P.refresh;
  P.refresh = function () { refresh0.call(this); if (this.active && this.tab === 'network') { this.labTick(); this.webRender(true); } };

  P.exampleHomelab = function () { fullLab(this.net); this.sel.clear(); this.commit(); this.fit(); };

  // ------------------------------------------------------------ events + mission state
  P.labEvent = function (e) { (this._labLog ||= []).push(e); if (this._labLog.length > 400) this._labLog.shift(); this.labTick(); };
  P.labTick = function () {
    const net = this.net;
    if (!net.mission) { if (this._mis && !this._mis.box.hidden) this.misRender(); return; }
    const st = evalMission(net, this._labLog || []);
    if (!st) return;
    if (st.complete && !net.mission.complete) {
      net.mission.complete = true;
      const p = loadProgress(); p.done ||= {};
      const before = p.done[st.m.id] || 0, xp = st.m.stretch ? starXp(st.m, st.stars) : st.m.xp;
      p.done[st.m.id] = Math.max(before, xp);
      if (st.m.stretch) { p.stars ||= {}; p.stars[st.m.id] = Math.max(p.stars[st.m.id] || 0, st.stars); }
      saveProgress(p);
      const gain = Math.max(0, xp - before);
      this._misCelebrate = { id: st.m.id, xp: gain };
      this.app.toast(`${st.m.stretch ? `Challenge passed ${'★'.repeat(st.stars)}` : 'Mission complete'}: ${st.m.title}${gain ? ` (+${gain} XP)` : ''}`, 'info');
    } else if (st.complete && st.m.stretch) {
      // more stars later: keep improving the build
      const p = loadProgress(); p.stars ||= {};
      if (st.stars > (p.stars[st.m.id] || 0)) {
        const before = p.done?.[st.m.id] || 0, xp = starXp(st.m, st.stars);
        p.stars[st.m.id] = st.stars; (p.done ||= {})[st.m.id] = Math.max(before, xp); saveProgress(p);
        this._misCelebrate = { id: st.m.id, xp: (this._misCelebrate?.id === st.m.id ? this._misCelebrate.xp : 0) + Math.max(0, xp - before) };
        this.app.toast(`${'★'.repeat(st.stars)} ${st.m.title}${xp > before ? ` (+${xp - before} XP)` : ''}`, 'info');
      }
    } else if (!st.complete && net.mission.complete) net.mission.complete = false;
    this.openMissions(false);
    this.misRender(st);
  };

  // ------------------------------------------------------------ missions panel
  P.openMissions = function (toggle = true) {
    if (!this._mis) {
      const box = el('div', { class: 'lab-mis' }), head = el('div', { class: 'lab-mis-h' }), body = el('div', { class: 'lab-mis-b' });
      box.append(head, body);
      this.canvasWrap.append(box);
      this._mis = { box, head, body, view: 'list' };
      box.hidden = true;
    }
    if (toggle) this._mis.box.hidden = !this._mis.box.hidden; else if (this._mis.box.hidden && toggle !== false) this._mis.box.hidden = false;
    if (!this._mis.box.hidden) this.misRender();
  };
  P.misRender = function (st) {
    const M = this._mis; if (!M || M.box.hidden) return;
    const net = this.net, prog = progressInfo(loadProgress()), done = loadProgress().done || {};
    M.head.innerHTML = '';
    const lvl = el('div', { class: 'lab-mis-lvl' }, el('b', { text: `Level ${prog.level} · ${prog.name}` }), el('span', { text: prog.next ? `${prog.xp} / ${prog.next} XP` : `${prog.xp} XP · max level` }));
    M.head.append(el('div', { class: 'lab-mis-t' }, el('span', { class: 'lab-mis-logo', text: '🎓' }), el('b', { text: 'Homelab Academy' }), btn('–', () => { M.box.hidden = true; }, 'lab-x', 'Hide (Missions in the ribbon brings it back)')),
      lvl, bar(prog.next ? (prog.xp - prog.base) / (prog.next - prog.base) : 1, 'xp'));
    const B = M.body; B.innerHTML = '';
    st = st || (net.mission ? evalMission(net, this._labLog || []) : null);
    if (st && M.view !== 'list') {
      const m = st.m;
      B.append(el('div', { class: 'lab-mis-crumb' }, btn('‹ All missions', () => { M.view = 'list'; this.misRender(); }, 'lab-link'), el('span', { class: `lab-pill ${m.kind}`, text: m.kind === 'fix' ? 'Break / fix' : m.kind === 'challenge' ? `Challenge · ${LEVEL[m.level]}` : m.kind === 'job' ? `On site · ${JOB_LEVEL[m.level]}` : LEVEL[m.level] })));
      B.append(el('h3', { text: m.title }), el('p', { class: 'lab-mis-brief', text: m.brief }));
      if (m.intro) {
        // the intro is open until the first step is done, then folds away (click to read again)
        const d = el('details', { class: 'lab-terms lab-about' }); d.open = M.about ?? !st.goals.some((g) => g.ok);
        d.addEventListener('toggle', () => { M.about = d.open; });
        d.append(el('summary', { text: 'About this mission' }), el('p', { class: 'lab-mis-intro', text: m.intro })); B.append(d);
      }
      if (m.terms?.length) {
        const d = el('details', { class: 'lab-terms' }); d.open = !!M.terms; d.addEventListener('toggle', () => { M.terms = d.open; });
        const dl = el('dl'); for (const [t, x] of m.terms) dl.append(el('dt', { text: t }), el('dd', { text: x }));
        d.append(el('summary', { text: `Words to know (${m.terms.length})` }), dl); B.append(d);
      }
      if (st.goals.some((g) => g.why)) B.append(this.misSteps(st, M));
      else {
        const ul = el('ul', { class: 'lab-goals' });
        for (const g of st.goals) ul.append(el('li', { class: g.ok ? 'ok' : '' }, el('span', { class: 'chk', text: g.ok ? '✓' : '' }), el('span', { text: g.text })));
        B.append(ul);
      }
      const req = st.goals.filter((g) => !g.optional);
      B.append(bar(req.filter((g) => g.ok).length / Math.max(1, req.length)));
      if (m.budget) {
        const f = st.spend / m.budget;
        B.append(el('div', { class: 'lab-budget' + (f > 1 ? ' over' : '') }, el('span', { text: 'Budget' }), el('b', { text: `£${st.spend} of £${m.budget}` })), bar(f, f > 1 ? 'over' : 'money'));
      }
      if (st.stretch?.length) {
        const best = loadProgress().stars?.[m.id] || 0;
        B.append(el('div', { class: 'lab-stars' }, el('span', { class: 'big', text: '★'.repeat(st.stars) + '☆'.repeat(3 - st.stars) }), el('small', { text: best ? `best ${'★'.repeat(best)}` : 'pass = ★' })));
        const sl = el('ul', { class: 'lab-goals stretch' });
        for (const g of st.stretch) sl.append(el('li', { class: g.ok && st.complete ? 'ok' : '' }, el('span', { class: 'chk', text: g.ok && st.complete ? '★' : '' }), el('span', { text: g.text })));
        B.append(sl);
        if (!this.is3d) B.append(el('div', { class: 'el-actions' }, btn('Open the 3D rack', () => this.toggle3d(true), 'primary')));
      }
      if (st.complete) {
        const c = this._misCelebrate?.id === m.id ? this._misCelebrate : null;
        B.append(el('div', { class: 'lab-done' }, el('b', { text: `🏆 ${m.stretch ? `Challenge passed ${'★'.repeat(st.stars)}` : 'Mission complete'}${c?.xp ? ` · +${c.xp} XP` : ''}` }), el('p', { text: m.learn }), m.stretch && st.stars < 3 ? el('p', { class: 'note', text: 'Keep tweaking the build for more stars.' }) : ''));
        const next = MISSIONS[MISSIONS.indexOf(m) + 1];
        const row = el('div', { class: 'el-actions' });
        if (next) row.append(btn(`Next: ${next.title}`, () => this.startMission(next.id), 'primary'));
        row.append(btn('Exit mission', () => { delete net.mission; this.commit(); M.view = 'list'; this.refresh(); }));
        B.append(row);
      } else {
        const shown = m.hints ? net.mission.hints || 0 : 0;
        if (shown) { const hl = el('ol', { class: 'lab-hints' }); m.hints.slice(0, shown).forEach((h) => hl.append(el('li', { text: h }))); B.append(hl); }
        const row = el('div', { class: 'el-actions' });
        if (m.hints && shown < m.hints.length) row.append(btn(shown ? 'Another hint' : 'Hint', () => { net.mission.hints = shown + 1; this.misRender(); }));
        row.append(btn('Restart', () => this.startMission(m.id)), btn('Exit', () => { delete net.mission; this.commit(); M.view = 'list'; this.refresh(); }));
        B.append(row);
      }
      return;
    }
    // list
    B.append(el('p', { class: 'lab-mis-brief', text: 'Learn by building: each mission sets up a lab in the drawing and checks your work live. Use the properties panel, the terminal and the browser just like real kit. Installer jobs put you on site at a customer\'s house or office, from your first call-out to a full new-build.' }));
    if (net.mission) B.append(el('div', { class: 'el-actions' }, btn(`Continue: ${missionById(net.mission.id)?.title}`, () => { M.view = 'mission'; this.misRender(); }, 'primary')));
    const groups = [['Lessons', MISSIONS.filter((m) => m.kind === 'lesson')], ['Break / fix', MISSIONS.filter((m) => m.kind === 'fix')], ['Budget challenges (3D rack)', MISSIONS.filter((m) => m.kind === 'challenge')], ...[1, 2, 3, 4].map((lv) => [`Installer jobs — ${JOB_LEVEL[lv]}`, MISSIONS.filter((m) => m.kind === 'job' && m.level === lv)])];
    const starsOf = loadProgress().stars || {};
    for (const [title, list] of groups) {
      B.append(el('h4', { text: title }));
      for (const m of list) {
        const it = el('button', { class: 'lab-mis-item' + (done[m.id] ? ' done' : '') + (net.mission?.id === m.id ? ' on' : '') },
          el('span', { class: 'st', text: done[m.id] ? '✓' : '' }),
          el('span', { class: 'tt' }, el('b', { text: m.title }), el('small', { text: m.budget ? `${LEVEL[m.level]} · £${m.budget} budget · ${ROOM_NAME[m.room] || ''}` : `${m.kind === 'job' ? 'On site' : LEVEL[m.level]} · ${m.goals.length} steps` })),
          m.stretch ? el('span', { class: 'xp stars', text: '★'.repeat(starsOf[m.id] || 0) + '☆'.repeat(3 - (starsOf[m.id] || 0)) }) : el('span', { class: 'xp', text: `${m.xp} XP` }));
        it.addEventListener('click', () => this.startMission(m.id));
        B.append(it);
      }
    }
  };
  // the steps of a lesson: the current one (first unfinished required step, or an unfinished optional
  // step before it) is open with its "why"; "Show me how" reveals the clicks and commands; finished
  // steps fold up and can be clicked to read again
  P.misSteps = function (st, M) {
    const key = st.m.id; if (M.key !== key) { M.key = key; M.open = new Set(); M.how = new Set(); }
    const firstReq = st.goals.findIndex((g) => !g.ok && !g.optional);
    let cur = st.goals.findIndex((g, i) => !g.ok && (firstReq < 0 || i <= firstReq));
    if (cur < 0) cur = firstReq;
    const ol = el('ol', { class: 'lab-steps' });
    st.goals.forEach((g, i) => {
      const open = i === cur || M.open.has(i);
      const li = el('li', { class: `lab-step${g.ok ? ' ok' : ''}${i === cur ? ' cur' : ''}${g.optional ? ' opt' : ''}${open ? ' open' : ''}` });
      const head = el('div', { class: 'lab-step-h' }, el('span', { class: 'chk', text: g.ok ? '✓' : String(i + 1) }), el('span', { class: 'tx', text: g.text }), g.optional ? el('span', { class: 'lab-step-tag', text: 'optional · good habit' }) : '');
      head.addEventListener('click', () => { if (i === cur) return; M.open.has(i) ? M.open.delete(i) : M.open.add(i); this.misRender(); });
      li.append(head);
      if (open) {
        const bd = el('div', { class: 'lab-step-b' });
        if (g.why) bd.append(el('p', { class: 'why' }, el('b', { text: 'Why: ' }), g.why));
        if (g.how.length) {
          if (M.how.has(i)) { const hl = el('ul', { class: 'how' }); for (const h of g.how) hl.append(el('li', { text: h })); bd.append(hl); }
          else bd.append(btn('Show me how', () => { M.how.add(i); if (!g.ok) this.net.mission.hints = (this.net.mission.hints || 0) + 1; this.misRender(); }, 'lab-link'));
        }
        li.append(bd);
      }
      ol.append(li);
    });
    return ol;
  };
  P.startMission = async function (id) {
    const net = this.net;
    if (net.devices.length && !net.mission) {
      const ok = await this.app.modal('Start mission', el('p', { text: 'The mission replaces the network drawing with its own lab. Undo (Ctrl+Z) brings your drawing back.' }), [{ label: 'Cancel', value: false, cancel: true }, { label: 'Start', value: true, primary: true }]);
      if (!ok) return;
    }
    startMission(net, id);
    if (this._mis) { this._mis.about = undefined; this._mis.terms = false; }
    this._labLog = []; this._misCelebrate = null;
    if (this._term) this._term.box.hidden = true;
    if (this._web) { this._web.box.hidden = true; const t = this.webNewTab(null); this._webWin.tabs = [t]; this._web = t; }
    this.sel.clear(); this.commit(); this.fit();
    this.openMissions(false); this._mis.box.hidden = false; this._mis.view = 'mission';
    if (missionById(id)?.kind === 'challenge') { if (this._r3) this._r3._camSet = false; this.toggle3d(true); }
    this.refresh();
  };

  // ------------------------------------------------------------ browser
  P.defaultClient = function () {
    const H = hosts(this.net).filter((h) => h.up && h.ip && !h.wl && isComputer(h.dev) && !OSES[h.osKey]?.roles.includes('router'));
    return (H.find((h) => ['pc', 'laptop'].includes(h.dev.type)) || H[0])?.key || null;
  };
  P.openBrowser = function (clientKey, url) {
    const known = (k) => k && hosts(this.net).some((h) => h.key === k);
    // no machine named: the desktop PC, as you would sit at it — not whichever device was clicked last
    clientKey = known(clientKey) ? clientKey : this.defaultClient() || (known(this._web?.client) ? this._web.client : null);
    if (!clientKey) { this.app.toast('Add a computer with an operating system to browse from (a desktop PC works)', 'warn'); return; }
    if (!this._web) {
      const head = el('div', { class: 'lab-web-h' }), page = el('div', { class: 'lab-web-p' }), tabs = el('div', { class: 'lab-web-tabs' });
      const box = el('div', { class: 'lab-web' }, tabs, head, page);
      box.addEventListener('keydown', (e) => {
        if (!(e.ctrlKey || e.metaKey)) return;
        const k = e.key.toLowerCase();
        if (k === 't') { e.preventDefault(); e.stopPropagation(); this.webTab(null); }
        else if (k === 'w') { e.preventDefault(); e.stopPropagation(); this.webCloseTab(this._web); }
        else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); const T = this._webWin.tabs, i = T.indexOf(this._web); this.webSwitch(T[(i + (e.shiftKey ? T.length - 1 : 1)) % T.length]); }
      }, true);
      this.canvasWrap.append(box);
      const drag = (e) => {
        if (e.target.closest('button,select,input,.lab-web-tab')) return;
        const r = box.getBoundingClientRect(), pr0 = this.canvasWrap.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        const mv = (m) => { box.style.left = `${Math.max(0, m.clientX - pr0.left - dx)}px`; box.style.top = `${Math.max(0, m.clientY - pr0.top - dy)}px`; box.style.right = 'auto'; box.style.bottom = 'auto'; };
        const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
      };
      head.addEventListener('pointerdown', drag); tabs.addEventListener('pointerdown', drag);
      this._webWin = { box, head, page, tabsEl: tabs, tabs: [] };
      this._web = this.webNewTab(clientKey); this._webWin.tabs.push(this._web);
    }
    const Wn = this._webWin, wasHidden = Wn.box.hidden;
    Wn.box.hidden = false;
    // a link from outside (terminal, 🌐 buttons) opens in a new tab once the current one is in use
    if (url && !wasHidden && this._web.url) {
      const same = Wn.tabs.find((t) => t.url === url && t.client === clientKey);
      if (same) { this.webSwitch(same); this.webGo(url, true); return; }
      this.webTab(clientKey, url); return;
    }
    const W = this._web;
    W.client = clientKey;
    this.webHead();
    if (url) this.webGo(url); else { W.res = null; W.url = ''; this.webRender(); W.urlIn.focus(); }
  };
  // tabs: each keeps its own client, address, history and page state; the window parts are shared
  P.webNewTab = function (client) { const Wn = this._webWin; return { box: Wn.box, head: Wn.head, page: Wn.page, client, url: '', res: null, hist: [] }; };
  P.webTab = function (client, url) {
    const Wn = this._webWin;
    if (Wn.tabs.length >= 10) { this.app.toast('Ten tabs is plenty — close one first', 'warn'); return; }
    const t = this.webNewTab(client || this._web?.client || this.defaultClient());
    Wn.tabs.splice(Wn.tabs.indexOf(this._web) + 1, 0, t);
    this.webSwitch(t);
    if (url) this.webGo(url); else this._web.urlIn.focus();
  };
  P.webSwitch = function (t) {
    if (!t) return;
    if (this._web) this._web.scroll = this._webWin.page.scrollTop;
    this._web = t; this.webHead(); this.webRender(); this._webWin.page.scrollTop = t.scroll || 0;
  };
  P.webCloseTab = function (t) {
    const Wn = this._webWin, i = Wn.tabs.indexOf(t);
    if (i < 0) return;
    Wn.tabs.splice(i, 1);
    if (!Wn.tabs.length) { Wn.box.hidden = true; const n = this.webNewTab(t.client); Wn.tabs.push(n); this._web = n; return; }
    if (this._web === t) this.webSwitch(Wn.tabs[Math.min(i, Wn.tabs.length - 1)]); else this.webTabs();
  };
  P.webTabs = function () {
    const Wn = this._webWin, bar = Wn.tabsEl, H = hosts(this.net);
    bar.innerHTML = '';
    for (const t of Wn.tabs) {
      const r = t.res, host = H.find((h) => h.key === t.client);
      const title = !r ? 'New tab' : !r.ok ? (r.blocked ? 'Blocked' : 'Can\'t reach site') : /^[a-z]/.test(r.title || '') && r.target ? `${r.target.name} ${r.title}` : r.title || r.url;
      const tab = el('div', { class: 'lab-web-tab' + (t === this._web ? ' on' : '') + (r && !r.ok ? ' bad' : ''), title: `${t.url || 'New tab'}${host ? ` — on ${host.name}` : ''}` },
        el('span', { class: 'fav', text: !r ? '✦' : !r.ok ? '⚠' : r.ui === 'internet' ? '🌐' : '▦' }), el('span', { class: 't', text: title }),
        btn('×', () => this.webCloseTab(t), 'x', 'Close tab (Ctrl+W)'));
      tab.addEventListener('pointerdown', (e) => { if (e.button === 1) { e.preventDefault(); this.webCloseTab(t); } else if (!e.target.closest('button') && t !== this._web) this.webSwitch(t); });
      bar.append(tab);
    }
    bar.append(btn('+', () => this.webTab(null), 'lab-web-new', 'New tab (Ctrl+T)'));
  };
  P.webHead = function () {
    this.webTabs();
    const W = this._web, H = hosts(this.net).filter((h) => h.ip && (isComputer(h.dev) || h.wl) && !OSES[h.osKey]?.roles.includes('router'));
    W.head.innerHTML = '';
    const urlIn = stop(el('input', { type: 'text', class: 'lab-web-url', value: W.url || '', placeholder: 'http://192.168.1.10:8006  or  pve.lan', spellcheck: 'false' }));
    urlIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.webGo(urlIn.value); });
    W.urlIn = urlIn;
    W.lock = el('span', { class: 'lab-web-lock', text: '' });
    W.head.append(
      btn('‹', () => { W.hist.pop(); const b = W.hist.pop(); if (b) this.webGo(b); }, 'lab-x', 'Back'),
      btn('⟳', () => W.url && this.webGo(W.url, true), 'lab-x', 'Reload'),
      el('div', { class: 'lab-web-bar' }, W.lock, urlIn),
      el('label', { class: 'lab-web-from', text: 'on' }),
      sel(H.map((h) => [h.key, `${h.wl ? h.dev.name + ' → ' : ''}${h.name}`]), W.client, (v) => { W.client = v; if (W.url) this.webGo(W.url, true); }),
      btn('✕', () => { W.box.hidden = true; }, 'lab-x', 'Close the browser (tabs are kept)'));
  };
  P.webGo = function (url, reload) {
    const W = this._web, H = hosts(this.net);
    let C = H.find((h) => h.key === W.client);
    if (!C) { W.client = this.defaultClient(); C = H.find((h) => h.key === W.client); this.webHead(); }
    if (!C) { this.app.toast('No computer to browse from', 'warn'); return; }
    if (!/^[a-z]+:\/\//i.test(url) && parseUrl(url)) { const u = parseUrl(url); url = `${u.scheme}://${url.replace(/^\/+/, '')}`; }
    const r = browse(this.net, C, url, H);
    W.res = r; W.url = r.url || url; if (!reload) W.hist.push(W.url); W.sel = reload ? W.sel : null;
    W.urlIn.value = W.url;
    this.labEvent({ type: 'web', from: C.key, ok: r.ok, to: r.target?.key, ui: r.ui, url: W.url });
    this.webRender();
  };
  P.webRender = function (passive) {
    const W = this._web; if (!W || W.box.hidden) return;
    if (passive && W.url) { const H = hosts(this.net), C = H.find((h) => h.key === W.client); if (C) W.res = browse(this.net, C, W.url, H); }
    const r = W.res, Pg = W.page;
    const keepScroll = Pg.scrollTop; Pg.innerHTML = ''; Pg.className = 'lab-web-p';
    W.lock.textContent = !r ? '' : !r.ok ? 'ⓘ' : r.u?.scheme === 'https' ? (r.ui === 'internet' ? '🔒' : '⚠ Not secure') : 'ⓘ Not secure';
    W.lock.title = r?.ok && r.u?.scheme === 'https' && r.ui !== 'internet' ? 'Self-signed certificate (normal for a homelab — a reverse proxy with Let\'s Encrypt fixes this)' : '';
    this.webTabs();
    if (!r) { Pg.append(this.webStart()); return; }
    if (!r.ok) { Pg.classList.add('err'); Pg.append(el('div', { class: 'lab-web-err' }, el('div', { class: 'ico', text: '☹' }), el('h2', { text: r.blocked ? 'This site was blocked' : 'This site can\'t be reached' }), el('p', { class: 'why', text: '↳ ' + r.why }), el('code', { text: r.code }))); return; }
    const fn = PAGES[r.ui] || (APPS[r.ui] ? PAGES.app : PAGES.generic);
    Pg.classList.add('pg-' + (PAGES[r.ui] ? r.ui : 'app'));
    Pg.append(fn.call(this, r, W));
    Pg.scrollTop = keepScroll;
  };
  P.webStart = function () {
    const box = el('div', { class: 'lab-web-start' }, el('h2', { text: 'Your lab' }), el('p', { text: 'Web interfaces on the network — click to open:' }));
    const grid = el('div', { class: 'lab-web-tiles' });
    for (const h of hosts(this.net)) {
      if (!h.ip) continue;
      for (const s of webPorts(h)) { const u = urlFor(h, s); const b = btn(`${s.ui ? OSES[s.ui]?.label?.split(' ').slice(0, 2).join(' ') || 'Router admin' : APPS[s.app]?.label || s.what}\n${h.name} · ${u.replace(/^https?:\/\//, '')}`, (e) => (e?.ctrlKey || e?.metaKey ? this.webTab(this._web.client, u) : this.webGo(u)), 'lab-tile', 'Click to open · Ctrl+click or middle-click for a new tab'); b.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); this.webTab(this._web.client, u); } }); grid.append(b); }
    }
    box.append(grid.children.length ? grid : el('p', { text: 'Nothing with a web interface yet.' }));
    return box;
  };
  // change the model from a web page, keep the page
  P.webDo = function (fn) { try { fn(); } catch (e) { this.app.toast(e.message, 'error'); return; } this.commit(); this._simCache = null; this.render(); this.renderProps(); this.labTick(); this.webRender(true); };
}

// ================================================================ pages
const card = (title, ...kids) => el('div', { class: 'wcard' }, title ? el('h3', { text: title }) : null, ...kids);
const kv = (rows) => { const t = el('table', { class: 'wkv' }); for (const [a, b] of rows) t.append(el('tr', {}, el('td', { text: a }), el('td', { text: b }))); return t; };
const meter = (label, used, total, fmt) => el('div', { class: 'wmeter' }, el('div', { class: 'l' }, el('span', { text: label }), el('span', { text: `${fmt(used)} of ${fmt(total)}` })), bar(total ? used / total : 0, used > total ? 'over' : used > total * 0.85 ? 'high' : ''));
const dot = (on) => el('span', { class: 'wdot' + (on ? ' on' : '') });
const appHead = (title, sub, cls) => el('div', { class: 'whead ' + (cls || '') }, el('b', { text: title }), el('span', { text: sub }));

const PAGES = {
  proxmox(r, W) {
    const T = r.target, d = T.dev, res = resources(d), cpu = CPUS[hardware(d).cpu];
    const root = el('div', { class: 'wpve' });
    root.append(appHead('Proxmox Virtual Environment', `node ${T.host} · ${OSES.proxmox.label}`, 'pve'));
    const tree = el('div', { class: 'wtree' }), main = el('div', { class: 'wmain' });
    const node = btn(`🖥 ${T.host}`, () => { W.sel = null; this.webRender(); }, 'wnode' + (!W.sel ? ' on' : ''));
    tree.append(el('div', { class: 'wtree-h', text: 'Datacenter' }), node);
    for (const w of apps(d).filter((x) => x.kind === 'vm' || x.kind === 'lxc').sort((a, b) => a.vmid - b.vmid)) tree.append(btn(`${w.kind === 'vm' ? '▣' : '◫'} ${w.vmid} (${w.name})`, () => { W.sel = w.id; this.webRender(); }, 'wvm' + (W.sel === w.id ? ' on' : '') + (w.running === false ? ' off' : '')));
    const w = W.sel && apps(d).find((x) => x.id === W.sel);
    if (w) {
      const run = w.running !== false, inner = res.inner.get(w.id);
      main.append(el('div', { class: 'wbar' }, el('b', { text: `${w.kind === 'vm' ? 'Virtual Machine' : 'Container'} ${w.vmid} (${w.name}) on node ${T.host}` }),
        btn('▶ Start', () => this.webDo(() => { if (res.alloc + (+w.ram) > res.ram && !run) throw new Error(`TASK ERROR: not enough memory — VM needs ${fmtGB(+w.ram)}`); w.running = true; }), 'wbtn', ''),
        btn('⏻ Shutdown', () => this.webDo(() => { w.running = false; }), 'wbtn'),
        btn('>_ Console', () => this.openTerminal(w.id), 'wbtn'),
        btn('🗑 Remove', () => this.webDo(() => { if (run) throw new Error(`VM ${w.vmid} is running — shut it down first`); removeWorkload(d, w.id); W.sel = null; }), 'wbtn danger')));
      main.append(card('Summary', kv([['Status', run ? 'running' : 'stopped'], ['OS', OSES[w.os]?.label || w.os], ['CPU', `${w.cpu} ${w.kind === 'vm' ? 'vCPU (host)' : 'cores'}`], ['Memory', fmtGB(+w.ram)], ['Bootdisk', `${w.disk} GB (local-lvm)`], ['IP', w.ip || '— (no address)'], ['Network', `vmbr0${w.vlan ? `, tag ${w.vlan}` : ''}`]]),
        run ? meter('Memory usage', Math.min(+w.ram, inner?.ram ?? (OSES[w.os]?.ramUse || 0.3)), +w.ram, fmtGB) : null));
      const kids = children(d, w.id);
      if (kids.length) main.append(card('Running inside', ...kids.map((c) => el('div', { class: 'wrow' }, dot(c.running !== false && run), el('span', { text: `${APPS[c.app]?.label || c.name} (${c.kind})` }), el('small', { text: appPorts(c).map(([p]) => p).join(', ') })))));
    } else {
      main.append(el('div', { class: 'wbar' }, el('b', { text: `Node '${T.host}'` }), btn('Create VM', () => { W.form = W.form === 'vm' ? null : 'vm'; this.webRender(); }, 'wbtn primary'), btn('Create CT', () => { W.form = W.form === 'lxc' ? null : 'lxc'; this.webRender(); }, 'wbtn primary'), btn('>_ Shell', () => this.openTerminal(d.id), 'wbtn')));
      if (W.form) {
        const kind = W.form, f = { name: kind === 'vm' ? 'vm' : 'ct', os: kind === 'vm' ? 'ubuntu' : 'debian', cpu: 2, ram: kind === 'vm' ? 2 : 1, disk: kind === 'vm' ? 32 : 8 };
        const inp = (k, label, unit) => { const i = stop(el('input', { type: 'text', value: f[k] })); i.addEventListener('input', () => { f[k] = i.value; }); return el('label', { class: 'wf' }, el('span', { text: label }), i, unit ? el('small', { text: unit }) : null); };
        const oses = Object.entries(OSES).filter(([k, o]) => (kind === 'lxc' ? ['ubuntu', 'debian'].includes(k) : !['proxmox', 'unraid'].includes(k)));
        main.append(card(kind === 'vm' ? 'Create: Virtual Machine' : 'Create: LXC Container', inp('name', kind === 'vm' ? 'Name' : 'Hostname'),
          el('label', { class: 'wf' }, el('span', { text: kind === 'vm' ? 'ISO image' : 'Template' }), sel(oses.map(([k, o]) => [k, o.label]), f.os, (v) => { f.os = v; })),
          inp('cpu', 'Cores'), inp('ram', 'Memory', 'GB'), inp('disk', 'Disk size', 'GB'),
          el('div', { class: 'wbar' }, btn('Finish', () => this.webDo(() => { const x = addWorkload(d, { kind, name: String(f.name).trim() || kind, os: f.os, cpu: Math.max(1, Math.round(+f.cpu) || 1), ram: Math.max(0.25, +f.ram || 1), disk: Math.max(2, +f.disk || 8), running: false }); labAutoAddress(this.net); W.form = null; W.sel = x.id; }), 'wbtn primary'))));
      }
      main.append(card('Summary', kv([['CPU(s)', `${cpu.threads} x ${cpu.label}`], ['Kernel', OSES.proxmox.kernel], ['Uptime', '3 days 04:12']]), meter('CPU usage', res.cpu, res.threads, (x) => `${x.toFixed(1)}`), meter('RAM usage', Math.min(res.alloc, res.ram * 1.5), res.ram, fmtGB), meter('Storage (local-lvm)', res.disk, res.store.total, fmtTB)));
      for (const i of res.issues) main.append(el('p', { class: 'wwarn', text: i.msg }));
    }
    root.append(el('div', { class: 'wsplit' }, tree, main));
    return root;
  },
  pihole(r, W) { return dnsPage.call(this, r, W, 'Pi-hole', 'ph'); },
  adguard(r, W) { return dnsPage.call(this, r, W, 'AdGuard Home', 'ag'); },
  truenas(r, W) { return nasPage.call(this, r, W, 'TrueNAS', 'tn'); },
  unraid(r, W) { return nasPage.call(this, r, W, 'Unraid', 'ur'); },
  omv(r, W) { return nasPage.call(this, r, W, 'openmediavault', 'omv'); },
  router(r, W) {
    const d = r.target.dev, net = this.net, H = hosts(net);
    const root = el('div', { class: 'wrouter' }, appHead(`${spec(d).label} — ${d.name}`, 'Administration', 'rt'));
    const aw = activeWan(net, d.id), wan = aw.dev;
    const lines = aw.lines.map((w) => `${w.d.name}: ${w.up ? (w.d === wan ? 'in use' : 'standby') : 'down'}`).join(' · ');
    root.append(card('Status', kv([['Internet', wan ? `Connected via ${wan.name}${aw.backup ? ' (backup — main line down)' : ''} · ${wan.isp ?? spec(wan).isp} Mb/s` : aw.down ? `Down — ${aw.down.name} has no service` : 'No WAN'], ...(aw.lines.length > 1 ? [['Lines', lines]] : []), ['WAN address', wan && spec(wan).cgnat ? '100.72.18.44 (shared — CGNAT)' : net.wanIp || '81.2.69.142'], ['LAN', `${d.ip}/${d.prefix || 24}`], ...((d.vlans || []).map((f) => [`VLAN ${f.vlan}`, `${f.ip}/${f.prefix || 24}`]))])));
    const leases = H.filter((h) => h.ip && h.gw && (h.gw === d.ip || (d.vlans || []).some((f) => f.ip === h.gw)));
    const t = el('table', { class: 'wtable' }, el('tr', {}, el('th', { text: 'Host' }), el('th', { text: 'IP' }), el('th', { text: 'VLAN' })));
    for (const h of leases) t.append(el('tr', {}, el('td', { text: h.host }), el('td', { text: h.ip }), el('td', { text: String(h.vlan) })));
    root.append(card(`DHCP clients (${leases.length})`, t));
    const f = { dns: d.dns || '', fw: d.fw || '', fwd: d.forwards || '', vl: (d.vlans || []).map((x) => `${x.vlan} ${x.ip}/${x.prefix || 24}`).join('\n') };
    const ta = (k, label, ph) => { const x = stop(el('textarea', { rows: 3, placeholder: ph })); x.value = f[k]; x.addEventListener('input', () => { f[k] = x.value; }); return el('label', { class: 'wf col' }, el('span', { text: label }), x); };
    const dns = stop(el('input', { type: 'text', value: f.dns, placeholder: `${d.ip} (this router)` })); dns.addEventListener('input', () => { f.dns = dns.value; });
    root.append(card('Settings', el('label', { class: 'wf' }, el('span', { text: 'DHCP DNS server' }), dns), ta('vl', 'VLAN interfaces', '20 192.168.20.1/24'), ta('fwd', 'Port forwarding', '443 192.168.1.20'), ta('fw', 'Firewall rules (first match)', 'block 192.168.20.0/24 any'),
      el('div', { class: 'wbar' }, btn('Save & apply', () => this.webDo(() => { d.dns = f.dns.trim() || undefined; d.fw = f.fw; d.forwards = f.fwd; d.vlans = f.vl.split('\n').map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 2 && +p[0] > 1).map(([v, ip]) => ({ vlan: +v, ip: ip.split('/')[0], prefix: +(ip.split('/')[1] || 24) })); }), 'wbtn primary'))));
    const fw = parseForwards(d.forwards);
    if (fw.length && wan && spec(wan).cgnat) root.append(card('Port forwarding will not work', el('div', { class: 'wrow' }, el('span', { text: `${wan.name} shares one public IPv4 address with other customers (CGNAT), so nothing outside can reach these forwards. Use a VPN overlay or tunnel, or IPv6.` }))));
    if (fw.length) root.append(card('Open to the Internet', ...fw.map((x) => el('div', { class: 'wrow' }, el('span', { text: `:${x.port} → ${x.to}:${x.toPort}` }), [22, 3389, 445, 8006, 3306, 5432].includes(x.toPort) ? el('small', { class: 'bad', text: 'dangerous' }) : null))));
    return root;
  },
  portainer(r) {
    const T = r.target, d = T.dev, env = T.wl ? T.wl.id : null;
    const root = el('div', { class: 'wport' }, appHead('Portainer', `environment: ${T.name} (local)`, 'po'));
    const list = apps(d).filter((w) => w.kind === 'docker' && (w.parent || null) === env);
    const t = el('table', { class: 'wtable' }, el('tr', {}, el('th', { text: 'Name' }), el('th', { text: 'State' }), el('th', { text: 'Image' }), el('th', { text: 'Published ports' }), el('th', { text: '' })));
    for (const w of list) {
      const run = w.running !== false;
      t.append(el('tr', {}, el('td', { text: w.name }), el('td', {}, el('span', { class: 'wstate ' + (run ? 'on' : ''), text: run ? 'running' : 'exited' })), el('td', { text: APPS[w.app]?.image || '' }), el('td', { text: appPorts(w).map(([p, pr]) => `${p}${pr === 'udp' ? '/udp' : ''}`).join(', ') }),
        el('td', {}, btn(run ? 'Stop' : 'Start', () => this.webDo(() => { w.running = !run; }), 'wbtn'), btn('Remove', () => this.webDo(() => { if (w.app === 'portainer') throw new Error('Portainer cannot remove itself'); removeWorkload(d, w.id); }), 'wbtn danger'))));
    }
    root.append(card(`Containers (${list.length})`, t));
    const add = { app: 'uptimekuma' };
    root.append(card('Add container', el('div', { class: 'wbar' }, sel(Object.entries(APPS).map(([k, a]) => [k, `${a.image} — ${a.label}`]), add.app, (v) => { add.app = v; }), btn('Deploy the container', () => this.webDo(() => {
      const ports = new Set(); for (const w of apps(d)) if ((w.parent || null) === env && w.running !== false && w.kind === 'docker') for (const [p, pr] of appPorts(w)) ports.add(`${p}/${pr}`);
      const clash = appPorts({ app: add.app }).find(([p, pr]) => ports.has(`${p}/${pr}`)); if (clash) throw new Error(`Bind for 0.0.0.0:${clash[0]} failed: port is already allocated`);
      addWorkload(d, { kind: 'docker', app: add.app, parent: env });
    }), 'wbtn primary'))));
    return root;
  },
  uptimekuma(r) {
    const T = r.target, net = this.net, H = hosts(net);
    const root = el('div', { class: 'wkuma' }, appHead('Uptime Kuma', `monitoring from ${T.name}`, 'uk'));
    const rows = [];
    for (const h of H) { if (!h.ip || h.key === T.key) continue; for (const s of webPorts(h)) { const R = reach(net, T, h.ip, { port: s.port }, H); rows.push([`${s.ui ? OSES[s.ui]?.label.split(' ').slice(0, 2).join(' ') || 'Router admin' : APPS[s.app]?.label || s.what} (${h.name})`, R]); } }
    const up = rows.filter(([, R]) => R.ok).length;
    root.append(el('div', { class: 'wstats' }, el('div', { class: 'ok' }, el('b', { text: String(up) }), el('span', { text: 'Up' })), el('div', { class: 'bad' }, el('b', { text: String(rows.length - up) }), el('span', { text: 'Down' }))));
    const list = card('Monitors');
    for (const [n, R] of rows) list.append(el('div', { class: 'wrow' }, el('span', { class: 'wstate ' + (R.ok ? 'on' : 'bad'), text: R.ok ? `${Math.round(100)}%` : 'DOWN' }), el('span', { text: n }), el('small', { text: R.ok ? `${R.ms.toFixed(1)} ms` : R.why })));
    root.append(list);
    return root;
  },
  homeassistant(r) { return haPage.call(this, r); },
  haos(r) { return haPage.call(this, r); },
  jellyfin(r) { return mediaPage.call(this, r, 'Jellyfin'); },
  plex(r) { return mediaPage.call(this, r, 'Plex'); },
  internet(r) {
    return el('div', { class: 'wnet' }, el('h1', { text: r.title }), el('p', { text: `${r.u.host} — loaded over the Internet in ${r.ms.toFixed(0)} ms via ${r.target ? 'your router (NAT)' : ''}.` }), el('p', { class: 'muted', text: 'The simulator does not fetch real web pages: this only shows that the site is reachable from this machine.' }));
  },
  app(r) {
    const a = APPS[r.ui] || {}, T = r.target, w = r.svc?.wl;
    return el('div', { class: 'wapp' }, appHead(a.label || r.title, a.note || '', 'ap'),
      card('', el('p', { text: `${a.label} is running in ${w?.kind === 'docker' ? 'a Docker container' : w?.kind === 'addon' ? 'a Home Assistant add-on' : 'a service'} on ${T.wl ? `${T.name} (${T.wl.kind === 'vm' ? 'VM' : 'LXC'} on ${T.dev.name})` : T.name}.` }),
        kv([['Address', `${T.ip}:${r.u.port}`], ['Image', a.image || '—'], ['Memory', fmtGB(+(w?.ram ?? a.ram ?? 0))], ['Disk', `${w?.disk ?? a.disk ?? 0} GB`]]),
        el('div', { class: 'wlogin' }, el('input', { type: 'text', placeholder: 'Username', disabled: true }), el('input', { type: 'password', placeholder: 'Password', disabled: true }), el('button', { class: 'wbtn primary', text: 'Sign in', disabled: true }))));
  },
  // an IP camera's / NVR's own web page: activation on first visit, sign in, live view, network settings
  camera(r, W) {
    const T = r.target, d = T.dev, isNvr = d.type === 'nvr';
    const root = el('div', { class: 'wcam' }, appHead(`${isNvr ? 'Vistacam NVR' : 'Vistacam'} — ${d.name}`, `${spec(d).label} · ${T.ip}`, 'cam'));
    const pw = () => stop(el('input', { type: 'password', placeholder: 'Password' }));
    if (needsActivation(d)) {
      const a = pw(), b = stop(el('input', { type: 'password', placeholder: 'Confirm password' })), hint = el('p', { class: 'wnote', text: 'At least 8 characters, letters and numbers. Write it down — the customer will need it, and a forgotten camera password means a factory reset.' });
      const go = () => this.webDo(() => { if (a.value !== b.value) throw new Error('The passwords do not match'); activate(d, a.value); (W.camAuth ||= new Set()).add(d.id); this.labEvent({ type: 'activate', from: W.client, to: T.key }); });
      b.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      a.addEventListener('input', () => { const p = passwordProblem(a.value); hint.textContent = a.value ? (p ? `Weak — ${p}` : 'Strong password ✓') : hint.textContent; hint.className = 'wnote ' + (a.value ? (p ? 'bad' : 'good') : ''); });
      root.append(card('Activation', el('p', { text: 'This device is not activated. Create the admin password to activate it.' }), el('label', { class: 'wf' }, el('span', { text: 'User name' }), el('input', { type: 'text', value: 'admin', disabled: true })), el('label', { class: 'wf' }, el('span', { text: 'Password' }), a), el('label', { class: 'wf' }, el('span', { text: 'Confirm' }), b), hint, el('div', { class: 'wbar' }, btn('Activate', go, 'wbtn primary'))));
      return root;
    }
    if (!(W.camAuth ||= new Set()).has(d.id)) {
      const a = pw(), go = () => { if (!checkPassword(d, a.value)) { this.app.toast('Wrong user name or password', 'error'); return; } W.camAuth.add(d.id); this.labEvent({ type: 'camlogin', from: W.client, to: T.key }); this.webRender(); };
      a.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      root.append(card('Sign in', el('div', { class: 'wlogin' }, el('input', { type: 'text', value: 'admin', disabled: true }), a, btn('Login', go, 'wbtn primary'))));
      return root;
    }
    const tab = W.camTab || 'live', tabs = el('div', { class: 'wbar wtabs' });
    for (const [k, l] of [['live', 'Live view'], ['net', 'Network'], ['info', 'Device info']]) tabs.append(btn(l, () => { W.camTab = k; this.webRender(); }, 'wbtn' + (tab === k ? ' primary' : '')));
    root.append(tabs);
    if (tab === 'live') {
      if (isNvr) {
        const H = hosts(this.net), cams = H.filter((h) => isCam(h.dev) && h.dev.type !== 'nvr' && h.ip);
        const grid = el('div', { class: 'wcam-grid' });
        cams.slice(0, 8).forEach((h, i) => { const ok = reach(this.net, T, h.ip, { port: 554 }, H).ok && !needsActivation(h.dev); grid.append(el('div', { class: 'wcam-view' + (ok ? '' : ' off') }, el('span', { text: `D${i + 1} ${h.name}` }), el('b', { text: ok ? '' : needsActivation(h.dev) ? 'Not activated' : 'No video — not reachable' }))); });
        root.append(card(`Channels (${Math.min(8, cams.length)} of 8)`, cams.length ? grid : el('p', { text: 'No cameras with an address on the network yet.' })));
      } else root.append(card('', el('div', { class: 'wcam-view big' }, el('span', { text: `${d.name}  ${new Date().toISOString().slice(0, 10)}` }), el('b', { text: '● LIVE (simulated)' })), kv([['Stream', `rtsp://${T.ip}:554/Streaming/Channels/101`], ['Resolution', d.type === 'doorbell' ? '2560 × 1920' : '2688 × 1520 @ 25 fps']])));
    } else if (tab === 'info') {
      root.append(card('Device information', kv([['Model', spec(d).label], ['Device name', d.name], ['MAC address', camMac(T)], ['Firmware', `V5.${d.id.length % 8}.${d.type.length} (simulated)`], ['Ports', 'HTTP 80 · RTSP 554 · SDK 8000']])));
    } else {
      const f = { dhcp: d.addr === 'dhcp', ip: d.ip || '', prefix: d.prefix || 24, gw: d.gw || '', dns: d.dns || '' };
      const inp = (k, ph) => { const x = stop(el('input', { type: 'text', value: f[k], placeholder: ph })); x.addEventListener('input', () => { f[k] = x.value; }); return x; };
      const dh = stop(el('input', { type: 'checkbox', checked: f.dhcp || null })); dh.addEventListener('change', () => { f.dhcp = dh.checked; });
      root.append(card('TCP/IP', el('label', { class: 'wf' }, el('span', { text: 'DHCP' }), dh),
        el('label', { class: 'wf' }, el('span', { text: 'IPv4 address' }), inp('ip', '192.168.1.64')), el('label', { class: 'wf' }, el('span', { text: 'Prefix (/24 = 255.255.255.0)' }), inp('prefix', '24')),
        el('label', { class: 'wf' }, el('span', { text: 'Default gateway' }), inp('gw', '192.168.1.1')), el('label', { class: 'wf' }, el('span', { text: 'DNS server' }), inp('dns', '')),
        el('p', { class: 'wnote', text: 'Pick a free address in the customer\'s subnet with their router as the gateway. After saving, the camera moves to the new address — this page stops answering, so open the new address.' }),
        el('div', { class: 'wbar' }, btn('Save', () => this.webDo(() => { const was = d.ip; setCamNet(d, f); if (f.dhcp) labAutoAddress(this.net); if (!f.dhcp && d.ip !== was) { this.app.toast(`Camera now at ${d.ip} — open http://${d.ip}`); } }), 'wbtn primary'))));
    }
    return root;
  },
  generic(r) { return el('div', { class: 'wapp' }, appHead(r.title, `${r.target.name} · port ${r.u.port}`, 'ap'), card('', el('p', { text: `${r.svc?.what || 'A web page'} served by ${r.target.name}.` }))); },
};

function dnsPage(r, W, title, cls) {
  const T = r.target, net = this.net, H = hosts(net), w = r.svc?.wl;
  const clients = H.filter((h) => h.ip && resolverOf(net, h, H) === T.ip);
  const q = clients.length * 940 + 120, blocked = w?.blocking === false ? 0 : Math.round(q * 0.21);
  const root = el('div', { class: 'wdns' }, appHead(title, `on ${T.name} (${T.ip})`, cls));
  const on = w?.blocking !== false;
  root.append(el('div', { class: 'wstats' }, el('div', { class: 'b1' }, el('b', { text: q.toLocaleString('en-GB') }), el('span', { text: 'Total queries' })), el('div', { class: 'b2' }, el('b', { text: blocked.toLocaleString('en-GB') }), el('span', { text: 'Queries blocked' })), el('div', { class: 'b3' }, el('b', { text: `${q ? (blocked / q * 100).toFixed(1) : 0}%` }), el('span', { text: 'Percent blocked' })), el('div', { class: 'b4' }, el('b', { text: '1,184,215' }), el('span', { text: 'Domains on lists' }))));
  root.append(card('Blocking', el('div', { class: 'wbar' }, el('span', { class: 'wstate ' + (on ? 'on' : 'bad'), text: on ? 'Enabled' : 'Disabled' }), w ? btn(on ? 'Disable blocking' : 'Enable blocking', () => this.webDo(() => { w.blocking = on ? false : undefined; }), 'wbtn') : null)));
  const rt = net.devices.find((d) => spec(d).l3);
  if (!clients.length) root.append(el('p', { class: 'wwarn', text: `No device uses ${title} yet. Set ${rt ? `${rt.name}'s` : 'the router\'s'} "DNS for DHCP" to ${T.ip} so every device asks it.` }));
  root.append(card(`Clients (${clients.length})`, ...clients.map((h) => el('div', { class: 'wrow' }, el('span', { text: h.host }), el('small', { text: h.ip })))));
  root.append(card('Top blocked domains', ...ADS.slice(0, 6).map((a, i) => el('div', { class: 'wrow' }, el('span', { text: a }), el('small', { text: on ? String(Math.round(blocked / (i + 2) / 3)) : '0' })))));
  return root;
}
function nasPage(r, W, title, cls) {
  const T = r.target, d = T.dev, st = storage(d), res = resources(d);
  const root = el('div', { class: 'wnas' }, appHead(title, `${T.name} · ${OSES[osOf(d)]?.label}`, cls));
  const lay = { single: 'Stripe', mirror: 'Mirror', raidz1: 'RAIDZ1', raidz2: 'RAIDZ2', unraid: 'Parity array' }[st.layout];
  root.append(card('Storage', st.data.length ? kv([['Pool', 'tank'], ['Layout', `${lay} · ${st.data.length} × ${fmtTB(Math.min(...st.data.map((x) => x.gb)))}`], ['Status', st.err ? `FAULTED — ${st.err}` : st.redundancy ? 'ONLINE · healthy' : 'ONLINE · no redundancy!'], ['Usable', fmtTB(st.usable)]]) : el('p', { class: 'wwarn', text: 'No data disks — add drives under Hardware.' }), st.data.length ? meter('Used', res.disk, st.usable, fmtTB) : null));
  root.append(card('System', kv([['CPU', CPUS[hardware(d).cpu].label], ['Memory', `${fmtGB(res.alloc)} of ${res.ram} GB`], ['Boot', st.boot ? `${fmtTB(st.boot.gb)} ${st.boot.type.toUpperCase()}` : '—']])));
  const list = apps(d).filter((w) => !w.parent && w.kind === 'docker');
  const t = el('div', {});
  for (const w of list) { const run = w.running !== false; t.append(el('div', { class: 'wrow' }, dot(run), el('span', { text: APPS[w.app]?.label || w.name }), el('small', { text: appPorts(w).map(([p]) => p).join(', ') }), btn(run ? 'Stop' : 'Start', () => this.webDo(() => { w.running = !run; }), 'wbtn'))); }
  const add = { app: 'immich' };
  const err = canHost(d, 'docker', null);
  root.append(card(`Apps (${list.length})`, t, err ? el('p', { class: 'wwarn', text: err }) : el('div', { class: 'wbar' }, sel(Object.entries(APPS).map(([k, a]) => [k, a.label]), add.app, (v) => { add.app = v; }), btn('Install', () => this.webDo(() => addWorkload(d, { kind: 'docker', app: add.app })), 'wbtn primary'))));
  for (const i of res.issues) root.append(el('p', { class: 'wwarn', text: i.msg }));
  return root;
}
function haPage(r) {
  const T = r.target, net = this.net, d = T.dev;
  const root = el('div', { class: 'wha' }, appHead('Home Assistant', 'Overview', 'ha'));
  const cams = net.devices.filter((x) => x.type === 'camera'), iot = net.devices.filter((x) => ['iot', 'tv', 'printer'].includes(x.type));
  const tiles = el('div', { class: 'wtiles' });
  for (const c of cams) tiles.append(el('div', { class: 'wtile cam' }, el('b', { text: c.name }), el('span', { text: c.ip ? `rtsp://${c.ip}:554` : 'no IP' })));
  for (const x of iot) tiles.append(el('div', { class: 'wtile' }, el('b', { text: x.name }), el('span', { text: x.ip || 'offline' })));
  tiles.append(el('div', { class: 'wtile' }, el('b', { text: '21.4 °C' }), el('span', { text: 'Living room' })), el('div', { class: 'wtile' }, el('b', { text: 'On' }), el('span', { text: 'Hall light' })));
  root.append(tiles);
  const add = apps(d).filter((w) => w.kind === 'addon' || (w.parent || null) === (T.wl?.id || null));
  root.append(card('Add-ons', ...add.map((w) => el('div', { class: 'wrow' }, dot(w.running !== false), el('span', { text: APPS[w.app]?.label || w.name })))));
  return root;
}
function mediaPage(r, title) {
  const T = r.target, d = T.dev, cpu = CPUS[hardware(d)?.cpu];
  return el('div', { class: 'wmedia' }, appHead(title, `on ${T.name}`, 'jf'),
    el('div', { class: 'wtiles' }, ...['Movies', 'TV Shows', 'Music', 'Home videos'].map((x) => el('div', { class: 'wtile poster' }, el('b', { text: x })))),
    card('Playback', el('p', { text: cpu?.igpu ? `Hardware transcoding available: ${cpu.igpu}.` : 'No iGPU passed through — transcoding uses the CPU (about 2–4 cores per 4K stream).' })));
}
export { envOs, isOn };
