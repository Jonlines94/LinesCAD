// Panel Academy panel (Electronics → Power → Missions): mission list by level, the running
// mission's steps (why / show me how), scenario buttons, completion and XP. The mission logic
// lives in powermissions.js; this file only draws it and feeds it the user's actions.
import { el } from './forms.js';
import { POWER_MISSIONS, MissionRun, startPowerMission, loadPowerProgress, savePowerProgress, powerLevel, awardXp, PANEL_LEVEL_NAMES } from './powermissions.js';
import { powerIssues } from './powersim.js';

const LEVEL_TITLE = (n) => (PANEL_LEVEL_NAMES && PANEL_LEVEL_NAMES[n]) || `Level ${n}`;

export class PowerMissionPanel {
  constructor(pw) {
    this.pw = pw; this.view = 'list'; this.run = null; this._last = 0; this._sig = '';
    this.box = el('div', { class: 'pw-mis', hidden: true });
    pw.canvasWrap.append(this.box);
    this.box.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.box.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  }
  get isOpen() { return !this.box.hidden; }
  open(id) {
    this.box.hidden = false;
    const cur = this.pw.doc.mission;
    if (id) return this.start(id);
    if (cur && POWER_MISSIONS.find((m) => m.id === cur.id)) { this.ensureRun(); this.view = 'run'; } else this.view = 'list';
    this.render();
  }
  close() { this.box.hidden = true; this.pw.app.renderRibbon(); }
  toggle() { if (this.isOpen) this.close(); else this.open(); }

  ensureRun() {
    const doc = this.pw.doc, st = doc.mission;
    if (!st) { this.run = null; return null; }
    if (!this.run || this.run.doc !== doc || this.run.m.id !== st.id) { const m = POWER_MISSIONS.find((x) => x.id === st.id); this.run = m ? new MissionRun(m, doc) : null; this._sig = ''; }
    return this.run;
  }
  start(id) {
    const pw = this.pw;
    if (pw.doc.parts.length && !pw.doc.mission && !confirm('Starting a mission replaces the panel on this tab. Continue? (Undo brings it back.)')) return;
    const m = startPowerMission(pw.doc, id); if (!m) return;
    pw._sim = null; pw.sel.clear(); pw.place = null; pw.wiring = null;
    this.run = new MissionRun(m, pw.doc); this._sig = ''; this.view = 'run'; this.box.hidden = false;
    pw.commit(); pw.fit(); pw.app.renderRibbon();
    this.render();
  }
  exit() { delete this.pw.doc.mission; this.run = null; this.view = 'list'; this.pw.commit(); this.render(); }

  // ---- hooks from PowerUI
  onEvent(e) { this.ensureRun()?.record(e); this._last = 0; }
  onOperate(p, op, down) { this.ensureRun()?.opEvent(p, op, down); this._last = 0; }
  onTest(r, keys) { this.ensureRun()?.testEvent(r, keys); this._last = 0; }
  onCheck(iss) { this.ensureRun()?.record({ type: 'check', issues: iss }); this._last = 0; }
  tick() {
    if (!this.isOpen || this.view !== 'run') return;
    const now = performance.now(); if (now - this._last < 300) return; this._last = now;
    this.evaluate();
  }
  evaluate() {
    const run = this.ensureRun(); if (!run) { if (this.view === 'run') { this.view = 'list'; this.render(); } return; }
    let r; try { r = run.evaluate(this.pw.sim); } catch (e) { console.warn('mission', e); return; }
    if (r.newly) this.award(run.m);
    const sig = r.goals.map((g) => (g.ok ? 1 : 0)).join('') + (r.complete ? 'c' : '');
    if (sig !== this._sig) {
      const n = r.goals.filter((g) => g.ok).length, first = !this._sig, up = n > (this._n ?? n);
      this._sig = sig; this._n = n; this.result = r; this.render();
      if (!first && up && !r.newly) this.pw.app.toast(`Step done (${n}/${r.goals.length})`);
    }
  }
  award(m) {
    const st = this.pw.doc.mission; const P = loadPowerProgress(); P.done ||= {};
    const xp = awardXp(m, st.hints);
    const had = P.done[m.id] || 0;
    if (xp > had) { P.xp = (P.xp || 0) + xp - had; P.done[m.id] = xp; savePowerProgress(P); }
    this.pw.app.toast(`Mission complete: ${m.title} · +${Math.max(0, xp - had)} XP`);
    this.pw.app.commit();
  }

