// MOSP design system: Text Diff.
// This file is concatenated by scripts/build.mjs; keep declarations in bundle order.

// ---------------------------------------------------------------------------
// Text diff (shared pattern)
// ---------------------------------------------------------------------------
//
// Compares two texts the way `git diff` shows them: line by line, with the
// words that changed inside a changed line marked. Applications compare what
// they keep as text, such as a policy's revisions (KEEN), a diagram version's
// source (MIDENA) or a framework entry's description.
//
// Lines are matched by their longest common subsequence after the lines both
// texts start and end with, while the table that needs stays within
// TEXT_DIFF_LIMITS.cells, and otherwise reported as removed and added as one
// block. Texts of more than TEXT_DIFF_LIMITS.lines lines are not compared.
// Words are matched the same way within TEXT_DIFF_LIMITS.wordCells, and a
// rendered comparison marks words only while the work for all its lines stays
// within TEXT_DIFF_LIMITS.renderWordCells, so the work is bounded whatever a
// text holds. Results are data, and the renderer writes every piece of text as
// text, never as markup.

export const TEXT_DIFF_LIMITS = Object.freeze({
  lines: 5000,
  cells: 4_000_000,
  wordCells: 250_000,
  renderWordCells: 4_000_000,
});

// An empty text has no lines. Windows and old Mac line endings count as one.
export function splitDiffLines(text) {
  const value = String(text ?? '');
  return value === '' ? [] : value.split(/\r\n|\r|\n/);
}

// Each distinct item as a small number, so the table compares numbers.
function diffNumbered(before, after) {
  const ids = new Map();
  const id = (item) => {
    if (!ids.has(item)) ids.set(item, ids.size);
    return ids.get(item);
  };
  return [before.map(id), after.map(id)];
}

// The common start and end of two lists: [start, end] counts.
function diffEnds(before, after) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end += 1;
  return [start, end];
}

// The longest common subsequence of two lists as steps: 'same', 'del' or
// 'add', one per item. The table is filled from the end so the walk goes
// forwards and prefers removals before additions, as git shows a change.
// Null when the table would pass maxCells.
function diffSteps(before, after, maxCells) {
  const n = before.length;
  const m = after.length;
  if (!n || !m) return [...before.map(() => 'del'), ...after.map(() => 'add')];
  if ((n + 1) * (m + 1) > maxCells) return null;
  const [a, b] = diffNumbered(before, after);
  const width = m + 1;
  // The bound on cells keeps the shorter list, and so every length, small.
  const table = new Uint16Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1)
    for (let j = m - 1; j >= 0; j -= 1)
      table[i * width + j] =
        a[i] === b[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
  const steps = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      steps.push('same');
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      steps.push('del');
      i += 1;
    } else {
      steps.push('add');
      j += 1;
    }
  }
  for (; i < n; i += 1) steps.push('del');
  for (; j < m; j += 1) steps.push('add');
  return steps;
}

/**
 * The lines of `beforeText` becoming `afterText`.
 *
 * Returns {tooLarge, lines, added, removed}. Each line is {kind, text, before,
 * after}: kind is 'same', 'del' or 'add', and before and after are its
 * 1-based line numbers in each text (null in the text it is not in). A text
 * longer than TEXT_DIFF_LIMITS.lines lines gives tooLarge and no lines.
 */
export function diffLines(beforeText, afterText) {
  const before = splitDiffLines(beforeText);
  const after = splitDiffLines(afterText);
  if (before.length > TEXT_DIFF_LIMITS.lines || after.length > TEXT_DIFF_LIMITS.lines)
    return { tooLarge: true, lines: [], added: 0, removed: 0 };
  const [start, end] = diffEnds(before, after);
  const oldMiddle = before.slice(start, before.length - end);
  const newMiddle = after.slice(start, after.length - end);
  const steps = [
    ...Array(start).fill('same'),
    ...(diffSteps(oldMiddle, newMiddle, TEXT_DIFF_LIMITS.cells) || [
      ...oldMiddle.map(() => 'del'),
      ...newMiddle.map(() => 'add'),
    ]),
    ...Array(end).fill('same'),
  ];
  const lines = [];
  let i = 0;
  let j = 0;
  for (const kind of steps) {
    if (kind === 'same') {
      lines.push({ kind, text: before[i], before: i + 1, after: j + 1 });
      i += 1;
      j += 1;
    } else if (kind === 'del') {
      lines.push({ kind, text: before[i], before: i + 1, after: null });
      i += 1;
    } else {
      lines.push({ kind, text: after[j], before: null, after: j + 1 });
      j += 1;
    }
  }
  return {
    tooLarge: false,
    lines,
    added: lines.filter((line) => line.kind === 'add').length,
    removed: lines.filter((line) => line.kind === 'del').length,
  };
}

