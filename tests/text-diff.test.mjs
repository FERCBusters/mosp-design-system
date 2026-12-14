// Comparing two texts as git shows them: lines matched by their longest
// common subsequence within a bounded table, the words that changed inside a
// changed line marked, long unchanged runs folded behind a button, and every
// piece of text written as text.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const source = await readFile(new URL('../src/js/220-text-diff.js', import.meta.url), 'utf8');
const hostile = '<img src=x onerror=alert(1)>';

// Values built in the page's realm, compared as plain data.
const plain = (value) => JSON.parse(JSON.stringify(value));

function load(t) {
  const dom = new JSDOM('<!doctype html><div id="host"></div>', {
    runScripts: 'outside-only',
    url: 'https://app.example/',
  });
  t.after(() => dom.window.close());
  const api = vm.runInContext(
    `${source.replace(/^export /gm, '')}\n({ TEXT_DIFF_LIMITS, splitDiffLines, diffLines, foldDiffLines, diffWords, wordDiffNodes, renderTextDiff })`,
    dom.getInternalVMContext(),
  );
  return { ...api, window: dom.window, host: dom.window.document.getElementById('host') };
}

const kinds = (result) => plain(result.lines.map((line) => `${line.kind}:${line.text}`));

test('lines are split on any line ending and an empty text has none', (t) => {
  const { splitDiffLines } = load(t);
  assert.deepEqual(plain(splitDiffLines('a\r\nb\rc\nd')), ['a', 'b', 'c', 'd']);
  assert.deepEqual(plain(splitDiffLines('')), []);
  assert.deepEqual(plain(splitDiffLines(null)), []);
  assert.deepEqual(plain(splitDiffLines('one\n')), ['one', '']);
});

test('a line diff keeps the shared start and end and matches the middle', (t) => {
  const { diffLines } = load(t);
  const result = diffLines('title\nold one\nkept\nold two\nend', 'title\nnew one\nkept\nend\nextra');
  assert.deepEqual(kinds(result), [
    'same:title',
    'del:old one',
    'add:new one',
    'same:kept',
    'del:old two',
    'same:end',
    'add:extra',
  ]);
  assert.deepEqual(
    plain(result.lines.map((line) => [line.before, line.after])),
    [
      [1, 1],
      [2, null],
      [null, 2],
      [3, 3],
      [4, null],
      [5, 4],
      [null, 5],
    ],
  );
  assert.equal(result.added, 2);
  assert.equal(result.removed, 2);
  assert.equal(result.tooLarge, false);
});

test('a text compared with nothing is all added or all removed', (t) => {
  const { diffLines } = load(t);
  assert.deepEqual(kinds(diffLines('', 'a\nb')), ['add:a', 'add:b']);
  assert.deepEqual(kinds(diffLines('a\nb', '')), ['del:a', 'del:b']);
  const same = diffLines('a\nb', 'a\nb');
  assert.deepEqual([same.added, same.removed], [0, 0]);
});

test('texts past the line limit are not compared', (t) => {
  const { diffLines, TEXT_DIFF_LIMITS } = load(t);
  const long = Array.from({ length: TEXT_DIFF_LIMITS.lines + 1 }, (_, i) => `line ${i}`).join('\n');
  assert.deepEqual(plain(diffLines(long, 'short')), {
    tooLarge: true,
    lines: [],
    added: 0,
    removed: 0,
  });
  assert.equal(diffLines('short', long).tooLarge, true);
  // At the limit the texts are compared.
  const atLimit = long.split('\n').slice(1).join('\n');
  assert.equal(diffLines(atLimit, `${atLimit}\nmore`.split('\n').slice(1).join('\n')).tooLarge, false);
});

