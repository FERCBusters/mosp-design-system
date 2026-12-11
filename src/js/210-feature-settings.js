// MOSP design system: Feature Settings.
// This file is concatenated by scripts/build.mjs; keep declarations in bundle order.

// ---------------------------------------------------------------------------
// Installation feature settings (shared pattern)
// ---------------------------------------------------------------------------
//
// The administration page's switches for an application's installation
// features (mosp.services.features). Each feature is a switch, a child
// indented under its parent; a child whose parent is off, or a feature the
// deployment turns off, cannot be changed and says why. Each change saves at
// once against the configuration version the page read, and a refused save
// reloads the settings. Labels are set as text, so they stay inert.

const FEATURE_PATH = '/api/v1/admin/features';

/**
 * Mount the feature switches. `root` holds them, `status` (a live region)
 * says what is happening, `tab` is the tab that shows them, `reload` a
 * "Reload settings" button and `version` the element naming the revision.
 * `load` and `save` reach the API (mosp's /v1/admin/features by default);
 * `onSaved(config)` lets the page redraw what depends on the features.
 * Returns `{ load }`.
 */
export function mountFeatureSettings({
  root,
  status,
  tab = null,
  reload = null,
  version = null,
  hash = '#features',
  load: read = () => apiGet(FEATURE_PATH),
  save: write = (body) => apiPut(FEATURE_PATH, body),
  onSaved = () => {},
} = {}) {
  if (!root || !status) throw new Error('mountFeatureSettings needs a root and a status element');
  let config = null;
  let busy = false;
  let pending = null;
  const inputId = (key) => `feature-${String(key).replace(/[^A-Za-z0-9_-]/g, '-')}`;

  function show(message, kind) {
    status.hidden = false;
    toast(status, message, kind);
  }

  function note(item) {
    if (config.deployment?.[item.key] === false) {
      return item.setting
        ? `Turned off for this deployment (${item.setting}=false).`
        : 'Turned off for this deployment.';
    }
    if (item.parent && !config.enabled[item.parent]) {
      return 'Unavailable while its parent feature is off. Your setting is preserved.';
    }
    return '';
  }

  function render() {
    root.setAttribute('aria-busy', String(busy));
    if (reload) reload.disabled = busy;
    root.replaceChildren();
    for (const item of config.items) {
      const row = document.createElement('div');
      row.className = `form-check form-switch py-2 ${item.parent ? 'ms-4' : 'border-top mt-3'}`;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'form-check-input';
      input.id = inputId(item.key);
      input.setAttribute('role', 'switch');
      const deploymentOff = config.deployment?.[item.key] === false;
      const reason = note(item);
      input.checked = deploymentOff
        ? false
        : pending?.key === item.key
          ? pending.checked
          : config.configured[item.key];
      input.disabled = busy || !!reason;
      const label = document.createElement('label');
      label.htmlFor = input.id;
      label.className = 'form-check-label';
      label.textContent = item.label;
      row.append(input, label);
      if (reason) {
        const help = document.createElement('div');
        help.className = 'form-text';
        help.id = `${input.id}-help`;
        help.textContent = reason;
        input.setAttribute('aria-describedby', help.id);
        row.append(help);
      }
      input.addEventListener('change', () => change(item, input.checked));
      root.append(row);
    }
    if (version) version.textContent = `Configuration revision ${config.version}`;
  }

  async function change(item, checked) {
    busy = true;
    pending = { key: item.key, checked };
    show(`Saving ${item.label}`, 'info');
    render();
    try {
      config = await write({ version: config.version, changes: { [item.key]: checked } });
      // The next page this tab opens draws its navigation from the new state.
      clearCachedMe();
      onSaved(config);
      show(
        `${item.label} ${checked ? 'enabled' : 'disabled'}. Settings saved. Reload the page to refresh navigation.`,
        'success',
      );
    } catch (error) {
      show(`Could not save: ${errorText(error)}. Reload settings before trying again.`, 'danger');
      try {
        config = await read();
      } catch {
        // Keep the last confirmed values.
      }
    } finally {
      busy = false;
      pending = null;
      render();
      document.getElementById(inputId(item.key))?.focus();
    }
  }

  async function load() {
    if (busy) return;
    busy = true;
    root.setAttribute('aria-busy', 'true');
    if (reload) reload.disabled = true;
    if (config) render();
    show('Loading feature settings', 'info');
    try {
      config = await read();
      status.hidden = true;
    } catch (error) {
      show(`Could not load features: ${errorText(error)}. Use Reload settings to retry.`, 'danger');
    } finally {
      busy = false;
      root.setAttribute('aria-busy', 'false');
      if (reload) reload.disabled = false;
      if (config) render();
    }
  }

  tab?.addEventListener('shown.bs.tab', load);
  reload?.addEventListener('click', load);
  const isActive = () => !!tab?.classList.contains('active') || window.location.hash.toLowerCase() === hash;
  // Bootstrap may have shown the tab before the page mounted the switches, and
  // a document restored from the back/forward cache emits no tab event.
  window.addEventListener('pageshow', (event) => {
    if (event.persisted && isActive()) load();
  });
  if (isActive()) load();
  return { load };
}
