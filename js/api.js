/**
 * api.js — Apps Script transport + sync engine (outbox flush, pull, status, history paging).
 * fetch: POST, text/plain (no CORS preflight), redirect "follow", 15s AbortController timeout.
 *
 * Exports: ApiError, isValidAppUrl, errorMessage, ping, fetchAll, fetchRange, sendBatch,
 *   initSync, scheduleFlush, syncNow, getStatus, onStatus, loadOlderHistory
 */
import * as store from './store.js';
import { getLogicalDate, addDays } from './time.js';

const TIMEOUT_MS = 15000;
const BATCH_SIZE = 40;
const PULL_EVERY_MS = 5 * 60 * 1000;

export class ApiError extends Error {
  constructor(code, detail) {
    super(detail || code);
    this.code = code;
  }
}

export function isValidAppUrl(u) {
  try {
    const x = new URL(String(u).trim());
    return x.protocol === 'https:' && x.hostname === 'script.google.com' && /\/exec\/?$/.test(x.pathname);
  } catch (e) {
    return false;
  }
}

/** Roman Urdu message for any error. */
export function errorMessage(err) {
  const code = err && err.code ? err.code : 'unknown';
  switch (code) {
    case 'wrong_pin': return 'PIN galat hai. Dobara try karo.';
    case 'locked': return 'Bohat zyada galat koshishein. 15 minute baad dobara try karo.';
    case 'offline': return 'Internet nahi hai. Connection check karo, data phone mein mehfooz hai.';
    case 'network': return 'Server tak nahi pohanch paye. Internet ya URL check karo.';
    case 'timeout': return 'Server ne waqt par jawab nahi diya. Dobara try karo.';
    case 'bad_url': return 'URL sahi nahi lagta. Apps Script Web App ka "/exec" wala URL daalo.';
    case 'bad_response': return 'Server ka jawab samajh nahi aaya. URL aur deployment (Access: Anyone) check karo.';
    case 'busy': return 'Server masroof hai. Thori der baad khud sync ho jayega.';
    case 'not_setup': return 'Backend ka setupSheet() abhi run nahi hua.';
    case 'bad_request': case 'unknown_action': case 'invalid_range': case 'too_many_ops':
      return 'Request sahi nahi thi. App update karke dobara try karo.';
    case 'server_error': return 'Server mein masla aaya. Thori der baad dobara try karo.';
    default: return 'Sync mein masla aaya. Dobara try karo.';
  }
}

async function post(url, pin, action, data) {
  if (!isValidAppUrl(url)) throw new ApiError('bad_url');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ApiError('offline');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    let res;
    try {
      res = await fetch(String(url).trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, pin, data: data || {} }),
        redirect: 'follow',
        signal: ctrl.signal
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw new ApiError('timeout');
      if (navigator.onLine === false) throw new ApiError('offline');
      throw new ApiError('network');
    }
    let json;
    try {
      json = await res.json();
    } catch (e) {
      if (e && e.name === 'AbortError') throw new ApiError('timeout');
      throw new ApiError('bad_response');
    }
    if (!json || typeof json !== 'object') throw new ApiError('bad_response');
    if (json.ok === false) throw new ApiError(typeof json.error === 'string' ? json.error : 'server_error');
    return json;
  } finally {
    clearTimeout(timer);
  }
}

export const ping = (url, pin) => post(url, pin, 'ping');
export const fetchAll = (url, pin) => post(url, pin, 'getAll');
export const fetchRange = (url, pin, startDate, endDate) => post(url, pin, 'getRange', { startDate, endDate });
export const sendBatch = (url, pin, ops) => post(url, pin, 'syncBatch', { ops });

// ---------------- sync engine ----------------
const LABELS = { synced: 'Synced', syncing: 'Syncing...', offline: 'Offline', error: 'Sync Error (tap to retry)' };
let status = { state: 'synced', label: LABELS.synced, message: '', lastSync: 0 };
const statusListeners = new Set();
let running = null;
let wantPull = false;
let dirty = false;
let debounceTimer = null;
let started = false;

