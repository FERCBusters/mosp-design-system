// MOSP design system: Multi Select.
// This file is concatenated by scripts/build.mjs; keep declarations in bundle order.

// ---------------------------------------------------------------------------
// Multi-select picker (shared pattern)
// ---------------------------------------------------------------------------

// Rows drawn at once; a longer list asks for a search.
export const MULTI_SELECT_MAX_ROWS = 400;

const multiSelectPickers = new WeakMap();
let multiSelectSerial = 0;

function multiSelectEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * Whether an option matches what was typed: its text and its title are
 * compared without case, and an empty search matches everything.
 */
export function multiSelectMatches(option, needle) {
  if (!needle) return true;
  return `${option.textContent || ''} ${option.title || ''}`.toLowerCase().includes(needle);
}

/**
 * Turn a `<select multiple>` into a search-then-add picker.
 *
 * The picker has a search box, a short scrollable list of tick boxes to
 * browse, and the chosen entries as removable chips with a "Deselect all"
 * action after them. Typing narrows the list
 * and Enter adds the only match, so a long list never needs scrolling; the
 * list is still there for a person who would rather browse than type.
 *
 * The native select stays in the page, hidden, and remains the value: code
 * that fills its options, sets `option.selected` or reads `selectedOptions`
 * keeps working, and a change made in the picker fires a bubbling `change`
 * event on the select. The picker redraws when the select's options are
 * replaced, when it is disabled or enabled, on its `change` event and when
 * its form is reset. After setting `option.selected` from code on options
 * that are already there, call `refreshMultiSelect(select)`.
 *
 * Everything shown is inserted as text. An option's `title` is searched and
 * shown as a tooltip, and its `data-badge` is shown as a small label.
 *
 * A choice can carry a value of its own, such as how relevant a chosen control
 * is. Describe it on the select as JSON in `data-picker-extra`:
 * `{"label": "Relevance", "choices": [["high", "High"], ["low", "Low"]],
 * "default": "low"}`. Each row then has a small select beside it, enabled
 * while the row is ticked, and the value is kept on the option as
 * `data-extra`; a chip shows it after the entry's text. Ticking an option
 * that has no value yet gives it the default, or the first choice. Changing
 * the description redraws the picker.
 *
 * Options:
 * - label: names the picker for assistive technology; defaults to the text
 *   of the select's `<label for>`, then its `aria-label`.
 *
 * Returns `{refresh, destroy, element}`; enhancing a select twice returns the
 * first picker.
 */
