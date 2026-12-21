// MOSP design system: Toast.
// This file is concatenated by scripts/build.mjs; keep declarations in bundle order.

// ---------------------------------------------------------------------------
// Feedback after an action: toast() and notify()
// ---------------------------------------------------------------------------
//
// What an action did is shown where the person can see it and announced to
// assistive technology, without taking focus (WCAG 4.1.3 Status Messages).
//
// - toast(host, message, kind, ttlMs) writes the message into the page's own
//   status strip, the host. When that strip is out of sight (scrolled away,
//   under the fixed navbar, behind an open dialog, in a hidden tab), the same
//   message is also shown in the status dock: a notice fixed to the bottom of
//   the window. It goes when the strip comes into view, when the message
//   times out, when a newer message replaces it or when the person closes it.
// - notify(message, kind, options) shows a message in the dock alone, for
//   pages without a strip. options.action ({ label, onClick }) adds a button
//   such as Undo.
//
// One message shows at a time; a newer one replaces it. The exception is a
// message with an action: a newer message without one does not take the
// action away. The action's message is held just above the newer one,
// without being announced again, until its window ends, its button is
// pressed or it is closed; a newer message with an action of its own
// replaces it, so one Undo is offered at a time.
//
// Warnings and errors stay until they are replaced or closed. Other messages
// stay at least MOSP_STATUS_MIN_MS, and the dock's timer waits while the
// pointer is over it or focus is in it. A message with an action keeps to the
// caller's time, which is the action's window (an Undo that runs out).
//
// Errors and warnings are announced assertively (role="alert"), the rest
// politely (role="status"). A strip that is a live region announces its own
// messages, so the dock does not repeat them; otherwise the dock announces
// them. The dock's live regions are in the page from the start, because
// screen readers miss text written into a live region that has just been added.

const MOSP_STATUS_KINDS = ['info', 'secondary', 'success', 'warning', 'danger'];
const MOSP_STATUS_URGENT = new Set(['warning', 'danger']);
// The shortest time a message that goes by itself stays on screen.
const MOSP_STATUS_MIN_MS = 5000;
// How long a message that goes by itself stays when the caller does not say.
const MOSP_STATUS_DEFAULT_MS = 6000;
// After the pointer leaves the dock, or focus leaves it, the least time left.
const MOSP_STATUS_RESUME_MS = 2000;

let mospStatusDockEl = null;
// The message in the dock's main notice, and an action's message held above it.
let mospStatusCurrent = null;
let mospStatusHeld = null;
// Where focus was before it went into the dock, to give it back on closing.
let mospStatusReturnFocus = null;
let mospStatusSeq = 0;

function mospStatusKind(kind) {
  return MOSP_STATUS_KINDS.includes(kind) ? kind : 'info';
}

// How long a message stays, in milliseconds; 0 for as long as it is current.
function mospStatusTtl(kind, ttlMs, hasAction = false) {
  if (ttlMs === undefined || ttlMs === null) {
    return MOSP_STATUS_URGENT.has(kind) ? 0 : MOSP_STATUS_DEFAULT_MS;
  }
  const ms = Number(ttlMs);
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return hasAction ? ms : Math.max(ms, MOSP_STATUS_MIN_MS);
}

function mospStatusPart(dock, name) {
  return dock.querySelector(`[data-status-${name}]`);
}

function mospStatusMake(tag, attrs) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

// The close button of a notice. It sits outside the live regions, so it is
// not read out with each message.
function mospStatusCloseButton(name) {
  return mospStatusMake('button', {
    type: 'button',
    class: 'btn-close mosp-status-close',
    [`data-status-${name}`]: '',
    'aria-label': 'Dismiss message',
    hidden: '',
  });
}

// Puts an action's button in a notice, before its close button. It is made
// only while there is an action, so no nameless button waits in the page.
function mospStatusActionButton(notice, action) {
  notice.querySelector('[data-status-action]')?.remove();
  if (!action) return;
  const button = mospStatusMake('button', {
    type: 'button',
    class: 'btn btn-sm btn-secondary mosp-status-action',
    'data-status-action': '',
  });
  button.textContent = String(action.label);
  notice.querySelector('.mosp-status-close').before(button);
}