  // ---- drawing
  render() {
    const b = this.box; b.innerHTML = '';
    const P = loadPowerProgress(), L = powerLevel(P.xp || 0);
    const close = el('button', { class: 'x', title: 'Close', text: '×' }); close.addEventListener('click', () => this.close());
    b.append(el('div', { class: 'pw-mis-head' }, el('div', { class: 'grow' }, el('b', { text: 'Panel Academy' }), el('small', { text: `${L.name} · ${P.xp || 0} XP${L.next ? ` · ${L.next - (P.xp || 0)} to next level` : ''}` })), close));
    b.append(el('div', { class: 'pg-bar' }, el('i', { style: { width: `${L.next ? ((P.xp - L.base) / (L.next - L.base)) * 100 : 100}%` } })));
    if (this.view === 'run' && this.ensureRun()) this.renderRun(b); else this.renderList(b, P);
  }
  renderList(b, P) {
    b.append(el('p', { class: 'pw-mis-note', text: 'Learn to build and fault-find real panels in a safe simulator. Everything here is simulated: figures are typical values, and this is training, not a qualification to work on live equipment.' }));
    const list = el('div', { class: 'pw-mis-list' });
    let lvl = 0;
    for (const m of POWER_MISSIONS) {
      if (m.level !== lvl) { lvl = m.level; list.append(el('h4', { text: LEVEL_TITLE(lvl) })); }
      const done = P.done?.[m.id];
      const it = el('button', { class: 'pw-mis-item' + (done ? ' done' : '') }, el('span', { class: 'tick', text: done ? '✓' : m.kind === 'fix' ? '🔧' : '○' }), el('div', { class: 'grow' }, el('b', { text: m.title }), el('small', { text: `${m.kind === 'fix' ? 'Fault finding' : 'Lesson'} · about ${m.min || 5} min · ${m.xp} XP${done ? ` · earned ${done}` : ''}` })));
      it.addEventListener('click', () => this.start(m.id));
      list.append(it);
    }
    b.append(list);
  }
  renderRun(b) {
    const run = this.run, m = run.m, st = this.pw.doc.mission;
    const r = this.result && this.result.m === m ? this.result : run.evaluate(this.pw.sim);
    this.result = r; if (!this._sig) this._sig = r.goals.map((g) => (g.ok ? 1 : 0)).join('') + (r.complete ? 'c' : '');
    const back = el('button', { class: 'mini', text: '← All missions' }); back.addEventListener('click', () => { this.view = 'list'; this.render(); });
    b.append(el('div', { class: 'pw-mis-top' }, back), el('h3', { text: m.title }));
    const anyDone = r.goals.some((g) => g.ok);
    if (m.intro) b.append(el('details', { class: 'pw-mis-about', open: !anyDone }, el('summary', { text: 'About this mission' }), el('p', { text: m.intro })));
    if (m.terms?.length) b.append(el('details', { class: 'pw-mis-about' }, el('summary', { text: 'Words to know' }), el('dl', {}, ...m.terms.flatMap(([w, d]) => [el('dt', { text: w }), el('dd', { text: d })]))));
    if (m.actions?.length) {
      const row = el('div', { class: 'pw-mis-acts' });
      for (const a of m.actions) { const x = el('button', { text: a.label }); x.addEventListener('click', () => { run.action(a.id, this.pw.sim); this.pw.commit(); this._last = 0; this.evaluate(); }); row.append(x); }
      b.append(el('h4', { text: 'Scenario' }), row);
    }
    const steps = el('ol', { class: 'pw-mis-steps' });
    const cur = r.goals.findIndex((g) => !g.ok && !g.optional);
    r.goals.forEach((g, i) => {
      const open = i === cur || (this._openStep === i);
      const li = el('li', { class: (g.ok ? 'ok' : '') + (i === cur ? ' cur' : '') + (g.optional ? ' opt' : '') });
      const head = el('div', { class: 'st-h' }, el('span', { class: 'st-n', text: g.ok ? '✓' : String(i + 1) }), el('span', { text: g.text + (g.optional ? ' (optional)' : '') }));
      head.addEventListener('click', () => { this._openStep = this._openStep === i ? null : i; this.render(); });
      li.append(head);
      if (open && !g.ok || (g.ok && this._openStep === i)) {
        if (g.why) li.append(el('p', { class: 'st-why' }, el('b', { text: 'Why: ' }), g.why));
        if (g.how?.length) {
          const shown = (st.shown ||= []).includes(i);
          if (shown) li.append(el('ul', { class: 'st-how' }, ...g.how.map((h) => el('li', { text: h }))));
          else { const sh = el('button', { class: 'mini', text: 'Show me how' }); sh.addEventListener('click', () => { st.shown.push(i); st.hints = (st.hints || 0) + 1; this.render(); }); li.append(sh); }
        }
      }
      steps.append(li);
    });
    b.append(el('h4', { text: `Steps · ${r.goals.filter((g) => g.ok).length} of ${r.goals.length}` }), steps);
    if (r.complete) {
      const next = POWER_MISSIONS[POWER_MISSIONS.indexOf(m) + 1];
      const row = el('div', { class: 'pw-mis-acts' });
      if (next) { const n = el('button', { class: 'primary', text: `Next: ${next.title}` }); n.addEventListener('click', () => this.start(next.id)); row.append(n); }
      b.append(el('div', { class: 'pw-mis-done' }, el('b', { text: 'Mission complete' }), m.learn ? el('p', { text: m.learn }) : null, row));
    }
    const foot = el('div', { class: 'pw-mis-acts foot' });
    const chk = el('button', { text: 'Check my work' }); chk.addEventListener('click', () => { const iss = powerIssues(this.pw.doc, this.pw.sim); this.onCheck(iss); this.evaluate(); this.pw.app.toast(iss.length ? `${iss.length} problem${iss.length > 1 ? 's' : ''} found — see the Check list` : 'No problems found by the checker'); });
    const rs = el('button', { text: 'Restart' }); rs.addEventListener('click', () => { delete this.pw.doc.mission; this.start(m.id); });
    const ex = el('button', { text: 'Exit mission' }); ex.addEventListener('click', () => this.exit());
    foot.append(chk, rs, ex);
    b.append(foot);
  }
}

export function installPowerMissions(PowerUI) {
  const P = PowerUI.prototype;
  Object.defineProperty(P, 'mis', { get() { return this._mis; }, configurable: true });
  P.showMissions = function () { this._mis ||= new PowerMissionPanel(this); this._mis.open(); this.app.renderRibbon(); };
  P.openMissions = function (id) { this._mis ||= new PowerMissionPanel(this); if (id) this._mis.open(id); else this._mis.toggle(); this.app.renderRibbon(); };
}
