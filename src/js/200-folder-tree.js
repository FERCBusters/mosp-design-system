// MOSP design system: Folder Tree.
// This file is concatenated by scripts/build.mjs; keep declarations in bundle order.

// ---------------------------------------------------------------------------
// Folder tree (shared pattern)
// ---------------------------------------------------------------------------
//
// A tree of folders beside a list of items (documents, diagrams), which works
// like a file manager. Folders are explored with the mouse or the keyboard
// (arrow keys, Home, End, Enter, F2 to rename, Delete to delete), created,
// renamed, moved and deleted in place, and items and folders are filed by
// dragging them onto a folder or through the Move dialog, which keyboard
// users reach from each item's own action.
//
// The application owns storage and authorisation: it hands over a `source`
// that lists, creates, updates and deletes folders and files items. Folders
// and items are identified by strings (UUIDs). Every name is set as text, so
// hostile folder or item names stay inert.

// The two views that are not folders: every item, and items filed in no
// folder. Dropping a folder on the first moves it to the top level.
export const FOLDER_ALL = null;
export const FOLDER_UNFILED = '';

const FOLDER_DRAFT = 'new-folder';

// The key a view carries in the tree: "all", "unfiled" or a folder id.
const folderKeyOf = (view) => (view === FOLDER_ALL ? 'all' : view === FOLDER_UNFILED ? 'unfiled' : view);
const folderViewOf = (key) => (key === 'all' ? FOLDER_ALL : key === 'unfiled' ? FOLDER_UNFILED : key);

