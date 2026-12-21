# @FERCBusters/mosp-design-system

A small shared UI "shell" + helper library designed to be used across various FERCBusters Open Source projects.

It assumes you're serving mostly-static HTML pages (no SPA) and using:

- Bootstrap 5 (CSS + JS bundle)
- bootstrap-icons
- D3 (page-specific; not bundled here)

## What this provides

### Standard UI shell
- Fixed **horizontal** Bootstrap navbar (`navbar-keen`)
- Consistent brand slot (icon + name)
- Consistent buttons, cards, tables, muted text (via `styles.css`)
- Nine theme palettes (Ink, the default, Sand, Ocean, Forest, Sunset, Rose, Slate, Teal and Purple), each with a dark variant. Text coloured by the theme tokens clears WCAG AA contrast, 4.5:1, on the surfaces the tokens paint; `tests/theme-contrast.test.mjs` checks every palette in both modes.
- Optional:
  - Framework selector (adds `?framework=<slug>` to nav links)
  - Global search box (optionally with datalist autocomplete)
  - Notification bell + badge (polling + optional websocket), or a bell menu of several notification kinds with a count beside each
  - **Shortcuts** dropdown: "Save this view…" + list + delete

### Standard helpers (shared patterns)
- CSRF header handling (see "CSRF cookie" below)
- `apiGet/apiPost/apiPatch/apiPut/apiDelete/apiPostForm`
- querystring helpers (`qs/qbool/qint/setQuery`)
- timestamp helpers (`fmtTs`, filename-safe `fmtTsFilename`)
- configurable visible date-format ↔ yyyy-mm-dd helpers
- sortable tables
- `toast()` and `notify()`: what an action did, in sight wherever the page is scrolled and announced to assistive technology (see "Feedback after an action" below)
- sliders (`.form-range`) that can be seen in every theme and dragged however fast the pointer moves (see "Sliders" below)
- `bindAutoApply()` helper (debounced auto-apply for filters)
- `enhanceMultiSelect()` / `enhanceMultiSelects()`: one picker for every place a page lets a person choose several entries (see "Multi-select picker" below)
- `relatedCard()` / `relatedCards()` / `updateRelatedCard()`: one frame for every card that lists what a record is linked to (see "Related-item cards" below)
- `mountFolderTree()`: a file-manager folder tree beside a list of items (see "Folder tree" below)
- `createPager()`: First, Previous, Next and Last above and below a paged list (see "Pager" below)
- `mountFeatureSettings()`: the administration page's switches for an application's installation features (see "Feature settings" below)
- `renderTextDiff()`, `diffLines()` and `diffWords()`: two texts compared as `git diff` shows them (see "Text diff" below)

## Multi-select picker

`enhanceMultiSelect(select)` turns a `<select multiple>` into a search-then-add picker: a search box, a short scrollable list of tick boxes for people who would rather browse than type, and the chosen entries as removable chips. Typing narrows the list; Enter adds the only match and clears the search. `enhanceMultiSelects(root = document)` does this for every `<select multiple>` under `root`, so a consuming application calls it once per page; mark a select `data-picker="off"` to keep its native control.

The native select stays in the page, hidden, and remains the value. Page code keeps filling its options, setting `option.selected` and reading `selectedOptions`, and a change made in the picker fires a bubbling `change` event on the select. The picker redraws by itself when the select's options are replaced, when the select or a fieldset around it is disabled, on the select's `change` event and when its form is reset. After setting `option.selected` from code on options that are already there, call `refreshMultiSelect(select)`.

```html
<label for="controls">Controls</label>
<select id="controls" multiple></select>
```
```js
import { enhanceMultiSelects, refreshMultiSelect } from '/vendor/mosp-design-system/app.js';
enhanceMultiSelects();
```

**Deselect all**, after the chips, clears the choice in one action (options the page disabled stay chosen).

A choice can carry a value of its own, such as how relevant a chosen control is. Describe it on the select as JSON in `data-picker-extra`, for example `{"label": "Relevance", "choices": [["high", "High"], ["low", "Low"]], "default": "low"}`. Each row then has a small select beside its tick box, enabled while the row is ticked; the value is kept on the option as `data-extra` and shown in the chip. Ticking an option without a value gives it the default, or the first choice.

