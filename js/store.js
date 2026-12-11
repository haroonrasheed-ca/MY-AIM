/**
 * Offline-first data layer: in-memory state mirrored to localStorage, plus the outbox.
 * Every write applies locally first, then queues an operation for the server.
 * Exports: DEFAULT_CONFIG, CATEGORIES, LEAKS, LEAK_SEP, joinLeaks, splitLeaks, DAY_TYPES, load, subscribe, onStorageWarning,
 * onLocalChange, uid, getCredentials, setCredentials, getMeta, setMeta, getConfig,
 * getConfigEntry, setConfig, getTasks, addTask, updateTaskText, toggleTask, deleteTask,
 * restoreTask, togglePriority, getCarryable, carryForward, isCarriedToTomorrow, carryToTomorrow, getPlanTasks, isPlanCleared, clearPlan, undoClearPlan, getDayLog, setWakeTime,
 * setDayType, setSleepTime, getSleepMinutes, addStudy, undoStudy, canUndoStudy, getAudit, saveAudit, getHistory,
 * getDaySummary, getStreaks, getOutbox, ackOps, mergeRemote, exportBackup, importBackup.
 */
import { addDays, getLogicalDate, isDateStr, nowIso } from './time.js';

const EPOCH = '1970-01-01T00:00:00.000Z';

export const DEFAULT_CONFIG = Object.freeze({
  aim_chain: 'Daily Parhna ➔ Papers Pass Karna ➔ Qualify Karna ➔ Apne Environment Aur Halat Change Karna',
  push_statement: 'Agar maine aaj mehnat nahi ki, toh kya main agle 3–5 saal bhi isi mahol aur unhi halat mein rehne ke liye tayyar hoon?',
  pull_statement: 'Qualify karne ke baad ek saaf-suthra mahol, izzat, aur financial azaadi — apni aur apne ghar walon ki zindagi badalna.',
  exam_date: '',
  next_first_task: '',
  // JSON {date, at, prev} while today's Plan tab is cleared, '' otherwise. Synced like any config.
  plan_cleared: ''
});
export const CATEGORIES = [
  { value: 'aim', label: 'Aim-Mover / Study' },
  { value: 'general', label: 'General Task' }
];
export const LEAKS = ['Zero Leak', 'Chrome / Random Browsing', 'Phone / Social', 'Susti / Sleep', 'Unexpected Work'];

/** Several leaks are stored as one string so the backend format stays unchanged. */
export const LEAK_SEP = ', ';
export const joinLeaks = (list) => LEAKS.filter((l) => list.includes(l)).join(LEAK_SEP);
export const splitLeaks = (value) => (typeof value === 'string' && value ? value.split(LEAK_SEP) : []);
export const DAY_TYPES = ['Normal', 'Office Busy Day', 'Off Day'];

const KEYS = { creds: 'ns_creds', data: 'ns_data', outbox: 'ns_outbox', meta: 'ns_meta' };

const emptyData = () => ({ config: {}, tasks: {}, audits: {}, dayLogs: {} });
let data = emptyData();
let outbox = [];
let meta = {};
let creds = null;

const listeners = new Set();
const localListeners = new Set();
let storageListener = null;
let storageBroken = false;

// ---------------------------------------------------------------- Persistence

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    if (!storageBroken) {
      storageBroken = true;
      if (storageListener) storageListener();
    }
  }
}

function persist() {
  write(KEYS.outbox, outbox);
  write(KEYS.data, data);
}

function emit() {
  for (const fn of listeners) fn();
}

function readAll() {
  data = { ...emptyData(), ...read(KEYS.data, {}) };
  outbox = read(KEYS.outbox, []);
  meta = read(KEYS.meta, {});
  creds = read(KEYS.creds, null);
}

export function load() {
  readAll();
  try {
    localStorage.setItem('ns_probe', '1');
    localStorage.removeItem('ns_probe');
  } catch {
    storageBroken = true;
  }
  // Another open tab changed the data: reload so we never overwrite its outbox.
  window.addEventListener('storage', (event) => {
    if (event.key && Object.values(KEYS).includes(event.key)) {
      readAll();
      emit();
    }
  });
}

export function subscribe(fn) { listeners.add(fn); }
export function onLocalChange(fn) { localListeners.add(fn); }
export function onStorageWarning(fn) {
  storageListener = fn;
  if (storageBroken) fn();
}

