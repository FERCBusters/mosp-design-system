// The page shell a tab keeps between pages: drawn before the first paint only
// when the server names the same version, never kept past signing out, and
// what the navbar is given in place of its own requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { JSDOM } from 'jsdom';

const root = new URL('..', import.meta.url);
await promisify(execFile)(process.execPath, ['scripts/build.mjs'], { cwd: root });
const bootSource = await readFile(new URL('dist/theme-boot.js', root), 'utf8');
// The whole bundle, as a classic script, so the navbar runs as it does in a page.
const bundleSource = (await readFile(new URL('dist/app.js', root), 'utf8')).replace(/^export /gm, '');

const KEY = 'mosp:shell';
const VERSION = 'a'.repeat(32);

function page(t, { version = VERSION, kept = null, body = '' } = {}) {
  const meta = version === null ? '' : `<meta name="mosp-shell" content="${version}">`;
  const dom = new JSDOM(`<!doctype html><html><head>${meta}</head><body>${body}</body></html>`, {
    runScripts: 'outside-only',
    url: 'https://app.example/events.html',
  });
  t.after(() => dom.window.close());
  if (kept) dom.window.sessionStorage.setItem(KEY, JSON.stringify(kept));
  return dom;
}

const boot = (dom) => vm.runInContext(bootSource, dom.getInternalVMContext());

test('a kept shell of the version the page names hides what it hid before the first paint', (t) => {
  const dom = page(t, {
    kept: { version: VERSION, hide: { features: ['questions', 'x"],body{display:none'], paths: ['/questions.html', '/a" b'] } },
  });
  boot(dom);
  const { document } = dom.window;
  assert.equal(document.documentElement.dataset.mospShell, 'kept');
  const css = document.getElementById('mospShellHide').textContent;
  assert.equal(
    css,
    '[data-feature="questions"],a[href="/questions.html"],a[href^="/questions.html?"],a[href^="/questions.html#"]{display:none!important}',
  );
});

test('a kept shell of another version is not used and the page transition is skipped', (t) => {
  const dom = page(t, { kept: { version: 'b'.repeat(32), hide: { features: ['questions'] } } });
  boot(dom);
  const { document } = dom.window;
  assert.equal(document.documentElement.dataset.mospShell, 'pending');
  assert.equal(document.getElementById('mospShellHide'), null);
  let skipped = 0;
  const event = new dom.window.Event('pagereveal');
  let handled = 0;
  event.viewTransition = {
    skipTransition: () => { skipped += 1; },
    ready: { catch: () => { handled += 1; } },
  };
  dom.window.dispatchEvent(event);
  assert.equal(skipped, 1);
  assert.equal(handled, 1);
  // The kept shell stays for a page that names its version again.
  assert.notEqual(dom.window.sessionStorage.getItem(KEY), null);
});

test('a page that names no version forgets the kept shell', (t) => {
  for (const version of [null, '']) {
    const dom = page(t, { version, kept: { version: VERSION, me: { user: 'someone' } } });
    boot(dom);
    assert.equal(dom.window.document.documentElement.dataset.mospShell, 'none');
    assert.equal(dom.window.sessionStorage.getItem(KEY), null);
  }
});

test('a broken store leaves the page pending', (t) => {
  const dom = page(t);
  Object.defineProperty(dom.window, 'sessionStorage', { get() { throw new Error('denied'); } });
  assert.doesNotThrow(() => boot(dom));
  assert.equal(dom.window.document.documentElement.dataset.mospShell, 'pending');
});

// The bundle in a page with a navbar mount; requests are recorded and answered
// from `replies`, and a reply that is a promise is answered when it settles.
function app(t, { replies = {}, kept = null } = {}) {
  const dom = page(t, { kept, body: '<div id="navbar"></div>' });
  const { window } = dom;
  const requests = [];
  window.fetch = async (url) => {
    const path = new URL(url, window.location.href).pathname;
    requests.push(path);
    const body = await (path in replies ? replies[path] : {});
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
  };
  window.requestAnimationFrame = () => 0;
  window.setInterval = () => 0;
  const api = vm.runInContext(
    `${bundleSource}\n({initNavbar, keepShell, keptShell, shellVersion, shellApplied, clearCachedMe})`,
    dom.getInternalVMContext(),
  );
  return { api, dom, requests, window };
}

const ME = { user: 'ada', email: 'ada@example.org', is_admin: false };
const CFG = {
  appId: 'test',
  links: [{ label: 'Events', href: '/events.html', key: 'events' }],
  auth: { meEndpoint: '/api/me', meCacheMs: 0 },
  framework: { enabled: true, endpoint: '/api/frameworks' },
  search: { enabled: true, datalistEndpoint: '/api/saved' },
  shortcuts: { enabled: true, endpoint: '/api/saved' },
  bell: { enabled: true, href: '/questions.html', summaryEndpoint: '/api/bell', countKey: 'open_count' },
};

