/**
 * Tab 3: streaks, 14-day SVG chart, weekly summary and searchable, paginated history.
 * Exports: createProgressView.
 */
import * as store from './store.js';
import { errorMessage, loadRange } from './api.js';
import { addDays, formatClock, formatDateLabel, formatMinutes, formatShortDay, getLogicalDate } from './time.js';
import { el, svg, toast } from './dom.js';

const PAGE = 30;
const OLDEST = '2020-01-01';
const W = 336;
const H = 150;
const BASE = 128;
const PLOT = 112;

function ratio(day) {
  return day.planned ? day.done / day.planned : 0;
}

function detailLines(day) {
  const { audit, log } = day;
  return [
    `Planned ${day.planned} · Completed ${day.done}`,
    `Alignment: ${audit ? `${audit.score}/5` : '—'} · Leak: ${audit ? audit.leak : '—'}`,
    `Study: ${log ? formatMinutes(log.studyMinutes) : '—'}`,
    `Uthe: ${formatClock(log && log.wake)} · Raat ko soye: ${formatClock(log && log.sleep)}`,
    `Din: ${log ? log.dayType : 'Normal'}`
  ];
}

function dayCard(day, tag = 'li') {
  return el(tag, { class: 'history-item' },
    el('h3', { text: formatDateLabel(day.date) }),
    detailLines(day).map((line) => el('p', { class: 'small', text: line })),
    day.audit && day.audit.note && el('p', { class: 'note', text: day.audit.note }),
    day.tasks.length > 0 && el('details', {},
      el('summary', { text: `Kaam (${day.tasks.length})` }),
      el('ul', {}, day.tasks.map((t) => el('li', { text: `${t.status === 'done' ? '✓' : '○'} ${t.text}` }))))
  );
}

function searchText(day) {
  return [
    day.date, formatDateLabel(day.date),
    day.audit ? `${day.audit.leak} ${day.audit.note}` : '',
    day.log ? day.log.dayType : '',
    ...day.tasks.map((t) => t.text)
  ].join(' ').toLowerCase();
}

