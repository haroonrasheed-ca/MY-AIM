/**
 * App entry point: boot, screen and tab routing, status pill, day rollover and updates.
 * Exports: nothing.
 */
import * as store from './store.js';
import { initSync, onStatus, resetAuthBlock, sync } from './api.js';
import { getLogicalDate, isEveningTime } from './time.js';
import { toast } from './dom.js';
import { aimSteps, renderHero } from './ui-hero.js';
import { createPlanView } from './ui-plan.js';
import { createAuditView } from './ui-audit.js';
import { createProgressView } from './ui-progress.js';
import { createSettingsView, renderSetup } from './ui-settings.js';

const AWAY_LIMIT_MS = 30 * 60000;
const $ = (id) => document.getElementById(id);
const screens = ['setup', 'hero', 'workspace'];

let screen = '';
let tab = 'plan';
let views = {};
let day = '';
let evening = false;
let hiddenAt = 0;
let syncStarted = false;

function show(name) {
  screen = name;
  for (const s of screens) $(s).hidden = s !== name;
  window.scrollTo(0, 0);
}

function showHero() {
  renderHero($('hero'), { onEnter: openTab });
  show('hero');
}

function openTab(name) {
  tab = name;
  for (const key of Object.keys(views)) {
    $(`view-${key}`).hidden = key !== name;
  }
  for (const button of document.querySelectorAll('.tabbar button')) {
    if (button.dataset.tab === name) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  show('workspace');
  refresh();
}

/** Re-renders only what is on screen. */
function refresh() {
  $('minibar').textContent = aimSteps().join(' ➔ ');
  if (screen === 'hero') renderHero($('hero'), { onEnter: openTab });
  if (screen === 'workspace') views[tab].update();
}

function buildViews() {
  views = {
    plan: createPlanView($('view-plan')),
    audit: createAuditView($('view-audit')),
    progress: createProgressView($('view-progress')),
    settings: createSettingsView($('view-settings'), { onChangeCredentials: showSetup })
  };
}

function startSync() {
  if (syncStarted) {
    sync({ pull: true });
    return;
  }
  syncStarted = true;
  initSync();
}

function showSetup() {
  renderSetup($('setup'), {
    onDone: () => {
      showHero();
      startSync();
    },
    onCancel: () => openTab('settings')
  });
  show('setup');
}

/** Handles the 3 AM rollover and the 8:30 PM CTA switch while the app stays open. */
function tick() {
  const today = getLogicalDate();
  const nowEvening = isEveningTime();
  if (today !== day) {
    day = today;
    evening = nowEvening;
    if (screen === 'setup') return;
    // Close any open editor and drop yesterday's form drafts.
    for (const dialog of document.querySelectorAll('dialog')) dialog.close();
    buildViews();
    refresh();
    toast('Naya din shuru ho gaya.');
    sync({ pull: true });
  } else if (nowEvening !== evening) {
    evening = nowEvening;
    if (screen === 'hero') refresh();
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  let refreshing = false;
  let accepted = false;
  const offer = (worker) => toast('Update available, tap to refresh', {
    actionLabel: 'Refresh', duration: 0,
    onAction: () => {
      accepted = true;
      worker.postMessage('SKIP_WAITING');
    }
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!accepted || refreshing) return;
    refreshing = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js').then((registration) => {
    if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
      });
    });
  }).catch(() => toast('Offline mode set nahi ho saka. Page dobara kholo.'));
}

function boot() {
  store.load();
  day = getLogicalDate();
  evening = isEveningTime();
  buildViews();

  for (const button of document.querySelectorAll('.tabbar button')) {
    button.addEventListener('click', () => openTab(button.dataset.tab));
  }
  $('minibar').addEventListener('click', showHero);

  const pill = $('status');
  let lastMessage = '';
  onStatus(({ state, message }) => {
    pill.dataset.state = state;
    pill.textContent = { synced: 'Synced', syncing: 'Syncing...', offline: 'Offline', error: 'Sync Error (tap to retry)' }[state];
    lastMessage = message;
    if (screen === 'workspace' && tab === 'settings') views.settings.update();
  });
  pill.addEventListener('click', () => {
    if (lastMessage) toast(lastMessage);
    resetAuthBlock();
    sync({ pull: true });
  });

  store.subscribe(refresh);
  store.onStorageWarning(() => toast('Phone storage band ya full hai. App chalegi, lekin band karne par naya data kho sakta hai.', { duration: 0, actionLabel: 'Theek hai', onAction: () => {} }));

  if (store.getCredentials()) {
    showHero();
    startSync();
  } else {
    showSetup();
  }

  setInterval(tick, 15000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    tick();
    if (screen !== 'setup' && hiddenAt && Date.now() - hiddenAt >= AWAY_LIMIT_MS) showHero();
    hiddenAt = 0;
  });

  registerServiceWorker();
}

boot();