// The dock, made once per page and kept at the end of the body.
function mospStatusDock() {
  if (mospStatusDockEl?.isConnected) return mospStatusDockEl;
  if (typeof document === 'undefined' || !document.body) return null;
  const make = mospStatusMake;
  const dock = make('div', { id: 'mospStatusDock', class: 'mosp-status-dock', 'data-state': 'idle' });
  // An action's message that a newer message did not take away: shown, not
  // announced again.
  const held = make('div', {
    class: 'mosp-status-notice mosp-status-held alert',
    'data-status-held': '',
    hidden: '',
  });
  held.append(make('div', { class: 'mosp-status-body', 'data-status-held-text': '' }), mospStatusCloseButton('held-close'));
  const notice = make('div', { class: 'mosp-status-notice alert', 'data-status-notice': '' });
  const body = make('div', { class: 'mosp-status-body' });
  body.append(
    make('div', { 'data-status-polite': '', role: 'status', 'aria-atomic': 'true' }),
    make('div', { 'data-status-assertive': '', role: 'alert', 'aria-atomic': 'true' }),
    // A copy of a message its strip announces itself: shown, not announced.
    make('div', { 'data-status-copy': '' }),
  );
  notice.append(body, mospStatusCloseButton('close'));
  dock.append(held, notice);

  dock.addEventListener('click', (ev) => {
    const button = ev.target.closest?.('button');
    if (!button) return;
    const inHeld = Boolean(button.closest('[data-status-held]'));
    const state = inHeld ? mospStatusHeld : mospStatusCurrent;
    if (button.matches('[data-status-action]')) {
      const run = state?.action?.onClick;
      if (inHeld) mospStatusDrop();
      else mospStatusHide();
      run?.();
    } else if (button.matches('.mosp-status-close')) {
      if (inHeld) mospStatusDrop();
      else mospStatusHide();
    }
  });
  dock.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (ev.target.closest?.('[data-status-held]') && mospStatusHeld) {
      ev.preventDefault();
      mospStatusDrop();
    } else if (dock.dataset.state === 'shown') {
      ev.preventDefault();
      mospStatusHide();
    }
  });
  // Reading a message takes as long as it takes: the timer waits.
  dock.addEventListener('pointerenter', () => mospStatusPause('pointer', true));
  dock.addEventListener('pointerleave', () => mospStatusPause('pointer', false));
  dock.addEventListener('focusin', (ev) => {
    if (!dock.contains(ev.relatedTarget)) mospStatusReturnFocus = ev.relatedTarget || null;
    mospStatusPause('focus', true);
  });
  dock.addEventListener('focusout', (ev) => {
    if (!dock.contains(ev.relatedTarget)) mospStatusPause('focus', false);
  });

  document.body.append(dock);
  mospStatusDockEl = dock;
  return dock;
}

// Focus that was in a notice being put away goes back where it came from.
function mospStatusGiveFocusBack(notice) {
  if (!notice.contains(document.activeElement)) return;
  const back = mospStatusReturnFocus;
  if (back?.isConnected && typeof back.focus === 'function') back.focus();
  else document.activeElement?.blur?.();
}

// The bottom of the fixed navbar, which covers the top of the page.
function mospStatusNavBottom() {
  const nav = document.querySelector('.navbar.fixed-top, .navbar.sticky-top');
  if (!nav || !nav.getClientRects().length) return 0;
  return Math.max(0, nav.getBoundingClientRect().bottom);
}

// Whether all of a strip can be seen: shown, inside the window below the
// navbar, not scrolled out of a scrolling box it is in (a dialog's body, say)
// and not behind an open dialog it is not part of.
function mospStatusInSight(el) {
  if (!el?.isConnected || !el.getClientRects().length) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const openModal = document.querySelector('.modal.show');
  const inModal = el.closest('.modal');
  if (openModal && inModal !== openModal) return false;
  const view = {
    top: inModal ? 0 : mospStatusNavBottom(),
    bottom: window.innerHeight || document.documentElement.clientHeight,
    left: 0,
    right: window.innerWidth || document.documentElement.clientWidth,
  };
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    const style = getComputedStyle(box);
    if (!/(auto|scroll|hidden|clip)/.test(`${style.overflowX} ${style.overflowY}`)) continue;
    const r = box.getBoundingClientRect();
    view.top = Math.max(view.top, r.top);
    view.bottom = Math.min(view.bottom, r.bottom);
    view.left = Math.max(view.left, r.left);
    view.right = Math.min(view.right, r.right);
  }
  const slack = 1;
  return (
    rect.top >= view.top - slack &&
    rect.bottom <= view.bottom + slack &&
    rect.left >= view.left - slack &&
    rect.right <= view.right + slack
  );
}

// Whether a strip announces what is written into it: it, or a box it is in,
// is a live region.
function mospStatusHostSpeaks(el) {
  return Boolean(
    el.closest('[role="status"], [role="alert"], [role="log"], output, [aria-live]:not([aria-live="off"])'),
  );
}

