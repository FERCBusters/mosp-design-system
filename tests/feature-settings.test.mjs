// The installation feature switches on an administration page: one switch per
// feature, children under their parents, each change saved against the
// version read, and the reasons a switch cannot change said beside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const read = (file) => readFile(new URL(`../src/js/${file}`, import.meta.url), 'utf8');
const source = (await Promise.all(['50-api.js', '130-toast.js', '210-feature-settings.js'].map(read)))
  .join('\n')
  .replace(/^export /gm, '');

const hostile = '<img src=x onerror=alert(1)>';
const items = [
  { key: 'ledgers', label: 'Ledgers', parent: null, setting: null },
  { key: 'ledger_exports', label: `Exports ${hostile}`, parent: 'ledgers', setting: null },
  { key: 'audits', label: 'Audits', parent: null, setting: null },
];
const config = (overrides = {}) => ({
  version: 3,
  enabled: { ledgers: true, ledger_exports: true, audits: true },
  configured: { ledgers: true, ledger_exports: true, audits: true },
  deployment: { ledgers: true, ledger_exports: true, audits: true },
  items: structuredClone(items),
  ...overrides,
});

const settle = async (check) => {
  for (let i = 0; i < 50; i += 1) {
    if (!check || check()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  assert.fail('the page did not settle');
};

function page(t, { hash = '', active = false } = {}) {
  const dom = new JSDOM(
    `<!doctype html>
    <button id="tab" class="${active ? 'active' : ''}"></button>
    <div id="status" role="status" hidden></div>
    <button id="reload"></button><span id="version"></span>
    <div id="root"></div>`,
    { runScripts: 'outside-only', url: `https://app.example/admin.html${hash}` },
  );
  t.after(() => dom.window.close());
  const { window } = dom;
  const context = dom.getInternalVMContext();
  const calls = { cleared: 0, gets: [], puts: [] };
  window.clearCachedMe = () => {
    calls.cleared += 1;
  };
  const api = vm.runInContext(`${source}\n({ mountFeatureSettings })`, context);
  const $ = (id) => window.document.getElementById(id);
  const mount = (options = {}) =>
    api.mountFeatureSettings({
      root: $('root'),
      status: $('status'),
      tab: $('tab'),
      reload: $('reload'),
      version: $('version'),
      ...options,
    });
  const switches = () =>
    [...$('root').querySelectorAll('input')].map((input) => ({
      id: input.id,
      checked: input.checked,
      disabled: input.disabled,
      help: input.getAttribute('aria-describedby')
        ? $(input.getAttribute('aria-describedby')).textContent
        : '',
      indented: input.parentElement.classList.contains('ms-4'),
    }));
  return { window, context, $, mount, switches, calls };
}

test('the switches list each feature in order, children under their parents', async (t) => {
  const { $, mount, switches } = page(t, { hash: '#features' });
  mount({ load: async () => config() });
  await settle(() => $('root').children.length === 3);
  assert.deepEqual(switches(), [
    { id: 'feature-ledgers', checked: true, disabled: false, help: '', indented: false },
    { id: 'feature-ledger_exports', checked: true, disabled: false, help: '', indented: true },
    { id: 'feature-audits', checked: true, disabled: false, help: '', indented: false },
  ]);
  // A label is text, whatever it holds.
  assert.equal($('root').querySelector('img'), null);
  assert.equal($('root').querySelectorAll('label')[1].textContent, `Exports ${hostile}`);
  assert.equal($('version').textContent, 'Configuration revision 3');
  assert.equal($('root').getAttribute('aria-busy'), 'false');
  assert.equal($('status').hidden, true);
});

test('a child whose parent is off keeps its setting and says why it cannot change', async (t) => {
  const { $, mount, switches } = page(t, { active: true });
  mount({
    load: async () =>
      config({
        enabled: { ledgers: false, ledger_exports: false, audits: true },
        configured: { ledgers: false, ledger_exports: true, audits: true },
      }),
  });
  await settle(() => $('root').children.length === 3);
  assert.deepEqual(switches()[1], {
    id: 'feature-ledger_exports',
    checked: true,
    disabled: true,
    help: 'Unavailable while its parent feature is off. Your setting is preserved.',
    indented: true,
  });
});

test('a feature the deployment turns off shows off and names the setting', async (t) => {
  const { $, mount, switches } = page(t, { active: true });
  const turnedOff = config({
    enabled: { ledgers: true, ledger_exports: true, audits: false },
    deployment: { ledgers: true, ledger_exports: true, audits: false },
  });
  turnedOff.items[2].setting = 'APP_FEATURE_AUDITS';
  mount({ load: async () => turnedOff });
  await settle(() => $('root').children.length === 3);
  assert.deepEqual(switches()[2], {
    id: 'feature-audits',
    checked: false,
    disabled: true,
    help: 'Turned off for this deployment (APP_FEATURE_AUDITS=false).',
    indented: false,
  });
  turnedOff.items[2].setting = null;
  const { $: $2, mount: mount2, switches: switches2 } = page(t, { active: true });
  mount2({ load: async () => turnedOff });
  await settle(() => $2('root').children.length === 3);
  assert.equal(switches2()[2].help, 'Turned off for this deployment.');
});

test('a change saves against the version read and says it saved', async (t) => {
  const { $, window, mount, switches, calls } = page(t, { active: true });
  let release;
  const saves = [];
  const saved = [];
  mount({
    load: async () => config(),
    save: (body) => {
      saves.push(body);
      return new Promise((resolve) => {
        release = () =>
          resolve(
            config({
              version: 4,
              enabled: { ledgers: false, ledger_exports: false, audits: true },
              configured: { ledgers: false, ledger_exports: true, audits: true },
            }),
          );
      });
    },
    onSaved: (value) => saved.push(value.version),
  });
  await settle(() => $('root').children.length === 3);
  const ledgers = $('feature-ledgers');
  ledgers.checked = false;
  ledgers.dispatchEvent(new window.Event('change'));
  // While saving, the page shows the change and nothing else can change.
  assert.equal($('status').textContent, 'Saving Ledgers');
  assert.equal($('root').getAttribute('aria-busy'), 'true');
  assert.equal($('reload').disabled, true);
  assert.deepEqual(
    switches().map(({ checked, disabled }) => [checked, disabled]),
    [
      [false, true],
      [true, true],
      [true, true],
    ],
  );
  assert.deepEqual(JSON.parse(JSON.stringify(saves)), [{ version: 3, changes: { ledgers: false } }]);
  release();
  await settle(() => $('version').textContent === 'Configuration revision 4');
  assert.equal(
    $('status').textContent,
    'Ledgers disabled. Settings saved. Reload the page to refresh navigation.',
  );
  assert.equal($('status').className, 'alert alert-success');
  assert.deepEqual(saved, [4]);
  assert.equal(calls.cleared, 1);
  assert.equal(switches()[1].disabled, true);
  assert.equal(window.document.activeElement.id, 'feature-ledgers');
});

test('a refused save says why and reloads the settings', async (t) => {
  const { $, window, mount, switches } = page(t, { active: true });
  let loads = 0;
  mount({
    load: async () => {
      loads += 1;
      if (loads === 3) throw new Error('offline');
      return config({ version: loads === 1 ? 3 : 5, configured: { ledgers: true, ledger_exports: true, audits: loads === 1 } });
    },
    save: async () => {
      throw new Error(JSON.stringify({ detail: 'This feature configuration changed. Reload before saving.' }));
    },
  });
  await settle(() => $('root').children.length === 3);
  const audits = $('feature-audits');
  audits.checked = false;
  audits.dispatchEvent(new window.Event('change'));
  await settle(() => $('version').textContent === 'Configuration revision 5');
  assert.equal(
    $('status').textContent,
    'Could not save: This feature configuration changed. Reload before saving.. Reload settings before trying again.',
  );
  assert.equal(switches()[2].checked, false);
  // When the reload fails too, the last confirmed values stay.
  $('feature-ledgers').checked = false;
  $('feature-ledgers').dispatchEvent(new window.Event('change'));
  await settle(() => loads === 3 && $('root').getAttribute('aria-busy') === 'false');
  assert.equal($('version').textContent, 'Configuration revision 5');
  assert.equal(switches()[0].checked, true);
});

test('a failed load says so and leaves the reload button working', async (t) => {
  const { $, mount } = page(t, { active: true });
  let fail = true;
  const settings = mount({
    load: async () => {
      if (fail) throw new Error('Failed to fetch');
      return config();
    },
  });
  await settle(() => $('status').className === 'alert alert-danger');
  assert.equal(
    $('status').textContent,
    'Could not load features: Network problem. Check your connection and try again.. Use Reload settings to retry.',
  );
  assert.equal($('root').children.length, 0);
  assert.equal($('reload').disabled, false);
  fail = false;
  $('reload').click();
  await settle(() => $('root').children.length === 3);
  await settings.load();
  assert.equal($('root').children.length, 3);
});

test('the switches load when their tab is shown, reloaded, or restored', async (t) => {
  const { $, window, mount } = page(t);
  let loads = 0;
  let gate = Promise.resolve();
  mount({
    load: async () => {
      loads += 1;
      await gate;
      return config();
    },
  });
  await settle();
  assert.equal(loads, 0);
  window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
  assert.equal(loads, 0);
  $('tab').dispatchEvent(new window.Event('shown.bs.tab'));
  await settle(() => $('root').children.length === 3);
  assert.equal(loads, 1);
  $('tab').classList.add('active');
  window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: false }));
  assert.equal(loads, 1);
  let open;
  gate = new Promise((resolve) => {
    open = resolve;
  });
  window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
  assert.equal(loads, 2);
  // While loading, the switches stay drawn and nothing can change.
  assert.equal($('root').children.length, 3);
  assert.ok([...$('root').querySelectorAll('input')].every((input) => input.disabled));
  assert.equal($('reload').disabled, true);
  assert.equal($('status').textContent, 'Loading feature settings');
  // A second request while one is loading is ignored.
  $('reload').click();
  $('tab').dispatchEvent(new window.Event('shown.bs.tab'));
  assert.equal(loads, 2);
  open();
  await settle(() => $('root').getAttribute('aria-busy') === 'false');
  assert.equal($('reload').disabled, false);
  assert.equal($('status').hidden, true);
});

