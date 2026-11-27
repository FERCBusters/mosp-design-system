import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const read = (name) => readFile(new URL(`../src/js/${name}`, import.meta.url), 'utf8');
const core = await read('00-core.js');
const source = await read('190-related-cards.js');

// Just enough DOM for the cards: nodes with classes, attributes, text and
// children, found again by class.
class Node {
  constructor() {
    this.children = [];
    this.parent = null;
  }
}
class Text extends Node {
  constructor(text) {
    super();
    this.text = text;
  }
  get textContent() {
    return this.text;
  }
  walk() {
    return [];
  }
}
class El extends Node {
  constructor(tag) {
    super();
    this.tagName = tag.toUpperCase();
    this.attrs = {};
    this.dataset = {};
    this.style = {};
    this.className = '';
    this.hidden = false;
    this.text = '';
    const el = this;
    const names = () => el.className.split(/\s+/).filter(Boolean);
    this.classList = {
      contains: (name) => names().includes(name),
      add: (name) => {
        if (!names().includes(name)) el.className = [...names(), name].join(' ');
      },
      toggle: (name, on) => {
        el.className = [...names().filter((n) => n !== name), ...(on ? [name] : [])].join(' ');
      },
    };
  }
  get id() {
    return this.attrs.id || '';
  }
  set id(value) {
    this.attrs.id = value;
  }
  get textContent() {
    return this.text + this.children.map((child) => child.textContent).join('');
  }
  set textContent(value) {
    this.text = String(value);
    this.children = [];
  }
  setAttribute(name, value) {
    this.attrs[name] = String(value);
  }
  getAttribute(name) {
    return name in this.attrs ? this.attrs[name] : null;
  }
  append(...nodes) {
    for (const node of nodes) {
      assert.ok(node instanceof Node, 'only nodes are appended');
      node.parent = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.text = '';
    this.append(...nodes);
  }
  walk() {
    return this.children.flatMap((child) => [child, ...child.walk()]);
  }
  all(selector) {
    const [tag, name] = selector.split('.');
    return this.walk().filter(
      (el) =>
        el instanceof El &&
        (!tag || el.tagName === tag.toUpperCase()) &&
        (!name || el.classList.contains(name)),
    );
  }
  querySelector(selector) {
    return this.all(selector)[0] || null;
  }
}

function page() {
  const document = {
    createElement: (tag) => new El(tag),
    createTextNode: (text) => new Text(text),
  };
  const api = vm.runInNewContext(
    `${core}\n${source}`.replace(/^export /gm, '') +
      '\n({relatedCard, relatedCards, updateRelatedCard})',
    { document, Node, URL },
  );
  return { ...api, document, el: (tag, text = '') => Object.assign(new El(tag), { text }) };
}

const HOSTILE = '<img src=x onerror="alert(1)">';
const cells = (card) =>
  card.all('tr').map((tr) => tr.children.map((cell) => cell.textContent));

test('a card has a heading, description, count and action around its content', () => {
  const { relatedCard } = page();
  const card = relatedCard({
    id: 'risksCard',
    title: 'Cross-referenced risks',
    description: 'Risks mapped to this control.',
    count: 0,
    action: { label: 'Open risks', href: '/risks.html' },
    empty: 'No risks mapped to this control.',
  });
  assert.equal(card.tagName, 'SECTION');
  assert.equal(card.className, 'card mosp-related-card');
  assert.equal(card.id, 'risksCard');
  assert.equal(card.querySelector('h3.mosp-related-card-title').textContent, 'Cross-referenced risks');
  assert.equal(card.querySelector('.small-muted').textContent, 'Risks mapped to this control.');
  const badge = card.querySelector('.mosp-related-card-count');
  assert.deepEqual([badge.textContent, badge.hidden], ['0', false]);
  const action = card.querySelector('a.btn');
  assert.deepEqual([action.textContent, action.getAttribute('href')], ['Open risks', '/risks.html']);
  const body = card.querySelector('.mosp-related-card-body');
  assert.equal(body.className, 'card-body mosp-related-card-body');
  assert.equal(body.querySelector('p.mosp-related-empty').textContent, 'No risks mapped to this control.');

  // Without the optional parts there is a title, no badge and a stock message.
  const bare = relatedCard({ title: 'Stories' });
  assert.equal(bare.id, '');
  assert.equal(bare.querySelector('.small-muted'), null);
  assert.equal(bare.querySelector('.mosp-related-card-count').hidden, true);
  assert.equal(bare.querySelector('a.btn'), null);
  assert.equal(bare.querySelector('.mosp-related-empty').textContent, 'Nothing is linked yet.');
  assert.equal(relatedCard().querySelector('.mosp-related-card-title').textContent, '');
});

test('a table is built from columns and rows, and makes its card full width', () => {
  const { relatedCard, updateRelatedCard, el } = page();
  const pill = el('span', 'High');
  const card = relatedCard({
    title: 'Risks',
    table: {
      columns: ['Asset', { label: 'Risk', width: '80px', align: 'end' }, { label: 'Owner', width: 'auto;color:red' }],
      rows: [
        [{ text: 'Payroll', href: '/risk.html?id=1', detail: 'Outage' }, 12, pill],
        [['Laptops', ' ', { text: 'open', href: 'https://example.org/x', newTab: true }], null, ''],
      ],
    },
  });
  assert.equal(card.querySelector('table').className, 'table table-sm align-middle mb-0 mosp-related-table');
  assert.deepEqual(cells(card), [
    ['Asset', 'Risk', 'Owner'],
    ['PayrollOutage', '12', 'High'],
    ['Laptops open', '', ''],
  ]);
  const heads = card.all('th');
  assert.ok(heads.every((th) => th.getAttribute('scope') === 'col'));
  // A width is a plain length; anything else is not applied.
  assert.deepEqual(heads.map((th) => th.style.width), [undefined, '80px', undefined]);
  assert.ok(heads[1].classList.contains('text-end'));
  const [first, second] = card.all('tr').slice(1);
  assert.ok(first.children[1].classList.contains('text-end'));
  assert.ok(!first.children[0].classList.contains('text-end'));
  const link = first.querySelector('a.mosp-related-link');
  assert.deepEqual([link.getAttribute('href'), link.getAttribute('target')], ['/risk.html?id=1', null]);
  assert.equal(first.querySelector('.mosp-related-detail').textContent, 'Outage');
  assert.equal(first.children[2].children[0], pill, 'an element the page built is used as it is');
  const outside = second.querySelector('a');
  assert.deepEqual(
    [outside.getAttribute('href'), outside.getAttribute('target'), outside.getAttribute('rel')],
    ['https://example.org/x', '_blank', 'noopener noreferrer'],
  );
  assert.ok(card.classList.contains('mosp-related-card-wide'));

  // Emptied, it says so and gives the width back; a count can be withdrawn.
  updateRelatedCard(card, { count: 3 });
  assert.equal(card.querySelector('.mosp-related-card-count').textContent, '3');
  assert.ok(card.querySelector('table'), 'a count alone leaves the content');
  updateRelatedCard(card, { table: { columns: ['Asset'], rows: [] }, empty: 'None now.', count: null });
  assert.equal(card.querySelector('table'), null);
  assert.equal(card.querySelector('.mosp-related-empty').textContent, 'None now.');
  assert.ok(!card.classList.contains('mosp-related-card-wide'));
  assert.equal(card.querySelector('.mosp-related-card-count').hidden, true);

  // The page can fix the width either way.
  const narrow = relatedCard({ title: 'T', wide: false, table: { columns: ['A'], rows: [['x']] } });
  assert.ok(!narrow.classList.contains('mosp-related-card-wide'));
  const wide = relatedCard({ title: 'T', wide: true });
  updateRelatedCard(wide, { empty: 'Still nothing.' });
  assert.ok(wide.classList.contains('mosp-related-card-wide'));
});

test('a list of links carries each item’s detail and its own action', () => {
  const { relatedCard, el } = page();
  const unlink = el('button', 'Unlink');
  const card = relatedCard({
    title: 'Documents',
    links: [
      { text: 'Backup policy', href: '/isms-document.html?id=1', detail: 'policy', action: unlink },
      { text: 'Retention', href: '/isms-document.html?id=2', newTab: true },
    ],
  });
  const items = card.all('li.mosp-related-list-item');
  assert.deepEqual(items.map((li) => li.textContent), ['Backup policypolicyUnlink', 'Retention']);
  assert.equal(items[0].children[1], unlink);
  assert.equal(items[1].querySelector('a').getAttribute('target'), '_blank');
  // A list does not need the full width.
  assert.ok(!card.classList.contains('mosp-related-card-wide'));
});

test('text is written as text and an unsafe address links nowhere', () => {
  const { relatedCard } = page();
  const addresses = [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '//evil.example/phish',
    '/\\evil.example',
    'vbscript:x',
    ' ',
  ];
  const card = relatedCard({
    title: HOSTILE,
    description: HOSTILE,
    count: HOSTILE,
    action: { label: HOSTILE, href: 'javascript:alert(1)' },
    table: {
      columns: [HOSTILE, { label: HOSTILE, width: '1px;background:url(//evil.example)' }],
      rows: [
        [HOSTILE, { text: HOSTILE, href: 'javascript:alert(1)', detail: HOSTILE }],
        ...addresses.map((href) => ['x', { text: 'link', href }]),
      ],
    },
  });
  // No element was made from any of the text.
  assert.equal(card.all('img').length, 0);
  assert.equal(card.all('script').length, 0);
  assert.equal(card.querySelector('.mosp-related-card-title').textContent, HOSTILE);
  assert.equal(card.querySelector('.mosp-related-card-count').textContent, HOSTILE);
  assert.equal(cells(card)[1][0], HOSTILE);
  // No link carries an unsafe address: the text stands alone, and an action
  // with one is left out.
  assert.equal(card.all('a').length, 0);
  assert.equal(card.all('span.mosp-related-link').length, 1 + addresses.length);
  assert.ok(card.all('th').every((th) => th.style.width === undefined));

  // The same holds in a list, for an id and for a message.
  const listed = relatedCard({
    id: 'x" onmouseover="alert(1)',
    title: 'T',
    links: [{ text: HOSTILE, href: 'javascript:alert(1)', detail: HOSTILE }],
  });
  assert.equal(listed.id, '');
  assert.equal(listed.all('a').length + listed.all('img').length, 0);
  assert.equal(relatedCard({ empty: HOSTILE }).all('img').length, 0);
});

test('markup is taken only as an element the page built, never as a string', () => {
  const { relatedCard, relatedCards, updateRelatedCard, el } = page();
  const form = el('form');
  const card = relatedCard({ title: 'Admin', body: form, wide: true });
  assert.equal(card.querySelector('.mosp-related-card-body').children[0], form);
  const button = el('button', 'Edit');
  assert.equal(relatedCard({ title: 'T', action: button }).querySelector('.mosp-related-card-tools').children[1], button);

  const refused = /must be a DOM node/;
  assert.throws(() => relatedCard({ title: 'T', body: HOSTILE }), refused);
  assert.throws(() => relatedCard({ title: 'T', body: { innerHTML: HOSTILE } }), refused);
  assert.throws(() => updateRelatedCard(card, { body: '<b>x</b>' }), refused);
  assert.throws(() => relatedCard({ title: 'T', links: [{ text: 'x', action: '<button>' }] }), refused);
  assert.throws(() => relatedCards(['<section>']), refused);
  assert.throws(() => relatedCards([], '#host'), refused);
  // The refused body left the card as it was.
  assert.equal(card.querySelector('.mosp-related-card-body').children[0], form);
});

test('a group lays its cards out together, in a new element or one given', () => {
  const { relatedCard, relatedCards, el } = page();
  const [a, b] = [relatedCard({ title: 'A' }), relatedCard({ title: 'B' })];
  const group = relatedCards([a, b]);
  assert.equal(group.className, 'mosp-related-cards');
  assert.deepEqual(group.children, [a, b]);
  const host = Object.assign(el('div'), { className: 'mb-3' });
  host.append(el('p', 'Loading'));
  assert.equal(relatedCards([b], host), host);
  assert.equal(host.className, 'mb-3 mosp-related-cards');
  assert.deepEqual(host.children, [b]);
  assert.deepEqual(relatedCards().children, []);
});
