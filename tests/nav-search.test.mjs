import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

// Just enough DOM for the search results: elements with attributes, classes,
// children, listeners, and the simple selectors the results list asks for.
const SELECTOR_PART = /^(?:([a-z]+)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\])/;

function compound(selector) {
  const parts = [];
  let rest = selector.trim();
  if (!rest) throw new SyntaxError(`Bad selector ${selector}`);
  while (rest) {
    const m = SELECTOR_PART.exec(rest);
    if (!m) throw new SyntaxError(`Bad selector ${selector}`);
    parts.push(m);
    rest = rest.slice(m[0].length);
  }
  return (el) =>
    parts.every(([, tag, cls, id, attr, value]) => {
      if (tag) return el.tagName === tag.toUpperCase();
      if (cls) return el.classList.contains(cls);
      if (id) return el.getAttribute('id') === id;
      if (!el.hasAttribute(attr)) return false;
      return value === undefined || el.getAttribute(attr) === value;
    });
}

function matcher(selector) {
  const all = selector.split(',').map(compound);
  return (el) => all.some((match) => match(el));
}

class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.attrs = new Map();
    this.children = [];
    this.parentElement = null;
    this.text = '';
    this.listeners = {};
    this.hidden = false;
    const el = this;
    this.classList = {
      contains: (name) => (el.attrs.get('class') || '').split(/\s+/).includes(name),
      toggle: (name, on) => {
        const names = (el.attrs.get('class') || '').split(/\s+/).filter((n) => n && n !== name);
        if (on) names.push(name);
        el.attrs.set('class', names.join(' '));
      },
    };
  }
  get className() { return this.attrs.get('class') || ''; }
  set className(value) { this.attrs.set('class', String(value)); }
  get id() { return this.attrs.get('id') || ''; }
  set id(value) { this.attrs.set('id', String(value)); }
  get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) { this.text = String(value); this.children = []; }
  set innerHTML(_) { throw new Error('the results list never parses HTML'); }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }
  hasAttribute(name) { return this.attrs.has(name); }
  removeAttribute(name) { this.attrs.delete(name); }
  append(...nodes) {
    for (const node of nodes) {
      if (typeof node === 'string') this.text += node;
      else {
        node.parentElement = this;
        this.children.push(node);
      }
    }
  }
  replaceChildren(...nodes) { this.children = []; this.text = ''; this.append(...nodes); }
  descendants() { return this.children.flatMap((child) => [child, ...child.descendants()]); }
  querySelectorAll(selector) { return this.descendants().filter(matcher(selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) {
    const match = matcher(selector);
    for (let el = this; el; el = el.parentElement) if (match(el)) return el;
    return null;
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  fire(type, init = {}) {
    const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...init };
    for (const fn of this.listeners[type] || []) fn(event);
    return event;
  }
}

function h(tag, attrs = {}, ...children) {
  const el = new El(tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.append(...children);
  return el;
}

const read = (file) => readFile(new URL(`../src/js/${file}`, import.meta.url), 'utf8');
const bundle = (
  await Promise.all(
    ['00-core.js', '05-theme-attributes.js', '07-shell-cache.js', '10-config.js', '40-querystring.js', '60-framework.js',
      '70-search-autocomplete.js', '95-nav-search.js', '100-navbar.js'].map(read),
  )
)
  .join('\n')
  .replace(/^export /gm, '');

function load({ href = 'https://app.example/controls.html?framework=F1', saved = [] } = {}) {
  const url = new URL(href);
  const location = { href: url.href, origin: url.origin, search: url.search, pathname: url.pathname };
  const window = { location };
  const api = vm.runInNewContext(
    `${bundle}
    for (const [name, url] of ${JSON.stringify(saved)}) { _savedByName.set(name, url); _savedByNameLower.set(name.toLowerCase(), url); }
    ({normaliseSearchText, rankSearchEntries, renderNavbar, getUiConfig, _navSearchPages,
      _navSearchShortcuts, _navSearchTargetEntry, _navSearchTargetAllowed, _wireNavSearchResults})`,
    { window, location, document: { createElement: (tag) => new El(tag) }, URL, URLSearchParams, localStorage: undefined },
  );
  return { api, location };
}

const plain = (value) => JSON.parse(JSON.stringify(value));

test('search text ignores case, accents and punctuation', () => {
  const { api } = load();
  assert.equal(api.normaliseSearchText('  PESTLE(E) method '), 'pestle e method');
  assert.equal(api.normaliseSearchText('Policies & processes'), 'policies and processes');
  assert.equal(api.normaliseSearchText('Évaluation des Risques'), 'evaluation des risques');
  assert.equal(api.normaliseSearchText('Vendors / 3rd parties'), 'vendors 3rd parties');
  assert.equal(api.normaliseSearchText(null), '');
  // Only the start of a long value is read.
  assert.equal(api.normaliseSearchText('a'.repeat(5000)).length, 600);
});

const ENTRIES = [
  { label: 'Risks dashboard', detail: 'Risks', words: 'register', href: '/risks.html' },
  { label: 'PESTLE(E) method', detail: 'Risks', words: 'pestlee political environmental', href: '/risks.html?tab=pestle' },
  { label: 'Quizzes', detail: 'ISMS', words: 'training', href: '/quizzes.html' },
  { label: 'Policies & processes', detail: 'ISMS', words: 'documents procedures', href: '/isms.html?tab=documents' },
  { label: 'Audits', detail: '', words: '', href: '/audits.html' },
  { label: 'Audit', detail: '', words: 'trail', href: '/admin.html#audit' },
  { label: 'Plan audits', detail: '', words: '', href: '/plan.html' },
];

test('a query finds pages by the start of any word of their label, menu or other names', () => {
  const { api } = load();
  const labels = (q) => plain(api.rankSearchEntries(ENTRIES, q).map((entry) => entry.label));
  assert.deepEqual(labels('PESTLE'), ['PESTLE(E) method']);
  assert.deepEqual(labels('pestlee'), ['PESTLE(E) method']);
  assert.deepEqual(labels('documents'), ['Policies & processes']);
  assert.deepEqual(labels('quiz'), ['Quizzes']);
  assert.deepEqual(labels('isms quiz'), ['Quizzes']);
  // Risks finds the dashboard by its label and the PESTLE(E) page by its menu.
  assert.deepEqual(labels('risks'), ['Risks dashboard', 'PESTLE(E) method']);
  // The exact label first, then labels starting with the query, then labels
  // holding every word.
  assert.deepEqual(labels('audit'), ['Audit', 'Audits', 'Plan audits']);
  assert.deepEqual(labels('audits'), ['Audits', 'Plan audits']);
  // Every word must match somewhere; the middle of a word does not count.
  assert.deepEqual(labels('isk'), []);
  assert.deepEqual(labels('quiz audit'), []);
  assert.deepEqual(labels('  '), []);
  assert.deepEqual(labels('(&)'), ['Policies & processes']);
  assert.equal(api.rankSearchEntries(ENTRIES, 'a', 2).length, 2);
  assert.equal(api.rankSearchEntries(ENTRIES, 'a', -1).length, 0);
});

function navbar() {
  const toggle = (label, attrs = {}) =>
    h('a', { class: 'nav-link dropdown-toggle', href: '#', 'data-bs-toggle': 'dropdown', ...attrs }, label);
  return h(
    'div',
    { id: 'navbar' },
    h('a', { class: 'navbar-brand', href: '/' }, 'App'),
    h(
      'ul',
      { class: 'navbar-nav' },
      h('li', {}, h('a', { class: 'nav-link', href: '/controls.html?framework=F1', 'data-search-words': 'catalogue' }, 'Controls')),
      h('li', { hidden: '' }, h('a', { class: 'nav-link', href: '/clauses.html' }, 'Clauses')),
      h(
        'li',
        { class: 'dropdown' },
        toggle('Risks'),
        h(
          'ul',
          { class: 'dropdown-menu' },
          h('li', {}, h('a', { class: 'dropdown-item', href: '/risks.html' }, 'Risks dashboard')),
          h('li', { 'data-feature-hidden': '' }, h('a', { class: 'dropdown-item', href: '/mitigator.html' }, 'Mitigator')),
          h('li', {}, h('a', { class: 'dropdown-item', href: 'javascript:alert(1)' }, 'Script')),
          h('li', {}, h('a', { class: 'dropdown-item', href: 'https://evil.example/' }, 'Elsewhere')),
          h('li', {}, h('a', { class: 'dropdown-item', href: '/.//evil.example/x' }, 'Dots')),
          h('li', {}, h('a', { class: 'dropdown-item', href: '//evil.example/' }, 'Protocol relative')),
          h('li', {}, h('a', { class: 'dropdown-item', href: '/risks.html' }, 'Risks dashboard')),
          h('li', {}, h('a', { class: 'dropdown-item', href: '/empty.html' }, '   ')),
        ),
      ),
    ),
    h(
      'div',
      { class: 'dropdown', id: 'navBellWrap' },
      h('button', { 'data-bs-toggle': 'dropdown', title: 'Notifications' }, h('span', { class: 'badge' }, '4')),
      h(
        'ul',
        { class: 'dropdown-menu' },
        h('li', {}, h('a', { href: '/comments.html', 'data-search-label': 'Comments' }, 'Comments', h('span', { class: 'badge' }, '4'))),
      ),
    ),
    h('ul', { id: 'navShortcutsMenu' }, h('li', {}, h('a', { href: '/events.html?q=x' }, 'My shortcut'))),
  );
}

test('pages come from the rendered navbar, as each person sees it, and stay on the site', () => {
  const { api } = load();
  const cfg = api.getUiConfig({ search: { navigationSkip: '[hidden], [data-feature-hidden]' } });
  assert.deepEqual(plain(api._navSearchPages(navbar(), cfg)), [
    { kind: 'page', label: 'Controls', detail: '', words: 'catalogue', href: '/controls.html?framework=F1' },
    { kind: 'page', label: 'Risks dashboard', detail: 'Risks', words: '', href: '/risks.html' },
    { kind: 'page', label: 'Comments', detail: 'Notifications', words: '', href: '/comments.html' },
  ]);
  // The default skips hidden elements only.
  const labels = plain(api._navSearchPages(navbar(), api.getUiConfig()).map((page) => page.label));
  assert.deepEqual(labels, ['Controls', 'Risks dashboard', 'Mitigator', 'Comments']);
  // A selector the browser refuses lists nothing rather than everything.
  assert.deepEqual(plain(api._navSearchPages(navbar(), api.getUiConfig({ search: { navigationSkip: ':::' } }))), []);
  assert.deepEqual(plain(api._navSearchPages(null, cfg)), []);
});

test('saved shortcuts are listed with the address the shortcuts menu opens', () => {
  const { api } = load({
    saved: [
      ['Failed logins', '/events.html?q=failed'],
      ['Bad', 'javascript:alert(1)'],
      ['Docs', 'https://docs.example/a'],
    ],
  });
  assert.deepEqual(plain(api._navSearchShortcuts(api.getUiConfig())), [
    { kind: 'shortcut', label: 'Failed logins', detail: 'Shortcut', words: '', href: '/events.html?q=failed&framework=F1' },
    { kind: 'shortcut', label: 'Docs', detail: 'Shortcut', words: '', href: 'https://docs.example/a' },
  ]);
});

test('the application search entry carries the query as text and the framework', () => {
  const { api } = load();
  const cfg = api.getUiConfig({ search: { targetLabel: 'Search events for “{query}”' } });
  const entry = api._navSearchTargetEntry('$& <b>x</b> $1', cfg);
  assert.equal(entry.label, 'Search events for “$& <b>x</b> $1”');
  assert.equal(entry.kind, 'search');
  const target = new URL(entry.href, 'https://app.example');
  assert.equal(target.pathname, '/events.html');
  assert.equal(target.searchParams.get('q'), '$& <b>x</b> $1');
  assert.equal(target.searchParams.get('framework'), 'F1');
  assert.equal(api._navSearchTargetEntry('x', api.getUiConfig({ search: { targetLabel: '' } })).label, 'Search for “x”');
  const noFramework = api.getUiConfig({ framework: { enabled: false }, search: { targetPath: '', queryParam: '' } });
  assert.equal(api._navSearchTargetEntry('y', noFramework).href, '/?q=y');
});

test('the application search follows the flags links use', () => {
  const { api } = load();
  const cfg = api.getUiConfig({ search: { targetRequireAny: ['is_admin', 'can_view_events'] } });
  assert.equal(api._navSearchTargetAllowed(cfg, { can_view_events: true }), true);
  assert.equal(api._navSearchTargetAllowed(cfg, { can_view_risks: true }), false);
  assert.equal(api._navSearchTargetAllowed(api.getUiConfig(), {}), true);
  const all = api.getUiConfig({ search: { targetRequireAll: ['a', 'b'] } });
  assert.equal(api._navSearchTargetAllowed(all, { a: true }), false);
});

function widget(entries) {
  const { api } = load();
  const input = h('input');
  input.value = '';
  const list = h('ul');
  const status = h('div');
  const opened = [];
  const asked = [];
  const results = api._wireNavSearchResults(
    { input, list, status },
    (query) => {
      asked.push(query);
      return entries(query);
    },
    (href) => opened.push(href),
  );
  const type = (value) => {
    input.value = value;
    input.fire('input');
  };
  const key = (name) => input.fire('keydown', { key: name });
  const options = () => list.children.map((li) => [li.textContent, li.getAttribute('aria-selected')]);
  return { input, list, status, opened, asked, results, type, key, options };
}

const HOSTILE = '<img src=x onerror=alert(1)>';
const found = (query) => [
  { kind: 'page', label: `${HOSTILE} page`, detail: 'Risks', href: '/a' },
  { kind: 'shortcut', label: 'Shortcut', detail: '', href: '/b' },
  { kind: 'search', label: `Search for “${query}”`, detail: '', href: '/events.html?q=x' },
];

test('typing lists results as text, with the best one chosen', () => {
  const ui = widget(found);
  ui.type('  risk  ');
  assert.deepEqual(ui.asked, ['risk']);
  assert.deepEqual(ui.options(), [
    [`${HOSTILE} pageRisks`, 'true'],
    ['Shortcut', 'false'],
    ['Search for “risk”', 'false'],
  ]);
  const first = ui.list.children[0];
  assert.equal(first.getAttribute('role'), 'option');
  assert.equal(first.id, 'navSearchOption0');
  assert.ok(first.classList.contains('active'));
  // The label is a text node child; nothing was parsed as HTML.
  assert.equal(first.children[1].textContent, `${HOSTILE} page`);
  assert.equal(first.children[0].className, 'bi bi-box-arrow-in-right');
  assert.equal(ui.list.children[1].children[0].className, 'bi bi-bookmark-star');
  assert.equal(ui.list.children[2].children[0].className, 'bi bi-search');
  assert.equal(ui.list.hidden, false);
  assert.equal(ui.input.getAttribute('aria-expanded'), 'true');
  assert.equal(ui.input.getAttribute('aria-activedescendant'), 'navSearchOption0');
  // The search entry is not counted as a match.
  assert.equal(ui.status.textContent, '2 matches');
});

test('arrow keys move through the results and wrap; Enter opens the chosen one', () => {
  const ui = widget(found);
  ui.type('risk');
  assert.equal(ui.key('ArrowDown').defaultPrevented, true);
  assert.equal(ui.input.getAttribute('aria-activedescendant'), 'navSearchOption1');
  ui.key('ArrowDown');
  ui.key('ArrowDown');
  assert.equal(ui.input.getAttribute('aria-activedescendant'), 'navSearchOption0');
  ui.key('ArrowUp');
  assert.deepEqual(ui.options().map(([, selected]) => selected), ['false', 'false', 'true']);
  // Other keys are left to the box.
  assert.equal(ui.key('Enter').defaultPrevented, false);
  assert.equal(ui.results.submit('risk'), true);
  assert.deepEqual(ui.opened, ['/events.html?q=x']);
  assert.deepEqual(ui.asked, ['risk'], 'the list already drawn is used');
});

test('clicking a result opens it and keeps the focus in the box', () => {
  const ui = widget(found);
  ui.type('risk');
  assert.equal(ui.list.children[1].fire('mousedown').defaultPrevented, true);
  ui.list.children[1].fire('click');
  assert.deepEqual(ui.opened, ['/b']);
});

test('with nothing found the list closes and Enter is left to the dialog', () => {
  const ui = widget((query) => (query === 'one' ? [{ kind: 'page', label: 'One', href: '/one' }] : []));
  ui.type('one');
  assert.equal(ui.status.textContent, '1 match');
  ui.type('zzz');
  assert.equal(ui.list.children.length, 0);
  assert.equal(ui.list.hidden, true);
  assert.equal(ui.input.getAttribute('aria-expanded'), 'false');
  assert.equal(ui.input.getAttribute('aria-activedescendant'), null);
  assert.equal(ui.status.textContent, 'No matching pages or shortcuts');
  assert.equal(ui.key('ArrowDown').defaultPrevented, false);
  assert.equal(ui.results.submit('zzz'), false);
  // An empty box lists nothing and asks for nothing.
  ui.type('');
  assert.equal(ui.status.textContent, '');
  assert.deepEqual(ui.asked, ['one', 'zzz']);
  // A query the list was not drawn for, such as one filled in before the
  // dialog opened, is looked up when it is submitted.
  assert.equal(ui.results.submit('one'), true);
  assert.deepEqual(ui.opened, ['/one']);
});

test('with results the dialog is a combobox over a list, and names are escaped', () => {
  const { api } = load();
  const cfg = {
    links: [{ key: 'risks', label: 'Risks', href: '/risks.html', words: ['register', `"><script>${HOSTILE}`] }],
    nav: { extraHtml: '' },
    bell: {
      enabled: true,
      title: 'Notifications',
      items: [
        { label: 'Inbox', href: '/inbox.html' },
        { label: `Comments ${HOSTILE}`, href: '/comments.html', words: 'questions' },
      ],
    },
    search: {
      results: true,
      requireAny: [],
      placeholder: (me) => `Search ${me.user}`,
      help: () => `Find ${HOSTILE}`,
    },
  };
  const html = api.renderNavbar('', { user: 'u"x' }, cfg);
  assert.match(html, /id="navSearch" type="search" placeholder="Search u&quot;x"/);
  assert.match(html, /role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="navSearchResults" autocomplete="off"/);
  assert.doesNotMatch(html, /list="keenSavedSearches"/);
  assert.match(html, /<datalist id="keenSavedSearches"><\/datalist>/);
  assert.match(html, /<ul class="list-group mt-2 mosp-search-results" id="navSearchResults" role="listbox" aria-label="Search results" hidden><\/ul>/);
  assert.match(html, /id="navSearchStatus" role="status" aria-live="polite"/);
  assert.match(html, /<div class="form-text" id="navSearchHelp">Find &lt;img src=x onerror=alert\(1\)&gt;<\/div>/);
  assert.match(html, /data-search-words="register &quot;&gt;&lt;script&gt;&lt;img src=x onerror=alert\(1\)&gt;"/);
  assert.match(html, /data-search-label="Comments &lt;img src=x onerror=alert\(1\)&gt;" data-search-words="questions"/);
  assert.doesNotMatch(html, /<script>|<img src=x/);
  // A link without other names carries no attribute.
  const bare = api.renderNavbar('', { user: 'u' }, { ...cfg, links: [{ key: 'a', label: 'A', href: '/a', words: '  ' }] });
  assert.doesNotMatch(bare, /data-search-words="[^q]/);
  assert.match(api.renderNavbar('', { user: 'u' }, { ...cfg, search: { results: true, requireAny: [] } }), /Find a page or a saved shortcut\./);
});

test('without results the dialog keeps its saved-search list and wording', () => {
  const { api } = load();
  const html = api.renderNavbar('', { is_admin: true }, { nav: { extraHtml: '' }, bell: { enabled: false } });
  assert.match(html, /placeholder="Search events" aria-label="Search" aria-describedby="navSearchHelp" list="keenSavedSearches"/);
  assert.match(html, /Search evidence\/events, or type the name of a saved shortcut\./);
  assert.doesNotMatch(html, /navSearchResults|role="combobox"/);
  // Its default still asks for the events flags.
  assert.doesNotMatch(api.renderNavbar('', { user: 'u' }, { nav: { extraHtml: '' } }), /navSearchModal/);
});