// Writes a message into one of the dock's regions. The same words twice in a
// row are written after a moment, or the second would go unannounced.
function mospStatusSay(slot, message, repeat) {
  if (!repeat) {
    slot.textContent = message;
    return;
  }
  const seq = mospStatusSeq;
  window.setTimeout(() => {
    if (mospStatusSeq === seq) slot.textContent = message;
  }, 150);
}

// The room the page keeps below anything scrolled into view to take focus,
// so it is not left under the dock.
function mospStatusSpace(dock) {
  const shown = dock.dataset.state === 'shown' || Boolean(mospStatusHeld);
  document.documentElement.classList.toggle('mosp-status-docked', shown);
  if (shown) {
    document.documentElement.style.setProperty(
      '--mosp-status-dock-space',
      `${Math.ceil(dock.getBoundingClientRect().height) + 24}px`,
    );
  }
}

// Empties the dock's main notice and sets it back to idle, giving focus back
// if it was in it.
function mospStatusClear(dock) {
  const notice = mospStatusPart(dock, 'notice');
  mospStatusGiveFocusBack(notice);
  if (mospStatusCurrent?.timer) window.clearTimeout(mospStatusCurrent.timer);
  mospStatusUnwatch();
  for (const name of ['polite', 'assertive', 'copy']) mospStatusPart(dock, name).textContent = '';
  mospStatusActionButton(notice, null);
  mospStatusPart(dock, 'close').hidden = true;
  notice.className = 'mosp-status-notice alert';
  dock.dataset.state = 'idle';
  mospStatusCurrent = null;
  mospStatusSpace(dock);
}

// Hides the main notice's message: the current one, or the one a token names
// if it is still current.
function mospStatusHide(token) {
  if (token !== undefined && mospStatusCurrent?.token !== token) return;
  const dock = mospStatusDock();
  if (dock) mospStatusClear(dock);
}

// Holds an action's message above the main notice for what is left of its
// window, when a newer message without an action takes the main notice.
function mospStatusHold(dock, state) {
  mospStatusDrop();
  const left = state.ttl ? Math.max(0, state.deadline - Date.now()) : 0;
  if (state.ttl && !left) return;
  const held = mospStatusPart(dock, 'held');
  mospStatusPart(dock, 'held-text').textContent = state.message;
  held.className = `mosp-status-notice mosp-status-held alert alert-${state.kind}`;
  mospStatusActionButton(held, state.action);
  mospStatusPart(dock, 'held-close').hidden = false;
  held.hidden = false;
  const token = state.token;
  mospStatusHeld = {
    token,
    action: state.action,
    timer: left ? window.setTimeout(() => mospStatusDrop(token), left) : null,
  };
}

// Puts the held message away: any, or the one a token names.
function mospStatusDrop(token) {
  const state = mospStatusHeld;
  if (!state || (token !== undefined && state.token !== token)) return;
  const dock = mospStatusDock();
  if (state.timer) window.clearTimeout(state.timer);
  mospStatusHeld = null;
  const held = mospStatusPart(dock, 'held');
  mospStatusGiveFocusBack(held);
  held.hidden = true;
  mospStatusPart(dock, 'held-text').textContent = '';
  mospStatusActionButton(held, null);
  mospStatusPart(dock, 'held-close').hidden = true;
  mospStatusSpace(dock);
}

function mospStatusArm(state, ms) {
  if (state.timer) window.clearTimeout(state.timer);
  state.timer = null;
  if (!state.ttl) return;
  state.deadline = Date.now() + ms;
  state.timer = window.setTimeout(() => mospStatusHide(state.token), ms);
}

// The pointer or focus is on the dock (held) or has left it.
function mospStatusPause(reason, held) {
  const state = mospStatusCurrent;
  if (!state || !state.ttl || state.action || !state.shown) return;
  state.holds = state.holds || new Set();
  const wasHeld = state.holds.size > 0;
  if (held) state.holds.add(reason);
  else state.holds.delete(reason);
  if (!wasHeld && held) {
    window.clearTimeout(state.timer);
    state.timer = null;
    state.left = Math.max(0, state.deadline - Date.now());
  } else if (wasHeld && !state.holds.size) {
    mospStatusArm(state, Math.max(state.left ?? 0, MOSP_STATUS_RESUME_MS));
  }
}

