// The folder tree: exploring it with the mouse and the keyboard, creating,
// renaming, moving and deleting folders in place, and filing items by
// dragging them onto a folder or through the Move dialog. The source answers
// as an application's API would and the tree reloads after each change.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const source = await readFile(new URL('../src/js/200-folder-tree.js', import.meta.url), 'utf8');

const hostile = '<img src=x onerror=alert(1)>';
const folder = (id, name, parent_id = null) => ({ id, name, parent_id });
// Governance › Policies › Standards, and People beside Governance.
const tree = () => [
  folder('f1', 'Governance'),
  folder('f2', 'Policies', 'f1'),
  folder('f3', 'Standards', 'f2'),
  folder('f4', 'People'),
];
const docs = () => [
  { id: 'd1', name: 'Access policy', folder_id: 'f2' },
  { id: 'd2', name: 'Backup process', folder_id: null },
  { id: 'd3', name: `${hostile}Screening`, folder_id: 'f4' },
];

// Values built in the page's realm, compared as plain data.
const plain = (value) => JSON.parse(JSON.stringify(value));

const settle = async (check) => {
  for (let i = 0; i < 50; i += 1) {
    if (!check || check()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  assert.fail('the page did not settle');
};

async function mount(t, { canManage = true, folders = tree(), items = docs(), refuse = {}, confirm, labels } = {}) {
  const dom = new JSDOM('<!doctype html><div id="panel"></div><table><tbody id="rows"></tbody></table>', {
    runScripts: 'outside-only',
    url: 'https://app.example/',
  });
  t.after(() => dom.window.close());
  const { window } = dom;
  // jsdom has no modal dialog machinery; its observable state is enough.
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const context = dom.getInternalVMContext();
  const api = vm.runInContext(
    `${source.replace(/^export /gm, '')}\n({ mountFolderTree, FOLDER_ALL, FOLDER_UNFILED })`,
    context,
  );
  const db = { folders: structuredClone(folders), items: structuredClone(items) };
  const writes = [];
  const notices = [];
  const selections = [];
  let changes = 0;
  const refused = (what) => {
    if (refuse[what]) throw new Error(refuse[what]);
  };
  const counted = () =>
    db.folders.map((f) => ({ ...f, count: db.items.filter((d) => d.folder_id === f.id).length }));
  const ui = api.mountFolderTree({
    panel: window.document.getElementById('panel'),
    canManage,
    labels: labels ?? { tree: 'Document folders', all: 'All documents' },
    removeMessage: (f) => `Delete the folder “${f.name}”? Only an empty folder can be deleted.`,
    ...(confirm ? { confirm } : {}),
    notify: (message, tone) => notices.push([message, tone]),
    onSelect: (view) => selections.push(view),
    onChange: async () => {
      changes += 1;
      refresh();
    },
    source: {
      list: async () => counted(),
      create: async (body) => {
        writes.push(['create', plain(body)]);
        refused('create');
        const made = folder(`f${db.folders.length + 10}`, body.name, body.parent_id);
        db.folders.push(made);
        return made;
      },
      update: async (f, body) => {
        writes.push(['update', f.id, plain(body)]);
        refused('update');
        Object.assign(
          db.folders.find((x) => x.id === f.id),
          body,
        );
      },
      remove: async (f) => {
        writes.push(['remove', f.id]);
        refused('remove');
        db.folders = db.folders.filter((x) => x.id !== f.id);
      },
      file: async (item, folderId) => {
        writes.push(['file', item.id, folderId]);
        refused('file');
        db.items.find((d) => d.id === item.id).folder_id = folderId;
      },
    },
  });
  const rows = window.document.getElementById('rows');
  // The page's list: each item a row the tree can drag.
  function refresh() {
    ui.setItems(db.items);
    ui.setCounts({ all: db.items.length, unfiled: db.items.filter((d) => !d.folder_id).length });
    rows.replaceChildren(
      ...db.items.map((d) => {
        const tr = window.document.createElement('tr');
        tr.dataset.folderItem = d.id;
        tr.draggable = canManage;
        const td = window.document.createElement('td');
        td.textContent = d.name;
        tr.append(td);
        return tr;
      }),
    );
  }
  ui.attachItemRows(rows);
  await ui.load();
  refresh();

  const panel = window.document.getElementById('panel');
  const item = (key) => panel.querySelector(`[data-folder-key="${key}"]`);
  const row = (key) => item(key).querySelector(':scope > .mosp-folder-row');
  const key = (target, name) =>
    target.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  const focused = () => window.document.activeElement?.dataset?.folderKey;
  const names = () =>
    [...panel.querySelectorAll('[role="treeitem"]')]
      .filter((li) => !li.parentElement.closest('[role="group"][hidden]'))
      .map((li) => li.querySelector('[data-folder-name]').textContent);
  const tool = (action) => panel.querySelector(`[data-folder-action="${action}"]`);
  const editor = () => panel.querySelector('.mosp-folder-input');
  const type = (text, finish = 'Enter') => {
    const input = editor();
    input.value = text;
    key(input, finish);
  };
  const dialog = () => window.document.querySelector('dialog.mosp-dialog');
  const choose = async (value) => {
    await settle(() => dialog()?.open);
    if (value === null) dialog().querySelector('[data-move-cancel]').click();
    else {
      dialog().querySelector('select').value = value;
      dialog().querySelector('[data-move-confirm]').click();
    }
  };
  const lastNotice = () => notices.at(-1) ?? [];
  // A drag of `from` onto `target`, as the browser reports it.
  const drag = (from, target, { drop = true } = {}) => {
    const transfer = { data: {}, setData: (type, value) => (transfer.data[type] = value) };
    const fire = (el, type, extra = {}) => {
      const ev = new window.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'dataTransfer', { value: transfer });
      for (const [name, value] of Object.entries(extra)) Object.defineProperty(ev, name, { value });
      el.dispatchEvent(ev);
      return ev;
    };
    fire(from, 'dragstart');
    const over = fire(target, 'dragover');
    const dropped = drop ? fire(target, 'drop') : null;
    return { transfer, over, dropped, fire };
  };
  return {
    api,
    ui,
    window,
    db,
    writes,
    notices,
    selections,
    changes: () => changes,
    panel,
    rows,
    item,
    row,
    key,
    focused,
    names,
    tool,
    editor,
    type,
    dialog,
    choose,
    lastNotice,
    drag,
  };
}

test('the tree lists every view and folder with its count, names as text', async (t) => {
  const p = await mount(t, { folders: [...tree(), folder('f9', hostile, 'gone')] });
  // A folder whose parent no longer exists is shown at the top level.
  assert.deepEqual(p.names(), ['All documents', 'Unfiled', hostile, 'Governance', 'People']);
  assert.equal(p.panel.querySelector('img'), null);
  assert.equal(p.panel.querySelector('[role="tree"]').getAttribute('aria-label'), 'Document folders');
  const count = (key) => p.row(key).querySelector('.badge').textContent;
  // A folder counts what is filed in it and in the folders inside it:
  // Governance holds nothing itself and one document in Policies.
  assert.deepEqual(['all', 'unfiled', 'f1', 'f2', 'f4'].map(count), ['3', '1', '1', '1', '1']);
  const hint = (key) => p.row(key).querySelector('.badge').getAttribute('title');
  assert.equal(hint('f1'), '0 in this folder, 1 with the folders inside it');
  // Where the two are the same there is nothing to explain.
  assert.equal(hint('f2'), null);
  assert.equal(hint('all'), null);
  // A folder with folders inside it opens and closes; one without has no toggle.
  assert.equal(p.item('f1').getAttribute('aria-expanded'), 'false');
  assert.equal(p.item('f4').hasAttribute('aria-expanded'), false);
  assert.equal(p.row('f4').querySelector('[data-folder-toggle]'), null);
  assert.equal(p.item('all').getAttribute('aria-selected'), 'true');
  assert.equal(p.item('all').tabIndex, 0);
  assert.equal(p.item('f2').getAttribute('aria-level'), '2');
  // Managers drag folders; the views stay put.
  assert.equal(p.row('f1').getAttribute('draggable'), 'true');
  assert.equal(p.row('all').hasAttribute('draggable'), false);
  for (const action of ['rename', 'move', 'remove']) assert.equal(p.tool(action).disabled, true);
  assert.equal(p.tool('create').disabled, false);
  // The paths the page shows above its list.
  assert.deepEqual(plain(p.ui.pathOf('f3')), ['Governance', 'Policies', 'Standards']);
  assert.deepEqual(plain(p.ui.trail(p.api.FOLDER_UNFILED)), []);
  assert.equal(p.ui.folders().length, 5);
});

test('the views and the tree take default labels', async (t) => {
  const p = await mount(t, { labels: {}, folders: [] });
  assert.deepEqual(p.names(), ['All items', 'Unfiled']);
  assert.equal(p.panel.querySelector('[role="tree"]').getAttribute('aria-label'), 'Folders');
});

test('choosing a folder tells the page, and a folder deep in the tree opens the folders above it', async (t) => {
  const p = await mount(t);
  p.row('f1').querySelector('[data-folder-toggle]').click();
  assert.equal(p.item('f1').getAttribute('aria-expanded'), 'true');
  assert.equal(p.focused(), 'f1');
  p.item('f2').querySelector('.mosp-folder-name').click();
  assert.equal(p.ui.selected(), 'f2');
  assert.equal(p.selections.at(-1), 'f2');
  assert.equal(p.item('f2').getAttribute('aria-selected'), 'true');
  assert.equal(p.tool('rename').disabled, false);
  p.item('unfiled').click();
  assert.equal(p.selections.at(-1), '');
  p.row('f1').querySelector('[data-folder-toggle]').click();
  assert.equal(p.item('f1').getAttribute('aria-expanded'), 'false');
  // The page opens a folder (from its path, say).
  p.ui.select('f3');
  assert.equal(p.item('f1').getAttribute('aria-expanded'), 'true');
  assert.equal(p.item('f2').getAttribute('aria-expanded'), 'true');
  assert.equal(p.focused(), 'f3');
  // A folder the tree does not hold opens All.
  p.ui.select('gone', { focusItem: false });
  assert.equal(p.ui.selected(), null);
  assert.equal(p.selections.at(-1), null);
});

test('the arrow keys, Home, End, Enter and Space move through the tree', async (t) => {
  const p = await mount(t);
  const at = (k) => p.item(k);
  p.key(at('all'), 'ArrowDown');
  assert.equal(p.focused(), 'unfiled');
  p.key(at('unfiled'), 'ArrowUp');
  assert.equal(p.focused(), 'all');
  p.key(at('all'), 'ArrowUp');
  assert.equal(p.focused(), 'all');
  p.key(at('all'), 'End');
  assert.equal(p.focused(), 'f4');
  p.key(at('f4'), 'Home');
  assert.equal(p.focused(), 'all');
  // Right opens a closed folder, then moves into it; Left closes, then moves up.
  p.key(at('f1'), 'ArrowRight');
  assert.equal(at('f1').getAttribute('aria-expanded'), 'true');
  assert.equal(p.focused(), 'f1');
  p.key(at('f1'), 'ArrowRight');
  assert.equal(p.focused(), 'f2');
  p.key(at('f2'), 'ArrowRight');
  p.key(at('f2'), 'ArrowRight');
  assert.equal(p.focused(), 'f3');
  // A folder without folders inside it goes no further.
  p.key(at('f3'), 'ArrowRight');
  assert.equal(p.focused(), 'f3');
  p.key(at('f3'), 'ArrowLeft');
  assert.equal(p.focused(), 'f2');
  p.key(at('f2'), 'ArrowLeft');
  assert.equal(at('f2').getAttribute('aria-expanded'), 'false');
  p.key(at('all'), 'ArrowLeft');
  assert.equal(p.focused(), 'f2');
  p.key(at('f2'), 'Enter');
  assert.equal(p.ui.selected(), 'f2');
  p.key(at('f4'), ' ');
  assert.equal(at('f4').getAttribute('aria-selected'), 'true');
  // Other keys are left to the browser.
  const tab = new p.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  at('f4').dispatchEvent(tab);
  assert.equal(tab.defaultPrevented, false);
  // F2 and Delete do nothing on a view.
  p.key(at('all'), 'F2');
  p.key(at('unfiled'), 'Delete');
  assert.equal(p.editor(), null);
  assert.deepEqual(p.notices, []);
});

test('an open folder inside a closed one leaves the closed folder reachable by Tab', async (t) => {
  const p = await mount(t);
  p.row('f3').click();
  assert.equal(p.item('f3').tabIndex, 0);
  p.row('f1').querySelector('[data-folder-toggle]').click();
  assert.equal(p.focused(), 'f1');
  // A redraw (new counts from the page) keeps the closed folder the one Tab reaches.
  p.ui.setCounts({ all: 4, unfiled: 2 });
  assert.equal(p.item('f3').getAttribute('aria-selected'), 'true');
  assert.deepEqual(
    [...p.panel.querySelectorAll('[role="treeitem"]')].filter((li) => li.tabIndex === 0).map((li) => li.dataset.folderKey),
    ['f1'],
  );
});

test('a new folder is named in place: Enter saves, and it opens inside the folder chosen', async (t) => {
  const p = await mount(t);
  p.tool('create').click();
  assert.equal(p.editor().value, 'New folder');
  assert.equal(p.window.document.activeElement, p.editor());
  // Clicks and keys inside the name box, or on the draft, select nothing.
  p.editor().click();
  p.editor().closest('[role="treeitem"]').querySelector('.mosp-folder-toggle').click();
  p.key(p.editor().closest('[role="treeitem"]'), 'ArrowDown');
  assert.ok(p.editor());
  p.type('Records');
  await settle(() => p.lastNotice()[0] === 'Folder “Records” created.');
  assert.equal(p.lastNotice()[1], 'success');
  assert.deepEqual(p.writes[0], ['create', { name: 'Records', parent_id: null }]);
  await settle(() => p.item('f14')?.getAttribute('aria-selected') === 'true');
  assert.ok(p.changes() >= 1);
  // Inside a folder without folders, the new one opens a group of its own, a level down.
  p.tool('create').click();
  const draft = p.item('f14').querySelector('[role="group"] [role="treeitem"]');
  assert.ok(draft.querySelector('.mosp-folder-input'));
  assert.equal(draft.getAttribute('aria-level'), '2');
  p.type('  Signed  ');
  await settle(() => p.lastNotice()[0] === 'Folder “Signed” created.');
  assert.deepEqual(p.writes[1], ['create', { name: 'Signed', parent_id: 'f14' }]);
  // Inside a folder that has folders, the new one joins them; the suggested name is kept.
  p.row('f1').click();
  p.tool('create').click();
  assert.ok(p.item('f1').querySelector('[role="group"] .mosp-folder-input'));
  p.editor().dispatchEvent(new p.window.Event('blur'));
  await settle(() => p.lastNotice()[0] === 'Folder “New folder” created.');
  assert.deepEqual(p.writes[2], ['create', { name: 'New folder', parent_id: 'f1' }]);
});

test('Escape or a blank name creates nothing, and a refused folder is reported', async (t) => {
  const p = await mount(t, { refuse: { create: 'A folder with that name is already here' } });
  p.tool('create').click();
  const draft = p.editor();
  p.type('Draft', 'Escape');
  assert.equal(p.editor(), null);
  assert.equal(p.focused(), 'all');
  // The name box leaving the page afterwards saves nothing.
  draft.dispatchEvent(new p.window.Event('blur'));
  p.tool('create').click();
  p.type('   ');
  assert.equal(p.editor(), null);
  p.tool('create').click();
  p.type('Governance');
  await settle(() => p.notices.length === 1);
  assert.deepEqual(p.notices[0], ['Could not create the folder: A folder with that name is already here', 'danger']);
  assert.equal(p.editor(), null);
  assert.equal(p.writes.length, 1);
});

test('a folder is renamed in place with F2 or the toolbar, and a refused name is reported', async (t) => {
  const p = await mount(t);
  p.row('f4').click();
  p.key(p.item('f4'), 'F2');
  assert.equal(p.editor().value, 'People');
  // The same name is no change.
  p.type('People');
  assert.equal(p.writes.length, 0);
  p.tool('rename').click();
  p.type('Personnel');
  await settle(() => p.lastNotice()[0] === 'Folder renamed to “Personnel”.');
  assert.deepEqual(p.writes[0], ['update', 'f4', { name: 'Personnel', parent_id: null }]);
  await settle(() => p.focused() === 'f4');
  assert.equal(p.item('f4').querySelector('[data-folder-name]').textContent, 'Personnel');

  const refused = await mount(t, { refuse: { update: 'A folder with that name is already here' } });
  refused.row('f4').click();
  refused.tool('rename').click();
  refused.type('Governance');
  await settle(() => refused.notices.length === 1);
  assert.equal(refused.notices[0][0], 'Could not rename the folder: A folder with that name is already here');
  assert.equal(refused.item('f4').querySelector('[data-folder-name]').textContent, 'People');
});

test('a folder is moved through the Move dialog, which offers no place inside itself', async (t) => {
  const p = await mount(t);
  p.row('f2').click();
  p.tool('move').click();
  await settle(() => p.dialog()?.open);
  assert.equal(p.dialog().querySelector('h2').textContent, 'Move “Policies”');
  assert.deepEqual(
    [...p.dialog().querySelectorAll('option')].map((o) => [o.textContent, o.disabled, o.selected]),
    [
      ['Top level', false, false],
      ['Governance', false, true],
      ['Governance › Policies', true, false],
      ['Governance › Policies › Standards', true, false],
      ['People', false, false],
    ],
  );
  await p.choose('f4');
  await settle(() => p.lastNotice()[0] === 'Moved “Policies” into “People”.');
  assert.equal(p.dialog(), null);
  assert.deepEqual(p.writes[0], ['update', 'f2', { name: 'Policies', parent_id: 'f4' }]);
  assert.equal(p.item('f4').getAttribute('aria-expanded'), 'true');
  // Moving to where it already is, or cancelling, sends nothing.
  p.tool('move').click();
  await p.choose('f4');
  p.tool('move').click();
  await p.choose(null);
  p.tool('move').click();
  await settle(() => p.dialog()?.open);
  p.dialog().dispatchEvent(new p.window.Event('cancel', { cancelable: true }));
  await settle(() => !p.dialog());
  assert.equal(p.writes.length, 1);
  // To the top level.
  p.tool('move').click();
  await p.choose('all');
  await settle(() => p.lastNotice()[0] === 'Moved “Policies” to the top level.');
  assert.deepEqual(p.writes[1], ['update', 'f2', { name: 'Policies', parent_id: null }]);
});

test('a refused folder move is reported', async (t) => {
  const p = await mount(t, { refuse: { update: 'Parent relationship would contain a cycle' } });
  p.row('f4').click();
  p.tool('move').click();
  await p.choose('f1');
  await settle(() => p.notices.length === 1);
  assert.equal(p.notices[0][0], 'Could not move the folder: Parent relationship would contain a cycle');
});

test('a folder is deleted after confirming, and the tree opens its parent', async (t) => {
  const asked = [];
  const p = await mount(t, {
    confirm: async (options) => {
      asked.push(options);
      return asked.length > 1;
    },
  });
  p.row('f3').click();
  p.key(p.item('f3'), 'Delete');
  await settle(() => asked.length === 1);
  assert.equal(asked[0].danger, true);
  assert.equal(asked[0].title, 'Delete folder');
  assert.equal(asked[0].message, 'Delete the folder “Standards”? Only an empty folder can be deleted.');
  assert.equal(p.writes.length, 0);
  p.tool('remove').click();
  await settle(() => p.lastNotice()[0] === 'Folder “Standards” deleted.');
  assert.deepEqual(p.writes[0], ['remove', 'f3']);
  await settle(() => p.item('f2').getAttribute('aria-selected') === 'true');
  assert.equal(p.item('f3'), null);
  // A top-level folder's deletion returns to All.
  p.row('f4').click();
  p.tool('remove').click();
  await settle(() => p.lastNotice()[0] === 'Folder “People” deleted.');
  await settle(() => p.item('all').getAttribute('aria-selected') === 'true');
});

test('without a confirm function the browser asks, with the default question', async (t) => {
  const p = await mount(t);
  const questions = [];
  p.window.confirm = (message) => {
    questions.push(message);
    return false;
  };
  p.row('f4').click();
  p.tool('remove').click();
  await settle(() => questions.length === 1);
  assert.equal(questions[0], 'Delete the folder “People”? Only an empty folder can be deleted.');
  assert.equal(p.writes.length, 0);
});

test('a folder the server will not delete is reported and stays', async (t) => {
  const p = await mount(t, { refuse: { remove: 'Folder is not empty' }, confirm: async () => true });
  p.row('f4').click();
  p.tool('remove').click();
  await settle(() => p.notices.length === 1);
  assert.equal(p.notices[0][0], 'Could not delete the folder: Folder is not empty');
  assert.ok(p.item('f4'));
});

test('an item is filed through the Move dialog, and unfiled the same way', async (t) => {
  const p = await mount(t);
  p.ui.moveItem('d2');
  await settle(() => p.dialog()?.open);
  assert.equal(p.dialog().querySelector('h2').textContent, 'Move “Backup process”');
  assert.deepEqual(
    [...p.dialog().querySelectorAll('option')].map((o) => [o.value, o.disabled, o.selected]),
    [
      ['unfiled', false, true],
      ['f1', false, false],
      ['f2', false, false],
      ['f3', false, false],
      ['f4', false, false],
    ],
  );
  await p.choose('f3');
  await settle(() => p.lastNotice()[0] === 'Moved “Backup process” into “Standards”.');
  assert.deepEqual(p.writes[0], ['file', 'd2', 'f3']);
  await settle(() => p.row('f3')?.querySelector('.badge').textContent === '1');
  p.ui.moveItem('d2');
  await p.choose('unfiled');
  await settle(() => p.lastNotice()[0] === '“Backup process” is now unfiled.');
  assert.deepEqual(p.writes[1], ['file', 'd2', null]);
  // A move to where it is already filed sends nothing.
  p.ui.moveItem('d1');
  await p.choose('f2');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(p.writes.length, 2);
});

test('a refused item move is reported and the item stays where it was', async (t) => {
  const p = await mount(t, { refuse: { file: 'Diagram is locked by another user' } });
  p.ui.moveItem('d1');
  await p.choose('f4');
  await settle(() => p.notices.length === 1);
  assert.equal(p.notices[0][0], 'Could not move “Access policy”: Diagram is locked by another user');
  assert.equal(p.db.items[0].folder_id, 'f2');
});

test('a folder deleted in another session closes, and the tree returns to All', async (t) => {
  const p = await mount(t);
  p.row('f4').click();
  // Another session empties and deletes People; the next reload drops it.
  p.db.items[2].folder_id = null;
  p.db.folders = p.db.folders.filter((f) => f.id !== 'f4');
  p.ui.moveItem('d3');
  await p.choose('f1');
  await settle(() => p.item('f4') === null);
  assert.equal(p.item('all').getAttribute('aria-selected'), 'true');
});

test('items and folders are dragged onto a folder, and only where they may go', async (t) => {
  const p = await mount(t);
  const itemRow = (id) => p.rows.querySelector(`[data-folder-item="${id}"]`);
  // An item carries its name and may be dropped on a folder or Unfiled.
  const onto = p.drag(itemRow('d2').querySelector('td'), p.row('f4').querySelector('.badge'), { drop: false });
  assert.equal(onto.transfer.data['text/plain'], 'Backup process');
  assert.equal(onto.transfer.effectAllowed, 'move');
  assert.equal(onto.over.defaultPrevented, true);
  assert.equal(onto.transfer.dropEffect, 'move');
  assert.ok(p.row('f4').classList.contains('mosp-folder-drop'));
  // Leaving for a child of the row keeps the highlight; leaving the row clears it.
  const leave = (related) => onto.fire(p.row('f4'), 'dragleave', { relatedTarget: related });
  leave(p.row('f4').querySelector('.badge'));
  assert.ok(p.row('f4').classList.contains('mosp-folder-drop'));
  leave(p.row('all'));
  assert.equal(p.row('f4').classList.contains('mosp-folder-drop'), false);
  onto.fire(p.row('f4'), 'drop');
  await settle(() => p.lastNotice()[0] === 'Moved “Backup process” into “People”.');
  assert.deepEqual(p.writes[0], ['file', 'd2', 'f4']);
  // An item goes nowhere on All.
  const refusedAll = p.drag(itemRow('d1'), p.row('all'));
  assert.equal(refusedAll.over.defaultPrevented, false);
  assert.equal(refusedAll.dropped.defaultPrevented, false);
  // Dropped on Unfiled it is taken out of its folder.
  p.drag(itemRow('d1'), p.row('unfiled'));
  await settle(() => p.lastNotice()[0] === '“Access policy” is now unfiled.');
  // A folder may not go inside itself or a folder within it, nor on Unfiled.
  p.row('f1').querySelector('[data-folder-toggle]').click();
  p.row('f2').querySelector('[data-folder-toggle]').click();
  for (const target of ['f1', 'f3', 'unfiled']) {
    const attempt = p.drag(p.row('f1'), p.row(target));
    assert.equal(attempt.over.defaultPrevented, false, target);
    assert.equal(attempt.dropped.defaultPrevented, false, target);
  }
  const folderDrag = p.drag(p.row('f3'), p.row('f4'));
  assert.equal(folderDrag.transfer.data['text/plain'], 'Standards');
  await settle(() => p.lastNotice()[0] === 'Moved “Standards” into “People”.');
  // Onto All a folder moves to the top level.
  p.drag(p.row('f2'), p.row('all'));
  await settle(() => p.lastNotice()[0] === 'Moved “Policies” to the top level.');
  assert.equal(p.writes.length, 4);
});

test('drags that carry nothing the tree knows, or end elsewhere, change nothing', async (t) => {
  const p = await mount(t);
  const transfer = { setData: () => {} };
  const fire = (el, type, extra = {}) => {
    const ev = new p.window.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: transfer });
    for (const [name, value] of Object.entries(extra)) Object.defineProperty(ev, name, { value });
    el.dispatchEvent(ev);
    return ev;
  };
  // Text selected in the tree, a cell outside an item row, or a row the tree
  // was not told about, starts no drag.
  fire(p.row('all').querySelector('.mosp-folder-name'), 'dragstart');
  fire(p.rows, 'dragstart');
  const stranger = p.window.document.createElement('tr');
  stranger.dataset.folderItem = 'unknown';
  p.rows.append(stranger);
  fire(stranger, 'dragstart');
  assert.equal(fire(p.row('f4'), 'dragover').defaultPrevented, false);
  assert.equal(fire(p.row('f4'), 'drop').defaultPrevented, false);
  // Beside the rows nothing is a target.
  fire(p.rows.querySelector('[data-folder-item="d1"]'), 'dragstart');
  const tree = p.panel.querySelector('[role="tree"]');
  assert.equal(fire(tree, 'dragover').defaultPrevented, false);
  fire(tree, 'dragleave', { relatedTarget: null });
  assert.equal(fire(tree, 'drop').defaultPrevented, false);
  // A drag that ends without a drop forgets what it carried.
  fire(p.rows.querySelector('[data-folder-item="d1"]'), 'dragstart');
  fire(p.row('f4'), 'dragover');
  fire(p.rows.querySelector('[data-folder-item="d1"]'), 'dragend');
  assert.equal(p.row('f4').classList.contains('mosp-folder-drop'), false);
  assert.equal(fire(p.row('f4'), 'drop').defaultPrevented, false);
  fire(p.row('f1'), 'dragstart');
  fire(p.row('f1'), 'dragend');
  assert.equal(fire(p.row('f4'), 'dragover').defaultPrevented, false);
  // Toolbar clicks between its buttons, and keys outside a tree item, do nothing.
  p.panel.querySelector('[role="toolbar"]').click();
  tree.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(p.writes.length, 0);
});

