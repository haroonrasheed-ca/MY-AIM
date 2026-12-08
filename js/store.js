/**
 * store.js — offline-first data layer: localStorage cache, outbox queue, last-write-wins merge,
 * derived stats (streaks, weekly summary, history). All writes apply locally FIRST, then enter the outbox.
 *
 * Exports: CAT_AIM, CAT_GENERAL, DAY_TYPES, LEAKS, CONFIG_KEYS, DEFAULT_AIM_CHAIN, DEFAULT_PUSH, DEFAULT_PULL,
 *   subscribe, loadState, isMemoryMode, getSettings, saveSettings, newId,
 *   getAimChain, getPush, getPull, getExamDate, getNextFirstTask, setConfig, setNextFirstTask, getMeta, setMeta,
 *   tasksForDate, carryCandidates, carryForward, addTask, updateTask, toggleTask, deleteTask, restoreTask, setPriority,
 *   getDayLog, setWakeTime, addStudy, undoStudy, canUndoStudy, setDayType,
 *   getAudit, saveAudit, dayStats, computeStreaks, weeklySummary, getRecentDays, historyRows,
 *   mergeServer, getOutbox, outboxSize, removeOps, quarantineOps, exportBackup, importBackup
 */
import { isValidDate, addDays, daysBetween, timeToMinutes, minutesToTime, lastNDates } from './time.js';

const K_SETTINGS = 'northstar.settings.v1';
const K_DATA = 'northstar.data.v1';
const K_OUTBOX = 'northstar.outbox.v1';

export const CAT_AIM = 'Aim-Mover';
export const CAT_GENERAL = 'General';
export const DAY_TYPES = ['Normal', 'Office Busy Day', 'Off Day'];
export const LEAKS = ['Zero Leak', 'Chrome / Random Browsing', 'Phone / Social', 'Susti / Sleep', 'Unexpected Work'];
export const CONFIG_KEYS = ['aim_chain', 'push_statement', 'pull_statement', 'exam_date', 'next_first_task'];
const STATUSES = ['pending', 'done', 'deleted'];

export const DEFAULT_AIM_CHAIN = ['Daily Parhna', 'Papers Pass Karna', 'Qualify Karna', 'Apne Environment Aur Halat Change Karna'];
export const DEFAULT_PUSH = 'Agar maine aaj mehnat nahi ki, toh kya main agle 3–5 saal bhi isi mahol aur unhi halat mein rehne ke liye tayyar hoon?';
export const DEFAULT_PULL = 'Qualify karne ke baad ek saaf-suthra mahol, izzat, aur financial azaadi — apni aur apne ghar walon ki zindagi badalna.';

// ---------- state ----------
function emptyState() {
  return {
    config: {},      // key -> {value, updated_at}
    tasks: {},       // id -> task
    audits: {},      // date -> audit
    dayLogs: {},     // date -> day log
    meta: { historyFrom: null, historyDone: false, ntfyTopic: '', lastPull: 0, longest: 0, studyStack: {}, quarantine: [] }
  };
}

let state = emptyState();
let outbox = [];
let memoryMode = false;
let memSettings = null;
let version = 0;
let lastStamp = 0;
const listeners = new Set();

const isObj = (o) => o !== null && typeof o === 'object' && !Array.isArray(o);

// ---------- localStorage (never throws) ----------
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }

function persist() {
  const ok = lsSet(K_DATA, JSON.stringify(state)) && lsSet(K_OUTBOX, JSON.stringify(outbox));
  if (memoryMode === ok) {
    memoryMode = !ok;
    emit('storage');
  }
}

function probeStorage() {
  try {
    localStorage.setItem('northstar.probe', '1');
    localStorage.removeItem('northstar.probe');
    return true;
  } catch (e) {
    return false;
  }
}

export function isMemoryMode() { return memoryMode; }

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(kind) {
  for (const fn of Array.from(listeners)) {
    try { fn(kind); } catch (e) { console.error(e); }
  }
}

