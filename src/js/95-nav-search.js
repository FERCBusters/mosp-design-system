// MOSP design system: Navbar search results.
// This file is concatenated by scripts/build.mjs; keep declarations in bundle order.

// ---------------------------------------------------------------------------
// Navbar search results (optional, `search.results: true`)
// ---------------------------------------------------------------------------
//
// As the person types, the search dialog lists the navbar's own pages, their
// saved shortcuts and the application's search (`targetPath`) as one list.
// Pages are read from the rendered navbar when the list is drawn, so the list
// offers exactly what the navigation offers this person: a link the
// application left out, or hid with `search.navigationSkip`, is never listed.

const NAV_SEARCH_LIMIT = 8;
// Characters of the search box, and of a page's label and words, that are read.
const NAV_SEARCH_QUERY_MAX = 200;
const NAV_SEARCH_TEXT_MAX = 600;
const NAV_SEARCH_LABEL_MAX = 120;

/**
 * Text as search compares it: lower case, without accents, with every run of
 * characters other than letters and digits as one space.
 */
export function normaliseSearchText(text, max = NAV_SEARCH_TEXT_MAX) {
  return String(text ?? '')
    .slice(0, max)
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * The entries a query matches, best first: every word of the query must begin
 * a word of the entry's label, detail or search words. A label that is the
 * query comes first, then labels that begin with it, then labels holding every
 * word, then the rest; entries that rank alike keep their order.
 */
export function rankSearchEntries(entries, query, limit = NAV_SEARCH_LIMIT) {
  const q = normaliseSearchText(query, NAV_SEARCH_QUERY_MAX);
  if (!q) return [];
  const tokens = [...new Set(q.split(' '))];
  const scored = [];
  entries.forEach((entry, index) => {
    const label = normaliseSearchText(entry.label);
    const labelWords = label.split(' ');
    const otherWords = normaliseSearchText(`${entry.detail || ''} ${entry.words || ''}`).split(' ');
    const inLabel = (token) => labelWords.some((word) => word.startsWith(token));
    const inOther = (token) => otherWords.some((word) => word && word.startsWith(token));
    if (!tokens.every((token) => inLabel(token) || inOther(token))) return;
    let score = 3;
    if (label === q) score = 0;
    else if (label.startsWith(q)) score = 1;
    else if (tokens.every(inLabel)) score = 2;
    scored.push({entry, score, index});
  });
  scored.sort((a, b) => a.score - b.score || a.index - b.index);
  return scored.slice(0, Math.max(0, limit)).map((item) => item.entry);
}

function _searchLabelText(value) {
  return shorten(value, NAV_SEARCH_LABEL_MAX);
}

/**
 * A navbar link's address as a path on this site, or '' for anything else: a
 * menu toggle's '#', another origin, a scheme other than http(s), or a path
 * the URL parser turns into one that names another host.
 */
function _navSearchLocalHref(raw) {
  const safe = safeExternalHref(raw);
  if (!safe) return '';
  try {
    const url = new URL(safe, location.href);
    if (url.origin !== location.origin) return '';
    const path = `${url.pathname}${url.search}${url.hash}`;
    return path.startsWith('/') && !path.startsWith('//') ? path : '';
  } catch {
    return '';
  }
}

/**
 * The name a navbar control shows: `data-search-label`, then its title (an
 * icon-only control), then its text.
 */
function _navSearchName(el) {
  return _searchLabelText(el.getAttribute('data-search-label') || el.getAttribute('title') || el.textContent);
}

/**
 * The menu a navbar link sits in, named as its toggle is, or ''.
 */
function _navSearchSection(link) {
  const menu = link.closest('.dropdown-menu');
  const toggle = menu?.parentElement?.querySelector('[data-bs-toggle="dropdown"]');
  return toggle ? _navSearchName(toggle) : '';
}

/**
 * The pages the rendered navbar links to, in navbar order, each once. The
 * brand, menu toggles, the shortcuts menu (listed as shortcuts) and links
 * inside `search.navigationSkip` are left out.
 */
function _navSearchPages(root, cfg) {
  if (!root) return [];
  const skip = ['.navbar-brand', '#navShortcutsMenu', '[data-bs-toggle]', cfg.search.navigationSkip]
    .filter(Boolean)
    .join(', ');
  const seen = new Set();
  const pages = [];
  try {
    for (const link of root.querySelectorAll('a[href]')) {
      if (link.closest(skip)) continue;
      const href = _navSearchLocalHref(link.getAttribute('href'));
      const label = _navSearchName(link);
      const key = `${label}\n${href}`;
      if (!href || !label || seen.has(key)) continue;
      seen.add(key);
      pages.push({
        kind: 'page',
        label,
        detail: _navSearchSection(link),
        words: String(link.getAttribute('data-search-words') || '').slice(0, NAV_SEARCH_TEXT_MAX),
        href,
      });
    }
  } catch {
    // A skip selector the browser refuses lists no pages rather than every page.
    return [];
  }
  return pages;
}

/**
 * The saved shortcuts as search entries, each to the address the shortcuts
 * menu would open.
 */
function _navSearchShortcuts(cfg) {
  const out = [];
  for (const name of _savedByName.keys()) {
    const href = _savedSearchTarget(name, cfg);
    if (href) out.push({kind: 'shortcut', label: _searchLabelText(name), detail: 'Shortcut', words: '', href});
  }
  return out;
}

/**
 * The address the search box submits a query to: `targetPath` with the query
 * and the selected framework.
 */
function _navSearchTarget(query, cfg) {
  const url = new URL(cfg.search.targetPath || '/', location.origin);
  if (query) url.searchParams.set(cfg.search.queryParam || 'q', query);
  if (cfg.framework.enabled) {
    const fw = getCurrentFramework('', cfg);
    if (fw) url.searchParams.set(cfg.framework.queryParam || 'framework', fw);
  }
  return url.pathname + url.search;
}

/**
 * Whether this person may use the application's search (`targetPath`):
 * `search.targetRequireAny` / `search.targetRequireAll`, as links take them.
 */
function _navSearchTargetAllowed(cfg, me) {
  return _featureAllowed(me, {requireAny: cfg.search.targetRequireAny, requireAll: cfg.search.targetRequireAll});
}

/**
 * The entry that runs the application's search for the query. The label's
 * `{query}` is replaced by the query as text.
 */
function _navSearchTargetEntry(query, cfg) {
  const template = String(cfg.search.targetLabel || 'Search for “{query}”');
  const label = template.replace('{query}', () => shorten(query, 80));
  return {kind: 'search', label, detail: '', words: '', href: _navSearchTarget(query, cfg)};
}

const NAV_SEARCH_ICONS = {page: 'bi-box-arrow-in-right', shortcut: 'bi-bookmark-star', search: 'bi-search'};

/**
 * Wire the search dialog's results list. `entries(query)` lists what the query
 * finds; `go(href)` opens one. Returns `submit(query)`, which opens the chosen
 * result and reports whether there was one.
 */
function _wireNavSearchResults({input, list, status}, entries, go) {
  let shown = [];
  let active = -1;
  let drawnFor = null;

  const mark = () => {
    shown.forEach((_, index) => {
      const option = list.children[index];
      option.setAttribute('aria-selected', index === active ? 'true' : 'false');
      option.classList.toggle('active', index === active);
    });
    if (active >= 0) {
      input.setAttribute('aria-activedescendant', list.children[active].id);
      list.children[active].scrollIntoView?.({block: 'nearest'});
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const draw = (query) => {
    drawnFor = query;
    shown = query ? entries(query) : [];
    active = shown.length ? 0 : -1;
    list.replaceChildren(...shown.map((entry, index) => {
      const option = document.createElement('li');
      option.id = `navSearchOption${index}`;
      option.className = 'list-group-item list-group-item-action d-flex align-items-center gap-2 mosp-search-result';
      option.setAttribute('role', 'option');
      const icon = document.createElement('i');
      icon.className = `bi ${NAV_SEARCH_ICONS[entry.kind] || NAV_SEARCH_ICONS.page}`;
      icon.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'flex-grow-1 mosp-search-result-label';
      label.textContent = entry.label;
      option.append(icon, label);
      if (entry.detail) {
        const detail = document.createElement('span');
        detail.className = 'small text-muted mosp-search-result-detail';
        detail.textContent = entry.detail;
        option.append(detail);
      }
      // Keep the focus in the box, so the list stays open, and open on click.
      option.addEventListener('mousedown', (ev) => ev.preventDefault());
      option.addEventListener('click', () => go(entry.href));
      return option;
    }));
    list.hidden = !shown.length;
    input.setAttribute('aria-expanded', shown.length ? 'true' : 'false');
    const found = shown.filter((entry) => entry.kind !== 'search').length;
    if (!query) status.textContent = '';
    else if (found) status.textContent = `${found} ${found === 1 ? 'match' : 'matches'}`;
    else status.textContent = 'No matching pages or shortcuts';
    mark();
  };

  input.addEventListener('input', () => draw(input.value.trim()));
  input.addEventListener('keydown', (ev) => {
    if (!shown.length || (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp')) return;
    ev.preventDefault();
    const step = ev.key === 'ArrowDown' ? 1 : -1;
    active = (active + step + shown.length) % shown.length;
    mark();
  });

  return {
    draw,
    submit(query) {
      if (drawnFor !== query) draw(query);
      if (active < 0) return false;
      go(shown[active].href);
      return true;
    },
  };
}