let mospStatusFrame = null;
function mospStatusCheck() {
  mospStatusFrame = null;
  const state = mospStatusCurrent;
  if (state?.host && mospStatusInSight(state.host)) mospStatusHide(state.token);
}
function mospStatusOnMove() {
  if (mospStatusFrame) return;
  mospStatusFrame = (window.requestAnimationFrame || ((fn) => window.setTimeout(fn, 16)))(mospStatusCheck);
}
// While the dock repeats a strip's message, scrolling the strip into view
// (the window or any box it is in) puts the dock away.
function mospStatusWatch() {
  window.addEventListener('scroll', mospStatusOnMove, { capture: true, passive: true });
  window.addEventListener('resize', mospStatusOnMove, { passive: true });
}
function mospStatusUnwatch() {
  window.removeEventListener('scroll', mospStatusOnMove, { capture: true });
  window.removeEventListener('resize', mospStatusOnMove);
}

function mospStatusShow({ host = null, message, kind, ttl, action = null }) {
  const dock = mospStatusDock();
  if (!dock) return;
  const urgent = MOSP_STATUS_URGENT.has(kind);
  const shown = !host || !mospStatusInSight(host);
  const speaks = !host || !mospStatusHostSpeaks(host) || !host.getClientRects().length;
  const slotName = speaks ? (urgent ? 'assertive' : 'polite') : 'copy';
  const slot = mospStatusPart(dock, slotName);
  const repeat = speaks && slot.textContent === message;
  // One action at a time; a message without one leaves the last one's.
  const before = mospStatusCurrent;
  if (action) mospStatusDrop();
  else if (before?.action && before.shown) mospStatusHold(dock, before);
  mospStatusClear(dock);
  mospStatusSeq += 1;
  if (!shown && !speaks) return;

  const state = { token: mospStatusSeq, host, message, kind, ttl, action, shown, timer: null };
  mospStatusCurrent = state;
  mospStatusPart(dock, 'notice').className = `mosp-status-notice alert alert-${kind}`;
  mospStatusSay(slot, message, repeat);
  if (shown) {
    dock.dataset.state = 'shown';
    mospStatusPart(dock, 'close').hidden = false;
    mospStatusActionButton(mospStatusPart(dock, 'notice'), action);
    if (host) mospStatusWatch();
  } else {
    dock.dataset.state = 'spoken';
  }
  mospStatusSpace(dock);
  mospStatusArm(state, ttl);
}

/**
 * Show what an action did in the page's status strip (`containerEl`), and in
 * the status dock while that strip is out of sight. `kind` is info,
 * secondary, success, warning or danger. `ttlMs` is how long the message
 * stays: warnings and errors stay by default, other messages for six seconds
 * and never less than five; 0 keeps any message until the next. An empty
 * message clears the strip and the dock's copy of it.
 */
export function toast(containerEl, message, kind = 'info', ttlMs) {
  const tone = mospStatusKind(kind);
  const text = String(message ?? '');
  if (!text.trim()) {
    if (containerEl) {
      delete containerEl.dataset.toastToken;
      containerEl.style.display = 'none';
      containerEl.textContent = '';
    }
    if (containerEl && mospStatusCurrent?.host === containerEl) mospStatusHide();
    return;
  }
  const ttl = mospStatusTtl(tone, ttlMs);
  if (containerEl) {
    // The kind's colour; the strip's own classes (its spacing) stay.
    for (const name of MOSP_STATUS_KINDS) containerEl.classList.remove(`alert-${name}`);
    containerEl.classList.add('alert', `alert-${tone}`);
    containerEl.textContent = text;
    containerEl.hidden = false;
    containerEl.style.display = '';
    const token = `${Date.now()}${Math.random()}`;
    containerEl.dataset.toastToken = token;
    if (ttl > 0) {
      window.setTimeout(() => {
        if (containerEl.dataset.toastToken === token) {
          containerEl.style.display = 'none';
          containerEl.textContent = '';
        }
      }, ttl);
    }
  }
  mospStatusShow({ host: containerEl || null, message: text, kind: tone, ttl });
}

/**
 * Show what an action did in the status dock, for a page without a status
 * strip of its own. `options.ttl` is how long it stays (see toast);
 * `options.action` ({ label, onClick }) adds a button that runs onClick and
 * closes the message, and keeps the message for exactly `options.ttl`.
 */
export function notify(message, kind = 'info', options = {}) {
  const text = String(message ?? '');
  if (!text.trim()) return;
  const tone = mospStatusKind(kind);
  const action =
    options?.action?.label && typeof options.action.onClick === 'function' ? options.action : null;
  mospStatusShow({
    message: text,
    kind: tone,
    ttl: mospStatusTtl(tone, options?.ttl, Boolean(action)),
    action,
  });
}

// The dock's live regions are in the page before any message.
if (typeof document !== 'undefined') {
  if (document.body) mospStatusDock();
  else document.addEventListener('DOMContentLoaded', () => mospStatusDock(), { once: true });
}