function commit() {
  version++;
  persist();
  emit('write');
}

/** Strictly increasing ISO timestamp (keeps last-write-wins correct for rapid edits). */
function stamp() {
  let t = Date.now();
  if (t <= lastStamp) t = lastStamp + 1;
  lastStamp = t;
  return new Date(t).toISOString();
}

export function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function cleanLine(s, max) {
  return String(s == null ? '' : s).replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function cleanMulti(s, max) {
  return String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').trim().slice(0, max);
}

function queue(type, data) {
  outbox.push({ opId: newId(), type, data });
}

// ---------- load / settings ----------
function sanitizeState(s) {
  const e = emptyState();
  if (!isObj(s)) return e;
  return {
    config: isObj(s.config) ? s.config : {},
    tasks: isObj(s.tasks) ? s.tasks : {},
    audits: isObj(s.audits) ? s.audits : {},
    dayLogs: isObj(s.dayLogs) ? s.dayLogs : {},
    meta: Object.assign(e.meta, isObj(s.meta) ? s.meta : {})
  };
}

/** Synchronous, called once at boot. Corrupt data never crashes the app. */
export function loadState() {
  if (!probeStorage()) memoryMode = true;
  const raw = lsGet(K_DATA);
  if (raw) {
    try { state = sanitizeState(JSON.parse(raw)); } catch (e) { state = emptyState(); }
  }
  const ob = lsGet(K_OUTBOX);
  if (ob) {
    try {
      const a = JSON.parse(ob);
      if (Array.isArray(a)) outbox = a.filter((o) => isObj(o) && typeof o.opId === 'string' && typeof o.type === 'string' && isObj(o.data));
    } catch (e) { outbox = []; }
  }
  version++;
  emit('init');
}

export function getSettings() {
  if (memSettings) return memSettings;
  const raw = lsGet(K_SETTINGS);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    if (isObj(s) && typeof s.url === 'string' && typeof s.pin === 'string') return { url: s.url, pin: s.pin };
  } catch (e) { /* ignore */ }
  return null;
}

export function saveSettings(url, pin) {
  memSettings = { url, pin };
  if (!lsSet(K_SETTINGS, JSON.stringify(memSettings))) {
    if (!memoryMode) { memoryMode = true; emit('storage'); }
  }
}

// ---------- meta ----------
export function getMeta() { return Object.assign({}, state.meta); }
export function setMeta(patch) {
  Object.assign(state.meta, patch);
  persist();
}

// ---------- config ----------
function cfgVal(key) {
  const c = state.config[key];
  return c && typeof c.value === 'string' ? c.value : undefined;
}

export function getAimChain() {
  try {
    const a = JSON.parse(cfgVal('aim_chain'));
    if (Array.isArray(a) && a.length && a.every((x) => typeof x === 'string' && x.trim())) return a.slice(0, 8);
  } catch (e) { /* default */ }
  return DEFAULT_AIM_CHAIN.slice();
}
export function getPush() { return cfgVal('push_statement') || DEFAULT_PUSH; }
export function getPull() { return cfgVal('pull_statement') || DEFAULT_PULL; }
export function getExamDate() {
  const v = cfgVal('exam_date');
  return v && isValidDate(v) ? v : '';
}

/** next_first_task is stored as JSON {for, text} so it only shows on the intended logical day. */
export function getNextFirstTask(forDate) {
  try {
    const o = JSON.parse(cfgVal('next_first_task'));
    if (isObj(o) && o.for === forDate && typeof o.text === 'string') return o.text;
  } catch (e) { /* none */ }
  return '';
}

const CONFIG_LIMITS = { aim_chain: 1500, push_statement: 600, pull_statement: 600, exam_date: 10, next_first_task: 700 };

