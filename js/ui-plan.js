/**
 * ui-plan.js — Tab 1: Today's Battle Plan (quick add, inline edit, priority star, carry forward,
 * morning tracker, day type, completion ring).
 * Exports: renderPlan(root, ctx)
 */
import { h, svg, toast } from './dom.js';
import * as store from './store.js';
import { getLogicalDate, formatDayLabel, minutesToHM, formatClock12 } from './time.js';

// UI-only state (survives re-renders)
let editingId = null;
let focusAdd = false;
let addDraft = '';
let addCategory = store.CAT_AIM;

function ring(pct) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return svg('svg', { viewBox: '0 0 88 88', class: 'ring', role: 'img', 'aria-label': `Completion ${pct}%` },
    svg('circle', { cx: 44, cy: 44, r, class: 'ring-bg', fill: 'none', 'stroke-width': 8 }),
    svg('circle', {
      cx: 44, cy: 44, r, class: 'ring-fg', fill: 'none', 'stroke-width': 8, 'stroke-linecap': 'round',
      'stroke-dasharray': c.toFixed(2), 'stroke-dashoffset': (c * (1 - pct / 100)).toFixed(2), transform: 'rotate(-90 44 44)'
    }),
    svg('text', { x: 44, y: 49, 'text-anchor': 'middle', class: 'ring-text', text: `${pct}%` })
  );
}

function segmented(label, options, current, onPick) {
  const wrap = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label });
  const buttons = options.map((opt) => {
    const b = h('button', {
      type: 'button', class: 'seg-btn' + (opt.value === current ? ' active' : ''), role: 'radio',
      'aria-checked': opt.value === current ? 'true' : 'false', text: opt.label,
      onclick: () => onPick(opt.value, buttons)
    });
    b.dataset.value = opt.value;
    return b;
  });
  wrap.append(...buttons);
  return wrap;
}

function markSegment(buttons, value) {
  for (const b of buttons) {
    const on = b.dataset.value === value;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  }
}

function taskRow(t, ctx) {
  if (editingId === t.id) return editRow(t, ctx);
  const done = t.status === 'done';
  const checkBtn = h('button', {
    type: 'button', class: 'check-btn' + (done ? ' checked' : ''), role: 'checkbox',
    'aria-checked': done ? 'true' : 'false', 'aria-label': (done ? 'Wapas pending karo: ' : 'Complete karo: ') + t.text,
    text: done ? '✓' : '', onclick: () => store.toggleTask(t.id)
  });
  const isAim = t.category === store.CAT_AIM;
  const body = h('div', { class: 'task-body' },
    h('span', { class: 'task-text', text: t.text }),
    h('span', { class: 'task-tags' },
      h('span', { class: 'tag ' + (isAim ? 'tag-aim' : 'tag-gen'), text: isAim ? 'Aim-Mover' : 'General' }),
      t.carried_from ? h('span', { class: 'tag tag-carry', text: '↪ Kal se' }) : null
    )
  );
  const star = h('button', {
    type: 'button', class: 'icon-btn star' + (t.priority ? ' on' : ''), 'aria-pressed': t.priority ? 'true' : 'false',
    'aria-label': t.priority ? 'Top Priority hatao' : 'Top Priority banao', text: t.priority ? '★' : '☆',
    onclick: () => store.setPriority(t.id, !t.priority)
  });
  const edit = h('button', {
    type: 'button', class: 'icon-btn', 'aria-label': 'Task edit karo: ' + t.text, text: '✎',
    onclick: () => { editingId = t.id; ctx.refresh(); }
  });
  const del = h('button', {
    type: 'button', class: 'icon-btn danger', 'aria-label': 'Task hatao: ' + t.text, text: '✕',
    onclick: () => {
      const prev = store.deleteTask(t.id);
      if (prev) toast('Task hata diya.', { actionLabel: 'Undo', onAction: () => store.restoreTask(t.id, prev), duration: 6000, id: 'undo-delete' });
    }
  });
  return h('li', { class: 'task' + (done ? ' done' : '') + (t.priority ? ' priority' : '') }, checkBtn, body, h('div', { class: 'task-actions' }, star, edit, del));
}

function editRow(t, ctx) {
  const input = h('input', { class: 'input', type: 'text', maxlength: '300', value: t.text, 'aria-label': 'Task text edit' });
  let cat = t.category;
  const seg = segmented('Category', [
    { value: store.CAT_AIM, label: 'Aim-Mover / Study' },
    { value: store.CAT_GENERAL, label: 'General Task' }
  ], cat, (v, buttons) => { cat = v; markSegment(buttons, v); });

  const save = () => {
    const text = input.value.trim();
    if (!text) { input.focus(); return; }
    editingId = null;
    if (text !== t.text || cat !== t.category) store.updateTask(t.id, { text, category: cat });
    else ctx.refresh();
  };
  const cancel = () => { editingId = null; ctx.refresh(); };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); save(); }
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
  });
  setTimeout(() => { input.focus(); input.select(); }, 0);
  return h('li', { class: 'task editing' },
    h('div', { class: 'edit-box' }, input, seg,
      h('div', { class: 'btn-row' },
        h('button', { type: 'button', class: 'btn btn-ghost', text: 'Cancel', onclick: cancel }),
        h('button', { type: 'button', class: 'btn btn-primary', text: 'Save', onclick: save })
      )
    )
  );
}

