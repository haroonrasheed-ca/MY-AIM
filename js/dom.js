/**
 * dom.js — tiny DOM helpers. User text is ONLY ever inserted via textContent / text nodes (never innerHTML).
 * Exports: h, svg, toast, openModal, downloadText, debounce
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

function appendChildren(parent, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) appendChildren(parent, c);
    else if (c instanceof Node) parent.appendChild(c);
    else parent.appendChild(document.createTextNode(String(c)));
  }
}

/**
 * h('div', {class:'x', onclick:fn, text:'hi'}, child, child)
 * Special props: class, text, dataset, value, on<event>. `style` is intentionally unsupported (strict CSP).
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  let pendingValue;
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'style') continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k === 'value') pendingValue = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, String(v));
    }
  }
  appendChildren(el, children);
  if (pendingValue !== undefined) el.value = pendingValue;
  return el;
}

/** SVG element factory (attributes only, no inline style). `text` sets textContent. */
export function svg(tag, props, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false || k === 'style') continue;
      if (k === 'text') el.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else el.setAttribute(k, String(v));
    }
  }
  appendChildren(el, children);
  return el;
}

/**
 * Toast notification. opts: {actionLabel, onAction, duration (ms, 0 = sticky), id (replaces same-id toast)}
 * Returns {close}.
 */
export function toast(message, opts = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return { close() {} };
  const { actionLabel, onAction, duration = 4500, id } = opts;
  if (id) {
    for (const child of Array.from(root.children)) {
      if (child.dataset.toastId === id) child.remove();
    }
  }
  let timer = null;
  const el = h('div', { class: 'toast', role: 'status', dataset: id ? { toastId: id } : undefined });
  function close() {
    if (timer) clearTimeout(timer);
    el.remove();
  }
  el.appendChild(h('span', { class: 'toast-msg', text: message }));
  if (actionLabel) {
    el.appendChild(h('button', {
      type: 'button', class: 'toast-action', text: actionLabel,
      onclick: () => { try { if (onAction) onAction(); } finally { close(); } }
    }));
  }
  root.appendChild(el);
  while (root.children.length > 3) root.firstElementChild.remove();
  if (duration > 0) timer = setTimeout(close, duration);
  return { close };
}

/**
 * Accessible modal dialog. build(close) must return a Node. Returns close().
 */
export function openModal({ title, build, onClose }) {
  const root = document.getElementById('modal-root');
  const previous = document.activeElement;
  let closed = false;

  const backdrop = h('div', { class: 'modal-backdrop' });
  const dialog = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'Tab') {
      const items = Array.from(dialog.querySelectorAll('button, input, textarea, select, a[href]')).filter((n) => !n.disabled);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    backdrop.remove();
    if (previous && typeof previous.focus === 'function') previous.focus();
    if (onClose) onClose();
  }

  const closeBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Band karo', text: '✕', onclick: close });
  dialog.appendChild(h('div', { class: 'modal-head' }, h('h2', { class: 'modal-title', text: title }), closeBtn));
  dialog.appendChild(h('div', { class: 'modal-body' }, build(close)));
  backdrop.appendChild(dialog);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  root.appendChild(backdrop);
  document.addEventListener('keydown', onKey, true);

  const firstField = dialog.querySelector('input, textarea, select');
  (firstField || closeBtn).focus();
  return close;
}

/** Triggers a client-side file download (no network). */
export function downloadText(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function debounce(fn, ms) {
  let t = null;
  return (...args) => {
    if (t) clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}