export function setConfig(key, value) {
  if (!CONFIG_KEYS.includes(key)) return false;
  const v = String(value == null ? '' : value).slice(0, CONFIG_LIMITS[key]);
  const rec = { value: v, updated_at: stamp() };
  state.config[key] = rec;
  queue('setConfig', { key, value: v, updated_at: rec.updated_at });
  commit();
  return true;
}

export function setNextFirstTask(forDate, text) {
  return setConfig('next_first_task', JSON.stringify({ for: forDate, text: cleanLine(text, 300) }));
}

// ---------- tasks ----------
let idxCache = null;
let idxVersion = -1;
/** date -> non-deleted tasks (memoized per data version). */
function index() {
  if (idxVersion === version && idxCache) return idxCache;
  const m = new Map();
  for (const t of Object.values(state.tasks)) {
    if (t.status === 'deleted') continue;
    let a = m.get(t.date);
    if (!a) { a = []; m.set(t.date, a); }
    a.push(t);
  }
  idxCache = m;
  idxVersion = version;
  return m;
}

function sortTasks(list) {
  return list.slice().sort((a, b) => {
    if (a.priority !== b.priority) return b.priority - a.priority;
    if ((a.status === 'done') !== (b.status === 'done')) return a.status === 'done' ? 1 : -1;
    return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
  });
}

export function tasksForDate(date) {
  return sortTasks(index().get(date) || []);
}

function touchTask(t, patch) {
  Object.assign(t, patch, { updated_at: stamp() });
  queue('upsertTask', Object.assign({}, t));
}

export function addTask(date, text, category) {
  const clean = cleanLine(text, 300);
  if (!clean || !isValidDate(date)) return null;
  const ts = stamp();
  const t = {
    id: newId(), date, text: clean, category: category === CAT_AIM ? CAT_AIM : CAT_GENERAL,
    status: 'pending', priority: 0, carried_from: '', created_at: ts, updated_at: ts
  };
  state.tasks[t.id] = t;
  queue('upsertTask', Object.assign({}, t));
  commit();
  return t;
}

export function updateTask(id, patch) {
  const t = state.tasks[id];
  if (!t) return false;
  const p = {};
  if (patch.text !== undefined) {
    const clean = cleanLine(patch.text, 300);
    if (!clean) return false;
    p.text = clean;
  }
  if (patch.category !== undefined) p.category = patch.category === CAT_AIM ? CAT_AIM : CAT_GENERAL;
  if (patch.status !== undefined && STATUSES.includes(patch.status)) p.status = patch.status;
  touchTask(t, p);
  commit();
  return true;
}

export function toggleTask(id) {
  const t = state.tasks[id];
  if (!t || t.status === 'deleted') return false;
  touchTask(t, { status: t.status === 'done' ? 'pending' : 'done' });
  commit();
  return true;
}

/** Soft delete. Returns previous status (for undo) or null. */
export function deleteTask(id) {
  const t = state.tasks[id];
  if (!t || t.status === 'deleted') return null;
  const prev = t.status;
  touchTask(t, { status: 'deleted', priority: 0 });
  commit();
  return prev;
}

export function restoreTask(id, status) {
  const t = state.tasks[id];
  if (!t) return false;
  touchTask(t, { status: status === 'done' ? 'done' : 'pending' });
  commit();
  return true;
}

/** Only one Top Priority per day: setting it clears the others. */
export function setPriority(id, on) {
  const t = state.tasks[id];
  if (!t || t.status === 'deleted') return false;
  if (on) {
    for (const o of Object.values(state.tasks)) {
      if (o.id !== id && o.date === t.date && o.priority === 1 && o.status !== 'deleted') touchTask(o, { priority: 0 });
    }
  }
  touchTask(t, { priority: on ? 1 : 0 });
  commit();
  return true;
}