export function renderPlan(root, ctx) {
  const date = getLogicalDate();
  const stats = store.dayStats(date);
  const tasks = store.tasksForDate(date);
  const log = store.getDayLog(date);
  const carryCount = store.carryCandidates(date).length;

  // --- header: ring + day type ---
  const dayNote = h('p', { class: 'hint', text: log.day_type === 'Office Busy Day'
    ? 'Busy Day: streak ke liye sirf 1 task kaafi hai. Streak is se nahi tootti.'
    : log.day_type === 'Off Day' ? 'Off Day: aaram bhi plan ka hissa hai. Chhota sa study kaam rakho.' : '' });
  const header = h('section', { class: 'card card-head' },
    h('div', { class: 'head-row' },
      ring(stats.pct),
      h('div', { class: 'head-info' },
        h('p', { class: 'eyebrow', text: 'Aaj — ' + formatDayLabel(date) }),
        h('p', { class: 'big', text: `${stats.done}/${stats.total} kaam mukammal` }),
        h('p', { class: 'muted small', text: `Aim-Movers: ${stats.aimDone}/${stats.aimTotal}` })
      )
    ),
    segmented('Day type', store.DAY_TYPES.map((d) => ({ value: d, label: d })), log.day_type, (v) => store.setDayType(date, v)),
    dayNote
  );

  // --- morning tracker ---
  const wake = h('input', {
    class: 'input', type: 'time', value: log.wake_time, id: 'wake-input', 'aria-label': 'Aaj kitne baje uthe?',
    onchange: (e) => store.setWakeTime(date, e.target.value)
  });
  const studyBtns = [15, 30, 60].map((m) => h('button', {
    type: 'button', class: 'btn btn-small', text: `+${m} min`, 'aria-label': `${m} minute study add karo`,
    onclick: () => store.addStudy(date, m)
  }));
  const undo = h('button', {
    type: 'button', class: 'btn btn-small btn-ghost', text: 'Undo', disabled: !store.canUndoStudy(date),
    'aria-label': 'Aakhri study add undo karo', onclick: () => store.undoStudy(date)
  });
  const tracker = h('section', { class: 'card', 'aria-label': 'Morning tracker' },
    h('p', { class: 'eyebrow', text: 'Morning Tracker' }),
    h('label', { class: 'field', for: 'wake-input' },
      h('span', { class: 'field-label', text: 'Aaj kitne baje uthe?' }), wake,
      log.wake_time ? h('span', { class: 'muted small', text: formatClock12(log.wake_time) }) : null
    ),
    h('div', { class: 'study-row' },
      h('div', null,
        h('p', { class: 'field-label', text: 'Study hours aaj' }),
        h('p', { class: 'big emerald', 'aria-live': 'polite', text: minutesToHM(log.study_minutes) })
      ),
      h('div', { class: 'study-btns' }, studyBtns, undo)
    )
  );

  // --- quick add ---
  const addInput = h('input', {
    class: 'input', type: 'text', maxlength: '300', placeholder: 'Naya kaam likho…', 'aria-label': 'Naya task', value: addDraft,
    oninput: (e) => { addDraft = e.target.value; }
  });
  const addSeg = segmented('Task category', [
    { value: store.CAT_AIM, label: 'Aim-Mover / Study' },
    { value: store.CAT_GENERAL, label: 'General Task' }
  ], addCategory, (v, buttons) => { addCategory = v; markSegment(buttons, v); });
  const addForm = h('form', {
    class: 'card add-form', 'aria-label': 'Task add karo',
    onsubmit: (e) => {
      e.preventDefault();
      const text = addInput.value;
      if (!text.trim()) { addInput.focus(); return; }
      addInput.value = '';   // clear first: a rapid second tap sees an empty field (no duplicate)
      addDraft = '';
      if (store.addTask(date, text, addCategory)) focusAdd = true;
    }
  },
    h('p', { class: 'eyebrow', text: 'Quick Add' }),
    h('div', { class: 'add-row' }, addInput, h('button', { type: 'submit', class: 'btn btn-primary', text: 'Add' })),
    addSeg
  );

  // --- carry forward ---
  const carry = h('button', {
    type: 'button', class: 'btn btn-ghost btn-block', disabled: carryCount === 0,
    text: carryCount ? `Kal ke adhoore kaam carry forward karo (${carryCount})` : 'Carry Forward: kal ka koi adhoora kaam nahi',
    onclick: () => {
      const n = store.carryForward(date);
      toast(n ? `${n} kaam aaj ki list mein aa gaye.` : 'Sab pehle se carry ho chuke hain.');
    }
  });

  // --- list ---
  const list = tasks.length
    ? h('ul', { class: 'tasks', 'aria-label': 'Aaj ke tasks' }, tasks.map((t) => taskRow(t, ctx)))
    : h('div', { class: 'empty' },
      h('p', { class: 'big', text: 'Abhi koi task nahi.' }),
      h('p', { class: 'muted', text: 'Pehla Aim-Mover add karo: jo aaj aap ko manzil ke qareeb le jaye.' })
    );

  root.replaceChildren(h('div', { class: 'panel-stack' }, header, tracker, addForm, carry, list));

  if (focusAdd) {
    focusAdd = false;
    addInput.focus();
  }
}