/**
 * A diff's lines with long unchanged runs folded: `context` unchanged lines
 * stay on either side of each change, and each run folded away becomes
 * {kind: 'fold', count, lines}, keeping the lines it stands for.
 */
export function foldDiffLines(lines, context = 3) {
  const keep = Math.max(0, Number(context) || 0);
  const out = [];
  let at = 0;
  while (at < lines.length) {
    if (lines[at].kind !== 'same') {
      out.push(lines[at]);
      at += 1;
      continue;
    }
    let end = at;
    while (end < lines.length && lines[end].kind === 'same') end += 1;
    const keepBefore = at === 0 ? 0 : keep;
    const keepAfter = end === lines.length ? 0 : keep;
    if (end - at > keepBefore + keepAfter + 1) {
      out.push(...lines.slice(at, at + keepBefore));
      const folded = lines.slice(at + keepBefore, end - keepAfter);
      out.push({ kind: 'fold', count: folded.length, lines: folded });
      out.push(...lines.slice(end - keepAfter, end));
    } else out.push(...lines.slice(at, end));
    at = end;
  }
  return out;
}

// Words, runs of white space and single punctuation marks, so a changed comma
// is marked without the word beside it.
const DIFF_TOKEN = /(\s+|[^\p{L}\p{N}_\s])/u;

function diffTokens(text) {
  return String(text ?? '')
    .split(DIFF_TOKEN)
    .filter((token) => token !== '');
}

// Joins neighbouring pieces with the same state, and counts white space
// between two changes as changed, so a rewritten phrase is one mark.
function diffSegments(tokens, changed) {
  const marks = changed.slice();
  for (let k = 1; k < tokens.length - 1; k += 1)
    if (!marks[k] && marks[k - 1] && marks[k + 1] && /^\s+$/.test(tokens[k])) marks[k] = true;
  const out = [];
  tokens.forEach((text, k) => {
    const last = out[out.length - 1];
    if (last && last.changed === marks[k]) last.text += text;
    else out.push({ text, changed: marks[k] });
  });
  return out;
}

// The words of two texts, the table cells their comparison needs, and
// whether it was matched word by word within maxCells.
function wordDiff(beforeText, afterText, maxCells) {
  const a = diffTokens(beforeText);
  const b = diffTokens(afterText);
  const [start, end] = diffEnds(a, b);
  const oldMiddle = a.slice(start, a.length - end);
  const newMiddle = b.slice(start, b.length - end);
  const cells = (oldMiddle.length + 1) * (newMiddle.length + 1);
  const steps = diffSteps(oldMiddle, newMiddle, maxCells);
  const oldChanged = Array(a.length).fill(false);
  const newChanged = Array(b.length).fill(false);
  if (steps) {
    let i = start;
    let j = start;
    for (const step of steps) {
      if (step === 'same') {
        i += 1;
        j += 1;
      } else if (step === 'del') oldChanged[i++] = true;
      else newChanged[j++] = true;
    }
  } else {
    // Too large to match word by word: the middle is one replaced passage.
    oldChanged.fill(true, start, a.length - end);
    newChanged.fill(true, start, b.length - end);
  }
  return {
    before: diffSegments(a, oldChanged),
    after: diffSegments(b, newChanged),
    cells,
    matched: steps !== null,
  };
}

/**
 * The words of `beforeText` becoming `afterText`: {before, after}, each a
 * list of {text, changed} pieces that join back into its text. Pieces marked
 * changed were removed from the first text or added in the second.
 */
export function diffWords(beforeText, afterText) {
  const { before, after } = wordDiff(beforeText, afterText, TEXT_DIFF_LIMITS.wordCells);
  return { before, after };
}

function diffEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
}

function diffPlural(count, one, many) {
  return `${count.toLocaleString('en-GB')} ${count === 1 ? one : many}`;
}

/**
 * Pieces from diffWords as nodes: unchanged text as text, and changed text in
 * a <del> (for the earlier text) or <ins> (for the later one).
 */
export function wordDiffNodes(pieces, side) {
  const [tag, kind] = side === 'after' ? ['ins', 'add'] : ['del', 'del'];
  const fragment = document.createDocumentFragment();
  for (const piece of pieces)
    fragment.append(
      piece.changed
        ? diffEl(tag, `mosp-diff-word mosp-diff-word-${kind}`, piece.text)
        : document.createTextNode(piece.text),
    );
  return fragment;
}