/** Unfinished tasks from the previous logical day that were not already carried (even if the copy was deleted). */
export function carryCandidates(date) {
  const prev = addDays(date, -1);
  const have = new Set();
  for (const t of Object.values(state.tasks)) {
    if (t.date === date && t.carried_from) have.add(t.carried_from);
  }
  return (index().get(prev) || []).filter((t) => t.status === 'pending' && !have.has(t.id));
}

function fnv(str, seed) {
  let hsh = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    hsh ^= str.charCodeAt(i);
    hsh = Math.imul(hsh, 16777619) >>> 0;
  }
  return hsh.toString(16).padStart(8, '0');
}

/** Deterministic IDs => pressing twice (or on two devices) can never create duplicates. */
export function carryForward(date) {
  const cands = carryCandidates(date);
  let count = 0;
  for (const c of cands) {
    const id = `c${date.replace(/-/g, '')}_${fnv(c.id, 2166136261)}${fnv(c.id, 33)}`;
    if (state.tasks[id]) continue;
    const ts = stamp();
    const t = {
      id, date, text: c.text, category: c.category, status: 'pending', priority: 0,
      carried_from: c.id, created_at: ts, updated_at: ts
    };
    state.tasks[id] = t;
    queue('upsertTask', Object.assign({}, t));
    count++;
  }
  if (count) commit();
  return count;
}

// ---------- day log ----------
function currentLog(date) {
  return state.dayLogs[date] || { date, wake_time: '', study_minutes: 0, day_type: 'Normal', updated_at: '' };
}
function saveLog(log) {
  const rec = Object.assign({}, log, { updated_at: stamp() });
  state.dayLogs[rec.date] = rec;
  queue('setDayLog', Object.assign({}, rec));
  commit();
}

export function getDayLog(date) { return Object.assign({}, currentLog(date)); }

export function setWakeTime(date, value) {
  const v = value === '' || timeToMinutes(value) !== null ? value : null;
  if (v === null) return false;
  saveLog(Object.assign({}, currentLog(date), { wake_time: v }));
  return true;
}

export function addStudy(date, minutes) {
  const log = currentLog(date);
  const add = Math.max(0, Math.min(Math.round(minutes), 1440 - log.study_minutes));
  if (!add) return 0;
  const stack = (state.meta.studyStack[date] = state.meta.studyStack[date] || []);
  stack.push(add);
  saveLog(Object.assign({}, log, { study_minutes: log.study_minutes + add }));
  return add;
}

export function canUndoStudy(date) {
  const s = state.meta.studyStack[date];
  return !!(s && s.length);
}

export function undoStudy(date) {
  const s = state.meta.studyStack[date];
  if (!s || !s.length) return 0;
  const last = s.pop();
  const log = currentLog(date);
  saveLog(Object.assign({}, log, { study_minutes: Math.max(0, log.study_minutes - last) }));
  return last;
}

export function setDayType(date, type) {
  if (!DAY_TYPES.includes(type)) return false;
  saveLog(Object.assign({}, currentLog(date), { day_type: type }));
  return true;
}

// ---------- audit ----------
export function getAudit(date) {
  const a = state.audits[date];
  return a ? Object.assign({}, a) : null;
}

/** Upsert per date. Counts are snapshotted from the day's tasks. */
export function saveAudit(date, { alignment, leak, note }) {
  const a = Math.round(Number(alignment));
  if (!(a >= 1 && a <= 5) || !LEAKS.includes(leak) || !isValidDate(date)) return false;
  const s = dayStats(date);
  const rec = {
    date, alignment: a, leak, note: cleanMulti(note, 2000),
    completed: s.done, total: s.total, updated_at: stamp()
  };
  state.audits[date] = rec;
  queue('upsertAudit', Object.assign({}, rec));
  commit();
  return true;
}