An option's text is what is listed and searched; its `title` is searched too and shown as a tooltip, and `data-badge="…"` adds a small label beside it. Everything is inserted as text, never as HTML. Lists longer than 400 entries draw the first 400 and ask for a search. Styling is `.mosp-picker*` in `src/css/70-admin-and-forms.css`, on top of the existing `.keen-multiselect-wrap` list.

## Related-item cards

A record's page often lists what the record is linked to: the risks mapped to a control, the documents a legal requirement bears on, the stories that include it. `relatedCard(options)` builds one such card and `relatedCards(cards, host)` lays a set of them out, so their headings, text size, tables and spacing are the same on every page and in every application.

```js
import { relatedCard, relatedCards, updateRelatedCard } from '/vendor/mosp-design-system/app.js';

const risks = relatedCard({
  id: 'risksCard',
  title: 'Cross-referenced risks',
  description: 'Risks mapped to this control.',
  empty: 'Loading risks',
});
relatedCards([clauses, stories, risks], document.getElementById('relatedItems'));

updateRelatedCard(risks, {
  count: rows.length,
  table: {
    columns: ['Asset', { label: 'Risk', width: '80px', align: 'end' }],
    rows: rows.map((risk) => [{ text: risk.asset, href: risk.url, detail: risk.threat }, risk.score]),
  },
  empty: 'No risks mapped to this control.',
});
```

A card's body is one of: `table` (`{ columns, rows }`), `links` (a list of `{ text, href, detail, newTab, action }`), or `body` (an element, for content with its own controls such as a form). `empty` is the message shown when the table or list has nothing in it. `count` adds a badge and `action` a button in the heading: `{ label, href }` or an element. A cell is text, an element, a link `{ text, href, detail, newTab }`, or a list of those.

Short cards sit side by side; a card with rows in a table takes the full width of the group, unless `wide` says otherwise. A hidden card leaves no gap. Cards do not scroll sideways, because a table header sticks beneath the navbar as the page scrolls and would otherwise stick to the card instead.

**Security.** Every string is written as text and never parsed as HTML, so a record's name cannot become markup. Where a page needs markup of its own it passes a DOM element it built; a string given in an element's place throws rather than being parsed. A link keeps its `href` only when it is one of the site's own paths or an http(s) URL (`safeExternalHref`); otherwise the text is shown without a link. A column width is applied only when it is a plain length, and a card id only when it is a plain identifier. Styling is `.mosp-related-*` in `src/css/80-tabs-tags-graphs.css`.

## Brand mark

`brandIcon` names the image beside the application's name in the navbar. An icon drawn for a light ground sits on a small white tile; a mark drawn as its own coloured tile on a 28px grid sets `brandIconTile: true` and is shown at its native size with a faint edge (`.mosp-brand-tile`). Sign-in pages show the same mark beside their heading with `class="login-brand-icon"`.

## Folder tree

`mountFolderTree(options)` puts a tree of folders beside a list of items (KEEN's policies and processes, MIDENA's diagrams) and works like a file manager. The tree starts with two views, every item (`FOLDER_ALL`) and items in no folder (`FOLDER_UNFILED`), followed by the folders. Each folder's count includes the folders inside it. A folder is explored with the mouse or the keyboard (arrow keys, Home, End, Enter or Space to open it, F2 to rename, Delete to delete). Accounts that manage folders also get a toolbar to create, rename, move and delete folders in place, can drag folders onto other folders, and can drag the page's item rows onto a folder or onto Unfiled. The Move dialog does the same from the keyboard, and never offers a place inside the folder being moved.

The application owns storage and authorisation through `source`; folder and item identifiers are strings (UUIDs).

```js
import { mountFolderTree, FOLDER_ALL, FOLDER_UNFILED } from '/vendor/mosp-design-system/app.js';

const folders = mountFolderTree({
  panel: document.getElementById('folderPanel'),
  canManage,
  labels: { tree: 'Diagram folders', all: 'All diagrams' },
  source: {
    list: async () => (await apiGet('/api/v1/folders')).items.map((f) => ({ ...f, count: f.diagram_count })),
    create: (body) => apiPost('/api/v1/folders', body),
    update: (folder, body) => apiPatch(`/api/v1/folders/${folder.id}`, body),
    remove: (folder) => apiDelete(`/api/v1/folders/${folder.id}`),
    file: (item, folderId) => apiPatch(`/api/v1/diagrams/${item.id}`, { folder_id: folderId }),
  },
  removeMessage: (folder) => `Delete the folder “${folder.name}”?`,
  confirm: confirmAction, // optional; window.confirm otherwise
  notify: (message, tone) => toast(status, message, tone),
  onSelect: (view) => listItems(view),
  onChange: () => reloadItems(),
});
await folders.load();
// After each load of the list:
folders.setItems(rows.map((row) => ({ id: row.uuid, name: row.name, folder_id: row.folder_id })));
folders.setCounts({ all: total, unfiled });
folders.attachItemRows(document.getElementById('rows')); // once; rows carry data-folder-item="<id>"
```

