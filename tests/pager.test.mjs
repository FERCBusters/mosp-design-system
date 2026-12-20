// The pager: First, Previous, Next and Last above a paged list and below it,
// the offsets each button leads to, the page note, and where focus goes when
// the button that has it is switched off.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const source = await readFile(new URL('../src/js/230-pager.js', import.meta.url), 'utf8');

// Values built in the page's realm, compared as plain data.
const plain = (value) => JSON.parse(JSON.stringify(value));

function mount(t, { label } = {}) {
  const dom = new JSDOM(
    '<!doctype html><div id="top"></div><table><tbody id="rows"></tbody></table><div id="bottom"></div>',
    { runScripts: 'outside-only' },
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  const api = vm.runInContext(
    `${source.replace(/^export /gm, '')}\n({ createPager, pagerState })`,
    dom.getInternalVMContext(),
  );
  const pages = [];
  const top = window.document.getElementById('top');
  const bottom = window.document.getElementById('bottom');
  const pager = api.createPager({
    top,
    bottom,
    ...(label ? { label } : {}),
    onPage: (offset, name, end) => pages.push(end ? [offset, name, 'end'] : [offset, name]),
  });
  const button = (host, name) => host.querySelector(`[data-pager="${name}"]`);
  const enabled = (host) =>
    [...host.querySelectorAll('[data-pager]')].filter((b) => !b.disabled).map((b) => b.dataset.pager);
  return { window, api, pager, pages, top, bottom, button, enabled };
}

test('the page arithmetic: rows on show, the page, and where each button leads', (t) => {
  const { api } = mount(t);
  assert.deepEqual(plain(api.pagerState({ total: 234, offset: 100, limit: 50 })), {
    total: 234,
    limit: 50,
    offset: 100,
    start: 101,
    end: 150,
    page: 3,
    pages: 5,
    prevOffset: 50,
    nextOffset: 150,
    lastOffset: 200,
    atStart: false,
    atEnd: false,
  });
  // An exact multiple ends on a full page.
  const exact = api.pagerState({ total: 100, offset: 50, limit: 50 });
  assert.equal(exact.lastOffset, 50);
  assert.equal(exact.atEnd, true);
  // An empty list is one empty page.
  assert.deepEqual(
    plain(api.pagerState({ total: 0 })),
    plain({
      total: 0,
      limit: 50,
      offset: 0,
      start: 0,
      end: 0,
      page: 1,
      pages: 1,
      prevOffset: 0,
      nextOffset: 50,
      lastOffset: 0,
      atStart: true,
      atEnd: true,
    }),
  );
  // Values from an address or an API are clamped, never trusted.
  const odd = api.pagerState({ total: '7', offset: -20, limit: 0 });
  assert.equal(odd.offset, 0);
  assert.equal(odd.limit, 50);
  assert.equal(api.pagerState({ total: 'many', offset: 'x', limit: 'y' }).total, 0);
  // An offset past the end (a stale link) is still on the last page.
  const stale = api.pagerState({ total: 120, offset: 500, limit: 50 });
  assert.equal(stale.page, 3);
  assert.equal(stale.atEnd, true);
  assert.equal(stale.start, 120);
  assert.equal(api.pagerState().limit, 50);
});

test('both hosts get First, Previous, a page note, Next and Last, labelled as groups', (t) => {
  const { pager, top, bottom } = mount(t, { label: 'Stories pages' });
  for (const host of [top, bottom]) {
    assert.deepEqual(
      [...host.children].map((el) => el.dataset.pager || el.className),
      ['first', 'prev', 'mosp-pager-page', 'next', 'last'],
    );
    assert.deepEqual(
      [...host.querySelectorAll('button')].map((b) => [b.type, b.textContent, b.className]),
      ['First', 'Previous', 'Next', 'Last'].map((text) => [
        'button',
        text,
        'btn btn-sm btn-outline-secondary',
      ]),
    );
    assert.equal(host.getAttribute('role'), 'group');
    assert.ok(host.classList.contains('mosp-pager'));
    // Nothing shows until the list's size is known.
    assert.equal(host.hidden, true);
  }
  assert.equal(top.getAttribute('aria-label'), 'Stories pages');
  assert.equal(bottom.getAttribute('aria-label'), 'Stories pages, end of list');
  assert.equal(pager.state.total, 0);
});

test('a pager without a label calls its groups Pages', (t) => {
  const { top, bottom } = mount(t);
  assert.equal(top.getAttribute('aria-label'), 'Pages');
  assert.equal(bottom.getAttribute('aria-label'), 'Pages, end of list');
});

test('a pager needs a host above its list, another below it, and somewhere to send pages', (t) => {
  const { api, window } = mount(t);
  const one = window.document.getElementById('top');
  const onPage = () => {};
  const refused = /one host above its list and another below it/;
  assert.throws(() => api.createPager({ top: one, onPage }), refused);
  assert.throws(() => api.createPager({ bottom: one, onPage }), refused);
  assert.throws(() => api.createPager({ top: one, bottom: one, onPage }), refused);
  assert.throws(() => api.createPager({ top: '#top', bottom: '#bottom', onPage }), refused);
  assert.throws(() => api.createPager(), refused);
  const other = window.document.getElementById('bottom');
  assert.throws(() => api.createPager({ top: one, bottom: other }), /onPage/);
});

test('each button asks for its page, from the top pager or the bottom one', (t) => {
  const { pager, pages, top, bottom, button, enabled } = mount(t);
  const page = pager.update({ total: 234, offset: 100, limit: 50 });
  assert.equal(page.page, 3);
  for (const host of [top, bottom]) {
    assert.equal(host.hidden, false);
    assert.equal(host.querySelector('.mosp-pager-page').textContent, 'Page 3 of 5');
    assert.deepEqual(enabled(host), ['first', 'prev', 'next', 'last']);
  }
  for (const name of ['first', 'prev', 'next', 'last']) button(top, name).click();
  for (const name of ['last', 'next']) button(bottom, name).click();
  // A press in the lower pager says so, for a page that redraws its pager.
  assert.deepEqual(pages, [
    [0, 'first'],
    [50, 'prev'],
    [150, 'next'],
    [200, 'last'],
    [200, 'last', 'end'],
    [150, 'next', 'end'],
  ]);
  // Clicks on the page note or the host itself ask for nothing.
  top.querySelector('.mosp-pager-page').click();
  top.click();
  assert.equal(pages.length, 6);
});

test('the first page switches off First and Previous, the last Next and Last', (t) => {
  const { pager, pages, top, bottom, button, enabled } = mount(t);
  pager.update({ total: 120, offset: 0, limit: 50 });
  assert.deepEqual(enabled(top), ['next', 'last']);
  assert.deepEqual(enabled(bottom), ['next', 'last']);
  button(top, 'first').click();
  button(bottom, 'prev').click();
  assert.deepEqual(pages, []);
  pager.update({ total: 120, offset: 100, limit: 50 });
  assert.deepEqual(enabled(top), ['first', 'prev']);
  assert.equal(top.querySelector('.mosp-pager-page').textContent, 'Page 3 of 3');
  button(bottom, 'last').click();
  assert.deepEqual(pages, []);
});

test('a list that fits on one page hides both pagers', (t) => {
  const { pager, top, bottom } = mount(t);
  pager.update({ total: 120, offset: 0, limit: 50 });
  assert.equal(top.hidden, false);
  pager.update({ total: 50, offset: 0, limit: 50 });
  assert.equal(top.hidden, true);
  assert.equal(bottom.hidden, true);
  pager.update({ total: 0, offset: 0, limit: 50 });
  assert.equal(top.hidden, true);
});

test('a page past the end, emptied by deletions elsewhere, keeps the way back', (t) => {
  const { pager, pages, top, bottom, button, enabled } = mount(t);
  pager.update({ total: 100, offset: 100, limit: 100 });
  assert.equal(top.hidden, false);
  assert.equal(bottom.hidden, false);
  assert.deepEqual(enabled(bottom), ['first', 'prev']);
  button(bottom, 'prev').click();
  assert.deepEqual(pages, [[0, 'prev', 'end']]);
});

test('a redrawn pager puts focus back on the button pressed, or its counterpart', (t) => {
  const { window, pager, top, bottom, button } = mount(t);
  const active = () => window.document.activeElement;
  pager.update({ total: 120, offset: 50, limit: 50 });
  pager.focus('next', true);
  assert.equal(active(), button(bottom, 'next'));
  pager.focus('prev');
  assert.equal(active(), button(top, 'prev'));
  pager.update({ total: 120, offset: 100, limit: 50 });
  pager.focus('last', true);
  assert.equal(active(), button(bottom, 'prev'));
  pager.focus('first');
  assert.equal(active(), button(top, 'first'));
  // Nothing is focused for an unknown name or a hidden pager.
  pager.focus('middle');
  assert.equal(active(), button(top, 'first'));
  pager.update({ total: 10, offset: 0, limit: 50 });
  pager.focus('next');
  assert.equal(active(), button(top, 'first'));
});

test('while a page loads, presses do nothing and focus stays on the button', (t) => {
  const { window, pager, pages, top, bottom, button } = mount(t);
  pager.update({ total: 500, offset: 100, limit: 50 });
  const next = button(bottom, 'next');
  next.focus();
  pager.setBusy(true);
  assert.equal(top.getAttribute('aria-busy'), 'true');
  assert.equal(bottom.getAttribute('aria-busy'), 'true');
  next.click();
  button(top, 'last').click();
  assert.deepEqual(pages, []);
  assert.equal(next.disabled, false);
  assert.equal(window.document.activeElement, next);
  pager.setBusy(false);
  assert.equal(top.hasAttribute('aria-busy'), false);
  next.click();
  assert.deepEqual(pages, [[150, 'next', 'end']]);
  // The next update ends a busy spell too.
  pager.setBusy();
  assert.equal(bottom.getAttribute('aria-busy'), 'true');
  pager.update({ total: 500, offset: 150, limit: 50 });
  assert.equal(bottom.hasAttribute('aria-busy'), false);
  next.click();
  assert.deepEqual(pages, [
    [150, 'next', 'end'],
    [200, 'next', 'end'],
  ]);
});

test('switching off the focused button moves focus to its counterpart', (t) => {
  const { window, pager, top, bottom, button } = mount(t);
  const active = () => window.document.activeElement;
  pager.update({ total: 120, offset: 50, limit: 50 });
  button(bottom, 'last').focus();
  pager.update({ total: 120, offset: 100, limit: 50 });
  assert.equal(active(), button(bottom, 'prev'));
  button(top, 'first').focus();
  pager.update({ total: 120, offset: 50, limit: 50 });
  assert.equal(active(), button(top, 'first'), 'a button still on keeps focus');
  pager.update({ total: 120, offset: 0, limit: 50 });
  assert.equal(active(), button(top, 'next'));
  // A list that shrinks to one page hides the pager, and nothing is moved.
  pager.update({ total: 10, offset: 0, limit: 50 });
  assert.equal(top.hidden, true);
  assert.equal(active(), button(top, 'next'));
});

test('hosts are emptied before the pager fills them', (t) => {
  const { window, api } = mount(t);
  const top = window.document.createElement('nav');
  const bottom = window.document.createElement('nav');
  top.innerHTML = '<button id="prev">Prev</button><button id="next">Next</button>';
  api.createPager({ top, bottom, onPage: () => {} });
  assert.equal(top.querySelector('#prev'), null);
  assert.equal(top.querySelectorAll('[data-pager]').length, 4);
});
