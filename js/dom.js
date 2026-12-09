/**
 * Tiny DOM helpers shared by the UI modules. User text only ever goes through textContent.
 * Exports: el, svg, toast, throttled.
 */
function apply(node, props, children) {
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child !== null && child !== undefined && child !== false) node.append(child);
  }
  return node;
}

export function el(tag, props = {}, ...children) {
  return apply(document.createElement(tag), props, children);
}

export function svg(tag, props = {}, ...children) {
  return apply(document.createElementNS('http://www.w3.org/2000/svg', tag), props, children);
}

/** Shows a short message, optionally with one action button. duration 0 = stays. */
export function toast(message, { actionLabel, onAction, duration = 4000 } = {}) {
  const host = document.getElementById('toasts');
  const node = el('div', { class: 'toast' }, el('span', { text: message }));
  if (actionLabel) {
    node.append(el('button', {
      type: 'button', class: 'btn btn-small', text: actionLabel,
      onclick: () => { node.remove(); onAction(); }
    }));
  }
  host.append(node);
  while (host.children.length > 3) host.firstElementChild.remove();
  if (duration) setTimeout(() => node.remove(), duration);
}

/** Ignores repeat taps that arrive within `ms`. */
export function throttled(fn, ms = 400) {
  let last = 0;
  return (...args) => {
    const t = Date.now();
    if (t - last < ms) return;
    last = t;
    fn(...args);
  };
}
