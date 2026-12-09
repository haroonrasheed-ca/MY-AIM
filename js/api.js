/**
 * Network layer: talks to the Apps Script Web App and drives background sync.
 * Exports: errorMessage, isValidUrl, ping, sync, loadRange, initSync, onStatus, resetAuthBlock.
 */
import * as store from './store.js';
import { setClockOffset } from './time.js';

const TIMEOUT_MS = 15000;
const BATCH = 100;
const PULL_EVERY_MS = 5 * 60000;

const MESSAGES = {
  bad_pin: 'PIN ghalat hai. Settings mein theek PIN likho.',
  locked: 'Bohat zyada ghalat koshishein. 15 minute baad try karo.',
  offline: 'Internet nahi hai. Data phone mein mehfooz hai.',
  network: 'Server tak nahi pohanch sake. Internet aur URL check karo.',
  timeout: 'Server ne der kar di. Dobara try karo.',
  bad_url: 'URL theek nahi. Apps Script ka /exec wala Web App URL do.',
  busy: 'Server masroof hai. Thori der mein khud dobara try hoga.',
  not_configured: 'Backend set nahi. Apps Script mein setupSheet() chalao.',
  rejected: 'Kuch entries server ne qabool nahi ki. Woh phone mein mehfooz hain.',
  bad_backup: 'Yeh NORTHSTAR ki sahi backup file nahi hai.',
  server_error: 'Server mein masla aaya. Dobara try karo.'
};

export function errorMessage(code) {
  return MESSAGES[code] || MESSAGES.server_error;
}

export function isValidUrl(url) {
  return /^https:\/\/script\.google\.com\/[\w./-]*\/exec$/.test(url);
}

class ApiError extends Error {}

async function request(action, data, creds) {
  if (navigator.onLine === false) throw new ApiError('offline');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const started = Date.now();
  let response;
  let text;
  try {
    response = await fetch(creds.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, pin: creds.pin, data }),
      redirect: 'follow',
      signal: controller.signal
    });
    text = await response.text();
  } catch (error) {
    throw new ApiError(error.name === 'AbortError' ? 'timeout' : 'network');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) throw new ApiError('bad_url');
  let json;
  try { json = JSON.parse(text); } catch { throw new ApiError('bad_url'); }
  if (!json || typeof json.ok !== 'boolean') throw new ApiError('bad_url');
  if (!json.ok) throw new ApiError(json.error || 'server_error');

  if (json.serverTime) {
    const offset = Date.parse(json.serverTime) - (started + Date.now()) / 2;
    // Small differences are just network delay.
    const applied = Math.abs(offset) > 60000 ? offset : 0;
    setClockOffset(applied);
    store.setMeta({ clockOffset: applied });
  }
  return json;
}

// ---------------------------------------------------------------- Status

let status = { state: 'synced', message: '' };
const statusListeners = new Set();

function setStatus(state, code = '') {
  status = { state, message: code ? errorMessage(code) : '' };
  for (const fn of statusListeners) fn(status);
}

export function onStatus(fn) {
  statusListeners.add(fn);
  fn(status);
}

// ---------------------------------------------------------------- Sync

/** Stops automatic retries after a PIN failure, so the app never locks itself out. */
function authBlock() {
  const block = store.getMeta().authBlock;
  if (!block) return '';
  if (block.until && Date.now() > block.until) return '';
  return block.code;
}

export function resetAuthBlock() {
  store.setMeta({ authBlock: null });
}

export async function ping(url, pin) {
  await request('ping', {}, { url, pin });
}

let running = null;
let again = false;
let againPull = false;

async function flushOutbox(creds) {
  let rejected = false;
  // Rejected ops stay queued; each pass tries every op at most once.
  let remaining = store.getOutbox().length;
  while (remaining > 0 && store.getOutbox().length) {
    const batch = store.getOutbox().slice(0, Math.min(BATCH, remaining));
    remaining -= batch.length;
    const ops = batch.map(({ opId, type, Updated_At, payload }) => ({ opId, type, Updated_At, payload }));
    const result = await request('syncBatch', { ops }, creds);
    store.ackOps(result.applied, result.failed);
    if (result.failed && result.failed.length) rejected = true;
  }
  return rejected;
}

async function runSync(pull) {
  const creds = store.getCredentials();
  if (!creds) return;
  const blocked = authBlock();
  if (blocked) {
    setStatus('error', blocked);
    return;
  }
  const stale = Date.now() - (store.getMeta().lastPull || 0) > PULL_EVERY_MS;
  const shouldPull = pull || stale;
  if (!shouldPull && !store.getOutbox().length) return;

  setStatus('syncing');
  try {
    const rejected = await flushOutbox(creds);
    if (shouldPull) {
      const all = await request('getAll', {}, creds);
      store.mergeRemote(all);
      const loadedFrom = store.getMeta().loadedFrom;
      store.setMeta({
        ntfyTopic: all.ntfy_topic,
        lastPull: Date.now(),
        loadedFrom: loadedFrom && loadedFrom < all.since ? loadedFrom : all.since
      });
    }
    if (rejected) setStatus('error', 'rejected');
    else setStatus('synced');
  } catch (error) {
    const code = error instanceof ApiError ? error.message : 'server_error';
    if (code === 'bad_pin') store.setMeta({ authBlock: { code } });
    if (code === 'locked') store.setMeta({ authBlock: { code, until: Date.now() + 15 * 60000 } });
    setStatus(code === 'offline' || (code === 'network' && !navigator.onLine) ? 'offline' : 'error', code);
  }
}

/** Single-flight: calls made during a sync are folded into one follow-up run. */
export function sync({ pull = false } = {}) {
  if (running) {
    again = true;
    againPull = againPull || pull;
    return running;
  }
  running = runSync(pull).finally(() => {
    running = null;
    if (again) {
      const nextPull = againPull;
      again = false;
      againPull = false;
      sync({ pull: nextPull });
    }
  });
  return running;
}

/** Fetches older history on demand and caches it. */
export async function loadRange(startDate, endDate) {
  const creds = store.getCredentials();
  if (!creds) throw new ApiError('not_configured');
  const blocked = authBlock();
  if (blocked) throw new ApiError(blocked);
  const result = await request('getRange', { startDate, endDate }, creds);
  store.mergeRemote(result);
  const loadedFrom = store.getMeta().loadedFrom;
  if (!loadedFrom || startDate < loadedFrom) store.setMeta({ loadedFrom: startDate });
  return result;
}

export function initSync() {
  setClockOffset(store.getMeta().clockOffset || 0);
  let debounce = 0;
  store.onLocalChange(() => {
    clearTimeout(debounce);
    debounce = setTimeout(() => sync(), 1500);
  });
  window.addEventListener('online', () => sync({ pull: true }));
  window.addEventListener('offline', () => setStatus('offline', 'offline'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') sync({ pull: true });
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') sync();
  }, 60000);
  if (navigator.onLine === false) setStatus('offline', 'offline');
  sync({ pull: true });
}
