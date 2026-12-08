/**
 * ui-settings.js — first-run Setup screen and the Settings tab (sync, ntfy, URL/PIN, backup).
 * Exports: renderSetup(root, opts), renderSettings(root, ctx)
 * renderSetup opts: {embedded, onDone()}
 */
import { h, toast, openModal, downloadText } from './dom.js';
import * as store from './store.js';
import * as api from './api.js';
import { formatPktClock, getLogicalDate } from './time.js';

/** Setup form (also reused inside a modal for "Change URL/PIN"). */
export function renderSetup(root, opts = {}) {
  const current = store.getSettings();
  const url = h('input', {
    class: 'input', type: 'url', id: 'setup-url', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    placeholder: 'https://script.google.com/macros/s/…/exec', value: current ? current.url : ''
  });
  const pin = h('input', {
    class: 'input', type: 'password', id: 'setup-pin', inputmode: 'numeric', pattern: '[0-9]{6}', maxlength: '6',
    autocomplete: 'off', placeholder: '6-digit PIN', value: current ? current.pin : ''
  });
  const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-block', text: 'Connect Karo' });

  const showError = (msg) => { err.textContent = msg; err.hidden = false; };

  const form = h('form', {
    class: 'form',
    onsubmit: async (e) => {
      e.preventDefault();
      err.hidden = true;
      const u = url.value.trim();
      const p = pin.value.trim();
      if (!api.isValidAppUrl(u)) { showError('URL sahi nahi lagta. Apps Script Web App ka "/exec" wala URL daalo.'); url.focus(); return; }
      if (!/^\d{6}$/.test(p)) { showError('PIN exactly 6 digits ka hona chahiye.'); pin.focus(); return; }
      submit.disabled = true;
      submit.textContent = 'Check ho raha hai…';
      try {
        await api.ping(u, p);
        store.saveSettings(u, p);
        toast('Connect ho gaya!');
        if (opts.onDone) opts.onDone();
      } catch (ex) {
        showError(api.errorMessage(ex));
      } finally {
        submit.disabled = false;
        submit.textContent = 'Connect Karo';
      }
    }
  },
    h('label', { class: 'field', for: 'setup-url' }, h('span', { class: 'field-label', text: 'Web App URL' }), url),
    h('label', { class: 'field', for: 'setup-pin' }, h('span', { class: 'field-label', text: 'PIN (6 digits)' }), pin),
    err,
    submit
  );

  if (opts.embedded) {
    root.replaceChildren(form);
    return;
  }
  root.replaceChildren(
    h('div', { class: 'setup' },
      h('div', { class: 'setup-logo', 'aria-hidden': 'true', text: '★' }),
      h('h1', { class: 'setup-title', text: 'NORTHSTAR // AIM OS' }),
      h('p', { class: 'muted center', text: 'Pehli dafa setup: apna Apps Script Web App URL aur 6-digit PIN daalo. Ye sirf is phone mein save hota hai.' }),
      h('div', { class: 'card' }, form)
    )
  );
}

function card(title, ...children) {
  return h('section', { class: 'card' }, h('p', { class: 'eyebrow', text: title }), ...children);
}

function maskUrl(u) {
  try {
    const x = new URL(u);
    return x.hostname + x.pathname.replace(/(\/s\/)(.{6}).*(.{6})(\/exec)/, '$1$2…$3$4');
  } catch (e) {
    return u;
  }
}

export function renderSettings(root, ctx) {
  const settings = store.getSettings();
  const meta = store.getMeta();
  const st = api.getStatus();

  // --- sync ---
  const syncLine = h('p', { class: 'big', text: st.label });
  const syncCard = card('Sync',
    syncLine,
    st.message ? h('p', { class: 'form-error', text: st.message }) : null,
    h('p', { class: 'muted small', text:
      `Pending changes: ${st.pending}` + (st.lastSync ? ` · Aakhri sync: ${formatPktClock(st.lastSync)} PKT` : '') }),
    h('button', { type: 'button', class: 'btn btn-primary btn-block', text: 'Abhi Sync Karo', onclick: () => api.syncNow({ pull: true }) })
  );

  // --- ntfy ---
  const topic = meta.ntfyTopic;
  const ntfyCard = card('Notifications (ntfy)',
    topic
      ? h('div', null,
        h('p', { class: 'muted small', text: 'ntfy app kholo → "+" → ye topic naam daalo → Subscribe:' }),
        h('code', { class: 'code', text: topic }),
        h('button', {
          type: 'button', class: 'btn btn-small btn-ghost', text: 'Topic copy karo',
          onclick: async () => {
            try { await navigator.clipboard.writeText(topic); toast('Topic copy ho gaya.'); } catch (e) { toast('Copy nahi ho saka. Topic khud likh lo.'); }
          }
        }))
      : h('p', { class: 'muted', text: 'Topic sync ke baad yahan dikhega (internet chahiye). Subah 6:30 aur raat 9:30 par push aayega.' })
  );

  // --- connection ---
  const connCard = card('Connection',
    h('p', { class: 'muted small code-wrap', text: settings ? maskUrl(settings.url) : 'Set nahi' }),
    h('button', {
      type: 'button', class: 'btn btn-ghost btn-block', text: 'URL / PIN Badlo',
      onclick: () => openModal({
        title: 'URL / PIN Badlo',
        build: (close) => {
          const box = h('div');
          renderSetup(box, { embedded: true, onDone: () => { close(); api.syncNow({ pull: true }); ctx.refresh(); } });
          return box;
        }
      })
    })
  );

  // --- backup ---
  const fileInput = h('input', {
    type: 'file', accept: 'application/json,.json', class: 'visually-hidden', id: 'import-file', 'aria-label': 'Backup JSON file chuno',
    onchange: async (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) { toast('File bohat bari hai (8MB se zyada).'); return; }
      try {
        const obj = JSON.parse(await file.text());
        const res = store.importBackup(obj);
        toast(`Import mukammal: ${res.applied} records merge hue, ${res.skipped} skip.`);
        api.scheduleFlush();
      } catch (ex) {
        toast('Backup file sahi nahi hai.');
      }
    }
  });
  const backupCard = card('Backup',
    h('button', {
      type: 'button', class: 'btn btn-ghost btn-block', text: 'Export Backup (JSON)',
      onclick: () => {
        downloadText(`northstar-backup-${getLogicalDate()}.json`, store.exportBackup());
        toast('Backup download ho gaya.');
      }
    }),
    h('label', { class: 'btn btn-ghost btn-block', for: 'import-file', tabindex: '-1', text: 'Import Backup (JSON)' }),
    fileInput,
    h('p', { class: 'hint', text: 'Import last-write-wins se merge hota hai; purana data delete nahi hota.' })
  );

  const appCard = card('App',
    h('button', { type: 'button', class: 'btn btn-ghost btn-block', text: 'Aim Screen Kholo', onclick: () => ctx.openHero() }),
    h('p', { class: 'muted small center', text: 'NORTHSTAR // AIM OS · offline-first' })
  );

  root.replaceChildren(h('div', { class: 'panel-stack' }, syncCard, ntfyCard, connCard, backupCard, appCard));
}