function folderEl(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (name === 'class') el.className = value;
    else el.setAttribute(name, value);
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    el.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

// A decorative Bootstrap icon; the name is limited to icon-class characters.
function folderIcon(name) {
  return folderEl('i', { class: `bi ${String(name).replace(/[^A-Za-z0-9 _-]/g, '')}`, 'aria-hidden': 'true' });
}

const folderCollator = (a, b) => a.localeCompare(b, undefined, { numeric: true });

/**
 * Mount a folder tree in `panel`.
 *
 * options:
 *   panel        the element the tree (and, for managers, its toolbar) fills
 *   canManage    whether this account may create, rename, move and delete
 *                folders and file items (the server decides; this only
 *                chooses what is offered)
 *   source       {list, create, update, remove, file}:
 *                  list()                      -> [{id, name, parent_id, count}]
 *                  create({name, parent_id})   -> {id, ...}
 *                  update(folder, {name, parent_id})
 *                  remove(folder)
 *                  file(item, folderId|null)   files an item ({id, name, folder_id})
 *   labels       {tree, all, unfiled, top}: the tree's name and the two views'
 *   removeMessage(folder) the question asked before a folder is deleted
 *   confirm({title, message, confirmLabel, danger}) -> Promise<boolean>;
 *                defaults to window.confirm
 *   notify(message, tone)  tone is 'success' or 'danger'
 *   errorText(error)       the text of a failure; defaults to its message
 *   onSelect(view)         a folder id, FOLDER_ALL or FOLDER_UNFILED
 *   onChange()             after a change the server accepted
 *
 * Returns {load, select, selected, trail, pathOf, folders, setItems,
 * setCounts, attachItemRows, moveItem}.
 */
export function mountFolderTree(options) {
  const {
    panel,
    canManage = false,
    source,
    onSelect,
    onChange,
    notify = () => {},
    errorText: describe = (error) => String(error?.message || error || 'Unknown error'),
    confirm = async ({ message }) => window.confirm(message),
    removeMessage = (folder) => `Delete the folder “${folder.name}”?`,
  } = options;
  const labels = {
    tree: 'Folders',
    all: 'All items',
    unfiled: 'Unfiled',
    top: 'Top level',
    ...options.labels,
  };

  let folders = [];
  let byId = new Map();
  let children = new Map();
  let items = new Map();
  let counts = { all: 0, unfiled: 0 };
  let selected = FOLDER_ALL;
  let drag = null; // {kind: 'item' | 'folder', id}
  const expanded = new Set();

  const tree = folderEl('ul', {
    class: 'mosp-folder-tree list-unstyled mb-0',
    role: 'tree',
    'aria-label': labels.tree,
  });
  const toolbar = folderEl('div', {
    class: 'mosp-folder-toolbar d-flex flex-wrap gap-1 mb-2',
    role: 'toolbar',
    'aria-label': 'Folder actions',
  });
  const tool = (action, iconName, text) =>
    folderEl(
      'button',
      { class: 'btn btn-sm btn-outline-secondary', type: 'button', 'data-folder-action': action, title: text },
      folderIcon(iconName),
      folderEl('span', { class: 'visually-hidden' }, text),
    );
  const tools = {
    create: tool('create', 'bi-folder-plus', 'New folder'),
    rename: tool('rename', 'bi-input-cursor-text', 'Rename folder'),
    move: tool('move', 'bi-folder-symlink', 'Move folder'),
    remove: tool('remove', 'bi-trash', 'Delete folder'),
  };
  toolbar.append(...Object.values(tools));
  panel.replaceChildren(...(canManage ? [toolbar] : []), tree);

  const isFolder = (view) => view !== FOLDER_ALL && view !== FOLDER_UNFILED;

  // The folders from the top level down to `id`; none for a view.
  function trail(id) {
    const out = [];
    const seen = new Set();
    let current = byId.get(id);
    while (current && !seen.has(current.id)) {
      seen.add(current.id);
      out.unshift(current);
      current = byId.get(current.parent_id);
    }
    return out;
  }
  const pathOf = (id) => trail(id).map((folder) => folder.name);

  // The folder and every folder inside it. A set visits each folder once,
  // whatever the parents say.
  function within(id) {
    const out = new Set([id]);
    for (const current of out) for (const child of children.get(current) || []) out.add(child.id);
    return out;
  }

  function index(list) {
    folders = list.map((folder) => ({
      id: String(folder.id),
      name: String(folder.name),
      parent_id: folder.parent_id === null || folder.parent_id === undefined ? null : String(folder.parent_id),
      count: Number(folder.count) || 0,
    }));
    byId = new Map(folders.map((folder) => [folder.id, folder]));
    children = new Map();
    for (const folder of folders) {
      // A folder whose parent is unknown is shown at the top level.
      const parent = byId.has(folder.parent_id) ? folder.parent_id : null;
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(folder);
    }
    for (const siblings of children.values()) siblings.sort((a, b) => folderCollator(a.name, b.name));
    for (const id of [...expanded]) if (!byId.has(id)) expanded.delete(id);
    if (isFolder(selected) && !byId.has(selected)) selected = FOLDER_ALL;
  }

  function countBadge(count, title) {
    return folderEl('span', { class: 'badge text-bg-light ms-auto', ...(title ? { title } : {}) }, String(count));
  }

  // A folder counts the items filed in it and in every folder inside it, as a
  // file manager does; where those differ, pointing at the count says how.
  function folderCount(folder) {
    let total = 0;
    for (const id of within(folder.id)) total += byId.get(id).count;
    return {
      total,
      title: total === folder.count ? '' : `${folder.count} in this folder, ${total} with the folders inside it`,
    };
  }

  function item(view, label, iconName, count, level, folder = null, countTitle = '') {
    const key = folderKeyOf(view);
    const kids = folder ? children.get(folder.id) || [] : [];
    const open = folder && expanded.has(folder.id);
    const li = folderEl('li', {
      role: 'treeitem',
      'data-folder-key': key,
      'aria-level': String(level),
      'aria-selected': String(selected === view),
      tabindex: selected === view ? '0' : '-1',
    });
    const toggle =
      folder && kids.length
        ? folderEl(
            'span',
            { class: 'mosp-folder-toggle', 'data-folder-toggle': key, 'aria-hidden': 'true' },
            folderIcon(open ? 'bi-chevron-down' : 'bi-chevron-right'),
          )
        : folderEl('span', { class: 'mosp-folder-toggle', 'aria-hidden': 'true' });
    const row = folderEl(
      'div',
      { class: 'mosp-folder-row', 'data-folder-drop': key },
      toggle,
      folderIcon(`${iconName} mosp-folder-icon`),
      folderEl('span', { class: 'mosp-folder-name', 'data-folder-name': key }, label),
      countBadge(count, countTitle),
    );
    if (folder && canManage) row.setAttribute('draggable', 'true');
    li.append(row);
    if (kids.length) {
      li.setAttribute('aria-expanded', String(Boolean(open)));
      const group = folderEl('ul', { class: 'list-unstyled mosp-folder-group', role: 'group' });
      group.hidden = !open;
      group.append(...kids.map((kid) => folderItem(kid, level + 1)));
      li.append(group);
    }
    return li;
  }

  function folderItem(folder, level) {
    const open = expanded.has(folder.id) && (children.get(folder.id) || []).length;
    const { total, title } = folderCount(folder);
    return item(folder.id, folder.name, open ? 'bi-folder2-open' : 'bi-folder', total, level, folder, title);
  }

  function treeItem(key) {
    return [...tree.querySelectorAll('[role="treeitem"]')].find((el) => el.dataset.folderKey === key);
  }

  function render() {
    // A redraw keeps the keyboard on the item it was on.
    const active = document.activeElement;
    const focusedKey = tree.contains(active) && active.matches('[role="treeitem"]') ? active.dataset.folderKey : null;
    tree.replaceChildren(
      item(FOLDER_ALL, labels.all, 'bi-collection', counts.all, 1),
      item(FOLDER_UNFILED, labels.unfiled, 'bi-inbox', counts.unfiled, 1),
      ...(children.get(null) || []).map((folder) => folderItem(folder, 1)),
    );
    // When the open folder sits inside a closed one, Tab reaches the tree
    // through the closed folder that is shown.
    let current = treeItem(folderKeyOf(selected));
    const shown = current;
    while (current.parentElement.closest('[role="group"][hidden]'))
      current = current.parentElement.closest('[role="treeitem"]');
    if (current !== shown) {
      shown.tabIndex = -1;
      current.tabIndex = 0;
    }
    const real = isFolder(selected);
    tools.rename.disabled = !real;
    tools.move.disabled = !real;
    tools.remove.disabled = !real;
    if (focusedKey) treeItem(focusedKey)?.focus();
  }

  function focus(key) {
    for (const el of tree.querySelectorAll('[role="treeitem"]')) el.tabIndex = -1;
    const target = treeItem(key);
    target.tabIndex = 0;
    target.focus();
  }

  function select(view, { focusItem = true } = {}) {
    selected = isFolder(view) && !byId.has(view) ? FOLDER_ALL : view;
    // Opening a folder shows where it sits.
    for (const folder of trail(selected).slice(0, -1)) expanded.add(folder.id);
    render();
    if (focusItem) focus(folderKeyOf(selected));
    onSelect?.(selected);
  }

  async function load() {
    index(await source.list());
    render();
  }

  function report(message, error) {
    notify(`${message}: ${describe(error)}`, 'danger');
  }

  async function changed(message) {
    notify(message, 'success');
    await load();
    await onChange?.();
  }

  // Inline name editing, as a file manager does: Enter saves, Escape cancels.
  // A new folder keeps its suggested name; a rename to the same name is no
  // change.
  function editName(key, initial, save, { fresh = false } = {}) {
    const label = [...tree.querySelectorAll('[data-folder-name]')].find((el) => el.dataset.folderName === key);
    const input = folderEl('input', {
      class: 'form-control form-control-sm mosp-folder-input',
      'aria-label': 'Folder name',
      maxlength: '256',
    });
    input.value = initial;
    label.replaceChildren(input);
    input.focus();
    input.select();
    let done = false;
    const finish = async (keep) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      if (!keep || !name || (name === initial && !fresh)) {
        render();
        focus(folderKeyOf(selected));
        return;
      }
      await save(name);
    };
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') {
        ev.preventDefault();
        finish(true);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
  }

  function createFolder() {
    const parent = isFolder(selected) ? selected : null;
    if (parent) expanded.add(parent);
    render();
    const owner = parent && treeItem(parent);
    const level = owner ? Number(owner.getAttribute('aria-level')) + 1 : 1;
    const draft = item(FOLDER_DRAFT, '', 'bi-folder-plus', 0, level);
    // The folder being named is neither selected nor a place to drop.
    draft.firstChild.removeAttribute('data-folder-drop');
    const host = owner
      ? (owner.querySelector(':scope > [role="group"]') ??
        owner.appendChild(folderEl('ul', { class: 'list-unstyled mosp-folder-group', role: 'group' })))
      : tree;
    host.prepend(draft);
    editName(
      FOLDER_DRAFT,
      'New folder',
      async (name) => {
        try {
          const folder = await source.create({ name, parent_id: parent });
          selected = String(folder.id);
          await changed(`Folder “${name}” created.`);
          select(selected);
        } catch (error) {
          report('Could not create the folder', error);
          render();
        }
      },
      { fresh: true },
    );
  }

  function renameFolder(id) {
    const folder = byId.get(id);
    editName(id, folder.name, async (name) => {
      try {
        await source.update(folder, { name, parent_id: folder.parent_id });
        await changed(`Folder renamed to “${name}”.`);
        focus(id);
      } catch (error) {
        report('Could not rename the folder', error);
        render();
      }
    });
  }

  async function moveFolder(id, parent) {
    const folder = byId.get(id);
    if (folder.parent_id === parent) return;
    try {
      await source.update(folder, { name: folder.name, parent_id: parent });
      if (parent) expanded.add(parent);
      await changed(
        parent
          ? `Moved “${folder.name}” into “${byId.get(parent).name}”.`
          : `Moved “${folder.name}” to the top level.`,
      );
    } catch (error) {
      report('Could not move the folder', error);
    }
  }

  async function removeFolder(id) {
    const folder = byId.get(id);
    const ok = await confirm({
      title: 'Delete folder',
      message: removeMessage(folder),
      confirmLabel: 'Delete folder',
      danger: true,
    });
    if (!ok) return;
    try {
      await source.remove(folder);
      selected = byId.has(folder.parent_id) ? folder.parent_id : FOLDER_ALL;
      await changed(`Folder “${folder.name}” deleted.`);
      select(selected);
    } catch (error) {
      report('Could not delete the folder', error);
    }
  }

  async function fileItem(id, folderId) {
    const entry = items.get(id);
    if ((entry.folder_id || FOLDER_UNFILED) === (folderId || FOLDER_UNFILED)) return;
    try {
      await source.file(entry, folderId || null);
      await changed(
        folderId ? `Moved “${entry.name}” into “${byId.get(folderId).name}”.` : `“${entry.name}” is now unfiled.`,
      );
    } catch (error) {
      report(`Could not move “${entry.name}”`, error);
    }
  }

  // Where a dragged or chosen record may go: a folder cannot sit inside itself
  // or one of its own folders, and only items can be unfiled.
  function accepts(key, moving = drag) {
    if (!moving) return false;
    if (key === 'unfiled') return moving.kind === 'item';
    if (key === 'all') return moving.kind === 'folder';
    return moving.kind === 'item' || !within(moving.id).has(key);
  }

  // The Move dialog: the keyboard way to file an item or folder.
  async function chooseDestination(title, moving) {
    const current =
      moving.kind === 'item' ? items.get(moving.id).folder_id || 'unfiled' : byId.get(moving.id).parent_id || 'all';
    const choice = folderEl('select', { class: 'form-select', id: 'mospFolderMoveTarget' });
    const option = (value, text) => {
      const el = folderEl('option', { value }, text);
      el.disabled = !accepts(value, moving);
      el.selected = value === current;
      return el;
    };
    choice.append(
      moving.kind === 'item' ? option('unfiled', labels.unfiled) : option('all', labels.top),
      ...folders
        .map((folder) => [pathOf(folder.id).join(' › '), folder.id])
        .sort(([a], [b]) => folderCollator(a, b))
        .map(([path, id]) => option(id, path)),
    );
    const dialog = folderEl(
      'dialog',
      { class: 'mosp-dialog', 'aria-labelledby': 'mospFolderMoveTitle' },
      folderEl('h2', { class: 'h5 mb-3', id: 'mospFolderMoveTitle' }, title),
      folderEl('label', { class: 'form-label', for: 'mospFolderMoveTarget' }, 'Move to'),
      choice,
      folderEl(
        'div',
        { class: 'd-flex gap-2 justify-content-end mt-3' },
        folderEl('button', { class: 'btn btn-outline-secondary', type: 'button', 'data-move-cancel': '' }, 'Cancel'),
        folderEl('button', { class: 'btn btn-primary', type: 'button', 'data-move-confirm': '' }, 'Move'),
      ),
    );
    document.body.append(dialog);
    const answer = await new Promise((resolve) => {
      dialog.addEventListener('cancel', (ev) => {
        ev.preventDefault();
        resolve(null);
      });
      dialog.querySelector('[data-move-cancel]').addEventListener('click', () => resolve(null));
      dialog.querySelector('[data-move-confirm]').addEventListener('click', () => resolve(choice.value));
      dialog.showModal();
      choice.focus();
    });
    dialog.close();
    dialog.remove();
    return answer;
  }

  async function move(moving, key) {
    if (moving.kind === 'item') await fileItem(moving.id, folderViewOf(key) || null);
    else await moveFolder(moving.id, folderViewOf(key) || null);
  }

  async function moveWithDialog(moving) {
    const name = moving.kind === 'item' ? items.get(moving.id).name : byId.get(moving.id).name;
    const key = await chooseDestination(`Move “${name}”`, moving);
    if (key !== null) await move(moving, key);
  }

  // --- Events -----------------------------------------------------------------------------

  tree.addEventListener('click', (ev) => {
    if (ev.target.closest('input')) return;
    const toggle = ev.target.closest('[data-folder-toggle]');
    if (toggle) {
      const id = toggle.dataset.folderToggle;
      if (expanded.has(id)) expanded.delete(id);
      else expanded.add(id);
      render();
      // Focus stays on the folder that opened or closed, which is always shown.
      focus(id);
      return;
    }
    const li = ev.target.closest('[role="treeitem"]');
    if (li && li.dataset.folderKey !== FOLDER_DRAFT) select(folderViewOf(li.dataset.folderKey));
  });

  function visibleItems() {
    return [...tree.querySelectorAll('[role="treeitem"]')].filter(
      (el) => !el.parentElement.closest('[role="group"][hidden]'),
    );
  }

  tree.addEventListener('keydown', (ev) => {
    const li = ev.target.closest('[role="treeitem"]');
    if (!li || li.dataset.folderKey === FOLDER_DRAFT) return;
    const key = li.dataset.folderKey;
    const list = visibleItems();
    const at = list.indexOf(li);
    const id = folderViewOf(key);
    const real = isFolder(id);
    const moveFocus = (target) => {
      ev.preventDefault();
      if (target) focus(target.dataset.folderKey);
    };
    switch (ev.key) {
      case 'ArrowDown':
        return moveFocus(list[at + 1]);
      case 'ArrowUp':
        return moveFocus(list[at - 1]);
      case 'Home':
        return moveFocus(list[0]);
      case 'End':
        return moveFocus(list[list.length - 1]);
      case 'ArrowRight':
        if (li.getAttribute('aria-expanded') === 'false') {
          expanded.add(id);
          render();
          return moveFocus(treeItem(key));
        }
        return moveFocus(
          li.getAttribute('aria-expanded') === 'true' ? li.querySelector('[role="group"] > [role="treeitem"]') : null,
        );
      case 'ArrowLeft':
        if (li.getAttribute('aria-expanded') === 'true') {
          expanded.delete(id);
          render();
          return moveFocus(treeItem(key));
        }
        return moveFocus(li.parentElement.closest('[role="treeitem"]'));
      case 'Enter':
      case ' ':
        ev.preventDefault();
        return select(id);
      case 'F2':
        if (canManage && real) {
          ev.preventDefault();
          renameFolder(id);
        }
        return;
      case 'Delete':
        if (canManage && real) {
          ev.preventDefault();
          removeFolder(id);
        }
        return;
      default:
    }
  });

  toolbar.addEventListener('click', (ev) => {
    const action = ev.target.closest('[data-folder-action]')?.dataset.folderAction;
    if (action === 'create') createFolder();
    else if (action === 'rename') renameFolder(selected);
    else if (action === 'move') moveWithDialog({ kind: 'folder', id: selected });
    else if (action === 'remove') removeFolder(selected);
  });

  // Dragging: items from the page's list, and folders within the tree.
  function clearDrag() {
    drag = null;
    for (const el of tree.querySelectorAll('.mosp-folder-drop')) el.classList.remove('mosp-folder-drop');
  }
  function startDrag(ev, moving, label) {
    drag = moving;
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', label);
  }
  tree.addEventListener('dragstart', (ev) => {
    // Only folders drag; selected text dragged from elsewhere in the tree does not.
    const row = ev.target.closest?.('[draggable="true"]');
    if (!row) return;
    const id = row.dataset.folderDrop;
    startDrag(ev, { kind: 'folder', id }, byId.get(id).name);
  });
  tree.addEventListener('dragend', clearDrag);
  tree.addEventListener('dragover', (ev) => {
    const row = ev.target.closest('[data-folder-drop]');
    if (!row || !accepts(row.dataset.folderDrop)) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'move';
    row.classList.add('mosp-folder-drop');
  });
  tree.addEventListener('dragleave', (ev) => {
    const row = ev.target.closest('[data-folder-drop]');
    if (row && !row.contains(ev.relatedTarget)) row.classList.remove('mosp-folder-drop');
  });
  tree.addEventListener('drop', async (ev) => {
    const row = ev.target.closest('[data-folder-drop]');
    const moving = drag;
    clearDrag();
    if (!row || !accepts(row.dataset.folderDrop, moving)) return;
    ev.preventDefault();
    await move(moving, row.dataset.folderDrop);
  });

  return {
    load,
    pathOf,
    trail,
    selected: () => selected,
    select,
    folders: () => folders,
    // The items the page lists, for moves: [{id, name, folder_id}].
    setItems(list) {
      items = new Map(
        list.map((entry) => [
          String(entry.id),
          { ...entry, id: String(entry.id), name: String(entry.name), folder_id: entry.folder_id ? String(entry.folder_id) : null },
        ]),
      );
    },
    // The counts beside "all" and "unfiled".
    setCounts({ all = 0, unfiled = 0 } = {}) {
      const next = { all: Number(all) || 0, unfiled: Number(unfiled) || 0 };
      if (next.all === counts.all && next.unfiled === counts.unfiled) return;
      counts = next;
      render();
    },
    // Rows marked data-folder-item="<id>" in `rows` can be dragged onto a folder.
    attachItemRows(rows) {
      rows.addEventListener('dragstart', (ev) => {
        const row = ev.target.closest?.('[data-folder-item]');
        const entry = row && items.get(row.dataset.folderItem);
        if (!entry) return;
        startDrag(ev, { kind: 'item', id: entry.id }, entry.name);
      });
      rows.addEventListener('dragend', clearDrag);
    },
    moveItem: (id) => moveWithDialog({ kind: 'item', id: String(id) }),
  };
}