`select(view)` opens a folder or view from elsewhere on the page (a breadcrumb, say), and `trail(id)` and `pathOf(id)` give the folders above it. `moveItem(id)` opens the Move dialog for an item, which is the keyboard route for filing an item. `labels` also names the views (`unfiled`) and the Move dialog's top level (`top`).

**Security.** Folder and item names are written as text. The tree only decides what to offer; the application's API remains the authority on who may change folders and items, and a refusal from `source` is reported through `notify` with the error's text. Styling is `.mosp-folder-*` and `dialog.mosp-dialog` in `src/css/80-tabs-tags-graphs.css`.

## Pager

`createPager({ top, bottom, label, onPage })` pages an offset-paged list from either end. It fills two hosts, one above the list and one below it, each with First, Previous, a "Page 2 of 7" note, Next and Last. Both hosts are required: a list long enough to page is long enough to need its controls at the bottom too. The hosts are labelled groups (`label`, and `label, end of list` for the lower one) and stay hidden while the list fits on one page, unless the page shown is past the end (its items deleted elsewhere), when they keep the way back. The buttons carry `data-pager="first|prev|next|last"`.

`onPage(offset, name, end)` receives the offset to load, the button pressed and whether it was in the lower pager. The page loads it and calls `update({ total, offset, limit })`, which sets the note and switches off First and Previous on the first page, Next and Last on the last. When the focused button is switched off, focus moves to its counterpart. `setBusy(true)` while a page loads makes presses do nothing without taking focus away; the next `update` ends it. A page that draws its pager afresh for each page calls `focus(name, end)` on the new pager, which focuses that button, or its counterpart when it is switched off, so a keyboard user keeps their place. `pagerState()` is the same arithmetic on its own, for a page that also shows "51-100 of 234".

```html
<div class="d-flex justify-content-between"><span id="meta"></span><div id="pagerTop"></div></div>
<table>…</table>
<div id="pagerBottom" class="mt-2"></div>
```

```js
import { createPager } from '/vendor/mosp-design-system/app.js';

const pager = createPager({
  top: document.getElementById('pagerTop'),
  bottom: document.getElementById('pagerBottom'),
  label: 'Stories pages',
  onPage: (offset) => {
    state.offset = offset;
    load();
  },
});

async function load() {
  const data = await apiGet(`/api/v1/stories?limit=${state.limit}&offset=${state.offset}`);
  const page = pager.update({ total: data.total, offset: state.offset, limit: state.limit });
  meta.textContent = `${page.start}-${page.end} of ${page.total}`;
}
```

A list that pages on the client (a filtered array) passes its length as `total` and slices from the offset it is given.

## Feedback after an action

`toast(strip, message, kind, ttlMs)` writes a message into a page's status strip (an alert element, usually `role="status"`, near the top of the page or dialog). Whenever that strip is out of sight, because the page is scrolled past it, it sits under the fixed navbar, an open dialog covers it or its tab is hidden, the same message also appears in the **status dock**: one notice fixed to the bottom of the window. The dock goes when the strip scrolls into view, when the message times out, when a newer message replaces it, or when the person closes it with its close button or Escape. `notify(message, kind, { ttl, action })` shows a message in the dock alone, for pages without a strip; `action` (`{ label, onClick }`) adds a button such as Undo, which runs `onClick` and closes the message.

`kind` is `info`, `secondary`, `success`, `warning` or `danger`. The strip keeps its own classes (its spacing); its `alert-*` class follows the kind, and it is shown even if it was `hidden`. An empty message clears the strip and the dock's copy of it.

The rules come from WCAG 2.2 (4.1.3 Status Messages, 2.2.1 Timing Adjustable, 2.4.11 Focus Not Obscured) and the usual advice on toasts:

