/**
 * ui-audit.js — Tab 2: Evening "Kartoot" Audit (upsert per logical date, editable until 3 AM rollover).
 * Exports: renderAudit(root, ctx)
 */
import { h, toast } from './dom.js';
import * as store from './store.js';
import { getLogicalDate, addDays, formatDayLabel, isEveningMode } from './time.js';

let draft = null;   // {date, alignment, leak, note, next, dirty}

function loadDraft(date) {
  if (draft && draft.date === date && draft.dirty) return draft;
  const a = store.getAudit(date);
  draft = {
    date,
    alignment: a ? a.alignment : 0,
    leak: a ? a.leak : '',
    note: a ? a.note : '',
    next: store.getNextFirstTask(addDays(date, 1)),
    dirty: false
  };
  return draft;
}

const ALIGN_LABELS = ['Bohat door', 'Door', 'Theek-thaak', 'Qareeb', 'Bohat qareeb'];

export function renderAudit(root, ctx) {
  const date = getLogicalDate();
  const stats = store.dayStats(date);
  const d = loadDraft(date);
  const existing = store.getAudit(date);

  const summary = h('section', { class: 'card', 'aria-label': 'Auto summary' },
    h('p', { class: 'eyebrow', text: 'Aaj ka hisaab — ' + formatDayLabel(date) }),
    h('div', { class: 'stat-grid' },
      h('div', { class: 'stat' }, h('p', { class: 'stat-num emerald', text: `${stats.aimDone}/${stats.aimTotal}` }), h('p', { class: 'stat-label', text: 'Aim-Movers Done' })),
      h('div', { class: 'stat' }, h('p', { class: 'stat-num', text: `${stats.done}/${stats.total}` }), h('p', { class: 'stat-label', text: 'Total Tasks Done' }))
    ),
    !isEveningMode() ? h('p', { class: 'hint', text: 'Audit abhi bhi bhar sakte ho; din ke aakhir mein dobara edit kar lena.' }) : null
  );

  // alignment 1-5
  const alignBtns = [1, 2, 3, 4, 5].map((n) => h('button', {
    type: 'button', class: 'score-btn' + (d.alignment === n ? ' active' : ''), role: 'radio',
    'aria-checked': d.alignment === n ? 'true' : 'false', 'aria-label': `${n} — ${ALIGN_LABELS[n - 1]}`, text: String(n),
    onclick: () => {
      d.alignment = n;
      d.dirty = true;
      alignBtns.forEach((b, i) => {
        b.classList.toggle('active', i + 1 === n);
        b.setAttribute('aria-checked', i + 1 === n ? 'true' : 'false');
      });
      alignHint.textContent = ALIGN_LABELS[n - 1];
    }
  }));
  const alignHint = h('p', { class: 'hint', 'aria-live': 'polite', text: d.alignment ? ALIGN_LABELS[d.alignment - 1] : '1 = bohat door, 5 = bohat qareeb' });
  const alignment = h('section', { class: 'card' },
    h('p', { class: 'eyebrow', text: 'Aim Alignment Score' }),
    h('p', { class: 'question', text: 'Aaj ka din mujhe halat badalne ke kitna qareeb le gaya?' }),
    h('div', { class: 'score-row', role: 'radiogroup', 'aria-label': 'Alignment score 1 se 5' }, alignBtns),
    alignHint
  );

  // leak pills
  const leakBtns = store.LEAKS.map((l) => h('button', {
    type: 'button', class: 'pill' + (d.leak === l ? ' active' : '') + (l === 'Zero Leak' ? ' pill-good' : ''), role: 'radio',
    'aria-checked': d.leak === l ? 'true' : 'false', text: l,
    onclick: () => {
      d.leak = l;
      d.dirty = true;
      leakBtns.forEach((b) => {
        const on = b.textContent === l;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
    }
  }));
  const leaks = h('section', { class: 'card' },
    h('p', { class: 'eyebrow eyebrow-push', text: 'Primary Time-Leak' }),
    h('div', { class: 'pill-row', role: 'radiogroup', 'aria-label': 'Sab se bara time leak' }, leakBtns)
  );

  // note + next first task
  const note = h('textarea', {
    class: 'input textarea', rows: '5', maxlength: '2000', placeholder: 'Imandari se likho: aaj kya kiya, kahan waqt zaya hua…',
    'aria-label': 'Aaj kya kartoot kiye', value: d.note,
    oninput: (e) => { d.note = e.target.value; d.dirty = true; }
  });
  const next = h('input', {
    class: 'input', type: 'text', maxlength: '300', placeholder: 'Kal subah sab se pehle kya karunga?',
    'aria-label': 'Kal ka pehla kaam', value: d.next,
    oninput: (e) => { d.next = e.target.value; d.dirty = true; }
  });
  const err = h('p', { class: 'form-error', role: 'alert', hidden: true });

  const form = h('form', {
    class: 'card form',
    onsubmit: (e) => {
      e.preventDefault();
      if (!d.alignment || !d.leak) {
        err.textContent = 'Alignment score (1–5) aur ek time-leak zaroor chuno.';
        err.hidden = false;
        return;
      }
      err.hidden = true;
      const ok = store.saveAudit(date, { alignment: d.alignment, leak: d.leak, note: d.note });
      if (!ok) { toast('Audit save nahi hua. Dobara try karo.'); return; }
      store.setNextFirstTask(addDays(date, 1), d.next);
      d.dirty = false;
      toast('Audit save ho gaya. Kal ka pehla kaam set hai.');
    }
  },
    h('p', { class: 'eyebrow', text: 'Aaj Kya Kartoot Kiye' }),
    note,
    h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Kal ka pehla kaam' }), next),
    err,
    h('button', { type: 'submit', class: 'btn btn-primary btn-block', text: existing ? 'Audit Update Karo' : 'Audit Save Karo' }),
    existing ? h('p', { class: 'hint ok', text: 'Is din ka audit save hai. 3 AM tak dobara edit kar sakte ho.' }) : null
  );

  root.replaceChildren(h('div', { class: 'panel-stack' }, summary, alignment, leaks, form));
}