export function createProgressView(container) {
  let selected = '';
  let shown = PAGE;
  let history = [];
  let searchedAll = false;
  let loading = false;

  const current = el('p', { class: 'stat-value' });
  const longest = el('p', { class: 'stat-value' });
  const chartHost = el('div', {});
  const detail = el('div', { 'aria-live': 'polite' });
  const weekly = el('dl', { class: 'weekly' });
  const search = el('input', {
    type: 'search', placeholder: 'Text, date ya leak se dhoondo', 'aria-label': 'History search',
    oninput: () => {
      shown = PAGE;
      renderList();
      scheduleDeepSearch();
    }
  });
  const list = el('ul', { class: 'history', 'aria-label': 'History' });
  const more = el('button', { type: 'button', class: 'btn btn-ghost', text: 'Aur dikhao', onclick: () => { shown += PAGE; renderList(); } });
  const older = el('button', { type: 'button', class: 'btn btn-ghost', text: 'Purani history dikhao', onclick: () => loadOlder() });

  container.replaceChildren(
    el('section', { class: 'card' },
      el('h1', { text: 'Progress & Consistency' }),
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, current, el('p', { class: 'muted small', text: 'Current streak (din)' })),
        el('div', { class: 'stat' }, longest, el('p', { class: 'muted small', text: 'Longest streak (din)' })))),
    el('section', { class: 'card' },
      el('h2', { text: 'Pichle 14 din' }),
      chartHost,
      el('p', { class: 'legend small muted' },
        el('span', { class: 'key key-bar' }), ' Completion %   ',
        el('span', { class: 'key key-dot' }), ' Alignment (1–5)'),
      detail),
    el('section', { class: 'card' }, el('h2', { text: 'Haftawar Khulasa (7 din)' }), weekly),
    el('section', { class: 'card' }, el('h2', { text: 'History' }), search, list, more, older)
  );

  async function loadOlder(all = false) {
    if (loading) return;
    const loadedFrom = store.getMeta().loadedFrom || addDays(getLogicalDate(), -29);
    const end = addDays(loadedFrom, -1);
    if (end < OLDEST) return;
    loading = true;
    older.disabled = true;
    older.textContent = 'Load ho rahi hai…';
    try {
      const start = all ? OLDEST : addDays(end, -89);
      const result = await loadRange(start < OLDEST ? OLDEST : start, end);
      if (all) searchedAll = true;
      shown += PAGE;
      if (!all && !result.tasks.length && !result.audits.length && !result.dayLogs.length) {
        toast('Is arse mein koi record nahi.');
      }
      update();
    } catch (error) {
      toast(errorMessage(error.message));
    } finally {
      loading = false;
      older.disabled = false;
      older.textContent = 'Purani history dikhao';
    }
  }

  let searchTimer = 0;
  /** A search should also cover history older than the cached window. */
  function scheduleDeepSearch() {
    clearTimeout(searchTimer);
    if (searchedAll || search.value.trim().length < 3 || navigator.onLine === false) return;
    searchTimer = setTimeout(() => loadOlder(true), 800);
  }

  function renderList() {
    const query = search.value.trim().toLowerCase();
    const matches = query ? history.filter((d) => searchText(d).includes(query)) : history;
    list.replaceChildren(...(matches.length
      ? matches.slice(0, shown).map((d) => dayCard(d))
      : [el('li', { class: 'empty', text: query ? 'Kuch nahi mila.' : 'Abhi history khali hai. Aaj se shuru karo.' })]));
    more.hidden = matches.length <= shown;
  }

  function renderChart() {
    const today = getLogicalDate();
    const byDate = new Map(history.map((d) => [d.date, d]));
    const step = W / 14;
    const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'group', 'aria-label': '14 din ka chart' });
    for (const level of [0, 0.5, 1]) {
      chart.append(svg('line', { x1: 0, x2: W, y1: BASE - level * PLOT, y2: BASE - level * PLOT, class: 'grid' }));
    }
    for (let i = 0; i < 14; i++) {
      const date = addDays(today, i - 13);
      const day = byDate.get(date) || store.getDaySummary(date);
      const x = i * step;
      const height = Math.max(ratio(day) * PLOT, day.planned ? 2 : 0);
      const select = () => { selected = date; renderChart(); };
      const group = svg('g', {
        class: `col${selected === date ? ' selected' : ''}`, tabindex: 0, role: 'button', 'data-date': date,
        'aria-label': `${formatDateLabel(date)}: ${Math.round(ratio(day) * 100)} percent, alignment ${day.audit ? day.audit.score : 'nahi'}`,
        onclick: select,
        onkeydown: (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            select();
            chartHost.querySelector(`[data-date="${date}"]`).focus();
          }
        }
      },
      svg('rect', { x, y: 0, width: step, height: H, class: 'hit' }),
      svg('rect', { x: x + 4, y: BASE - height, width: step - 8, height, rx: 3, class: 'bar' }),
      day.audit && svg('circle', { cx: x + step / 2, cy: BASE - (day.audit.score / 5) * PLOT, r: 4, class: 'dot' }),
      svg('text', { x: x + step / 2, y: H - 6, class: 'axis', text: formatShortDay(date) }));
      chart.append(group);
    }
    chartHost.replaceChildren(chart);
    detail.replaceChildren(selected
      ? dayCard(byDate.get(selected) || store.getDaySummary(selected), 'div')
      : el('p', { class: 'muted small', text: 'Kisi din ke bar par tap karo.' }));
  }

  function renderWeekly() {
    const from = addDays(getLogicalDate(), -6);
    const week = history.filter((d) => d.date >= from);
    const audits = week.filter((d) => d.audit).map((d) => d.audit);
    const logs = week.filter((d) => d.log).map((d) => d.log);
    const average = (values) => values.reduce((x, y) => x + y, 0) / values.length;
    const toMinutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    const toClock = (values) => {
      if (!values.length) return '—';
      const mins = Math.round(average(values)) % 1440;
      return formatClock(`${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`);
    };
    const wakes = logs.filter((l) => l.wake).map((l) => toMinutes(l.wake));
    // Bedtimes before noon are after midnight: shift them so 11 PM and 1 AM average to 12 AM.
    const bedtimes = logs.filter((l) => l.sleep).map((l) => toMinutes(l.sleep)).map((m) => (m < 720 ? m + 1440 : m));
    const nights = [];
    for (let i = 0; i < 7; i++) {
      const slept = store.getSleepMinutes(addDays(from, i));
      if (slept !== null) nights.push(slept);
    }
    const counts = {};
    for (const a of audits) for (const l of store.splitLeaks(a.leak)) counts[l] = (counts[l] || 0) + 1;
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];

    const rows = [
      ['Avg alignment', audits.length ? `${average(audits.map((a) => a.score)).toFixed(1)} / 5` : '—'],
      ['Total study', formatMinutes(logs.reduce((sum, l) => sum + l.studyMinutes, 0))],
      ['Avg uthne ka time', toClock(wakes)],
      ['Avg sone ka time', toClock(bedtimes)],
      ['Avg neend', nights.length ? formatMinutes(Math.round(average(nights))) : '—'],
      ['Sab se aam leak', top ? `${top[0]} (${top[1]}x)` : '—']
    ];
    weekly.replaceChildren(...rows.map(([k, v]) => el('div', {}, el('dt', { text: k }), el('dd', { text: v }))));
  }

  function update() {
    history = store.getHistory();
    const streaks = store.getStreaks();
    current.textContent = String(streaks.current);
    longest.textContent = String(streaks.longest);
    renderChart();
    renderWeekly();
    renderList();
  }

  return { update };
}
