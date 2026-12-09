/**
 * Tab 2: Evening "Kartoot" Audit. One audit per logical day (upsert).
 * Exports: createAuditView.
 */
import * as store from './store.js';
import { formatDateLabel, getLogicalDate } from './time.js';
import { el, toast, throttled } from './dom.js';

export function createAuditView(container) {
  let draft = { score: 0, leak: '' };
  let dirty = false;

  const markDirty = () => { dirty = true; };

  const dateLine = el('p', { class: 'muted' });
  const aimStat = el('p', { class: 'stat-value' });
  const totalStat = el('p', { class: 'stat-value' });

  const scoreButtons = [1, 2, 3, 4, 5].map((n) => el('button', {
    type: 'button', class: 'pill score', text: String(n), 'aria-label': `Score ${n}`,
    onclick: () => { draft.score = n; markDirty(); paint(); }
  }));
  const leakButtons = store.LEAKS.map((leak) => el('button', {
    type: 'button', class: `pill${leak === 'Zero Leak' ? '' : ' leak'}`, text: leak,
    onclick: () => { draft.leak = leak; markDirty(); paint(); }
  }));

  const note = el('textarea', { id: 'note', rows: 5, maxlength: 2000, placeholder: 'Sach likho. Sirf tum parhoge.', oninput: markDirty });
  const next = el('input', { id: 'next-task', type: 'text', maxlength: 300, placeholder: 'e.g. Audit standard ke 2 questions', oninput: markDirty });
  const savedLine = el('p', { class: 'muted small', 'aria-live': 'polite' });
  const saveButton = el('button', { type: 'submit', class: 'btn btn-primary btn-big', text: 'Save' });

  function saveNextTask() {
    const value = next.value.trim();
    const entry = store.getConfigEntry('next_first_task');
    const writtenToday = !!entry.value && getLogicalDate(new Date(entry.updatedAt)) === getLogicalDate();
    // Re-stamp even if the text is unchanged, so it applies to tomorrow.
    if (value ? (value !== entry.value || !writtenToday) : writtenToday) {
      store.setConfig('next_first_task', value);
    }
  }

  const submit = throttled(() => {
    if (!draft.score) return toast('Pehle Aim Alignment Score chuno (1–5).');
    if (!draft.leak) return toast('Time-Leak chuno.');
    // The form stays marked dirty while saving: each store write re-renders this view,
    // which would otherwise reset fields that have not been saved yet.
    dirty = true;
    store.saveAudit({ score: draft.score, leak: draft.leak, note: note.value.trim() });
    saveNextTask();
    dirty = false;
    update();
    toast('Audit save ho gaya. Imaandari ka shukriya.');
  }, 800);

  container.replaceChildren(
    el('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); submit(); } },
      el('section', { class: 'card' },
        el('h1', { text: 'Evening "Kartoot" Audit' }),
        dateLine,
        el('div', { class: 'stats' },
          el('div', { class: 'stat' }, aimStat, el('p', { class: 'muted small', text: 'Aim-Movers Done' })),
          el('div', { class: 'stat' }, totalStat, el('p', { class: 'muted small', text: 'Total Tasks Done' })))),
      el('section', { class: 'card' },
        el('p', { class: 'label', text: 'Aaj ka din mujhe halat badalne ke kitna qareeb le gaya?' }),
        el('div', { class: 'pills scores', role: 'group', 'aria-label': 'Aim Alignment Score' }, scoreButtons),
        el('p', { class: 'label', text: 'Primary Time-Leak' }),
        el('div', { class: 'pills', role: 'group', 'aria-label': 'Primary Time-Leak' }, leakButtons)),
      el('section', { class: 'card' },
        el('div', { class: 'field' }, el('label', { for: 'note', text: 'Aaj Kya Kartoot Kiye' }), note),
        el('div', { class: 'field' }, el('label', { for: 'next-task', text: 'Kal ka pehla kaam' }), next)),
      saveButton,
      savedLine
    )
  );

  function paint() {
    scoreButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(draft.score === i + 1)));
    leakButtons.forEach((b) => b.setAttribute('aria-pressed', String(draft.leak === b.textContent)));
  }

  function update() {
    const today = getLogicalDate();
    const tasks = store.getTasks(today);
    const done = tasks.filter((t) => t.status === 'done');
    const aimTotal = tasks.filter((t) => t.category === 'aim').length;
    dateLine.textContent = formatDateLabel(today);
    aimStat.textContent = `${done.filter((t) => t.category === 'aim').length}/${aimTotal}`;
    totalStat.textContent = `${done.length}/${tasks.length}`;

    const audit = store.getAudit(today);
    // Do not overwrite what the user is typing right now.
    if (!dirty) {
      draft = { score: audit ? audit.score : 0, leak: audit ? audit.leak : '' };
      note.value = audit ? audit.note : '';
      const entry = store.getConfigEntry('next_first_task');
      next.value = entry.value && getLogicalDate(new Date(entry.updatedAt)) === today ? entry.value : '';
    }
    saveButton.textContent = audit ? 'Update Audit' : 'Save';
    savedLine.textContent = audit ? 'Aaj ka audit save hai. 3 AM tak edit kar sakte ho.' : '';
    paint();
  }

  return { update };
}