export function enhanceMultiSelect(select, { label = '' } = {}) {
  if (!select || !select.multiple) return null;
  const existing = multiSelectPickers.get(select);
  if (existing) return existing;

  multiSelectSerial += 1;
  const searchId = `${select.id || 'multi-select'}-search-${multiSelectSerial}`;
  const labelEl = select.id ? document.querySelector(`label[for="${CSS.escape(select.id)}"]`) : null;
  const name =
    label || (labelEl?.textContent || '').trim() || select.getAttribute('aria-label') || 'Options';
  // The visible label now names the search box, the control a person meets first.
  if (labelEl) labelEl.setAttribute('for', searchId);

  const wrap = multiSelectEl('div', 'mosp-picker');
  wrap.setAttribute('role', 'group');
  wrap.setAttribute('aria-label', name);
  const search = multiSelectEl('input', 'form-control form-control-sm mosp-picker-search');
  search.type = 'search';
  search.id = searchId;
  search.autocomplete = 'off';
  search.maxLength = 128;
  search.placeholder = 'Search to add, or choose below';
  search.setAttribute('aria-label', `Search ${name}`);
  const list = multiSelectEl('div', 'keen-multiselect-wrap mosp-picker-list');
  const chosen = multiSelectEl('div', 'mosp-picker-selected');
  chosen.setAttribute('aria-live', 'polite');
  wrap.append(search, list, chosen);
  select.classList.add('keen-multiselect-native-hidden');
  select.insertAdjacentElement('afterend', wrap);

  const options = () => Array.from(select.options).filter((option) => option.value !== '');
  // The per-choice value this select describes, or null.
  function extraSpec() {
    let spec = null;
    try {
      spec = JSON.parse(select.dataset.pickerExtra || 'null');
    } catch {
      return null;
    }
    const choices = Array.isArray(spec?.choices)
      ? spec.choices.filter((choice) => Array.isArray(choice) && choice.length === 2)
      : [];
    if (!choices.length) return null;
    const values = choices.map(([value]) => String(value));
    return {
      label: String(spec.label || 'Value'),
      choices: choices.map(([value, text]) => [String(value), String(text)]),
      fallback: values.includes(String(spec.default)) ? String(spec.default) : values[0],
      text: (value) => String(choices[values.indexOf(value)][1]),
      valid: (value) => values.includes(value),
    };
  }
  const extraOf = (option, spec) =>
    spec.valid(option.dataset.extra || '') ? option.dataset.extra : spec.fallback;
  const locked = () => select.disabled || select.matches(':disabled');

  // The picker has already redrawn what it changed; its own event does not
  // redraw the list again, which would take the keyboard off the row in use.
  let announcing = false;
  function announce() {
    announcing = true;
    try {
      select.dispatchEvent(new Event('change', { bubbles: true }));
    } finally {
      announcing = false;
    }
  }

  function choose(option, on) {
    option.selected = on;
    const spec = extraSpec();
    // A choice starts with a value of its own, so reading it never finds none.
    if (on && spec) option.dataset.extra = extraOf(option, spec);
    refresh();
    // Pages that react to the select hear the change as they would natively.
    announce();
  }

  function drawChosen(off, spec) {
    const picked = options().filter((option) => option.selected);
    const chips = picked.map((option) => {
      const text = spec
        ? `${option.textContent} · ${spec.text(extraOf(option, spec))}`
        : option.textContent;
      const chip = multiSelectEl('span', 'badge badge-soft mosp-picker-chip');
      chip.append(multiSelectEl('span', '', text));
      if (!off) {
        const remove = multiSelectEl('button', 'mosp-picker-remove', '×');
        remove.type = 'button';
        remove.setAttribute('aria-label', `Remove ${option.textContent}`);
        remove.addEventListener('click', () => choose(option, false));
        chip.append(remove);
      }
      return chip;
    });
    // One action clears the choice; an option the page disabled stays as it is.
    const clearable = picked.filter((option) => !option.disabled);
    const clear = multiSelectEl('button', 'btn btn-link btn-sm p-0 mosp-picker-clear', 'Deselect all');
    clear.type = 'button';
    clear.addEventListener('click', () => {
      for (const option of clearable) option.selected = false;
      refresh();
      announce();
      search.focus();
    });
    chosen.replaceChildren(
      multiSelectEl(
        'span',
        'small-muted mosp-picker-count',
        picked.length ? `${picked.length} selected:` : 'None selected.',
      ),
      ...chips,
      ...(off || !clearable.length ? [] : [clear]),
    );
  }

  function refresh() {
    const needle = search.value.trim().toLowerCase();
    const off = locked();
    const spec = extraSpec();
    search.disabled = off;
    const matching = options().filter((option) => multiSelectMatches(option, needle));
    const rows = matching.slice(0, MULTI_SELECT_MAX_ROWS).map((option) => {
      const row = multiSelectEl('label', 'keen-ms-option');
      if (option.title) row.title = option.title;
      const box = multiSelectEl('input');
      box.type = 'checkbox';
      box.value = option.value;
      box.checked = option.selected;
      box.disabled = off || option.disabled;
      box.dataset.pickerFor = option.value;
      box.addEventListener('change', () => choose(option, box.checked));
      row.append(box, multiSelectEl('span', 'keen-ms-label', option.textContent));
      if (option.dataset.badge)
        row.append(multiSelectEl('span', 'badge text-bg-secondary', option.dataset.badge));
      if (!spec) return row;
      // The row's own value sits beside its label, outside it, so a click on
      // the value does not tick or untick the row.
      const value = multiSelectEl('select', 'form-select form-select-sm mosp-picker-extra');
      value.setAttribute('aria-label', `${spec.label} of ${option.textContent}`);
      for (const [choice, text] of spec.choices) {
        const entry = multiSelectEl('option', '', text);
        entry.value = choice;
        value.append(entry);
      }
      value.value = extraOf(option, spec);
      value.dataset.pickerFor = option.value;
      value.disabled = box.disabled || !option.selected;
      value.addEventListener('change', () => {
        option.dataset.extra = value.value;
        // Only the chips change, so the keyboard stays on this select.
        drawChosen(off, spec);
        announce();
      });
      const line = multiSelectEl('div', 'mosp-picker-row');
      line.append(row, value);
      return line;
    });
    if (!rows.length)
      rows.push(
        multiSelectEl(
          'div',
          'small-muted mosp-picker-note',
          needle ? 'No matches.' : 'Nothing to choose from.',
        ),
      );
    if (matching.length > MULTI_SELECT_MAX_ROWS)
      rows.push(
        multiSelectEl(
          'div',
          'small-muted mosp-picker-note',
          `Showing the first ${MULTI_SELECT_MAX_ROWS} of ${matching.length}. Search to narrow the list.`,
        ),
      );
    // A redraw keeps the keyboard where it was: on the same entry's tick box
    // or on its value.
    const active = document.activeElement;
    const held =
      active && active.dataset?.pickerFor !== undefined && list.contains(active)
        ? [active.tagName, active.dataset.pickerFor]
        : null;
    list.replaceChildren(...rows);
    if (held)
      Array.from(list.querySelectorAll('input, select'))
        .find((el) => el.tagName === held[0] && el.dataset.pickerFor === held[1])
        ?.focus();

    drawChosen(off, spec);
  }

  search.addEventListener('input', refresh);
  search.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    // Enter never submits the form around the picker. With one match left it
    // adds that match and clears the search, ready for the next.
    event.preventDefault();
    const needle = search.value.trim().toLowerCase();
    if (!needle) return;
    const matching = options().filter(
      (option) => !option.disabled && multiSelectMatches(option, needle),
    );
    if (matching.length !== 1) return;
    search.value = '';
    choose(matching[0], true);
  });
  // A change the page makes, or one from another control bound to the select.
  const onChange = () => {
    if (!announcing) refresh();
  };
  select.addEventListener('change', onChange);
  const form = select.form;
  // A reset restores the options after the event is handled.
  const onReset = () => setTimeout(refresh, 0);
  form?.addEventListener('reset', onReset);
  const observer =
    typeof MutationObserver === 'function' ? new MutationObserver(() => refresh()) : null;
  observer?.observe(select, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled', 'data-picker-extra'],
  });

  const picker = {
    element: wrap,
    refresh,
    destroy() {
      observer?.disconnect();
      select.removeEventListener('change', onChange);
      form?.removeEventListener('reset', onReset);
      wrap.remove();
      select.classList.remove('keen-multiselect-native-hidden');
      if (labelEl) labelEl.setAttribute('for', select.id);
      multiSelectPickers.delete(select);
    },
  };
  multiSelectPickers.set(select, picker);
  refresh();
  return picker;
}

/**
 * Redraw a select's picker after code changed `option.selected` on options
 * already in it. Does nothing for a select that has no picker.
 */
export function refreshMultiSelect(select) {
  multiSelectPickers.get(select)?.refresh();
}

/**
 * Enhance every `<select multiple>` under `root`, so that each place a page
 * lets a person choose several entries works the same way. A select marked
 * `data-picker="off"` keeps its native control.
 */
export function enhanceMultiSelects(root = document) {
  return Array.from(root.querySelectorAll('select[multiple]'))
    .filter((select) => select.dataset.picker !== 'off')
    .map((select) => enhanceMultiSelect(select));
}