- One message shows at a time, in one place; a newer message replaces it. The exception is a message with an action: a newer message without one does not take the action away. The action's message is held just above the newer one, without being announced again, until its window ends, its button is pressed or it is closed. A newer message with an action of its own replaces it, so one Undo is offered at a time.
- Nothing takes focus. Messages are announced through live regions that are in the page from the start: errors and warnings assertively (`role="alert"`), the rest politely (`role="status"`). A strip that is a live region announces its own messages, so the dock shows its copy without announcing it again.
- Warnings and errors stay until they are replaced or closed. Other messages stay six seconds by default and never less than five; `ttlMs` of `0` keeps any message until the next one. The dock's timer waits while the pointer is over it or focus is in it.
- A message with an action keeps to the caller's `ttl`, which is the action's window (an Undo that runs out), so the button never outlives what it undoes. Offer the same action somewhere else on the page too, for people who cannot reach the dock in time.
- The close button sits outside the live regions, so it is not read out with each message, and closing gives focus back to where it was. While the dock is shown, the page keeps room below anything scrolled into view to take focus.

```js
import { toast, notify } from '/vendor/mosp-design-system/app.js';

toast(document.getElementById('status'), 'Members saved.', 'success');
toast(document.getElementById('status'), `Failed: ${errorText(err)}`, 'danger'); // stays until the next message
notify('Comment deleted.', 'info', { ttl: 5000, action: { label: 'Undo', onClick: undoDelete } });
```

Pages that are not ES modules get both from `window.mospUi`, where an application's `mosp-shell.js` puts them.

## Sliders

Bootstrap's slider (`input.form-range`) draws its track in `--bs-secondary-bg`, which is barely different from the page in every theme, and compiles its thumb's blues at build time. The design system draws the track in a tone of the text colour that stands at least 3:1 against the page (WCAG 1.4.11), and the thumb in the theme accent (on dark pages, the lighter accent links use), ringed so it stands apart from the track, at `--mosp-range-thumb` (1.25rem) across.

Dragging the thumb no longer depends on the browser keeping hold of the pointer, which slips in some browsers and leaves the thumb following only while the pointer is over it. The design system follows a mouse or pen from the moment a slider is pressed until the button is let go, anywhere in the page, sets the value from where the pointer is along the slider and fires `input` as it changes and `change` once at the end, as the browser does. Pressing the thumb takes hold of it where it was pressed; pressing the track moves the thumb there. Touch, the keyboard and disabled sliders stay with the browser. This is installed when the design system loads; nothing needs calling.

## Feature settings

`mountFeatureSettings(options)` draws the switches for an application's installation features, as MOSP serves them on `/v1/admin/features` (`mosp.services.features`). Each feature is a switch; a child sits indented under its parent. A child whose parent is off, and a feature the deployment turns off, cannot be changed, and the reason sits beside its switch, with the deployment's setting named (`APP_FEATURE_KEY=false`). Each change saves at once against the configuration version the page read; a refused save says why and reloads the settings. The switches load when their tab is shown, when the page opens on `#features`, from the "Reload settings" button, and when the page is restored from the back/forward cache.

```html
<div id="feature-status" role="status" aria-live="polite" hidden></div>
<button id="features-reload" type="button" class="btn btn-outline-secondary btn-sm">Reload settings</button>
<span id="feature-version" class="small-muted"></span>
<div id="feature-settings"></div>
```
```js
import { mountFeatureSettings } from '/vendor/mosp-design-system/app.js';

mountFeatureSettings({
  root: document.getElementById('feature-settings'),
  status: document.getElementById('feature-status'),
  tab: document.getElementById('tab-features'),
  reload: document.getElementById('features-reload'),
  version: document.getElementById('feature-version'),
  onSaved: (config) => redrawNavigation(config.enabled), // optional
});
```

`load` and `save` reach `/api/v1/admin/features` through `apiGet` and `apiPut` unless the page passes its own. After a save, the cached account (`clearCachedMe`) is cleared so the next page draws its navigation from the new settings. Labels are set as text, and each switch's id is `feature-<key>` with anything but letters, digits, `_` and `-` replaced.

## Text diff

`renderTextDiff(host, before, after, options)` shows one text becoming another as `git diff` does: a summary, then each line with its numbers in both texts, `+` for an added line and `−` for a removed one. Where removed lines are followed by added ones, the lines in the same place of each run are paired and the words that changed between them are marked. Long runs of unchanged lines fold behind a button that shows them. KEEN compares a policy's revisions and its framework versions with it. MIDENA's version comparison of a diagram's source fits it too.