// ---------- derived stats ----------
export function dayStats(date) {
  const list = index().get(date) || [];
  const done = list.filter((t) => t.status === 'done').length;
  const aim = list.filter((t) => t.category === CAT_AIM);
  const audit = state.audits[date] || null;
  const log = state.dayLogs[date] || null;
  return {
    date, total: list.length, done,
    pct: list.length ? Math.round((done / list.length) * 100) : 0,
    aimTotal: aim.length, aimDone: aim.filter((t) => t.status === 'done').length,
    hasAudit: !!audit, alignment: audit ? audit.alignment : 0, leak: audit ? audit.leak : '',
    dayType: log ? log.day_type : 'Normal',
    studyMinutes: log ? log.study_minutes : 0,
    wakeTime: log ? log.wake_time : '',
    /** A day counts if >=1 task is completed OR an audit is submitted (same rule on Busy days; they never break a streak by themselves). */
    counted: done > 0 || !!audit
  };
}

function isCounted(date) {
  if (state.audits[date]) return true;
  return (index().get(date) || []).some((t) => t.status === 'done');
}

function allKnownDates() {
  const s = new Set(index().keys());
  Object.keys(state.audits).forEach((d) => s.add(d));
  Object.keys(state.dayLogs).forEach((d) => s.add(d));
  return Array.from(s).filter(isValidDate).sort();
}

export function computeStreaks(today) {
  const dates = allKnownDates();
  const stored = state.meta.longest || 0;
  if (!dates.length) return { current: 0, longest: stored, missedYesterday: false };

  const first = dates[0];
  const span = Math.min(daysBetween(first, today), 3650);
  let run = 0;
  let longest = 0;
  for (let i = 0; i <= span; i++) {
    const d = addDays(first, i);
    if (isCounted(d)) {
      run++;
      if (run > longest) longest = run;
    } else if (d !== today) {
      run = 0;
    }
  }

  let current = 0;
  let d = isCounted(today) ? today : addDays(today, -1);
  while (current < 3650 && isCounted(d)) {
    current++;
    d = addDays(d, -1);
  }

  const yesterday = addDays(today, -1);
  const missedYesterday = !isCounted(yesterday) && dates.some((x) => x < yesterday && isCounted(x));

  if (longest > stored) {
    state.meta.longest = longest;
    persist();
  }
  return { current, longest: Math.max(longest, stored), missedYesterday };
}

export function getRecentDays(endDate, n) {
  return lastNDates(endDate, n).map((d) => dayStats(d));
}

/** Last 7 logical days ending at `today`. */
export function weeklySummary(today) {
  const days = lastNDates(today, 7);
  const aligns = [];
  const wakes = [];
  const leakCount = {};
  let study = 0;
  let audits = 0;
  for (const d of days) {
    const a = state.audits[d];
    if (a) {
      audits++;
      aligns.push(a.alignment);
      if (a.leak && a.leak !== 'Zero Leak') leakCount[a.leak] = (leakCount[a.leak] || 0) + 1;
    }
    const l = state.dayLogs[d];
    if (l) {
      study += l.study_minutes || 0;
      const m = timeToMinutes(l.wake_time);
      if (m !== null) wakes.push(m);
    }
  }
  const avg = (arr) => (arr.length ? arr.reduce((x, y) => x + y, 0) / arr.length : null);
  const topLeak = Object.entries(leakCount).sort((x, y) => y[1] - x[1])[0];
  const avgWake = avg(wakes);
  return {
    avgAlignment: avg(aligns),
    studyMinutes: study,
    avgWake: avgWake === null ? '' : minutesToTime(avgWake),
    topLeak: topLeak ? topLeak[0] : (audits ? 'Zero Leak' : ''),
    auditCount: audits
  };
}