export function uid() {
  if (globalThis.crypto && crypto.randomUUID) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getCredentials() { return creds; }
export function setCredentials(url, pin) {
  creds = { url, pin };
  write(KEYS.creds, creds);
}

export function getMeta() { return meta; }
export function setMeta(patch) {
  Object.assign(meta, patch);
  write(KEYS.meta, meta);
}

// ---------------------------------------------------------------- Outbox

/** A newer op for the same record replaces the older pending one (payloads are full rows). */
function enqueue(type, key, payload, updatedAt) {
  const target = `${type}:${key}`;
  outbox = outbox.filter((op) => op.target !== target);
  outbox.push({ opId: uid(), target, type, Updated_At: updatedAt, payload });
}

function commit() {
  persist();
  emit();
  for (const fn of localListeners) fn();
}

/** A timestamp that is always newer than the record being replaced. */
function nextStamp(previous) {
  const current = nowIso();
  if (previous && previous >= current) return new Date(Date.parse(previous) + 1).toISOString();
  return current;
}

export function getOutbox() { return outbox; }

/** Removes only acknowledged ops; rejected ones move to the back so they cannot block others. */
export function ackOps(applied = [], failed = []) {
  const done = new Set(applied);
  const bad = new Set(failed.map((f) => f.opId));
  outbox = outbox.filter((op) => !done.has(op.opId));
  outbox = [...outbox.filter((op) => !bad.has(op.opId)), ...outbox.filter((op) => bad.has(op.opId))];
  write(KEYS.outbox, outbox);
}

// ---------------------------------------------------------------- Config

export function getConfigEntry(key) {
  return data.config[key] || { value: DEFAULT_CONFIG[key], updatedAt: EPOCH };
}

export function getConfig(key) {
  const { value } = getConfigEntry(key);
  if (value === '' && key !== 'exam_date' && key !== 'next_first_task') return DEFAULT_CONFIG[key];
  return value;
}

export function setConfig(key, value) {
  const updatedAt = nextStamp(data.config[key] && data.config[key].updatedAt);
  data.config[key] = { value: String(value).slice(0, 2000), updatedAt };
  enqueue('setConfig', key, { key, value: data.config[key].value }, updatedAt);
  commit();
}

// ---------------------------------------------------------------- Tasks

function sortTasks(a, b) {
  return (b.priority - a.priority) || a.createdAt.localeCompare(b.createdAt);
}

export function getTasks(date) {
  return Object.values(data.tasks).filter((t) => t.date === date && t.status !== 'deleted').sort(sortTasks);
}

/** The active "clear plan" marker for `date`, or null. Stored in synced config. */
function planMark(date) {
  try {
    const mark = JSON.parse(getConfigEntry('plan_cleared').value);
    if (mark && mark.date === date && isStamp(mark.at)) return { date, at: mark.at, prev: isStamp(mark.prev) ? mark.prev : '' };
  } catch { /* empty or malformed: treat as not cleared */ }
  return null;
}

/**
 * Tasks shown on the Plan tab. "Clear plan" only hides tasks created before the marker:
 * nothing is deleted, so history, audit, streaks and the backend keep every task.
 */
export function getPlanTasks(date) {
  const tasks = getTasks(date);
  const mark = planMark(date);
  return mark ? tasks.filter((t) => t.createdAt > mark.at) : tasks;
}

export function isPlanCleared() {
  return !!planMark(getLogicalDate());
}

/** Empties the Plan tab for today on every device. Pressing it again hides newer tasks too. */
export function clearPlan() {
  const date = getLogicalDate();
  const current = planMark(date);
  setConfig('plan_cleared', JSON.stringify({ date, at: nowIso(), prev: current ? current.at : '' }));
}

/** Brings back the tasks hidden by the latest clear. */
export function undoClearPlan() {
  const date = getLogicalDate();
  const current = planMark(date);
  if (!current) return;
  setConfig('plan_cleared', current.prev ? JSON.stringify({ date, at: current.prev, prev: '' }) : '');
}

function saveTask(task) {
  task.updatedAt = nextStamp(task.updatedAt);
  data.tasks[task.id] = task;
  const { updatedAt, ...payload } = task;
  enqueue('upsertTask', task.id, payload, updatedAt);
}

function createTask(text, category, carriedFrom = '', priority = 0, date = getLogicalDate()) {
  saveTask({
    id: uid(), date, text: text.trim().slice(0, 300), category,
    status: 'pending', priority, carriedFrom, createdAt: nowIso(), updatedAt: ''
  });
}

export function addTask(text, category) {
  if (!text.trim()) return false;
  createTask(text, category);
  commit();
  return true;
}

function patchTask(id, patch) {
  const task = data.tasks[id];
  if (!task) return;
  saveTask({ ...task, ...patch });
  commit();
}

export function updateTaskText(id, text) {
  const clean = text.trim().slice(0, 300);
  if (clean && data.tasks[id] && data.tasks[id].text !== clean) patchTask(id, { text: clean });
}

export function toggleTask(id) {
  const task = data.tasks[id];
  if (!task) return;
  const done = task.status !== 'done';
  if (done) {
    // Finished today: take back its early carry-forward so it does not reappear tomorrow.
    const tomorrow = addDays(task.date, 1);
    for (const copy of Object.values(data.tasks)) {
      if (copy.date === tomorrow && copy.carriedFrom === id && copy.status === 'pending') {
        saveTask({ ...copy, status: 'deleted' });
      }
    }
  }
  patchTask(id, { status: done ? 'done' : 'pending' });
}

/** Soft delete. Returns the previous status so it can be undone. */
export function deleteTask(id) {
  const previous = data.tasks[id] ? data.tasks[id].status : 'pending';
  patchTask(id, { status: 'deleted' });
  return previous;
}

export function restoreTask(id, status) {
  patchTask(id, { status });
}

/** Only one Top Priority task per day. */
export function togglePriority(id) {
  const task = data.tasks[id];
  if (!task) return;
  const turnOn = !task.priority;
  if (turnOn) {
    for (const other of getTasks(task.date)) {
      if (other.priority && other.id !== id) saveTask({ ...other, priority: 0 });
    }
  }
  saveTask({ ...task, priority: turnOn ? 1 : 0 });
  commit();
}

/** Yesterday's unfinished tasks that have not been copied into today yet. */
export function getCarryable() {
  const today = getLogicalDate();
  const copied = new Set(Object.values(data.tasks).filter((t) => t.date === today).map((t) => t.carriedFrom));
  return getTasks(addDays(today, -1)).filter((t) => t.status === 'pending' && !copied.has(t.id));
}

/** True if this task already has a copy on tomorrow's plan. */
export function isCarriedToTomorrow(id) {
  const tomorrow = addDays(getLogicalDate(), 1);
  return Object.values(data.tasks).some((t) => t.date === tomorrow && t.carriedFrom === id && t.status !== 'deleted');
}

/** Copies a task to tomorrow's plan right now, without waiting for the day to end. */
export function carryToTomorrow(id) {
  const task = data.tasks[id];
  if (!task || task.status === 'deleted' || isCarriedToTomorrow(id)) return false;
  createTask(task.text, task.category, task.id, 0, addDays(getLogicalDate(), 1));
  commit();
  return true;
}

export function carryForward() {
  const items = getCarryable();
  for (const task of items) createTask(task.text, task.category, task.id);
  if (items.length) commit();
  return items.length;
}

// ---------------------------------------------------------------- Day log

export function getDayLog(date = getLogicalDate()) {
  return data.dayLogs[date] || { date, wake: '', sleep: '', studyMinutes: 0, dayType: 'Normal', updatedAt: '' };
}

function patchDayLog(patch, date = getLogicalDate()) {
  const log = { ...getDayLog(date), ...patch };
  log.updatedAt = nextStamp(log.updatedAt);
  data.dayLogs[date] = log;
  const { updatedAt, ...payload } = log;
  enqueue('setDayLog', date, payload, updatedAt);
  commit();
}

export function setWakeTime(wake) {
  if (wake === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(wake)) patchDayLog({ wake });
}

/** Last night's bedtime is saved on today's row, next to today's wake time. */
export function setSleepTime(sleep) {
  if (sleep === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(sleep)) patchDayLog({ sleep });
}

/** Minutes slept before waking on `date`, or null if either time is missing. */
export function getSleepMinutes(date = getLogicalDate()) {
  const { wake, sleep } = getDayLog(date);
  if (!wake || !sleep) return null;
  const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  return (minutes(wake) - minutes(sleep) + 1440) % 1440;
}

export function setDayType(dayType) {
  if (DAY_TYPES.includes(dayType)) patchDayLog({ dayType });
}

function studyStack() {
  const today = getLogicalDate();
  if (!meta.study || meta.study.date !== today) meta.study = { date: today, adds: [] };
  return meta.study.adds;
}

export function addStudy(minutes) {
  const current = getDayLog().studyMinutes;
  const added = Math.min(minutes, 1440 - current);
  if (added <= 0) return;
  studyStack().push(added);
  setMeta({});
  patchDayLog({ studyMinutes: current + added });
}

export function canUndoStudy() {
  return studyStack().length > 0;
}

export function undoStudy() {
  const last = studyStack().pop();
  if (!last) return;
  setMeta({});
  patchDayLog({ studyMinutes: Math.max(0, getDayLog().studyMinutes - last) });
}

// ---------------------------------------------------------------- Audit

export function getAudit(date = getLogicalDate()) {
  return data.audits[date] || null;
}

/** Upsert for the current logical day. */
export function saveAudit({ score, leak, note }) {
  const date = getLogicalDate();
  const tasks = getTasks(date);
  const submittedAt = nextStamp(data.audits[date] && data.audits[date].submittedAt);
  const audit = {
    date, score, leak, note: note.slice(0, 2000),
    completed: tasks.filter((t) => t.status === 'done').length,
    total: tasks.length, submittedAt
  };
  data.audits[date] = audit;
  const { submittedAt: ts, ...payload } = audit;
  enqueue('upsertAudit', date, payload, ts);
  commit();
}

// ---------------------------------------------------------------- Analytics

function summarize(date, tasks) {
  const audit = data.audits[date] || null;
  const log = data.dayLogs[date] || null;
  const done = tasks.filter((t) => t.status === 'done');
  return {
    date, tasks, audit, log,
    planned: tasks.length || (audit ? audit.total : 0),
    done: tasks.length ? done.length : (audit ? audit.completed : 0),
    aimDone: done.filter((t) => t.category === 'aim').length,
    // A day counts with at least 1 completed task OR a submitted audit.
    // An Office Busy Day never breaks the streak by itself: the same minimum applies.
    counted: done.length > 0 || !!audit
  };
}

export function getDaySummary(date) {
  return summarize(date, getTasks(date));
}

/** All days that have any data, newest first. One pass over the tasks. */
export function getHistory() {
  const today = getLogicalDate();
  const byDate = new Map();
  const bucket = (date) => {
    if (!byDate.has(date)) byDate.set(date, []);
    return byDate.get(date);
  };
  for (const task of Object.values(data.tasks)) {
    if (task.status !== 'deleted') bucket(task.date).push(task);
  }
  for (const date of Object.keys(data.audits)) bucket(date);
  for (const date of Object.keys(data.dayLogs)) bucket(date);
  return [...byDate.keys()]
    .filter((date) => date <= today)
    .sort()
    .reverse()
    .map((date) => summarize(date, byDate.get(date).sort(sortTasks)));
}

export function getStreaks() {
  const today = getLogicalDate();
  const counted = new Set(getHistory().filter((d) => d.counted).map((d) => d.date));

  let cursor = counted.has(today) ? today : addDays(today, -1);
  let current = 0;
  while (counted.has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }

  let longest = 0;
  let run = 0;
  let previous = '';
  for (const date of [...counted].sort()) {
    run = previous && addDays(previous, 1) === date ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = date;
  }

  const yesterday = addDays(today, -1);
  const missedYesterday = !counted.has(today) && !counted.has(yesterday) &&
    [...counted].some((date) => date < yesterday);
  return { current, longest, missedYesterday };
}

// ---------------------------------------------------------------- Server merge

/**
 * Merges server records. A record with a pending local op is kept (it is newer or about
 * to be resolved by the server); otherwise the server copy wins, because the server has
 * already applied last-write-wins.
 */
export function mergeRemote(remote) {
  const pending = new Set(outbox.map((op) => op.target));
  for (const [key, entry] of Object.entries(remote.config || {})) {
    if (key in DEFAULT_CONFIG && !pending.has(`setConfig:${key}`)) data.config[key] = entry;
  }
  for (const task of remote.tasks || []) {
    if (isDateStr(task.date) && !pending.has(`upsertTask:${task.id}`)) data.tasks[task.id] = task;
  }
  for (const audit of remote.audits || []) {
    if (isDateStr(audit.date) && !pending.has(`upsertAudit:${audit.date}`)) data.audits[audit.date] = audit;
  }
  for (const log of remote.dayLogs || []) {
    if (isDateStr(log.date) && !pending.has(`setDayLog:${log.date}`)) {
      // A backend that is not yet updated returns no sleep field; keep the local one.
      const local = data.dayLogs[log.date];
      data.dayLogs[log.date] = { sleep: (local && local.sleep) || '', ...log };
    }
  }
  persist();
  emit();
}

// ---------------------------------------------------------------- Backup

export function exportBackup() {
  return JSON.stringify({ app: 'northstar', version: 1, exportedAt: nowIso(), ...data }, null, 2);
}

const isStamp = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v);
const isCount = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
const newer = (incoming, local) => !local || Date.parse(incoming) > Date.parse(local);