```html
<div id="versionDiff"></div>
```
```js
import { renderTextDiff } from '/vendor/mosp-design-system/app.js';

const result = renderTextDiff(document.getElementById('versionDiff'), oldText, newText, {
  labels: { before: 'version 2', after: 'the current version (5)' },
  context: 3, // unchanged lines kept on either side of a change
});
// result: { tooLarge, added, removed }
```

The summary reads "From version 2 to the current version (5): 3 lines added, 1 removed.", or says the texts are the same. An application that compares structured records, such as two versions of a framework, matches the records itself and uses the pieces underneath:

- `diffLines(before, after)` gives `{tooLarge, lines, added, removed}`, each line `{kind, text, before, after}` with `kind` one of `same`, `del` or `add` and its 1-based line numbers.
- `foldDiffLines(lines, context)` folds long unchanged runs into `{kind: 'fold', count, lines}`.
- `diffWords(before, after)` gives `{before, after}`, each a list of `{text, changed}` pieces that join back into its text.
- `wordDiffNodes(pieces, side)` turns those pieces into text nodes, with changed text in `<del>` (side `'before'`) or `<ins>` (side `'after'`).

**Bounds.** Lines are matched by their longest common subsequence after the lines both texts start and end with. The table that needs stays within `TEXT_DIFF_LIMITS.cells` (4,000,000) and otherwise the middle is shown as one removed and one added block. Texts of more than `TEXT_DIFF_LIMITS.lines` (5,000) lines are not compared. Words are matched the same way within `TEXT_DIFF_LIMITS.wordCells`, and one rendered comparison marks words only while the work for all its lines stays within `TEXT_DIFF_LIMITS.renderWordCells`. A pair past those is shown whole, its colour saying it changed. The work is bounded whatever a text holds.

**Security.** Every line and word is written as text, never parsed as markup. An application that compares rich text turns it into plain text first, for example headings as `#` lines and list items as `-` lines. Styling is `.mosp-diff-*` in `src/css/80-tabs-tags-graphs.css`.

## Files

- `dist/app.js` – bundled ESM module for consuming applications.
- `dist/styles.css` – bundled themeable CSS for consuming applications.
- `dist/theme-boot.js` – a classic script that applies the theme this browser last applied, and the page shell this tab kept, before the page first paints.
- `src/js/*.js` – maintainable JavaScript source fragments, split by feature area.
- `src/css/*.css` – maintainable CSS source fragments, split by feature area.
- `src/boot/theme-boot.js` – the part of `dist/theme-boot.js` that reads the saved theme and the kept page shell.
- `scripts/build.mjs` – concatenates the ordered source fragments into `dist/app.js` and `dist/styles.css`, and writes `dist/theme-boot.js` from `src/js/05-theme-attributes.js`, `src/js/07-shell-cache.js` and `src/boot/theme-boot.js`.

The source fragments intentionally share one bundle scope and are concatenated in the explicit order listed in `scripts/build.mjs`. Edit the relevant file under `src/js/` or `src/css/`, then run `npm run build`; do not edit generated files under `dist/` directly.

## Basic integration pattern (static HTML)

1) Copy the kit into each app's `public/` (recommended path):
```
services/ui/public/vendor/mosp-design-system/
  app.js
  styles.css
  theme-boot.js
```

2) Include the theme boot script and Bootstrap + icons. The boot script goes first in `<head>`, without `defer` or `async`: module scripts can run after the first paint, so without it a page can show the base palette briefly before the saved theme. With no saved theme the scripts apply Ink, the default. It only reads the saved theme; `applyTheme()` saves it.
```html
<script src="/vendor/mosp-design-system/theme-boot.js"></script>
<link href="/vendor/bootstrap/bootstrap.min.css" rel="stylesheet">
<link href="/vendor/bootstrap-icons/bootstrap-icons.min.css" rel="stylesheet">
<link rel="stylesheet" href="/vendor/mosp-design-system/styles.css">
```

3) Add a navbar mount element:
```html
<body data-page="controls">
  <div id="navbar"></div>
  ...
</body>
```

4) Configure BEFORE importing (inline `<script>` *above* any module imports):

Example for KEEN:

