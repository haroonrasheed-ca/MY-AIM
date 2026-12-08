/**
 * ui-hero.js — North Star Confrontation screen, sticky mini-bar, and the Aim/Push/Pull/Exam editor.
 * Exports: renderHero(root, ctx), renderMiniBar(root, ctx), openAimEditor(ctx, focusField)
 * ctx: {enter(tab), openHero(), refresh()}
 */
import { h, openModal, toast } from './dom.js';
import * as store from './store.js';
import { getLogicalDate, isEveningMode, daysUntil, formatDayLabel } from './time.js';

export function renderHero(root, ctx) {
  const today = getLogicalDate();
  const evening = isEveningMode();
  const chain = store.getAimChain();
  const streaks = store.computeStreaks(today);
  const exam = store.getExamDate();
  const first = store.getNextFirstTask(today);

  const chainList = h('ol', { class: 'chain', 'aria-label': 'Aim chain' },
    chain.map((text, i) => h('li', { class: 'chain-node' },
      h('span', { class: 'chain-idx', text: String(i + 1) }),
      h('span', { class: 'chain-text', text })
    ))
  );

  let examChip;
  if (!exam) {
    examChip = h('button', { type: 'button', class: 'chip chip-link', text: 'Exam date set karo', onclick: () => openAimEditor(ctx, 'exam') });
  } else {
    const d = daysUntil(exam, today);
    const label = d > 0 ? `Exam mein ${d} din baqi` : d === 0 ? 'Exam aaj hai — best of luck!' : 'Exam date guzar chuki — nayi date set karo';
    examChip = h('button', {
      type: 'button', class: d >= 0 && d <= 14 ? 'chip chip-amber' : 'chip', text: label,
      'aria-label': `${label} (${formatDayLabel(exam)})`,
      onclick: () => openAimEditor(ctx, 'exam')
    });
  }

  const cta = h('button', {
    type: 'button', class: 'btn btn-cta', id: 'hero-cta',
    text: evening ? 'Aim Yaad Hai — Open Evening Kartoot Audit' : "Aim Yaad Hai — Open Today's Plan",
    onclick: () => ctx.enter(evening ? 'audit' : 'plan')
  });

  root.replaceChildren(
    h('div', { class: 'hero' },
      streaks.missedYesterday
        ? h('p', { class: 'miss-line', role: 'status', text: 'Kal miss hua. Aaj pehla kaam karo, streak dobara shuru.' })
        : null,
      h('div', { class: 'hero-meta' },
        h('span', { class: 'chip chip-emerald', text: `Streak: ${streaks.current} din` }),
        examChip
      ),
      h('section', { class: 'card card-chain', 'aria-label': 'Mera aim' },
        h('p', { class: 'eyebrow', text: 'NORTH STAR — Mera Aim' }),
        h('div', { class: 'chain-scroll', tabindex: '0', role: 'group', 'aria-label': 'Aim chain (scroll karo)' }, chainList)
      ),
      h('section', { class: 'card card-push', 'aria-label': 'Push' },
        h('p', { class: 'eyebrow eyebrow-push', text: 'PUSH' }),
        h('p', { class: 'statement', text: store.getPush() })
      ),
      h('section', { class: 'card card-pull', 'aria-label': 'Pull' },
        h('p', { class: 'eyebrow eyebrow-pull', text: 'PULL' }),
        h('p', { class: 'statement', text: store.getPull() })
      ),
      h('section', { class: 'card card-first', 'aria-label': 'Aaj ka pehla kaam' },
        h('p', { class: 'eyebrow eyebrow-amber', text: 'Aaj ka pehla kaam' }),
        first
          ? h('p', { class: 'statement', text: first })
          : h('p', { class: 'statement muted', text: 'Kal raat audit mein pehla kaam likha nahi. Abhi aaj ka sab se ahem kaam chuno aur usse shuru karo.' })
      ),
      h('button', { type: 'button', class: 'btn btn-ghost', text: 'Edit Aim / Push / Pull / Exam Date', onclick: () => openAimEditor(ctx, 'chain') }),
      h('div', { class: 'cta-bar' }, cta)
    )
  );
}

export function renderMiniBar(root, ctx) {
  const chain = store.getAimChain();
  root.replaceChildren(
    h('span', { class: 'minibar-star', 'aria-hidden': 'true', text: '★' }),
    h('span', { class: 'minibar-text', text: chain.join(' ➔ ') })
  );
  root.setAttribute('aria-label', 'Aim chain: ' + chain.join(', ') + '. Tap karke aim screen kholo.');
  root.onclick = () => ctx.openHero();
}

/** Editor modal. focusField: 'chain' | 'exam' */
export function openAimEditor(ctx, focusField) {
  openModal({
    title: 'Aim / Push / Pull / Exam Date',
    build: (close) => {
      const chain = store.getAimChain();
      const count = Math.min(6, Math.max(4, chain.length));
      const chainInputs = [];
      for (let i = 0; i < count; i++) {
        chainInputs.push(h('input', {
          class: 'input', type: 'text', maxlength: '80', value: chain[i] || '',
          'aria-label': `Aim step ${i + 1}`, placeholder: `Step ${i + 1}`
        }));
      }
      const push = h('textarea', { class: 'input textarea', maxlength: '500', rows: '4', 'aria-label': 'Push statement', value: store.getPush() });
      const pull = h('textarea', { class: 'input textarea', maxlength: '500', rows: '4', 'aria-label': 'Pull statement', value: store.getPull() });
      const exam = h('input', { class: 'input', type: 'date', 'aria-label': 'Exam date', value: store.getExamDate() });
      const err = h('p', { class: 'form-error', role: 'alert', hidden: true });

      const form = h('form', { class: 'form' },
        h('fieldset', { class: 'fieldset' }, h('legend', { text: 'Aim chain (upar se neeche)' }), chainInputs),
        h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Push (darr / halat)' }), push),
        h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Pull (manzil)' }), pull),
        h('label', { class: 'field' }, h('span', { class: 'field-label', text: 'Exam date' }), exam),
        err,
        h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn btn-ghost', text: 'Cancel', onclick: close }),
          h('button', { type: 'submit', class: 'btn btn-primary', text: 'Save' })
        )
      );

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const newChain = chainInputs.map((i) => i.value.replace(/\s+/g, ' ').trim()).filter(Boolean);
        if (!newChain.length) {
          err.textContent = 'Aim chain mein kam az kam ek step likho.';
          err.hidden = false;
          return;
        }
        const pushText = push.value.replace(/\s+/g, ' ').trim() || store.DEFAULT_PUSH;
        const pullText = pull.value.replace(/\s+/g, ' ').trim() || store.DEFAULT_PULL;
        if (JSON.stringify(newChain) !== JSON.stringify(chain)) store.setConfig('aim_chain', JSON.stringify(newChain));
        if (pushText !== store.getPush()) store.setConfig('push_statement', pushText);
        if (pullText !== store.getPull()) store.setConfig('pull_statement', pullText);
        if (exam.value !== store.getExamDate()) store.setConfig('exam_date', exam.value);
        toast('Save ho gaya.');
        close();
        ctx.refresh();
      });

      if (focusField === 'exam') setTimeout(() => exam.focus(), 0);
      return form;
    }
  });
}
