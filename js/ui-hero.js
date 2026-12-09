/**
 * Confrontation Hero View and the Aim / Push / Pull / Exam Date editor.
 * Exports: aimSteps, renderHero.
 */
import * as store from './store.js';
import { addDays, diffDays, getLogicalDate, isEveningTime } from './time.js';
import { el, toast } from './dom.js';

export function aimSteps() {
  return store.getConfig('aim_chain').split(/➔|→|->/).map((s) => s.trim()).filter(Boolean);
}

/** The first task written in last night's audit, if it was meant for today. */
function firstTaskForToday() {
  const entry = store.getConfigEntry('next_first_task');
  if (!entry.value.trim()) return '';
  const writtenOn = getLogicalDate(new Date(entry.updatedAt));
  return addDays(writtenOn, 1) === getLogicalDate() ? entry.value : '';
}

function examChip(openEditor) {
  const exam = store.getConfig('exam_date');
  if (!exam) {
    return el('button', { type: 'button', class: 'chip chip-link', text: 'Exam date set karo', onclick: () => openEditor('exam_date') });
  }
  const days = diffDays(getLogicalDate(), exam);
  if (days < 0) {
    return el('button', { type: 'button', class: 'chip chip-link', text: 'Exam guzar gaya — nayi date set karo', onclick: () => openEditor('exam_date') });
  }
  return el('p', { class: 'chip', text: days === 0 ? 'Aaj exam hai. Poora zor lagao!' : `Exam mein ${days} din baqi` });
}

function openEditor(focusKey, onSaved) {
  const fields = [
    { key: 'aim_chain', label: 'Aim chain (har step ke darmiyan ➔ ya -> likho)', rows: 3 },
    { key: 'push_statement', label: 'Push (sawaal jo jhanjhore)', rows: 4 },
    { key: 'pull_statement', label: 'Pull (manzil jo kheenche)', rows: 4 },
    { key: 'exam_date', label: 'Exam date', type: 'date' }
  ];
  const inputs = {};
  const rows = fields.map((f) => {
    const id = `edit-${f.key}`;
    const input = f.type
      ? el('input', { id, type: f.type })
      : el('textarea', { id, rows: f.rows, maxlength: 2000 });
    input.value = store.getConfig(f.key);
    inputs[f.key] = input;
    return el('div', { class: 'field' }, el('label', { for: id, text: f.label }), input);
  });

  const dialog = el('dialog', { class: 'sheet', 'aria-label': 'Aim edit karo' });
  const form = el('form', {
    onsubmit: (event) => {
      event.preventDefault();
      for (const f of fields) {
        const value = inputs[f.key].value.trim();
        if (value !== store.getConfig(f.key)) store.setConfig(f.key, value);
      }
      dialog.close();
      toast('Save ho gaya.');
      onSaved();
    }
  },
  el('h2', { text: 'Apna Aim Edit Karo' }),
  rows,
  el('div', { class: 'row' },
    el('button', { type: 'submit', class: 'btn btn-primary grow', text: 'Save' }),
    el('button', { type: 'button', class: 'btn', text: 'Cancel', onclick: () => dialog.close() })
  ));
  dialog.append(form);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  if (inputs[focusKey]) inputs[focusKey].focus();
}

export function renderHero(container, { onEnter }) {
  const rerender = () => renderHero(container, { onEnter });
  const edit = (key) => openEditor(key, rerender);
  const evening = isEveningTime();
  const first = firstTaskForToday();
  const { missedYesterday } = store.getStreaks();

  const chain = el('ol', { class: 'chain', 'aria-label': 'Aim chain', tabindex: 0 },
    aimSteps().map((step) => el('li', {}, el('span', { text: step }))));

  container.replaceChildren(
    el('div', { class: 'hero-body' },
      el('header', { class: 'hero-head' },
        el('p', { class: 'brand', text: 'NORTHSTAR // AIM OS' }),
        examChip(edit)
      ),
      chain,
      missedYesterday && el('p', { class: 'streak-note', text: 'Kal miss hua. Aaj pehla kaam karo, streak dobara shuru.' }),
      first && el('section', { class: 'card card-first' },
        el('h2', { text: 'Aaj ka pehla kaam' }),
        el('p', { class: 'first-task', text: first })
      ),
      el('section', { class: 'card card-push' }, el('h2', { text: 'PUSH' }), el('p', { text: store.getConfig('push_statement') })),
      el('section', { class: 'card card-pull' }, el('h2', { text: 'PULL' }), el('p', { text: store.getConfig('pull_statement') })),
      el('button', { type: 'button', class: 'btn btn-ghost', text: 'Edit Aim / Push / Pull / Exam Date', onclick: () => edit('aim_chain') })
    ),
    el('div', { class: 'hero-cta' },
      el('button', {
        type: 'button', class: 'btn btn-primary btn-big',
        text: evening ? 'Aim Yaad Hai — Open Evening Kartoot Audit' : "Aim Yaad Hai — Open Today's Plan",
        onclick: () => onEnter(isEveningTime() ? 'audit' : 'plan')
      })
    )
  );
}