```html
<script>
  window.mospUiConfig = {
    appId: "keen",
    appName: "Keen",
    brandIcon: "/keen.svg",
    brandHref: "/",
    csrf: { cookieName: "keen_csrf" },
    auth: {
      meEndpoint: "/api/v1/me",
      logoutEndpoint: "/api/v1/auth/logout",
      logoutRedirect: "/login.html",
      accountHref: "/account.html"
    },
    links: [
      { label: "Controls", href: "/?stay=1", key: "controls" },
      { label: "Events", href: "/events.html", key: "events" },
      { label: "Sources", href: "/sources.html", key: "sources" },
      { label: "Admin", href: "/admin.html", key: "admin", requireAny: ["is_admin", "can_audit_trail"] }
    ],
    framework: {
      enabled: true,
      // Optional, as for links: leave the picker out unless the (mapped)
      // user has these flags, e.g. an installation feature that is on.
      requireAll: ["feature_frameworks"],
      endpoint: "/api/v1/frameworks",
      queryParam: "framework",
      default: "ISO27001:2022"
    },
    search: {
      enabled: true,
      placeholder: "Search events",
      targetPath: "/events.html",
      queryParam: "q",
      datalistId: "mospSavedSearches",
      datalistEndpoint: "/api/v1/me/saved-searches"
    },
    shortcuts: {
      enabled: true,
      endpoint: "/api/v1/me/shortcuts"
    },
    bell: {
      enabled: true,
      href: "/admin.html#questions",
      title: "Open questions",
      summaryEndpoint: "/api/v1/admin/questions/summary",
      countKey: "open_count",
      wsUrl: (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/ws/notifications",
      wsType: "questions.open_count"
    }
  };
</script>
```

   To list several kinds of notification, give the bell `items` instead of
   `href`, `summaryEndpoint` and `countKey`. The bell then opens a menu with
   each kind's count beside it, and its badge shows their total. `items` may
   be a function of the signed-in user; with one item the bell is a link to it,
   and with none it is hidden. `ws: true` marks the item the websocket's count
   messages update:
```js
bell: {
  enabled: true,
  title: "Notifications",
  items: (me) => [
    {label: "Questions", href: "/questions.html", icon: "bi-chat-left-text",
     summaryEndpoint: {admin: "/api/v1/admin/questions/summary", user: "/api/v1/me/questions/summary"},
     countKey: {admin: "open_count", user: "unread_count"}, ws: true},
    ...(me?.is_admin ? [{label: "Suggested rules", href: "/admin.html#rule-suggestions",
      summaryEndpoint: "/api/v1/admin/rule-suggestions/summary", countKey: "open_count"}] : []),
  ],
}
```

5) In your page modules, call `initNavbar()`:
```js
import { initNavbar, apiGet } from "/vendor/mosp-design-system/app.js";

const me = await initNavbar();
// ... page-specific logic ...
```

## Sharing the code across repos

### Option A — npm dependency via git
In each app's UI build directory:
- add dependency:
  - `"@FERCBusters/mosp-design-system": "git+ssh://git@github.com/FERCBusters/mosp-design-system.git#dev"`

- add a build/copy step to place `dist/` into `services/ui/public/vendor/mosp-design-system/`.

### Option B — git submodule
- Add the UI kit as a submodule into each repo (e.g. `vendor/mosp-design-system/`)
- Copy `dist/*` into `public/vendor/mosp-design-system/` during build/deploy.

### CSRF cookie

The API helpers that change data (`apiPost`, `apiPatch`, `apiPut`, `apiDelete`,
`apiPostForm`, and `apiRequest` when it sends a change) repeat the CSRF
cookie's value in the `csrf.headerName` header. `csrf.cookieName` is the
cookie's name without a prefix.

A server that sets Secure cookies without a `Domain` attribute can name the
cookie `__Host-<cookieName>`. A browser accepts that name only from the page's
own host over HTTPS, so a site under the same parent domain can neither set nor
shadow it. The helpers read `__Host-<cookieName>` first and `<cookieName>`
otherwise, so one bundle serves an installation behind HTTPS and one reached
over plain HTTP. A `cookieName` that already begins with `__Host-` or
`__Secure-` is read as it is.

### Navbar startup data

Navbar autocomplete and shortcuts share their initial saved-search result when
configured with the same endpoint. Saving or deleting a shortcut still refreshes
the list from the API. A failed autocomplete request allows shortcuts to retry.

`getLoadedFrameworkCatalog()` returns the original successful framework-picker
response, including application-specific metadata, or `null` before it is loaded.
Applications can reuse it after `initNavbar()` to render additional navigation
without requesting the catalogue again. Explicit refreshes remain the caller's
responsibility. The response stays in memory for the current document.