test('an account the navbar is given is drawn before the first paint, without asking for it', async (t) => {
  const { api, window, requests } = app(t);
  const frameworks = { items: [{ slug: 'F1', name: 'Framework one' }], default: 'F1' };
  const done = api.initNavbar({
    ...CFG,
    boot: {
      me: ME,
      frameworks,
      savedSearches: [{ name: 'Mine', url: '/events.html?q=mine' }],
      bell: { '/api/bell': { open_count: 3 } },
    },
  });
  // Drawn in the same turn, before any request could have been answered.
  assert.match(window.document.getElementById('navbar').innerHTML, /navbar/);
  assert.equal(await done, ME);
  await window.mospNavbarLoaded;
  assert.deepEqual(requests, []);
  assert.equal(window.document.getElementById('navFrameworkSelect').value, 'F1');
  assert.match(window.document.getElementById('navShortcutsMenu').textContent, /Mine/);
  assert.equal(window.document.getElementById('navBellCount').textContent, '3');
});

test('parts the navbar is not given, or whose promise fails, are asked for as before', async (t) => {
  const { api, window, requests } = app(t, {
    replies: {
      '/api/me': ME,
      '/api/frameworks': { items: [], default: null },
      '/api/saved': [],
      '/api/bell': { open_count: 1 },
    },
  });
  const offline = Promise.reject(new Error('offline'));
  offline.catch(() => {});
  await api.initNavbar({ ...CFG, boot: { savedSearches: offline } });
  await window.mospNavbarLoaded;
  assert.deepEqual([...requests].sort(), ['/api/bell', '/api/frameworks', '/api/me', '/api/saved']);
  assert.equal(window.document.getElementById('navBellCount').textContent, '1');
});

test('the page does not wait for saved searches, shortcuts or counts', async (t) => {
  let answer;
  const late = new Promise((resolve) => { answer = resolve; });
  const { api, window } = app(t);
  const me = await api.initNavbar({
    ...CFG,
    boot: { me: ME, frameworks: { items: [] }, savedSearches: late, bell: late.then(() => ({ '/api/bell': { open_count: 2 } })) },
  });
  assert.equal(me, ME);
  assert.equal(window.document.getElementById('navBellCount').textContent, '');
  // Refreshing the bell is possible as soon as the navbar is drawn.
  assert.equal(typeof window.mospRefreshBell, 'function');
  answer([]);
  await window.mospNavbarLoaded;
  assert.equal(window.document.getElementById('navBellCount').textContent, '2');
});

test('counts given with the shell are not shown once the page has asked for its own', async (t) => {
  let answer;
  const late = new Promise((resolve) => { answer = resolve; });
  const { api, window, requests } = app(t, { replies: { '/api/bell': { open_count: 0 } } });
  await api.initNavbar({ ...CFG, boot: { me: ME, frameworks: { items: [] }, savedSearches: [], bell: late } });
  // The page marks something read and refreshes the bell before the shell arrives.
  await window.mospRefreshBell();
  answer({ '/api/bell': { open_count: 5 } });
  await window.mospNavbarLoaded;
  assert.deepEqual(requests, ['/api/bell']);
  assert.equal(window.document.getElementById('navBellCount').textContent, '');
});

test('a kept shell is the version it was kept as, and clearing the account forgets it', (t) => {
  const { api, window } = app(t);
  assert.equal(api.shellVersion(), VERSION);
  const kept = () => JSON.stringify(api.keptShell(VERSION)?.me ?? null);
  api.keepShell({ version: VERSION, me: ME });
  assert.equal(kept(), JSON.stringify(ME));
  assert.equal(api.keptShell('c'.repeat(32)), null);
  api.keepShell({ me: { user: 'other' } }); // no version: not kept
  assert.equal(kept(), JSON.stringify(ME));
  api.clearCachedMe({ appId: 'test' });
  assert.equal(api.keptShell(VERSION), null);
  assert.equal(window.sessionStorage.getItem(KEY), null);
});

test('once the page applies its own shell the boot hiding gives way', (t) => {
  const kept = { version: VERSION, hide: { features: ['questions'] } };
  const { api, dom, window } = app(t, { kept });
  boot(dom);
  assert.ok(window.document.getElementById('mospShellHide'));
  api.shellApplied();
  assert.equal(window.document.getElementById('mospShellHide'), null);
  assert.equal(window.document.documentElement.dataset.mospShell, 'applied');
});