test('switching a feature on says it was enabled', async (t) => {
  const { $, mount } = page(t, { active: true });
  const off = config({
    enabled: { ledgers: true, ledger_exports: true, audits: false },
    configured: { ledgers: true, ledger_exports: true, audits: false },
  });
  mount({ load: async () => off, save: async () => config({ version: 4 }) });
  await settle(() => $('root').children.length === 3);
  assert.equal($('feature-audits').checked, false);
  $('feature-audits').click();
  await settle(() => $('status').className === 'alert alert-success');
  assert.equal($('status').textContent, 'Audits enabled. Settings saved. Reload the page to refresh navigation.');
  assert.equal($('feature-audits').checked, true);
});

test('the switches reach the shared settings route by default', async (t) => {
  const { context, $, mount } = page(t, { active: true });
  const requests = [];
  context.apiGet = async (path) => {
    requests.push(['GET', path]);
    return config();
  };
  context.apiPut = async (path, body) => {
    requests.push(['PUT', path, JSON.parse(JSON.stringify(body))]);
    return config({ version: 4 });
  };
  mount();
  await settle(() => $('root').children.length === 3);
  $('feature-audits').checked = false;
  $('feature-audits').dispatchEvent(new context.Event('change'));
  await settle(() => $('version').textContent === 'Configuration revision 4');
  assert.deepEqual(requests, [
    ['GET', '/api/v1/admin/features'],
    ['PUT', '/api/v1/admin/features', { version: 3, changes: { audits: false } }],
  ]);
});

test('identifiers stay plain and the page needs somewhere to draw', async (t) => {
  const { $, mount } = page(t, { hash: '#Features' });
  const odd = config();
  odd.items[2].key = 'audits"><b>';
  odd.configured['audits"><b>'] = true;
  mount({ load: async () => odd, version: null, tab: null, reload: null });
  await settle(() => $('root').children.length === 3);
  assert.equal($('root').querySelectorAll('input')[2].id, 'feature-audits---b-');
  assert.equal($('root').querySelector('b'), null);
  assert.throws(() => mount({ root: null }), /needs a root and a status element/);
});