`initNavbar()` returns once the navbar is drawn and the framework picker is
set. Saved searches, shortcuts and the bell's counts fill in behind the page;
`window.mospNavbarLoaded` settles once they have, and `window.mospRefreshBell`
is there as soon as `initNavbar()` returns.

An application that already has the navbar's data passes it as `boot`, each
part a value or a promise of one; a part left out, or whose promise fails, is
requested as usual:

```js
await initNavbar({
  boot: {
    me,                          // the account, as auth.meEndpoint answers
    frameworks,                  // as framework.endpoint answers
    savedSearches: savedPromise, // as search.datalistEndpoint answers
    bell: countsPromise,         // {'<summaryEndpoint>': <its answer>, ...}
  },
});
```

An account given as a plain value is drawn in the same turn, before any
request: with the page's module script render-blocking, it is in the page's
first paint. Counts given in `boot.bell` are not shown once the page has
called `mospRefreshBell()`, since they predate whatever it changed.

### Kept page shell

A tab can keep the navigation it drew for its next page, so that page draws it
at once instead of waiting for the account. The server decides when that is
safe: it writes a digest of everything the navigation is drawn from (the
account, its permissions and features, the frameworks) into each page it
serves, as `<meta name="mosp-shell" content="<version>">`. `dist/theme-boot.js`
reads it before the first paint and sets `<html data-mosp-shell>`:

- `kept`: the tab kept a shell of this version. What it recorded as hidden
  (`hide.features`, elements with `data-feature="<key>"`; `hide.paths`, links
  to those pages) is hidden by a style the boot script adds, until
  `shellApplied()` removes it.
- `pending`: the version is not the one kept (the first page after signing in,
  or after an administrator changed what the account sees). The application
  should keep elements whose display depends on the account hidden until it
  knows, so nothing appears and then vanishes; the browser's cross-document
  view transition, if any, is skipped.
- `none`: the page names no version, as for the signed out. The kept shell is
  forgotten.

The application keeps the shell after each page: `keepShell({version, me,
frameworks, hide})` in sessionStorage, read back with
`keptShell(shellVersion())`, which is `null` unless the versions match. It
calls `shellApplied()` once its own account data is applied. `clearCachedMe()`
and `forgetShell()` forget it. Keep only what the version covers: counts,
saved searches and anything else that changes without changing the version
should be fetched on each page. Feature keys must match `^[a-z0-9_-]{1,64}$`
and paths `^/[A-Za-z0-9._~/-]*$`; anything else is left out of the style.

### Search results

With `search.results: true` the search dialog lists results as the person
types: the navbar's own pages, their saved shortcuts, and last an entry that
runs the search of `targetPath`. The best match is highlighted, the arrow keys
move through the list and Enter (or a click) opens the highlighted result, so
typing a page's name and pressing Enter opens that page. An empty box submits
to `targetPath` as before.

```js
search: {
  results: true,
  requireAny: [],                       // the dialog is for everyone signed in
  placeholder: 'Search',
  help: (me) => (me?.can_view_events ? 'Find a page, or search events.' : 'Find a page.'),
  targetLabel: 'Search events for “{query}”',
  targetRequireAny: ['can_view_events'], // who is offered the targetPath search
  navigationSkip: '[hidden], [data-feature-hidden]',
},
links: [
  {key: 'events', label: 'Events', href: '/events.html', words: ['evidence', 'logs']},
],
```

Pages are read from the rendered navbar each time the list is drawn, so an
application that rearranges the navbar after `initNavbar()` renders it gets
its own menus in the results, each labelled with the menu that holds it. Only
links to the site's own paths are listed; the brand, menu toggles, the
shortcuts menu and anything inside an element matching `navigationSkip` are
left out. A link's `words` (or a `data-search-words` attribute on links the
application adds) gives other names to find it by; `data-search-label` names a
link whose text holds more than its name. A query matches a page when every
word of it begins a word of the page's label, menu or other names, accents and
punctuation aside.

Results are drawn with `textContent`, and a result's address is one the navbar
or the shortcuts menu would already open, so the list adds no destination the
person could not reach from the navigation. It is a convenience: the server
remains the authority on what each page shows.

Run `npm test` for the navbar data regression checks and `npm run build` to build
the distributed assets.