/** Newest-first history rows, optionally filtered by text/date/leak. */
export function historyRows(query) {
  const q = String(query || '').trim().toLowerCase();
  const idx = index();
  const rows = [];
  for (const date of allKnownDates().reverse()) {
    const tasks = sortTasks(idx.get(date) || []);
    const audit = state.audits[date] || null;
    const log = state.dayLogs[date] || null;
    const row = {
      date,
      tasks: tasks.map((t) => ({ text: t.text, done: t.status === 'done', category: t.category, priority: t.priority })),
      planned: tasks.length,
      done: tasks.filter((t) => t.status === 'done').length,
      alignment: audit ? audit.alignment : 0,
      leak: audit ? audit.leak : '',
      note: audit ? audit.note : '',
      study: log ? log.study_minutes : 0,
      wake: log ? log.wake_time : '',
      dayType: log ? log.day_type : 'Normal'
    };
    if (q) {
      const hay = [date, row.leak, row.note, row.dayType, ...row.tasks.map((t) => t.text)].join('\n').toLowerCase();
      if (!hay.includes(q)) continue;
    }
    rows.push(row);
  }
  return rows;
}

// ---------- normalizers (server / backup input is never trusted) ----------
function normTask(t) {
  if (!isObj(t)) return null;
  const id = String(t.id || '');
  if (!id || id.length > 80 || !isValidDate(t.date)) return null;
  const text = cleanLine(t.text, 300);
  if (!text) return null;
  return {
    id, date: t.date, text,
    category: t.category === CAT_AIM ? CAT_AIM : CAT_GENERAL,
    status: STATUSES.includes(t.status) ? t.status : 'pending',
    priority: Number(t.priority) ? 1 : 0,
    carried_from: String(t.carried_from || '').slice(0, 80),
    created_at: String(t.created_at || t.updated_at || ''),
    updated_at: String(t.updated_at || '')
  };
}

function normAudit(a) {
  if (!isObj(a) || !isValidDate(a.date)) return null;
  const al = Math.round(Number(a.alignment));
  if (!(al >= 1 && al <= 5)) return null;
  return {
    date: a.date, alignment: al, leak: LEAKS.includes(a.leak) ? a.leak : LEAKS[0],
    note: cleanMulti(a.note, 2000),
    completed: Math.max(0, Math.round(Number(a.completed) || 0)),
    total: Math.max(0, Math.round(Number(a.total) || 0)),
    updated_at: String(a.updated_at || '')
  };
}

function normDayLog(l) {
  if (!isObj(l) || !isValidDate(l.date)) return null;
  const wake = typeof l.wake_time === 'string' && timeToMinutes(l.wake_time) !== null ? l.wake_time : '';
  return {
    date: l.date, wake_time: wake,
    study_minutes: Math.max(0, Math.min(1440, Math.round(Number(l.study_minutes) || 0))),
    day_type: DAY_TYPES.includes(l.day_type) ? l.day_type : 'Normal',
    updated_at: String(l.updated_at || '')
  };
}

function normConfig(key, c) {
  if (!CONFIG_KEYS.includes(key) || !isObj(c) || typeof c.value !== 'string') return null;
  return { value: c.value.slice(0, CONFIG_LIMITS[key]), updated_at: String(c.updated_at || '') };
}

/** Last-write-wins: incoming replaces local only if strictly newer. */
function isNewer(cur, rec) {
  return !cur || rec.updated_at > (cur.updated_at || '');
}

// ---------- server merge ----------
/**
 * Merges a getAll / getRange payload. Returns number of changed records.
 * Pending local edits survive because their updated_at is newer than the server copy.
 */