/** Last-write-wins merge. Accepted records go through the outbox. Returns how many. */
export function importBackup(text) {
  let backup;
  try { backup = JSON.parse(text); } catch { throw new Error('bad_backup'); }
  if (!backup || backup.app !== 'northstar') throw new Error('bad_backup');
  let count = 0;

  for (const [key, entry] of Object.entries(backup.config || {})) {
    if (!(key in DEFAULT_CONFIG) || !entry || typeof entry.value !== 'string' || !isStamp(entry.updatedAt)) continue;
    if (!newer(entry.updatedAt, getConfigEntry(key).updatedAt)) continue;
    if (key === 'exam_date' && entry.value && !isDateStr(entry.value)) continue;
    data.config[key] = { value: entry.value.slice(0, 2000), updatedAt: entry.updatedAt };
    enqueue('setConfig', key, { key, value: data.config[key].value }, entry.updatedAt);
    count++;
  }
  for (const t of Object.values(backup.tasks || {})) {
    if (!t || !isId(t.id) || !isDateStr(t.date) || typeof t.text !== 'string' || !t.text.trim() ||
      !['aim', 'general'].includes(t.category) || !['pending', 'done', 'deleted'].includes(t.status) ||
      !isStamp(t.createdAt) || !isStamp(t.updatedAt)) continue;
    if (!newer(t.updatedAt, data.tasks[t.id] && data.tasks[t.id].updatedAt)) continue;
    const payload = {
      id: t.id, date: t.date, text: t.text.slice(0, 300), category: t.category, status: t.status,
      priority: t.priority ? 1 : 0, carriedFrom: isId(t.carriedFrom) ? t.carriedFrom : '', createdAt: t.createdAt
    };
    data.tasks[t.id] = { ...payload, updatedAt: t.updatedAt };
    enqueue('upsertTask', t.id, payload, t.updatedAt);
    count++;
  }
  for (const a of Object.values(backup.audits || {})) {
    if (!a || !isDateStr(a.date) || !Number.isInteger(a.score) || a.score < 1 || a.score > 5 ||
      typeof a.leak !== 'string' || !splitLeaks(a.leak).length || !splitLeaks(a.leak).every((l) => LEAKS.includes(l)) || typeof a.note !== 'string' || !isCount(a.completed, 10000) ||
      !isCount(a.total, 10000) || !isStamp(a.submittedAt)) continue;
    if (!newer(a.submittedAt, data.audits[a.date] && data.audits[a.date].submittedAt)) continue;
    const payload = { date: a.date, score: a.score, leak: a.leak, note: a.note.slice(0, 2000), completed: a.completed, total: a.total };
    data.audits[a.date] = { ...payload, submittedAt: a.submittedAt };
    enqueue('upsertAudit', a.date, payload, a.submittedAt);
    count++;
  }
  for (const l of Object.values(backup.dayLogs || {})) {
    if (!l || !isDateStr(l.date) || typeof l.wake !== 'string' || !/^$|^([01]\d|2[0-3]):[0-5]\d$/.test(l.wake) ||
      !isCount(l.studyMinutes, 1440) || !DAY_TYPES.includes(l.dayType) || !isStamp(l.updatedAt)) continue;
    if (!newer(l.updatedAt, data.dayLogs[l.date] && data.dayLogs[l.date].updatedAt)) continue;
    const sleep = /^([01]\d|2[0-3]):[0-5]\d$/.test(l.sleep) ? l.sleep : '';
    const payload = { date: l.date, sleep, wake: l.wake, studyMinutes: l.studyMinutes, dayType: l.dayType };
    data.dayLogs[l.date] = { ...payload, updatedAt: l.updatedAt };
    enqueue('setDayLog', l.date, payload, l.updatedAt);
    count++;
  }
  if (count) commit();
  return count;
}
