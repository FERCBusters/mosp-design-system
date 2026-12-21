// Feedback after an action: the page's status strip, the status dock that
// repeats it while the strip is out of sight (or stands alone for notify),
// what each announces, how long messages stay, and the dock's buttons.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const source = await readFile(new URL('../src/js/130-toast.js', import.meta.url), 'utf8');

// A clock the page's timers run on, moved on by hand.
function clock(window) {
  let now = 1_000_000;
  let id = 0;
  const timers = new Map();
  window.setTimeout = (fn, ms = 0) => {
    id += 1;
    timers.set(id, { fn, at: now + Number(ms || 0) });
    return id;
  };
  window.clearTimeout = (handle) => timers.delete(handle);
  window.Date.now = () => now;
  return {
    tick(ms) {
      const end = now + ms;
      for (;;) {
        const next = [...timers.entries()]
          .filter(([, timer]) => timer.at <= end)
          .sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = end;
    },
  };
}

// Where an element is drawn, in window pixels, as jsdom draws nothing.
function place(el, top, height = 40, { left = 20, width = 600 } = {}) {
  el.getBoundingClientRect = () => ({ top, bottom: top + height, left, right: left + width, width, height });
  el.getClientRects = () => [el.getBoundingClientRect()];
}

function mount(t, body = '') {
  const dom = new JSDOM(
    `<!doctype html><body><nav class="navbar fixed-top"></nav>
      <div id="strip" class="alert alert-info mt-3" role="status" hidden></div>
      <div id="plain"></div>
      <button id="before">Save</button>${body}</body>`,
    { runScripts: 'outside-only' },
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  const time = clock(window);
  const api = vm.runInContext(
    `${source.replace(/^export /gm, '')}\n({ toast, notify })`,
    dom.getInternalVMContext(),
  );
  const doc = window.document;
  place(doc.querySelector('nav'), 0, 56);
  const dock = doc.getElementById('mospStatusDock');
  const part = (name) => dock.querySelector(`[data-status-${name}]`);
  // The main notice's action button, and the held message's.
  const action = () => part('notice').querySelector('[data-status-action]');
  const heldAction = () => part('held').querySelector('[data-status-action]');
  const held = () =>
    part('held').hidden
      ? null
      : {
          kind: [...part('held').classList].find((c) => c.startsWith('alert-')),
          text: part('held-text').textContent,
          action: heldAction()?.textContent ?? null,
        };
  const state = () => ({
    state: dock.dataset.state,
    kind: [...part('notice').classList].find((c) => c.startsWith('alert-')) || null,
    polite: part('polite').textContent,
    alert: part('assertive').textContent,
    copy: part('copy').textContent,
    close: !part('close').hidden,
    action: action()?.textContent ?? null,
  });
  return { window, doc, api, time, dock, part, action, heldAction, held, state, $: (id) => doc.getElementById(id) };
}

const IDLE = { state: 'idle', kind: null, polite: '', alert: '', copy: '', close: false, action: null };

test('the dock and its live regions are in the page before any message', (t) => {
  const { dock, part, state } = mount(t);
  assert.equal(dock.parentElement.tagName, 'BODY');
  assert.equal(part('polite').getAttribute('role'), 'status');
  assert.equal(part('assertive').getAttribute('role'), 'alert');
  for (const name of ['polite', 'assertive']) assert.equal(part(name).getAttribute('aria-atomic'), 'true');
  assert.equal(part('copy').getAttribute('role'), null);
  // The close button is not inside a live region, so it is not read out.
  assert.equal(part('close').closest('[role]'), null);
  assert.equal(part('close').getAttribute('aria-label'), 'Dismiss message');
  // No action button waits in the page without a name.
  assert.equal(dock.querySelector('[data-status-action]'), null);
  assert.equal(part('held').hidden, true);
  assert.deepEqual(state(), IDLE);
});

test('a message for a strip in sight is left to the strip', (t) => {
  const { api, $, state } = mount(t);
  place($('strip'), 80);
  api.toast($('strip'), 'Analysis saved.', 'success');
  assert.equal($('strip').textContent, 'Analysis saved.');
  assert.equal($('strip').hidden, false);
  assert.equal($('strip').style.display, '');
  assert.deepEqual(state(), IDLE);
});

test('a strip out of sight is repeated in the dock, which announces only what the strip cannot', (t) => {
  const { api, $, state } = mount(t);
  // Scrolled above the window: the strip announces it itself.
  place($('strip'), -300);
  api.toast($('strip'), 'Analysis saved.', 'success');
  assert.deepEqual(state(), {
    ...IDLE,
    state: 'shown',
    kind: 'alert-success',
    copy: 'Analysis saved.',
    close: true,
  });
  // A strip that is no live region: the dock announces, errors assertively.
  place($('plain'), 2000);
  api.toast($('plain'), 'The analysis failed.', 'danger');
  assert.deepEqual(state(), {
    ...IDLE,
    state: 'shown',
    kind: 'alert-danger',
    alert: 'The analysis failed.',
    close: true,
  });
  api.toast($('plain'), 'Saved.', 'success');
  assert.equal(state().polite, 'Saved.');
  assert.equal(state().alert, '');
});

test('a strip that cannot speak, though in sight, is announced by the dock without showing it', (t) => {
  const { api, $, state } = mount(t);
  place($('plain'), 100);
  api.toast($('plain'), 'Copied.', 'info');
  assert.deepEqual(state(), { ...IDLE, state: 'spoken', kind: 'alert-info', polite: 'Copied.' });
  // A live strip in a hidden tab is not drawn, so it cannot speak either.
  api.toast($('strip'), 'Saved in the other tab.', 'success');
  assert.equal(state().state, 'shown');
  assert.equal(state().polite, 'Saved in the other tab.');
});

test('under the navbar or behind an open dialog is out of sight; inside the open dialog is not', (t) => {
  const { api, $, doc, state } = mount(
    t,
    '<div class="modal show" id="dialog"><div id="inDialog" role="status"></div></div>',
  );
  place($('strip'), 30);
  api.toast($('strip'), 'Under the navbar.', 'info');
  assert.equal(state().state, 'shown');
  place($('strip'), 100);
  api.toast($('strip'), 'Behind the dialog.', 'info');
  assert.equal(state().state, 'shown');
  place($('inDialog'), 20);
  api.toast($('inDialog'), 'In the dialog.', 'info');
  assert.equal(state().state, 'idle');
  doc.getElementById('dialog').classList.remove('show');
  api.toast($('strip'), 'Dialog closed.', 'info');
  assert.equal(state().state, 'idle');
});

test('a strip scrolled out of a box it is in is out of sight', (t) => {
  const { api, $, window, state } = mount(t, '<div id="scroller"><div id="boxed" role="status"></div></div>');
  const scroller = $('scroller');
  scroller.style.overflowY = 'auto';
  place(scroller, 200, 300);
  place($('boxed'), 150);
  api.toast($('boxed'), 'Saved.', 'success');
  assert.equal(state().state, 'shown');
  assert.equal(window.getComputedStyle(scroller).overflowY, 'auto');
  place($('boxed'), 260);
  api.toast($('boxed'), 'Saved.', 'success');
  assert.equal(state().state, 'idle');
});

test('the dock goes when its strip scrolls into view', (t) => {
  const { api, $, window, time, state } = mount(t);
  place($('strip'), -300);
  api.toast($('strip'), 'Analysis saved.', 'success', 0);
  assert.equal(state().state, 'shown');
  place($('strip'), 120);
  window.dispatchEvent(new window.Event('scroll'));
  time.tick(20);
  assert.equal(state().state, 'idle');
  // Once gone it no longer watches the page.
  place($('strip'), -300);
  window.dispatchEvent(new window.Event('scroll'));
  time.tick(20);
  assert.equal(state().state, 'idle');
});

test('messages that go by themselves stay at least five seconds; warnings and errors until replaced', (t) => {
  const { api, $, time, state } = mount(t);
  place($('strip'), -300);
  api.toast($('strip'), 'Saved.', 'success', 2000);
  time.tick(4999);
  assert.equal(state().state, 'shown');
  assert.equal($('strip').textContent, 'Saved.');
  time.tick(1);
  assert.equal(state().state, 'idle');
  assert.equal($('strip').style.display, 'none');

  api.toast($('strip'), 'Saved.', 'success');
  time.tick(5999);
  assert.equal(state().state, 'shown');
  time.tick(1);
  assert.equal(state().state, 'idle');

  api.toast($('strip'), 'The analysis failed.', 'danger');
  api.notify('Not everything was copied.', 'warning');
  time.tick(10 * 60_000);
  assert.equal(state().alert, 'Not everything was copied.');
  api.toast($('strip'), 'Kept until the next one.', 'info', 0);
  time.tick(10 * 60_000);
  assert.equal(state().copy, 'Kept until the next one.');
  assert.equal($('strip').textContent, 'Kept until the next one.');
});

test("the dock's timer waits while the pointer is over it or focus is in it", (t) => {
  const { api, window, dock, part, time, state, $ } = mount(t);
  api.notify('Saved.', 'success');
  time.tick(1000);
  dock.dispatchEvent(new window.MouseEvent('pointerenter'));
  time.tick(60_000);
  assert.equal(state().state, 'shown');
  $('before').focus();
  part('close').focus();
  dock.dispatchEvent(new window.MouseEvent('pointerleave'));
  time.tick(60_000);
  assert.equal(state().state, 'shown', 'focus still holds it');
  $('before').focus();
  // Five seconds were left when the pointer arrived.
  time.tick(4999);
  assert.equal(state().state, 'shown');
  time.tick(1);
  assert.equal(state().state, 'idle');

  // Time almost up when held: a little time to finish after leaving.
  api.notify('Saved.', 'success');
  time.tick(5900);
  dock.dispatchEvent(new window.MouseEvent('pointerenter'));
  dock.dispatchEvent(new window.MouseEvent('pointerleave'));
  time.tick(1999);
  assert.equal(state().state, 'shown');
  time.tick(1);
  assert.equal(state().state, 'idle');
});

test('one message at a time: a newer one replaces it', (t) => {
  const { api, state } = mount(t);
  api.notify('The import failed.', 'danger');
  api.notify('Imported.', 'success');
  assert.deepEqual(state(), { ...IDLE, state: 'shown', kind: 'alert-success', polite: 'Imported.', close: true });
});

test('the same words twice are announced twice', (t) => {
  const { api, time, part } = mount(t);
  api.notify('Saved.', 'success');
  api.notify('Saved.', 'success');
  assert.equal(part('polite').textContent, '');
  time.tick(150);
  assert.equal(part('polite').textContent, 'Saved.');
  // Replaced before it was written: the newer message stands.
  api.notify('Saved.', 'success');
  api.notify('Deleted.', 'success');
  time.tick(150);
  assert.equal(part('polite').textContent, 'Deleted.');
});

test('closing gives focus back, by the button or Escape', (t) => {
  const { api, window, part, state, $, doc } = mount(t);
  api.notify('Saved.', 'success');
  $('before').focus();
  part('close').focus();
  part('close').click();
  assert.deepEqual(state(), IDLE);
  assert.equal(doc.activeElement, $('before'));

  api.notify('Saved.', 'success');
  part('close').focus();
  const esc = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  part('close').dispatchEvent(esc);
  assert.equal(esc.defaultPrevented, true);
  assert.deepEqual(state(), IDLE);
  assert.equal(doc.activeElement, $('before'));

  // Focus that came from nowhere in particular leaves the dock all the same.
  api.notify('Saved.', 'success');
  doc.activeElement.blur();
  part('close').focus();
  part('close').click();
  assert.notEqual(doc.activeElement, part('close'));

  // Escape means nothing while nothing is shown.
  const idle = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  part('close').dispatchEvent(idle);
  assert.equal(idle.defaultPrevented, false);
});

test("an action runs once, closes the message and keeps to the caller's time", (t) => {
  const { api, window, dock, action, time, state, $, doc } = mount(t);
  let undone = 0;
  const undo = { label: 'Undo', onClick: () => (undone += 1) };
  api.notify('Comment deleted.', 'info', { ttl: 3000, action: undo });
  assert.deepEqual(state(), {
    ...IDLE,
    state: 'shown',
    kind: 'alert-info',
    polite: 'Comment deleted.',
    close: true,
    action: 'Undo',
  });
  $('before').focus();
  action().focus();
  action().click();
  assert.equal(undone, 1);
  assert.deepEqual(state(), IDLE);
  assert.equal(doc.activeElement, $('before'));

  // The Undo window is the caller's: no five-second floor, no waiting.
  api.notify('Comment deleted.', 'info', { ttl: 3000, action: undo });
  dock.dispatchEvent(new window.MouseEvent('pointerenter'));
  time.tick(3000);
  assert.deepEqual(state(), IDLE);
  // An action without a label or a function is no action.
  api.notify('Comment deleted.', 'info', { action: { label: 'Undo' } });
  assert.equal(state().action, null);
});

test("the strip keeps its own classes, shows even when hidden, and an empty message clears it", (t) => {
  const { api, $, state } = mount(t);
  place($('strip'), -300);
  api.toast($('strip'), 'The analysis failed.', 'danger');
  assert.deepEqual([...$('strip').classList], ['alert', 'mt-3', 'alert-danger']);
  assert.equal($('strip').hidden, false);
  api.toast($('strip'), '   ');
  assert.equal($('strip').textContent, '');
  assert.equal($('strip').style.display, 'none');
  assert.deepEqual(state(), IDLE);
  // Clearing another strip leaves the dock's message.
  api.toast($('strip'), 'Saved.', 'success');
  api.toast($('plain'), '');
  assert.equal(state().copy, 'Saved.');
  // A message cleared before its time leaves the strip alone afterwards.
  api.toast(null, '');
  assert.equal(state().copy, 'Saved.');
});

test('an unknown kind shows as information; notify ignores an empty message', (t) => {
  const { api, state } = mount(t);
  api.notify('Heads up.', 'sparkly');
  assert.equal(state().kind, 'alert-info');
  api.notify('  ');
  assert.equal(state().polite, 'Heads up.');
  api.toast(null, 'No strip at all.', 'warning');
  assert.equal(state().alert, 'No strip at all.');
});

test('a page that is still loading gets its dock when the body is there', async () => {
  const dom = new JSDOM('<!doctype html><html><head></head></html>', { runScripts: 'outside-only' });
  const { window } = dom;
  window.document.body?.remove();
  vm.runInContext(`${source.replace(/^export /gm, '')}\n0`, dom.getInternalVMContext());
  assert.equal(window.document.getElementById('mospStatusDock'), null);
  window.document.documentElement.append(window.document.createElement('body'));
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  assert.ok(window.document.getElementById('mospStatusDock'));
  window.close();
});

test("a newer message without an action holds the last one's action above it, unannounced", (t) => {
  const { api, time, state, held, heldAction, action, part, $, doc } = mount(t);
  let undone = 0;
  const undo = { label: 'Undo', onClick: () => (undone += 1) };
  api.notify('Version 2 is back in the editor.', 'info', { ttl: 12000, action: undo });
  time.tick(2000);
  api.notify('Saved version 4', 'success');
  assert.deepEqual(state(), { ...IDLE, state: 'shown', kind: 'alert-success', polite: 'Saved version 4', close: true });
  assert.deepEqual(held(), { kind: 'alert-info', text: 'Version 2 is back in the editor.', action: 'Undo' });
  // Held text is in no live region: it was announced when it came.
  assert.equal(part('held').closest('[role]'), null);
  assert.equal(part('held-text').closest('[role]'), null);
  // What is left of its window: ten seconds, though the newer message goes at six.
  time.tick(6000);
  assert.equal(state().state, 'idle');
  assert.ok(held());
  $('before').focus();
  heldAction().focus();
  heldAction().click();
  assert.equal(undone, 1);
  assert.equal(held(), null);
  assert.equal(doc.activeElement, $('before'));

  // Its window ends on time.
  api.notify('Comment deleted.', 'info', { ttl: 5000, action: undo });
  api.toast($('strip'), 'Saved.', 'success');
  time.tick(4999);
  assert.ok(held());
  time.tick(1);
  assert.equal(held(), null);

  // A newer action replaces it: one Undo at a time.
  api.notify('Imported.', 'info', { ttl: 12000, action: undo });
  api.notify('Saved.', 'success');
  api.notify('Imported again.', 'info', { ttl: 12000, action: undo });
  assert.equal(held(), null);
  assert.equal(state().action, 'Undo');
  assert.equal(state().polite, 'Imported again.');
  assert.equal(doc.querySelectorAll('[data-status-action]').length, 1);
  assert.equal(action().textContent, 'Undo');
});

test('a held message closes by its button or Escape, and an action kept until closed stays held', (t) => {
  const { api, window, time, held, part, $, doc, state } = mount(t);
  const undo = { label: 'Undo', onClick: () => {} };
  api.notify('Deleted.', 'info', { ttl: 0, action: undo });
  api.notify('Saved.', 'success');
  time.tick(60 * 60_000);
  assert.ok(held(), 'no window: held until closed');
  $('before').focus();
  part('held-close').focus();
  part('held-close').click();
  assert.equal(held(), null);
  assert.equal(doc.activeElement, $('before'));

  api.notify('Deleted.', 'info', { ttl: 9000, action: undo });
  api.notify('The save failed.', 'danger');
  part('held-close').focus();
  const esc = new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  part('held-close').dispatchEvent(esc);
  assert.equal(esc.defaultPrevented, true);
  assert.equal(held(), null);
  assert.equal(state().alert, 'The save failed.', 'Escape in the held message leaves the newer one');

  // A message whose window already ended is not held.
  api.notify('Deleted.', 'info', { ttl: 3000, action: undo });
  time.tick(3000);
  api.notify('Saved.', 'success');
  assert.equal(held(), null);
  // A message with an action that only spoke (its strip in sight) is not held: it showed no button.
  place($('strip'), 100);
  api.toast($('strip'), 'Saved.', 'success');
  api.notify('Saved again.', 'success');
  assert.equal(held(), null);
});