export function mergeServer(payload, opts = {}) {
  let changed = 0;
  if (!isObj(payload)) return 0;
  if (isObj(payload.config)) {
    for (const key of Object.keys(payload.config)) {
      const rec = normConfig(key, payload.config[key]);
      if (rec && isNewer(state.config[key], rec)) { state.config[key] = rec; changed++; }
    }
  }
  for (const raw of Array.isArray(payload.tasks) ? payload.tasks : []) {
    const rec = normTask(raw);
    if (rec && isNewer(state.tasks[rec.id], rec)) { state.tasks[rec.id] = rec; changed++; }
  }
  for (const raw of Array.isArray(payload.audits) ? payload.audits : []) {
    const rec = normAudit(raw);
    if (rec && isNewer(state.audits[rec.date], rec)) { state.audits[rec.date] = rec; changed++; }
  }
  for (const raw of Array.isArray(payload.dayLogs) ? payload.dayLogs : []) {
    const rec = normDayLog(raw);
    if (rec && isNewer(state.dayLogs[rec.date], rec)) { state.dayLogs[rec.date] = rec; changed++; }
  }
  if (!opts.range) {
    if (typeof payload.ntfy_topic === 'string') state.meta.ntfyTopic = payload.ntfy_topic.slice(0, 80);
    state.meta.lastPull = Date.now();
    if (typeof payload.windowFrom === 'string' && isValidDate(payload.windowFrom)) {
      if (!state.meta.historyFrom || payload.windowFrom < state.meta.historyFrom) state.meta.historyFrom = payload.windowFrom;
    }
  }
  version++;
  persist();
  if (changed || !opts.range) emit('merge');
  return changed;
}

// ---------- outbox ----------
export function getOutbox() { return outbox.slice(); }
export function outboxSize() { return outbox.length; }

/** Removes ONLY the given (acknowledged) ops. */
export function removeOps(ids) {
  if (!ids.length) return;
  const gone = new Set(ids);
  outbox = outbox.filter((o) => !gone.has(o.opId));
  persist();
}

/** Permanently-invalid ops are moved aside (capped) so they cannot block the queue forever. */
export function quarantineOps(ids) {
  const gone = new Set(ids);
  const moved = outbox.filter((o) => gone.has(o.opId));
  if (!moved.length) return;
  state.meta.quarantine = (state.meta.quarantine || []).concat(moved).slice(-50);
  outbox = outbox.filter((o) => !gone.has(o.opId));
  persist();
}

// ---------- backup ----------
export function exportBackup() {
  return JSON.stringify({
    app: 'northstar-aim-os', version: 1, exported_at: new Date().toISOString(),
    config: state.config,
    tasks: Object.values(state.tasks),
    audits: Object.values(state.audits),
    dayLogs: Object.values(state.dayLogs)
  }, null, 2);
}

/** Merges via last-write-wins; every applied record goes through the outbox. Returns counts. */
export function importBackup(obj) {
  if (!isObj(obj) || obj.app !== 'northstar-aim-os') throw new Error('bad_backup');
  const res = { applied: 0, skipped: 0 };
  const take = (rec, map, key, type, data) => {
    if (!rec) { res.skipped++; return; }
    if (!rec.updated_at) rec.updated_at = stamp();
    if (!isNewer(map[key], rec)) { res.skipped++; return; }
    map[key] = rec;
    queue(type, data(rec));
    res.applied++;
  };
  if (isObj(obj.config)) {
    for (const key of Object.keys(obj.config)) {
      take(normConfig(key, obj.config[key]), state.config, key, 'setConfig', (r) => ({ key, value: r.value, updated_at: r.updated_at }));
    }
  }
  for (const raw of Array.isArray(obj.tasks) ? obj.tasks : []) {
    const rec = normTask(raw);
    take(rec, state.tasks, rec ? rec.id : '', 'upsertTask', (r) => Object.assign({}, r));
  }
  for (const raw of Array.isArray(obj.audits) ? obj.audits : []) {
    const rec = normAudit(raw);
    take(rec, state.audits, rec ? rec.date : '', 'upsertAudit', (r) => Object.assign({}, r));
  }
  for (const raw of Array.isArray(obj.dayLogs) ? obj.dayLogs : []) {
    const rec = normDayLog(raw);
    take(rec, state.dayLogs, rec ? rec.date : '', 'setDayLog', (r) => Object.assign({}, r));
  }
  if (res.applied) commit();
  return res;
}
