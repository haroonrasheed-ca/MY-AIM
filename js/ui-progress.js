/**
 * ui-progress.js — Tab 3: streaks, 14-day SVG chart, weekly summary, searchable paginated history.
 * Exports: renderProgress(root, ctx)
 */
import { h, svg, toast, debounce } from './dom.js';
import * as store from './store.js';
import * as api from './api.js';
import { getLogicalDate, formatDayLabel, dayOfMonth, minutesToHM, formatClock12, isValidDate } from './time.js';

const PAGE = 30;
let selectedDate = null;
let query = '';
let shown = PAGE;
let loadingOlder = false;

function chart(days, selected, onSelect) {
  const W = 336, H = 168, base = 128, maxH = 96, slot = 24, bw = 14;
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'group', 'aria-label': 'Pichhle 14 din: completion percent aur alignment' });
  [0, 50, 100].forEach((p) => {
    const y = base - (p / 100) * maxH;
    root.appendChild(svg('line', { x1: 0, x2: W, y1: y, y2: y, class: 'grid' }));
  });
  days.forEach((d, i) => {
    const x = i * slot + (slot - bw) / 2;
    const bh = d.total ? Math.max(3, (d.pct / 100) * maxH) : 2;
    const label = `${formatDayLabel(d.date)}: ${d.done} of ${d.total} done, ${d.pct}%` + (d.alignment ? `, alignment ${d.alignment} of 5` : '');
    const g = svg('g', {
      class: 'chart-day' + (d.date === selected ? ' selected' : ''), tabindex: '0', role: 'button', 'aria-label': label,
      onclick: () => onSelect(d.date),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(d.date); } }
    },
      svg('rect', { x: i * slot, y: 0, width: slot, height: H, class: 'hit' }),
      svg('rect', { x, y: base - bh, width: bw, height: bh, rx: 3, class: 'bar' + (d.total ? '' : ' empty') + (d.counted ? ' counted' : '') }),
      d.alignment ? svg('circle', { cx: x + bw / 2, cy: base - (d.alignment / 5) * maxH, r: 4.5, class: 'dot' }) : null,
      svg('text', { x: x + bw / 2, y: base + 16, 'text-anchor': 'middle', class: 'axis', text: String(dayOfMonth(d.date)) })
    );
    root.appendChild(g);
  });
  return root;
}

function detailCard(date) {
  const s = store.dayStats(date);
  const rows = store.historyRows('').find((r) => r.date === date);
  const items = [
    ['Tasks', `${s.done}/${s.total} (${s.pct}%)`],
    ['Alignment', s.alignment ? `${s.alignment}/5` : '—'],
    ['Time-leak', s.leak || '—'],
    ['Study', minutesToHM(s.studyMinutes)],
    ['Uthne ka waqt', s.wakeTime ? formatClock12(s.wakeTime) : '—'],
    ['Day type', s.dayType]
  ];
  return h('div', { class: 'detail', 'aria-live': 'polite' },
    h('p', { class: 'eyebrow', text: formatDayLabel(date) }),
    h('dl', { class: 'dl' }, items.map(([k, v]) => h('div', { class: 'dl-row' }, h('dt', { text: k }), h('dd', { text: v })))),
    rows && rows.note ? h('p', { class: 'note', text: rows.note }) : null
  );
}