function setStatus(stateName, message = '') {
  status = {
    state: stateName, label: LABELS[stateName], message,
    lastSync: stateName === 'synced' ? Date.now() : status.lastSync
  };
  for (const fn of Array.from(statusListeners)) {
    try { fn(status); } catch (e) { console.error(e); }
  }
}

export function getStatus() { return Object.assign({}, status, { pending: store.outboxSize() }); }
export function onStatus(fn) {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}

/** Debounced flush (1.5s after the last change). */
export function scheduleFlush() {
  if (!store.getSettings()) return;
  if (running) { dirty = true; return; }
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => { debounceTimer = null; syncNow(); }, 1500);
}

async function runOnce() {
  const settings = store.getSettings();
  if (!settings) return;
  if (navigator.onLine === false) { setStatus('offline'); return; }
  setStatus('syncing');
  try {
    let guard = 0;
    while (store.outboxSize() > 0 && guard++ < 25) {
      const batch = store.getOutbox().slice(0, BATCH_SIZE);
      const res = await sendBatch(settings.url, settings.pin, batch);
      const applied = Array.isArray(res.applied) ? res.applied : [];
      const failed = Array.isArray(res.failed) ? res.failed : [];
      // Remove ONLY acknowledged ops. Permanently invalid ops are quarantined so they cannot block the queue.
      store.removeOps(applied);
      store.quarantineOps(failed.filter((f) => f && typeof f.error === 'string' && f.error.startsWith('invalid')).map((f) => f.opId));
      const progressed = applied.length > 0 || failed.some((f) => f && String(f.error).startsWith('invalid'));
      if (!progressed) throw new ApiError('server_error');
    }
    const meta = store.getMeta();
    if (wantPull || !meta.lastPull || Date.now() - meta.lastPull > PULL_EVERY_MS) {
      wantPull = false;
      const data = await fetchAll(settings.url, settings.pin);
      store.mergeServer(data);
    }
    setStatus('synced');
  } catch (e) {
    const offline = e && (e.code === 'offline' || (e.code === 'network' && navigator.onLine === false));
    setStatus(offline ? 'offline' : 'error', errorMessage(e));
  }
}

/** Single-flight sync. {pull:true} forces a server pull after flushing. */
export function syncNow(opts = {}) {
  if (opts.pull) wantPull = true;
  if (running) { dirty = true; return running; }
  running = runOnce().finally(() => {
    running = null;
    if (dirty) { dirty = false; scheduleFlush(); }
  });
  return running;
}

/** Wires all flush triggers: open, online, debounce on change, every 60s, visibilitychange. */
export function initSync() {
  if (started) return;
  started = true;
  store.subscribe((kind) => { if (kind === 'write') scheduleFlush(); });
  window.addEventListener('online', () => syncNow({ pull: true }));
  window.addEventListener('offline', () => setStatus('offline'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncNow({ pull: true });
  });
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 60000);
  if (navigator.onLine === false) setStatus('offline');
  syncNow({ pull: true });
}

/**
 * Loads older history via getRange (90 days per call), merges + caches it.
 * If untilDate is given, keeps loading (max 6 chunks) until that date is covered.
 * Returns {added, done}.
 */
export async function loadOlderHistory(untilDate) {
  const settings = store.getSettings();
  if (!settings) throw new ApiError('bad_url');
  let from = store.getMeta().historyFrom || addDays(getLogicalDate(), -29);
  let added = 0;
  let done = false;
  let loops = 0;
  do {
    const end = addDays(from, -1);
    const start = addDays(end, -89);
    const res = await fetchRange(settings.url, settings.pin, start, end);
    const total = (res.tasks || []).length + (res.audits || []).length + (res.dayLogs || []).length;
    added += store.mergeServer(res, { range: true });
    from = start;
    store.setMeta({ historyFrom: from });
    if (total === 0) { done = true; store.setMeta({ historyDone: true }); break; }
    loops++;
  } while (untilDate && from > untilDate && loops < 6);
  return { added, done };
}