test('a middle too large for the table is one removed and one added block', (t) => {
  const { diffLines, TEXT_DIFF_LIMITS } = load(t);
  // Two middles of 2,500 different lines need 2,501² cells, more than allowed.
  const size = 2500;
  assert.ok((size + 1) ** 2 > TEXT_DIFF_LIMITS.cells);
  const before = ['start', ...Array.from({ length: size }, (_, i) => `a${i}`), 'end'].join('\n');
  const after = ['start', ...Array.from({ length: size }, (_, i) => `b${i % 2 ? i : 0}`), 'end'].join('\n');
  const started = performance.now();
  const result = diffLines(before, after);
  assert.ok(performance.now() - started < 2000, 'the comparison stays quick');
  const pattern = result.lines.map((line) => line.kind);
  assert.deepEqual(
    [pattern[0], pattern[1], pattern[size], pattern[size + 1], pattern[2 * size], pattern.at(-1)],
    ['same', 'del', 'del', 'add', 'add', 'same'],
  );
  assert.deepEqual([result.removed, result.added], [size, size]);
});

test('long unchanged runs fold, keeping context either side of each change', (t) => {
  const { diffLines, foldDiffLines } = load(t);
  const before = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
  const after = before.slice();
  after[9] = 'changed';
  const folded = foldDiffLines(diffLines(before.join('\n'), after.join('\n')).lines, 2);
  assert.deepEqual(
    plain(folded.map((line) => (line.kind === 'fold' ? `fold:${line.count}` : `${line.kind}:${line.text}`))),
    ['fold:7', 'same:line 8', 'same:line 9', 'del:line 10', 'add:changed', 'same:line 11', 'same:line 12', 'fold:8'],
  );
  // A fold keeps the lines it stands for, so they can be shown again.
  assert.deepEqual(
    plain(folded[0].lines.map((line) => line.text)),
    ['line 1', 'line 2', 'line 3', 'line 4', 'line 5', 'line 6', 'line 7'],
  );
  // A run only one line longer than its context is shown whole.
  const short = foldDiffLines(diffLines('a\nb\nc\nd\ne\nf\ng\nh', 'a\nb\nc\nd\nX\nf\ng\nh').lines, 2);
  assert.equal(short.filter((line) => line.kind === 'fold').length, 1);
  assert.deepEqual(
    plain(foldDiffLines(diffLines('a\nb\nc\nd', 'a\nb\nc\nd').lines, 3).map((line) => line.kind)),
    ['fold'],
  );
  // A context that is no number keeps none.
  assert.deepEqual(
    plain(foldDiffLines(diffLines('a\nb\nc\nd', 'a\nb\nX\nd').lines, 'none').map((line) => line.kind)),
    ['fold', 'del', 'add', 'same'],
  );
});

test('a word diff marks the words and punctuation that changed', (t) => {
  const { diffWords } = load(t);
  const { before, after } = diffWords('Staff must lock screens, always.', 'Staff should lock their screens; always.');
  assert.deepEqual(plain(before), [
    { text: 'Staff ', changed: false },
    { text: 'must', changed: true },
    { text: ' lock screens', changed: false },
    { text: ',', changed: true },
    { text: ' always.', changed: false },
  ]);
  assert.deepEqual(plain(after), [
    { text: 'Staff ', changed: false },
    { text: 'should', changed: true },
    { text: ' lock ', changed: false },
    { text: 'their ', changed: true },
    { text: 'screens', changed: false },
    { text: ';', changed: true },
    { text: ' always.', changed: false },
  ]);
  // The pieces join back into each text.
  assert.equal(before.map((piece) => piece.text).join(''), 'Staff must lock screens, always.');
  // A rewritten phrase is one mark, the space inside it included.
  assert.deepEqual(plain(diffWords('keep one two keep', 'keep three four keep').after), [
    { text: 'keep ', changed: false },
    { text: 'three four', changed: true },
    { text: ' keep', changed: false },
  ]);
  assert.deepEqual(plain(diffWords('', 'new')), { before: [], after: [{ text: 'new', changed: true }] });
  assert.deepEqual(plain(diffWords('same', 'same').after), [{ text: 'same', changed: false }]);
});

test('words too many to match one by one become one replaced passage', (t) => {
  const { diffWords, TEXT_DIFF_LIMITS } = load(t);
  const words = (prefix) => Array.from({ length: 400 }, (_, i) => `${prefix}${i}`).join(' ');
  // 799 tokens on each side need more cells than a word comparison may use.
  assert.ok(800 ** 2 > TEXT_DIFF_LIMITS.wordCells);
  const { before, after } = diffWords(`Intro ${words('a')} outro`, `Intro ${words('b')} outro`);
  assert.deepEqual(
    plain(before.map((piece) => piece.changed)),
    [false, true, false],
  );
  assert.equal(before[0].text, 'Intro ');
  assert.equal(after[2].text, ' outro');
});

