/**
 * main.js — app bootstrap and view orchestration.
 * Cold start / return after 30+ min => Confrontation Hero. Renders instantly from cache, then syncs silently.
 * Also: 3 AM rollover auto-refresh, 8:30 PM CTA switch, status pill, storage warning, SW update toast.
 * Exports: none (entry module)
 */
import * as store from './store.js';
import * as api from './api.js';
import { toast } from './dom.js';
import { getLogicalDate, isEveningMode } from './time.js';
import { renderHero, renderMiniBar } from './ui-hero.js';
import { renderPlan } from './ui-plan.js';
import { renderAudit } from './ui-audit.js';
import { renderProgress } from './ui-progress.js';
import { renderSettings, renderSetup } from './ui-settings.js';

const $ = (id) => document.getElementById(id);
const AWAY_LIMIT_MS = 30 * 60 * 1000;

const el = {
  topbar: $('topbar'), pill: $('status-pill'), warn: $('storage-warning'), minibar: $('minibar'),
  setup: $('view-setup'), hero: $('view-hero'), work: $('view-workspace'), panel: $('panel'), tabbar: $('tabbar')
};

const TABS = {
  plan: renderPlan, audit: renderAudit, progress: renderProgress, settings: renderSettings
};

let view = 'hero';        // 'setup' | 'hero' | 'workspace'
let activeTab = 'plan';
let hiddenAt = 0;
let lastDate = getLogicalDate();
let lastEvening = isEveningMode();
let rafPending = false;
let updateRequested = false;

const ctx = {
  enter(tab) { activeTab = tab; showView('workspace'); },
  openHero() { showView('hero'); },
  refresh() { renderCurrent(); }
};

function showView(name) {
  view = name;
  el.setup.hidden = name !== 'setup';
  el.hero.hidden = name !== 'hero';
  el.work.hidden = name !== 'workspace';
  el.tabbar.hidden = name !== 'workspace';
  el.minibar.hidden = name !== 'workspace';
  el.topbar.hidden = name === 'setup';
  renderCurrent();
  window.scrollTo(0, 0);
}

function updateTabbar() {
  for (const b of el.tabbar.querySelectorAll('[data-tab]')) {
    const on = b.dataset.tab === activeTab;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
}

function renderCurrent() {
  if (view === 'setup') {
    renderSetup(el.setup, { onDone: onSetupDone });
  } else if (view === 'hero') {
    renderHero(el.hero, ctx);
  } else {
    renderMiniBar(el.minibar, ctx);
    updateTabbar();
    TABS[activeTab](el.panel, ctx);
  }
}

function onSetupDone() {
  showView('hero');
  api.initSync();
  api.syncNow({ pull: true });
}

function userIsTyping() {
  const a = document.activeElement;
  return !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT') && el.work.contains(a));
}

/** Coalesced re-render when data changes. Remote merges never steal focus from a field being edited. */
function scheduleRefresh(kind) {
  if (view === 'setup') return;
  if (kind === 'merge' && userIsTyping()) return;
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    renderCurrent();
  });
}

function updatePill(s) {
  el.pill.textContent = s.label;
  el.pill.dataset.state = s.state;
  const pending = store.outboxSize();
  el.pill.setAttribute('aria-label', `Sync status: ${s.label}` + (pending ? `, ${pending} changes pending` : ''));
  el.pill.title = s.message || '';
  if (view === 'workspace' && activeTab === 'settings' && !userIsTyping()) scheduleRefresh('status');
}

function updateStorageWarning() {
  const bad = store.isMemoryMode();
  el.warn.hidden = !bad;
  if (bad) {
    el.warn.textContent = 'Phone ki storage full ya band hai. Data sirf is session mein rahega. Settings se Backup export kar lo.';
  }
}

/** Date rollover (3 AM PKT) and 8:30 PM CTA switch while the app stays open. */
function tick() {
  const d = getLogicalDate();
  const ev = isEveningMode();
  if (d !== lastDate) {
    lastDate = d;
    lastEvening = ev;
    if (view !== 'setup') {
      renderCurrent();
      toast('Naya din shuru. Plan refresh ho gaya.', { id: 'rollover' });
    }
  } else if (ev !== lastEvening) {
    lastEvening = ev;
    if (view === 'hero') renderCurrent();
  }
}

// ---------- service worker ----------
function promptUpdate(worker) {
  toast('Update available, tap to refresh', {
    id: 'sw-update', duration: 0, actionLabel: 'Refresh',
    onAction: () => { updateRequested = true; worker.postMessage({ type: 'SKIP_WAITING' }); }
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!updateRequested || reloading) return;
    reloading = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) promptUpdate(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) promptUpdate(nw);
      });
    });
    setInterval(() => { reg.update().catch(() => {}); }, 60 * 60 * 1000);
  }).catch(() => { /* offline install is optional */ });
}

// ---------- boot ----------
function boot() {
  store.loadState();

  for (const b of el.tabbar.querySelectorAll('[data-tab]')) {
    b.addEventListener('click', () => { activeTab = b.dataset.tab; renderCurrent(); window.scrollTo(0, 0); });
  }
  el.pill.addEventListener('click', () => api.syncNow({ pull: true }));
  api.onStatus(updatePill);
  store.subscribe((kind) => {
    if (kind === 'storage') updateStorageWarning();
    else if (kind !== 'init') scheduleRefresh(kind);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
    } else if (hiddenAt && Date.now() - hiddenAt >= AWAY_LIMIT_MS && view !== 'setup') {
      hiddenAt = 0;
      showView('hero');
    } else {
      tick();
    }
  });
  setInterval(tick, 20000);

  updateStorageWarning();
  updatePill(api.getStatus());

  if (!store.getSettings()) {
    showView('setup');
  } else {
    showView('hero');      // instant, from cache
    api.initSync();        // then sync silently
  }
  registerServiceWorker();
}

boot();