test('readers explore the tree without its toolbar, dragging, renaming or deleting', async (t) => {
  const p = await mount(t, { canManage: false });
  assert.equal(p.panel.querySelector('[role="toolbar"]'), null);
  assert.equal(p.row('f1').hasAttribute('draggable'), false);
  p.row('f4').click();
  p.key(p.item('f4'), 'F2');
  p.key(p.item('f4'), 'Delete');
  assert.equal(p.editor(), null);
  assert.equal(p.ui.selected(), 'f4');
  assert.deepEqual(p.writes, []);
});

test('hostile names stay text in the tree and the Move dialog', async (t) => {
  const p = await mount(t, { folders: [folder('f1', hostile)], items: [{ id: 'd1', name: hostile, folder_id: null }] });
  p.ui.moveItem('d1');
  await settle(() => p.dialog()?.open);
  assert.equal(p.dialog().querySelector('h2').textContent, `Move “${hostile}”`);
  assert.equal(p.dialog().querySelector('option[value="f1"]').textContent, hostile);
  assert.equal(p.window.document.querySelector('img'), null);
  await p.choose(null);
});

test('a redraw keeps the keyboard where it was, and unchanged counts redraw nothing', async (t) => {
  const p = await mount(t);
  p.key(p.item('all'), 'End');
  assert.equal(p.focused(), 'f4');
  p.key(p.item('f4'), 'Enter');
  // The page lists the folder's items and gives new counts, which redraws the tree.
  p.ui.setCounts({ all: 7, unfiled: 2 });
  assert.equal(p.row('all').querySelector('.badge').textContent, '7');
  assert.equal(p.focused(), 'f4');
  const before = p.item('f4');
  p.ui.setCounts({ all: 7, unfiled: 2 });
  assert.equal(p.item('f4'), before);
  // Without focus in the tree a redraw takes none.
  p.window.document.activeElement.blur();
  p.ui.setCounts({});
  assert.equal(p.row('all').querySelector('.badge').textContent, '0');
  assert.equal(p.focused(), undefined);
});