// Each removed line paired with the added line in the same place of the run
// that follows it, so the words that changed between them can be marked.
function diffPairs(lines) {
  const pairs = new Map();
  let at = 0;
  while (at < lines.length) {
    if (lines[at].kind !== 'del') {
      at += 1;
      continue;
    }
    let dels = at;
    while (dels < lines.length && lines[dels].kind === 'del') dels += 1;
    let adds = dels;
    while (adds < lines.length && lines[adds].kind === 'add') adds += 1;
    for (let k = 0; k < Math.min(dels - at, adds - dels); k += 1) pairs.set(lines[at + k], lines[dels + k]);
    at = adds;
  }
  return pairs;
}

const DIFF_SIGNS = { add: '+', del: '−', same: ' ' };
const DIFF_SPOKEN = { add: 'Added: ', del: 'Removed: ' };

function diffRow(line, pieces) {
  const row = diffEl('div', `mosp-diff-line mosp-diff-${line.kind}`);
  for (const number of [line.before, line.after]) {
    const cell = diffEl('span', 'mosp-diff-num', number ?? '');
    cell.setAttribute('aria-hidden', 'true');
    row.append(cell);
  }
  const sign = diffEl('span', 'mosp-diff-sign', DIFF_SIGNS[line.kind]);
  sign.setAttribute('aria-hidden', 'true');
  row.append(sign);
  if (DIFF_SPOKEN[line.kind]) row.append(diffEl('span', 'visually-hidden', DIFF_SPOKEN[line.kind]));
  const text = diffEl('span', 'mosp-diff-text');
  if (pieces) text.append(wordDiffNodes(pieces, line.kind === 'add' ? 'after' : 'before'));
  else text.textContent = line.text;
  row.append(text);
  return row;
}

function diffFold(fold) {
  const button = diffEl(
    'button',
    'mosp-diff-line mosp-diff-fold',
    `Show ${diffPlural(fold.count, 'unchanged line', 'unchanged lines')}`,
  );
  button.type = 'button';
  button.addEventListener('click', () => button.replaceWith(...fold.lines.map((line) => diffRow(line))));
  return button;
}

/**
 * Show `beforeText` becoming `afterText` in `host`, as a git-style diff: a
 * summary, then each line with its numbers in both texts, + for an added line
 * and − for a removed one, the changed words of paired lines marked, and long
 * unchanged runs folded behind a button that shows them.
 *
 * options:
 *   labels   {before, after}: how the summary names the two texts, such as
 *            'version 2' and 'the current version (5)'
 *   context  unchanged lines kept on either side of a change (3)
 *
 * Returns {tooLarge, added, removed}. Every piece of text is written as text.
 */
export function renderTextDiff(host, beforeText, afterText, options = {}) {
  const labels = { before: 'the first text', after: 'the second text', ...(options.labels || {}) };
  const result = diffLines(beforeText, afterText);
  const summary = diffEl('p', 'mosp-diff-summary');
  summary.setAttribute('role', 'status');
  const wrap = diffEl('div', 'mosp-diff');
  wrap.append(summary);
  if (result.tooLarge) {
    summary.textContent = `These texts are too long to compare here (over ${diffPlural(TEXT_DIFF_LIMITS.lines, 'line', 'lines')}).`;
  } else if (!result.added && !result.removed) {
    summary.textContent = `${labels.before} and ${labels.after} are the same.`.replace(/^./, (c) => c.toUpperCase());
  } else {
    summary.textContent = `From ${labels.before} to ${labels.after}: ${diffPlural(result.added, 'line', 'lines')} added, ${result.removed.toLocaleString('en-GB')} removed.`;
    // A pair too large to match word by word within what is left is shown
    // whole: its colour already says the line changed.
    const marked = new Map();
    let budget = TEXT_DIFF_LIMITS.renderWordCells;
    for (const [removed, added] of diffPairs(result.lines)) {
      const words = wordDiff(removed.text, added.text, Math.min(TEXT_DIFF_LIMITS.wordCells, budget));
      if (!words.matched) continue;
      budget -= words.cells;
      marked.set(removed, words.before);
      marked.set(added, words.after);
    }
    const lines = diffEl('div', 'mosp-diff-lines');
    for (const line of foldDiffLines(result.lines, options.context ?? 3))
      lines.append(line.kind === 'fold' ? diffFold(line) : diffRow(line, marked.get(line)));
    wrap.append(lines);
  }
  host.replaceChildren(wrap);
  return { tooLarge: result.tooLarge, added: result.added, removed: result.removed };
}