test('word pieces become text and del or ins marks, never markup', (t) => {
  const { diffWords, wordDiffNodes, window } = load(t);
  const { before, after } = diffWords(`plain ${hostile}`, `plain safe`);
  const holder = window.document.createElement('div');
  holder.append(wordDiffNodes(before, 'before'));
  assert.equal(holder.querySelector('img'), null);
  assert.equal(holder.querySelector('del').className, 'mosp-diff-word mosp-diff-word-del');
  assert.equal(holder.textContent, `plain ${hostile}`);
  holder.replaceChildren(wordDiffNodes(after, 'after'));
  assert.equal(holder.querySelector('ins').textContent, 'safe');
  assert.equal(holder.querySelector('ins').className, 'mosp-diff-word mosp-diff-word-add');
});

test('the rendered diff numbers lines, signs changes and marks changed words', (t) => {
  const { renderTextDiff, host } = load(t);
  const result = renderTextDiff(host, `# Access\nStaff must lock screens.\n${hostile}`, '# Access\nStaff should lock screens.\nNew rule', {
    labels: { before: 'version 1', after: 'version 2' },
  });
  assert.deepEqual(plain(result), { tooLarge: false, added: 2, removed: 2 });
  assert.equal(
    host.querySelector('.mosp-diff-summary').textContent,
    'From version 1 to version 2: 2 lines added, 2 removed.',
  );
  assert.equal(host.querySelector('.mosp-diff-summary').getAttribute('role'), 'status');
  const rows = [...host.querySelectorAll('.mosp-diff-line')];
  assert.deepEqual(
    rows.map((row) => [
      row.className,
      [...row.querySelectorAll('.mosp-diff-num')].map((cell) => cell.textContent),
      row.querySelector('.mosp-diff-sign').textContent,
      row.querySelector('.visually-hidden')?.textContent ?? '',
      row.querySelector('.mosp-diff-text').textContent,
    ]),
    [
      ['mosp-diff-line mosp-diff-same', ['1', '1'], ' ', '', '# Access'],
      ['mosp-diff-line mosp-diff-del', ['2', ''], '−', 'Removed: ', 'Staff must lock screens.'],
      ['mosp-diff-line mosp-diff-del', ['3', ''], '−', 'Removed: ', hostile],
      ['mosp-diff-line mosp-diff-add', ['', '2'], '+', 'Added: ', 'Staff should lock screens.'],
      ['mosp-diff-line mosp-diff-add', ['', '3'], '+', 'Added: ', 'New rule'],
    ],
  );
  // Removed and added lines in the same place of their runs mark the words
  // between them that changed.
  assert.deepEqual(
    [...rows[1].querySelectorAll('del')].map((mark) => mark.textContent),
    ['must'],
  );
  assert.deepEqual(
    [...rows[3].querySelectorAll('ins')].map((mark) => mark.textContent),
    ['should'],
  );
  // The numbers and signs are not read out; the spoken prefix says what changed.
  assert.equal(rows[1].querySelector('.mosp-diff-num').getAttribute('aria-hidden'), 'true');
  assert.equal(rows[1].querySelector('.mosp-diff-sign').getAttribute('aria-hidden'), 'true');
  assert.equal(host.querySelector('img'), null);
});

