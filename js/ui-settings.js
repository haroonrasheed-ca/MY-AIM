/**
 * First-run setup screen and the Settings tab (URL/PIN, sync, backup, notifications).
 * Exports: renderSetup, createSettingsView.
 */
import * as store from './store.js';
import { errorMessage, isValidUrl, ping, resetAuthBlock, sync } from './api.js';
import { getLogicalDate } from './time.js';
import { el, toast } from './dom.js';

export function renderSetup(container, { onDone, onCancel }) {
  const existing = store.getCredentials();
  const url = el('input', { id: 'url', type: 'url', placeholder: 'https://script.google.com/macros/s/…/exec', autocomplete: 'off', required: true });
  const pin = el('input', { id: 'pin', type: 'password', inputmode: 'numeric', maxlength: 6, autocomplete: 'off', required: true });
  if (existing) url.value = existing.url;
  const error = el('p', { class: 'error', role: 'alert' });
  const button = el('button', { type: 'submit', class: 'btn btn-primary btn-big', text: 'Connect Karo' });

  const form = el('form', {
    class: 'card', novalidate: true,
    onsubmit: async (event) => {
      event.preventDefault();
      const u = url.value.trim();
      const p = pin.value.trim();
      error.textContent = '';
      if (!isValidUrl(u)) { error.textContent = errorMessage('bad_url'); return; }
      if (!/^\d{6}$/.test(p)) { error.textContent = 'PIN 6 digits ka hona chahiye.'; return; }
      button.disabled = true;
      button.textContent = 'Check ho raha hai…';
      try {
        await ping(u, p);
        // A different backend means the cached history window no longer applies.
        if (existing && existing.url !== u) store.setMeta({ loadedFrom: '', lastPull: 0, ntfyTopic: '' });
        store.setCredentials(u, p);
        resetAuthBlock();
        onDone();
      } catch (e) {
        error.textContent = errorMessage(e.message);
      } finally {
        button.disabled = false;
        button.textContent = 'Connect Karo';
      }
    }
  },
  el('p', { class: 'brand', text: 'NORTHSTAR // AIM OS' }),
  el('h1', { text: existing ? 'URL / PIN badlo' : 'Pehli dafa setup' }),
  el('div', { class: 'field' }, el('label', { for: 'url', text: 'Web App URL' }), url),
  el('div', { class: 'field' }, el('label', { for: 'pin', text: '6-digit PIN' }), pin),
  error,
  button,
  existing && el('button', { type: 'button', class: 'btn btn-ghost', text: 'Cancel', onclick: onCancel }));

  container.replaceChildren(form);
}

export function createSettingsView(container, { onChangeCredentials }) {
  const topic = el('code', { class: 'topic' });
  const pending = el('p', { class: 'muted small' });
  const file = el('input', {
    type: 'file', accept: '.json,application/json', hidden: true,
    onchange: async () => {
      const chosen = file.files[0];
      if (!chosen) return;
      try {
        const count = store.importBackup(await chosen.text());
        toast(count ? `${count} records import hue.` : 'Backup mein kuch naya nahi tha.');
      } catch (e) {
        toast(errorMessage(e.message === 'bad_backup' ? 'bad_backup' : 'server_error'));
      }
      file.value = '';
    }
  });

  function download() {
    const blob = new Blob([store.exportBackup()], { type: 'application/json' });
    const link = el('a', { href: URL.createObjectURL(blob), download: `northstar-backup-${getLogicalDate()}.json` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    toast('Backup download ho gaya.');
  }

  async function copyTopic() {
    try {
      await navigator.clipboard.writeText(store.getMeta().ntfyTopic || '');
      toast('Topic copy ho gaya.');
    } catch {
      toast('Copy nahi hua. Topic ko dabaa kar khud copy karo.');
    }
  }

  container.replaceChildren(
    el('section', { class: 'card' },
      el('h1', { text: 'Settings' }),
      el('button', { type: 'button', class: 'btn', text: 'Change URL/PIN', onclick: onChangeCredentials }),
      el('button', { type: 'button', class: 'btn', text: 'Abhi Sync Karo', onclick: () => { resetAuthBlock(); sync({ pull: true }); } }),
      pending),
    el('section', { class: 'card' },
      el('h2', { text: 'Backup' }),
      el('button', { type: 'button', class: 'btn', text: 'Export backup (JSON)', onclick: download }),
      el('button', { type: 'button', class: 'btn', text: 'Import backup (JSON)', onclick: () => file.click() }),
      file,
      el('p', { class: 'muted small', text: 'Export mein sirf phone par cached data hota hai. Mukammal history Google Sheet mein rehti hai.' })),
    el('section', { class: 'card' },
      el('h2', { text: 'Notifications (ntfy)' }),
      el('p', { class: 'small', text: 'ntfy app mein is topic ko subscribe karo. Kisi ko mat batana.' }),
      topic,
      el('button', { type: 'button', class: 'btn', text: 'Topic copy karo', onclick: copyTopic }))
  );

  function update() {
    topic.textContent = store.getMeta().ntfyTopic || 'Pehli sync ke baad yahan aayega.';
    const n = store.getOutbox().length;
    pending.textContent = n ? `${n} tabdeeliyan sync hone ka intezar kar rahi hain.` : 'Sab tabdeeliyan server par hain.';
  }

  return { update };
}
