/**
 * Tab 1: Today's Battle Plan (quick add, task list, morning tracker, day type, progress ring).
 * Exports: createPlanView.
 */
import * as store from './store.js';
import { addDays, formatDateLabel, formatMinutes, getLogicalDate } from './time.js';
import { el, svg, toast, throttled } from './dom.js';

const RADIUS = 34;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function createPlanView(container) {
  let editingId = '';
  let lastAdd = { text: '', at: 0 };

  // ----- Progress ring -----
  const arc = svg('circle', { cx: 42, cy: 42, r: RADIUS, class: 'ring-arc', transform: 'rotate(-90 42 42)' });
  const percent = svg('text', { x: 42, y: 47, class: 'ring-text' });
  const ring = svg('svg', { viewBox: '0 0 84 84', class: 'ring', role: 'img' },
    svg('circle', { cx: 42, cy: 42, r: RADIUS, class: 'ring-track' }), arc, percent);
  const dateLine = el('p', { class: 'muted' });
  const countLine = el('p', { class: 'big' });

  // ----- Quick add -----
  const input = el('input', { id: 'task-input', type: 'text', maxlength: 300, placeholder: 'Naya kaam likho…', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Naya kaam' });
  const category = el('select', { 'aria-label': 'Category' },
    store.CATEGORIES.map((c) => el('option', { value: c.value, text: c.label })));
  const addForm = el('form', {
    class: 'card quick-add',
    onsubmit: (event) => {
      event.preventDefault();
      const text = input.value.trim();
      if (!text || (text === lastAdd.text && Date.now() - lastAdd.at < 800)) return;
      lastAdd = { text, at: Date.now() };
      input.value = '';
      store.addTask(text, category.value);
    }
  }, input, el('div', { class: 'row' }, category, el('button', { type: 'submit', class: 'btn btn-primary', text: 'Add' })));

  const carryButton = el('button', {
    type: 'button', class: 'btn btn-ghost', text: "Carry Forward Yesterday's Unfinished Tasks",
    onclick: throttled(() => {
      const n = store.carryForward();
      toast(n ? `${n} kaam aaj mein aa gaye.` : 'Kal ka koi adhoora kaam baqi nahi.');
    })
  });

  const clearButton = el('button', {
    type: 'button', class: 'btn btn-ghost', text: 'Plan Saaf Karo',
    onclick: throttled(() => {
      store.clearPlan();
      toast('Plan saaf ho gaya. Data history aur server mein mehfooz hai.', {
        actionLabel: 'Undo', onAction: () => store.undoClearPlan(), duration: 6000
      });
    })
  });
  const undoClearButton = el('button', {
    type: 'button', class: 'btn btn-ghost', text: 'Undo Saaf (kaam wapas lao)',
    onclick: throttled(() => {
      store.undoClearPlan();
      toast('Kaam wapas aa gaye.');
    })
  });
  const clearRow = el('div', { class: 'row wrap' }, clearButton, undoClearButton);

  const list = el('ul', { class: 'tasks', 'aria-label': 'Aaj ke kaam' });

  // ----- Morning tracker -----
  const wake = el('input', { id: 'wake', type: 'time', onchange: () => store.setWakeTime(wake.value) });
  const sleep = el('input', { id: 'sleep', type: 'time', onchange: () => store.setSleepTime(sleep.value) });
  const sleepLine = el('p', { class: 'muted small', 'aria-live': 'polite' });
  const studyTotal = el('p', { class: 'big', 'aria-live': 'polite' });
  const undo = el('button', { type: 'button', class: 'btn', text: 'Undo last', onclick: throttled(() => store.undoStudy()) });
  const studyButtons = [15, 30, 60].map((m) =>
    el('button', { type: 'button', class: 'btn', text: `+${m} min`, onclick: throttled(() => store.addStudy(m)) }));
  const dayButtons = store.DAY_TYPES.map((type) =>
    el('button', { type: 'button', class: 'pill', text: type, onclick: () => store.setDayType(type) }));
  const dayHint = el('p', { class: 'muted small' });

  const tracker = el('section', { class: 'card' },
    el('h2', { text: 'Morning Tracker' }),
    el('div', { class: 'field' }, el('label', { for: 'sleep', text: 'Kal raat kitne baje soye?' }), sleep),
    el('div', { class: 'field' }, el('label', { for: 'wake', text: 'Aaj kitne baje uthe?' }), wake),
    sleepLine,
    el('p', { class: 'label', text: 'Study hours aaj' }),
    studyTotal,
    el('div', { class: 'row wrap' }, studyButtons, undo),
    el('p', { class: 'label', text: 'Din ki qisam' }),
    el('div', { class: 'pills', role: 'group', 'aria-label': 'Day type' }, dayButtons),
    dayHint
  );

  container.replaceChildren(
    el('section', { class: 'card summary' }, ring, el('div', {}, el('h1', { text: "Today's Battle Plan" }), dateLine, countLine)),
    addForm, list, clearRow, carryButton, tracker
  );

  function startEdit(task, textButton) {
    editingId = task.id;
    const field = el('input', { type: 'text', maxlength: 300, class: 'task-edit', 'aria-label': 'Kaam edit karo' });
    field.value = task.text;
    let finished = false;
    const finish = (save) => {
      if (finished) return;
      finished = true;
      editingId = '';
      if (save) store.updateTaskText(task.id, field.value);
      renderList();
    };
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    field.addEventListener('blur', () => finish(true));
    textButton.replaceWith(field);
    field.focus();
  }

  function taskItem(task) {
    const done = task.status === 'done';
    const text = el('button', { type: 'button', class: 'task-text', 'aria-label': `Edit: ${task.text}` },
      el('span', { class: 'task-title', text: task.text }),
      el('span', { class: `tag ${task.category}`, text: task.category === 'aim' ? 'Aim-Mover' : 'General' }),
      task.carriedFrom && el('span', { class: 'tag', text: 'Kal se' }));
    text.addEventListener('click', () => startEdit(task, text));

    const carried = store.isCarriedToTomorrow(task.id);
    const carryBtn = el('button', {
      type: 'button', class: 'btn btn-ghost btn-small', text: carried ? 'Kal mein ✓' : 'Carry Forward',
      'aria-label': `Kal ke liye carry forward: ${task.text}`, disabled: carried || done,
      onclick: throttled(() => {
        if (store.carryToTomorrow(task.id)) toast('Kaam kal ke plan mein chala gaya.');
        renderList();
      })
    });

    return el('li', { class: `task${done ? ' done' : ''}${task.priority ? ' priority' : ''}` },
      el('label', { class: 'check' },
        el('input', { type: 'checkbox', checked: done, 'aria-label': `Mukammal: ${task.text}`, onchange: () => store.toggleTask(task.id) })),
      text,
      carryBtn,
      el('button', {
        type: 'button', class: 'icon-btn star', text: task.priority ? '★' : '☆',
        'aria-label': 'Top Priority', 'aria-pressed': String(!!task.priority),
        onclick: throttled(() => store.togglePriority(task.id))
      }),
      el('button', {
        type: 'button', class: 'icon-btn', text: '✕', 'aria-label': 'Delete',
        onclick: () => {
          const previous = store.deleteTask(task.id);
          toast('Kaam delete hua.', { actionLabel: 'Undo', onAction: () => store.restoreTask(task.id, previous), duration: 6000 });
        }
      })
    );
  }

  function renderList() {
    // Never rebuild the list under an active inline edit.
    if (editingId) return;
    const tasks = store.getPlanTasks(getLogicalDate());
    list.replaceChildren(...(tasks.length
      ? tasks.map(taskItem)
      : [el('li', { class: 'empty', text: store.isPlanCleared() ? 'Plan saaf hai. Purane kaam history mein mehfooz hain.' : 'Abhi koi kaam nahi. Sabse pehla Aim-Mover add karo.' })]));
  }

  function update() {
    const today = getLogicalDate();
    const tasks = store.getPlanTasks(today);
    const done = tasks.filter((t) => t.status === 'done').length;
    const ratio = tasks.length ? done / tasks.length : 0;
    arc.setAttribute('stroke-dasharray', `${ratio * CIRCUMFERENCE} ${CIRCUMFERENCE}`);
    arc.classList.toggle('hidden', ratio === 0);
    percent.textContent = `${Math.round(ratio * 100)}%`;
    ring.setAttribute('aria-label', `${Math.round(ratio * 100)} percent mukammal`);
    dateLine.textContent = formatDateLabel(today);
    countLine.textContent = `${done} / ${tasks.length} kaam done`;
    clearButton.hidden = tasks.length === 0;
    undoClearButton.hidden = !store.isPlanCleared();
    clearRow.hidden = clearButton.hidden && undoClearButton.hidden;
    carryButton.hidden = store.getCarryable().length === 0;

    const log = store.getDayLog(today);
    if (document.activeElement !== wake) wake.value = log.wake;
    if (document.activeElement !== sleep) sleep.value = store.getDayLog(addDays(today, -1)).sleep || '';
    const slept = store.getSleepMinutes(today);
    sleepLine.textContent = slept === null ? 'Dono time likho, neend khud hisaab hogi.' : `Neend: ${formatMinutes(slept)}`;
    studyTotal.textContent = formatMinutes(log.studyMinutes);
    undo.disabled = !store.canUndoStudy();
    dayButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === log.dayType)));
    dayHint.textContent = log.dayType === 'Office Busy Day'
      ? 'Busy day: sirf 1 kaam mukammal karo, streak barqarar.'
      : 'Streak ke liye 1 kaam ya shaam ka audit kaafi hai.';
    renderList();
  }

  return { update };
}
