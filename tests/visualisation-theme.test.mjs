// Charts read in both colour modes: the canvas is light only in light mode,
// and chart text, axes, legends and cell edges take the theme's ink rather
// than a fixed dark one. The rules are read from the CSS source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = async (path) =>
  (await readFile(new URL(`../${path}`, import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
const viz = await read('src/css/40-visualisations.css');
const graphs = await read('src/css/80-tabs-tags-graphs.css');

function rule(css, selector) {
  const escaped = selector.replace(/[[\]"=().*+?^$|\\]/g, (c) => `\\${c}`);
  const found = css.match(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`));
  assert.ok(found, `${selector} has a rule`);
  return found[1];
}

test('the chart canvas is a light panel in light mode and the page itself in dark mode', () => {
  assert.match(rule(viz, '#vizWrap'), /background:\s*var\(--mosp-viz-canvas\)/);
  assert.match(rule(viz, ':root'), /--mosp-viz-canvas:\s*rgba\(255,255,255,0\.75\)/);
  assert.match(rule(viz, ':root[data-bs-theme=dark]'), /--mosp-viz-canvas:\s*transparent/);
  // Sunburst wedges are parted by the canvas colour, so the parting is dark in
  // dark mode too.
  assert.match(rule(viz, '.sunburst-arc'), /stroke:\s*var\(--mosp-viz-separator\)/);
  assert.match(rule(viz, ':root[data-bs-theme=dark]'), /--mosp-viz-separator:\s*var\(--bs-secondary-bg\)/);
  assert.match(
    rule(graphs, ':root[data-bs-theme=dark] .graph-card'),
    /border-color:\s*var\(--bs-border-color\)/,
  );
});

test('chart text, axes, legends and cell edges take the theme ink', () => {
  for (const selector of ['.viz-axis text', '.viz-axis path, .viz-axis line', '.viz-legend text', '.heat-cell']) {
    const body = rule(viz, selector);
    assert.match(body, /var\(--keen-ink\)/, selector);
    assert.doesNotMatch(body, /rgba?\(\s*31\s*,\s*31\s*,\s*42/, selector);
  }
  // Muted SVG text has no fill of its own otherwise, and SVG text defaults to
  // black whatever the page's text colour.
  assert.match(rule(viz, 'svg text.small-muted'), /fill:\s*currentColor/);
});
