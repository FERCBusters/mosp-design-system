import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/js/180-multi-select.js', import.meta.url), 'utf8');

// Just enough DOM for the picker: elements with attributes, classes, children,
// listeners and the few selectors the picker asks for.
class El {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.doc = doc;
    this.attrs = {};
    this.children = [];
    this.listeners = {};
    this.parent = null;
    this.text = '';
    this.dataset = {};
    this.className = '';
    this.disabled = false;
    this.selected = false;
    this.title = '';
    this.value = '';
    const el = this;
    this.classList = {
      add: (name) => {
        if (!el.classList.contains(name)) el.className = `${el.className} ${name}`.trim();
      },
      remove: (name) => {
        el.className = el.className.split(/\s+/).filter((n) => n !== name).join(' ');
      },
      contains: (name) => el.className.split(/\s+/).includes(name),
    };
  }
  get textContent() {
    return this.text + this.children.map((child) => child.textContent).join('');
  }
  set textContent(value) {
    this.text = String(value);
    this.children = [];
  }
  get id() { return this.attrs.id || ''; }
  set id(value) { this.attrs.id = value; }
  get options() { return this.children.filter((child) => child.tagName === 'OPTION'); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; }
  append(...nodes) {
    for (const node of nodes) {
      node.parent = this;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.text = '';
    this.append(...nodes);
  }
  insertAdjacentElement(where, node) {
    assert.equal(where, 'afterend');
    node.parent = this.parent;
    this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, node);
  }
  remove() {
    this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
  }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  removeEventListener(type, fn) {
    this.listeners[type] = (this.listeners[type] || []).filter((known) => known !== fn);
  }
  dispatchEvent(event) {
    event.target = this;
    for (const fn of this.listeners[event.type] || []) fn(event);
    return !event.defaultPrevented;
  }
  walk() { return this.children.flatMap((child) => [child, ...child.walk()]); }
  contains(node) { return node === this || this.walk().includes(node); }
  querySelectorAll(selector) {
    if (selector === 'input') return this.walk().filter((el) => el.tagName === 'INPUT');
    if (selector === 'input, select')
      return this.walk().filter((el) => el.tagName === 'INPUT' || el.tagName === 'SELECT');
    if (selector === 'select[multiple]')
      return this.walk().filter((el) => el.tagName === 'SELECT' && el.multiple);
    throw new Error('Unsupported selector ' + selector);
  }
  matches(selector) {
    assert.equal(selector, ':disabled');
    // As in a browser: a control inside a disabled fieldset is disabled.
    for (let el = this; el; el = el.parent)
      if (el.disabled && (el === this || el.tagName === 'FIELDSET')) return true;
    return false;
  }
  focus() { this.doc.activeElement = this; }
}

class FakeEvent {
  constructor(type, init = {}) {
    Object.assign(this, { type, bubbles: false, defaultPrevented: false }, init);
  }
  preventDefault() { this.defaultPrevented = true; }
}

function page({ withObserver = true } = {}) {
  const observers = [];
  const document = {
    activeElement: null,
    createElement: (tag) => new El(tag, document),
    querySelector(selector) {
      const wanted = /^label\[for="(.*)"\]$/.exec(selector)[1].replace(/\\/g, '');
      return document.body.walk().find((el) => el.tagName === 'LABEL' && el.attrs.for === wanted) || null;
    },
    querySelectorAll: (selector) => document.body.querySelectorAll(selector),
  };
  document.body = new El('body', document);
  class Observer {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe(target, options) { Object.assign(this, { target, options, live: true }); }
    disconnect() { this.live = false; }
  }
  const timers = [];
  const context = {
    document,
    Event: FakeEvent,
    CSS: { escape: (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, (c) => '\\' + c) },
    setTimeout: (fn) => timers.push(fn),
    ...(withObserver ? { MutationObserver: Observer } : {}),
  };
  const api = vm.runInNewContext(
    source.replace(/^export /gm, '') +
      '\n({enhanceMultiSelect, enhanceMultiSelects, refreshMultiSelect, multiSelectMatches, MULTI_SELECT_MAX_ROWS})',
    context,
  );
  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'text') node.text = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key === 'attrs') Object.assign(node.attrs, value);
      else node[key] = value;
    }
    node.append(...children);
    return node;
  };
  const option = (value, text, props = {}) => el('option', { value, text, ...props });
  return { api, document, observers, timers, el, option };
}

