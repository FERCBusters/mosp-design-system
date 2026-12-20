// MOSP design system: Pager.
// This file is concatenated by scripts/build.mjs; keep declarations in bundle order.

// ---------------------------------------------------------------------------
// Pager: First, Previous, Next and Last, above a paged list and below it
// ---------------------------------------------------------------------------

// Where an offset-paged list stands: the rows on show, the page it is on, and
// the offset each button leads to. The last page starts at a whole page, so
// Last shows the final rows however the list was reached.
export function pagerState({ total = 0, offset = 0, limit = 50 } = {}) {
  const safeTotal = Math.max(0, Math.floor(Number(total) || 0));
  const safeLimit = Math.max(1, Math.floor(Number(limit) || 50));
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const pages = Math.max(1, Math.ceil(safeTotal / safeLimit));
  return {
    total: safeTotal,
    limit: safeLimit,
    offset: safeOffset,
    start: safeTotal ? Math.min(safeOffset + 1, safeTotal) : 0,
    end: Math.min(safeTotal, safeOffset + safeLimit),
    page: Math.min(pages, Math.floor(safeOffset / safeLimit) + 1),
    pages,
    prevOffset: Math.max(0, safeOffset - safeLimit),
    nextOffset: safeOffset + safeLimit,
    lastOffset: (pages - 1) * safeLimit,
    atStart: safeOffset <= 0,
    atEnd: safeOffset + safeLimit >= safeTotal,
  };
}

const PAGER_BUTTONS = [
  ['first', 'First'],
  ['prev', 'Previous'],
  ['next', 'Next'],
  ['last', 'Last'],
];

// When the button that has focus is switched off (Next on reaching the last
// page), focus moves to its counterpart rather than dropping to the page.
const PAGER_FALLBACK = { first: 'next', prev: 'next', next: 'prev', last: 'prev' };

function pagerHost(host, label, end) {
  host.replaceChildren();
  host.classList.add('mosp-pager');
  host.setAttribute('role', 'group');
  host.setAttribute('aria-label', end ? `${label}, end of list` : label);
  host.hidden = true;
  const buttons = {};
  const page = document.createElement('span');
  page.className = 'mosp-pager-page';
  for (const [name, text] of PAGER_BUTTONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-sm btn-outline-secondary';
    button.dataset.pager = name;
    button.textContent = text;
    button.disabled = true;
    buttons[name] = button;
    host.append(button);
    if (name === 'prev') host.append(page);
  }
  return { host, buttons, page };
}

/**
 * Put First, Previous, Next and Last above a paged list and below it, in the
 * two hosts given. Both are required: a long list is paged from either end.
 * `onPage(offset, name, end)` receives the offset to load, the button pressed
 * and whether it was in the lower pager; the page loads it and calls
 * `update({ total, offset, limit })`, which also
 * hides both pagers while the list fits on one page and is shown from its
 * start. `setBusy(true)` while a
 * page loads makes the buttons ignore presses without taking focus away; the
 * next `update` or `setBusy(false)` ends it. A page that draws its pager
 * afresh for each page calls `focus(name, end)` on the new one, so the press
 * keeps its place.
 */
export function createPager({ top, bottom, label = 'Pages', onPage } = {}) {
  if (!(top instanceof Element) || !(bottom instanceof Element) || top === bottom)
    throw new TypeError('A pager needs one host above its list and another below it');
  if (typeof onPage !== 'function') throw new TypeError('A pager needs an onPage callback');
  const parts = [pagerHost(top, label, false), pagerHost(bottom, label, true)];
  let current = pagerState();
  let busy = false;

  for (const { host } of parts) {
    const end = host === bottom;
    host.addEventListener('click', (event) => {
      const button = event.target.closest?.('[data-pager]');
      if (!button || button.disabled || busy) return;
      event.preventDefault();
      const name = button.dataset.pager;
      const offset = {
        first: 0,
        prev: current.prevOffset,
        next: current.nextOffset,
        last: current.lastOffset,
      }[name];
      onPage(offset, name, end);
    });
  }

  function update(state = {}) {
    current = pagerState(state);
    busy = false;
    const active = document.activeElement;
    for (const { host, buttons, page } of parts) {
      host.removeAttribute('aria-busy');
      // A page past the end (items deleted elsewhere since) keeps the way back.
      host.hidden = current.pages <= 1 && current.atStart;
      page.textContent = `Page ${current.page} of ${current.pages}`;
      buttons.first.disabled = buttons.prev.disabled = current.atStart;
      buttons.next.disabled = buttons.last.disabled = current.atEnd;
      // A shown pager has two pages or more, so one side is always on.
      for (const [name, button] of Object.entries(buttons)) {
        if (button === active && button.disabled && !host.hidden) buttons[PAGER_FALLBACK[name]].focus();
      }
    }
    return current;
  }

  return {
    update,
    // The named button in the upper or lower pager takes focus, or its
    // counterpart when it is switched off. A hidden pager takes nothing.
    focus(name, end = false) {
      const { host, buttons } = parts[end ? 1 : 0];
      const button = buttons[name];
      if (!button || host.hidden) return;
      (button.disabled ? buttons[PAGER_FALLBACK[name]] : button).focus();
    },
    setBusy(on = true) {
      busy = !!on;
      for (const { host } of parts) {
        if (busy) host.setAttribute('aria-busy', 'true');
        else host.removeAttribute('aria-busy');
      }
    },
    get state() {
      return current;
    },
  };
}
