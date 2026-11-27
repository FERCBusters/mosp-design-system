// MOSP design system: Related Cards.
// This file is concatenated by scripts/build.mjs; keep declarations in bundle order.

// ---------------------------------------------------------------------------
// Related-item cards (shared pattern)
// ---------------------------------------------------------------------------

function relatedEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

// A page may hand over an element it built; nothing else is ever taken as
// markup. Text given where an element is wanted is refused, not parsed.
function relatedNode(value, what) {
  if (!(value instanceof Node))
    throw new TypeError(`${what} must be a DOM node; text is given as a string where text is taken`);
  return value;
}

// A link's address is one of this site's own paths or an http(s) URL; anything
// else (javascript:, data:, //other.example, control characters) links nowhere.
function relatedLink(text, href, className) {
  const address = safeExternalHref(href);
  if (!address) return relatedEl('span', className, text);
  const link = relatedEl('a', className, text);
  link.setAttribute('href', address);
  return link;
}

// One piece of content: text, an element the page built, or a link described
// as { text, href, detail, newTab }.
function relatedPiece(value) {
  if (value === null || value === undefined || value === '') return [];
  if (value instanceof Node) return [value];
  if (Array.isArray(value)) return value.flatMap(relatedPiece);
  if (typeof value === 'object') {
    const link = relatedLink(value.text ?? '', value.href, 'mosp-related-link');
    if (value.newTab && link.tagName === 'A') {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    }
    const detail = value.detail ? [relatedEl('div', 'mosp-related-detail', value.detail)] : [];
    return [link, ...detail];
  }
  return [document.createTextNode(String(value))];
}

const RELATED_WIDTH = /^\d{1,4}(?:px|rem|em|%)$/;

function relatedTable({ columns, rows }) {
  const table = relatedEl('table', 'table table-sm align-middle mb-0 mosp-related-table');
  const head = relatedEl('tr');
  for (const column of columns) {
    const spec = typeof column === 'string' ? { label: column } : column;
    const th = relatedEl('th', '', spec.label);
    th.setAttribute('scope', 'col');
    // A width is a length and nothing else, so it cannot carry other styles.
    if (RELATED_WIDTH.test(String(spec.width || ''))) th.style.width = spec.width;
    if (spec.align === 'end') th.classList.add('text-end');
    head.append(th);
  }
  const thead = relatedEl('thead');
  thead.append(head);
  const tbody = relatedEl('tbody');
  for (const row of rows) {
    const tr = relatedEl('tr');
    row.forEach((cell, index) => {
      const td = relatedEl('td');
      const spec = columns[index];
      if (spec && typeof spec === 'object' && spec.align === 'end') td.classList.add('text-end');
      td.append(...relatedPiece(cell));
      tr.append(td);
    });
    tbody.append(tr);
  }
  table.append(thead, tbody);
  return table;
}

function relatedList(links) {
  const list = relatedEl('ul', 'list-unstyled mb-0 mosp-related-list');
  for (const item of links) {
    const li = relatedEl('li', 'mosp-related-list-item');
    const main = relatedEl('div', 'mosp-related-list-main');
    main.append(...relatedPiece({ text: item.text, href: item.href, detail: item.detail, newTab: item.newTab }));
    li.append(main);
    if (item.action) li.append(relatedNode(item.action, 'A list item action'));
    list.append(li);
  }
  return list;
}

function relatedBody({ table, links, body, empty }) {
  if (body !== undefined && body !== null) return [relatedNode(body, 'A card body')];
  if (table && table.rows.length) return [relatedTable(table)];
  if (links && links.length) return [relatedList(links)];
  return [relatedEl('p', 'mosp-related-empty mb-0', empty || 'Nothing is linked yet.')];
}

/**
 * Change what a related-item card shows after it was built: its count and its
 * content, described as for `relatedCard`. What is not named is left alone.
 */
export function updateRelatedCard(card, content = {}) {
  if ('count' in content) {
    const badge = card.querySelector('.mosp-related-card-count');
    const shown = content.count !== null && content.count !== undefined;
    badge.hidden = !shown;
    badge.textContent = shown ? String(content.count) : '';
  }
  if (['table', 'links', 'body', 'empty'].some((key) => key in content)) {
    card.querySelector('.mosp-related-card-body').replaceChildren(...relatedBody(content));
    // A card that holds a table takes the full width unless the page said.
    if (card.dataset.relatedWidth === 'auto')
      card.classList.toggle('mosp-related-card-wide', Boolean(content.table && content.table.rows.length));
  }
  return card;
}

/**
 * One card of related items: a heading, an optional description, count and
 * action, and a body that is a table, a list of links, a message, or an
 * element the page built.
 *
 * Options:
 * - title, description: text.
 * - count: a number shown as a badge; omit it for no badge.
 * - action: `{ label, href }` for a link styled as a button, or an element.
 * - table: `{ columns, rows }`. A column is its label or `{ label, width,
 *   align }`; a cell is text, an element, a link `{ text, href, detail,
 *   newTab }`, or a list of those.
 * - links: a list of `{ text, href, detail, newTab, action }`.
 * - empty: the message when the table or the list has nothing in it.
 * - body: an element to show instead, for content with its own controls.
 * - wide: whether the card takes the full width of its group. By default a
 *   card with rows in a table does and any other card does not.
 * - id: the card's id.
 *
 * Every string is written as text and is never parsed as HTML. Where markup
 * is needed the page passes an element it built itself, and a string given in
 * its place is refused. A link's `href` is kept only when it is one of this
 * site's paths or an http(s) URL; otherwise the text is shown without a link.
 */
export function relatedCard(options = {}) {
  const card = relatedEl('section', 'card mosp-related-card');
  if (/^[A-Za-z][\w-]{0,63}$/.test(String(options.id || ''))) card.id = options.id;
  card.dataset.relatedWidth = typeof options.wide === 'boolean' ? 'fixed' : 'auto';
  if (options.wide === true) card.classList.add('mosp-related-card-wide');

  const header = relatedEl('div', 'card-header mosp-related-card-header');
  const titles = relatedEl('div', 'mosp-related-card-titles');
  titles.append(relatedEl('h3', 'mosp-related-card-title', options.title ?? ''));
  if (options.description) titles.append(relatedEl('div', 'small-muted', options.description));
  const tools = relatedEl('div', 'mosp-related-card-tools');
  const badge = relatedEl('span', 'badge text-bg-light mosp-related-card-count');
  badge.hidden = true;
  tools.append(badge);
  if (options.action instanceof Node) tools.append(options.action);
  else if (options.action) {
    const link = relatedLink(options.action.label ?? '', options.action.href, 'btn btn-sm btn-outline-primary');
    if (link.tagName === 'A') tools.append(link);
  }
  header.append(titles, tools);
  card.append(header, relatedEl('div', 'card-body mosp-related-card-body'));
  return updateRelatedCard(card, {
    count: options.count,
    table: options.table,
    links: options.links,
    body: options.body,
    empty: options.empty,
  });
}

/**
 * A group of related-item cards: short cards side by side, and each card that
 * holds a table on a row of its own. A hidden card leaves no gap. Pass the
 * cards, or an existing element to fill as the first argument.
 */
export function relatedCards(cards = [], host = null) {
  const group = host ? relatedNode(host, 'The group') : relatedEl('div');
  group.classList.add('mosp-related-cards');
  group.replaceChildren(...cards.map((card) => relatedNode(card, 'A card')));
  return group;
}
