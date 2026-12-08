// Design Studio lesson panel: list of CAD lessons, the running lesson's steps (why / show me how),
// completion + XP. Checks run after every rebuild against the real model (cadlessons.js).
import { el } from './forms.js';
import { CAD_LESSONS, CadLessonRun, cadContext, loadCadProgress, saveCadProgress, cadXp } from './cadlessons.js';

export function installCadLessons(App) {
  const wrap = (name, after) => { const orig = App.prototype[name]; App.prototype[name] = function (...a) { const r = orig.apply(this, a); try { after.call(this, r, a); } catch (e) { console.warn('lessons', e); } return r; }; };
  wrap('applyRebuild', function () { if (this._cad?.run) this.cadEvaluate(); });
  const exp = App.prototype.exportAs;
  App.prototype.exportAs = async function (format, opts) { const before = this._exportCount || 0; await exp.call(this, format, opts); this._exportCount = before + 1; if (['stl', '3mf'].includes(format)) this.cadEvent({ type: 'export', format }); };
  const slicer = App.prototype.sendToSlicer;
  if (slicer) App.prototype.sendToSlicer = async function (...a) { const r = await slicer.apply(this, a); this.cadEvent({ type: 'export', format: 'slicer' }); return r; };

  Object.assign(App.prototype, {
    cadPanel() {
      if (!this._cad) {
        const box = el('div', { class: 'pw-mis cad-mis', hidden: true });
        box.addEventListener('pointerdown', (e) => e.stopPropagation());
        box.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
        box.addEventListener('keydown', (e) => e.stopPropagation());
        document.querySelector('#viewport').append(box);
        this._cad = { box, run: null, view: 'list', sig: '' };
      }
      return this._cad;
    },
    toggleCadLessons(force) {
      const c = this.cadPanel(); const open = force ?? c.box.hidden;
      c.box.hidden = !open; if (open) { c.view = c.run ? 'run' : 'list'; this.cadRender(); }
      if (this.vp?.cam) this.vp.cam.padLeft = 0; if (open) requestAnimationFrame(() => this.cadMakeRoom());
      this.renderRibbon();
    },
    get cadLessonsOpen() { return !!this._cad && !this._cad.box.hidden; },
    async startCadLesson(id) {
      const L = CAD_LESSONS.find((x) => x.id === id); if (!L) return;
      if (this.nav) this.nav('design'); else if (this.workspace !== 'design') this.setWorkspace('design');
      if (this.doc.features.length) {
        const before = this.doc; await this.newDoc(); if (this.doc === before) return;
      }
      const c = this.cadPanel(); c.run = new CadLessonRun(L); c.view = 'run'; c.sig = ''; c.box.hidden = false;
      this.cadEvaluate(true); this.renderRibbon();
      this.cadMakeRoom();
    },
    // the lesson panel floats over the left of the 3D view: pan so the origin (where lessons start
    // drawing) sits in the middle of the free area to its right instead of under the panel
    cadMakeRoom() {
      const c = this._cad, cam = this.vp?.cam; if (!cam?.target) return;
      if (!c || c.box.hidden) { cam.padLeft = 0; return; }
      const pr = c.box.getBoundingClientRect(), vr = this.vp.dom.getBoundingClientRect();
      const cover = Math.min(pr.right - vr.left, vr.width / 2); cam.padLeft = cover > 0 ? cover + 8 : 0;
      if (!(cover > 0) || !vr.height || this.doc.features.length) return; // with a part, Fit frames it in the free area
      const upp = (2 * cam.halfH) / vr.height, az = cam.az, d = (cover / 2) * upp;
      cam.target.set(Math.sin(az) * d, -Math.cos(az) * d, 0); // the origin, moved right of the panel
      cam.update();
    },
    cadEvent(e) { const c = this._cad; if (!c?.run) return; c.run.record(e); this.cadEvaluate(); },
    cadEvaluate(force) {
      const c = this._cad; if (!c?.run) return;
      const C = cadContext(this.doc, this.vp.meshData, this.results, c.run.events, this.settings);
      const r = c.run.evaluate(C); c.result = r;
      if (r.newly) this.cadAward(c.run);
      const sig = r.goals.map((g) => (g.ok ? 1 : 0)).join('') + (r.complete ? 'c' : '');
      if (sig !== c.sig || force) {
        const n = r.goals.filter((g) => g.ok).length, was = c.sig ? c.sig.replace('c', '').split('').filter((x) => x === '1').length : n;
        c.sig = sig; if (!c.box.hidden) this.cadRender();
        if (n > was && !r.newly) this.toast(`Step done (${n}/${r.goals.length})`);
      }
    },
    cadAward(run) {
      const P = loadCadProgress(); P.done ||= {};
      const xp = cadXp(run.L, run.hints), had = P.done[run.L.id] || 0;
      if (xp > had) { P.done[run.L.id] = xp; saveCadProgress(P); }
      this.toast(`Lesson complete: ${run.L.title} · +${Math.max(0, xp - had)} XP`);
    },
    cadRender() {
      const c = this._cad, b = c.box; b.innerHTML = '';
      const P = loadCadProgress(), xp = Object.values(P.done || {}).reduce((s, x) => s + x, 0);
      const close = el('button', { class: 'x', title: 'Close', text: '×' }); close.addEventListener('click', () => this.toggleCadLessons(false));
      b.append(el('div', { class: 'pw-mis-head' }, el('div', { class: 'grow' }, el('b', { text: '3D design lessons' }), el('small', { text: `${Object.keys(P.done || {}).length} of ${CAD_LESSONS.length} done · ${xp} XP` })), close));
      if (c.view === 'run' && c.run) this.cadRenderRun(b); else this.cadRenderList(b, P);
    },
    cadRenderList(b, P) {
      b.append(el('p', { class: 'pw-mis-note', text: 'Short guided tasks in the real design tools. Each step is checked on your model as you work.' }));
      const list = el('div', { class: 'pw-mis-list' }); let lvl = 0;
      const names = { 1: 'Basics', 2: 'Shaping parts', 3: 'Working faster', 4: 'Printing' };
      for (const L of CAD_LESSONS) {
        if (L.level !== lvl) { lvl = L.level; list.append(el('h4', { text: names[lvl] || `Level ${lvl}` })); }
        const done = P.done?.[L.id];
        const it = el('button', { class: 'pw-mis-item' + (done ? ' done' : '') }, el('span', { class: 'tick', text: done ? '✓' : '○' }), el('div', { class: 'grow' }, el('b', { text: L.title }), el('small', { text: `about ${L.min} min · ${L.xp} XP${done ? ` · earned ${done}` : ''}` })));
        it.addEventListener('click', () => this.startCadLesson(L.id));
        list.append(it);
      }
      b.append(list);
    },
    cadRenderRun(b) {
      const c = this._cad, run = c.run, L = run.L, r = c.result || run.evaluate(cadContext(this.doc, this.vp.meshData, this.results, run.events, this.settings));
      const back = el('button', { class: 'mini', text: '← All lessons' }); back.addEventListener('click', () => { c.view = 'list'; this.cadRender(); });
      b.append(el('div', { class: 'pw-mis-top' }, back), el('h3', { text: L.title }));
      const any = r.goals.some((g) => g.ok);
      b.append(el('details', { class: 'pw-mis-about', open: !any }, el('summary', { text: 'About this lesson' }), el('p', { text: L.intro })));
      if (L.terms?.length) b.append(el('details', { class: 'pw-mis-about' }, el('summary', { text: 'Words to know' }), el('dl', {}, ...L.terms.flatMap(([w, d]) => [el('dt', { text: w }), el('dd', { text: d })]))));
      const steps = el('ol', { class: 'pw-mis-steps' }); const cur = r.goals.findIndex((g) => !g.ok);
      r.goals.forEach((g, i) => {
        const li = el('li', { class: (g.ok ? 'ok' : '') + (i === cur ? ' cur' : '') });
        const head = el('div', { class: 'st-h' }, el('span', { class: 'st-n', text: g.ok ? '✓' : String(i + 1) }), el('span', { text: g.text }));
        head.addEventListener('click', () => { c.openStep = c.openStep === i ? null : i; this.cadRender(); });
        li.append(head);
        if ((i === cur && !g.ok) || c.openStep === i) {
          if (g.why) li.append(el('p', { class: 'st-why' }, el('b', { text: 'Why: ' }), g.why));
          if (g.how?.length) {
            if (run.shown.includes(i)) li.append(el('ul', { class: 'st-how' }, ...g.how.map((h) => el('li', { text: h }))));
            else { const sh = el('button', { class: 'mini', text: 'Show me how' }); sh.addEventListener('click', () => { run.shown.push(i); run.hints++; this.cadRender(); }); li.append(sh); }
          }
        }
        steps.append(li);
      });
      b.append(el('h4', { text: `Steps · ${r.goals.filter((g) => g.ok).length} of ${r.goals.length}` }), steps);
      if (r.complete) {
        const next = CAD_LESSONS[CAD_LESSONS.indexOf(L) + 1];
        const row = el('div', { class: 'pw-mis-acts' });
        if (next) { const n = el('button', { class: 'primary', text: `Next: ${next.title}` }); n.addEventListener('click', () => this.startCadLesson(next.id)); row.append(n); }
        b.append(el('div', { class: 'pw-mis-done' }, el('b', { text: 'Lesson complete' }), L.learn ? el('p', { text: L.learn }) : null, row));
      }
      const ex = el('button', { text: 'Exit lesson' }); ex.addEventListener('click', () => { c.run = null; c.view = 'list'; c.result = null; this.cadRender(); });
      const rs = el('button', { text: 'Restart' }); rs.addEventListener('click', () => this.startCadLesson(L.id));
      b.append(el('div', { class: 'pw-mis-acts foot' }, rs, ex));
    },
    // Academy page card
    cadTrack(track) {
      const P = loadCadProgress(), done = CAD_LESSONS.filter((L) => P.done?.[L.id]).length;
      const next = CAD_LESSONS.find((L) => !P.done?.[L.id]);
      return track('box', '3D design & printing', 'Sketch, extrude, holes, fillets, shells, parameters, Push/Pull, patterns, text and getting a part ready to print.', done, CAD_LESSONS.length, `${Object.values(P.done || {}).reduce((s, x) => s + x, 0)} XP`,
        () => { this.nav?.('design'); if (next && !done) this.startCadLesson(next.id); else this.toggleCadLessons(true); });
    },
  });
}