function controls({ options, selectProps = {}, withLabel = true, ...setup } = {}) {
  const ui = page(setup);
  const select = ui.el(
    'select',
    { id: 'controls', multiple: true, ...selectProps },
    ...(options || [
      ui.option('', 'Choose'),
      ui.option('c1', 'A.5.1 Policies <b>for</b> security', { title: 'Management direction' }),
      ui.option('c2', 'A.5.15 Access control', { selected: true, dataset: { badge: 'out of scope' } }),
      ui.option('c3', 'A.8.13 Backup'),
    ]),
  );
  const label = ui.el('label', { text: ' Controls ', attrs: { for: 'controls' } });
  const form = ui.el('form', {}, ...(withLabel ? [label] : []), select);
  select.form = form;
  ui.document.body.append(form);
  const picker = ui.api.enhanceMultiSelect(select);
  const [search, list, chosen] = picker.element.children;
  const changes = [];
  select.addEventListener('change', (event) => changes.push(event.bubbles));
  const rows = () => list.children.map((row) => row.textContent);
  const boxes = () => list.querySelectorAll('input');
  const chips = () =>
    chosen.children
      .filter((chip) => chip.classList.contains('mosp-picker-chip'))
      .map((chip) => chip.children[0].textContent);
  const clear = () => chosen.children.find((el) => el.classList.contains('mosp-picker-clear'));
  const type = (value) => {
    search.value = value;
    search.dispatchEvent(new FakeEvent('input'));
  };
  const key = (name) => {
    const event = new FakeEvent('keydown', { key: name });
    search.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const tick = (value, on = true) => {
    const box = boxes().find((input) => input.value === value);
    // As in a browser, the box a person ticks has the keyboard.
    box.focus();
    box.checked = on;
    box.dispatchEvent(new FakeEvent('change'));
  };
  const values = () => select.options.filter((o) => o.selected).map((o) => o.value);
  return { ...ui, select, label, form, picker, search, list, chosen, changes, rows, boxes, chips, clear, type, key, tick, values };
}

test('a multiple select becomes a search box, a list to browse and chips for what is chosen', () => {
  const ui = controls();
  assert.ok(ui.select.classList.contains('keen-multiselect-native-hidden'));
  assert.equal(ui.form.children[2], ui.picker.element, 'the picker follows its select');
  assert.equal(ui.picker.element.attrs['aria-label'], 'Controls');
  assert.equal(ui.search.type, 'search');
  assert.equal(ui.search.attrs['aria-label'], 'Search Controls');
  // The visible label now names the search box.
  assert.equal(ui.label.attrs.for, ui.search.id);
  assert.match(ui.search.id, /^controls-search-\d+$/);
  assert.ok(ui.list.classList.contains('keen-multiselect-wrap'), 'the list scrolls in its own box');
  // The placeholder option without a value is not offered.
  assert.deepEqual(ui.rows(), [
    'A.5.1 Policies <b>for</b> security',
    'A.5.15 Access controlout of scope',
    'A.8.13 Backup',
  ]);
  assert.equal(ui.list.children[0].title, 'Management direction');
  assert.equal(ui.list.children[0].children.length, 2);
  assert.equal(ui.list.children[1].children[2].className, 'badge text-bg-secondary');
  assert.deepEqual(ui.boxes().map((box) => [box.value, box.checked, box.disabled]), [
    ['c1', false, false],
    ['c2', true, false],
    ['c3', false, false],
  ]);
  assert.equal(ui.chosen.attrs['aria-live'], 'polite');
  assert.equal(ui.chosen.children[0].textContent, '1 selected:');
  assert.deepEqual(ui.chips(), ['A.5.15 Access control']);
  assert.equal(ui.chosen.children[1].children[1].attrs['aria-label'], 'Remove A.5.15 Access control');
  assert.equal(ui.chosen.children[1].children[1].type, 'button');
  // Enhancing again returns the same picker and adds nothing.
  assert.equal(ui.api.enhanceMultiSelect(ui.select), ui.picker);
  assert.equal(ui.form.children.length, 3);
});

test('ticking and removing change the select and tell the page', () => {
  const ui = controls();
  ui.tick('c3');
  assert.deepEqual(ui.values(), ['c2', 'c3']);
  assert.deepEqual(ui.chips(), ['A.5.15 Access control', 'A.8.13 Backup']);
  assert.equal(ui.chosen.children[0].textContent, '2 selected:');
  assert.deepEqual(ui.changes, [true], 'a bubbling change event');
  // The list was redrawn; the keyboard stays on the entry just ticked.
  assert.equal(ui.document.activeElement, ui.boxes()[2]);
  assert.equal(ui.document.activeElement.value, 'c3');
  ui.tick('c2', false);
  assert.deepEqual(ui.values(), ['c3']);
  ui.chosen.children[1].children[1].dispatchEvent(new FakeEvent('click'));
  assert.deepEqual(ui.values(), []);
  assert.equal(ui.chosen.textContent, 'None selected.');
  assert.deepEqual(ui.boxes().map((box) => box.checked), [false, false, false]);
  assert.equal(ui.changes.length, 3);
});

test('typing narrows the list by text or title, and Enter adds the only match', () => {
  const ui = controls();
  ui.type('  BACKUP ');
  assert.deepEqual(ui.rows(), ['A.8.13 Backup']);
  ui.type('management');
  assert.deepEqual(ui.rows(), ['A.5.1 Policies <b>for</b> security'], 'the title is searched');
  ui.type('zzz');
  assert.deepEqual(ui.rows(), ['No matches.']);
  assert.equal(ui.key('Enter'), true, 'Enter never submits the form');
  assert.deepEqual(ui.values(), ['c2']);
  // Several matches: Enter adds none of them.
  ui.type('a.5');
  assert.equal(ui.rows().length, 2);
  assert.equal(ui.key('Enter'), true);
  assert.deepEqual(ui.values(), ['c2']);
  assert.equal(ui.search.value, 'a.5');
  // One match: Enter adds it and clears the search for the next.
  ui.type('8.13');
  assert.equal(ui.key('Enter'), true);
  assert.deepEqual(ui.values(), ['c2', 'c3']);
  assert.equal(ui.search.value, '');
  assert.equal(ui.rows().length, 3);
  assert.equal(ui.changes.length, 1);
  // Enter on an empty search does nothing, and other keys are left alone.
  assert.equal(ui.key('Enter'), true);
  assert.equal(ui.key('a'), false);
  assert.equal(ui.changes.length, 1);
  // What is chosen stays chosen while the search hides it.
  ui.type('policies');
  assert.deepEqual(ui.chips(), ['A.5.15 Access control', 'A.8.13 Backup']);
});

test('the picker follows options the page replaces and selections it sets', () => {
  const ui = controls();
  const [observer] = ui.observers;
  assert.equal(observer.target, ui.select);
  assert.equal(
    JSON.stringify(observer.options),
    '{"childList":true,"subtree":true,"attributes":true,"attributeFilter":["disabled","data-picker-extra"]}',
  );
  ui.select.replaceChildren(ui.option('k1', '4.1 Context', { selected: true }), ui.option('k2', '9.2 Audit'));
  observer.callback();
  assert.deepEqual(ui.rows(), ['4.1 Context', '9.2 Audit']);
  assert.deepEqual(ui.chips(), ['4.1 Context']);
  // A selection set from code shows after refreshMultiSelect.
  ui.select.options[1].selected = true;
  assert.deepEqual(ui.chips(), ['4.1 Context']);
  ui.api.refreshMultiSelect(ui.select);
  assert.deepEqual(ui.chips(), ['4.1 Context', '9.2 Audit']);
  // The page's own change event redraws too.
  ui.select.options[0].selected = false;
  ui.select.dispatchEvent(new FakeEvent('change'));
  assert.deepEqual(ui.chips(), ['9.2 Audit']);
  // A form reset is followed once the options are restored.
  ui.form.dispatchEvent(new FakeEvent('reset'));
  ui.select.options[1].selected = false;
  assert.deepEqual(ui.chips(), ['9.2 Audit']);
  ui.timers.shift()();
  assert.deepEqual(ui.chips(), []);
  ui.select.replaceChildren();
  observer.callback();
  assert.deepEqual(ui.rows(), ['Nothing to choose from.']);
  // A select without a picker is left alone.
  ui.api.refreshMultiSelect(ui.el('select', { multiple: true }));
});

test('a disabled select, fieldset or option cannot be changed', () => {
  const ui = controls();
  ui.select.disabled = true;
  ui.observers[0].callback();
  assert.equal(ui.search.disabled, true);
  assert.ok(ui.boxes().every((box) => box.disabled));
  assert.deepEqual(ui.chips(), ['A.5.15 Access control']);
  assert.equal(ui.chosen.children[1].children.length, 1, 'no remove button');
  ui.select.disabled = false;
  ui.picker.refresh();
  assert.equal(ui.search.disabled, false);
  assert.equal(ui.chosen.children[1].children.length, 2);

  const inFieldset = page();
  const select = inFieldset.el('select', { multiple: true }, inFieldset.option('a', 'Alpha'));
  inFieldset.document.body.append(inFieldset.el('fieldset', { disabled: true }, select));
  const picker = inFieldset.api.enhanceMultiSelect(select, { label: 'Letters' });
  assert.equal(picker.element.attrs['aria-label'], 'Letters');
  assert.equal(picker.element.children[0].disabled, true);
  assert.match(picker.element.children[0].id, /^multi-select-search-\d+$/);

  // A disabled option is shown but cannot be ticked or added with Enter.
  const partial = controls({
    options: [page().option('a', 'Alpha', { disabled: true }), page().option('b', 'Beta')],
  });
  assert.deepEqual(partial.boxes().map((box) => box.disabled), [true, false]);
  partial.type('alpha');
  partial.key('Enter');
  assert.deepEqual(partial.values(), []);
});

test('a long list draws its first rows and asks for a search', () => {
  const many = Array.from({ length: 405 }, (_, i) => page().option(`v${i}`, `Entry ${i}`));
  many[404].selected = true;
  const ui = controls({ options: many });
  assert.equal(ui.api.MULTI_SELECT_MAX_ROWS, 400);
  assert.equal(ui.boxes().length, 400);
  assert.equal(
    ui.list.children.at(-1).textContent,
    'Showing the first 400 of 405. Search to narrow the list.',
  );
  assert.deepEqual(ui.chips(), ['Entry 404'], 'a choice beyond the rows drawn is still shown');
  ui.type('entry 404');
  assert.deepEqual(ui.rows(), ['Entry 404']);
});

test('names fall back to aria-label, and destroy restores the native select', () => {
  const ui = controls({ withLabel: false, selectProps: { attrs: { id: 'controls', 'aria-label': 'Owners' } } });
  assert.equal(ui.picker.element.attrs['aria-label'], 'Owners');
  const bare = controls({ withLabel: false });
  assert.equal(bare.picker.element.attrs['aria-label'], 'Options');

  const labelled = controls();
  labelled.picker.destroy();
  assert.equal(labelled.form.children.length, 2);
  assert.ok(!labelled.select.classList.contains('keen-multiselect-native-hidden'));
  assert.equal(labelled.label.attrs.for, 'controls');
  assert.equal(labelled.observers[0].live, false);
  assert.deepEqual(labelled.select.listeners.change.length, 1, 'only the test still listens');
  assert.deepEqual(labelled.form.listeners.reset, []);
  // It can be enhanced afresh.
  assert.notEqual(labelled.api.enhanceMultiSelect(labelled.select), labelled.picker);
  bare.picker.destroy();
});

test('pickers work without MutationObserver or a form, and only for multiple selects', () => {
  const ui = page({ withObserver: false });
  const select = ui.el('select', { multiple: true }, ui.option('a', 'Alpha'));
  ui.document.body.append(select);
  const picker = ui.api.enhanceMultiSelect(select);
  assert.deepEqual(ui.observers, []);
  picker.refresh();
  picker.destroy();
  assert.equal(ui.api.enhanceMultiSelect(null), null);
  assert.equal(ui.api.enhanceMultiSelect(ui.el('select', { multiple: false })), null);
});

test('enhanceMultiSelects takes every multiple select except those that opt out', () => {
  const ui = page();
  const first = ui.el('select', { id: 'a', multiple: true });
  const off = ui.el('select', { id: 'b', multiple: true, dataset: { picker: 'off' } });
  const single = ui.el('select', { id: 'c', multiple: false });
  const nested = ui.el('select', { id: 'd', multiple: true });
  const section = ui.el('section', {}, nested);
  ui.document.body.append(first, off, single, section);
  const made = ui.api.enhanceMultiSelects(section);
  assert.equal(made.length, 1);
  assert.equal(section.children[1], made[0].element);
  assert.equal(ui.api.enhanceMultiSelects().length, 2, 'the whole document by default');
  assert.ok(first.classList.contains('keen-multiselect-native-hidden'));
  assert.ok(!off.classList.contains('keen-multiselect-native-hidden'));
  assert.ok(!single.classList.contains('keen-multiselect-native-hidden'));
});

test('multiSelectMatches compares text and title without case', () => {
  const { api } = page();
  assert.equal(api.multiSelectMatches({ textContent: 'A.1' }, ''), true);
  assert.equal(api.multiSelectMatches({ textContent: 'Backup' }, 'back'), true);
  assert.equal(api.multiSelectMatches({ textContent: 'A.1', title: 'Restore' }, 'restore'), true);
  assert.equal(api.multiSelectMatches({ textContent: 'A.1' }, 'undefined'), false);
  assert.equal(api.multiSelectMatches({}, 'x'), false);
});

// --- A value of its own for each choice ------------------------------------------

const RELEVANCE = JSON.stringify({
  label: 'Relevance',
  choices: [['high', 'High'], ['medium', 'Medium <b>'], ['low', 'Low']],
  default: 'medium',
});

function relevance(extra = RELEVANCE, setup = {}) {
  const ui = controls({ selectProps: { dataset: { pickerExtra: extra } }, ...setup });
  const line = (i) => ui.list.children[i];
  const value = (i) => line(i).children[1];
  const setValue = (i, to) => {
    value(i).value = to;
    value(i).dispatchEvent(new FakeEvent('change'));
  };
  const extras = () => ui.select.options.map((o) => o.dataset.extra || '');
  return { ...ui, line, value, setValue, extras };
}

test('each row can carry a value of its own beside its tick box', () => {
  const ui = relevance();
  assert.equal(ui.line(0).className, 'mosp-picker-row');
  assert.equal(ui.line(0).children[0].className, 'keen-ms-option', 'the label holds the tick box only');
  assert.equal(ui.value(0).tagName, 'SELECT');
  assert.equal(ui.value(0).attrs['aria-label'], 'Relevance of A.5.1 Policies <b>for</b> security');
  assert.deepEqual(
    ui.value(0).children.map((choice) => [choice.value, choice.textContent]),
    [['high', 'High'], ['medium', 'Medium <b>'], ['low', 'Low']],
  );
  // An unticked row shows the default and cannot be changed; a ticked one can.
  assert.deepEqual([0, 1, 2].map((i) => [ui.value(i).value, ui.value(i).disabled]), [
    ['medium', true],
    ['medium', false],
    ['medium', true],
  ]);
  // The chip names the value after the entry.
  assert.deepEqual(ui.chips(), ['A.5.15 Access control · Medium <b>']);
  assert.equal(ui.chosen.children[1].children[1].attrs['aria-label'], 'Remove A.5.15 Access control');

  // Ticking gives the option the default as its own value.
  ui.tick('c3');
  assert.deepEqual(ui.extras(), ['', '', '', 'medium']);
  assert.equal(ui.value(2).disabled, false);
  // Changing a value keeps it on the option, updates the chip and tells the page.
  const row = ui.line(2);
  ui.setValue(2, 'high');
  assert.equal(ui.select.options[3].dataset.extra, 'high');
  assert.deepEqual(ui.chips(), ['A.5.15 Access control · Medium <b>', 'A.8.13 Backup · High']);
  assert.deepEqual(ui.changes, [true, true]);
  assert.equal(ui.line(2), row, 'the list is not redrawn, so the keyboard stays on the value');
  // Unticking keeps the value for a later tick.
  ui.tick('c3', false);
  assert.equal(ui.value(2).value, 'high');
  assert.equal(ui.value(2).disabled, true);
  ui.tick('c3');
  assert.equal(ui.select.options[3].dataset.extra, 'high');
});

test('values the page set are shown, and unknown ones fall back to the default', () => {
  const ui = relevance(RELEVANCE, {
    options: [
      page().option('a', 'Alpha', { selected: true, dataset: { extra: 'low' } }),
      page().option('b', 'Beta', { selected: true, dataset: { extra: 'gone' } }),
      page().option('c', 'Gamma', { selected: true, disabled: true }),
    ],
  });
  assert.deepEqual([0, 1, 2].map((i) => ui.value(i).value), ['low', 'medium', 'medium']);
  assert.deepEqual(ui.chips(), ['Alpha · Low', 'Beta · Medium <b>', 'Gamma · Medium <b>']);
  assert.equal(ui.value(2).disabled, true, 'a disabled option keeps its value fixed');
  // A disabled select shows values without taking changes.
  ui.select.disabled = true;
  ui.picker.refresh();
  assert.ok([0, 1, 2].every((i) => ui.value(i).disabled));
  // A selection and value set from code show after a refresh.
  ui.select.disabled = false;
  ui.select.options[0].dataset.extra = 'high';
  ui.api.refreshMultiSelect(ui.select);
  assert.deepEqual(ui.chips()[0], 'Alpha · High');
});

test('the description of the value is read each time, and a bad one means no value', () => {
  const ui = relevance(JSON.stringify({ choices: [['y', 'Yes'], ['n', 'No']], default: 'zzz' }));
  // No label: a generic one; an unknown default: the first choice.
  assert.equal(ui.value(0).attrs['aria-label'], 'Value of A.5.1 Policies <b>for</b> security');
  assert.equal(ui.value(0).value, 'y');
  for (const bad of ['{not json', 'null', '{"choices":[]}', '{"choices":"x"}', '{"choices":[["only-one"]]}', '']) {
    ui.select.dataset.pickerExtra = bad;
    ui.observers[0].callback();
    assert.equal(ui.line(0).className, 'keen-ms-option', bad);
    assert.deepEqual(ui.chips(), ['A.5.15 Access control'], bad);
  }
  // Ticking without a description sets no value.
  ui.tick('c1');
  assert.equal(ui.select.options[1].dataset.extra, undefined);
  // The description can arrive later.
  ui.select.dataset.pickerExtra = RELEVANCE;
  ui.observers[0].callback();
  assert.equal(ui.value(0).value, 'medium');
});

test("the picker's own change event does not redraw the list, a page's does", () => {
  const ui = relevance();
  const before = ui.line(0);
  ui.setValue(1, 'low');
  assert.equal(ui.line(0), before);
  ui.select.dispatchEvent(new FakeEvent('change'));
  assert.notEqual(ui.line(0), before);
  // A listener that throws does not leave the picker deaf to later changes.
  ui.select.addEventListener('change', () => {
    throw new Error('page listener failed');
  });
  assert.throws(() => ui.setValue(1, 'high'), /page listener failed/);
  ui.select.listeners.change.pop();
  const again = ui.line(0);
  ui.select.dispatchEvent(new FakeEvent('change'));
  assert.notEqual(ui.line(0), again);
});

test('Deselect all clears the choice in one action', () => {
  const ui = controls();
  ui.tick('c1');
  ui.tick('c3');
  ui.type('backup');
  assert.equal(ui.clear().textContent, 'Deselect all');
  assert.equal(ui.clear().type, 'button');
  assert.equal(ui.chosen.children.at(-1), ui.clear(), 'after the chips');
  const before = ui.changes.length;
  ui.clear().dispatchEvent(new FakeEvent('click'));
  assert.deepEqual(ui.values(), [], 'entries the search hides are cleared too');
  assert.equal(ui.chosen.textContent, 'None selected.');
  assert.equal(ui.clear(), undefined, 'nothing left to clear');
  assert.equal(ui.changes.length, before + 1, 'the page hears one change');
  assert.equal(ui.document.activeElement, ui.search);
  assert.equal(ui.search.value, 'backup', 'the search is kept');
});

test('Deselect all leaves disabled options chosen and is absent from a disabled picker', () => {
  const ui = controls({
    options: [
      page().option('a', 'Alpha', { selected: true, disabled: true }),
      page().option('b', 'Beta', { selected: true }),
    ],
  });
  ui.clear().dispatchEvent(new FakeEvent('click'));
  assert.deepEqual(ui.values(), ['a']);
  assert.equal(ui.clear(), undefined, 'only a fixed choice is left');
  const locked = controls({ selectProps: { disabled: true } });
  assert.deepEqual(locked.chips(), ['A.5.15 Access control']);
  assert.equal(locked.clear(), undefined);
});

test('a redraw keeps the keyboard on the same tick box or value', () => {
  const ui = relevance();
  // On a value: the page redraws after its own change, and focus stays put.
  ui.value(1).focus();
  ui.api.refreshMultiSelect(ui.select);
  assert.equal(ui.document.activeElement, ui.value(1));
  assert.equal(ui.document.activeElement.tagName, 'SELECT');
  // On a tick box.
  ui.boxes()[2].focus();
  ui.picker.refresh();
  assert.equal(ui.document.activeElement, ui.boxes()[2]);
  // An entry the search now hides cannot keep it; nothing else takes it.
  const gone = ui.boxes()[0];
  gone.focus();
  ui.type('backup');
  assert.equal(ui.document.activeElement, gone);
  // Focus elsewhere on the page is left alone.
  ui.search.focus();
  ui.picker.refresh();
  assert.equal(ui.document.activeElement, ui.search);
  const outside = ui.el('input', { dataset: { pickerFor: 'c1' } });
  ui.document.body.append(outside);
  outside.focus();
  ui.picker.refresh();
  assert.equal(ui.document.activeElement, outside);
});