function historyItem(r) {
  const body = h('div', { class: 'hist-body', hidden: true },
    r.tasks.length
      ? h('ul', { class: 'hist-tasks' }, r.tasks.map((t) => h('li', { class: t.done ? 'done' : '', text: (t.done ? '✓ ' : '○ ') + t.text })))
      : h('p', { class: 'muted small', text: 'Is din koi task nahi tha.' }),
    r.note ? h('p', { class: 'note', text: r.note }) : null
  );
  const head = h('button', {
    type: 'button', class: 'hist-head', 'aria-expanded': 'false',
    onclick: () => {
      const open = body.hidden;
      body.hidden = !open;
      head.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  },
    h('span', { class: 'hist-date', text: formatDayLabel(r.date) + ' · ' + r.date }),
    h('span', { class: 'hist-sum' },
      h('span', { class: 'tag ' + (r.planned && r.done === r.planned ? 'tag-aim' : 'tag-gen'), text: `${r.done}/${r.planned} done` }),
      r.alignment ? h('span', { class: 'tag tag-gen', text: `Align ${r.alignment}/5` }) : null,
      r.dayType !== 'Normal' ? h('span', { class: 'tag tag-busy', text: r.dayType }) : null
    ),
    h('span', { class: 'hist-meta muted small', text:
      [r.leak ? `Leak: ${r.leak}` : '', r.study ? `Study: ${minutesToHM(r.study)}` : '', r.wake ? `Wake: ${formatClock12(r.wake)}` : ''].filter(Boolean).join(' · ') })
  );
  return h('li', { class: 'hist-item' }, head, body);
}

export function renderProgress(root, ctx) {
  const today = getLogicalDate();
  if (!selectedDate || !isValidDate(selectedDate)) selectedDate = today;
  const streaks = store.computeStreaks(today);
  const days = store.getRecentDays(today, 14);
  const week = store.weeklySummary(today);

  // --- streaks ---
  const streakCard = h('section', { class: 'card', 'aria-label': 'Streak' },
    h('div', { class: 'stat-grid' },
      h('div', { class: 'stat' }, h('p', { class: 'stat-num emerald', text: String(streaks.current) }), h('p', { class: 'stat-label', text: 'Current streak (din)' })),
      h('div', { class: 'stat' }, h('p', { class: 'stat-num amber', text: String(streaks.longest) }), h('p', { class: 'stat-label', text: 'Longest streak (din)' }))
    ),
    h('p', { class: 'hint', text: 'Din tab count hota hai jab kam az kam 1 task complete ho ya audit submit ho.' })
  );

  // --- chart ---
  const detailHost = h('div', { class: 'detail-host' }, detailCard(selectedDate));
  const chartHost = h('div', { class: 'chart-host' });
  const drawChart = () => chartHost.replaceChildren(chart(days, selectedDate, (d) => {
    selectedDate = d;
    drawChart();
    detailHost.replaceChildren(detailCard(d));
  }));
  drawChart();
  const chartCard = h('section', { class: 'card', 'aria-label': '14 din ka chart' },
    h('p', { class: 'eyebrow', text: '14 Din — Completion % aur Alignment' }),
    chartHost,
    h('p', { class: 'legend' },
      h('span', { class: 'legend-bar', 'aria-hidden': 'true' }), ' Completion %   ',
      h('span', { class: 'legend-dot', 'aria-hidden': 'true' }), ' Alignment (1–5)   · Bar par tap karo'
    ),
    detailHost
  );

  // --- weekly ---
  const weekCard = h('section', { class: 'card', 'aria-label': 'Haftawar khulasa' },
    h('p', { class: 'eyebrow', text: 'Weekly Summary (7 din)' }),
    h('div', { class: 'stat-grid four' },
      h('div', { class: 'stat' }, h('p', { class: 'stat-num', text: week.avgAlignment === null ? '—' : week.avgAlignment.toFixed(1) }), h('p', { class: 'stat-label', text: 'Avg alignment' })),
      h('div', { class: 'stat' }, h('p', { class: 'stat-num emerald', text: minutesToHM(week.studyMinutes) }), h('p', { class: 'stat-label', text: 'Total study' })),
      h('div', { class: 'stat' }, h('p', { class: 'stat-num', text: week.avgWake ? formatClock12(week.avgWake) : '—' }), h('p', { class: 'stat-label', text: 'Avg wake time' })),
      h('div', { class: 'stat' }, h('p', { class: 'stat-num small-num crimson', text: week.topLeak || '—' }), h('p', { class: 'stat-label', text: 'Sab se common leak' }))
    )
  );

  // --- history ---
  const listHost = h('ul', { class: 'hist-list', 'aria-label': 'History' });
  const moreHost = h('div', { class: 'hist-more' });

  const olderBtn = () => h('button', {
    type: 'button', class: 'btn btn-ghost btn-block', disabled: loadingOlder,
    text: loadingOlder ? 'Purani history load ho rahi hai…' : 'Purani history dikhao',
    onclick: async () => {
      await loadOlder();
    }
  });

  async function loadOlder(untilDate) {
    if (loadingOlder) return;
    loadingOlder = true;
    drawHistory();
    try {
      const res = await api.loadOlderHistory(untilDate);
      toast(res.done && !res.added ? 'Is se purani history nahi mili.' : `${res.added} purane records load hue.`);
    } catch (e) {
      toast(api.errorMessage(e));
    } finally {
      loadingOlder = false;
      drawHistory();
    }
  }

  function drawHistory() {
    const rows = store.historyRows(query);
    const visible = rows.slice(0, shown);
    listHost.replaceChildren(...visible.map(historyItem));
    const meta = store.getMeta();
    const parts = [];
    if (!rows.length) {
      parts.push(h('p', { class: 'muted center', text: query ? 'Koi match nahi mila.' : 'Abhi history khaali hai. Aaj pehla kaam complete karo.' }));
    }
    if (rows.length > shown) {
      parts.push(h('button', { type: 'button', class: 'btn btn-ghost btn-block', text: `Aur dikhao (${rows.length - shown} baqi)`, onclick: () => { shown += PAGE; drawHistory(); } }));
    }
    if (!meta.historyDone || loadingOlder) parts.push(olderBtn());
    else parts.push(h('p', { class: 'muted small center', text: 'Poori history load ho chuki hai.' }));
    moreHost.replaceChildren(...parts);
  }

  const onSearch = debounce(async () => {
    shown = PAGE;
    drawHistory();
    // Searching for a specific date older than the cached window: fetch it on demand.
    const meta = store.getMeta();
    if (isValidDate(query) && meta.historyFrom && query < meta.historyFrom && !meta.historyDone) {
      await loadOlder(query);
    }
  }, 200);

  const search = h('input', {
    class: 'input', type: 'search', placeholder: 'Search: text, date (2025-01-31), leak…', 'aria-label': 'History search', value: query,
    oninput: (e) => { query = e.target.value.trim(); onSearch(); }
  });
  const historyCard = h('section', { class: 'card', 'aria-label': 'History' },
    h('p', { class: 'eyebrow', text: 'History' }), search, listHost, moreHost
  );
  drawHistory();

  root.replaceChildren(h('div', { class: 'panel-stack' }, streakCard, chartCard, weekCard, historyCard));
}