test('a folded run opens when its button is pressed', (t) => {
  const { renderTextDiff, host, window } = load(t);
  const before = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`);
  const after = before.slice();
  after[11] = 'last changed';
  renderTextDiff(host, before.join('\n'), after.join('\n'), { context: 1 });
  const fold = host.querySelector('button.mosp-diff-fold');
  assert.equal(fold.type, 'button');
  assert.equal(fold.textContent, 'Show 10 unchanged lines');
  assert.equal(host.querySelectorAll('.mosp-diff-same').length, 1);
  fold.dispatchEvent(new window.Event('click'));
  assert.equal(host.querySelector('button.mosp-diff-fold'), null);
  assert.deepEqual(
    [...host.querySelectorAll('.mosp-diff-same .mosp-diff-text')].map((cell) => cell.textContent),
    before.slice(0, 11),
  );
  // A run only one line longer than its context is shown whole rather than
  // folded to one line.
  renderTextDiff(host, 'a\nb\nc\nd\ne', 'a\nb\nc\nd\nX', { context: 3 });
  assert.equal(host.querySelector('button.mosp-diff-fold'), null);
  assert.equal(host.querySelectorAll('.mosp-diff-same').length, 4);
});

test('identical and overlong texts say so, and labels default to neutral names', (t) => {
  const { renderTextDiff, host, TEXT_DIFF_LIMITS } = load(t);
  assert.deepEqual(plain(renderTextDiff(host, 'a', 'a', { labels: { before: 'version 2', after: 'version 3' } })), {
    tooLarge: false,
    added: 0,
    removed: 0,
  });
  assert.equal(host.textContent, 'Version 2 and version 3 are the same.');
  assert.equal(host.querySelector('.mosp-diff-lines'), null);
  renderTextDiff(host, 'a', 'b');
  assert.equal(
    host.querySelector('.mosp-diff-summary').textContent,
    'From the first text to the second text: 1 line added, 1 removed.',
  );
  const long = Array.from({ length: TEXT_DIFF_LIMITS.lines + 1 }, (_, i) => String(i)).join('\n');
  assert.equal(renderTextDiff(host, long, 'b').tooLarge, true);
  assert.equal(host.textContent, 'These texts are too long to compare here (over 5,000 lines).');
});

test('marking words stops once the rendered comparison has used its budget', (t) => {
  const { renderTextDiff, host, TEXT_DIFF_LIMITS } = load(t);
  // A pair of 300-word lines needs about 360,000 cells: more than one word
  // comparison may use, so the pair is shown whole, unmarked.
  const line = (prefix) => Array.from({ length: 300 }, (_, i) => `${prefix}${i}`).join(' ');
  assert.ok(600 ** 2 > TEXT_DIFF_LIMITS.wordCells);
  renderTextDiff(host, `${line('a')}\nend`, `${line('b')}\nend`);
  const removed = host.querySelector('.mosp-diff-del');
  assert.equal(removed.querySelector('del'), null);
  assert.equal(removed.querySelector('.mosp-diff-text').textContent, line('a'));

  // Many small pairs use up the rendered budget; later pairs are shown whole.
  const pairs = Math.ceil(TEXT_DIFF_LIMITS.renderWordCells / 200 ** 2) + 5;
  const words = (prefix, k) => Array.from({ length: 100 }, (_, i) => `${prefix}${k}-${i}`).join(' ');
  const before = Array.from({ length: pairs }, (_, k) => words('a', k)).join('\n');
  const after = Array.from({ length: pairs }, (_, k) => words('b', k)).join('\n');
  renderTextDiff(host, before, after);
  const dels = [...host.querySelectorAll('.mosp-diff-del')];
  assert.equal(dels.length, pairs);
  assert.ok(dels[0].querySelector('del'), 'the first pairs are marked');
  assert.equal(dels.at(-1).querySelector('del'), null, 'the last pairs are shown whole');
  assert.equal(dels.at(-1).querySelector('.mosp-diff-text').textContent, words('a', pairs - 1));
});

test('labels a page passes are written as text', (t) => {
  const { renderTextDiff, host } = load(t);
  renderTextDiff(host, 'a', 'b', { labels: { before: hostile, after: '<b>new</b>' } });
  assert.equal(host.querySelector('img, b'), null);
  assert.equal(
    host.querySelector('.mosp-diff-summary').textContent,
    `From ${hostile} to <b>new</b>: 1 line added, 1 removed.`,
  );
  renderTextDiff(host, hostile, hostile, { labels: { before: hostile, after: 'x' } });
  assert.equal(host.querySelector('img'), null);
  assert.equal(host.textContent, `${hostile} and x are the same.`);
});
