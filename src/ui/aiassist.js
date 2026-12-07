// AI design assistant panel (Design Studio). Sends the request + a compact design summary to the
// main process (window.lcad.aiAsk → Claude API with the user's own key). The reply is a list of
// operations: they are applied to a COPY of the design, rebuilt by the kernel to check them, shown
// as a change list, and only committed when the user presses Apply (one undo step). Nothing is
// simulated: without the desktop app or a key the panel says so and does nothing.
import { el } from './forms.js';
import { applyOps, docSummary, topFace } from '../core/aiops.js';

export function installAiAssistant(App) {
  Object.assign(App.prototype, {
    aiPanel() {
      if (!this._ai) {
        const box = el('div', { class: 'ai-panel', hidden: true });
        for (const ev of ['pointerdown', 'keydown']) box.addEventListener(ev, (e) => e.stopPropagation());
        box.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
        document.querySelector('#viewport').append(box);
        this._ai = { box, log: [], busy: false, pending: null };
      }
      return this._ai;
    },
    get aiOpen() { return !!this._ai && !this._ai.box.hidden; },
    toggleAi(force) { const a = this.aiPanel(); a.box.hidden = !(force ?? a.box.hidden); if (!a.box.hidden) this.aiRender(); this.renderRibbon(); },

    async aiRender() {
      const a = this._ai, b = a.box; b.innerHTML = '';
      const close = el('button', { class: 'x', title: 'Close', text: '×' }); close.addEventListener('click', () => this.toggleAi(false));
      b.append(el('div', { class: 'pw-mis-head' }, el('div', { class: 'grow' }, el('b', { text: 'Design assistant' }), el('small', { text: 'Claude proposes changes · you review and apply' })), close));
      if (!this.host.aiAsk) { b.append(el('p', { class: 'pw-mis-note', text: 'The assistant runs in the LinesCAD desktop app with your own Anthropic API key (Settings → AI assistant). It is not available in this browser preview.' })); return; }
      const st = await this.host.aiStatus().catch(() => null);
      if (!st?.hasKey) {
        const go = el('button', { class: 'primary', text: 'Add an API key…' }); go.addEventListener('click', () => this.aiKeyDialog());
        b.append(el('p', { class: 'pw-mis-note', text: 'Add your Anthropic API key to use the assistant. Requests go from this computer to the Claude API only when you press Ask, and are billed to your Anthropic account.' }), go);
        return;
      }
      const log = el('div', { class: 'ai-log' });
      if (!a.log.length) log.append(el('div', { class: 'ai-hint' }, el('b', { text: 'Try:' }), ...['Make a 60 × 40 × 20 mm box with 2 mm walls, open at the top', 'Add a parameter wall = 2 and round every edge by 1 mm', 'Cut a 5 mm hole through the middle'].map((t) => Object.assign(el('button', { class: 'pg-chip', text: t }), { onclick: () => { ta.value = t; ta.focus(); } }))));
      for (const m of a.log) log.append(this.aiMsg(m));
      if (a.busy) log.append(el('div', { class: 'ai-msg assistant busy', text: 'Thinking…' }));
      b.append(log);
      const ta = el('textarea', { rows: 3, placeholder: 'Describe a change, e.g. "make it 10 mm taller"', disabled: a.busy });
      const ask = el('button', { class: 'primary', text: 'Ask', disabled: a.busy });
      const send = () => { const t = ta.value.trim(); if (t) this.aiAsk(t); };
      ask.addEventListener('click', send);
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
      b.append(el('div', { class: 'ai-input' }, ta, el('div', { class: 'pg-btns' }, ask, el('small', { text: `Ctrl+Enter · ${st.model}` }))));
      b.append(el('p', { class: 'pw-mis-note', text: 'AI suggestions can be wrong. Check sizes before printing; nothing is applied until you press Apply, and Undo takes it back.' }));
      log.scrollTop = log.scrollHeight;
      if (!a.busy) ta.focus();
    },
    aiMsg(m) {
      const box = el('div', { class: `ai-msg ${m.role}` }, el('p', { text: m.text }));
      if (m.error) box.classList.add('err');
      const p = m.proposal;
      if (p) {
        if (p.changes.length) box.append(el('ol', { class: 'ai-changes' }, ...p.changes.map((c) => el('li', { text: c }))));
        for (const e of p.errors) box.append(el('div', { class: 'ai-warn', text: `Skipped: ${e}` }));
        for (const e of p.kernel || []) box.append(el('div', { class: 'ai-warn', text: `Would fail: ${e}` }));
        if (p.state === 'ready' && p.changes.length) {
          const ap = el('button', { class: 'primary', text: p.kernel?.length ? 'Apply anyway' : 'Apply' }); ap.addEventListener('click', () => this.aiApply(m));
          const no = el('button', { text: 'Discard' }); no.addEventListener('click', () => { p.state = 'discarded'; this.aiRender(); });
          box.append(el('div', { class: 'pg-btns' }, ap, no));
        } else if (p.state === 'applied') {
          const un = el('button', { text: 'Undo' }); un.addEventListener('click', () => { if (this.hist[this.hIdx] === p.after) { this.undo(); p.state = 'undone'; this.aiRender(); } else this.toast('Other edits were made since — use Undo in the toolbar', 'warn'); });
          box.append(el('div', { class: 'pg-btns' }, el('small', { text: 'Applied' }), un));
        } else if (p.state !== 'ready') box.append(el('small', { text: p.state === 'checking' ? 'Checking with the geometry kernel…' : p.state === 'undone' ? 'Undone' : 'Discarded' }));
      }
      return box;
    },
    async aiAsk(text) {
      const a = this._ai; if (a.busy) return;
      if (this.session) { this.toast('Finish or cancel the current command first', 'warn'); return; }
      const history = a.log.filter((m) => !m.error).slice(-8).map((m) => ({ role: m.role, text: m.text }));
      a.log.push({ role: 'user', text }); a.busy = true; this.aiRender();
      let r;
      try { r = await this.host.aiAsk({ prompt: text, summary: docSummary(this.doc, this.vp.meshData), history }); } catch (e) { r = { ok: false, error: e.message }; }
      a.busy = false;
      if (!r?.ok) { a.log.push({ role: 'assistant', text: r?.error || 'No reply', error: true }); this.aiRender(); return; }
      const before = JSON.stringify(this.doc);
      const res = applyOps(this.doc, r.operations, { bounds: this.vp.meshData?.bounds });
      const m = { role: 'assistant', text: r.message, proposal: { ...res, before, state: res.changes.length ? 'checking' : 'none', kernel: [] } };
      a.log.push(m); this.aiRender();
      if (!res.changes.length) return;
      try {
        // shells on a part created in this same proposal: measure the part just before the shell
        for (let i = 0; i < res.doc.features.length; i++) {
          const f = res.doc.features[i]; if (!f._topFace) continue;
          delete f._topFace;
          const pre = await this.kernel.call({ type: 'rebuild', doc: { ...res.doc, rollback: i } });
          if (pre.mesh?.bounds) f.faces = [topFace(pre.mesh.bounds)];
        }
        const k = await this.kernel.call({ type: 'rebuild', doc: res.doc, mesh: false });
        const names = new Map(res.doc.features.map((f) => [f.id, f.name]));
        m.proposal.kernel = Object.entries(k.results || {}).filter(([, x]) => x && x.ok === false).map(([id, x]) => `${names.get(id) || id}: ${x.error || 'failed'}`);
      } catch (e) { m.proposal.kernel = [`rebuild: ${e.message}`]; }
      m.proposal.state = 'ready'; this.aiRender();
    },
    aiApply(m) {
      const p = m.proposal;
      if (JSON.stringify(this.doc) !== p.before) { this.toast('The design changed since this was proposed — ask again', 'warn'); return; }
      this.doc = p.doc; this.commit(); p.after = this.hist[this.hIdx]; p.state = 'applied';
      this.toast(`Applied ${p.changes.length} change${p.changes.length > 1 ? 's' : ''} — Undo takes them back`);
      this.aiRender();
    },
    async aiKeyDialog() {
      if (!this.host.aiSetKey) { this.toast('The assistant is available in the desktop app', 'warn'); return; }
      const inp = el('input', { type: 'password', placeholder: 'sk-ant-…', autocomplete: 'off', spellcheck: false, style: { width: '100%' } });
      const c = el('div', {}, el('p', { text: 'Paste an API key from the Claude Console (console.anthropic.com → API keys). It is encrypted by Windows and stored only on this computer; LinesCAD never shows it again or sends it anywhere except the Claude API.' }), inp);
      const v = await this.modal('AI assistant — API key', c, [{ label: 'Cancel', value: false, cancel: true }, { label: 'Save key', value: true, primary: true }]);
      if (!v) return;
      const r = await this.host.aiSetKey(inp.value);
      if (r?.ok) { this.toast('API key saved'); if (this.aiOpen) this.aiRender(); if (this.section === 'settings') this.renderPage(); }
      else this.toast(r?.error || 'Could not save the key', 'error');
    },
    aiSettingsRow(row) {
      const box = el('div', { class: 'pg-btns' });
      const r = row('AI assistant', 'Optional: Claude proposes design changes you review before applying. Uses your own Anthropic API key.', box);
      if (!this.host.aiStatus) { box.append(el('small', { text: 'Desktop app only' })); return r; }
      this.host.aiStatus().then((st) => {
        if (st?.hasKey) {
          const rm = el('button', { text: 'Remove key' }); rm.addEventListener('click', async () => { await this.host.aiClearKey(); this.toast('API key removed'); this.renderPage(); });
          const ch = el('button', { text: 'Change…' }); ch.addEventListener('click', () => this.aiKeyDialog());
          box.append(el('small', { text: `Key ${st.hint} set` }), ch, rm);
        } else { const add = el('button', { text: 'Add API key…' }); add.addEventListener('click', () => this.aiKeyDialog()); box.append(add); }
      }).catch(() => box.append(el('small', { text: 'Unavailable' })));
      return r;
    },
  });
}
